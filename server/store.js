/* 个人记忆存储（服务端真实持久化）：
   - 匿名会话标识由前端生成（localStorage），经 X-Session-Id 头传入；同一浏览器会话内有效。
   - 文件存储落 <GCT_DATA_DIR 或 项目根>/data/sessions/<sid>.json，tmp+rename 原子写。
   - 接口刻意做薄（load/save/delete），后续可替换为数据库实现，调用方不感知。 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = process.env.GCT_DATA_DIR || path.join(root, 'data');
const sessionsDir = path.join(dataDir, 'sessions');
const MAX_BODY = 64 * 1024; /* 单个记忆文件上限，防滥用 */

const SESSION_ID_RE = /^[a-f0-9-]{8,64}$/i;

function sessionPath(sessionId) {
  if (!SESSION_ID_RE.test(sessionId)) throw Object.assign(new Error('无效的会话标识'), { code: 'bad_session' });
  return path.join(sessionsDir, `${sessionId}.json`);
}

export function loadSession(sessionId) {
  const file = sessionPath(sessionId);
  try {
    const raw = fs.readFileSync(file, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch (error) {
    if (error?.code === 'bad_session') throw error;
    return null; /* 不存在 = 空会话 */
  }
}

export function saveSession(sessionId, data) {
  fs.mkdirSync(sessionsDir, { recursive: true });
  const file = sessionPath(sessionId);
  const json = JSON.stringify(data);
  if (Buffer.byteLength(json) > MAX_BODY) throw Object.assign(new Error('资料体积超出限制'), { code: 'too_large' });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, json);
  fs.renameSync(tmp, file);
}

export function deleteSession(sessionId) {
  const file = sessionPath(sessionId);
  try { fs.rmSync(file, { force: true }); } catch { /* 忽略不存在的文件 */ }
}

export function sessionExists(sessionId) {
  try { return fs.statSync(sessionPath(sessionId)).isFile(); } catch { return false; }
}

export function listSessionIds() {
  try {
    return fs.readdirSync(sessionsDir).filter(file => file.endsWith('.json'))
      .map(file => file.slice(0, -5)).filter(id => SESSION_ID_RE.test(id));
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

/* 日志脱敏：任何日志输出都走这里，避免完整个人资料进入日志 */
export function redactProfile(profile = {}) {
  const keys = Object.keys(profile || {});
  const goals = Array.isArray(profile.goals) ? profile.goals : [];
  return { fields: keys.length, goals };
}
