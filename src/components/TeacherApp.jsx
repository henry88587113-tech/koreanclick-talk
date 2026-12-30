import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  MESSENGER_LANGUAGES,
  CLASS_KO,
  buildBatchCopyText,
  buildPersonalCopyText,
  pickTranslation,
  normalizeLangCode,
  formatKstDateTime,
} from '../lib/messengerCore.js';
import {
  approvalMap,
  buildStudentStatus,
  buildTeacherSummary,
  countStudentFilters,
  matchesStudentFilter,
  STUDENT_FILTERS,
  QUICK_ACTIONS,
  quickActionBody,
  quickActionByKey,
  penaltyStageOf,
  PENALTY_KINDS,
  PENALTY_REASON_PRESETS,
  readHeld,
  writeHeld,
  kstClock,
  isQuietHours,
  checkNotifyGuard,
  GUARD_REASON_LABEL,
  applyDirectRepliesToSummaries,
} from '../lib/teacherCore.js';
import {
  loadMessengerAdminBundle,
  loadAdminFeed,
  setMessagePinned,
  deleteManyMessagesAndReplies,
  addPenaltyEvent,
  deletePenaltyEvent,
  sendTeacherMessages,
  newBatchId,
} from '../lib/messengerService.js';
import { copyToClipboard, msOf, initials, timeKst } from '../lib/ui.js';
import OnboardingCard from './OnboardingCard.jsx';
import InstallButton from './InstallButton.jsx';
import BroadcastSheet from './BroadcastSheet.jsx';
import TeacherRoom from './TeacherRoom.jsx';
import GroupRoomsAdmin from './GroupRoomsAdmin.jsx';
import LearningDashboard from './LearningDashboard.jsx';

const LOCAL_PENALTY_KEY = 'kct.penalties.local.v1';

function readLocalPenalties() {
  try { const a = JSON.parse(localStorage.getItem(LOCAL_PENALTY_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch { return []; }
}
function writeLocalPenalties(list) {
  try { localStorage.setItem(LOCAL_PENALTY_KEY, JSON.stringify(list || [])); } catch { /* noop */ }
}
function heldStorage() {
  return typeof window !== 'undefined' ? window.localStorage : null;
}

export const TEACHER_TUTORIAL_KEY = 'kct.tutorial.teacher.v1';

function readTutorialDone() {
  try { return localStorage.getItem(TEACHER_TUTORIAL_KEY) === '1'; } catch { return false; }
}
function writeTutorialDone() {
  try { localStorage.setItem(TEACHER_TUTORIAL_KEY, '1'); } catch { /* noop */ }
}

function groupBatches(messages, replies) {
  const map = new Map();
  for (const m of messages || []) {
    const key = m.batch_id || m.id;
    if (!map.has(key)) {
      map.set(key, {
        batchId: key,
        kind: m.kind || 'text',
        textKo: '',
        pinned: false,
        dueLabel: '',
        dueDate: '',
        createdTs: 0,
        created_at: m.created_at || '',
        messages: [],
      });
    }
    const g = map.get(key);
    g.messages.push(m);
    if (!g.createdTs || (Number(m.created_ts) || 0) > g.createdTs) {
      g.createdTs = Number(m.created_ts) || 0;
      g.created_at = m.created_at || g.created_at;
    }
    if (m.pinned) g.pinned = true;
    if (!g.dueLabel && m.due_label) { g.dueLabel = m.due_label; g.dueDate = m.due_date || ''; }
  }
  const replyByMessage = new Map();
  for (const r of replies || []) {
    if (!replyByMessage.has(r.message_id)) replyByMessage.set(r.message_id, []);
    replyByMessage.get(r.message_id).push(r);
  }
  const out = [];
  for (const g of map.values()) {
    g.messages.sort((a, b) => String(a.student_name || '').localeCompare(String(b.student_name || ''), 'ko'));
    const first = g.messages[0] || {};
    g.textKo = first.text_ko || '';
    g.targetCount = g.messages.length;
    g.confirmedCount = g.messages.filter((m) => m.confirmed === true).length;
    g.unconfirmedMessages = g.messages.filter((m) => m.confirmed !== true);
    let replyCount = 0;
    let pendingReply = false;
    for (const m of g.messages) {
      const rs = replyByMessage.get(m.id) || [];
      const lastStudent = rs.filter((r) => r.from_role === 'student').sort((a, b) => (Number(b.created_ts) || 0) - (Number(a.created_ts) || 0))[0];
      const lastTeacher = rs.filter((r) => r.from_role === 'teacher').sort((a, b) => (Number(b.created_ts) || 0) - (Number(a.created_ts) || 0))[0];
      const mine = rs.filter((r) => r.from_role === 'student').length;
      replyCount += mine;
      if (lastStudent && (!lastTeacher || (Number(lastStudent.created_ts) || 0) > (Number(lastTeacher.created_ts) || 0))) pendingReply = true;
      m._replies = rs;
      m._replyCount = mine;
    }
    g.replyCount = replyCount;
    g.pendingReply = pendingReply;
    g.classIds = [...new Set(g.messages.map((m) => m.student_class_id).filter(Boolean))];
    out.push(g);
  }
  out.sort((a, b) => b.createdTs - a.createdTs);
  return out;
}

/** 학생별 채팅방 미리보기 — 마지막 메시지·안 읽음·답장 대기 */
function buildChatSummaries(roster, messages, replies) {
  const map = new Map();
  for (const s of roster || []) {
    map.set(s.uid, {
      student: s,
      messages: [],
      lastTs: 0,
      lastText: '',
      lastKind: '',
      unconfirmed: 0,
      pendingReply: false,
    });
  }
  const replyByMsg = new Map();
  for (const r of replies || []) {
    if (!replyByMsg.has(r.message_id)) replyByMsg.set(r.message_id, []);
    replyByMsg.get(r.message_id).push(r);
  }
  for (const m of messages || []) {
    const hit = map.get(m.student_uid);
    if (hit) {
      hit.messages.push(m);
      if (msOf(m) > hit.lastTs) {
        hit.lastTs = msOf(m);
        hit.lastKind = m.kind || 'text';
        hit.lastText = m.kind === 'report' ? '📊 학습 리포트' : (m.text_ko || '');
      }
      if (m.confirmed !== true) hit.unconfirmed += 1;
      const rs = replyByMsg.get(m.id) || [];
      for (const r of rs) {
        if (msOf(r) > hit.lastTs) {
          hit.lastTs = msOf(r);
          hit.lastKind = r.from_role === 'teacher' ? 'text' : 'student_reply';
          hit.lastText = r.from_role === 'teacher' ? `↩️ ${r.text_ko || ''}` : `💬 ${r.text_ko || r.text_original || ''}`;
        }
      }
      const lastStudent = rs.filter((r) => r.from_role === 'student').sort((a, b) => msOf(b) - msOf(a))[0];
      const lastTeacher = rs.filter((r) => r.from_role === 'teacher').sort((a, b) => msOf(b) - msOf(a))[0];
      if (lastStudent && (!lastTeacher || msOf(lastStudent) > msOf(lastTeacher))) hit.pendingReply = true;
    }
  }
  for (const val of map.values()) val.messages.sort((a, b) => msOf(a) - msOf(b));
  return map;
}

export default function TeacherApp({ user, t, onLogout }) {
  const [bundle, setBundle] = useState({ loading: true, error: '', roster: [], sources: {}, counts: {}, loadedAt: 0 });
  const [feed, setFeed] = useState({ loading: true, error: '', messages: [], replies: [] });
  const [tab, setTab] = useState('chats');
  const [roomUid, setRoomUid] = useState('');
  // 📊 학습 현황 → 👏 칭찬 톡 / 📢 격려 톡 : 1:1 톡방을 열면서 입력창에 초안을 채워 둔다(자동 발송 아님)
  const [roomDraft, setRoomDraft] = useState('');
  const openStudentRoom = useCallback((uid, draft = '') => {
    if (!uid) return;
    setRoomDraft(String(draft || ''));
    setRoomUid(uid);
  }, []);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [classFilter, setClassFilter] = useState('');
  // 🎓 2027 정식 모수 분리 + 패널티 관리 상태
  const [studentFilter, setStudentFilter] = useState('all');
  const [penaltyTarget, setPenaltyTarget] = useState(null);
  const [penaltyReason, setPenaltyReason] = useState('');
  const [penaltyBusy, setPenaltyBusy] = useState(false);
  const [confirmDialog, setConfirmDialog] = useState(null);
  const [localPenalties, setLocalPenalties] = useState(readLocalPenalties);
  const [held, setHeld] = useState(() => readHeld(heldStorage()));
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [expandedBatch, setExpandedBatch] = useState('');
  const [deletingBatch, setDeletingBatch] = useState('');
  const [copiedKey, setCopiedKey] = useState('');
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetInitial, setSheetInitial] = useState(null);
  const [showTutorial, setShowTutorial] = useState(() => !readTutorialDone());
  const [toast, setToast] = useState('');
  const toastTimer = useRef(null);

  const showToast = useCallback((msg) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 3500);
  }, []);

  const reloadFeed = useCallback(async () => {
    try {
      const f = await loadAdminFeed();
      setFeed({ loading: false, error: '', messages: f.messages || [], replies: f.replies || [] });
    } catch (e) {
      setFeed((p) => ({ ...p, loading: false, error: String(e?.code || e?.message || 'feed_failed') }));
    }
  }, []);

  const loadAll = useCallback(async () => {
    setBundle((p) => ({ ...p, loading: true, error: '' }));
    setFeed((p) => ({ ...p, loading: true, error: '' }));
    try {
      const b = await loadMessengerAdminBundle();
      setBundle({ loading: false, error: '', roster: b.roster, sources: b.sources, counts: b.counts, loadedAt: Date.now() });
    } catch (e) {
      setBundle((p) => ({ ...p, loading: false, error: String(e?.code || e?.message || 'load_failed') }));
    }
    await reloadFeed();
  }, [reloadFeed]);

  useEffect(() => { loadAll(); }, [loadAll]);

  // ⏱ 방해금지 시간(22:00~08:30 KST)·3일 미접속 계산을 30초마다 새로 계산한다.
  useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);
  const refreshHeld = useCallback(() => setHeld(readHeld(heldStorage())), []);

  const finishTutorial = () => { writeTutorialDone(); setShowTutorial(false); };

  const roster = bundle.roster;
  const rosterByUid = useMemo(() => new Map((roster || []).map((s) => [s.uid, s])), [roster]);
  const groups = useMemo(() => groupBatches(feed.messages, feed.replies), [feed.messages, feed.replies]);
  const summaries = useMemo(() => {
    const map = buildChatSummaries(roster, feed.messages, feed.replies);
    // 🆕 v1.0.4 — 선생님 메시지가 없어도 학생이 먼저 보낸 메시지(direct 스레드)를 인박스에 표시(답장 대기 포함)
    applyDirectRepliesToSummaries(map, feed.replies, feed.messages.map((m) => m.id));
    return map;
  }, [roster, feed.messages, feed.replies]);

  // 🎓 2027 정식 학생 분류 + 실제 학습 기록 상태 — 상단 집계·배지·필터가 모두 이 한 계산을 공유한다.
  const approvalsByUid = useMemo(() => approvalMap((bundle.sources || {}).approvals || []), [bundle.sources]);
  const allPenalties = useMemo(
    () => [...((bundle.sources || {}).penalties || []), ...localPenalties],
    [bundle.sources, localPenalties],
  );
  const statusSources = useMemo(
    () => ({ ...(bundle.sources || {}), penalties: allPenalties }),
    [bundle.sources, allPenalties],
  );
  const allRows = useMemo(() => {
    const list = [...summaries.values()].map((row) => ({
      ...row,
      status: buildStudentStatus(row.student, statusSources, { now: nowTick || Date.now(), approvalsByUid }),
    }));
    const rosterIndex = new Map((roster || []).map((s, i) => [s.uid, i]));
    list.sort((a, b) => {
      if (a.lastTs || b.lastTs) return b.lastTs - a.lastTs;
      return (rosterIndex.get(a.student.uid) ?? 999) - (rosterIndex.get(b.student.uid) ?? 999);
    });
    return list;
  }, [summaries, roster, statusSources, nowTick, approvalsByUid]);
  const summary = useMemo(() => buildTeacherSummary(allRows), [allRows]);
  const filterCounts = useMemo(() => countStudentFilters(allRows), [allRows]);

  const chatRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allRows.filter((row) => {
      if (!matchesStudentFilter(row, studentFilter)) return false;
      if (!q) return true;
      return `${row.student.name} ${row.student.classLabel} ${row.lastText}`.toLowerCase().includes(q);
    });
  }, [allRows, query, studentFilter]);

  const visibleGroups = useMemo(() => {
    const q = query.trim().toLowerCase();
    return groups.filter((g) => {
      if (filter === 'replies' && !g.pendingReply) return false;
      if (filter === 'unread' && g.unconfirmedMessages.length === 0) return false;
      if (classFilter && !g.classIds.includes(classFilter)) return false;
      if (q) {
        const hay = [g.textKo, ...g.messages.map((m) => `${m.student_name || ''} ${pickTranslation(m, 'translated')} ${m.text_ko || ''}`)].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [groups, filter, classFilter, query]);

  const pendingReplyCount = useMemo(() => groups.filter((g) => g.pendingReply).length, [groups]);
  const unreadGroupCount = useMemo(() => groups.filter((g) => g.unconfirmedMessages.length > 0).length, [groups]);
  const pendingChatCount = useMemo(() => [...summaries.values()].filter((r) => r.pendingReply).length, [summaries]);

  const openBroadcast = (presetUid) => {
    if (presetUid) {
      const s = rosterByUid.get(presetUid);
      setSheetInitial({
        source: 'preset',
        kind: 'text',
        bodyKo: '',
        targetMode: 'students',
        classId: '',
        selectedUids: [presetUid],
        langByUid: {},
        editedByUid: {},
        dueDate: '',
        dueLabel: '',
        pinned: false,
        batchId: newBatchId(),
        note: `${s?.name || '학생'}님에게 보낼 내용을 한 줄로 쓰거나 템플릿을 눌러 주세요.`,
      });
    } else {
      setSheetInitial(null);
    }
    setSheetOpen(true);
  };

  const openRemindDraft = (group) => {
    const unconfirmed = group.unconfirmedMessages || [];
    const first = group.messages[0] || {};
    setSheetInitial({
      source: 'remind',
      kind: group.kind,
      bodyKo: first.text_ko || group.textKo,
      targetMode: 'students',
      classId: '',
      selectedUids: unconfirmed.map((m) => m.student_uid),
      langByUid: {},
      editedByUid: {},
      dueDate: group.dueDate || '',
      dueLabel: group.dueLabel || '',
      pinned: !!group.pinned,
      batchId: newBatchId(),
      remindOf: group.batchId,
      note: `[안 읽은 학생만 다시 알림] ${unconfirmed.length}명에게 다시 보낼 확인 카드를 열었어요.`,
    });
    setSheetOpen(true);
  };

  const onSent = async (res) => {
    setSheetOpen(false);
    if (res?.batchId) setExpandedBatch(res.batchId);
    setTab('sent');
    await reloadFeed();
  };

  /* ─────────── 학생 카드 빠른 액션 — [독려 톡] [케어 톡] [웹진 링크] ─────────── */
  const openQuickDraft = (row, actionKey) => {
    const action = quickActionByKey(actionKey);
    if (!action || !row) return;
    const s = row.student;
    const bodyKo = quickActionBody(actionKey, { name: s.name, week: row.status?.week || 1 });
    setSheetInitial({
      source: 'quick',
      trigger: action.trigger,
      quickAction: actionKey,
      kind: 'text',
      bodyKo,
      targetMode: 'students',
      classId: '',
      selectedUids: [s.uid],
      langByUid: {},
      editedByUid: {},
      dueDate: '',
      dueLabel: '',
      pinned: false,
      batchId: newBatchId(),
      note: `[${action.emoji} ${action.label}] ${s.name}님에게 보낼 확인 카드를 열었어요. 번역을 확인하고 [보내기]를 눌러야 전송돼요.`,
    });
    setSheetOpen(true);
  };

  /* ─────────── 🚨 패널티 기록 (경고 +1 / 되돌리기 / 영구제적) ─────────── */
  const penaltyNotice = useCallback(async (student, kind, reason) => {
    const localEvent = {
      id: `local_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      student_uid: student.uid,
      student_name: student.name,
      kind,
      delta: kind === PENALTY_KINDS.warning ? 1 : kind === PENALTY_KINDS.undo ? -1 : 0,
      reason: String(reason || '').slice(0, 200),
      created_at: new Date().toISOString(),
      created_ts: Date.now(),
      created_by: String(user?.email || ''),
      localOnly: true,
    };
    try {
      const saved = await addPenaltyEvent({ student, kind, reason, teacher: user || {} });
      // Firestore 에 저장되면(다음 새로고침에 포함됨) 로컬 오버레이에서 같은 항목을 빼 준다.
      setLocalPenalties((prev) => { const next = prev.filter((p) => p.student_uid !== student.uid); writeLocalPenalties(next); return next; });
      await loadAll();
      return saved;
    } catch (e) {
      // 오프라인·권한 실패 시: 이 기기에라도 기록해 화면이 멈추지 않게 한다(로컬only 표시).
      setLocalPenalties((prev) => { const next = [...prev, localEvent]; writeLocalPenalties(next); return next; });
      showToast(`⚠️ Firestore 저장 실패 — 이 기기에만 기록했어요 (${String(e?.code || e?.message || e)}).`);
      return localEvent;
    }
  }, [user, loadAll, showToast]);

  const submitPenaltyWarning = async () => {
    if (!penaltyTarget || penaltyBusy) return;
    setPenaltyBusy(true);
    try {
      const reason = penaltyReason.trim() || '사유 미입력';
      await penaltyNotice(penaltyTarget.student, PENALTY_KINDS.warning, reason);
      showToast(`⚠️ ${penaltyTarget.student.name}님 경고 +1 기록 완료 (${kstClock(Date.now()).ymd})`);
      setPenaltyTarget(null);
      setPenaltyReason('');
    } finally {
      setPenaltyBusy(false);
    }
  };

  const undoPenaltyEvent = async (student, ev) => {
    try {
      if (ev.localOnly || String(ev.id || '').startsWith('local_')) {
        setLocalPenalties((prev) => { const next = prev.filter((p) => p.id !== ev.id); writeLocalPenalties(next); return next; });
      } else {
        await deletePenaltyEvent(ev.id || ev._id);
        await loadAll();
      }
      showToast(`↩️ ${student.name}님 패널티 기록 1건을 되돌렸어요.`);
    } catch (e) {
      showToast(`되돌리기 실패: ${String(e?.code || e?.message || e)}`);
    }
  };

  const confirmPermanent = async () => {
    const dlg = confirmDialog;
    if (!dlg || penaltyBusy) return;
    setPenaltyBusy(true);
    try {
      const kind = dlg.action === 'reinstate' ? PENALTY_KINDS.reinstate : PENALTY_KINDS.permanent;
      const reason = dlg.action === 'reinstate' ? (dlg.reason || '영구제적 해제') : (dlg.reason || `경고 ${dlg.warnings || 3}회 누적 — 영구제적 확정`);
      await penaltyNotice(dlg.student, kind, reason);
      showToast(dlg.action === 'reinstate' ? `♻️ ${dlg.student.name}님 영구제적을 해제했어요.` : `🚨 ${dlg.student.name}님 영구제적 확정 — 되돌리기 가능합니다.`);
      setConfirmDialog(null);
    } finally {
      setPenaltyBusy(false);
    }
  };

  /* ─────────── ⏳ 방해금지 시간 보류 알림 발송/삭제 ─────────── */
  const releaseHeld = async (item) => {
    const now = Date.now();
    if (isQuietHours(now)) { showToast('🌙 아직 야간 방해금지 시간(22:00~08:30 KST)이에요. 08:30 이후에 보낼 수 있어요.'); return; }
    const others = readHeld(heldStorage()).filter((h) => h.id !== item.id);
    const recips = (item.recipients || []).map((r) => ({ uid: r.uid, name: r.name, language: r.lang }));
    const guard = checkNotifyGuard({ recipients: recips, messages: feed.messages, held: others, trigger: item.trigger || '', now });
    if (!guard.allowed.length) {
      showToast(`⛔ 보낼 수 없어요 — ${guard.blocked.map((b) => `${b.name}: ${b.reasons.map((r) => GUARD_REASON_LABEL[r]).join(', ')}`).join(' / ')}`);
      return;
    }
    try {
      const items = guard.allowed.map((r) => {
        const saved = (item.recipients || []).find((x) => x.uid === r.uid) || {};
        return {
          student: { uid: r.uid, name: saved.name || r.name, language: saved.lang || 'en', classLabel: saved.classLabel || '' },
          kind: item.kind || 'text', textKo: item.bodyKo, lang: saved.lang || 'en',
          translated: saved.translated || item.bodyKo, translationOk: saved.translationOk !== false,
          report: null, pinned: !!item.pinned, dueDate: item.dueDate || '', dueLabel: item.dueLabel || '',
          trigger: item.trigger || '', dedupKey: (guard.perUid[r.uid] && guard.perUid[r.uid].dedupKey) || `${item.batchId || newBatchId()}:${r.uid}`,
        };
      });
      const res = await sendTeacherMessages({ teacher: user || {}, batchId: item.batchId || newBatchId(), items });
      writeHeld(heldStorage(), others);
      refreshHeld();
      showToast(`⏳ 보류했던 알림을 ${res.created.length}명에게 보냈어요.`);
      await reloadFeed();
    } catch (e) {
      showToast(`보류 알림 발송 실패: ${String(e?.message || e)}`);
    }
  };
  const deleteHeld = (item) => {
    writeHeld(heldStorage(), readHeld(heldStorage()).filter((h) => h.id !== item.id));
    refreshHeld();
    showToast('🗑 보류 알림을 삭제했어요.');
  };

  const onTogglePin = useCallback(async (group) => {
    const next = !group.pinned;
    try {
      await Promise.all(group.messages.map((m) => setMessagePinned(m.id, next)));
      showToast(next ? '📌 공지 상단 고정했어요.' : '📌 고정을 해제했어요.');
      await reloadFeed();
    } catch (e) {
      showToast(`고정 변경 실패: ${String(e?.message || e)}`);
    }
  }, [reloadFeed, showToast]);

  const onCopyBatch = useCallback(async (group) => {
    const text = buildBatchCopyText(group);
    const ok = await copyToClipboard(text);
    setCopiedKey(group.batchId);
    showToast(ok ? '📋 카톡·왓츠앱에 붙여넣을 문구를 복사했어요.' : '복사 권한이 없어 문구를 열었어요.');
  }, [showToast]);

  const onCopyPersonal = useCallback(async (message) => {
    const lang = normalizeLangCode(message.student_lang) || 'en';
    const text = buildPersonalCopyText({
      textKo: message.text_ko,
      translated: pickTranslation(message, 'translated'),
      lang,
      dueLabel: message.due_label || '',
      report: message.kind === 'report' ? message.report : null,
      commentKo: message.kind === 'report' ? message.text_ko : '',
      commentTranslated: message.kind === 'report' ? pickTranslation(message, 'translated') : '',
      studentName: message.student_name,
    });
    const ok = await copyToClipboard(text);
    showToast(ok ? `📋 ${message.student_name}님에게 보낼 문구를 복사했어요.` : '복사하지 못했어요.');
  }, [showToast]);

  const onDeleteBatch = useCallback(async (group) => {
    try {
      const ids = new Set(group.messages.map((m) => m.id));
      const relReplies = feed.replies.filter((r) => ids.has(r.message_id));
      const removed = await deleteManyMessagesAndReplies(group.messages, relReplies);
      setDeletingBatch('');
      showToast(`🗑 ${removed}건을 삭제했어요.`);
      await reloadFeed();
    } catch (e) {
      showToast(`삭제 실패: ${String(e?.message || e)}`);
    }
  }, [feed.replies, reloadFeed, showToast]);

  const roomStudent = roomUid ? rosterByUid.get(roomUid) : null;
  const roomMessages = useMemo(() => (feed.messages || []).filter((m) => m.student_uid === roomUid), [feed.messages, roomUid]);
  const roomReplies = useMemo(() => (feed.replies || []).filter((r) => r.student_uid === roomUid), [feed.replies, roomUid]);
  const activeCount = roster.filter((s) => s.active !== false).length;

  return (
    <div className="chat-app teacher-app" data-testid="messenger-section">
      {!(roomUid && roomStudent) && tab !== 'groups' ? (
      <header className="chat-topbar">
        <div className="chat-topbar-left">
          <img src="./icons/icon-192.png" alt="" className="brand-icon" width="38" height="38" />
          <div className="chat-topbar-titles">
            <div className="chat-topbar-title">코리언클릭 톡 <span className="teacher-badge">선생님</span></div>
            <div className="chat-topbar-sub">학생 {roster.length}명 · 보낸 공지 {groups.length}회차</div>
          </div>
        </div>
        <div className="chat-topbar-actions">
          <button type="button" className="icon-btn" data-testid="tutorial-reopen" title={t('app.howto')} aria-label={t('app.howto')} onClick={() => setShowTutorial(true)}>❓</button>
          <InstallButton t={t} />
          <button type="button" className="icon-btn" data-testid="messenger-refresh" title="새로고침" aria-label="새로고침" onClick={loadAll} disabled={bundle.loading || feed.loading}>↻</button>
          <button type="button" className="icon-btn" data-testid="logout-btn" title={t('app.logout')} aria-label={t('app.logout')} onClick={onLogout}>⎋</button>
        </div>
      </header>
      ) : null}

      {roomUid && roomStudent ? (
        <TeacherRoom
          key={`${roomUid}|${roomDraft ? 'draft' : 'plain'}`}
          student={roomStudent}
          messages={roomMessages}
          replies={roomReplies}
          user={user}
          initialDraft={roomDraft}
          onBack={() => { setRoomUid(''); setRoomDraft(''); }}
          onSent={reloadFeed}
          showToast={showToast}
          onOpenBroadcast={(uid) => openBroadcast(uid)}
        />
      ) : (
        <main className={`chat-scroll ${tab === 'groups' ? 'group-tab-scroll' : ''}`} data-testid="teacher-inbox">
          <div className="chat-column teacher-column">
            {tab !== 'groups' && tab !== 'learning' && showTutorial ? (
              <OnboardingCard
                title={t('app.teacherTutorialTitle')}
                accent="emerald"
                steps={[
                  { title: t('app.teacherT1Title'), desc: t('app.teacherT1Desc'), tid: 'tutorial-step-1' },
                  { title: t('app.teacherT2Title'), desc: t('app.teacherT2Desc'), tid: 'tutorial-step-2' },
                  { title: t('app.teacherT3Title'), desc: t('app.teacherT3Desc'), tid: 'tutorial-step-3' },
                ]}
                startLabel="시작하기"
                skipLabel="건너뛰기 ›"
                onFinish={finishTutorial}
              />
            ) : null}

            {tab !== 'groups' && tab !== 'learning' ? (
            <div className="inbox-hero">
              <button type="button" className="btn btn-primary btn-big btn-block" data-testid="open-broadcast-btn" onClick={() => openBroadcast('')}>
                ＋ 📢 공지·숙제 보내기
              </button>
              <div className="inbox-search-row">
                <input
                  type="search"
                  aria-label="학생 이름·내용 검색"
                  data-testid="messenger-search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="🔍 학생 이름 · 내용 검색"
                  className="text-input"
                />
              </div>
              <div className="inbox-summary" data-testid="messenger-summary">
                <span data-testid="sum-targets">정식 대상 <b>{summary.targets}명</b></span>
                <span>· 완료 <b data-testid="sum-completed">{summary.completed}</b></span>
                <span>· 진행중 <b data-testid="sum-progress">{summary.inProgress}</b></span>
                <span>· 숙제 미제출 <b className="txt-rose" data-testid="sum-nosubmit">{summary.notSubmitted}</b></span>
                <span>· 3일 미접속 <b className="txt-amber" data-testid="sum-inactive">{summary.inactive3}</b></span>
              </div>
              <div className="inbox-breakdown" data-testid="messenger-breakdown">
                <span className="chip chip-emerald tiny">정식 승인 {summary.approved}</span>
                <span className="chip chip-indigo tiny">승인 대기 {summary.pending}</span>
                <span className="chip chip-muted tiny">테스트 {summary.test}</span>
                <span className="chip chip-rose tiny">반려 {summary.rejected}</span>
                {summary.penalized > 0 ? <span className="chip chip-amber tiny" data-testid="sum-penalized">⚠️ 패널티 {summary.penalized}</span> : null}
                {summary.expelCandidates > 0 ? <span className="chip chip-rose tiny" data-testid="sum-expel">🚨 제적 후보 {summary.expelCandidates}</span> : null}
                <span className="breakdown-hint">정식 대상 = 2027 신청 승인·승인 대기 학생 (반려·테스트 계정 제외 · 전체 계정 {summary.total})</span>
              </div>
              <div className="inbox-summary inbox-summary-sub" data-testid="messenger-summary-sub">
                <span>보낸 메시지 <b>{feed.messages.length}건</b> / {groups.length}회차</span>
                <span>· 답장 대기 <b className="txt-rose">{pendingReplyCount}</b></span>
                <span>· 미확인 <b className="txt-amber">{unreadGroupCount}</b></span>
              </div>
              {held.length > 0 ? (
                <div className="held-box" data-testid="held-notifications">
                  <div className="held-title">
                    ⏳ 보류 중인 알림 <b>{held.length}건</b>
                    <span className="field-hint">{isQuietHours(nowTick) ? '🌙 야간 방해금지(22:00~08:30 KST) — 08:30 이후 발송' : '✅ 지금 발송할 수 있어요'}</span>
                  </div>
                  {held.map((h) => (
                    <div key={h.id} className="held-item" data-testid={`held-item-${h.id}`}>
                      <div className="held-text">
                        <b>{(h.recipients || []).map((r) => r.name).join(', ')}</b> · {String(h.bodyKo || '').slice(0, 44)}{String(h.bodyKo || '').length > 44 ? '…' : ''}
                      </div>
                      <div className="held-actions">
                        <button type="button" className="seg-btn tiny seg-btn-indigo" data-testid={`held-release-${h.id}`} onClick={() => releaseHeld(h)} disabled={isQuietHours(nowTick)}>▶ 지금 발송</button>
                        <button type="button" className="seg-btn tiny" onClick={() => deleteHeld(h)}>🗑 삭제</button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
              {bundle.error || feed.error ? (
                <div className="error-card">불러오기 오류가 있어요({bundle.error || feed.error}). [새로고침] ↻ 을 눌러 주세요.</div>
              ) : null}
            </div>
            ) : null}

            <div className="inbox-tabs" role="tablist">
              <button type="button" role="tab" aria-selected={tab === 'chats'} data-testid="tab-chats" className={`inbox-tab ${tab === 'chats' ? 'is-on' : ''}`} onClick={() => setTab('chats')}>
                💬 대화 <span className="tab-count">{roster.length}</span>
                {pendingChatCount > 0 ? <span className="tab-dot">{pendingChatCount}</span> : null}
              </button>
              <button type="button" role="tab" aria-selected={tab === 'sent'} data-testid="tab-sent" className={`inbox-tab ${tab === 'sent' ? 'is-on' : ''}`} onClick={() => setTab('sent')}>
                📢 보낸 공지 <span className="tab-count">{groups.length}</span>
              </button>
              <button type="button" role="tab" aria-selected={tab === 'groups'} data-testid="tab-groups" className={`inbox-tab ${tab === 'groups' ? 'is-on' : ''}`} onClick={() => { setTab('groups'); setRoomUid(''); setRoomDraft(''); }}>
                🏘️ 단체방
              </button>
              <button type="button" role="tab" aria-selected={tab === 'learning'} data-testid="tab-learning" className={`inbox-tab ${tab === 'learning' ? 'is-on' : ''}`} onClick={() => { setTab('learning'); setRoomUid(''); setRoomDraft(''); }}>
                📊 학습 현황
              </button>
            </div>

            {tab === 'chats' ? (
              <section className="chat-list" data-testid="chat-list">
                {/* 🏷 2027 정식 모수 분리 · 학습 상태 필터 칩 */}
                <div className="student-filters" role="group" aria-label="학생 필터" data-testid="student-filters">
                  {STUDENT_FILTERS.map((f) => (
                    <button
                      key={f.key}
                      type="button"
                      data-testid={`sfilter-${f.key}`}
                      aria-pressed={studentFilter === f.key}
                      className={`filter-chip ${studentFilter === f.key ? 'is-on' : ''}`}
                      onClick={() => setStudentFilter(f.key)}
                    >
                      {f.label} <b>{filterCounts[f.key] ?? 0}</b>
                    </button>
                  ))}
                </div>
                {bundle.loading && roster.length === 0 ? <div className="state-card">불러오는 중…</div> : null}
                {!bundle.loading && chatRows.length === 0 ? (
                  <div className="state-card">조건에 맞는 학생이 없어요.</div>
                ) : null}
                {chatRows.map((row) => {
                  const s = row.student;
                  const st = row.status;
                  const preview = row.lastText || '아직 대화가 없어요 — 눌러서 첫 공지를 보내 보세요.';
                  const toneCls = (tone) => (tone === 'emerald' ? 'chip-emerald' : tone === 'indigo' ? 'chip-indigo' : tone === 'amber' ? 'chip-amber' : tone === 'orange' ? 'chip-orange' : tone === 'rose' ? 'chip-rose' : tone === 'black' ? 'chip-black' : 'chip-muted');
                  return (
                    <div
                      key={s.uid}
                      className={`chat-row chat-row-card ${st.official ? '' : 'is-nonofficial'}`}
                      data-testid={`chat-row-${s.uid}`}
                      data-enrollment={st.enrollment.code}
                      data-penalty={st.penalty.stage.key}
                      data-status={st.statusKey}
                    >
                      <button
                        type="button"
                        className="chat-row-open"
                        data-testid={`chat-open-${s.uid}`}
                        aria-label={`${s.name} 대화 열기`}
                        onClick={() => setRoomUid(s.uid)}
                      >
                        <div className="avatar avatar-student" aria-hidden="true">{initials(s.name)}</div>
                        <div className="chat-row-main">
                          <div className="chat-row-top">
                            <span className="chat-row-name">{s.name}</span>
                            <span className="chip chip-muted tiny">{st.classLabel}</span>
                            <span className={`chip ${toneCls(st.enrollment.tone)} tiny`} data-testid={`badge-enrollment-${s.uid}`}>{st.enrollment.label}</span>
                            {st.badges.map((b) => (
                              <span key={b.code} className={`chip ${toneCls(b.tone)} tiny`} data-testid={`badge-${b.code}-${s.uid}`}>{b.label}</span>
                            ))}
                            {row.pendingReply ? <span className="chip chip-rose tiny">답장 대기</span> : null}
                          </div>
                          <div className="chat-row-detail" data-testid={`detail-${s.uid}`}>{st.detail}</div>
                          <div className="chat-row-preview">{preview.length > 60 ? `${preview.slice(0, 60)}…` : preview}</div>
                        </div>
                        <div className="chat-row-side">
                          <span className="chat-row-time">{row.lastTs ? timeKst(row.lastTs) : ''}</span>
                          {row.unconfirmed > 0 ? <span className="unread-badge">{row.unconfirmed}</span> : null}
                        </div>
                      </button>
                      <div className="chat-row-actions" data-testid={`quick-actions-${s.uid}`}>
                        {QUICK_ACTIONS.map((a) => (
                          <button
                            key={a.key}
                            type="button"
                            className={`quick-act qa-${a.tone}`}
                            data-testid={`quick-${a.key}-${s.uid}`}
                            onClick={() => openQuickDraft(row, a.key)}
                          >
                            {a.emoji} {a.label}
                          </button>
                        ))}
                        {st.official ? (
                          <button type="button" className="quick-act qa-danger" data-testid={`penalty-plus-${s.uid}`} onClick={() => { setPenaltyTarget(row); setPenaltyReason(''); }}>
                            ⚠️ 경고 +1
                          </button>
                        ) : null}
                        {st.official && st.penalty.stage.key === 'WARN3' ? (
                          <button type="button" className="quick-act qa-black" data-testid={`expel-btn-${s.uid}`} onClick={() => setConfirmDialog({ action: 'expel', student: s, warnings: st.penalty.warnings, reason: '' })}>
                            🚨 영구제적
                          </button>
                        ) : null}
                        {st.penalty.permanent ? (
                          <button type="button" className="quick-act qa-ghost" data-testid={`reinstate-btn-${s.uid}`} onClick={() => setConfirmDialog({ action: 'reinstate', student: s, reason: '' })}>
                            ♻️ 영구제적 해제
                          </button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </section>
            ) : tab === 'groups' ? (
              <GroupRoomsAdmin user={user} t={t} showToast={showToast} />
            ) : tab === 'learning' ? (
              <LearningDashboard
                applications={(bundle.sources || {}).applications || []}
                roster={roster}
                showToast={showToast}
                onOpenStudent={openStudentRoom}
              />
            ) : (
              <section className="sent-section" data-testid="messenger-sent">
                <div className="sent-filters">
                  {[
                    { key: 'all', label: `전체 ${groups.length}` },
                    { key: 'replies', label: `답장 대기 ${pendingReplyCount}` },
                    { key: 'unread', label: `미확인 ${unreadGroupCount}` },
                  ].map((f) => (
                    <button
                      key={f.key}
                      type="button"
                      data-testid={`filter-${f.key}`}
                      onClick={() => setFilter(f.key)}
                      className={`seg-btn ${filter === f.key ? 'seg-btn-dark' : ''}`}
                    >
                      {f.label}
                    </button>
                  ))}
                  <select
                    data-testid="filter-class"
                    aria-label="반별 필터"
                    value={classFilter}
                    onChange={(e) => setClassFilter(e.target.value)}
                    className="lang-select"
                  >
                    <option value="">반별: 전체</option>
                    {Object.keys(CLASS_KO).map((cid) => <option key={cid} value={cid}>{CLASS_KO[cid]}</option>)}
                  </select>
                </div>

                {feed.loading && groups.length === 0 ? <div className="state-card">불러오는 중…</div> : null}
                {!feed.loading && visibleGroups.length === 0 ? (
                  <div className="state-card">
                    {groups.length === 0 ? '아직 보낸 공지가 없어요. 위 [＋ 공지·숙제 보내기]로 첫 메시지를 보내 보세요.' : '조건에 맞는 메시지가 없어요.'}
                  </div>
                ) : null}

                <div className="batch-list">
                  {visibleGroups.map((g) => {
                    const expanded = expandedBatch === g.batchId;
                    return (
                      <div key={g.batchId} data-testid={`batch-card-${g.batchId}`} className={`batch-card ${g.pinned ? 'batch-pinned' : ''}`}>
                        <div className="bubble-badges">
                          <span className={`chip ${g.kind === 'report' ? 'chip-indigo' : 'chip-muted'}`}>{g.kind === 'report' ? '📊 학습이력' : '✉️ 메시지'}</span>
                          {g.pinned ? <span className="chip chip-amber">📌 공지</span> : null}
                          {g.dueLabel ? <span className="chip chip-rose">⏳ {g.dueLabel}</span> : null}
                          <span className="batch-time">{formatKstDateTime(g.created_at)}</span>
                        </div>
                        <p className="batch-text">{g.textKo}</p>
                        <div className="batch-stats" data-testid={`batch-stats-${g.batchId}`}>
                          <span className="chip chip-muted">대상 {g.targetCount}명</span>
                          <span className="chip chip-emerald">✅ 확인 {g.confirmedCount}명</span>
                          <span className="chip chip-indigo">⏳ 미확인 {g.unconfirmedMessages.length}명</span>
                          <span className="chip chip-rose">💬 답장 {g.replyCount}개{g.pendingReply ? ' · 답장 대기' : ''}</span>
                        </div>
                        <div className="batch-actions">
                          <button type="button" data-testid={`batch-expand-btn-${g.batchId}`} onClick={() => setExpandedBatch(expanded ? '' : g.batchId)} className="seg-btn">
                            {expanded ? '▲' : '▼'} 학생별 보기 ({g.targetCount})
                          </button>
                          <button type="button" data-testid={`batch-remind-btn-${g.batchId}`} onClick={() => openRemindDraft(g)} disabled={g.unconfirmedMessages.length === 0} className="seg-btn seg-btn-amber">
                            🔔 안 읽은 학생만 다시 알림 ({g.unconfirmedMessages.length})
                          </button>
                          <button type="button" data-testid={`batch-pin-btn-${g.batchId}`} onClick={() => onTogglePin(g)} className={`seg-btn ${g.pinned ? 'seg-btn-amber' : ''}`}>
                            📌 {g.pinned ? '고정 해제' : '공지 상단 고정'}
                          </button>
                          <button type="button" data-testid={`batch-copy-btn-${g.batchId}`} onClick={() => onCopyBatch(g)} className="seg-btn">
                            📋 {copiedKey === g.batchId ? '복사됨 ✓' : '카톡·왓츠앱 복사'}
                          </button>
                          {deletingBatch === g.batchId ? (
                            <span className="inline-row">
                              <button type="button" data-testid={`batch-delete-confirm-${g.batchId}`} onClick={() => onDeleteBatch(g)} className="seg-btn seg-btn-danger">삭제 확인</button>
                              <button type="button" onClick={() => setDeletingBatch('')} className="seg-btn">취소</button>
                            </span>
                          ) : (
                            <button type="button" data-testid={`batch-delete-btn-${g.batchId}`} onClick={() => setDeletingBatch(g.batchId)} className="seg-btn seg-btn-danger-ghost">🗑 삭제</button>
                          )}
                        </div>

                        {expanded ? (
                          <div className="batch-recipients" data-testid={`batch-recipients-${g.batchId}`}>
                            {g.messages.map((m) => (
                              <div key={m.id} data-testid={`batch-recipient-${g.batchId}-${m.student_uid}`} className="batch-recipient-row">
                                <span className="student-pick-name">{m.student_name}</span>
                                <span className="chip chip-muted tiny">{m.student_class || CLASS_KO[m.student_class_id] || '미배정'}</span>
                                <span className="student-pick-lang">{(MESSENGER_LANGUAGES.find((l) => l.code === normalizeLangCode(m.student_lang)) || {}).englishName || m.student_lang}</span>
                                {m.confirmed ? (
                                  <span className="chip chip-emerald tiny" data-testid={`recipient-status-${m.id}`}>✅ 확인 {m.confirmed_at ? formatKstDateTime(m.confirmed_at).slice(5, 16) : ''}</span>
                                ) : (
                                  <span className="chip chip-amber tiny" data-testid={`recipient-status-${m.id}`}>⏳ 미확인</span>
                                )}
                                {m._replyCount > 0 ? <span className="chip chip-rose tiny">💬 답장 {m._replyCount}</span> : null}
                                <span className="batch-recipient-actions">
                                  <button type="button" data-testid={`recipient-copy-${g.batchId}-${m.student_uid}`} onClick={() => onCopyPersonal(m)} className="seg-btn tiny">📋 복사</button>
                                  <button type="button" data-testid={`recipient-thread-${g.batchId}-${m.student_uid}`} onClick={() => setRoomUid(m.student_uid)} className="seg-btn seg-btn-indigo tiny">💬 대화 보기</button>
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
          </div>
        </main>
      )}

      <BroadcastSheet
        open={sheetOpen}
        initialDraft={sheetInitial}
        onClose={() => setSheetOpen(false)}
        roster={roster}
        feed={feed}
        sources={bundle.sources}
        loadedAt={bundle.loadedAt}
        user={user}
        onSent={onSent}
        onHeldChange={refreshHeld}
        showToast={showToast}
        t={t}
      />

      {/* ⚠️ 경고 +1 기록 모달 — 사유·날짜 기록, 기록 목록에서 되돌리기 가능 */}
      {penaltyTarget ? (() => {
        const liveRow = allRows.find((r) => r.student.uid === penaltyTarget.student.uid) || penaltyTarget;
        const livePen = liveRow.status ? liveRow.status.penalty : penaltyTarget.status.penalty;
        return (
          <div className="sheet-backdrop" role="dialog" aria-modal="true" aria-label="경고 기록" data-testid="penalty-dialog" onClick={() => (penaltyBusy ? null : setPenaltyTarget(null))}>
            <div className="sheet-card penalty-card" onClick={(e) => e.stopPropagation()}>
              <div className="sheet-head">
                <h2 className="sheet-title">⚠️ {liveRow.student.name} — 경고 +1</h2>
                <button type="button" className="sheet-close" aria-label="닫기" onClick={() => setPenaltyTarget(null)} disabled={penaltyBusy}>✕</button>
              </div>
              <div className="sheet-body">
                <p className="penalty-now" data-testid="penalty-current">
                  현재 <b>{livePen.stage.label}</b> (경고 {livePen.warnings}회)
                  {livePen.permanent ? null : (<> → 기록하면 <b>{penaltyStageOf(livePen.warnings + 1, false).label}</b></>)}
                </p>
                {livePen.warnings + 1 >= 3 && !livePen.permanent ? (
                  <p className="warn-note" data-testid="penalty-candidate-note">🚨 경고 3회가 되면 <b>영구제적 후보</b>가 돼요. 영구제적 확정은 별도 확인 모달에서 성헌님이 직접 눌러야 진행돼요(자동 제적 없음).</p>
                ) : null}
                <div className="field-label">사유 (빠른 선택)</div>
                <div className="chip-row">
                  {PENALTY_REASON_PRESETS.map((pr) => (
                    <button key={pr} type="button" className={`example-chip ${penaltyReason === pr ? 'is-on' : ''}`} data-testid={`penalty-preset-${pr}`} onClick={() => setPenaltyReason(pr)}>{pr}</button>
                  ))}
                </div>
                <input
                  type="text"
                  className="text-input"
                  data-testid="penalty-reason-input"
                  aria-label="경고 사유"
                  placeholder="사유를 쓰거나 위 빠른 선택을 눌러 주세요"
                  value={penaltyReason}
                  maxLength={120}
                  onChange={(e) => setPenaltyReason(e.target.value)}
                />
                <p className="field-hint" data-testid="penalty-date">기록 날짜: {kstClock(Date.now()).ymd} (KST)</p>
                <div className="penalty-actions">
                  <button type="button" className="btn btn-ghost" onClick={() => setPenaltyTarget(null)} disabled={penaltyBusy}>취소</button>
                  <button type="button" className="btn btn-danger" data-testid="penalty-confirm-btn" onClick={submitPenaltyWarning} disabled={penaltyBusy}>{penaltyBusy ? '기록 중…' : '⚠️ 경고 +1 기록'}</button>
                </div>
                <div className="penalty-history" data-testid="penalty-history">
                  <div className="field-label small">기록 {livePen.events.length}건</div>
                  {livePen.events.length === 0 ? <p className="field-hint">아직 패널티 기록이 없어요.</p> : livePen.events.map((ev) => {
                    const kind = ev.kind || (Number(ev.delta) > 0 ? 'warning' : 'undo');
                    const kindLabel = kind === 'warning' ? '⚠️ 경고 +1' : kind === 'undo' ? '↩️ 되돌리기' : kind === 'permanent' ? '🚨 영구제적 확정' : '♻️ 영구제적 해제';
                    return (
                      <div key={ev.id || ev._id} className="penalty-ev" data-testid={`penalty-ev-${ev.id || ev._id}`}>
                        <span className="penalty-ev-kind">{kindLabel}</span>
                        <span className="penalty-ev-reason">{ev.reason || '사유 미입력'}</span>
                        <span className="penalty-ev-date">{formatKstDateTime(ev.created_at || ev.created_ts)}{ev.localOnly ? ' · 이 기기' : ''}</span>
                        <button type="button" className="seg-btn tiny" data-testid={`penalty-undo-${ev.id || ev._id}`} onClick={() => undoPenaltyEvent(liveRow.student, ev)}>↩️ 되돌리기</button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        );
      })() : null}

      {/* 🚨 영구제적 확정 / 해제 — 반드시 확인 모달을 거쳐 성헌님이 직접 누를 때만 */}
      {confirmDialog ? (
        <div className="sheet-backdrop" role="dialog" aria-modal="true" aria-label="영구제적 확인" data-testid="expel-confirm-dialog" onClick={() => (penaltyBusy ? null : setConfirmDialog(null))}>
          <div className="sheet-card penalty-card" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-head">
              <h2 className="sheet-title">{confirmDialog.action === 'reinstate' ? '♻️ 영구제적 해제 확인' : '🚨 영구제적 확정 확인'}</h2>
              <button type="button" className="sheet-close" aria-label="닫기" onClick={() => setConfirmDialog(null)} disabled={penaltyBusy}>✕</button>
            </div>
            <div className="sheet-body">
              {confirmDialog.action === 'reinstate' ? (
                <p className="penalty-warn">정말 <b>{confirmDialog.student.name}</b>님의 <b>영구제적을 해제</b>할까요? 해제하면 다시 정식 대상으로 돌아와요.</p>
              ) : (
                <p className="penalty-warn">정말 <b>{confirmDialog.student.name}</b>님을 <b>영구제적</b>으로 확정할까요?<br />경고 {confirmDialog.warnings}회 누적 · 이 확정은 성헌님이 이 확인 모달에서 직접 누를 때만 진행돼요(자동 제적 없음). 되돌리기(영구제적 해제)는 언제든 가능해요.</p>
              )}
              <div className="penalty-actions">
                <button type="button" className="btn btn-ghost" data-testid="expel-cancel-btn" onClick={() => setConfirmDialog(null)} disabled={penaltyBusy}>취소</button>
                <button type="button" className={`btn ${confirmDialog.action === 'reinstate' ? 'btn-primary' : 'btn-danger'}`} data-testid="confirm-permanent-btn" onClick={confirmPermanent} disabled={penaltyBusy}>
                  {penaltyBusy ? '처리 중…' : (confirmDialog.action === 'reinstate' ? '♻️ 해제 확정' : '🚨 영구제적 확정')}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {toast ? <div className="toast" role="status" data-testid="messenger-toast">{toast}</div> : null}
    </div>
  );
}
