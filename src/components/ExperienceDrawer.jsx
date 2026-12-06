/* 真实路径验证 · 右侧抽屉。
 * 只呈现匹配关键词与可追溯原帖，避免在结果页复述长篇经验内容。
 * 接口不可用时，仍显示当前路线已有的关键词和公开来源。 */

import React, { useEffect, useState } from 'react';
import { fetchPathExperiences } from '../lib/api.js';
import { resolvePathExperienceDisplay } from '../../shared/pathExperiences.js';

function Icon({ name, size = 18 }) {
  const common = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' };
  if (name === 'link') return <svg {...common}><path d="M10 13a5 5 0 0 0 7.07.07l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" /><path d="M14 11a5 5 0 0 0-7.07-.07l-3 3A5 5 0 0 0 11 21l1.71-1.71" /></svg>;
  if (name === 'external') return <svg {...common}><path d="M15 3h6v6M10 14 21 3M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5" /></svg>;
  if (name === 'x') return <svg {...common}><path d="M18 6 6 18M6 6l12 12" /></svg>;
  return null;
}

export default function ExperienceDrawer({ open, onClose, policyId, policyName, officialUrl, profile }) {
  const [response, setResponse] = useState(null);

  useEffect(() => {
    if (!open || !policyId) return;
    const ctrl = new AbortController();
    fetchPathExperiences(policyId, profile || {}, ctrl.signal)
      .then((data) => {
        if (!ctrl.signal.aborted) setResponse({ policyId, data });
      })
      .catch(() => { /* 当前路线的公开来源仍可使用。 */ });

    return () => ctrl.abort();
  }, [open, policyId]); // profile 仅在打开抽屉时读取，避免输入过程反复请求

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => { if (event.key === 'Escape') onClose?.(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  /* 侧面板挤占布局：通知主页面在右侧让出面板宽度，而不是用蒙层盖住主页面。 */
  useEffect(() => {
    if (!open) return undefined;
    document.body.classList.add('has-drawer');
    return () => document.body.classList.remove('has-drawer');
  }, [open]);

  if (!open) return null;

  const data = response?.policyId === policyId ? response.data : null;
  const { keywords, sources } = resolvePathExperienceDisplay(policyId, data);
  const hasOnlyZhihuLinks = sources.length > 0
    && sources.every(source => /(^|\.)zhihu\.com$/.test(new URL(source.url).hostname));
  const hasOnlyOfficialLinks = sources.length > 0 && sources.every(source => source.sourceKind === '官方办理指引');
  const sourceHeading = hasOnlyOfficialLinks ? '官方办理指引' : hasOnlyZhihuLinks ? '原帖依据 · 公开知乎内容' : '原帖依据 · 公开来源';
  const showOfficialLink = officialUrl && !sources.some(source => source.url === officialUrl);

  return (
    <>
      <aside className="drawer drawer-source-mode" role="complementary" aria-label="真实路径验证">
        <div className="drawer-head">
          <button className="drawer-close" onClick={onClose} aria-label="关闭"><Icon name="x" size={19} /></button>
          <span className="drawer-kicker">真实路径验证</span>
          <h3 className="drawer-title">{policyName ? `${policyName} · ` : ''}相似经历</h3>
        </div>

        <div className="drawer-body drawer-source-body">
          {keywords.length > 0 && <section className="drawer-source-section drawer-keyword-section">
            <h4 className="drawer-section-title">匹配关键词</h4>
            <div className="drawer-keywords">
              {keywords.map(keyword => <span className="drawer-keyword" key={keyword}>{keyword}</span>)}
            </div>
          </section>}

          <section className="drawer-source-section drawer-links-section">
            <h4 className="drawer-section-title">{sourceHeading}</h4>
            {sources.length > 0 ? <div className="source-list">
              {sources.map(source => (
                <a key={source.url} className="source-link-card" href={source.url} target="_blank" rel="noopener noreferrer">
                  <Icon name="link" size={20} />
                  <span className="source-link-main">
                    <span className="source-link-title">{source.title}</span>
                    {source.keywords.length > 0 && <span className="source-link-keywords">
                      {source.keywords.map(keyword => <span className="source-link-keyword" key={keyword}>{keyword}</span>)}
                    </span>}
                  </span>
                  <Icon name="external" size={18} />
                </a>
              ))}
            </div> : <p className="drawer-no-sources">暂无相关原帖。</p>}
          </section>
        </div>

        <p className="drawer-disclaimer">
          {hasOnlyOfficialLinks ? '申请条件以入境事务处公布为准。' : '个人经验仅供参考，以官方要求为准。'}
          {showOfficialLink && <> <a href={officialUrl} target="_blank" rel="noopener noreferrer">查看官方要求 ↗</a></>}
        </p>
      </aside>
    </>
  );
}
