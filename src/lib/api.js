/* 统一请求层：超时、取消、一次性重试、公共政策数据去重、AI 流式读取 */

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

/* AbortSignal.any 在旧 Safari 缺失，这里给一个等效实现 */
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
  const outer = linkSignals([signal]);
  if (outer) outer.addEventListener('abort', () => { clearTimeout(timer); controller.abort(outer.reason); }, { once: true });
  return controller.signal;
}

const isAbort = (error) => error?.name === 'AbortError' || error?.name === 'TimeoutError';

async function request(url, { method = 'GET', body, signal, timeout = DEFAULT_TIMEOUT } = {}) {
  const response = await fetch(url, {
    method,
    signal: withTimeout(signal, timeout),
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined
  });
  if (!response.ok) {
    let message = '请求未完成';
    try { const data = await response.json(); if (data?.error) message = data.error; } catch { /* 保留默认文案 */ }
    throw new ApiError(message, response.status, response.status >= 500 || response.status === 429);
  }
  return response.json();
}

/* 只对网络错误或 5xx 重试一次；主动取消不重试 */
export async function fetchJson(url, options = {}) {
  try {
    return await request(url, options);
  } catch (error) {
    if (isAbort(error) || (error instanceof ApiError && !error.retryable)) throw error;
    if (options.signal?.aborted) throw error;
    return request(url, options);
  }
}

/* 公共政策数据：模块级去重，一个页面生命周期内只取一次；浏览器侧另有 ETag + max-age 缓存 */
let policiesPromise = null;
export function getPolicies(signal) {
  if (!policiesPromise) {
    policiesPromise = fetchJson('/api/policies', { signal, timeout: 10000 })
      .then((data) => ({ version: data.version, verifiedOn: data.verifiedOn, map: Object.fromEntries((data.policies || []).map((p) => [p.id, p])) }))
      .catch((error) => { policiesPromise = null; throw error; });
  }
  return policiesPromise;
}
/* 失败后允许下一次进入详情时重试 */
export function resetPolicies() { policiesPromise = null; }

export function matchPolicies(profile, signal) {
  return fetchJson('/api/match', { method: 'POST', body: { profile }, signal, timeout: 12000 });
}

/* 知乎「相关经验」：只在用户展开时调用；只传政策 ID 与来港目的，不传个人资料 */
export function fetchExperiences(policyId, profile, signal) {
  return fetchJson('/api/zhihu/experiences', {
    method: 'POST',
    body: { policyId, profile: { intent: profile?.intent || '' } },
    signal,
    timeout: 15000
  });
}
