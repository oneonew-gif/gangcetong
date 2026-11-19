/* AI 业务封装：政策追问 + 自然语言填表。
   规则结论仍由服务端 /api/match 计算，这里只做解释与抽取，不改变任何资格判断。 */
import { getCloud, pickModel, describeLlmError } from './cloud.js';

const NO_MODEL = '当前应用还没有可用的 AI 模型';

function checksBrief(match) {
  if (!Array.isArray(match?.checks)) return [];
  return match.checks.slice(0, 12).map((c) => ({ label: String(c.label).slice(0, 70), status: c.status }));
}

export async function askPolicyStream({ policy, match, question, signal, onDelta }) {
  const model = await pickModel();
  if (!model) throw new Error(NO_MODEL);
  if (!policy) throw new Error('政策原文尚未加载完成，请稍后重试。');

  const system = `你是香港政策导航解释助手。只基于下列已核实的政策内容与规则结论回答；不可更改结论、编造条款或承诺申请成功。遇到待确认条件，优先提出一个具体补充问题。无法从资料确认时明确说需要查官方来源。回答简短、具体，使用简体中文。政策：${policy.name}。官方来源：${policy.source}。已核实内容：${policy.facts.join('；')}。申请下一步：${policy.next.join('；')}。材料：${policy.materials.join('；')}。规则结论：${String(match?.status || 'needs_info')}。逐项条件：${JSON.stringify(checksBrief(match))}。`;

  let text = '';
  try {
    for await (const chunk of getCloud().llm.chat.completions.create({
      model,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: String(question).slice(0, 600) }
      ],
      stream: true,
      temperature: 0.2,
      signal
    })) {
      const delta = chunk.choices?.[0]?.delta?.content;
      if (delta) { text += delta; onDelta(delta); }
    }
  } catch (error) {
    const message = describeLlmError(error);
    if (message) throw new Error(message);
    throw error;
  }
  if (!text.trim()) throw new Error('AI 未返回有效内容');
  return text;
}

/* 与规则引擎对齐的字段白名单；模型多给的字段一律丢弃，避免伪造条件 */
const parseFields = ['intent','age','location','residency','nationalityGroup','hkStatus','education','nonLocalStudent','hkAccredited','courseYear','graduationDate','jobOffer','experienceYears','income','admissionOffer'];
const choices = { intent:['study','stay','work'], location:['hk','mainland','overseas'], residency:['mainland','nonmainland'], nationalityGroup:['regular','restricted','special'], hkStatus:['student','visitor','worker','none'], education:['bachelor','master','doctor','other'] };

export async function parseProfileFromText(description, signal) {
  const model = await pickModel();
  if (!model) throw new Error(NO_MODEL);

  const system = `从用户描述中提取香港政策导航所需信息。仅返回 JSON 对象，不补猜；缺失字段省略。允许字段：${parseFields.join(', ')}。intent: study/stay/work；location: hk/mainland/overseas；residency: mainland/nonmainland；nationalityGroup: regular/restricted/special；hkStatus: student/visitor/worker/none；education: bachelor/master/doctor/other；yes/no 字段用字符串。income 用港币数值；graduationDate 只有明确日期时用 YYYY-MM-DD。不要给出资格结论。`;

  let raw = '';
  try {
    for await (const chunk of getCloud().llm.chat.completions.create({
      model,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: String(description).slice(0, 500) }
      ],
      stream: true,
      temperature: 0.2,
      response_format: { type: 'json_object' },
      signal
    })) {
      raw += chunk.choices?.[0]?.delta?.content || '';
    }
  } catch (error) {
    const message = describeLlmError(error);
    if (message) throw new Error(message);
    throw error;
  }

  let parsed;
  try { parsed = JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g, '')); }
  catch { throw new Error('未能可靠提取资料，请手动填写'); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('未能可靠提取资料，请手动填写');

  const result = {};
  for (const key of parseFields) {
    const value = parsed[key];
    if (value === undefined) continue;
    if (choices[key] && choices[key].includes(value)) result[key] = value;
    else if (['nonLocalStudent','hkAccredited','courseYear','jobOffer','admissionOffer'].includes(key) && ['yes','no'].includes(value)) result[key] = value;
    else if (key === 'graduationDate' && /^\d{4}-\d{2}-\d{2}$/.test(value)) result[key] = value;
    else if (['age','experienceYears','income'].includes(key) && Number.isFinite(Number(value)) && Number(value) >= 0) result[key] = Number(value);
  }
  return result;
}
