import { nationalityLabel } from '../../shared/nationalities.js';

export const initial = { intent:'', age:'', location:'', residency:'', nationality:'', nationalityGroup:'', hkStatus:'', education:'', nonLocalStudent:'', hkAccredited:'', courseYear:'', graduationDate:'', jobOffer:'', jobRelevant:'', jobDegreeLevel:'', marketSalary:'', localTalentGap:'', experienceYears:'', eligibleUniversity:'', recentBachelor:'', hkBachelor:'', income:'', admissionOffer:'', eligibleCourse:'', sponsor:'', financialProof:'', exploreTalent:false };

export const labels = {
  intent:{study:'来港读书',stay:'毕业后留港',work:'来港工作'}, location:{hk:'香港',mainland:'中国内地',overseas:'其他地区'}, residency:{mainland:'内地中国居民',nonmainland:'非内地居民',unknown:'不确定'},
  hkStatus:{student:'学生签证／进入许可',visitor:'访客',worker:'工作签证／进入许可',none:'目前没有',unknown:'不确定'}, education:{bachelor:'学士',master:'硕士',doctor:'博士',other:'其他',unknown:'不确定'},
  nationalityGroup:{regular:'中国籍或其他国籍',restricted:'阿富汗／古巴／朝鲜',special:'老挝／尼泊尔／越南',unknown:'不确定'},
  yesNo:{yes:'是',no:'否',unknown:'不确定'},
  income:{yes:'达到',no:'未达到',unknown:'不确定',declined:'暂不提供'}
};

export const statusText = {preliminary:'初步符合',needs_info:'需要补充信息',ineligible:'暂不符合'};
export const statusIcon = {preliminary:'✓',needs_info:'?',ineligible:'—'};
export const checkText = {met:'已满足',unknown:'待确认',unmet:'未满足'};

export const fieldNames = {age:'年龄',location:'目前所在地',residency:'居民身份',nationality:'国籍 / 地区',nationalityGroup:'国籍类别',hkStatus:'目前在港身份',education:'最高学历',nonLocalStudent:'非本地学生身份',hkAccredited:'香港认可课程',courseYear:'至少一个学年',graduationDate:'毕业日期',jobOffer:'香港聘用通知',jobRelevant:'工作与背景相关',jobDegreeLevel:'学位级别职位',marketSalary:'市场薪酬',localTalentGap:'本地招聘情况',experienceYears:'近五年工作经验',eligibleUniversity:'合资格大学学士学位',recentBachelor:'近五年学士毕业',hkBachelor:'香港本地学士课程',income:'上一年收入',admissionOffer:'香港院校录取',eligibleCourse:'合资格课程',sponsor:'在港保证人',financialProof:'经济证明'};

export const stepTitle = {intent:'你想在香港做什么？',basics:'先了解你的情况',study:'关于你的来港学习计划',education:'你的学历背景',graduate:'关于在港学习与毕业',work:'工作机会与经历',talent:'再看看人才计划',summary:'确认你的个人情况'};
export const stepSub = {intent:'选最接近当前目标的一项，之后可以修改。',basics:'这些信息用于区分适用的入境路径。',study:'先核对录取、课程和申请所需条件。',education:'我们只问与首批政策有关的学历信息。',graduate:'这会影响 IANG 应届与非应届类别。',work:'职位和聘用条件会影响就业政策。',talent:'高才通有几条不同路径，按你的情况核对。',summary:'确认后，系统会根据规则逐项核对。'};

export function stepsFor(p) {
  const steps = ['intent','basics'];
  if (p.intent === 'study') steps.push('study');
  else {
    steps.push('education');
    if (p.intent === 'stay' || p.hkStatus === 'student' || p.nonLocalStudent === 'yes') steps.push('graduate');
    steps.push('work');
    if (p.jobOffer !== 'yes' || p.exploreTalent) steps.push('talent');
  }
  return steps;
}

export function validate(current,p) {
  if(current==='intent'&&!p.intent)return '请选择你当前最想解决的目标。';
  if(current==='basics'){
    if(p.age && (!Number.isInteger(Number(p.age)) || Number(p.age)<16 || Number(p.age)>100)) return '请输入 16 至 100 岁之间的年龄。';
    if(!p.location||!p.residency||!p.nationality||!p.hkStatus) return '请完成所在地、居民身份、国籍/地区和在港身份。';
  }
  if(current==='graduate'&&p.graduationDate){
    const date=new Date(`${p.graduationDate}T00:00:00Z`);
    if(!/^\d{4}-\d{2}-\d{2}$/.test(p.graduationDate)||Number.isNaN(date.getTime())||date.toISOString().slice(0,10)!==p.graduationDate)return '请按 YYYY-MM-DD 填写有效的毕业日期。';
  }
  if(current==='work'&&p.experienceYears && (Number(p.experienceYears)<0||Number(p.experienceYears)>50))return '工作经验请输入 0 至 50 年。';
  return '';
}

export function summaryFields(p) {
  const out=[]; const add=(key,value,step)=>out.push({key,value,step});
  add('age',p.age?`${p.age} 岁`:'待确认','basics');add('location',labels.location[p.location]||'待确认','basics');add('residency',labels.residency[p.residency]||'待确认','basics');add('nationality',nationalityLabel(p.nationality)||labels.nationalityGroup[p.nationalityGroup]||'待确认','basics');add('hkStatus',labels.hkStatus[p.hkStatus]||'待确认','basics');
  if(p.intent==='study'){['admissionOffer','eligibleCourse','sponsor','financialProof'].forEach(k=>add(k,labels.yesNo[p[k]]||'待确认','study'));}
  else {add('education',labels.education[p.education]||'待确认','education');add('nonLocalStudent',labels.yesNo[p.nonLocalStudent]||'待确认','education');if(p.intent==='stay'||p.hkStatus==='student'||p.nonLocalStudent==='yes'){add('hkAccredited',labels.yesNo[p.hkAccredited]||'待确认','graduate');add('courseYear',labels.yesNo[p.courseYear]||'待确认','graduate');add('graduationDate',p.graduationDate||'待确认','graduate');}add('jobOffer',labels.yesNo[p.jobOffer]||'待确认','work');add('experienceYears',p.experienceYears!==''?`${p.experienceYears} 年`:'待确认','work');if(p.jobOffer==='yes'){add('jobRelevant',labels.yesNo[p.jobRelevant]||'待确认','work');if(p.intent==='stay'||p.nonLocalStudent==='yes')add('jobDegreeLevel',labels.yesNo[p.jobDegreeLevel]||'待确认','work');add('marketSalary',labels.yesNo[p.marketSalary]||'待确认','work');}if(p.jobOffer!=='yes'||p.exploreTalent){add('eligibleUniversity',labels.yesNo[p.eligibleUniversity]||'待确认','talent');add('income',labels.income[p.income]||'待确认','talent');}}
  return out;
}
