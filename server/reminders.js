/* 单进程定时处理会话里的截止日期提醒。Webhook 由部署方提供，负责最终投递及幂等去重。 */
import { createHash } from 'node:crypto';
import { listSessionIds, loadSession, saveSession } from './store.js';

const timezone = 'Asia/Hong_Kong';
const channels = { email: 'EMAIL', wecom: 'WECOM' };
const formatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});
let timer;
let running = false;

function channelConfig(channel) {
  const suffix = channels[channel];
  if (!suffix) return null;
  const token = process.env.REMINDER_WEBHOOK_TOKEN;
  const recipients = (process.env['REMINDER_' + suffix + '_RECIPIENTS'] || '')
    .split(',').map(value => value.trim()).filter(Boolean);
  try {
    const url = new URL(process.env['REMINDER_' + suffix + '_WEBHOOK']);
    if (url.protocol === 'https:' && token && recipients.length) return { url, token, recipients };
  } catch { /* channel disabled */ }
  return null;
}

export function reminderStatus() {
  const configured = Object.fromEntries(Object.keys(channels).map(channel => [channel, Boolean(channelConfig(channel))]));
  return { available: Boolean(timer) && Object.values(configured).some(Boolean),
    scheduler: Boolean(timer), channels: configured, timezone };
}

export function normalizeReminder(input, previous) {
  const channel = String(input.channel || '');
  if (!Object.hasOwn(channels, channel)) throw new Error('不支持的提醒渠道');
  const contact = String(input.contact || '').trim();
  const time = String(input.time || '').trim();
  if (!contact || contact.length > 200) throw new Error('请填写有效的联系方式');
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error('请选择有效的香港时间');
  const sameRecipient = previous?.channel === channel && previous.contact === contact;
  if (input.consent !== true && !(sameRecipient && previous.deliveryConsent)) throw new Error('请确认同意接收截止日期提醒');
  return { channel, contact, time, paused: input.paused === true, deliveryConsent: true,
    agreedAt: sameRecipient && previous.deliveryConsent ? previous.agreedAt : new Date().toISOString(),
    delivery: sameRecipient ? previous.delivery : undefined };
}

function eligible(reminder) {
  return Boolean(reminder?.deliveryConsent && !reminder.paused
    && channelConfig(reminder.channel)?.recipients.includes(reminder.contact));
}

export function publicReminder(reminder) {
  if (!reminder || typeof reminder !== 'object') return null;
  const active = reminderStatus().available && eligible(reminder);
  const note = reminder.paused ? '提醒已暂停。'
    : !active ? '偏好已保存。调度或此收件人的投递渠道尚未启用。'
    : reminder.delivery?.status === 'failed' ? '上次投递失败，请查看投递状态。'
    : '提醒已启用，将在所选香港时间检查今天和明天到期的待办。';
  return { ...reminder, active, note };
}

export async function deliverDueReminders({ now = new Date(), send = fetch } = {}) {
  const parts = Object.fromEntries(formatter.formatToParts(now).map(({ type, value }) => [type, value]));
  const date = [parts.year, parts.month, parts.day].join('-');
  const tomorrow = new Date(Date.parse(date) + 86_400_000).toISOString().slice(0, 10);
  const time = parts.hour + ':' + parts.minute;
  for (const sid of listSessionIds()) {
    const session = loadSession(sid);
    const reminder = session?.reminder;
    if (!eligible(reminder) || time < reminder.time) continue;
    const prior = reminder.delivery?.date === date ? reminder.delivery : null;
    if (prior?.status === 'accepted' || prior?.attempts >= 4
      || (prior && now.getTime() - Date.parse(prior.at) < 300_000)) continue;
    const count = (session.planData?.checklist || []).filter(item =>
      !item.done && !item.source?.demo && (item.due === date || item.due === tomorrow)).length;
    if (!count) continue;
    const config = channelConfig(reminder.channel);
    const key = createHash('sha256').update(JSON.stringify([sid, date, reminder.channel, reminder.contact])).digest('hex');
    let status = 'failed';
    try {
      const response = await send(config.url, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + config.token, 'Idempotency-Key': key },
        body: JSON.stringify({ channel: reminder.channel, recipient: reminder.contact, date, timezone,
          message: '港策通提醒：今天和明天有 ' + count + ' 项待办截止。请打开「我的计划」查看。' })
      });
      if (response.ok) status = 'accepted';
      await response.body?.cancel();
    } catch { /* next scan retries using the same idempotency key */ }
    const latest = loadSession(sid);
    if (latest?.reminder?.contact !== reminder.contact || latest.reminder.channel !== reminder.channel
      || latest.reminder.agreedAt !== reminder.agreedAt) continue;
    latest.reminder.delivery = { date, status, attempts: (prior?.attempts || 0) + 1, at: now.toISOString() };
    saveSession(sid, latest);
  }
}

export function startReminderWorker() {
  if (timer || process.env.REMINDER_WORKER_ENABLED !== '1'
    || !Object.keys(channels).some(channel => channelConfig(channel))) return;
  const tick = async () => {
    if (running) return;
    running = true;
    try { await deliverDueReminders(); }
    catch { console.error('提醒调度扫描失败，将在下次扫描重试。'); }
    finally { running = false; }
  };
  timer = setInterval(tick, 60_000);
  timer.unref();
  void tick();
}
