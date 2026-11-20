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
  assert.equal(find(p, 'study').checks.find((c) => c.label === '可提供经济能力证明').status, 'unknown');
  /* 未获录取不判死路：无录取时走前置任务，而不是 ineligible */
  const noAdmission = { ...p, admissionOffer: 'no' };
  assert.equal(find(noAdmission, 'study').status, 'prerequisite');
  assert.equal(goal(noAdmission, 'study').route.includes('找学校'), true);
});

test('mainland employment: with offer ready, without offer prerequisite', () => {
  assert.equal(find(work, 'asmtp').status, 'ready');
  const noOffer = find({ ...work, jobOffer: 'no' }, 'asmtp');
  assert.equal(noOffer.status, 'prerequisite');
  assert.equal(noOffer.checks.find((c) => c.label === '已有香港聘用通知').gate, undefined); /* gate 不下发给前端详情 */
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

test('permit goal: mainland without permit is prerequisite, with valid permit ready; non-mainland ineligible', () => {
  const mainland = { goals: ['permit'], residency: 'mainland' };
  assert.equal(goal(mainland, 'permit').status, 'prerequisite');
  assert.equal(goal(mainland, 'permit').route.includes('首次申领'), true);
  const held = { ...mainland, permitHeld: 'yes', permitEndorsement: 'yes' };
  assert.equal(goal(held, 'permit').status, 'ready');
  const heldExpired = { ...mainland, permitHeld: 'yes', permitEndorsement: 'no' };
  assert.equal(goal(heldExpired, 'permit').status, 'ready');
  assert.equal(goal(heldExpired, 'permit').route.includes('续办签注'), true);
  const nonMainland = { goals: ['permit'], residency: 'nonmainland' };
  assert.equal(goal(nonMainland, 'permit').status, 'ineligible');
  assert.equal(goal({ goals: ['permit'], residency: 'unknown' }, 'permit').status, 'needs_info');
});

test('travel goal is always actionable (ready) with prep todos', () => {
  const p = { goals: ['travel'], travelFirstVisit: 'yes' };
  assert.equal(goal(p, 'travel').status, 'ready');
  assert.equal(todos(p).includes('travel-docs'), true);
});

test('todos derive from goals and state; editing goals cleans derived results', () => {
  const studentNoAdmission = { goals: ['study'], admissionOffer: 'no' };
  assert.deepEqual(todos(studentNoAdmission).includes('study-school'), true);
  const studentAdmitted = { ...studentNoAdmission, admissionOffer: 'yes' };
  assert.equal(todos(studentAdmitted).includes('study-school'), false);
  assert.equal(todos(studentAdmitted).includes('study-submit'), true);
  assert.equal(todos({ goals: ['work'], jobOffer: 'no' }).includes('work-job'), true);
  /* permit 待办只对内地居民生成（非内地居民该目标整体不适用） */
  assert.equal(todos({ goals: ['permit'], residency: 'nonmainland' }).includes('permit-apply'), false);
  assert.equal(todos({ goals: ['permit'], residency: 'mainland' }).includes('permit-apply'), true);
});

test('multi-goal users answer shared questions once; plan covers every goal', () => {
  const p = { goals: ['study', 'stay', 'work', 'travel', 'permit'], residency: 'mainland', nationality: 'CN', admissionOffer: 'no' };
  const plan = computePlan(p);
  assert.equal(plan.goals.length, 5);
  /* 各目标状态独立：已答录取但为否→prerequisite，旅游→ready，通行证未办→prerequisite */
  assert.equal(plan.goals.find((g) => g.goalId === 'travel').status, 'ready');
  assert.equal(plan.goals.find((g) => g.goalId === 'study').status, 'prerequisite');
  assert.equal(plan.goals.find((g) => g.goalId === 'permit').status, 'prerequisite');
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
