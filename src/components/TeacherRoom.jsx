import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  MESSENGER_LANGUAGES,
  normalizeLangCode,
  pickTranslation,
  reportSummaryKo,
  formatKstDateTime,
  directThreadId,
  directThreadReplies,
} from '../lib/messengerCore.js';

/** 'English' 처럼 짧은 이름만 (헤더·버튼 문구용) */
function langShort(code) {
  const hit = MESSENGER_LANGUAGES.find((l) => l.code === normalizeLangCode(code));
  return hit ? hit.englishName : 'English';
}
import { sendTeacherReply } from '../lib/messengerService.js';
import { startSpeechSession, micHintKey } from '../lib/speech.js';
import { timeKst, dayKst, msOf, initials } from '../lib/ui.js';

const QUICK_REPLIES = ['잘 받았어요 👍', '고마워요!', '다시 확인해 주세요', '수고했어요!'];

/** 💬 선생님 ↔ 학생 1:1 채팅방 — 학생 외국어 답장은 한국어 자동 번역(크게) + 원문 보기 */
export default function TeacherRoom({ student, messages, replies, user, onBack, onSent, showToast }) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [micListening, setMicListening] = useState(false);
  const [micHint, setMicHint] = useState('');
  const micRef = useRef(null);
  const bottomRef = useRef(null);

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

  useEffect(() => {
    try { bottomRef.current?.scrollIntoView({ block: 'end' }); } catch { /* noop */ }
  }, [sortedAsc.length, (replies || []).length]);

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
    if (!ko || !sendTarget || sending) return;
    setSending(true);
    try {
      const res = await sendTeacherReply({ teacher: user || {}, message: sendTarget, textKo: ko });
      if (!res.ok) throw new Error(res.reason || 'send_failed');
      setText('');
      showToast(`✅ ${student?.name || sendTarget.student_name}님에게 답장을 보냈어요(자동 번역 포함).`);
      if (onSent) await onSent();
    } catch (e) {
      showToast(`답장 실패: ${String(e?.message || e)}`);
    } finally {
      setSending(false);
    }
  }, [text, sendTarget, sending, user, student, showToast, onSent]);

  return (
    <div className="room-wrap" data-testid="room-panel">
      <div className="room-head">
        <button type="button" className="icon-btn" data-testid="room-back" onClick={onBack} aria-label="뒤로">←</button>
        <div className="avatar avatar-student" aria-hidden="true">{initials(student?.name)}</div>
        <div className="room-head-titles">
          <div className="chat-topbar-title">{student?.name || latestMessage?.student_name || '학생'}</div>
          <div className="chat-topbar-sub">{student?.classLabel || '미배정'} · {langShort(lang)}</div>
        </div>
        <button type="button" className="pill-btn" data-testid="room-broadcast-btn" onClick={() => onOpenBroadcast && onOpenBroadcast(student?.uid)}>
          📢 공지
        </button>
      </div>

      <div className="chat-scroll room-scroll" data-testid="room-messages">
        <div className="chat-column">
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
            return (
              <div key={m.id} className="room-msg-group">
                <div className="msg-row msg-left" data-testid={`room-msg-${m.id}`}>
                  <div className="msg-col">
                    <div className="bubble bubble-teacher">
                      <div className="bubble-badges">
                        <span className={`chip ${m.kind === 'report' ? 'chip-indigo' : 'chip-muted'}`}>
                          {m.kind === 'report' ? '📊 학습 리포트(선생님 → 학생)' : '✉️ 선생님 메시지'}
                        </span>
                        {m.pinned ? <span className="chip chip-amber">📌</span> : null}
                        {m.due_label ? <span className="chip chip-rose">⏳ {m.due_label}</span> : null}
                        {m.confirmed ? <span className="chip chip-emerald">✅ 확인됨</span> : <span className="chip chip-amber">⏳ 미확인</span>}
                      </div>
                      <p className="bubble-text bubble-text-md">{m.kind === 'report' ? `💬 ${m.text_ko}` : m.text_ko}</p>
                      <p className="translated-mini">🌍 {pickTranslation(m, 'translated')}</p>
                      {m.kind === 'report' && m.report ? (
                        <p className="report-summary-line">📊 {reportSummaryKo(m.report)}</p>
                      ) : null}
                    </div>
                    <div className="msg-meta">
                      <span className="msg-time">{timeKst(m.created_at)}{m.confirmed_at ? ` · ✅ ${formatKstDateTime(m.confirmed_at).slice(5, 16)}` : ''}</span>
                    </div>

                    {relReplies.map((r) => {
                      const isTeacher = r.from_role === 'teacher';
                      const tr = pickTranslation(r, 'translated') || r.text_original || '';
                      if (isTeacher) {
                        return (
                          <div key={r.id} className="reply-row reply-right" data-testid={`room-reply-${r.id}`}>
                            <span className="msg-time">{timeKst(r.created_at)}</span>
                            <div className="bubble bubble-teacher bubble-reply bubble-teacher-reply">
                              <div className="reply-label">↩️ 선생님 답장</div>
                              <p className="bubble-text bubble-text-sm">{r.text_ko}</p>
                              <p className="translated-mini">🌍 {tr}</p>
                              {r.translation_ok === false ? <p className="warn-note">번역 실패(원문 그대로 저장)</p> : null}
                            </div>
                          </div>
                        );
                      }
                      return (
                        <div key={r.id} className="reply-row reply-left" data-testid={`room-reply-${r.id}`}>
                          <div className="bubble bubble-student-reply">
                            <div className="reply-label">
                              💬 학생 답장 → 한국어 자동 번역
                              {r.translation_ok === false ? <span className="warn-note tiny"> · 번역 실패(원문)</span> : null}
                            </div>
                            <p className="bubble-text bubble-text-ko" data-testid={`room-reply-ko-${r.id}`}>{r.text_ko}</p>
                            <details className="orig-details">
                              <summary>원문 보기 ({langShort(r.original_lang)})</summary>
                              <p className="original-box original-ko" data-testid={`room-reply-orig-${r.id}`}>{r.text_original}</p>
                            </details>
                          </div>
                          <span className="msg-time">{timeKst(r.created_at)}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          })}
          <div ref={bottomRef} />

          {/* 🆕 v1.0.4 — 학생이 먼저 보낸 메시지(direct 스레드) + 선생님 답장 */}
          {directReplies.length ? (
            <div className="room-msg-group direct-thread" data-testid="room-direct-thread">
              <div className="day-sep"><span>💬 학생이 먼저 보낸 메시지</span></div>
              {directReplies.map((r) => {
                const rid = r.id || r._id;
                if (r.from_role === 'teacher') {
                  const tr = pickTranslation(r, 'translated') || r.text_original || '';
                  return (
                    <div key={rid} className="reply-row reply-right" data-testid={`room-direct-reply-${rid}`}>
                      <span className="msg-time">{timeKst(r.created_at || r.created_ts)}</span>
                      <div className="bubble bubble-teacher bubble-reply bubble-teacher-reply">
                        <div className="reply-label">↩️ 선생님 답장</div>
                        <p className="bubble-text bubble-text-sm">{r.text_ko}</p>
                        <p className="translated-mini">🌍 {tr}</p>
                        {r.translation_ok === false ? <p className="warn-note">번역 실패(원문 그대로 저장)</p> : null}
                      </div>
                    </div>
                  );
                }
                return (
                  <div key={rid} className="reply-row reply-left" data-testid={`room-direct-msg-${rid}`}>
                    <div className="bubble bubble-student-reply">
                      <div className="reply-label">
                        💬 학생이 먼저 보낸 메시지 → 한국어 자동 번역
                        {r.translation_ok === false ? <span className="warn-note tiny"> · 번역 실패(원문)</span> : null}
                      </div>
                      <p className="bubble-text bubble-text-ko" data-testid={`room-direct-ko-${rid}`}>{r.text_ko}</p>
                      <details className="orig-details">
                        <summary>원문 보기 ({langShort(r.original_lang)})</summary>
                        <p className="original-box original-ko" data-testid={`room-direct-orig-${rid}`}>{r.text_original}</p>
                      </details>
                    </div>
                    <span className="msg-time">{timeKst(r.created_at || r.created_ts)}</span>
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>
      </div>

      {/* 하단 입력 바 — 빠른 답장 칩 + 입력 + 🎤 + 보내기 */}
      <footer className="composer-bar" data-testid="room-composer">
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
              data-testid="room-reply-input"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); onSend(); } }}
              rows={1}
              maxLength={600}
              disabled={!sendTarget}
              placeholder={sendTarget
                ? `${student?.name || ''}님에게 보낼 답장 (한국어 → ${langShort(lang)} 자동 번역)`
                : '먼저 이 학생에게 공지나 숙제를 보내 주세요'}
              className="composer-input"
            />
            <button
              type="button"
              onClick={toggleMic}
              disabled={!sendTarget}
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
              disabled={sending || !text.trim() || !sendTarget}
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
