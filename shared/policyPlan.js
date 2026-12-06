// Use stable todo template keys to connect policies and preparation tasks.
// Stored match results use condition labels, including results from older sessions.
const checksByTask = {
  'study-school': ['已获香港院校录取'],
  'study-course': ['课程符合来港就读范围'],
  'study-sponsor': ['有在港保证人安排'],
  'study-financial': ['可提供经济能力证明'],
  'stay-proof': ['完成学业并取得毕业证书', '达到学士或以上相应学历要求'],
  'stay-date': ['毕业日期及六个月界线', '毕业后六个月内递交', '毕业超过六个月'],
  'stay-job': ['已有香港聘用通知'],
  'work-job': ['已有香港聘用通知'],
  'work-contract': ['工作与学历或经验相关', '薪酬福利达到市场水平', '职位不能轻易由本地人担任'],
  'work-talent': ['上一年收入达港币 250 万元', '持合资格大学颁授的学士学位', '近五年内至少三年工作经验', '学士学位在近五年取得', '近五年工作经验少于三年', '不属于被排除的香港本地学士毕业生', 'C 类年度配额仍有名额']
};

export function taskBelongsToPolicy(policyId, taskKey) {
  if (typeof taskKey !== 'string') return false;
  if (policyId === 'study') return taskKey.startsWith('study-');
  if (policyId === 'iang') return taskKey.startsWith('stay-');
  if (policyId === 'ttps') return taskKey === 'work-talent';
  return (policyId === 'gep' || policyId === 'asmtp') && taskKey.startsWith('work-') && taskKey !== 'work-talent';
}

export function isPolicyInPlan(policyId, plan) {
  const taskKeys = plan?.policyTaskKeys?.filter(key => taskBelongsToPolicy(policyId, key));
  if (!taskKeys?.length) return false;
  const savedKeys = new Set(plan.checklist?.filter(item => !item.source?.policyId || item.source.policyId === policyId)
    .map(item => item.source?.key));
  return taskKeys.every(key => savedKeys.has(key));
}

export function policyChecksForTask(policy, taskKey) {
  const labels = checksByTask[taskKey];
  if (!taskBelongsToPolicy(policy?.id, taskKey) || !labels) return [];
  return (policy.checks || []).flatMap((check, index) => labels.includes(check.label) ? [{ check, index }] : []);
}

export function policyPlanPath(policyId, taskKey) {
  const query = new URLSearchParams();
  query.set('policy', policyId);
  if (taskKey) query.set('task', taskKey);
  return '/plan?' + query.toString();
}
