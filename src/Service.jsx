import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRight, ArrowLeft, BookOpen, ExternalLink, ChevronDown, ChevronRight, RotateCcw, Trash2, CircleHelp, CheckCircle2, AlertCircle, FileText, Loader2 } from 'lucide-react';
import { GOALS, GOAL_NAME } from './lib/constants.js';
import { getMemory, deleteMemory, recomputeTodos, addPlanItem } from './lib/api.js';
import ExperienceDrawer from './components/ExperienceDrawer.jsx';

/* 状态 → 标签文案与配色（措辞不含「获批/保证通过」） */
const STATUS_LABEL = {
  ready: { text: '可办理', cls: 'ok' },
  needs_info: { text: '待核对', cls: 'wait' },
  prerequisite: { text: '先完成前置', cls: 'wait' },
  ineligible: { text: '暂不符合', cls: 'no' }
};

/* 目标 → 结果页示例场景与「已知资料」文案 */
const GOAL_SCENE = { study: '来港读书', stay: '毕业后留港', work: '来港工作' };
const goalSceneText = (goals) => (goals || []).map((g) => GOAL_SCENE[g]).filter(Boolean)[0] || '来港发展';
const goalKnownText = (goals) => {
  const names = (goals || []).map((g) => GOAL_NAME[g] || g).filter(Boolean);
  return names.length ? `希望${names.join('、')}` : '已填写目标';
};

function PathCard({ result, onDetail, index }) {
  return <div className="path-card" style={{ animationDelay: `${(index || 0) * 70}ms` }}>
    <div className="path-head">
      <span className="policy-category">{result.category}</span>
      <h3 className="path-title">{result.name}</h3>
      <button className="primary path-detail" onClick={() => onDetail(result)}>查看详情与材料清单 <ArrowRight size={15}/></button>
      {result.blurb && <p>{result.blurb}</p>}
    </div>
  </div>;
}

export default function ServicePage({ profile, onEditProfile, onGoQuiz, onNavigate, onOpenChat }) {
  const [memory, setMemory] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(true);
  const [addingId, setAddingId] = useState('');
  const [addedToPlan, setAddedToPlan] = useState(false);
  const [addMsg, setAddMsg] = useState('');
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  /* 真实路径验证抽屉 */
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

  const plan = memory?.plan;
  const policies = plan?.policies || [];
  const pendingTodos = useMemo(() => (memory?.todos || []).filter((t) => !t.done), [memory]);
  const savedProfile = memory?.profile || {};

  /* 主路径：匹配结果里 rank 最高的一条 */
  const primary = policies[0];
  const others = policies.slice(1);
  const unknownChecks = useMemo(
    () => (primary?.checks || []).filter((c) => c.status === 'unknown').map((c) => c.label),
    [primary]
  );

  /* 加入我的计划：把匹配生成的待办写入「我的计划」统一清单（服务端按标题去重） */
  const addToPlan = async () => {
    setAddingId('__all__'); setAddMsg('');
    try {
      await recomputeTodos();
      const data = await getMemory();
      const todos = data.memory?.todos || [];
      let added = 0;
      for (const t of todos) {
        const r = await addPlanItem({ title: t.title, source: { manual: false, label: '来自匹配结果' } });
        if (!r.existed) added += 1;
      }
      setAddMsg(added ? `已把 ${added} 项待办加入「我的计划」；在计划页可推进任务、确认邮件更新。` : '这些待办已在「我的计划」中，未重复添加。');
      setAddedToPlan(true);
    } catch (e) {
      setAddMsg(e?.message || '加入失败，请重试');
    } finally { setAddingId(''); }
  };

  const activateOnKey = (fn) => (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); }
  };

  const openOfficial = (url) => { if (url) window.open(url, '_blank', 'noopener'); };

  if (loading && !memory) return <main className="policy-page"><div className="loading-list" aria-live="polite"><div className="spinner"/> 正在读取你的匹配结果…</div></main>;

  if (loadError && !memory) return <main className="policy-page"><div className="error-state" role="alert"><CircleHelp size={28}/><h2>暂时无法读取匹配结果</h2><p>{loadError}</p><button className="primary" onClick={refresh}>重试 <RotateCcw size={17}/></button></div></main>;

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

  const status = primary ? STATUS_LABEL[primary.status] || { text: '待核对', cls: 'wait' } : null;

  return (
    <main className={`service-page ${drawerOpen ? 'has-drawer' : ''}`}>
      {/* 三步通关进度条（结果页为第 3 关完成态） */}
      <div className="spiral-bar">
        <h2 className="spiral-title">三步通关</h2>
        <div className="spiral-track">
          <div className="spiral-step done"><span className="dot">✓</span><span>选择目标</span></div>
          <div className="spiral-link done" />
          <div className="spiral-step done"><span className="dot">✓</span><span>填写个人情况</span></div>
          <div className="spiral-link done" />
          <div className="spiral-step cur"><span className="dot">03</span><span>核对匹配结果</span></div>
        </div>
        <div className="spiral-progress">进度 3 / 3</div>
      </div>

      {primary && (
        <div className="match-hero">
          <div className="match-scene">示例场景：<b>{goalSceneText(savedProfile.goals)}</b></div>
          <div className="match-head">
            <div className="match-icon"><FileText size={24} /></div>
            <div className="match-head-main">
              <div className="match-title-row">
                <h2 className="match-title">{primary.name}</h2>
                {status && <span className={`tag-pill ${status.cls}`}>{status.text}</span>}
              </div>
              <p>{primary.reason || primary.blurb || '请核对相关条件后，再决定是否加入计划。'}</p>
            </div>
          </div>

          {/* 三个信息标签：已知资料 / 待核条件 / 正式依据 */}
          <div className="match-info-row">
            <span className="match-info-chip">
              <CheckCircle2 size={15} /> 已知资料：<b>{goalKnownText(savedProfile.goals)}</b>
            </span>
            <span className="match-info-chip">
              <AlertCircle size={15} /> 待核条件：<b>{unknownChecks[0] || '以官方要求为准'}</b>
            </span>
            <span className="match-info-chip">
              <FileText size={15} /> 正式依据：<b>{primary.source || '官方申请要求'}</b>
            </span>
          </div>

          {/* 主操作区：三个按钮 */}
          <div className="match-actions">
            <button className="btn primary" onClick={addToPlan} disabled={addingId === '__all__' || addedToPlan}>
              {addingId === '__all__' ? <><Loader2 size={15} className="spin" /> 加入中…</> : addedToPlan ? '✓ 已加入我的计划' : <>加入我的计划 <strong>+</strong></>}
            </button>
            <button className="btn mint" onClick={() => setDrawerOpen(true)}>
              <BookOpen size={15} /> 查看相似经历
              <ExternalLink size={13} />
            </button>
            <button className="btn ghost" onClick={() => openOfficial(primary.official)}>
              查看官方要求 <ExternalLink size={13} />
            </button>
          </div>
          {addMsg && <p className="match-add-msg">{addMsg}</p>}
        </div>
      )}

      {/* 返回修改资料 */}
      <button className="back-edit" onClick={onGoQuiz}>
        <ArrowLeft size={15} /> 返回修改资料
      </button>

      {/* 其他相关路径（匹配到多条时展示，不丢现有功能） */}
      {others.length > 0 && (
        <section className="service-section" aria-label="其他相关路径" style={{ marginTop: 28 }}>
          <h2>其他相关路径<span className="section-count">{others.length} 条</span></h2>
          <div className="path-list">
            {others.map((r, i) => (
              <PathCard key={r.id} result={r} index={i} onDetail={(x) => onNavigate('/policy-detail/' + encodeURIComponent(x.id))} />
            ))}
          </div>
        </section>
      )}

      {/* 个人资料折叠（保留修改 / 删除入口，功能不丢） */}
      <details className="profile-fold service-profile" style={{ marginTop: 24 }}>
        <summary><span>我的个人情况</span><span className="fold-hint">已折叠 · 点击展开</span><ChevronDown size={18} aria-hidden="true" /></summary>
        <div className="profile-fold-body">
          <div className="side-goals">{(savedProfile.goals || []).map((g) => <span key={g} className="goal-chip on">{GOALS.find((x) => x.id === g)?.short || g}</span>)}</div>
          <div className="summary-grid">
            <span className="summary-item" role="button" tabIndex={0} onClick={() => onEditProfile('goals')} onKeyDown={activateOnKey(() => onEditProfile('goals'))}><span>目标</span><strong>{(savedProfile.goals || []).map((g) => GOAL_NAME[g] || g).join('、') || '--'}</strong><ChevronRight size={15} aria-hidden="true" /></span>
            <span className="summary-item" role="button" tabIndex={0} onClick={() => onEditProfile('basics', 'location')} onKeyDown={activateOnKey(() => onEditProfile('basics', 'location'))}><span>目前所在地</span><strong>{{ hk: '香港', mainland: '中国内地', overseas: '其他地区' }[savedProfile.location] || '--'}</strong><ChevronRight size={15} aria-hidden="true" /></span>
            <span className="summary-item" role="button" tabIndex={0} onClick={() => onEditProfile('basics', 'residency')} onKeyDown={activateOnKey(() => onEditProfile('basics', 'residency'))}><span>居民身份</span><strong>{{ mainland: '内地中国居民', nonmainland: '非内地居民' }[savedProfile.residency] || '--'}</strong><ChevronRight size={15} aria-hidden="true" /></span>
            <span className="summary-item" role="button" tabIndex={0} onClick={() => onEditProfile('basics', 'hkStatus')} onKeyDown={activateOnKey(() => onEditProfile('basics', 'hkStatus'))}><span>在港身份</span><strong>{{ student: '学生', worker: '工作', visitor: '访客', none: '暂无' }[savedProfile.hkStatus] || '--'}</strong><ChevronRight size={15} aria-hidden="true" /></span>
          </div>
          <div className="side-actions">
            <button onClick={() => onEditProfile('basics', 'location')}>修改资料</button>
            <button className="danger" onClick={() => setShowDeleteConfirm(true)}><Trash2 size={14} /> 删除资料</button>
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

      <p className="plan-progress-note">匹配结果为初步核对，不代表符合政策或申请获批；官方要求以入境事务处及相关部门公布为准。</p>

      {/* 真实路径验证抽屉 */}
      {primary && (
        <ExperienceDrawer
          open={drawerOpen}
          onClose={() => setDrawerOpen(false)}
          policyId={primary.id}
          policyName={primary.short || primary.name}
          profile={savedProfile}
          unknownChecks={unknownChecks}
          onAdded={() => { refresh(); }}
        />
      )}
    </main>
  );
}
