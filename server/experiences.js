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
 *   - 现有条目均已人工核查知乎原帖，带来源链接（sourceUrl）与核查日期（verifiedOn），
 *     isSample 全为 false；无法核实来源的条目不得参与自动判断。
 *   - 不编造作者姓名、证件号等个人信息；background 只写群体特征。
 *   - stillApplicable 表示是否已核对当前政策仍适用；false 时前端降级展示。
 */

import { verifiedOn } from './policies.js';
import { getPathExperienceCatalog, pathExperienceCatalog } from '../shared/pathExperiences.js';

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

/* ---------- 经来源核验的结构化经历 ----------
 *
 * sourceKind 明确来源性质，避免把官方指引或媒体采访伪装成个人自述。
 * 经验只复述来源明确陈述的过程；是否符合资格一律回到 official.sourceUrl 核对。
 */

const SOURCE_CHECKED_ON = '2026-12-04';

export const experiences = [
  {
    ...pathExperienceCatalog.study.source,
    policyId: 'study',
    stage: 'prepare',
    author: { background: '香港入境事务处 · 来港就读入境指南（中文版）', postedAt: '', platform: '政府网站' },
    situation: '入境指南列出来港就读的申请条件、申请人和保证人应提供的文件，以及递交申请的方式。',
    actions: [
      '核对录取文件、旅行证件、经济证明和保证人应提供的资料',
      '按入境指南选择网上申请，或使用适用的纸本表格及递交渠道',
      '获发电子签证后下载留存，按自身情况核对适用的赴港证件'
    ],
    outcome: '该来源为办理指南，没有把任何单一申请人的结果作为保证。',
    dimensions: { goal: 'study', gradStage: 'future', jobStage: 'no' },
    differences: ['申请资格及文件因国籍、居民身份及课程而异', '院校材料清单及保证人安排仍应以学校和入境处通知为准'],
    official: { policyId: 'study', label: '学生签证官方要求', sourceUrl: 'https://www.immd.gov.hk/hks/services/visas/study.html' },
    verifiedOn: SOURCE_CHECKED_ON,
    stillApplicable: true,
    isSample: false
  },
  {
    ...pathExperienceCatalog.iang.source,
    policyId: 'iang',
    stage: 'apply',
    sourceKind: '个人经历分享',
    author: { background: 'IANG 主申请人及受养人申请人；原帖未披露学历与行业', postedAt: '约 2015', platform: '寄托家园论坛' },
    situation: '作者办理 IANG 及受养人手续时，因事前未准备财务和住址证明而被要求补交。',
    actions: [
      '按现场要求补交财务证明和住址证明',
      '保留补件回执，并留意申请所留邮箱的领取通知',
      '若涉及受养人，单独核对家庭关系、经济与住址材料要求'
    ],
    outcome: '原帖记录作者补件后收到领取通知；这只是其个案过程，并不代表相同结果或时长。',
    dimensions: { goal: 'stay' },
    differences: ['该记录同时涉及受养人；单独申请 IANG 的材料和处理路径可能不同', '帖子发布时间较早，现行资格和递交方式须以官方页面为准'],
    official: { policyId: 'iang', label: 'IANG 官方申请要求', sourceUrl: 'https://www.immd.gov.hk/hks/services/visas/IANG.html' },
    verifiedOn: SOURCE_CHECKED_ON,
    stillApplicable: true,
    isSample: false
  },
  {
    ...pathExperienceCatalog.gep.source,
    policyId: 'gep',
    stage: 'apply',
    author: { background: '香港入境事务处 · 一般就业政策官方页面', postedAt: '', platform: '政府网站' },
    situation: '来源不是个人案例，而是说明已获香港聘用的申请人与雇主可依官方渠道递交申请。',
    actions: [
      '先让雇主与申请人分别核对职位、资格、聘用条件及所需证明',
      '使用官方网上服务递交，并保留申请与付款记录',
      '获批并完成付款后，按官方说明下载或打印电子签证'
    ],
    outcome: '官方指引不提供个人获批案例；任何申请仍按个案审核。',
    dimensions: { goal: 'work', jobStage: 'yes' },
    differences: ['这是一份官方流程参考，不是与某位申请人完全相同的经历', '内地中国居民通常应核对输入内地人才计划，而非直接照搬一般就业政策'],
    official: { policyId: 'gep', label: '一般就业政策官方要求', sourceUrl: 'https://www.immd.gov.hk/hks/services/visas/GEP.html' },
    verifiedOn: SOURCE_CHECKED_ON,
    stillApplicable: true,
    isSample: false
  },
  {
    ...pathExperienceCatalog.asmtp.source,
    policyId: 'asmtp',
    stage: 'apply',
    sourceKind: '个人经历分享',
    author: { background: '内地申请人 · 首次以输入内地人才计划赴港工作', postedAt: '约 2016', platform: '寄托家园论坛' },
    situation: '作者因网上信息零散，整理了从获得香港工作机会到由公司递交申请后的个人办理过程。',
    actions: [
      '与公司确认由谁递交及后续补件的收件邮箱',
      '递交后留意档案编号，并只通过官方渠道查询申请状态',
      '把补件、时间线和雇主沟通记录集中保存，便于回应后续要求'
    ],
    outcome: '原帖提供了一次个人流程回顾；文中提到的旧时长不能用于预测当前审批。',
    dimensions: { goal: 'work', jobStage: 'yes' },
    differences: ['作者的雇主、行业与递交年份未必和你一致', '该帖发布较早，当前材料和电子签证流程以官方页面为准'],
    official: { policyId: 'asmtp', label: '输入内地人才计划官方要求', sourceUrl: 'https://www.immd.gov.hk/hks/services/visas/ASMTP.html' },
    verifiedOn: SOURCE_CHECKED_ON,
    stillApplicable: true,
    isSample: false
  },
  {
    ...pathExperienceCatalog.ttps.source,
    policyId: 'ttps',
    stage: 'jobsearch',
    sourceKind: '新闻采访',
    author: { background: '受访者 Zhang Guangwei · 应届毕业生，赴港从事软件开发', postedAt: '2023-11', platform: 'Associated Press 采访' },
    situation: '报道采访了一位高才通持有人：他在内地多个工作机会与赴港软件开发岗位之间作出选择。',
    actions: [
      '把是否赴港与实际岗位、工作安排和个人生活目标一起比较',
      '在获得具体岗位后，再评估通勤、社交和生活节奏是否符合预期',
      '将签证资格与持续求职、职业发展分开规划，不把个人案例当作资格判断'
    ],
    outcome: '报道记录其在香港担任软件开发人员的经历；这不代表其他行业的求职难度或结果。',
    dimensions: { goal: 'work', education: 'bachelor', jobStage: 'no' },
    differences: ['报道中的受访者为应届软件开发人员；你的院校资格、工作经验和行业可能不同', '高才通资格与后续是否获得工作是两件事，仍须分别核对'],
    official: { policyId: 'ttps', label: '高端人才通行证计划官方要求', sourceUrl: 'https://www.immd.gov.hk/hks/services/visas/TTPS.html' },
    verifiedOn: SOURCE_CHECKED_ON,
    stillApplicable: true,
    isSample: false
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

/**
 * 相似经历抽屉的轻量数据契约。
 *
 * 产品不再把旧的五层记录直接展示给用户：这些来源多数只能证明办理要点，
 * 未达到「可结构化验证的同路径个案」标准。因此明确标记 structuredAvailable=false，
 * 并仅返回关键词与可跳转的公开来源，避免长文本被误读为可照搬的结论。
 */
export function getExperienceOverview(policyId) {
  const { keywords } = getPathExperienceCatalog(policyId);
  const fallbackSources = experiences
    .filter((item) => item.policyId === policyId && item.sourceUrl)
    .slice(0, 3)
    .map((item) => ({
      id: item.id,
      title: item.title,
      url: item.sourceUrl,
      keywords: (item.keywords?.length ? item.keywords : keywords).slice(0, 3),
      sourceKind: item.sourceKind,
      platform: item.author?.platform || '',
      verifiedOn: item.verifiedOn
    }));

  return {
    structuredAvailable: false,
    keywords,
    fallbackSources
  };
}

/* 内容指纹：经验库一改这里就变，前端缓存随之失效 */
import { createHash } from 'node:crypto';
export const experiencesVersion = createHash('sha256')
  .update(JSON.stringify({ experiences, pathExperienceCatalog }))
  .digest('hex')
  .slice(0, 12);

export { verifiedOn };
