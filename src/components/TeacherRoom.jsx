import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  MESSENGER_LANGUAGES,
  normalizeLangCode,
  pickTranslation,
  reportSummaryKo,
  directThreadId,
  directThreadReplies,
  translateFreeText,
} from '../lib/messengerCore.js';

/** 'English' 처럼 짧은 이름만 (헤더·버튼 문구용) */
function langShort(code) {
  const hit = MESSENGER_LANGUAGES.find((l) => l.code === normalizeLangCode(code));
  return hit ? hit.englishName : 'English';
}
import { sendTeacherReply, sendTeacherMessages, newBatchId } from '../lib/messengerService.js';
import { startSpeechSession, micHintKey } from '../lib/speech.js';
import { timeKst, msOf } from '../lib/ui.js';

const QUICK_REPLIES = ['잘 받았어요 👍', '고마워요!', '다시 확인해 주세요', '수고했어요!'];

/**
 * 💬 선생님 ↔ 학생 1:1 채팅방 — v1.0.7 카톡처럼 심플한 카톡형 레이아웃
 *  · 위: 슬림 1줄 헤더(← · 학생 이름 · 반)
 *  · 가운데: 자연 스크롤(flex 1 · overflow-y auto) — 하단 입력바가 메시지를 절대 가리지 않음
 *  · 말풍선: 진한 한국어 한 덩어리 + 아래 작은 연회색 원문 1줄 (긴 배지·설명 제거)
 *  · 아래: 빠른 답장 1줄 슬림 칩 + 1줄 입력창("…님께 메시지…") + 🎤 + ➤
 *  · 방 진입 · 새 메시지·답장 도착 시 맨 아래 최신 메시지로 자동 스크롤
 */
export default function TeacherRoom({ student, messages, replies, user, onBack, onSent, showToast, initialDraft = '' }) {
  // v1.0.8 — 📊 학습 현황의 [👏 칭찬 톡]·[📢 격려 톡]으로 들어오면 입력창에 초안이 채워진 채로 열린다(자동 발송 아님)
  const [text, setText] = useState(() => String(initialDraft || ''));
  const [sending, setSending] = useState(false);
  const [micListening, setMicListening] = useState(false);
  const [micHint, setMicHint] = useState('');
  const micRef = useRef(null);
  const scrollRef = useRef(null);
  const inputRef = useRef(null);

  const sortedAsc = useMemo(() => (messages || []).slice().sort((a, b) => msOf(a) - msOf(b)), [messages]);
  const latestMessage = sortedAsc[sortedAsc.length - 1] || null;
  // 🆕 v1.0.4 — 학생이 먼저 보낸 1:1 대화(direct 스레드: message_id = direct_<uid>)
  const directReplies = useMemo(() => directThreadReplies(replies || [], student?.uid), [replies, student?.uid]);
  const lang = normalizeLangCode(latestMessage?.student_lang)
    || normalizeLangCode(directReplies[directReplies.length - 1]?.student_lang)
    || normalizeLangCode(student?.language) || 'en';
  // 답장을 달 대상 — 선생님 메시지가 있으면 그 메시지(기존 그대로), 없고 학생이 먼저 보냈으면 direct 스레드
  const sendTarget = useMemo(() => {
    if (latestMessage) return latestMessage;
    if (!directReplies.length || !student?.uid) return null;
    return {
      id: directThreadId(student.uid),
      batch_id: '',
      student_uid: student.uid,
      student_name: student.name || '',
      student_email: student.email || '',
      student_class: student.classLabel || '',
      student_lang: lang,
    };
  }, [latestMessage, directReplies, student, lang]);

  const repliesByMessage = useMemo(() => {
    const map = new Map();
    for (const r of replies || []) {
      const k = r.message_id || '';
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(r);
    }
    for (const list of map.values()) list.sort((a, b) => msOf(a) - msOf(b));
    return map;
  }, [replies]);

  /* 맨 아래로 자동 스크롤 — 스크롤 영역(room-scroll)만 움직인다 · 하단 바는 흐름 안이라 겹치지 않음 */
  const scrollToBottom = useCallback((smooth = false) => {
    const el = scrollRef.current;
    if (!el) return;
    requestAnimationFrame(() => {
      try {
        if (typeof el.scrollTo === 'function') el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
        else el.scrollTop = el.scrollHeight;
      } catch { el.scrollTop = el.scrollHeight; }
    });
  }, []);

  useEffect(() => {
    scrollToBottom(false);
  }, [sortedAsc.length, (replies || []).length, directReplies.length, scrollToBottom]);

  /* 입력창 자동 높이 — 1줄 44px 시작, 내용·글자 확대(150%)에도 안 잘리게 최대 96px까지 */
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const borderH = Math.max(0, el.offsetHeight - el.clientHeight);
    el.style.height = `${Math.min(96, Math.max(44, el.scrollHeight + borderH))}px`;
  }, [text]);

  useEffect(() => () => {
    try { micRef.current?.abort?.(); } catch { /* noop */ }
  }, []);

  const append = (s) => setText((prev) => (prev && prev.trim() ? `${prev.trim()} ${s}` : s).slice(0, 600));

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
      onText: (t) => { setMicHint(''); append(t); },
      onError: (kind) => setMicHint(micHintKey(kind)),
      onEnd: () => { micRef.current = null; setMicListening(false); },
    });
    if (!session.supported) { setMicListening(false); return; }
    micRef.current = session;
    setMicListening(true);
    setMicHint(micHintKey('listening'));
  }, [micListening]);

  const onSend = useCallback(async () => {
    const ko = text.trim();
    const canSend = !!sendTarget || !!student?.uid;
    if (!ko || !canSend || sending) return;
    setSending(true);
    try {
      if (sendTarget) {
        const res = await sendTeacherReply({ teacher: user || {}, message: sendTarget, textKo: ko });
        if (!res.ok) throw new Error(res.reason || 'send_failed');
      } else {
        // v1.0.8 — 아직 대화가 없는 학생에게 보내는 첫 1:1 메시지(선생님이 ➤를 누를 때만 전송 · 자동 발송 아님)
        const lang = normalizeLangCode(student?.language) || 'en';
        const tr = await translateFreeText(ko, lang);
        const res = await sendTeacherMessages({
          teacher: user || {},
          batchId: newBatchId(),
          items: [{
            student: {
              uid: student.uid, name: student.name, email: student.email,
              classLabel: student.classLabel, classId: student.classId, language: lang,
            },
            kind: 'text',
            textKo: ko,
            lang,
            translated: tr?.ok ? tr.text : ko,
            translationOk: !!tr?.ok,
          }],
        });
        if (!res.created?.length) throw new Error(res.failed?.[0]?.reason || 'send_failed');
      }
      setText('');
      showToast(`✅ ${student?.name || sendTarget?.student_name}님에게 보냈어요.`);
      if (onSent) await onSent();
    } catch (e) {
      showToast(`답장 실패: ${String(e?.message || e)}`);
    } finally {
      setSending(false);
    }
  }, [text, sendTarget, sending, user, student, showToast, onSent]);

  /* 학생 답장 — 진한 한국어 + 아래 작은 연회색 원문 1줄 (원문 = 한국어면 중복이라 생략) */
  const renderStudentBubble = (r, { testPrefix, koTestId, origTestId }) => {
    const rid = r.id || r._id;
    const ko = String(r.text_ko || '').trim();
    const orig = String(r.text_original || '').trim();
    return (
      <div key={rid} className="reply-row reply-left" data-testid={`${testPrefix}-${rid}`}>
        <div className="bubble bubble-student-reply">
          {r.translation_ok === false ? <div className="reply-label">원문</div> : null}
          <p className="bubble-text bubble-text-ko" data-testid={koTestId ? `${koTestId}-${rid}` : undefined}>{r.text_ko}</p>
          {orig && orig !== ko ? (
            <p className="bubble-original" data-testid={origTestId ? `${origTestId}-${rid}` : undefined} title={orig}>{r.text_original}</p>
          ) : null}
        </div>
        <span className="msg-time">{timeKst(r.created_at || r.created_ts)}</span>
      </div>
    );
  };

  /* 선생님 답장 — 진한 한국어 + 아래 작은 연회색 번역(줄바꿈 그대로 · 읽기 편하게) */
  const renderTeacherReplyBubble = (r, testId) => {
    const tr = pickTranslation(r, 'translated') || r.text_original || '';
    const same = String(tr || '').trim() === String(r.text_ko || '').trim();
    return (
      <div key={r.id || r._id} className="reply-row reply-right" data-testid={testId}>
        <span className="msg-time">{timeKst(r.created_at || r.created_ts)}</span>
        <div className="bubble bubble-teacher bubble-reply bubble-teacher-reply">
          <p className="bubble-text bubble-text-sm">{r.text_ko}</p>
          {tr && !same ? <p className="translated-mini" title={tr}>{tr}</p> : null}
          {r.translation_ok === false ? <p className="warn-note">번역 실패</p> : null}
        </div>
      </div>
    );
  };

  return (
    <div className="room-wrap" data-testid="room-panel">
      {/* 슬림 1줄 헤더 — ← · 학생 이름 · 반 */}
      <div className="room-head" data-testid="room-head">
        <button type="button" className="icon-btn room-back-btn" data-testid="room-back" onClick={onBack} aria-label="뒤로">←</button>
        <div className="room-head-titles">
          <span className="room-name">{student?.name || latestMessage?.student_name || '학생'}</span>
          <span className="room-class">{student?.classLabel || '미배정'}</span>
        </div>
        <button type="button" className="pill-btn room-notice-btn" data-testid="room-broadcast-btn" onClick={() => onOpenBroadcast && onOpenBroadcast(student?.uid)}>
          📢 공지
        </button>
      </div>

      <div className="chat-scroll room-scroll" data-testid="room-messages" ref={scrollRef}>
        <div className="chat-column room-column">
          {sortedAsc.length === 0 && directReplies.length === 0 ? (
            <div className="welcome-card">
              <div className="welcome-emoji" aria-hidden="true">💬</div>
              <p className="welcome-title">아직 대화가 없어요</p>
              <p className="welcome-desc">이 학생에게 첫 공지나 숙제를 보내 보세요.</p>
              <button type="button" className="btn btn-primary" data-testid="room-empty-broadcast-btn" onClick={() => onOpenBroadcast && onOpenBroadcast(student?.uid)}>
                📢 {student?.name || '학생'}에게 보내기
              </button>
            </div>
          ) : null}

          {sortedAsc.map((m) => {
            const relReplies = repliesByMessage.get(m.id) || [];
            const trText = pickTranslation(m, 'translated');
            return (
              <div key={m.id} className="room-msg-group">
                <div className="msg-row msg-left" data-testid={`room-msg-${m.id}`}>
                  <div className="msg-col">
                    <div className="bubble bubble-teacher">
                      <div className="bubble-badges">
                        {m.kind === 'report' ? <span className="chip chip-indigo">📊 학습 리포트</span> : null}
                        {m.pinned ? <span className="chip chip-amber">📌 공지</span> : null}
                        {m.due_label ? <span className="chip chip-rose">⏳ {m.due_label}</span> : null}
                        {m.confirmed ? <span className="chip chip-emerald">✅ 확인</span> : null}
                      </div>
                      <p className="bubble-text bubble-text-md">{m.kind === 'report' ? `📊 ${m.text_ko}` : m.text_ko}</p>
                      {trText && String(trText).trim() !== String(m.text_ko || '').trim() ? (
                        <p className="translated-mini">🌍 {trText}</p>
                      ) : null}
                      {m.kind === 'report' && m.report ? (
                        <p className="report-summary-line">📊 {reportSummaryKo(m.report)}</p>
                      ) : null}
                    </div>
                    <div className="msg-meta">
                      <span className="msg-time">{timeKst(m.created_at)}</span>
                    </div>

                    {relReplies.map((r) => {
                      if (r.from_role === 'teacher') {
                        return renderTeacherReplyBubble(r, `room-reply-${r.id}`);
                      }
                      return renderStudentBubble(r, {
                        testPrefix: 'room-reply',
                        koTestId: 'room-reply-ko',
                        origTestId: 'room-reply-orig',
                      });
                    })}
                  </div>
                </div>
              </div>
            );
          })}

          {/* 🆕 v1.0.4 — 학생이 먼저 보낸 메시지(direct 스레드) + 선생님 답장 */}
          {directReplies.length ? (
            <div className="room-msg-group direct-thread" data-testid="room-direct-thread">
              {directReplies.map((r) => {
                if (r.from_role === 'teacher') {
                  return renderTeacherReplyBubble(r, `room-direct-reply-${r.id || r._id}`);
                }
                return renderStudentBubble(r, {
                  testPrefix: 'room-direct-msg',
                  koTestId: 'room-direct-ko',
                  origTestId: 'room-direct-orig',
                });
              })}
            </div>
          ) : null}
        </div>
      </div>

      {/* 하단 입력 바 — 1줄 슬림 빠른 답장 칩 + 1줄 입력창 + 🎤 + ➤ (흐름 안 · 메시지를 가리지 않음) */}
      <footer className="composer-bar room-composer" data-testid="room-composer">
        <div className="composer-inner">
          <div className="quick-chips" data-testid="quick-replies">
            {QUICK_REPLIES.map((q, i) => (
              <button key={q} type="button" data-testid={`quick-reply-${i}`} className="example-chip" onClick={() => append(q)}>
                {q}
              </button>
            ))}
          </div>
          <div className="composer-row">
            <textarea
              ref={inputRef}
              data-testid="room-reply-input"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); onSend(); } }}
              rows={1}
              maxLength={600}
              disabled={!(sendTarget || student?.uid)}
              placeholder={sendTarget || student?.uid
                ? `${student?.name || ''}님께 메시지…`
                : '공지를 먼저 보내 주세요'}
              aria-label="답장 입력"
              className="composer-input room-reply-input"
            />
            <button
              type="button"
              onClick={toggleMic}
              disabled={!(sendTarget || student?.uid)}
              data-testid="room-reply-mic"
              aria-label="음성 입력"
              title="🎤 음성 입력 (한국어)"
              className={`mic-btn ${micListening ? 'mic-listening' : ''}`}
            >
              🎤
            </button>
            <button
              type="button"
              onClick={onSend}
              disabled={sending || !text.trim() || !(sendTarget || student?.uid)}
              data-testid="room-reply-send"
              className="send-btn"
              aria-label="답장 보내기"
            >
              {sending ? '…' : '➤'}
            </button>
          </div>
          {micHint ? (
            <p data-testid="room-reply-mic-hint" role="status" className={`mic-hint ${micListening ? 'is-listening' : ''}`}>
              {micListening ? '🎤 듣고 있어요… 말이 끝나면 입력창에 채워져요.' : (
                micHint === 'p21.msg.micNotSupported' ? '이 브라우저는 음성 입력을 지원하지 않아요. 키보드 마이크나 타자로 입력해 주세요.'
                  : micHint === 'p21.msg.micDenied' ? '마이크 권한이 필요해요. 브라우저 주소창의 마이크 허용을 켜 주세요.'
                    : micHint === 'p21.msg.micNoSpeech' ? '소리가 들리지 않았어요. 마이크 가까이에서 다시 말해 주세요.'
                      : '음성 입력을 시작하지 못했어요. 다시 눌러 주세요.'
              )}
            </p>
          ) : null}
        </div>
      </footer>
    </div>
  );
}
