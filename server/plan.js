/* 我的计划 + 邮箱辅助推进（服务端）。
   范围与边界：
   - 准备清单（checklist）与时间线（timeline）统一存放在匿名会话 planData 中，详情页只留入口。
   - 邮箱首期仅 Gmail 只读授权（gmail.readonly）：不发送、不删除、不修改任何邮件。
   - 凭据（GMAIL_CLIENT_ID / GMAIL_CLIENT_SECRET / GMAIL_REDIRECT_URI）只放服务端环境变量，前端不可见。
   - 用户确认前，提取结果（confirmations）绝不改变清单、进度、截止日期或申请状态。
   - 去重：同一封邮件同一类建议只允许确认一次（processedKeys），重复同步不会生成重复任务或时间线。
   - 演示模式：邮件与提取结果都带 demo:true 标记，前端显著标注；演示与真实数据共用同一套确认/去重/时间线管道。 */

import crypto from 'node:crypto';
import { loadSession, saveSession } from './store.js';
import { chatStream, LlmUnavailable } from './llm.js';

const GMAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GMAIL_API = 'https://gmail.googleapis.com';

function gmailConfig() {
  const clientId = process.env.GMAIL_CLIENT_ID || '';
  const clientSecret = process.env.GMAIL_CLIENT_SECRET || '';
  const redirectUri = process.env.GMAIL_REDIRECT_URI || '';
  const configured = Boolean(clientId && clientSecret && redirectUri);
  return { clientId, clientSecret, redirectUri, configured };
}

const uid = () => crypto.randomUUID();
const nowIso = () => new Date().toISOString();

function defaultPlanData() {
  return {
    checklist: [],
    timeline: [],
    confirmations: [],
    processedKeys: [],
    email: { connected: false, account: '', lastSync: null, lastSyncStatus: 'never', lastError: '', demo: false, tokens: null },
    connectedPlanLabel: ''
  };
}

/* 读写会话：plan 页允许没有问卷资料的空会话 */
function withPlanData(sessionId, fn) {
  let session = loadSession(sessionId);
  let created = false;
  if (!session) { session = { profile: {}, todos: [], savedAt: null }; created = true; }
  if (!session.planData || typeof session.planData !== 'object') session.planData = defaultPlanData();
  else {
    const d = defaultPlanData();
    for (const key of Object.keys(d)) if (session.planData[key] === undefined) session.planData[key] = d[key];
    if (!Array.isArray(session.planData.checklist)) session.planData.checklist = [];
    if (!Array.isArray(session.planData.timeline)) session.planData.timeline = [];
    if (!Array.isArray(session.planData.confirmations)) session.planData.confirmations = [];
    if (!Array.isArray(session.planData.processedKeys)) session.planData.processedKeys = [];
  }
  const result = fn(session.planData, session);
  session.savedAt = nowIso();
  saveSession(sessionId, session);
  return { result, created };
}

/* 截止日期统一按服务器本地日期（YYYY-MM-DD）比较，与前端 localToday 同口径 */
function localToday() {
  const t = new Date();
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
}

/* 任务状态派生（2026-11-22 确认口径，服务端单一来源，前端只渲染不重算）：
   done  已完成
   late  已逾期（未完成且截止日期已过）
   doing 进行中（下一步任务 = 逾期最早 → 有截止最早 → 第一个未完成）
   todo  待开始（其余未完成）
   图例口径：进行中 = doing + late（逾期事项正是要立刻推进的），待开始 = 其余未完成 */
function withStatuses(planData) {
  const today = localToday();
  const byDue = (a, b) => String(a.due).localeCompare(String(b.due));
  const open = planData.checklist.filter((t) => !t.done);
  const overdue = open.filter((t) => t.due && t.due < today).sort(byDue);
  const withDue = open.filter((t) => t.due).sort(byDue);
  const next = overdue[0] || withDue[0] || open[0] || null;
  let done = 0;
  let active = 0;
  const checklist = planData.checklist.map((t) => {
    let status;
    if (t.done) status = 'done';
    else if (t.due && t.due < today) status = 'late';
    else if (next && t.id === next.id) status = 'doing';
    else status = 'todo';
    if (status === 'done') done += 1;
    if (status === 'doing' || status === 'late') active += 1;
    return { ...t, status };
  });
  return {
    checklist,
    progress: { total: planData.checklist.length, done, doing: active, todo: planData.checklist.length - done - active },
    nextTaskId: next?.id || null
  };
}

function publicState(planData) {
  const { tokens, ...email } = planData.email;
  const { checklist, progress, nextTaskId } = withStatuses(planData);
  return {
    checklist,
    confirmations: planData.confirmations.filter((c) => c.status === 'pending'),
    timeline: planData.timeline,
    email,
    progress,
    nextTaskId,
    gmailConfigured: gmailConfig().configured
  };
}

function sanitizeTitle(v, max = 120) { return String(v || '').trim().slice(0, max); }
function sanitizeDue(v) { return /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : ''; }

/* 把派生待办按「待办 id」并入准备清单（问卷追问「加入我的计划」即时落地用）。
   同名去重；source.key 记录来源待办 id，待办不再派生时（例如改选「暂不需要」）一并清掉 */
export function syncTodosToChecklist(session, todos) {
  if (!session.planData || typeof session.planData !== 'object') session.planData = defaultPlanData();
  const p = session.planData;
  if (!Array.isArray(p.checklist)) p.checklist = [];
  if (!Array.isArray(p.timeline)) p.timeline = [];
  const list = todos || [];
  const ids = new Set(list.map((t) => t.id));
  const before = p.checklist.length;
  p.checklist = p.checklist.filter((c) => !c.source?.key || ids.has(c.source.key));
  const pruned = before - p.checklist.length;
  let added = 0;
  for (const t of list) {
    const title = sanitizeTitle(t.title);
    if (!title) continue;
    if (p.checklist.some((c) => c.title === title || c.source?.key === t.id)) continue;
    /* desc：来自待办模板的说明文字，供「下一步」横条副文案使用 */
    p.checklist.push({ id: uid(), title, desc: sanitizeTitle(t.detail || '', 160), done: Boolean(t.done), doneAt: t.doneAt || null, due: '', createdAt: nowIso(), updatedAt: nowIso(), source: { manual: false, label: '来自匹配结果', key: t.id } });
    pushTimeline(p, { text: `从匹配结果加入待办「${title}」` });
    added += 1;
  }
  return { added, pruned };
}

function pushTimeline(planData, entry) {
  planData.timeline.unshift({ id: uid(), at: nowIso(), ...entry });
  if (planData.timeline.length > 200) planData.timeline.length = 200;
}

function dedupeKey(mailId, category, title) {
  return `${mailId}:${category}:${sanitizeTitle(title)}`;
}

/* 确认一条提取结果：只有这一步会改动清单与时间线 */
function applyConfirmation(planData, confirmation, edits = {}) {
  const title = sanitizeTitle(edits.title ?? confirmation.suggestion.title);
  const due = sanitizeDue(edits.due ?? confirmation.suggestion.due);
  const type = confirmation.suggestion.type;
  let applied = null;
  if (type === 'add') {
    if (!title) throw Object.assign(new Error('任务名称不能为空'), { code: 'bad_title' });
    /* 同名任务已存在（如改期邮件在旧确认之后才确认）：转为修改原任务，避免重复创建 */
    const existing = planData.checklist.find((t) => t.title === title);
    if (existing) {
      applied = { type: 'update', itemId: existing.id, prev: { title: existing.title, due: existing.due } };
      if (due) existing.due = due;
      existing.updatedAt = nowIso();
      pushTimeline(planData, { text: `更新待办「${existing.title}」${due ? `，新截止 ${due}` : ''}`, mailId: confirmation.mailId, mailLabel: confirmation.mailLabel, demo: confirmation.demo, confirmationId: confirmation.id });
    } else {
      const item = { id: uid(), title, desc: '', done: false, doneAt: null, due, createdAt: nowIso(), updatedAt: nowIso(), source: confirmation.demo ? { demo: true, label: confirmation.mailLabel } : { mailId: confirmation.mailId, label: confirmation.mailLabel } };
      planData.checklist.push(item);
      applied = { type: 'add', itemId: item.id };
      pushTimeline(planData, { text: `新增待办「${title}」${due ? `，截止 ${due}` : ''}`, mailId: confirmation.mailId, mailLabel: confirmation.mailLabel, demo: confirmation.demo, confirmationId: confirmation.id });
    }
  } else if (type === 'update') {
    const item = planData.checklist.find((t) => t.id === confirmation.suggestion.targetItemId) || planData.checklist.find((t) => t.title === title);
    if (!item) throw Object.assign(new Error('要修改的原任务不存在'), { code: 'missing_target' });
    applied = { type: 'update', itemId: item.id, prev: { title: item.title, due: item.due } };
    item.title = title || item.title;
    item.due = due || item.due;
    item.updatedAt = nowIso();
    pushTimeline(planData, { text: `时间变更：待办「${item.title}」已更新${due ? `，新截止 ${due}` : ''}`, mailId: confirmation.mailId, mailLabel: confirmation.mailLabel, demo: confirmation.demo, confirmationId: confirmation.id });
  } else { /* note：只进时间线，不代表申请获批 */
    pushTimeline(planData, { text: `记录：${title || confirmation.mailLabel}`, mailId: confirmation.mailId, mailLabel: confirmation.mailLabel, demo: confirmation.demo, confirmationId: confirmation.id });
  }
  confirmation.status = 'confirmed';
  confirmation.applied = applied;
  confirmation.confirmedAt = nowIso();
  const key = dedupeKey(confirmation.mailId, confirmation.category, title || confirmation.suggestion.title);
  if (!planData.processedKeys.includes(key)) planData.processedKeys.push(key);
}

/* ----- 演示邮件（明确标注 demo，与真实邮件共用同一套管道，不冒充真实接入） ----- */

const DEMO_MAILS = [
  { id: 'demo-mail-1', from: 'immigration-demo@example.hk', subject: '申请收件确认', date: '2026-11-20', label: '演示邮件：补交资料通知', snippet: '您好，我们已收到你的申请。请于 2026-11-28 前补交申请资料：住址证明。', category: 'resubmit', title: '补交住址证明', due: '2026-11-28', dateConfirmed: true },
  { id: 'demo-mail-2', from: 'visa-demo@example.hk', subject: '面试邀请', date: '2026-11-22', label: '演示邮件：面试邀请', snippet: '你的面试安排在 2026-12-03 10:00（香港时间），请提前 15 分钟到场。', category: 'interview', title: '参加签证面试', due: '2026-12-03', dateConfirmed: true },
  { id: 'demo-mail-3', from: 'visa-demo@example.hk', subject: '面试时间变更', date: '2026-11-23', label: '演示邮件：时间变更', snippet: '原定 2026-12-03 的面试改期至 2026-12-10 14:00。', category: 'reschedule', title: '参加签证面试', due: '2026-12-10', dateConfirmed: true },
  { id: 'demo-mail-4', from: 'notice-demo@example.hk', subject: '领取通知', date: '2026-11-24', label: '演示邮件：领取通知', snippet: '请于近日前往大厅领取相关文件，具体时间另行通知。', category: 'note', title: '领取文件（时间待确认）', due: '', dateConfirmed: false }
];

/* 演示提取：演示邮件是我们自己的固定样例，按确定性规则生成建议并同样标注 demo */
function extractDemoMail(mail, checklist) {
  if (mail.category === 'reschedule') {
    const target = checklist.find((t) => t.title === mail.title);
    return { category: mail.category, type: target ? 'update' : 'add', targetItemId: target?.id || null, title: mail.title, due: mail.due, dateConfirmed: mail.dateConfirmed };
  }
  return { category: mail.category, type: mail.category === 'resubmit' || mail.category === 'interview' ? 'add' : 'note', targetItemId: null, title: mail.title, due: mail.due, dateConfirmed: mail.dateConfirmed };
}

/* ----- 真实提取：LLM（服务端自备模型，同聊天适配层） ----- */

const CATEGORIES = ['receipt_ack', 'resubmit', 'interview', 'reschedule', 'result'];

async function extractWithLlm(mails, checklistTitles) {
  const system = `你在帮用户从邮箱邮件中提取与来港申请准备相关的待办更新。只返回 JSON 数组，不编造。每项：{"category":"receipt_ack|resubmit|interview|reschedule|result","type":"add|update|note","title":"任务名（简短中文）","due":"YYYY-MM-DD 或空","dateConfirmed":true|false,"targetTitle":"reschedule 时要修改的原任务名，须与现有任务完全一致，否则为空","snippet":"支持判断的邮件原文片段（<=80字）"}。规则：邮件没写清日期或时区时 dateConfirmed=false 且 due 留空；收件确认（receipt_ack）只能是 type=note，不代表申请获批；时间变更（reschedule）建议修改原任务而不是新建；与申请准备无关的邮件不要输出。现有任务名称：${checklistTitles.join('、') || '（无）'}。`;
  const content = mails.map((m, i) => `邮件${i + 1}（id=${m.id}，来自 ${m.from}，主题「${m.subject}」）：\n${m.body?.slice(0, 2000) || m.snippet}`).join('\n\n');
  const raw = await chatStream({ messages: [{ role: 'system', content: system }, { role: 'user', content }], temperature: 0.1, onDelta: () => {} });
  let parsed;
  try { parsed = JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g, '')); } catch { return []; }
  if (!Array.isArray(parsed)) return [];
  return parsed.filter((s) => s && CATEGORIES.includes(s.category) && ['add', 'update', 'note'].includes(s.type)).slice(0, 20).map((s) => ({
    category: s.category, type: s.type, title: sanitizeTitle(s.title), due: sanitizeDue(s.due),
    dateConfirmed: Boolean(s.dateConfirmed), targetTitle: sanitizeTitle(s.targetTitle), snippet: sanitizeTitle(s.snippet, 160)
  }));
}

/* ----- Gmail 只读（无 SDK 依赖，直接走 HTTPS；凭据只存在于服务端环境变量） ----- */

async function gmailFetch(planData, path, method = 'GET') {
  const cfg = gmailConfig();
  const tokens = planData.email.tokens;
  if (!tokens?.access_token) throw Object.assign(new Error('邮箱未连接'), { code: 'not_connected' });
  let token = tokens.access_token;
  const call = async (tk) => fetch(`${GMAIL_API}${path}`, { method, headers: { Authorization: `Bearer ${tk}` } });
  let res = await call(token);
  if ((res.status === 401 || res.status === 403) && tokens.refresh_token && cfg.clientId) {
    const body = new URLSearchParams({ client_id: cfg.clientId, client_secret: cfg.clientSecret, refresh_token: tokens.refresh_token, grant_type: 'refresh_token' });
    const tr = await fetch(TOKEN_URL, { method: 'POST', body });
    if (tr.ok) {
      const data = await tr.json();
      token = data.access_token;
      planData.email.tokens = { ...tokens, access_token: token };
      res = await call(token);
    }
  }
  if (res.status === 401 || res.status === 403) throw Object.assign(new Error('授权已失效，请重新连接'), { code: 'auth_expired' });
  if (!res.ok) throw Object.assign(new Error(`Gmail 请求失败（${res.status}）`), { code: 'gmail_error' });
  return res.json();
}

function gmailBodyText(payload) {
  const pick = (parts) => {
    for (const p of parts || []) {
      if (p.mimeType === 'text/plain' && p.body?.data) return Buffer.from(p.body.data.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
      const nested = pick(p.parts);
      if (nested) return nested;
    }
    return '';
  };
  return payload ? pick(payload.parts) || (payload.body?.data ? Buffer.from(payload.body.data.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8') : '') : '';
}

async function fetchRelatedMails(planData, query) {
  const list = await gmailFetch(planData, `/gmail/v1/users/me/messages?maxResults=10&q=${encodeURIComponent(query)}`);
  const mails = [];
  for (const item of list.messages || []) {
    const full = await gmailFetch(planData, `/gmail/v1/users/me/messages/${item.id}?format=full`);
    const header = (name) => full.payload?.headers?.find((h) => h.name.toLowerCase() === name)?.value || '';
    mails.push({ id: full.id, from: header('from'), subject: header('subject'), date: header('date'), label: `邮件：${header('subject')}`, snippet: full.snippet || '', body: gmailBodyText(full.payload) });
  }
  return mails;
}

/* ----- 路由注册 ----- */

export function registerPlanRoutes(app) {
  const requireSession = (req, res) => {
    const sid = String(req.headers['x-session-id'] || '');
    if (!/^[a-f0-9-]{8,64}$/i.test(sid)) { res.status(400).json({ error: '缺少有效的匿名会话标识' }); return null; }
    return sid;
  };

  app.get('/api/plan/state', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const sid = requireSession(req, res); if (!sid) return;
    /* profileReady：是否已完成三步匹配（资料保存过且选过目标）。计划页据此决定是否弹「还没完成三步匹配」 */
    /* goals：用户已选的来港路径，仅供概览区展示（只读新增字段，不影响原有逻辑） */
    const { result } = withPlanData(sid, (p, session) => ({
      ...publicState(p),
      profileReady: Array.isArray(session.profile?.goals) && session.profile.goals.length > 0,
      goals: Array.isArray(session.profile?.goals) ? session.profile.goals : []
    }));
    res.json(result);
  });

  app.post('/api/plan/items', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const sid = requireSession(req, res); if (!sid) return;
    const title = sanitizeTitle(req.body?.title);
    if (!title) return res.status(400).json({ error: '任务名称不能为空' });
    const due = sanitizeDue(req.body?.due);
    const source = req.body?.source && typeof req.body.source === 'object'
      ? { manual: Boolean(req.body.source.manual), label: sanitizeTitle(String(req.body.source.label || '手动添加'), 40) }
      : { manual: true, label: '手动添加' };
    const { result } = withPlanData(sid, (p) => {
      /* 同名任务去重：重复点击「加入我的计划」不会生成重复任务 */
      const existing = p.checklist.find((t) => t.title === title);
      if (existing) return { existed: true, item: existing };
      const item = { id: uid(), title, desc: '', done: false, doneAt: null, due, createdAt: nowIso(), updatedAt: nowIso(), source };
      p.checklist.push(item);
      pushTimeline(p, { text: `${source.manual ? '手动添加' : '从匹配结果加入'}待办「${title}」${due ? `，截止 ${due}` : ''}` });
      return { existed: false, item };
    });
    res.json({ item: result.item, existed: result.existed });
  });

  app.patch('/api/plan/items', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const sid = requireSession(req, res); if (!sid) return;
    const id = String(req.body?.id || '');
    const { result } = withPlanData(sid, (p) => {
      const item = p.checklist.find((t) => t.id === id);
      if (!item) return { ok: false };
      if (req.body?.done !== undefined) { item.done = Boolean(req.body.done); item.doneAt = item.done ? nowIso() : null; pushTimeline(p, { text: item.done ? `已完成「${item.title}」` : `重新打开「${item.title}」` }); }
      if (req.body?.title !== undefined) { const t = sanitizeTitle(req.body.title); if (t) item.title = t; }
      if (req.body?.due !== undefined) item.due = sanitizeDue(req.body.due);
      item.updatedAt = nowIso();
      return { ok: true, item };
    });
    if (!result?.ok) return res.status(404).json({ error: '任务不存在' });
    res.json({ item: result.item });
  });

  app.post('/api/plan/confirmations/confirm', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const sid = requireSession(req, res); if (!sid) return;
    const id = String(req.body?.id || '');
    try {
      const { result } = withPlanData(sid, (p) => {
        const c = p.confirmations.find((x) => x.id === id && x.status === 'pending');
        if (!c) throw Object.assign(new Error('待确认项不存在或已处理'), { code: 'not_found' });
        applyConfirmation(p, c, req.body?.edits || {});
        return { state: publicState(p) };
      });
      res.json(result.state);
    } catch (error) {
      if (error?.code === 'not_found') return res.status(404).json({ error: error.message });
      if (error?.code === 'missing_target') return res.status(400).json({ error: '要修改的原任务不存在，请改用「编辑」调整为新增。' });
      if (error?.code === 'bad_title') return res.status(400).json({ error: error.message });
      res.status(500).json({ error: '确认失败，请重试' });
    }
  });

  app.post('/api/plan/confirmations/ignore', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const sid = requireSession(req, res); if (!sid) return;
    const id = String(req.body?.id || '');
    const { result } = withPlanData(sid, (p) => {
      const c = p.confirmations.find((x) => x.id === id && x.status === 'pending');
      if (c) { c.status = 'ignored'; c.ignoredAt = nowIso(); const key = dedupeKey(c.mailId, c.category, c.suggestion.title); if (!p.processedKeys.includes(key)) p.processedKeys.push(key); }
      return publicState(p);
    });
    res.json(result);
  });

  /* 撤销误确认：恢复被改动的任务/删除误加任务并撤掉对应时间线，待确认项标记为 undone */
  app.post('/api/plan/confirmations/undo', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const sid = requireSession(req, res); if (!sid) return;
    const id = String(req.body?.id || '');
    try {
      const { result } = withPlanData(sid, (p) => {
        const c = p.confirmations.find((x) => x.id === id);
        if (!c || c.status !== 'confirmed') throw Object.assign(new Error('只能撤销已确认的更新'), { code: 'not_found' });
        const a = c.applied || {};
        if (a.type === 'add') {
          p.checklist = p.checklist.filter((t) => t.id !== a.itemId);
        } else if (a.type === 'update') {
          const item = p.checklist.find((t) => t.id === a.itemId);
          if (item && a.prev) { item.title = a.prev.title; item.due = a.prev.due; item.updatedAt = nowIso(); }
        }
        p.timeline = p.timeline.filter((t) => t.confirmationId !== id);
        c.status = 'undone';
        const key = dedupeKey(c.mailId, c.category, c.suggestion.title);
        p.processedKeys = p.processedKeys.filter((k) => k !== key);
        return { state: publicState(p) };
      });
      res.json(result.state);
    } catch (error) {
      if (error?.code === 'not_found') return res.status(404).json({ error: error.message });
      res.status(500).json({ error: '撤销失败，请重试' });
    }
  });

  /* 编辑提取结果（确认前修正建议的标题/日期） */
  app.patch('/api/plan/confirmations', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const sid = requireSession(req, res); if (!sid) return;
    const id = String(req.body?.id || '');
    const { result } = withPlanData(sid, (p) => {
      const c = p.confirmations.find((x) => x.id === id && x.status === 'pending');
      if (!c) return { ok: false };
      if (req.body?.title !== undefined) { const t = sanitizeTitle(req.body.title); if (t) c.suggestion.title = t; }
      if (req.body?.due !== undefined) { c.suggestion.due = sanitizeDue(req.body.due); c.suggestion.dateConfirmed = Boolean(c.suggestion.due) || Boolean(c.suggestion.dateConfirmed && req.body.due); }
      return { ok: true, state: publicState(p) };
    });
    if (!result?.ok) return res.status(404).json({ error: '待确认项不存在或已处理' });
    res.json(result.state);
  });

  /* ----- 邮箱连接 ----- */

  app.get('/api/plan/email/auth-url', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const cfg = gmailConfig();
    if (!cfg.configured) return res.json({ configured: false, reason: 'missing_credentials' });
    const sid = requireSession(req, res); if (!sid) return;
    const params = new URLSearchParams({
      client_id: cfg.clientId, redirect_uri: cfg.redirectUri, response_type: 'code', scope: GMAIL_SCOPE,
      access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', state: sid
    });
    res.json({ configured: true, url: `${AUTH_URL}?${params.toString()}` });
  });

  /* OAuth 回调：换取 token 存入会话（服务端），随后回到计划页 */
  app.get('/api/plan/email/callback', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const cfg = gmailConfig();
    const code = String(req.query?.code || '');
    const sid = String(req.query?.state || '');
    if (!cfg.configured || !code || !/^[a-f0-9-]{8,64}$/i.test(sid)) return res.redirect('/plan?email_error=callback_invalid');
    try {
      const body = new URLSearchParams({ code, client_id: cfg.clientId, client_secret: cfg.clientSecret, redirect_uri: cfg.redirectUri, grant_type: 'authorization_code' });
      const tr = await fetch(TOKEN_URL, { method: 'POST', body });
      if (!tr.ok) return res.redirect('/plan?email_error=token_exchange_failed');
      const tokens = await tr.json();
      let account = '';
      try {
        const info = await fetch(`${GMAIL_API}/gmail/v1/users/me/profile`, { headers: { Authorization: `Bearer ${tokens.access_token}` } });
        if (info.ok) account = (await info.json()).emailAddress || '';
      } catch { /* 账号名获取失败不阻塞 */ }
      withPlanData(sid, (p) => {
        p.email.connected = true;
        p.email.tokens = { access_token: tokens.access_token, refresh_token: tokens.refresh_token || p.email.tokens?.refresh_token || null, expires_at: nowIso() };
        p.email.account = account;
        p.email.lastError = '';
        p.email.lastSyncStatus = p.email.lastSyncStatus === 'never' ? 'never' : p.email.lastSyncStatus;
      });
      res.redirect('/plan?connected=1');
    } catch {
      res.redirect('/plan?email_error=callback_failed');
    }
  });

  app.post('/api/plan/email/disconnect', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const sid = requireSession(req, res); if (!sid) return;
    const { result } = withPlanData(sid, (p) => {
      p.email.connected = false;
      p.email.tokens = null;
      p.email.account = '';
      p.email.lastError = '';
      /* 已确认任务与时间线全部保留；仅停止后续同步 */
      pushTimeline(p, { text: '已断开邮箱连接（已确认的任务与时间线保留）' });
      return publicState(p);
    });
    res.json(result);
  });

  /* ----- 同步邮件（demo=true 走演示邮件；否则走 Gmail 只读 + LLM 提取） ----- */
  app.post('/api/plan/email/sync', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const sid = requireSession(req, res); if (!sid) return;
    const demo = Boolean(req.body?.demo);
    try {
      const { result } = withPlanData(sid, (p) => p); /* 先确保会话存在 */
      if (demo) {
        const pendingKeys = new Set(result.confirmations.filter((c) => c.status === 'pending').map((c) => dedupeKey(c.mailId, c.category, c.suggestion.title)));
        const added = [];
        for (const mail of DEMO_MAILS) {
          const sug = extractDemoMail(mail, result.checklist);
          const key = dedupeKey(mail.id, sug.category, sug.title);
          const already = result.processedKeys.includes(key) || pendingKeys.has(key)
            || result.confirmations.some((c) => c.mailId === mail.id && c.category === sug.category && (c.status === 'pending' || c.status === 'confirmed'));
          if (already) continue;
          result.confirmations.push({
            id: uid(), mailId: mail.id, mailLabel: mail.label, mailFrom: mail.from, mailSubject: mail.subject,
            snippet: mail.snippet, category: sug.category, suggestion: { type: sug.type, targetItemId: sug.targetItemId, title: sug.title, due: sug.due },
            dateConfirmed: sug.dateConfirmed, demo: true, extractedAt: nowIso(), status: 'pending'
          });
          added.push(mail.id);
        }
        result.email.demo = true;
        result.email.lastSync = nowIso();
        result.email.lastSyncStatus = 'success';
        result.email.lastError = '';
        pushTimeline(result, { text: added.length ? `演示同步完成：识别出 ${added.length} 条可确认的更新` : '演示同步完成：没有新的可确认更新', demo: true });
        saveSession(sid, { ...loadSession(sid), planData: result, savedAt: nowIso() });
        return res.json({ ...publicState(result), added: added.length, demo: true });
      }

      /* 真实同步：Gmail 只读 */
      const cfg = gmailConfig();
      if (!cfg.configured) {
        withPlanData(sid, (p) => { p.email.lastSync = nowIso(); p.email.lastSyncStatus = 'failed'; p.email.lastError = '服务端未配置 Gmail OAuth 凭据'; });
        return res.status(400).json({ error: '服务端未配置 Gmail OAuth 凭据（GMAIL_CLIENT_ID / GMAIL_CLIENT_SECRET / GMAIL_REDIRECT_URI）', code: 'not_configured' });
      }
      const session = loadSession(sid);
      const planData = session.planData;
      if (!planData.email.connected || !planData.email.tokens) {
        return res.status(400).json({ error: '请先连接邮箱（只读授权）', code: 'not_connected' });
      }
      const scope = sanitizeTitle(req.body?.scope) || 'is:unread newer_than:30d';
      const mails = await fetchRelatedMails(planData, scope);
      const relevant = mails.filter((m) => !planData.confirmations.some((c) => c.mailId === m.id) && !planData.processedKeys.some((k) => k.startsWith(`${m.id}:`)));
      let suggestions = [];
      if (relevant.length) {
        try {
          suggestions = await extractWithLlm(relevant, planData.checklist.map((t) => t.title));
        } catch (error) {
          if (error instanceof LlmUnavailable) {
            planData.email.lastSync = nowIso();
            planData.email.lastSyncStatus = 'failed';
            planData.email.lastError = 'AI 模型未配置，无法从邮件中提取待办';
            saveSession(sid, session);
            return res.status(503).json({ error: 'AI 模型未配置，无法从邮件中提取待办。', code: 'llm_unavailable' });
          }
          throw error;
        }
      }
      let added = 0;
      for (let i = 0; i < relevant.length && i < suggestions.length; i++) {
        const mail = relevant[i];
        const sug = suggestions[i];
        if (!sug.title) continue;
        const target = sug.type === 'update' ? planData.checklist.find((t) => t.title === sug.targetTitle) : null;
        if (sug.type === 'update' && !target) continue;
        const key = dedupeKey(mail.id, sug.category, sug.title);
        if (planData.processedKeys.includes(key)) continue;
        planData.confirmations.push({
          id: uid(), mailId: mail.id, mailLabel: mail.label, mailFrom: mail.from, mailSubject: mail.subject,
          snippet: sug.snippet || mail.snippet, category: sug.category,
          suggestion: { type: target ? 'update' : sug.type === 'update' ? 'update' : sug.type, targetItemId: target?.id || null, title: sug.title, due: sug.due },
          dateConfirmed: sug.dateConfirmed, demo: false, extractedAt: nowIso(), status: 'pending'
        });
        added++;
      }
      planData.email.demo = false;
      planData.email.lastSync = nowIso();
      planData.email.lastSyncStatus = 'success';
      planData.email.lastError = '';
      pushTimeline(planData, { text: added ? `同步完成：识别出 ${added} 条可确认的更新` : '同步完成：没有新的可确认更新' });
      saveSession(sid, { ...session, planData, savedAt: nowIso() });
      res.json({ ...publicState(planData), added });
    } catch (error) {
      const code = error?.code || 'sync_failed';
      withPlanData(sid, (p) => { p.email.lastSync = nowIso(); p.email.lastSyncStatus = code === 'auth_expired' ? 'auth_expired' : 'failed'; p.email.lastError = error?.message || '同步失败'; });
      res.status(error?.code === 'auth_expired' ? 401 : 500).json({ error: error?.message || '同步失败，请稍后重试。', code });
    }
  });
}
