import { policies } from './policies.js';

const aliasesById = {
  study: ['学生签证', '學生簽證', '学生签', '學生簽', '来港就读签证', '來港就讀簽證', '就读签证', '就讀簽證', 'student visa', 'entry permit for study'],
  iang: ['IANG', '毕业后留港', '畢業後留港', '畢業留港', '非本地畢業生留港', '非本地毕业生留港', 'immigration arrangements for non-local graduates'],
  gep: ['GEP', '一般就業政策', 'general employment policy'],
  asmtp: ['ASMTP', '輸入內地人才計劃', '内地专才', '內地專才', 'admission scheme for mainland talents and professionals'],
  ttps: ['TTPS', '高才通', '高端人才通行證計劃', 'top talent pass scheme']
};

const policyById = new Map(policies.map(policy => [policy.id, policy]));
const normalize = text => text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
const compact = text => normalize(text).replace(/[\s\p{P}]/gu, '');
const policyNames = policies.map(policy => {
  const names = [policy.name, policy.short, ...(aliasesById[policy.id] || [])].filter(Boolean).map(normalize);
  return {
    id: policy.id,
    names,
    mentions: names.map(name => /^[a-z]/.test(name)
      ? new RegExp('(?:^|[^a-z0-9])' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?=$|[^a-z0-9])', 'i')
      : compact(name))
  };
});

const reference = /[这這那](?:一)?[个個条條项項类類种種份]|(?:[这這那]|它)[呢吗嗎呀啊]|\b(?:this|that) (?:one|policy|route|scheme)\b/i;
const shortFollowUp = /^(?:那)?(?:[这這那](?:一)?[个個条條项項类類种種份]|[这這那]|它|然后|然後|接下来|接下來|还有|還有|另外|之后|之後|再呢|thisone|thatone|whataboutthis|whataboutthat)(?:呢|嘛|吗|嗎|呀|啊)?$/i;
const policyQuestion = /材料|文件|申请条件|申請條件|资格|資格|怎么办|怎麼辦|办理|辦理|申请|申請|续签|續簽|审批|審批|流程|步骤|步驟|多久|费用|費用|下一步|\b(?:documents|requirements|eligibility|apply|renew|processing time)\b/i;
const overviewQuestion = /(?:我[^？?。]{0,11})?(?:有哪些|哪些|哪几[条项个]|哪幾[條項個])[^？?。]{0,12}(?:政策|路线|路線|路径|路徑|签证|簽證)|\b(?:what|which) (?:visa|policy|immigration) (?:options|routes|schemes)\b/i;
const productQuestion = /(?:[这這那](?:一)?[个個项項])?(?:网站|網站|网页|網頁|邮箱|郵箱|助手|按钮|按鈕|页面|頁面|待办|待辦).{0,10}(?:怎[么麼]|如何|在哪|怎么用)|(?:怎[么麼]|如何).{0,10}(?:连接|連接).{0,6}(?:Outlook|邮箱|郵箱)/i;

function knownIds(ids) {
  return Array.isArray(ids) ? [...new Set(ids.filter(id => policyById.has(id)))] : [];
}

export function resolveAssistantContext(question, context, savedPlan) {
  const text = normalize(question);
  const combined = compact(text);
  const named = policyNames.filter(policy => policy.mentions.some(alias =>
    typeof alias === 'string' ? combined.includes(alias) : alias.test(text)
  ));
  const policyIds = named.map(policy => policy.id);
  const previousQuestion = typeof context?.previous?.question === 'string' ? context.previous.question.trim().slice(0, 600) : '';
  const previousIds = knownIds(context?.previous?.policyIds);
  const nameReply = combined.replace(/^(?:我[问問]的是|我[选選]|[选選]|是)/u, '').replace(/(?:[那这這][个個条條项項])?吧?$/u, '');
  const namedOnly = named.length === 1 && named[0].names.some(name => compact(name) === nameReply);
  const reuseQuestion = Boolean(previousQuestion && (shortFollowUp.test(combined) || (context?.previous?.needsPolicy === true && namedOnly)));

  const planIds = knownIds(Array.isArray(savedPlan?.policies) ? savedPlan.policies.map(policy => policy?.id) : []);
  const candidates = context?.page === 'plan' ? planIds : context?.page === 'match' ? knownIds(context.candidatePolicyIds) : [];
  const currentId = context?.page === 'detail' && policyById.has(context.policyId)
    ? context.policyId
    : context?.page === 'plan' && planIds.includes(context.policyId) ? context.policyId : null;
  const currentOrOnly = currentId || (candidates.length === 1 ? candidates[0] : null);

  if (named.length) {
    if (currentOrOnly && !policyIds.includes(currentOrOnly) && named.length === 1
        && reference.test(text) && /区别|區別|差别|差別|对比|對比|比较|比較|相比|\bvs\.?\b|\bdifference\b/i.test(text)) {
      policyIds.unshift(currentOrOnly);
    }
    return { policies: policyIds.map(id => policyById.get(id)), reuseQuestion, previousQuestion };
  }
  const refersToPolicy = reference.test(text) || shortFollowUp.test(combined);
  if (productQuestion.test(text) || (!refersToPolicy && overviewQuestion.test(text))) return { policies: [], reuseQuestion: false };
  if (currentOrOnly) return { policies: [policyById.get(currentOrOnly)], reuseQuestion, previousQuestion };

  if (refersToPolicy || policyQuestion.test(text)) {
    const lastPolicy = previousIds.length === 1 && (!candidates.length || candidates.includes(previousIds[0])) ? previousIds[0] : null;
    if (lastPolicy) return { policies: [policyById.get(lastPolicy)], reuseQuestion, previousQuestion };
    const options = (candidates.length ? candidates : previousIds).map(id => policyById.get(id).short);
    if (options.length > 1 || refersToPolicy) {
      const clarification = options.length > 1
        ? `你指的是哪条政策？可以回复${options.map(name => `「${name}」`).join('、')}中的一项。`
        : '你指的是哪条政策？请告诉我政策名称。';
      return { policies: [], clarification, reuseQuestion, previousQuestion };
    }
  }
  return { policies: [], reuseQuestion, previousQuestion };
}
