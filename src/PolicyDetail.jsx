import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ChevronRight, CircleHelp, ExternalLink, Sparkles } from 'lucide-react';
import { statusText, statusIcon, checkText } from './lib/constants.js';
import { getPolicies, fetchExperiences, getMemory, computePlan, aiStatus, chatStream } from './lib/api.js';

/* 独立详情页：进入页面即检索知乎经验，默认平铺前 3 条；直接刷新落在 /policy-detail/:id 时
   用服务端个人记忆（匿名会话）找回该政策的规则结果，找不回再按档案重算。 */
const EXP_PREVIEW_COUNT = 3;

export default function PolicyDetail({ result: resultProp, policyId, profile, onSupplement, onEdit, onNavigate }) {
  const [refreshedResult, setRefreshedResult] = useState(null);
  const [savedProfile, setSavedProfile] = useState(profile);
  const [savedPlan, setSavedPlan] = useState(null);
  const [refreshing, setRefreshing] = useState(Boolean(policyId) && !resultProp);
  const result = resultProp || refreshedResult;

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
  const [aiState, setAiState] = useState('checking');
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [askError, setAskError] = useState('');
  const [asking, setAsking] = useState(false);
  const askRef = useRef(null);

  /* 相关经验：按政策缓存结果避免重复请求知乎；默认前 3 条，可原地展开全部 */
  const [expState, setExpState] = useState('loading');
  const [expItems, setExpItems] = useState([]);
  const [expError, setExpError] = useState('');
  const [expExpanded, setExpExpanded] = useState(false);
  const [expQuestion, setExpQuestion] = useState('');
  const [expAnswer, setExpAnswer] = useState('');
  const [expAskError, setExpAskError] = useState('');
  const [expAsking, setExpAsking] = useState(false);
  const expCacheRef = useRef({});
  const expAbortRef = useRef(null);
  const expAskRef = useRef(null);

  const EXP_FOLLOWUPS = ['这些经历对我有什么参考价值？', '有哪些情况与我不同？'];
  const POLICY_FOLLOWUPS = ['我下一步要准备什么资料', '审批时间大概多久'];

  useEffect(() => {
    const controller = new AbortController();
    let alive = true;
    getPolicies(controller.signal)
      .then((data) => { if (alive && result) setPolicy(data.map[result.id] || null); })
      .catch(() => {});
    return () => { alive = false; controller.abort(); };
  }, [result?.id]);

  useEffect(() => {
    let alive = true;
    aiStatus()
      .then((s) => { if (alive) setAiState(s.available ? 'ready' : 'unavailable'); })
      .catch(() => { if (alive) setAiState('unavailable'); });
    return () => { alive = false; };
  }, []);

  const loadExperiences = async (id = result?.id) => {
    if (!id) return;
    if (expCacheRef.current[id]) {
      const cached = expCacheRef.current[id];
      setExpState(cached.state); setExpItems(cached.items || []); setExpError('');
      return;
    }
    expAbortRef.current?.abort();
    const controller = new AbortController();
    expAbortRef.current = controller;
    setExpState('loading'); setExpError('');
    try {
      const data = await fetchExperiences(id, savedProfile, controller.signal);
      if (controller.signal.aborted) return;
      if (!data.available) {
        if (data.reason === 'not_configured') setExpState('disabled');
        else { setExpState('error'); setExpError(data.reason === 'zhihu_rate_limited' ? '知乎搜索请求过于频繁，请稍后再试。' : '知乎搜索暂时不可用。'); }
        return;
      }
      if (!data.results.length) { setExpState('empty'); return; }
      setExpItems(data.results); setExpState('ready');
      expCacheRef.current[id] = { state: 'ready', items: data.results };
    } catch (error) {
      if (controller.signal.aborted) return;
      setExpState('error'); setExpError('知乎搜索暂时不可用。');
    }
  };

  useEffect(() => {
    if (!result?.id) return;
    setExpExpanded(false);
    setExpQuestion(''); setExpAnswer(''); setExpAskError('');
    loadExperiences(result.id);
  }, [result?.id]);

  useEffect(() => () => {
    askRef.current?.abort();
    expAbortRef.current?.abort();
    expAskRef.current?.abort();
  }, []);

  /* 聊天统一走服务端适配层：kind=policy / experience，流式增量渲染 */
  const ask = async (q) => {
    const text = typeof q === 'string' ? q : question;
    if (asking || !result || !text.trim()) { if (!text.trim()) setAskError('先写下你的问题。'); return; }
    if (typeof q === 'string') setQuestion(q);
    askRef.current?.abort();
    const controller = new AbortController();
    askRef.current = controller;
    setAsking(true); setAskError(''); setAnswer('');
    try {
      const out = await chatStream({
        kind: 'policy',
        policyId: result.id,
        plan: savedPlan,
        question: text,
        signal: controller.signal,
        onDelta: (chunk) => setAnswer((prev) => prev + chunk)
      });
      if (out.available === false) setAskError('聊天暂不可用（未配置 AI 模型）。规则结果不受影响。');
    } catch (error) {
      if (controller.signal.aborted) return;
      setAskError(error?.message || '暂时无法回答');
    } finally {
      if (askRef.current === controller) { askRef.current = null; setAsking(false); }
    }
  };

  const askExperience = async (q) => {
    const text = typeof q === 'string' ? q : expQuestion;
    if (expAsking) return;
    if (!text.trim()) { setExpAskError('先选择或写下你的问题。'); return; }
    expAskRef.current?.abort();
    const controller = new AbortController();
    expAskRef.current = controller;
    setExpAsking(true); setExpAskError(''); setExpAnswer('');
    try {
      const out = await chatStream({
        kind: 'experience',
        policyId: result.id,
        question: text,
        signal: controller.signal,
        onDelta: (chunk) => setExpAnswer((prev) => prev + chunk)
      });
      if (out.available === false) setExpAskError('聊天暂不可用（未配置 AI 模型）。');
    } catch (error) {
      if (controller.signal.aborted) return;
      setExpAskError(error?.message || '暂时无法回答');
    } finally {
      if (expAskRef.current === controller) { expAskRef.current = null; setExpAsking(false); }
    }
  };

  const back = () => window.history.back();

  if (!result) {
    return <main className="policy-page">
      <button className="page-back" onClick={back}><ArrowLeft size={16}/> 返回上一步</button>
      <div className="not-found-state">
        <CircleHelp size={28}/>
        <h2>未找到该政策的结果</h2>
        <p>{refreshing ? '正在载入匹配结果…' : '它可能不属于当前个人情况的匹配结果，先回到服务页看看。'}</p>
        {onNavigate && <button className="primary" onClick={() => onNavigate('/service')}>回到服务页</button>}
      </div>
    </main>;
  }

  const view = policy ? { ...policy, ...result } : result;
  const checks = Array.isArray(result.checks) ? result.checks : [];
  const aiHint = aiState === 'ready' ? '' : aiState === 'checking' ? '正在连接 AI…' : '聊天暂不可用（未配置 AI 模型）。';
  const visibleItems = expItems.slice(0, EXP_PREVIEW_COUNT);
  const extraItems = expItems.slice(EXP_PREVIEW_COUNT);

  const expCard = (item, i) => <a className="exp-item" key={i} href={item.url} target="_blank" rel="noopener noreferrer">
    <span className="exp-title-row"><span className="exp-title">{item.title}</span><ExternalLink className="exp-link-icon" size={13}/></span>
    <span className="exp-excerpt">{item.excerpt}</span>
    {(item.author || item.date) && <span className="exp-meta">{[item.author, item.date].filter(Boolean).join(' · ')}</span>}
  </a>;

  const expBody = <>
    {(expState === 'loading' || expState === 'disabled' || expState === 'empty') && <p className="exp-hint">{expState === 'loading' ? '正在搜索相关经验…' : '暂无相关经验'}</p>}
    {expState === 'error' && <><p className="inline-error" role="alert">{expError}</p><button className="exp-retry" onClick={() => loadExperiences(result.id)}>重试</button></>}
    {expState === 'ready' && <>
      <div className="exp-list">{visibleItems.map(expCard)}</div>
      {expExpanded && extraItems.length > 0 && <div className="exp-more">{extraItems.map(expCard)}</div>}
      {expItems.length > EXP_PREVIEW_COUNT && <button className="exp-toggle" onClick={() => setExpExpanded(e => !e)}>{expExpanded ? '收起' : `查看全部相关经验 (共 ${expItems.length} 条)`}</button>}
    </>}
  </>;

  return <main className="policy-page">
    <button className="page-back" onClick={back}><ArrowLeft size={16}/> 返回上一步</button>
    <div className="policy-head">
      <span className={`status ${result.status}`}><i>{statusIcon[result.status]}</i>{statusText[result.status]}</span>
      <h1>{view.name}</h1>
      <p className="detail-reason">{result.reason}</p>
      <div className="detail-route">当前核对路径 <strong>{result.route}</strong></div>
      {onNavigate && <button className="supplement-button" onClick={() => onNavigate('/plan')}>在我的计划中跟进这项申请（邮箱辅助推进 + 准备清单）<ArrowRight size={17}/></button>}
      {result.id === 'ttps' && result.status === 'needs_info' && <button className="supplement-button" onClick={onSupplement}>补充高才通资料 <ArrowRight size={17}/></button>}
    </div>

    <div className="detail-grid">
    <section className="detail-section">
      <div className="section-heading"><h2>条件逐项对照</h2><button onClick={onEdit}>修改资料 <ChevronRight size={16}/></button></div>
      <div className="check-list">{checks.map((check, i) => <div className="check-row" key={`${check.label}-${i}`}><span className={`check-symbol ${check.status}`}>{check.status === 'met' ? '✓' : check.status === 'unmet' ? '×' : '?'}</span><div><strong>{check.label}</strong><small>{check.detail}</small></div><span className={`check-state ${check.status}`}>{checkText[check.status]}</span></div>)}</div>
      <p className="source-section">政策来源：<a href={view.source} target="_blank" rel="noopener noreferrer">入境事务处官方页面</a><span> · 核对日期 {result.verifiedOn}</span></p>
    </section>

    <section className="detail-section exp-section">
      <div className="section-heading"><h2>相关经验（知乎）</h2></div>
      {expBody}
    </section>
    </div>

    <section className="detail-section ai-section">
      <div className="ai-heading"><Sparkles size={19}/><h2>你想了解什么</h2></div>
      {aiState === 'ready' ? <>
        <div className="ai-chip-group"><span>关于经验</span><div className="exp-chips">{EXP_FOLLOWUPS.map(q => <button key={q} onClick={() => askExperience(q)} disabled={expAsking || asking}>{q}</button>)}</div></div>
        <div className="ai-chip-group"><span>关于政策</span><div className="exp-chips">{POLICY_FOLLOWUPS.map(q => <button key={q} onClick={() => ask(q)} disabled={asking || expAsking}>{q}</button>)}</div></div>
        <div className="ask-row ai-ask-row"><textarea value={question} onChange={e => setQuestion(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(); } }} aria-label="向 AI 提问" placeholder="写下你想了解的问题…"/><button onClick={() => ask()} disabled={asking || expAsking || !policy}>{asking ? '回答中' : '提问'}</button></div>
        {expAsking && <div className="ai-busy" aria-live="polite">正在结合相关经验回答…</div>}
        {expAskError && <p className="inline-error" role="alert">{expAskError}</p>}
        {expAnswer && <div className="ai-answer" aria-live="polite">{expAnswer}</div>}
        {askError && <p className="inline-error" role="alert">{askError}</p>}
        {answer && <div className="ai-answer" aria-live="polite">{answer}</div>}
      </> : <div className="ai-unavailable"><CircleHelp size={18}/><span>{aiHint}你仍可查看上方规则结果。</span></div>}
    </section>
  </main>;
}
