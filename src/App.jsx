import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Bot, Check, ChevronDown, ChevronRight, CircleHelp, GripHorizontal, MoreVertical, RotateCcw, Sparkles } from 'lucide-react';
import { initial, GOALS, GOAL_NAME, labels, statusText, statusIcon, stepTitle, stepSub, buildSteps, validate, stepDone, fieldNames, intentToGoals, PERMIT_OPTIONS } from './lib/constants.js';
import { nationalities, nationalityExtras, nationalityOptionText, nationalityLabel } from '../shared/nationalities.js';
import { aiStatus, chatStream, getGoals, saveMemory, computePlan } from './lib/api.js';
import { getSessionId } from './lib/session.js';

/* 政策详情是典型非首屏模块：拆成独立 chunk */
const PolicyDetail = lazy(() => import('./PolicyDetail.jsx'));
const ServicePage = lazy(() => import('./Service.jsx'));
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
    : k === 'permitHeld' ? ({ yes: '已有', no: '需要了解', na: '不适用' }[p[k]] || '')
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
  add('exploreTalent',p.exploreTalent==='yes'?'要':p.exploreTalent==='no'?'先不用':'','work');
  add('eligibleUniversity',yn(p.eligibleUniversity),'talent');
  add('recentBachelor',yn(p.recentBachelor),'talent');
  add('hkBachelor',yn(p.hkBachelor),'talent');
  add('income',labels.income[p.income],'talent');
  add('permitHeld',{yes:'已有',no:'需要了解',na:'不适用'}[p.permitHeld],'permit');
  add('permitEndorsement',yn(p.permitEndorsement),'permit');
  return fields;
}

/* 轻量路由（/summary、/results 为兼容旧链接：分别指向问卷第三关与匹配结果页） */
function parseRoute() {
  const path = window.location.pathname;
  const match = path.match(/^\/policy-detail\/([^/]+)$/);
  if (match) return { name: 'detail', id: decodeURIComponent(match[1]) };
  if (path === '/quiz' || path === '/summary') return { name: 'quiz', jump: path === '/summary' ? 3 : 0 };
  if (path === '/results' || path === '/service') return { name: 'service' };
  if (path === '/guides') return { name: 'guides' };
  if (path === '/plan') return { name: 'plan' };
  return { name: 'home' };
}

function restoreProfile() {
  try {
    const raw = sessionStorage.getItem(PROFILE_KEY);
    if (!raw) return initial;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return initial;
    return { ...initial, ...parsed, goals: Array.isArray(parsed.goals) ? parsed.goals : [] };
  } catch { return initial; }
}
function restoreQuiz() {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(QUIZ_KEY));
    if (parsed && typeof parsed === 'object') return { level: [1,2,3].includes(parsed.level)?parsed.level:1, confirmed: Boolean(parsed.confirmed), matchedKey: typeof parsed.matchedKey==='string'?parsed.matchedKey:'' };
  } catch { /* 忽略损坏数据 */ }
  return { level: 1, confirmed: false, matchedKey: '' };
}

/* ---------- 表单控件（沿用现有交互，支持「不确定」；df=定位修改用的字段标识） ---------- */

function Choice({label,value,options,onChange,compact=false,highlight=false,df}) { return <div className={`field ${highlight?'field-brought':''}`} data-field={df||undefined}><div className="field-label">{label}{highlight&&<span className="brought-tag">✓ 已带入</span>}</div><div className={`choice-grid ${compact?'compact':''}`} role="group" aria-label={label}>{options.map(([v,t])=><button key={v} type="button" className={`choice ${value===v?'selected':''}`} aria-pressed={value===v} onClick={()=>onChange(v)}><span>{t}</span>{value===v&&<Check size={17} strokeWidth={2.5}/>}</button>)}</div></div>; }
function Select({label,value,options,onChange,highlight=false,df}) { return <label className={`field ${highlight?'field-brought':''}`} data-field={df||undefined}><span className="field-label">{label}{highlight&&<span className="brought-tag">✓ 已带入</span>}</span><span className="select-wrap"><select value={value} onChange={e=>onChange(e.target.value)}><option value="">请选择</option>{options.map(([v,t])=><option value={v} key={v}>{t}</option>)}</select><ChevronDown size={18}/></span></label>; }
function NationalitySelect({label,value,onChange,highlight=false,df}) {
  const option=n=>{const t=nationalityOptionText(n);return <option value={n.code} key={n.code}>{t}</option>;};
  return <label className={`field ${highlight?'field-brought':''}`} data-field={df||undefined}><span className="field-label">{label}{highlight&&<span className="brought-tag">✓ 已带入</span>}</span><span className="select-wrap"><select value={value} onChange={e=>onChange(e.target.value)}><option value="">请选择</option><optgroup label="国家 / 地区（ISO 3166-1）">{nationalities.map(option)}</optgroup><optgroup label="特殊情况">{nationalityExtras.map(option)}</optgroup></select><ChevronDown size={18}/></span></label>;
}
function DatePicker({label,value,onChange,help,placeholder='例如 2026-09-15',highlight=false,df}) {
  const [open,setOpen]=useState(false);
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
    <span className="input-wrap"><input type="text" readOnly aria-label={label} aria-expanded={open} value={value||''} placeholder={placeholder} onClick={()=>setOpen(o=>!o)}/><ChevronDown size={18}/></span>
    {open&&<div className="date-pop" role="dialog" aria-label="选择毕业日期">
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
function Header({onHome,showBack=false,onBack,onMatch,onPlan,current='home'}) { return <header className="site-header"><div className="header-inner"><button className="brand" onClick={onHome} aria-label="港策通首页"><span className="brand-mark"><span/></span><span>港策通</span></button><div className="header-right">{showBack?<button className="header-back" onClick={onBack}><ArrowLeft size={17}/> 返回</button>:null}<nav className="header-nav" aria-label="站内导航"><button className={`header-link ${current==='home'?'current':''}`} aria-current={current==='home'?'page':undefined} onClick={onHome}>首页</button><button className={`header-link ${current==='match'?'current':''}`} aria-current={current==='match'?'page':undefined} onClick={onMatch}>政策匹配</button><button className={`header-link ${current==='plan'?'current':''}`} aria-current={current==='plan'?'page':undefined} onClick={onPlan}>我的计划</button></nav></div></div></header>; }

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
      {mapError&&<div className="map-error" role="alert">条件映射暂时加载失败。<button type="button" onClick={onRetryMap}>重试</button></div>}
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
          </div>:<p className="map-body map-loading">正在加载对应关系…</p>}
        </details>;
      })}
    </div>}
  </div>;
}

/* ---------- 螺旋三步通关：可交互矢量路线（01 选择目标 → 02 填写个人情况 → 03 核对匹配结果） ---------- */

const SPIRAL_PATH = 'M 70 305 C 190 350 420 350 540 292 C 645 240 630 130 470 122 C 350 116 292 160 300 208 C 308 254 380 268 440 244 C 505 219 545 160 555 105';
const SPIRAL_NODES = [
  { n: 1, label: '选择目标', x: 70, y: 305, lx: 70, ly: 268 },
  { n: 2, label: '填写个人情况', x: 318, y: 216, lx: 356, ly: 196 },
  { n: 3, label: '核对匹配结果', x: 555, y: 105, lx: 590, ly: 70 }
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
  const doneLen = metrics && current > 1 ? metrics.nodeLens[Math.min(current, 3) - 1] : 0;
  const dotFrom = metrics && current >= 1 ? metrics.nodeLens[Math.min(current, 3) - 1] : 0;
  const dotTo = metrics && current < 3 ? metrics.nodeLens[current] : metrics?.total || 0;
  const dotFromPct = metrics ? (dotFrom / metrics.total) * 100 : 0;
  const dotToPct = metrics ? (dotTo / metrics.total) * 100 : 100;
  const justCompleted = progress >= current && progress > 1; /* 完成当前关后光点移动 */

  return <div className={`spiral-map ${reduceMotion?'no-anim':''}`} aria-label={`三步通关，进度 ${progress} / 3`}>
    <div className="spiral-progress">进度 <strong>{progress} / 3</strong></div>
    <svg viewBox="0 0 680 380" className="spiral-svg" role="img" aria-hidden="true">
      <path ref={pathRef} className="spiral-path-base" d={SPIRAL_PATH} fill="none"/>
      {metrics&&current>1&&<path className="spiral-path-done" d={SPIRAL_PATH} fill="none" style={{ strokeDasharray: `${doneLen} ${metrics.total+10}` }}/>}
      {metrics&&!reduceMotion&&justCompleted&&current<=3&&<circle className="spiral-dot" r="7" fill="#176555" style={{ offsetPath: `path('${SPIRAL_PATH}')`, '--dot-from': `${dotFromPct}%`, '--dot-to': `${dotToPct}%` }}/>}
      {SPIRAL_NODES.map((node,i)=><g key={node.n}
        className={`spiral-node ${node.n===current?'current':''} ${node.n<=progress?'done':''} ${node.n>unlocked?'locked':''}`}
        onClick={()=>onSelect(node.n)}
        role="button" tabIndex={0} aria-label={`第${node.n}关：${node.label}${node.n<=progress?'（已完成）':node.n===current?'（当前）':node.n>unlocked?'（未解锁）':''}`}
        onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();onSelect(node.n);}}}>
        <circle className="spiral-halo" cx={node.x} cy={node.y} r="26"/>
        <circle className="spiral-circle" cx={node.x} cy={node.y} r="19"/>
        {node.n<=progress
          ? <path className="spiral-check" d={`M ${node.x-8} ${node.y} l 5.5 6 l 11 -12`} fill="none"/>
          : <text className="spiral-num" x={node.x} y={node.y+6} textAnchor="middle">{String(node.n).padStart(2,'0')}</text>}
        <text className="spiral-label" x={node.lx} y={node.ly} textAnchor={node.n===3?'end':'middle'}>{node.label}</text>
        {node.n===current&&<text className="spiral-now" x={node.lx} y={node.ly+18} textAnchor={node.n===3?'end':'middle'}>当前关卡</text>}
        {i<2&&<line className="spiral-ellipsis" x1={node.lx+58} y1={node.ly-4} x2={node.lx+92} y2={node.ly-4}/>}
      </g>)}
    </svg>
    {lockedMsg&&<p className="spiral-lock-msg" role="status">{lockedMsg}</p>}
  </div>;
}

export default function App() {
  const [route,setRoute]=useState(parseRoute);
  const view=route.name;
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
  const [results,setResults]=useState([]);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState('');
  const [reduceMotion,setReduceMotion]=useState(()=>window.matchMedia?.('(prefers-reduced-motion: reduce)').matches||false);
  const [locateField,setLocateField]=useState(null); /* {step, field}：从匹配结果页定位到问卷字段 */
  const matchRef = useRef(null);
  const parseRef = useRef(null);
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
  useEffect(()=>{try{sessionStorage.setItem(PROFILE_KEY,JSON.stringify(profile));}catch{/* 隐私模式下忽略 */}},[profileKey]);
  useEffect(()=>{try{sessionStorage.setItem(QUIZ_KEY,JSON.stringify({level,confirmed,matchedKey}));}catch{/* 忽略 */}},[level,confirmed,matchedKey]);
  useEffect(()=>{window.scrollTo({top:0,behavior:reduceMotion?'auto':'smooth'});},[view,level]);
  useEffect(()=>{const onPop=()=>setRoute(parseRoute());window.addEventListener('popstate',onPop);return()=>window.removeEventListener('popstate',onPop);},[]);
  useEffect(()=>()=>{parseRef.current?.abort();},[]);
  useEffect(()=>{if(goalsData===null&&!mapError){getGoals().then(d=>setGoalsData(d)).catch(()=>setMapError(true));}},[goalsData,mapError]);
  /* 修改目标/资料导致关卡回退时，把视图收敛到已解锁范围；弹窗若指向未解锁关卡则关闭 */
  useEffect(()=>{if(level>unlocked)setLevel(unlocked);setOpenLevel(o=>o&&o>unlocked?null:o);},[unlocked]);
  /* /summary 旧链接 → 直接进入第三关弹窗（若已解锁） */
  useEffect(()=>{if(route.jump===3&&unlocked>=3){setLevel(3);setOpenLevel(3);}},[route.jump,unlocked]);
  /* 弹窗打开时：锁定页面滚动 + Escape 关闭 */
  useEffect(()=>{
    if(view!=='quiz'||!openLevel)return;
    const onKey=e=>{if(e.key==='Escape')setOpenLevel(null);};
    document.addEventListener('keydown',onKey);
    const prev=document.body.style.overflow;
    document.body.style.overflow='hidden';
    return()=>{document.removeEventListener('keydown',onKey);document.body.style.overflow=prev;};
  },[view,openLevel]);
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

  const navigate=(path)=>{window.history.pushState({},'',path);setRoute(parseRoute());};

  const update=(key,value)=>{setProfile(p=>({...p,[key]:value}));setFieldError('');};
  const toggleGoal=(id)=>{setProfile(p=>{
    const has=p.goals.includes(id);
    const goals=has?p.goals.filter(g=>g!==id):[...p.goals,id];
    /* 已答字段全部保留；派生结果在保存时由服务端重算清理 */
    return {...p,goals};
  });setFieldError('');};
  const goHome=()=>navigate('/');
  const openQuiz=(targetLevel=1)=>{setLockMsg('');setLevel(Math.max(1,Math.min(targetLevel,unlocked)));setOpenLevel(null);navigate('/quiz');}; /* 落地只显示路线图 */
  const openLevelModal=(n)=>{setFieldError('');setLockMsg('');setLevel(n);setOpenLevel(n);};
  const closeLevelModal=()=>setOpenLevel(null);
  const prevLevel=()=>openLevelModal(Math.max(1,(openLevel||level)-1));
  const back=()=>{setFieldError('');if(view==='detail'){window.history.back();return}if(view==='quiz'){if(openLevel){closeLevelModal();return}navigate('/');}else window.history.back();};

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
        try{ const saved=await saveMemory(profile,[],controller.signal); plan=saved?.memory?.plan||null; }catch{/* 保存失败仍可查看结果 */}
      }
      if(!plan){ const data=await computePlan(profile,controller.signal); if(controller.signal.aborted)return; plan=data?.plan||null; }
      setResults(plan?.policies||[]);
      setMatchedKey(JSON.stringify(profile));
    }catch(e){
      if(controller.signal.aborted)return;
      setError(e?.name==='TimeoutError'?'匹配超过 12 秒未完成，请重试。':'暂时无法完成匹配，请检查网络后重试。');
      setResults([]);
    }finally{
      if(matchRef.current===controller){matchRef.current=null;setLoading(false);}
    }
  },[loading,profile]);
  useEffect(()=>{if(view==='quiz'&&openLevel===3&&!results.length&&!loading&&!error)runMatch();},[view,openLevel]); /* 打开第三关弹窗自动核对 */

  const confirmReview=()=>{ if(loading||error||!results.length)return; setConfirmed(true); };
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
      const {parseDescription}=await import('./lib/api.js');
      const data=await parseDescription(text.trim(),controller.signal);
      if(controller.signal.aborted)return{ok:false,msg:'整理已取消。'};
      if(data.available===false)return{ok:false,msg:'整理功能当前不可用（未配置 AI 模型），请直接在问卷里填写。'};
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

  return <><Header onHome={goHome} showBack={view!=='home'&&view!=='plan'} onBack={back} onMatch={()=>openQuiz(level)} onPlan={()=>navigate('/plan')} current={view==='home'?'home':view==='plan'?'plan':'match'}/>
    {view==='home'&&<main className="home home-v3">
      <section className="home-hero">
        <div className="hero-eyebrow"><span className="hero-dash"/>香港政策导航<span className="hero-dash"/></div>
        <h1>看清政策，<br/><em>找到来港的方向。</em></h1>
        <button className="primary home-cta" onClick={()=>openQuiz(1)}>开始匹配 <ArrowRight size={20}/></button>
        <div className="hero-path" aria-label="流程：你的情况 → 适用政策 → 下一步">
          <span className="path-node"><i/>你的情况</span><span className="path-line"/><span className="path-node"><i/>适用政策</span><span className="path-line"/><span className="path-node"><i/>下一步</span>
        </div>
      </section>
      <section className="home-second">
        <h2>让复杂政策，变得更清楚</h2>
        <p>从了解条件，到看清下一步。</p>
      </section>
    </main>}

    {view==='quiz'&&<main className="quiz-spiral">
      <section className="spiral-area"><div className="spiral-inner">
        <h1 className="spiral-title">三步通关</h1>
        <p className="spiral-sub">点击任意关卡节点，在弹窗中完成这一关的问题；已完成的关卡随时可以回来修改。</p>
        <SpiralMap progress={progress} unlocked={unlocked} current={level} lockedMsg={lockMsg} onSelect={selectLevel} reduceMotion={reduceMotion}/>
        {openLevel!=null&&<div className="level-overlay" onMouseDown={e=>{if(e.target===e.currentTarget)closeLevelModal();}}>
          <div className={`level-modal ${level===1?'lv1':level===2?'lv2':'lv3'}`} key={level} role="dialog" aria-modal="true" aria-label={`第 ${level} 关 · ${LEVEL_NAMES[level]}`}>
            <div className="level-modal-head">
              <div className="lm-head-left">
                <p className="lm-eyebrow">STEP {level} / 3 · 第 {level} 关</p>
                <h2 className="lm-title">{LEVEL_NAMES[level]}</h2>
              </div>
              <div className="lm-head-right">
                <div className="lm-steps" aria-hidden="true">{[1,2,3].map(n=><span key={n} className={n<level?'lm-done':n===level?'lm-cur':''}>{n<level?'✓':n}</span>)}</div>
                <button className="lm-close" aria-label="关闭弹窗，回到路线图" onClick={closeLevelModal}>✕</button>
              </div>
            </div>
            <div className="level-modal-body">
            {level===1&&<>
              <GoalPicker
                selected={profile.goals}
                onToggle={toggleGoal}
                goalMap={goalsData?.goalMap}
                mapError={mapError}
                onRetryMap={()=>{setMapError(false);}}
              />
              <div className="bot-hint-line">
                <Sparkles size={16} aria-hidden="true"/>
                <p>懒得多填？点右下角 <b>AI 助手</b>，选「帮我整理」说一句「我在香港读硕士，今年毕业」——它会<b>帮你整理并填好问卷</b>，你确认即可。</p>
              </div>
              {fieldError&&<p className="inline-error" role="alert">{fieldError}</p>}
              <div className="form-actions">
                {level>1&&<button className="text-button" onClick={prevLevel}><ArrowLeft size={17}/> 上一关</button>}
                <button className="primary" onClick={finishLevel1}>{l1Done?'完成第 1 关，去填写个人情况':'选择目标后继续'} <ArrowRight size={18}/></button>
              </div>
            </>}
            {level===2&&<>{bringBanner}
              {l2Steps.map(s=><section key={s} className="quiz-section" data-step={s}>
                <h3 className="quiz-section-title">{stepTitle[s]}</h3>
                {stepSub[s]&&<p className="quiz-section-sub">{stepSub[s]}</p>}
                {s==='basics'&&<><Input label="你的年龄" df="age" value={profile.age} type="number" min="16" max="100" placeholder="例如 25" onChange={v=>update('age',v)} suffix="岁" highlight={h('age')}/><Select label="你目前在哪里？" df="location" value={profile.location} onChange={v=>update('location',v)} options={Object.entries(labels.location)} highlight={h('location')}/><Select label="你的居民身份" df="residency" value={profile.residency} onChange={v=>update('residency',v)} options={Object.entries(labels.residency)} highlight={h('residency')}/><NationalitySelect label="你的国籍 / 地区" df="nationality" value={profile.nationality} onChange={v=>update('nationality',v)} highlight={h('nationality')}/><Select label="你目前在香港的身份" df="hkStatus" value={profile.hkStatus} onChange={v=>update('hkStatus',v)} options={Object.entries(labels.hkStatus)} highlight={h('hkStatus')}/></>}
                {s==='study'&&<>{YesNoSlot('已获得香港院校录取吗？','admissionOffer',update,profile,h)}{profile.admissionOffer==='no'&&<p className="section-note accent-note">未获录取也没关系：提交后会生成「找学校／取得录取」前置任务，不会把你判为无路可走。</p>}{profile.admissionOffer==='yes'&&<>{YesNoSlot('你是否计划修读全日制或经过香港本地评审认可的本地专上课程？','eligibleCourse',update,profile,h,'本地专上课程指中学教育之后的高等教育课程，通常包括大学本科、硕士、博士、副学士、高级文凭等。')}{YesNoSlot('院校或个人可以担任在港保证人吗？','sponsor',update,profile,h)}{YesNoSlot('可提供学习期间的经济证明吗？','financialProof',update,profile,h)}</>}</>}
                {s==='graduate'&&<>{YesNoSlot('你曾持学生签证在香港修读课程吗？','nonLocalStudent',update,profile,h)}{profile.nonLocalStudent==='no'&&<p className="section-note accent-note">IANG 面向曾在港就读的非本地毕业生。可以先叠加「来港读书」目标，学业完成后自动衔接这一步。</p>}{profile.nonLocalStudent==='yes'&&<>{YesNoSlot('课程是否由香港认可院校开办，且全日制、经本地评审？','hkAccredited',update,profile,h)}{YesNoSlot('课程修业期是否不少于一个学年？','courseYear',update,profile,h)}<DatePicker label="毕业证书上的毕业日期" df="graduationDate" value={profile.graduationDate} onChange={v=>update('graduationDate',v)} help="点击日历选择日期，格式 YYYY-MM-DD；未毕业可以留空。" highlight={h('graduationDate')}/></>}</>}
                {s==='work'&&<>{YesNoSlot('已有香港雇主的聘用通知吗？','jobOffer',update,profile,h)}{profile.jobOffer==='no'&&<p className="section-note accent-note">还没有聘用是常见情况：可以继续推进求职，或在下一步选择核对高才通资格（申请时不要求先有香港聘用）。</p>}{profile.jobOffer==='no'&&(YesNoSlot('要不要顺便核对高才通 A／B／C 类资格？','exploreTalent',update,profile,h,null,Object.entries({yes:'要',no:'先不用'})))}{profile.jobOffer==='yes'&&<>{YesNoSlot('职位与你的学历或工作经验相关吗？','jobRelevant',update,profile,h)}{(profile.goals.includes('stay')||profile.nonLocalStudent==='yes')&&YesNoSlot('这份工作通常由学位持有人担任吗？','jobDegreeLevel',update,profile,h)}{YesNoSlot('薪酬福利达到香港同类职位市场水平吗？','marketSalary',update,profile,h)}{YesNoSlot('雇主能说明该职位不易由本地人担任吗？','localTalentGap',update,profile,h)}</>}<Input label="近五年累积工作经验" df="experienceYears" value={profile.experienceYears} type="number" min="0" max="50" placeholder="不确定可留空" onChange={v=>update('experienceYears',v)} suffix="年" highlight={h('experienceYears')}/></>}
                {s==='talent'&&<>{YesNoSlot('你的学士学位由高才通合资格大学颁授吗？','eligibleUniversity',update,profile,h)}{YesNoSlot('你的学士学位在近五年颁授吗？','recentBachelor',update,profile,h)}{YesNoSlot('你是香港全日制经本地评审学士课程的非本地毕业生吗？','hkBachelor',update,profile,h)}<Choice label="申请前一年的全年收入是否达到250万港元或等值外币？" df="income" value={profile.income} onChange={v=>update('income',v)} options={Object.entries(labels.income)} highlight={h('income')}/></>}
                {s==='permit'&&<><p className="section-note accent-note">你选择了「办理港澳通行证及签注」目标。该证件仅适用于内地中国居民；非内地居民凭旅行证件入境，无需办理。先核对证件情况，下一步要办的事会自动排进「我的计划」。</p>{profile.residency===''&&<p className="section-note">先在上面确认居民身份，这里按「内地居民」口径先作答。</p>}{profile.residency!=='nonmainland'&&<><Choice label="《往来港澳通行证》及签注，你的情况是？" df="permitHeld" value={profile.permitHeld} onChange={v=>{update('permitHeld',v);if(v!=='yes')update('permitEndorsement','');}} options={PERMIT_OPTIONS} highlight={h('permitHeld')}/>{profile.permitHeld==='yes'&&YesNoSlot('赴港签注当前有效吗？','permitEndorsement',update,profile,h,'签注有效指仍在有效期内且剩余次数足够本次使用。')}{profile.permitHeld==='no'&&<p className="section-note">可在「我的计划」中领取「申领往来港澳通行证」待办；办理规则以国家移民管理局官方要求为准。</p>}{profile.permitHeld==='na'&&<p className="section-note">已标记为不适用：凭有效旅行证件来港即可，后续不再提示证件核对。</p>}</>}</>}
              </section>)}
              <div className="bot-hint-line">
                <Sparkles size={16} aria-hidden="true"/>
                <p>填不动或拿不准？随时问右下角 <b>AI 助手</b>——它能<b>解释问题、帮你整理情况并填好答案</b>。</p>
              </div>
              {fieldError&&<p className="inline-error" role="alert">{fieldError}</p>}
              <div className="form-actions">
                <button className="text-button" onClick={prevLevel}><ArrowLeft size={17}/> 上一关</button>
                <button className="primary" onClick={finishLevel2}>{l2Done?'完成第 2 关，核对匹配结果':'填写完成后继续'} <ArrowRight size={18}/></button>
              </div>
            </>}
            {level===3&&<>
              {stale&&<div className="stale-banner" role="status"><span>个人情况已修改，下面的结果需要重新核对。</span><button className="primary sm" onClick={runMatch} disabled={loading}>{loading?'核对中':'重新核对'}</button></div>}
              <div className="summary-card">
                <details className="profile-fold" open>
                  <summary><span>个人情况摘要</span><ChevronDown size={18} aria-hidden="true"/></summary>
                  <div className="summary-goal">{profile.goals.length?profile.goals.map(id=>GOAL_NAME[id]).join('、'):'尚未选择目标'}<button className="summary-edit" onClick={()=>editField('goals')}>修改目标 <ChevronRight size={14}/></button></div>
                  <div className="summary-grid">{summaryFieldsV2(profile).filter(f=>f.step!=='goals').map(({key,value,step:target})=><button key={key} className="summary-item" onClick={()=>editField(target,key)}><span>{fieldNames[key]}</span><strong>{value}</strong><ChevronRight size={15}/></button>)}</div>
                </details>
              </div>
              {loading&&<div className="loading-list" aria-live="polite"><div className="spinner"/> 正在逐项核对政策条件…</div>}
              {error&&<div className="error-state" role="alert"><CircleHelp size={28}/><h2>暂时无法获取结果</h2><p>{error}</p><button className="primary" onClick={runMatch}>重试 <RotateCcw size={17}/></button></div>}
              {!loading&&!error&&results.length>0&&<div className="l3-results"><ResultList results={results} onDetail={(r)=>navigate('/policy-detail/'+encodeURIComponent(r.id))}/></div>}
              {!loading&&!error&&results.length===0&&<p className="exp-hint">还没有可展示的结果；点击「重新核对」获取。</p>}
              <div className="bot-hint-line">
                <Sparkles size={16} aria-hidden="true"/>
                <p>结果看不懂？问右下角 <b>AI 助手</b>：「这个结果是什么意思、下一步做什么」。</p>
              </div>
              {fieldError&&<p className="inline-error" role="alert">{fieldError}</p>}
              <div className="form-actions">
                <button className="text-button" onClick={prevLevel}><ArrowLeft size={17}/> 上一关</button>
                {!confirmed
                  ? <button className="primary" onClick={confirmReview} disabled={loading||error||!results.length}>{loading?'核对中…':'完成核对 ✓'}</button>
                  : <><span className="l3-done-note" role="status">✓ 已完成核对（流程完成，不代表符合政策或获批）</span><button className="primary" onClick={()=>navigate('/service')}>查看匹配结果 <ArrowRight size={18}/></button></>}
              </div>
            </>}
            </div>
          </div>
        </div>}
      </div></section>
    </main>}

    {view==='service'&&<ChunkBoundary><Suspense fallback={<main className="policy-page"><p className="detail-reason">正在打开匹配结果…</p></main>}><ServicePage profile={profile} onEditProfile={editField} onGoQuiz={()=>openQuiz(1)} onNavigate={navigate} onOpenChat={()=>setChatOpen(true)}/></Suspense></ChunkBoundary>}

    {view==='guides'&&<ChunkBoundary><Suspense fallback={<main className="policy-page"><p className="detail-reason">正在打开指南…</p></main>}><GuidesPage onNavigate={navigate}/></Suspense></ChunkBoundary>}

    {view==='plan'&&<ChunkBoundary><Suspense fallback={<main className="policy-page"><p className="detail-reason">正在打开我的计划…</p></main>}><PlanPage onNavigate={navigate}/></Suspense></ChunkBoundary>}

    {view==='detail'&&<ChunkBoundary><Suspense fallback={<main className="policy-page"><p className="detail-reason">正在打开详情…</p></main>}><PolicyDetail policyId={route.id} profile={profile} onSupplement={()=>editField('work','jobOffer')} onEdit={()=>openQuiz(3)} onNavigate={navigate}/></Suspense></ChunkBoundary>}

    {/* 全局浮动 AI 问答：默认收起，跨页面保留对话 */}
    <FloatingChat view={view} open={chatOpen} setOpen={setChatOpen} onDescribe={runDescribe}/>
  </>;
}

function YesNoSlot(label,key,update,profile,h,help,options){return <YesNo label={label} value={profile[key]} onChange={v=>update(key,v)} help={help} highlight={h(key)} options={options} df={key}/>;}

/* 结果卡片列表（第三关与匹配结果页共用一套数据结构：服务端 computePlan 四态核对） */
function ResultList({results,onDetail,children}) {
  const good=results.filter(r=>r.status!=='ineligible');const other=results.filter(r=>r.status==='ineligible');
  if(!good.length)return <div className="no-match"><div className="no-match-icon"><CircleHelp size={28}/></div><h2>暂时没有合适的路径</h2><p>当前收录的政策中，已填写的条件未形成初步符合或待确认结果。你可以修改资料，或查看下方逐项原因。</p><div className="no-match-list">{other.map(r=><PolicyCard key={r.id} result={r} onClick={()=>onDetail(r)}/>)}</div>{children}</div>;
  return <><div className="result-toolbar"><div><strong>{good.length} 条值得进一步查看</strong><span>按与你目标的相关性及条件状态排列</span></div></div><div className="result-list">{good.map((r,i)=><PolicyCard key={r.id} result={r} index={i} onClick={()=>onDetail(r)}/>)}</div>{other.length>0&&<details className="other-results"><summary>查看暂不符合的政策 <span>{other.length}</span><ChevronDown size={18}/></summary><div className="result-list">{other.map(r=><PolicyCard key={r.id} result={r} onClick={()=>onDetail(r)}/>)}</div></details>}{children}</>;
}

function PolicyCard({result,onClick,index=0}) {
  return <button className="policy-card" onClick={onClick} onPointerEnter={prefetchDetail} onFocus={prefetchDetail} style={{animationDelay:`${index*70}ms`}}><div className="policy-card-main"><span className="policy-category">{result.category}</span><h3>{result.name}</h3><p>{result.reason}</p></div><div className="policy-card-side"><span className={`status ${result.status}`}><i>{statusIcon[result.status]}</i>{statusText[result.status]}</span><span className="detail-link">查看详情 <ArrowRight size={17}/></span></div></button>;
}

/* 分包加载失败时给出可点的恢复入口 */
class ChunkBoundary extends React.Component {
  constructor(props){ super(props); this.state={failed:false}; }
  static getDerivedStateFromError(){ return {failed:true}; }
  render(){
    if(!this.state.failed) return this.props.children;
    return <main className="policy-page"><p className="detail-reason">页面模块没有加载成功，通常是页面版本已更新。刷新后即可继续。</p><p><button className="primary" onClick={()=>{const s=location.search;location.replace(location.pathname+s+(s?'&':'?')+'v='+Date.now())}}>刷新页面</button></p></main>;
  }
}

/* ---------- 全局 AI 政策问答：右侧中部浮动 bot（默认收起、可拖动）+ 聊天弹窗，跨页面保留对话 ---------- */

const HOME_SAMPLES = ['我可以申请哪些来港政策？', 'IANG 和高才通有什么区别？'];
const HOME_WELCOME = '你好，我是港策通小助手。想了解哪项政策？也可以直接说说你的情况。';
const PAGE_NAMES = { home: '首页', quiz: '三步通关', service: '匹配结果', guides: '来港生活指南', detail: '政策详情', plan: '我的计划' };
const CONFIRM_NOTE = '助手只回答问题；修改填写内容或添加待办前，会先征求你的确认，不会替你直接改动。';
const CHAT_KEY = 'gct.chat.v1';
const BOT_POS_KEY = 'gct.bot.pos.v1';
const BOT_HINT_KEY = 'gct.bot.hint.v1';
const FAB_SIZE = 64;
const WRAP_W_ESTIMATE = 136; /* 手柄+菜单+圆钮的估算总宽，挂载后按实测修正 */

function loadBotPos() {
  try {
    const p = JSON.parse(localStorage.getItem(BOT_POS_KEY));
    if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) return { x: p.x, y: p.y };
  } catch { /* 忽略损坏数据 */ }
  return null;
}
/* 默认位置：视口右侧中部，避开底部主要按钮与选项（右侧留白按整组宽度计算） */
function defaultBotPos(vw, vh, wrapW) {
  return { x: vw - 24 - wrapW, y: Math.round((vh - FAB_SIZE) / 2) };
}
function clampBotPos(x, y, vw, vh, wrapW) {
  const m = 8;
  return { x: Math.min(Math.max(x, m), Math.max(m, vw - wrapW - m)), y: Math.min(Math.max(y, m), Math.max(m, vh - FAB_SIZE - m)) };
}

function FloatingChat({ view, open, setOpen, onDescribe }) {
  const [aiOk,setAiOk]=useState('checking');
  /* 对话持久化（sessionStorage）：切换页面、刷新后都保留 */
  const [messages,setMessages]=useState(()=>{
    try{
      const arr=JSON.parse(sessionStorage.getItem(CHAT_KEY));
      if(Array.isArray(arr)&&arr.length)return arr;
    }catch{/* 忽略损坏数据 */}
    return [{role:'ai',text:HOME_WELCOME}];
  });
  const [chatInput,setChatInput]=useState('');
  const [chatBusy,setChatBusy]=useState(false);
  const [chatError,setChatError]=useState('');
  /* 「帮我整理」模式：一句话描述 → AI 提取 → 填好问卷并弹出对应关卡让用户确认 */
  const [describeMode,setDescribeMode]=useState(false);
  const [botPos,setBotPos]=useState(loadBotPos);
  const [viewport,setViewport]=useState(()=>({w:window.innerWidth,h:window.innerHeight}));
  const [dragging,setDragging]=useState(false);
  const [menuOpen,setMenuOpen]=useState(false);
  const [showHint,setShowHint]=useState(()=>{try{return !localStorage.getItem(BOT_HINT_KEY);}catch{return false;}});
  const wrapRef=useRef(null);
  const [wrapW,setWrapW]=useState(WRAP_W_ESTIMATE);
  const listRef=useRef(null);
  const abortRef=useRef(null);
  const dragRef=useRef(null);
  const prevView=useRef(view);
  useEffect(()=>{
    aiStatus().then(s=>setAiOk(s.available?'ready':'unavailable')).catch(()=>setAiOk('unavailable'));
    const onResize=()=>setViewport({w:window.innerWidth,h:window.innerHeight});
    window.addEventListener('resize',onResize);
    return()=>{abortRef.current?.abort();window.removeEventListener('resize',onResize);};
  },[]);
  /* 按实测宽度修正定位（手柄+菜单+圆钮整组宽度随端变化） */
  useEffect(()=>{
    const w=wrapRef.current?.getBoundingClientRect?.().width;
    if(Number.isFinite(w)&&w>0)setWrapW(Math.ceil(w));
  },[viewport.w]);
  /* 窗口缩放后自动修正位置，不允许拖到屏幕外 */
  useEffect(()=>{setBotPos(p=>p?clampBotPos(p.x,p.y,viewport.w,viewport.h,wrapW):p);},[viewport.w,viewport.h,wrapW]);
  /* 页面切换：保留对话并插入提示，避免混淆政策语境 */
  useEffect(()=>{
    if(prevView.current===view)return;
    const from=prevView.current;
    prevView.current=view;
    setMessages(m=> m.length>1 ? [...m,{role:'sys',text:`已从「${PAGE_NAMES[from]}」切换到「${PAGE_NAMES[view]}」。AI 会结合当前页面内容回答；不同政策的条件与结论互相独立，请注意语境。`}] : m);
  },[view]);
  useEffect(()=>{if(open&&listRef.current)listRef.current.scrollTop=listRef.current.scrollHeight;},[messages,open,chatBusy]);
  useEffect(()=>{try{sessionStorage.setItem(CHAT_KEY,JSON.stringify(messages.slice(-60)));}catch{/* 隐私模式下忽略 */}},[messages]);
  useEffect(()=>{if(!menuOpen)return;const onDoc=()=>setMenuOpen(false);document.addEventListener('mousedown',onDoc);return()=>document.removeEventListener('mousedown',onDoc);},[menuOpen]);
  const consumeHint=()=>{try{localStorage.setItem(BOT_HINT_KEY,'1');}catch{}setShowHint(false);};
  const ask=async(preset)=>{
    const text=typeof preset==='string'?preset:chatInput;
    if(!text.trim()||chatBusy)return;
    if(typeof preset!=='string')setChatInput('');
    abortRef.current?.abort();
    const controller=new AbortController();
    abortRef.current=controller;
    setChatBusy(true);setChatError('');
    setMessages(m=>[...m,{role:'user',text},{role:'ai',text:''}]);
    try{
      const result=await chatStream({
        kind:'general',question:text,signal:controller.signal,
        onDelta:chunk=>setMessages(m=>{const c=[...m];c[c.length-1]={role:'ai',text:c[c.length-1].text+chunk};return c;})
      });
      if(controller.signal.aborted)return;
      if(result.available===false){
        setMessages(m=>m.slice(0,-1));
        setChatError('AI 模型暂未接通，聊天不可用。政策匹配与浏览不受影响——这里不会用固定回复冒充真实 AI。');
      }
    }catch(e){
      if(controller.signal.aborted)return;
      setMessages(m=>m.slice(0,-1));
      setChatError((e?.message||'回答中断')+'，请重试。');
    }finally{
      if(abortRef.current===controller){abortRef.current=null;setChatBusy(false);}
    }
  };
  /* 「帮我整理」发送：不走问答流，直接调用资料提取并回填问卷 */
  const sendDescribe=async()=>{
    const text=chatInput;
    if(!text.trim()||chatBusy)return;
    setChatInput('');setChatError('');
    setMessages(m=>[...m,{role:'user',text},{role:'ai',text:''}]);
    setChatBusy(true);
    try{
      const r=await onDescribe(text);
      setMessages(m=>{const c=[...m];c[c.length-1]={role:'ai',text:r?.msg||'整理完成。'};return c;});
      if(r?.ok)setDescribeMode(false);
    }catch(e){
      setMessages(m=>{const c=[...m];c[c.length-1]={role:'ai',text:'整理失败，请重试，或直接在问卷里填写。'};return c;});
    }finally{
      setChatBusy(false);
    }
  };
  const onSend=()=>describeMode?sendDescribe():ask();

  /* ----- 可拖动 bot：区分拖动与点击，位置持久化并限制在可视区域内 ----- */
  const defPos=defaultBotPos(viewport.w,viewport.h,wrapW);
  const fabPos=botPos||defPos;
  const customPos=!!botPos;
  const mobile=viewport.w<=680;
  const resetPos=()=>{try{localStorage.removeItem(BOT_POS_KEY);}catch{}setBotPos(null);setMenuOpen(false);};
  const onFabPointerDown=(e)=>{
    if(e.button!==0||e.pointerType==='touch')return; /* 触屏不做拖动，点击直达 */
    const start=botPos||defPos;
    dragRef.current={sx:e.clientX,sy:e.clientY,ox:start.x,oy:start.y,moved:false};
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onFabPointerMove=(e)=>{
    const d=dragRef.current;if(!d)return;
    const dx=e.clientX-d.sx,dy=e.clientY-d.sy;
    if(!d.moved&&Math.hypot(dx,dy)<6)return;
    if(!d.moved){d.moved=true;setDragging(true);consumeHint();setMenuOpen(false);}
    setBotPos(clampBotPos(d.ox+dx,d.oy+dy,viewport.w,viewport.h,wrapW));
  };
  const onFabPointerUp=()=>{
    const d=dragRef.current;dragRef.current=null;
    setDragging(false);
    if(!d)return;
    if(d.moved){
      setBotPos(p=>{const c=clampBotPos(p.x,p.y,viewport.w,viewport.h,wrapW);try{localStorage.setItem(BOT_POS_KEY,JSON.stringify(c));}catch{}return c;});
    }else{
      consumeHint();
      setOpen(o=>!o);
    }
  };

  /* 聊天弹窗按 bot 所在位置自动选择展开方向，输入框和关闭按钮不超出屏幕 */
  let popupStyle;
  if(!mobile){
    const h=Math.min(540,viewport.h-130),w=Math.min(380,viewport.w-28);
    let left=fabPos.x+FAB_SIZE+14;
    if(left+w>viewport.w-8)left=fabPos.x-w-14;
    left=Math.min(Math.max(left,8),Math.max(8,viewport.w-w-8));
    let top=fabPos.y+FAB_SIZE-h;
    if(top<8)top=fabPos.y+FAB_SIZE+14;
    top=Math.min(Math.max(top,8),Math.max(8,viewport.h-h-8));
    popupStyle={left,top,right:'auto',bottom:'auto',width:w,height:h};
  }
  return <>
    {open&&<section className="home-chat" style={popupStyle} role="dialog" aria-label="AI 政策问答">
      <div className="home-chat-head">
        <span className="home-chat-bot" aria-hidden="true"><Bot size={20}/></span>
        <div><strong>AI 政策问答</strong><span>当前页面：{PAGE_NAMES[view]||'首页'}{view==='detail'?'（结合该政策内容回答）':''}</span></div>
        <button className="home-chat-close" aria-label="关闭问答" onClick={()=>setOpen(false)}>×</button>
      </div>
      <div className="home-chat-list" ref={listRef} aria-live="polite">
        {messages.map((m,i)=><div key={i} className={`chat-msg ${m.role}`}>{m.text||(m.role==='ai'?'…':'')}</div>)}
      </div>
      {aiOk==='unavailable'&&<p className="home-chat-note" role="note">AI 模型暂未接通，聊天暂不可用；政策匹配与浏览不受影响。这里不会用固定回复冒充真实 AI。</p>}
      {aiOk!=='unavailable'&&<div className="home-chat-samples">
        {HOME_SAMPLES.map(q=><button key={q} disabled={chatBusy} onClick={()=>ask(q)}>{q}<ArrowRight size={14} aria-hidden="true"/></button>)}
      </div>}
      <div className="chat-quick-row">
        <button className={describeMode?'on':''} onClick={()=>{setDescribeMode(d=>!d);setChatInput('');setChatError('');}}>
          <Sparkles size={14} aria-hidden="true"/>{describeMode?'退出整理模式':'✨ 帮我整理：一句话描述，我帮你填问卷'}
        </button>
      </div>
      <div className="home-chat-input">
        <input value={chatInput} onChange={e=>setChatInput(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();onSend();}}} aria-label={describeMode?'描述你的情况':'输入你的问题'} placeholder={describeMode?'用一句话描述你的情况，如：我在香港读硕士，今年毕业':aiOk==='unavailable'?'当前不可用':aiOk==='checking'?'正在连接 AI…':'输入你的问题…'} disabled={(!describeMode&&aiOk!=='ready')||chatBusy}/>
        <button aria-label="发送" onClick={onSend} disabled={(!describeMode&&aiOk!=='ready')||chatBusy||!chatInput.trim()}>{chatBusy?'…':'➤'}</button>
      </div>
      <p className="home-chat-foot">回答供初步参考 · 政策以官方为准<br/><span className="foot-confirm">{CONFIRM_NOTE}</span></p>
      {chatError&&<p className="inline-error home-chat-error" role="alert">{chatError}</p>}
    </section>}
    <div ref={wrapRef} className={`home-fab-wrap ${dragging?'dragging':''}`} style={{left:fabPos.x,top:fabPos.y}}>
      {showHint&&!open&&<span className="fab-hint" aria-hidden="true">按住拖动 · 点击提问</span>}
      <button className="fab-side fab-drag-handle" aria-label="拖动调整 AI 入口位置" title="按住拖动调整位置"
        onPointerDown={onFabPointerDown} onPointerMove={onFabPointerMove} onPointerUp={onFabPointerUp} onPointerCancel={onFabPointerUp}>
        <GripHorizontal size={14}/>
      </button>
      <button className="fab-side fab-menu" aria-label="更多选项" aria-expanded={menuOpen} title="更多选项" onClick={(e)=>{e.stopPropagation();setMenuOpen(o=>!o);}}>
        <MoreVertical size={15}/>
      </button>
      {menuOpen&&<div className="fab-menu-pop" role="menu">
        <button role="menuitem" disabled={!customPos} onClick={resetPos}><RotateCcw size={14}/> 恢复默认位置</button>
        <button role="menuitem" onClick={()=>{setMenuOpen(false);setOpen(o=>!o);}}><Bot size={14}/> {open?'收起 AI 问答':'打开 AI 问答'}</button>
      </div>}
      <button className="home-fab" aria-label={open?'收起 AI 政策问答':'打开 AI 政策问答'} aria-expanded={open}
        onPointerDown={onFabPointerDown} onPointerMove={onFabPointerMove} onPointerUp={onFabPointerUp} onPointerCancel={onFabPointerUp}><Bot size={30}/></button>
    </div>
  </>;
}
