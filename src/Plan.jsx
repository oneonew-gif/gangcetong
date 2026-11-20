import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, ChevronDown, CircleHelp, Mail, Plus, RotateCcw, Settings, Sparkles } from 'lucide-react';
import { getPlanState, addPlanItem, patchPlanItem, confirmPlanUpdate, ignorePlanUpdate, undoPlanUpdate, editPlanUpdate, syncPlanEmail, disconnectPlanEmail, getEmailAuthUrl } from './lib/api.js';

/* 我的计划：邮箱辅助推进 + 准备清单统一进度系统。
   政策详情页只保留进入计划的入口；准备进度不代表审批进度。 */

const CATEGORY_LABEL = { receipt_ack: '收件确认', resubmit: '补交资料', interview: '面试邀请', reschedule: '时间变更', result: '申请结果' };
const SUGGEST_LABEL = { add: '建议新增待办', update: '建议修改原任务', note: '建议记录（不改变任务）' };

const fmtDate = (iso) => {
  if (!iso) return '';
  try { return new Date(iso).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }); } catch { return iso; }
};
const fmtDay = (iso) => {
  if (!iso) return '';
  try { return new Date(iso).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' }); } catch { return iso; }
};

function Spinner({ label }) { return <div className="loading-list" aria-live="polite"><div className="spinner"/> {label}</div>; }

export default function PlanPage({ onNavigate }) {
  const [state, setState] = useState(null);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState('');
  const [notice, setNotice] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState(null); /* {tone:'ok'|'warn'|'error', text} */
  const [filter, setFilter] = useState('all');
  const [newTitle, setNewTitle] = useState('');
  const [newDue, setNewDue] = useState('');
  const [addError, setAddError] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDue, setEditDue] = useState('');
  const [editCid, setEditCid] = useState(null);
  const [editC, setEditC] = useState({ title: '', due: '' });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [busyId, setBusyId] = useState('');
  const abortRef = useRef(null);

  const load = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    try {
      const data = await getPlanState(controller.signal);
      if (controller.signal.aborted) return;
      setState(data);
      setPageError('');
    } catch (error) {
      if (controller.signal.aborted) return;
      setPageError(error?.message || '暂时无法载入计划，请刷新重试。');
    } finally {
      if (abortRef.current === controller) { abortRef.current = null; setLoading(false); }
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  /* OAuth 回调带来的结果提示 */
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('connected')) setNotice('邮箱已连接（只读授权）。同步邮件后会先给你确认，不会直接改动任务。');
    const err = params.get('email_error');
    if (err) setSyncMsg({ tone: 'error', text: err === 'callback_invalid' ? '邮箱授权回调无效，请重试连接。' : '邮箱授权没有完成，请重试。' });
    if (params.get('connected') || err) window.history.replaceState({}, '', '/plan');
  }, []);

  const apply = (data) => { if (data && data.checklist) setState(data); };

  const doSync = async (demo) => {
    if (syncing) return;
    setSyncing(true); setSyncMsg(null);
    try {
      const data = await syncPlanEmail({ demo });
      apply(data);
      if (data.demo) setSyncMsg({ tone: 'ok', text: `演示同步完成：识别出 ${data.added} 条待确认更新（演示数据已标注）。` });
      else if (data.added) setSyncMsg({ tone: 'ok', text: `同步成功：识别出 ${data.added} 条待确认更新，等你确认后才会改动任务。` });
      else setSyncMsg({ tone: 'warn', text: '同步成功：没有新的相关邮件或可确认更新。' });
    } catch (error) {
      const msg = error?.message || '同步失败，请稍后重试。';
      setSyncMsg({ tone: 'error', text: msg });
      try { const fresh = await getPlanState(); apply(fresh); } catch { /* 保持当前状态 */ }
    } finally { setSyncing(false); }
  };

  const connect = async () => {
    try {
      const data = await getEmailAuthUrl();
      if (!data.configured) {
        setSyncMsg({ tone: 'warn', text: '服务端尚未配置 Gmail OAuth 凭据，无法发起真实授权。可在「连接设置」里查看需要配置的内容，或先用演示邮件体验流程。' });
        setSettingsOpen(true);
        return;
      }
      window.location.href = data.url;
    } catch { setSyncMsg({ tone: 'error', text: '暂时无法发起授权，请重试。' }); }
  };

  const disconnect = async () => {
    setBusyId('email');
    try {
      const data = await disconnectPlanEmail();
      apply(data);
      setNotice('已断开邮箱，后续不再同步。已确认的任务与时间线全部保留。');
    } catch (error) { setSyncMsg({ tone: 'error', text: error?.message || '断开失败，请重试。' }); }
    finally { setBusyId(''); }
  };

  const addItem = async () => {
    const title = newTitle.trim();
    if (!title) { setAddError('先写下任务名称。'); return; }
    setAddError('');
    try {
      await addPlanItem({ title, due: newDue });
      setNewTitle(''); setNewDue('');
      const fresh = await getPlanState(); apply(fresh);
    } catch (error) { setAddError(error?.message || '添加失败，请重试。'); }
  };

  const toggleDone = async (item) => {
    setBusyId(item.id);
    try {
      const data = await patchPlanItem({ id: item.id, done: !item.done });
      const fresh = await getPlanState(); apply(fresh); /* 进度由已完成任务计算 */
      void data;
    } catch (error) { setSyncMsg({ tone: 'error', text: error?.message || '更新失败，请重试。' }); }
    finally { setBusyId(''); }
  };

  const saveEdit = async () => {
    if (!editingId) return;
    setBusyId(editingId);
    try {
      await patchPlanItem({ id: editingId, title: editTitle, due: editDue });
      const fresh = await getPlanState(); apply(fresh);
      setEditingId(null);
    } catch (error) { setSyncMsg({ tone: 'error', text: error?.message || '保存失败，请重试。' }); }
    finally { setBusyId(''); }
  };

  const confirm = async (c, edits) => {
    setBusyId(c.id);
    try {
      const data = await confirmPlanUpdate(c.id, edits);
      apply(data);
      setNotice(`已确认：「${(edits?.title ?? c.suggestion.title) || '更新'}」已按建议处理，可在时间线里撤销。`);
    } catch (error) { setSyncMsg({ tone: 'error', text: error?.message || '确认失败，请重试。' }); }
    finally { setBusyId(''); }
  };

  const ignore = async (c) => {
    setBusyId(c.id);
    try { await ignorePlanUpdate(c.id); const fresh = await getPlanState(); apply(fresh); }
    catch (error) { setSyncMsg({ tone: 'error', text: error?.message || '操作失败，请重试。' }); }
    finally { setBusyId(''); }
  };

  const undo = async (entry) => {
    if (!entry.confirmationId) return;
    setBusyId(entry.id);
    try { const data = await undoPlanUpdate(entry.confirmationId); apply(data); setNotice('已撤销该次更新，任务与进度已恢复。'); }
    catch (error) { setSyncMsg({ tone: 'error', text: error?.message || '撤销失败，请重试。' }); }
    finally { setBusyId(''); }
  };

  const saveConfirmEdit = async (c) => {
    setBusyId(c.id);
    try {
      const data = await editPlanUpdate(c.id, { title: editC.title, due: editC.due });
      apply(data);
      setEditCid(null);
    } catch (error) { setSyncMsg({ tone: 'error', text: error?.message || '保存失败，请重试。' }); }
    finally { setBusyId(''); }
  };

  if (loading && !state) return <main className="plan-page"><Spinner label="正在载入我的计划…"/></main>;
  if (pageError && !state) return <main className="plan-page"><div className="error-state" role="alert"><CircleHelp size={28}/><h2>暂时无法载入</h2><p>{pageError}</p><button className="primary" onClick={load}>重试 <RotateCcw size={17}/></button></div></main>;
  if (!state) return null;

  const { checklist, confirmations, timeline, email, progress, gmailConfigured } = state;
  const hasDemo = Boolean(email.demo) || timeline.some((t) => t.demo) || confirmations.some((c) => c.demo) || checklist.some((t) => t.source?.demo);
  const visible = filter === 'open' ? checklist.filter((t) => !t.done) : checklist;
  const pending = confirmations;

  return <main className="plan-page">
    <div className="plan-top">
      <div>
        <h1>我的计划</h1>
        <p className="plan-sub">从邮件里的下一步，到准备事项的完成。</p>
      </div>
      {hasDemo && <span className="demo-badge" title="演示数据与真实数据分开，可随时忽略">演示模式</span>}
    </div>

    {notice && <p className="plan-notice" role="status">{notice}</p>}

    {/* 一、邮箱辅助推进：连接状态 + 同步 + 连接设置 */}
    <section className="plan-email" aria-label="邮箱辅助推进">
      <div className="plan-email-row">
        <span className="plan-email-title"><Mail size={18} aria-hidden="true"/>邮箱辅助推进</span>
        <span className={`plan-email-state ${email.connected ? 'on' : ''}`}>{email.connected ? `已连接${email.account ? ` · ${email.account}` : ''}` : '未连接'}{email.demo ? ' · 演示数据' : ''}</span>
        <span className="plan-email-actions">
          {email.connected
            ? <>
                <button className="plan-btn" onClick={() => doSync(false)} disabled={syncing}>{syncing ? '同步中…' : '同步邮件'}</button>
                <button className="plan-btn ghost" onClick={disconnect} disabled={busyId === 'email'}>断开连接</button>
              </>
            : <>
                <button className="plan-btn" onClick={connect}>连接 Gmail（只读）</button>
                <button className="plan-btn ghost" onClick={() => doSync(true)} disabled={syncing}>{syncing ? '同步中…' : '载入演示邮件'}</button>
              </>}
          <button className="plan-btn ghost icon-only" aria-expanded={settingsOpen} aria-label="连接设置" onClick={() => setSettingsOpen(o => !o)}><Settings size={16}/></button>
        </span>
      </div>
      <div className="plan-email-meta">
        {email.lastSyncStatus === 'never' && <span>还没有同步过。</span>}
        {email.lastSyncStatus === 'success' && <span>上次同步 {fmtDate(email.lastSync)}，成功。</span>}
        {email.lastSyncStatus === 'failed' && <span className="plan-meta-error">上次同步 {fmtDate(email.lastSync)} 失败：{email.lastError || '原因未知'}。可重试。</span>}
        {email.lastSyncStatus === 'auth_expired' && <span className="plan-meta-error">授权已失效：请重新连接 Gmail（只读），已确认任务会保留。</span>}
        <span className="plan-readonly-note">只读授权：不会发送、删除或修改你的任何邮件。</span>
      </div>
      {settingsOpen && <div className="plan-settings">
        {gmailConfigured
          ? <p>服务端已配置 Gmail OAuth 凭据。点击「连接 Gmail（只读）」会跳转到 Google 授权页，授权范围只有 <code>gmail.readonly</code>；凭据保存在服务端，前端不接触。</p>
          : <p>真实授权尚未可用：服务端缺少 OAuth 凭据。需要在服务端环境变量配置 <code>GMAIL_CLIENT_ID</code>、<code>GMAIL_CLIENT_SECRET</code>、<code>GMAIL_REDIRECT_URI</code>（Google Cloud OAuth 客户端，范围 gmail.readonly）。配置好后再点「连接 Gmail（只读）」。现在可以先用「载入演示邮件」体验确认流程，演示邮件与真实邮件分开。</p>}
        <p>同步范围默认「未读且近 30 天」，识别收件确认、补交资料、面试邀请、时间变更与申请结果；每条更新都要你确认后才会生效。</p>
      </div>}
      {syncMsg && <p className={`plan-sync-msg ${syncMsg.tone}`} role="status">{syncMsg.text}</p>}
    </section>

    {/* 二、等待确认的邮件更新 */}
    <section className="plan-confirm-area" aria-label="等待确认的邮件更新">
      <h2 className="plan-h2">{pending.length ? `邮件里有 ${pending.length} 项更新，等你确认` : '邮件更新'}{pending.length ? <span className="plan-tag warn">待确认</span> : null}</h2>
      {pending.length === 0 && <p className="plan-empty">还没有等待确认的更新。{email.connected || email.demo ? '同步邮件后，识别结果会先出现在这里。' : '连接邮箱或载入演示邮件后开始。'}</p>}
      <div className="plan-confirm-list">
        {pending.map((c) => <article key={c.id} className={`plan-confirm-card ${c.demo ? 'demo' : ''}`}>
          <div className="plan-confirm-head">
            <span className="plan-mail-src"><Mail size={14} aria-hidden="true"/> 来自{c.mailLabel}{c.demo && <span className="plan-tag demo">演示</span>}</span>
            <span className="plan-cat">{CATEGORY_LABEL[c.category] || c.category}</span>
          </div>
          <div className="plan-confirm-body">
            <div className="plan-confirm-main">
              {editCid === c.id ? <div className="plan-confirm-edit">
                <label>任务名称<input value={editC.title} onChange={(e) => setEditC({ ...editC, title: e.target.value })}/></label>
                <label>截止日期<input type="date" value={editC.due} onChange={(e) => setEditC({ ...editC, due: e.target.value })}/></label>
                <div className="plan-confirm-edit-actions">
                  <button className="plan-btn" disabled={busyId === c.id || !editC.title.trim()} onClick={() => saveConfirmEdit(c)}>保存</button>
                  <button className="plan-btn ghost" onClick={() => setEditCid(null)}>取消</button>
                </div>
              </div> : <>
                <strong>{SUGGEST_LABEL[c.suggestion.type]}{c.suggestion.type !== 'note' ? `：${c.suggestion.title}` : `：${c.suggestion.title}`}</strong>
                <span className="plan-due">截止日期：{c.suggestion.due ? c.suggestion.due : <em className="plan-unknown">待确认（邮件没写清日期/时区，不会自动编造）</em>}</span>
                {c.snippet && <blockquote className="plan-snippet">「{c.snippet}」</blockquote>}
              </>}
            </div>
            {editCid !== c.id && <div className="plan-confirm-actions">
              <button className="plan-btn" disabled={busyId === c.id || (c.suggestion.type !== 'note' && !c.suggestion.title.trim())} onClick={() => confirm(c)}>{c.suggestion.type === 'note' ? '确认记录' : '确认并加入'}</button>
              <span className="plan-confirm-secondary">
                <button className="plan-btn ghost" onClick={() => { setEditCid(c.id); setEditC({ title: c.suggestion.title, due: c.suggestion.due }); }}>编辑</button>
                <button className="plan-btn ghost" disabled={busyId === c.id} onClick={() => ignore(c)}>忽略</button>
              </span>
            </div>}
          </div>
          <p className="plan-confirm-foot">确认后才会改动准备清单并记录时间线；确认前不会影响任何任务、进度或申请状态。</p>
        </article>)}
      </div>
    </section>

    {/* 三、准备清单 + 统一进度 */}
    <section className="plan-list-area" aria-label="准备清单">
      <div className="plan-list-head">
        <h2 className="plan-h2">准备清单</h2>
        <div className="plan-filter" role="tablist" aria-label="筛选任务">
          <button className={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')}>全部</button>
          <button className={filter === 'open' ? 'on' : ''} onClick={() => setFilter('open')}>未完成</button>
        </div>
        <span className="plan-add-inline">
          <input aria-label="新任务名称" placeholder="手动添加任务…" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') addItem(); }}/>
          <input aria-label="截止日期" type="date" value={newDue} onChange={(e) => setNewDue(e.target.value)}/>
          <button className="plan-btn" onClick={addItem} aria-label="添加任务"><Plus size={15}/></button>
        </span>
      </div>
      {addError && <p className="plan-inline-error" role="alert">{addError}</p>}
      {progress.total === 0
        ? <div className="plan-empty-block"><Sparkles size={20} aria-hidden="true"/><p>还没有准备事项。可以先完成三步匹配再一键加入计划；也可以不匹配，直接从上方手动添加，或连接邮箱让相关邮件自动变成待确认的任务。</p></div>
        : <>
            <div className="plan-progress">
              <span className="plan-progress-label">准备进度</span>
              <div className="plan-progress-bar"><span style={{ width: `${Math.round((progress.done / progress.total) * 100)}%` }}/></div>
              <span className="plan-progress-num">已完成 {progress.done} / {progress.total} 项（{Math.round((progress.done / progress.total) * 100)}%）</span>
            </div>
            <ul className="plan-items">
              {visible.map((item) => <li key={item.id} className={item.done ? 'done' : ''}>
                <label className="plan-check">
                  <input type="checkbox" checked={item.done} disabled={busyId === item.id} onChange={() => toggleDone(item)} aria-label={item.done ? `重新打开「${item.title}」` : `完成「${item.title}」`}/>
                  <span className="plan-box">{item.done && <Check size={15} strokeWidth={3}/>}</span>
                </label>
                {editingId === item.id ? <span className="plan-edit">
                  <input value={editTitle} onChange={(e) => setEditTitle(e.target.value)} aria-label="任务名称"/>
                  <input type="date" value={editDue} onChange={(e) => setEditDue(e.target.value)} aria-label="截止日期"/>
                  <button className="plan-btn" disabled={busyId === item.id || !editTitle.trim()} onClick={saveEdit}>保存</button>
                  <button className="plan-btn ghost" onClick={() => setEditingId(null)}>取消</button>
                </span> : <span className="plan-item-body">
                  <strong>{item.title}</strong>
                  <small>{item.due && <>截止 {item.due} · </>}{item.source?.demo && <em className="plan-tag demo">演示</em>}{item.source?.label || '手动添加'}{item.doneAt && ` · 完成于 ${fmtDay(item.doneAt)}`}</small>
                </span>}
                <span className="plan-item-actions">
                  {item.done
                    ? <button className="plan-link" disabled={busyId === item.id} onClick={() => toggleDone(item)}>重新打开</button>
                    : <button className="plan-link" onClick={() => { setEditingId(item.id); setEditTitle(item.title); setEditDue(item.due || ''); }}>编辑</button>}
                </span>
              </li>)}
              {visible.length === 0 && <li className="plan-none">没有未完成的任务——全部搞定了。</li>}
            </ul>
          </>}
      <p className="plan-progress-note">准备进度只统计这里的清单完成情况，不代表入境处的审批进度。</p>
    </section>

    {/* 四、最近动态（可折叠） */}
    <details className="plan-timeline" open>
      <summary>最近动态 <ChevronDown size={16} aria-hidden="true"/></summary>
      {timeline.length === 0 ? <p className="plan-empty">还没有动态。添加任务、完成事项或确认邮件更新后会出现在这里。</p> : <ul>
        {timeline.slice(0, 30).map((t) => <li key={t.id}>
          <span className="plan-tl-dot" aria-hidden="true"/>
          <span className="plan-tl-text">{fmtDay(t.at)} · {t.text}{t.demo && <em className="plan-tag demo">演示</em>}{t.mailLabel && <small>（来源：{t.mailLabel}）</small>}</span>
          {t.confirmationId && <button className="plan-link" disabled={busyId === t.id} onClick={() => undo(t)}>撤销</button>}
        </li>)}
      </ul>}
    </details>

    {onNavigate && <button className="plan-back-service" onClick={() => onNavigate('/service')}>需要政策解释与 AI 追问？回到服务页 <ArrowRight size={16}/></button>}
  </main>;
}
