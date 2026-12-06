import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, BookOpen, Bot, Check, ChevronDown, ChevronRight, CircleHelp, EyeOff, GripHorizontal, MoreVertical, Plus, RotateCcw, Sparkles } from 'lucide-react';
import { initial, GOALS, GOAL_NAME, labels, statusText, statusIcon, stepTitle, stepSub, buildSteps, validate, stepDone, fieldNames, intentToGoals, PERMIT_STATE_OPTIONS, permitNeedsPlan } from './lib/constants.js';
import { nationalitiesRest, pinnedNationalities, nationalityExtras, nationalityOptionText, nationalityLabel } from '../shared/nationalities.js';
import { addMatchedTodosToPlan, aiStatus, chatStream, getGoals, getMemory, saveMemory, computePlan, recomputeTodos, deleteMemory, parseDescription } from './lib/api.js';
import { AnchoredPanel } from './components/ExperienceLinks.jsx';
import { TourBar, TourDirectory } from './components/UsageTour.jsx';
import { getSessionId, hasSessionId, clearSessionId } from './lib/session.js';
import { isTourPath, tourPath, tourStorageKey, TOUR_ROOT, TOUR_PROFILE, TOUR_DESCRIPTION, TOUR_ANSWERS } from './lib/tour.js';
import { isYes, isNo } from '../shared/answers.js';
import { isPolicyInPlan, policyPlanPath } from '../shared/policyPlan.js';
import { useSavedPolicyPlan } from './lib/useSavedPolicyPlan.js';
import assistantStill from './assets/kanshan-still.png';
import assistantIdleGif from './assets/kanshan-idle.gif';
import assistantWaveGif from './assets/kanshan-wave.gif';
import './components/guide-topics.css';

/* 政策详情是典型非首屏模块：拆成独立 chunk */
const PolicyDetail = lazy(() => import('./PolicyDetail.jsx'));
const GuidesPage = lazy(() => import('./Guides.jsx'));
const PlanPage = lazy(() => import('./Plan.jsx'));

let detailPrefetched = false;
function prefetchDetail() {
  if (detailPrefetched) return;
  detailPrefetched = true;
  import('./PolicyDetail.jsx').catch(() => { detailPrefetched = false; });
}

const PROFILE_KEY = 'gct.profile.v2';
const QUIZ_KEY = 'gct.quiz.v2'; /* { level, confirmed, matchedKey }：螺旋进度持久化 */

/* 页面微交互：新插入的懒加载内容和弹窗内容也会自动登记。
   revealGroups 中每一组按 DOM 顺序错开 80ms；观察到 15% 可见后即解绑，保证只播放一次。 */
const REVEAL_GROUPS = [
  '.home-hero > :is(.hero-eyebrow,h1,.home-actions,.hero-scroll-hint)',
  '.goal-card',
  '.map-item',
  '.quiz-section',
  '.summary-card,.l3-results .policy-card',
  '.match-hero,.detail-grid .detail-section',
  '.path-card,.service-profile',
  '.wb-card,.guide-card',
  '.guide-directory-header,.guide-topic-filters',
  '.guide-topic-card,.guide-travel-callout',
  '.guide-topic-hero,.guide-topic-detail-box',
  '.tour-card'
];

const INTERACTIVE_SELECTOR = [
  'button',
  '[role="button"]',
  '.policy-card,.path-card,.match-hero,.detail-section,.summary-card,.profile-fold,.map-item',
  '.exp-item,.exp-zhihu-item,.source-link-card,.hero-bubble,.wb-card,.guide-card',
  '.guide-topic-card,.guide-travel-callout,.tour-card'
].join(',');

function usePageMicroInteractions() {
  useEffect(() => {
    const root = document.getElementById('root');
    if (!root) return undefined;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const observer = !reduced && 'IntersectionObserver' in window
      ? new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          entry.target.classList.add('is-revealed');
          observer.unobserve(entry.target);
        });
      }, { threshold: 0.15 })
      : null;

    const prepare = () => {
      root.querySelectorAll(INTERACTIVE_SELECTOR).forEach((element) => {
        element.classList.add('interactive-hover');
      });

      REVEAL_GROUPS.forEach((selector) => {
        root.querySelectorAll(selector).forEach((element, index) => {
          if (element.dataset.revealPrepared) return;
          element.dataset.revealPrepared = 'true';
          element.style.setProperty('--reveal-delay', `${index * 80}ms`);
          element.classList.add('scroll-reveal');
          if (observer) observer.observe(element);
          else element.classList.add('is-revealed');
        });
      });
    };

    prepare();
    const mutations = new MutationObserver(prepare);
    mutations.observe(root, { childList: true, subtree: true });
    return () => { mutations.disconnect(); observer?.disconnect(); };
  }, []);
}

/* —— 页面切换触摸手势 ——
   位移 ≥ 屏高 12%（≥70px）、横向 ≤ 屏宽 16%、按下到松手 ≤ 800ms；
   触发后短暂冷却，滚轮按“一次手势会话”只触发一次，避免惯性连跳 */
const SWIPE_MOUNT_GUARD = 220, SWIPE_COOLDOWN = 320, SWIPE_MAX_MS = 800, SWIPE_WHEEL = 120, SWIPE_WHEEL_TRACKPAD = 600;
const SWIPE_NAV_LOCK = 320, WHEEL_SESSION_GAP = 120;
/* 导航锁：触摸切页后 320ms 内不再响应，避免连触 */
let navLockUntil = 0;
const lockNav = (ms = SWIPE_NAV_LOCK) => { navLockUntil = performance.now() + ms; };
/* 滚轮会话：同一次触控板惯性算一个会话，只允许切一页；静默 120ms 后才开始下一次 */
let wheelSessionAt = 0, wheelSessionUsed = false;
/* 这些区域自己可滚动或属于弹层：手势只滚它们，不参与切页 */
const GESTURE_SKIP = '.date-pop,.level-modal,.home-chat,.fab-menu-pop,.wb-side-panel';
/* 滚轮切页：鼠标滚轮累计 ≥120 触发；触控板累计 ≥600 触发。
   同一次惯性会话只切一页，静默 120ms 后自动开始下一次，不需要额外唤醒 */
function bindWheelGestures(el, { up, down }) {
  let acc = 0, lastDir = 0, timer = 0, mounted = performance.now();
  const onWheel = e => {
    const dy = e.deltaY; if (!dy) return;
    if (e.target?.closest?.(GESTURE_SKIP)) return;
    const now = performance.now();
    if (now - wheelSessionAt > WHEEL_SESSION_GAP) wheelSessionUsed = false;
    wheelSessionAt = now;
    if (now - mounted < SWIPE_MOUNT_GUARD) return;
    clearTimeout(timer); timer = setTimeout(() => { acc = 0; lastDir = 0; }, WHEEL_SESSION_GAP + 80);
    if (wheelSessionUsed) return;
    const abs = Math.abs(dy), mouse = e.deltaMode !== 0 || abs >= 100;
    const dir = dy > 0 ? 1 : -1, act = dir > 0 ? up : down;
    if (!act || !act.guard(e)) { acc = 0; lastDir = dir; return; }
    if (dir !== lastDir) { acc = 0; lastDir = dir; }
    acc += abs;
    if (acc >= (mouse ? SWIPE_WHEEL : SWIPE_WHEEL_TRACKPAD)) {
      acc = 0; wheelSessionUsed = true; act.go();
    }
  };
  el.addEventListener('wheel', onWheel, { passive: true });
  return () => { el.removeEventListener('wheel', onWheel); clearTimeout(timer); };
}
function bindSwipeGestures(el, actions) {
  let y0 = 0, x0 = 0, t0 = 0, tgt = null, mounted = performance.now(), coolUntil = 0;
  const TH = () => Math.max(70, window.innerHeight * 0.12);
  const XL = () => window.innerWidth * 0.16;
  const clearHint = () => actions.setHint(null);
  const onTS = e => {
    const now = performance.now();
    if (now - mounted < SWIPE_MOUNT_GUARD || now < coolUntil || now < navLockUntil) return;
    if (e.target?.closest?.(GESTURE_SKIP)) return; /* 弹层 / 可滚动卡片不参与切页 */
    tgt = e.target;
    y0 = e.touches[0]?.clientY || 0; x0 = e.touches[0]?.clientX || 0; t0 = now;
  };
  const onTM = e => {
    if (!t0) return;
    const dy = y0 - (e.touches[0]?.clientY || 0), dx = Math.abs(x0 - (e.touches[0]?.clientX || 0));
    const act = dy > 0 ? actions.up : actions.down;
    if (!act || !act.guard(tgt)) return clearHint();
    if (Math.abs(dy) > TH() * 0.6 && dx <= XL()) actions.setHint(act.hint); else clearHint();
  };
  const onTE = e => {
    if (!t0) return;
    const y = e.changedTouches[0]?.clientY || 0, x = e.changedTouches[0]?.clientX || 0;
    const dy = y0 - y, dx = Math.abs(x0 - x), dt = performance.now() - t0;
    t0 = 0; clearHint();
    if (dt > SWIPE_MAX_MS || dx > XL()) return;
    const act = dy > 0 ? actions.up : actions.down;
    if (act && act.guard(tgt) && Math.abs(dy) >= TH()) { coolUntil = performance.now() + SWIPE_COOLDOWN; act.go(); }
  };
  el.addEventListener('touchstart', onTS, { passive: true });
  el.addEventListener('touchmove', onTM, { passive: true });
  el.addEventListener('touchend', onTE, { passive: true });
  return () => { el.removeEventListener('touchstart', onTS); el.removeEventListener('touchmove', onTM); el.removeEventListener('touchend', onTE); };
}

/* 「帮我整理」带入项的可读文案 */
function broughtItems(keys, p) {
  const name = fieldNames;
  const val = k => k === 'age' ? (p.age !== '' ? `${p.age} 岁` : '')
    : k === 'experienceYears' ? (p.experienceYears !== '' ? `${p.experienceYears} 年` : '')
    : k === 'graduationDate' ? (p.graduationDate || '')
    : k === 'education' ? (labels.education[p.education] || '')
    : k === 'income' ? (labels.income[p.income] || '')
    : k === 'location' ? (labels.location[p.location] || '')
    : k === 'residency' ? (labels.residency[p.residency] || '')
    : k === 'hkStatus' ? (labels.hkStatus[p.hkStatus] || '')
    : k === 'nationality' ? ''
    : k === 'permitHeld' ? ({ yes: '已办好', no: '未办理', na: '不适用' }[p[k]] || '')
    : k === 'permitEndorsement' ? (labels.yesNo[p[k]] || '')
    : (labels.yesNo[p[k]] || '');
  return keys.map(k => [name[k] || k, val(k)]).filter(([, v]) => v);
}

/* 第三关资料摘要字段：value 为空则不显示；step 指回第二关分段（goals 表示第一关） */
function summaryFieldsV2(p){
  const yn=v=>labels.yesNo[v]||'';
  const fields=[];
  const add=(key,value,step)=>{ if(value) fields.push({key,value,step}); };
  add('goals',p.goals.length?p.goals.map(id=>GOAL_NAME[id]).join('、'):'','goals');
  add('age',p.age!==''?`${p.age} 岁`:'','basics');
  add('location',labels.location[p.location],'basics');
  add('residency',labels.residency[p.residency],'basics');
  add('nationality',nationalityLabel(p.nationality),'basics');
  add('hkStatus',labels.hkStatus[p.hkStatus],'basics');
  add('education',labels.education[p.education],'basics');
  add('admissionOffer',yn(p.admissionOffer),'study');
  add('eligibleCourse',yn(p.eligibleCourse),'study');
  add('sponsor',yn(p.sponsor),'study');
  add('financialProof',yn(p.financialProof),'study');
  add('nonLocalStudent',yn(p.nonLocalStudent),'graduate');
  add('hkAccredited',yn(p.hkAccredited),'graduate');
  add('courseYear',yn(p.courseYear),'graduate');
  add('graduationDate',p.graduationDate,'graduate');
  add('jobOffer',yn(p.jobOffer),'work');
  add('jobRelevant',yn(p.jobRelevant),'work');
  add('jobDegreeLevel',yn(p.jobDegreeLevel),'work');
  add('marketSalary',yn(p.marketSalary),'work');
  add('localTalentGap',yn(p.localTalentGap),'work');
  add('experienceYears',p.experienceYears!==''?`${p.experienceYears} 年`:'','work');
  add('exploreTalent',isYes(p.exploreTalent)?'要':isNo(p.exploreTalent)?'先不用':'','work');
  add('eligibleUniversity',yn(p.eligibleUniversity),'talent');
  add('recentBachelor',yn(p.recentBachelor),'talent');
  add('hkBachelor',yn(p.hkBachelor),'talent');
  add('income',labels.income[p.income],'talent');
  add('permitHeld',{yes:'已有',no:'需要了解',na:'不适用'}[p.permitHeld],'permit');
  add('permitEndorsement',yn(p.permitEndorsement),'permit');
  return fields;
}

/* 轻量路由（/summary、/results 为兼容旧链接：都回到第三关，不再保留独立匹配结果页） */
function parseRoute() {
  const tour = isTourPath();
  const pathname = window.location.pathname;
  const path = tour ? pathname.slice(TOUR_ROOT.length) || '/' : pathname;
  if (tour && path === '/') return { name: 'tour' };
  if (tour && path === '/detail') return { name: 'detail' };
  if (tour && path === '/mail') return { name: 'plan', chapter: 'mail' };
  const match = path.match(/^\/policy-detail\/([^/]+)$/);
  if (match) {
    try { return { name: 'detail', id: decodeURIComponent(match[1]) }; }
    catch { return { name: 'notfound' }; }
  }
  if (path === '/quiz' || path === '/summary' || path === '/results' || path === '/service') return { name: 'quiz', jump: path === '/quiz' ? 0 : 3 };
  if (path === '/guides') {
    const query = new URLSearchParams(window.location.search);
    return { name: 'guides', category: query.get('category'), topicId: query.get('topic') };
  }
  if (path === '/plan') {
    const query = new URLSearchParams(window.location.search);
    return { name: 'plan', policyId: query.get('policy'), taskKey: query.get('task'), guideId: query.get('guide') };
  }
  return { name: path === '/' ? (tour ? 'tour' : 'home') : 'notfound' };
}

function restoreProfile() {
  const fallback = isTourPath() ? { ...initial, ...TOUR_PROFILE } : initial;
  try {
    const raw = sessionStorage.getItem(tourStorageKey(PROFILE_KEY));
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return fallback;
    return { ...initial, ...parsed, goals: Array.isArray(parsed.goals) ? parsed.goals : [] };
  } catch { return fallback; }
}
function restoreQuiz() {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(tourStorageKey(QUIZ_KEY)));
    if (parsed && typeof parsed === 'object') return { level: [1,2,3].includes(parsed.level)?parsed.level:1, confirmed: Boolean(parsed.confirmed), matchedKey: typeof parsed.matchedKey==='string'?parsed.matchedKey:'' };
  } catch { /* 忽略损坏数据 */ }
  return { level: 1, confirmed: false, matchedKey: '' };
}

/* ---------- 表单控件（沿用现有交互，支持「不确定」；df=定位修改用的字段标识） ---------- */

function Choice({label,value,options,onChange,compact=false,highlight=false,df}) { return <div className={`field ${highlight?'field-brought':''}`} data-field={df||undefined}><div className="field-label">{label}{highlight&&<span className="brought-tag">✓ 已带入</span>}</div><div className={`choice-grid ${compact?'compact':''}`} role="group" aria-label={label}>{options.map(([v,t])=><button key={v} type="button" className={`choice ${value===v?'selected':''}`} aria-pressed={value===v} onClick={()=>onChange(v)}><span>{t}</span>{value===v&&<Check size={17} strokeWidth={2.5}/>}</button>)}</div></div>; }
function Select({label,value,options,onChange,highlight=false,df}) { return <label className={`field ${highlight?'field-brought':''}`} data-field={df||undefined}><span className="field-label">{label}{highlight&&<span className="brought-tag">✓ 已带入</span>}</span><span className="select-wrap"><select value={value} onChange={e=>onChange(e.target.value)}><option value="">请选择</option>{options.map(([v,t])=><option value={v} key={v}>{t}</option>)}</select><ChevronDown size={18}/></span></label>; }
function NationalitySelect({label,value,onChange,highlight=false,df}) {
  const option=n=>{const t=nationalityOptionText(n);return <option value={n.code} key={n.code}>{t}</option>;};
  return <label className={`field ${highlight?'field-brought':''}`} data-field={df||undefined}><span className="field-label">{label}{highlight&&<span className="brought-tag">✓ 已带入</span>}</span><span className="select-wrap"><select value={value} onChange={e=>onChange(e.target.value)}><option value="">请选择</option>{pinnedNationalities.map(option)}<optgroup label="国家 / 地区（ISO 3166-1）">{nationalitiesRest.map(option)}</optgroup><optgroup label="特殊情况">{nationalityExtras.map(option)}</optgroup></select><ChevronDown size={18}/></span></label>;
}
function DatePicker({label,value,onChange,help,placeholder='例如 2026-09-15',highlight=false,df}) {
  const [open,setOpen]=useState(false);
  const [up,setUp]=useState(false); /* 下方视口放不下时向上弹，保证日历完整在视口内 */
  const wrapRef=useRef(null);
  const valid=/^\d{4}-\d{2}-\d{2}$/.test(value||'');
  const selected=valid?value:'';
  const [view,setView]=useState(()=>{const now=new Date();const base=selected?selected.split('-').map(Number):[now.getFullYear(),now.getMonth()];return {y:base[0],m:base[1]};});
  useEffect(()=>{if(open&&selected){const [y,m]=selected.split('-').map(Number);setView({y,m});}},[open]);
  useEffect(()=>{if(!open)return;const onDoc=e=>{if(wrapRef.current&&!wrapRef.current.contains(e.target))setOpen(false);};const onKey=e=>{if(e.key==='Escape')setOpen(false);};document.addEventListener('mousedown',onDoc);document.addEventListener('keydown',onKey);return()=>{document.removeEventListener('mousedown',onDoc);document.removeEventListener('keydown',onKey);};},[open]);
  const pad=n=>String(n).padStart(2,'0');
  const todayIso=(()=>{const d=new Date();return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;})();
  const moveMonth=delta=>setView(v=>{const d=new Date(v.y,v.m+delta,1);return {y:d.getFullYear(),m:d.getMonth()};});
  const firstWeekday=(new Date(view.y,view.m,1).getDay()+6)%7;
  const daysInMonth=new Date(view.y,view.m+1,0).getDate();
  const cells=[...Array(firstWeekday).fill(null),...Array.from({length:daysInMonth},(_,i)=>i+1)];
  const pick=d=>{onChange(`${view.y}-${pad(view.m+1)}-${pad(d)}`);setOpen(false);};
  return <div className={`field date-field ${highlight?'field-brought':''}`} ref={wrapRef} data-field={df||undefined}>
    <span className="field-label">{label}{highlight&&<span className="brought-tag">✓ 已带入</span>}</span>
    <span className="input-wrap"><input type="text" readOnly aria-label={label} aria-expanded={open} value={value||''} placeholder={placeholder} onClick={()=>{const r=wrapRef.current&&wrapRef.current.getBoundingClientRect();setUp(!!r&&window.innerHeight-r.bottom<370);setOpen(o=>!o);}}/><ChevronDown size={18}/></span>
    {open&&<div className={`date-pop ${up?'up':''}`} role="dialog" aria-label="选择毕业日期">
      <div className="date-head">
        <button type="button" aria-label="上一年" onClick={()=>setView(v=>({...v,y:v.y-1}))}>«</button>
        <button type="button" aria-label="上一月" onClick={()=>moveMonth(-1)}>‹</button>
        <span className="date-title">{view.y} 年 {view.m+1} 月</span>
        <button type="button" aria-label="下一月" onClick={()=>moveMonth(1)}>›</button>
        <button type="button" aria-label="下一年" onClick={()=>setView(v=>({...v,y:v.y+1}))}>»</button>
      </div>
      <div className="date-grid" role="grid">{['一','二','三','四','五','六','日'].map(w=><span className="date-week" key={w}>{w}</span>)}{cells.map((d,i)=>d?<button type="button" key={i} className={`date-cell ${selected===`${view.y}-${pad(view.m+1)}-${pad(d)}`?'selected':''} ${todayIso===`${view.y}-${pad(view.m+1)}-${pad(d)}`?'today':''}`} onClick={()=>pick(d)}>{d}</button>:<span key={i}/>)}</div>
      <div className="date-foot"><span>{selected?'已选：'+selected:'未毕业可以留空'}</span><button type="button" className="date-clear" onClick={()=>{onChange('');setOpen(false);}}>清除</button></div>
    </div>}
    {help&&<p className="field-help">{help}</p>}
  </div>;
}
function Input({label,value,onChange,type='text',placeholder='',min,max,suffix,inputMode,highlight=false,df}) { return <label className={`field ${highlight?'field-brought':''}`} data-field={df||undefined}><span className="field-label">{label}{highlight&&<span className="brought-tag">✓ 已带入</span>}</span><span className="input-wrap"><input type={type} inputMode={inputMode} value={value} min={min} max={max} placeholder={placeholder} onChange={e=>onChange(e.target.value)}/>{suffix&&<span>{suffix}</span>}</span></label>; }
function YesNo({label,value,onChange,help,highlight=false,options,df}) { return <div data-field={df||undefined}><Choice label={label} value={value} onChange={onChange} options={options||Object.entries(labels.yesNo)} compact highlight={highlight}/>{help&&<p className="field-help">{help}</p>}</div>; }
function Header({onHome,showBack=false,onBack,onMatch,onGuides,onPlan,onOpenAssistant,assistantOpen,assistantEntryRef,current='home',tour=false}) {
  return <header className={'site-header' + (onGuides ? ' header-has-guides' : '')}><div className="header-inner">
    <button className="brand" onClick={onHome} aria-label={tour?'港策通导览目录':'港策通首页'}><span className="brand-mark"><span/></span><span>港策通</span></button>
    <div className="header-right">
      <div className="header-tools">
        {showBack&&<button className="header-back" onClick={onBack}><ArrowLeft size={17}/> 返回</button>}
        {onOpenAssistant&&<button ref={assistantEntryRef} type="button" className="header-link header-assistant-link"
          aria-haspopup="dialog" aria-expanded={assistantOpen} onClick={onOpenAssistant}>AI 助手</button>}
      </div>
      <nav className="header-nav" aria-label="站内导航">
        <button className={`header-link ${current==='home'?'current':''}`} aria-current={current==='home'?'page':undefined} onClick={onHome}>{tour?'导览目录':'首页'}</button>
        <button className={`header-link ${current==='match'?'current':''}`} aria-current={current==='match'?'page':undefined} onClick={onMatch}>政策匹配</button>
        {onGuides && <button className={'header-link header-guide-link' + (current==='guides' ? ' current' : '')}
          aria-current={current==='guides'?'page':undefined} onClick={onGuides}>办事指南</button>}
        <button className={`header-link ${current==='plan'?'current':''}`} aria-current={current==='plan'?'page':undefined} onClick={onPlan}>我的计划</button>
      </nav>
    </div>
  </div></header>;
}

/* ---------- 目标多选 + 目标-条件映射（第一关内容） ---------- */

function GoalPicker({selected, onToggle, goalMap, mapError, onRetryMap}) {
  return <div className="goals-step">
    <div className="goal-grid" role="group" aria-label="目标多选">
      {GOALS.map(g => <button key={g.id} type="button" className={`goal-card ${selected.includes(g.id)?'selected':''}`} aria-pressed={selected.includes(g.id)} onClick={()=>onToggle(g.id)}>
        <span className="goal-check" aria-hidden="true">{selected.includes(g.id)&&<Check size={14} strokeWidth={3}/>}</span>
        <span className="goal-name">{g.name}</span>
        <span className="goal-desc">{g.desc}</span>
        {g.related.length>0&&selected.includes(g.id)&&g.related.some(r=>selected.includes(r))&&<span className="goal-related">与{GOALS.filter(x=>g.related.includes(x.id)&&selected.includes(x.id)).map(x=>x.name).join('、')}相关</span>}
      </button>)}
    </div>

    {selected.length>0&&<div className="mapping-panel">
      <p className="mapping-title">你选的目标需要什么（先看清楚，再填问卷）</p>
      {mapError&&<div className="map-error" role="alert">办理要求暂时无法加载。<button type="button" onClick={onRetryMap}>重试</button></div>}
      {selected.map(id=>{
        const m=goalMap?.[id];
        const goal=GOALS.find(g=>g.id===id);
        return <details key={id} className="map-item">
          <summary><span className="map-goal">{goal?.name||id}</span><ChevronDown size={17} aria-hidden="true"/></summary>
          {m?<div className="map-body">
            <div className="map-col"><strong>前置条件</strong><ul>{m.pre.map((t,i)=><li key={i}>{t}</li>)}</ul></div>
            <div className="map-col"><strong>所需材料</strong><div className="map-chips">{m.materials.map((t,i)=><span key={i}>{t}</span>)}</div></div>
            <div className="map-col"><strong>办理顺序</strong><ol>{m.order.map((t,i)=><li key={i}>{t}</li>)}</ol></div>
            <div className="map-src">官方来源：{m.sources.map(s=><a key={s.url} href={s.url} target="_blank" rel="noopener noreferrer">{s.name}</a>)}<span>核对日期 {m.verifiedOn}</span></div>
          </div>:!mapError&&<p className="map-body map-loading">正在加载办理要求…</p>}
        </details>;
      })}
    </div>}
  </div>;
}

/* ---------- 螺旋三步通关：可交互矢量路线（01 选择目标 → 02 填写个人情况 → 03 核对匹配结果） ---------- */

const SPIRAL_PATH = 'M 70 305 C 190 350 420 350 540 292 C 645 240 630 130 470 122 C 350 116 292 160 300 208 C 308 254 380 268 440 244 C 505 219 545 160 555 105';
const SPIRAL_NODES = [
  { n: 1, label: '选择目标', x: 70, y: 305 },
  { n: 2, label: '填写个人情况', x: 318, y: 216 },
  { n: 3, label: '核对匹配结果', x: 555, y: 105 }
];
const LEVEL_NAMES = { 1: '选择目标', 2: '填写个人情况', 3: '核对匹配结果' };

function SpiralMap({ progress, unlocked, current, lockedMsg, onSelect, reduceMotion }) {
  /* 计算路径总长与各节点处的路径长度，用于进度描边与光点动画 */
  const pathRef = useRef(null);
  const [metrics, setMetrics] = useState(null);
  useEffect(() => {
    const path = pathRef.current;
    if (!path || typeof path.getTotalLength !== 'function') return;
    const total = path.getTotalLength();
    const nodeLens = SPIRAL_NODES.map(node => {
      let best = 0, bestD = Infinity;
      const SAMPLES = 240;
      for (let i = 0; i <= SAMPLES; i++) {
        const len = total * i / SAMPLES;
        const pt = path.getPointAtLength(len);
        const d = Math.hypot(pt.x - node.x, pt.y - node.y);
        if (d < bestD) { bestD = d; best = len; }
      }
      return best;
    });
    setMetrics({ total, nodeLens });
  }, []);
  const allDone = progress === SPIRAL_NODES.length;
  const doneLen = allDone ? metrics?.total : metrics && current > 1 ? metrics.nodeLens[current - 1] : 0;
  const dotFrom = metrics && current >= 1 ? metrics.nodeLens[Math.min(current, 3) - 1] : 0;
  const dotTo = metrics && current < 3 ? metrics.nodeLens[current] : metrics?.total || 0;
  const dotFromPct = metrics ? (dotFrom / metrics.total) * 100 : 0;
  const dotToPct = metrics ? (dotTo / metrics.total) * 100 : 100;
  const justCompleted = progress >= current && progress > 1; /* 完成当前关后光点移动 */

  return <div className={`spiral-map ${reduceMotion?'no-anim':''}`} aria-label={`三步通关，进度 ${progress} / 3`}>
    <div className="spiral-progress">进度 <strong>{progress} / 3</strong></div>
    <svg viewBox="0 0 680 380" className="spiral-svg" role="img" aria-hidden="true">
      <path ref={pathRef} className="spiral-path-base" d={SPIRAL_PATH} fill="none"/>
      {metrics&&doneLen>0&&<path className="spiral-path-done" d={SPIRAL_PATH} fill="none" style={{ strokeDasharray: `${doneLen} ${metrics.total+10}` }}/>}
      {metrics&&!allDone&&!reduceMotion&&justCompleted&&current<=3&&<circle className="spiral-dot" r="7" fill="#176555" style={{ offsetPath: `path('${SPIRAL_PATH}')`, '--dot-from': `${dotFromPct}%`, '--dot-to': `${dotToPct}%` }}/>}
      {SPIRAL_NODES.map((node,i)=>{
        /* 标签统一排在图标正上方：文字基线 cy-38、「当前关卡」基线 cy-62，节点间只差坐标。
           虚线按文字实测宽度（CJK 每字≈字号）偏移，固定留 14px 间距，避免与文字挤压。 */
        const labelHalf = node.label.length * 17 / 2;
        const isCurrent = !allDone && node.n === current;
        return <g key={node.n}
        className={`spiral-node ${isCurrent?'current':''} ${node.n<=progress?'done':''} ${node.n>unlocked?'locked':''}`}
        onClick={()=>onSelect(node.n)}
        role="button" tabIndex={0} aria-label={`第${node.n}关：${node.label}${node.n<=progress?'（已完成）':isCurrent?'（当前）':node.n>unlocked?'（未解锁）':''}`}
        onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();onSelect(node.n);}}}>
        <circle className="spiral-halo" cx={node.x} cy={node.y} r="26"/>
        <circle className="spiral-circle" cx={node.x} cy={node.y} r="19"/>
        {node.n<=progress
          ? <path className="spiral-check" d={`M ${node.x-8} ${node.y} l 5.5 6 l 11 -12`} fill="none"/>
          : <text className="spiral-num" x={node.x} y={node.y+6} textAnchor="middle">{String(node.n).padStart(2,'0')}</text>}
        <text className="spiral-label" x={node.x} y={node.y-38} textAnchor="middle">{node.label}</text>
        {isCurrent&&<text className="spiral-now" x={node.x} y={node.y-62} textAnchor="middle">当前关卡</text>}
        {i<2&&<line className="spiral-ellipsis" x1={node.x+labelHalf+14} y1={node.y-46} x2={node.x+labelHalf+48} y2={node.y-46}/>}
      </g>;})}
    </svg>
    {lockedMsg&&<p className="spiral-lock-msg" role="status">{lockedMsg}</p>}
  </div>;
}

/* 首页问题气泡：桌面四角漂浮、移动端横向滑动；文案保持简短，避免截断 */
const HOME_BUBBLES = [
  { id: 'talent', source: 'https://www.immd.gov.hk/hks/services/visas/TTPS.html', text: '高才通续签要什么条件？' },
  { id: 'study', source: 'https://www.immd.gov.hk/hks/services/visas/IANG.html', text: '毕业后怎么申请 IANG？' },
  { id: 'work', source: 'https://www.immd.gov.hk/hks/useful_information/admission-schemes-talents-professionals-entrepreneurs.html', text: '来港工作有哪些入境路线？' },
  { id: 'tax', source: 'https://www.ird.gov.hk/chs/tax/ind_tra.htm', text: '香港薪俸税税率是多少？' },
];

export default function App() {
  usePageMicroInteractions();
  const [route,setRoute]=useState(parseRoute);
  const view=route.name;
  const tour=isTourPath();
  const needsTourSetup=tour&&!['tour','notfound'].includes(view);
  const [tourReady,setTourReady]=useState(false);
  const [tourError,setTourError]=useState(false);
  const [tourPolicyId,setTourPolicyId]=useState('study');
  const [profile,setProfile]=useState(restoreProfile);
  const quiz0=restoreQuiz();
  const [level,setLevel]=useState(quiz0.level);
  const [openLevel,setOpenLevel]=useState(null); /* 弹窗中显示的关卡；null＝只显示路线图，任何一关内容都不预先出现 */
  const [confirmed,setConfirmed]=useState(quiz0.confirmed);
  const [matchedKey,setMatchedKey]=useState(quiz0.matchedKey);
  const [lockMsg,setLockMsg]=useState('');
  const [brought,setBrought]=useState(null);
  const [goalsData,setGoalsData]=useState(null);
  const [mapError,setMapError]=useState(false);
  const [fieldError,setFieldError]=useState('');
  const [chatOpen,setChatOpen]=useState(false);
  const [assistantHidden,setAssistantHidden]=useState(() => {
    try { return localStorage.getItem(BOT_HIDDEN_KEY) === '1'; } catch { return false; }
  });
  const [showHideUndo,setShowHideUndo]=useState(false);
  const [assistantContext,setAssistantContext]=useState(null);
  const headerAssistantRef = useRef(null);
  const floatingAssistantRef = useRef(null);
  useEffect(() => {
    if (!showHideUndo) return;
    const timer = setTimeout(() => setShowHideUndo(false), 7000);
    return () => clearTimeout(timer);
  }, [showHideUndo]);
  const changeAssistantVisibility = (hidden, focusRef) => {
    try {
      if (hidden) localStorage.setItem(BOT_HIDDEN_KEY, '1');
      else localStorage.removeItem(BOT_HIDDEN_KEY);
    } catch { /* 隐私模式下仍可在当前页面隐藏和恢复。 */ }
    setAssistantHidden(hidden);
    setShowHideUndo(hidden);
    if (hidden) setChatOpen(false);
    if (focusRef) requestAnimationFrame(() => focusRef.current?.focus({ preventScroll: true }));
  };
  const [bubble, setBubble] = useState(null);
  const [chatDraft, setChatDraft] = useState(null);
  const openQuizAssistant = (mode) => {
    setChatDraft({ mode });
    setChatOpen(true);
  };
  useEffect(() => { setBubble(null); }, [view]);
  const toggleBubble = (event, question) => {
    const anchor = event.currentTarget;
    setBubble(prev => prev?.anchor === anchor ? null : { question, anchor });
  };
  const [chatEpoch,setChatEpoch]=useState(0); /* 清除记录后重挂载对话，丢弃内存里的旧消息 */
  const [privacyOpen,setPrivacyOpen]=useState(false);
  const [clearing,setClearing]=useState(false);
  const [clearMsg,setClearMsg]=useState('');
  const [clearNotice,setClearNotice]=useState(false);
  useEffect(() => {
    if (!clearNotice) return;
    const timer = setTimeout(() => setClearNotice(false), 5000);
    return () => clearTimeout(timer);
  }, [clearNotice]);
  const [results,setResults]=useState([]);
  const savedMatchProfile = useRef('');
  const addingPolicy = useRef(false);
  const [addingPolicyId, setAddingPolicyId] = useState('');
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState('');
  const [reduceMotion,setReduceMotion]=useState(()=>window.matchMedia?.('(prefers-reduced-motion: reduce)').matches||false);
  const [locateField,setLocateField]=useState(null); /* {step, field}：从匹配结果页定位到问卷字段 */
  const matchRef = useRef(null);
  const parseRef = useRef(null);
  const levelBodyRef = useRef(null);
  const l2Steps=useMemo(()=>buildSteps(profile),[profile]);
  const profileKey=JSON.stringify(profile);

  /* 三关完成状态与解锁 */
  const l1Done = profile.goals.length > 0;
  const l2Done = l2Steps.length > 0 && l2Steps.every(s=>stepDone(s,profile)) && l2Steps.every(s=>!validate(s,profile));
  const l3Done = confirmed;
  const progress = l3Done?3:l2Done?2:l1Done?1:0;
  const unlocked = l3Done?3:l2Done?2:l1Done?1:1;
  const stale = Boolean(matchedKey) && matchedKey !== profileKey;

  useEffect(()=>{
    if(window.__gctBoot)window.__gctBoot.mounted=true;
    document.documentElement.setAttribute('data-ready','1');
    document.getElementById('gct-boot-bar')?.remove();
  },[]);
  useEffect(()=>{try{sessionStorage.setItem(tourStorageKey(PROFILE_KEY),profileKey);}catch{/* 隐私模式下忽略 */}},[profileKey]);
  useEffect(()=>{try{sessionStorage.setItem(tourStorageKey(QUIZ_KEY),JSON.stringify({level,confirmed,matchedKey}));}catch{/* 忽略 */}},[level,confirmed,matchedKey]);
  useEffect(()=>{window.scrollTo({top:0,behavior:reduceMotion?'auto':'smooth'});},[view,level]);
  useEffect(()=>{const onPop=()=>setRoute(parseRoute());window.addEventListener('popstate',onPop);return()=>window.removeEventListener('popstate',onPop);},[]);
  useEffect(()=>{
    if(!needsTourSetup||tourReady||tourError)return;
    const controller=new AbortController();
    const {signal}=controller;
    async function prepareTour() {
      try {
        const {memory}=await getMemory(signal);
        const saved=memory?.plan ? memory : (await saveMemory(TOUR_PROFILE,[],signal)).memory;
        if(signal.aborted)return;
        if(!saved?.plan?.policies?.length)throw new Error('Missing guide example');
        setTourPolicyId((saved.plan.policies.find(policy=>policy.status!=='ineligible')||saved.plan.policies[0]).id);
        setTourReady(true);
      } catch {
        if(!signal.aborted)setTourError(true);
      }
    }
    void prepareTour();
    return()=>controller.abort();
  },[needsTourSetup,tourReady,tourError]);
  /* 清除记录确认框：Escape 关闭（清除过程中不响应，避免状态被提前打断） */
  useEffect(()=>{
    if(!privacyOpen)return;
    const onKey=e=>{if(e.key==='Escape'&&!clearing)setPrivacyOpen(false);};
    document.addEventListener('keydown',onKey);
    return()=>document.removeEventListener('keydown',onKey);
  },[privacyOpen,clearing]);
  useEffect(()=>()=>{parseRef.current?.abort();},[]);
  /* 首页下滑手势：滚轮下滑或触摸上滑 → 与「来港规划」一致，直接进入 /quiz 三步匹配页。
     累计 deltaY 防误触；直接改用 ref 调 openQuiz，避免 effect 闭包捕获旧 unlocked */
  const homeRef=useRef(null),openQuizRef=useRef(null),quizBackRef=useRef(null),quizPlanRef=useRef(null);
  /* 手势导航统一走 bindSwipeGestures（见文件顶部注释）：
     首页：上滑 → 政策匹配；问卷页：顶部下滑 → 首页、底部上滑 → 我的计划；计划页不参与手势切页。
     滚轮保持累计触发（桌面无"松手"，阈值提到 180）；弹窗打开时不挂监听 */
  const [swipeHint,setSwipeHint]=useState(null);
  useEffect(()=>{
    if(tour||view!=='quiz'||openLevel)return;
    const atTop=()=>window.scrollY<=0;
    const atBottom=()=>window.innerHeight+window.scrollY>=document.documentElement.scrollHeight-2;
    const goBack=()=>quizBackRef.current?.();
    const goPlan=()=>quizPlanRef.current?.();
    const unTouch=bindSwipeGestures(window,{
      setHint:setSwipeHint,
      down:{guard:atTop,hint:'松手回到首页',go:goBack},
      up:{guard:atBottom,hint:'松手进入我的计划',go:goPlan}
    });
    const unWheel=bindWheelGestures(window,{
      down:{guard:atTop,go:goBack},
      up:{guard:atBottom,go:goPlan}
    });
    return()=>{unTouch();unWheel();};
  },[view,openLevel,tour]);
  useEffect(()=>{
    if(view!=='home')return;
    const go=()=>openQuizRef.current?.(1);
    /* 触摸绑在首页容器（避免其它浮层干扰），滚轮绑 window（光标在页头或空白处也能响应，与问卷页一致） */
    const home=homeRef.current;
    const unTouch=home?bindSwipeGestures(home,{setHint:setSwipeHint,up:{guard:()=>true,hint:'松手进入政策匹配',go}}):()=>{};
    const unWheel=bindWheelGestures(window,{up:{guard:()=>true,go}});
    return()=>{unTouch();unWheel();};
  },[view]);
  /* 计划页不参与手势切页：上滑只滚动内容，不会跳回政策匹配 */
  useEffect(()=>{if(goalsData===null&&!mapError){getGoals().then(d=>setGoalsData(d)).catch(()=>setMapError(true));}},[goalsData,mapError]);
  /* 修改目标/资料导致关卡回退时，把视图收敛到已解锁范围；弹窗若指向未解锁关卡则关闭 */
  useEffect(()=>{if(level>unlocked)setLevel(unlocked);setOpenLevel(o=>o&&o>unlocked?null:o);},[unlocked]);
  /* /summary 旧链接 → 直接进入第三关弹窗（若已解锁） */
  useEffect(()=>{if(route.jump===3&&unlocked>=3){setLevel(3);setOpenLevel(3);}},[route.jump,unlocked]);
  /* 弹窗打开时：锁定页面滚动 + Escape 关闭 */
  useEffect(()=>{
    if(view!=='quiz'||!openLevel||(tour&&!tourReady))return;
    const onKey=e=>{if(e.key==='Escape')setOpenLevel(null);};
    document.addEventListener('keydown',onKey);
    const prev=document.body.style.overflow;
    document.body.style.overflow='hidden';
    levelBodyRef.current?.focus({preventScroll:true});
    return()=>{document.removeEventListener('keydown',onKey);document.body.style.overflow=prev;};
  },[view,openLevel,tour,tourReady]);
  /* 从匹配结果页「补充资料」定位到问卷字段 */
  useEffect(()=>{
    if(!locateField||view!=='quiz')return;
    const t=setTimeout(()=>{
      const el=document.querySelector(`[data-field="${locateField.field}"]`);
      if(el){el.scrollIntoView({behavior:reduceMotion?'auto':'smooth',block:'center'});el.classList.add('locate-flash');setTimeout(()=>el.classList.remove('locate-flash'),1800);}
      setLocateField(null);
    },350);
    return()=>clearTimeout(t);
  },[locateField,view]);

  const navigate=(path)=>{
    lockNav();
    if(tour&&path!=='/quiz')setOpenLevel(null);
    window.history.pushState({},'',tour ? tourPath(path) : path);
    setRoute(parseRoute());window.scrollTo(0,0);
  };

  const update=(key,value)=>{setProfile(p=>({...p,[key]:value}));setFieldError('');};
  const toggleGoal=(id)=>{setProfile(p=>{
    const has=p.goals.includes(id);
    const goals=has?p.goals.filter(g=>g!==id):[...p.goals,id];
    /* 已答字段全部保留；派生结果在保存时由服务端重算清理 */
    return {...p,goals};
  });setFieldError('');};
  const goHome=()=>navigate('/');
  const openQuiz=(targetLevel=1)=>{setLockMsg('');setLevel(Math.max(1,Math.min(targetLevel,unlocked)));setOpenLevel(null);navigate('/quiz');}; /* 落地只显示路线图 */
  openQuizRef.current=openQuiz; /* 供首页下滑手势调用，避免闭包捕获旧值 */
  const openLevelModal=(n)=>{setFieldError('');setLockMsg('');setLevel(n);setOpenLevel(n);};
  const closeLevelModal=()=>setOpenLevel(null);
  /* 清除我的记录：先删服务端会话，成功后再清本机，避免留下「数据还在但访问不到」的残留 */
  const clearRecords=async()=>{
    setClearing(true);setClearMsg('');setClearNotice(false);
    let serverOk=true;
    if(hasSessionId()){try{await deleteMemory();}catch{serverOk=false;}}
    if(serverOk)clearSessionId(); /* 失败时保留会话标识，用户可稍后重试 */
    try{
      sessionStorage.removeItem(PROFILE_KEY);
      sessionStorage.removeItem(QUIZ_KEY);
      sessionStorage.removeItem(CHAT_KEY);
    }catch{/* 隐私模式下忽略 */}
    setProfile(initial);
    savedMatchProfile.current = '';
    setLevel(1);setConfirmed(false);setMatchedKey('');
    setResults([]);setOpenLevel(null);setLocateField(null);
    setChatDraft(null);setChatOpen(false);setChatEpoch(e=>e+1); /* 重挂载对话，丢掉内存中的旧消息 */
    setClearing(false);
    if(serverOk){setPrivacyOpen(false);setClearNotice(true);navigate('/');}
    else setClearMsg('浏览器中的记录已清除，网站保存的记录暂未删除。请重试。');
  };
  const prevLevel=()=>openLevelModal(Math.max(1,(openLevel||level)-1));
  const back=()=>{
    setFieldError('');
    if(view==='quiz'&&openLevel){closeLevelModal();return;}
    if(tour||view==='quiz'||(view==='guides'&&!route.topicId&&window.history.length===1)){goHome();return;}
    window.history.back();
  };
  quizBackRef.current=back; /* 供问卷页上滑手势调用 */
  quizPlanRef.current=()=>navigate('/plan'); /* 供问卷页下滑手势调用 */

  /* 关卡点击：已解锁 → 弹出该关弹窗（保留答案）；未解锁给出指引 */
  const selectLevel=(n)=>{
    if(n<=unlocked){openLevelModal(n);return}
    const need=unlocked<3?LEVEL_NAMES[unlocked]:'';
    setLockMsg(n===2&&unlocked===1?'先完成第 1 关：选择至少一个目标，才能填写个人情况。':unlocked===2?'先完成第 2 关：把个人情况填写完整，才能核对匹配结果。':`需要先完成「${need}」。`);
  };

  const finishLevel1=()=>{
    if(!l1Done){setFieldError('请先选择至少一个目标。');return}
    openLevelModal(2); /* 完成第一关 → 直接弹出第二关 */
  };
  const finishLevel2=()=>{
    for(const s of l2Steps){
      const v=validate(s,profile);
      if(v){setFieldError(v);const el=document.querySelector(`[data-step="${s}"]`);el?.scrollIntoView({behavior:reduceMotion?'auto':'smooth',block:'start'});return}
      if(!stepDone(s,profile)){setFieldError(`「${stepTitle[s]}」还有未回答的问题，完成后即可进入下一步。`);const el=document.querySelector(`[data-step="${s}"]`);el?.scrollIntoView({behavior:reduceMotion?'auto':'smooth',block:'start'});return}
    }
    openLevelModal(3);
  };

  /* 问卷追问「加入 / 暂不需要」：先本地记录，再 await 同步到服务端（同请求写入计划清单）。
     等 ✓ 出现时服务端已写完，用户立刻切到计划页也一定看得到；失败不打断填表，第 3 关保存资料时兜底 */
  const [permitSyncing, setPermitSyncing] = useState(false);
  const [permitSyncError, setPermitSyncError] = useState(false);
  const syncPermitChoice=useCallback(async(plan)=>{
    update('permitPlan',plan);
    setPermitSyncError(false);
    if(!getSessionId()){setPermitSyncError(true);return;}
    setPermitSyncing(true);
    try{
      await recomputeTodos({goals:profile.goals,residency:profile.residency,permitHeld:profile.permitHeld,permitEndorsement:profile.permitEndorsement,permitPlan:plan},true);
    }catch{ setPermitSyncError(true); }
    finally{ setPermitSyncing(false); }
  },[profile.goals,profile.residency,profile.permitHeld,profile.permitEndorsement]);

  /* 核对匹配结果：保存资料（服务端合并保留手编任务）→ 取政策核对结果 */
  const runMatch=useCallback(async()=>{
    if(loading)return;
    matchRef.current?.abort();
    const controller=new AbortController();
    matchRef.current=controller;
    setLoading(true);setError('');
    try{
      let plan=null;
      if(getSessionId()){
        try{
          const saved=await saveMemory(profile,[],controller.signal);
          savedMatchProfile.current=JSON.stringify(profile);
          plan=saved?.memory?.plan||null;
        }catch{/* 保存失败仍可查看结果 */}
      }
      if(controller.signal.aborted)return;
      if(!plan){ const data=await computePlan(profile,controller.signal); if(controller.signal.aborted)return; plan=data?.plan||null; }
      const policies=plan?.policies||[];
      setResults(policies);
      if(tour&&policies.length)setTourPolicyId((policies.find(policy=>policy.status!=='ineligible')||policies[0]).id);
      setMatchedKey(JSON.stringify(profile));
    }catch(e){
      if(controller.signal.aborted)return;
      setError(e?.name==='TimeoutError'?'匹配超时，请重试。':'暂时无法完成匹配，请检查网络后重试。');
      setResults([]);
    }finally{
      if(matchRef.current===controller){matchRef.current=null;setLoading(false);}
    }
  },[loading,profile,tour]);
  useEffect(()=>{if(view==='quiz'&&openLevel===3&&!results.length&&!loading&&!error)runMatch();},[view,openLevel]); /* 打开第三关弹窗自动核对 */

  const addQuizPolicy = async (policyId) => {
    if (addingPolicy.current) return false;
    addingPolicy.current = true;
    setAddingPolicyId(policyId);
    try {
      // A match can be displayed even if saving the profile failed.
      const profileKey = JSON.stringify(profile);
      if (savedMatchProfile.current !== profileKey) {
        await saveMemory(profile);
        savedMatchProfile.current = profileKey;
      }
      const { total } = await addMatchedTodosToPlan(policyId);
      if (!total) throw new Error('当前匹配结果没有可加入的待办。');
      setConfirmed(true);
      return true;
    } finally {
      addingPolicy.current = false;
      setAddingPolicyId('');
    }
  };

  /* 第三关没有独立「匹配结果」出口：从每条结果的详情入口进入合并详情页。 */
  const openPolicyDetail=(result)=>{
    if(!result)return;
    setConfirmed(true);
    navigate('/policy-detail/'+encodeURIComponent(result.id));
  };
  const editField=(step,key)=>{ /* 从第三关/匹配结果页定位修改：弹出对应关卡弹窗 */
    if(step==='goals'){openLevelModal(1);navigate('/quiz');return}
    setLocateField({step,key});openLevelModal(2);navigate('/quiz');
  };

  /* 「帮我整理」（bot 入口）：服务端 AI 提取 → 合并 → 弹出对应关卡让用户确认 */
  const runDescribe=async(text)=>{
    if(!text||!text.trim())return{ok:false,msg:'先写下你的情况，我才能帮你整理。'};
    parseRef.current?.abort();
    const controller=new AbortController();
    parseRef.current=controller;
    try{
      const data=tour ? {extracted:TOUR_PROFILE} : await parseDescription(text.trim(),controller.signal);
      if(controller.signal.aborted)return{ok:false,msg:'整理已取消。'};
      if(data.available===false)return{ok:false,msg:'暂时无法自动填写，请直接填写问卷。'};
      const extracted=data.extracted||{};
      const keys=Object.keys(extracted);
      const merged={...profile,...extracted};
      if(extracted.intent&&!merged.goals.length)merged.goals=intentToGoals(extracted.intent);
      setBrought(keys.length?{keys,items:broughtItems(keys,merged),ok:true}:null);
      setProfile(p=>({...p,...merged}));
      const newSteps=buildSteps(merged);
      const allDone=merged.goals.length>0&&newSteps.every(s=>stepDone(s,merged));
      const target=allDone?3:(merged.goals.length?2:1);
      openLevelModal(target);
      if(tour){setChatOpen(false);navigate('/quiz');}
      const items=broughtItems(keys,merged);
      const summary=items.length?`✓ 已根据你的描述带入 ${items.length} 项：${items.map(([n,v])=>`${n} · ${v}`).join('、')}。`:'✓ 已按你的描述更新问卷。';
      return{ok:true,msg:`${summary}已帮你打开第 ${target} 关弹窗，请核对确认（我不会替你确认）。`};
    }catch(e){
      if(controller.signal.aborted)return{ok:false,msg:'整理已取消。'};
      return{ok:false,msg:(e?.message==='未能可靠提取资料，请手动填写'?e.message:'提取失败，请换个说法再试，或直接填写问卷。')};
    }finally{
      if(parseRef.current===controller)parseRef.current=null;
    }
  };
  const h=k=>!!(brought&&brought.ok&&brought.keys.includes(k));
  const bringBanner=brought&&brought.ok&&<div className="bring-banner" role="status"><p className="bring-main">{brought.items.length?`✓ 已根据你的描述带入 ${brought.items.length} 项：${brought.items.map(([n,v])=>`${n} · ${v}`).join('、')}`:'✓ 已根据你的描述带入（见下方绿色高亮字段）'}</p><p className="bring-sub">其余问题从下面继续</p></div>;

  const currentLevelName = LEVEL_NAMES[level];

  const showPage = !needsTourSetup || tourReady;
  const detailId = route.id || tourPolicyId;
  const detailContext = view === 'detail' && assistantContext?.result.id === detailId ? assistantContext : null;
  const questionPage = view === 'detail' ? { page: 'detail', policyId: detailId }
    : view === 'plan' ? { page: 'plan', policyId: route.policyId }
    : view === 'quiz' && openLevel === 3 && !stale && !loading && !error
      ? { page: 'match', candidatePolicyIds: results.map(result => result.id) } : null;
  const hideFloatingAssistant = !tour && assistantHidden;

  return <><Header onHome={goHome} showBack={!['home','plan','tour'].includes(view)} onBack={back} onMatch={()=>openQuiz(level)}
    onGuides={!tour ? ()=>navigate('/guides') : undefined} onPlan={()=>navigate('/plan')}
    assistantOpen={chatOpen} assistantEntryRef={headerAssistantRef}
    onOpenAssistant={hideFloatingAssistant ? ()=>{setShowHideUndo(false);setChatOpen(true);} : undefined}
    current={view==='notfound'?'':view==='tour'?'home':(['home','plan','guides'].includes(view)?view:'match')} tour={tour}/>
    {tour&&view!=='notfound'&&<TourBar stepId={route.chapter||view} onNavigate={navigate} onAsk={()=>setChatOpen(true)} paused={view==='quiz'&&openLevel!=null}/>}
    {view==='tour'&&<TourDirectory onNavigate={navigate}/>}
    {view==='notfound'&&<main className="policy-page missing-page">
      <section className="missing-page-card" aria-labelledby="missing-page-title">
        <span className="missing-page-code" aria-hidden="true">404</span>
        <h1 id="missing-page-title">这个页面暂时找不到</h1>
        <p>链接可能已更改，或地址输入有误。</p>
        <div className="missing-page-actions"><a href="/" className="btn mint">返回首页</a><a href="/quiz" className="btn mint">开始匹配 <ArrowRight size={16} aria-hidden="true"/></a></div>
      </section>
    </main>}
    {!showPage&&<main className="policy-page">{tourError
      ? <div className="error-state" role="alert"><p>暂时无法加载导览示例。</p><button className="primary" onClick={()=>setTourError(false)}>重试 <RotateCcw size={16} aria-hidden="true"/></button></div>
      : <p className="detail-reason" role="status">正在准备导览示例…</p>}</main>}
    {swipeHint&&<div className="swipe-hint" role="status">{swipeHint}</div>}
    {clearNotice&&<div className="records-cleared-toast"><span role="status"><Check size={18} aria-hidden="true"/>已清除本机记录</span><button type="button" aria-label="关闭清除提示" onClick={()=>setClearNotice(false)}>×</button></div>}
    {hideFloatingAssistant&&showHideUndo&&<div className="assistant-hide-toast">
      <span role="status">浮动图标已隐藏，可从顶部打开 AI 助手。</span>
      <button type="button" onClick={()=>changeAssistantVisibility(false, floatingAssistantRef)}>撤销</button>
    </div>}
    {view==='home'&&<main className="home home-v3" ref={homeRef}>
      <section className="home-hero">
        <div className="hero-decor" aria-hidden="true">
          <div className="hero-dot-grid"/>
          <div className="hero-glow"/>
          <div className="hero-ring hero-ring-1"/>
          <div className="hero-ring hero-ring-2"/>
          <span className="hero-spark s1"/>
          <span className="hero-spark s2"/>
          <span className="hero-spark s3"/>
          <span className="hero-spark s4"/>
        </div>

        <div className="hero-eyebrow"><span className="hero-dash"/>香港政策导航<span className="hero-dash"/></div>
        <h1>看清政策，<br/><em>找到来港的方向。</em></h1>
        <div className="home-actions">
          <button className="primary home-cta" onClick={()=>openQuiz(1)}>来港规划 <ArrowRight aria-hidden="true"/></button>
          <a className="btn mint home-tour-link" href={TOUR_ROOT}><BookOpen aria-hidden="true"/>使用导览</a>
        </div>

        {/* 移动端：横向滑动的问题气泡；桌面端隐藏 */}
        <div className="hero-questions" aria-label="大家都在问">
          {HOME_BUBBLES.map(b=><button key={b.id} type="button" aria-expanded={bubble?.question.id === b.id} onClick={e=>toggleBubble(e,b)}>
            <span className="hero-bubble-avatar"><AssistantAvatar/></span>
            <span>{b.text}</span>
          </button>)}
        </div>

        <button className="hero-scroll-hint" onClick={()=>openQuiz(1)} aria-label="向下滑动，进入政策匹配">
          向下滑动 <ChevronDown size={15} aria-hidden="true"/>
        </button>

        {/* 桌面端：四角漂浮的问题气泡；移动端隐藏 */}
        <div className="hero-bubbles">
          {HOME_BUBBLES.map((b,i)=><button key={b.id} type="button" className={`hero-bubble bubble-${i+1}`} aria-expanded={bubble?.question.id === b.id} onClick={e=>toggleBubble(e,b)} title={b.text}>
            <span className="hero-bubble-avatar"><AssistantAvatar/></span>
            <span className="hero-bubble-text">{b.text}</span>
            <span className="hero-bubble-go"><ArrowRight size={14} aria-hidden="true"/></span>
          </button>)}
        </div>

        {bubble && <AnchoredPanel anchor={bubble.anchor} label={bubble.question.text} onClose={()=>setBubble(null)}>
          <div className="bubble-actions">
            <button onClick={()=>{setChatDraft({ text: bubble.question.text }); setBubble(null); setChatOpen(true);}}>向 AI 提问 →</button>
            <a href={bubble.question.source} target="_blank" rel="noopener noreferrer" onClick={()=>setBubble(null)}>查看官方说明 ↗</a>
          </div>
        </AnchoredPanel>}

        {/* 隐私入口：匿名使用说明 + 清除本机与服务端记录 */}
        <div className="hero-privacy">
          <span>无需注册，可在此浏览器查看你的记录。</span>
          <button type="button" onClick={()=>{setClearMsg('');setPrivacyOpen(true);}}>清除我的记录</button>
        </div>
      </section>
    </main>}

    {showPage&&view==='quiz'&&<main className="quiz-spiral">
      <section className="spiral-area"><div className="spiral-inner">
        <h1 className="spiral-title">三步通关</h1>
        <SpiralMap progress={progress} unlocked={unlocked} current={level} lockedMsg={lockMsg} onSelect={selectLevel} reduceMotion={reduceMotion}/>
      </div></section>
    </main>}

    {showPage&&view==='quiz'&&openLevel!=null&&<div className="level-overlay quiz-level-overlay" onMouseDown={e=>{if(e.target===e.currentTarget)closeLevelModal();}}>
          <div className={`level-modal ${level===1?'lv1':level===2?'lv2':'lv3'}`} key={level} role="dialog" aria-modal="true" aria-label={`第 ${level} 关 · ${LEVEL_NAMES[level]}`}>
            <div className="level-modal-head">
              <div className="lm-head-left">
                <p className="lm-eyebrow">第 {level} 关 · 共 3 关</p>
                <h2 className="lm-title">{LEVEL_NAMES[level]}</h2>
              </div>
              <div className="lm-head-right">
                <div className="lm-steps" aria-hidden="true">{[1,2,3].map(n=><span key={n} className={n<level?'lm-done':n===level?'lm-cur':''}>{n<level?'✓':n}</span>)}</div>
                <button className="lm-close" aria-label="关闭弹窗，回到路线图" onClick={closeLevelModal}>✕</button>
              </div>
            </div>
            <div ref={levelBodyRef} className="level-modal-body" tabIndex={0} role="region" aria-label="关卡内容">
            {level===1&&<>
              <GoalPicker
                selected={profile.goals}
                onToggle={toggleGoal}
                goalMap={goalsData?.goalMap}
                mapError={mapError}
                onRetryMap={()=>{setMapError(false);}}
              />
              <div className="bot-hint-line">
                <p><b>想少填几项？</b> 点一下 <QuizAssistantButton mode="describe" onOpen={openQuizAssistant}/>，{tour
                  ? '用示例体验「帮我整理」，看看 AI 如何填写相关问卷项。'
                  : '用自己的话说说你来港的打算和目前的情况。AI 会帮你填写相关问卷项，你核对后再确认。'}</p>
              </div>
              {fieldError&&<p className="inline-error" role="alert">{fieldError}</p>}
            </>}
            {level===2&&<>{bringBanner}
              {l2Steps.map(s=><section key={s} className="quiz-section" data-step={s}>
                <h3 className="quiz-section-title">{stepTitle[s]}</h3>
                {stepSub[s]&&<p className="quiz-section-sub">{stepSub[s]}</p>}
                {s==='basics'&&<><Input label="你的年龄" df="age" value={profile.age} type="number" min="16" max="100" placeholder="例如 25" onChange={v=>update('age',v)} suffix="岁" highlight={h('age')}/><Select label="你目前在哪里？" df="location" value={profile.location} onChange={v=>update('location',v)} options={Object.entries(labels.location)} highlight={h('location')}/><Select label="你的居民身份" df="residency" value={profile.residency} onChange={v=>update('residency',v)} options={Object.entries(labels.residency)} highlight={h('residency')}/><NationalitySelect label="你的国籍 / 地区" df="nationality" value={profile.nationality} onChange={v=>update('nationality',v)} highlight={h('nationality')}/><Select label="你目前在香港的身份" df="hkStatus" value={profile.hkStatus} onChange={v=>update('hkStatus',v)} options={Object.entries(labels.hkStatus)} highlight={h('hkStatus')}/></>}
                {s==='study'&&<>{YesNoSlot('已获得香港院校录取吗？','admissionOffer',update,profile,h)}{profile.admissionOffer==='no'&&<p className="section-note accent-note">未获录取也没关系：提交后会生成「找学校／取得录取」前置任务，不会把你判为无路可走。</p>}{profile.admissionOffer==='yes'&&<>{YesNoSlot('你是否计划修读全日制或经过香港本地评审认可的本地专上课程？','eligibleCourse',update,profile,h,'本地专上课程指中学教育之后的高等教育课程，通常包括大学本科、硕士、博士、副学士、高级文凭等。')}{YesNoSlot('院校或个人可以担任在港保证人吗？','sponsor',update,profile,h)}{YesNoSlot('可提供学习期间的经济证明吗？','financialProof',update,profile,h)}</>}</>}
                {s==='graduate'&&<>{YesNoSlot('你曾持学生签证在香港修读课程吗？','nonLocalStudent',update,profile,h)}{profile.nonLocalStudent==='no'&&<p className="section-note accent-note">IANG 面向曾在港就读的非本地毕业生。可以先叠加「来港读书」目标，学业完成后自动衔接这一步。</p>}{profile.nonLocalStudent==='yes'&&<>{YesNoSlot('课程是否由香港认可院校开办，且全日制、经本地评审？','hkAccredited',update,profile,h)}{YesNoSlot('课程修业期是否不少于一个学年？','courseYear',update,profile,h)}<DatePicker label="毕业证书上的毕业日期" df="graduationDate" value={profile.graduationDate} onChange={v=>update('graduationDate',v)} help="请选择毕业日期，未毕业可留空。" highlight={h('graduationDate')}/></>}</>}
                {s==='work'&&<>{YesNoSlot('已有香港雇主的聘用通知吗？','jobOffer',update,profile,h)}{profile.jobOffer==='no'&&<p className="section-note accent-note">还没有聘用是常见情况：可以继续推进求职，或在下一步选择核对高才通资格（申请时不要求先有香港聘用）。</p>}{profile.jobOffer==='no'&&(YesNoSlot('要不要顺便核对高才通 A／B／C 类资格？','exploreTalent',update,profile,h,null,Object.entries({yes:'要',no:'先不用'})))}{profile.jobOffer==='yes'&&<>{YesNoSlot('职位与你的学历或工作经验相关吗？','jobRelevant',update,profile,h)}{(profile.goals.includes('stay')||profile.nonLocalStudent==='yes')&&YesNoSlot('这份工作通常由学位持有人担任吗？','jobDegreeLevel',update,profile,h)}{YesNoSlot('薪酬福利达到香港同类职位市场水平吗？','marketSalary',update,profile,h)}{YesNoSlot('雇主能说明该职位不易由本地人担任吗？','localTalentGap',update,profile,h)}</>}<Input label="近五年累积工作经验" df="experienceYears" value={profile.experienceYears} type="number" min="0" max="50" placeholder="不确定可留空" onChange={v=>update('experienceYears',v)} suffix="年" highlight={h('experienceYears')}/></>}
                {s==='talent'&&<>{YesNoSlot('你的学士学位由高才通合资格大学颁授吗？','eligibleUniversity',update,profile,h)}{YesNoSlot('你的学士学位在近五年颁授吗？','recentBachelor',update,profile,h)}{YesNoSlot('你是香港全日制经本地评审学士课程的非本地毕业生吗？','hkBachelor',update,profile,h)}<Choice label="申请前一年的全年收入是否达到250万港元或等值外币？" df="income" value={profile.income} onChange={v=>update('income',v)} options={Object.entries(labels.income)} highlight={h('income')}/></>}
                {s==='permit'&&<><p className="section-note accent-note">港澳通行证及签注仅适用于内地中国居民；非内地居民凭旅行证件入境，无需办理。无论选了哪个目标，这里都会先核对一次证件情况。</p>{!profile.residency&&<p className="section-note">请先选择居民身份。</p>}{profile.residency&&profile.residency!=='nonmainland'&&<><Choice label="你的往来港澳通行证和签注，现在是什么情况？" df="permitHeld" value={profile.permitHeld==='yes'?(profile.permitEndorsement==='yes'?'all':'endorsement'):profile.permitHeld==='no'?'none':''} onChange={v=>{if(v==='all'){update('permitHeld','yes');update('permitEndorsement','yes');}else if(v==='endorsement'){update('permitHeld','yes');update('permitEndorsement','no');}else{update('permitHeld','no');update('permitEndorsement','');}update('permitPlan','');}} options={PERMIT_STATE_OPTIONS} highlight={h('permitHeld')}/>{profile.permitHeld==='yes'&&profile.permitEndorsement==='no'&&<p className="section-note">签注须在有效期内且次数足够本次使用；建议先与出入境部门确认，再安排赴港行程。</p>}{permitNeedsPlan(profile)&&<div className="permit-follow" role="group" aria-label="是否加入我的计划">
                    <p className="permit-follow-q">要不要把「办证 + 签注」这两件事排进我的计划？</p>
                    <div className="permit-follow-actions">
                      <button type="button" disabled={permitSyncing} className={`primary sm ${profile.permitPlan==='add'&&!permitSyncError?'is-picked':''}`} onClick={()=>syncPermitChoice('add')}>{permitSyncing&&profile.permitPlan==='add'?'加入中…':profile.permitPlan==='add'&&!permitSyncError?'✓ 已加入计划':'加入我的计划'}</button>
                      <button type="button" disabled={permitSyncing} className={profile.permitPlan==='skip'?'is-picked':''} onClick={()=>syncPermitChoice('skip')}>{permitSyncing&&profile.permitPlan==='skip'?'记录中…':profile.permitPlan==='skip'?'已选择暂不需要':'暂不需要'}</button>
                    </div>
                    {permitSyncError&&<p className="permit-follow-note" role="alert">暂时未能更新计划，请重试。</p>}
                    {!permitSyncError&&profile.permitPlan==='skip'&&<p className="permit-follow-note">不影响匹配结论，只是计划里不出现这两条；之后可在结果页随时补加。</p>}
                  </div>}</>}</>}
              </section>)}
              <div className="bot-hint-line">
                <p><b>填不动或拿不准？</b> 点一下 <QuizAssistantButton mode="describe" onOpen={openQuizAssistant}/>，让 AI 帮你整理情况，填写相关问卷项。</p>
              </div>
              {fieldError&&<p className="inline-error" role="alert">{fieldError}</p>}
            </>}
            {level===3&&<>
              {stale&&<div className="stale-banner" role="status"><span>个人情况已修改，下面的结果需要重新核对。</span><button className="primary sm" onClick={runMatch} disabled={loading}>{loading?'核对中':'重新核对'}</button></div>}
              <div className="summary-card">
                <details className="profile-fold">
                  <summary><span>个人情况摘要</span><ChevronDown size={18} aria-hidden="true"/></summary>
                  <div className="summary-goal">{profile.goals.length?profile.goals.map(id=>GOAL_NAME[id]).join('、'):'尚未选择目标'}<button className="summary-edit" onClick={()=>editField('goals')}>修改目标 <ChevronRight size={14}/></button></div>
                  <div className="summary-grid">{summaryFieldsV2(profile).filter(f=>f.step!=='goals').map(({key,value,step:target})=><button key={key} className="summary-item" onClick={()=>editField(target,key)}><span>{fieldNames[key]}</span><strong>{value}</strong><ChevronRight size={15}/></button>)}</div>
                </details>
              </div>
              {loading&&<div className="loading-list" aria-live="polite"><div className="spinner"/> 正在逐项核对政策条件…</div>}
              {error&&<div className="error-state" role="alert"><CircleHelp size={28}/><h2>暂时无法获取结果</h2><p>{error}</p><button className="primary" onClick={runMatch}>重试 <RotateCcw size={17}/></button></div>}
              {!loading&&!error&&results.length>0&&<div className="l3-results">
                <ResultList results={results} onDetail={openPolicyDetail} onAdd={addQuizPolicy} onNavigate={navigate}
                  addingId={addingPolicyId} stale={stale} collapsible/>
              </div>}
              {!loading&&!error&&results.length===0&&<p className="exp-hint">还没有可展示的结果；点击「重新核对」获取。</p>}
              <div className="bot-hint-line">
                <p><b>结果看不懂？</b> 点一下 <QuizAssistantButton mode="ask" onOpen={openQuizAssistant}/>，问问「这个结果是什么意思」或「下一步该做什么」。</p>
              </div>
              {fieldError&&<p className="inline-error" role="alert">{fieldError}</p>}
            </>}
            </div>
            {/* 底部操作条：固定在弹窗底部，不随内容滚动——上一关 / 主操作 / 关闭提示首屏可见 */}
            <div className="level-modal-foot">
              {level===1&&<div className="form-actions">
                {level>1&&<button className="text-button" onClick={prevLevel}><ArrowLeft size={17}/> 上一关</button>}
                <button className="primary" onClick={finishLevel1}>{l1Done?'完成第 1 关，去填写个人情况':'选择目标后继续'} <ArrowRight size={18}/></button>
              </div>}
              {level===2&&<div className="form-actions">
                <button className="text-button" onClick={prevLevel}><ArrowLeft size={17}/> 上一关</button>
                <button className="primary" onClick={finishLevel2}>{l2Done?'完成第 2 关，核对匹配结果':'填写完成后继续'} <ArrowRight size={18}/></button>
              </div>}
              {level===3&&<div className="form-actions l3-actions">
                <button type="button" className="text-button" disabled={Boolean(addingPolicyId)} onClick={prevLevel}><ArrowLeft size={17}/> 重新修改资料</button>
                <button type="button" className="primary" disabled={Boolean(addingPolicyId)} onClick={()=>navigate('/plan')}>前往我的计划 <ArrowRight size={18}/></button>
              </div>}
            </div>
          </div>
        </div>}

    {showPage&&view==='guides'&&<ChunkBoundary><Suspense fallback={<main className="policy-page"><p className="detail-reason">正在打开指南…</p></main>}><GuidesPage onNavigate={navigate} category={route.category} topicId={route.topicId}/></Suspense></ChunkBoundary>}

    {showPage&&view==='plan'&&<ChunkBoundary><Suspense fallback={<main className="policy-page"><p className="detail-reason">正在打开我的计划…</p></main>}><PlanPage onNavigate={navigate} policyId={route.policyId} taskKey={route.taskKey} guideId={route.guideId} tour={tour} tourMail={route.chapter==='mail'}/></Suspense></ChunkBoundary>}

    {showPage&&view==='detail'&&<ChunkBoundary><Suspense fallback={<main className="policy-page"><p className="detail-reason">正在打开详情…</p></main>}><PolicyDetail key={detailId} policyId={detailId} profile={profile} onEdit={()=>{openLevelModal(3);navigate('/quiz');}} onNavigate={navigate} onAssistantContext={tour ? undefined : setAssistantContext} tour={tour}/></Suspense></ChunkBoundary>}

    {/* 全局浮动 AI 问答：默认收起，跨页面保留对话 */}
    {showPage&&view!=='tour'&&<FloatingChat draft={chatDraft} key={chatEpoch} view={view} context={detailContext} questionPage={questionPage}
      open={chatOpen} setOpen={setChatOpen} onDescribe={runDescribe} tour={tour} fabRef={floatingAssistantRef}
      hidden={hideFloatingAssistant} onHide={()=>changeAssistantVisibility(true, headerAssistantRef)}
      onRestore={()=>changeAssistantVisibility(false)}/>}

    {/* 清除记录确认：先删服务端，再清本机 */}
    {privacyOpen&&<div className="level-overlay privacy-overlay" onClick={e=>{if(e.target===e.currentTarget&&!clearing)setPrivacyOpen(false)}}>
      <div className="privacy-modal" role="dialog" aria-modal="true" aria-labelledby="privacy-title">
        <h2 id="privacy-title">清除我的记录</h2>
        <p>将清除个人资料、问卷、匹配结果、待办、提醒和 AI 对话。</p>
        <p className="privacy-keep">此操作不可恢复。</p>
        {clearMsg&&<p className="privacy-warn" role="alert">{clearMsg}</p>}
        <div className="confirm-actions">
          <button className="danger" disabled={clearing} onClick={clearRecords}>{clearing?'正在清除…':'确认清除'}</button>
          <button disabled={clearing} onClick={()=>setPrivacyOpen(false)}>先不清</button>
        </div>
      </div>
    </div>}
  </>;
}

function QuizAssistantButton({ mode, onOpen }) {
  const label = mode === 'describe' ? '打开 AI 助手 · 帮我整理' : '打开 AI 助手 · 政策问答';
  return <button type="button" className="quiz-assistant-button" aria-haspopup="dialog" aria-label={label}
    title={label} onClick={() => onOpen(mode)}><AssistantAvatar/></button>;
}

function YesNoSlot(label,key,update,profile,h,help,options){return <YesNo label={label} value={profile[key]} onChange={v=>update(key,v)} help={help} highlight={h(key)} options={options} df={key}/>;}

/* 结果卡片列表（第三关与匹配结果页共用一套数据结构：服务端 computePlan 四态核对）
   collapsible=true（弹窗内）：默认只显示前 3 条 + 「展开全部」，避免弹窗内容静默依赖滚动 */
function ResultList({results,onDetail,onAdd,onNavigate,addingId,stale,children,collapsible=false}) {
  const [showAll,setShowAll]=useState(!collapsible);
  const good=results.filter(r=>r.status!=='ineligible');const other=results.filter(r=>r.status==='ineligible');
  const planState = useSavedPolicyPlan(good.length > 0);
  const [added, setAdded] = useState([]);
  const [addError, setAddError] = useState(null);
  const add = async (policyId) => {
    setAddError(null);
    try {
      if (await onAdd(policyId)) setAdded(current => [...current, policyId]);
    } catch (error) {
      setAddError({ policyId, message: error?.message || '加入失败，请重试。' });
    }
  };
  if(!good.length)return <div className="no-match"><div className="no-match-icon"><CircleHelp size={28}/></div><h2>暂时没有合适的路径</h2><p>当前收录的政策中，已填写的条件未形成初步符合或待确认结果。你可以修改资料，或查看下方逐项原因。</p><div className="no-match-list">{other.map(r=><PolicyCard key={r.id} result={r} onDetail={()=>onDetail(r)}/>)}</div>{children}</div>;
  const shownGood=(collapsible&&!showAll)?good.slice(0,3):good;
  return <>
    <div className="result-toolbar"><div><strong>{good.length} 条值得进一步查看</strong></div></div>
    <div className="result-list">{shownGood.map((result,index)=>{
      const alreadyAdded = added.includes(result.id) || isPolicyInPlan(result.id, planState);
      return <PolicyCard key={result.id} result={result} index={index} onDetail={()=>onDetail(result)} planAction={
        <button type="button" className="detail-link" disabled={Boolean(addingId) || (!alreadyAdded && stale)}
          onClick={()=>alreadyAdded ? onNavigate(policyPlanPath(result.id)) : add(result.id)}>
          {addingId===result.id ? '加入中…' : alreadyAdded
            ? <><Check size={17} aria-hidden="true"/> 已加入 · 查看计划</>
            : <><Plus size={17} aria-hidden="true"/> 加入我的计划</>}
        </button>
      } planError={addError?.policyId===result.id ? addError.message : ''}/>;
    })}</div>
    {collapsible&&good.length>3&&<button className="text-button l3-toggle" onClick={()=>setShowAll(a=>!a)} aria-expanded={showAll}>{showAll?'收起结果':<>展开全部 {good.length} 条结果 <ChevronDown size={16}/></>}</button>}
    {other.length>0&&<details className="other-results"><summary>查看暂不符合的政策 <span>{other.length}</span><ChevronDown size={18}/></summary><div className="result-list">{other.map(r=><PolicyCard key={r.id} result={r} onDetail={()=>onDetail(r)}/>)}</div></details>}
    {children}
  </>;
}

function PolicyCard({result,onDetail,index=0,planAction,planError}) {
  return <article className="policy-card" style={{animationDelay:`${index*70}ms`}}>
    <div className="policy-card-main"><span className="policy-category">{result.category}</span><h3>{result.name}</h3>{result.reason&&<p>{result.reason}</p>}</div>
    <div className="policy-card-side">
      <span className={`status ${result.status}`}><i>{statusIcon[result.status]}</i>{statusText[result.status]}</span>
      <div className="policy-card-actions">
        {planAction}
        <button type="button" className="detail-link" onClick={onDetail} onPointerEnter={prefetchDetail} onFocus={prefetchDetail}>查看详情 <ArrowRight size={18}/></button>
      </div>
      {planError&&<p className="policy-action-error" role="alert">{planError}</p>}
    </div>
  </article>;
}

/* 分包加载失败时给出可点的恢复入口 */
class ChunkBoundary extends React.Component {
  constructor(props){ super(props); this.state={failed:false}; }
  static getDerivedStateFromError(){ return {failed:true}; }
  render(){
    if(!this.state.failed) return this.props.children;
    return <main className="policy-page"><p className="detail-reason">页面加载失败，请刷新重试。</p><p><button className="primary" onClick={()=>{const s=location.search;location.replace(location.pathname+s+(s?'&':'?')+'v='+Date.now())}}>刷新页面</button></p></main>;
  }
}

/* ---------- 全局 AI 政策问答：右侧中部浮动 bot（默认收起、可拖动）+ 聊天弹窗，跨页面保留对话 ---------- */

const ASSISTANT_ANIMATIONS = {
  idle: assistantIdleGif,
  wave: assistantWaveGif
};

function AssistantAvatar({ animation }) {
  const motion = ASSISTANT_ANIMATIONS[animation];
  return <picture className="assistant-avatar" aria-hidden="true">
    {motion && <source media="(prefers-reduced-motion: reduce)" srcSet={assistantStill}/>}
    <img src={motion ?? assistantStill} alt="" width="112" height="112" draggable={false} decoding="async"/>
  </picture>;
}

const ASSISTANT_SAMPLES = [
  { question: '我可以申请哪些来港政策', kind: 'general' },
  { question: '我下一步要准备什么资料？', kind: 'policy' },
  { question: '这些经历对我有什么参考价值？', kind: 'experience' },
  { question: '审批时间大概多久？', kind: 'policy' }
];
const HOME_SAMPLES = [ASSISTANT_SAMPLES[0], { question: 'IANG 和高才通有什么区别？', kind: 'general' }];
const HOME_WELCOME = '你好，我是港策通小助手。想了解哪项政策？也可以直接说说你的情况。';
const AI_UNAVAILABLE_NOTICE = 'AI 问答暂不可用，你仍可继续政策匹配。';
const PAGE_NAMES = { home: '首页', quiz: '三步通关', service: '匹配结果', guides: '来港生活指南', detail: '政策详情', plan: '我的计划' };
const CHAT_KEY = 'gct.chat.v1';
const BOT_POS_KEY = 'gct.bot.pos.v1';
const BOT_HIDDEN_KEY = 'gct.bot.hidden.v1';
/* AI 首访气泡：每次进首页出现，点击或 5s 后当次隐藏（不写持久化） */
const BOT_INTRO_LINES = ['我是看山Ai，', '有问题可以来找我哦'];
const BOT_INTRO_CHAR_GAP = 18;
const BOT_INTRO_CHAR_DUR = 200;
const BOT_INTRO_PAUSE = 600;
const BOT_INTRO_HIDE_MS = 5000;
/* 第一行逐字出现完毕后再留 0.6s，第二行才开始 */
const BOT_INTRO_LINE2_START = (BOT_INTRO_LINES[0].length - 1) * BOT_INTRO_CHAR_GAP + BOT_INTRO_CHAR_DUR + BOT_INTRO_PAUSE;
const FAB_SIZE = 64;
const WRAP_W_ESTIMATE = 136; /* 手柄+菜单+圆钮的估算总宽，挂载后按实测修正 */

function loadBotPos() {
  try {
    const p = JSON.parse(localStorage.getItem(tourStorageKey(BOT_POS_KEY)));
    if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) return { x: p.x, y: p.y };
  } catch { /* 忽略损坏数据 */ }
  return null;
}
function defaultBotPos(vw, vh, wrapW, view) {
  if (view === 'home') {
    return vw <= 800
      ? { x: vw - wrapW - 12, y: vh - FAB_SIZE - 16 }
      : { x: 12, y: Math.round(vh * 0.47 - FAB_SIZE / 2) };
  }
  return { x: Math.round(vw * 0.16), y: Math.round((vh - FAB_SIZE) / 2) };
}
function clampBotPos(x, y, vw, vh, wrapW) {
  const m = 8;
  return { x: Math.min(Math.max(x, m), Math.max(m, vw - wrapW - m)), y: Math.min(Math.max(y, m), Math.max(m, vh - FAB_SIZE - m)) };
}

function ChatReply({ message }) {
  if (!message.text || !message.sources?.length) return message.text || (message.role === 'ai' ? '…' : '');
  return <>
    {message.text.split(/(经验\s*\d+)/g).map((part, index) => {
      const number = /^经验\s*(\d+)$/.exec(part);
      if (!number) return part;
      const source = message.sources[Number(number[1]) - 1];
      return typeof source?.url === 'string' && source.url.startsWith('https://') ? <a className="exp-citation" key={index} href={source.url}
        title={source.title} target="_blank" rel="noopener noreferrer">{part} ↗</a> : <span key={index}>暂无可查看的原帖链接</span>;
    })}
    <small className="chat-experience-note">个人经验仅供参考，以官方要求为准。</small>
  </>;
}

function FloatingChat({ view, context, questionPage, open, setOpen, onDescribe, draft, tour, fabRef, hidden, onHide, onRestore }) {
  const [aiOk,setAiOk]=useState(tour?'ready':'checking');
  /* 对话持久化（sessionStorage）：切换页面、刷新后都保留 */
  const [messages,setMessages]=useState(()=>{
    try{
      const arr=JSON.parse(sessionStorage.getItem(tourStorageKey(CHAT_KEY)));
      if(Array.isArray(arr)){
        const restored=arr.filter(message=>message&&message.role!=='sys');
        if(restored.length)return restored;
      }
    }catch{/* 忽略损坏数据 */}
    return [{role:'ai',text:tour?'选一个示例问题，体验港策通助手。':HOME_WELCOME}];
  });
  const [chatInput,setChatInput]=useState('');
  const [chatBusy,setChatBusy]=useState(false);
  const [chatError,setChatError]=useState('');
  const [retryPolicy,setRetryPolicy]=useState(null);
  /* 「帮我整理」模式：一句话描述 → AI 提取 → 填好问卷并弹出对应关卡让用户确认 */
  const [describeMode,setDescribeMode]=useState(false);
  useEffect(() => {
    if (!draft) return;
    setDescribeMode(draft.mode === 'describe');
    setChatInput(draft.text || '');
    setChatError('');
    setRetryPolicy(null);
  }, [draft]);
  const chatEntryRef = useRef(null);
  const chatPanelRef = useRef(null);
  const chatCloseRef = useRef(null);
  const chatOpener = useRef(null);
  useEffect(() => {
    if (!open) return;
    if (!chatPanelRef.current?.contains(document.activeElement)) chatOpener.current = document.activeElement;
    const frame = requestAnimationFrame(() => {
      const target = chatEntryRef.current?.disabled ? chatCloseRef.current : chatEntryRef.current || chatCloseRef.current;
      target?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [open, draft]);
  const closeChat = () => {
    setMenuOpen(false);
    setOpen(false);
    const opener = chatOpener.current?.isConnected ? chatOpener.current : fabRef.current;
    opener?.focus({ preventScroll: true });
  };
  const [botPos,setBotPos]=useState(loadBotPos);
  const [viewport,setViewport]=useState(()=>({w:window.innerWidth,h:window.innerHeight}));
  const [dragging,setDragging]=useState(false);
  const [menuOpen,setMenuOpen]=useState(false);
  const [introOpen,setIntroOpen]=useState(false);
  const introShownRef=useRef(false);
  const wrapRef=useRef(null);
  const menuRef=useRef(null);
  const menuTriggerRef=useRef(null);
  const [wrapW,setWrapW]=useState(WRAP_W_ESTIMATE);
  const listRef=useRef(null);
  const abortRef=useRef(null);
  const dragRef=useRef(null);
  const draggedRef=useRef(false);
  const replyId=useRef(Date.now());
  useEffect(()=>{
    if(!tour)aiStatus().then(s=>setAiOk(s.available?'ready':'unavailable')).catch(()=>setAiOk('unavailable'));
    const onResize=()=>setViewport({w:window.innerWidth,h:window.innerHeight});
    window.addEventListener('resize',onResize);
    return()=>{abortRef.current?.abort();window.removeEventListener('resize',onResize);};
  },[tour]);
  /* 按实测宽度修正定位（手柄+菜单+圆钮整组宽度随端变化） */
  useEffect(()=>{
    const w=wrapRef.current?.getBoundingClientRect?.().width;
    if(Number.isFinite(w)&&w>0)setWrapW(Math.ceil(w));
  },[viewport.w, hidden, view]);
  /* 窗口缩放后自动修正位置，不允许拖到屏幕外 */
  useEffect(()=>{setBotPos(p=>p?clampBotPos(p.x,p.y,viewport.w,viewport.h,wrapW):p);},[viewport.w,viewport.h,wrapW]);
  useEffect(()=>{setChatError('');setRetryPolicy(null);},[view,questionPage?.policyId]);
  /* 首访气泡：每次进入首页只出现一次（点击/5s 后当次隐藏；拖拽或开合对话不再重复弹出） */
  useEffect(()=>{
    if(view!=='home'){introShownRef.current=false;setIntroOpen(false);return;}
    if(open||hidden||dragging||tour){setIntroOpen(false);return;}
    if(introShownRef.current)return;
    introShownRef.current=true;
    setIntroOpen(true);
    const timer=setTimeout(()=>setIntroOpen(false),BOT_INTRO_HIDE_MS);
    return()=>clearTimeout(timer);
  },[view,open,hidden,dragging,tour]);
  useEffect(()=>{if(open&&listRef.current)listRef.current.scrollTop=listRef.current.scrollHeight;},[messages,open,chatBusy]);
  useEffect(()=>{try{sessionStorage.setItem(tourStorageKey(CHAT_KEY),JSON.stringify(messages.filter(m=>m.text).slice(-60)));}catch{/* 隐私模式下忽略 */}},[messages]);
  useEffect(() => {
    if (!menuOpen) return;
    menuRef.current?.querySelector('button:not(:disabled)')?.focus();
    const onOutside = event => {
      if (!menuRef.current?.contains(event.target) && !menuTriggerRef.current?.contains(event.target)) setMenuOpen(false);
    };
    document.addEventListener('pointerdown', onOutside);
    return () => document.removeEventListener('pointerdown', onOutside);
  }, [menuOpen]);
  const openMenu = event => {
    menuTriggerRef.current = event.currentTarget;
    setMenuOpen(true);
  };
  const toggleMenu = event => {
    if (menuOpen) setMenuOpen(false);
    else openMenu(event);
  };
  const onMenuKeyDown = event => {
    const keys = ['ArrowUp', 'ArrowDown', 'Home', 'End', 'Escape'];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') {
      setMenuOpen(false);
      menuTriggerRef.current?.focus();
      return;
    }
    const items = [...event.currentTarget.querySelectorAll('button:not(:disabled)')];
    const current = items.indexOf(document.activeElement);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
      : (current + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
    items[next]?.focus();
  };
  const startReply = (text, fields) => {
    const id = ++replyId.current;
    setMessages(previous => [...previous, { role: 'user', text }, { role: 'ai', text: '', id, ...fields }]);
    return {
      append: chunk => setMessages(previous => previous.map(message => message.id === id ? { ...message, text: message.text + chunk } : message)),
      finish: turn => setMessages(previous => previous.map(message => message.id === id ? { ...message, turn } : message)),
      remove: () => setMessages(previous => previous.filter(message => message.id !== id))
    };
  };
  const consumeHint=()=>{setIntroOpen(false);};
  const ask=async(preset)=>{
    const text=preset?.question ?? chatInput;
    if(!text.trim()||chatBusy||aiOk!=='ready')return;
    if(tour){
      const answer=TOUR_ANSWERS[text];
      if(answer)setMessages(m=>[...m,{role:'user',text},{role:'ai',text:answer}]);
      return;
    }
    const batch = context?.batch;
    const result = context?.result;
    const kind = preset?.kind === 'experience' ? 'experience' : 'assistant';
    setChatError('');
    setRetryPolicy(null);
    if (kind === 'experience' && (!batch?.snapshotId || !batch.results?.length)) {
      if (!result) setChatError(view === 'detail'
        ? '当前政策资料尚未载入，请稍后再试。'
        : '请先从「政策匹配」打开一条政策详情，我会结合那条政策的原帖回答。');
      else if (!batch) setChatError('正在加载相关经验，请稍后再点一次。');
      else {
        setChatError('暂无可供助手分析的原帖摘要。你可以在详情页点「查看相似经历」阅读公开来源。');
        if (!batch.available) setRetryPolicy(result.id);
      }
      return;
    }
    if(!preset)setChatInput('');
    abortRef.current?.abort();
    const controller=new AbortController();
    abortRef.current=controller;
    setChatBusy(true);
    const reply = startReply(text, kind === 'experience' ? {
      sources: batch.results.slice(0, 10).map(({ title, url }) => ({ title, url }))
    } : undefined);
    const pageKey = [questionPage?.page || view, questionPage?.policyId, ...(questionPage?.candidatePolicyIds || [])].join(':');
    const lastTurn = [...messages].reverse().find(message => message.role === 'ai')?.turn;
    const samePage = lastTurn?.pageKey === pageKey;
    const previous = lastTurn ? {
      question: lastTurn.question,
      policyIds: samePage ? lastTurn.policyIds : [],
      needsPolicy: samePage && lastTurn.needsPolicy
    } : undefined;
    try{
      const response=await chatStream({
        kind, question:text, signal:controller.signal, onDelta:reply.append,
        policyId: kind === 'experience' ? result.id : undefined,
        snapshotId: kind === 'experience' ? batch.snapshotId : undefined,
        context: kind === 'assistant' ? { ...(preset?.kind === 'general' ? null : questionPage), previous } : undefined
      });
      if(controller.signal.aborted)return;
      if(response.available===false){
        reply.remove();
        setChatError(AI_UNAVAILABLE_NOTICE);
      } else if (response.resolution) {
        reply.finish({
          pageKey,
          question: response.resolution.reuseQuestion && previous ? previous.question : text.trim().slice(0, 600),
          policyIds: response.resolution.policyIds,
          needsPolicy: response.resolution.needsPolicy
        });
      }
    }catch(e){
      if(controller.signal.aborted)return;
      reply.remove();
      setChatError(e?.message || '回答中断，请重试。');
      if (kind === 'experience' && e?.status === 409) setRetryPolicy(result.id);
    }finally{
      if(abortRef.current===controller){abortRef.current=null;setChatBusy(false);}
    }
  };
  /* 「帮我整理」发送：不走问答流，直接调用资料提取并回填问卷 */
  const sendDescribe=async(text=chatInput)=>{
    if(!text.trim()||chatBusy)return;
    setChatInput('');setChatError('');setRetryPolicy(null);
    const reply = startReply(text);
    setChatBusy(true);
    try{
      const r=await onDescribe(text);
      reply.append(r?.msg||'整理完成。');
      if(r?.ok)setDescribeMode(false);
    }catch(e){
      reply.append('整理失败，请重试，或直接在问卷里填写。');
    }finally{
      setChatBusy(false);
    }
  };
  const onSend=()=>describeMode?sendDescribe():ask();

  /* ----- 可拖动 bot：区分拖动与点击，位置持久化并限制在可视区域内 ----- */
  const defPos=defaultBotPos(viewport.w,viewport.h,wrapW,view);
  const fabPos=botPos||defPos;
  /* 按钮在左半屏时气泡改到下方（尾巴朝上指向按钮），并限制不超出屏幕左侧 */
  const introBelow=fabPos.x+wrapW/2<viewport.w/2;
  /* 气泡右移量：保证左侧不出屏，同时右缘不超出视口 */
  const introRight=Math.min(
    Math.max(14, 380-(fabPos.x+wrapW)),
    Math.max(14, viewport.w-8-(fabPos.x+wrapW))
  );
  const customPos=!!botPos;
  const dockedIntro=view==='home'&&!customPos&&viewport.w>800;
  const mobile=viewport.w<=680;
  const planDock=view==='plan';
  const resetPos=()=>{try{localStorage.removeItem(tourStorageKey(BOT_POS_KEY));}catch{}setBotPos(null);setMenuOpen(false);menuTriggerRef.current?.focus();};
  const onFabPointerDown=(e)=>{
    draggedRef.current = false;
    if(e.button!==0||e.pointerType==='touch')return; /* 触屏不做拖动，点击直达 */
    const start=botPos||defPos;
    dragRef.current={sx:e.clientX,sy:e.clientY,ox:start.x,oy:start.y,moved:false};
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onFabPointerMove=(e)=>{
    const d=dragRef.current;if(!d)return;
    const dx=e.clientX-d.sx,dy=e.clientY-d.sy;
    if(!d.moved&&Math.hypot(dx,dy)<6)return;
    if(!d.moved){d.moved=true;draggedRef.current=true;setDragging(true);consumeHint();setMenuOpen(false);}
    setBotPos(clampBotPos(d.ox+dx,d.oy+dy,viewport.w,viewport.h,wrapW));
  };
  const onFabPointerUp=()=>{
    const d=dragRef.current;dragRef.current=null;
    setDragging(false);
    if(!d)return;
    if(d.moved){
      setBotPos(p=>{const c=clampBotPos(p.x,p.y,viewport.w,viewport.h,wrapW);try{localStorage.setItem(tourStorageKey(BOT_POS_KEY),JSON.stringify(c));}catch{}return c;});
    }
  };
  const toggleChat = () => {
    consumeHint();
    if (open) closeChat();
    else {
      setMenuOpen(false);
      setOpen(true);
    }
  };
  const onFabClick = event => {
    if (event.detail === 0 || !draggedRef.current) toggleChat();
  };
  const restoreFloating = () => {
    setMenuOpen(false);
    onRestore();
    chatCloseRef.current?.focus();
  };
  const hideFloating = () => {
    setMenuOpen(false);
    onHide();
  };

  /* 聊天弹窗按 bot 所在位置自动选择展开方向，输入框和关闭按钮不超出屏幕 */
  let popupStyle;
  if(!hidden&&!mobile&&!planDock){
    const h=Math.min(540,Math.max(160,viewport.h-130)),w=Math.min(380,viewport.w-28);
    let left=fabPos.x+FAB_SIZE+14;
    if(left+w>viewport.w-8)left=fabPos.x-w-14;
    left=Math.min(Math.max(left,8),Math.max(8,viewport.w-w-8));
    let top=fabPos.y+FAB_SIZE-h;
    if(top<8)top=fabPos.y+FAB_SIZE+14;
    top=Math.min(Math.max(top,8),Math.max(8,viewport.h-h-8));
    popupStyle={left,top,right:'auto',bottom:'auto',width:w,height:h};
  }
  const samples = tour ? Object.keys(TOUR_ANSWERS).map(question => ({ question }))
    : view === 'home' ? HOME_SAMPLES : ASSISTANT_SAMPLES;
  return <>
    {open&&<section ref={chatPanelRef} className={'home-chat' + (hidden ? ' from-header' : planDock ? ' plan-chat' : '')} style={popupStyle} role="dialog" aria-label={describeMode?'帮我整理':'AI 政策问答'}
      onKeyDown={event=>{if(event.key==='Escape'){event.stopPropagation();closeChat();}}}>
      <div className="home-chat-head">
        <span className="home-chat-bot"><AssistantAvatar animation="wave"/></span>
        <div className="home-chat-title"><strong>{describeMode?'帮我整理':'AI 政策问答'}</strong><span>{tour?(describeMode?'示例体验':'示例问答'):context ? `当前政策 · ${context.result.short || context.result.name}` : PAGE_NAMES[view]||'首页'}</span></div>
        {hidden&&<div className="home-chat-tools">
          <button type="button" className="home-chat-close" aria-label="更多选项" aria-haspopup="menu"
            aria-expanded={menuOpen} onClick={toggleMenu}><MoreVertical size={17}/></button>
          {menuOpen&&<div className="fab-menu-pop" role="menu" aria-label="AI 助手选项" ref={menuRef} onKeyDown={onMenuKeyDown}>
            <button type="button" role="menuitem" onClick={restoreFloating}><RotateCcw size={14}/> 恢复浮动图标</button>
          </div>}
        </div>}
        <button ref={chatCloseRef} className="home-chat-close" aria-label="关闭问答" onClick={closeChat}>×</button>
      </div>
      <div className="home-chat-list" ref={listRef} aria-live="polite">
        {messages.map((m,i)=><div key={i} className={`chat-msg ${m.role}`}><ChatReply message={m}/></div>)}
      </div>
      {aiOk==='unavailable'&&<p className="home-chat-note" role="note">{AI_UNAVAILABLE_NOTICE}</p>}
      {!describeMode&&<div className={'home-chat-samples' + (samples === ASSISTANT_SAMPLES ? ' expanded-samples' : '')}>
        {samples.map(sample=><button key={sample.question} disabled={chatBusy||aiOk!=='ready'} onClick={()=>ask(sample)}>{sample.question}<ArrowRight size={14} aria-hidden="true"/></button>)}
      </div>}
      <div className="chat-quick-row">
        {tour?<button ref={chatEntryRef} onClick={()=>sendDescribe(TOUR_DESCRIPTION)} disabled={chatBusy}><Sparkles size={14} aria-hidden="true"/>用示例体验「帮我整理」</button>:<button className={describeMode?'on':''} onClick={()=>{setDescribeMode(d=>!d);setChatInput('');setChatError('');}}>
          <Sparkles size={14} aria-hidden="true"/>{describeMode?'退出整理模式':'帮我整理：一句话描述，我帮你填问卷'}
        </button>}
      </div>
      {!tour&&<div className="home-chat-input">
        <input ref={chatEntryRef} value={chatInput} onChange={e=>setChatInput(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();onSend();}}} aria-label={describeMode?'描述你的情况':'输入你的问题'} placeholder={describeMode?'说说你来港的打算和目前的情况':aiOk==='unavailable'?'当前不可用':aiOk==='checking'?'正在连接 AI…':'输入你的问题…'} disabled={(!describeMode&&aiOk!=='ready')||chatBusy}/>
        <button aria-label="发送" onClick={onSend} disabled={(!describeMode&&aiOk!=='ready')||chatBusy||!chatInput.trim()}>{chatBusy?'…':'➤'}</button>
      </div>}
      <p className="home-chat-foot">回答供初步参考 · 政策以官方为准</p>
      {chatError&&<p className="inline-error home-chat-error" role="alert">{chatError}
        {retryPolicy && retryPolicy === context?.result.id && <> <button type="button" className="check-experience-link" onClick={()=>{
          context.reload();
          setRetryPolicy(null);
          setChatError('正在重新加载相关经历，稍后可再次提问。');
        }}>重新加载相关经历</button></>}
      </p>}
    </section>}
    {!hidden&&<div ref={wrapRef} className={`home-fab-wrap${planDock ? ' plan-fab-dock' : dragging ? ' dragging' : ''}`} style={planDock ? undefined : {left:fabPos.x,top:fabPos.y}}>
      {!planDock&&introOpen&&!open&&<button type="button" className={`bot-intro${introBelow?' below':''}${dockedIntro?' docked':''}`} style={dockedIntro ? undefined : {right:-introRight}} onClick={()=>setIntroOpen(false)}
        aria-label={`${BOT_INTRO_LINES[0]}${BOT_INTRO_LINES[1]}`}>
        <svg className="bot-intro-bg" viewBox="0 0 372 116" aria-hidden="true" focusable="false">
          <defs>
            <linearGradient id="botIntroFill" x1="0" y1="0" x2="0.6" y2="1">
              <stop offset="0" stopColor="#ffffff" stopOpacity="0.95"/>
              <stop offset="1" stopColor="#eaf5ee" stopOpacity="0.9"/>
            </linearGradient>
          </defs>
          <path d="M40 56 C16 56 16 24 44 24 C50 8 82 8 94 24 C104 8 138 8 150 24 C162 8 196 8 208 24 C220 8 254 10 264 26 C296 26 318 50 308 74 L350 100 L300 92 C290 102 262 104 250 94 C232 106 200 106 186 94 C170 106 138 106 124 94 C108 104 80 102 70 92 C50 94 40 76 40 56 Z"
            fill="url(#botIntroFill)" stroke="#ffffff" strokeOpacity="0.96" strokeWidth="1.4" strokeLinejoin="round"/>
          <path d="M48 27 C76 12 124 12 152 24 C184 12 232 14 260 27" fill="none"
            stroke="#ffffff" strokeOpacity="0.55" strokeWidth="1.6" strokeLinecap="round"/>
        </svg>
        <span className="bot-intro-text" aria-hidden="true">
          <span className="bot-intro-line">
            {BOT_INTRO_LINES[0].split('').map((ch,i)=>(
              <span key={`a${i}`} className="bot-intro-char" style={{animationDelay:`${i*BOT_INTRO_CHAR_GAP}ms`}}>{ch}</span>
            ))}
          </span>
          <span className="bot-intro-line">
            {BOT_INTRO_LINES[1].split('').map((ch,i)=>(
              <span key={`b${i}`} className="bot-intro-char" style={{animationDelay:`${BOT_INTRO_LINE2_START+i*BOT_INTRO_CHAR_GAP}ms`}}>{ch}</span>
            ))}
          </span>
        </span>
      </button>}
      {!planDock&&<button className="fab-side fab-drag-handle" aria-label="拖动调整 AI 入口位置" title="按住拖动调整位置"
        onPointerDown={onFabPointerDown} onPointerMove={onFabPointerMove} onPointerUp={onFabPointerUp} onPointerCancel={onFabPointerUp} onClick={onFabClick}>
        <GripHorizontal size={14}/>
      </button>}
      {!planDock&&<button type="button" className={'fab-side fab-menu' + (tour ? '' : ' on-touch')} aria-label="更多选项" aria-expanded={menuOpen}
        aria-haspopup="menu" title="更多选项" onClick={toggleMenu}>
        <MoreVertical size={15}/>
      </button>}
      {menuOpen&&<div className={`fab-menu-pop${!planDock && fabPos.y<160 ? ' below' : ''}${!planDock && fabPos.x+wrapW<194 ? ' align-left' : ''}`}
        role="menu" aria-label="AI 助手选项" ref={menuRef} onKeyDown={onMenuKeyDown}>
        {!planDock&&<button type="button" role="menuitem" disabled={!customPos} onClick={resetPos}><RotateCcw size={14}/> 恢复默认位置</button>}
        <button type="button" role="menuitem" onClick={toggleChat}><Bot size={14}/> {open?'收起 AI 问答':'打开 AI 问答'}</button>
        {!tour&&<button type="button" role="menuitem" onClick={hideFloating}><EyeOff size={14}/> 隐藏浮动图标</button>}
      </div>}
      <button ref={fabRef} type="button" className="home-fab" aria-label={open?'收起 AI 政策问答':'打开 AI 政策问答'} aria-expanded={open}
        onPointerDown={planDock ? undefined : onFabPointerDown} onPointerMove={planDock ? undefined : onFabPointerMove}
        onPointerUp={planDock ? undefined : onFabPointerUp} onPointerCancel={planDock ? undefined : onFabPointerUp}
        onClick={planDock ? toggleChat : onFabClick} onContextMenu={tour ? undefined : event=>{event.preventDefault();openMenu(event);}}>
        <AssistantAvatar animation="idle"/>{planDock&&<span>AI 助手</span>}
      </button>
    </div>}
  </>;
}
