import React, { useEffect, useState } from 'react';
import { ArrowLeft, BookOpen, Check, CheckCircle2, ChevronRight, CircleHelp, ExternalLink, FileText, Loader2 } from 'lucide-react';
import { GOAL_NAME, checkText } from './lib/constants.js';
import { getPolicies, getMemory, computePlan, addMatchedTodosToPlan } from './lib/api.js';
import { isPolicyInPlan, policyChecksForTask, policyPlanPath } from '../shared/policyPlan.js';
import { useSavedPolicyPlan } from './lib/useSavedPolicyPlan.js';

/* 直接刷新详情页时，先从匿名会话找回匹配结果，必要时按档案重算。 */
import { checkTopics, useExperienceList } from './components/ExperienceLinks.jsx';
import ExperienceDrawer from './components/ExperienceDrawer.jsx';
import { PolicyNextGuides } from './components/GuideTopics.jsx';

const STATUS_LABEL = {
  ready: { text: '可办理', cls: 'ok' },
  needs_info: { text: '待核对', cls: 'wait' },
  prerequisite: { text: '先完成前置', cls: 'wait' },
  ineligible: { text: '暂不符合', cls: 'no' }
};

export default function PolicyDetail({ result: resultProp, policyId, profile, onEdit, onNavigate, onAssistantContext, tour = false }) {
  const [refreshedResult, setRefreshedResult] = useState(null);
  const [savedProfile, setSavedProfile] = useState(profile);
  const [savedPlan, setSavedPlan] = useState(null);
  const [refreshing, setRefreshing] = useState(Boolean(policyId) && !resultProp);
  const [addingToPlan, setAddingToPlan] = useState(false);
  const [addMessage, setAddMessage] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const result = resultProp || refreshedResult;
  const planState = useSavedPolicyPlan(Boolean(result?.id));
  const addedToPlan = isPolicyInPlan(result?.id, planState);

  useEffect(() => {
    if (resultProp || !policyId) return;
    let alive = true;
    getMemory()
      .then((data) => {
        if (!alive) return;
        const memory = data.memory;
        const plan = memory?.plan;
        const found = plan?.policies?.find((r) => r.id === policyId) || null;
        setSavedProfile(memory?.profile && Object.keys(memory.profile).length ? memory.profile : profile);
        setSavedPlan(plan || null);
        if (found) { setRefreshedResult(found); setRefreshing(false); return; }
        if (memory?.profile && Object.keys(memory.profile).length) {
          computePlan(memory.profile)
            .then((d) => { if (alive) { setRefreshedResult((d.plan?.policies || []).find((r) => r.id === policyId) || null); setRefreshing(false); } })
            .catch(() => { if (alive) setRefreshing(false); });
        } else if (alive) setRefreshing(false);
      })
      .catch(() => {
        if (alive) {
          computePlan(profile)
            .then((d) => { if (alive) { setRefreshedResult((d.plan?.policies || []).find((r) => r.id === policyId) || null); setRefreshing(false); } })
            .catch(() => { if (alive) setRefreshing(false); });
        }
      });
    return () => { alive = false; };
  }, []);

  const [policy, setPolicy] = useState(null);

  /* 按待核条件选题，引用与当前结果快照绑定。 */
  const topics = (result?.checks || []).filter(c => c.status === 'unknown').map(c => checkTopics[c.label]).filter(Boolean);
  const { batch, reload } = useExperienceList(result?.id, topics.join(','));
  const expItems = batch?.results || [];
  useEffect(() => {
    if (!result || !onAssistantContext) return;
    onAssistantContext({ result, batch, reload });
    return () => onAssistantContext(null);
  }, [result, batch, reload, onAssistantContext]);

  useEffect(() => {
    let alive = true;
    getPolicies()
      .then((data) => { if (alive && result) setPolicy(data.map[result.id] || null); })
      .catch(() => {});
    return () => { alive = false; };
  }, [result?.id]);

  const back = () => tour ? onNavigate('/') : window.history.back();

  const addToPlan = async (taskKey) => {
    if (addingToPlan) return;
    if (addedToPlan && !taskKey) { onNavigate?.(policyPlanPath(result.id)); return; }
    setAddingToPlan(true);
    setAddMessage('');
    try {
      const { added, total } = await addMatchedTodosToPlan(result.id, taskKey);
      if (!total) { setAddMessage('当前匹配结果没有可加入的待办。'); return; }
      setAddMessage(added ? `已把 ${added} 项待办加入「我的计划」。` : '相关待办已在「我的计划」中。');
      onNavigate?.(policyPlanPath(result.id, taskKey));
    } catch (error) {
      setAddMessage(error?.message || '加入失败，请重试。');
    } finally {
      setAddingToPlan(false);
    }
  };

  const showExperiences = () => setDrawerOpen(true);

  if (!result) {
    return <main className="policy-page">
      <button className="page-back" onClick={back}><ArrowLeft size={16}/> 返回上一步</button>
      <div className="not-found-state">
        <CircleHelp size={28}/>
        <h2>未找到该政策的结果</h2>
        <p>{refreshing ? '正在载入匹配结果…' : '它可能不属于当前个人情况的匹配结果，先回到第三关重新核对。'}</p>
        {onNavigate && <button className="primary" onClick={() => onNavigate('/quiz')}>回到第三关</button>}
      </div>
    </main>;
  }

  const view = policy ? { ...policy, ...result } : result;
  const goalSummary = (savedProfile?.goals || []).map(goal => GOAL_NAME[goal]).filter(Boolean).join('、');
  const checks = Array.isArray(result.checks) ? result.checks : [];
  const unknownChecks = checks.filter((check) => check.status === 'unknown').map((check) => check.label);
  const status = STATUS_LABEL[result.status] || { text: '待核对', cls: 'wait' };
  const evidenceForCheck = check => {
    if (check.status !== 'unknown') return null;
    const topic = checkTopics[check.label];
    const items = expItems.filter(item => item.evidence?.[topic]).slice(0, 2);
    if (!items.length) return null;
    return <button className="check-experience-link" onClick={() => setDrawerOpen(true)}>
      查看相关原帖依据（{items.length}）
    </button>;
  };

  return <main className={'policy-page merged-detail' + (tour ? '' : ' with-next-guides')}>
    <div className="spiral-bar" aria-label="三步通关进度">
      <h1 className="spiral-title">三步通关</h1>
      <div className="spiral-track">
        <div className="spiral-step done"><span className="dot">✓</span><span>选择目标</span></div>
        <div className="spiral-link done" />
        <div className="spiral-step done"><span className="dot">✓</span><span>填写个人情况</span></div>
        <div className="spiral-link done" />
        <div className="spiral-step cur"><span className="dot">03</span><span>核对匹配结果</span></div>
      </div>
    </div>

    <section className="match-hero" aria-labelledby="match-title">
      {goalSummary && <div className="match-scene">你的目标：<b>{goalSummary}</b></div>}
      <div className="match-head">
        <div className="match-icon"><FileText size={24} /></div>
        <div className="match-title-row">
          <h2 className="match-title" id="match-title">{view.name}</h2>
          <span className={`tag-pill ${status.cls}`}>{status.text}</span>
        </div>
        <p>{result.reason || view.blurb || '请核对相关条件后，再决定是否加入计划。'}</p>
        <button type="button" className="btn back-edit" onClick={onEdit}>
          <ArrowLeft size="1em" aria-hidden="true" /> 返回修改资料
        </button>
      </div>
      <div className="match-info-row">
        <span className="match-info-chip"><CheckCircle2 size={15} /> 已知资料：<b>{goalSummary ? `希望${goalSummary}` : '已填写目标'}</b></span>
        <span className="match-info-chip"><CircleHelp size={15} /> 待核条件：<b>{unknownChecks[0] || '以官方要求为准'}</b></span>
        <span className="match-info-chip"><FileText size={15} /> 正式依据：<b>入境事务处官方页面</b></span>
      </div>
      <div className="match-actions">
        <button className="btn primary" onClick={() => addToPlan()} disabled={addingToPlan || planState === undefined}>
          {addingToPlan ? <><Loader2 size={15} className="spin" /> 加入中…</>
            : planState === undefined ? '正在核对计划…'
              : addedToPlan ? <><Check size={16} aria-hidden="true"/> 已加入 · 查看计划</>
                : <>加入我的计划 <strong>+</strong></>}
        </button>
        <button className="btn mint" onClick={showExperiences}><BookOpen size={15} /> 查看相似经历 <ChevronRight size={15} /></button>
        <button className="btn ghost" onClick={() => window.open(view.source, '_blank', 'noopener')}>查看官方要求 <ExternalLink size={13} /></button>
      </div>
      {addMessage && <p className="match-add-msg" role="status">{addMessage}</p>}
    </section>

    {!tour && <PolicyNextGuides policyId={result.id} onNavigate={onNavigate}/>}

    <div className="detail-grid detail-grid-single">
      <section className="detail-section">
        <div className="section-heading"><h2>条件逐项对照</h2><button onClick={onEdit}>修改资料 <ChevronRight size={16}/></button></div>
        <div className="check-list">{checks.map((check, i) => {
          const task = check.status !== 'met' && savedPlan?.todos?.find(todo =>
            policyChecksForTask(result, todo.id).some(link => link.index === i));
          return <div className="check-row" key={`${check.label}-${i}`}>
            <span className={`check-symbol ${check.status}`}>{check.status === 'met' ? '✓' : check.status === 'unmet' ? '×' : '?'}</span>
            <div>
              <strong>{check.label}</strong><small>{check.detail}</small>{evidenceForCheck(check)}
              {task && onNavigate && <button type="button" className="check-experience-link" disabled={addingToPlan} onClick={() => addToPlan(task.id)}>
                加入计划并准备
              </button>}
            </div>
            <span className={`check-state ${check.status}`}>{checkText[check.status]}</span>
          </div>;
        })}</div>
        <p className="source-section">政策来源：<a href={view.source} target="_blank" rel="noopener noreferrer">入境事务处官方页面</a><span> · 核对日期 {result.verifiedOn}</span></p>
      </section>

    </div>

    <p className="plan-progress-note">匹配结果为初步核对，不代表符合政策或申请获批；官方要求以入境事务处及相关部门公布为准。</p>

    <ExperienceDrawer
      open={drawerOpen}
      onClose={() => setDrawerOpen(false)}
      policyId={result.id}
      policyName={view.short || view.name}
      officialUrl={view.source}
      profile={savedProfile}
    />
  </main>;
}
