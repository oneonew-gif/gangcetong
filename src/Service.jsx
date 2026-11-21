import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRight, Check, CircleHelp, ChevronDown, ChevronRight, RotateCcw, Trash2 } from 'lucide-react';
import { GOALS, GOAL_NAME, statusText, statusIcon, checkText } from './lib/constants.js';
import { getMemory, deleteMemory, recomputeTodos, addPlanItem } from './lib/api.js';

const HK_TZ = 'Asia/Hong_Kong';function hkTime(iso) {
  if (!iso) return '';
  try { return new Date(iso).toLocaleString('zh-Hans-CN', { timeZone: HK_TZ, hour12: false }); } catch { return iso; }
}

const ADDED_KEY = 'gct.plan.added.v1';
function loadAdded() {
  try { const a = JSON.parse(sessionStorage.getItem(ADDED_KEY)); return Array.isArray(a) ? a : []; } catch { return []; }
}

/* 目标级建议：只写核对结论；任务与进度唯一归「我的计划」，本页不引用待办标题 */
function goalAdvice(g) {
  if (g.status === 'ready') {
    return { tone: 'ready', text: '核对通过；具体依据见下方「政策路径」，要做的任务集中在「我的计划」。' };
  }
  if (g.status === 'prerequisite') {
    const gate = (g.checks || []).find(c => c.status === 'unmet');
    return { tone: 'prerequisite', text: `先完成前置事项：${gate?.label || g.route}` };
  }
  if (g.status === 'needs_info') {
    const uk = (g.checks || []).find(c => c.status === 'unknown');
    return { tone: 'needs_info', text: `还有信息未填全：${uk?.label || '回问卷补充相关答案'}；补全后结果会自动重算。` };
  }
  return { tone: 'ineligible', text: '该路径与你当前情况不适用；可查看其他经核实的路径或调整资料。' };
}

/* 单条路径卡片：状态、判断依据、缺少的信息、官方来源、加入我的计划 */
function PathCard({ result, onDetail, added, onAdd, adding, index, onPlan }) {
  const [open, setOpen] = useState(false);
  const checks = result.checks || [];
  const unknown = checks.filter(c => c.status === 'unknown');
  return <div className="path-card" style={{ animationDelay: `${(index || 0) * 70}ms` }}>
    <button className="path-head" onClick={() => setOpen(o => !o)} aria-expanded={open}>
      <div className="policy-card-main">
        <span className="policy-category">{result.category}</span>
        <h3>{result.name}</h3>
        <p>{result.reason}</p>
      </div>
      <div className="path-head-side">
        <span className={`status ${result.status}`}><i>{statusIcon[result.status]}</i>{statusText[result.status]}</span>
        <span className="path-expand">{open ? '收起' : '判断依据'} <ChevronDown size={16} style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform .2s' }}/></span>
      </div>
    </button>
    {open && <div className="path-body">
      <div className="path-cols">
        <div className="path-col"><strong>判断依据</strong>
          <ul>{checks.map((c, i) => <li key={i}><span className={`chk chk-${c.status}`}>{checkText[c.status] || c.status}</span>{c.label}{c.note && <small>{c.note}</small>}</li>)}</ul>
        </div>
        <div className="path-col"><strong>缺少的信息</strong>
          {unknown.length ? <ul>{unknown.map((c, i) => <li key={i}><span className="chk chk-unknown">{checkText.unknown}</span>{c.label}</li>)}</ul> : <p className="path-none">没有缺少的信息。</p>}
        </div>
        <div className="path-col"><strong>官方来源</strong>
          <a href={result.source} target="_blank" rel="noopener noreferrer">{result.official || '官方说明'} ↗</a>
          {result.verifiedOn && <small>核对日期 {result.verifiedOn}</small>}
        </div>
      </div>
    </div>}
    <div className="path-actions">
      <button className="ghost" onClick={() => onDetail(result)}>查看详情与材料清单 <ArrowRight size={15}/></button>
      {added
        ? <span className="added-note"><Check size={15}/> 已在计划<button className="added-link" onClick={onPlan}>去计划页查看任务 ›</button></span>
        : <button className="primary sm" onClick={() => onAdd(result.id)} disabled={adding}>{adding ? '加入中…' : '加入我的计划'}</button>}
    </div>
  </div>;
}

export default function ServicePage({ profile, onEditProfile, onGoQuiz, onNavigate, onOpenChat }) {
  const [memory, setMemory] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(true);
  const [addedIds, setAddedIds] = useState(loadAdded);
  const [addingId, setAddingId] = useState('');
  const [addMsg, setAddMsg] = useState('');
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);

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

  const plan = memory?.plan;
  const policies = plan?.policies || [];
  const goalResults = plan?.goals || [];
  const pendingTodos = useMemo(() => (memory?.todos || []).filter(t => !t.done), [memory]);
  const savedProfile = memory?.profile || {};

  /* 加入我的计划：把匹配生成的待办写入「我的计划」统一清单（服务端按标题去重，重复点击不重复生成） */
  const addToPlan = async () => {
    setAddingId('__all__'); setAddMsg('');
    try {
      await recomputeTodos(); /* 按最新资料重算派生待办（服务端合并保留完成状态与手编标题） */
      const data = await getMemory();
      const todos = data.memory?.todos || [];
      let added = 0;
      for (const t of todos) {
        const r = await addPlanItem({ title: t.title, source: { manual: false, label: '来自匹配结果' } });
        if (!r.existed) added += 1;
      }
      const next = [...new Set([...addedIds, ...policies.map(p => p.id)])];
      setAddedIds(next);
      try { sessionStorage.setItem(ADDED_KEY, JSON.stringify(next)); } catch { /* 忽略 */ }
      setAddMsg(added ? `已把 ${added} 项待办加入「我的计划」；在计划页可推进任务、确认邮件更新。` : '这些待办已在「我的计划」中，未重复添加。');
    } catch (e) {
      setAddMsg(e?.message || '加入失败，请重试');
    } finally { setAddingId(''); }
  };

  if (loading && !memory) return <main className="policy-page"><div className="loading-list" aria-live="polite"><div className="spinner"/> 正在读取你的匹配结果…</div></main>;

  if (loadError && !memory) return <main className="policy-page"><div className="error-state" role="alert"><CircleHelp size={28}/><h2>暂时无法读取匹配结果</h2><p>{loadError}</p><button className="primary" onClick={refresh}>重试 <RotateCcw size={17}/></button></div></main>;

  /* 统一空状态：可以先去匹配，也可以直接建立准备事项 */
  if (!memory || !memory.plan) return <main className="policy-page service-empty">
    <div className="error-state" role="status">
      <CircleHelp size={28}/>
      <h2>还没有匹配结果</h2>
      <p>你可以先完成三步匹配生成结果；也可以不匹配，直接在「我的计划」里手动建立准备事项。</p>
      <div className="empty-actions">
        <button className="primary" onClick={onGoQuiz}>去匹配 <ArrowRight size={18}/></button>
        <button onClick={() => onNavigate('/plan')}>打开我的计划</button>
      </div>
    </div>
  </main>;

  return <main className="service-page">
    <div className="service-top">
      <div>
        <span className="small-kicker">匹配结果</span>
        <h1>与你目标相关的路径，在这里。</h1>
        <p className="service-sub">这一页只负责「核对结论与官方依据」；要做的任务、进度与时间线全部集中在「我的计划」。资料保存于服务端（匿名会话 {memory.savedAt ? `· 更新于 ${hkTime(memory.savedAt)}` : ''}），修改个人情况后结果会同步重算。</p>
      </div>
    </div>

    {/* 个人资料默认折叠，只留一个修改入口 */}
    <details className="profile-fold service-profile">
      <summary><span>我的个人情况</span><span className="fold-hint">已折叠 · 点击展开</span><ChevronDown size={18} aria-hidden="true"/></summary>
      <div className="profile-fold-body">
        <div className="side-goals">{(savedProfile.goals || []).map(g => <span key={g} className="goal-chip on">{GOALS.find(x => x.id === g)?.short || g}</span>)}</div>
        <div className="summary-grid">
          <span className="summary-item" onClick={() => onEditProfile('goals')}><span>目标</span><strong>{(savedProfile.goals || []).map(g => GOAL_NAME[g] || g).join('、') || '--'}</strong><ChevronRight size={15}/></span>
          <span className="summary-item" onClick={() => onEditProfile('basics', 'location')}><span>目前所在地</span><strong>{ { hk: '香港', mainland: '中国内地', overseas: '其他地区' }[savedProfile.location] || '--' }</strong><ChevronRight size={15}/></span>
          <span className="summary-item" onClick={() => onEditProfile('basics', 'residency')}><span>居民身份</span><strong>{ { mainland: '内地中国居民', nonmainland: '非内地居民' }[savedProfile.residency] || '--' }</strong><ChevronRight size={15}/></span>
          <span className="summary-item" onClick={() => onEditProfile('basics', 'hkStatus')}><span>在港身份</span><strong>{ { student: '学生', worker: '工作', visitor: '访客', none: '暂无' }[savedProfile.hkStatus] || '--' }</strong><ChevronRight size={15}/></span>
        </div>
        <div className="side-actions">
          <button onClick={() => onEditProfile('basics', 'location')}>修改资料</button>
          <button className="danger" onClick={() => setShowDeleteConfirm(true)}><Trash2 size={14}/> 删除资料</button>
        </div>
        {showDeleteConfirm && <div className="confirm-box" role="alertdialog" aria-label="确认删除资料">
          <p>将删除服务端保存的全部个人资料（目标、问卷答案、待办进度）。此操作不可恢复。</p>
          <div className="confirm-actions">
            <button className="danger" disabled={deleting} onClick={async () => { setDeleting(true); try { await deleteMemory(); onNavigate('/'); } finally { setDeleting(false); setShowDeleteConfirm(false); } }}>确认删除</button>
            <button onClick={() => setShowDeleteConfirm(false)}>先不删</button>
          </div>
        </div>}
      </div>
    </details>

    {/* 个性化建议 */}
    <section className="service-section" aria-label="当前核对状态">
      <h2>当前核对状态</h2>
      <div className="advice-list">
        {goalResults.map(g => {
          const advice = goalAdvice(g);
          return <div key={g.goalId} className={`advice-card tone-${advice.tone}`}>
            <span className={`status ${g.status}`}><i aria-hidden="true">{statusIcon[g.status]}</i>{statusText[g.status]}</span>
            <strong>{GOAL_NAME[g.goalId] || g.goalId}</strong>
            <p>{advice.text}</p>
          </div>;
        })}
      </div>
    </section>

    {/* 路径列表：判断依据 / 缺少信息 / 官方来源 / 加入计划 */}
    <section className="service-section" aria-label="政策路径">
      <h2>政策路径</h2>
      {policies.length ? <div className="path-list">
        {policies.map((r, i) => <PathCard key={r.id} result={r} index={i}
          onDetail={(x) => onNavigate('/policy-detail/' + encodeURIComponent(x.id))}
          onPlan={() => onNavigate('/plan')}
          added={addedIds.includes(r.id)} onAdd={addToPlan} adding={addingId === r.id}/>)}
      </div> : <p className="exp-hint">当前目标不涉及具体政策核对；可查看「来港生活」指南。</p>}
      {/* 统一入口：匹配生成的待办（含办证目标等无政策卡的目标）一键写入计划清单 */}
      {pendingTodos.length > 0 && <div className="plan-add-row">
        <button className="primary" onClick={addToPlan} disabled={addingId === '__all__'}>{addingId === '__all__' ? '加入中…' : `把匹配生成的 ${pendingTodos.length} 项待办加入我的计划`}</button>
      </div>}
      {addMsg && <p className="exp-hint" role="status">{addMsg}</p>}
    </section>

    <p className="plan-progress-note">匹配结果为初步核对，不代表符合政策或申请获批；官方要求以入境事务处及相关部门公布为准。</p>
  </main>;
}
