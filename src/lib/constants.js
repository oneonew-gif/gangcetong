import { nationalityLabel } from '../../shared/nationalities.js';

export const initial = { goals: [], age:'', location:'', residency:'', nationality:'', hkStatus:'', education:'', nonLocalStudent:'', hkAccredited:'', courseYear:'', graduationDate:'', jobOffer:'', jobRelevant:'', jobDegreeLevel:'', marketSalary:'', localTalentGap:'', experienceYears:'', eligibleUniversity:'', recentBachelor:'', hkBachelor:'', income:'', admissionOffer:'', eligibleCourse:'', sponsor:'', financialProof:'', permitHeld:'', permitEndorsement:'', travelFirstVisit:'', travelDays:'', exploreTalent:'' };

/* 前端兜底目标清单（正常以 /api/goals 为准，内容层一致） */
export const GOALS = [
  { id: 'study', name: '来港读书', short: '读书', desc: '找学校、办理学生签证，毕业后可衔接 IANG', related: ['stay'] },
  { id: 'stay', name: '毕业后留港', short: '留港', desc: 'IANG 非本地毕业生留港／回港就业安排', related: ['study'] },
  { id: 'work', name: '来港工作', short: '工作', desc: '找工作、核对就业或人才入境路径', related: [] },
  { id: 'travel', name: '来港旅游', short: '旅游', desc: '入境准备、行程与交通建议', related: [] },
  { id: 'permit', name: '办理港澳通行证及签注', short: '通行证', desc: '仅适用于内地中国居民', related: [] }
];

export const GOAL_NAME = Object.fromEntries(GOALS.map((g) => [g.id, g.name]));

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

export const stepTitle = {goals:'最想达成什么？',basics:'先了解你的情况',study:'关于你的来港学习计划',graduate:'毕业与 IANG 类别',work:'工作机会与经历',talent:'再看看人才计划',permit:'港澳通行证与签注',travel:'旅行安排'};
export const stepSub = {goals:'可多选；选好后先看每个目标需要什么，再回答共同问题。',basics:'这些问题所有目标共用，只需回答一次。',study:'录取是学生签证的前置条件，未获录取也有下一步可做。',graduate:'这会影响 IANG 应届与非应届类别。',work:'聘用与职位条件会影响就业路径。',talent:'高才通按 A／B／C 三类路径核对。',permit:'仅内地中国居民需要办理。',travel:'旅行问题与就学、就业问题分开，不互相影响。'};

/* 问卷步骤引擎：第一个问题就是选目标；未选目标不显示无关问题；共用问题（basics）只出现一次 */
export function buildSteps(p) {
  const steps = ['goals'];
  const g = Array.isArray(p.goals) ? p.goals : [];
  if (g.length) steps.push('basics');
  if (g.includes('study')) steps.push('study');
  if (g.includes('stay')) steps.push('graduate');
  if (g.includes('work')) {
    steps.push('work');
    if (p.jobOffer !== 'yes' && p.exploreTalent === 'yes') steps.push('talent');
  }
  if (g.includes('permit') && p.residency !== 'nonmainland') steps.push('permit');
  if (g.includes('travel')) steps.push('travel');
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
    if (p.permitHeld !== 'yes') return true;
    return !!p.permitEndorsement;
  }
  if (step === 'travel') return !!p.travelFirstVisit;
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
    if (!/^\d{4}-\d{2}-\d{2}$/.test(p.graduationDate) || Number.isNaN(date.getTime()) || date.toISOString().slice(0,10) !== p.graduationDate) return '请按 YYYY-MM-DD 填写有效的毕业日期。';
  }
  if (step === 'work' && p.experienceYears && (Number(p.experienceYears) < 0 || Number(p.experienceYears) > 50)) return '工作经验请输入 0 至 50 年。';
  if (step === 'travel' && p.travelDays && (Number(p.travelDays) < 1 || Number(p.travelDays) > 365)) return '停留天数请输入 1 至 365 天。';
  return '';
}

/* 帮我整理：intent → 目标映射（保留旧提取能力，落到新目标体系） */
export function intentToGoals(intent) {
  if (intent === 'study') return ['study', 'stay'];
  if (intent === 'stay') return ['stay'];
  if (intent === 'work') return ['work'];
  return [];
}
