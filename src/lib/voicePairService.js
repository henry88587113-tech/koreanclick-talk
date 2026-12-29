/**
 * 🎙️ 3분 보이스 짝꿍 — Firestore(무료 Spark) 시그널링/로비 저장소 (firebase/firestore/lite · 폴링)
 *
 *   kct_voice_lobby/{uid}        대기 로비 — 내 문서 1개(owner_user_id=내 uid)만 만들고 고친다
 *   kct_voice_signals/{room}__a  host 신호 문서 (offer)
 *   kct_voice_signals/{room}__b  guest 신호 문서 (answer · 연장 횟수 · 종료 · 별점)
 *   kct_voice_reports/{auto}     신고 접수(신고자 본인만 작성)
 *
 *   · 기존 규칙 그대로(변경 0): 읽기 공개 · create=로그인 사용자 · update/delete=owner_user_id==내 uid
 *   · onSnapshot 실시간 구독 없음 — 필요한 순간에만 짧게 getDoc/getDocs 폴링
 *   · 저장하는 것: 익명 uid · 레벨 · 타임 · SDP(음성만) · 연장 횟수 · 별점 · 신고 사유
 *     저장하지 않는 것: 이름 · 이메일 · 전화번호 · 사진 · 얼굴 · 음성/영상 파일(녹음 자체를 안 함)
 */
import {
  collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, addDoc, query, where, limit,
} from 'firebase/firestore/lite';
import { db } from './firebase.js';
import {
  VOICE_LOBBY_COL, VOICE_SIGNAL_COL, VOICE_REPORT_COL, VOICE_TARGET_LANG, VOICE_LEVELS,
} from './voicePairCore.js';

function rowsOf(snap) {
  return (snap?.docs || []).map((d) => ({ _id: d.id, id: d.id, ...d.data() }));
}

/* ─────────────── 로비 ─────────────── */
export async function joinLobby({ uid, level, slot, slotKey, joinedTs, lang }) {
  const data = {
    owner_user_id: String(uid),
    uid: String(uid),
    lang: VOICE_TARGET_LANG,
    ui_lang: String(lang || 'en'),
    level: VOICE_LEVELS.includes(level) ? level : 'beginner',
    slot: String(slot || ''),
    slot_key: String(slotKey || ''),
    status: 'waiting',
    joined_ts: Number(joinedTs) || Date.now(),
    room_id: '',
    joining_uid: '',
  };
  await setDoc(doc(db, VOICE_LOBBY_COL, String(uid)), data);
  return data;
}

export async function updateLobby(uid, patch) {
  await updateDoc(doc(db, VOICE_LOBBY_COL, String(uid)), patch);
  return true;
}

export async function leaveLobby(uid) {
  try {
    await deleteDoc(doc(db, VOICE_LOBBY_COL, String(uid)));
    return true;
  } catch { return false; }
}

/** 같은 타임 키(slot_key)의 대기 문서 최대 20개 (단일 필드 동등 조건 — 복합 인덱스 불필요) */
export async function listLobby(slotKey) {
  const snap = await getDocs(query(collection(db, VOICE_LOBBY_COL), where('slot_key', '==', String(slotKey)), limit(20)));
  return rowsOf(snap);
}

/* ─────────────── 시그널 ─────────────── */
export async function getSignal(docId) {
  const snap = await getDoc(doc(db, VOICE_SIGNAL_COL, String(docId)));
  return snap.exists() ? { _id: snap.id, id: snap.id, ...snap.data() } : null;
}

export async function createSignal(docId, data) {
  await setDoc(doc(db, VOICE_SIGNAL_COL, String(docId)), data);
  return true;
}

export async function updateSignal(docId, patch) {
  if (!docId) return false;
  await updateDoc(doc(db, VOICE_SIGNAL_COL, String(docId)), patch);
  return true;
}

/* ─────────────── 신고 ─────────────── */
export async function writeVoiceReport({ uid, roomId, reportedUid, reason, level }) {
  const data = {
    owner_user_id: String(uid),
    reporter_uid: String(uid),
    reported_uid: String(reportedUid || ''),
    room_id: String(roomId || ''),
    reason: String(reason || 'other'),
    level: String(level || ''),
    created_at: new Date().toISOString(),
    created_ts: Date.now(),
  };
  const ref = await addDoc(collection(db, VOICE_REPORT_COL), data);
  return { id: ref.id, ...data };
}
