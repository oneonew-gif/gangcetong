import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, ArrowRight, BookOpen, CalendarDays, Check, ChevronRight, CircleHelp, Clock, ExternalLink, Flag, ListChecks, Mail, PanelRight, Pencil, Plus, RotateCcw, Settings, Sparkles, Trash2 } from 'lucide-react';
import { ApiError, getPlanState, addPlanItem, addMatchedTodosToPlan, patchPlanItem, deletePlanItem, confirmPlanUpdate, ignorePlanUpdate, undoPlanUpdate, editPlanUpdate, syncPlanEmail, disconnectPlanEmail, getEmailAuthUrl } from './lib/api.js';
import { checkText } from './lib/constants.js';
import { policyChecksForTask, policyPlanPath, taskBelongsToPolicy } from '../shared/policyPlan.js';
import { guideIdForPlanItem, guidePath } from '../shared/guideTopics.js';

import { AnchoredPanel, ExperienceMeta, ExperienceTags, useExperienceList } from './components/ExperienceLinks.jsx';
import { PlanNoteButton, PlanNotePanel, PlanResizeHandle, usePlanLayout } from './components/PlanInteractions.jsx';
import PlanReminder from './components/PlanReminder.jsx';

const POLICY_DRAWER_QUERY = '(width < 1100px)';

/* 待办 → 办理要点主题；主题检索词见 server/zhihu.js topicTerms。
   permit 两项属内地出入境业务，办理细节随城市不同，只收录全国通用要点。 */
const taskTopics = {
  'study-school': ['admission'],
  'study-course': ['coursecheck'],
  'study-sponsor': ['sponsor'],
  'study-financial': ['finance'],
  'study-submit': ['submit'],
  'study-idcard': ['idcard'],
  'stay-proof': ['proof'],
  'stay-date': ['date'],
  'stay-job': ['jobhunt'],
  'stay-submit': ['submit'],
  'work-job': ['jobhunt'],
  'work-talent': ['talentcheck'],
  'work-contract': ['employer'],
  'work-submit': ['worksubmit'],
  'permit-apply': ['permitapply'],
  'permit-endorsement': ['endorsement']
};

/* 待办前缀 → 检索所用政策。清单可能同时含多个目标的事项，按前缀分组请求。 */
const TASK_POLICY = { study: 'study', stay: 'iang', work: 'gep', permit: 'study' };
const taskPolicyOf = (key) => TASK_POLICY[String(key || '').split('-')[0]] || null;

/* 我的计划（个人行动台）：左侧概览 + 右侧「下一步 → 清单 / 邮件 → 截止 / 动态」。
   准备进度只统计清单完成情况，不代表签证审批或入境处审核状态。 */

const CATEGORY_LABEL = { receipt_ack: '收件确认', resubmit: '补交资料', interview: '面试邀请', reschedule: '时间变更', result: '申请结果', note: '记录' };
const SUGGEST_LABEL = { add: '建议新增待办', update: '建议修改原任务', note: '建议记录（不改变任务）' };
const OUTLOOK_GUIDANCE = {
  receipt_ack: '核对邮件对应的申请，再确认记录。',
  resubmit: '对照邮件核对材料和截止日期，可先编辑待办，再确认加入。',
  interview: '查看邮件中的面试时间、时区和出席方式，再确认加入清单。',
  reschedule: '对照邮件核对新时间，再到清单更新原任务。',
  result: '打开 Outlook 核对原通知，再确认记录。'
};

const fmtDate = (iso) => {
  if (!iso) return '';
  try { return new Date(iso).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }); } catch { return iso; }
};
const fmtDay = (iso) => {
  if (!iso) return '';
  try { return new Date(iso).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' }); } catch { return iso; }
};
/* 截止日期统一按 YYYY-MM-DD 原样解析，不经过时区换算 */
const fmtDue = (d) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d || ''));
  return m ? `${Number(m[2])} 月 ${Number(m[3])} 日` : (d || '');
};
const localToday = () => {
  const t = new Date();
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
};

function Spinner({ label }) { return <div className="loading-list" aria-live="polite"><div className="spinner"/> {label}</div>; }

/* 动态里的 ISO 日期包成不可断行片段，避免「2026-12-」被折到下一行 */
const withNowrapDates = (text) => String(text || '').split(/(\d{4}-\d{2}-\d{2})/g).map((part, i) =>
  /^\d{4}-\d{2}-\d{2}$/.test(part) ? <span key={i} className="wb-nowrap">{part}</span> : part
);

export default function PlanPage({ onNavigate, policyId, taskKey, guideId, tour = false, tourMail = false }) {
  const [state, setState] = useState(null);
  /* 清单可能同时包含多个目标的事项，按政策分组各取一批，互不覆盖。 */
  const topicsByPolicy = {};
  for (const row of state?.checklist || []) {
    const policyId = taskPolicyOf(row.source?.key);
    const topics = taskTopics[row.source?.key];
    if (!policyId || !topics) continue;
    (topicsByPolicy[policyId] ||= new Set()).add(topics[0]);
  }
  const studyKey = [...(topicsByPolicy.study || [])].sort().join(',');
  const stayKey = [...(topicsByPolicy.iang || [])].sort().join(',');
  const workKey = [...(topicsByPolicy.gep || [])].sort().join(',');
  const studyBatch = useExperienceList(studyKey ? 'study' : null, studyKey).batch;
  const stayBatch = useExperienceList(stayKey ? 'iang' : null, stayKey).batch;
  const workBatch = useExperienceList(workKey ? 'gep' : null, workKey).batch;
  const batchOf = (policyId) => (policyId === 'iang' ? stayBatch : policyId === 'gep' ? workBatch : studyBatch);
  const [selectedExperience, setSelectedExperience] = useState(null);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState('');
  const [notice, setNotice] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [syncMsg, setSyncMsg] = useState(null); /* {tone:'ok'|'warn'|'error', text} */
  const [filter, setFilter] = useState('all');
  const [newTitle, setNewTitle] = useState('');
  const [newDue, setNewDue] = useState('');
  const [addError, setAddError] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDue, setEditDue] = useState('');
  const [editStage, setEditStage] = useState('auto');
  const [editError, setEditError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteError, setDeleteError] = useState('');
  const [noteTarget, setNoteTarget] = useState(null);
  const [annotatedMailOpen, setAnnotatedMailOpen] = useState(false);
  const resize = usePlanLayout();
  const [editCid, setEditCid] = useState(null);
  const [editC, setEditC] = useState({ title: '', due: '' });
  const [settingsOpen, setSettingsOpen] = useState(false);
  /* 单屏模式：各卡默认只显示摘要，卡内「查看全部 / 收起」切换（不依赖静默滚动） */
  const [moreOpen, setMoreOpen] = useState({ list: false, mail: false, due: false, act: false });
  const [addOpen, setAddOpen] = useState(false); /* 添加行默认收起，点「添加事项」才展开，给清单行留高度 */
  const [addRequiresDue, setAddRequiresDue] = useState(false);
  const [openCid, setOpenCid] = useState(null); /* 邮件更新：展开哪一条 */
  const [busyId, setBusyId] = useState('');
  const [panelOpen, setPanelOpen] = useState(Boolean(policyId && !taskKey));
  const [compactPanel, setCompactPanel] = useState(() => window.matchMedia(POLICY_DRAWER_QUERY).matches);
  const [expandedTaskId, setExpandedTaskId] = useState(null);
  const [focusTarget, setFocusTarget] = useState(null);
  const [addingTaskKey, setAddingTaskKey] = useState('');
  const [panelTaskError, setPanelTaskError] = useState('');
  const drawerRef = useRef(null);
  const abortRef = useRef(null);
  const firstOutlookSync = useRef(false);
  const syncInProgress = useRef(false);
  const currentPolicyId = useRef(policyId);
  const policyMatches = state?.policyMatches || [];
  const activePolicy = policyMatches.find(policy => policy.id === policyId);
  /* 面板只在选中路线时成立；关闭面板不改变选中的路线 */
  const panelVisible = Boolean(activePolicy && panelOpen);
  const overlayOpen = panelVisible && compactPanel;
  const PolicyPanel = overlayOpen ? 'dialog' : 'aside';
  const requestedGuide = guideId && !activePolicy && state?.checklist.find(item => guideIdForPlanItem(item) === guideId);
  const requestedPolicyTask = taskKey && activePolicy && state?.checklist.find(item =>
    item.source?.key === taskKey && (item.source.policyId ? item.source.policyId === policyId : taskBelongsToPolicy(policyId, taskKey)))?.id;
  const requestedItemId = requestedGuide?.id || requestedPolicyTask;

  const locateTask = useCallback((id) => {
    setFilter('all');
    setMoreOpen(current => ({ ...current, list: true }));
    setExpandedTaskId(id);
    setFocusTarget({ id: `plan-task-${id}` });
  }, []);

  useEffect(() => {
    const media = window.matchMedia(POLICY_DRAWER_QUERY);
    const update = () => setCompactPanel(media.matches);
    media.addEventListener('change', update);
    update();
    return () => media.removeEventListener('change', update);
  }, []);

  const closePanel = useCallback(() => {
    setPanelOpen(false);
    requestAnimationFrame(() => {
      if (overlayOpen && document.activeElement !== document.body) return;
      document.getElementById(`plan-route-${currentPolicyId.current}`)?.focus({ preventScroll: true });
    });
  }, [overlayOpen]);

  useEffect(() => {
    if (!overlayOpen) return;
    const drawer = drawerRef.current;
    drawer.showModal();
    return () => {
      if (drawer.open) drawer.close();
    };
  }, [overlayOpen]);

  useEffect(() => {
    if (!panelVisible || overlayOpen) return;
    const onKey = (event) => { if (event.key === 'Escape') closePanel(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [panelVisible, overlayOpen, closePanel]);

  useEffect(() => {
    currentPolicyId.current = policyId;
    setPanelOpen(Boolean(policyId && !taskKey));
    setExpandedTaskId(null);
    setFocusTarget(null);
    setAddError('');
    setPanelTaskError('');
    setEditingId(null);
    setNoteTarget(null);
  }, [policyId, taskKey, guideId]);

  useEffect(() => {
    if (requestedItemId) locateTask(requestedItemId);
  }, [policyId, taskKey, guideId, requestedItemId, locateTask]);

  useEffect(() => {
    if (!focusTarget) return;
    const frame = requestAnimationFrame(() => {
      const target = document.getElementById(focusTarget.id);
      if (!target) return;
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'nearest' });
    });
    return () => cancelAnimationFrame(frame);
  }, [focusTarget]);

  const load = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    try {
      let data = await getPlanState(controller.signal, true);
      if (tour && data.profileReady && data.checklist.length === 0 && !controller.signal.aborted) {
        await addMatchedTodosToPlan();
        data = await getPlanState(controller.signal, true);
      }
      if (controller.signal.aborted) return;
      setState(data);
      setPageError('');
    } catch (error) {
      if (controller.signal.aborted) return;
      setPageError(error?.message || '暂时无法载入计划，请刷新重试。');
    } finally {
      if (abortRef.current === controller) { abortRef.current = null; setLoading(false); }
    }
  }, [tour]);

  useEffect(() => { load(); }, [load]);

  /* OAuth 回调带来的结果提示 */
  useEffect(() => {
    if (tour) return;
    const params = new URLSearchParams(window.location.search);
    const connected = params.get('connected');
    if (connected === 'outlook') firstOutlookSync.current = true;
    else if (connected) setNotice('邮箱已连接（只读授权）。同步邮件后会先给你确认。');
    const err = params.get('email_error');
    if (err) {
      const messages = { callback_invalid: '授权请求已失效，请重新连接。', access_denied: '你已取消邮箱授权。' };
      setSyncMsg({ tone: 'error', text: messages[err] || '邮箱授权没有完成，请重试。' });
    }
    if (connected || err) window.history.replaceState({}, '', '/plan');
  }, [tour]);

  const apply = useCallback((data) => { if (data?.checklist) setState(current => ({ ...current, ...data })); }, []);

  const applyNotes = (target, notes) => {
    const update = (items) => items.map(item => item.id === target.id ? { ...item, notes } : item);
    setState(current => target.type === 'task'
      ? { ...current, checklist: update(current.checklist) }
      : { ...current, confirmations: update(current.confirmations), annotatedMail: update(current.annotatedMail || [])
        .filter(item => item.notes?.length || item.id === target.id) });
  };

  const noteButton = (type, item, title, location) => <PlanNoteButton title={title} notes={item.notes}
    expanded={noteTarget?.type === type && noteTarget.id === item.id && noteTarget.location === location}
    onClick={event => {
      const anchor = event.currentTarget;
      setNoteTarget(current => current?.anchor === anchor ? null : { type, id: item.id, title, location, anchor });
    }}/>;

  const doSync = useCallback(async (demo) => {
    if (syncInProgress.current) return;
    syncInProgress.current = true;
    setSyncing(true); setSyncMsg(null);
    try {
      const data = await syncPlanEmail({ demo });
      apply(data);
      if (data.demo) setSyncMsg({ tone: 'ok', text: data.added ? `已载入 ${data.added} 条示例更新。` : '没有新的示例更新。' });
      else if (data.added) setSyncMsg({ tone: 'ok', text: `同步成功：识别出 ${data.added} 条待确认更新，等你确认后才会改动任务。` });
      else setSyncMsg({ tone: 'warn', text: '同步成功：没有新的相关邮件或可确认更新。' });
    } catch (error) {
      const msg = error instanceof ApiError ? error.message : '邮件同步失败，请稍后重试。';
      setSyncMsg({ tone: 'error', text: msg });
      try { const fresh = await getPlanState(undefined, true); apply(fresh); } catch { /* 保持当前状态 */ }
    } finally { syncInProgress.current = false; setSyncing(false); }
  }, [apply]);

  const demoLoaded = state?.email?.demo;
  useEffect(() => {
    if (!tourMail || loading) return;
    setFocusTarget({ id: 'plan-mail-updates' });
  }, [tourMail, loading]);
  useEffect(() => {
    if (tourMail && !loading && demoLoaded === false) void doSync(true);
  }, [tourMail, loading, demoLoaded, doSync]);

  useEffect(() => {
    if (!firstOutlookSync.current || !state?.email?.connected || state.email.provider !== 'outlook') return;
    firstOutlookSync.current = false;
    setFocusTarget({ id: 'plan-mail-updates' });
    setNotice('Outlook 已连接。');
    if (state.email.lastSyncStatus === 'never') void doSync(false);
  }, [state?.email?.connected, state?.email?.provider, state?.email?.lastSyncStatus, doSync]);

  const connect = async (provider = 'outlook') => {
    if (connecting || syncing) return;
    setConnecting(true);
    setSyncMsg(null);
    try {
      const data = await getEmailAuthUrl(provider);
      if (!data.configured || (provider === 'outlook' && data.provider !== 'outlook') || !data.url) {
        const label = provider === 'outlook' ? 'Outlook' : 'Gmail';
        setSyncMsg({ tone: 'warn', text: `${label} 暂时无法连接。` });
        return;
      }
      window.location.href = data.url;
    } catch { setSyncMsg({ tone: 'error', text: '暂时无法发起授权，请重试。' }); }
    finally { setConnecting(false); }
  };

  const disconnect = async () => {
    setBusyId('email');
    try {
      const data = await disconnectPlanEmail();
      apply(data);
      setNotice('已断开邮箱，后续不再同步。已确认的任务与时间线全部保留。');
    } catch (error) { setSyncMsg({ tone: 'error', text: error?.message || '断开失败，请重试。' }); }
    finally { setBusyId(''); }
  };

  const addItem = async (event) => {
    event.preventDefault();
    const title = newTitle.trim();
    if (!title) { setAddError('先写下任务名称。'); return; }
    setAddError('');
    try {
      const source = activePolicy ? { manual: true, label: '手动添加', policyId: activePolicy.id } : undefined;
      const result = await addPlanItem({ title, due: newDue, source });
      if (addRequiresDue && result.existed && result.item.due !== newDue) {
        setAddError('已有同名任务。请在准备清单中编辑它的截止日期。');
        return;
      }
      setNewTitle(''); setNewDue('');
      const fresh = await getPlanState(undefined, true); apply(fresh);
    } catch (error) { setAddError(error?.message || '添加失败，请重试。'); }
  };

  const toggleDone = async (item) => {
    setBusyId(item.id);
    try {
      const data = await patchPlanItem({ id: item.id, done: !item.done });
      const fresh = await getPlanState(undefined, true); apply(fresh); /* 进度由已完成任务计算 */
      void data;
    } catch (error) { setSyncMsg({ tone: 'error', text: error?.message || '更新失败，请重试。' }); }
    finally { setBusyId(''); }
  };

  const startEdit = (item, fromDue = false) => {
    setDeleteTarget(null);
    if (fromDue) locateTask(item.id);
    setEditingId(item.id);
    setEditTitle(item.title);
    setEditDue(item.due || '');
    setEditStage(item.done ? 'done' : item.stage || 'auto');
    setEditError('');
  };

  const removeItem = async (item) => {
    if (busyId) return;
    setBusyId(item.id);
    setDeleteError('');
    const finishRemoval = (data) => {
      apply(data);
      setDeleteTarget(null);
      setExpandedTaskId(null);
      setNoteTarget(null);
      setSelectedExperience(null);
      setNotice(`已删除「${item.title}」。`);
      setFocusTarget({ id: 'plan-checklist-title' });
    };
    try {
      const data = await deletePlanItem({ id: item.id });
      finishRemoval(data.state || await getPlanState(undefined, true));
    } catch (error) {
      // A response can be lost after deletion. Reconcile before offering a retry.
      try {
        const fresh = await getPlanState(undefined, true);
        if (fresh.checklist.some(row => row.id === item.id)) throw error;
        finishRemoval(fresh);
      } catch {
        setDeleteError(error?.message || '删除失败，请重试。');
      }
    } finally { setBusyId(''); }
  };

  const saveEdit = async (event) => {
    event.preventDefault();
    if (!editingId) return;
    setBusyId(editingId);
    setEditError('');
    try {
      await patchPlanItem({ id: editingId, title: editTitle, due: editDue, stage: editStage });
      const fresh = await getPlanState(undefined, true); apply(fresh);
      setEditingId(null);
    } catch (error) { setEditError(error?.message || '保存失败，请重试。'); }
    finally { setBusyId(''); }
  };

  const confirm = async (c, edits) => {
    setBusyId(c.id);
    try {
      const data = await confirmPlanUpdate(c.id, edits);
      apply(data);
      setOpenCid(null);
      setNotice(`已确认：「${(edits?.title ?? c.suggestion.title) || '更新'}」已按建议处理，可在时间线里撤销。`);
    } catch (error) { setSyncMsg({ tone: 'error', text: error?.message || '确认失败，请重试。' }); }
    finally { setBusyId(''); }
  };

  const ignore = async (c) => {
    setBusyId(c.id);
    try { await ignorePlanUpdate(c.id); const fresh = await getPlanState(undefined, true); apply(fresh); setOpenCid(null); }
    catch (error) { setSyncMsg({ tone: 'error', text: error?.message || '操作失败，请重试。' }); }
    finally { setBusyId(''); }
  };

  const undo = async (entry) => {
    if (!entry.confirmationId) return;
    setBusyId(entry.id);
    try { const data = await undoPlanUpdate(entry.confirmationId); apply(data); setNotice('已撤销该次更新，任务与进度已恢复。'); }
    catch (error) { setSyncMsg({ tone: 'error', text: error?.message || '撤销失败，请重试。' }); }
    finally { setBusyId(''); }
  };

  const saveConfirmEdit = async (c) => {
    setBusyId(c.id);
    try {
      const data = await editPlanUpdate(c.id, { title: editC.title, due: editC.due });
      apply(data);
      setEditCid(null);
    } catch (error) { setSyncMsg({ tone: 'error', text: error?.message || '保存失败，请重试。' }); }
    finally { setBusyId(''); }
  };

  const focusAdd = (requiresDue = false) => {
    setAddRequiresDue(requiresDue);
    setAddError('');
    setAddOpen(true);
    setFocusTarget({ id: 'plan-new-task-title' });
  };

  const goToCondition = (index) => {
    if (!activePolicy) return;
    setPanelOpen(true);
    setFocusTarget({ id: `plan-condition-${index}` });
  };

  const goToLinkedTask = async (key, item) => {
    const showTask = (id) => {
      if (overlayOpen) setPanelOpen(false);
      locateTask(id);
    };
    if (item) { showTask(item.id); return; }
    if (!activePolicy || addingTaskKey) return;
    setAddingTaskKey(key);
    setPanelTaskError('');
    try {
      const { total } = await addMatchedTodosToPlan(activePolicy.id, key);
      if (!total) throw new Error('这项待办已不适用，请重新核对资料。');
      const fresh = await getPlanState(undefined, true);
      apply(fresh);
      if (currentPolicyId.current !== activePolicy.id) return;
      const linked = fresh.checklist.find(row => row.source?.key === key
        && (!row.source.policyId || row.source.policyId === activePolicy.id));
      if (!linked) throw new Error('未能定位已加入的待办，请重试。');
      showTask(linked.id);
    } catch (error) {
      if (currentPolicyId.current === activePolicy.id) setPanelTaskError(error?.message || '加入失败，请重试。');
    } finally {
      setAddingTaskKey('');
    }
  };

  if (loading && !state) return <main className="plan-page"><Spinner label="正在载入我的计划…"/></main>;
  if (pageError && !state) return <main className="plan-page"><div className="error-state" role="alert"><CircleHelp size={28}/><h2>暂时无法载入</h2><p>{pageError}</p><button className="primary" onClick={load}>重试 <RotateCcw size={17}/></button></div></main>;
  if (!state) return null;

  const { checklist: allTasks, confirmations, timeline, email, progress: totalProgress, gmailConfigured, outlookConfigured, goals } = state;
  const emailProvider = email.provider === 'outlook' ? 'Outlook' : 'Gmail';
  const emailAuthExpired = email.connected && email.lastSyncStatus === 'auth_expired';
  const checklist = activePolicy
    ? allTasks.filter(item => item.source?.policyId
      ? item.source.policyId === activePolicy.id
      : taskBelongsToPolicy(activePolicy.id, item.source?.key))
    : allTasks;
  const visible = filter === 'open' ? checklist.filter((t) => !t.done) : checklist;
  const pending = confirmations;
  const annotatedMail = state.annotatedMail || [];
  const noteItem = noteTarget && (noteTarget.type === 'task' ? allTasks : [...pending, ...annotatedMail])
    .find(item => item.id === noteTarget.id);

  const today = localToday();
  const byDue = (a, b) => String(a.due).localeCompare(String(b.due));
  const openTasks = checklist.filter((t) => !t.done);
  const overdue = openTasks.filter((t) => t.due && t.due < today).sort(byDue);
  const withDue = openTasks.filter((t) => t.due).sort(byDue);
  /* 下一步任务以服务端派生的 nextTaskId 为准（口径：逾期最早 → 有截止最早 → 第一个未完成） */
  const nextTask = checklist.find((t) => t.id === state.nextTaskId && !t.done) || overdue[0] || withDue[0] || openTasks[0] || null;
  const dueList = withDue; /* 正方形卡内滚动展示全部，不再截前 5 条 */
  const activeCount = openTasks.filter(t => t.due && t.due < today || (t.stage ?? (t.id === nextTask?.id ? 'doing' : 'todo')) === 'doing').length;
  const progress = activePolicy ? {
    total: checklist.length,
    done: checklist.length - openTasks.length,
    doing: activeCount,
    todo: openTasks.length - activeCount
  } : totalProgress;
  const pct = progress.total ? Math.round((progress.done / progress.total) * 100) : 0;
  const checks = activePolicy?.checks || [];
  const pendingChecks = checks.filter(check => check.status === 'unknown').length;
  const unmetChecks = checks.filter(check => check.status === 'unmet').length;
  const checksSummary = [pendingChecks && `${pendingChecks} 项待确认`, unmetChecks && `${unmetChecks} 项未满足`].filter(Boolean).join(' · ');
  /* 任务状态胶囊：服务端派生 status（done/late/doing/todo），前端只负责文案与配色 */
  const chipOf = (t) => t.done ? ['done', '已完成'] : t.due && t.due < today ? ['late', '已逾期']
    : (t.stage ?? (t.id === nextTask?.id ? 'doing' : 'todo')) === 'doing' ? ['doing', '进行中'] : ['todo', '待开始'];

  /* 单屏模式：卡片展开/收起切换 */
  const togMore = (k) => setMoreOpen((o) => ({ ...o, [k]: !o[k] }));

  return <main className="plan-page plan-wb">
    <div className={`wb-grid ${panelVisible && !overlayOpen ? 'has-side-panel' : ''}`} style={{ '--wb-sidebar-size': resize.layout.sidebar ? `${resize.layout.sidebar}%` : undefined }}>
      {/* 计划与路线共用计划数据；路线只筛选对应待办。 */}
      <aside className="wb-aside" aria-label="我的计划">
        <h1 className="wb-title">我的计划</h1>
        {policyMatches.length > 0 && <nav className="wb-route-nav" aria-label="我的路线">
          <p>我的路线</p>
          {/* 路线按钮：点开后政策内容出现在右侧面板，再点同一按钮可收起 */}
          {policyMatches.map(policy => {
            const isActive = activePolicy?.id === policy.id;
            const isOpen = isActive && panelOpen;
            return <button key={policy.id} id={`plan-route-${policy.id}`} type="button" className="wb-route-link"
              aria-current={isActive ? 'page' : undefined} aria-expanded={isOpen}
              aria-controls={isOpen ? 'plan-policy-panel' : undefined}
              onClick={() => { if (isActive) setPanelOpen(open => !open); else onNavigate(policyPlanPath(policy.id)); }}>
              <BookOpen size={18} aria-hidden="true"/>
              <span><strong>{policy.short || policy.name}</strong><small>{isOpen ? '收起政策核对' : '查看政策核对'}</small></span>
              <ChevronRight size={17} aria-hidden="true"/>
            </button>;
          })}
        </nav>}
        {!goals?.length && onNavigate && <button className="wb-aside-btn" onClick={() => onNavigate('/quiz')}>匹配来港路径 <ArrowRight size={14}/></button>}

        <div className="wb-rule" aria-hidden="true"/>

        <p className="wb-progress-label">清单完成度</p>
        <p className="wb-progress-num"><strong>{progress.done}</strong> / {progress.total} 项（{pct}%）</p>
        <div className="wb-bar" role="progressbar" aria-valuenow={pct} aria-valuemin="0" aria-valuemax="100" aria-label="准备清单完成度"><span style={{ width: `${pct}%` }}/></div>

        <ul className="wb-counts">
          <li><i className="wb-ring wb-ring-done" aria-hidden="true"/><span>已完成</span><b>{progress.done}</b></li>
          <li><i className="wb-ring wb-ring-doing" aria-hidden="true"/><span>进行中</span><b>{progress.doing}</b></li>
          <li><i className="wb-ring" aria-hidden="true"/><span>待开始</span><b>{progress.todo}</b></li>
        </ul>
      </aside>
      <PlanResizeHandle name="sidebar" label="调整计划侧栏宽度" {...resize}/>

      <div className="wb-main">
        {notice && <p className="plan-notice" role="status">{notice}</p>}
        {policyId && !activePolicy && <p className="plan-notice" role="status">这条路线不在当前匹配结果中。可以在「我的计划」继续查看已保存的待办。</p>}
        {/* 面板收起后，主区留一条可再次打开的入口；路线保持选中 */}
        {activePolicy && !panelOpen && <section className="wb-policy-bar" aria-label="政策核对">
          <div className="wb-policy-name">
            <BookOpen size={21} aria-hidden="true"/>
            <div>
              <h2>{activePolicy.name}</h2>
              <p>政策核对{checksSummary ? ` · ${checksSummary}` : ''}</p>
            </div>
          </div>
          <button type="button" className="wb-route-action" aria-expanded={false} onClick={() => setPanelOpen(true)}>
            在右侧打开 <PanelRight size={15} aria-hidden="true"/>
          </button>
        </section>}
        <section className="wb-next" aria-label="下一步行动">
          <div className="wb-next-head">
            <Flag size={26} className="wb-next-flag" aria-hidden="true"/>
            <div className="wb-next-main">
              <h2 className="wb-next-title"><span>下一步：</span>{nextTask ? nextTask.title : '从第一项准备事项开始'}</h2>
              <p className="wb-next-meta">
                {nextTask
                  ? (nextTask.desc || '按你的节奏安排，可在清单里随时编辑。')
                  : progress.total ? '当前没有未完成的准备事项。'
                    : activePolicy ? '从逐项条件中加入相关待办，或手动添加。'
                      : '清单还是空的：添加一项，或先匹配来港路径。'}
              </p>
            </div>
          </div>
          {nextTask && <div className={`wb-next-datebox ${nextTask.due && nextTask.due < today ? 'over' : ''}`}>
            <CalendarDays size={20} aria-hidden="true"/>
            <div>
              {nextTask.due && <small>{nextTask.due < today ? '已逾期 · 截止日期' : '建议完成日期'}</small>}
              <strong>{nextTask.due ? fmtDue(nextTask.due) : '未设置截止日期'}</strong>
            </div>
          </div>}
          {nextTask && <button type="button" className="wb-route-action" onClick={() => locateTask(nextTask.id)}>定位待办</button>}
        </section>

        {/* 四张原有计划卡片：准备清单、邮件更新、截止时间、最近动态。 */}
        <div className={`wb-squares ${resize.layout.rows ? 'wb-sized-rows' : ''}`} style={{
          '--wb-column-weight': resize.layout.columns ? `${resize.layout.columns}fr` : undefined,
          '--wb-other-column-weight': resize.layout.columns ? `${100 - resize.layout.columns}fr` : undefined,
          '--wb-first-row': resize.layout.rows ? `${resize.layout.rows}px` : undefined
        }}>
          <PlanResizeHandle name="columns" label="调整卡片列宽" {...resize}/>
          <PlanResizeHandle name="rows" label="调整卡片行高" {...resize}/>
          {/* —— 1 准备清单 —— */}
          <section className={`wb-card wb-list ${moreOpen.list ? 'is-open' : ''}`} aria-label="准备清单">
            <header className="wb-card-head">
              <h2 id="plan-checklist-title" tabIndex={-1}><ListChecks size={19} aria-hidden="true"/>准备清单<span className="wb-count">（共 {progress.total} 项）</span></h2>
              <div className="wb-tools">
                <div className="wb-seg" role="group" aria-label="筛选任务">
                  <button className={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')} aria-pressed={filter === 'all'}>全部</button>
                  <button className={filter === 'open' ? 'on' : ''} onClick={() => setFilter('open')} aria-pressed={filter === 'open'}>未完成</button>
                </div>
              </div>
            </header>

            <div className="wb-card-body">
              <div className="wb-card-inner">
                {activePolicy && <div className="wb-policy-filter">
                  <span>当前仅显示：{activePolicy.short || activePolicy.name}相关事项</span>
                  <button type="button" className="wb-link" onClick={() => {
                    setFilter('all');
                    onNavigate('/plan');
                    document.getElementById('plan-checklist-title')?.focus({ preventScroll: true });
                  }}>显示全部</button>
                </div>}
                {addOpen && <form className="wb-add" onSubmit={addItem}>
                  <input id="plan-new-task-title" aria-label="新任务名称" placeholder="添加一项准备事项…" value={newTitle} onChange={(e) => setNewTitle(e.target.value)}/>
                  <label className="wb-add-due"><CalendarDays size={14} aria-hidden="true"/><input aria-label="截止日期" type="date" required={addRequiresDue} value={newDue} onChange={(e) => setNewDue(e.target.value)}/></label>
                  <button className="wb-btn solid sm">添加</button>
                </form>}
                {addError && <p className="wb-inline-error" role="alert">{addError}</p>}

                {progress.total === 0
                  ? <div className="wb-empty">
                      <Sparkles size={20} aria-hidden="true"/>
                      <p>{activePolicy ? '这条路线还没有准备事项。可从政策条件中加入对应待办。' : '清单还没有内容。可以先完成三步匹配，把匹配结果加入计划。'}</p>
                      <div className="wb-empty-actions">
                        {activePolicy
                          ? <button className="wb-btn solid sm" onClick={() => setPanelOpen(true)}>查看逐项条件</button>
                          : onNavigate && <button className="wb-btn solid sm" onClick={() => onNavigate('/quiz')}>去匹配来港路径</button>}
                        <button className="wb-btn quiet sm" onClick={() => focusAdd()}>手动添加</button>
                      </div>
                    </div>
                  : <ul className="wb-rows">
                      {(moreOpen.list ? visible : visible.slice(0, 4)).map((item) => {
                        const itemGuideId = guideIdForPlanItem(item);
                        const topics = taskTopics[item.source?.key] || [];
                        const rowBatch = batchOf(taskPolicyOf(item.source?.key));
                        const related = rowBatch?.results?.find(post => topics.some(topic => post.evidence?.[topic]));
                        const evidence = related && related.evidence[topics.find(topic => related.evidence[topic])];
                        const isOver = item.due && !item.done && item.due < today;
                        const [chipCls, chipText] = chipOf(item);
                        const linkedPolicy = activePolicy || policyMatches.find(policy =>
                          item.source?.policyId ? item.source.policyId === policy.id : taskBelongsToPolicy(policy.id, item.source?.key));
                        const conditionLinks = policyChecksForTask(linkedPolicy, item.source?.key);
                        const isExpanded = conditionLinks.length > 0 && expandedTaskId === item.id;
                        return <li key={item.id} id={`plan-task-${item.id}`} tabIndex={-1}
                          className={`wb-row ${item.done ? 'is-done' : ''} ${isExpanded ? 'wb-row-expanded' : ''}`}>
                          <label className="plan-check">
                            <input type="checkbox" checked={item.done} disabled={busyId === item.id} onChange={() => toggleDone(item)} aria-label={item.done ? `重新打开「${item.title}」` : `完成「${item.title}」`}/>
                            <span className="plan-box">{item.done && <Check size={15} strokeWidth={3}/>}</span>
                          </label>
                          {editingId === item.id
                            ? <form className="wb-edit" onSubmit={saveEdit}>
                                <input value={editTitle} maxLength={120} onChange={(e) => setEditTitle(e.target.value)} aria-label="任务名称"/>
                                <select value={editStage} onChange={event => setEditStage(event.target.value)} aria-label="任务状态">
                                  <option value="auto">自动判断</option>
                                  <option value="todo">待开始</option>
                                  <option value="doing">进行中</option>
                                  <option value="done">已完成</option>
                                </select>
                                <input type="date" value={editDue} onChange={(e) => setEditDue(e.target.value)} aria-label="截止日期"/>
                                <button className="wb-btn solid sm" disabled={busyId === item.id || !editTitle.trim()}>保存</button>
                                <button type="button" className="wb-btn quiet sm" disabled={busyId === item.id} onClick={() => setEditingId(null)}>取消</button>
                                {editError && <p className="wb-inline-error" role="alert">{editError}</p>}
                              </form>
                            : <div className="wb-row-main">
                                <strong>{item.title}</strong>
                                {!tour && itemGuideId && <button type="button" className="wb-link wb-task-toggle"
                                  onClick={() => onNavigate(guidePath({ topic: itemGuideId }))}>
                                  查看办事指引 <ArrowRight size={13} aria-hidden="true"/>
                                </button>}
                                <small>{item.source?.label || '手动添加'}{item.doneAt ? ` · 完成于 ${fmtDay(item.doneAt)}` : ''}{related && <> · <button className="wb-link" aria-haspopup="dialog" aria-expanded={selectedExperience?.id === item.id} onClick={event => setSelectedExperience(selectedExperience?.id === item.id ? null : { anchor: event.currentTarget, id: item.id, title: item.title, post: related, evidence })}>看办理要点 ›</button></>}</small>
                                {conditionLinks.length > 0 && <button type="button" className="wb-link wb-task-toggle"
                                  aria-expanded={isExpanded} aria-controls={isExpanded ? `plan-task-conditions-${item.id}` : undefined}
                                  onClick={() => setExpandedTaskId(isExpanded ? null : item.id)}>
                                  {isExpanded ? '收起说明' : '查看对应政策条件'}
                                </button>}
                              </div>}
                          {editingId !== item.id && <><span className={`wb-due ${isOver ? 'over' : ''}`}>{item.due ? fmtDue(item.due) : ''}</span>
                          <span className={`wb-state ${chipCls}`}>{chipText}</span>
                          <span className="wb-row-act">
                            {item.done
                              ? <button className="wb-link" disabled={busyId === item.id} onClick={() => toggleDone(item)}>重新打开</button>
                              : null}
                            <button type="button" className="wb-mint-action" onClick={() => startEdit(item)} aria-label={`编辑「${item.title}」`}><Pencil size={14} aria-hidden="true"/>编辑</button>
                            {noteButton('task', item, item.title, 'checklist')}
                            <button type="button" className="wb-link wb-delete-action" disabled={Boolean(busyId)}
                              aria-expanded={deleteTarget === item.id} aria-controls={deleteTarget === item.id ? `delete-${item.id}` : undefined}
                              aria-label={`删除「${item.title}」`} onClick={() => { setDeleteTarget(item.id); setDeleteError(''); }}>
                              <Trash2 size={13} aria-hidden="true"/>删除
                            </button>
                          </span></>}
                          {deleteTarget === item.id && <div className="wb-delete-confirm" id={`delete-${item.id}`}>
                            <p>删除「{item.title}」？此操作不可恢复。</p>
                            <button type="button" className="wb-btn quiet sm wb-delete-action" disabled={Boolean(busyId)} onClick={() => removeItem(item)}>
                              {busyId === item.id ? '删除中…' : '确认删除'}
                            </button>
                            <button type="button" className="wb-btn quiet sm" disabled={Boolean(busyId)} onClick={() => setDeleteTarget(null)}>取消</button>
                            {deleteError && <p role="alert">{deleteError}</p>}
                          </div>}
                          {isExpanded && <div className="wb-task-conditions" id={`plan-task-conditions-${item.id}`}>
                            <strong>对应政策条件</strong>
                            {conditionLinks.map(({ check, index }) => <div className="wb-task-condition" key={index}>
                              <span>{check.label}</span>
                              <span className={`check-state ${check.status}`}>{checkText[check.status]}</span>
                              {activePolicy && <button type="button" className="wb-link" onClick={() => goToCondition(index)}>定位对应条件</button>}
                            </div>)}
                            {item.source.key === 'study-financial'
                              ? <p>用于证明能负担在港的学费、生活费和住宿费。院校担任保证人时，由申请人准备经济状况证明；个人担任保证人时，请查阅保证人的材料要求。</p>
                              : item.desc && <p>{item.desc}</p>}
                            <div className="wb-policy-sources">
                              {linkedPolicy.source && <a href={linkedPolicy.source} target="_blank" rel="noopener noreferrer">
                                查看官方文件清单 <ExternalLink size={13} aria-hidden="true"/>
                              </a>}
                              {!activePolicy && <button type="button" className="wb-link" onClick={() => onNavigate(policyPlanPath(linkedPolicy.id, item.source.key))}>查看该路线</button>}
                            </div>
                          </div>}
                        </li>;
                      })}
                      {visible.length === 0 && <li className="wb-none">没有未完成的任务——全部搞定了。</li>}
                    </ul>}
                {visible.length > 4 && <div className="wb-more"><button className="wb-link" onClick={() => togMore('list')} aria-expanded={moreOpen.list}>{moreOpen.list ? '收起' : `查看全部 ${visible.length} 项 ›`}</button></div>}
              </div>
            </div>

            <footer className="wb-card-foot">
              <span>共 {progress.total} 项 · 已完成 {progress.done} 项</span>
              <button className="wb-link" onClick={() => focusAdd()}><Plus size={13} aria-hidden="true"/>添加事项</button>
            </footer>
          </section>

          {/* —— 2 邮件更新 —— */}
          <aside id="plan-mail-updates" className={`wb-card wb-mail ${moreOpen.mail ? 'is-open' : ''}${!tour && !email.connected && pending.length === 0 ? ' wb-mail-empty' : ''}`} aria-label="邮件更新" tabIndex={-1}>
            <header className="wb-card-head">
              <h2><Mail size={19} aria-hidden="true"/>邮件更新</h2>
              {pending.length > 0 && <span className="wb-badge">{pending.length} 项待确认</span>}
              {!tour && (email.connected || pending.length > 0) && (email.connected && !emailAuthExpired
                ? <button type="button" className="wb-mail-header-action" onClick={() => doSync(false)} disabled={syncing}>
                    <RotateCcw size={14} aria-hidden="true"/>{syncing ? '同步中…' : '同步邮件'}
                  </button>
                : <button type="button" className="wb-mail-header-action" onClick={() => connect(emailAuthExpired ? email.provider || 'gmail' : 'outlook')} disabled={connecting || syncing}>
                    {connecting ? '正在开启授权…' : emailAuthExpired ? `重新连接 ${emailProvider}` : '连接 Outlook'}<ArrowRight size={14} aria-hidden="true"/>
                  </button>)}
            </header>

            <div className="wb-card-body">
              <div className="wb-card-inner">
            {pending.length === 0
              ? <div className="wb-mini-empty">
                  {!tour && !email.connected ? <div className="wb-mail-disconnected">
                    <Mail size={42} strokeWidth={1.6} aria-hidden="true"/>
                    <h3>还没连接邮箱</h3>
                    <p>连接 Outlook，让申请邮件自动归入这里。</p>
                    <button type="button" className="wb-mail-empty-connect" onClick={() => connect('outlook')} disabled={connecting || syncing}>
                      {connecting ? '正在开启授权…' : '连接 Outlook'}<ArrowRight size={17} aria-hidden="true"/>
                    </button>
                    <p className="wb-mail-empty-note">仅支持个人 Microsoft 邮箱<br/>只读授权 · 返回后同步 · 待办由你确认</p>
                  </div> : <p>{syncing ? (tour ? '正在载入示例邮件…' : '正在读取申请相关邮件…') : '暂无待确认更新。'}</p>}
                </div>
              : <ul className="wb-mails">
                  {(moreOpen.mail ? pending : pending.slice(0, 3)).map((c) => <li key={c.id} className="wb-mail-item">
                    <div className="wb-mail-line"><button className="wb-mail-row" onClick={() => setOpenCid(openCid === c.id ? null : c.id)} aria-expanded={openCid === c.id}>
                      <i className="wb-mdot" aria-hidden="true"/>
                      <strong>{c.suggestion.title}</strong>
                      <span className="wb-mail-date">{c.suggestion.due ? fmtDue(c.suggestion.due) : '日期待确认'}</span>
                    </button>{noteButton('mail', c, c.suggestion.title, 'pending')}</div>
                    {openCid === c.id && <div className="wb-mail-detail">
                      {editCid === c.id
                        ? <div className="wb-mail-edit">
                            <input value={editC.title} onChange={(e) => setEditC({ ...editC, title: e.target.value })} aria-label="任务名称"/>
                            <input type="date" value={editC.due} onChange={(e) => setEditC({ ...editC, due: e.target.value })} aria-label="截止日期"/>
                            <div className="wb-mail-edit-actions">
                              <button className="wb-btn solid sm" disabled={busyId === c.id || !editC.title.trim()} onClick={() => saveConfirmEdit(c)}>保存</button>
                              <button className="wb-btn quiet sm" onClick={() => setEditCid(null)}>取消</button>
                            </div>
                          </div>
                        : <>
                            <p className="wb-mail-suggest">[{CATEGORY_LABEL[c.category] || c.category}] {SUGGEST_LABEL[c.suggestion.type]}：{c.suggestion.title}</p>
                            {c.mailSubject && <p className="wb-mail-note">{[c.mailSubject, c.mailFrom, fmtDate(c.extractedAt)].filter(Boolean).join(' · ')}</p>}
                            {c.snippet && <blockquote className="wb-snippet">「{c.snippet}」</blockquote>}
                            <p className="wb-mail-note">{c.mailId?.startsWith('outlook-') && OUTLOOK_GUIDANCE[c.category] || '确认后才会改动清单。'}</p>
                            <div className="wb-mail-actions">
                              <button className="wb-btn solid sm" disabled={busyId === c.id || (c.suggestion.type !== 'note' && !c.suggestion.title.trim())} onClick={() => confirm(c)}>{c.suggestion.type === 'note' ? '确认记录' : '确认并加入'}</button>
                              <button type="button" className="wb-mint-action" onClick={() => { setEditCid(c.id); setEditC({ title: c.suggestion.title, due: c.suggestion.due }); }}><Pencil size={14} aria-hidden="true"/>编辑</button>
                              <button className="wb-link muted" disabled={busyId === c.id} onClick={() => ignore(c)}>忽略</button>
                            </div>
                          </>}
                    </div>}
                  </li>)}
                </ul>}
            {pending.length > 3 && <div className="wb-more"><button className="wb-link" onClick={() => togMore('mail')} aria-expanded={moreOpen.mail}>{moreOpen.mail ? '收起' : `查看全部 ${pending.length} 条 ›`}</button></div>}
            {annotatedMail.length > 0 && <div className="wb-mail-archive">
              <button className="wb-link" aria-expanded={annotatedMailOpen} onClick={() => setAnnotatedMailOpen(open => !open)}>已处理的邮件注释（{annotatedMail.length}）</button>
              {annotatedMailOpen && <ul>{annotatedMail.map(c => <li key={c.id}>
                <span>{c.suggestion.title}</span>
                {noteButton('mail', c, c.suggestion.title, 'archive')}
              </li>)}</ul>}
            </div>}
              </div>
            </div>

            <footer className={`wb-mail-foot${!tour && !email.connected && pending.length === 0 ? ' wb-mail-foot-empty' : ''}`}>
              {tour ? <>
                {!email.demo && <button className="wb-mail-connect" onClick={() => doSync(true)} disabled={syncing}><Mail size={16} aria-hidden="true"/>{syncing ? '载入中…' : '载入示例邮件'}</button>}
                <p className="wb-mail-note">正式使用时，连接 Outlook 并同意只读授权。同步后由你确认待办。</p>
              </> : <>
              {email.connected && <p className="wb-mail-state"><Mail size={13} aria-hidden="true"/>{`已连接 ${emailProvider}${email.account ? ` · ${email.account}` : ''}`}</p>}
              {!email.connected && pending.length > 0 && outlookConfigured && <p className="wb-mail-note">
                仅支持个人 Microsoft 邮箱（如 Outlook.com、Hotmail）。<br/>
                在微软登录并同意只读授权，返回后自动同步一次。待办由你确认。
              </p>}
              {email.connected && !emailAuthExpired && <p className="wb-mail-note">{email.provider === 'outlook'
                ? '同步会识别补件、面试和申请通知。核对后再确认更新。'
                : '手动同步会将必要的邮件片段交给 AI 提取待办，确认后才更新清单。'}</p>}
              <div className="wb-mail-actions">
                {email.connected && <button className="wb-link muted" onClick={disconnect} disabled={busyId === 'email'}>断开邮箱</button>}
                {!email.connected && gmailConfigured && <button className="wb-link" onClick={() => connect('gmail')} disabled={connecting || syncing}>连接 Gmail</button>}
                <button type="button" className="wb-link" aria-expanded={settingsOpen} aria-controls="plan-email-settings" onClick={() => setSettingsOpen(o => !o)}>
                  <Settings size={14} aria-hidden="true"/>邮箱与同步设置
                </button>
              </div>
              {email.lastSyncStatus === 'failed' && !syncMsg && <p className="wb-mail-err">上次邮件同步失败，可重试。</p>}
              {email.lastSyncStatus === 'auth_expired' && <p className="wb-mail-err">授权已失效，请重新连接；已确认任务会保留。</p>}
              {settingsOpen && <div className="wb-mail-settings" id="plan-email-settings">
                <p>{outlookConfigured
                  ? 'Outlook 只读同步会检查最近 30 天收件箱里最新的 10 封邮件，并在本服务内生成待确认建议。'
                  : 'Outlook 暂时无法连接。'}</p>
              </div>}
              </>}
              {syncMsg && <p className={`wb-sync-msg ${syncMsg.tone}`} role="status">{syncMsg.text}</p>}
            </footer>
          </aside>

          {/* —— 3 近期截止时间 —— */}
          <section className={`wb-card wb-due ${moreOpen.due ? 'is-open' : ''}`} aria-label="近期截止时间">
            <header className="wb-card-head"><h2><Clock size={18} aria-hidden="true"/>近期截止时间</h2></header>
            <div className="wb-card-body">
              <div className="wb-card-inner">
                {dueList.length === 0
                  ? <div className="wb-mini-empty wb-due-empty"><p>还没有设置截止日期的任务</p>
                    <button type="button" className="wb-mint-action wb-create-due" onClick={() => focusAdd(true)}><Plus size={17} aria-hidden="true"/>新建任务并设截止日期</button>
                  </div>
                  : <ul className="wb-due-list">
                      {(moreOpen.due ? dueList : dueList.slice(0, 3)).map((t) => {
                        const [chipCls, chipText] = chipOf(t);
                        return <li key={t.id}>
                          <span className={`wb-due-date ${t.due < today ? 'over' : ''}`}>{fmtDue(t.due)}</span>
                          <span className="wb-due-title">{t.title}</span>
                          <span className="wb-due-actions"><span className={`wb-state ${chipCls}`}>{chipText}</span>
                            <button type="button" className="wb-mint-action" onClick={() => startEdit(t, true)} aria-label={`编辑「${t.title}」的截止日期`}><Pencil size={14} aria-hidden="true"/>编辑</button>
                            {noteButton('task', t, t.title, 'deadline')}
                          </span>
                        </li>;
                      })}
                    </ul>}
                {dueList.length > 3 && <div className="wb-more"><button className="wb-link" onClick={() => togMore('due')} aria-expanded={moreOpen.due}>{moreOpen.due ? '收起' : `查看全部 ${dueList.length} 项 ›`}</button></div>}
              </div>
            </div>
            {!tour && <PlanReminder/>}
            <footer className="wb-card-foot"><span>按截止日期由近到远排列</span></footer>
          </section>

          {/* —— 4 最近动态 —— */}
          <section className={`wb-card wb-act ${moreOpen.act ? 'is-open' : ''}`} aria-label="最近动态">
            <header className="wb-card-head"><h2><Activity size={18} aria-hidden="true"/>最近动态</h2></header>
            <div className="wb-card-body">
              <div className="wb-card-inner">
                {timeline.length === 0
                  ? <div className="wb-mini-empty"><p>还没有动态。添加或完成事项后会记录在这里。</p></div>
                  : <ul className="wb-act-list">
                      {(moreOpen.act ? timeline.slice(0, 8) : timeline.slice(0, 4)).map((t) => <li key={t.id}>
                        <i className="wb-act-dot" aria-hidden="true"/>
                        <span className="wb-act-text">{withNowrapDates(t.text)}</span>
                        <span className="wb-act-date">{fmtDay(t.at)}</span>
                        {t.confirmationId && <button className="wb-link muted" disabled={busyId === t.id} onClick={() => undo(t)}>撤销</button>}
                      </li>)}
                    </ul>}
                {timeline.length > 4 && <div className="wb-more"><button className="wb-link" onClick={() => togMore('act')} aria-expanded={moreOpen.act}>{moreOpen.act ? '收起' : `查看全部 ${Math.min(timeline.length, 8)} 条 ›`}</button></div>}
              </div>
            </div>
            <footer className="wb-card-foot"><span>最近 {Math.min(timeline.length, 8)} 条 · 完整记录保留在本会话</span></footer>
          </section>
        </div>

        <footer className="wb-foot">
          {onNavigate && <button className="wb-link muted" onClick={() => onNavigate(activePolicy ? '/policy-detail/' + encodeURIComponent(activePolicy.id) : '/quiz')}>
            {activePolicy ? '查看政策详情' : '返回政策匹配'} <ArrowRight size={13}/>
          </button>}
        </footer>
      </div>

      {panelVisible && <PolicyPanel ref={overlayOpen ? drawerRef : undefined} id="plan-policy-panel"
        className={`wb-side-panel${overlayOpen ? ' is-overlay' : ''}`} aria-labelledby="plan-policy-title"
        onCancel={overlayOpen ? event => { event.preventDefault(); closePanel(); } : undefined}
        onClick={overlayOpen ? event => {
          if (event.target !== event.currentTarget) return;
          const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect();
          if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) closePanel();
        } : undefined}>
        <header className="wb-side-head">
          <div className="wb-policy-name">
            <BookOpen size={21} aria-hidden="true"/>
            <div>
              <h2 id="plan-policy-title">{activePolicy.name}</h2>
              <p>政策核对{checksSummary ? ` · ${checksSummary}` : ''}</p>
            </div>
          </div>
          <button type="button" className="wb-side-close" aria-label="关闭政策面板" onClick={closePanel}>✕</button>
        </header>
        <div className="wb-side-body">
          {panelTaskError && <p className="wb-inline-error" role="alert">{panelTaskError}</p>}
          <ul>
            {checks.map((check, index) => {
              const item = checklist.find(row => policyChecksForTask(activePolicy, row.source?.key).some(link => link.index === index));
              const key = item?.source.key || state.policyTaskKeys?.find(candidate =>
                policyChecksForTask(activePolicy, candidate).some(link => link.index === index));
              return <li id={`plan-condition-${index}`} key={`${index}-${check.label}`} tabIndex={-1}>
                <div><strong>{check.label}</strong>{check.detail && <small>{check.detail}</small>}</div>
                <span className={`check-state ${check.status}`}>{checkText[check.status]}</span>
                {key && <button type="button" className="wb-link" disabled={Boolean(addingTaskKey)} onClick={() => goToLinkedTask(key, item)}>
                  {addingTaskKey === key ? '加入中…' : item ? '定位待办' : '加入计划并准备'}
                </button>}
              </li>;
            })}
            {checks.length === 0 && <li className="wb-none">这条路线暂无逐项条件记录。</li>}
          </ul>
          <div className="wb-policy-sources">
            {activePolicy.source && <a href={activePolicy.source} target="_blank" rel="noopener noreferrer">查看官方要求 <ExternalLink size={14} aria-hidden="true"/></a>}
            <button type="button" className="wb-link" onClick={() => onNavigate('/policy-detail/' + encodeURIComponent(activePolicy.id))}>打开政策详情</button>
          </div>
        </div>
      </PolicyPanel>}
    </div>

    {selectedExperience && selectedExperience.anchor.isConnected && <AnchoredPanel anchor={selectedExperience.anchor} label={selectedExperience.title + '办理要点'} onClose={() => setSelectedExperience(null)}>
      <div className="task-experience">
        <button className="experience-close" aria-label="关闭办理要点" onClick={() => {selectedExperience.anchor.focus(); setSelectedExperience(null);}}>×</button>
        <h3>{selectedExperience.title}</h3><small>知乎办理要点 · 非官方口径</small>
        <ExperienceTags item={selectedExperience.post}/>
        <strong>{selectedExperience.post.title}</strong>
        <p>{selectedExperience.evidence}</p>
        <ExperienceMeta item={selectedExperience.post}/>
        <a href={selectedExperience.post.url} target="_blank" rel="noopener noreferrer">查看知乎原文 ↗</a>
      </div>
    </AnchoredPanel>}

    {noteItem && <PlanNotePanel key={`${noteTarget.location}:${noteTarget.id}`} target={noteTarget} notes={noteItem.notes || []}
      onClose={() => setNoteTarget(null)} onChange={applyNotes}/>}
  </main>;
}
