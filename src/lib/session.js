/* 匿名会话标识：同一浏览器会话内有效；清除浏览器数据即解除与服务端资料的关联。 */

const KEY = 'gct.sid.v1';

function randomId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  /* 降级：随机 hex（仍是 [a-f0-9-] 格式） */
  const bytes = new Uint8Array(16);
  globalThis.crypto?.getRandomValues?.(bytes);
  const hex = Array.from(bytes || []).map((b) => (b || Math.floor(Math.random() * 256)).toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

export function getSessionId() {
  try {
    let sid = localStorage.getItem(KEY);
    if (!sid || !/^[a-f0-9-]{8,64}$/i.test(sid)) {
      sid = randomId();
      localStorage.setItem(KEY, sid);
    }
    return sid;
  } catch {
    /* 隐私模式：无持久会话，服务端记忆不可用，浏览流程不受影响 */
    return '';
  }
}

export function hasSessionId() {
  try { return Boolean(localStorage.getItem(KEY)); } catch { return false; }
}

export function clearSessionId() {
  try { localStorage.removeItem(KEY); } catch { /* 忽略 */ }
}
