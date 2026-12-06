/* 内容层：目标-条件映射、来港生活指南、待办模板。
   与界面代码分离维护：所有条目带官方来源与核对日期；未核实的地点/价格一律不写死。 */

import { isYes } from '../shared/answers.js';

export const contentVerifiedOn = '2026-11-20';

const permitService = 'https://s.nia.gov.cn/zwfwpt/';
const controlPoints = 'https://www.immd.gov.hk/hks/contactus/control_points.html';
const studentVisaApplication = 'https://www.gov.hk/sc/nonresidents/visarequire/visasentrypermits/applystudy.htm';

/* ---------- 目标定义（前端多选卡的唯一数据源） ---------- */

export const goals = [
  {
    id: 'permit', name: '办理港澳通行证及签注', short: '办证',
    desc: '先解决证件与签注，把来港的第一步走通',
    related: []
  },
  {
    id: 'study', name: '来港读书', short: '读书',
    desc: '找学校、办理学生签证，毕业后可衔接 IANG',
    related: ['stay']
  },
  {
    id: 'stay', name: '毕业后留港', short: '留港',
    desc: 'IANG 非本地毕业生留港／回港就业安排',
    related: ['study']
  },
  {
    id: 'work', name: '来港工作', short: '工作',
    desc: '找工作、核对就业或人才入境路径',
    related: []
  }
];

/* 「办理港澳通行证及签注」即原证件核对入口：作为目标选项（排第一）承载证件核对与办证待办 */

/* ---------- 目标 → 前置条件 → 所需材料 → 办理顺序（正式填问卷前的对应关系） ---------- */

export const goalMap = {
  permit: {
    name: '办理港澳通行证及签注',
    pre: [
      '仅适用于内地中国居民；非内地居民凭旅行证件入境，无需办理',
      '先区分：已持有通行证（核对签注有效）／未持有（先申领）',
      '签注类型与次数按户籍地与受理点规定选择'
    ],
    materials: ['居民身份证', '符合要求的证件照（按受理点规格）', '未满 18 岁需监护人陪同及关系证明', '换发补发时附原通行证（如有）'],
    order: ['在国家移民管理局政务服务平台在线预约', '本人到出入境管理窗口递交并采集指纹', '一并办理赴港签注', '出行前核对证件与签注有效期及剩余次数'],
    sources: [
      { name: '国家移民管理局政务服务平台', url: permitService }
    ],
    verifiedOn: '2026-12-04'
  },
  study: {
    name: '来港读书',
    pre: [
      '先区分：是否已获香港院校录取',
      '未获录取 → 先完成「找学校／取得录取」前置任务，不算走投无路',
      '课程须为全日制、经本地评审的本地专上课程'
    ],
    materials: ['院校录取信', '有效旅行证件', '经济状况证明', '保证人资料'],
    order: ['选校并递交申请', '取得录取', '确认保证人安排', '备齐材料递交学生签证申请', '抵港后按期办理身份证'],
    sources: [
      { name: '香港入境事务处 · 学生', url: 'https://www.immd.gov.hk/hks/services/visas/study.html' }
    ],
    verifiedOn: '2026-11-19'
  },
  stay: {
    name: '毕业后留港（IANG）',
    pre: [
      '先区分：毕业证书日期起 6 个月内（应届）还是超过 6 个月（非应届）',
      '应届：申请时无需先有聘用；非应届：须先获香港聘用',
      '前提：曾持学生签证在港修读认可课程；尚未在港读书 → 先叠加「来港读书」目标'
    ],
    materials: ['毕业证书或院校毕业证明', '有效旅行证件', '香港身份证（如有）', '聘用证明（非应届毕业生）'],
    order: ['核对毕业日期与六个月界线', '应届直接递交 / 非应届先取得聘用', '递交 IANG 申请'],
    sources: [
      { name: '香港入境事务处 · IANG', url: 'https://www.immd.gov.hk/hks/services/visas/IANG.html' }
    ],
    verifiedOn: '2026-11-19'
  },
  work: {
    name: '来港工作',
    pre: [
      '先区分：是否已有香港聘用',
      '内地中国居民 → 通常走「输入内地人才计划」；非内地居民 → 「一般就业政策」',
      '无聘用也可先核对「高才通」A/B/C 类资格'
    ],
    materials: ['雇佣合约或聘书', '学历及工作经验证明', '有效旅行证件或居民身份证', '雇主公司文件'],
    order: ['确认居民身份（区分适用路径）', '取得聘用 / 核对人才计划资格', '与雇主核对职位与薪酬条件', '备齐文件按官方渠道递交'],
    sources: [
      { name: '香港入境事务处 · 一般就业政策', url: 'https://www.immd.gov.hk/hks/services/visas/GEP.html' },
      { name: '香港入境事务处 · 输入内地人才计划', url: 'https://www.immd.gov.hk/hks/services/visas/ASMTP.html' },
      { name: '香港入境事务处 · 高端人才通行证计划', url: 'https://www.immd.gov.hk/hks/services/visas/TTPS.html' }
    ],
    verifiedOn: '2026-11-19'
  }
};

/* ---------- 待办模板（按目标；服务器按用户状态筛选后下发，完成状态单独保存） ---------- */

export const todoTemplates = {
  study: [
    { id: 'study-school', order: 1, title: '选定学校并取得录取', detail: '对比课程、学费与开课时间，向院校递交申请；录取是学生签证的前置条件。', when: (p) => p.admissionOffer !== 'yes' },
    { id: 'study-course', order: 2, title: '核对课程属于全日制经本地评审课程', detail: '向院校确认课程与颁授机构符合来港就读范围。', when: (p) => p.admissionOffer === 'yes' },
    { id: 'study-sponsor', order: 3, title: '确认在港保证人安排', detail: '录取院校通常可以担任保证人，提前与院校确认。', when: (p) => p.admissionOffer === 'yes' },
    { id: 'study-financial', order: 4, title: '准备经济证明', detail: '学费、生活费及住宿费的存款或资助证明，按院校与入境处要求准备。', when: (p) => p.admissionOffer === 'yes' },
    { id: 'study-submit', order: 5, title: '递交学生签证／进入许可申请', detail: '经入境处官方渠道递交，附录取信、旅行证件、经济证明与保证人资料。', when: (p) => p.admissionOffer === 'yes' },
    { id: 'study-idcard', order: 6, title: '抵港后按期登记身份证', detail: '年满 11 岁且获准逗留超过 180 天的新抵港人士，一般须在抵港后 30 天内登记（以入境处现行规定为准）。', when: () => true }
  ],
  stay: [
    { id: 'stay-proof', order: 1, title: '整理学历证明', detail: '整理学校出具的毕业或学位文件，核对文件名称及日期。', when: (p) => p.nonLocalStudent === 'yes' },
    { id: 'stay-date', order: 1, title: '核对毕业证书日期（六个月界线）', detail: '毕业证书日期起 6 个月内属应届，申请时无需先有聘用。', when: (p) => p.nonLocalStudent === 'yes' },
    { id: 'stay-job', order: 2, title: '求职并取得香港聘用', detail: '非应届毕业生（毕业超过 6 个月）须先获聘用，且薪酬须达市场水平。', when: (p) => p.nonLocalStudent === 'yes' && p.jobOffer !== 'yes' },
    { id: 'stay-submit', order: 3, title: '递交 IANG 申请', detail: '应届毕业生无需先有聘用；非应届附聘用证明递交。', when: (p) => p.nonLocalStudent === 'yes' }
  ],
  work: [
    { id: 'work-job', order: 1, title: '求职并取得香港聘用', detail: '一般就业政策与输入内地人才计划均须先有确实聘用；无聘用时可先核对高才通资格。', when: (p) => p.jobOffer !== 'yes' },
    { id: 'work-talent', order: 2, title: '核对高才通 A／B／C 类资格', detail: 'A 类按上年收入 250 万港元；B 类合资格大学学士＋近五年三年经验；C 类近五年毕业且经验少于三年（受配额限制）。', when: (p) => isYes(p.exploreTalent) },
    { id: 'work-contract', order: 3, title: '与雇主确认职位与薪酬条件', detail: '工作须与学历/经验相关、薪酬达市场水平、职位不易由本地人担任。', when: (p) => p.jobOffer === 'yes' },
    { id: 'work-submit', order: 4, title: '备齐文件按官方渠道递交', detail: '聘书、学历与工作经验证明、雇主公司文件；内地居民走输入内地人才计划，非内地居民走一般就业政策。', when: (p) => p.jobOffer === 'yes' }
  ],
  permit: [
    { id: 'permit-apply', order: 1, title: '申领往来港澳通行证', detail: '在国家移民管理局政务服务平台在线预约/填报，本人到出入境管理窗口递交并采集指纹。', when: (p) => p.residency === 'mainland' && p.permitHeld === 'no' },
    { id: 'permit-endorsement', order: 2, title: '办理赴港签注', detail: '首次申领或续签均在办理窗口/平台一并申请；签注类型与次数按官方公布选择。', when: (p) => p.residency === 'mainland' && (p.permitHeld === 'no' || p.permitEndorsement === 'no') }
  ]
};

/* ---------- 来港生活与旅行指南 ---------- */

// 坐标来自入境事务处在 CSDI 发布的人事登记办事处数据（WGS84）。
const officeMap = (latitude, longitude) =>
  `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=18/${latitude}/${longitude}`;

export const guides = {
  idCard: {
    title: '香港身份证办理指引',
    intro: '年满 11 岁且获准逗留超过 180 天的新抵港人士，须在抵港后 30 天内登记。年满 18 岁的儿童身份证持有人须换领成人身份证。首次申领须先预约。',
    timing: [
      '新抵港（获准逗留超过 180 天）：抵港后 30 天内登记',
      '年满 11 岁：登记身份证',
      '年满 18 岁：换领成人身份证'
    ],
    booking: {
      web: 'https://www.gov.hk/icbooking',
      phone: '2598 0888',
      note: '首次申领身份证须预约「一般人事登记服务」时段'
    },
    offices: [
      { name: '将军澳办事处（入境事务处总部）', address: '将军澳宝邑路61号入境事务处总部行政大楼3楼（登记）／1楼（领证）', mapUrl: officeMap(22.305628, 114.257306) },
      { name: '港岛办事处', address: '湾仔告士打道7号入境事务大楼8楼', mapUrl: officeMap(22.279789, 114.172972) },
      { name: '九龙办事处', address: '九龙深水埗长沙湾道303号长沙湾政府合署3楼（港铁深水埗站C1出口）', mapUrl: officeMap(22.331759, 114.160330) },
      { name: '屯门办事处', address: '屯门兆麟街19号屯门兆麟政府综合大楼3楼', mapUrl: officeMap(22.384555, 113.979212) },
      { name: '火炭办事处', address: '火炭乐景街2至18号银禧荟4楼405至407号舖位', mapUrl: officeMap(22.396447, 114.199628) },
      { name: '元朗办事处', address: '元朗桥乐坊2号元朗政府合署1楼', mapUrl: officeMap(22.445277, 114.027225) }
    ],
    mapQueryBase: 'https://www.openstreetmap.org/search?query=',
    sources: [
      { name: '入境事务处 · 人事登记办事处地址及办公时间', url: 'https://www.immd.gov.hk/hks/contactus/person-registration.html' },
      { name: '入境事务处 · 登记或补领香港身份证', url: 'https://www.immd.gov.hk/hks/services/hkid/reg_replace.html' }
    ],
    verifiedOn: '2026-12-04'
  },
  transport: {
    title: '内地 ⇄ 香港实用交通',
    intro: '按出发地与预算选择口岸与交通方式；票价、班次与通关时间以官方实时公布为准，本页不展示具体价格。',
    routes: [
      { name: '广深港高铁', desc: '内地城市直达香港西九龙站，实施一地两检。', source: { name: '运输署 · 前往香港西九龙站', url: 'https://www.td.gov.hk/sc/transport_in_hong_kong/land_based_cross_boundary_transport/access_to_hong_kong_west_kowloon_station/index.html' } },
      { name: '陆路口岸', desc: '罗湖、福田、深圳湾、皇岗、文锦渡、莲塘／香园围等口岸跨境巴士或接驳铁路，通关时间各不相同。', source: { name: '入境事务处 · 管制站地点及开放时间', url: controlPoints } },
      { name: '港珠澳大桥', desc: '穿梭巴士、跨境巴士或私家车经大桥往来珠海／澳门与香港。', source: { name: '入境事务处 · 管制站地点及开放时间', url: controlPoints } },
      { name: '渡轮', desc: '往来内地及澳门的客轮航线，班次与码头以营运方公布为准。', source: { name: '海事处 · 跨境客运码头', url: 'https://www.mardep.gov.hk/tc/public-services/port-services/terminal/index.html' } }
    ],
    notes: ['过关高峰期（节日前后）预留额外排队时间', '持访客身份入境须备回程安排，入境时可能被查问'],
    sources: [
      { name: '入境事务处 · 管制站地点及开放时间', url: controlPoints }
    ],
    verifiedOn: '2026-12-04'
  },
  permitInfo: {
    title: '港澳通行证与签注',
    intro: '内地居民往来香港须持有效的《往来港澳通行证》及签注；首次申领须本人到出入境管理窗口采集指纹，签注类型与次数按官方公布选择。',
    entry: [
      { name: '国家移民管理局政务服务平台（证件预约、进度查询）', url: permitService }
    ],
    notes: ['证件与签注有效期、签注剩余次数出发前须核对', '团队旅游／个人旅游等签注类型按户籍地与受理点规定执行'],
    sources: [
      { name: '国家移民管理局 · 往来港澳通行证和签注办事指南', url: 'https://s.nia.gov.cn/mps/mbbszy/jmwlgaot/201903/t20190316_1024.html' }
    ],
    verifiedOn: '2026-12-04'
  },
  travel: {
    title: '来港旅游准备',
    intro: '营业时间和票价以官方页面为准。',
    prep: [
      '证件：核对旅行证件／通行证及签注有效期',
      '入境：访客须有回程安排与足够旅费',
      '交通：八达通可用于港铁、巴士与渡轮'
    ],
    suggestions: [
      { name: '维多利亚港与天星小轮', desc: '经典海港景观；班次与票价以营运方公布为准。' },
      { name: '太平山顶', desc: '山顶缆车与凌霄阁观景；开放时间以官方页面为准。' },
      { name: '香港故宫文化博物馆 / M+ 博物馆（西九文化区）', desc: '开放时间与门票以博物馆官方页面为准。' },
      { name: '庙街及市区街区', desc: '夜市体验；店铺营业时间自行留意。' }
    ],
    sources: [
      { name: '香港特区政府驻沪办 · 旅游在香港', url: 'https://www.sheto.gov.hk/sc/about-hk/travelling-hk.html' },
      { name: '入境事务处 · 旅游及过境', url: 'https://www.immd.gov.hk/hks/faq/visit-transit.html' },
      { name: '入境事务处 · 内地居民赴港入境安排', url: 'https://www.immd.gov.hk/hks/services/visas/overseas-chinese-entry-arrangement.html' }
    ],
    verifiedOn: '2026-12-04'
  }
};

/* ---------- 学生签证 · 材料清单与填写模板（明确标注为准备辅助模板） ---------- */

export const studentVisaKit = {
  materials: ['院校录取信', '有效旅行证件（有效期须覆盖留港期间）', '经济状况证明', '保证人资料', '近期证件照（按入境处规格）'],
  templates: [
    {
      id: 'tpl-statement',
      title: '来港就读申请说明模板',
      note: '准备辅助模板，非官方表格；官方申请经入境处电子服务递交。',
      officialForm: studentVisaApplication,
      body: '本人（姓名）获（院校名称）录取修读（课程名称，全日制），修业期（起止年月）。来港目的为接受全职高等教育，学费及生活费用由（本人／家庭资助／奖学金）承担，每年约（金额）。在港住宿安排：（院校宿舍／自行租赁，地址）。本人承诺在港期间遵守香港法律及签证条件。'
    },
    {
      id: 'tpl-financial',
      title: '经济证明说明模板',
      note: '准备辅助模板，非官方表格；存款金额与形式按入境处及院校要求准备。',
      officialForm: studentVisaApplication,
      body: '本人／资助人（姓名）现持有（银行名称）存款（金额、币种），存期（起止日期），用于支付本人在港修读（课程名称）期间的学费及生活费。附上银行结单／存款证明原件以供核对。'
    }
  ]
};
