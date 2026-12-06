import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { fetchExperiences } from '../lib/api.js';

export const checkTopics = {
  '毕业日期及六个月界线': 'date',
  '达到学士或以上相应学历要求': 'degree'
};

export function useExperienceList(policyId, topicKey = '') {
  const [batch, setBatch] = useState(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!policyId) return;
    const controller = new AbortController();
    const topics = topicKey ? topicKey.split(',') : [];
    fetchExperiences(policyId, {}, controller.signal, topics).then(data => {
      if (!controller.signal.aborted) setBatch({ ...data, policyId, topicKey, attempt });
    }).catch(() => {
      if (!controller.signal.aborted) setBatch({ available: false, reason: 'network', policyId, topicKey, attempt });
    });
    return () => controller.abort();
  }, [policyId, topicKey, attempt]);
  const current = batch?.policyId === policyId && batch?.topicKey === topicKey && batch?.attempt === attempt ? batch : null;
  const reload = useCallback(() => setAttempt(value => value + 1), []);
  return { batch: current, reload };
}

export function ExperienceMeta({ item }) {
  return <span className="exp-meta">{[item.author, item.date && '发布／更新于 ' + item.date].filter(Boolean).join(' · ')}</span>;
}

export function ExperienceTags({ item }) {
  return item.tags?.length ? <span className="exp-tags">{item.tags.map(tag => <span key={tag}>{tag}</span>)}</span> : null;
}

// Render outside the task list and the mobile carousel, both of which clip overflow.
export function AnchoredPanel({ anchor, onClose, label, children }) {
  const panel = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useLayoutEffect(() => {
    const node = panel.current;
    const reposition = () => {
      if (!anchor.isConnected || !anchor.getClientRects().length) { closeRef.current(); return; }
      const rect = anchor.getBoundingClientRect();
      const left = Math.max(10, Math.min(rect.left, window.innerWidth - node.offsetWidth - 10));
      const top = rect.bottom + node.offsetHeight + 8 <= window.innerHeight
        ? rect.bottom + 6 : Math.max(8, rect.top - node.offsetHeight - 6);
      node.style.left = left + 'px';
      node.style.top = top + 'px';
    };
    reposition();
    node.focus({ preventScroll: true });
    const outside = e => { if (!node.contains(e.target) && !anchor.contains(e.target)) closeRef.current(); };
    const escape = e => { if (e.key === 'Escape') { e.stopPropagation(); closeRef.current(); anchor.focus(); } };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(reposition) : null;
    observer?.observe(node);
    return () => {
      observer?.disconnect();
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
    };
  }, [anchor]);
  return createPortal(<div className="experience-popover" ref={panel} tabIndex={-1} role="dialog" aria-label={label}>{children}</div>, document.body);
}
