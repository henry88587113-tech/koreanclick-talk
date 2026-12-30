import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  MESSENGER_LANGUAGES,
  normalizeLangCode,
  pickTranslation,
  getReportMetrics,
  reportImprovement,
  speechLocaleForLang,
  formatKstDateTime,
  formatDueLabel,
  directThreadReplies,
} from '../lib/messengerCore.js';
import { gameNameForLang } from '../lib/gameNames.js';
import { loadMyMessenger, markMessageConfirmed, sendStudentReply, sendStudentDirectMessage } from '../lib/messengerService.js';
import { startSpeechSession, micHintKey } from '../lib/speech.js';
import { languageOptions } from '../lib/i18n.js';
import { timeKst, dayKst, msOf } from '../lib/ui.js';
import OnboardingCard from './OnboardingCard.jsx';
import OfficialAnnouncementCard from './OfficialAnnouncementCard.jsx';
import InstallButton from './InstallButton.jsx';
import VoicePairApp from './VoicePairApp.jsx';
import GroupRoomsApp from './GroupRoomsApp.jsx';

export const STUDENT_TUTORIAL_KEY = 'kct.tutorial.student.v1';

function readTutorialDone() {
  try { return localStorage.getItem(STUDENT_TUTORIAL_KEY) === '1'; } catch { return false; }
}
function writeTutorialDone() {
  try { localStorage.setItem(STUDENT_TUTORIAL_KEY, '1'); } catch { /* noop */ }
}

function localizeDue(m, lang, t) {
  if (m.due_date && /^\d{4}-\d{2}-\d{2}$/.test(m.due_date)) {
    if (lang === 'ko') return formatDueLabel(m.due_date);
    const [y, mo, d] = m.due_date.split('-').map(Number);
    try {
      const wd = new Intl.DateTimeFormat(languageMetaLocale(lang), { weekday: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(y, mo - 1, d, 12)));
      return `${mo}/${d} (${wd})`;
    } catch { return `${mo}/${d}`; }
  }
  if (m.due_label && lang === 'ko') return m.due_label;
  return m.due_label || '';
}

function languageMetaLocale(code) {
  const hit = MESSENGER_LANGUAGES.find((l) => l.code === normalizeLangCode(code));
  return hit ? hit.locale : 'en-US';
}

function langEnglishName(code) {
  const hit = MESSENGER_LANGUAGES.find((l) => l.code === normalizeLangCode(code));
  return hit ? hit.englishName : 'English';
}

function speakText(text, langCode, onEnd) {
  try {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
    const synth = window.speechSynthesis;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(String(text || ''));
    u.lang = speechLocaleForLang(langCode);
    u.rate = 0.95;
    u.onend = () => { if (onEnd) onEnd(); };
    u.onerror = () => { if (onEnd) onEnd(); };
    synth.speak(u);
    return true;
  } catch { return false; }
}

function metricValue(row, t, lang) {
  if (row.key === 'topGame' && row.code) return gameNameForLang(row.code, lang);
  return row.value;
}

/* ─────────────── 선생님 메시지 말풍선 (왼쪽) ─────────────── */
function TeacherBubble({ m, t, lang, replies, speakingId, onSpeak, onConfirm, confirming, confirmErr, isReplyTarget, onSetTarget, replyTargeted }) {
  const [showOriginal, setShowOriginal] = useState(false);
  const [showKoreanReport, setShowKoreanReport] = useState(false);
  const [openReplyId, setOpenReplyId] = useState('');
  const studentLang = normalizeLangCode(m.student_lang) || lang || 'en';
  const translated = pickTranslation(m, 'translated') || m.text_ko || '';
  const isReport = m.kind === 'report';
  const report = m.report || null;
  const metrics = useMemo(() => (isReport ? getReportMetrics(report || {}) : []), [isReport, report]);
  const improve = useMemo(() => (isReport ? reportImprovement(report || {}) : { dir: 'none' }), [isReport, report]);
  const confirmed = !!m.confirmed;
  const dueText = localizeDue(m, lang, t);
  const myReplies = (replies || []).slice().sort((a, b) => msOf(a) - msOf(b));

  return (
    <div className={`msg-row msg-left ${isReplyTarget ? 'is-reply-target' : ''}`} data-testid={`msg-row-${m.id}`}>
      <div className="msg-avatar" aria-hidden="true">👩‍🏫</div>
      <div className="msg-col">
        <div className={`bubble bubble-teacher ${m.pinned ? 'bubble-pinned' : ''} ${isReport ? 'bubble-report' : ''}`} data-testid={isReport ? `report-card-${m.id}` : `msg-card-${m.id}`}>
          {(m.pinned || dueText) ? (
            <div className="bubble-badges">
              {m.pinned ? <span data-testid={`msg-pinned-${m.id}`} className="chip chip-amber">{t('msg.pinned')}</span> : null}
              {dueText ? (
                <span data-testid={`msg-due-${m.id}`} className="chip chip-rose">⏳ {t('msg.due', { date: dueText })}</span>
              ) : null}
            </div>
          ) : null}

          {isReport ? (
            <section data-testid={`report-section-${m.id}`} className="report-box">
              <div className="report-head">
                <h3 className="report-title">{t('msg.reportTitle')}</h3>
                {improve.dir !== 'none' ? (
                  <span
                    data-testid={`report-trend-${m.id}`}
                    className={`chip ${improve.dir === 'up' ? 'chip-emerald' : improve.dir === 'down' ? 'chip-rose' : 'chip-muted'}`}
                  >
                    {improve.dir === 'up' ? t('msg.trendUp') : improve.dir === 'down' ? t('msg.trendDown') : t('msg.trendSame')}
                    {improve.delta != null ? ` ${t('msg.trendDelta', { n: `${improve.delta > 0 ? '+' : ''}${improve.delta}` })}` : ''}
                  </span>
                ) : null}
              </div>
              <p data-testid={`report-comment-${m.id}`} className="bubble-text">{translated}</p>
              {metrics.length ? (
                <div data-testid={`report-metrics-${m.id}`} className="metrics-grid">
                  {metrics.map((row) => (
                    <div key={row.key} className="metric-cell">
                      <div className="metric-label">{t(`msg.m.${row.key}`)}</div>
                      <div className="metric-value">
                        {metricValue(row, t, lang)}
                        {row.sub ? <span className="metric-sub"> {row.sub}</span> : null}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p data-testid={`report-empty-${m.id}`} className="report-empty">{t('msg.reportEmpty')}</p>
              )}
              <div className="bubble-actions">
                <button
                  type="button"
                  onClick={() => onSpeak(m, translated, metrics)}
                  data-testid={`report-listen-${m.id}`}
                  className="mini-btn"
                >
                  {speakingId === m.id ? t('msg.stop') : t('msg.listen')}
                </button>
                <button
                  type="button"
                  onClick={() => setShowKoreanReport((v) => !v)}
                  data-testid={`report-original-toggle-${m.id}`}
                  className="mini-btn mini-btn-ghost"
                >
                  {showKoreanReport ? t('msg.hideReportKorean') : t('msg.showReportKorean')}
                </button>
              </div>
              {showKoreanReport ? (
                <div data-testid={`report-original-${m.id}`} className="original-box">
                  <div className="original-ko">{m.text_ko}</div>
                  {metrics.length ? (
                    <ul className="original-metrics">
                      {metrics.map((r) => (
                        <li key={r.key}>· {t(`msg.m.${r.key}`)}: {r.value}</li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : null}
            </section>
          ) : (
            <section>
              <p data-testid={`msg-text-${m.id}`} className="bubble-text">{translated}</p>
              <div className="bubble-actions">
                <button
                  type="button"
                  onClick={() => onSpeak(m, translated, [])}
                  data-testid={`msg-listen-${m.id}`}
                  className="mini-btn"
                >
                  {speakingId === m.id ? t('msg.stop') : t('msg.listen')}
                </button>
                <button
                  type="button"
                  onClick={() => setShowOriginal((v) => !v)}
                  data-testid={`msg-original-toggle-${m.id}`}
                  className="mini-btn mini-btn-ghost"
                >
                  {showOriginal ? t('msg.originalHide') : t('msg.original')}
                </button>
              </div>
              {showOriginal ? (
                <div data-testid={`msg-original-${m.id}`} className="original-box original-ko">{m.text_ko}</div>
              ) : null}
            </section>
          )}

          <div className="confirm-area">
            {confirmed ? (
              <div data-testid={`confirm-done-${m.id}`} className="confirmed-chip">{t('msg.confirmed')}</div>
            ) : (
              <button
                type="button"
                onClick={() => onConfirm(m)}
                disabled={confirming}
                data-testid={`confirm-btn-${m.id}`}
                className="confirm-btn"
              >
                {t('msg.confirm')}
              </button>
            )}
            {confirmErr ? <p data-testid={`confirm-error-${m.id}`} className="form-error tiny">{t('msg.confirmFail')}</p> : null}
          </div>
        </div>

        <div className="msg-meta">
          <span className="msg-time">{timeKst(m.created_at)}</span>
        </div>

        {/* 답장 말풍선 — 내 답장은 오른쪽(노랑), 선생님 답장은 왼쪽(흰색) */}
        {myReplies.map((r) => {
          const isTeacher = r.from_role === 'teacher';
          if (isTeacher) {
            const tr = pickTranslation(r, 'translated') || r.text_ko || '';
            const open = openReplyId === (r.id || r._id);
            return (
              <div key={r.id || r._id} className="reply-row reply-left" data-testid={`reply-bubble-teacher-${r.id || r._id}`}>
                <div className="bubble bubble-teacher bubble-reply">
                  <p data-testid={`reply-text-${r.id || r._id}`} className="bubble-text bubble-text-sm">{tr}</p>
                  {r.text_ko ? (
                    <>
                      <button type="button" className="mini-btn mini-btn-ghost" onClick={() => setOpenReplyId(open ? '' : (r.id || r._id))}>
                        {open ? t('msg.hideOriginalReply') : t('msg.showOriginalReply')}
                      </button>
                      {open ? <p className="original-box original-ko tiny">{r.text_ko}</p> : null}
                    </>
                  ) : null}
                  {r.translation_ok === false ? <p className="warn-note">{t('msg.translationFail')}</p> : null}
                </div>
                <span className="msg-time">{timeKst(r.created_at)}</span>
              </div>
            );
          }
          return (
            <div key={r.id || r._id} className="reply-row reply-right" data-testid={`reply-bubble-student-${r.id || r._id}`}>
              <span className="msg-time">{timeKst(r.created_at)}</span>
              <div className="bubble bubble-me bubble-reply">
                <p data-testid={`reply-text-${r.id || r._id}`} className="bubble-text bubble-text-sm">{r.text_original || pickTranslation(r, 'translated')}</p>
                {r.translation_ok === false ? <p className="warn-note">{t('msg.translationFail')}</p> : null}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ─────────────── 학생 채팅방 ─────────────── */
export default function StudentApp({ user, t, lang, onLangChange, onLogout }) {
  // 학생 화면 탭 — 💬 선생님(기본, 기존 그대로) ↔ 🏘️ 단체방 3개 ↔ 🎙️ 3분 보이스 짝꿍 (독립 탭 · 기존 흐름 안 건드림)
  const [tab, setTab] = useState(() => {
    const hash = typeof window !== 'undefined' ? (window.location.hash || '') : '';
    if (/(^|[#&?/])groups/.test(hash)) return 'groups';
    return /(^|[#&?/])voice/.test(hash) ? 'voice' : 'chat';
  });
  const [messages, setMessages] = useState([]);
  const [replies, setReplies] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [loadedAt, setLoadedAt] = useState(0);
  const [showTutorial, setShowTutorial] = useState(() => !readTutorialDone());
  const [speakingId, setSpeakingId] = useState('');
  const [confirmingId, setConfirmingId] = useState('');
  const [confirmErrId, setConfirmErrId] = useState('');
  const [localConfirmed, setLocalConfirmed] = useState({});
  const [replyText, setReplyText] = useState('');
  const [replyTargetId, setReplyTargetId] = useState('');
  const [sending, setSending] = useState(false);
  const [sentNote, setSentNote] = useState(false);
  const [sendErr, setSendErr] = useState(false);
  const [micListening, setMicListening] = useState(false);
  const [micHint, setMicHint] = useState('');
  const [toast, setToast] = useState('');
  const micRef = useRef(null);
  const toastTimer = useRef(null);
  const aliveRef = useRef(true);
  const scrollRef = useRef(null);
  const chatStickRef = useRef(true);
  const chatCountRef = useRef(null);
  const showTutorialRef = useRef(showTutorial);
  showTutorialRef.current = showTutorial;

  const showToast = useCallback((msg) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 3500);
  }, []);

  const refetch = useCallback(async (silent = false) => {
    if (!user?.uid) return;
    if (!silent) setLoading(true);
    try {
      const data = await loadMyMessenger(user.uid);
      if (!aliveRef.current) return;
      setMessages(data.messages || []);
      setReplies(data.replies || []);
      setError('');
      setLoadedAt(Date.now());
    } catch (e) {
      if (!aliveRef.current) return;
      setError(String(e?.code || e?.message || 'load_failed'));
    } finally {
      if (aliveRef.current) setLoading(false);
    }
  }, [user?.uid]);

  useEffect(() => {
    aliveRef.current = true;
    refetch(false);
    const onFocus = () => { try { if (document.visibilityState !== 'hidden') refetch(true); } catch { /* noop */ } };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      aliveRef.current = false;
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [refetch]);

  useEffect(() => () => {
    try { micRef.current?.abort?.(); } catch { /* noop */ }
    try { if (typeof window !== 'undefined' && window.speechSynthesis) window.speechSynthesis.cancel(); } catch { /* noop */ }
  }, []);

  // 맨 아래 근처에 있을 때만 새 메시지에 자동 스크롤(위로 읽는 중 방해 금지)
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return undefined;
    const onScroll = () => {
      chatStickRef.current = (el.scrollHeight - el.scrollTop - el.clientHeight) < 80;
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, []);

  // 방 진입(안내 카드 없을 때) · 새 메시지 도착 · 내가 보낸 직후 → 맨 아래 최신 메시지로
  useEffect(() => {
    if (loading) return;
    const el = scrollRef.current;
    if (!el) return;
    const total = messages.length + (replies || []).length;
    if (chatCountRef.current === null) {
      chatCountRef.current = total;
      if (!showTutorialRef.current && total > 0) {
        requestAnimationFrame(() => { try { el.scrollTop = el.scrollHeight; } catch { /* noop */ } });
      }
      return;
    }
    if (total !== chatCountRef.current) {
      const grew = total > chatCountRef.current;
      chatCountRef.current = total;
      if (grew && chatStickRef.current) {
        requestAnimationFrame(() => {
          try { if (typeof el.scrollTo === 'function') el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' }); else el.scrollTop = el.scrollHeight; } catch { el.scrollTop = el.scrollHeight; }
        });
      }
    }
  }, [messages, replies, loading]);

  const finishTutorial = () => { writeTutorialDone(); setShowTutorial(false); };

  const sortedDesc = useMemo(() => messages.slice().sort((a, b) => msOf(b) - msOf(a)), [messages]);
  const pinned = useMemo(() => sortedDesc.filter((m) => m && m.pinned), [sortedDesc]);
  const rest = useMemo(() => sortedDesc.filter((m) => m && !m.pinned).slice().reverse(), [sortedDesc]);
  const latestMessage = sortedDesc[0] || null;

  const repliesByMessage = useMemo(() => {
    const map = new Map();
    for (const r of replies || []) {
      const k = r.message_id || '';
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(r);
    }
    return map;
  }, [replies]);

  const unreadCount = useMemo(() => messages.filter((m) => m && m.confirmed !== true).length, [messages]);

  const targetMessage = useMemo(() => {
    if (replyTargetId) return messages.find((m) => m.id === replyTargetId) || latestMessage;
    return latestMessage;
  }, [replyTargetId, messages, latestMessage]);

  const studentLang = normalizeLangCode(targetMessage?.student_lang) || normalizeLangCode(lang) || 'en';

  // 🆕 v1.0.4 — 선생님 메시지(student_messages)가 없어도 학생이 먼저 보낸 1:1 대화(direct 스레드)
  const directReplies = useMemo(() => directThreadReplies(replies, user?.uid), [replies, user?.uid]);

  const onSpeak = useCallback((m, text, metrics) => {
    if (speakingId) {
      try { window.speechSynthesis.cancel(); } catch { /* noop */ }
      setSpeakingId('');
      if (speakingId === m.id) return;
    }
    let full = text;
    if (m.kind === 'report' && metrics && metrics.length) {
      full = `${text}\n${metrics.map((r) => `${t(`msg.m.${r.key}`)} ${metricValue(r, t, lang)}`).join(', ')}`;
    }
    const ok = speakText(full, normalizeLangCode(m.student_lang) || lang, () => setSpeakingId(''));
    if (ok) setSpeakingId(m.id);
    else showToast(t('msg.listenUnsupported'));
  }, [speakingId, t, lang, showToast]);

  const onConfirm = useCallback(async (m) => {
    if (confirmingId) return;
    setConfirmingId(m.id);
    setConfirmErrId('');
    try {
      await markMessageConfirmed(m.id);
      setLocalConfirmed((p) => ({ ...p, [m.id]: true }));
      showToast(t('msg.confirmed'));
      await refetch(true);
    } catch {
      setConfirmErrId(m.id);
    } finally {
      setConfirmingId('');
    }
  }, [confirmingId, refetch, showToast, t]);

  const appendText = useCallback((text) => {
    setSentNote(false);
    setSendErr(false);
    setReplyText((prev) => (prev && prev.trim() ? `${prev.trim()} ${text}` : text).slice(0, 600));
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
      lang: studentLang,
      onText: (text) => { setMicHint(''); appendText(text); },
      onError: (kind) => setMicHint(micHintKey(kind)),
      onEnd: () => { micRef.current = null; setMicListening(false); },
    });
    if (!session.supported) { setMicListening(false); return; }
    micRef.current = session;
    setMicListening(true);
    setMicHint(micHintKey('listening'));
  }, [micListening, studentLang, appendText]);

  const onSend = useCallback(async () => {
    const text = replyText.trim();
    if (!text || sending) return;
    setSending(true);
    setSendErr(false);
    setSentNote(false);
    try {
      // 선생님 메시지가 있으면 그 메시지의 답장으로(기존 그대로), 없으면 학생이 먼저 보내는 direct 스레드로 저장
      const res = targetMessage
        ? await sendStudentReply({ message: targetMessage, textOriginal: text, lang: studentLang })
        : await sendStudentDirectMessage({
          student: {
            uid: user?.uid,
            name: user?.display_name || user?.full_name || '',
            email: user?.email || '',
          },
          textOriginal: text,
          lang: studentLang,
        });
      if (!res.ok) throw new Error(res.reason || 'send_failed');
      setReplyText('');
      setReplyTargetId('');
      setSentNote(true);
      showToast(t('msg.sent'));
      await refetch(true);
    } catch {
      setSendErr(true);
    } finally {
      setSending(false);
    }
  }, [replyText, sending, targetMessage, studentLang, user, refetch, showToast, t]);

  const isConfirmed = (m) => !!m.confirmed || !!localConfirmed[m.id];

  const renderBubble = (m) => (
    <TeacherBubble
      key={m.id}
      m={{ ...m, confirmed: isConfirmed(m) }}
      t={t}
      lang={lang}
      replies={repliesByMessage.get(m.id) || []}
      speakingId={speakingId}
      onSpeak={onSpeak}
      onConfirm={onConfirm}
      confirming={confirmingId === m.id}
      confirmErr={confirmErrId === m.id}
      isReplyTarget={targetMessage?.id === m.id}
      replyTargeted={replyTargetId === m.id}
      onSetTarget={(id) => { setReplyTargetId(id); setSentNote(false); }}
    />
  );

  // 날짜 구분선과 함께 시간순 타임라인 만들기
  const timeline = useMemo(() => {
    const out = [];
    let lastDay = '';
    for (const m of rest) {
      const d = dayKst(m.created_at);
      if (d && d !== lastDay) { out.push(<div key={`day-${d}`} className="day-sep"><span>{d}</span></div>); lastDay = d; }
      out.push(renderBubble(m));
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rest, repliesByMessage, speakingId, confirmingId, confirmErrId, localConfirmed, lang, t, targetMessage?.id, replyTargetId]);

  const repliesPreview = (m) => {
    const tr = pickTranslation(m, 'translated') || m.text_ko || '';
    return tr.length > 42 ? `${tr.slice(0, 42)}…` : tr;
  };

  return (
    <div className="chat-app" data-testid="student-app" dir={t.rtl ? 'rtl' : 'ltr'}>
      <header className="chat-topbar" data-testid="student-topbar">
        <div className="chat-topbar-left">
          <div className="avatar avatar-teacher" aria-hidden="true">👩‍🏫</div>
          <div className="chat-topbar-titles">
            <div className="chat-topbar-title">
              {t('app.chatTitle')}
              {unreadCount > 0 ? (
                <span data-testid="teacher-messages-unread-count" className="unread-badge" aria-label={t('msg.unreadAria', { n: unreadCount })}>{unreadCount}</span>
              ) : null}
            </div>
            <div className="chat-topbar-sub">{t('app.chatSubtitle')}</div>
          </div>
        </div>
        <div className="chat-topbar-actions">
          <select
            aria-label={t('msg.langLabel')}
            data-testid="room-lang-select"
            className="lang-select lang-select-compact"
            value={lang}
            onChange={(e) => onLangChange(e.target.value)}
          >
            {languageOptions().map((l) => (
              <option key={l.code} value={l.code}>{l.label}</option>
            ))}
          </select>
          <button type="button" className="icon-btn" data-testid="tutorial-reopen" title={t('msg.tutorialReopen')} aria-label={t('msg.tutorialReopen')} onClick={() => setShowTutorial(true)}>❓</button>
          <InstallButton t={t} />
          <button type="button" className="icon-btn" data-testid="teacher-messages-refresh" title={t('msg.refresh')} aria-label={t('msg.refresh')} onClick={() => refetch(false)} disabled={loading}>↻</button>
          <button type="button" className="icon-btn" data-testid="logout-btn" title={t('app.logout')} aria-label={t('app.logout')} onClick={onLogout}>⎋</button>
        </div>
      </header>

      <nav className="student-tabbar" data-testid="student-tabbar" role="tablist" aria-label={t('app.name')}>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'chat'}
          data-testid="tab-chat"
          className={`student-tab ${tab === 'chat' ? 'is-on' : ''}`}
          onClick={() => setTab('chat')}
        >
          💬 {t('app.chatTitle')}
          {unreadCount > 0 ? <span className="tab-count">{unreadCount}</span> : null}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'groups'}
          data-testid="tab-groups"
          className={`student-tab ${tab === 'groups' ? 'is-on' : ''}`}
          onClick={() => setTab('groups')}
        >
          🏘️ {t('app.groupTab')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'voice'}
          data-testid="tab-voice"
          className={`student-tab ${tab === 'voice' ? 'is-on' : ''}`}
          onClick={() => setTab('voice')}
        >
          🎙️ {t('app.voiceTab')}
        </button>
      </nav>

      {tab === 'groups' ? (
        <GroupRoomsApp user={user} t={t} lang={lang} />
      ) : tab === 'voice' ? (
        <VoicePairApp user={user} t={t} lang={lang} />
      ) : (
      <>
      <main className="chat-scroll" data-testid="teacher-messages-page" ref={scrollRef}>
        <div className="chat-column">
          {/* 📢 전체 학생 상단 고정 — 2027 시작 가이드 공식 공지 (90초 영상 · 한/영) */}
          <OfficialAnnouncementCard lang={lang} />
          {showTutorial ? (
            <OnboardingCard
              title={t('msg.tutorialTitle')}
              accent="indigo"
              steps={[
                { title: t('msg.t1Title').replace(/^[①②③]\s*/, ''), desc: t('msg.t1Desc'), tid: 'tutorial-step-1' },
                { title: t('msg.t2Title').replace(/^[①②③]\s*/, ''), desc: t('msg.t2Desc'), tid: 'tutorial-step-2' },
                { title: t('msg.t3Title').replace(/^[①②③]\s*/, ''), desc: t('msg.t3Desc'), tid: 'tutorial-step-3' },
              ]}
              startLabel={t('msg.tutorialStart')}
              skipLabel={t('msg.tutorialSkip')}
              onFinish={finishTutorial}
            />
          ) : null}

          {error ? (
            <div data-testid="teacher-messages-error" className="error-card">
              {t('msg.sendFail')} ({error}) — {t('msg.refresh')} ↻
            </div>
          ) : null}

          {loading && messages.length === 0 ? (
            <div data-testid="teacher-messages-loading" className="state-card">{t('msg.loading')}</div>
          ) : null}

          {!loading && !error && messages.length === 0 && directReplies.length === 0 ? (
            <div data-testid="teacher-messages-empty" className="welcome-card">
              <div className="welcome-emoji" aria-hidden="true">💬</div>
              <p className="welcome-title">{t('app.roomWelcomeTitle')}</p>
              <p className="welcome-desc">{t('app.roomWelcomeDesc')}</p>
              <p className="welcome-hint">{t('msg.emptyHint')}</p>
              <p className="welcome-cta" data-testid="first-message-hint">{t('app.firstMessageHint')}</p>
            </div>
          ) : null}

          {pinned.length ? (
            <section className="pinned-section" data-testid="pinned-section">
              <div className="day-sep pinned-sep"><span>{t('msg.pinned')}</span></div>
              {pinned.map(renderBubble)}
            </section>
          ) : null}

          <section className="timeline" data-testid="messages-section">
            {timeline}
          </section>

          {/* 🆕 v1.0.4 — 학생이 먼저 보낸 1:1 대화(direct 스레드) + 선생님 답장 */}
          {directReplies.length ? (
            <section className="direct-thread" data-testid="student-direct-thread">
              <div className="day-sep"><span>{dayKst(directReplies[0].created_at || directReplies[0].created_ts) || ''}</span></div>
              {directReplies.map((r) => {
                const rid = r.id || r._id;
                if (r.from_role === 'teacher') {
                  const tr = pickTranslation(r, 'translated') || r.text_ko || '';
                  return (
                    <div key={rid} className="msg-row msg-left" data-testid={`direct-teacher-${rid}`}>
                      <div className="msg-avatar" aria-hidden="true">👩‍🏫</div>
                      <div className="msg-col">
                        <div className="bubble bubble-teacher bubble-reply">
                          <p data-testid={`direct-teacher-text-${rid}`} className="bubble-text">{tr}</p>
                          {r.text_ko ? (
                            <details className="orig-details">
                              <summary>{t('msg.original')}</summary>
                              <p className="original-box original-ko tiny">{r.text_ko}</p>
                            </details>
                          ) : null}
                          {r.translation_ok === false ? <p className="warn-note">{t('msg.translationFail')}</p> : null}
                        </div>
                        <div className="msg-meta"><span className="msg-time">{timeKst(r.created_at || r.created_ts)}</span></div>
                      </div>
                    </div>
                  );
                }
                return (
                  <div key={rid} className="reply-row reply-right" data-testid={`direct-student-${rid}`}>
                    <span className="msg-time">{timeKst(r.created_at || r.created_ts)}</span>
                    <div className="bubble bubble-me bubble-reply">
                      <p className="bubble-text bubble-text-sm">{r.text_original || pickTranslation(r, 'translated') || r.text_ko || ''}</p>
                      {r.translation_ok === false ? <p className="warn-note">{t('msg.translationFail')}</p> : null}
                    </div>
                  </div>
                );
              })}
            </section>
          ) : null}

          {loadedAt ? (
            <div className="loaded-note">{formatKstDateTime(loadedAt)}</div>
          ) : null}
        </div>
      </main>

      {/* 하단 입력 바 — 카톡처럼: 입력칸 + 🎤 + 보내기 (v1.0.4: 선생님 메시지가 없어도 항상 열려 있음!) */}
      <footer className="composer-bar" data-testid="composer-bar">
        <div className="composer-inner">
          <div className="composer-row">
            <textarea
              id="student-reply-input"
              ref={(el) => { /* 자동 높이 — 1줄 44px부터 최대 96px, 글자 확대에도 안 잘림 */ if (el) { el.style.height = 'auto'; const borderH = Math.max(0, el.offsetHeight - el.clientHeight); el.style.height = `${Math.min(96, Math.max(44, el.scrollHeight + borderH))}px`; } }}
              data-testid={targetMessage ? `reply-input-${targetMessage.id}` : 'reply-input-empty'}
              value={replyText}
              onChange={(e) => { setReplyText(e.target.value); setSentNote(false); setSendErr(false); }}
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); onSend(); } }}
              rows={1}
              maxLength={600}
              placeholder={targetMessage ? t('app.msgInputPlaceholder') : t('app.firstMessagePlaceholder')}
              aria-label={t('msg.replyTitle')}
              className="composer-input"
            />
            <button
              type="button"
              onClick={toggleMic}
              data-testid={targetMessage ? `reply-mic-${targetMessage.id}` : 'reply-mic-empty'}
              aria-label={t('msg.mic')}
              title={t('msg.mic')}
              className={`mic-btn ${micListening ? 'mic-listening' : ''}`}
            >
              🎤
            </button>
            <button
              type="button"
              onClick={onSend}
              disabled={sending || !replyText.trim()}
              data-testid={targetMessage ? `reply-send-${targetMessage.id}` : 'reply-send-empty'}
              className="send-btn"
              aria-label={t('msg.send')}
            >
              {sending ? '…' : '➤'}
            </button>
          </div>
          {micHint ? (
            <p data-testid="reply-mic-hint" role="status" className={`mic-hint ${micListening ? 'is-listening' : ''}`}>
              {micListening ? t('msg.micListening') : t(micHint)}
            </p>
          ) : null}
          {sendErr ? <p className="form-error tiny" data-testid="reply-error">{t('msg.sendFail')}</p> : null}
        </div>
      </footer>
      </>
      )}

      {toast ? <div className="toast" role="status" data-testid="messenger-toast">{toast}</div> : null}
    </div>
  );
}
