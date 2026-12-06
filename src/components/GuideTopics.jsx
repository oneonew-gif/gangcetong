import React, { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, ExternalLink, Plane, Plus } from 'lucide-react';
import { addPlanItem, deletePlanItem, getPlanState } from '../lib/api.js';
import { getGuideTopic, guideCategories, guideIdForPlanItem, guidePath, guideTopics, recommendedGuideIds } from '../../shared/guideTopics.js';

function GuideLink({ to, onNavigate, children, ...props }) {
  return <a href={to} {...props} onClick={event => {
    if (!onNavigate || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    onNavigate(to);
  }}>{children}</a>;
}

export function useGuidePlan() {
  const [saved, setSaved] = useState(() => new Set());
  const [saving, setSaving] = useState(() => new Set());
  const [messages, setMessages] = useState({});

  useEffect(() => {
    const controller = new AbortController();
    getPlanState(controller.signal).then(({ checklist }) => {
      if (controller.signal.aborted) return;
      const ids = (checklist || []).map(guideIdForPlanItem).filter(Boolean);
      setSaved(current => new Set([...current, ...ids]));
    }).catch(() => {});
    return () => controller.abort();
  }, []);

  const add = async (id) => {
    if (saving.has(id) || saved.has(id)) return;
    setSaving(current => new Set([...current, id]));
    setMessages(current => ({ ...current, [id]: '' }));
    try {
      const { item } = await addPlanItem({ guideId: id });
      if (!item?.id || guideIdForPlanItem(item) !== id) throw new Error('暂时无法确认待办是否已加入，请重试。');
      setSaved(current => new Set([...current, id]));
    } catch (error) {
      setMessages(current => ({ ...current, [id]: error?.message || '加入失败，请重试。' }));
    } finally {
      setSaving(current => new Set([...current].filter(value => value !== id)));
    }
  };

  const remove = async (id) => {
    if (saving.has(id) || !saved.has(id)) return;
    setSaving(current => new Set([...current, id]));
    setMessages(current => ({ ...current, [id]: '' }));
    try {
      const { item } = await deletePlanItem({ guideId: id });
      if (!item?.id) throw new Error('暂时无法确认待办是否已撤销，请重试。');
      setSaved(current => new Set([...current].filter(value => value !== id)));
    } catch (error) {
      setMessages(current => ({ ...current, [id]: error?.message || '撤销失败，请重试。' }));
    } finally {
      setSaving(current => new Set([...current].filter(value => value !== id)));
    }
  };

  return { saved, saving, messages, add, remove };
}

export function AddGuide({ id, plan, onNavigate, prominent = false }) {
  const busy = plan.saving.has(id);
  if (plan.saved.has(id)) {
    return <span className="guide-action-group">
      <button type="button" className="btn mint guide-action guide-action-added"
        onClick={() => plan.remove(id)} disabled={busy}
        aria-label={busy ? '正在撤销加入' : '撤销加入：' + getGuideTopic(id).title}>
        <Check size={15} aria-hidden="true"/>
        {busy ? '撤销中…' : '已加入'}
      </button>
      <GuideLink className="btn mint guide-action" to={'/plan?' + new URLSearchParams({ guide: id })} onNavigate={onNavigate}
        aria-label={'查看计划：' + getGuideTopic(id).title}>
        查看计划 <ArrowRight size={15} aria-hidden="true"/>
      </GuideLink>
    </span>;
  }
  return <button type="button" className={'btn mint guide-action' + (prominent ? ' guide-action-primary' : '')}
    onClick={() => plan.add(id)} disabled={busy}
    aria-label={busy ? '正在加入计划' : '加入计划：' + getGuideTopic(id).title}>
    <Plus size={15} aria-hidden="true"/>
    {busy ? '加入中…' : prominent ? '加入我的计划' : '加入计划'}
  </button>;
}

function GuideCards({ ids, plan, onNavigate }) {
  return <div className="guide-topic-grid">
    {ids.map(id => {
      const topic = guideTopics[id];
      return <article className="guide-topic-card" key={id}>
        <p className={'guide-topic-phase' + (topic.category === 'routes' ? ' guide-topic-pending' : '')}>{topic.phase}</p>
        <h3>{topic.title}</h3>
        <p className="guide-topic-summary">{topic.summary}</p>
        <div className="guide-topic-actions">
          <GuideLink className="guide-text-link" to={guidePath({ topic: id })} onNavigate={onNavigate}
            aria-label={'查看指引：' + topic.title}>查看指引 <ArrowRight size={15} aria-hidden="true"/></GuideLink>
          <AddGuide id={id} plan={plan} onNavigate={onNavigate}/>
        </div>
        {plan.messages[id] && <p className="inline-error" role="alert">{plan.messages[id]}</p>}
      </article>;
    })}
  </div>;
}

export function PolicyNextGuides({ policyId, onNavigate }) {
  const plan = useGuidePlan();
  return <section className="policy-next-guides" aria-labelledby="policy-next-guides-heading">
    <div className="guide-section-heading">
      <h2 id="policy-next-guides-heading">接下来要办什么</h2>
      <GuideLink className="guide-text-link" to={guidePath()} onNavigate={onNavigate}>
        查看全部办事指南 <ArrowRight size={16} aria-hidden="true"/>
      </GuideLink>
    </div>
    <GuideCards ids={recommendedGuideIds(policyId)} plan={plan} onNavigate={onNavigate}/>
    <aside className="guide-travel-callout" aria-labelledby="guide-travel-heading">
      <span className="guide-travel-icon"><Plane size={21} aria-hidden="true"/></span>
      <div>
        <h3 id="guide-travel-heading">在香港，想去台湾旅游？</h3>
        <p>按在读、工作或居留身份，查看适用的入台许可和旅行证件。</p>
      </div>
      <GuideLink className="btn mint guide-action" to={guidePath({ topic: 'taiwan' })} onNavigate={onNavigate}>
        查看入台证指引 <ArrowRight size={15} aria-hidden="true"/>
      </GuideLink>
    </aside>
  </section>;
}

function GuideTopicDetail({ topicId, topic, plan, onNavigate }) {
  return <>
    <GuideLink className="guide-text-link guide-topic-back" to={guidePath({ category: topic.category })} onNavigate={onNavigate}>
      <ArrowLeft size={16} aria-hidden="true"/> 返回办事指南
    </GuideLink>
    <header className="guide-topic-hero">
      <span className={'guide-topic-phase' + (topic.category === 'routes' ? ' guide-topic-pending' : '')}>{topic.phase}</span>
      <h1>{topic.title}</h1>
      <p>{topic.summary}</p>
    </header>
    <div className="guide-topic-detail-grid">
      <section className="detail-section guide-topic-detail-box">
        <h2>办理前核对</h2>
        <dl className="guide-topic-checks">
          {topic.checks.map(([label, detail]) => <div key={label}><dt>{label}</dt><dd>{detail}</dd></div>)}
        </dl>
      </section>
      <section className="detail-section guide-topic-detail-box">
        <h2>官方指引</h2>
        <ul className="guide-topic-sources">
          {topic.sources.map(([label, url]) => <li key={url}><a href={url} target="_blank" rel="noopener noreferrer">
            {label} <ExternalLink size={13} aria-hidden="true"/>
          </a></li>)}
        </ul>
        <AddGuide id={topicId} plan={plan} onNavigate={onNavigate} prominent/>
        {plan.messages[topicId] && <p className="inline-error" role="alert">{plan.messages[topicId]}</p>}
      </section>
    </div>
  </>;
}

export function GuideTopics({ category, topicId, onNavigate, plan }) {
  if (topicId) {
    const topic = getGuideTopic(topicId);
    if (topic) return <GuideTopicDetail topicId={topicId} topic={topic} plan={plan} onNavigate={onNavigate}/>;
    return <div className="error-state"><h1>找不到该办事指引</h1>
      <GuideLink className="guide-text-link" to={guidePath()} onNavigate={onNavigate}>查看办事指南 <ArrowRight size={16} aria-hidden="true"/></GuideLink>
    </div>;
  }

  const groups = Object.entries(guideCategories);
  const active = groups.some(([id]) => id === category) ? category : 'arrival';
  const ids = Object.keys(guideTopics).filter(id => guideTopics[id].category === active);
  return <section className="guide-directory" aria-labelledby="guide-directory-title">
    <header className="guide-directory-header">
      <h1 id="guide-directory-title">办事指南</h1>
      <a className="guide-text-link" href="#original-guides">来港生活与旅行指南 <ArrowRight size={15} aria-hidden="true"/></a>
    </header>
    <nav className="guide-topic-filters" aria-label="办事类别">
      {groups.map(([id, label]) => <GuideLink className="guide-category-link" key={id} to={guidePath({ category: id })}
        onNavigate={onNavigate} aria-current={id === active ? 'page' : undefined}>{label}</GuideLink>)}
    </nav>
    <aside className="guide-travel-callout" aria-labelledby="directory-travel-heading">
      <span className="guide-travel-icon"><Plane size={21} aria-hidden="true"/></span>
      <div>
        <h3 id="directory-travel-heading">在香港，想去台湾旅游？</h3>
        <p>按在读、工作或居留身份，查看适用的入台许可和旅行证件。</p>
      </div>
      <GuideLink className="btn mint guide-action" to={guidePath({ topic: 'taiwan' })} onNavigate={onNavigate}>
        查看入台证指引 <ArrowRight size={15} aria-hidden="true"/>
      </GuideLink>
    </aside>
    <GuideCards ids={ids} plan={plan} onNavigate={onNavigate}/>
  </section>;
}
