import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, ChevronDown, ChevronRight, CircleHelp, RotateCcw, Sparkles } from 'lucide-react';
import { initial, labels, statusText, statusIcon, stepTitle, stepSub, stepsFor, validate, summaryFields, fieldNames } from './lib/constants.js';
import { nationalities, nationalityExtras, nationalityOptionText } from '../shared/nationalities.js';
import { matchPolicies } from './lib/api.js';

/* 政策详情 + AI 追问是典型非首屏模块：拆成独立 chunk，打开抽屉时才加载 */
const PolicyDetail = lazy(() => import('./PolicyDetail.jsx'));
/* 悬停/聚焦时预热，消除点击后的加载空档 */
let detailPrefetched = false;
function prefetchDetail() {
  if (detailPrefetched) return;
  detailPrefetched = true;
  import('./PolicyDetail.jsx').catch(() => { detailPrefetched = false; });
}

const PROFILE_KEY = 'gct.profile.v1';

/* 「帮我整理」带入项的可读文案：目标/数值字段用专属标签，其余 yes/no 走统一映射；国籍在下拉里高亮、文本里省略 */
function broughtItems(keys, p) {
  const name = { intent: '目标', ...fieldNames };
  const val = k => k === 'intent' ? (labels.intent[p.intent] || '')
    : k === 'age' ? (p.age !== '' ? `${p.age} 岁` : '')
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

/* 判断某步骤是否已全部作答：用于「帮我整理」后直接落在第一个未完成步骤（必填口径与 validate 一致，可选项不算缺口） */
function stepDone(step, p) {
  if (step === 'intent') return !!p.intent;
  if (step === 'basics') return !!(p.location && p.residency && p.nationality && p.hkStatus);
  if (step === 'study') return !!(p.admissionOffer && p.eligibleCourse && p.sponsor && p.financialProof);
  if (step === 'education') return !!(p.education && p.nonLocalStudent);
  if (step === 'graduate') return !!(p.hkAccredited && p.courseYear);
  if (step === 'work') {
    if (!p.jobOffer) return false;
    if (p.jobOffer !== 'yes') return true;
    const need = [p.jobRelevant, p.marketSalary, p.localTalentGap];
    if (p.intent === 'stay' || p.nonLocalStudent === 'yes') need.push(p.jobDegreeLevel);
    return need.every(Boolean);
  }
  if (step === 'talent') return !!(p.eligibleUniversity && p.recentBachelor && p.hkBachelor && p.income);
  return true;
}

/* 轻量路由：History API + popstate，不引第三方依赖；详情页地址 /policy-detail/:id，浏览器前进后退与刷新均可直达 */
function parseRoute() {
  const path = window.location.pathname;
  const match = path.match(/^\/policy-detail\/([^/]+)$/);
  if (match) return { name: 'detail', id: decodeURIComponent(match[1]) };
  if (path === '/quiz') return { name: 'quiz' };
  if (path === '/summary') return { name: 'summary' };
  if (path === '/results') return { name: 'results' };
  return { name: 'home' };
}

function restoreProfile() {
  try {
    const raw = sessionStorage.getItem(PROFILE_KEY);
    if (!raw) return initial;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return initial;
    return { ...initial, ...parsed };
  } catch { return initial; }
}

function Choice({label,value,options,onChange,compact=false,highlight=false}) { return <div className={`field ${highlight?'field-brought':''}`}><div className="field-label">{label}{highlight&&<span className="brought-tag">✓ 已带入</span>}</div><div className={`choice-grid ${compact?'compact':''}`} role="group" aria-label={label}>{options.map(([v,t])=><button key={v} type="button" className={`choice ${value===v?'selected':''}`} aria-pressed={value===v} onClick={()=>onChange(v)}><span>{t}</span>{value===v&&<Check size={17} strokeWidth={2.5}/>}</button>)}</div></div>; }
function Select({label,value,options,onChange,highlight=false}) { return <label className={`field ${highlight?'field-brought':''}`}><span className="field-label">{label}{highlight&&<span className="brought-tag">✓ 已带入</span>}</span><span className="select-wrap"><select value={value} onChange={e=>onChange(e.target.value)}><option value="">请选择</option>{options.map(([v,t])=><option value={v} key={v}>{t}</option>)}</select><ChevronDown size={18}/></span></label>; }
/* 正式国籍/地区下拉：ISO 3166-1 全量条目按两位代码排序，特殊选项单独分组 */
function NationalitySelect({label,value,onChange,highlight=false}) {
  const option=n=>{const t=nationalityOptionText(n);return <option value={n.code} key={n.code}>{t}</option>;};
  return <label className={`field ${highlight?'field-brought':''}`}><span className="field-label">{label}{highlight&&<span className="brought-tag">✓ 已带入</span>}</span><span className="select-wrap"><select value={value} onChange={e=>onChange(e.target.value)}><option value="">请选择</option><optgroup label="国家 / 地区（ISO 3166-1）">{nationalities.map(option)}</optgroup><optgroup label="特殊情况">{nationalityExtras.map(option)}</optgroup></select><ChevronDown size={18}/></span></label>;
}
/* 毕业日期选择器：日历弹层，可自由切换年月，过去/今天/未来均可选，格式统一 YYYY-MM-DD */
function DatePicker({label,value,onChange,help,placeholder='例如 2026-09-15',highlight=false}) {
  const [open,setOpen]=useState(false);
  const wrapRef=useRef(null);
  const valid=/^\d{4}-\d{2}-\d{2}$/.test(value||'');
  const selected=valid?value:'';
  const [view,setView]=useState(()=>{const now=new Date();const base=selected?selected.split('-').map(Number):[now.getFullYear(),now.getMonth()];return {y:base[0],m:base[1]};});
  useEffect(()=>{if(open&&selected){const [y,m]=selected.split('-').map(Number);setView({y,m});}},[open]);
  useEffect(()=>{if(!open)return;const onDoc=e=>{if(wrapRef.current&&!wrapRef.current.contains(e.target))setOpen(false);};const onKey=e=>{if(e.key==='Escape')setOpen(false);};document.addEventListener('mousedown',onDoc);document.addEventListener('keydown',onKey);return()=>{document.removeEventListener('mousedown',onDoc);document.removeEventListener('keydown',onKey);};},[open]);
  const pad=n=>String(n).padStart(2,'0');
  const iso=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
  const todayIso=iso(new Date());
  const moveMonth=delta=>setView(v=>{const d=new Date(v.y,v.m+delta,1);return {y:d.getFullYear(),m:d.getMonth()};});
  const firstWeekday=(new Date(view.y,view.m,1).getDay()+6)%7;/* 周一为第一列 */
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
function YesNo({label,value,onChange,help,highlight=false}) { return <div><Choice label={label} value={value} onChange={onChange} options={Object.entries(labels.yesNo)} compact highlight={highlight}/>{help&&<p className="field-help">{help}</p>}</div>; }
function Header({onHome,showBack=false,onBack}) { return <header className="site-header"><div className="header-inner"><button className="brand" onClick={onHome} aria-label="港策通首页"><span className="brand-mark"><span/></span><span>港策通</span></button><div className="header-right"><span className="header-caption">找到适合你的来港路径</span>{showBack&&<button className="header-back" onClick={onBack}><ArrowLeft size={17}/> 返回</button>}</div></div></header>; }

export default function App() {
  const [route,setRoute]=useState(parseRoute);
  const view=route.name;
  const [profile,setProfile]=useState(restoreProfile);
  const [step,setStep]=useState(0);
  const [results,setResults]=useState([]);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState('');
  const [fieldError,setFieldError]=useState('');
  const [describe,setDescribe]=useState('');
  const [parseState,setParseState]=useState({loading:false,error:''});
  /* 「帮我整理」带入记录：keys 高亮字段、items 横幅文案、ok=false 表示一条都没提取到 */
  const [brought,setBrought]=useState(null);
  const matchRef = useRef(null);
  const parseRef = useRef(null);
  const steps=useMemo(()=>stepsFor(profile),[profile]);
  const current=steps[step]||steps[steps.length-1];

  /* 通知启动看门狗：React 已接管，静态骨架不再是唯一可交互层 */
  useEffect(()=>{
    if(window.__gctBoot)window.__gctBoot.mounted=true;
    document.documentElement.setAttribute('data-ready','1');
    document.getElementById('gct-boot-bar')?.remove();
  },[]);
  /* 首屏不发起任何探测请求：AI 模型目录在用户真正用到时才加载 */
  /* 问卷状态保留：仅存在本标签页会话，关闭即清 */
  useEffect(()=>{try{sessionStorage.setItem(PROFILE_KEY,JSON.stringify(profile));}catch{/* 隐私模式下忽略 */}},[profile]);
  useEffect(()=>{window.scrollTo({top:0,behavior:'smooth'});},[view,step]);
  useEffect(()=>{const onPop=()=>setRoute(parseRoute());window.addEventListener('popstate',onPop);return()=>window.removeEventListener('popstate',onPop);},[]);
  useEffect(()=>()=>{matchRef.current?.abort();parseRef.current?.abort();},[]);

  const navigate=(path)=>{window.history.pushState({},'',path);setRoute(parseRoute());};

  const update=(key,value)=>{setProfile(p=>({...p,[key]:value}));setFieldError('');};
  const start=(intent='')=>{setProfile(p=>({...p,intent:intent||p.intent}));setStep(intent?1:0);setBrought(null);navigate('/quiz');setError('');};
  const goHome=()=>navigate('/');
  const back=()=>{setFieldError('');if(view==='detail'){window.history.back();return}if(view==='results'){navigate('/summary');setStep(steps.length-1);return}if(view==='summary'){navigate('/quiz');setStep(steps.length-1);return}if(view==='quiz'){if(step>0)setStep(step-1);else navigate('/');}};
  const next=()=>{const validation=validate(current,profile);if(validation){setFieldError(validation);return}setFieldError('');if(step<steps.length-1)setStep(step+1);else navigate('/summary');};

  /* 提交后才计算：取消过时请求 + 拦截重复提交 + 超时反馈 */
  const match=useCallback(async()=>{
    if (loading) return;
    matchRef.current?.abort();
    const controller=new AbortController();
    matchRef.current=controller;
    setLoading(true);setError('');navigate('/results');
    try{
      const data=await matchPolicies(profile,controller.signal);
      if(controller.signal.aborted)return;
      setResults(data.results||[]);
    }catch(e){
      if(controller.signal.aborted)return;
      setError(e?.name==='TimeoutError'?'匹配超过 12 秒未完成，请重试。':'暂时无法完成匹配，请检查网络后重试。');
      setResults([]);
    }finally{
      if(matchRef.current===controller){matchRef.current=null;setLoading(false);}
    }
  },[loading,profile]);

  /* AI 模块按需加载：只在用户真正用到时才下载 SDK 与提示词 */
  const prefetchAi=()=>{ import('./lib/ai.js').catch(()=>{}); };
  const parse=async()=>{
    if(parseState.loading)return;
    if(!describe.trim()){setParseState({loading:false,error:'先写下你的情况。'});return}
    parseRef.current?.abort();
    const controller=new AbortController();
    parseRef.current=controller;
    setParseState({loading:true,error:''});
    try{
      const { parseProfileFromText }=await import('./lib/ai.js');
      const extracted=await parseProfileFromText(describe,controller.signal);
      if(controller.signal.aborted)return;
      /* 方案A：合并提取结果后进问卷续答——落在第一个还有未答项的步骤；只有全部提取齐才直达总结页 */
      const merged={...profile,...extracted};
      const keys=Object.keys(extracted);
      setBrought({keys,items:broughtItems(keys,merged),ok:keys.length>0});
      setProfile(p=>({...p,...extracted}));
      if(!keys.length){setStep(0);navigate('/quiz');}
      else{
        const target=stepsFor(merged).findIndex(s=>!stepDone(s,merged));
        if(target<0)navigate('/summary');else{setStep(target);navigate('/quiz');}
      }
      setParseState({loading:false,error:''});
    }catch(e){
      if(controller.signal.aborted)return;
      setParseState({loading:false,error:e?.message||'提取失败'});
    }finally{
      if(parseRef.current===controller)parseRef.current=null;
    }
  };
  const edit=(target)=>{const idx=steps.indexOf(target);setStep(Math.max(0,idx));setBrought(null);navigate('/quiz');};
  const supplement=()=>{const nextProfile={...profile,exploreTalent:true};setProfile(nextProfile);setStep(stepsFor(nextProfile).indexOf('talent'));setBrought(null);navigate('/quiz');};
  /* 当前字段是否由描述带入（用于绿色高亮） */
  const h=k=>!!(brought&&brought.ok&&brought.keys.includes(k));
  const bringBanner=brought&&(brought.ok
    ?<div className="bring-banner" role="status"><p className="bring-main">{brought.items.length?`✓ 已根据你的描述带入 ${brought.items.length} 项：${brought.items.map(([n,v])=>`${n} · ${v}`).join('、')}`:`✓ 已根据你的描述带入 ${brought.keys.length} 项（见下方绿色高亮字段）`}</p><p className="bring-sub">其余问题从下面继续，答完即可查看匹配结果</p></div>
    :<div className="bring-banner none" role="status"><p className="bring-main">未能从描述中提取到足够信息，请直接填写</p><p className="bring-sub">答完即可核对适用政策</p></div>);

  return <><Header onHome={goHome} showBack={view!=='home'} onBack={back}/>    {view==='home'&&<main className="home"><div className="home-grid"><section className="home-copy"><div className="eyebrow"><span className="eyebrow-line"/> 香港政策导航</div><h1>看清政策，<br/><em>找到来港的方向。</em></h1><button className="primary home-cta" onClick={()=>start()}>开始匹配 <ArrowRight size={19}/></button></section><div className="home-art" aria-hidden="true"><div className="art-ring ring-one"/><div className="art-ring ring-two"/><div className="art-ring ring-three"/><div className="art-panel"><div className="panel-top"><span className="panel-symbol">港</span><span>把复杂的政策<br/>理成清晰的路</span></div><div className="panel-path"><i/><i/><i/></div><div className="panel-bottom"><span>你的情况</span><span>适用政策</span><span>下一步</span></div></div><div className="art-stamp">01 — 03<br/>一步一步来</div></div></div><section className="describe-section"><div><Sparkles size={22}/><span>也可以用自己的话描述情况</span></div><div className="describe-row"><input aria-label="描述你的情况" value={describe} onFocus={prefetchAi} onChange={e=>setDescribe(e.target.value)} placeholder="例如：我在香港读硕士，今年毕业，还没有拿到工作邀请"/><button onClick={parse} disabled={parseState.loading}>{parseState.loading?'整理中':'帮我整理'}</button></div>{parseState.error&&<p className="inline-error" role="alert">{parseState.error}</p>}</section></main>}
    {view==='quiz'&&<main className="flow-layout"><aside className="flow-side"><div className="side-inner"><span className="side-kicker">个人情况</span><div className="side-number">{String(step+1).padStart(2,'0')}<span> / {String(steps.length).padStart(2,'0')}</span></div><h2>{stepTitle[current]}</h2>{stepSub[current]&&<p>{stepSub[current]}</p>}<div className="side-progress" aria-label={`进度 ${step+1}/${steps.length}`}><span style={{width:`${(step+1)/steps.length*100}%`}}/></div></div></aside><section className="form-area"><div className="form-inner"><div className="mobile-progress">步骤 {step+1} / {steps.length}<div><span style={{width:`${(step+1)/steps.length*100}%`}}/></div></div><h2 className="mobile-title">{stepTitle[current]}</h2>{stepSub[current]&&<p className="mobile-sub">{stepSub[current]}</p>}{bringBanner}<div className="step-content" key={current}>
      {current==='intent'&&<Choice label="最想解决什么？" value={profile.intent} onChange={v=>update('intent',v)} options={Object.entries(labels.intent)} highlight={h('intent')}/>}
      {current==='basics'&&<><Input label="你的年龄" value={profile.age} type="number" min="16" max="100" placeholder="例如 25" onChange={v=>update('age',v)} suffix="岁" highlight={h('age')}/><Select label="你目前在哪里？" value={profile.location} onChange={v=>update('location',v)} options={Object.entries(labels.location)} highlight={h('location')}/><Select label="你的居民身份" value={profile.residency} onChange={v=>update('residency',v)} options={Object.entries(labels.residency)} highlight={h('residency')}/><NationalitySelect label="你的国籍 / 地区" value={profile.nationality} onChange={v=>update('nationality',v)} highlight={h('nationality')}/><Select label="你目前在香港的身份" value={profile.hkStatus} onChange={v=>update('hkStatus',v)} options={Object.entries(labels.hkStatus)} highlight={h('hkStatus')}/></>}
      {current==='study'&&<><YesNo label="已获得香港院校录取吗？" value={profile.admissionOffer} onChange={v=>update('admissionOffer',v)} highlight={h('admissionOffer')}/><YesNo label="你是否计划修读全日制或经过香港本地评审认可的本地专上课程？" value={profile.eligibleCourse} onChange={v=>update('eligibleCourse',v)} help="本地专上课程指中学教育之后的高等教育课程，通常包括大学本科、硕士、博士、副学士、高级文凭等。" highlight={h('eligibleCourse')}/><YesNo label="院校或个人可以担任在港保证人吗？" value={profile.sponsor} onChange={v=>update('sponsor',v)} highlight={h('sponsor')}/><YesNo label="可提供学习期间的经济证明吗？" value={profile.financialProof} onChange={v=>update('financialProof',v)} highlight={h('financialProof')}/></>}
      {current==='education'&&<><Choice label="你的最高学历" value={profile.education} onChange={v=>update('education',v)} options={Object.entries(labels.education)} highlight={h('education')}/><p className="section-note">如果你在香港读过书，下一步会询问毕业情况。</p><YesNo label="你曾持学生签证在香港修读课程吗？" value={profile.nonLocalStudent} onChange={v=>update('nonLocalStudent',v)} highlight={h('nonLocalStudent')}/></>}
      {current==='graduate'&&<><YesNo label="课程是否由香港认可院校开办，且全日制、经本地评审？" value={profile.hkAccredited} onChange={v=>update('hkAccredited',v)} highlight={h('hkAccredited')}/><YesNo label="课程修业期是否不少于一个学年？" value={profile.courseYear} onChange={v=>update('courseYear',v)} highlight={h('courseYear')}/><DatePicker label="毕业证书上的毕业日期" value={profile.graduationDate} onChange={v=>update('graduationDate',v)} help="点击日历选择日期，格式 YYYY-MM-DD；未毕业可以留空。" highlight={h('graduationDate')}/></>}
      {current==='work'&&<><YesNo label="已有香港雇主的聘用通知吗？" value={profile.jobOffer} onChange={v=>update('jobOffer',v)} highlight={h('jobOffer')}/>{profile.jobOffer==='yes'&&<><YesNo label="职位与你的学历或工作经验相关吗？" value={profile.jobRelevant} onChange={v=>update('jobRelevant',v)}/>{(profile.intent==='stay'||profile.nonLocalStudent==='yes')&&<YesNo label="这份工作通常由学位持有人担任吗？" value={profile.jobDegreeLevel} onChange={v=>update('jobDegreeLevel',v)}/>}<YesNo label="薪酬福利达到香港同类职位市场水平吗？" value={profile.marketSalary} onChange={v=>update('marketSalary',v)}/><YesNo label="雇主能说明该职位不易由本地人担任吗？" value={profile.localTalentGap} onChange={v=>update('localTalentGap',v)}/></>}<Input label="近五年累积工作经验" value={profile.experienceYears} type="number" min="0" max="50" placeholder="不确定可留空" onChange={v=>update('experienceYears',v)} suffix="年" highlight={h('experienceYears')}/></>}
      {current==='talent'&&<><div className="section-note accent-note">高才通申请时不要求先有香港聘用。这里进一步核对 A／B／C 类线索。</div><YesNo label="你的学士学位由高才通合资格大学颁授吗？" value={profile.eligibleUniversity} onChange={v=>update('eligibleUniversity',v)} highlight={h('eligibleUniversity')}/><YesNo label="你的学士学位在近五年颁授吗？" value={profile.recentBachelor} onChange={v=>update('recentBachelor',v)} highlight={h('recentBachelor')}/><YesNo label="你是香港全日制经本地评审学士课程的非本地毕业生吗？" value={profile.hkBachelor} onChange={v=>update('hkBachelor',v)} highlight={h('hkBachelor')}/><Choice label="申请前一年的全年收入是否达到250万港元或等值外币？" value={profile.income} onChange={v=>update('income',v)} options={Object.entries(labels.income)} highlight={h('income')}/></>}
    </div>{fieldError&&<p className="inline-error" role="alert">{fieldError}</p>}<div className="form-actions"><button className="text-button" onClick={back}><ArrowLeft size={17}/> 上一步</button><button className="primary" onClick={next}>{step===steps.length-1?'确认个人情况':'继续'} <ArrowRight size={18}/></button></div></div></section></main>}
    {view==='summary'&&<main className="summary-page"><div className="page-intro"><h1>这些情况准确吗？</h1></div><div className="summary-card"><div className="summary-head"><span>个人情况</span><button onClick={()=>edit('intent')}>修改目标 <ChevronRight size={16}/></button></div>{brought&&brought.ok&&<div className="bring-banner summary-bring"><p className="bring-main">{brought.items.length?`✓ 已根据你的描述带入全部 ${brought.items.length} 项：${brought.items.map(([n,v])=>`${n} · ${v}`).join('、')}`:`✓ 已根据你的描述带入全部 ${brought.keys.length} 项`}</p><p className="bring-sub">确认无误即可查看匹配结果</p></div>}<div className="summary-main"><div className="summary-goal">{labels.intent[profile.intent]||'尚未选择目标'}</div><div className="summary-grid">{summaryFields(profile).map(({key,value,step:target})=><button key={key} className="summary-item" onClick={()=>edit(target)}><span>{fieldNames[key]}</span><strong>{value}</strong><ChevronRight size={15}/></button>)}</div></div></div><div className="summary-actions"><button className="text-button" onClick={back}><ArrowLeft size={17}/> 返回修改</button><button className="primary" onClick={match} disabled={loading}>{loading?'核对中':'查看匹配结果'} <ArrowRight size={18}/></button></div></main>}
    {view==='results'&&<main className="results-page"><div className="results-top"><div><span className="small-kicker">你的政策导航</span><h1>{!loading&&!error&&results.length&&results.every(r=>r.status==='ineligible')?<>先看清原因，<br/>再找下一步。</>:<>值得看的路径，<br/>在这里。</>}</h1></div><div className="profile-pill"><span>{labels.intent[profile.intent]||'来港探索'}</span><button onClick={()=>navigate('/summary')}>修改个人情况 <ChevronRight size={16}/></button></div></div>{loading&&<div className="loading-list" aria-live="polite"><div className="spinner"/> 正在逐项核对政策条件…</div>}{error&&<div className="error-state" role="alert"><CircleHelp size={28}/><h2>暂时无法获取结果</h2><p>{error}</p><button className="primary" onClick={match}>重试 <RotateCcw size={17}/></button></div>}{!loading&&!error&&<Results results={results} onDetail={(r)=>navigate('/policy-detail/'+encodeURIComponent(r.id))} onEdit={()=>navigate('/summary')} onRematch={match}/>}</main>}
    {view==='detail'&&<ChunkBoundary><Suspense fallback={<main className="policy-page"><p className="detail-reason">正在打开详情…</p></main>}><PolicyDetail policyId={route.id} result={results.find(r=>r.id===route.id)||null} profile={profile} onSupplement={supplement} onEdit={()=>navigate('/summary')}/></Suspense></ChunkBoundary>}
  </>;
}

/* 分包加载失败（常见于旧 HTML 指向已下线的 hash 文件）时给出可点的恢复入口，而不是静默无响应 */
class ChunkBoundary extends React.Component {
  constructor(props){ super(props); this.state={failed:false}; }
  static getDerivedStateFromError(){ return {failed:true}; }
  render(){
    if(!this.state.failed) return this.props.children;
    return <main className="policy-page"><p className="detail-reason">详情模块没有加载成功，通常是页面版本已更新。刷新后即可继续。</p><p><button className="primary" onClick={()=>{const s=location.search;location.replace(location.pathname+s+(s?'&':'?')+'v='+Date.now())}}>刷新页面</button></p></main>;
  }
}

function Results({results,onDetail,onEdit,onRematch}) {
  const good=results.filter(r=>r.status!=='ineligible');const other=results.filter(r=>r.status==='ineligible');
  if(!good.length)return <div className="no-match"><div className="no-match-icon"><CircleHelp size={28}/></div><h2>暂时没有合适的路径</h2><p>当前收录的政策中，已填写的条件未形成初步符合或待确认结果。你可以修改资料，或查看下方逐项原因。</p><button className="primary" onClick={onEdit}>修改个人情况 <ArrowRight size={18}/></button><div className="no-match-list">{other.map(r=><PolicyCard key={r.id} result={r} onClick={()=>onDetail(r)}/>)}</div></div>;
  return <><div className="result-toolbar"><div><strong>{good.length} 条值得进一步查看</strong><span>按与你目标的相关性及条件状态排列</span></div><button onClick={onRematch}><RotateCcw size={16}/> 重新匹配</button></div><div className="result-list">{good.map((r,i)=><PolicyCard key={r.id} result={r} index={i} onClick={()=>onDetail(r)}/>)}</div>{other.length>0&&<details className="other-results"><summary>查看暂不符合的政策 <span>{other.length}</span><ChevronDown size={18}/></summary><div className="result-list">{other.map(r=><PolicyCard key={r.id} result={r} onClick={()=>onDetail(r)}/>)}</div></details>}<div className="results-bottom"><span>资料有变化？</span><button onClick={onEdit}>修改后重新匹配 <ArrowRight size={17}/></button></div></>;
}

function PolicyCard({result,onClick,index=0}) {
  return <button className="policy-card" onClick={onClick} onPointerEnter={prefetchDetail} onFocus={prefetchDetail} style={{animationDelay:`${index*70}ms`}}><div className="policy-card-main"><span className="policy-category">{result.category}</span><h3>{result.name}</h3><p>{result.reason}</p></div><div className="policy-card-side"><span className={`status ${result.status}`}><i>{statusIcon[result.status]}</i>{statusText[result.status]}</span><span className="detail-link">查看详情 <ArrowRight size={17}/></span></div></button>;
}
