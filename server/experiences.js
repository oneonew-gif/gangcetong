/* 真实路径验证：结构化经验库（5 层模型）+ 相似维度匹配。
 *
 * 每条经验必须含五层（与产品 spec 一致）：
 *   1. author        原作者的明确背景与时间
 *   2. situation / actions / outcome  原帖中可证实的困境、行动、结果
 *   3. dimensions    它为什么与你相关（命中的相似维度，匹配时计算）
 *   4. differences   你和作者的关键不同点（模板，匹配时按用户实际填充）
 *   5. official      当前官方政策核对入口
 *
 * 数据来源原则：
 *   - isSample=true 的条目是示例占位，正式接入后由人工逐条核查知乎原帖替换；
 *     替换时必须带来源链接（sourceUrl）与核查日期（verifiedOn），无法核实的不参与自动判断。
 *   - 不编造作者姓名、证件号等个人信息；background 只写群体特征。
 *   - stillApplicable 表示是否已核对当前政策仍适用；false 时前端降级展示。
 */

import { verifiedOn } from './policies.js';

export const EXPERIENCE_STAGES = [
  { id: 'prepare', label: '准备材料' },
  { id: 'jobsearch', label: '求职阶段' },
  { id: 'apply', label: '递交申请' }
];

/* 相似维度定义：每个维度的取值 + 中文展示。匹配时拿用户 profile 与经验声明的取值对比。 */
export const DIMENSION_LABELS = {
  goal: { stay: '毕业后留港', study: '来港读书', work: '来港工作' },
  education: { bachelor: '学士', master: '硕士', doctor: '博士', other: '其他学历' },
  gradStage: { future: '尚未毕业', recent: '应届（毕业六个月内）', nonrecent: '非应届（毕业超过六个月）', unknown: '毕业阶段未填' },
  jobStage: { no: '尚未获得聘用', yes: '已有香港聘用' }
};

/* ---------- 经验数据（MVP：IANG 一条线，示例占位；正式接入后逐条核查替换） ---------- */

export const experiences = [
  /* ===== IANG · 准备材料 ===== */
  {
    id: 'iang-prep-grad-proof',
    policyId: 'iang',
    stage: 'prepare',
    title: '毕业证明未齐，怎样不耽误准备？',
    author: {
      background: '香港授课硕士，尚未毕业，计划留港求职',
      postedAt: '2025-03',
      platform: '知乎'
    },
    situation: '等待学校确认毕业证明签发时间，其余材料尚未整理。',
    actions: [
      '先发邮件向学院教务处确认毕业证明的签发节点与领取方式',
      '同步整理可先准备的材料：旅行证件、香港身份证（如有）、过往签证记录',
      '收到毕业证明后，逐项核对姓名、课程名称、颁授日期与申请系统填写一致'
    ],
    outcome: '正式接入后仅展示原作者明确写到的进展与结果。',
    dimensions: { goal: 'stay', education: 'master', gradStage: 'future', jobStage: 'no' },
    differences: [
      '作者已确认学院签发时间；你若尚未确认，建议先联系教务处',
      '作者为授课硕士；研究型或本科的毕业证明流程可能不同'
    ],
    official: { policyId: 'iang', label: 'IANG 官方申请要求', sourceUrl: 'https://www.immd.gov.hk/hks/services/visas/IANG.html' },
    sourceUrl: '',
    stillApplicable: true,
    isSample: true
  },
  {
    id: 'iang-prep-six-month',
    policyId: 'iang',
    stage: 'prepare',
    title: '毕业超过六个月，还算应届吗？',
    author: {
      background: '香港学士毕业，已离校超过半年，准备回港求职',
      postedAt: '2024-11',
      platform: '知乎'
    },
    situation: '毕业证日期已超过六个月，不确定能否按 IANG 应届类别申请。',
    actions: [
      '核对毕业证书上的毕业日期，计算是否仍在六个月内',
      '超过六个月 → 按非应届类别准备：先取得香港雇主聘用',
      '请雇主出具聘书，注明职位、薪酬与工作内容',
      '递交时附上毕业证书、聘书及学历证明'
    ],
    outcome: '正式接入后仅展示原作者明确写到的进展与结果。',
    dimensions: { goal: 'stay', education: 'bachelor', gradStage: 'nonrecent', jobStage: 'no' },
    differences: [
      '作者已毕业超过六个月；你若仍在六个月内，申请时无需先有聘用',
      '作者为学士学位；硕士或博士的学历证明材料相同'
    ],
    official: { policyId: 'iang', label: 'IANG 官方申请要求', sourceUrl: 'https://www.immd.gov.hk/hks/services/visas/IANG.html' },
    sourceUrl: '',
    stillApplicable: true,
    isSample: true
  },

  /* ===== IANG · 求职阶段 ===== */
  {
    id: 'iang-job-no-offer',
    policyId: 'iang',
    stage: 'jobsearch',
    title: '应届申请 IANG，没找到工作也要先递吗？',
    author: {
      background: '香港硕士应届毕业，尚未拿到 offer',
      postedAt: '2025-05',
      platform: '知乎'
    },
    situation: '毕业六个月内，但求职还没结果，纠结要不要先递交 IANG。',
    actions: [
      '确认毕业日期仍在六个月内 → 应届类别申请时无需先获聘用',
      '先递交 IANG 拿到入境安排/签证身份，再继续求职',
      '求职渠道：学校就业中心、LinkedIn、香港招聘网站、校友内推',
      '拿到 offer 后，若签证身份仍在有效期内可直接开始工作'
    ],
    outcome: '正式接入后仅展示原作者明确写到的进展与结果。',
    dimensions: { goal: 'stay', education: 'master', gradStage: 'recent', jobStage: 'no' },
    differences: [
      '作者为硕士应届；本科应届同样适用六个月规则',
      '作者求职方向为商业类；不同行业求职周期差异较大'
    ],
    official: { policyId: 'iang', label: 'IANG 官方申请要求', sourceUrl: 'https://www.immd.gov.hk/hks/services/visas/IANG.html' },
    sourceUrl: '',
    stillApplicable: true,
    isSample: true
  },

  /* ===== IANG · 递交申请 ===== */
  {
    id: 'iang-apply-online',
    policyId: 'iang',
    stage: 'apply',
    title: 'IANG 网上申请，哪些材料最容易卡住？',
    author: {
      background: '香港硕士应届，已获聘用，网上递交 IANG',
      postedAt: '2025-06',
      platform: '知乎'
    },
    situation: '网上递交时材料扫描件规格不对，反复补件耽误了时间。',
    actions: [
      '提前按官方要求准备扫描件：格式、大小、分辨率（通常 JPG/PDF，单个文件不超限）',
      '毕业证书、旅行证件、香港身份证正反面分别扫描，文件名清晰',
      '非应届另备：雇佣合约/聘书、雇主公司文件',
      '递交后保留申请编号，留意入境处邮件或短信通知补件'
    ],
    outcome: '正式接入后仅展示原作者明确写到的进展与结果。',
    dimensions: { goal: 'stay', education: 'master', gradStage: 'recent', jobStage: 'yes' },
    differences: [
      '作者为已获聘用的应届；无聘用的应届无需雇主材料',
      '作者网上递交；纸质递交的材料清单与规格可能不同'
    ],
    official: { policyId: 'iang', label: 'IANG 官方申请要求', sourceUrl: 'https://www.immd.gov.hk/hks/services/visas/IANG.html' },
    sourceUrl: '',
    stillApplicable: true,
    isSample: true
  }
];

/* ---------- 从用户 profile 提取相似维度取值 ---------- */

export function profileDimensions(profile) {
  const p = profile || {};
  const goals = Array.isArray(p.goals) ? p.goals : [];
  const goal = goals.find((g) => ['study', 'stay', 'work'].includes(g)) || '';
  const education = ['bachelor', 'master', 'doctor', 'other'].includes(p.education) ? p.education : '';

  /* 毕业阶段：复用 rules.js 的口径但不导入（避免循环依赖），保持一致逻辑 */
  let gradStage = 'unknown';
  if (p.graduationDate && /^\d{4}-\d{2}-\d{2}$/.test(p.graduationDate)) {
    const date = new Date(`${p.graduationDate}T00:00:00Z`);
    if (!Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === p.graduationDate) {
      const now = new Date();
      if (date > now) gradStage = 'future';
      else {
        const year = date.getUTCFullYear();
        const month = date.getUTCMonth() + 6;
        const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
        const anniversary = new Date(Date.UTC(year, month, Math.min(date.getUTCDate(), lastDay)));
        gradStage = now <= anniversary ? 'recent' : 'nonrecent';
      }
    }
  } else if (p.nonLocalStudent === 'yes') {
    gradStage = 'future';
  }

  const jobStage = p.jobOffer === 'yes' ? 'yes' : p.jobOffer === 'no' ? 'no' : '';

  return { goal, education, gradStage, jobStage };
}

/* ---------- 相似匹配：计算每条经验命中的维度 ---------- */

function matchOne(exp, userDim) {
  const hit = [];
  const dims = exp.dimensions || {};
  for (const key of Object.keys(DIMENSION_LABELS)) {
    const expVal = dims[key];
    const userVal = userDim[key];
    if (expVal && userVal && expVal === userVal) {
      hit.push({ key, value: expVal, label: DIMENSION_LABELS[key][expVal] || expVal });
    }
  }
  return hit;
}

/**
 * 取某政策下、与用户相似的经验。
 * @returns { matchedDimensions, experiences, totalCount, sampleNote }
 *   - matchedDimensions：所有命中经验合并去重后的命中维度（侧栏顶部展示）
 *   - experiences：命中 ≥1 个维度的经验，按阶段分组返回（前端按 tab 过滤）
 *   - 未命中任何维度的经验不进主列表（避免给不相关的人推经验）
 */
export function getExperiencesForPolicy(policyId, profile) {
  const list = experiences.filter((e) => e.policyId === policyId);
  const userDim = profileDimensions(profile);

  const matched = [];
  const dimSet = new Map();
  for (const exp of list) {
    const hit = matchOne(exp, userDim);
    if (hit.length === 0) continue;
    for (const h of hit) {
      /* 同一维度只保留第一个命中的展示，去重 */
      if (!dimSet.has(h.key)) dimSet.set(h.key, h);
    }
    matched.push({ ...exp, hitDimensions: hit, hitCount: hit.length });
  }

  /* 命中维度多的排前面；同命中按经验原序 */
  matched.sort((a, b) => b.hitCount - a.hitCount);

  const hasSample = matched.some((e) => e.isSample);
  const sampleNote = hasSample
    ? '以下为示例内容，正式接入后将附上知乎原帖链接与作者背景。'
    : '';

  return {
    matchedDimensions: Array.from(dimSet.values()),
    experiences: matched,
    totalCount: matched.length,
    sampleNote
  };
}

/* 内容指纹：经验库一改这里就变，前端缓存随之失效 */
import { createHash } from 'node:crypto';
export const experiencesVersion = createHash('sha256')
  .update(JSON.stringify(experiences))
  .digest('hex')
  .slice(0, 12);

export { verifiedOn };
