/* 统一请求层：超时、取消、一次性重试、公共政策数据去重、流式读取、匿名会话头。 */

import { getSessionId } from './session.js';
import { isTourPath } from './tour.js';
import { goalsToIntent } from './constants.js';
import { taskBelongsToPolicy } from '../../shared/policyPlan.js';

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
  if (isTourPath()) headers['X-Gct-Tour'] = '1';
  return headers;
}

async function request(url, { method = 'GET', body, signal, timeout = DEFAULT_TIMEOUT, cache = 'default' } = {}) {
  const response = await fetch(url, {
    method,
    cache,
    signal: withTimeout(signal, timeout),
    headers: sessionHeaders(body ? { 'Content-Type': 'application/json' } : undefined),
    body: body ? JSON.stringify(body) : undefined
  });
  /* 304：浏览器命中了 ETag 缓存，响应体为空但是成功状态。
     公共政策/清单数据由浏览器 HTTP 缓存维护，这里重新按强制校验取一次，
     避免把 304 当失败导致调用方（如详情页 policy 状态）永远为空。 */
  if (response.status === 304) return request(url, { method, body, signal, timeout, cache: 'reload' });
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
/* 公共数据的单例请求不绑定调用方 signal：调用方卸载会 abort，若把 signal 绑在共享
   promise 上，后续调用者拿到的都是已中止的结果。调用方取消只影响自己的 await，不影响缓存。 */
export function getPolicies() {
  if (!policiesPromise) {
    policiesPromise = fetchJson('/api/policies', { timeout: 10000 })
      .then((data) => ({ version: data.version, verifiedOn: data.verifiedOn, map: Object.fromEntries((data.policies || []).map((p) => [p.id, p])) }))
      .catch((error) => { policiesPromise = null; throw error; });
  }
  return policiesPromise;
}

let goalsPromise = null;
export function getGoals() {
  if (!goalsPromise) {
    goalsPromise = fetchJson('/api/goals', { cache: 'no-cache', timeout: 10000 })
      .catch((error) => { goalsPromise = null; throw error; });
  }
  return goalsPromise;
}

export function getGuides(signal) {
  return fetchJson('/api/guides', { signal, cache: 'no-cache', timeout: 10000 });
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

export function recomputeTodos(profilePatch = {}, syncPlan = false, signal, scope) {
  /* profilePatch：证件相关字段（goals/residency/permitHeld/permitEndorsement/permitPlan），服务端逐项校验
     syncPlan=true：同一次请求把派生待办并入「我的计划」清单（问卷追问「加入我的计划」即时落地用） */
  return fetchJson('/api/todos/recompute', { method: 'POST', body: { profilePatch, syncPlan, ...scope }, signal, timeout: 15000 });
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

export async function getPlanState(signal, includePolicies = false) {
  const state = await fetchJson('/api/plan/state', { signal, timeout: 10000 });
  if (!includePolicies || Array.isArray(state?.policyMatches)) return state;
  try {
    const { memory } = await getMemory(signal);
    const todos = memory?.todos || [];
    const checklist = state?.checklist?.map(item => {
      if (item.source?.key || item.source?.manual !== false || item.source?.label !== '来自匹配结果') return item;
      const matches = todos.filter(todo => todo.title === item.title);
      return matches.length === 1 ? { ...item, source: { ...item.source, key: matches[0].id } } : item;
    });
    return { ...state, checklist, policyMatches: memory?.plan?.policies || [], policyTaskKeys: todos.map(todo => todo.id) };
  } catch {
    if (signal?.aborted) throw signal.reason;
    return state;
  }
}

export function addPlanItem(body, signal) {
  return fetchJson('/api/plan/items', { method: 'POST', body, signal, timeout: 10000 });
}

// Older servers return derived todos without synchronizing them to the checklist.
export async function addMatchedTodosToPlan(policyId, taskKey) {
  const scope = policyId ? { policyId, taskKey } : undefined;
  const result = await recomputeTodos({}, policyId ? 'policy' : 'merge', undefined, scope);
  if (!Array.isArray(result?.todos)) throw new Error('无法读取匹配待办，请刷新后重试。');
  const todos = scope
    ? result.todos.filter(todo => taskBelongsToPolicy(policyId, todo.id) && (!taskKey || todo.id === taskKey))
    : result.todos;
  const total = todos.length;
  if (!total) return { added: 0, total };
  if (Number.isInteger(result.sync?.added) && result.sync.added >= 0) {
    return { added: result.sync.added, total };
  }

  const state = await getPlanState(undefined, Boolean(scope));
  if (!Array.isArray(state?.checklist)) throw new Error('无法读取准备清单，请重试。');
  const existingKeys = new Set(state.checklist
    .filter(item => !policyId || !item.source?.policyId || item.source.policyId === policyId)
    .map(item => item.source?.key).filter(Boolean));
  let added = 0;
  for (const todo of todos) {
    if (existingKeys.has(todo.id)) continue;
    const saved = await addPlanItem({
      title: todo.title,
      /* policyId 一起回传：服务端按 title+policyId 去重，缺了会把同名不同政策的待办误判为重复 */
      source: { manual: false, label: '来自匹配结果', key: todo.id, ...(policyId ? { policyId } : {}) }
    });
    if (!saved?.item?.id || typeof saved.existed !== 'boolean') {
      throw new Error('暂时无法确认是否已添加，请在「我的计划」查看。');
    }
    if (!saved.existed) added += 1;
  }
  return { added, total };
}

export function patchPlanItem(body, signal) {
  return fetchJson('/api/plan/items', { method: 'PATCH', body, signal, timeout: 10000 });
}

export function deletePlanItem(body, signal) {
  return fetchJson('/api/plan/items', { method: 'DELETE', body, signal, timeout: 10000 });
}

export function writePlanNote(body, remove = false) {
  return fetchJson('/api/plan/notes', { method: remove ? 'DELETE' : 'PUT', body, timeout: 10000 });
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

export function getEmailAuthUrl(provider, signal) {
  return fetchJson('/api/plan/email/auth-url?' + new URLSearchParams({ provider }), { signal, timeout: 10000 });
}

/* ----- AI（服务端适配层） ----- */

export function aiStatus(signal) {
  return fetchJson('/api/ai-status', { signal, timeout: 10000 });
}

export function parseDescription(description, signal) {
  return fetchJson('/api/parse', { method: 'POST', body: { description }, signal, timeout: AI_TIMEOUT });
}

/* 聊天：流式读取纯文本增量 */
export async function chatStream({ kind = 'general', question, policyId, plan, snapshotId, context, signal, onDelta }) {
  const response = await fetch('/api/chat', {
    method: 'POST',
    signal: withTimeout(signal, AI_TIMEOUT),
    headers: sessionHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ kind, question, policyId, plan, snapshotId, context })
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
  let resolution;
  const contextHeader = response.headers.get('X-Gct-Chat-Context');
  if (contextHeader) {
    try { resolution = JSON.parse(contextHeader); } catch { /* 回复文字仍然可用。 */ }
  }
  return resolution ? { available: true, resolution } : { available: true };
}

/* 经验检索按政策和办理主题取词；旧客户端的目的枚举仍受支持。 */
export function fetchExperiences(policyId, profile, signal, topics = []) {
  return fetchJson('/api/zhihu/experiences', {
    method: 'POST',
    body: { policyId, topics, profile: { intent: profile?.intent || goalsToIntent(profile?.goals) } },
    signal,
    timeout: 15000
  });
}

/* 真实路径验证：服务端只返回匹配关键词与公开原帖链接；
   个人资料不会发送给外部服务。 */
export function fetchPathExperiences(policyId, profile, signal) {
  return fetchJson('/api/experiences', {
    method: 'POST',
    body: { policyId, profile: profile || {} },
    signal,
    timeout: 15000
  });
}
