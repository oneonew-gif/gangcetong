/* 提醒适配层（邮件 / 企业微信）：
   只有部署环境配置了对应凭据（环境变量）且部署了调度器，才会真正可用。
   没有凭据时如实返回「未接入」，绝不假装已发送/已排期。
   用户主动选择渠道、提供联系方式并同意后，偏好先保存在个人记忆中（inactive）。 */

const CHANNELS = ['email', 'wecom'];

export function reminderStatus() {
  const emailWebhook = Boolean(process.env.REMINDER_EMAIL_WEBHOOK);
  const wecomWebhook = Boolean(process.env.REMINDER_WECOM_WEBHOOK);
  const scheduler = Boolean(process.env.REMINDER_SCHEDULER_URL);
  const configured = CHANNELS.reduce((acc, ch) => {
    acc[ch] = ch === 'email' ? emailWebhook : wecomWebhook;
    return acc;
  }, {});
  return {
    available: scheduler && Object.values(configured).some(Boolean),
    scheduler,
    channels: configured,
    timezone: 'Asia/Hong_Kong'
  };
}

/* 校验用户提交的提醒偏好；不排期、不发送，只做格式把关 + 状态说明 */
export function normalizeReminder(input) {
  const channel = String(input?.channel || '');
  if (!CHANNELS.includes(channel)) throw Object.assign(new Error('不支持的提醒渠道'), { code: 'bad_channel' });
  const contact = String(input?.contact || '').trim().slice(0, 200);
  if (!contact) throw Object.assign(new Error('请填写联系方式'), { code: 'bad_contact' });
  const time = String(input?.time || '').trim();
  if (!/^\d{2}:\d{2}$/.test(time)) throw Object.assign(new Error('提醒时间格式应为 HH:mm'), { code: 'bad_time' });
  const status = reminderStatus();
  const channelReady = Boolean(status.channels[channel]);
  return {
    channel,
    contact,
    time,
    paused: Boolean(input?.paused),
    agreedAt: new Date().toISOString(),
    /* 真实排期取决于部署环境：没有调度器/凭据时保持 inactive，界面显示「未接入」 */
    active: status.available && channelReady && !input.paused,
    note: status.available && channelReady
      ? '已记录偏好；实际发送由部署环境调度器执行。'
      : '提醒渠道未接入：偏好已保存，但不会发送任何通知。'
  };
}
