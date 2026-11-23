import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, ArrowRight, CalendarDays, Check, CircleHelp, Clock, ExternalLink, Flag, ListChecks, Mail, Plus, RotateCcw, Settings, Sparkles } from 'lucide-react';
import { getPlanState, addPlanItem, patchPlanItem, confirmPlanUpdate, ignorePlanUpdate, undoPlanUpdate, editPlanUpdate, syncPlanEmail, disconnectPlanEmail, getEmailAuthUrl } from './lib/api.js';
import { GOAL_NAME } from './lib/constants.js';

/* 我的计划（个人行动台）：左侧概览 + 右侧「下一步 → 清单 / 邮件 → 截止 / 动态」。
   准备进度只统计清单完成情况，不代表签证审批或入境处审核状态。 */

const CATEGORY_LABEL = { receipt_ack: '收件确认', resubmit: '补交资料', interview: '面试邀请', reschedule: '时间变更', result: '申请结果', note: '记录' };
const SUGGEST_LABEL = { add: '建议新增待办', update: '建议修改原任务', note: '建议记录（不改变任务）' };

const fmtDate = (iso) => {
  if (!iso) return '';
  try { return new Date(iso).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }); } catch { return iso; }
};
const fmtDay = (iso) => {
  if (!iso) return '';
  try { return new Date(iso).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' }); } catch { return iso; }
};
/* 截止日期统一按 YYYY-MM-DD 原样解析，不经过时区换算 */
const fmtDue = (d) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d || ''));
  return m ? `${Number(m[2])} 月 ${Number(m[3])} 日` : (d || '');
};
const localToday = () => {
  const t = new Date();
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
};

function Spinner({ label }) { return <div className="loading-list" aria-live="polite"><div className="spinner"/> {label}</div>; }

/* 动态里的 ISO 日期包成不可断行片段，避免「2026-12-」被折到下一行 */
const withNowrapDates = (text) => String(text || '').split(/(\d{4}-\d{2}-\d{2})/g).map((part, i) =>
  /^\d{4}-\d{2}-\d{2}$/.test(part) ? <span key={i} className="wb-nowrap">{part}</span> : part
);

export default function PlanPage({ onNavigate, onOpenChat }) {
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
  /* 单屏模式：各卡默认只显示摘要，卡内「查看全部 / 收起」切换（不依赖静默滚动） */
  const [moreOpen, setMoreOpen] = useState({ list: false, mail: false, due: false, act: false });
  const [addOpen, setAddOpen] = useState(false); /* 添加行默认收起，点「添加事项」才展开，给清单行留高度 */
  const [gateClosed, setGateClosed] = useState(false); /* 未完成匹配的引导弹窗：本次访问内可关闭 */
  const [openCid, setOpenCid] = useState(null); /* 邮件更新：展开哪一条 */
  const [busyId, setBusyId] = useState('');
  const abortRef = useRef(null);
  const addRef = useRef(null);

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

  /* 引导弹窗：打开时锁背景滚动，Esc 可关（✕ 同效），关掉后本次访问不再弹 */
  const gateOpen = !gateClosed && state?.profileReady === false;
  useEffect(() => {
    if (!gateOpen) return;
    const onKey = (e) => { if (e.key === 'Escape') setGateClosed(true); };
    const prev = document.body.style.overflow;
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [gateOpen]);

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
      setOpenCid(null);
      setNotice(`已确认：「${(edits?.title ?? c.suggestion.title) || '更新'}」已按建议处理，可在时间线里撤销。`);
    } catch (error) { setSyncMsg({ tone: 'error', text: error?.message || '确认失败，请重试。' }); }
    finally { setBusyId(''); }
  };

  const ignore = async (c) => {
    setBusyId(c.id);
    try { await ignorePlanUpdate(c.id); const fresh = await getPlanState(); apply(fresh); setOpenCid(null); }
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

  const focusAdd = () => { setAddOpen(true);
    addRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    addRef.current?.focus({ preventScroll: true });
  };

  if (loading && !state) return <main className="plan-page"><Spinner label="正在载入我的计划…"/></main>;
  if (pageError && !state) return <main className="plan-page"><div className="error-state" role="alert"><CircleHelp size={28}/><h2>暂时无法载入</h2><p>{pageError}</p><button className="primary" onClick={load}>重试 <RotateCcw size={17}/></button></div></main>;
  if (!state) return null;

  const { checklist, confirmations, timeline, email, progress, gmailConfigured, goals } = state;
  const hasDemo = Boolean(email.demo) || timeline.some((t) => t.demo) || confirmations.some((c) => c.demo) || checklist.some((t) => t.source?.demo);
  const visible = filter === 'open' ? checklist.filter((t) => !t.done) : checklist;
  const pending = confirmations;

  const today = localToday();
  const byDue = (a, b) => String(a.due).localeCompare(String(b.due));
  const openTasks = checklist.filter((t) => !t.done);
  const overdue = openTasks.filter((t) => t.due && t.due < today).sort(byDue);
  const withDue = openTasks.filter((t) => t.due).sort(byDue);
  /* 下一步任务以服务端派生的 nextTaskId 为准（口径：逾期最早 → 有截止最早 → 第一个未完成） */
  const nextTask = checklist.find((t) => t.id === state.nextTaskId && !t.done) || overdue[0] || withDue[0] || openTasks[0] || null;
  const dueList = withDue; /* 正方形卡内滚动展示全部，不再截前 5 条 */
  const pct = progress.total ? Math.round((progress.done / progress.total) * 100) : 0;
  const goalNames = (goals || []).map((g) => GOAL_NAME[g] || g);
  /* 任务状态胶囊：服务端派生 status（done/late/doing/todo），前端只负责文案与配色 */
  const chipOf = (t) => t.done ? ['done', '已完成'] : t.status === 'late' ? ['late', '已逾期'] : t.status === 'doing' ? ['doing', '进行中'] : ['todo', '待开始'];

  /* 单屏模式：卡片展开/收起切换 */
  const togMore = (k) => setMoreOpen((o) => ({ ...o, [k]: !o[k] }));

  return <main className="plan-page plan-wb">
    <div className="wb-grid">
      {/* ============ 左侧：深松绿倒梯形概览（贴边、无圆角、右缘斜切 + 天际线） ============ */}
      <aside className="wb-aside" aria-label="计划概览">
        {hasDemo
          ? <span className="wb-demo-pill">演示计划</span>
          : <button type="button" className="wb-demo-pill" onClick={() => doSync(true)} disabled={syncing} title="载入演示邮件，体验「邮件更新 → 确认 → 进入清单」流程">演示计划</button>}
        <h1 className="wb-title">我的计划</h1>
        <p className="wb-sub">来港规划<br/>个人方案</p>
        {!goalNames.length && onNavigate && <button className="wb-aside-btn" onClick={() => onNavigate('/quiz')}>匹配来港路径 <ArrowRight size={14}/></button>}

        <div className="wb-rule" aria-hidden="true"/>

        <p className="wb-progress-label">清单完成度</p>
        <p className="wb-progress-num"><strong>{progress.done}</strong> / {progress.total} 项（{pct}%）</p>
        <div className="wb-bar" role="progressbar" aria-valuenow={pct} aria-valuemin="0" aria-valuemax="100" aria-label="准备清单完成度"><span style={{ width: `${pct}%` }}/></div>

        <ul className="wb-counts">
          <li><i className="wb-ring wb-ring-done" aria-hidden="true"/><span>已完成</span><b>{progress.done}</b></li>
          <li><i className="wb-ring wb-ring-doing" aria-hidden="true"/><span>进行中</span><b>{progress.doing}</b></li>
          <li><i className="wb-ring" aria-hidden="true"/><span>待开始</span><b>{progress.todo}</b></li>
        </ul>

        <svg className="wb-skyline" viewBox="0 0 172 90" fill="none" aria-hidden="true">
          <g stroke="#8fbfa8" strokeWidth="1.3" fill="none" strokeLinejoin="round">
            <path d="M4 88 V72 h9 V62 h7 v26"/>
            <path d="M26 88 V54 h11 V46 h6 v42"/>
            <path d="M50 88 V66 h8 v-8 h9 v30"/>
            <path d="M78 88 V32 L87 16 L96 32 V88"/>
            <path d="M87 16 V8"/>
            <path d="M78 44 h18 M78 58 h18 M78 72 h18"/>
            <path d="M108 88 V58 h10 V48 h8 v40"/>
            <path d="M134 88 V48 h12 v40"/>
            <path d="M134 56 h12 M134 66 h12 M134 76 h12"/>
            <line x1="0" y1="88" x2="172" y2="88"/>
          </g>
        </svg>
        <p className="wb-aside-foot">准备进度只统计这里的清单完成情况，不代表签证审批或入境处审核进度。</p>
      </aside>

      <div className="wb-main">
        {notice && <p className="plan-notice" role="status">{notice}</p>}
        {/* ============ 右侧顶部：下一步行动（淡柠檬横条，对齐参考稿：只留标题 + 副文案 + 日期框） ============ */}
        <section className="wb-next" aria-label="下一步行动">
          <div className="wb-next-head">
            <Flag size={26} className="wb-next-flag" aria-hidden="true"/>
            <div className="wb-next-main">
              <h2 className="wb-next-title"><span>下一步：</span>{nextTask ? nextTask.title : '从第一项准备事项开始'}</h2>
              <p className="wb-next-meta">
                {nextTask
                  ? (nextTask.desc || '按你的节奏安排，可在清单里随时编辑。')
                  : '清单还是空的：添加一项，或先匹配来港路径。'}
              </p>
            </div>
          </div>
          {nextTask && <div className={`wb-next-datebox ${nextTask.due && nextTask.due < today ? 'over' : ''}`}>
            <CalendarDays size={20} aria-hidden="true"/>
            <div>
              <small>{nextTask.due ? (nextTask.due < today ? '已逾期 · 截止日期' : '建议完成日期') : '未设截止日期'}</small>
              <strong>{nextTask.due ? fmtDue(nextTask.due) : '—'}</strong>
            </div>
          </div>}
        </section>

        {/* ============ 四个等大正方形卡：清单 / 邮件 / 截止 / 动态（同一 2×2 网格） ============ */}
        <div className="wb-squares">
          {/* —— 1 准备清单 —— */}
          <section className={`wb-card wb-list ${moreOpen.list ? 'is-open' : ''}`} aria-label="准备清单">
            <header className="wb-card-head">
              <h2><ListChecks size={19} aria-hidden="true"/>准备清单<span className="wb-count">（共 {progress.total} 项）</span></h2>
              <div className="wb-tools">
                <div className="wb-seg" role="group" aria-label="筛选任务">
                  <button className={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')} aria-pressed={filter === 'all'}>全部</button>
                  <button className={filter === 'open' ? 'on' : ''} onClick={() => setFilter('open')} aria-pressed={filter === 'open'}>未完成</button>
                </div>
              </div>
            </header>

            <div className="wb-card-body">
              <div className="wb-card-inner">
                {addOpen && <div className="wb-add">
                  <input ref={addRef} aria-label="新任务名称" placeholder="添加一项准备事项…" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') addItem(); }}/>
                  <label className="wb-add-due"><CalendarDays size={14} aria-hidden="true"/><input aria-label="截止日期" type="date" value={newDue} onChange={(e) => setNewDue(e.target.value)}/></label>
                  <button className="wb-btn solid sm" onClick={addItem}>添加</button>
                </div>}
                {addError && <p className="wb-inline-error" role="alert">{addError}</p>}

                {progress.total === 0
                  ? <div className="wb-empty">
                      <Sparkles size={20} aria-hidden="true"/>
                      <p>清单还没有内容。可以先完成三步匹配，把匹配结果加入计划。</p>
                      <div className="wb-empty-actions">
                        {onNavigate && <button className="wb-btn solid sm" onClick={() => onNavigate('/quiz')}>去匹配来港路径</button>}
                        <button className="wb-btn quiet sm" onClick={focusAdd}>手动添加</button>
                      </div>
                    </div>
                  : <ul className="wb-rows">
                      {(moreOpen.list ? visible : visible.slice(0, 4)).map((item) => {
                        const isOver = item.due && !item.done && item.due < today;
                        const [chipCls, chipText] = chipOf(item);
                        return <li key={item.id} className={`wb-row ${item.done ? 'is-done' : ''}`}>
                          <label className="plan-check">
                            <input type="checkbox" checked={item.done} disabled={busyId === item.id} onChange={() => toggleDone(item)} aria-label={item.done ? `重新打开「${item.title}」` : `完成「${item.title}」`}/>
                            <span className="plan-box">{item.done && <Check size={15} strokeWidth={3}/>}</span>
                          </label>
                          {editingId === item.id
                            ? <div className="wb-edit">
                                <input value={editTitle} onChange={(e) => setEditTitle(e.target.value)} aria-label="任务名称"/>
                                <input type="date" value={editDue} onChange={(e) => setEditDue(e.target.value)} aria-label="截止日期"/>
                                <button className="wb-btn solid sm" disabled={busyId === item.id || !editTitle.trim()} onClick={saveEdit}>保存</button>
                                <button className="wb-btn quiet sm" onClick={() => setEditingId(null)}>取消</button>
                              </div>
                            : <div className="wb-row-main">
                                <strong>{item.title}</strong>
                                <small>{item.source?.label || '手动添加'}{item.source?.demo ? ' · 演示' : ''}{item.doneAt ? ` · 完成于 ${fmtDay(item.doneAt)}` : ''}</small>
                              </div>}
                          <span className={`wb-due ${isOver ? 'over' : ''}`}>{item.due ? fmtDue(item.due) : ''}</span>
                          <span className={`wb-state ${chipCls}`}>{chipText}</span>
                          <span className="wb-row-act">
                            {item.done
                              ? <button className="wb-link" disabled={busyId === item.id} onClick={() => toggleDone(item)}>重新打开</button>
                              : <button className="wb-link" onClick={() => { setEditingId(item.id); setEditTitle(item.title); setEditDue(item.due || ''); }}>编辑</button>}
                          </span>
                        </li>;
                      })}
                      {visible.length === 0 && <li className="wb-none">没有未完成的任务——全部搞定了。</li>}
                    </ul>}
                {visible.length > 4 && <div className="wb-more"><button className="wb-link" onClick={() => togMore('list')} aria-expanded={moreOpen.list}>{moreOpen.list ? '收起' : `查看全部 ${visible.length} 项 ›`}</button></div>}
              </div>
            </div>

            <footer className="wb-card-foot">
              <span>共 {progress.total} 项 · 已完成 {progress.done} 项</span>
              <button className="wb-link" onClick={focusAdd}><Plus size={13} aria-hidden="true"/>添加事项</button>
            </footer>
          </section>

          {/* —— 2 邮件更新 —— */}
          <aside className={`wb-card wb-mail ${moreOpen.mail ? 'is-open' : ''}`} aria-label="邮件更新">
            <header className="wb-card-head">
              <h2><Mail size={19} aria-hidden="true"/>邮件更新</h2>
              {pending.length > 0 && <span className="wb-badge">{pending.length} 项待确认</span>}
            </header>

            <div className="wb-card-body">
              <div className="wb-card-inner">
            {pending.length === 0
              ? <div className="wb-mini-empty">
                  <p>暂无待确认更新。</p>
                  {!email.connected && <button className="wb-link" onClick={() => doSync(true)} disabled={syncing}>{syncing ? '载入中…' : '载入演示邮件'}</button>}
                </div>
              : <ul className="wb-mails">
                  {(moreOpen.mail ? pending : pending.slice(0, 3)).map((c) => <li key={c.id} className="wb-mail-item">
                    <button className="wb-mail-row" onClick={() => setOpenCid(openCid === c.id ? null : c.id)} aria-expanded={openCid === c.id}>
                      <i className="wb-mdot" aria-hidden="true"/>
                      <strong>{c.suggestion.title}{c.demo && <em className="plan-tag demo">演示</em>}</strong>
                      <span className="wb-mail-date">{c.suggestion.due ? fmtDue(c.suggestion.due) : '日期待确认'}</span>
                    </button>
                    {openCid === c.id && <div className="wb-mail-detail">
                      {editCid === c.id
                        ? <div className="wb-mail-edit">
                            <input value={editC.title} onChange={(e) => setEditC({ ...editC, title: e.target.value })} aria-label="任务名称"/>
                            <input type="date" value={editC.due} onChange={(e) => setEditC({ ...editC, due: e.target.value })} aria-label="截止日期"/>
                            <div className="wb-mail-edit-actions">
                              <button className="wb-btn solid sm" disabled={busyId === c.id || !editC.title.trim()} onClick={() => saveConfirmEdit(c)}>保存</button>
                              <button className="wb-btn quiet sm" onClick={() => setEditCid(null)}>取消</button>
                            </div>
                          </div>
                        : <>
                            <p className="wb-mail-suggest">[{CATEGORY_LABEL[c.category] || c.category}] {SUGGEST_LABEL[c.suggestion.type]}：{c.suggestion.title}</p>
                            {c.snippet && <blockquote className="wb-snippet">「{c.snippet}」</blockquote>}
                            <p className="wb-mail-note">确认后才会改动清单；确认前不影响任何任务。</p>
                            <div className="wb-mail-actions">
                              <button className="wb-btn solid sm" disabled={busyId === c.id || (c.suggestion.type !== 'note' && !c.suggestion.title.trim())} onClick={() => confirm(c)}>{c.suggestion.type === 'note' ? '确认记录' : '确认并加入'}</button>
                              <button className="wb-link" onClick={() => { setEditCid(c.id); setEditC({ title: c.suggestion.title, due: c.suggestion.due }); }}>编辑</button>
                              <button className="wb-link muted" disabled={busyId === c.id} onClick={() => ignore(c)}>忽略</button>
                            </div>
                          </>}
                    </div>}
                  </li>)}
                </ul>}
            {pending.length > 3 && <div className="wb-more"><button className="wb-link" onClick={() => togMore('mail')} aria-expanded={moreOpen.mail}>{moreOpen.mail ? '收起' : `查看全部 ${pending.length} 条 ›`}</button></div>}
              </div>
            </div>

            <footer className="wb-mail-foot">
              <p className="wb-mail-state"><Mail size={13} aria-hidden="true"/>{email.connected ? `已连接${email.account ? ` · ${email.account}` : ''}` : '未连接邮箱'}{email.demo ? ' · 演示' : ''}</p>
              {email.connected
                ? <button className="wb-mail-connect" onClick={() => doSync(false)} disabled={syncing}><RotateCcw size={16} aria-hidden="true"/>{syncing ? '同步中…' : '同步邮件'}</button>
                : <button className="wb-mail-connect" onClick={connect} disabled={syncing}><ExternalLink size={16} aria-hidden="true"/>连接邮箱</button>}
              <div className="wb-mail-actions">
                {email.connected
                  ? <button className="wb-link muted" onClick={disconnect} disabled={busyId === 'email'}>断开邮箱</button>
                  : <>
                      <button className="wb-link" onClick={() => doSync(true)} disabled={syncing}>{syncing ? '载入中…' : '先看演示邮件'}</button>
                      <button className="wb-link muted" aria-expanded={settingsOpen} aria-label="连接设置" onClick={() => setSettingsOpen(o => !o)}><Settings size={14}/></button>
                    </>}
              </div>
              {email.lastSyncStatus === 'failed' && <p className="wb-mail-err">上次同步失败：{email.lastError || '原因未知'}，可重试。</p>}
              {email.lastSyncStatus === 'auth_expired' && <p className="wb-mail-err">授权已失效，请重新连接；已确认任务会保留。</p>}
              {settingsOpen && <div className="wb-mail-settings">
                {gmailConfigured
                  ? <p>服务端已配置 Gmail OAuth 凭据，授权范围只有 <code>gmail.readonly</code>；点击「连接邮箱」会跳转 Google 授权页。</p>
                  : <p>服务端缺少 <code>GMAIL_CLIENT_ID</code>、<code>GMAIL_CLIENT_SECRET</code>、<code>GMAIL_REDIRECT_URI</code>，真实授权暂不可用；可先用演示邮件体验确认流程。</p>}
              </div>}
              {syncMsg && <p className={`wb-sync-msg ${syncMsg.tone}`} role="status">{syncMsg.text}</p>}
            </footer>
          </aside>

          {/* —— 3 近期截止时间 —— */}
          <section className={`wb-card wb-due ${moreOpen.due ? 'is-open' : ''}`} aria-label="近期截止时间">
            <header className="wb-card-head"><h2><Clock size={18} aria-hidden="true"/>近期截止时间</h2></header>
            <div className="wb-card-body">
              <div className="wb-card-inner">
                {dueList.length === 0
                  ? <div className="wb-mini-empty"><p>还没有设置截止日期的任务。</p><button className="wb-link" onClick={focusAdd}>添加一项并选日期</button></div>
                  : <ul className="wb-due-list">
                      {(moreOpen.due ? dueList : dueList.slice(0, 3)).map((t) => {
                        const [chipCls, chipText] = chipOf(t);
                        return <li key={t.id}>
                          <span className={`wb-due-date ${t.due < today ? 'over' : ''}`}>{fmtDue(t.due)}</span>
                          <span className="wb-due-title">{t.title}</span>
                          <span className={`wb-state ${chipCls}`}>{chipText}</span>
                        </li>;
                      })}
                    </ul>}
                {dueList.length > 3 && <div className="wb-more"><button className="wb-link" onClick={() => togMore('due')} aria-expanded={moreOpen.due}>{moreOpen.due ? '收起' : `查看全部 ${dueList.length} 项 ›`}</button></div>}
              </div>
            </div>
            <footer className="wb-card-foot"><span>按截止日期由近到远排列</span></footer>
          </section>

          {/* —— 4 最近动态 —— */}
          <section className={`wb-card wb-act ${moreOpen.act ? 'is-open' : ''}`} aria-label="最近动态">
            <header className="wb-card-head"><h2><Activity size={18} aria-hidden="true"/>最近动态</h2></header>
            <div className="wb-card-body">
              <div className="wb-card-inner">
                {timeline.length === 0
                  ? <div className="wb-mini-empty"><p>还没有动态。添加或完成事项后会记录在这里。</p></div>
                  : <ul className="wb-act-list">
                      {(moreOpen.act ? timeline.slice(0, 8) : timeline.slice(0, 4)).map((t) => <li key={t.id}>
                        <i className="wb-act-dot" aria-hidden="true"/>
                        <span className="wb-act-text">{withNowrapDates(t.text)}{t.demo && <em className="plan-tag demo">演示</em>}</span>
                        <span className="wb-act-date">{fmtDay(t.at)}</span>
                        {t.confirmationId && <button className="wb-link muted" disabled={busyId === t.id} onClick={() => undo(t)}>撤销</button>}
                      </li>)}
                    </ul>}
                {timeline.length > 4 && <div className="wb-more"><button className="wb-link" onClick={() => togMore('act')} aria-expanded={moreOpen.act}>{moreOpen.act ? '收起' : `查看全部 ${Math.min(timeline.length, 8)} 条 ›`}</button></div>}
              </div>
            </div>
            <footer className="wb-card-foot"><span>最近 {Math.min(timeline.length, 8)} 条 · 完整记录保留在本会话</span></footer>
          </section>
        </div>

        <footer className="wb-foot">
          {onNavigate && <button className="wb-link muted" onClick={() => onNavigate('/service')}>回到服务页看政策解释 <ArrowRight size={13}/></button>}
        </footer>
      </div>
    </div>

    {/* 未完成三步匹配的引导弹窗：误滑进计划页时给出唯一回程按钮（✕ 可暂时关闭） */}
    {gateOpen && <div className="plan-gate" role="dialog" aria-modal="true" aria-labelledby="plan-gate-title">
      <div className="plan-gate-modal">
        <div className="plan-gate-head">
          <span>我的计划</span>
          <button type="button" className="plan-gate-close" onClick={() => setGateClosed(true)} aria-label="关闭">✕</button>
        </div>
        <div className="plan-gate-body">
          <div className="plan-gate-icon" aria-hidden="true"><span className="plan-gate-needle"/></div>
          <p className="plan-gate-title" id="plan-gate-title">你还没完成三步匹配</p>
          <button type="button" className="plan-gate-btn" onClick={() => onNavigate && onNavigate('/quiz')}>返回政策匹配页 <span className="plan-gate-arrow">→</span></button>
        </div>
      </div>
    </div>}
  </main>;
}
