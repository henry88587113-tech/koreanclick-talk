import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  GROUP_ROOMS,
  GROUP_TUTORIAL_KEY,
  GROUP_REPORTED_LS_PREFIX,
  GROUP_REPORT_REASONS,
  GROUP_REPORT_REASON_KEYS,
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
  groupAuthorName,
  parseReportedIds,
} from '../lib/groupRoomsCore.js';
import {
  loadGroupRoom,
  sendGroupMessage,
  softDeleteGroupMessage,
  reportGroupMessage,
  translateGroupTextForViewer,
} from '../lib/groupService.js';
import { normalizeLangCode, formatKstDateTime } from '../lib/messengerCore.js';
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

/**
 * 🏘️ 단체방 3개 — 학생 화면 독립 탭 (v1.0.5 · ₩0)
 *   🌍 전체 라운지 · 🇳🇬 글로벌반 · 🇲🇲 미얀마반
 *   · 초1·70대도 3초에 이해: 큰 방 탭 3개 → 큰 입력칸 → ➤
 *   · 첫 접속 3단계 안내 카드(방 고르기 → 인사 쓰기 → 자동 번역으로 소통!) · 닫으면 다시 안 뜸
 *   · 내 언어로 쓰면 무료 번역으로 한국어 저장 · 다른 친구 글은 내 언어로 화면 번역
 *   · 안전 장치: 🚨 신고(저장) · 내 메시지 🗑 삭제 · 도배 방지 3초 쿨다운
 */
export default function GroupRoomsApp({ user, t, lang }) {
  const uid = String(user?.uid || '');
  const code = normalizeLangCode(lang) || 'en';
  const [roomId, setRoomId] = useState(DEFAULT_GROUP_ROOM);
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [loadedAt, setLoadedAt] = useState(0);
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

  const aliveRef = useRef(true);
  const reqRef = useRef(0);
  const lastSentRef = useRef(0);
  const micRef = useRef(null);
  const toastTimer = useRef(null);
  const inflightRef = useRef(new Set());

  const showToast = useCallback((msg) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 3200);
  }, []);

  const refetch = useCallback(async (rid, silent = false) => {
    if (!uid) return;
    const my = ++reqRef.current;
    if (!silent) setLoading(true);
    try {
      const rows = await loadGroupRoom(rid);
      if (!aliveRef.current || reqRef.current !== my) return;
      setMessages(rows);
      setError('');
      setLoadedAt(Date.now());
    } catch (e) {
      if (!aliveRef.current || reqRef.current !== my) return;
      setError(String(e?.code || e?.message || 'load_failed'));
    } finally {
      if (aliveRef.current && reqRef.current === my) setLoading(false);
    }
  }, [uid]);

  useEffect(() => {
    aliveRef.current = true;
    refetch(roomId, false);
    const onFocus = () => { try { if (document.visibilityState !== 'hidden') refetch(roomId, true); } catch { /* noop */ } };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      aliveRef.current = false;
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [refetch, roomId]);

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
  };

  const selectRoom = useCallback((id) => {
    if (id === roomId) return;
    setRoomId(id);
    setMessages([]);
    setLoadedAt(0);
    setError('');
    setText('');
    setSendErr(false);
    setMicHint('');
    setReportTargetId('');
    setConfirmDeleteId('');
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
      await refetch(roomId, true);
    } catch {
      setSendErr(true);
    } finally {
      setSending(false);
    }
  }, [text, sending, roomId, user, code, refetch, showToast, t]);

  const onDeleteMine = useCallback(async (m) => {
    const id = String(m.id || m._id || '');
    if (!id || busyId) return;
    setBusyId(id);
    try {
      await softDeleteGroupMessage(id, { by: 'student', uid });
      setConfirmDeleteId('');
      showToast(t('app.groupDeleted'));
      await refetch(roomId, true);
    } catch {
      showToast(t('app.groupSendFail'));
    } finally {
      setBusyId('');
    }
  }, [busyId, uid, roomId, refetch, showToast, t]);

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

  const renderBubble = (m) => {
    const id = String(m.id || m._id || '');
    const mine = isMyGroupMessage(m, uid);
    const isTeacherMsg = String(m.from_role || '') === 'teacher';
    const author = groupAuthorName(m);
    const key = trKey(code, m);
    const result = viewerTr[key] || viewerCache.get(key) || null;
    const plan = viewerTextPlan(m, code, result);
    const reported = reportedIds.has(id);
    return (
      <div key={id} className={`group-msg ${mine ? 'is-mine' : ''}`} data-testid={`group-msg-${id}`} data-mine={mine ? 'true' : 'false'}>
        <div className="group-msg-head">
          {!mine ? (
            <div className={`avatar ${isTeacherMsg ? 'avatar-teacher' : 'avatar-student'}`} aria-hidden="true">
              {isTeacherMsg ? '👩‍🏫' : initials(author)}
            </div>
          ) : null}
          <div className="group-msg-info">
            <span className="group-msg-name" data-testid={`group-author-${id}`}>
              {mine ? t('app.groupMyMsg') : (isTeacherMsg ? `👩‍🏫 ${t('app.groupTeacher')}` : author)}
            </span>
            <span className="msg-time">{timeKst(m.created_at || m.created_ts)}</span>
          </div>
          {m.pinned ? <span className="chip chip-amber tiny" data-testid={`group-pinned-${id}`}>📌 {t('app.groupPinnedNotice')}</span> : null}
        </div>
        <div className={`bubble group-bubble ${mine ? 'bubble-me' : 'bubble-teacher'} ${isTeacherMsg && !mine ? 'group-bubble-teacher' : ''}`} data-testid={`group-bubble-${id}`}>
          <p className="bubble-text bubble-text-md" data-testid={`group-text-${id}`} dir={code === 'ar' ? 'rtl' : undefined}>{plan.main}</p>
          {plan.originalLine ? <p className="group-original" data-testid={`group-original-${id}`}>{plan.originalLine}</p> : null}
          {plan.status === 'pending' ? <p className="group-tr-note" data-testid={`group-translating-${id}`}>🌐 {t('app.groupTranslating')}</p> : null}
          {plan.status === 'failed' ? <p className="warn-note" data-testid={`group-translate-fail-${id}`}>{t('app.groupTranslateFail')}</p> : null}
          {plan.status === 'manual' ? (
            <div className="bubble-actions">
              <button type="button" className="mini-btn" data-testid={`group-translate-${id}`} onClick={() => translateOne(m)}>🌐 {t('app.groupTranslateNow')}</button>
            </div>
          ) : null}
        </div>
        <div className="group-msg-actions">
          {mine && confirmDeleteId !== id ? (
            <button type="button" className="mini-btn mini-btn-ghost" data-testid={`group-delete-${id}`} onClick={() => setConfirmDeleteId(id)} disabled={busyId === id}>
              🗑 {t('app.groupDelete')}
            </button>
          ) : null}
          {mine && confirmDeleteId === id ? (
            <>
              <span className="group-confirm-text">{t('app.groupDeleteConfirm')}</span>
              <button type="button" className="mini-btn group-danger-btn" data-testid={`group-delete-confirm-${id}`} onClick={() => onDeleteMine(m)} disabled={busyId === id}>
                {busyId === id ? '…' : `🗑 ${t('app.groupDelete')}`}
              </button>
              <button type="button" className="mini-btn mini-btn-ghost" data-testid={`group-delete-cancel-${id}`} onClick={() => setConfirmDeleteId('')} disabled={busyId === id}>✕</button>
            </>
          ) : null}
          {!mine ? (
            reported ? (
              <span className="ok-note" data-testid={`group-reported-${id}`}>✅ {t('app.groupReported')}</span>
            ) : (
              <button type="button" className="mini-btn mini-btn-ghost" data-testid={`group-report-${id}`} onClick={() => { setReportReason('rude'); setReportTargetId(id); }}>
                🚨 {t('app.groupReport')}
              </button>
            )
          ) : null}
        </div>
      </div>
    );
  };

  return (
    <>
      <main className="chat-scroll group-scroll" data-testid="group-rooms-page">
        <div className="chat-column">
          {/* 🌍 🇳🇬 🇲🇲 큰 방 탭 3개 — 초1·70대도 3초에 고른다 */}
          <div className="group-room-tabs" role="tablist" aria-label={t('app.groupTab')} data-testid="group-room-tabs">
            {GROUP_ROOMS.map((r) => (
              <button
                key={r.id}
                type="button"
                role="tab"
                aria-selected={roomId === r.id}
                data-testid={`group-room-tab-${r.id}`}
                className={`group-room-tab ${roomId === r.id ? 'is-on' : ''}`}
                onClick={() => selectRoom(r.id)}
              >
                <span className="group-room-flag" aria-hidden="true">{r.flag}</span>
                <span className="group-room-name">{t(r.nameKey)}</span>
                <span className="group-room-desc">{t(r.descKey)}</span>
              </button>
            ))}
          </div>

          <div className="group-toolbar">
            <span className="group-current" data-testid="group-current-room">{room.flag} {t(room.nameKey)}</span>
            <span className="group-toolbar-actions">
              <button type="button" className="mini-btn mini-btn-ghost" data-testid="group-tutorial-reopen" title={t('app.groupReopen')} aria-label={t('app.groupReopen')} onClick={() => setShowTutorial(true)}>❓ {t('app.howto')}</button>
              <button type="button" className="mini-btn" data-testid="group-refresh" title={t('app.groupRefresh')} aria-label={t('app.groupRefresh')} onClick={() => refetch(roomId, false)} disabled={loading}>↻ {t('app.groupRefresh')}</button>
            </span>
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

          {!loading && !error && pinned.length === 0 && timeline.length === 0 ? (
            <div data-testid="group-empty" className="welcome-card">
              <div className="welcome-emoji" aria-hidden="true">{room.flag}</div>
              <p className="welcome-title">{room.flag} {t(room.nameKey)}</p>
              <p className="welcome-desc">{t('app.groupSubtitle')}</p>
              <p className="welcome-cta">{t('app.groupEmpty')}</p>
            </div>
          ) : null}

          {pinned.length ? (
            <section className="pinned-section" data-testid="group-pinned-section">
              <div className="day-sep pinned-sep"><span>📌 {t('app.groupPinnedNotice')}</span></div>
              {pinned.map(renderBubble)}
            </section>
          ) : null}

          <section className="group-timeline" data-testid="group-messages">
            {timeline.map(renderBubble)}
          </section>

          {loadedAt ? <div className="loaded-note">{formatKstDateTime(loadedAt)}</div> : null}
        </div>
      </main>

      <footer className="composer-bar" data-testid="group-composer-bar">
        <div className="composer-inner">
          <div className="composer-row">
            <textarea
              id="group-message-input"
              ref={(el) => { if (el) { el.style.height = 'auto'; el.style.height = `${Math.min(120, Math.max(48, el.scrollHeight))}px`; } }}
              data-testid="group-input"
              value={text}
              onChange={(e) => { setText(e.target.value); setSendErr(false); }}
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); onSend(); } }}
              rows={1}
              maxLength={500}
              placeholder={t('app.groupInputPlaceholder')}
              aria-label={t('app.groupInputPlaceholder')}
              className="composer-input"
            />
            <button
              type="button"
              onClick={toggleMic}
              data-testid="group-mic"
              aria-label={t('msg.mic')}
              title={t('msg.mic')}
              className={`mic-btn ${micListening ? 'mic-listening' : ''}`}
            >
              🎤
            </button>
            <button
              type="button"
              onClick={onSend}
              disabled={sending || cooldownActive || !text.trim()}
              data-testid="group-send"
              className="send-btn"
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
