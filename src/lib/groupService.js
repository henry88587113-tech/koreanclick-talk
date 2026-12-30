/**
 * 🏘️ 단체방 Firestore 계층 (v1.0.6 · ₩0 · 규칙 변경 0 · 3초 자동 반영)
 *
 *   talk_group_messages/{auto}  — 단체방 3개 메시지 (room_id · thread:'group' · message_id:'group_<room_id>')
 *   talk_group_reports/{auto}   — 🚨 신고 접수 (신고자 본인 문서)
 *
 *   · 라이브 규칙 그대로: 읽기 공개 · create=로그인 사용자 · update/delete=관리자 또는 owner_user_id==uid
 *     → 학생은 자기 메시지만 소프트 삭제(deleted:true) · 선생님(관리자)은 고정·숨김·복원·완전 삭제 모두 가능
 *   · 1:1 선생님 톡(student_messages · student_message_replies)과 다른 컬렉션이라 섞임 0
 *   · 화면을 열 때 · 방을 바꿀 때는 bounded 조회(getDocs + limit) · 그 뒤에는
 *     pollGroupUpdates(3초 간격 · created_ts 증분 · 단일 필드 인덱스만)로 새 글만 가볍게 읽는다.
 *     → 진짜 실시간(새로고침 0번) · Firestore lite 그대로 · 유료 API 0원
 */
import {
  collection,
  doc,
  addDoc,
  getDocs,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
} from 'firebase/firestore/lite';
import { db } from './firebase.js';
import { translateFreeText, translateToKorean, normalizeLangCode } from './messengerCore.js';
import {
  GROUP_COLLECTION,
  GROUP_REPORT_COLLECTION,
  GROUP_ROOM_IDS,
  GROUP_ROOM_LOAD_LIMIT,
  GROUP_REPORT_LOAD_LIMIT,
  GROUP_POLL_LIMIT,
  buildGroupMessage,
  buildGroupReport,
  buildGameRoomCardMessage,
  isGroupRoomId,
  isGroupMessageDoc,
  normalizeGroupText,
} from './groupRoomsCore.js';

function rowsOf(snap) {
  return (snap?.docs || []).map((d) => ({ _id: d.id, id: d.id, ...d.data() }));
}

function nowIso() {
  return new Date().toISOString();
}

/**
 * ⚡ 실시간 자동 반영 — 3초 경량 증분 조회 (Firestore lite · 무료 Spark 보호 · ₩0)
 *   where created_ts > since + orderBy created_ts + limit(60) → created_ts 단일 필드 인덱스만 사용(복합 인덱스 0)
 *   · 새로 추가된 글만 읽는다(보통 0건 → 최소 1 read) · 세 방을 한 번에 조회해 화면에서 room_id 로 나눠 병합
 *   · since <= 0 이면 아직 커서가 없다는 뜻 → 아무것도 읽지 않는다(첫 조회는 loadGroupRoom 이 담당)
 */
export async function pollGroupUpdates(sinceTs, { max = GROUP_POLL_LIMIT } = {}) {
  const since = Number(sinceTs) || 0;
  if (since <= 0) return [];
  const snap = await getDocs(query(
    collection(db, GROUP_COLLECTION),
    where('created_ts', '>', since),
    orderBy('created_ts', 'asc'),
    limit(max),
  ));
  return rowsOf(snap).filter(isGroupMessageDoc);
}

/** 한 방의 메시지 — room_id 동등 조건 1개만 사용(복합 인덱스 불필요) + limit bounded */
export async function loadGroupRoom(roomId, { max = GROUP_ROOM_LOAD_LIMIT } = {}) {
  if (!isGroupRoomId(roomId)) return [];
  const snap = await getDocs(query(collection(db, GROUP_COLLECTION), where('room_id', '==', roomId), limit(max)));
  return rowsOf(snap).filter((r) => String(r.room_id || '') === String(roomId));
}

/** 선생님 화면 — 세 방을 한 번에(방마다 bounded 조회) + 신고 목록 */
export async function loadGroupAdminBundle({ max = GROUP_ROOM_LOAD_LIMIT } = {}) {
  const rooms = {};
  await Promise.all(GROUP_ROOM_IDS.map(async (id) => {
    try {
      // eslint-disable-next-line no-await-in-loop
      rooms[id] = await loadGroupRoom(id, { max });
    } catch {
      rooms[id] = [];
    }
  }));
  let reports = [];
  try {
    const snap = await getDocs(query(collection(db, GROUP_REPORT_COLLECTION), limit(GROUP_REPORT_LOAD_LIMIT)));
    reports = rowsOf(snap);
  } catch { reports = []; }
  return { rooms, reports };
}

/**
 * 단체방에 글 보내기 — 학생(내 언어 → 무료 번역 한국어 저장) · 선생님(한국어 그대로 · pinned 가능)
 * @returns {Promise<{ok:boolean, reason?:string, message?:object}>}
 */
export async function sendGroupMessage({
  roomId,
  user = null,
  teacher = null,
  role = 'student',
  textOriginal = '',
  lang = 'en',
  pinned = false,
  translation = null,
}) {
  const original = normalizeGroupText(textOriginal);
  if (!isGroupRoomId(roomId)) return { ok: false, reason: 'bad_room' };
  if (!original) return { ok: false, reason: 'empty' };
  const isTeacher = role === 'teacher';
  const actor = isTeacher ? (teacher || {}) : (user || {});
  if (!actor.uid) return { ok: false, reason: 'no_user' };
  const myLang = isTeacher ? 'ko' : (normalizeLangCode(lang) || 'en');

  let tr = translation;
  if (!isTeacher && !tr) {
    try {
      tr = await translateToKorean(original, myLang);
    } catch {
      tr = { ok: false, text: original, provider: 'error' };
    }
  }
  const koText = isTeacher ? original : (tr?.ok ? tr.text : (tr?.text || original));
  const docData = buildGroupMessage({
    roomId,
    user,
    teacher,
    role,
    textOriginal: original,
    lang: myLang,
    koreanText: koText,
    translationOk: !!tr?.ok,
    translationProvider: tr?.provider || '',
    pinned: isTeacher ? !!pinned : false,
  });
  const ref = await addDoc(collection(db, GROUP_COLLECTION), docData);
  return { ok: true, message: { id: ref.id, _id: ref.id, ...docData } };
}

/** 🎮 게임 방 「▶ 바로 입장」 카드 전송 (v1.0.8) — 선생님이 1탭으로 연 방을 단체방에 자동 알림 */
export async function sendGameRoomCard({
  roomId, teacher = {}, gameId = '', gameLabel = '', mode = '', code = '', joinUrl = '', broadcastUrl = '', now = Date.now(),
}) {
  if (!isGroupRoomId(roomId)) return { ok: false, reason: 'bad_room' };
  if (!teacher?.uid) return { ok: false, reason: 'no_user' };
  const docData = buildGameRoomCardMessage({ roomId, teacher, gameId, gameLabel, mode, code, joinUrl, broadcastUrl, now });
  const ref = await addDoc(collection(db, GROUP_COLLECTION), docData);
  return { ok: true, message: { id: ref.id, _id: ref.id, ...docData } };
}

/** 🗑 학생 본인 메시지 삭제 — 소프트 삭제(기록은 남기고 화면에서 숨김 · owner_user_id==uid 규칙) */
export async function softDeleteGroupMessage(messageId, { by = 'student', uid = '' } = {}) {
  if (!messageId) return false;
  await updateDoc(doc(db, GROUP_COLLECTION, String(messageId)), {
    deleted: true,
    deleted_at: nowIso(),
    deleted_by: String(by || ''),
    deleted_by_uid: String(uid || ''),
  });
  return true;
}

/** ♻️ 선생님 — 숨김 해제(복원) */
export async function restoreGroupMessage(messageId) {
  if (!messageId) return false;
  await updateDoc(doc(db, GROUP_COLLECTION, String(messageId)), {
    deleted: false,
    deleted_at: null,
    deleted_by: '',
    deleted_by_uid: '',
  });
  return true;
}

/** ❌ 선생님 — 완전 삭제(하드 삭제 · 관리자만) */
export async function hardDeleteGroupMessage(messageId) {
  if (!messageId) return false;
  await deleteDoc(doc(db, GROUP_COLLECTION, String(messageId)));
  return true;
}

/** 📌 선생님 — 공지 상단 고정 토글(관리자 update 허용) */
export async function setGroupMessagePinned(messageId, pinned) {
  if (!messageId) return false;
  await updateDoc(doc(db, GROUP_COLLECTION, String(messageId)), { pinned: !!pinned });
  return true;
}

/** 🚨 신고 — 신고자 본인 문서를 talk_group_reports 에 저장 */
export async function reportGroupMessage({ message, reporter = {}, reason = 'rude' }) {
  const data = buildGroupReport({ message, reporter, reason });
  if (!data.message_id || !data.reporter_uid) return { ok: false, reason: 'bad_request' };
  const ref = await addDoc(collection(db, GROUP_REPORT_COLLECTION), data);
  return { ok: true, report: { id: ref.id, ...data } };
}

/** 화면용 무료 번역 — 실패하면 원문 그대로(ok:false) */
export async function translateGroupTextForViewer(text, targetLang) {
  const src = String(text || '').trim();
  const code = normalizeLangCode(targetLang) || 'en';
  if (!src) return { ok: false, text: '', provider: 'empty' };
  try {
    const tr = await translateFreeText(src, code);
    return { ok: !!tr?.ok, text: String(tr?.text || src), provider: tr?.provider || '' };
  } catch {
    return { ok: false, text: src, provider: 'error' };
  }
}
