import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  GROUP_ROOMS,
  GROUP_TUTORIAL_KEY,
  GROUP_REPORTED_LS_PREFIX,
  GROUP_REPORT_REASONS,
  GROUP_REPORT_REASON_KEYS,
  GROUP_POLL_MS,
  GROUP_RESYNC_MS,
  DEFAULT_GROUP_ROOM,
  roomOf,
  normalizeGroupText,
  groupCooldownState,
  cooldownSec,
  splitPinnedGroupMessages,
  isMyGroupMessage,
  needsViewerTranslation,
  viewerTextPlan,
  translationSource,
  translationForViewer,
  groupAuthorName,
  groupLangBadge,
  groupTimelineItems,
  initialGroupCursor,
  groupPollSince,
  nextGroupCursor,
  mergeGroupMessages,
  groupMessagesSignature,
  isNearBottom,
  countNewGroupMessages,
  hasNewMyGroupMessage,
  parseReportedIds,
  isGameRoomCard,
} from '../lib/groupRoomsCore.js';
import {
  loadGroupRoom,
  pollGroupUpdates,
  sendGroupMessage,
  softDeleteGroupMessage,
  reportGroupMessage,
  translateGroupTextForViewer,
} from '../lib/groupService.js';
import { normalizeLangCode } from '../lib/messengerCore.js';
import { startSpeechSession, micHintKey } from '../lib/speech.js';
import { timeKst, initials } from '../lib/ui.js';
import OnboardingCard from './OnboardingCard.jsx';

/* 화면용 무료 번역 캐시(이 기기 세션 안) — `${보는언어}::${메시지id}::${원문일부}` */
const viewerCache = new Map();
function trKey(code, msg) {
  return `${code}::${String(msg?.id || msg?._id || '')}::${translationSource(msg).slice(0, 80)}`;
}
function lsGet(k) { try { return localStorage.getItem(k) || ''; } catch { return ''; } }
function lsSet(k, v) { try { localStorage.setItem(k, v); } catch { /* noop */ } }
function visibleNow() {
  try { return typeof document === 'undefined' ? true : document.visibilityState !== 'hidden'; } catch { return true; }
}

/**
 * 🏘️ 단체방 3개 — 학생 화면 독립 탭 (v1.0.6 · ₩0 · 진짜 실시간 카톡형 채팅방)
 *   🌍 전체 라운지 · 🇳🇬 글로벌반 · 🇲🇲 미얀마반
 *   · ⚡ 3초 자동 반영(증분 조회 · 화면이 보일 때만 · 새 글이 올 때만 화면 갱신) → 새로고침 0번!
 *   · 위: 방 선택 3칩 + 🟢 실시간 연결됨 + 📌 1줄 접기 공지 배너
 *   · 가운데: 카톡·왓츠앱형 말풍선 타임라인(남 = 왼쪽 흰 말풍선 + 이름/언어 배지 + 자동 번역 + 원문 작게,
 *             나 = 오른쪽 노란 말풍선 + 시간, 날짜 구분선, 맨 아래 자동 스크롤, 위로 읽는 중이면 ↓ 새 메시지 버튼)
 *   · 아래: 항상 고정된 한 줄 입력바(엔터 즉시 전송 + 🎤 마이크 + ➤)
 *   · 첫 접속 3단계 안내 카드(방 고르기 → 인사 쓰기 → 자동 번역으로 소통!) · 신고/삭제 · 3초 쿨다운
 */
export default function GroupRoomsApp({ user, t, lang }) {
  const uid = String(user?.uid || '');
  const code = normalizeLangCode(lang) || 'en';
  const [roomId, setRoomId] = useState(DEFAULT_GROUP_ROOM);
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showTutorial, setShowTutorial] = useState(() => lsGet(GROUP_TUTORIAL_KEY) !== '1');
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [sendErr, setSendErr] = useState(false);
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [micListening, setMicListening] = useState(false);
  const [micHint, setMicHint] = useState('');
  const [toast, setToast] = useState('');
  const [reportTargetId, setReportTargetId] = useState('');
  const [reportReason, setReportReason] = useState('rude');
  const [reportBusy, setReportBusy] = useState(false);
  const [reportedIds, setReportedIds] = useState(() => new Set(parseReportedIds(lsGet(`${GROUP_REPORTED_LS_PREFIX}${uid}`))));
  const [confirmDeleteId, setConfirmDeleteId] = useState('');
  const [busyId, setBusyId] = useState('');
  const [viewerTr, setViewerTr] = useState({});
  const [liveState, setLiveState] = useState('connecting');
  const [newBelow, setNewBelow] = useState(0);
  const [pinnedOpen, setPinnedOpen] = useState(false);

  const aliveRef = useRef(true);
  const reqRef = useRef(0);
  const lastSentRef = useRef(0);
  const micRef = useRef(null);
  const toastTimer = useRef(null);
  const inflightRef = useRef(new Set());
  const roomRef = useRef(roomId);
  const readyRef = useRef(false);
  const cursorRef = useRef(0);
  const pollBusyRef = useRef(false);
  const sigRef = useRef('');
  const prevListRef = useRef([]);
  const jumpRef = useRef(true);
  const showTutorialRef = useRef(showTutorial);
  showTutorialRef.current = showTutorial;
  const stickRef = useRef(true);
  const rootRef = useRef(null);
  const scrollElRef = useRef(null);

  const showToast = useCallback((msg) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 3200);
  }, []);

  const scrollToBottom = useCallback((smooth = false) => {
    const el = scrollElRef.current || (rootRef.current && rootRef.current.closest ? rootRef.current.closest('.chat-scroll') : null);
    scrollElRef.current = el;
    if (!el) return;
    requestAnimationFrame(() => {
      try {
        if (typeof el.scrollTo === 'function') el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
        else el.scrollTop = el.scrollHeight;
      } catch { el.scrollTop = el.scrollHeight; }
    });
  }, []);

  /** 방 전체 다시 읽기 — 처음 열기 · 방 바꾸기 · ↻ · 2분마다(고정/숨김 변경 반영) */
  const fullLoad = useCallback(async (rid, { silent = false, jump = false } = {}) => {
    if (!uid) return;
    const my = ++reqRef.current;
    if (!silent) setLoading(true);
    if (jump) jumpRef.current = true;
    try {
      const rows = await loadGroupRoom(rid);
      if (!aliveRef.current || reqRef.current !== my) return;
      if (String(roomRef.current) !== String(rid)) return;
      cursorRef.current = initialGroupCursor(rows, Date.now());
      readyRef.current = true;
      setError('');
      setLiveState(visibleNow() ? 'live' : 'paused');
      const sig = groupMessagesSignature(rows);
      if (sig !== sigRef.current || jump) {
        sigRef.current = sig;
        setMessages(rows);
      }
    } catch (e) {
      if (!aliveRef.current || reqRef.current !== my) return;
      setError(String(e?.code || e?.message || 'load_failed'));
      setLiveState(visibleNow() ? 'offline' : 'paused');
    } finally {
      if (aliveRef.current && reqRef.current === my) setLoading(false);
    }
  }, [uid]);

  /** 증분으로 받은 새 글 합치기 — 바뀐 게 있을 때만 setState */
  const applyIncoming = useCallback((incoming) => {
    if (!incoming || !incoming.length) return;
    setMessages((prev) => {
      const { list, changed } = mergeGroupMessages(prev, incoming);
      if (!changed) return prev;
      sigRef.current = groupMessagesSignature(list);
      return list;
    });
  }, []);

  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);

  // 방이 바뀌면 전체 다시 읽기(맨 아래로 점프)
  useEffect(() => {
    roomRef.current = roomId;
    readyRef.current = false;
    cursorRef.current = 0;
    sigRef.current = '';
    prevListRef.current = [];
    jumpRef.current = true;
    fullLoad(roomId, { jump: true });
  }, [roomId, fullLoad]);

  // ⚡ 실시간 자동 반영 — 3초마다 새 글만 경량 증분 조회 · 화면이 보일 때만 · 숨기면 일시정지
  useEffect(() => {
    if (!uid) return undefined;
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
          const rid = String(roomRef.current || '');
          const inRoom = rows.filter((r) => String(r.room_id || '') === rid);
          if (inRoom.length) applyIncoming(inRoom);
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
      fullLoad(String(roomRef.current || ''), { silent: true });
    }, GROUP_RESYNC_MS);

    const onVis = () => {
      if (stopped) return;
      if (!visibleNow()) { setLiveState('paused'); return; }
      setLiveState('live');
      if (readyRef.current) fullLoad(String(roomRef.current || ''), { silent: true });
      poll();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      stopped = true;
      clearInterval(tick);
      clearInterval(resync);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [uid, fullLoad, applyIncoming]);

  // 스크롤 위치 감지 — 맨 아래 근처인지(위로 올려 읽는 중이면 새 글이 와도 방해 안 함)
  useEffect(() => {
    const el = rootRef.current && rootRef.current.closest ? rootRef.current.closest('.chat-scroll') : null;
    scrollElRef.current = el;
    if (!el) return undefined;
    const onScroll = () => {
      const near = isNearBottom({ scrollTop: el.scrollTop, scrollHeight: el.scrollHeight, clientHeight: el.clientHeight });
      stickRef.current = near;
      if (near) setNewBelow((n) => (n ? 0 : n));
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, []);

  // 새 메시지 도착 — 맨 아래에 있으면 자동 스크롤, 위로 읽는 중이면 ↓ 새 메시지 버튼
  useEffect(() => {
    if (loading) return;
    const prev = prevListRef.current;
    prevListRef.current = messages;
    if (jumpRef.current) {
      jumpRef.current = false;
      setNewBelow(0);
      if (showTutorialRef.current) {
        // 첫 접속 3단계 안내 카드를 보고 있을 때는 맨 위(카드)에 그대로 둔다
        stickRef.current = false;
        const el = scrollElRef.current || (rootRef.current && rootRef.current.closest ? rootRef.current.closest('.chat-scroll') : null);
        if (el) { try { el.scrollTo({ top: 0 }); } catch { el.scrollTop = 0; } }
        return;
      }
      stickRef.current = true;
      scrollToBottom(false);
      return;
    }
    const added = countNewGroupMessages(prev, messages, uid);
    const myNew = hasNewMyGroupMessage(prev, messages, uid);
    if (!added && !myNew) return;
    if (stickRef.current || myNew) {
      stickRef.current = true;
      setNewBelow(0);
      scrollToBottom(true);
    } else if (added) {
      setNewBelow((n) => n + added);
    }
  }, [messages, loading, uid, scrollToBottom]);

  useEffect(() => () => {
    try { micRef.current?.abort?.(); } catch { /* noop */ }
    try { if (typeof window !== 'undefined' && window.speechSynthesis) window.speechSynthesis.cancel(); } catch { /* noop */ }
    if (toastTimer.current) clearTimeout(toastTimer.current);
  }, []);

  // 3초 쿨다운 카운트다운
  useEffect(() => {
    if (cooldownUntil <= Date.now()) return undefined;
    const id = setInterval(() => {
      const now = Date.now();
      setNowTick(now);
      if (now >= cooldownUntil) clearInterval(id);
    }, 250);
    return () => clearInterval(id);
  }, [cooldownUntil]);
  const nowMs = Math.max(nowTick, Date.now());
  const cooldownLeft = cooldownSec(cooldownUntil - nowMs);
  const cooldownActive = cooldownUntil > nowMs;

  const { pinned, timeline } = useMemo(() => splitPinnedGroupMessages(messages), [messages]);
  const timelineItems = useMemo(() => groupTimelineItems(timeline), [timeline]);

  // 다른 친구 글을 내 언어로 자동 번역(최신 15건까지 · 실패하면 원문 표시 · 무료 tier:'free'만)
  useEffect(() => {
    if (code === 'ko' || !messages.length) return undefined;
    let cancelled = false;
    const all = [...timeline, ...pinned].filter((m) => needsViewerTranslation(m, code));
    const queue = [];
    for (let i = all.length - 1; i >= 0 && queue.length < 15; i -= 1) {
      const m = all[i];
      const key = trKey(code, m);
      if (viewerCache.has(key) || inflightRef.current.has(key)) continue;
      queue.push({ m, key });
    }
    if (!queue.length) return undefined;
    (async () => {
      for (const { m, key } of queue) {
        if (cancelled) return;
        inflightRef.current.add(key);
        setViewerTr((prev) => (prev[key] ? prev : { ...prev, [key]: { pending: true } }));
        // eslint-disable-next-line no-await-in-loop
        const r = await translateGroupTextForViewer(translationSource(m), code);
        inflightRef.current.delete(key);
        if (cancelled) return;
        const result = r.ok ? { ok: true, text: r.text } : { ok: false, text: '' };
        viewerCache.set(key, result);
        setViewerTr((prev) => ({ ...prev, [key]: result }));
      }
    })();
    return () => {
      cancelled = true;
      for (const { key } of queue) inflightRef.current.delete(key);
    };
  }, [messages, timeline, pinned, code]);

  const translateOne = useCallback(async (m) => {
    const key = trKey(code, m);
    if (inflightRef.current.has(key)) return;
    inflightRef.current.add(key);
    setViewerTr((prev) => ({ ...prev, [key]: { pending: true } }));
    const r = await translateGroupTextForViewer(translationSource(m), code);
    inflightRef.current.delete(key);
    const result = r.ok ? { ok: true, text: r.text } : { ok: false, text: '' };
    viewerCache.set(key, result);
    setViewerTr((prev) => ({ ...prev, [key]: result }));
  }, [code]);

  const finishTutorial = () => {
    lsSet(GROUP_TUTORIAL_KEY, '1');
    setShowTutorial(false);
    stickRef.current = true;
    setTimeout(() => scrollToBottom(false), 60);
  };

  const selectRoom = useCallback((id) => {
    if (id === roomId) return;
    setRoomId(id);
    setMessages([]);
    setError('');
    setText('');
    setSendErr(false);
    setMicHint('');
    setReportTargetId('');
    setConfirmDeleteId('');
    setNewBelow(0);
    setPinnedOpen(false);
    setLoading(true);
  }, [roomId]);

  const appendText = useCallback((chunk) => {
    setSendErr(false);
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
      lang: code,
      onText: (chunk) => { setMicHint(''); appendText(chunk); },
      onError: (kind) => setMicHint(micHintKey(kind)),
      onEnd: () => { micRef.current = null; setMicListening(false); },
    });
    if (!session.supported) { setMicListening(false); return; }
    micRef.current = session;
    setMicListening(true);
    setMicHint(micHintKey('listening'));
  }, [micListening, code, appendText]);

  const onSend = useCallback(async () => {
    const original = normalizeGroupText(text);
    if (!original || sending) return;
    const cd = groupCooldownState(lastSentRef.current, Date.now());
    if (!cd.ok) return;
    setSending(true);
    setSendErr(false);
    try {
      const res = await sendGroupMessage({ roomId, user, textOriginal: original, lang: code });
      if (!res.ok) throw new Error(res.reason || 'send_failed');
      lastSentRef.current = Date.now();
      setNowTick(lastSentRef.current);
      setCooldownUntil(lastSentRef.current + 3000);
      setText('');
      setMicHint('');
      showToast(t('app.groupSent'));
      if (res.message) {
        applyIncoming([res.message]);
        cursorRef.current = Math.max(cursorRef.current, Number(res.message.created_ts) || 0);
      }
      fullLoad(roomId, { silent: true });
    } catch {
      setSendErr(true);
    } finally {
      setSending(false);
    }
  }, [text, sending, roomId, user, code, applyIncoming, fullLoad, showToast, t]);

  const onDeleteMine = useCallback(async (m) => {
    const id = String(m.id || m._id || '');
    if (!id || busyId) return;
    setBusyId(id);
    try {
      await softDeleteGroupMessage(id, { by: 'student', uid });
      setConfirmDeleteId('');
      showToast(t('app.groupDeleted'));
      applyIncoming([{ ...m, deleted: true }]);
      fullLoad(roomId, { silent: true });
    } catch {
      showToast(t('app.groupSendFail'));
    } finally {
      setBusyId('');
    }
  }, [busyId, uid, roomId, applyIncoming, fullLoad, showToast, t]);

  const reportMsg = useMemo(() => messages.find((m) => String(m.id || m._id || '') === reportTargetId) || null, [messages, reportTargetId]);

  const onSubmitReport = useCallback(async () => {
    if (!reportMsg || reportBusy) return;
    setReportBusy(true);
    try {
      const res = await reportGroupMessage({ message: reportMsg, reporter: user || {}, reason: reportReason });
      if (!res.ok) throw new Error(res.reason || 'report_failed');
      const id = String(reportMsg.id || reportMsg._id || '');
      const next = new Set(reportedIds);
      next.add(id);
      setReportedIds(next);
      lsSet(`${GROUP_REPORTED_LS_PREFIX}${uid}`, JSON.stringify([...next]));
      setReportTargetId('');
      showToast(t('app.groupReported'));
    } catch {
      showToast(t('app.groupSendFail'));
    } finally {
      setReportBusy(false);
    }
  }, [reportMsg, reportBusy, user, reportReason, reportedIds, uid, showToast, t]);

  const room = roomOf(roomId) || GROUP_ROOMS[0];
  const liveEmoji = liveState === 'live' ? '🟢' : liveState === 'paused' ? '⏸' : liveState === 'offline' ? '🔴' : '🟡';
  const liveText = liveState === 'live' ? t('app.groupLiveOn')
    : liveState === 'paused' ? t('app.groupLivePaused')
      : liveState === 'offline' ? t('app.groupLiveOffline')
        : t('app.groupLiveConnecting');

  const planFor = (m) => {
    const key = trKey(code, m);
    const result = viewerTr[key] || viewerCache.get(key) || null;
    return viewerTextPlan(m, code, result);
  };
  const pinnedPreview = pinned.length ? String(planFor(pinned[0]).main || translationForViewer(pinned[0], code) || translationSource(pinned[0]) || '').replace(/\s+/g, ' ').trim().slice(0, 80) : '';

  const renderBubble = (m) => {
    const id = String(m.id || m._id || '');
    const mine = isMyGroupMessage(m, uid);
    const isTeacherMsg = String(m.from_role || '') === 'teacher';
    const author = groupAuthorName(m);
    const plan = planFor(m);
    const reported = reportedIds.has(id);
    const badge = groupLangBadge(m);
    return (
      <div key={id} className={`gmsg ${mine ? 'is-mine' : 'is-other'}`} data-testid={`group-msg-${id}`} data-mine={mine ? 'true' : 'false'}>
        {!mine ? (
          <div className={`avatar gmsg-avatar ${isTeacherMsg ? 'avatar-teacher' : 'avatar-student'}`} aria-hidden="true">
            {isTeacherMsg ? '👩‍🏫' : initials(author)}
          </div>
        ) : null}
        <div className="gmsg-col">
          {!mine ? (
            <div className="gmsg-head">
              <span className="gmsg-name" data-testid={`group-author-${id}`}>
                {isTeacherMsg ? `👩‍🏫 ${t('app.groupTeacher')}` : (author || '?')}
              </span>
              {badge ? <span className="gmsg-lang" data-testid={`group-lang-${id}`}>{badge}</span> : null}
              {m.pinned ? <span className="gmsg-pin" data-testid={`group-pinned-${id}`}>📌 {t('app.groupPinnedNotice')}</span> : null}
            </div>
          ) : null}
          <div className="gmsg-row">
            {mine ? <span className="msg-time gmsg-time">{timeKst(m.created_at || m.created_ts)}</span> : null}
            <div className={`bubble gmsg-bubble ${mine ? 'bubble-me' : 'bubble-teacher'} ${isTeacherMsg && !mine ? 'group-bubble-teacher' : ''} ${m.pinned ? 'gmsg-bubble-pin' : ''}`} data-testid={`group-bubble-${id}`}>
              <p className="bubble-text bubble-text-md" data-testid={`group-text-${id}`} dir={code === 'ar' ? 'rtl' : undefined}>{plan.main}</p>
              {plan.originalLine ? <p className="group-original" data-testid={`group-original-${id}`}>{plan.originalLine}</p> : null}
              {isGameRoomCard(m) ? (
                <div className="game-card-in-bubble" data-testid={`game-card-${id}`}>
                  <a className="game-join-btn" data-testid={`game-join-btn-${id}`} href={m.room_url} target="_blank" rel="noopener noreferrer">
                    {m.room_code ? '▶ 바로 입장' : '🚪 방탈출 열기'}
                  </a>
                  {m.room_code ? <span className="game-join-code">방 코드 <b>{m.room_code}</b></span> : null}
                </div>
              ) : null}
              {plan.status === 'pending' ? <p className="group-tr-note" data-testid={`group-translating-${id}`}>🌐 {t('app.groupTranslating')}</p> : null}
              {plan.status === 'failed' ? <p className="warn-note" data-testid={`group-translate-fail-${id}`}>{t('app.groupTranslateFail')}</p> : null}
              {plan.status === 'manual' ? (
                <div className="bubble-actions">
                  <button type="button" className="mini-btn tiny-btn" data-testid={`group-translate-${id}`} onClick={() => translateOne(m)}>🌐 {t('app.groupTranslateNow')}</button>
                </div>
              ) : null}
            </div>
            {!mine ? <span className="msg-time gmsg-time">{timeKst(m.created_at || m.created_ts)}</span> : null}
          </div>
          {confirmDeleteId === id ? (
            <div className="gmsg-confirm">
              <span className="group-confirm-text">{t('app.groupDeleteConfirm')}</span>
              <button type="button" className="gmsg-icon-btn danger" data-testid={`group-delete-confirm-${id}`} aria-label={t('app.groupDelete')} onClick={() => onDeleteMine(m)} disabled={busyId === id}>
                {busyId === id ? '…' : '🗑'}
              </button>
              <button type="button" className="gmsg-icon-btn" data-testid={`group-delete-cancel-${id}`} aria-label={t('app.close')} onClick={() => setConfirmDeleteId('')} disabled={busyId === id}>✕</button>
            </div>
          ) : (
            <div className="gmsg-actions">
              {mine ? (
                <button type="button" className="gmsg-icon-btn" data-testid={`group-delete-${id}`} aria-label={t('app.groupDelete')} title={t('app.groupDelete')} onClick={() => setConfirmDeleteId(id)} disabled={busyId === id}>🗑</button>
              ) : reported ? (
                <span className="ok-note" data-testid={`group-reported-${id}`}>✅ {t('app.groupReported')}</span>
              ) : (
                <button type="button" className="gmsg-icon-btn" data-testid={`group-report-${id}`} aria-label={t('app.groupReport')} title={t('app.groupReport')} onClick={() => { setReportReason('rude'); setReportTargetId(id); }}>🚨</button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <>
      <main className="chat-scroll group-scroll" data-testid="group-rooms-page" ref={rootRef}>
        <div className="chat-column group-column">
          {/* 위: 방 선택 3칩 + 실시간 상태 — 스크롤해도 위에 고정 */}
          <div className="group-sticky-head">
            <div className="group-room-tabs" role="tablist" aria-label={t('app.groupTab')} data-testid="group-room-tabs">
              {GROUP_ROOMS.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  role="tab"
                  aria-selected={roomId === r.id}
                  aria-label={`${r.flag} ${t(r.nameKey)} — ${t(r.descKey)}`}
                  title={t(r.descKey)}
                  data-testid={`group-room-tab-${r.id}`}
                  className={`group-room-chip ${roomId === r.id ? 'is-on' : ''}`}
                  onClick={() => selectRoom(r.id)}
                >
                  <span className="group-room-flag" aria-hidden="true">{r.flag}</span>
                  <span className="group-room-name">{t(r.nameKey)}</span>
                </button>
              ))}
            </div>
            <div className="group-toolbar">
              <span className="group-current" data-testid="group-current-room">{room.flag} {t(room.nameKey)}</span>
              <span className="group-toolbar-actions">
                <span className={`group-live-badge is-${liveState}`} data-testid="group-live-status" data-state={liveState} role="status" aria-live="polite">
                  <span aria-hidden="true">{liveEmoji}</span> {liveText}
                </span>
                <button type="button" className="group-icon-btn" data-testid="group-tutorial-reopen" title={t('app.groupReopen')} aria-label={t('app.groupReopen')} onClick={() => setShowTutorial(true)}>❓</button>
                <button type="button" className="group-icon-btn" data-testid="group-refresh" title={t('app.groupRefresh')} aria-label={t('app.groupRefresh')} onClick={() => fullLoad(roomId, { silent: true })} disabled={loading}>↻</button>
              </span>
            </div>
          </div>

          {showTutorial ? (
            <OnboardingCard
              title={t('app.groupTutorialTitle')}
              accent="indigo"
              steps={[
                { title: t('app.groupT1Title'), desc: t('app.groupT1Desc'), tid: 'group-tutorial-step-1' },
                { title: t('app.groupT2Title'), desc: t('app.groupT2Desc'), tid: 'group-tutorial-step-2' },
                { title: t('app.groupT3Title'), desc: t('app.groupT3Desc'), tid: 'group-tutorial-step-3' },
              ]}
              startLabel={t('app.groupStartBtn')}
              skipLabel={t('app.groupSkipBtn')}
              onFinish={finishTutorial}
            />
          ) : null}

          {error ? (
            <div data-testid="group-error" className="error-card">
              {t('app.groupSendFail')} ({error}) — {t('app.groupRefresh')} ↻
            </div>
          ) : null}

          {loading && messages.length === 0 ? (
            <div data-testid="group-loading" className="state-card">{t('app.groupLoading')}</div>
          ) : null}

          {/* 📌 상단 고정 공지 — 1줄 접기 배너(누르면 펼침) */}
          {pinned.length ? (
            <section className={`group-pinned ${pinnedOpen ? 'is-open' : ''}`} data-testid="group-pinned-section">
              <button
                type="button"
                className="group-pinned-banner"
                data-testid="group-pinned-banner"
                aria-expanded={pinnedOpen}
                onClick={() => setPinnedOpen((v) => !v)}
              >
                <span className="group-pinned-line">📌 {t('app.groupPinnedNotice')} · {pinnedPreview}</span>
                <span className="group-pinned-caret" aria-hidden="true">{pinnedOpen ? '▲' : '▼'}</span>
              </button>
              {pinnedOpen ? <div className="group-pinned-list">{pinned.map(renderBubble)}</div> : null}
            </section>
          ) : null}

          {!loading && !error && pinned.length === 0 && timeline.length === 0 ? (
            <div data-testid="group-empty" className="welcome-card">
              <div className="welcome-emoji" aria-hidden="true">{room.flag}</div>
              <p className="welcome-title">{t(room.nameKey)}</p>
              <p className="welcome-desc">{t('app.groupSubtitle')}</p>
              <p className="welcome-cta">{t('app.groupEmpty')}</p>
            </div>
          ) : null}

          <section className="group-timeline" data-testid="group-messages">
            {timelineItems.map((it) => (it.type === 'day'
              ? <div key={it.key} className="day-sep"><span>{it.day}</span></div>
              : renderBubble(it.msg)))}
          </section>
        </div>
      </main>

      {newBelow > 0 ? (
        <button type="button" className="group-new-btn" data-testid="group-new-messages-btn" onClick={() => { setNewBelow(0); stickRef.current = true; scrollToBottom(true); }}>
          {t('app.groupNewMessages', { n: newBelow })}
        </button>
      ) : null}

      {/* 아래: 항상 고정된 카톡 한 줄 입력바 — 엔터 즉시 전송 */}
      <footer className="composer-bar group-composer" data-testid="group-composer-bar">
        <div className="composer-inner">
          <div className="composer-row group-composer-row">
            <input
              id="group-message-input"
              type="text"
              data-testid="group-input"
              value={text}
              onChange={(e) => { setText(e.target.value); setSendErr(false); }}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent?.isComposing) { e.preventDefault(); onSend(); } }}
              maxLength={500}
              placeholder={t('app.groupInputPlaceholder')}
              aria-label={t('app.groupInputPlaceholder')}
              className="composer-input group-composer-input"
              autoComplete="off"
              enterKeyHint="send"
            />
            <button
              type="button"
              onClick={toggleMic}
              data-testid="group-mic"
              aria-label={t('msg.mic')}
              title={t('msg.mic')}
              className={`mic-btn group-mic-btn ${micListening ? 'mic-listening' : ''}`}
            >
              🎤
            </button>
            <button
              type="button"
              onClick={onSend}
              disabled={sending || cooldownActive || !text.trim()}
              data-testid="group-send"
              className="send-btn group-send-btn"
              aria-label={t('msg.send')}
            >
              {sending ? '…' : '➤'}
            </button>
          </div>
          {cooldownActive ? (
            <p className="group-cooldown" role="status" data-testid="group-cooldown">{t('app.groupCooldown', { n: cooldownLeft })}</p>
          ) : null}
          {micHint ? (
            <p data-testid="group-mic-hint" role="status" className={`mic-hint ${micListening ? 'is-listening' : ''}`}>
              {micListening ? t('msg.micListening') : t(micHint)}
            </p>
          ) : null}
          {sendErr ? <p className="form-error tiny" data-testid="group-send-error">{t('app.groupSendFail')}</p> : null}
        </div>
      </footer>

      {/* 🚨 신고 확인 시트 — 사유 고르고 [신고] 저장 */}
      {reportMsg ? (
        <div className="sheet-backdrop" role="dialog" aria-modal="true" aria-label={t('app.groupReportTitle')} data-testid="group-report-sheet" onClick={() => (reportBusy ? null : setReportTargetId(''))}>
          <div className="sheet-card group-report-card" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-head">
              <h2 className="sheet-title">🚨 {t('app.groupReportTitle')}</h2>
              <button type="button" className="sheet-close" aria-label={t('app.close')} onClick={() => setReportTargetId('')} disabled={reportBusy}>✕</button>
            </div>
            <div className="sheet-body">
              <p className="group-report-quote">{String(reportMsg.text_original || reportMsg.text_ko || '').slice(0, 200)}</p>
              <div className="chip-row">
                {GROUP_REPORT_REASONS.map((r) => (
                  <button
                    key={r}
                    type="button"
                    className={`example-chip ${reportReason === r ? 'is-on' : ''}`}
                    data-testid={`group-report-reason-${r}`}
                    onClick={() => setReportReason(r)}
                  >
                    {t(GROUP_REPORT_REASON_KEYS[r])}
                  </button>
                ))}
              </div>
              <div className="penalty-actions">
                <button type="button" className="btn btn-ghost" data-testid="group-report-cancel" onClick={() => setReportTargetId('')} disabled={reportBusy}>{t('app.groupSkipBtn')}</button>
                <button type="button" className="btn btn-danger" data-testid="group-report-submit" onClick={onSubmitReport} disabled={reportBusy}>
                  {reportBusy ? '…' : `🚨 ${t('app.groupReport')}`}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {toast ? <div className="toast" role="status" data-testid="group-toast">{toast}</div> : null}
    </>
  );
}
