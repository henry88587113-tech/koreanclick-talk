import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  GROUP_ROOMS,
  GROUP_REPORT_REASON_KEYS,
  GROUP_POLL_MS,
  GROUP_RESYNC_MS,
  DEFAULT_GROUP_ROOM,
  normalizeGroupText,
  sortGroupMessages,
  splitPinnedGroupMessages,
  countReportsByMessage,
  roomOf,
  groupLangBadge,
  groupTimelineItems,
  initialGroupCursor,
  groupPollSince,
  nextGroupCursor,
  mergeGroupMessages,
  isNearBottom,
  isMyGroupMessage,
  viewerTextPlan,
  countNewGroupMessages,
  hasNewMyGroupMessage,
  isGameRoomCard,
} from '../lib/groupRoomsCore.js';
import GameRoomSheet from './GameRoomSheet.jsx';
import {
  loadGroupAdminBundle,
  pollGroupUpdates,
  sendGroupMessage,
  setGroupMessagePinned,
  softDeleteGroupMessage,
  restoreGroupMessage,
  hardDeleteGroupMessage,
} from '../lib/groupService.js';
import { formatKstDateTime } from '../lib/messengerCore.js';
import { timeKst, initials } from '../lib/ui.js';
import { startSpeechSession, micHintKey } from '../lib/speech.js';

function visibleNow() {
  try { return typeof document === 'undefined' ? true : document.visibilityState !== 'hidden'; } catch { return true; }
}

/**
 * 🏘️ 선생님(관리자) — 단체방 3개 (v1.0.6 · ₩0 · 진짜 실시간 카톡형 채팅방)
 *   · 학생 GroupRoomsApp 과 같은 카톡·왓츠앱형 레이아웃: 위 방 3칩 + 📌 1줄 공지 배너 +
 *     말풍선 타임라인(내 말 = 오른쪽 노란 말풍선, 학생 말 = 왼쪽 흰 말풍선 + 이름/언어 배지 + 한국어 번역 + 원문 작게)
 *     + 아래 항상 고정된 한 줄 입력바(엔터 즉시 전송 · 🎤 마이크 · 📌 핀 토글 · ➤)
 *   · ⚡ 3초 자동 반영(증분 조회 · 화면이 보일 때만 · 새 글이 올 때만 화면 갱신) → 새로고침 0번!
 *   · 관리 버튼은 말풍선을 가리지 않는 작은 ⋯ 메뉴: 📌 고정/해제 · 🙈 숨김(소프트) · ♻️ 복원 · ❌ 완전 삭제
 *   · 🚨 신고는 상단 신고 배지를 눌러 시트에서 확인(talk_group_reports)
 */
export default function GroupRoomsAdmin({ user, t, showToast }) {
  const tUid = String(user?.uid || '');
  const [rooms, setRooms] = useState({});
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [loadedAt, setLoadedAt] = useState(0);
  const [roomId, setRoomId] = useState(DEFAULT_GROUP_ROOM);
  const [text, setText] = useState('');
  const [pinNew, setPinNew] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendErr, setSendErr] = useState('');
  const [busyId, setBusyId] = useState('');
  const [confirmHardId, setConfirmHardId] = useState('');
  const [menuId, setMenuId] = useState('');
  const [showReports, setShowReports] = useState(false);
  const [hiddenOpen, setHiddenOpen] = useState(false);
  const [pinnedOpen, setPinnedOpen] = useState(false);
  const [liveState, setLiveState] = useState('connecting');
  const [newBelow, setNewBelow] = useState(0);
  const [micListening, setMicListening] = useState(false);
  const [micHint, setMicHint] = useState('');
  // 🎮 게임 방 열기 서랍 (v1.0.8 · 선생님 전용)
  const [gameSheetOpen, setGameSheetOpen] = useState(false);

  const aliveRef = useRef(true);
  const reqRef = useRef(0);
  const roomRef = useRef(roomId);
  const readyRef = useRef(false);
  const cursorRef = useRef(0);
  const pollBusyRef = useRef(false);
  const prevListRef = useRef([]);
  const jumpRef = useRef(true);
  const stickRef = useRef(true);
  const rootRef = useRef(null);
  const scrollElRef = useRef(null);
  const micRef = useRef(null);

  const toast = useCallback((msg) => { if (typeof showToast === 'function') showToast(msg); }, [showToast]);

  const scrollToBottom = useCallback((smooth = false) => {
    const el = scrollElRef.current || (rootRef.current && rootRef.current.querySelector ? rootRef.current.querySelector('.group-admin-scroll') : null);
    scrollElRef.current = el;
    if (!el) return;
    requestAnimationFrame(() => {
      try {
        if (typeof el.scrollTo === 'function') el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
        else el.scrollTop = el.scrollHeight;
      } catch { el.scrollTop = el.scrollHeight; }
    });
  }, []);

  /** 세 방 + 신고 전체 다시 읽기 — 처음 열기 · ↻ · 2분마다 · 동작 후 */
  const load = useCallback(async (silent = false, jump = false) => {
    if (!aliveRef.current) return;
    const my = ++reqRef.current;
    if (!silent) setLoading(true);
    if (jump) jumpRef.current = true;
    try {
      const b = await loadGroupAdminBundle();
      if (!aliveRef.current || reqRef.current !== my) return;
      const nextRooms = b.rooms || {};
      setRooms(nextRooms);
      setReports(b.reports || []);
      setError('');
      setLoadedAt(Date.now());
      readyRef.current = true;
      setLiveState(visibleNow() ? 'live' : 'paused');
      cursorRef.current = initialGroupCursor(Object.values(nextRooms).flat(), Date.now());
    } catch (e) {
      if (!aliveRef.current || reqRef.current !== my) return;
      setError(String(e?.code || e?.message || 'load_failed'));
      setLiveState(visibleNow() ? 'offline' : 'paused');
    } finally {
      if (aliveRef.current && reqRef.current === my) setLoading(false);
    }
  }, []);

  // 처음 열기 + 스크롤 컨테이너 연결 (v1.0.7 — footer가 흐름 안 · 가운데 목록만 따로 스크롤)
  useEffect(() => {
    aliveRef.current = true;
    const el = rootRef.current && rootRef.current.querySelector ? rootRef.current.querySelector('.group-admin-scroll') : null;
    scrollElRef.current = el;
    if (el) { try { el.scrollTop = 0; } catch { /* noop */ } }
    load(false, true);
    return () => { aliveRef.current = false; };
  }, [load]);

  useEffect(() => () => {
    try { micRef.current?.abort?.(); } catch { /* noop */ }
    try { if (typeof window !== 'undefined' && window.speechSynthesis) window.speechSynthesis.cancel(); } catch { /* noop */ }
  }, []);

  // ⚡ 실시간 자동 반영 — 3초마다 새 글만 증분 조회(세 방 한 번에) · 화면이 보일 때만
  useEffect(() => {
    let stopped = false;

    const poll = async () => {
      if (stopped || pollBusyRef.current || !readyRef.current) return;
      if (!visibleNow()) { setLiveState('paused'); return; }
      pollBusyRef.current = true;
      try {
        const rows = await pollGroupUpdates(groupPollSince(cursorRef.current));
        if (stopped) return;
        setLiveState('live');
        if (rows.length) {
          cursorRef.current = nextGroupCursor(rows, cursorRef.current);
          setRooms((prev) => {
            let changed = false;
            const next = { ...prev };
            for (const r of rows) {
              const rid = String(r.room_id || '');
              if (!GROUP_ROOMS.some((g) => g.id === rid)) continue;
              const merged = mergeGroupMessages(prev[rid] || [], [r]);
              if (merged.changed) { next[rid] = merged.list; changed = true; }
            }
            return changed ? next : prev;
          });
        }
      } catch {
        if (!stopped) setLiveState(visibleNow() ? 'offline' : 'paused');
      } finally {
        pollBusyRef.current = false;
      }
    };

    const tick = setInterval(poll, GROUP_POLL_MS);
    const resync = setInterval(() => {
      if (stopped || !readyRef.current || !visibleNow()) return;
      load(true, false);
    }, GROUP_RESYNC_MS);

    const onVis = () => {
      if (stopped) return;
      if (!visibleNow()) { setLiveState('paused'); return; }
      setLiveState('live');
      if (readyRef.current) load(true, false);
      poll();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      stopped = true;
      clearInterval(tick);
      clearInterval(resync);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [load]);

  // 스크롤 위치 감지
  useEffect(() => {
    const el = scrollElRef.current;
    if (!el) return undefined;
    const onScroll = () => {
      const near = isNearBottom({ scrollTop: el.scrollTop, scrollHeight: el.scrollHeight, clientHeight: el.clientHeight });
      stickRef.current = near;
      if (near) setNewBelow((n) => (n ? 0 : n));
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, []);
  const reportMap = useMemo(() => countReportsByMessage(reports), [reports]);
  const all = useMemo(() => sortGroupMessages(rooms[roomId] || []), [rooms, roomId]);
  const { pinned, timeline } = useMemo(() => splitPinnedGroupMessages(rooms[roomId] || []), [rooms, roomId]);
  const hidden = useMemo(() => all.filter((m) => m.deleted), [all]);
  const timelineItems = useMemo(() => groupTimelineItems(timeline), [timeline]);
  const roomReports = useMemo(
    () => reports.filter((r) => String(r.room_id || '') === roomId).sort((a, b) => (Number(b.created_ts) || 0) - (Number(a.created_ts) || 0)),
    [reports, roomId],
  );

  // 새 메시지 도착 — 맨 아래에 있으면 자동 스크롤, 위로 읽는 중이면 ↓ 새 메시지 버튼
  useEffect(() => {
    if (loading) return;
    const prev = prevListRef.current;
    prevListRef.current = all;
    if (jumpRef.current) {
      jumpRef.current = false;
      setNewBelow(0);
      stickRef.current = true;
      scrollToBottom(false);
      return;
    }
    const added = countNewGroupMessages(prev, all, tUid);
    const myNew = hasNewMyGroupMessage(prev, all, tUid);
    if (!added && !myNew) return;
    if (stickRef.current || myNew) {
      stickRef.current = true;
      setNewBelow(0);
      scrollToBottom(true);
    } else if (added) {
      setNewBelow((n) => n + added);
    }
  }, [all, loading, tUid, scrollToBottom]);

  const selectRoom = useCallback((id) => {
    if (id === roomId) return;
    setRoomId(id);
    roomRef.current = id;
    setMenuId('');
    setConfirmHardId('');
    setPinnedOpen(false);
    setHiddenOpen(false);
    setNewBelow(0);
    setSendErr('');
    setMicHint('');
  }, [roomId]);

  const appendText = useCallback((chunk) => {
    setSendErr('');
    setText((prev) => (prev && prev.trim() ? `${prev.trim()} ${chunk}` : chunk).slice(0, 500));
  }, []);

  const toggleMic = useCallback(() => {
    if (micListening) {
      try { micRef.current?.stop?.(); } catch { /* noop */ }
      micRef.current = null;
      setMicListening(false);
      return;
    }
    setMicHint('');
    const session = startSpeechSession({
      lang: 'ko',
      onText: (chunk) => { setMicHint(''); appendText(chunk); },
      onError: (kind) => setMicHint(micHintKey(kind)),
      onEnd: () => { micRef.current = null; setMicListening(false); },
    });
    if (!session.supported) { setMicListening(false); return; }
    micRef.current = session;
    setMicListening(true);
    setMicHint(micHintKey('listening'));
  }, [micListening, appendText]);

  const onSend = useCallback(async () => {
    const body = normalizeGroupText(text);
    if (!body || sending) return;
    setSending(true);
    setSendErr('');
    try {
      const res = await sendGroupMessage({
        roomId,
        teacher: user || {},
        role: 'teacher',
        textOriginal: body,
        pinned: pinNew,
      });
      if (!res.ok) throw new Error(res.reason || 'send_failed');
      setText('');
      setPinNew(false);
      setMicHint('');
      toast('📢 단체방에 보냈어요. 학생 화면에서 각자 언어로 번역돼 보여요.');
      if (res.message) {
        setRooms((prev) => {
          const merged = mergeGroupMessages(prev[roomId] || [], [res.message]);
          return merged.changed ? { ...prev, [roomId]: merged.list } : prev;
        });
        cursorRef.current = Math.max(cursorRef.current, Number(res.message.created_ts) || 0);
      }
      load(true, false);
    } catch (e) {
      setSendErr(String(e?.code || e?.message || 'send_failed'));
    } finally {
      setSending(false);
    }
  }, [text, sending, roomId, user, pinNew, load, toast]);

  const onPin = useCallback(async (m) => {
    const id = String(m.id || m._id || '');
    if (!id || busyId) return;
    setBusyId(id);
    try {
      await setGroupMessagePinned(id, !m.pinned);
      toast(!m.pinned ? '📌 공지 상단 고정했어요.' : '📌 고정을 해제했어요.');
      setMenuId('');
      await load(true);
    } catch (e) {
      toast(`고정 변경 실패: ${String(e?.code || e?.message || e)}`);
    } finally {
      setBusyId('');
    }
  }, [busyId, load, toast]);

  const onSoftDelete = useCallback(async (m) => {
    const id = String(m.id || m._id || '');
    if (!id || busyId) return;
    setBusyId(id);
    try {
      await softDeleteGroupMessage(id, { by: 'teacher', uid: String(user?.uid || '') });
      toast('🙈 학생 화면에서 숨겼어요(♻️ 복원 가능).');
      setMenuId('');
      await load(true);
    } catch (e) {
      toast(`숨김 실패: ${String(e?.code || e?.message || e)}`);
    } finally {
      setBusyId('');
    }
  }, [busyId, user, load, toast]);

  const onRestore = useCallback(async (m) => {
    const id = String(m.id || m._id || '');
    if (!id || busyId) return;
    setBusyId(id);
    try {
      await restoreGroupMessage(id);
      toast('♻️ 다시 보이게 복원했어요.');
      setMenuId('');
      await load(true);
    } catch (e) {
      toast(`복원 실패: ${String(e?.code || e?.message || e)}`);
    } finally {
      setBusyId('');
    }
  }, [busyId, load, toast]);

  const onHardDelete = useCallback(async (m) => {
    const id = String(m.id || m._id || '');
    if (!id || busyId) return;
    setBusyId(id);
    try {
      await hardDeleteGroupMessage(id);
      setConfirmHardId('');
      setMenuId('');
      toast('❌ 완전히 삭제했어요(되돌리기 없음).');
      await load(true);
    } catch (e) {
      toast(`완전 삭제 실패: ${String(e?.code || e?.message || e)}`);
    } finally {
      setBusyId('');
    }
  }, [busyId, load, toast]);

  const room = roomOf(roomId) || GROUP_ROOMS[0];
  const liveEmoji = liveState === 'live' ? '🟢' : liveState === 'paused' ? '⏸' : liveState === 'offline' ? '🔴' : '🟡';
  const liveText = liveState === 'live' ? t('app.groupLiveOn')
    : liveState === 'paused' ? t('app.groupLivePaused')
      : liveState === 'offline' ? t('app.groupLiveOffline')
        : t('app.groupLiveConnecting');

  const pinnedPreview = pinned.length
    ? String(viewerTextPlan(pinned[0], 'ko', null).main || '').replace(/\s+/g, ' ').trim().slice(0, 80)
    : '';

  const renderBubble = (m) => {
    const id = String(m.id || m._id || '');
    const mine = isMyGroupMessage(m, tUid);
    const plan = viewerTextPlan(m, 'ko', null);
    const rep = reportMap.get(id) || 0;
    const badge = groupLangBadge(m);
    const menuOpen = menuId === id;
    const author = String(m.student_name || '').trim() || (mine ? '선생님' : '학생');
    return (
      <div key={id} className={`gmsg ${mine ? 'is-mine' : 'is-other'} ${m.deleted ? 'is-deleted' : ''}`} data-testid={`group-admin-msg-${id}`} data-deleted={m.deleted ? 'true' : 'false'} data-pinned={m.pinned ? 'true' : 'false'}>
        {!mine ? (
          <div className="avatar gmsg-avatar avatar-student" aria-hidden="true">{initials(author)}</div>
        ) : null}
        <div className="gmsg-col">
          {!mine ? (
            <div className="gmsg-head">
              <span className="gmsg-name" data-testid={`group-admin-author-${id}`}>{author}</span>
              {badge ? <span className="gmsg-lang">{badge}</span> : null}
              {m.pinned ? <span className="gmsg-pin">📌 공지</span> : null}
              {m.deleted ? <span className="gmsg-chip-deleted">🗑 숨김</span> : null}
              {rep ? <span className="gmsg-chip-report" data-testid={`group-admin-reports-${id}`}>🚨 신고 {rep}</span> : null}
            </div>
          ) : null}
          <div className="gmsg-row">
            {mine ? <span className="msg-time gmsg-time">{timeKst(m.created_at || m.created_ts)}</span> : null}
            <div className={`bubble gmsg-bubble ${mine ? 'bubble-me' : 'bubble-teacher'} ${m.pinned ? 'gmsg-bubble-pin' : ''}`} data-testid={`group-admin-bubble-${id}`}>
              {mine && (m.pinned || rep) ? (
                <div className="gmsg-inline-chips">
                  {m.pinned ? <span className="gmsg-pin">📌 공지</span> : null}
                  {rep ? <span className="gmsg-chip-report" data-testid={`group-admin-reports-${id}`}>🚨 신고 {rep}</span> : null}
                </div>
              ) : null}
              <p className="bubble-text bubble-text-md" data-testid={`group-admin-orig-${id}`}>{plan.main}</p>
              {plan.originalLine ? <p className="group-original" data-testid={`group-admin-ko-${id}`}>{plan.originalLine}</p> : null}
              {isGameRoomCard(m) ? (
                <div className="game-card-in-bubble" data-testid={`group-admin-game-card-${id}`}>
                  <a className="game-join-btn" href={m.room_url} target="_blank" rel="noopener noreferrer">{m.room_code ? '▶ 바로 입장' : '🚪 방탈출 열기'}</a>
                  {m.room_code ? <span className="game-join-code">방 코드 <b>{m.room_code}</b></span> : null}
                </div>
              ) : null}
              {String(m.from_role || '') !== 'teacher' && m.translation_ok === false ? <p className="warn-note">⚠️ 한국어 자동 번역 실패 — 원문만 저장됨</p> : null}
            </div>
            {!mine ? <span className="msg-time gmsg-time">{timeKst(m.created_at || m.created_ts)}</span> : null}
          </div>
          <div className="gmsg-actions">
            <button
              type="button"
              className={`gmsg-icon-btn ${menuOpen ? 'is-on' : ''}`}
              data-testid={`group-admin-menu-${id}`}
              aria-expanded={menuOpen}
              aria-label="관리 메뉴"
              title="관리 메뉴"
              onClick={() => { setMenuId(menuOpen ? '' : id); setConfirmHardId(''); }}
            >
              ⋯
            </button>
          </div>
          {menuOpen ? (
            <div className="gmsg-admin-actions" data-testid={`group-admin-actions-${id}`}>
              <button type="button" className={`seg-btn tiny ${m.pinned ? 'seg-btn-amber' : ''}`} data-testid={`group-admin-pin-${id}`} onClick={() => onPin(m)} disabled={busyId === id}>
                📌 {m.pinned ? '고정 해제' : '공지 고정'}
              </button>
              {m.deleted ? (
                <button type="button" className="seg-btn tiny seg-btn-indigo" data-testid={`group-admin-restore-${id}`} onClick={() => onRestore(m)} disabled={busyId === id}>
                  ♻️ 복원
                </button>
              ) : (
                <button type="button" className="seg-btn tiny seg-btn-amber" data-testid={`group-admin-softdelete-${id}`} onClick={() => onSoftDelete(m)} disabled={busyId === id}>
                  🙈 숨김
                </button>
              )}
              {confirmHardId === id ? (
                <>
                  <button type="button" className="seg-btn tiny seg-btn-danger" data-testid={`group-admin-harddelete-confirm-${id}`} onClick={() => onHardDelete(m)} disabled={busyId === id}>
                    ❌ 완전 삭제 확인
                  </button>
                  <button type="button" className="seg-btn tiny" onClick={() => setConfirmHardId('')} disabled={busyId === id}>취소</button>
                </>
              ) : (
                <button type="button" className="seg-btn tiny seg-btn-danger-ghost" data-testid={`group-admin-harddelete-${id}`} onClick={() => setConfirmHardId(id)} disabled={busyId === id}>
                  ❌ 완전 삭제
                </button>
              )}
            </div>
          ) : null}
        </div>
      </div>
    );
  };

  return (
    <section className="group-admin" data-testid="group-admin" ref={rootRef}>
      {/* 위: 방 선택 3칩 + 실시간 상태 + 🚨 신고 배지 — 스크롤해도 위에 고정 */}
      <div className="group-sticky-head group-admin-head">
        <div className="group-room-tabs" role="tablist" aria-label="단체방" data-testid="group-admin-room-tabs">
          {GROUP_ROOMS.map((r) => {
            const list = rooms[r.id] || [];
            const live = list.filter((m) => !m.deleted).length;
            return (
              <button
                key={r.id}
                type="button"
                role="tab"
                aria-selected={roomId === r.id}
                aria-label={`${r.flag} ${t(r.nameKey)} (${live})`}
                data-testid={`group-admin-room-tab-${r.id}`}
                className={`group-room-chip ${roomId === r.id ? 'is-on' : ''}`}
                onClick={() => selectRoom(r.id)}
              >
                <span className="group-room-flag" aria-hidden="true">{r.flag}</span>
                <span className="group-room-name">{t(r.nameKey)}</span>
                <span className="group-room-count">{live}</span>
              </button>
            );
          })}
        </div>
        <div className="group-toolbar">
          <span className="group-current" data-testid="group-admin-current">{room.flag} {t(room.nameKey)}</span>
          <span className="group-toolbar-actions">
            <span className={`group-live-badge is-${liveState}`} data-testid="group-admin-live-status" data-state={liveState} role="status" aria-live="polite">
              <span aria-hidden="true">{liveEmoji}</span> {liveText}
            </span>
            <button type="button" className="group-report-badge" data-testid="group-admin-report-badge" onClick={() => setShowReports(true)}>
              🚨 신고 {roomReports.length}
            </button>
            <button type="button" className="group-icon-btn" data-testid="group-admin-refresh" title="새로고침" aria-label="새로고침" onClick={() => load(false)} disabled={loading}>↻</button>
          </span>
        </div>
      </div>

      <div className="group-admin-scroll" data-testid="group-admin-scroll" ref={scrollElRef}>
        <div className="group-admin-meta field-hint" data-testid="group-admin-count">
          메시지 {all.length}개(숨김 {hidden.length}) · 🚨 신고 {roomReports.length}건 · {loadedAt ? formatKstDateTime(loadedAt) : ''}
        </div>

      {error ? <div className="error-card" data-testid="group-admin-error">불러오기 오류: {error}</div> : null}
      {loading && all.length === 0 ? <div className="state-card">불러오는 중…</div> : null}
      {!loading && !error && all.length === 0 ? <div className="state-card" data-testid="group-admin-empty">이 방에는 아직 메시지가 없어요.</div> : null}

      {/* 📌 상단 고정 공지 — 1줄 접기 배너(누르면 펼침) */}
      {pinned.length ? (
        <section className={`group-pinned ${pinnedOpen ? 'is-open' : ''}`} data-testid="group-pinned-section">
          <button type="button" className="group-pinned-banner" data-testid="group-pinned-banner" aria-expanded={pinnedOpen} onClick={() => setPinnedOpen((v) => !v)}>
            <span className="group-pinned-line">📌 공지 · {pinnedPreview}</span>
            <span className="group-pinned-caret" aria-hidden="true">{pinnedOpen ? '▲' : '▼'}</span>
          </button>
          {pinnedOpen ? <div className="group-pinned-list">{pinned.map(renderBubble)}</div> : null}
        </section>
      ) : null}

      <section className="group-timeline group-admin-list" data-testid="group-admin-messages">
        {timelineItems.map((it) => (it.type === 'day'
          ? <div key={it.key} className="day-sep"><span>{it.day}</span></div>
          : renderBubble(it.msg)))}
      </section>

      {/* 🙈 숨긴 메시지 — 접어 두고, 펼치면 ♻️ 복원 / ❌ 완전 삭제 */}
      {hidden.length ? (
        <section className="group-hidden" data-testid="group-admin-hidden-section">
          <button type="button" className="group-hidden-toggle" data-testid="group-admin-hidden-toggle" aria-expanded={hiddenOpen} onClick={() => setHiddenOpen((v) => !v)}>
            🙈 숨긴 메시지 {hidden.length}개 <span aria-hidden="true">{hiddenOpen ? '▲' : '▼'}</span>
          </button>
          {hiddenOpen ? <div className="group-timeline">{hidden.map(renderBubble)}</div> : null}
        </section>
      ) : null}
      </div>

      {newBelow > 0 ? (
        <button type="button" className="group-new-btn" data-testid="group-admin-new-messages-btn" onClick={() => { setNewBelow(0); stickRef.current = true; scrollToBottom(true); }}>
          {t('app.groupNewMessages', { n: newBelow })}
        </button>
      ) : null}

      {/* 아래: 항상 고정된 카톡 한 줄 입력바 — 엔터 즉시 전송 · 📌 핀 토글 1개 */}
      <footer className="composer-bar group-composer" data-testid="group-admin-composer-bar">
        <div className="composer-inner">
          <div className="composer-row group-composer-row">
            <button
              type="button"
              onClick={() => setGameSheetOpen(true)}
              data-testid="group-admin-plus"
              aria-label="더 보기 — 게임 방 열기"
              title="더 보기 — 게임 방 열기"
              className="group-plus-btn"
            >
              ＋
            </button>
            <input
              id="group-admin-input"
              type="text"
              className="composer-input group-composer-input"
              data-testid="group-admin-input"
              value={text}
              onChange={(e) => { setText(e.target.value); setSendErr(''); }}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent?.isComposing) { e.preventDefault(); onSend(); } }}
              maxLength={500}
              placeholder="📢 응원·공지를 적어 주세요"
              aria-label="단체방 공지·응원 보내기"
              autoComplete="off"
              enterKeyHint="send"
            />
            <button
              type="button"
              onClick={toggleMic}
              data-testid="group-admin-mic"
              aria-label="🎤 말로 입력"
              title="🎤 말로 입력"
              className={`mic-btn group-mic-btn ${micListening ? 'mic-listening' : ''}`}
            >
              🎤
            </button>
            <button
              type="button"
              onClick={() => setPinNew((v) => !v)}
              data-testid="group-admin-pin-new"
              aria-pressed={pinNew}
              aria-label="📌 공지로 상단 고정"
              title="📌 공지로 상단 고정"
              className={`group-pin-toggle ${pinNew ? 'is-on' : ''}`}
            >
              📌
            </button>
            <button
              type="button"
              className="send-btn group-send-btn"
              data-testid="group-admin-send"
              onClick={onSend}
              disabled={sending || !text.trim()}
              aria-label="➤ 단체방에 보내기"
            >
              {sending ? '…' : '➤'}
            </button>
          </div>
          {micHint ? (
            <p className="mic-hint" role="status" data-testid="group-admin-mic-hint">{micListening ? '🎤 듣는 중…' : micHint}</p>
          ) : null}
          {sendErr ? <p className="form-error tiny" data-testid="group-admin-send-error">보내지 못했어요: {sendErr}</p> : null}
        </div>
      </footer>

      {/* 🎮 게임 방 열기 서랍 (＋ 버튼) — 선생님 전용 · 배틀링고 방 자동 생성 + 중계화면 + 단체방 카드 */}
      <GameRoomSheet
        open={gameSheetOpen}
        onClose={() => setGameSheetOpen(false)}
        user={user}
        roomId={roomId}
        roomLabel={`${room.flag} ${t(room.nameKey)}`}
        showToast={toast}
        onCardSent={() => load(true, false)}
      />

      {/* 🚨 신고 접수 시트 */}
      {showReports ? (
        <div className="sheet-backdrop" role="dialog" aria-modal="true" aria-label="신고 접수" data-testid="group-admin-report-sheet" onClick={() => setShowReports(false)}>
          <div className="sheet-card group-report-card" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-head">
              <h2 className="sheet-title">🚨 {room.flag} {t(room.nameKey)} 신고 접수 {roomReports.length}건</h2>
              <button type="button" className="sheet-close" aria-label="닫기" onClick={() => setShowReports(false)}>✕</button>
            </div>
            <div className="sheet-body">
              <div className="group-admin-reports" data-testid="group-admin-report-list">
                {roomReports.length ? roomReports.map((r) => (
                  <div key={r.id || r._id} className="group-admin-report-row" data-testid={`group-admin-report-${r.id || r._id}`}>
                    <b>{r.reporter_name || '학생'}</b> · {t(GROUP_REPORT_REASON_KEYS[r.reason] || 'app.groupReportOther')} · {formatKstDateTime(r.created_at)}
                    <div className="group-admin-report-quote">“{String(r.message_text || '').slice(0, 120)}”</div>
                  </div>
                )) : <p className="field-hint">이 방에는 아직 신고가 없어요.</p>}
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
