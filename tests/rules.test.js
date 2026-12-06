import test from 'node:test';
import assert from 'node:assert/strict';
import { computePlan } from '../server/rules.js';

const find = (profile, id) => computePlan(profile).policies.find((r) => r.id === id);
const goal = (profile, id) => computePlan(profile).goals.find((g) => g.goalId === id);
const todos = (profile) => computePlan(profile).todos.map((t) => t.id);
const work = { goals: ['work'], residency: 'mainland', nationality: 'CN', education: 'bachelor', jobOffer: 'yes', jobRelevant: 'yes', marketSalary: 'yes', localTalentGap: 'yes' };

test('student with admission and pending financial proof needs info', () => {
  const p = { goals: ['study'], nationality: 'CN', admissionOffer: 'yes', eligibleCourse: 'yes', sponsor: 'yes', financialProof: 'unknown' };
  assert.equal(find(p, 'study').status, 'needs_info');
  /* checks 下发给详情页「条件逐项对照」，gate 字段不下发 */
  const studyChecks = find(p, 'study').checks;
  assert.equal(studyChecks.find((c) => c.label === '可提供经济能力证明').status, 'unknown');
  assert.ok(studyChecks.every((c) => c.gate === undefined));
  /* 未获录取不判死路：无录取时走前置任务，而不是 ineligible */
  const noAdmission = { ...p, admissionOffer: 'no' };
  assert.equal(find(noAdmission, 'study').status, 'prerequisite');
  assert.equal(goal(noAdmission, 'study').route.includes('找学校'), true);
});

test('mainland employment: with offer ready, without offer prerequisite', () => {
  assert.equal(find(work, 'asmtp').status, 'ready');
  const noOffer = find({ ...work, jobOffer: 'no' }, 'asmtp');
  assert.equal(noOffer.status, 'prerequisite');
  assert.equal(noOffer.checks.find((c) => c.label === '已有香港聘用通知').gate, undefined); /* gate 不下发给前端 */
  /* 非内地居民走 GEP；ASMTP 不在候选中；居民身份未答 → needs_info（区分 GEP／ASMTP 路径） */
  assert.equal(find({ ...work, residency: 'nonmainland' }, 'asmtp'), undefined);
  assert.equal(find({ ...work, residency: 'nonmainland' }, 'gep').status, 'ready');
  const unknownResidency = computePlan({ goals: ['work'], residency: '' });
  assert.equal(unknownResidency.goals.find((g) => g.goalId === 'work').status, 'needs_info');
});

test('IANG: recent graduates ready without offer; non-recent needs offer; not graduated is prerequisite', () => {
  const now = new Date();
  const recent = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 2, 5)).toISOString().slice(0, 10);
  const older = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 10, 5)).toISOString().slice(0, 10);
  const base = { goals: ['stay'], nationality: 'CN', nonLocalStudent: 'yes', hkAccredited: 'yes', courseYear: 'yes', education: 'master' };
  assert.equal(find({ ...base, graduationDate: recent }, 'iang').status, 'ready');
  const nonRecent = find({ ...base, graduationDate: older, jobOffer: 'no' }, 'iang');
  assert.equal(nonRecent.status, 'prerequisite');
  assert.equal(find({ ...base, graduationDate: older, jobOffer: 'yes', jobDegreeLevel: 'yes', marketSalary: 'yes' }, 'iang').status, 'ready');
  assert.equal(find({ ...base, graduationDate: '2027-06-01' }, 'iang').status, 'prerequisite');
  assert.equal(find({ ...base, nonLocalStudent: 'no' }, 'iang').status, 'prerequisite');
});

test('restricted nationality cannot be marked eligible for IANG or TTPS', () => {
  const p = { goals: ['stay', 'work'], nationality: 'AF', nonLocalStudent: 'yes', hkAccredited: 'yes', courseYear: 'yes', education: 'master', graduationDate: '2026-10-01', income: 'yes' };
  assert.equal(find(p, 'iang').status, 'ineligible');
  assert.equal(find(p, 'ttps').status, 'ineligible');
});

test('TTPS B ready; C pending on annual quota', () => {
  const p = { goals: ['work'], nationality: 'CN', jobOffer: 'no', exploreTalent: 'yes', eligibleUniversity: 'yes', experienceYears: 4, income: 'no' };
  assert.equal(find(p, 'ttps').route.startsWith('B'), true);
  assert.equal(find(p, 'ttps').status, 'ready');
  const c = { ...p, experienceYears: 1, recentBachelor: 'yes', hkBachelor: 'no' };
  assert.equal(find(c, 'ttps').status, 'needs_info');
  assert.equal(find(c, 'ttps').route.startsWith('C'), true);
  /* A 类收入选择：达到→ready，不确定→待确认 */
  const a = { ...c, income: 'yes' };
  assert.equal(find(a, 'ttps').route.startsWith('A'), true);
  assert.equal(find(a, 'ttps').status, 'ready');
});

/* 回归：服务端落盘时曾把 exploreTalent 存成布尔 true，
   规则层只认 'yes'，导致「存盘后再算」丢掉高才通路线与对应待办。 */
test('exploreTalent 的 true 与 "yes" 判定完全等价', () => {
  const base = { goals: ['work'], residency: 'mainland', nationality: 'CN', jobOffer: 'no' };
  const asString = { ...base, exploreTalent: 'yes' };
  const asBoolean = { ...base, exploreTalent: true };

  assert.deepEqual(
    computePlan(asBoolean).policies.map((r) => r.id),
    computePlan(asString).policies.map((r) => r.id)
  );
  assert.equal(computePlan(asBoolean).policies.some((r) => r.id === 'ttps'), true);
  assert.deepEqual(todos(asBoolean), todos(asString));
  assert.equal(todos(asBoolean).includes('work-talent'), true);

  /* 'no' / false / 未填 都不该引出高才通路线与待办 */
  for (const value of ['no', false, '', undefined]) {
    const p = { ...base, exploreTalent: value };
    assert.equal(computePlan(p).policies.some((r) => r.id === 'ttps'), false, `exploreTalent=${String(value)} 不应出现 ttps`);
    assert.equal(todos(p).includes('work-talent'), false, `exploreTalent=${String(value)} 不应出现 work-talent`);
  }

  /* 已有 offer 时不追加高才通备选路线 */
  assert.equal(computePlan({ ...base, jobOffer: 'yes', exploreTalent: true }).policies.some((r) => r.id === 'ttps'), false);
});

test('permit todos derive only when opted in (permitPlan=add) or legacy permit goal', () => {
  /* 2026-11-21 起不再按居民身份自动生成：用户在第 2 关选择「加入我的计划」才生成 */
  assert.equal(todos({ goals: ['work'], residency: 'mainland', permitHeld: 'no', permitPlan: 'add' }).includes('permit-apply'), true);
  assert.equal(todos({ goals: ['work'], residency: 'mainland', permitHeld: 'no' }).includes('permit-apply'), false);
  assert.equal(todos({ goals: ['work'], residency: 'mainland', permitHeld: 'yes', permitEndorsement: 'no', permitPlan: 'add' }).includes('permit-endorsement'), true);
  assert.equal(todos({ goals: ['work'], residency: 'mainland', permitHeld: 'yes', permitEndorsement: 'no' }).includes('permit-endorsement'), false);
  assert.equal(todos({ goals: ['work'], residency: 'mainland', permitHeld: 'no', permitPlan: 'skip' }).includes('permit-apply'), false);
  assert.equal(todos({ goals: ['work'], residency: 'mainland', permitHeld: 'na', permitPlan: 'add' }).includes('permit-apply'), false);
  assert.equal(todos({ goals: [], residency: 'mainland', permitHeld: 'no', permitPlan: 'add' }).includes('permit-apply'), false);
  /* 旧会话兼容：曾把办证选作目标的用户，待办照旧生成 */
  assert.equal(todos({ goals: ['permit'], residency: 'mainland', permitHeld: 'no' }).includes('permit-apply'), true);
});

test('permit is a first-class goal: goal result + todos, no duplicate permit todos', () => {
  /* 未持有通行证 → prerequisite（先申领），并生成办证待办且不重复 */
  const p = { goals: ['permit'], residency: 'mainland', permitHeld: 'no' };
  const g = goal(p, 'permit');
  assert.equal(g.status, 'prerequisite');
  assert.equal(g.route.includes('港澳通行证'), true);
  const ids = todos(p);
  assert.equal(ids.includes('permit-apply'), true);
  assert.equal(ids.filter((id) => id === 'permit-apply').length, 1);
  /* 已有证件且签注有效 → ready；签注失效 → prerequisite（先办签注） */
  assert.equal(goal({ goals: ['permit'], residency: 'mainland', permitHeld: 'yes', permitEndorsement: 'yes' }, 'permit').status, 'ready');
  assert.equal(goal({ goals: ['permit'], residency: 'mainland', permitHeld: 'yes', permitEndorsement: 'no' }, 'permit').status, 'prerequisite');
  /* 非内地居民选择该目标 → 不适用（ineligible），且无办证待办 */
  const nm = { goals: ['permit'], residency: 'nonmainland' };
  assert.equal(goal(nm, 'permit').status, 'ineligible');
  assert.equal(todos(nm).includes('permit-apply'), false);
});

test('todos derive from goals and state; editing goals cleans derived results', () => {
  const studentNoAdmission = { goals: ['study'], admissionOffer: 'no' };
  assert.deepEqual(todos(studentNoAdmission).includes('study-school'), true);
  const studentAdmitted = { ...studentNoAdmission, admissionOffer: 'yes' };
  assert.equal(todos(studentAdmitted).includes('study-school'), false);
  assert.equal(todos(studentAdmitted).includes('study-submit'), true);
  assert.equal(todos({ goals: ['work'], jobOffer: 'no' }).includes('work-job'), true);
});

test('multi-goal users answer shared questions once; plan covers every goal', () => {
  const p = { goals: ['study', 'stay', 'work'], residency: 'mainland', nationality: 'CN', admissionOffer: 'no' };
  const plan = computePlan(p);
  assert.equal(plan.goals.length, 3);
  /* 各目标状态独立：已答录取但为否→prerequisite */
  assert.equal(plan.goals.find((g) => g.goalId === 'study').status, 'prerequisite');
  assert.equal(plan.goals.find((g) => g.goalId === 'stay') !== undefined, true);
});

test('ISO nationality codes map to rule-engine groups', () => {
  const study = { goals: ['study'], nationality: 'CN', admissionOffer: 'yes', eligibleCourse: 'yes', sponsor: 'yes', financialProof: 'yes' };
  assert.equal(find(study, 'study').status, 'ready');
  assert.equal(find({ ...study, nationality: 'VN' }, 'study').status, 'needs_info');
  const ttps = { goals: ['work'], nationality: 'AF', eligibleUniversity: 'yes', experienceYears: 4, income: 'yes', jobOffer: 'no', exploreTalent: 'yes' };
  assert.equal(find(ttps, 'ttps').status, 'ineligible');
  assert.equal(find({ ...ttps, nationality: 'HK' }, 'ttps').status, 'ready');
  assert.equal(find({ ...ttps, nationality: 'prefer_not' }, 'ttps').status, 'needs_info');
  assert.equal(find({ ...ttps, nationality: 'stateless' }, 'ttps').status, 'needs_info');
});
