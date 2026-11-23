import { createHash } from 'node:crypto';

export const verifiedOn = '2026-11-19';

export const policies = [
  {
    id: 'study', name: '来港就读签证／进入许可', short: '来港读书', category: '学习',
    blurb: '适用于来港修读课程的非本地学生。',
    source: 'https://www.immd.gov.hk/hks/services/visas/study.html',
    official: '香港入境事务处 · 学生', effectiveFrom: null, effectiveNote: '以入境处网页现行申请资格为准',
    facts: ['本版筛选全日制经本地评审的本地专上课程。', '申请人须获录取，并能负担在港学费、生活费及住宿费。', '申请须有在港保证人；院校可担任保证人。', '部分国籍与居民身份有额外限制。'],
    next: ['核对录取课程是否属于合资格课程', '与录取院校确认在港保证人安排', '准备录取信、旅行证件及经济证明，并按官方指引递交申请'],
    materials: ['院校录取信', '有效旅行证件', '经济状况证明', '保证人资料'],
    relatedExperiences: []
  },
  {
    id: 'iang', name: '非本地毕业生留港／回港就业安排', short: 'IANG 毕业留港', category: '毕业留港',
    blurb: '适用于在香港取得学士或以上学历的非本地毕业生。',
    source: 'https://www.immd.gov.hk/hks/services/visas/IANG.html',
    official: '香港入境事务处 · IANG', effectiveFrom: null, effectiveNote: '毕业日期以毕业证书所载日期为准',
    facts: ['非本地学生须取得香港认可院校全日制经本地评审课程的学士或以上学历，或符合特定资历架构要求。', '毕业证书日期起六个月内申请属于应届类别，申请时无需先获聘用。', '超过六个月属于非应届类别，须先获聘用；工作通常由学位持有人担任且薪酬达市场水平。', '部分国籍不适用或须满足特别课程条件。'],
    next: ['向院校确认课程及学历符合 IANG 定义', '核对毕业证书日期：六个月内申请无需先有聘用', '准备毕业证明、旅行证件；非应届毕业生另备聘用文件'],
    materials: ['毕业证书或院校毕业证明', '有效旅行证件', '香港身份证（如有）', '聘用证明（非应届毕业生）'],
    relatedExperiences: []
  },
  {
    id: 'gep', name: '一般就业政策', short: '一般就业政策', category: '来港工作',
    blurb: '适用于已获香港聘用、从事本地难以招聘人手的职位的海外专业人士。',
    source: 'https://www.immd.gov.hk/hks/services/visas/GEP.html',
    official: '香港入境事务处 · 一般就业政策', effectiveFrom: null, effectiveNote: '内地中国居民通常应查输入内地人才计划；海外居住的中国公民有特定例外',
    facts: ['申请人通常须有相关学士学位；具备可证明的专业能力或经验也可能获考虑。', '须有确实聘用，工作与学历或经验有关、不能轻易由本地人担任，薪酬与市场水平大致相同。', '内地中国居民通常应查看输入内地人才计划；海外居住中国公民有特定例外。'],
    next: ['请雇主确认职位空缺、工作内容及聘用条件', '核对工作是否与学历或经验相关、薪酬是否符合市场水平', '由申请人与雇主准备官方列明的文件并网上申请'],
    materials: ['雇佣合约或聘书', '学历及工作证明', '有效旅行证件', '雇主公司文件'],
    relatedExperiences: []
  },
  {
    id: 'asmtp', name: '输入内地人才计划', short: '输入内地人才计划', category: '来港工作',
    blurb: '适用于已获香港聘用的内地中国居民专业人士。',
    source: 'https://www.immd.gov.hk/hks/services/visas/ASMTP.html',
    official: '香港入境事务处 · 输入内地人才计划', effectiveFrom: null, effectiveNote: '本版只筛选专业人士类别；技术专才类别未纳入',
    facts: ['本版只筛选内地中国居民的专业人士类别。', '通常须有相关学士学位，具备可证明的专业能力或经验也可能获考虑。', '须有确实聘用，工作与学历或经验有关、不能轻易由本地人担任，薪酬与市场水平大致相同。'],
    next: ['与香港雇主核对职位空缺和聘用条件', '确认工作与学历或经验相关，薪酬达到市场水平', '准备聘书、学历工作证明及雇主文件，按官方渠道递交'],
    materials: ['雇佣合约或聘书', '学历及工作经验证明', '有效旅行证件或居民身份证', '雇主公司文件'],
    relatedExperiences: []
  },
  {
    id: 'ttps', name: '高端人才通行证计划', short: '高才通', category: '人才入境',
    blurb: '适用于高收入人士或合资格大学毕业生，申请时无需先有香港聘用。',
    source: 'https://www.immd.gov.hk/hks/services/visas/TTPS.html',
    official: '香港入境事务处 · 高端人才通行证计划', effectiveFrom: null, effectiveNote: 'B／C 类须核对合资格大学名单；C 类另受年度配额限制',
    facts: ['A 类：申请前一年全年收入达港币 250 万元或等值外币。', 'B 类：合资格大学颁授学士学位，且申请前五年内至少三年工作经验。', 'C 类：近五年取得合资格大学学士学位，工作经验少于三年；受年度配额限制，且不适用于特定香港本地学士毕业生。', '申请时无需先有香港工作。', '阿富汗、古巴、朝鲜国民不适用。'],
    next: ['按 A／B／C 类核对收入、大学名单或近五年工作经历', '准备收入或学士学位及工作经历证明', '查看官方最新名单与 C 类配额，再按官方渠道申请'],
    materials: ['有效旅行证件', 'A 类：上一年收入证明', 'B／C 类：学士学位及大学资格证明', 'B 类：近五年工作经验证明'],
    relatedExperiences: []
  }
];

/* 内容指纹：政策一改这里就变，前端与 CDN 的缓存随之失效 */
export const version = createHash('sha256').update(JSON.stringify(policies)).digest('hex').slice(0, 12);
