import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';

const dataDir = await mkdtemp(join(tmpdir(), 'gct-outlook-test-'));
process.env.GCT_DATA_DIR = dataDir;
const { registerPlanRoutes } = await import('../server/plan.js');
const { loadSession, saveSession } = await import('../server/store.js');
after(() => rm(dataDir, { recursive: true, force: true }));

const callback = '/api/plan/email/outlook/callback';
const authRoute = '/api/plan/email/auth-url';
const syncRoute = '/api/plan/email/sync';
const stateRoute = '/api/plan/state';

function planApi(sid = randomUUID()) {
  const handlers = new Map();
  const register = method => (path, handler) => handlers.set(method + ' ' + path, handler);
  registerPlanRoutes({
    get: register('GET'), post: register('POST'), patch: register('PATCH'),
    put: register('PUT'), delete: register('DELETE')
  });
  return async (method, path, { query = {}, body, cookie, tour = false, referer } = {}) => {
    const handler = handlers.get(method + ' ' + path);
    assert.ok(handler);
    const response = {
      statusCode: 200,
      setHeader() {},
      status(code) { this.statusCode = code; return this; },
      json(data) { this.body = data; return this; },
      cookie(name, value, options) {
        this.cookieHeader = name + '=' + value;
        this.cookieOptions = options;
      },
      clearCookie() {},
      redirect(url) { this.location = url; return this; }
    };
    const headers = { host: 'localhost:3001', 'x-session-id': sid, cookie, referer };
    if (tour) headers['x-gct-tour'] = '1';
    await handler({ method, query, body, headers }, response);
    return response;
  };
}

test('任务改期后保留注释，确认邮件后可找回已保存注释', async () => {
  const request = planApi();
  const items = '/api/plan/items';
  const notes = '/api/plan/notes';
  const { body: { item } } = await request('POST', items, { body: { title: '核对学历证明' } });
  const taskNote = { targetType: 'task', targetId: item.id, id: randomUUID(), text: '下周取件' };
  await request('PUT', notes, { body: taskNote });
  await request('PUT', notes, { body: taskNote });
  assert.equal((await planApi()('PUT', notes, { body: taskNote })).statusCode, 404);
  assert.equal((await request('PATCH', items, { body: { id: item.id, due: '2099-02-31' } })).statusCode, 400);
  await request('PATCH', items, { body: { id: item.id, title: '领取学历证明', stage: 'doing', due: '2099-12-12' } });
  const updated = (await request('GET', stateRoute)).body.checklist[0];
  assert.equal(updated.title, '领取学历证明');
  assert.equal(updated.due, '2099-12-12');
  assert.equal(updated.status, 'doing');
  assert.deepEqual(updated.notes.map(note => note.text), ['下周取件']);
  await request('PUT', notes, { body: { ...taskNote, text: '周五取件' } });
  assert.equal((await request('GET', stateRoute)).body.checklist[0].notes[0].text, '周五取件');
  await request('DELETE', notes, { body: taskNote });
  assert.deepEqual((await request('GET', stateRoute)).body.checklist[0].notes, []);

  const guide = planApi();
  const { body: { confirmations: [mail] } } = await guide('POST', syncRoute, { tour: true, body: { demo: true } });
  await guide('PUT', notes, { tour: true, body: { targetType: 'mail', targetId: mail.id, id: randomUUID(), text: '已回复' } });
  await guide('POST', '/api/plan/confirmations/confirm', { tour: true, body: { id: mail.id } });
  const { annotatedMail } = (await guide('GET', stateRoute, { tour: true })).body;
  assert.equal(annotatedMail[0].id, mail.id);
  assert.equal(annotatedMail[0].notes[0].text, '已回复');
});

test('正式计划清除旧样例，导览仍能载入、确认和保留示例邮件', async () => {
  const sid = randomUUID();
  const request = planApi(sid);
  assert.equal((await request('POST', syncRoute, { body: { demo: true } })).statusCode, 400);
  assert.equal(loadSession(sid), null);

  saveSession(sid, { planData: {
    checklist: [
      { id: 'sample-task', title: '补交住址证明', done: true, source: { demo: true } },
      { id: 'real-task', title: '补交住址证明', done: false, source: { manual: true } }
    ],
    confirmations: [
      { id: 'sample-mail', mailId: 'demo-mail-1', status: 'pending' },
      { id: 'sample-note', demo: true, status: 'confirmed', notes: [{ text: '示例注释' }] },
      { id: 'real-mail', mailId: 'outlook-1', status: 'pending' }
    ],
    timeline: [
      { id: 'sample-activity', demo: true }, { id: 'sample-confirmation-activity', confirmationId: 'sample-mail' },
      { id: 'real-activity', text: '已添加待办' }
    ],
    processedKeys: ['demo-mail-1:resubmit:补交住址证明', 'outlook-1:resubmit:补交住址证明'],
    email: { connected: true, provider: 'outlook', demo: true, lastSync: '2026-12-01', lastSyncStatus: 'success', tokens: 'existing' }
  } });
  const { body: plan } = await request('GET', stateRoute);
  assert.deepEqual(plan.checklist.map(item => item.id), ['real-task']);
  assert.deepEqual(plan.confirmations.map(item => item.id), ['real-mail']);
  assert.deepEqual(plan.annotatedMail, []);
  assert.deepEqual(plan.timeline.map(item => item.id), ['real-activity']);
  assert.equal(plan.progress.total, 1);
  assert.equal(plan.email.demo, false);
  assert.equal(plan.email.connected, true);
  assert.equal(plan.email.lastSync, null);
  assert.deepEqual(loadSession(sid).planData.processedKeys, ['outlook-1:resubmit:补交住址证明']);
  assert.equal(loadSession(sid).planData.email.tokens, 'existing');

  const guide = planApi();
  const referer = 'http://localhost:3001/tour/mail';
  const loaded = await guide('POST', syncRoute, { referer, body: { demo: true } });
  assert.equal(loaded.body.added, 4);
  assert.equal(loaded.body.email.demo, true);
  const confirmation = loaded.body.confirmations[0];
  const confirmed = await guide('POST', '/api/plan/confirmations/confirm', { tour: true, body: { id: confirmation.id } });
  assert.equal(confirmed.body.checklist[0].source.demo, true);
  const revisited = await guide('GET', stateRoute, { tour: true });
  assert.equal(revisited.body.checklist[0].source.demo, true);
  assert.equal(revisited.body.confirmations.length, 3);
});

test('Outlook 未配置时返回真实不可用状态', async () => {
  delete process.env.OUTLOOK_CLIENT_ID;
  const request = planApi();
  const result = await request('GET', authRoute, { query: { provider: 'outlook' } });
  assert.deepEqual(result.body, { configured: false, provider: 'outlook', reason: 'missing_credentials' });
  assert.equal((await request('GET', stateRoute)).body.outlookConfigured, false);
});

test('Outlook 授权、刷新、同步、确认与断开共享同一份计划', async (t) => {
  Object.assign(process.env, {
    OUTLOOK_CLIENT_ID: 'outlook-test-client',
    OUTLOOK_CLIENT_SECRET: 'outlook-test-secret',
    OUTLOOK_REDIRECT_URI: 'http://localhost:3001' + callback,
    OUTLOOK_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
    OUTLOOK_TENANT: 'consumers',
    LLM_API_KEY: 'model-test-secret',
    LLM_MODEL: 'test-model',
    LLM_BASE_URL: 'https://model.test/v1'
  });
  let challenge;
  let authorizationCount = 0;
  let refreshCount = 0;
  let malformedMailboxResponse = false;
  const sid = randomUUID();
  const request = planApi(sid);
  t.mock.method(globalThis, 'fetch', async (input, options = {}) => {
    const url = new URL(input);
    if (url.hostname === 'login.microsoftonline.com') {
      assert.equal(url.pathname, '/consumers/oauth2/v2.0/token');
      if (options.body.get('grant_type') === 'authorization_code') {
        authorizationCount++;
        assert.equal(options.body.get('code'), 'test-code');
        const verifier = options.body.get('code_verifier');
        assert.equal(createHash('sha256').update(verifier).digest('base64url'), challenge);
        return Response.json({ access_token: 'initial-access', refresh_token: 'initial-refresh', expires_in: 1 });
      }
      refreshCount++;
      assert.equal(options.body.get('grant_type'), 'refresh_token');
      assert.equal(options.body.get('refresh_token'), 'initial-refresh');
      return Response.json({ access_token: 'renewed-access', refresh_token: 'renewed-refresh', expires_in: 3600 });
    }
    if (url.hostname === 'graph.microsoft.com') {
      assert.equal(options.method || 'GET', 'GET');
      if (url.pathname === '/v1.0/me') {
        assert.equal(options.headers.Authorization, 'Bearer initial-access');
        return Response.json({ id: 'test-mailbox', mail: 'user@outlook.com' });
      }
      assert.equal(options.headers.Authorization, 'Bearer renewed-access');
      if (url.pathname === '/v1.0/me/messages/mail2') {
        return Response.json({ body: { contentType: 'text', content: '请于 2026-12-15 前补交住址证明。' } });
      }
      assert.equal(url.pathname, '/v1.0/me/mailFolders/inbox/messages');
      assert.equal(url.searchParams.get('$top'), '10');
      assert.match(options.headers.Prefer, /ImmutableId/);
      if (malformedMailboxResponse) return Response.json({ value: null });
      return Response.json({ value: [
        { id: 'mail1', subject: '无关邮件', body: { contentType: 'text', content: '推广' } },
        { id: 'mail2', subject: '补件通知', from: { emailAddress: { address: 'office@example.test' } }, body: { contentType: 'html' } },
        { id: 'mail3', subject: '签证申请收件确认', body: { contentType: 'text', content: 'We received your visa application and supporting documents.' } },
        { id: 'mail4', subject: 'Visa interview rescheduled', body: { contentType: 'text', content: 'Your visa interview was rescheduled from 2026-12-02 to 2026-12-06.' } },
        { id: 'mail5', subject: '补件通知', body: { contentType: 'text', content: '请于 2026-02-30 前补交申请表。' } }
      ] });
    }
    assert.fail(`Outlook 同步不应调用外部模型或其他服务：${url.hostname}`);
  });

  const auth = await request('GET', authRoute, { query: { provider: 'outlook' } });
  assert.equal(auth.body.configured, true);
  assert.equal(auth.cookieOptions.httpOnly, true);
  const consent = new URL(auth.body.url);
  const state = consent.searchParams.get('state');
  challenge = consent.searchParams.get('code_challenge');
  assert.notEqual(state, sid);
  assert.match(consent.searchParams.get('scope'), /Mail.Read/);
  assert.doesNotMatch(consent.searchParams.get('scope'), /Mail.ReadWrite|Mail.Send/);

  const login = { query: { state, code: 'test-code' }, cookie: auth.cookieHeader };
  assert.match((await request('GET', callback, { ...login, cookie: '' })).location, /callback_invalid/);
  assert.equal((await request('GET', callback, login)).location, '/plan?connected=outlook');
  assert.match((await request('GET', callback, login)).location, /callback_invalid/);
  assert.equal(authorizationCount, 1);
  const plan = (await request('GET', stateRoute)).body;
  assert.equal(plan.email.provider, 'outlook');
  assert.equal(plan.email.account, 'user@outlook.com');
  assert.equal('tokens' in plan.email, false);
  assert.doesNotMatch(await readFile(join(dataDir, 'sessions', sid + '.json'), 'utf8'), /initial-(access|refresh)/);

  const sync = (await request('POST', syncRoute)).body;
  assert.equal(refreshCount, 1);
  assert.equal(sync.added, 4);
  assert.equal(sync.checklist.length, 0);
  const task = sync.confirmations.find(item => item.mailSubject === '补件通知');
  assert.equal(task.suggestion.title, '补交住址证明');
  assert.equal(task.mailFrom, 'office@example.test');
  assert.equal(task.suggestion.due, '2026-12-15');
  assert.equal(sync.confirmations.find(item => item.mailSubject === '签证申请收件确认').suggestion.type, 'note');
  const rescheduled = sync.confirmations.find(item => item.category === 'reschedule');
  assert.equal(rescheduled.suggestion.type, 'note');
  assert.equal(rescheduled.suggestion.due, '');
  assert.equal(sync.confirmations.find(item => item.suggestion.title === '补交申请表').suggestion.due, '');
  assert.equal((await request('POST', syncRoute)).body.added, 0);
  assert.equal(refreshCount, 1);
  const confirmed = (await request('POST', '/api/plan/confirmations/confirm', { body: { id: task.id } })).body;
  assert.equal(confirmed.checklist[0].due, '2026-12-15');

  malformedMailboxResponse = true;
  const syncFailure = await request('POST', syncRoute);
  assert.equal(syncFailure.statusCode, 500);
  assert.deepEqual(syncFailure.body, { error: '邮件同步失败，请稍后重试。', code: 'outlook_error' });

  const disconnected = (await request('POST', '/api/plan/email/disconnect')).body;
  assert.equal(disconnected.email.connected, false);
  assert.equal(disconnected.checklist[0].title, '补交住址证明');
  assert.equal((await request('POST', syncRoute)).body.code, 'not_connected');
});

test('POST /api/plan/items 透传合规的 source.key 与 policyId', async () => {
  const sid = randomUUID();
  const { saveSession } = await import('../server/store.js');
  saveSession(sid, { profile: {}, todos: [], plan: { policies: [{ id: 'study' }] }, savedAt: null });
  const request = planApi(sid);
  const payload = {
    title: '准备经济证明',
    source: { manual: false, label: '来自匹配结果', key: 'study-financial', policyId: 'study' }
  };
  const { body: { item } } = await request('POST', '/api/plan/items', { body: payload });
  assert.equal(item.source.key, 'study-financial');
  assert.equal(item.source.policyId, 'study');
  assert.equal((await request('POST', '/api/plan/items', { body: payload })).body.existed, true);
  assert.equal((await request('GET', stateRoute)).body.checklist.length, 1);
});
