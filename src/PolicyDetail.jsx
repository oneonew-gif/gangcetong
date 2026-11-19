import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, ChevronDown, ChevronRight, CircleHelp, ExternalLink, Sparkles, X } from 'lucide-react';
import { statusText, statusIcon, checkText } from './lib/constants.js';
import { getPolicies, fetchExperiences } from './lib/api.js';
import { listModels, describeLlmError } from './lib/cloud.js';
import { askPolicyStream, askExperienceStream } from './lib/ai.js';

/* 抽屉：先用手上已有的匹配结果渲染，政策原文与模型目录都按需拉取 */
export default function PolicyDetail({ result, profile, onClose, onEdit, onSupplement }) {
  const [policy, setPolicy] = useState(null);
  const [policyError, setPolicyError] = useState('');
  const [aiState, setAiState] = useState('checking');
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [askError, setAskError] = useState('');
  const [asking, setAsking] = useState(false);
  const askRef = useRef(null);

  /* 相关经验：collapsed 状态下不发任何请求；按政策缓存已拉取结果，避免重复请求；展开后以整页视图呈现 */
  const [expState, setExpState] = useState('collapsed');
  const [expPage, setExpPage] = useState(false);
  const [expItems, setExpItems] = useState([]);
  const [expError, setExpError] = useState('');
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
      .then((data) => { if (alive) setPolicy(data.map[result.id] || null); })
      .catch(() => { if (alive) setPolicyError('政策原文暂时加载失败，下方条件对照仍可用。'); });
    return () => { alive = false; controller.abort(); };
  }, [result.id]);

  useEffect(() => {
    let alive = true;
    listModels()
      .then((models) => { if (alive) setAiState(models.some((m) => m.disabled !== true) ? 'ready' : 'empty'); })
      .catch(() => { if (alive) setAiState('error'); });
    return () => { alive = false; };
  }, []);

  /* 切换政策时恢复该政策已缓存的经验结果，或回到收起状态；整页视图随之关闭 */
  useEffect(() => {
    const cached = expCacheRef.current[result.id];
    setExpState(cached ? cached.state : 'collapsed');
    setExpPage(false);
    setExpItems(cached?.items || []);
    setExpError('');
    setExpQuestion('');
    setExpAnswer('');
    setExpAskError('');
  }, [result.id]);

  useEffect(() => () => {
    askRef.current?.abort();
    expAbortRef.current?.abort();
    expAskRef.current?.abort();
  }, []);
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') { if (expPage) setExpPage(false); else onClose(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, expPage]);

  /* 流式增量渲染，边收边显示；支持预设问题直接提问 */
  const ask = async (q) => {
    if (asking) return;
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

  const loadExperiences = async () => {
    if (expState === 'loading') return;
    expAbortRef.current?.abort();
    const controller = new AbortController();
    expAbortRef.current = controller;
    setExpState('loading'); setExpError('');
    try {
      const data = await fetchExperiences(result.id, profile, controller.signal);
      if (controller.signal.aborted) return;
      if (!data.available) {
        if (data.reason === 'not_configured') setExpState('disabled');
        else { setExpState('error'); setExpError(data.reason === 'zhihu_rate_limited' ? '知乎搜索请求过于频繁，请稍后再试。' : '知乎搜索暂时不可用。'); }
        return;
      }
      if (!data.results.length) { setExpState('empty'); return; }
      setExpItems(data.results); setExpState('ready');
      expCacheRef.current[result.id] = { state: 'ready', items: data.results };
    } catch (error) {
      if (controller.signal.aborted) return;
      setExpState('error'); setExpError('知乎搜索暂时不可用。');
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

  const view = policy ? { ...policy, ...result } : result;
  const aiHint = aiState === 'ready' ? '' : aiState === 'checking' ? '正在连接 AI…' : aiState === 'empty' ? '当前应用没有可用的 AI 模型。' : 'AI 暂时不可用，请稍后重试。';

  /* 展开入口：首次点击发起检索并进入整页视图；之后只开视图，不重复请求 */
  const openExperiences = () => { setExpPage(true); if (expState === 'collapsed') loadExperiences(); };

  /* 经验正文（抽屉与整页视图共用同一份渲染，避免状态不同步） */
  const expBody = <>
    {(expState === 'loading' || expState === 'disabled' || expState === 'empty') && <p className="exp-hint">{expState === 'loading' ? '正在搜索相关经验…' : '暂无相关经验'}</p>}
    {expState === 'error' && <><p className="inline-error" role="alert">{expError}</p><button className="exp-retry" onClick={loadExperiences}>重试</button></>}
    {expState === 'ready' && <>
      <div className="exp-list">{expItems.map((item, i) => <a className="exp-item" key={i} href={item.url} target="_blank" rel="noopener noreferrer">
        <span className="exp-title">{item.title}</span>
        <span className="exp-excerpt">{item.excerpt}</span>
        {(item.author || item.date) && <span className="exp-meta">{[item.author, item.date].filter(Boolean).join(' · ')}</span>}
      </a>)}</div>
      <div className="exp-chips">{EXP_FOLLOWUPS.map(q => <button key={q} onClick={() => askExperience(q)} disabled={expAsking}>{q}</button>)}</div>
      <div className="ask-row exp-ask-row"><input value={expQuestion} onChange={e => setExpQuestion(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') askExperience(); }} aria-label="基于相关经验提问" placeholder="基于这些经验继续追问"/><button onClick={() => askExperience()} disabled={expAsking}>{expAsking ? '回答中' : '提问'}</button></div>
      {expAskError && <p className="inline-error" role="alert">{expAskError}</p>}
      {expAnswer && <div className="ai-answer" aria-live="polite">{expAnswer}</div>}
    </>}
  </>;

  return <>
  {expPage && <div className="exp-page-backdrop" role="dialog" aria-modal="true" aria-label={`相关经验：${view.name}`}><div className="exp-page">
    <div className="exp-page-head"><button onClick={() => setExpPage(false)}><ChevronRight size={16} style={{transform:'rotate(180deg)'}}/> 返回政策详情</button><span>相关经验 · {view.name}</span></div>
    <div className="exp-page-body">{expBody}</div>
  </div></div>}
  <div className="drawer-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}><section className="detail-drawer" role="dialog" aria-modal="true" aria-label={view.name}><div className="drawer-header"><span>政策详情</span><button onClick={onClose} aria-label="关闭详情"><X size={21}/></button></div><div className="drawer-scroll">
    <span className={`status ${result.status}`}><i>{statusIcon[result.status]}</i>{statusText[result.status]}</span>
    <h2>{view.name}</h2>
    <p className="detail-reason">{result.reason}</p>
    <div className="detail-route">当前核对路径 <strong>{result.route}</strong></div>
    {result.id === 'ttps' && result.status === 'needs_info' && <button className="supplement-button" onClick={onSupplement}>补充高才通资料 <ArrowRight size={17}/></button>}

    <div className="detail-grid">
    <section className="detail-section">
      <div className="section-heading"><h3>条件逐项对照</h3><button onClick={onEdit}>修改资料 <ChevronRight size={16}/></button></div>
      <div className="check-list">{result.checks.map((check, i) => <div className="check-row" key={`${check.label}-${i}`}><span className={`check-symbol ${check.status}`}>{check.status === 'met' ? '✓' : check.status === 'unmet' ? '×' : '?'}</span><div><strong>{check.label}</strong><small>{check.detail}</small></div><span className={`check-state ${check.status}`}>{checkText[check.status]}</span></div>)}</div>
    </section>

    <section className="detail-section exp-section">
      <div className="section-heading"><h3>相关经验</h3>{expState === 'collapsed' ? <button onClick={openExperiences}>展开查看 <ChevronDown size={16}/></button> : <button onClick={() => setExpPage(true)}>整页查看 <ArrowRight size={15}/></button>}</div>
      {expState === 'collapsed' && <p className="exp-hint">展开后按需检索知乎上的公开经验，仅供参考，不改变匹配结果。</p>}
      {expState !== 'collapsed' && !expPage && <p className="exp-hint">相关经验已在整页打开，点击右上角「整页查看」返回浏览。</p>}
    </section>
    </div>

    {policy && <section className="detail-section"><h3>下一步怎么做</h3><ol className="next-list">{policy.next.map((s, i) => <li key={i}><span>{String(i + 1).padStart(2, '0')}</span><p>{s}</p></li>)}</ol><div className="material-box"><strong>可以先准备</strong><p>{policy.materials.join(' · ')}</p></div></section>}

    <section className="detail-section source-section">
      <h3>官方来源</h3>
      {policy ? <><a href={policy.source} target="_blank" rel="noopener noreferrer">{policy.official} <ExternalLink size={16}/></a><p>最近核对：{policy.verifiedOn || result.verifiedOn} · {policy.effectiveNote}</p></> : <p>{policyError || '正在加载政策原文…'}</p>}
    </section>

    <section className="detail-section ai-section">
      <div className="ai-heading"><Sparkles size={19}/><h3>你想了解什么</h3></div>
      {aiState === 'ready' ? <><div className="exp-chips"><button onClick={() => ask('我还需要准备什么材料？')} disabled={asking}>我还需要准备什么材料？</button><button onClick={() => ask('审批时间大概多久？')} disabled={asking}>审批时间大概多久？</button></div><div className="ask-row"><input value={question} onChange={e => setQuestion(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') ask(); }} aria-label="向 AI 提问" placeholder="写下你想了解的问题…"/><button onClick={() => ask()} disabled={asking || !policy}>{asking ? '回答中' : '提问'}</button></div>{askError && <p className="inline-error" role="alert">{askError}</p>}{answer && <div className="ai-answer" aria-live="polite">{answer}</div>}</> : <div className="ai-unavailable"><CircleHelp size={18}/><span>{aiHint}你仍可查看上方规则结果和官方来源。</span></div>}
    </section>
  </div></section></div></>;
}
