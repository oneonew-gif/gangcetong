import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Bot, Check, ChevronDown, ChevronRight, CircleHelp, GripHorizontal, RotateCcw, Sparkles } from 'lucide-react';
import { initial, GOALS, GOAL_NAME, labels, statusText, statusIcon, stepTitle, stepSub, buildSteps, validate, stepDone, fieldNames, intentToGoals } from './lib/constants.js';
import { nationalities, nationalityExtras, nationalityOptionText } from '../shared/nationalities.js';
import { aiStatus, chatStream, getGoals, saveMemory, computePlan } from './lib/api.js';
import { getSessionId } from './lib/session.js';
import { nationalityLabel } from '../shared/nationalities.js';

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
    : (labels.yesNo[p[k]] || '');
  return keys.map(k => [name[k] || k, val(k)]).filter(([, v]) => v);
}

/* 总结页字段（v2 问卷体系）：value 为空则不显示；step 指回对应问卷步骤 */
function summaryFieldsV2(p){
  const yn=v=>labels.yesNo[v]||'';
  const fields=[];
  const add=(key,value,step)=>{ if(value) fields.push({key,value,step}); };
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
  add('permitHeld',yn(p.permitHeld),'permit');
  add('permitEndorsement',yn(p.permitEndorsement),'permit');
  add('travelFirstVisit',yn(p.travelFirstVisit),'travel');
  add('travelDays',p.travelDays!==''?`${p.travelDays} 天`:'','travel');
  return fields;
}

/* 轻量路由 */
function parseRoute() {
  const path = window.location.pathname;
  const match = path.match(/^\/policy-detail\/([^/]+)$/);
  if (match) return { name: 'detail', id: decodeURIComponent(match[1]) };
  if (path === '/quiz') return { name: 'quiz' };
  if (path === '/summary') return { name: 'summary' };
  if (path === '/results') return { name: 'results' };
  if (path === '/service') return { name: 'service' };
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

/* ---------- 表单控件（沿用现有交互，支持「不确定」） ---------- */

function Choice({label,value,options,onChange,compact=false,highlight=false}) { return <div className={`field ${highlight?'field-brought':''}`}><div className="field-label">{label}{highlight&&<span className="brought-tag">✓ 已带入</span>}</div><div className={`choice-grid ${compact?'compact':''}`} role="group" aria-label={label}>{options.map(([v,t])=><button key={v} type="button" className={`choice ${value===v?'selected':''}`} aria-pressed={value===v} onClick={()=>onChange(v)}><span>{t}</span>{value===v&&<Check size={17} strokeWidth={2.5}/>}</button>)}</div></div>; }
function Select({label,value,options,onChange,highlight=false}) { return <label className={`field ${highlight?'field-brought':''}`}><span className="field-label">{label}{highlight&&<span className="brought-tag">✓ 已带入</span>}</span><span className="select-wrap"><select value={value} onChange={e=>onChange(e.target.value)}><option value="">请选择</option>{options.map(([v,t])=><option value={v} key={v}>{t}</option>)}</select><ChevronDown size={18}/></span></label>; }
function NationalitySelect({label,value,onChange,highlight=false}) {
  const option=n=>{const t=nationalityOptionText(n);return <option value={n.code} key={n.code}>{t}</option>;};
  return <label className={`field ${highlight?'field-brought':''}`}><span className="field-label">{label}{highlight&&<span className="brought-tag">✓ 已带入</span>}</span><span className="select-wrap"><select value={value} onChange={e=>onChange(e.target.value)}><option value="">请选择</option><optgroup label="国家 / 地区（ISO 3166-1）">{nationalities.map(option)}</optgroup><optgroup label="特殊情况">{nationalityExtras.map(option)}</optgroup></select><ChevronDown size={18}/></span></label>;
}
function DatePicker({label,value,onChange,help,placeholder='例如 2026-09-15',highlight=false}) {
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
  return <div className={`field date-field ${highlight?'field-brought':''}`} ref={wrapRef}>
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
function Input({label,value,onChange,type='text',placeholder='',min,max,suffix,inputMode,highlight=false}) { return <label className={`field ${highlight?'field-brought':''}`}><span className="field-label">{label}{highlight&&<span className="brought-tag">✓ 已带入</span>}</span><span className="input-wrap"><input type={type} inputMode={inputMode} value={value} min={min} max={max} placeholder={placeholder} onChange={e=>onChange(e.target.value)}/>{suffix&&<span>{suffix}</span>}</span></label>; }
function YesNo({label,value,onChange,help,highlight=false,options}) { return <div><Choice label={label} value={value} onChange={onChange} options={options||Object.entries(labels.yesNo)} compact highlight={highlight}/>{help&&<p className="field-help">{help}</p>}</div>; }
function Header({onHome,showBack=false,onBack,onMatch,onPlan,current='home'}) { return <header className="site-header"><div className="header-inner"><button className="brand" onClick={onHome} aria-label="港策通首页"><span className="brand-mark"><span/></span><span>港策通</span></button><div className="header-right">{showBack?<button className="header-back" onClick={onBack}><ArrowLeft size={17}/> 返回</button>:null}<nav className="header-nav" aria-label="站内导航"><button className={`header-link ${current==='home'?'current':''}`} aria-current={current==='home'?'page':undefined} onClick={onHome}>首页</button><button className={`header-link ${current==='match'?'current':''}`} aria-current={current==='match'?'page':undefined} onClick={onMatch}>政策匹配</button><button className={`header-link ${current==='plan'?'current':''}`} aria-current={current==='plan'?'page':undefined} onClick={onPlan}>我的计划</button></nav></div></div></header>; }

/* ---------- 目标多选 + 目标-条件映射（问卷第一问） ---------- */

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

export default function App() {
  const [route,setRoute]=useState(parseRoute);
  const view=route.name;
  const [profile,setProfile]=useState(restoreProfile);
  const [step,setStep]=useState(0);
  const [visited,setVisited]=useState(0);
  const [describe,setDescribe]=useState('');
  const [parseState,setParseState]=useState({loading:false,error:''});
  const [brought,setBrought]=useState(null);
  const [goalsData,setGoalsData]=useState(null);
  const [mapError,setMapError]=useState(false);
  const [saving,setSaving]=useState(false);
  const [fieldError,setFieldError]=useState('');
  const [chatOpen,setChatOpen]=useState(false);
  const [results,setResults]=useState([]);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState('');
  const matchRef = useRef(null);
  const parseRef = useRef(null);
  const steps=useMemo(()=>buildSteps(profile),[profile]);
  const current=steps[step]||steps[steps.length-1];

  useEffect(()=>{
    if(window.__gctBoot)window.__gctBoot.mounted=true;
    document.documentElement.setAttribute('data-ready','1');
    document.getElementById('gct-boot-bar')?.remove();
  },[]);
  useEffect(()=>{try{sessionStorage.setItem(PROFILE_KEY,JSON.stringify(profile));}catch{/* 隐私模式下忽略 */}},[profile]);
  useEffect(()=>{window.scrollTo({top:0,behavior:'smooth'});},[view,step]);
  useEffect(()=>{const onPop=()=>setRoute(parseRoute());window.addEventListener('popstate',onPop);return()=>window.removeEventListener('popstate',onPop);},[]);
  useEffect(()=>()=>{parseRef.current?.abort();},[]);
  useEffect(()=>{if(goalsData===null&&!mapError){getGoals().then(d=>setGoalsData(d)).catch(()=>setMapError(true));}},[goalsData,mapError]);

  const navigate=(path)=>{window.history.pushState({},'',path);setRoute(parseRoute());};

  const update=(key,value)=>{setProfile(p=>({...p,[key]:value}));setFieldError('');};
  const toggleGoal=(id)=>{setProfile(p=>{
    const has=p.goals.includes(id);
    const goals=has?p.goals.filter(g=>g!==id):[...p.goals,id];
    /* 增删目标只改变步骤结构；已答字段全部保留，派生结果在保存时由服务端重算清理 */
    return {...p,goals};
  });setFieldError('');};
  const goHome=()=>navigate('/');
  const startQuiz=()=>{setBrought(null);setStep(0);setVisited(0);setError('');navigate('/quiz');};
  const back=()=>{setFieldError('');if(view==='detail'){window.history.back();return}if(view==='results'){navigate('/summary');return}if(view==='summary'){navigate('/quiz');setStep(steps.length-1);return}if(view==='quiz'){if(step>0){setStep(step-1);}else navigate('/');}else window.history.back();};
  const edit=(target)=>{const idx=steps.indexOf(target);setStep(idx>=0?idx:0);setVisited(idx>=0?idx:0);setBrought(null);navigate('/quiz');};
  const editFromService=(targetStep)=>{setBrought(null);const s=buildSteps(profile);const idx=s.indexOf(targetStep);setStep(idx>=0?idx:0);setVisited(idx>=0?idx:0);navigate('/quiz');};
  const next=()=>{
    const validation=validate(current,profile);
    if(validation){setFieldError(validation);return}
    setFieldError('');
    const nv=Math.max(visited,step+1);
    if(step<steps.length-1){setVisited(nv);setStep(step+1);}
  };
  const submitQuiz=()=>{
    const validation=validate(current,profile);
    if(validation){setFieldError(validation);return}
    const incomplete=steps.findIndex(s=>!stepDone(s,profile));
    if(incomplete>=0){setVisited(Math.max(visited,incomplete));setStep(incomplete);setFieldError('这一步还有未回答的问题，完成后即可提交。');return;}
    setFieldError('');
    navigate('/summary');
  };

  /* 查看匹配结果：先保存服务端个人记忆（失败不阻塞浏览），再取政策核对结果 */
  const match=useCallback(async()=>{
    if(loading)return;
    matchRef.current?.abort();
    const controller=new AbortController();
    matchRef.current=controller;
    setLoading(true);setError('');navigate('/results');
    try{
      let plan=null;
      if(getSessionId()){
        try{ const saved=await saveMemory(profile,[],controller.signal); plan=saved?.memory?.plan||null; }catch{/* 保存失败仍可查看结果 */}
      }
      if(!plan){ const data=await computePlan(profile,controller.signal); if(controller.signal.aborted)return; plan=data?.plan||null; }
      setResults(plan?.policies||[]);
    }catch(e){
      if(controller.signal.aborted)return;
      setError(e?.name==='TimeoutError'?'匹配超过 12 秒未完成，请重试。':'暂时无法完成匹配，请检查网络后重试。');
      setResults([]);
    }finally{
      if(matchRef.current===controller){matchRef.current=null;setLoading(false);}
    }
  },[loading,profile]);

  /* 「帮我整理」：服务端 AI 提取 → 合并 → 落到第一个未完成步骤 */
  const parse=async()=>{
    if(parseState.loading)return;
    if(!describe.trim()){setParseState({loading:false,error:'先写下你的情况。'});return}
    parseRef.current?.abort();
    const controller=new AbortController();
    parseRef.current=controller;
    setParseState({loading:true,error:''});
    try{
      const {parseDescription}=await import('./lib/api.js');
      const data=await parseDescription(describe,controller.signal);
      if(controller.signal.aborted)return;
      if(data.available===false){
        setParseState({loading:false,error:'整理功能当前不可用（未配置 AI 模型），请直接填写问卷。'});
        return;
      }
      const extracted=data.extracted||{};
      const keys=Object.keys(extracted);
      const merged={...profile,...extracted};
      if(extracted.intent&&!merged.goals.length)merged.goals=intentToGoals(extracted.intent);
      setBrought(keys.length?{keys,items:broughtItems(keys,merged),ok:true}:null);
      setProfile(p=>({...p,...merged}));
      const newSteps=buildSteps(merged);
      const target=newSteps.findIndex(s=>!stepDone(s,merged));
      setVisited(target<0?newSteps.length-1:Math.max(0,target));
      setStep(target<0?newSteps.length-1:Math.max(0,target));
      setParseState({loading:false,error:''});
      if(target<0){navigate('/summary');}
      else navigate('/quiz');
    }catch(e){
      if(controller.signal.aborted)return;
      setParseState({loading:false,error:e?.message==='未能可靠提取资料，请手动填写'?e.message:'提取失败，请直接填写问卷。'});
    }finally{
      if(parseRef.current===controller)parseRef.current=null;
    }
  };
  /* 保存记忆失败不阻塞浏览流程：提示后仍可进服务页（空态） */
  const h=k=>!!(brought&&brought.ok&&brought.keys.includes(k));
  const bringBanner=brought&&(brought.ok
    ?<div className="bring-banner" role="status"><p className="bring-main">{brought.items.length?`✓ 已根据你的描述带入 ${brought.items.length} 项：${brought.items.map(([n,v])=>`${n} · ${v}`).join('、')}`:`✓ 已根据你的描述带入（见下方绿色高亮字段）`}</p><p className="bring-sub">其余问题从下面继续，答完即可生成你的计划</p></div>
    :<div className="bring-banner none" role="status"><p className="bring-main">未能从描述中提取到足够信息，请直接填写</p><p className="bring-sub">答完即可生成你的计划</p></div>);

  /* 目标增删在问卷第一问（GoalPicker）完成，无需独立侧栏导航 */

  return <><Header onHome={goHome} showBack={view!=='home'&&view!=='plan'} onBack={back} onMatch={startQuiz} onPlan={()=>navigate('/plan')} current={view==='home'?'home':view==='plan'?'plan':'match'}/>
    {view==='home'&&<main className="home home-v3">
      <section className="home-hero">
        <div className="hero-eyebrow"><span className="hero-dash"/>香港政策导航<span className="hero-dash"/></div>
        <h1>看清政策，<br/><em>找到来港的方向。</em></h1>
        <button className="primary home-cta" onClick={startQuiz}>开始匹配 <ArrowRight size={20}/></button>
        <div className="hero-path" aria-label="流程：你的情况 → 适用政策 → 下一步">
          <span className="path-node"><i/>你的情况</span><span className="path-line"/><span className="path-node"><i/>适用政策</span><span className="path-line"/><span className="path-node"><i/>下一步</span>
        </div>
      </section>
      <section className="home-second">
        <h2>让复杂政策，变得更清楚</h2>
        <p>从了解条件，到看清下一步。</p>
      </section>
    </main>}

    {view==='quiz'&&<main className="flow-layout quiz-single">
      <section className="form-area"><div className="form-inner">
        <h2 className="mobile-title">{stepTitle[current]}</h2>
        {stepSub[current]&&<p className="mobile-sub">{stepSub[current]}</p>}
        {bringBanner}
        <div className="step-content" key={current}>
          {current==='goals'&&<><GoalPicker
            selected={profile.goals}
            onToggle={toggleGoal}
            goalMap={goalsData?.goalMap}
            mapError={mapError}
            onRetryMap={()=>{setMapError(false);}}
          /><section className="describe-section describe-quiz">
            <div><Sparkles size={18}/><span>也可以用自己的话描述情况（帮我整理）</span></div>
            <div className="describe-row"><input aria-label="描述你的情况" value={describe} onChange={e=>setDescribe(e.target.value)} placeholder="例如：我在香港读硕士，今年毕业，还没有拿到工作邀请"/><button onClick={parse} disabled={parseState.loading}>{parseState.loading?'整理中':'帮我整理'}</button></div>
            {parseState.error&&<p className="inline-error" role="alert">{parseState.error}</p>}
          </section></>}
          {current==='basics'&&<><Input label="你的年龄" value={profile.age} type="number" min="16" max="100" placeholder="例如 25" onChange={v=>update('age',v)} suffix="岁" highlight={h('age')}/><Select label="你目前在哪里？" value={profile.location} onChange={v=>update('location',v)} options={Object.entries(labels.location)} highlight={h('location')}/><Select label="你的居民身份" value={profile.residency} onChange={v=>update('residency',v)} options={Object.entries(labels.residency)} highlight={h('residency')}/><NationalitySelect label="你的国籍 / 地区" value={profile.nationality} onChange={v=>update('nationality',v)} highlight={h('nationality')}/><Select label="你目前在香港的身份" value={profile.hkStatus} onChange={v=>update('hkStatus',v)} options={Object.entries(labels.hkStatus)} highlight={h('hkStatus')}/></>}
          {current==='study'&&<>{YesNoSlot('已获得香港院校录取吗？','admissionOffer',update,profile,h)}{profile.admissionOffer==='no'&&<p className="section-note accent-note">未获录取也没关系：提交后会生成「找学校／取得录取」前置任务，不会把你判为无路可走。</p>}{profile.admissionOffer==='yes'&&<>{YesNoSlot('你是否计划修读全日制或经过香港本地评审认可的本地专上课程？','eligibleCourse',update,profile,h,'本地专上课程指中学教育之后的高等教育课程，通常包括大学本科、硕士、博士、副学士、高级文凭等。')}{YesNoSlot('院校或个人可以担任在港保证人吗？','sponsor',update,profile,h)}{YesNoSlot('可提供学习期间的经济证明吗？','financialProof',update,profile,h)}</>}</>}
          {current==='graduate'&&<>{YesNoSlot('你曾持学生签证在香港修读课程吗？','nonLocalStudent',update,profile,h)}{profile.nonLocalStudent==='no'&&<p className="section-note accent-note">IANG 面向曾在港就读的非本地毕业生。可以先叠加「来港读书」目标，学业完成后自动衔接这一步。</p>}{profile.nonLocalStudent==='yes'&&<>{YesNoSlot('课程是否由香港认可院校开办，且全日制、经本地评审？','hkAccredited',update,profile,h)}{YesNoSlot('课程修业期是否不少于一个学年？','courseYear',update,profile,h)}<DatePicker label="毕业证书上的毕业日期" value={profile.graduationDate} onChange={v=>update('graduationDate',v)} help="点击日历选择日期，格式 YYYY-MM-DD；未毕业可以留空。" highlight={h('graduationDate')}/></>}</>}
          {current==='work'&&<>{YesNoSlot('已有香港雇主的聘用通知吗？','jobOffer',update,profile,h)}{profile.jobOffer==='no'&&<p className="section-note accent-note">还没有聘用是常见情况：可以继续推进求职，或在下一步选择核对高才通资格（申请时不要求先有香港聘用）。</p>}{profile.jobOffer==='no'&&(YesNoSlot('要不要顺便核对高才通 A／B／C 类资格？','exploreTalent',update,profile,h,null,Object.entries({yes:'要',no:'先不用'})))}{profile.jobOffer==='yes'&&<>{YesNoSlot('职位与你的学历或工作经验相关吗？','jobRelevant',update,profile,h)}{(profile.goals.includes('stay')||profile.nonLocalStudent==='yes')&&YesNoSlot('这份工作通常由学位持有人担任吗？','jobDegreeLevel',update,profile,h)}{YesNoSlot('薪酬福利达到香港同类职位市场水平吗？','marketSalary',update,profile,h)}{YesNoSlot('雇主能说明该职位不易由本地人担任吗？','localTalentGap',update,profile,h)}</>}<Input label="近五年累积工作经验" value={profile.experienceYears} type="number" min="0" max="50" placeholder="不确定可留空" onChange={v=>update('experienceYears',v)} suffix="年" highlight={h('experienceYears')}/></>}
          {current==='talent'&&<><div className="section-note accent-note">高才通申请时不要求先有香港聘用。这里核对 A／B／C 类线索。</div>{YesNoSlot('你的学士学位由高才通合资格大学颁授吗？','eligibleUniversity',update,profile,h)}{YesNoSlot('你的学士学位在近五年颁授吗？','recentBachelor',update,profile,h)}{YesNoSlot('你是香港全日制经本地评审学士课程的非本地毕业生吗？','hkBachelor',update,profile,h)}<Choice label="申请前一年的全年收入是否达到250万港元或等值外币？" value={profile.income} onChange={v=>update('income',v)} options={Object.entries(labels.income)} highlight={h('income')}/></>}
          {current==='permit'&&<><p className="section-note accent-note">港澳通行证及签注仅适用于内地中国居民；非内地居民凭旅行证件入境，无需办理。</p>{profile.residency==='unknown'&&<p className="section-note">先在基础信息里确认居民身份，这里按「内地居民」口径先作答，提交后系统会按你的身份复核。</p>}{YesNoSlot('你已有《往来港澳通行证》吗？','permitHeld',update,profile,h)}{profile.permitHeld==='yes'&&YesNoSlot('赴港签注当前有效吗？','permitEndorsement',update,profile,h,'签注有效指仍在有效期内且剩余次数足够本次使用。')}</>}
          {current==='travel'&&<><div className="section-note accent-note">旅行问题与就学、就业问题分开，不影响其他目标的答案。</div>{YesNoSlot('这是你第一次来香港吗？','travelFirstVisit',update,profile,h)}<Input label="计划停留天数" value={profile.travelDays} type="number" min="1" max="365" placeholder="不确定可留空" onChange={v=>update('travelDays',v)} suffix="天"/></>}
        </div>
        {fieldError&&<p className="inline-error" role="alert">{fieldError}</p>}
        <div className="form-actions">
          <button className="text-button" onClick={back}><ArrowLeft size={17}/> 上一步</button>
          {step<steps.length-1?<button className="primary" onClick={next}>继续 <ArrowRight size={18}/></button>:<button className="primary" onClick={submitQuiz}>确认个人情况 <ArrowRight size={18}/></button>}
        </div>
      </div></section>
    </main>}

    {view==='summary'&&<main className="summary-page">
      <div className="page-intro"><h1>这些情况准确吗？</h1></div>
      <div className="summary-card">
        <div className="summary-head"><span>个人情况</span><button onClick={goHome}>修改目标 <ChevronRight size={16}/></button></div>
        {brought&&brought.ok&&<div className="bring-banner summary-bring"><p className="bring-main">{brought.items.length?`✓ 已根据你的描述带入全部 ${brought.items.length} 项：${brought.items.map(([n,v])=>`${n} · ${v}`).join('、')}`:`✓ 已根据你的描述带入全部 ${brought.keys.length} 项`}</p><p className="bring-sub">确认无误即可查看匹配结果</p></div>}
        <div className="summary-main">
          <div className="summary-goal">{profile.goals.length?profile.goals.map(id=>GOAL_NAME[id]).join('、'):'尚未选择目标'}</div>
          <div className="summary-grid">{summaryFieldsV2(profile).map(({key,value,step:target})=><button key={key} className="summary-item" onClick={()=>edit(target)}><span>{fieldNames[key]}</span><strong>{value}</strong><ChevronRight size={15}/></button>)}</div>
        </div>
      </div>
      <div className="summary-actions"><button className="text-button" onClick={back}><ArrowLeft size={17}/> 返回修改</button><button className="primary" onClick={match} disabled={loading}>{loading?'核对中':'查看匹配结果'} <ArrowRight size={18}/></button></div>
    </main>}

    {view==='results'&&<main className="results-page">
      <div className="results-top">
        <div><span className="small-kicker">你的政策导航</span><h1>{!loading&&!error&&(results.length===0||results.every(r=>r.status==='ineligible'))?<>先看清原因，<br/>再找下一步。</>:<>值得看的路径，<br/>在这里。</>}</h1></div>
        <div className="profile-pill"><span>{profile.goals.length?profile.goals.map(id=>GOAL_NAME[id]).join('、'):'来港探索'}</span><button onClick={()=>navigate('/summary')}>修改个人情况 <ChevronRight size={16}/></button></div>
      </div>
      {loading&&<div className="loading-list" aria-live="polite"><div className="spinner"/> 正在逐项核对政策条件…</div>}
      {error&&<div className="error-state" role="alert"><CircleHelp size={28}/><h2>暂时无法获取结果</h2><p>{error}</p><button className="primary" onClick={match}>重试 <RotateCcw size={17}/></button></div>}
      {!loading&&!error&&<Results results={results} onDetail={(r)=>navigate('/policy-detail/'+encodeURIComponent(r.id))} onEdit={()=>navigate('/summary')} onRematch={match}/>}
      {!loading&&!error&&<div className="results-bottom service-entry"><span>需要待办、提醒与 AI 追问？</span><button className="primary" onClick={()=>navigate('/service')}>进入我的服务页 <ArrowRight size={17}/></button></div>}
    </main>}

    {view==='service'&&<ChunkBoundary><Suspense fallback={<main className="policy-page"><p className="detail-reason">正在打开服务页…</p></main>}><ServicePage profile={profile} onEditProfile={(target)=>editFromService(target)} onGoQuiz={()=>{setBrought(null);setStep(0);setVisited(0);navigate('/quiz');}} onNavigate={navigate} onOpenChat={()=>setChatOpen(true)}/></Suspense></ChunkBoundary>}

    {view==='guides'&&<ChunkBoundary><Suspense fallback={<main className="policy-page"><p className="detail-reason">正在打开指南…</p></main>}><GuidesPage onNavigate={navigate}/></Suspense></ChunkBoundary>}

    {view==='plan'&&<ChunkBoundary><Suspense fallback={<main className="policy-page"><p className="detail-reason">正在打开我的计划…</p></main>}><PlanPage onNavigate={navigate}/></Suspense></ChunkBoundary>}

    {view==='detail'&&<ChunkBoundary><Suspense fallback={<main className="policy-page"><p className="detail-reason">正在打开详情…</p></main>}><PolicyDetail policyId={route.id} profile={profile} onSupplement={()=>editFromService('talent')} onEdit={()=>navigate('/summary')} onNavigate={navigate}/></Suspense></ChunkBoundary>}

    {/* 全局浮动 AI 问答：默认收起，跨页面保留对话 */}
    <FloatingChat view={view} open={chatOpen} setOpen={setChatOpen}/>
  </>;
}

/* ---------- 全局 AI 政策问答：右下角浮动 bot（默认收起）+ 聊天弹窗，跨页面保留对话 ---------- */

const HOME_SAMPLES = ['我可以申请哪些来港政策？', 'IANG 和高才通有什么区别？'];
const HOME_WELCOME = '你好，我是港策通小助手。想了解哪项政策？也可以直接说说你的情况。';
const PAGE_NAMES = { home: '首页', quiz: '问卷', summary: '确认页', results: '结果页', service: '服务页', guides: '来港生活指南', detail: '政策详情', plan: '我的计划' };
const CONFIRM_NOTE = '助手只回答问题；修改填写内容或添加待办前，会先征求你的确认，不会替你直接改动。';
const CHAT_KEY = 'gct.chat.v1';
const BOT_POS_KEY = 'gct.bot.pos.v1';
const BOT_HINT_KEY = 'gct.bot.hint.v1';
const FAB_SIZE = 56;

function loadBotPos() {
  try {
    const p = JSON.parse(localStorage.getItem(BOT_POS_KEY));
    if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) return { x: p.x, y: p.y };
  } catch { /* 忽略损坏数据 */ }
  return null;
}
function clampBotPos(x, y, vw, vh) {
  const m = 8;
  return { x: Math.min(Math.max(x, m), Math.max(m, vw - FAB_SIZE - m)), y: Math.min(Math.max(y, m), Math.max(m, vh - FAB_SIZE - m)) };
}

function FloatingChat({ view, open, setOpen }) {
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
  const [botPos,setBotPos]=useState(loadBotPos);
  const [viewport,setViewport]=useState(()=>({w:window.innerWidth,h:window.innerHeight}));
  const [dragging,setDragging]=useState(false);
  const [showHint,setShowHint]=useState(()=>{try{return !localStorage.getItem(BOT_HINT_KEY);}catch{return false;}});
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
  /* 窗口缩放后自动修正位置，不允许拖到屏幕外 */
  useEffect(()=>{setBotPos(p=>p?clampBotPos(p.x,p.y,viewport.w,viewport.h):p);},[viewport.w,viewport.h]);
  /* 页面切换：保留对话并插入提示，避免混淆政策语境 */
  useEffect(()=>{
    if(prevView.current===view)return;
    const from=prevView.current;
    prevView.current=view;
    setMessages(m=> m.length>1 ? [...m,{role:'sys',text:`已从「${PAGE_NAMES[from]}」切换到「${PAGE_NAMES[view]}」。AI 会结合当前页面内容回答；不同政策的条件与结论互相独立，请注意语境。`}] : m);
  },[view]);
  useEffect(()=>{if(open&&listRef.current)listRef.current.scrollTop=listRef.current.scrollHeight;},[messages,open,chatBusy]);
  useEffect(()=>{try{sessionStorage.setItem(CHAT_KEY,JSON.stringify(messages.slice(-60)));}catch{/* 隐私模式下忽略 */}},[messages]);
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

  /* ----- 可拖动 bot：区分拖动与点击，位置持久化并限制在可视区域内 ----- */
  const fabPos=botPos||{x:viewport.w-26-FAB_SIZE,y:viewport.h-26-FAB_SIZE};
  const customPos=!!botPos;
  const mobile=viewport.w<=680;
  const resetPos=(e)=>{e.stopPropagation();try{localStorage.removeItem(BOT_POS_KEY);}catch{}setBotPos(null);};
  const onFabPointerDown=(e)=>{
    if(e.button!==0||e.pointerType==='touch')return; /* 触屏不做拖动，点击直达 */
    const start=botPos||{x:viewport.w-26-FAB_SIZE,y:viewport.h-26-FAB_SIZE};
    dragRef.current={sx:e.clientX,sy:e.clientY,ox:start.x,oy:start.y,moved:false};
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onFabPointerMove=(e)=>{
    const d=dragRef.current;if(!d)return;
    const dx=e.clientX-d.sx,dy=e.clientY-d.sy;
    if(!d.moved&&Math.hypot(dx,dy)<6)return;
    if(!d.moved){d.moved=true;setDragging(true);consumeHint();}
    setBotPos(clampBotPos(d.ox+dx,d.oy+dy,viewport.w,viewport.h));
  };
  const onFabPointerUp=()=>{
    const d=dragRef.current;dragRef.current=null;
    setDragging(false);
    if(!d)return;
    if(d.moved){
      setBotPos(p=>{const c=clampBotPos(p.x,p.y,viewport.w,viewport.h);try{localStorage.setItem(BOT_POS_KEY,JSON.stringify(c));}catch{}return c;});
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
  /* 问卷/确认页底部有「上一步 / 继续 / 提交」按钮：默认位置的 bot 与弹窗整体抬高避让；自定义位置尊重用户选择 */
  const raised=view==='quiz'||view==='summary';
  const raisedCls=!customPos&&raised?'raised':'';
  return <>
    {open&&<section className={`home-chat ${raisedCls}`} style={popupStyle} role="dialog" aria-label="AI 政策问答">
      <div className="home-chat-head">
        <span className="home-chat-bot" aria-hidden="true"><Bot size={20}/></span>
        <div><strong>AI 政策问答</strong><span>当前页面：{PAGE_NAMES[view]||'首页'}{view==='detail'?'（结合该政策内容回答）':''}</span></div>
        {customPos&&<button className="home-chat-reset" aria-label="恢复默认位置" title="恢复默认位置" onClick={resetPos}><RotateCcw size={15}/></button>}
        <button className="home-chat-close" aria-label="关闭问答" onClick={()=>setOpen(false)}>×</button>
      </div>
      <div className="home-chat-list" ref={listRef} aria-live="polite">
        {messages.map((m,i)=><div key={i} className={`chat-msg ${m.role}`}>{m.text||(m.role==='ai'?'…':'')}</div>)}
      </div>
      {aiOk==='unavailable'&&<p className="home-chat-note" role="note">AI 模型暂未接通，聊天暂不可用；政策匹配与浏览不受影响。这里不会用固定回复冒充真实 AI。</p>}
      {aiOk!=='unavailable'&&<div className="home-chat-samples">
        {HOME_SAMPLES.map(q=><button key={q} disabled={chatBusy} onClick={()=>ask(q)}>{q}<ArrowRight size={14} aria-hidden="true"/></button>)}
      </div>}
      <div className="home-chat-input">
        <input value={chatInput} onChange={e=>setChatInput(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();ask();}}} aria-label="输入你的问题" placeholder={aiOk==='unavailable'?'当前不可用':aiOk==='checking'?'正在连接 AI…':'输入你的问题…'} disabled={aiOk!=='ready'||chatBusy}/>
        <button aria-label="发送" onClick={()=>ask()} disabled={aiOk!=='ready'||chatBusy||!chatInput.trim()}>{chatBusy?'…':'➤'}</button>
      </div>
      <p className="home-chat-foot">回答供初步参考 · 政策以官方为准<br/><span className="foot-confirm">{CONFIRM_NOTE}</span></p>
      {chatError&&<p className="inline-error home-chat-error" role="alert">{chatError}</p>}
    </section>}
    <div className={`home-fab-wrap ${raisedCls} ${dragging?'dragging':''}`} style={customPos?{left:fabPos.x,top:fabPos.y,right:'auto',bottom:'auto'}:undefined}>
      {showHint&&!open&&<span className="fab-hint" aria-hidden="true">按住拖动 · 点击提问</span>}
      <button className="fab-side fab-drag-handle" aria-label="拖动调整 AI 入口位置" title="按住拖动调整位置"
        onPointerDown={onFabPointerDown} onPointerMove={onFabPointerMove} onPointerUp={onFabPointerUp} onPointerCancel={onFabPointerUp}>
        <GripHorizontal size={14}/>
      </button>
      {customPos&&!open&&<button className="fab-side fab-reset" aria-label="恢复默认位置" title="恢复默认位置" onClick={resetPos}><RotateCcw size={13}/></button>}
      <button className="home-fab" aria-label={open?'收起 AI 政策问答':'打开 AI 政策问答'} aria-expanded={open}
        onPointerDown={onFabPointerDown} onPointerMove={onFabPointerMove} onPointerUp={onFabPointerUp} onPointerCancel={onFabPointerUp}><Bot size={27}/></button>
    </div>
  </>;
}

/* YesNo 快捷包装：label/help/highlight 传参 */
function YesNoSlot(label,key,update,profile,h,help,options){return <YesNo label={label} value={profile[key]} onChange={v=>update(key,v)} help={help} highlight={h(key)} options={options}/>;}

/* 分包加载失败时给出可点的恢复入口 */
class ChunkBoundary extends React.Component {
  constructor(props){ super(props); this.state={failed:false}; }
  static getDerivedStateFromError(){ return {failed:true}; }
  render(){
    if(!this.state.failed) return this.props.children;
    return <main className="policy-page"><p className="detail-reason">页面模块没有加载成功，通常是页面版本已更新。刷新后即可继续。</p><p><button className="primary" onClick={()=>{const s=location.search;location.replace(location.pathname+s+(s?'&':'?')+'v='+Date.now())}}>刷新页面</button></p></main>;
  }
}

/* ---------- 结果页（沿用原版布局；数据来自服务端 computePlan 四态核对） ---------- */

function Results({results,onDetail,onEdit,onRematch}) {
  const good=results.filter(r=>r.status!=='ineligible');const other=results.filter(r=>r.status==='ineligible');
  if(!good.length)return <div className="no-match"><div className="no-match-icon"><CircleHelp size={28}/></div><h2>暂时没有合适的路径</h2><p>当前收录的政策中，已填写的条件未形成初步符合或待确认结果。你可以修改资料，或查看下方逐项原因。</p><button className="primary" onClick={onEdit}>修改个人情况 <ArrowRight size={18}/></button><div className="no-match-list">{other.map(r=><PolicyCard key={r.id} result={r} onClick={()=>onDetail(r)}/>)}</div></div>;
  return <><div className="result-toolbar"><div><strong>{good.length} 条值得进一步查看</strong><span>按与你目标的相关性及条件状态排列</span></div><button onClick={onRematch}><RotateCcw size={16}/> 重新匹配</button></div><div className="result-list">{good.map((r,i)=><PolicyCard key={r.id} result={r} index={i} onClick={()=>onDetail(r)}/>)}</div>{other.length>0&&<details className="other-results"><summary>查看暂不符合的政策 <span>{other.length}</span><ChevronDown size={18}/></summary><div className="result-list">{other.map(r=><PolicyCard key={r.id} result={r} onClick={()=>onDetail(r)}/>)}</div></details>}</>;
}

function PolicyCard({result,onClick,index=0}) {
  return <button className="policy-card" onClick={onClick} onPointerEnter={prefetchDetail} onFocus={prefetchDetail} style={{animationDelay:`${index*70}ms`}}><div className="policy-card-main"><span className="policy-category">{result.category}</span><h3>{result.name}</h3><p>{result.reason}</p></div><div className="policy-card-side"><span className={`status ${result.status}`}><i>{statusIcon[result.status]}</i>{statusText[result.status]}</span><span className="detail-link">查看详情 <ArrowRight size={17}/></span></div></button>;
}
