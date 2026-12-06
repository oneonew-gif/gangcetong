import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

const dataDir = await mkdtemp(join(tmpdir(), 'gct-reminders-'));
process.env.GCT_DATA_DIR = dataDir;
const { loadSession, saveSession } = await import('../server/store.js');
const { deliverDueReminders, normalizeReminder, publicReminder } = await import('../server/reminders.js');
after(() => rm(dataDir, { recursive: true, force: true }));

test('截止提醒在香港时间投递，失败重试且同日不重复发送', async () => {
  process.env.REMINDER_EMAIL_WEBHOOK = 'https://relay.example.invalid/';
  process.env.REMINDER_EMAIL_RECIPIENTS = 'test@example.invalid';
  process.env.REMINDER_WEBHOOK_TOKEN = 'mock';
  const contact = 'test@example.invalid';
  const draft = { channel: 'email', contact, time: '09:00' };
  assert.throws(() => normalizeReminder(draft), /同意/);
  assert.throws(() => normalizeReminder({ ...draft, time: '25:60', consent: true }), /有效/);
  const reminder = normalizeReminder({ ...draft, consent: true });
  assert.equal(publicReminder(reminder).active, false);
  const checklist = [
    { due: '2026-12-05' },
    { due: '2026-12-06' },
    { due: '2026-12-06', source: { demo: true } },
    { due: '2026-12-05', done: true }
  ];
  const sid = 'aaaaaaaa';
  saveSession(sid, { reminder, planData: { checklist } });
  saveSession('bbbbbbbb', { reminder: { ...reminder, deliveryConsent: undefined }, planData: { checklist } });
  saveSession('cccccccc', { reminder: { ...reminder, contact: 'other@example.invalid' }, planData: { checklist } });
  const calls = [];
  const send = async (_url, options) => {
    calls.push(options);
    return new Response(null, { status: calls.length === 1 ? 503 : 202 });
  };
  const scan = time => deliverDueReminders({ now: new Date('2026-12-05T' + time + ':00Z'), send });
  await scan('00:59');
  assert.equal(calls.length, 0);
  await scan('01:00');
  assert.equal(loadSession(sid).reminder.delivery.status, 'failed');
  await scan('01:01');
  assert.equal(calls.length, 1);
  await scan('01:05');
  await scan('01:06');
  assert.equal(calls.length, 2);
  assert.equal(loadSession(sid).reminder.delivery.status, 'accepted');
  assert.equal(calls[0].headers['Idempotency-Key'], calls[1].headers['Idempotency-Key']);
  assert.match(JSON.parse(calls[1].body).message, /2 项待办/);
});
