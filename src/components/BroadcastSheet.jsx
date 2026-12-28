import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  TEMPLATES,
  MESSENGER_LANGUAGES,
  CLASS_KO,
  parseTeacherInstruction,
  detectDue,
  todayKst,
  addDaysYmd,
  reportSummaryKo,
  getReportMetrics,
  reportImprovement,
  formatDueLabel,
  normalizeLangCode,
  translateFreeText,
} from '../lib/messengerCore.js';
import {
  reportForStudent,
  sendTeacherMessages,
  newBatchId,
} from '../lib/messengerService.js';
import {
  checkNotifyGuard,
  buildDedupKey,
  readHeld,
  writeHeld,
  isQuietHours,
  GUARD_REASON_LABEL,
  MAX_DAILY_PER_STUDENT,
} from '../lib/teacherCore.js';
import { startSpeechSession, micHintKey } from '../lib/speech.js';

const EXAMPLES = [
  '초급반한테 내일까지 숙제 내라고 전해줘',
  '전체한테 내일 수업 10분 늦게 시작한다고 전해줘',
  'Amina한테 오늘 잘했다고 전해줘',
];

function recipientLangOf(student, langByUid) {
  return normalizeLangCode(langByUid[student.uid]) || student.language || 'en';
}

function resolveRecipients(draft, roster, messages) {
  if (!draft) return [];
  const selected = new Set(draft.selectedUids || []);
  if (draft.targetMode === 'all') return roster.filter((s) => s.active !== false);
  if (draft.targetMode === 'class') return roster.filter((s) => s.classId === draft.classId);
  if (draft.targetMode === 'unread') {
    const unconfirmed = new Set((messages || []).filter((m) => m.confirmed !== true).map((m) => m.student_uid));
    return roster.filter((s) => s.active !== false && unconfirmed.has(s.uid));
  }
  return roster.filter((s) => selected.has(s.uid));
}

/**
 * 📢 공지·숙제 보내기 시트 — 한 줄 지시/템플릿 → 미리보기 확인 카드 → [보내기].
 *    [보내기]를 누르기 전에는 절대 전송되지 않는다(자동 발송 없음).
 */
export default function BroadcastSheet({ open, initialDraft, onClose, roster, feed, sources, loadedAt, user, onSent, onHeldChange, showToast, t }) {
  const [instruction, setInstruction] = useState('');
  const [parseNote, setParseNote] = useState('');
  const [draft, setDraft] = useState(null);
  const [trBusy, setTrBusy] = useState(false);
  const [trTick, setTrTick] = useState(0);
  const [sending, setSending] = useState(false);
  const [guardNow, setGuardNow] = useState(() => Date.now());
  const [heldTick, setHeldTick] = useState(0);
  const [micListening, setMicListening] = useState(false);
  const [micHint, setMicHint] = useState('');
  const micRef = useRef(null);
  const trCacheRef = useRef(new Map());
  const sheetRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    setInstruction('');
    setParseNote('');
    setMicHint('');
    setDraft(initialDraft || null);
    setGuardNow(Date.now());
    if (initialDraft?.note) setParseNote(initialDraft.note);
    try { sheetRef.current?.scrollTo?.({ top: 0 }); } catch { /* noop */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => () => {
    try { micRef.current?.abort?.(); } catch { /* noop */ }
  }, []);

  const nowReports = useMemo(() => {
    const m = new Map();
    for (const s of roster || []) m.set(s.uid, reportForStudent(s.uid, sources || {}, loadedAt || Date.now()));
    return m;
  }, [roster, sources, loadedAt]);

  const applyParsed = useCallback((parsed) => {
    const active = (roster || []).filter((s) => s.active !== false);
    let uids = [];
    let targetMode = 'students';
    if (parsed.targetType === 'all') { targetMode = 'all'; uids = active.map((s) => s.uid); }
    else if (parsed.targetType === 'class') { targetMode = 'class'; uids = roster.filter((s) => s.classId === parsed.classId).map((s) => s.uid); }
    else if (parsed.targetType === 'students') { targetMode = 'students'; uids = parsed.studentUids; }
    else if (parsed.targetType === 'unread') {
      targetMode = 'unread';
      const unconfirmed = new Set((feed.messages || []).filter((m) => m.confirmed !== true).map((m) => m.student_uid));
      uids = active.filter((s) => unconfirmed.has(s.uid)).map((s) => s.uid);
    }
    setDraft({
      source: 'instruction',
      kind: parsed.mode,
      bodyKo: parsed.message || '',
      targetMode,
      classId: parsed.classId || '',
      selectedUids: uids,
      langByUid: {},
      editedByUid: {},
      dueDate: parsed.dueDate || '',
      dueLabel: parsed.dueLabel || '',
      pinned: !!parsed.pinned,
      batchId: newBatchId(),
    });
    const label = parsed.targetType === 'all' ? '전체'
      : parsed.targetType === 'class' ? `${CLASS_KO[parsed.classId] || ''}`
        : parsed.targetType === 'students' ? parsed.matchedStudents.map((s) => s.name).join(', ')
          : parsed.targetType === 'unread' ? '안 읽은 학생' : '대상 미지정';
    setParseNote(`해석: ${parsed.mode === 'report' ? '📊 학습이력 발송' : '✉️ 일반 메시지'} · 대상 ${label} · ${uids.length}명${parsed.dueLabel ? ` · 기한 ${parsed.dueLabel}` : ''}${parsed.pinned ? ' · 📌 고정' : ''}`);
  }, [roster, feed.messages]);

  const onParseInstruction = useCallback(() => {
    const raw = instruction.trim();
    if (!raw) { setParseNote('한 줄 지시를 입력하거나 🎤 마이크로 말해 주세요.'); return; }
    const parsed = parseTeacherInstruction(raw, roster, { today: todayKst() });
    applyParsed(parsed);
  }, [instruction, roster, applyParsed]);

  const applyTemplate = useCallback((tpl) => {
    const today = todayKst();
    let dueDate = '';
    let dueLabel = '';
    if (tpl.dueDays === 1) { dueDate = addDaysYmd(today, 1); dueLabel = '내일까지'; }
    const detected = detectDue(tpl.body, today);
    if (!dueDate && detected.date) { dueDate = detected.date; dueLabel = detected.label; }
    const active = (roster || []).filter((s) => s.active !== false);
    setDraft({
      source: 'template',
      templateId: tpl.id,
      kind: tpl.kind,
      bodyKo: tpl.body,
      targetMode: 'all',
      classId: '',
      selectedUids: active.map((s) => s.uid),
      langByUid: {},
      editedByUid: {},
      dueDate,
      dueLabel,
      pinned: !!tpl.pinned,
      batchId: newBatchId(),
    });
    setParseNote(`템플릿 [${tpl.emoji} ${tpl.label}] 확인 카드를 열었어요. 대상·번역을 확인하고 [보내기]를 눌러야 전송돼요.`);
  }, [roster]);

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
      onText: (text) => {
        setMicHint('');
        setInstruction((prev) => (prev && prev.trim() ? `${prev.trim()} ${text}` : text));
      },
      onError: (kind) => setMicHint(micHintKey(kind)),
      onEnd: () => { micRef.current = null; setMicListening(false); },
    });
    if (!session.supported) { setMicListening(false); return; }
    micRef.current = session;
    setMicListening(true);
    setMicHint(micHintKey('listening'));
  }, [micListening]);

  const draftLangByUid = draft?.langByUid || {};
  const recipients = useMemo(() => resolveRecipients(draft, roster, feed.messages), [draft, roster, feed.messages]);
  const recipientSig = useMemo(
    () => recipients.map((s) => `${s.uid}:${recipientLangOf(s, draftLangByUid)}`).join('|'),
    [recipients, draftLangByUid]
  );

  // 번역 미리보기 — 본문·대상·언어가 바뀔 때만 무료 /api/tutor(tier:free) 호출(캐시)
  useEffect(() => {
    if (!open || !draft) return undefined;
    const text = String(draft.bodyKo || '').trim();
    if (!text) return undefined;
    const langs = [...new Set(recipients.map((s) => recipientLangOf(s, draftLangByUid)))];
    const missing = langs.filter((lang) => !trCacheRef.current.has(`${lang}|${text}`));
    if (!missing.length) return undefined;
    let alive = true;
    setTrBusy(true);
    (async () => {
      for (const lang of missing) {
        const key = `${lang}|${text}`;
        if (trCacheRef.current.has(key)) continue;
        // eslint-disable-next-line no-await-in-loop
        const res = await translateFreeText(text, lang);
        trCacheRef.current.set(key, res);
        if (!alive) return;
        setTrTick((n) => n + 1);
      }
      if (alive) setTrBusy(false);
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, draft?.bodyKo, recipientSig]);

  const translationFor = useCallback((student) => {
    if (!draft) return { text: '', ok: false, provider: '' };
    const lang = recipientLangOf(student, draftLangByUid);
    const text = String(draft.bodyKo || '').trim();
    const edited = draft.editedByUid?.[student.uid];
    if (edited != null) return { text: edited, ok: true, provider: 'edited' };
    const hit = trCacheRef.current.get(`${lang}|${text}`);
    if (!hit) return { text: '', ok: false, provider: 'loading' };
    return hit;
  }, [draft, draftLangByUid]);

  // 🛡 알림 가드(기획서 3.3) — 1일 최대 2건 · 22:00~08:30 KST 야간 방해금지 · dedup_key 중복 방지
  const heldList = useMemo(() => { void heldTick; return readHeld(typeof window !== 'undefined' ? window.localStorage : null); }, [heldTick, open]);
  const draftTrigger = draft?.trigger || '';
  const guard = useMemo(
    () => checkNotifyGuard({ recipients, messages: feed.messages || [], held: heldList, trigger: draftTrigger, now: guardNow }),
    [recipients, feed.messages, heldList, draftTrigger, guardNow],
  );

  const onSendDraft = useCallback(async (force = false) => {
    if (!draft || sending) return;
    const textKo = String(draft.bodyKo || '').trim();
    if (!textKo) { showToast('보낼 내용이 비어 있어요.'); return; }
    if (!recipients.length) { showToast('받을 학생을 선택해 주세요.'); return; }
    const now = Date.now();
    const g = checkNotifyGuard({ recipients, messages: feed.messages || [], held: readHeld(typeof window !== 'undefined' ? window.localStorage : null), trigger: draftTrigger, now });
    if (g.quiet && !force) {
      showToast('🌙 야간 방해금지 시간(22:00~08:30 KST)이에요 — 보류하거나 [그래도 지금 보내기]를 눌러 주세요.');
      return;
    }
    if (!g.allowed.length) {
      showToast(`⛔ 보낼 수 없어요 — ${g.blocked.map((b) => `${b.name}: ${b.reasons.map((r) => GUARD_REASON_LABEL[r] || r).join(', ')}`).join(' / ')}`);
      return;
    }
    setSending(true);
    try {
      const items = g.allowed.map((s) => {
        const lang = recipientLangOf(s, draftLangByUid);
        const tr = translationFor(s);
        return {
          student: s,
          kind: draft.kind,
          textKo,
          lang,
          translated: tr.text || textKo,
          translationOk: !!tr.ok,
          report: draft.kind === 'report' ? reportForStudent(s.uid, sources, now) : null,
          pinned: !!draft.pinned,
          dueDate: draft.dueDate || '',
          dueLabel: draft.dueLabel || (draft.dueDate ? formatDueLabel(draft.dueDate) : ''),
          trigger: draftTrigger,
          dedupKey: (g.perUid[s.uid] && g.perUid[s.uid].dedupKey) || buildDedupKey({ trigger: draftTrigger, uid: s.uid, now }) || `${draft.batchId}:${s.uid}`,
        };
      });
      const res = await sendTeacherMessages({ teacher: user || {}, batchId: draft.batchId, items });
      const skipped = g.blocked.length ? ` · 건너뜀 ${g.blocked.length}명(1일 2건 상한/중복)` : '';
      showToast(`✅ ${res.created.length}명에게 보냈어요${res.failed.length ? ` (실패 ${res.failed.length})` : ''}${skipped}`);
      setDraft(null);
      setInstruction('');
      setParseNote('');
      if (onHeldChange) onHeldChange();
      if (onSent) onSent(res);
    } catch (e) {
      showToast(`보내기 실패: ${String(e?.message || e)}`);
    } finally {
      setSending(false);
    }
  }, [draft, sending, recipients, draftLangByUid, translationFor, sources, user, onSent, onHeldChange, showToast, feed.messages, draftTrigger]);

  // 🌙 22:00~08:30 KST 야간 방해금지 — 보내지 않고 이 기기에 보류해 두고 09:00 이후에 보낸다.
  const onHoldDraft = useCallback(() => {
    if (!draft || sending) return;
    const textKo = String(draft.bodyKo || '').trim();
    if (!textKo) { showToast('보낼 내용이 비어 있어요.'); return; }
    const now = Date.now();
    const g = checkNotifyGuard({ recipients, messages: feed.messages || [], held: readHeld(typeof window !== 'undefined' ? window.localStorage : null), trigger: draftTrigger, now });
    const recips = (g.allowed.length ? g.allowed : recipients).map((s) => {
      const lang = recipientLangOf(s, draftLangByUid);
      const tr = translationFor(s);
      return {
        uid: s.uid, name: s.name, classLabel: s.classLabel || '', lang,
        translated: tr.text || textKo, translationOk: !!tr.ok,
        dedupKey: (g.perUid[s.uid] && g.perUid[s.uid].dedupKey) || buildDedupKey({ trigger: draftTrigger, uid: s.uid, now }) || '',
      };
    });
    const heldNow = readHeld(typeof window !== 'undefined' ? window.localStorage : null);
    const item = {
      id: `held_${now}_${Math.random().toString(36).slice(2, 7)}`,
      batchId: draft.batchId || newBatchId(),
      trigger: draftTrigger,
      kind: draft.kind || 'text',
      bodyKo: textKo,
      dueDate: draft.dueDate || '',
      dueLabel: draft.dueLabel || '',
      pinned: !!draft.pinned,
      recipients: recips,
      createdAt: now,
      releaseAt: (() => { const c = new Date(now + 9 * 3600000); const mins = c.getUTCHours() * 60 + c.getUTCMinutes(); return (mins < 510 ? now - mins * 60000 : now - mins * 60000 + 86400000) + 540 * 60000; })(),
    };
    writeHeld(typeof window !== 'undefined' ? window.localStorage : null, [...heldNow, item]);
    setHeldTick((n) => n + 1);
    if (onHeldChange) onHeldChange();
    showToast(`🌙 야간 방해금지 — 보내지 않고 보류했어요 (${recips.length}명 · 08:30 이후 발송 가능)`);
    setDraft(null);
    setInstruction('');
    setParseNote('');
    onClose?.();
  }, [draft, sending, recipients, draftLangByUid, translationFor, showToast, feed.messages, draftTrigger, onHeldChange, onClose]);

  if (!open) return null;

  return (
    <div className="sheet-backdrop" role="dialog" aria-modal="true" aria-label="공지·숙제 보내기" data-testid="broadcast-sheet" onClick={onClose}>
      <div className="sheet-card" ref={sheetRef} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h2 className="sheet-title">📢 공지·숙제 보내기</h2>
          <button type="button" className="sheet-close" onClick={onClose} data-testid="broadcast-close-btn" aria-label="닫기">✕</button>
        </div>

        <div className="sheet-body">
          {/* ① 한 줄 자연어 지시 + 🎤 */}
          <div className="sheet-block" data-testid="messenger-composer">
            <label htmlFor="messenger-instruction" className="field-label">✍️ 한 줄로 쓰거나 🎤로 말해요</label>
            <div className="composer-like">
              <textarea
                id="messenger-instruction"
                data-testid="messenger-instruction-input"
                value={instruction}
                onChange={(e) => setInstruction(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) onParseInstruction(); }}
                rows={2}
                maxLength={300}
                placeholder="예) 초급반한테 내일까지 숙제 내라고 전해줘 · 전체한테 학습이력 보내줘 · Amina한테 오늘 잘했다고 전해줘"
                className="text-input"
              />
              <button
                type="button"
                onClick={toggleMic}
                data-testid="messenger-mic"
                aria-label="음성 입력"
                title="🎤 음성 입력 (한국어)"
                className={`mic-btn ${micListening ? 'mic-listening' : ''}`}
              >
                🎤
              </button>
            </div>
            {micHint ? (
              <p data-testid="messenger-mic-hint" role="status" className={`mic-hint ${micListening ? 'is-listening' : ''}`}>
                {micListening ? '🎤 듣고 있어요… 말이 끝나면 입력창에 채워져요(자동 발송 안 됨). 다시 누르면 멈춰요.' : (
                  micHint === 'p21.msg.micNotSupported' ? '이 브라우저는 음성 입력을 지원하지 않아요. 키보드 마이크나 타자로 입력해 주세요.'
                    : micHint === 'p21.msg.micDenied' ? '마이크 권한이 필요해요. 브라우저 주소창의 마이크 허용을 켜 주세요.'
                      : micHint === 'p21.msg.micNoSpeech' ? '소리가 들리지 않았어요. 마이크 가까이에서 다시 말해 주세요.'
                        : '음성 입력을 시작하지 못했어요. 다시 눌러 주세요.'
                )}
              </p>
            ) : null}
            <div className="chip-row">
              <button type="button" onClick={onParseInstruction} data-testid="messenger-parse-btn" className="btn btn-primary">
                ✨ 지시 해석 → 미리보기
              </button>
              {EXAMPLES.map((ex, i) => (
                <button key={ex} type="button" data-testid={`messenger-example-${i}`} onClick={() => setInstruction(ex)} className="example-chip">
                  {ex}
                </button>
              ))}
            </div>
            {parseNote ? <p data-testid="messenger-parse-note" className="parse-note">{parseNote}</p> : null}
          </div>

          {/* ② 원터치 빠른 템플릿 7종 */}
          <div className="sheet-block" data-testid="messenger-templates">
            <div className="field-label">⚡ 빠른 템플릿 7종 <span className="field-hint">(누르면 확인 카드가 열려요 — 자동 발송 아님)</span></div>
            <div className="chip-row">
              {TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => applyTemplate(tpl)}
                  data-testid={`template-${tpl.id}`}
                  className={`template-chip ${tpl.kind === 'report' ? 'template-chip-report' : ''}`}
                >
                  {tpl.emoji} {tpl.label}
                </button>
              ))}
            </div>
          </div>

          {/* ③ 확인 카드 (미리보기) */}
          {draft ? (
            <div className="draft-card" data-testid="messenger-draft-card">
              <div className="draft-head">
                <span className={`chip ${draft.kind === 'report' ? 'chip-indigo' : 'chip-muted'}`} data-testid="draft-mode-badge">
                  {draft.kind === 'report' ? '📊 학습이력 발송 모드' : '✉️ 일반 메시지'}{draft.source === 'remind' ? ' · 다시 알림' : ''}
                </span>
                <span className="draft-head-text">확인 카드 — 대상·번역을 확인하고 [보내기]를 누르면 전송돼요</span>
                <button type="button" onClick={() => setDraft(null)} className="link-btn small" data-testid="draft-cancel-btn">✕ 취소</button>
              </div>

              {/* 🛡 알림 가드 안내 (기획서 3.3) — 야간 방해금지 · 1일 2건 상한 · dedup_key 중복 방지 */}
              {guard.quiet ? (
                <div className="guard-note guard-quiet" data-testid="guard-quiet-note">
                  🌙 지금은 <b>야간 방해금지 시간(22:00~08:30 KST)</b>이에요. 학생에게 부담이 되지 않도록 <b>보류</b>를 권해요 — 보류한 알림은 08:30 이후에 발송할 수 있어요.
                </div>
              ) : null}
              {guard.blocked.length > 0 ? (
                <div className="guard-note guard-blocked" data-testid="guard-blocked-note">
                  ⛔ {guard.blocked.map((b) => `${b.name}(${b.reasons.map((r) => GUARD_REASON_LABEL[r] || r).join(' · ')})`).join(' / ')} — 이 학생은 이번 발송에서 빠져요. (1일 최대 {MAX_DAILY_PER_STUDENT}건 · 같은 알림 하루 1번)
                </div>
              ) : null}

              {/* 대상 */}
              <div className="draft-block">
                <div className="field-label">
                  👥 받을 학생 <span className="recipient-count" data-testid="draft-recipient-count">대상 {recipients.length}명</span>
                </div>
                <div className="chip-row">
                  {[
                    { key: 'all', label: '전체' },
                    { key: 'class', label: '반별' },
                    { key: 'students', label: '특정 학생' },
                    { key: 'unread', label: '안 읽은 학생' },
                  ].map((m) => (
                    <button
                      key={m.key}
                      type="button"
                      data-testid={`draft-target-${m.key}`}
                      onClick={() => setDraft((prev) => ({ ...prev, targetMode: m.key }))}
                      className={`seg-btn ${draft.targetMode === m.key ? 'seg-btn-on' : ''}`}
                    >
                      {m.label}
                    </button>
                  ))}
                  {draft.targetMode === 'class' ? (
                    <select
                      data-testid="draft-class-select"
                      value={draft.classId}
                      onChange={(e) => setDraft((prev) => ({ ...prev, classId: e.target.value }))}
                      className="lang-select"
                    >
                      <option value="">반 선택</option>
                      {Object.keys(CLASS_KO).map((cid) => <option key={cid} value={cid}>{CLASS_KO[cid]}</option>)}
                    </select>
                  ) : null}
                </div>
                {draft.targetMode === 'students' ? (
                  <div className="student-picker">
                    {(roster || []).map((s) => {
                      const on = (draft.selectedUids || []).includes(s.uid);
                      return (
                        <label key={s.uid} className="student-pick-row">
                          <input
                            type="checkbox"
                            data-testid={`draft-student-check-${s.uid}`}
                            checked={on}
                            onChange={(e) => setDraft((prev) => {
                              const set = new Set(prev.selectedUids || []);
                              if (e.target.checked) set.add(s.uid); else set.delete(s.uid);
                              return { ...prev, selectedUids: [...set] };
                            })}
                          />
                          <span className="student-pick-name">{s.name}</span>
                          <span className="chip chip-muted tiny">{s.classLabel}</span>
                          <span className="student-pick-lang">{(MESSENGER_LANGUAGES.find((l) => l.code === s.language) || {}).englishName || s.language}</span>
                          {s.appStatus === 'rejected' ? <span className="warn-note tiny">반려</span> : null}
                        </label>
                      );
                    })}
                  </div>
                ) : null}
              </div>

              {/* 본문 · 기한 · 고정 */}
              <div className="draft-block">
                <label htmlFor="draft-text-ko" className="field-label">{draft.kind === 'report' ? '선생님 코멘트 (한국어)' : '보낼 메시지 (한국어 원문)'}</label>
                <textarea
                  id="draft-text-ko"
                  data-testid="draft-text-ko"
                  value={draft.bodyKo}
                  onChange={(e) => setDraft((prev) => ({ ...prev, bodyKo: e.target.value, editedByUid: {} }))}
                  rows={3}
                  maxLength={600}
                  className="text-input"
                />
                <div className="draft-row">
                  <div>
                    <label htmlFor="draft-due-date" className="field-label small">마감/기한 배지 (선택)</label>
                    <input
                      id="draft-due-date"
                      type="date"
                      data-testid="draft-due-date"
                      value={draft.dueDate || ''}
                      onChange={(e) => {
                        const d = e.target.value;
                        setDraft((prev) => ({ ...prev, dueDate: d, dueLabel: d ? formatDueLabel(d) : '' }));
                      }}
                      className="text-input"
                    />
                    {draft.dueLabel ? <div className="due-note" data-testid="draft-due-label">⏳ {draft.dueLabel}</div> : null}
                  </div>
                  <button
                    type="button"
                    data-testid="draft-pin-toggle"
                    onClick={() => setDraft((prev) => ({ ...prev, pinned: !prev.pinned }))}
                    className={`seg-btn ${draft.pinned ? 'seg-btn-amber' : ''}`}
                  >
                    📌 공지 상단 고정 {draft.pinned ? 'ON' : 'OFF'}
                  </button>
                </div>
              </div>

              {/* 학생별 번역·리포트 미리보기 */}
              <div className="draft-block">
                <div className="draft-preview-head">
                  <span>{draft.kind === 'report' ? '📊 학생별 학습 리포트 + 번역 코멘트 미리보기 (각자 자기 기록만 전송)' : '🌍 학생별 번역 미리보기 (수정 가능)'}</span>
                  <span className="field-hint">{trBusy ? '무료 번역 중…' : '무료 번역 · /api/tutor tier:free'}</span>
                </div>
                <div className="draft-recipients" data-testid="draft-recipients">
                  {recipients.length === 0 ? (
                    <div className="empty-note">받을 학생이 없어요. 대상을 선택해 주세요.</div>
                  ) : null}
                  {recipients.map((s) => {
                    const lang = recipientLangOf(s, draftLangByUid);
                    const tr = translationFor(s);
                    const edited = draft.editedByUid?.[s.uid];
                    const report = draft.kind === 'report' ? nowReports.get(s.uid) : null;
                    const metrics = report ? getReportMetrics(report) : [];
                    const imp = report ? reportImprovement(report) : { dir: 'none' };
                    return (
                      <div key={s.uid} data-testid={`draft-student-${s.uid}`} className="draft-student">
                        <div className="draft-student-head">
                          <span className="student-pick-name">{s.name}</span>
                          <span className="chip chip-muted tiny">{s.classLabel}</span>
                          <select
                            data-testid={`draft-student-lang-${s.uid}`}
                            aria-label={`${s.name} 번역 언어`}
                            value={lang}
                            onChange={(e) => setDraft((prev) => ({ ...prev, langByUid: { ...(prev.langByUid || {}), [s.uid]: e.target.value } }))}
                            className="lang-select tiny"
                          >
                            {MESSENGER_LANGUAGES.map((l) => (
                              <option key={l.code} value={l.code}>{l.label} ({l.englishName})</option>
                            ))}
                          </select>
                          {tr.provider === 'preset' ? <span className="ok-note">오프라인 번역</span> : null}
                          {tr.ok && tr.provider !== 'edited' && tr.provider !== 'preset' ? <span className="field-hint">{tr.provider}</span> : null}
                        </div>
                        {draft.kind === 'report' && report ? (
                          <div className="draft-report">
                            <div className="draft-report-head">
                              <span className="report-mini-title">📊 내 학습 리포트</span>
                              {imp.dir === 'up' ? <span className="chip chip-emerald tiny">↑ 향상 {imp.delta != null ? `${imp.delta > 0 ? '+' : ''}${imp.delta}%p` : ''}</span> : null}
                              {imp.dir === 'down' ? <span className="chip chip-rose tiny">↓ 보완 필요 {imp.delta != null ? `${imp.delta}%p` : ''}</span> : null}
                              {report.hasAny ? null : <span className="chip chip-amber tiny">기록 없음</span>}
                            </div>
                            <div className="draft-metrics" data-testid={`draft-report-metrics-${s.uid}`}>
                              {metrics.length ? metrics.map((r) => (
                                <span key={r.key} className="metric-pill">
                                  {r.key === 'sessions' ? '세션' : r.key === 'questions' ? '문제' : r.key === 'accuracy' ? '정답률' : r.key === 'recent7' ? '최근7일' : r.key === 'studyDays' ? '학습일' : r.key === 'streak' ? '연속' : r.key === 'stamps' ? '스탬프' : r.key === 'speaking' ? '입트임' : r.key === 'speakingTrend' ? '입트임 추이' : r.key === 'listenRepeat' ? '듣기' : r.key === 'topGame' ? '많이 한 게임' : '마지막 학습'} {r.value}{r.sub ? ` ${r.sub}` : ''}
                                </span>
                              )) : <span className="warn-note tiny">기록 없음 — 수치 없이 코멘트만 전송돼요</span>}
                            </div>
                            <div className="draft-summary">{reportSummaryKo(report)}</div>
                          </div>
                        ) : null}
                        <textarea
                          data-testid={`draft-student-translation-${s.uid}`}
                          aria-label={`${s.name} 번역문`}
                          value={edited != null ? edited : (tr.text || '')}
                          onChange={(e) => setDraft((prev) => ({ ...prev, editedByUid: { ...(prev.editedByUid || {}), [s.uid]: e.target.value } }))}
                          rows={2}
                          placeholder={tr.ok ? '' : (tr.provider === 'loading' ? '번역 중…' : '번역을 불러오지 못했어요 — 원문 그대로 전송됩니다')}
                          className="text-input small"
                        />
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="draft-foot">
                <button type="button" className="btn btn-ghost" onClick={() => setDraft(null)} data-testid="draft-cancel-btn2">취소</button>
                {guard.quiet ? (
                  <>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => onSendDraft(true)}
                      disabled={sending || trBusy || guard.allowed.length === 0 || !String(draft.bodyKo || '').trim()}
                      data-testid="draft-send-now-btn"
                    >
                      그래도 지금 보내기
                    </button>
                    <button
                      type="button"
                      onClick={onHoldDraft}
                      disabled={sending || !String(draft.bodyKo || '').trim() || recipients.length === 0}
                      data-testid="draft-hold-btn"
                      className="btn btn-primary btn-big"
                    >
                      🌙 보류해 두기 (08:30 이후 발송)
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => onSendDraft(false)}
                    disabled={sending || trBusy || guard.allowed.length === 0 || !String(draft.bodyKo || '').trim()}
                    data-testid="draft-send-btn"
                    className="btn btn-primary btn-big"
                  >
                    {sending ? '보내는 중…' : `➤ 보내기 (${guard.allowed.length}명${guard.blocked.length ? ` · 제외 ${guard.blocked.length}` : ''})`}
                  </button>
                )}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export { resolveRecipients, recipientLangOf };
