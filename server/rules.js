import { policies, verifiedOn } from './policies.js';
import { nationalityGroupOf } from '../shared/nationalities.js';
import { todoTemplates } from './content.js';
import { isYes } from '../shared/answers.js';

/* 状态语义（v2）：
   ready        目前可继续办理
   prerequisite 先完成前置事项（如未获录取、未获聘用——不是死路，是待办）
   needs_info   需要补充信息
   ineligible   当前路径不适用 */
export const STATUS_ORDER = { ready: 0, prerequisite: 1, needs_info: 2, ineligible: 3 };

const yes = (value) => value === 'yes' ? 'met' : value === 'no' ? 'unmet' : 'unknown';
const numberAtLeast = (value, minimum) => value === '' || value == null || !Number.isFinite(Number(value)) ? 'unknown' : Number(value) >= minimum ? 'met' : 'unmet';
const oneOf = (value, values) => !value || value === 'unknown' ? 'unknown' : values.includes(value) ? 'met' : 'unmet';
const degreeOrExperience = (value) => ['bachelor','master','doctor'].includes(value) ? 'met' : 'unknown';
const item = (label, status, detail, gate = false) => ({ label, status, detail, gate });
const gateTask = (checks) => checks.find(c => c.status === 'unmet' && c.gate);
const unmetTask = (checks) => checks.find(c => c.status === 'unmet' && !c.gate);
const unknownTask = (checks) => checks.find(c => c.status === 'unknown');

/* 单组 checks → 总体状态：任一 gate 未满足 → prerequisite；其余未满足 → ineligible；有 unknown → needs_info */
function overall(checks) {
  if (gateTask(checks)) return 'prerequisite';
  if (checks.some(c => c.status === 'unmet')) return 'ineligible';
  if (checks.some(c => c.status === 'unknown')) return 'needs_info';
  return 'ready';
}
const choose = (branches) => branches.sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status])[0];

function graduation(p) {
  if (!p.graduationDate) return 'unknown';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.graduationDate)) return 'unknown';
  const date = new Date(`${p.graduationDate}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0,10) !== p.graduationDate) return 'unknown';
  const now = new Date();
  if (date > now) return 'future';
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 6;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const anniversary = new Date(Date.UTC(year, month, Math.min(date.getUTCDate(), lastDay)));
  return now <= anniversary ? 'recent' : 'nonrecent';
}

function sharedEmployment(p) {
  return [
    item('工作与学历或经验相关', yes(p.jobRelevant), '由职位内容及个人经历核对'),
    item('薪酬福利达到市场水平', yes(p.marketSalary), '需要与雇主及市场资料核对'),
    item('职位不能轻易由本地人担任', yes(p.localTalentGap), '通常需由雇主提供说明')
  ];
}

/* ---------- 目标级评估 ---------- */

export function evaluateStudy(p) {
  const g = natGroup(p);
  const checks = [item('国籍适用来港就读安排', g === 'restricted' ? 'unmet' : g === 'special' || g === 'unknown' ? 'unknown' : 'met', '老挝、尼泊尔、越南国民须核对特别课程范围')];
  checks.push(item('已获香港院校录取', yes(p.admissionOffer), '未获录取 → 先完成「找学校／取得录取」前置任务', true));
  if (p.admissionOffer === 'yes') {
    checks.push(item('课程符合来港就读范围', yes(p.eligibleCourse), '本版筛选全日制经本地评审的本地专上课程'));
    checks.push(item('有在港保证人安排', yes(p.sponsor), '通常可由录取院校担任'));
    checks.push(item('可提供经济能力证明', yes(p.financialProof), '申请时须准备相关证明'));
    if (p.age !== '' && p.age != null && Number(p.age) < 18) checks.push(item('未成年人在港监护安排','unknown','须按官方要求核对监护人授权及住宿安排'));
  }
  return { checks, status: overall(checks), route: p.admissionOffer === 'yes' ? '已获录取 · 学生签证' : '前置任务 · 找学校／取得录取' };
}

export function evaluateIang(p) {
  const date = graduation(p);
  const g = natGroup(p);
  const base = [
    item('国籍适用 IANG', g === 'restricted' ? 'unmet' : g === 'special' || g === 'unknown' ? 'unknown' : 'met', '阿富汗、古巴、朝鲜国民不适用；老挝、尼泊尔、越南国民有特别课程要求'),
    item('曾持学生签证在港修读课程', yes(p.nonLocalStudent), '尚未在港读书 → 先完成「来港读书」目标再衔接 IANG', true),
    item('香港认可院校的全日制经本地评审课程', yes(p.hkAccredited), '需向院校核对课程及颁授机构'),
    item('课程修业期不少于一个学年', yes(p.courseYear), '学士、硕士或博士学位课程须满足修业期要求'),
    item('达到学士或以上相应学历要求', degreeOrExperience(p.education), '其他符合资历架构要求的课程暂未纳入自动判断')
  ];
  if (p.nonLocalStudent !== 'yes') return { checks: base, status: overall(base), route: '前置任务 · 先在港完成学业' };
  if (date === 'unknown') {
    const checks = [...base, item('毕业日期及六个月界线', 'unknown', '填写毕业证书上的具体日期，以区分应届及非应届')];
    return { checks, status: overall(checks), route: '待确认毕业类别' };
  }
  if (date === 'future') {
    const checks = [...base, item('完成学业并取得毕业证书', 'unmet', '毕业前不能申请 IANG；先按学生签证在港就读', true)];
    return { checks, status: overall(checks), route: '前置任务 · 完成学业' };
  }
  if (date === 'recent') {
    const checks = [...base, item('毕业后六个月内递交', 'met', '应届毕业生申请时无需先有聘用')];
    return { checks, status: overall(checks), route: '应届毕业生' };
  }
  const checks = [
    ...base,
    item('毕业超过六个月', 'met', '属于非应届毕业生'),
    item('已有香港聘用通知', yes(p.jobOffer), '非应届毕业生须先获聘用', true),
    item('工作通常由学位持有人担任', yes(p.jobDegreeLevel), '须核对职位性质'),
    item('薪酬达到市场水平', yes(p.marketSalary), '须核对雇佣条件')
  ];
  return { checks, status: overall(checks), route: '非应届毕业生' };
}

function evaluateEmployment(p, mainland) {
  const resident = mainland ? oneOf(p.residency, ['mainland']) : oneOf(p.residency, ['nonmainland']);
  const checks = [
    item(mainland ? '属于内地中国居民' : '适用一般就业政策的非内地居民', resident, mainland ? '输入内地人才计划专业人士类别' : '海外居住中国公民的例外情况请查看官方说明'),
    item('有相关学历或可证明的专业能力', degreeOrExperience(p.education), '非学位人士须按官方特别条款进一步核对'),
    item('已有香港聘用通知', yes(p.jobOffer), '未有聘用 → 先求职；也可先核对高才通资格', true),
    ...sharedEmployment(p)
  ];
  return { checks, status: overall(checks), route: mainland ? '专业人士类别' : '专业人士' };
}

function evaluateTtps(p) {
  const g = natGroup(p);
  const nationality = item('国籍适用高才通', g === 'restricted' ? 'unmet' : g === 'unknown' ? 'unknown' : 'met', '阿富汗、古巴、朝鲜国民不适用');
  const a = [nationality, item('上一年收入达港币 250 万元', yes(p.income), '或等值外币；须核对官方收入定义')];
  const degree = item('持合资格大学颁授的学士学位', yes(p.eligibleUniversity), '须按官方最新大学名单核实');
  const experience = item('近五年内至少三年工作经验', numberAtLeast(p.experienceYears, 3), '请只计入近五年的经验');
  const b = [nationality, degree, experience];
  const recentDegree = item('学士学位在近五年取得', yes(p.recentBachelor), '以学士学位颁授日期核对');
  const under3 = item('近五年工作经验少于三年', p.experienceYears == null || p.experienceYears === '' ? 'unknown' : Number(p.experienceYears) < 3 ? 'met' : 'unmet');
  const noHkBachelor = item('不属于被排除的香港本地学士毕业生', p.hkBachelor === 'yes' ? 'unmet' : p.hkBachelor === 'no' ? 'met' : 'unknown', 'C 类不适用于在港修读全日制经本地评审学士课程的非本地学生');
  const c = [nationality, degree, recentDegree, under3, noHkBachelor, item('C 类年度配额仍有名额', 'unknown', '配额须在申请时以官方公布为准')];
  return choose([
    { route: 'A 类 · 高收入', checks: a, status: overall(a) },
    { route: 'B 类 · 学士学位及工作经验', checks: b, status: overall(b) },
    { route: 'C 类 · 近期学士毕业', checks: c, status: overall(c) }
  ]);
}

/* 「办理港澳通行证及签注」目标评估（内地证件，无对应香港政策条目，只出目标级结果） */
export function evaluatePermitGoal(p) {
  if (p.residency === 'nonmainland') {
    const checks = [item('属于内地中国居民', 'unmet', '非内地居民凭旅行证件入境，无需办理通行证；请改选其他目标')];
    return { checks, status: 'ineligible', route: '不适用 · 非内地居民', reason: '这一目标仅适用于内地中国居民；你可改选来港读书、留港或工作目标。' };
  }
  const checks = [
    item('属于内地中国居民', oneOf(p.residency, ['mainland']), '确认居民身份后再核对证件安排'),
    item('已有往来港澳通行证', yes(p.permitHeld), '未持有 → 先在线预约并到窗口申领', true),
    item('赴港签注在有效期内且次数足够', p.permitHeld === 'yes' ? yes(p.permitEndorsement) : 'unknown', '签注须覆盖本次行程', true)
  ];
  const reasons = {
    prerequisite: '先完成前置事项：' + (gateTask(checks)?.label || '证件尚未办妥') + '，要办的事已排进「我的计划」。',
    needs_info: '还需确认「' + (unknownTask(checks)?.label || '证件情况') + '」。',
    ineligible: '你填写的「' + (unmetTask(checks)?.label || '证件情况') + '」暂不符合办理条件。',
    ready: '证件与签注均有效，出行前留意有效期与剩余次数即可。'
  };
  return { checks, status: overall(checks), route: '往来港澳通行证及签注', reason: reasons[overall(checks)] };
}

/* ---------- 政策级结果（详情页用；沿用政策库条目与来源） ---------- */

const policyEvaluators = { study: evaluateStudy, iang: evaluateIang, gep: (p) => evaluateEmployment(p, false), asmtp: (p) => evaluateEmployment(p, true), ttps: evaluateTtps };

function policyResult(id, p) {
  const policy = policies.find(x => x.id === id);
  const result = policyEvaluators[id](p);
  const gt = gateTask(result.checks);
  const um = unmetTask(result.checks);
  const uk = unknownTask(result.checks);
  let reason;
  if (result.status === 'prerequisite') reason = `${result.route}：先完成「${gt.label}」，完成后再回来核对。`;
  else if (result.status === 'needs_info') reason = `${result.route}：还需确认「${uk?.label}」。`;
  else if (result.status === 'ineligible') reason = `${result.route}：你填写的「${um?.label}」暂未符合这一路径。`;
  else {
    const reasons = {
      /* study 的「你已填写…可按待办顺序推进」已于 2026-11-22 按需求移除：不输出该行 */
      iang: result.route === '应届毕业生' ? '你已毕业且仍在六个月内，这一路径申请时无需先有聘用。' : '你已毕业超过六个月，并填写了聘用及薪酬情况。',
      gep: '你已有香港聘用通知，且填写的职位与个人背景相符。',
      asmtp: '你属于内地中国居民，且已有香港聘用通知。',
      ttps: result.route.startsWith('A') ? '你填写的上一年收入达到 A 类门槛，无需先有香港聘用。' : '你填写的学士学位和近五年工作经历符合 B 类筛选条件。'
    };
    reason = reasons[id];
  }
  return { ...policy, ...result, reason, verifiedOn, rank: 0 };
}

/* ---------- 目标级计划 + 政策级结果 + 待办 ---------- */

const natGroup = (p) => nationalityGroupOf(p);

export function computePlan(profile) {
  const p = profile || {};
  const goals = Array.isArray(p.goals) ? p.goals.filter(Boolean) : [];

  const goalResults = [];
  const policyResults = [];
  const has = (id) => goals.includes(id);

  if (has('study')) {
    const r = evaluateStudy(p);
    goalResults.push({ goalId: 'study', ...r });
    policyResults.push({ ...policyResult('study', p), rank: policyResults.length });
  }
  if (has('stay')) {
    const r = evaluateIang(p);
    goalResults.push({ goalId: 'stay', ...r });
    policyResults.push({ ...policyResult('iang', p), rank: policyResults.length });
  }
  if (has('work')) {
    const residency = p.residency || '';
    const path = residency === 'mainland' ? 'asmtp' : residency === 'nonmainland' ? 'gep' : null;
    if (path) {
      const r = evaluateEmployment(p, path === 'asmtp');
      goalResults.push({ goalId: 'work', ...r });
      policyResults.push({ ...policyResult(path, p), rank: policyResults.length });
    } else {
      goalResults.push({ goalId: 'work', checks: [item('居民身份', 'unknown', '确认居民身份后区分 GEP／ASMTP 路径')], status: 'needs_info', route: '待确认居民身份' });
    }
    /* 无聘用时把高才通作为另一条经核实的备选路径（只在用户填了相关线索或明确探索时评估） */
    if (!isYes(p.jobOffer) && (isYes(p.exploreTalent) || p.income || p.eligibleUniversity)) {
      policyResults.push({ ...policyResult('ttps', p), rank: policyResults.length });
    }
  }
  /* 「办理港澳通行证及签注」目标：目标级结果（内地证件，无香港政策条目） */
  if (has('permit')) {
    const r = evaluatePermitGoal(p);
    goalResults.push({ goalId: 'permit', ...r });
  }
  /* 港澳通行证与来港旅游不再有独立问卷分支（旅游已移除；通行证改为第一目标选项） */

  goalResults.sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status]);
  policyResults.sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.rank - b.rank);

  const todos = deriveTodos(p);
  /* checks 下发给详情页「条件逐项对照」；gate 字段不外发（服务端内部派生待办用） */
  return {
    goals: goalResults.map(({ checks, ...g }) => g),
    policies: policyResults.map(({ rank, checks, ...rest }) => ({ ...rest, checks: (checks || []).map(({ gate, ...c }) => c) })),
    todos,
    computedAt: new Date().toISOString(),
    verifiedOn
  };
}

/* ---------- 待办：模板按用户状态筛选 → 与已存完成状态合并（在 store 层完成合并） ---------- */
export function deriveTodos(p) {
  const out = [];
  const goals = Array.isArray(p.goals) ? p.goals : [];
  for (const goalId of goals) {
    if (goalId === 'permit') continue; /* 证件待办由下方统一分支生成，避免重复 */
    const templates = todoTemplates[goalId] || [];
    for (const t of templates) {
      let show = false;
      try { show = t.when(p); } catch { show = false; }
      if (show) out.push({ id: t.id, goal: goalId, order: t.order, title: t.title, detail: t.detail, done: false, doneAt: null });
    }
  }
  /* 证件待办（2026-11-21 确认）：不再按居民身份自动生成，改为按用户在第 2 关
     「要不要加入我的计划」的选择（permitPlan='add'）生成；旧会话把办证选作目标的仍保留 */
  if (goals.length && (goals.includes('permit') || p.permitPlan === 'add') && p.permitHeld !== 'na') {
    for (const t of todoTemplates.permit || []) {
      let show = false;
      try { show = t.when(p); } catch { show = false; }
      if (show) out.push({ id: t.id, goal: 'permit', order: t.order, title: t.title, detail: t.detail, done: false, doneAt: null });
    }
  }
  out.sort((a, b) => (a.goal < b.goal ? -1 : a.goal > b.goal ? 1 : a.order - b.order));
  return out;
}

/* 兼容旧调用方（详情页刷新恢复）：政策级匹配 */
export function matchPolicies(profile) {
  return computePlan(profile).policies;
}
