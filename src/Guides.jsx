import React, { useEffect, useState } from 'react';
import { ChevronDown, ExternalLink } from 'lucide-react';
import { getGuides } from './lib/api.js';
import { AddGuide, GuideTopics, useGuidePlan } from './components/GuideTopics.jsx';

function SourceLinks({ sources, verifiedOn }) {
  return <div className="map-src guide-src">
    官方来源：{sources.map(s => <a key={s.url} href={s.url} target="_blank" rel="noopener noreferrer">{s.name}<ExternalLink size={11}/></a>)}
    <span>核对日期 {verifiedOn}</span>
  </div>;
}

export default function GuidesPage({ onNavigate, category, topicId }) {
  const plan = useGuidePlan();
  return <main className="policy-page guides-page">
    <GuideTopics category={category} topicId={topicId} onNavigate={onNavigate} plan={plan}/>
    {!topicId && <OriginalGuides plan={plan} onNavigate={onNavigate}/>}
  </main>;
}

function OriginalGuides({ plan, onNavigate }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    getGuides(controller.signal).then(setData).catch(() => {
      if (!controller.signal.aborted) setError(true);
    });
    return () => controller.abort();
  }, [attempt]);
  return <section className="original-guides" id="original-guides" aria-labelledby="original-guides-heading">
    <h2 className="guides-title" id="original-guides-heading">来港生活与旅行指南</h2>
    {error ? <div className="error-state" role="alert">
      <p>暂时无法加载生活与旅行指南。</p>
      <button className="primary" onClick={() => { setError(false); setAttempt(current => current + 1); }}>重试</button>
    </div> : data ? <OriginalGuideContent data={data} plan={plan} onNavigate={onNavigate}/> : <div className="loading-list" aria-live="polite"><div className="spinner"/> 正在加载指南…</div>}
  </section>;
}

const chapters = [
  { id: 'id-card', label: '身份证办理', guideId: 'hong-kong-id' },
  { id: 'transport', label: '跨境交通', guideId: 'cross-border-transport' },
  { id: 'permit', label: '通行证与签注', guideId: 'arrival-permit' },
  { id: 'travel', label: '旅游准备', guideId: 'travel-preparation' },
  { id: 'student-kit', label: '学生签证材料', guideId: 'student-visa-materials' }
];

function GuideChapter({ id, title, active, onToggle, plan, onNavigate, children }) {
  const { guideId } = chapters.find(chapter => chapter.id === id);
  return <section id={id} className="detail-section guide-section guide-chapter">
    <header className="guide-chapter-head">
      <h3><button type="button" aria-expanded={active} aria-controls={`${id}-content`} onClick={onToggle}>
        {title}<ChevronDown size={18} aria-hidden="true"/>
      </button></h3>
      <AddGuide id={guideId} plan={plan} onNavigate={onNavigate} prominent/>
    </header>
    {plan.messages[guideId] && <p className="inline-error" role="alert">{plan.messages[guideId]}</p>}
    <div id={`${id}-content`} className="guide-chapter-body" hidden={!active}>{children}</div>
  </section>;
}

function OriginalGuideContent({ data, plan, onNavigate }) {
  const { guides, studentVisaKit } = data;
  const [openChapter, setOpenChapter] = useState(null);

  useEffect(() => {
    const followHash = () => {
      const id = window.location.hash.slice(1);
      if (!chapters.some(chapter => chapter.id === id)) return;
      setOpenChapter(id);
      requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: 'start' }));
    };
    followHash();
    window.addEventListener('hashchange', followHash);
    return () => window.removeEventListener('hashchange', followHash);
  }, []);

  const chapterProps = id => ({
    id, plan, onNavigate, active: openChapter === id,
    onToggle: () => setOpenChapter(current => current === id ? null : id)
  });

  return <>
    <nav className="guide-chapter-nav" aria-label="生活指南章节">
      {chapters.map(chapter => <a key={chapter.id} href={`#${chapter.id}`}
        aria-current={openChapter === chapter.id ? 'location' : undefined}
        onClick={() => setOpenChapter(chapter.id)}>{chapter.label}</a>)}
    </nav>

    <GuideChapter {...chapterProps('id-card')} title={guides.idCard.title}>
      <p className="guide-intro">{guides.idCard.intro}</p>
      <div className="guide-cols">
        <div><strong>适用时机</strong><ul>{guides.idCard.timing.map((t, i) => <li key={i}>{t}</li>)}</ul></div>
        <div><strong>预约方式</strong><p>网上预约：<a href={guides.idCard.booking.web} target="_blank" rel="noopener noreferrer">www.gov.hk/icbooking</a><br/>电话：{guides.idCard.booking.phone}<br/><small>{guides.idCard.booking.note}</small></p></div>
      </div>
      <strong className="guide-sub">人事登记办事处</strong>
      <table className="doc-table">
        <thead><tr><th>办事处</th><th>地址</th><th className="office-map-cell">地图</th></tr></thead>
        <tbody>
          {guides.idCard.offices.map((o, i) => <tr key={i}>
            <td>{o.name}</td><td>{o.address}</td>
            <td className="office-map-cell"><a className="map-link" href={o.mapUrl || guides.idCard.mapQueryBase + encodeURIComponent('香港 ' + o.address.split('（')[0])}
              aria-label={`打开${o.name}地图`} target="_blank" rel="noopener noreferrer">打开地图<ExternalLink size={11} aria-hidden="true"/></a></td>
          </tr>)}
        </tbody>
      </table>
      <SourceLinks sources={guides.idCard.sources} verifiedOn={guides.idCard.verifiedOn}/>
    </GuideChapter>

    <GuideChapter {...chapterProps('transport')} title={guides.transport.title}>
      <p className="guide-intro">{guides.transport.intro}</p>
      <div className="guide-cols">
        {guides.transport.routes.map((r, i) => <div key={i}><strong>{r.name}</strong><p>{r.desc}</p><a className="map-link" href={r.source.url} target="_blank" rel="noopener noreferrer">{r.source.name}<ExternalLink size={11}/></a></div>)}
      </div>
      <ul className="guide-notes">{guides.transport.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
      <SourceLinks sources={guides.transport.sources} verifiedOn={guides.transport.verifiedOn}/>
    </GuideChapter>

    <GuideChapter {...chapterProps('permit')} title={guides.permitInfo.title}>
      <p className="guide-intro">{guides.permitInfo.intro}</p>
      <ul className="guide-notes">{guides.permitInfo.entry.map((e, i) => <li key={i}><a href={e.url} target="_blank" rel="noopener noreferrer">{e.name}</a></li>)}</ul>
      <ul className="guide-notes">{guides.permitInfo.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
      <SourceLinks sources={guides.permitInfo.sources} verifiedOn={guides.permitInfo.verifiedOn}/>
    </GuideChapter>

    <GuideChapter {...chapterProps('travel')} title={guides.travel.title}>
      <p className="guide-intro">{guides.travel.intro}</p>
      <div className="guide-cols">
        <div><strong>入境准备</strong><ul>{guides.travel.prep.map((t, i) => <li key={i}>{t}</li>)}</ul></div>
        <div><strong>景点参考</strong><ul>{guides.travel.suggestions.map((s, i) => <li key={i}><strong>{s.name}</strong> — {s.desc}</li>)}</ul></div>
      </div>
      <SourceLinks sources={guides.travel.sources} verifiedOn={guides.travel.verifiedOn}/>
    </GuideChapter>

    <GuideChapter {...chapterProps('student-kit')} title="学生签证 · 材料清单与准备模板">
      <strong className="guide-sub">材料清单</strong>
      <div className="map-chips">{studentVisaKit.materials.map((m, i) => <span key={i}>{m}</span>)}</div>
      {studentVisaKit.templates.map(t => <div key={t.id} className="tpl-box">
        <strong>{t.title}</strong>
        <p className="tpl-note">{t.note}　<a href={t.officialForm} target="_blank" rel="noopener noreferrer">网上申请来港就读</a></p>
        <pre className="tpl-body">{t.body}</pre>
      </div>)}
    </GuideChapter>
  </>;
}
