import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, ChevronRight, CircleHelp, ExternalLink, Sparkles, X } from 'lucide-react';
import { statusText, statusIcon, checkText } from './lib/constants.js';
import { getPolicies } from './lib/api.js';
import { listModels, describeLlmError } from './lib/cloud.js';
import { askPolicyStream } from './lib/ai.js';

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

  useEffect(() => () => askRef.current?.abort(), []);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  /* 流式增量渲染，边收边显示 */
  const ask = async () => {
    if (asking) return;
    if (!question.trim()) { setAskError('先写下你的问题。'); return; }
    askRef.current?.abort();
    const controller = new AbortController();
    askRef.current = controller;
    setAsking(true); setAskError(''); setAnswer('');
    try {
      await askPolicyStream({
        policy,
        match: result,
        question,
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

  const view = policy ? { ...policy, ...result } : result;
  const aiHint = aiState === 'ready' ? '' : aiState === 'checking' ? '正在连接 AI…' : aiState === 'empty' ? '当前应用没有可用的 AI 模型。' : 'AI 暂时不可用，请稍后重试。';

  return <div className="drawer-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}><section className="detail-drawer" role="dialog" aria-modal="true" aria-label={view.name}><div className="drawer-header"><span>政策详情</span><button onClick={onClose} aria-label="关闭详情"><X size={21}/></button></div><div className="drawer-scroll">
    <span className={`status ${result.status}`}><i>{statusIcon[result.status]}</i>{statusText[result.status]}</span>
    <h2>{view.name}</h2>
    <p className="detail-reason">{result.reason}</p>
    <div className="detail-route">当前核对路径 <strong>{result.route}</strong></div>
    {result.id === 'ttps' && result.status === 'needs_info' && <button className="supplement-button" onClick={onSupplement}>补充高才通资料 <ArrowRight size={17}/></button>}

    <section className="detail-section">
      <div className="section-heading"><h3>条件逐项对照</h3><button onClick={onEdit}>修改资料 <ChevronRight size={16}/></button></div>
      <div className="check-list">{result.checks.map((check, i) => <div className="check-row" key={`${check.label}-${i}`}><span className={`check-symbol ${check.status}`}>{check.status === 'met' ? '✓' : check.status === 'unmet' ? '×' : '?'}</span><div><strong>{check.label}</strong><small>{check.detail}</small></div><span className={`check-state ${check.status}`}>{checkText[check.status]}</span></div>)}</div>
    </section>

    {policy && <section className="detail-section"><h3>下一步怎么做</h3><ol className="next-list">{policy.next.map((s, i) => <li key={i}><span>{String(i + 1).padStart(2, '0')}</span><p>{s}</p></li>)}</ol><div className="material-box"><strong>可以先准备</strong><p>{policy.materials.join(' · ')}</p></div></section>}

    <section className="detail-section source-section">
      <h3>官方来源</h3>
      {policy ? <><a href={policy.source} target="_blank" rel="noopener noreferrer">{policy.official} <ExternalLink size={16}/></a><p>最近核对：{policy.verifiedOn || result.verifiedOn} · {policy.effectiveNote}</p></> : <p>{policyError || '正在加载政策原文…'}</p>}
    </section>

    <section className="detail-section ai-section">
      <div className="ai-heading"><Sparkles size={19}/><h3>针对这项政策追问</h3></div>
      {aiState === 'ready' ? <><div className="ask-row"><input value={question} onChange={e => setQuestion(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') ask(); }} aria-label="向 AI 提问" placeholder="例如：我的毕业时间怎么算？"/><button onClick={ask} disabled={asking || !policy}>{asking ? '回答中' : '提问'}</button></div>{askError && <p className="inline-error" role="alert">{askError}</p>}{answer && <div className="ai-answer" aria-live="polite">{answer}</div>}</> : <div className="ai-unavailable"><CircleHelp size={18}/><span>{aiHint}你仍可查看上方规则结果和官方来源。</span></div>}
    </section>
  </div></section></div>;
}
