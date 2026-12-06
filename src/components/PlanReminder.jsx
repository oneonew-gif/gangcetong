import React, { useEffect, useState } from 'react';
import { Bell } from 'lucide-react';
import { deleteReminder, getReminders, saveReminder } from '../lib/api.js';

const empty = { channel: 'email', contact: '', time: '09:00', paused: false, consent: false };

export default function PlanReminder() {
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState(null);
  const [status, setStatus] = useState(null);
  const [draft, setDraft] = useState(empty);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    getReminders(controller.signal).then(({ status, reminder }) => {
      if (controller.signal.aborted) return;
      setStatus(status);
      setSaved(reminder);
      setDraft(reminder ? { ...empty, ...reminder, consent: Boolean(reminder.deliveryConsent) } : empty);
    }).catch(() => {
      if (!controller.signal.aborted) setError('暂时无法读取提醒设置。');
    });
    return () => controller.abort();
  }, [open, attempt]);

  const channelAvailable = Boolean(status?.available && status.channels?.[draft.channel]);

  const save = async event => {
    event.preventDefault();
    if (!channelAvailable) return;
    setBusy(true);
    setError('');
    try {
      const { status, reminder } = await saveReminder(draft);
      setStatus(status);
      setSaved(reminder);
    } catch (error) { setError(error.message); }
    finally { setBusy(false); }
  };

  const remove = async () => {
    setBusy(true);
    setError('');
    try {
      await deleteReminder();
      setSaved(null);
      setDraft(empty);
    } catch (error) { setError(error.message); }
    finally { setBusy(false); }
  };

  return <div className="wb-reminder">
    {!status && !error && <p role="status">正在读取提醒状态…</p>}
    {status && !status.available && <div className="wb-reminder-unavailable" role="status">
      <strong>邮件提醒尚未启用</strong>
      <p>可在页面查看截止时间，当前不会发送通知。启用后再填写收件人与提醒时间。</p>
    </div>}
    <button type="button" className="wb-mint-action" aria-expanded={open} aria-controls="plan-reminder-settings"
      disabled={busy || !status} onClick={() => setOpen(!open)}><Bell size={14} aria-hidden="true"/>{status?.available ? '截止日期提醒' : '查看提醒状态'}</button>
    {open && <div id="plan-reminder-settings">
      {status?.available && <form onSubmit={save}>
        <p>按香港时间检查今天及明天到期的待办。</p>
        <fieldset disabled={busy}>
          <label>渠道<select value={draft.channel} onChange={event =>
            setDraft({ ...draft, channel: event.target.value, contact: '', consent: false })}>
            <option value="email">邮件</option><option value="wecom">企业微信</option>
          </select></label>
          {!channelAvailable && <p className="wb-reminder-unavailable" role="status">{draft.channel === 'email' ? '邮件' : '企业微信'}提醒尚未启用，请选择已启用的渠道。</p>}
          {channelAvailable && <>
          <label>收件人<input type={draft.channel === 'email' ? 'email' : 'text'} value={draft.contact}
            required maxLength={200} onChange={event => setDraft({ ...draft, contact: event.target.value, consent: false })}/></label>
          <label>香港时间<input type="time" required value={draft.time} onChange={event => setDraft({ ...draft, time: event.target.value })}/></label>
          <label><input type="checkbox" required checked={draft.consent}
            onChange={event => setDraft({ ...draft, consent: event.target.checked })}/>同意向所填收件人发送待办数量和日期提醒</label>
          {saved && <label><input type="checkbox" checked={draft.paused}
            onChange={event => setDraft({ ...draft, paused: event.target.checked })}/>暂停提醒</label>}
          <button type="submit" className="wb-mint-action">保存提醒</button>
          </>}
        </fieldset>
      </form>}
      {saved && <><p role="status">{saved.note}{saved.delivery?.status === 'accepted' && ' 投递渠道已受理上次提醒。'}</p>
        <button type="button" className="wb-link" disabled={busy} onClick={remove}>删除提醒</button></>}
      {!status?.available && <button type="button" className="wb-link" disabled={busy} onClick={() => setAttempt(value => value + 1)}>重新检查可用状态</button>}
    </div>}
    {error && <p role="alert">{error}<button type="button" className="wb-link" onClick={() => setAttempt(value => value + 1)}>重试</button></p>}
  </div>;
}
