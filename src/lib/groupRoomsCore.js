/**
 * 🏘️ 코리언클릭 톡 — 단체방 3개 (v1.0.5 · ₩0)
 *
 *   🌍 전체 라운지 (room_id: global_lounge) — 모든 학생 인사·응원·대회 소식
 *   🇳🇬 글로벌반   (room_id: global_class)  — 영어권 중심
 *   🇲🇲 미얀마반   (room_id: myanmar_class) — 미얀마어 중심
 *
 *   · 저장: 새 컬렉션 talk_group_messages (thread:'group', message_id:'group_<room_id>')
 *     → 1:1 선생님 톡(student_messages · student_message_replies)과 완전히 분리(섞임 0).
 *     → 라이브 규칙(기존 그대로 · 변경 0): 읽기 공개 · create=로그인 사용자 · update/delete=관리자 또는 owner_user_id==uid
 *   · 신고: talk_group_reports (신고자 본인 문서)
 *   · 번역: 글을 쓸 때 내 언어 원문 → 한국어(text_ko) 저장(무료 tier:'free') · 보는 사람 언어로는 화면에서 무료 번역
 *   · 이 파일은 순수 로직만 (Firestore·React 없음) → 단위 테스트 대상
 */
import { normalizeLangCode } from './messengerCore.js';

export const GROUP_COLLECTION = 'talk_group_messages';
export const GROUP_REPORT_COLLECTION = 'talk_group_reports';
export const GROUP_TUTORIAL_KEY = 'kct.tutorial.groups.v1';
export const GROUP_REPORTED_LS_PREFIX = 'kct.group.reported.v1.';
export const GROUP_COOLDOWN_MS = 3000;
export const GROUP_MESSAGE_MAX = 500;
export const GROUP_ROOM_LOAD_LIMIT = 120;
export const GROUP_REPORT_LOAD_LIMIT = 300;

export const GROUP_ROOMS = [
  { id: 'global_lounge', flag: '🌍', nameKey: 'app.groupGlobalLounge', descKey: 'app.groupGlobalLoungeDesc' },
  { id: 'global_class', flag: '🇳🇬', nameKey: 'app.groupGlobalClass', descKey: 'app.groupGlobalClassDesc' },
  { id: 'myanmar_class', flag: '🇲🇲', nameKey: 'app.groupMyanmarClass', descKey: 'app.groupMyanmarClassDesc' },
];
export const GROUP_ROOM_IDS = GROUP_ROOMS.map((r) => r.id);
export const DEFAULT_GROUP_ROOM = 'global_lounge';

export const GROUP_REPORT_REASONS = ['rude', 'spam', 'other'];
export const GROUP_REPORT_REASON_KEYS = {
  rude: 'app.groupReportRude',
  spam: 'app.groupReportSpam',
  other: 'app.groupReportOther',
};

export function isGroupRoomId(id) {
  return GROUP_ROOM_IDS.includes(String(id || ''));
}

export function roomOf(id) {
  return GROUP_ROOMS.find((r) => r.id === String(id || '')) || null;
}

/** 단체방 스레드 키 — 1:1 direct_<uid> 와 절대 겹치지 않는다 */
export function groupThreadId(roomId) {
  return `group_${String(roomId || '')}`;
}

/** 이 문서가 단체방 메시지인지 (thread:'group' 또는 message_id:group_*) */
export function isGroupMessageDoc(msg) {
  if (!msg) return false;
  if (String(msg.thread || '') === 'group') return true;
  return String(msg.message_id || '').startsWith('group_');
}

export function normalizeGroupText(text, max = GROUP_MESSAGE_MAX) {
  return String(text ?? '').replace(/\r\n?/g, '\n').trim().slice(0, max);
}

/** 도배 방지 3초 쿨다운 — 마지막 전송 시각에서 3초가 지났는지 */
export function groupCooldownState(lastSentTs, now = Date.now()) {
  const last = Number(lastSentTs) || 0;
  const remainMs = Math.max(0, last + GROUP_COOLDOWN_MS - Number(now || 0));
  return { ok: remainMs <= 0, remainMs };
}

export function cooldownSec(remainMs) {
  return Math.max(0, Math.ceil(Math.max(0, Number(remainMs) || 0) / 1000));
}

function tsOf(m) {
  const n = Number(m?.created_ts);
  if (Number.isFinite(n) && n > 0) return n;
  const p = Date.parse(String(m?.created_at || ''));
  return Number.isFinite(p) ? p : 0;
}

/** 시간순(오래된 → 최신) */
export function sortGroupMessages(list) {
  return (list || [])
    .filter((m) => m && isGroupMessageDoc(m))
    .slice()
    .sort((a, b) => tsOf(a) - tsOf(b));
}

/** 보이는 메시지만(소프트 삭제 숨김) 시간순 */
export function visibleGroupMessages(list, { includeDeleted = false } = {}) {
  return sortGroupMessages((list || []).filter((m) => includeDeleted || !m.deleted));
}

/** 📌 선생님 공지(고정)는 위에 최신순, 나머지는 시간순 */
export function splitPinnedGroupMessages(list) {
  const all = visibleGroupMessages(list);
  return {
    pinned: all.filter((m) => m.pinned).sort((a, b) => tsOf(b) - tsOf(a)),
    timeline: all.filter((m) => !m.pinned),
  };
}

export function isMyGroupMessage(msg, uid) {
  if (!msg || !uid) return false;
  return String(msg.owner_user_id || msg.student_uid || '') === String(uid);
}

export function groupAuthorName(msg) {
  const n = String(msg?.student_name || '').trim();
  return n || (String(msg?.from_role || '') === 'teacher' ? '선생님' : '');
}

/**
 * 보는 사람 언어로 이미 번역문이 있는지 — 있으면 그 문장.
 *   · 원문 언어 == 보는 언어 → 원문 그대로
 *   · 보는 언어 == 한국어 → 저장된 text_ko
 *   · 그 밖 → translated[보는 언어] 가 있으면 그것, 없으면 '' (화면에서 무료 번역 필요)
 */
export function translationForViewer(msg, lang) {
  if (!msg) return '';
  const code = normalizeLangCode(lang) || 'en';
  const original = String(msg.text_original ?? '');
  const originalLang = normalizeLangCode(msg.original_lang) || normalizeLangCode(msg.student_lang) || '';
  if (originalLang === code && original) return original;
  if (code === 'ko') {
    const ko = String(msg.text_ko || '').trim();
    return ko || original;
  }
  const tr = msg.translated && typeof msg.translated === 'object' ? msg.translated[code] : '';
  return tr ? String(tr) : '';
}

/** 번역할 원문(기준 문장) — 저장된 한국어 번역이 있으면 그것, 없으면 원문 */
export function translationSource(msg) {
  const ko = String(msg?.text_ko || '').trim();
  return ko || String(msg?.text_original || '').trim();
}

export function needsViewerTranslation(msg, lang) {
  if (!msg) return false;
  const code = normalizeLangCode(lang) || 'en';
  if (translationForViewer(msg, code)) return false;
  return !!translationSource(msg);
}

/**
 * 말풍선에 그릴 문장 결정 (순수 함수)
 * @returns {{main:string, originalLine:string, status:'done'|'pending'|'failed'|'manual'}}
 *   done    — 번역문 준비됨(또는 내 언어 원문)
 *   pending — 무료 번역 중
 *   failed  — 번역 실패 → 원문으로 보여줌
 *   manual  — 아직 번역 시도 전 → [내 언어로 보기] 버튼
 */
export function viewerTextPlan(msg, lang, result = null) {
  const code = normalizeLangCode(lang) || 'en';
  const original = String(msg?.text_original ?? '').trim();
  const source = translationSource(msg) || original;
  const direct = translationForViewer(msg, code);
  if (direct) {
    const main = String(direct).trim();
    return { main, originalLine: main !== original ? original : '', status: 'done' };
  }
  if (result && result.pending) {
    return { main: source || original, originalLine: (source || original) !== original ? original : '', status: 'pending' };
  }
  if (result && result.ok === true && String(result.text || '').trim()) {
    const main = String(result.text).trim();
    return { main, originalLine: main !== original ? original : '', status: 'done' };
  }
  if (result && result.ok === false) {
    return { main: source || original, originalLine: (source || original) !== original ? original : '', status: 'failed' };
  }
  return { main: source || original, originalLine: (source || original) !== original ? original : '', status: 'manual' };
}

/**
 * 단체방 메시지 문서 만들기
 *   학생: text_original(내 언어) + text_ko(무료 번역 한국어) + translated[내 언어]=원문
 *   선생님: 한국어 원문 그대로(text_ko == text_original, original_lang 'ko') → 학생 화면에서 각자 언어로 번역
 */
export function buildGroupMessage({
  roomId,
  user = null,
  teacher = null,
  role = 'student',
  textOriginal = '',
  lang = 'en',
  koreanText = '',
  translationOk = false,
  translationProvider = '',
  pinned = false,
  now = Date.now(),
}) {
  const room = roomOf(roomId);
  if (!room) throw new Error('bad_room');
  const original = normalizeGroupText(textOriginal);
  const isTeacher = role === 'teacher';
  const actor = isTeacher ? (teacher || {}) : (user || {});
  const uid = String(actor.uid || '');
  const myLang = isTeacher ? 'ko' : (normalizeLangCode(lang) || 'en');
  const ko = isTeacher ? original : normalizeGroupText(koreanText || original);
  const ts = Number(now) || Date.now();
  return {
    room_id: room.id,
    thread: 'group',
    message_id: groupThreadId(room.id),
    from_role: isTeacher ? 'teacher' : 'student',
    student_uid: isTeacher ? '' : uid,
    owner_user_id: uid,
    student_name: String(actor.display_name || actor.full_name || actor.name || ''),
    student_email: String(actor.email || ''),
    student_lang: myLang,
    original_lang: myLang,
    text_original: original,
    text_ko: ko,
    translated: { [myLang]: original },
    translation_ok: isTeacher ? true : !!translationOk,
    translation_provider: isTeacher ? 'identity' : String(translationProvider || ''),
    pinned: !!pinned,
    deleted: false,
    deleted_at: null,
    deleted_by: '',
    created_at: new Date(ts).toISOString(),
    created_ts: ts,
    qa: /QA-DELETE/i.test(original),
  };
}

/** 🚨 신고 문서 — 신고자 본인(owner_user_id) · 메시지 원문 일부만 저장 */
export function buildGroupReport({ message, reporter = {}, reason = 'rude', now = Date.now() }) {
  const r = GROUP_REPORT_REASONS.includes(reason) ? reason : 'other';
  const uid = String(reporter.uid || '');
  const ts = Number(now) || Date.now();
  return {
    owner_user_id: uid,
    reporter_uid: uid,
    reporter_name: String(reporter.display_name || reporter.full_name || reporter.name || reporter.email || ''),
    room_id: String(message?.room_id || ''),
    message_id: String(message?.id || message?._id || ''),
    reported_uid: String(message?.owner_user_id || message?.student_uid || ''),
    reported_name: String(message?.student_name || ''),
    message_text: String(message?.text_original || message?.text_ko || '').slice(0, 300),
    reason: r,
    created_at: new Date(ts).toISOString(),
    created_ts: ts,
  };
}

/** 메시지별 신고 수 Map<message_id, count> */
export function countReportsByMessage(reports) {
  const map = new Map();
  for (const r of reports || []) {
    const mid = String(r?.message_id || '');
    if (!mid) continue;
    map.set(mid, (map.get(mid) || 0) + 1);
  }
  return map;
}

/** 이 사람이 이미 신고한 메시지 id 목록 */
export function reportedIdsFor(reports, uid) {
  const key = String(uid || '');
  return new Set((reports || []).filter((r) => r && String(r.reporter_uid || '') === key && key).map((r) => String(r.message_id || '')));
}

/** localStorage 에 저장할 신고 id 목록(이 기기 · 내 uid 것만) */
export function parseReportedIds(raw) {
  try {
    const a = JSON.parse(raw || '[]');
    return Array.isArray(a) ? a.map(String).filter(Boolean) : [];
  } catch { return []; }
}
