import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowRight, BookOpen, ChevronDown, ClipboardList, FileText, Mail, Sparkles } from 'lucide-react';
import { TOUR_STEPS } from '../lib/tour.js';

const stepIcons = { quiz: ClipboardList, detail: FileText, plan: BookOpen, mail: Mail, guides: Sparkles };

export function TourDirectory({ onNavigate }) {
  return <main className="tour-page">
    <header className="tour-intro">
      <h1>使用导览</h1>
      <p>一站式来港申请进度管理工具：智能匹配路线、核验申请条件、真实申请经验免踩坑、追踪办理时限、自动同步邮件通知。</p>
      <button className="primary" onClick={() => onNavigate(TOUR_STEPS[0].path)}>从头体验 <ArrowRight size={18} aria-hidden="true"/></button>
    </header>
    <nav className="tour-directory" aria-label="功能目录">
      {TOUR_STEPS.map(step => {
        const Icon = stepIcons[step.id];
        return <button key={step.id} className="tour-card" onClick={() => onNavigate(step.path)}>
          <span className="tour-card-icon"><Icon size={20} aria-hidden="true"/></span>
          <span><strong>{step.title}</strong><small>{step.description}</small></span>
          <ArrowRight className="tour-card-arrow" size={17} aria-hidden="true"/>
        </button>;
      })}
    </nav>
  </main>;
}

const dragThreshold = 5;

function setStripOffset(strip, offset) {
  strip.style.setProperty('--tour-shift', `${offset}px`);
}

export function TourBar({ stepId, onNavigate, onAsk, paused }) {
  const [expanded, setExpanded] = useState(true);
  const [side, setSide] = useState('left');
  const [dragging, setDragging] = useState(false);
  const railRef = useRef(null);
  const stripRef = useRef(null);
  const toggleRef = useRef(null);
  const drag = useRef(null);
  const suppressClick = useRef(false);
  const index = TOUR_STEPS.findIndex(step => step.id === stepId);
  const step = TOUR_STEPS[index];
  const next = TOUR_STEPS[index + 1];

  useLayoutEffect(() => {
    const rail = railRef.current;
    const strip = stripRef.current;
    if (!rail || !strip || dragging) return;
    const align = () => {
      if (!drag.current?.active) setStripOffset(strip, side === 'left' ? 0 : Math.max(0, rail.clientWidth - strip.offsetWidth));
    };
    align();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', align);
      return () => window.removeEventListener('resize', align);
    }
    const observer = new ResizeObserver(align);
    observer.observe(rail);
    observer.observe(strip);
    return () => observer.disconnect();
  }, [side, dragging, expanded, stepId]);

  useEffect(() => () => window.cancelAnimationFrame(drag.current?.frame ?? 0), []);

  const startMove = event => {
    if (!event.isPrimary || event.button !== 0) return;
    suppressClick.current = false;
    const rail = railRef.current.getBoundingClientRect();
    const strip = stripRef.current.getBoundingClientRect();
    const travel = Math.max(0, rail.width - strip.width);
    if (!travel) return;
    drag.current = {
      pointer: event.pointerId, x: event.clientX, origin: strip.left - rail.left,
      offset: 0, travel, active: false, frame: 0
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const move = event => {
    const gesture = drag.current;
    if (gesture?.pointer !== event.pointerId) return;
    const dx = event.clientX - gesture.x;
    if (!gesture.active) {
      if (Math.abs(dx) < dragThreshold) return;
      gesture.active = true;
      suppressClick.current = true;
      stripRef.current.classList.add('is-dragging');
      setDragging(true);
    }
    gesture.offset = Math.max(0, Math.min(gesture.travel, gesture.origin + dx));
    if (gesture.frame) return;
    gesture.frame = window.requestAnimationFrame(() => {
      gesture.frame = 0;
      if (stripRef.current) setStripOffset(stripRef.current, gesture.offset);
    });
  };
  const endMove = event => {
    const gesture = drag.current;
    if (gesture?.pointer !== event.pointerId) return;
    drag.current = null;
    window.cancelAnimationFrame(gesture.frame);
    if (!gesture.active) return;
    if (event.type === 'pointerup') setSide(gesture.offset < gesture.travel / 2 ? 'left' : 'right');
    setDragging(false);
  };
  const moveWithKeys = event => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    setSide(event.key === 'ArrowLeft' ? 'left' : 'right');
  };
  const toggle = event => {
    if (suppressClick.current && event.detail !== 0) {
      suppressClick.current = false;
      return;
    }
    setExpanded(previous => !previous);
  };
  const collapse = () => {
    setExpanded(false);
    toggleRef.current?.focus({ preventScroll: true });
  };

  if (!step) return <aside className="tour-directory-status" aria-label="导览模式">
    <strong>导览模式</strong><a href="/" aria-label="退出导览">退出</a>
  </aside>;

  return <aside ref={railRef} className="tour-rail" aria-label="使用导览" aria-hidden={paused || undefined} inert={paused || undefined}
    onKeyDown={event => {
      if (event.key === 'Escape' && expanded) {
        event.stopPropagation();
        collapse();
      }
    }}>
    <div ref={stripRef} className={`tour-strip${dragging ? ' is-dragging' : ''}`}>
      <button ref={toggleRef} type="button" className="tour-toggle" aria-expanded={expanded} aria-controls="tour-controls"
        title="点击展开或收起，按住可左右拖动" onClick={toggle} onKeyDown={moveWithKeys} onPointerDown={startMove}
        onPointerMove={move} onPointerUp={endMove} onPointerCancel={endMove} onLostPointerCapture={endMove}>
        <BookOpen size={15} aria-hidden="true"/>导览
        {!expanded && <ChevronDown size={14} aria-hidden="true"/>}
      </button>
      <div className="tour-controls" id="tour-controls" hidden={!expanded}>
        <nav className="tour-steps" aria-label="导览章节">
          <button type="button" onClick={() => onNavigate('/')}>目录</button>
          {TOUR_STEPS.map(item => {
            const current = stepId === item.id;
            return <button type="button" key={item.id} aria-current={current ? 'step' : undefined}
              title={current ? item.instruction : undefined} onClick={() => onNavigate(item.path)}>{item.title}</button>;
          })}
          {stepId === 'guides' && <button type="button" onClick={onAsk}><Sparkles size={14} aria-hidden="true"/>试用 AI 助手</button>}
        </nav>
        <div className="tour-actions">
          {next ? <button className="btn mint" onClick={() => onNavigate(next.path)} title={step.instruction}>下一步 <ArrowRight size={14} aria-hidden="true"/></button>
            : <a href="/quiz" className="btn mint">开始我的匹配 <ArrowRight size={14} aria-hidden="true"/></a>}
          <button type="button" className="tour-action-link" onClick={collapse} aria-label="收起导览">收起</button>
          <a className="tour-action-link" href="/" aria-label="退出导览">退出</a>
        </div>
      </div>
    </div>
  </aside>;
}
