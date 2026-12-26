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
  loadMessengerAdminBundle,
  loadAdminFeed,
  setMessagePinned,
  deleteManyMessagesAndReplies,
  newBatchId,
} from '../lib/messengerService.js';
import { copyToClipboard, msOf, initials, timeKst } from '../lib/ui.js';
import OnboardingCard from './OnboardingCard.jsx';
import InstallButton from './InstallButton.jsx';
import BroadcastSheet from './BroadcastSheet.jsx';
import TeacherRoom from './TeacherRoom.jsx';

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
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [classFilter, setClassFilter] = useState('');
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

  const finishTutorial = () => { writeTutorialDone(); setShowTutorial(false); };

  const roster = bundle.roster;
  const rosterByUid = useMemo(() => new Map((roster || []).map((s) => [s.uid, s])), [roster]);
  const groups = useMemo(() => groupBatches(feed.messages, feed.replies), [feed.messages, feed.replies]);
  const summaries = useMemo(() => buildChatSummaries(roster, feed.messages, feed.replies), [roster, feed.messages, feed.replies]);

  const chatRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const rows = [...summaries.values()].filter((row) => {
      if (!q) return true;
      return `${row.student.name} ${row.student.classLabel} ${row.lastText}`.toLowerCase().includes(q);
    });
    const rosterIndex = new Map((roster || []).map((s, i) => [s.uid, i]));
    rows.sort((a, b) => {
      if (a.lastTs || b.lastTs) return b.lastTs - a.lastTs;
      return (rosterIndex.get(a.student.uid) ?? 999) - (rosterIndex.get(b.student.uid) ?? 999);
    });
    return rows;
  }, [summaries, query, roster]);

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

      {roomUid && roomStudent ? (
        <TeacherRoom
          student={roomStudent}
          messages={roomMessages}
          replies={roomReplies}
          user={user}
          onBack={() => setRoomUid('')}
          onSent={reloadFeed}
          showToast={showToast}
          onOpenBroadcast={(uid) => openBroadcast(uid)}
        />
      ) : (
        <main className="chat-scroll" data-testid="teacher-inbox">
          <div className="chat-column teacher-column">
            {showTutorial ? (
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
                <span>학생 <b>{roster.length}명</b> (전체 대상 {activeCount}명)</span>
                <span>· 보낸 메시지 <b>{feed.messages.length}건</b> / {groups.length}회차</span>
                <span>· 답장 대기 <b className="txt-rose">{pendingReplyCount}</b></span>
                <span>· 미확인 <b className="txt-amber">{unreadGroupCount}</b></span>
              </div>
              {bundle.error || feed.error ? (
                <div className="error-card">불러오기 오류가 있어요({bundle.error || feed.error}). [새로고침] ↻ 을 눌러 주세요.</div>
              ) : null}
            </div>

            <div className="inbox-tabs" role="tablist">
              <button type="button" role="tab" aria-selected={tab === 'chats'} data-testid="tab-chats" className={`inbox-tab ${tab === 'chats' ? 'is-on' : ''}`} onClick={() => setTab('chats')}>
                💬 대화 <span className="tab-count">{roster.length}</span>
                {pendingChatCount > 0 ? <span className="tab-dot">{pendingChatCount}</span> : null}
              </button>
              <button type="button" role="tab" aria-selected={tab === 'sent'} data-testid="tab-sent" className={`inbox-tab ${tab === 'sent' ? 'is-on' : ''}`} onClick={() => setTab('sent')}>
                📢 보낸 공지 <span className="tab-count">{groups.length}</span>
              </button>
            </div>

            {tab === 'chats' ? (
              <section className="chat-list" data-testid="chat-list">
                {bundle.loading && roster.length === 0 ? <div className="state-card">불러오는 중…</div> : null}
                {!bundle.loading && chatRows.length === 0 ? (
                  <div className="state-card">조건에 맞는 학생이 없어요.</div>
                ) : null}
                {chatRows.map((row) => {
                  const s = row.student;
                  const preview = row.lastText || '아직 대화가 없어요 — 눌러서 첫 공지를 보내 보세요.';
                  return (
                    <button
                      key={s.uid}
                      type="button"
                      className="chat-row"
                      data-testid={`chat-row-${s.uid}`}
                      onClick={() => setRoomUid(s.uid)}
                    >
                      <div className="avatar avatar-student" aria-hidden="true">{initials(s.name)}</div>
                      <div className="chat-row-main">
                        <div className="chat-row-top">
                          <span className="chat-row-name">{s.name}</span>
                          <span className="chip chip-muted tiny">{s.classLabel}</span>
                          {row.pendingReply ? <span className="chip chip-rose tiny">답장 대기</span> : null}
                        </div>
                        <div className="chat-row-preview">{preview.length > 60 ? `${preview.slice(0, 60)}…` : preview}</div>
                      </div>
                      <div className="chat-row-side">
                        <span className="chat-row-time">{row.lastTs ? timeKst(row.lastTs) : ''}</span>
                        {row.unconfirmed > 0 ? <span className="unread-badge">{row.unconfirmed}</span> : <span className="unread-badge unread-zero">0</span>}
                      </div>
                    </button>
                  );
                })}
              </section>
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
        showToast={showToast}
        t={t}
      />

      {toast ? <div className="toast" role="status" data-testid="messenger-toast">{toast}</div> : null}
    </div>
  );
}
