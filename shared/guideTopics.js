export const guideCategories = {
  arrival: '来港与续留',
  work: '工作与家庭',
  life: '出行与生活',
  routes: '更多入境路线'
};

export const guideTopics = {
  'arrival-permit': {
    category: 'arrival', phase: '出发前', title: '电子签证与赴港逗留签注',
    summary: '把香港的进入许可和内地的赴港证件放在同一张清单核对。',
    checks: [
      ['香港签发的许可', '查看批核信，按指引缴费及下载电子签证。'],
      ['从内地出发', '内地居民按就学、就业等事由，核对有效港澳通行证及赴港逗留（D）签注。']
    ],
    sources: [['香港入境处 · 电子签证', 'https://www.immd.gov.hk/hks/e-visa.html'], ['国家移民管理局 · 港澳通行证及签注', 'https://s.nia.gov.cn/mps/mbbszy/jmwlgaot/201903/t20190316_1024.html']]
  },
  'hong-kong-id': {
    category: 'arrival', phase: '抵港后', title: '登记香港身份证',
    summary: '获准逗留超过 180 天的新抵港人士，核对是否需要登记。',
    checks: [
      ['谁要办理', '年满 11 岁且获准在港逗留超过 180 天的新抵港人士。'],
      ['何时办理', '抵港后 30 天内登记。可查看预约及应带证件。']
    ],
    sources: [['香港入境处 · 登记香港身份证', 'https://www.immd.gov.hk/hkt/services/hkid/reg_replace.html'], ['香港政府 · 预约登记身份证', 'https://www.gov.hk/icbooking']]
  },
  'student-renewal': {
    category: 'arrival', phase: '到期前', title: '学生延长逗留',
    summary: '学业尚未结束时，核对获准逗留期限和续签窗口。',
    checks: [['何时申请', '有需要继续在港就读的学生，可在逗留期限届满前四星期内申请。'], ['准备资料', '核对旅行证件、在学情况及院校所需协助。']],
    sources: [['香港入境处 · 来港就读及延长逗留', 'https://www.immd.gov.hk/hks/services/visas/study.html']]
  },
  'student-work': {
    category: 'arrival', phase: '在学期间', title: '学生实习及兼职',
    summary: '按课程和「不反对通知书」核对可从事的工作。',
    checks: [['查看通知书', '核对适用的就业条件、有效期和就读课程。'], ['在接受工作前', '按实际实习或兼职安排，向院校或香港入境处核对。']],
    sources: [['香港入境处 · 就读常见问题', 'https://www.immd.gov.hk/hks/faq/imm-policy-study.html']]
  },
  'employment-changes': {
    category: 'arrival', phase: '换工作或到期前', title: '更换雇主与工作续签',
    summary: '先看逗留条件，再判断换工作或留港要办什么。',
    checks: [['受指定雇佣条件限制', '按一般就业政策或输入内地人才计划的规定，核对是否须先获准才可转职。'], ['IANG 持有人', '仅受逗留期限限制的人士，可在获准期间更换工作。续签另须核对。']],
    sources: [['香港入境处 · 专业人士就业指引', 'https://www.immd.gov.hk/pdforms/ID%28C%29991.pdf'], ['香港入境处 · IANG', 'https://www.immd.gov.hk/hks/services/visas/IANG.html']]
  },
  'permanent': {
    category: 'arrival', phase: '长期居港', title: '核实香港永久居民资格',
    summary: '查看通常居住要求及可用于证明在港居住的文件。',
    checks: [['适用类别', '按国籍及现有居留身份查看官方条件。'], ['准备证明', '可查看官方列举的学校、工作和在港居住文件。']],
    sources: [['香港入境处 · 申请居留权', 'https://www.immd.gov.hk/hks/services/right-of-abode-in-hksar/apply.html']]
  },
  'mpf': {
    category: 'work', phase: '入职后', title: '强积金与工伤保障',
    summary: '问清雇主如何安排强积金和雇员补偿保险。',
    checks: [['强积金登记', '向雇主核对是否需要登记、登记期限及是否适用来港工作人士豁免。'], ['工伤保障', '向雇主确认雇员补偿保险安排。']],
    sources: [['积金局 · 强积金涵盖范围', 'https://www.mpfa.org.hk/mpf-system/mpf-coverage'], ['劳工处 · 雇员补偿', 'https://www.labour.gov.hk/tc/faq/cap282a_whole.htm']]
  },
  'tax': {
    category: 'work', phase: '入职及离港', title: '薪俸税及离港清税',
    summary: '了解首次报税，以及符合条件时离港前要办的事。',
    checks: [['在港受雇', '保留薪金、雇主和报税资料，按税务局指引申报。'], ['准备离港', '核对自己和雇主是否须通知税务局并办理清税。']],
    sources: [
      ['香港税务局 · 就应课税事项通知税务局', 'https://www.ird.gov.hk/chs/tax/noc.htm'],
      ['香港税务局 · 离港清税', 'https://www.ird.gov.hk/chs/tax/ind_twl.htm']
    ]
  },
  'dependants': {
    category: 'work', phase: '家人来港', title: '受养人来港居留与就学',
    summary: '核对伴侣和孩子来港，以及在港就学或就业的条件。',
    checks: [['家庭成员来港', '按主申请人的入境路线和亲属关系，核对可申请的类别。'], ['家人就学或就业', '查看受养人的逗留条件及适用的学校学位安排。']],
    sources: [['香港入境处 · 受养人', 'https://www.immd.gov.hk/hks/services/visas/residence_as_dependant.html'], ['香港教育局 · 学位安排', 'https://www.edb.gov.hk/tc/student-parents/placement-assistance/about-placement-assistance/faq.html']]
  },
  'health': {
    category: 'life', phase: '在港生活', title: '公营医疗收费资格',
    summary: '看病前核对香港身份证及适用的有效逗留许可。',
    checks: [['如何核对', '查看医管局的符合资格人士定义。凭入境或逗留许可获得香港身份证的人士，还须核对许可是否有效。']],
    sources: [['香港医管局 · 收费资格', 'https://www.ha.org.hk/HAConnect/zh/FeesAndCharges/Info/1']]
  },
  'taiwan': {
    category: 'life', phase: '出行办证', title: '从香港赴台湾旅游',
    summary: '持内地证件在港读书或工作，按你在香港的身份找申请渠道。',
    task: '核对入台证及旅行证件',
    checks: [
      ['在香港读书的留学生', '核对学生签证有效期、近 3 个月在学证明，以及旅行证件与回港签注。'],
      ['在港工作满 1 年且有在职证明', '核对工作签证、在职证明、出入境记录和工作许可。'],
      ['在港依亲居留', '核对依亲居留证明，以及等值新台币 10 万元的存款证明。'],
      ['持香港永久居民身份证', '核对永久居民身份，选择港澳居民网签或旅居港澳申请渠道。'],
      ['从中国内地直接出发', '核对大陆居民往来台湾通行证及相应签注，按出行事由确认可办理渠道。']
    ],
    sources: [
      ['台湾移民署 · 旅居港澳申请须知', 'https://www.immigration.gov.tw/5382/5385/7244/7250/7257/7266/36084/'],
      ['台湾移民署 · 港澳居民赴台', 'https://www.immigration.gov.tw/5382/5385/12162/12209/55584/'],
      ['国家移民管理局 · 往来台湾通行证', 'https://www.nia.gov.cn/n741445/n741604/n1787214/c1791051/content.html']
    ]
  },
  'macau': {
    category: 'life', phase: '出行办证', title: '从香港去澳门及回港',
    summary: '按所持证件分别核对入澳和返回香港的条件。',
    checks: [['赴澳', '内地居民持港澳通行证赴澳，核对有效赴澳签注。'], ['回港', '核对返回香港所需旅行证件及有效获准逗留期限。']],
    sources: [['澳门政府 · 非澳门居民出入境', 'https://www.gov.mo/zh-hans/services/ps-1474/ps-1474b/'], ['香港入境处 · 回港逗留', 'https://www.immd.gov.hk/hks/services/visas/re_entry_into_HK.html']]
  },
  'japan': {
    category: 'life', phase: '出行办证', title: '在香港申请日本旅游签证',
    summary: '查看所持护照和居住情况是否符合在港递交的条件。',
    checks: [['选择申请方式', '按护照、居住地和访问目的，核对电子签证或其他递交渠道。']],
    sources: [
      ['日本驻港总领事馆 · 在港申请电子签证', 'https://www.hk.emb-japan.go.jp/itpr_zh/evisa.html'],
      ['日本外务省 · 电子签证适用地区及申请方式', 'https://www.mofa.go.jp/j_info/visit/visa/visaonline.html']
    ]
  },
  'driving': {
    category: 'life', phase: '在港生活', title: '免试申领香港驾驶执照',
    summary: '已有外地驾照时，核对免试签发资格和预约方式。',
    checks: [['核对驾驶执照', '查看发证地、执照种类、有效期和其他申请条件。'], ['递交前预约', '查看运输署的指定预约系统及所需文件。']],
    sources: [['香港运输署 · 香港以外驾照持有人', 'https://www.td.gov.hk/sc/public_services/licences_and_permits/driving_licences/how_to_apply_for_a_driving_licence/driving_in_hong_kong_for_overseas_driving_licence_/']]
  },
  'qmas': {
    category: 'routes', phase: '待核对', title: '优秀人才入境计划（优才）',
    summary: '想在来港前了解人才入境选择，可以先核对官方评核要求。',
    checks: [['查看申请条件', '核对基本资格及适用评核方式，再准备相关证明。']],
    sources: [['香港入境处 · 优秀人才入境计划', 'https://www.immd.gov.hk/hks/services/visas/quality_migrant_admission_scheme.html']]
  },
  'techtas': {
    category: 'routes', phase: '待核对', title: '科技人才入境计划',
    summary: '拟来港从事研发工作时，核对雇主和职位条件。',
    checks: [['向雇主核对', '确认公司获批配额的情况及职位所列的具体条件。']],
    sources: [['香港入境处 · 科技人才入境计划', 'https://www.immd.gov.hk/hks/services/visas/TECHTAS.html']]
  },
  'technical': {
    category: 'routes', phase: '待核对', title: '就业入境计划 · 技术专才类别',
    summary: '按指定技术工种核对学历、经验及适用的本地执业资格。',
    checks: [['查看工种要求', '先查目标工种是否列在技术专才清单内，再核对该工种的条件。']],
    sources: [['香港入境处 · 技术专才类别', 'https://www.immd.gov.hk/hks/services/visas/TPStream.html']]
  },
  'vocational': {
    category: 'routes', phase: '待核对', title: '职专毕业生留港计划',
    summary: '指定职业训练局课程的非本地毕业生，可核对留港安排。',
    checks: [['向院校核对', '确定入学学年、课程和毕业时间是否符合官方指引。']],
    sources: [['香港入境处 · 职专毕业生留港计划', 'https://www.immd.gov.hk/hks/services/visas/vpas.html']]
  }
};

const identityCard = 'hong-kong-id';
const legacyGuideTasks = { 'study-idcard': identityCard };

// Long-form chapters share the guide-to-plan flow without adding duplicate directory cards.
const longGuideTopics = {
  'cross-border-transport': {
    category: 'life', phase: '出发前', title: '安排跨境交通',
    summary: '核对出发地、口岸、交通方式及通关时间。',
    checks: [['选择交通', '按出发地选择高铁、陆路、大桥或渡轮。'], ['出发前核对', '查看官方公布的班次与口岸开放时间。']],
    sources: [['香港入境处 · 管制站地点及开放时间', 'https://www.immd.gov.hk/hks/contactus/control_points.html']]
  },
  'travel-preparation': {
    category: 'life', phase: '出发前', title: '准备来港旅行',
    summary: '核对旅行证件、入境安排、回程与在港交通。',
    checks: [['证件与行程', '核对有效旅行证件、入境安排与回程。'], ['在港交通', '查看八达通及当地公共交通的使用方式。']],
    sources: [['香港特区政府驻沪办 · 旅游在香港', 'https://www.sheto.gov.hk/sc/about-hk/travelling-hk.html']]
  },
  'student-visa-materials': {
    category: 'arrival', phase: '递交前', title: '准备学生签证材料',
    summary: '对照院校与入境处要求准备录取信、旅行证件、经济证明及保证人资料。',
    checks: [['材料准备', '核对院校及入境处公布的所需文件。'], ['递交申请', '按官方网上申请指引办理。']],
    sources: [['香港政府 · 网上申请来港就读', 'https://www.gov.hk/sc/nonresidents/visarequire/visasentrypermits/applystudy.htm']]
  }
};

export function getGuideTopic(id) {
  if (typeof id !== 'string') return null;
  if (Object.prototype.hasOwnProperty.call(guideTopics, id)) return guideTopics[id];
  return Object.prototype.hasOwnProperty.call(longGuideTopics, id) ? longGuideTopics[id] : null;
}

export function guideForTaskKey(key) {
  return typeof key === 'string' && Object.prototype.hasOwnProperty.call(legacyGuideTasks, key) ? legacyGuideTasks[key] : null;
}

export function guideIdForPlanItem(item) {
  const guideId = item.source?.guideId;
  return getGuideTopic(guideId) ? guideId : guideForTaskKey(item.source?.key);
}

export function guidePath({ category, topic } = {}) {
  const query = new URLSearchParams();
  const group = getGuideTopic(topic)?.category || category;
  if (group) query.set('category', group);
  if (topic) query.set('topic', topic);
  const search = query.toString();
  return search ? '/guides?' + search : '/guides';
}

const nextGuidesByPolicy = {
  study: ['arrival-permit', identityCard, 'student-renewal'],
  iang: ['arrival-permit', 'employment-changes', 'mpf'],
  asmtp: [identityCard, 'mpf', 'employment-changes'],
  gep: [identityCard, 'mpf', 'employment-changes'],
  ttps: ['arrival-permit', identityCard, 'mpf']
};

export function recommendedGuideIds(policyId) {
  return Object.prototype.hasOwnProperty.call(nextGuidesByPolicy, policyId) ? nextGuidesByPolicy[policyId] : [];
}
