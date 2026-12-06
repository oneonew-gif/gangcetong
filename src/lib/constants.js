import { nationalityLabel } from '../../shared/nationalities.js';
import { isYes } from '../../shared/answers.js';

export const initial = { goals: [], age:'', location:'', residency:'', nationality:'', hkStatus:'', education:'', nonLocalStudent:'', hkAccredited:'', courseYear:'', graduationDate:'', jobOffer:'', jobRelevant:'', jobDegreeLevel:'', marketSalary:'', localTalentGap:'', experienceYears:'', eligibleUniversity:'', recentBachelor:'', hkBachelor:'', income:'', admissionOffer:'', eligibleCourse:'', sponsor:'', financialProof:'', permitHeld:'', permitEndorsement:'', permitPlan:'', travelFirstVisit:'', travelDays:'', exploreTalent:'' };

/* 前端兜底目标清单（正常以 /api/goals 为准，内容层一致）
   「办理港澳通行证及签注」不再是并列目标：改为第 2 关三个板块共用的首个问题（2026-11-21 用户确认） */
export const GOALS = [
  { id: 'study', name: '来港读书', short: '读书', desc: '找学校、办理学生签证，毕业后可衔接 IANG', related: ['stay'] },
  { id: 'stay', name: '毕业后留港', short: '留港', desc: 'IANG 非本地毕业生留港／回港就业安排', related: ['study'] },
  { id: 'work', name: '来港工作', short: '工作', desc: '找工作、核对就业或人才入境路径', related: [] }
];

/* 证件首问三态：all / endorsement / none 是纯前端选项，落到 permitHeld / permitEndorsement 两个字段（后端口径不变） */
export const PERMIT_STATE_OPTIONS = [
  ['all', '通行证和签注都已办好'],
  ['endorsement', '有通行证，但签注不确定／已过期'],
  ['none', '还没办，或不清楚要怎么办']
];
/* 追问触发的两种口径：还没办，或有证但签注待确认 */
export const permitNeedsPlan = (p) => p.permitHeld === 'no' || (p.permitHeld === 'yes' && p.permitEndorsement === 'no');

export const GOAL_NAME = { ...Object.fromEntries(GOALS.map((g) => [g.id, g.name])), /* 旧会话兼容：曾把办证选作目标的用户，摘要仍显示中文名 */ permit: '办理港澳通行证及签注' };

export const labels = {
  location:{hk:'香港',mainland:'中国内地',overseas:'其他地区'}, residency:{mainland:'内地中国居民',nonmainland:'非内地居民',unknown:'不确定'},
  hkStatus:{student:'学生签证／进入许可',visitor:'访客',worker:'工作签证／进入许可',none:'目前没有',unknown:'不确定'}, education:{bachelor:'学士',master:'硕士',doctor:'博士',other:'其他',unknown:'不确定'},
  yesNo:{yes:'是',no:'否',unknown:'不确定'},
  income:{yes:'达到',no:'未达到',unknown:'不确定',declined:'暂不提供'}
};

/* 四态：不只靠颜色区分——图标 + 文字 + 底纹三重表达 */
export const statusText = {ready:'目前可继续办理',prerequisite:'先完成前置事项',needs_info:'需要补充信息',ineligible:'当前路径不适用'};
export const statusIcon = {ready:'✓',prerequisite:'→',needs_info:'?',ineligible:'—'};
export const statusOrder = {ready:0,prerequisite:1,needs_info:2,ineligible:3};
export const checkText = {met:'已满足',unknown:'待确认',unmet:'未满足'};

export const fieldNames = {age:'年龄',location:'目前所在地',residency:'居民身份',nationality:'国籍 / 地区',hkStatus:'目前在港身份',education:'最高学历',nonLocalStudent:'非本地学生身份',hkAccredited:'香港认可课程',courseYear:'至少一个学年',graduationDate:'毕业日期',jobOffer:'香港聘用通知',jobRelevant:'工作与背景相关',jobDegreeLevel:'学位级别职位',marketSalary:'市场薪酬',localTalentGap:'本地招聘情况',experienceYears:'近五年工作经验',eligibleUniversity:'合资格大学学士学位',recentBachelor:'近五年学士毕业',hkBachelor:'香港本地学士课程',income:'上一年收入',admissionOffer:'香港院校录取',eligibleCourse:'合资格课程',sponsor:'在港保证人',financialProof:'经济证明',permitHeld:'港澳通行证',permitEndorsement:'签注有效',travelFirstVisit:'首次访港',travelDays:'计划停留天数'};

export const stepTitle = { basics:'先了解你的情况', study:'关于你的来港学习计划', graduate:'毕业与 IANG 类别', work:'工作机会与经历', talent:'再看看人才计划', permit:'先核对证件情况' };
export const stepSub = { graduate:'这会影响 IANG 应届与非应届类别。', work:'聘用与职位条件会影响就业路径。', talent:'高才通按 A／B／C 三类路径核对。', permit:'港澳通行证及签注仅适用于内地中国居民；无论选了哪个目标，这里都会先核对一次证件情况。' };

/* 第二关内部的问卷分段顺序：共用问题在前 → 证件首问（三个板块共用）→ 再按所选目标展开 */
export function buildSteps(p) {
  const steps = [];
  const g = Array.isArray(p.goals) ? p.goals : [];
  if (!g.length) return steps;
  steps.push('basics');
  /* 居民身份未选时，证件分段先提示用户选择身份。 */
  if (p.residency !== 'nonmainland') steps.push('permit');
  if (g.includes('study')) steps.push('study');
  if (g.includes('stay')) steps.push('graduate');
  if (g.includes('work')) {
    steps.push('work');
    if (!isYes(p.jobOffer) && isYes(p.exploreTalent)) steps.push('talent');
  }
  return steps;
}

/* 某步骤是否已答完（必填口径；可选项不算缺口） */
export function stepDone(step, p) {
  if (step === 'goals') return Array.isArray(p.goals) && p.goals.length > 0;
  if (step === 'basics') return !!(p.location && p.residency && p.nationality && p.hkStatus);
  if (step === 'study') {
    if (!p.admissionOffer) return false;
    if (p.admissionOffer !== 'yes') return true;
    return !!(p.eligibleCourse && p.sponsor && p.financialProof);
  }
  if (step === 'graduate') {
    if (!p.nonLocalStudent) return false;
    if (p.nonLocalStudent !== 'yes') return true;
    return !!(p.hkAccredited && p.courseYear);
  }
  if (step === 'work') {
    if (!p.jobOffer) return false;
    if (p.jobOffer !== 'yes') return true;
    const need = [p.jobRelevant, p.marketSalary, p.localTalentGap];
    if (p.goals?.includes('stay') || p.nonLocalStudent === 'yes') need.push(p.jobDegreeLevel);
    return need.every(Boolean);
  }
  if (step === 'talent') return !!(p.eligibleUniversity && p.recentBachelor && p.hkBachelor && p.income);
  if (step === 'permit') {
    if (!p.permitHeld) return false;
    /* 选了「还没办」或「签注待确认」时，追问「要不要加入我的计划」必须作答 */
    if (permitNeedsPlan(p) && !p.permitPlan) return false;
    return true;
  }
  return true;
}

export function validate(step, p) {
  if (step === 'goals' && !(Array.isArray(p.goals) && p.goals.length)) return '请先选择至少一个目标。';
  if (step === 'basics') {
    if (p.age && (!Number.isInteger(Number(p.age)) || Number(p.age) < 16 || Number(p.age) > 100)) return '请输入 16 至 100 岁之间的年龄。';
    if (!p.location || !p.residency || !p.nationality || !p.hkStatus) return '请完成所在地、居民身份、国籍/地区和在港身份。';
  }
  if (step === 'graduate' && p.graduationDate) {
    const date = new Date(`${p.graduationDate}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(p.graduationDate) || Number.isNaN(date.getTime()) || date.toISOString().slice(0,10) !== p.graduationDate) return '请重新选择有效的毕业日期。';
  }
  if (step === 'work' && p.experienceYears && (Number(p.experienceYears) < 0 || Number(p.experienceYears) > 50)) return '工作经验请输入 0 至 50 年。';
  return '';
}

/* 帮我整理：intent → 目标映射（保留旧提取能力，落到新目标体系） */
export function intentToGoals(intent) {
  if (intent === 'study') return ['study', 'stay'];
  if (intent === 'stay') return ['stay'];
  if (intent === 'work') return ['work'];
  return [];
}

/* 知乎经验检索词：目标 → 来港目的。表单只写 goals，经验接口的 intent 需从这里推导，
   否则检索词永远是「政策名 经验」，丢掉读书申请／毕业留港／工作签证这层限定。
   按用户勾选顺序取第一个可映射的目标，多目标时跟随用户自己的优先级。 */
export function goalsToIntent(goals) {
  if (!Array.isArray(goals)) return '';
  for (const g of goals) {
    if (g === 'study' || g === 'stay' || g === 'work') return g;
  }
  return '';
}
