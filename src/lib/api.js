/* 统一请求层：超时、取消、一次性重试、公共政策数据去重、流式读取、匿名会话头。 */

import { getSessionId } from './session.js';
import { goalsToIntent } from './constants.js';

const DEFAULT_TIMEOUT = 12000;
const AI_TIMEOUT = 30000;

export class ApiError extends Error {
  constructor(message, status = 0, retryable = true) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.retryable = retryable;
  }
}

function linkSignals(signals) {
  const list = signals.filter(Boolean);
  if (list.length === 1) return list[0];
  if (typeof AbortSignal !== 'undefined' && AbortSignal.any) return AbortSignal.any(list);
  const controller = new AbortController();
  const onAbort = (event) => controller.abort(event.target.reason);
  for (const signal of list) {
    if (signal.aborted) { controller.abort(signal.reason); break; }
    signal.addEventListener('abort', onAbort, { once: true });
  }
  return controller.signal;
}

function withTimeout(signal, ms) {
  if (typeof AbortSignal !== 'undefined' && AbortSignal.timeout) return linkSignals([signal, AbortSignal.timeout(ms)]);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException('timeout', 'TimeoutError')), ms);
  if (signal) signal.addEventListener('abort', () => { clearTimeout(timer); controller.abort(signal.reason); }, { once: true });
  return controller.signal;
}

const isAbort = (error) => error?.name === 'AbortError' || error?.name === 'TimeoutError';

/* 匿名会话头：没有可用标识（隐私模式）时不带，服务端按无会话处理 */
function sessionHeaders(extra) {
  const sid = getSessionId();
  const headers = { ...(extra || {}) };
  if (sid) headers['X-Session-Id'] = sid;
  return headers;
}

async function request(url, { method = 'GET', body, signal, timeout = DEFAULT_TIMEOUT } = {}) {
  const response = await fetch(url, {
    method,
    signal: withTimeout(signal, timeout),
    headers: sessionHeaders(body ? { 'Content-Type': 'application/json' } : undefined),
    body: body ? JSON.stringify(body) : undefined
  });
  if (!response.ok) {
    let message = '请求未完成';
    try { const data = await response.json(); if (data?.error) message = data.error; } catch { /* 保留默认文案 */ }
    throw new ApiError(message, response.status, response.status >= 500 || response.status === 429);
  }
  return response.json();
}

export async function fetchJson(url, options = {}) {
  try {
    return await request(url, options);
  } catch (error) {
    if (isAbort(error) || (error instanceof ApiError && !error.retryable)) throw error;
    if (options.signal?.aborted) throw error;
    return request(url, options);
  }
}

/* ----- 公共数据 ----- */

let policiesPromise = null;
export function getPolicies(signal) {
  if (!policiesPromise) {
    policiesPromise = fetchJson('/api/policies', { signal, timeout: 10000 })
      .then((data) => ({ version: data.version, verifiedOn: data.verifiedOn, map: Object.fromEntries((data.policies || []).map((p) => [p.id, p])) }))
      .catch((error) => { policiesPromise = null; throw error; });
  }
  return policiesPromise;
}

let goalsPromise = null;
export function getGoals(signal) {
  if (!goalsPromise) {
    goalsPromise = fetchJson('/api/goals', { signal, timeout: 10000 })
      .catch((error) => { goalsPromise = null; throw error; });
  }
  return goalsPromise;
}

export function getGuides(signal) {
  return fetchJson('/api/guides', { signal, timeout: 10000 });
}

export function matchPolicies(profile, signal) {
  return fetchJson('/api/match', { method: 'POST', body: { profile }, signal, timeout: 12000 });
}

export function computePlan(profile, signal) {
  return fetchJson('/api/plan', { method: 'POST', body: { profile }, signal, timeout: 12000 });
}

/* ----- 个人记忆（匿名会话） ----- */

export function getMemory(signal) {
  return fetchJson('/api/memory', { signal, timeout: 10000 });
}

export function saveMemory(profile, todos = [], signal) {
  return fetchJson('/api/memory', { method: 'PUT', body: { profile, todos }, signal, timeout: 15000 });
}

export function deleteMemory(signal) {
  return fetchJson('/api/memory', { method: 'DELETE', signal, timeout: 10000 });
}

/* ----- 待办 ----- */

export function patchTodo(body, signal) {
  return fetchJson('/api/todos', { method: 'PATCH', body, signal, timeout: 10000 });
}

export function recomputeTodos(profilePatch = {}, syncPlan = false, signal) {
  /* profilePatch：证件相关字段（goals/residency/permitHeld/permitEndorsement/permitPlan），服务端逐项校验
     syncPlan=true：同一次请求把派生待办并入「我的计划」清单（问卷追问「加入我的计划」即时落地用） */
  return fetchJson('/api/todos/recompute', { method: 'POST', body: { profilePatch, syncPlan }, signal, timeout: 15000 });
}

/* ----- 提醒 ----- */

export function getReminders(signal) {
  return fetchJson('/api/reminders', { signal, timeout: 10000 });
}

export function saveReminder(body, signal) {
  return fetchJson('/api/reminders', { method: 'PUT', body, signal, timeout: 10000 });
}

export function deleteReminder(signal) {
  return fetchJson('/api/reminders', { method: 'DELETE', signal, timeout: 10000 });
}

/* ----- 我的计划 + 邮箱辅助推进 ----- */

export function getPlanState(signal) {
  return fetchJson('/api/plan/state', { signal, timeout: 10000 });
}

export function addPlanItem(body, signal) {
  return fetchJson('/api/plan/items', { method: 'POST', body, signal, timeout: 10000 });
}

export function patchPlanItem(body, signal) {
  return fetchJson('/api/plan/items', { method: 'PATCH', body, signal, timeout: 10000 });
}

export function confirmPlanUpdate(id, edits, signal) {
  return fetchJson('/api/plan/confirmations/confirm', { method: 'POST', body: { id, edits }, signal, timeout: 15000 });
}

export function ignorePlanUpdate(id, signal) {
  return fetchJson('/api/plan/confirmations/ignore', { method: 'POST', body: { id }, signal, timeout: 10000 });
}

export function undoPlanUpdate(id, signal) {
  return fetchJson('/api/plan/confirmations/undo', { method: 'POST', body: { id }, signal, timeout: 10000 });
}

export function editPlanUpdate(id, body, signal) {
  return fetchJson('/api/plan/confirmations', { method: 'PATCH', body: { id, ...body }, signal, timeout: 10000 });
}

export function syncPlanEmail({ demo = false, scope } = {}, signal) {
  return fetchJson('/api/plan/email/sync', { method: 'POST', body: { demo, scope }, signal, timeout: 60000 });
}

export function disconnectPlanEmail(signal) {
  return fetchJson('/api/plan/email/disconnect', { method: 'POST', body: {}, signal, timeout: 10000 });
}

export function getEmailAuthUrl(signal) {
  return fetchJson('/api/plan/email/auth-url', { signal, timeout: 10000 });
}

/* ----- AI（服务端适配层） ----- */

export function aiStatus(signal) {
  return fetchJson('/api/ai-status', { signal, timeout: 10000 });
}

export function parseDescription(description, signal) {
  return fetchJson('/api/parse', { method: 'POST', body: { description }, signal, timeout: AI_TIMEOUT });
}

/* 聊天：流式读取纯文本增量 */
export async function chatStream({ kind = 'general', question, policyId, plan, signal, onDelta }) {
  const response = await fetch('/api/chat', {
    method: 'POST',
    signal: withTimeout(signal, AI_TIMEOUT),
    headers: sessionHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ kind, question, policyId, plan })
  });
  if (!response.ok) {
    let data = null;
    try { data = await response.json(); } catch { /* 非 JSON 错误体 */ }
    if (data?.available === false) return { available: false, reason: data.reason || 'not_configured' };
    throw new ApiError(data?.error || '暂时无法回答', response.status, response.status >= 500);
  }
  const reader = response.body?.getReader();
  if (!reader) throw new ApiError('暂时无法回答', 0, true);
  const decoder = new TextDecoder();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const chunk = decoder.decode(value, { stream: true });
    if (chunk) onDelta(chunk);
  }
  return { available: true };
}

/* 知乎「相关经验」：只传政策 ID 与来港目的，不传个人资料。
   intent 从 goals 推导（表单不写 intent 字段），保证检索词带上读书申请／毕业留港／工作签证限定。 */
export function fetchExperiences(policyId, profile, signal) {
  return fetchJson('/api/zhihu/experiences', {
    method: 'POST',
    body: { policyId, profile: { intent: profile?.intent || goalsToIntent(profile?.goals) } },
    signal,
    timeout: 15000
  });
}

/* 真实路径验证：结构化相似经验（5 层模型），服务端本地匹配，不向外部发送个人资料；
   响应里附带知乎原帖链接（若配置了密钥），供「原帖依据」跳转。 */
export function fetchPathExperiences(policyId, profile, signal) {
  return fetchJson('/api/experiences', {
    method: 'POST',
    body: { policyId, profile: profile || {} },
    signal,
    timeout: 15000
  });
}
