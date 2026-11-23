/* 真实路径验证 · 右侧抽屉。
 * 展示与当前政策相似的结构化经验（5 层模型），支持阶段切换、Esc/遮罩关闭、转待办。
 * 数据来自 /api/experiences（服务端本地相似匹配，不向外部发个人资料）。 */

import React, { useEffect, useRef, useState } from 'react';
import { fetchPathExperiences, addPlanItem } from '../lib/api.js';

const STAGES = [
  { id: 'prepare', label: '准备材料' },
  { id: 'jobsearch', label: '求职阶段' },
  { id: 'apply', label: '递交申请' }
];

function Icon({ name, size = 15 }) {
  const common = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' };
  switch (name) {
    case 'book':
      return (<svg {...common}><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" /><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" /></svg>);
    case 'ext':
      return (<svg {...common}><path d="M7 17 17 7M7 7h10v10" /></svg>);
    case 'check':
      return (<svg {...common}><path d="M20 6 9 17l-5-5" /></svg>);
    case 'alert':
      return (<svg {...common}><path d="M12 9v4M12 17h.01" /><path d="M10.3 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" /></svg>);
    case 'target':
      return (<svg {...common}><circle cx="12" cy="12" r="10" /><circle cx="12" cy="12" r="6" /><circle cx="12" cy="12" r="2" /></svg>);
    case 'external':
      return (<svg {...common}><path d="M15 3h6v6M10 14 21 3M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5" /></svg>);
    case 'plus':
      return (<svg {...common}><path d="M12 5v14M5 12h14" /></svg>);
    case 'x':
      return (<svg {...common}><path d="M18 6 6 18M6 6l12 12" /></svg>);
    default:
      return null;
  }
}

export default function ExperienceDrawer({
  open,
  onClose,
  policyId,
  policyName,
  profile,
  unknownChecks = [],
  onAdded
}) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [stage, setStage] = useState('prepare');
  const [adding, setAdding] = useState(false);
  const [addDone, setAddDone] = useState(false);
  const [addError, setAddError] = useState('');
  const controllerRef = useRef(null);

  /* 打开时加载；policyId 变化时重载 */
  useEffect(() => {
    if (!open || !policyId) return;
    setData(null);
    setError('');
    setLoading(true);
    setStage('prepare');
    setAddDone(false);
    setAddError('');
    const ctrl = new AbortController();
    controllerRef.current = ctrl;
    fetchPathExperiences(policyId, profile || {}, ctrl.signal)
      .then((res) => {
        if (ctrl.signal.aborted) return;
        setData(res);
        setLoading(false);
      })
      .catch((err) => {
        if (ctrl.signal.aborted) return;
        setLoading(false);
        setError(err?.message || '暂时无法加载相似经历');
      });
    return () => ctrl.abort();
  }, [open, policyId]); // eslint-disable-line react-hooks/exhaustive-deps

  /* Esc 关闭 */
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => { if (e.key === 'Escape') onClose?.(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const matchedDims = data?.matchedDimensions || [];
  const goalDim = matchedDims.find((d) => d.key === 'goal');
  const list = (data?.experiences || []).filter((e) => e.stage === stage);
  const zhihuResults = data?.zhihu?.available ? data.zhihu.results || [] : [];

  const handleAdd = async () => {
    if (!policyId || adding || addDone) return;
    setAdding(true);
    setAddError('');
    try {
      /* 后端 /api/plan/items 契约：title 必填、source 必须是对象 */
      await addPlanItem({
        title: `按「${policyName}」经验路线推进准备`,
        source: { manual: false, label: '经验路线' }
      });
      setAddDone(true);
      onAdded?.(policyId);
    } catch {
      setAddError('加入失败，请稍后重试');
    } finally {
      setAdding(false);
    }
  };

  return (
    <>
      <div className="drawer-backdrop" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-label="真实路径验证" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-head">
          <button className="drawer-close" onClick={onClose} aria-label="关闭"><Icon name="x" size={16} /></button>
          <span className="drawer-kicker">真实路径验证</span>
          <h3 className="drawer-title">{policyName ? `${policyName} · ` : ''}相似经历</h3>
          <p className="drawer-sub">只展示与你当前路径有关的原帖经验</p>
        </div>

        <div className="drawer-tags">
          {goalDim && (
            <span className="tag-pill ok"><Icon name="check" size={12} /> 相同目标：{goalDim.label}</span>
          )}
          {unknownChecks.length > 0 && (
            <span className="tag-pill wait"><Icon name="alert" size={12} /> 仍需核对：{unknownChecks[0]}</span>
          )}
        </div>

        <div className="drawer-body">
          <div className="stage-tabs">
            {STAGES.map((s) => (
              <button key={s.id} className={`stage-tab ${stage === s.id ? 'active' : ''}`} onClick={() => setStage(s.id)}>
                {s.label}
              </button>
            ))}
          </div>

          {data?.sampleNote && <div className="exp-note">{data.sampleNote}</div>}

          {loading && <div className="exp-empty">正在筛选与你相似的经历…</div>}
          {error && !loading && <div className="exp-empty">暂时无法加载，请稍后再试。</div>}

          {!loading && !error && list.length === 0 && (
            <div className="exp-empty">
              暂无「{STAGES.find((s) => s.id === stage)?.label}」阶段的相似经历。
              <br />你可以切换其他阶段，或先核对待核条件后再看。
            </div>
          )}

          {!loading && !error && list.map((exp) => (
            <article className="exp-card" key={exp.id}>
              <h4>{exp.title}</h4>

              {/* 第3层：为何相关 */}
              {exp.hitDimensions?.length > 0 && (
                <div className="exp-hit">
                  <Icon name="target" size={13} />
                  <span>与你相关：{exp.hitDimensions.map((d) => d.label).join(' · ')}</span>
                </div>
              )}

              {/* 第2层：困境 / 行动 / 结果 */}
              <div className="exp-row">
                <span className="lbl">当时情况</span>
                <p className="val">{exp.situation}</p>
              </div>
              <div className="exp-row">
                <span className="lbl">TA 当时怎么做</span>
                <ul className="val exp-actions">
                  {(exp.actions || []).map((a, i) => <li key={i}>{a}</li>)}
                </ul>
              </div>
              <div className="exp-row">
                <span className="lbl">后续记录</span>
                <p className={`val ${exp.isSample ? 'muted' : ''}`}>{exp.outcome}</p>
              </div>

              {/* 第4层：与你的不同点 */}
              {exp.differences?.length > 0 && (
                <div className="exp-diff">
                  <strong>与你的不同点</strong>
                  <ul>{exp.differences.map((d, i) => <li key={i}>{d}</li>)}</ul>
                </div>
              )}

              {/* 第1层 + 第5层：作者背景 / 时间 / 原帖 / 官方核对 */}
              <div className="exp-meta">
                <div className="exp-meta-line">
                  <Icon name="book" size={13} />
                  <span>{exp.author?.background}{exp.author?.postedAt ? ` · ${exp.author.postedAt}` : ''}{exp.author?.platform ? ` · ${exp.author.platform}` : ''}</span>
                </div>
                {exp.sourceUrl ? (
                  <a className="exp-src-link" href={exp.sourceUrl} target="_blank" rel="noopener noreferrer">原帖 ↗</a>
                ) : (
                  <span className="exp-src-pending">原帖待接入</span>
                )}
                {exp.official?.sourceUrl && (
                  <a className="exp-src-link official" href={exp.official.sourceUrl} target="_blank" rel="noopener noreferrer">
                    <Icon name="external" size={12} /> {exp.official.label || '官方核对'}
                  </a>
                )}
              </div>
            </article>
          ))}

          {/* 知乎原帖链接补充 */}
          {zhihuResults.length > 0 && (
            <div className="exp-zhihu">
              <div className="exp-zhihu-title">原帖依据 · 来自知乎</div>
              {zhihuResults.slice(0, 4).map((r, i) => (
                <a key={i} className="exp-zhihu-item" href={r.url} target="_blank" rel="noopener noreferrer">
                  <span className="exp-zhihu-t">{r.title}</span>
                  {r.author && <span className="exp-zhihu-a">{r.author}</span>}
                </a>
              ))}
            </div>
          )}
        </div>

        <div className="drawer-foot">
          {addError && <p className="drawer-add-error" role="alert">{addError}</p>}
          <button className="btn primary drawer-add-btn" onClick={handleAdd} disabled={adding || addDone}>
            {addDone ? '已加入我的计划' : (adding ? '加入中…' : '把这条路线加入我的计划')}
            {!addDone && !adding && <Icon name="plus" size={15} />}
          </button>
        </div>
      </aside>
    </>
  );
}
