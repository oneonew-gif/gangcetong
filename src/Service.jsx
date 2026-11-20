import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Check, ChevronDown, CircleHelp, Pencil, RefreshCw, RotateCcw, Sparkles, Trash2, X } from 'lucide-react';
import { GOALS, GOAL_NAME, statusText, statusIcon, checkText } from './lib/constants.js';
import { getMemory, deleteMemory, patchTodo, recomputeTodos, getReminders, saveReminder, deleteReminder, aiStatus, chatStream } from './lib/api.js';

const HK_TZ = 'Asia/Hong_Kong';
function hkTime(iso) {
  if (!iso) return '';
  try { return new Date(iso).toLocaleString('zh-Hans-CN', { timeZone: HK_TZ, hour12: false }); } catch { return iso; }
}

/* 目标级建议：以「现在可以做什么」为中心 */
function goalAdvice(g, pendingTodos) {
  if (g.status === 'ready') {
    const todo = pendingTodos.find(t => t.goal === g.goalId);
    return todo ? { tone: 'ready', text: `现在可以推进：${todo.title}` } : { tone: 'ready', text: `现在可以推进：${g.route}` };
  }
  if (g.status === 'prerequisite') {
    const gate = (g.checks || []).find(c => c.status === 'unmet' && c.gate);
    return { tone: 'prerequisite', text: `先完成前置事项：${gate?.label || g.route}` };
  }
  if (g.status === 'needs_info') {
    const uk = (g.checks || []).find(c => c.status === 'unknown');
    return { tone: 'needs_info', text: `需要补充信息：${uk?.label || '回问卷补充相关答案'}` };
  }
  return { tone: 'ineligible', text: '当前路径不适用；可查看其他经核实的路径或调整资料。' };
}

const CHAT_CHIPS = ['下一步该做什么？', '我的待办有哪些没完成？', '总结一下我的情况'];

export default function ServicePage({ profile, onEditProfile, onGoQuiz, onNavigate }) {
  const [memory, setMemory] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(true);
  const [todoBusy, setTodoBusy] = useState('');
  const [editingTodo, setEditingTodo] = useState(null);
  const [editTitle, setEditTitle] = useState('');
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);

  /* 提醒（邮箱优先） */
  const [remState, setRemState] = useState(null);
  const [remForm, setRemForm] = useState({ channel: 'email', contact: '', time: '09:00' });
  const [remMessage, setRemMessage] = useState('');
  const [remError, setRemError] = useState('');
  const [remBusy, setRemBusy] = useState(false);

  /* 聊天 */
  const [aiOk, setAiOk] = useState('checking'); /* checking | ready | unavailable */
  const [messages, setMessages] = useState([]);
  const [chatInput, setChatInput] = useState('');
  const [chatBusy, setChatBusy] = useState(false);
  const [chatError, setChatError] = useState('');
  const chatRef = useRef(null);
  const listRef = useRef(null);
  const drawerListRef = useRef(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const data = await getMemory();
      setMemory(data.memory);
      setLoadError('');
    } catch (e) {
      setLoadError(e?.message || '暂时无法读取你的资料');
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  useEffect(() => {
    getReminders().then((d) => {
      setRemState(d.status);
      if (d.reminder) setRemForm({ channel: d.reminder.channel || 'email', contact: d.reminder.contact || '', time: d.reminder.time || '09:00' });
    }).catch(() => setRemState(null));
  }, []);

  useEffect(() => {
    aiStatus().then((s) => setAiOk(s.available ? 'ready' : 'unavailable')).catch(() => setAiOk('unavailable'));
    return () => chatRef.current?.abort();
  }, []);

  useEffect(() => { [listRef.current, drawerListRef.current].forEach(el => { if (el) el.scrollTop = el.scrollHeight; }); }, [messages, drawerOpen]);

  const plan = memory?.plan;
  const todos = memory?.todos || [];
  const pendingTodos = useMemo(() => todos.filter(t => !t.done), [todos]);

  const toggleTodo = async (todo) => {
    setTodoBusy(todo.id);
    try {
      const data = await patchTodo({ id: todo.id, done: !todo.done });
      setMemory(m => ({ ...m, todos: data.todos }));
    } catch (e) { setLoadError(e?.message || '待办更新失败'); }
    finally { setTodoBusy(''); }
  };

  const saveTodoTitle = async (todo) => {
    const title = editTitle.trim();
    setEditingTodo(null);
    if (!title || title === todo.title) return;
    setTodoBusy(todo.id);
    try {
      const data = await patchTodo({ id: todo.id, title });
      setMemory(m => ({ ...m, todos: data.todos }));
    } catch (e) { setLoadError(e?.message || '待办更新失败'); }
    finally { setTodoBusy(''); }
  };

  const recompute = async () => {
    setTodoBusy('__all__');
    try {
      const data = await recomputeTodos();
      setMemory(m => ({ ...m, todos: data.todos, plan: data.plan }));
    } catch (e) { setLoadError(e?.message || '重新计算失败'); }
    finally { setTodoBusy(''); }
  };

  const submitReminder = async (paused) => {
    setRemBusy(true); setRemError(''); setRemMessage('');
    try {
      const body = { ...remForm, paused: Boolean(paused) };
      if (!paused && remState?.reminder?.contact === remForm.contact) body.paused = remState.reminder.paused;
      const data = await saveReminder(body);
      setRemMessage(data.reminder.note);
    } catch (e) { setRemError(e?.message || '提醒设置失败'); }
    finally { setRemBusy(false); }
  };

  const cancelReminder = async () => {
    setRemBusy(true); setRemMessage('');
    try { await deleteReminder(); setRemMessage('提醒已取消。'); setRemForm({ channel: 'email', contact: '', time: '09:00' }); }
    catch (e) { setRemError(e?.message || '取消失败'); }
    finally { setRemBusy(false); }
  };

  const ask = async (preset) => {
    const text = typeof preset === 'string' ? preset : chatInput;
    if (!text.trim() || chatBusy) return;
    if (typeof preset !== 'string') setChatInput('');
    chatRef.current?.abort();
    const controller = new AbortController();
    chatRef.current = controller;
    setChatBusy(true); setChatError('');
    setMessages(m => [...m, { role: 'user', text }, { role: 'ai', text: '' }]);
    try {
      const result = await chatStream({
        kind: 'general',
        question: text,
        signal: controller.signal,
        onDelta: (chunk) => setMessages(m => { const copy = [...m]; copy[copy.length - 1] = { role: 'ai', text: copy[copy.length - 1].text + chunk }; return copy; })
      });
      if (result.available === false) {
        setMessages(m => m.slice(0, -1));
        setChatError('聊天暂不可用（未配置 AI 模型）。规则结果、待办与浏览功能不受影响。');
      }
    } catch (e) {
      setMessages(m => m.slice(0, -1));
      setChatError(e?.message || '回答中断，请重试。');
    } finally {
      setChatBusy(false);
    }
  };

  if (loading && !memory) return <main className="policy-page"><div className="loading-list" aria-live="polite"><div className="spinner"/> 正在读取你的资料…</div></main>;

  if (loadError && !memory) return <main className="policy-page"><div className="error-state" role="alert"><CircleHelp size={28}/><h2>暂时无法读取资料</h2><p>{loadError}</p><button className="primary" onClick={refresh}>重试 <RotateCcw size={17}/></button></div></main>;

  if (!memory || !memory.plan) return <main className="policy-page service-empty">
    <div className="error-state" role="status">
      <CircleHelp size={28}/>
      <h2>还没有生成你的计划</h2>
      <p>先选择目标、填写问卷，提交后会自动保存你的资料并生成个性化建议、路径状态与待办清单。</p>
      <button className="primary" onClick={onGoQuiz}>去填写问卷 <ArrowRight size={18}/></button>
    </div>
  </main>;

  const goalResults = plan.goals || [];
  const policies = plan.policies || [];
  const goalGroups = [...new Set(todos.map(t => t.goal))];
  const savedProfile = memory.profile || {};

  /* 聊天主体：侧栏卡与悬浮抽屉共用同一份对话状态 */
  const renderChat = (ref) => <>
    {aiOk === 'checking' && <p className="exp-hint">正在连接 AI…</p>}
    {aiOk === 'unavailable' && <p className="exp-hint">聊天暂不可用（未配置 AI 模型）。规则结果与待办不受影响。</p>}
    {aiOk === 'ready' && <>
      <div className="chat-list" ref={ref} aria-live="polite">
        {messages.length === 0 && <p className="exp-hint">回答基于你的最新资料与已核实政策，不会改变规则结论、编造政策或承诺获批。</p>}
        {messages.map((m, i) => <div key={i} className={`chat-msg ${m.role}`}>{m.text || (m.role === 'ai' ? '…' : '')}</div>)}
      </div>
      <div className="exp-chips">{CHAT_CHIPS.map(q => <button key={q} disabled={chatBusy} onClick={() => ask(q)}>{q}</button>)}</div>
      <div className="chat-input-row">
        <textarea value={chatInput} onChange={e => setChatInput(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(); } }} rows={2} aria-label="向助手提问" placeholder="写下你的问题…"/>
        <button onClick={() => ask()} disabled={chatBusy || !chatInput.trim()}>{chatBusy ? '回答中' : '发送'}</button>
      </div>
      {chatError && <p className="inline-error" role="alert">{chatError}</p>}
    </>}
  </>;

  return <main className="service-page">
    <div className="service-top">
      <div>
        <span className="small-kicker">我的服务页</span>
        <h1>现在可以做什么？</h1>
        <p className="service-sub">资料保存于服务端（匿名会话 {memory.savedAt ? `· 更新于 ${hkTime(memory.savedAt)}` : ''}）。修改资料或完成待办后，建议与规则结果会同步更新。</p>
      </div>
      <button className="primary" onClick={() => onEditProfile('basics')}>修改个人情况 <ArrowRight size={18}/></button>
    </div>

    {/* 个性化建议 */}
    <section className="service-section" aria-label="个性化建议">
      <h2>给你的建议</h2>
      <div className="advice-list">
        {goalResults.map(g => {
          const advice = goalAdvice(g, pendingTodos);
          return <div key={g.goalId} className={`advice-card tone-${advice.tone}`}>
            <span className={`status ${g.status}`}><i aria-hidden="true">{statusIcon[g.status]}</i>{statusText[g.status]}</span>
            <strong>{GOAL_NAME[g.goalId] || g.goalId}</strong>
            <p>{advice.text}</p>
          </div>;
        })}
      </div>
    </section>

    {/* 路径状态 */}
    <section className="service-section" aria-label="当前路径">
      <h2>当前可行路径</h2>
      {policies.length ? <div className="result-list">
        {policies.map((r) => <button key={r.id} className="policy-card" onClick={() => onNavigate('/policy-detail/' + encodeURIComponent(r.id))}>
          <div className="policy-card-main"><span className="policy-category">{r.category}</span><h3>{r.name}</h3><p>{r.reason}</p></div>
          <div className="policy-card-side"><span className={`status ${r.status}`}><i>{statusIcon[r.status]}</i>{statusText[r.status]}</span><span className="detail-link">查看详情 <ArrowRight size={17}/></span></div>
        </button>)}
      </div> : <p className="exp-hint">当前目标不涉及具体政策核对；可查看「来港生活」指南。</p>}
      {goalResults.some(g => g.goalId === 'permit' && g.status === 'ineligible') && <p className="exp-hint">港澳通行证仅适用于内地中国居民；你可在「来港生活」指南查看旅行证件安排。</p>}
    </section>

    {/* 待办 */}
    <section className="service-section" aria-label="待办清单">
      <div className="section-heading"><h2>待办清单</h2><button onClick={recompute} disabled={todoBusy==='__all__'}>{todoBusy==='__all__'?'计算中…':'按最新资料重新计算'} <RefreshCw size={15}/></button></div>
      {todos.length ? goalGroups.map(goalId => <div key={goalId} className="todo-group">
        <h3>{GOAL_NAME[goalId] || goalId}</h3>
        <ul className="todo-list">
          {todos.filter(t => t.goal === goalId).map(t => <li key={t.id} className={t.done ? 'done' : ''}>
            <label className="todo-check">
              <input type="checkbox" checked={t.done} disabled={todoBusy===t.id} onChange={() => toggleTodo(t)}/>
              <span className="todo-box" aria-hidden="true">{t.done&&<Check size={13} strokeWidth={3}/>}</span>
            </label>
            {editingTodo === t.id ? <span className="todo-edit"><input value={editTitle} onChange={e=>setEditTitle(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')saveTodoTitle(t);if(e.key==='Escape')setEditingTodo(null);}} aria-label="编辑待办标题"/><button onClick={()=>saveTodoTitle(t)}>保存</button></span>
              : <span className="todo-body"><strong>{t.title}</strong><small>{t.detail}{t.done && t.doneAt ? `（完成于 ${hkTime(t.doneAt)}）` : ''}</small></span>}
            <span className="todo-actions">
              <button aria-label={`编辑待办：${t.title}`} onClick={() => { setEditingTodo(t.id); setEditTitle(t.title); }}><Pencil size={14}/></button>
            </span>
          </li>)}
        </ul>
      </div>) : <p className="exp-hint">暂无待办；修改资料或重新计算后会生成。</p>}
      <p className="exp-hint">学生签证的材料清单与填写模板见「来港生活」指南。</p>
    </section>

    {/* 来港生活入口 */}
    <section className="service-section" aria-label="来港生活">
      <h2>来港生活与旅行</h2>
      <div className="guide-links">
        <button onClick={() => onNavigate('/guides#id-card')}>香港身份证办理指引 <ArrowRight size={15}/></button>
        <button onClick={() => onNavigate('/guides#transport')}>内地 ⇄ 香港交通与口岸 <ArrowRight size={15}/></button>
        <button onClick={() => onNavigate('/guides#permit')}>港澳通行证与签注入口 <ArrowRight size={15}/></button>
        <button onClick={() => onNavigate('/guides#travel')}>旅游准备与建议 <ArrowRight size={15}/></button>
        <button onClick={() => onNavigate('/guides#student-kit')}>学生签证材料与模板 <ArrowRight size={15}/></button>
      </div>
    </section>

    {/* 侧边栏：聊天（第一位）/ 资料 / 提醒 */}
    <aside className="service-side" aria-label="个人助理">
      <section className="side-card chat-card chat-primary" aria-label="和助手聊两句">
        <div className="side-card-head"><h3><Sparkles size={16}/> 问助手</h3><span className="chat-memory-badge">基于你的记忆</span></div>
        {renderChat(listRef)}
      </section>

      <section className="side-card" aria-label="我的资料">
        <div className="side-card-head"><h3>我的资料</h3><span className={`session-note`}>匿名会话 · 本浏览器</span></div>
        <div className="side-goals">{(savedProfile.goals || []).map(g => <span key={g} className="goal-chip on">{GOALS.find(x => x.id === g)?.short || g}</span>)}</div>
        <dl className="profile-brief">
          <div><dt>所在地</dt><dd>{savedProfile.location === 'hk' ? '香港' : savedProfile.location === 'mainland' ? '中国内地' : savedProfile.location === 'overseas' ? '其他地区' : '--'}</dd></div>
          <div><dt>居民身份</dt><dd>{savedProfile.residency === 'mainland' ? '内地中国居民' : savedProfile.residency === 'nonmainland' ? '非内地居民' : '--'}</dd></div>
          <div><dt>在港身份</dt><dd>{savedProfile.hkStatus === 'student' ? '学生' : savedProfile.hkStatus === 'worker' ? '工作' : savedProfile.hkStatus === 'visitor' ? '访客' : savedProfile.hkStatus === 'none' ? '暂无' : '--'}</dd></div>
          <div><dt>最高学历</dt><dd>{savedProfile.education ? ({bachelor:'学士',master:'硕士',doctor:'博士',other:'其他'}[savedProfile.education] || '--') : '--'}</dd></div>
        </dl>
        <div className="side-actions">
          <button onClick={() => onEditProfile('basics')}>修改资料</button>
          <button className="danger" onClick={() => setShowDeleteConfirm(true)}><Trash2 size={14}/> 删除资料</button>
        </div>
        {showDeleteConfirm && <div className="confirm-box" role="alertdialog" aria-label="确认删除资料">
          <p>将删除服务端保存的全部个人资料（目标、问卷答案、待办进度、提醒设置）。此操作不可恢复。</p>
          <div className="confirm-actions">
            <button className="danger" disabled={deleting} onClick={async () => { setDeleting(true); try { await deleteMemory(); onNavigate('/'); } finally { setDeleting(false); setShowDeleteConfirm(false); } }}>确认删除</button>
            <button onClick={() => setShowDeleteConfirm(false)}>先不删</button>
          </div>
        </div>}
      </section>

      <section className="side-card" aria-label="邮箱提醒">
        <div className="side-card-head"><h3>邮箱提醒</h3>{remState && !remState.available && <span className="badge-off">未接入</span>}</div>
        {remState?.reminder ? <p className="rem-current">当前：{remState.reminder.paused ? '已暂停' : '已设置'} · {remState.reminder.time}（香港时间）· {remState.reminder.contact}</p> : <p className="rem-current">尚未设置提醒。</p>}
        <label className="rem-field">邮箱地址<input type="email" value={remForm.contact} onChange={e => setRemForm(f => ({ ...f, channel: 'email', contact: e.target.value }))} placeholder="you@example.com"/></label>
        <label className="rem-field">每天提醒时间<input type="time" value={remForm.time} onChange={e => setRemForm(f => ({ ...f, time: e.target.value }))}/></label>
        <div className="rem-actions">
          <button className="primary sm" disabled={remBusy || !remForm.contact.trim()} onClick={() => submitReminder(false)}>保存提醒</button>
          {remState?.reminder && !remState.reminder.paused && <button disabled={remBusy} onClick={() => submitReminder(true)}>暂停</button>}
          {remState?.reminder && <button disabled={remBusy} onClick={cancelReminder}>取消提醒</button>}
        </div>
        {remMessage && <p className="rem-note" role="status">{remMessage}</p>}
        {remError && <p className="inline-error" role="alert">{remError}</p>}
        {remState && !remState.available && <p className="rem-note">提醒渠道尚未接入（需要部署环境配置邮件凭据与调度器）；你的偏好已保存，接入后自动生效，不会假装发送。</p>}
      </section>
    </aside>

    {/* 悬浮 AI 入口：滚动到任何位置都可打开聊天抽屉（与侧栏共享对话） */}
    <button type="button" className={`chat-fab ${drawerOpen ? 'open' : ''}`} aria-label={drawerOpen ? '关闭 AI 助手' : '打开 AI 助手'} aria-expanded={drawerOpen} onClick={() => setDrawerOpen(o => !o)}>
      {drawerOpen ? <X size={22}/> : <Sparkles size={22}/>}
    </button>
    <div className={`chat-drawer ${drawerOpen ? 'open' : ''}`} role="dialog" aria-label="问助手">
      <div className="drawer-head"><strong><Sparkles size={15}/> 问助手</strong><span className="chat-memory-badge">基于你的记忆</span><button type="button" className="drawer-close" aria-label="关闭" onClick={() => setDrawerOpen(false)}><X size={16}/></button></div>
      {renderChat(drawerListRef)}
    </div>
  </main>;
}
