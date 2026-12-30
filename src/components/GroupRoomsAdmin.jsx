import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  GROUP_ROOMS,
  GROUP_REPORT_REASON_KEYS,
  DEFAULT_GROUP_ROOM,
  normalizeGroupText,
  sortGroupMessages,
  countReportsByMessage,
} from '../lib/groupRoomsCore.js';
import {
  loadGroupAdminBundle,
  sendGroupMessage,
  setGroupMessagePinned,
  softDeleteGroupMessage,
  restoreGroupMessage,
  hardDeleteGroupMessage,
} from '../lib/groupService.js';
import { formatKstDateTime } from '../lib/messengerCore.js';
import { timeKst } from '../lib/ui.js';

/**
 * 🏘️ 선생님(관리자) — 단체방 3개 관리 탭 (v1.0.5 · ₩0)
 *   · 세 방(🌍 전체 라운지 · 🇳🇬 글로벌반 · 🇲🇲 미얀마반) 메시지 보기
 *   · 📌 공지 상단 고정(토글) · 🙈 숨김(소프트 삭제 → ♻️ 복원) · ❌ 완전 삭제(확인 후 하드 삭제)
 *   · 📢 선생님이 방 전체에 공지·응원 보내기(한국어 → 학생 화면에서 각자 언어로 자동 번역)
 *   · 🚨 학생 신고 접수 목록(talk_group_reports) 표시
 */
export default function GroupRoomsAdmin({ user, t, showToast }) {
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

  const toast = useCallback((msg) => { if (typeof showToast === 'function') showToast(msg); }, [showToast]);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const b = await loadGroupAdminBundle();
      setRooms(b.rooms || {});
      setReports(b.reports || []);
      setError('');
      setLoadedAt(Date.now());
    } catch (e) {
      setError(String(e?.code || e?.message || 'load_failed'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(false); }, [load]);

  const reportMap = useMemo(() => countReportsByMessage(reports), [reports]);
  const all = useMemo(() => sortGroupMessages(rooms[roomId] || []), [rooms, roomId]);
  const roomReports = useMemo(
    () => reports.filter((r) => String(r.room_id || '') === roomId).sort((a, b) => (Number(b.created_ts) || 0) - (Number(a.created_ts) || 0)),
    [reports, roomId],
  );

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
      toast('📢 단체방에 보냈어요. 학생 화면에서 각자 언어로 번역돼 보여요.');
      await load(true);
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
      toast('❌ 완전히 삭제했어요(되돌리기 없음).');
      await load(true);
    } catch (e) {
      toast(`완전 삭제 실패: ${String(e?.code || e?.message || e)}`);
    } finally {
      setBusyId('');
    }
  }, [busyId, load, toast]);

  return (
    <section className="group-admin" data-testid="group-admin">
      <div className="group-room-tabs" role="tablist" aria-label="단체방" data-testid="group-admin-room-tabs">
        {GROUP_ROOMS.map((r) => {
          const list = rooms[r.id] || [];
          const live = list.filter((m) => !m.deleted).length;
          const rc = list.reduce((sum, m) => sum + (reportMap.get(String(m.id || m._id || '')) || 0), 0);
          return (
            <button
              key={r.id}
              type="button"
              role="tab"
              aria-selected={roomId === r.id}
              data-testid={`group-admin-room-tab-${r.id}`}
              className={`group-room-tab ${roomId === r.id ? 'is-on' : ''}`}
              onClick={() => { setRoomId(r.id); setConfirmHardId(''); }}
            >
              <span className="group-room-flag" aria-hidden="true">{r.flag}</span>
              <span className="group-room-name">{t(r.nameKey)}</span>
              <span className="group-room-count">{live}개{rc ? ` · 🚨 ${rc}` : ''}</span>
            </button>
          );
        })}
      </div>

      <div className="group-admin-composer">
        <label className="field-label" htmlFor="group-admin-input">📢 {t(roomOfNameKey(roomId))} 전체에 공지·응원 보내기</label>
        <textarea
          id="group-admin-input"
          className="text-input group-admin-textarea"
          data-testid="group-admin-input"
          value={text}
          onChange={(e) => { setText(e.target.value); setSendErr(''); }}
          rows={2}
          maxLength={500}
          placeholder="예) 내일 20시 수업 꼭 참석해 주세요! 모두 화이팅 💪 (학생 화면에서 각자 언어로 번역돼요)"
        />
        <div className="group-admin-composer-row">
          <label className="group-admin-pin-toggle">
            <input type="checkbox" data-testid="group-admin-pin-new" checked={pinNew} onChange={(e) => setPinNew(e.target.checked)} />
            {' '}📌 공지로 상단 고정
          </label>
          <button type="button" className="btn btn-primary" data-testid="group-admin-send" onClick={onSend} disabled={sending || !text.trim()}>
            {sending ? '보내는 중…' : '➤ 단체방에 보내기'}
          </button>
        </div>
        {sendErr ? <p className="form-error tiny" data-testid="group-admin-send-error">보내지 못했어요: {sendErr}</p> : null}
      </div>

      <div className="group-admin-toolbar">
        <span className="field-hint" data-testid="group-admin-count">
          메시지 {all.length}개(숨김 {all.filter((m) => m.deleted).length}) · 🚨 신고 {roomReports.length}건 · {loadedAt ? formatKstDateTime(loadedAt) : ''}
        </span>
        <button type="button" className="mini-btn" data-testid="group-admin-refresh" onClick={() => load(false)} disabled={loading}>↻ 새로고침</button>
      </div>

      {error ? <div className="error-card" data-testid="group-admin-error">불러오기 오류: {error}</div> : null}
      {loading && all.length === 0 ? <div className="state-card">불러오는 중…</div> : null}
      {!loading && !error && all.length === 0 ? <div className="state-card" data-testid="group-admin-empty">이 방에는 아직 메시지가 없어요.</div> : null}

      <div className="group-admin-list">
        {all.map((m) => {
          const id = String(m.id || m._id || '');
          const rep = reportMap.get(id) || 0;
          const isT = String(m.from_role || '') === 'teacher';
          const langTag = String(m.original_lang || m.student_lang || '').toUpperCase();
          return (
            <article
              key={id}
              className={`group-admin-msg ${m.deleted ? 'is-deleted' : ''} ${m.pinned ? 'is-pinned' : ''}`}
              data-testid={`group-admin-msg-${id}`}
              data-deleted={m.deleted ? 'true' : 'false'}
              data-pinned={m.pinned ? 'true' : 'false'}
            >
              <div className="group-admin-msg-head">
                <b className="group-msg-name">{isT ? `👩‍🏫 ${m.student_name || '선생님'}` : (m.student_name || '학생')}</b>
                {langTag ? <span className="chip chip-muted tiny">{langTag}</span> : null}
                <span className="msg-time">{timeKst(m.created_at || m.created_ts)}</span>
                {m.pinned ? <span className="chip chip-amber tiny">📌 공지</span> : null}
                {m.deleted ? <span className="chip chip-rose tiny">🗑 숨김</span> : null}
                {rep ? <span className="chip chip-rose tiny" data-testid={`group-admin-reports-${id}`}>🚨 신고 {rep}</span> : null}
              </div>
              <p className="group-admin-orig" data-testid={`group-admin-orig-${id}`}>{m.text_original}</p>
              {m.text_ko && m.text_ko !== m.text_original ? (
                <p className="group-admin-ko" data-testid={`group-admin-ko-${id}`}>🇰🇷 {m.text_ko}</p>
              ) : null}
              {!isT && m.translation_ok === false ? <p className="warn-note">⚠️ 한국어 자동 번역 실패 — 원문만 저장됨</p> : null}
              <div className="group-admin-actions">
                <button type="button" className={`seg-btn ${m.pinned ? 'seg-btn-amber' : ''}`} data-testid={`group-admin-pin-${id}`} onClick={() => onPin(m)} disabled={busyId === id}>
                  📌 {m.pinned ? '고정 해제' : '공지 상단 고정'}
                </button>
                {m.deleted ? (
                  <button type="button" className="seg-btn seg-btn-indigo" data-testid={`group-admin-restore-${id}`} onClick={() => onRestore(m)} disabled={busyId === id}>
                    ♻️ 복원
                  </button>
                ) : (
                  <button type="button" className="seg-btn seg-btn-amber" data-testid={`group-admin-softdelete-${id}`} onClick={() => onSoftDelete(m)} disabled={busyId === id}>
                    🙈 숨김(소프트)
                  </button>
                )}
                {confirmHardId === id ? (
                  <span className="inline-row">
                    <button type="button" className="seg-btn seg-btn-danger" data-testid={`group-admin-harddelete-confirm-${id}`} onClick={() => onHardDelete(m)} disabled={busyId === id}>
                      완전 삭제 확인
                    </button>
                    <button type="button" className="seg-btn" onClick={() => setConfirmHardId('')} disabled={busyId === id}>취소</button>
                  </span>
                ) : (
                  <button type="button" className="seg-btn seg-btn-danger-ghost" data-testid={`group-admin-harddelete-${id}`} onClick={() => setConfirmHardId(id)} disabled={busyId === id}>
                    ❌ 완전 삭제
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>

      {roomReports.length ? (
        <div className="group-admin-reports" data-testid="group-admin-report-list">
          <div className="field-label">🚨 이 방 신고 접수 {roomReports.length}건</div>
          {roomReports.map((r) => (
            <div key={r.id || r._id} className="group-admin-report-row" data-testid={`group-admin-report-${r.id || r._id}`}>
              <b>{r.reporter_name || '학생'}</b> · {t(GROUP_REPORT_REASON_KEYS[r.reason] || 'app.groupReportOther')} · {formatKstDateTime(r.created_at)}
              <div className="group-admin-report-quote">“{String(r.message_text || '').slice(0, 80)}”</div>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function roomOfNameKey(roomId) {
  const hit = GROUP_ROOMS.find((r) => r.id === roomId);
  return hit ? hit.nameKey : 'app.groupTab';
}
