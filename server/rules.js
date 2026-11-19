import { policies, verifiedOn } from './policies.js';
import { nationalityGroupOf } from '../shared/nationalities.js';

const yes = (value) => value === 'yes' ? 'met' : value === 'no' ? 'unmet' : 'unknown';
const numberAtLeast = (value, minimum) => value === '' || value == null || !Number.isFinite(Number(value)) ? 'unknown' : Number(value) >= minimum ? 'met' : 'unmet';
const oneOf = (value, values) => !value || value === 'unknown' ? 'unknown' : values.includes(value) ? 'met' : 'unmet';
const degreeOrExperience = (value) => ['bachelor','master','doctor'].includes(value) ? 'met' : 'unknown';
const item = (label, status, detail) => ({ label, status, detail });
const overall = (checks) => checks.some(c => c.status === 'unmet') ? 'ineligible' : checks.some(c => c.status === 'unknown') ? 'needs_info' : 'preliminary';
const choose = (branches) => branches.sort((a,b) => ({preliminary:0,needs_info:1,ineligible:2}[a.status] - {preliminary:0,needs_info:1,ineligible:2}[b.status]))[0];
/* 国籍三态：由 ISO 3166-1 代码映射（旧会话回退到 nationalityGroup 字段） */
const natGroup = (p) => nationalityGroupOf(p);

function graduation(p) {
  if (!p.graduationDate) return 'unknown';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.graduationDate)) return 'unknown';
  const date = new Date(`${p.graduationDate}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0,10) !== p.graduationDate) return 'unknown';
  const now = new Date();
  if (date > now) return 'future';
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 6;
  const lastDay = new Date(Date.UTC(year,month+1,0)).getUTCDate();
  const anniversary = new Date(Date.UTC(year,month,Math.min(date.getUTCDate(),lastDay)));
  return now <= anniversary ? 'recent' : 'nonrecent';
}

function sharedEmployment(p) {
  return [
    item('已有香港聘用通知', yes(p.jobOffer), '须有确实聘用'),
    item('工作与学历或经验相关', yes(p.jobRelevant), '由职位内容及个人经历核对'),
    item('薪酬福利达到市场水平', yes(p.marketSalary), '需要与雇主及市场资料核对'),
    item('职位不能轻易由本地人担任', yes(p.localTalentGap), '通常需由雇主提供说明')
  ];
}

function evaluateStudy(p) {
  const g = natGroup(p);
  const checks = [
    item('国籍适用来港就读安排', g === 'restricted' ? 'unmet' : g === 'special' || g === 'unknown' ? 'unknown' : 'met', '老挝、尼泊尔、越南国民须核对特别课程范围'),
    item('已获香港院校录取', yes(p.admissionOffer), '须有院校录取信'),
    item('课程符合来港就读范围', yes(p.eligibleCourse), '本版仅筛选全日制经本地评审的本地专上课程'),
    item('有在港保证人安排', yes(p.sponsor), '通常可由录取院校担任'),
    item('可提供经济能力证明', yes(p.financialProof), '申请时须准备相关证明')
  ];
  if (p.age !== '' && p.age != null && Number(p.age) < 18) checks.push(item('未成年人在港监护安排','unknown','须按官方要求核对监护人授权及住宿安排'));
  return { checks, status: overall(checks), route: '来港就读' };
}

function evaluateIang(p) {
  const date = graduation(p);
  const g = natGroup(p);
  const base = [
    item('国籍适用 IANG', g === 'restricted' ? 'unmet' : g === 'special' || g === 'unknown' ? 'unknown' : 'met', '阿富汗、古巴、朝鲜国民不适用；老挝、尼泊尔、越南国民有特别课程要求'),
    item('曾持学生签证在港修读课程', yes(p.nonLocalStudent), '非本地学生身份'),
    item('香港认可院校的全日制经本地评审课程', yes(p.hkAccredited), '需向院校核对课程及颁授机构'),
    item('课程修业期不少于一个学年', yes(p.courseYear), '学士、硕士或博士学位课程须满足修业期要求'),
    item('达到学士或以上相应学历要求', degreeOrExperience(p.education), '其他符合资历架构要求的课程暂未纳入自动判断'),
    item('已毕业', date === 'unknown' ? 'unknown' : date === 'future' ? 'unmet' : 'met', '以毕业证书日期为准')
  ];
  if (date === 'recent') return { checks: [...base,item('毕业后六个月内递交', 'met', '应届毕业生申请时无需先有聘用')], route: '应届毕业生', status: overall(base) };
  if (date === 'nonrecent') {
    const checks = [...base,item('毕业超过六个月', 'met', '属于非应届毕业生'),item('已有香港聘用通知', yes(p.jobOffer), '非应届毕业生须先获聘用'),item('工作通常由学位持有人担任', yes(p.jobDegreeLevel), '须核对职位性质'),item('薪酬达到市场水平', yes(p.marketSalary), '须核对雇佣条件')];
    return { checks, route:'非应届毕业生', status: overall(checks) };
  }
  const checks = [...base,item('毕业日期及六个月界线', 'unknown', '填写毕业证书上的具体日期，以区分应届及非应届')];
  return { checks, route:'待确认毕业类别', status:overall(checks) };
}

function evaluateEmployment(p, mainland) {
  const resident = mainland ? oneOf(p.residency,['mainland']) : oneOf(p.residency,['nonmainland']);
  const checks = [item(mainland ? '属于内地中国居民' : '适用一般就业政策的非内地居民', resident, mainland ? '本版筛选输入内地人才计划专业人士类别' : '海外居住中国公民的例外情况请查看官方说明'),item('有相关学历或可证明的专业能力', degreeOrExperience(p.education), '非学位人士须按官方特别条款进一步核对'), ...sharedEmployment(p)];
  return { checks, status:overall(checks), route: mainland ? '专业人士类别' : '专业人士' };
}

function evaluateTtps(p) {
  const g = natGroup(p);
  const nationality = item('国籍适用高才通', g === 'restricted' ? 'unmet' : g === 'unknown' ? 'unknown' : 'met', '阿富汗、古巴、朝鲜国民不适用');
  /* 收入门槛改为选择题：达到→已满足，未达到→未满足，不确定/暂不提供→待确认 */
  const a = [nationality,item('上一年收入达港币 250 万元', yes(p.income), '或等值外币；须核对官方收入定义')];
  const degree = item('持合资格大学颁授的学士学位', yes(p.eligibleUniversity), '须按官方最新大学名单核实');
  const experience = item('近五年内至少三年工作经验', numberAtLeast(p.experienceYears,3), '请只计入近五年的经验');
  const b = [nationality,degree,experience];
  const recentDegree = item('学士学位在近五年取得', yes(p.recentBachelor), '以学士学位颁授日期核对');
  const under3 = item('近五年工作经验少于三年', p.experienceYears == null || p.experienceYears === '' ? 'unknown' : Number(p.experienceYears) < 3 ? 'met' : 'unmet');
  const noHkBachelor = item('不属于被排除的香港本地学士毕业生', p.hkBachelor === 'yes' ? 'unmet' : p.hkBachelor === 'no' ? 'met' : 'unknown', 'C 类不适用于在港修读全日制经本地评审学士课程的非本地学生');
  const c = [nationality,degree,recentDegree,under3,noHkBachelor,item('C 类年度配额仍有名额','unknown','配额须在申请时以官方公布为准')];
  const branches = [
    { route:'A 类 · 高收入', checks:a, status:overall(a) },
    { route:'B 类 · 学士学位及工作经验', checks:b, status:overall(b) },
    { route:'C 类 · 近期学士毕业', checks:c, status:overall(c) }
  ];
  return choose(branches);
}

const evaluators = {study:evaluateStudy,iang:evaluateIang,gep:p=>evaluateEmployment(p,false),asmtp:p=>evaluateEmployment(p,true),ttps:evaluateTtps};
const relevance = {study:['study'],stay:['iang','ttps','asmtp','gep'],work:['asmtp','gep','ttps','iang']};

function reason(policyId, result, p) {
  const firstUnknown = result.checks.find(c=>c.status==='unknown');
  const firstUnmet = result.checks.find(c=>c.status==='unmet');
  if (result.status === 'needs_info') return `${result.route}：还需确认「${firstUnknown?.label}」。`;
  if (result.status === 'ineligible') return `${result.route}：你填写的「${firstUnmet?.label}」暂未符合这一路径。`;
  const reasons = {
    study: '你已填写录取、课程、保证人及经济证明情况，可进一步准备申请文件。',
    iang: result.route === '应届毕业生' ? '你已毕业且仍在六个月内，这一路径申请时无需先有聘用。' : '你已毕业超过六个月，并填写了聘用及薪酬情况。',
    gep: '你已有香港聘用通知，且填写的职位与个人背景相符。',
    asmtp: '你属于内地中国居民，且已有香港聘用通知。',
    ttps: result.route.startsWith('A') ? '你填写的上一年收入达到 A 类门槛，无需先有香港聘用。' : '你填写的学士学位和近五年工作经历符合 B 类筛选条件。'
  };
  return reasons[policyId];
}

export function matchPolicies(profile) {
  const p = profile || {};
  const order = (relevance[p.intent] || relevance.work).filter(id => id !== 'iang' || p.intent === 'stay' || p.nonLocalStudent === 'yes' || p.hkStatus === 'student');
  return order.map((id,index) => {
    const policy = policies.find(x=>x.id===id);
    const result = evaluators[id](p);
    return { ...policy, ...result, reason:reason(id,result,p), verifiedOn, rank:index };
  }).sort((a,b)=> ({preliminary:0,needs_info:1,ineligible:2}[a.status]-{preliminary:0,needs_info:1,ineligible:2}[b.status]) || a.rank-b.rank);
}
