import React, { useRef, useState } from 'react';
import { MessageSquare, Plus } from 'lucide-react';
import { AnchoredPanel } from './ExperienceLinks.jsx';
import { writePlanNote } from '../lib/api.js';
import { tourStorageKey } from '../lib/tour.js';

const layoutKey = 'gct.plan.layout';
const ranges = { sidebar: [17, 31], columns: [39, 61], rows: [240, 800] };
const limit = (name, value) => Math.min(ranges[name][1], Math.max(ranges[name][0], Math.round(value)));

export function usePlanLayout() {
  const [layout, setLayout] = useState(() => {
    try {
      const stored = JSON.parse(localStorage.getItem(tourStorageKey(layoutKey))) || {};
      return Object.fromEntries(Object.keys(ranges).filter(name => Number.isFinite(stored[name]))
        .map(name => [name, limit(name, stored[name])]));
    } catch { return {}; }
  });
  const current = useRef(layout);
  const update = (name, value) => {
    current.current = { ...current.current, [name]: limit(name, value) };
    setLayout(current.current);
  };
  const persist = () => {
    try { localStorage.setItem(tourStorageKey(layoutKey), JSON.stringify(current.current)); } catch { /* 本次仍可调整 */ }
  };
  return { layout, update, persist };
}

export function PlanResizeHandle({ name, label, layout, update, persist }) {
  const drag = useRef(null);
  const vertical = name !== 'rows';
  const [min, max] = ranges[name];
  const initial = { sidebar: 21, columns: 53, rows: 370 }[name];
  const measure = node => {
    const grid = node.parentElement;
    const rect = grid.getBoundingClientRect();
    if (name === 'rows') return [grid.querySelector('.wb-list').offsetHeight, 1];
    const first = grid.querySelector(name === 'sidebar' ? '.wb-aside' : '.wb-list');
    const width = rect.width - (name === 'columns' ? node.offsetWidth : 0);
    return [100 * first.offsetWidth / width, 100 / width];
  };
  return <div className={`wb-resize wb-resize-${name}`} role="separator" tabIndex={0}
    aria-label={label} aria-orientation={vertical ? 'vertical' : 'horizontal'}
    aria-valuemin={min} aria-valuemax={max} aria-valuenow={layout[name] ?? initial}
    onPointerDown={event => {
      if (event.button !== 0 || drag.current) return;
      const [value, scale] = measure(event.currentTarget);
      drag.current = { id: event.pointerId, start: vertical ? event.clientX : event.clientY, value, scale };
      event.currentTarget.setPointerCapture(event.pointerId);
    }}
    onPointerMove={event => {
      const active = drag.current;
      if (active?.id !== event.pointerId) return;
      const delta = (vertical ? event.clientX : event.clientY) - active.start;
      if (delta) update(name, active.value + delta * active.scale);
    }}
    onLostPointerCapture={event => {
      if (drag.current?.id !== event.pointerId) return;
      drag.current = null;
      persist();
    }}
    onKeyDown={event => {
      const key = event.key;
      const step = vertical ? 2 : 20;
      const direction = key === (vertical ? 'ArrowLeft' : 'ArrowUp') ? -1
        : key === (vertical ? 'ArrowRight' : 'ArrowDown') ? 1 : 0;
      if (!direction && key !== 'Home' && key !== 'End') return;
      event.preventDefault();
      update(name, key === 'Home' ? min : key === 'End' ? max : (layout[name] ?? measure(event.currentTarget)[0]) + direction * step);
      persist();
    }}><span aria-hidden="true"/></div>;
}

export function PlanNoteButton({ title, notes, onClick, expanded }) {
  const count = notes?.length || 0;
  return <button type="button" className={`wb-note-button ${count ? 'has-notes' : ''}`}
    aria-label={count ? `「${title}」的注释，${count} 条` : `为「${title}」添加注释`}
    aria-haspopup="dialog" aria-expanded={expanded} onClick={onClick}>
    {count ? <MessageSquare size={15} aria-hidden="true"/> : <Plus size={15} aria-hidden="true"/>}
    {count ? `注释 ${count}` : '注释'}
  </button>;
}

export function PlanNotePanel({ target, notes, onClose, onChange }) {
  const [draft, setDraft] = useState('');
  const [editId, setEditId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const draftId = useRef(null);
  const write = async (id, remove) => {
    setBusy(true);
    setFeedback(null);
    try {
      const { notes: updated } = await writePlanNote({
        targetType: target.type, targetId: target.id, id, text: remove ? undefined : draft
      }, remove);
      onChange(target, updated);
      if (!remove || editId === id) { setDraft(''); setEditId(null); draftId.current = null; }
      setFeedback({ text: remove ? '已删除' : '已保存' });
    } catch (error) {
      setFeedback({ text: error.message || '操作失败，请重试。', error: true });
    } finally { setBusy(false); }
  };
  return <AnchoredPanel anchor={target.anchor} onClose={onClose} label={`「${target.title}」的注释贴`}>
    <section className="wb-note-panel">
      <header><MessageSquare size={17} aria-hidden="true"/><strong>注释贴</strong>
        <button type="button" className="wb-link" onClick={() => { onClose(); target.anchor.focus(); }}>关闭</button>
      </header>
      <p className="wb-note-target">{target.title}</p>
      {notes.length > 0 && <ul>{notes.map(note => <li key={note.id}>
        <p>{note.text}</p>
        <button type="button" className="wb-link" disabled={busy} onClick={() => {
          setEditId(note.id); setDraft(note.text); setFeedback(null);
        }}>编辑</button>
        <button type="button" className="wb-link" disabled={busy} onClick={() => {
          if (window.confirm('删除这条注释？')) write(note.id, true);
        }}>删除</button>
      </li>)}</ul>}
      <form onSubmit={event => {
        event.preventDefault();
        if (busy || !draft.trim()) return;
        if (!editId && !draftId.current) draftId.current = globalThis.crypto.randomUUID();
        write(editId || draftId.current, false);
      }}>
        <textarea aria-label={editId ? '编辑注释' : '写下注释'} placeholder="写下注释…" value={draft}
          maxLength={2000} disabled={busy} onChange={event => setDraft(event.target.value)}/>
        <footer>
          {feedback && <span role={feedback.error ? 'alert' : 'status'}>{feedback.text}</span>}
          {editId && <button type="button" className="wb-link" disabled={busy} onClick={() => {
            setEditId(null); setDraft(''); draftId.current = null;
          }}>取消编辑</button>}
          <button className="wb-btn solid sm" disabled={busy || !draft.trim()}>{busy ? '处理中…' : '保存'}</button>
        </footer>
      </form>
    </section>
  </AnchoredPanel>;
}
