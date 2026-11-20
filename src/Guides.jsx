import React, { useEffect, useState } from 'react';
import { ArrowLeft, ExternalLink } from 'lucide-react';
import { getGuides } from './lib/api.js';

function SourceLinks({ sources, verifiedOn }) {
  return <div className="map-src guide-src">
    官方来源：{sources.map(s => <a key={s.url} href={s.url} target="_blank" rel="noopener noreferrer">{s.name}<ExternalLink size={11}/></a>)}
    <span>核对日期 {verifiedOn}</span>
  </div>;
}

export default function GuidesPage({ onNavigate }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    getGuides().then(setData).catch((e) => setError(e?.message || '指南加载失败'));
  }, []);

  if (error) return <main className="policy-page"><div className="error-state" role="alert"><h2>暂时无法加载指南</h2><p>{error}</p><button className="primary" onClick={() => { setError(''); getGuides().then(setData).catch((e) => setError(e?.message || '指南加载失败')); }}>重试</button></div></main>;
  if (!data) return <main className="policy-page"><div className="loading-list" aria-live="polite"><div className="spinner"/> 正在加载指南…</div></main>;

  const { guides, studentVisaKit } = data;

  return <main className="policy-page guides-page">
    <button className="page-back" onClick={() => (onNavigate ? onNavigate('/') : window.history.back())}><ArrowLeft size={16}/> 返回</button>
    <h2 className="guides-title">来港生活与旅行指南</h2>
    <p className="detail-reason">全部内容来自官方来源并标注核对日期；不编造营业时间、票价或实时信息。</p>

    <section id="id-card" className="detail-section guide-section">
      <h3>{guides.idCard.title}</h3>
      <p className="guide-intro">{guides.idCard.intro}</p>
      <div className="guide-cols">
        <div><strong>适用时机</strong><ul>{guides.idCard.timing.map((t, i) => <li key={i}>{t}</li>)}</ul></div>
        <div><strong>预约方式</strong><p>网上预约：<a href={guides.idCard.booking.web} target="_blank" rel="noopener noreferrer">www.gov.hk/icbooking</a><br/>电话：{guides.idCard.booking.phone}<br/><small>{guides.idCard.booking.note}</small></p></div>
      </div>
      <strong className="guide-sub">经核实的人事登记办事处（地址以入境处 2024-09-04 公布的现行安排为准）</strong>
      <table className="doc-table">
        <thead><tr><th>办事处</th><th>地址</th><th>地图</th></tr></thead>
        <tbody>
          {guides.idCard.offices.map((o, i) => <tr key={i}>
            <td>{o.name}</td><td>{o.address}</td>
            <td><a className="map-link" href={guides.idCard.mapQueryBase + encodeURIComponent('香港 ' + o.address.split('（')[0])} target="_blank" rel="noopener noreferrer">打开地图<ExternalLink size={11}/></a></td>
          </tr>)}
        </tbody>
      </table>
      <SourceLinks sources={guides.idCard.sources} verifiedOn={guides.idCard.verifiedOn}/>
    </section>

    <section id="transport" className="detail-section guide-section">
      <h3>{guides.transport.title}</h3>
      <p className="guide-intro">{guides.transport.intro}</p>
      <div className="guide-cols">
        {guides.transport.routes.map((r, i) => <div key={i}><strong>{r.name}</strong><p>{r.desc}</p><a className="map-link" href={r.source.url} target="_blank" rel="noopener noreferrer">{r.source.name}<ExternalLink size={11}/></a></div>)}
      </div>
      <ul className="guide-notes">{guides.transport.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
      <SourceLinks sources={guides.transport.sources} verifiedOn={guides.transport.verifiedOn}/>
    </section>

    <section id="permit" className="detail-section guide-section">
      <h3>{guides.permitInfo.title}</h3>
      <p className="guide-intro">{guides.permitInfo.intro}</p>
      <ul className="guide-notes">{guides.permitInfo.entry.map((e, i) => <li key={i}><a href={e.url} target="_blank" rel="noopener noreferrer">{e.name}</a></li>)}</ul>
      <ul className="guide-notes">{guides.permitInfo.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
      <SourceLinks sources={guides.permitInfo.sources} verifiedOn={guides.permitInfo.verifiedOn}/>
    </section>

    <section id="travel" className="detail-section guide-section">
      <h3>{guides.travel.title}</h3>
      <p className="guide-intro">{guides.travel.intro}</p>
      <div className="guide-cols">
        <div><strong>入境准备</strong><ul>{guides.travel.prep.map((t, i) => <li key={i}>{t}</li>)}</ul></div>
        <div><strong>景点参考（有出处，不含实时票价）</strong><ul>{guides.travel.suggestions.map((s, i) => <li key={i}><strong>{s.name}</strong> — {s.desc}</li>)}</ul></div>
      </div>
      <SourceLinks sources={guides.travel.sources} verifiedOn={guides.travel.verifiedOn}/>
    </section>

    <section id="student-kit" className="detail-section guide-section">
      <h3>学生签证 · 材料清单与准备模板</h3>
      <strong className="guide-sub">材料清单</strong>
      <div className="map-chips">{studentVisaKit.materials.map((m, i) => <span key={i}>{m}</span>)}</div>
      {studentVisaKit.templates.map(t => <div key={t.id} className="tpl-box">
        <strong>{t.title}</strong>
        <p className="tpl-note">{t.note}　<a href={t.officialForm} target="_blank" rel="noopener noreferrer">官方申请入口</a></p>
        <pre className="tpl-body">{t.body}</pre>
      </div>)}
    </section>
  </main>;
}
