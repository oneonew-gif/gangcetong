import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ChevronRight, CircleHelp, ExternalLink, Sparkles } from 'lucide-react';
import { statusText, statusIcon, checkText } from './lib/constants.js';
import { getPolicies, fetchExperiences, matchPolicies } from './lib/api.js';
import { listModels, describeLlmError } from './lib/cloud.js';
import { askPolicyStream, askExperienceStream } from './lib/ai.js';

/* 独立详情页：进入页面即检索知乎经验，默认平铺前 3 条；直接刷新落在 /policy-detail/:id 时（
   结果页状态不在内存里）用恢复的个人资料重跑一次匹配找回该政策 */
const EXP_PREVIEW_COUNT = 3;

export default function PolicyDetail({ result: resultProp, policyId, profile, onEdit, onSupplement }) {
  const [refreshedResult, setRefreshedResult] = useState(null);
  const [refreshing, setRefreshing] = useState(Boolean(policyId) && !resultProp);
  const result = resultProp || refreshedResult;

  useEffect(() => {
    if (resultProp || !policyId) return;
    let alive = true;
    matchPolicies(profile)
      .then((data) => { if (!alive) return; setRefreshedResult((data.results || []).find((r) => r.id === policyId) || null); setRefreshing(false); })
      .catch(() => { if (alive) setRefreshing(false); });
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

  const EXP_FOLLOWUPS = ['这些经历对我有什么参考价值？', '有哪些情况与我不同？', '我下一步应该确认什么？'];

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
    listModels()
      .then((models) => { if (alive) setAiState(models.some((m) => m.disabled !== true) ? 'ready' : 'empty'); })
      .catch(() => { if (alive) setAiState('error'); });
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
      const data = await fetchExperiences(id, profile, controller.signal);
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

  /* 政策就绪后自动检索；政策切换时重置展开状态并清理追问上下文 */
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

  /* 流式增量渲染，边收边显示；支持预设问题直接提问 */
  const ask = async (q) => {
    if (asking || !result) return;
    const text = typeof q === 'string' ? q : question;
    if (!text.trim()) { setAskError('先写下你的问题。'); return; }
    if (typeof q === 'string') setQuestion(q);
    askRef.current?.abort();
    const controller = new AbortController();
    askRef.current = controller;
    setAsking(true); setAskError(''); setAnswer('');
    try {
      await askPolicyStream({
        policy,
        match: result,
        question: text,
        signal: controller.signal,
        onDelta: (chunk) => setAnswer((prev) => prev + chunk)
      });
    } catch (error) {
      if (controller.signal.aborted) return;
      setAskError(error?.message || describeLlmError(error) || '暂时无法回答');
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
      await askExperienceStream({
        policy,
        results: expItems,
        question: text,
        signal: controller.signal,
        onDelta: (chunk) => setExpAnswer((prev) => prev + chunk)
      });
    } catch (error) {
      if (controller.signal.aborted) return;
      setExpAskError(error?.message || describeLlmError(error) || '暂时无法回答');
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
        <p>{refreshing ? '正在载入匹配结果…' : '它可能不属于当前个人情况的匹配结果，先回到结果页看看。'}</p>
      </div>
    </main>;
  }

  const view = policy ? { ...policy, ...result } : result;
  const aiHint = aiState === 'ready' ? '' : aiState === 'checking' ? '正在连接 AI…' : aiState === 'empty' ? '当前应用没有可用的 AI 模型。' : 'AI 暂时不可用，请稍后重试。';
  const visibleItems = expItems.slice(0, EXP_PREVIEW_COUNT);
  const extraItems = expItems.slice(EXP_PREVIEW_COUNT);

  const expCard = (item, i) => <a className="exp-item" key={i} href={item.url} target="_blank" rel="noopener noreferrer">
    <span className="exp-title-row"><span className="exp-title">{item.title}</span><ExternalLink className="exp-link-icon" size={13}/></span>
    <span className="exp-excerpt">{item.excerpt}</span>
    {(item.author || item.date) && <span className="exp-meta">{[item.author, item.date].filter(Boolean).join(' · ')}</span>}
  </a>;

  /* 相关经验正文：进入页面即平铺，默认前 3 条；超过 3 条时提供「查看全部 / 收起」原地展开 */
  const expBody = <>
    {(expState === 'loading' || expState === 'disabled' || expState === 'empty') && <p className="exp-hint">{expState === 'loading' ? '正在搜索相关经验…' : '暂无相关经验'}</p>}
    {expState === 'error' && <><p className="inline-error" role="alert">{expError}</p><button className="exp-retry" onClick={() => loadExperiences(result.id)}>重试</button></>}
    {expState === 'ready' && <>
      <div className="exp-list">{visibleItems.map(expCard)}</div>
      {expExpanded && extraItems.length > 0 && <div className="exp-more">{extraItems.map(expCard)}</div>}
      {expItems.length > EXP_PREVIEW_COUNT && <button className="exp-toggle" onClick={() => setExpExpanded(e => !e)}>{expExpanded ? '收起' : `查看全部相关经验 (共 ${expItems.length} 条)`}</button>}
      <div className="exp-chips">{EXP_FOLLOWUPS.map(q => <button key={q} onClick={() => askExperience(q)} disabled={expAsking}>{q}</button>)}</div>
      <div className="ask-row exp-ask-row"><input value={expQuestion} onChange={e => setExpQuestion(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') askExperience(); }} aria-label="基于相关经验提问" placeholder="基于这些经验继续追问"/><button onClick={() => askExperience()} disabled={expAsking}>{expAsking ? '回答中' : '提问'}</button></div>
      {expAskError && <p className="inline-error" role="alert">{expAskError}</p>}
      {expAnswer && <div className="ai-answer" aria-live="polite">{expAnswer}</div>}
    </>}
  </>;

  return <main className="policy-page">
    <button className="page-back" onClick={back}><ArrowLeft size={16}/> 返回上一步</button>
    <div className="policy-head">
      <span className={`status ${result.status}`}><i>{statusIcon[result.status]}</i>{statusText[result.status]}</span>
      <h2>{view.name}</h2>
      <p className="detail-reason">{result.reason}</p>
      <div className="detail-route">当前核对路径 <strong>{result.route}</strong></div>
      {result.id === 'ttps' && result.status === 'needs_info' && <button className="supplement-button" onClick={onSupplement}>补充高才通资料 <ArrowRight size={17}/></button>}
    </div>

    <div className="detail-grid">
    <section className="detail-section">
      <div className="section-heading"><h3>条件逐项对照</h3><button onClick={onEdit}>修改资料 <ChevronRight size={16}/></button></div>
      <div className="check-list">{result.checks.map((check, i) => <div className="check-row" key={`${check.label}-${i}`}><span className={`check-symbol ${check.status}`}>{check.status === 'met' ? '✓' : check.status === 'unmet' ? '×' : '?'}</span><div><strong>{check.label}</strong><small>{check.detail}</small></div><span className={`check-state ${check.status}`}>{checkText[check.status]}</span></div>)}</div>
    </section>

    <section className="detail-section exp-section">
      <div className="section-heading"><h3>相关经验</h3></div>
      {expBody}
    </section>
    </div>

    {policy && <section className="detail-section"><h3>下一步怎么做</h3><ol className="next-list">{policy.next.map((s, i) => <li key={i}><span>{String(i + 1).padStart(2, '0')}</span><p>{s}</p></li>)}</ol><div className="material-box"><strong>可以先准备</strong><p>{policy.materials.join(' · ')}</p></div></section>}

    <section className="detail-section ai-section">
      <div className="ai-heading"><Sparkles size={19}/><h3>你想了解什么</h3></div>
      {aiState === 'ready' ? <><div className="exp-chips"><button onClick={() => ask('我还需要准备什么材料？')} disabled={asking}>我还需要准备什么材料？</button><button onClick={() => ask('审批时间大概多久？')} disabled={asking}>审批时间大概多久？</button></div><div className="ask-row"><input value={question} onChange={e => setQuestion(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') ask(); }} aria-label="向 AI 提问" placeholder="写下你想了解的问题…"/><button onClick={() => ask()} disabled={asking || !policy}>{asking ? '回答中' : '提问'}</button></div>{askError && <p className="inline-error" role="alert">{askError}</p>}{answer && <div className="ai-answer" aria-live="polite">{answer}</div>}</> : <div className="ai-unavailable"><CircleHelp size={18}/><span>{aiHint}你仍可查看上方规则结果。</span></div>}
    </section>
  </main>;
}
