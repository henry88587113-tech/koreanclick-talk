/**
 * 🎓 코리언클릭 톡 — 선생님 화면용 순수 로직 (2027 정식 학생 모수 분리 · 학습 상태 · 패널티 · 알림 가드)
 *
 *   · 2027 정식 승인 판정은 말문클릭(korean-click-flow) 의 approval2027.js 와 같은 규칙을 그대로 따른다.
 *       ① 관리자 승인 문서 kcc_2027_approvals/{uid}.approved === true  → APPROVED_2027
 *          (approved === false 는 관리자가 아직 승인하지 않음 → PENDING)
 *       ② 지원서(recruit_applications_2027) status === 'assigned'(반 배정 완료) → APPROVED_2027
 *       ③ 지원서가 있고 반려(rejected) → REJECTED · 그 밖의 접수 상태 → PENDING
 *       ④ 지원서가 없는 계정(또는 QA·test 이름) → TEST
 *     → 기존 Firestore 필드(applications.status · approvals · profiles)만 읽고, 없는 필드는 위 안전한 기본값으로 분류.
 *
 *   · 학습 상태는 실제 기록(classroom_progress · learning_sessions · study_stamps)만으로 계산한다. (가짜 수치 금지)
 *   · 패널티: 경고 0(정상) → 1 → 2(자격 보류) → 3(영구제적 후보) → 영구제적(성헌님이 확인 모달에서 직접 확정).
 *   · 알림 가드(기획서 3.3): 동일 학생 1일 최대 2건 · 22:00~08:30 KST 야간 방해금지 보류 · dedup_key 중복 방지.
 *
 * Firebase 를 import 하지 않는 순수 모듈(단위 테스트용).
 */
import { isDirectThreadReply } from './messengerCore.js';

/* ───────────────────────────── 2027 정식 학생 분류 ───────────────────────────── */

export const ENROLLMENT = {
  APPROVED_2027: 'APPROVED_2027',
  PENDING: 'PENDING',
  TEST: 'TEST',
  REJECTED: 'REJECTED',
};

export const ENROLLMENT_META = {
  APPROVED_2027: { label: '정식 승인', short: '승인', tone: 'emerald' },
  PENDING: { label: '승인 대기', short: '대기', tone: 'indigo' },
  TEST: { label: '테스트 계정', short: '테스트', tone: 'muted' },
  REJECTED: { label: '반려', short: '반려', tone: 'rose' },
};

const ENROLLMENT_CODES = new Set(Object.values(ENROLLMENT));

function str(v) {
  return v == null ? '' : String(v).trim();
}

/** 필드에 적힌 상태값을 표준 코드로 정규화(모르면 ''). */
export function normalizeEnrollmentCode(v) {
  const s = str(v).toUpperCase().replace(/[\s-]+/g, '_');
  if (!s) return '';
  if (ENROLLMENT_CODES.has(s)) return s;
  if (s === 'APPROVED' || s === 'APPROVED2027') return ENROLLMENT.APPROVED_2027;
  if (s === 'REJECTED_2027' || s === 'REJECT') return ENROLLMENT.REJECTED;
  return '';
}

/** 승인 문서 배열 → uid → 승인 문서 Map */
export function approvalMap(approvals = []) {
  const map = new Map();
  for (const raw of Array.isArray(approvals) ? approvals : []) {
    if (!raw || typeof raw !== 'object') continue;
    const uid = str(raw.owner_user_id || raw.uid || raw._id || raw.id);
    if (!uid) continue;
    map.set(uid, raw);
  }
  return map;
}

/** QA·테스트 계정으로 보이는가(이름·이메일). */
export function looksLikeTestAccount(student = {}) {
  const name = str(student.name || student.nickname);
  const email = str(student.email).toLowerCase();
  if (/(^|[^a-z])(qa|test)([^a-z]|$)|테스트/i.test(name)) return true;
  if (/(^|[._-])(qa|test)([._+-]|@)/.test(email) || email.includes('+kcfqa')) return true;
  return false;
}

/**
 * 학생 1명의 2027 등록 상태 분류.
 * @param {object} student roster 학생 (appRawStatus · enrollmentField 등 — buildRoster 가 채운 값)
 * @param {{ approvalsByUid?: Map<string,object> | Record<string,object> }} ctx
 * @returns {{ code: string, label: string, short: string, tone: string, source: string, official: boolean }}
 */
export function classifyEnrollment(student = {}, { approvalsByUid } = {}) {
  const uid = str(student.uid);
  let approval = null;
  if (approvalsByUid) {
    if (typeof approvalsByUid.get === 'function') approval = approvalsByUid.get(uid) || null;
    else approval = approvalsByUid[uid] || null;
  }
  const finish = (code, source) => {
    const meta = ENROLLMENT_META[code] || ENROLLMENT_META.TEST;
    return {
      code,
      label: meta.label,
      short: meta.short,
      tone: meta.tone,
      source,
      official: code === ENROLLMENT.APPROVED_2027 || code === ENROLLMENT.PENDING,
    };
  };

  // ⓪ 지원서·프로필에 명시 필드가 있으면 그 값을 우선한다(기존 Firestore 필드 보존).
  const explicit = normalizeEnrollmentCode(student.enrollmentStatus || student.enrollment_status || student.enrollmentField || student.profileEnrollmentField);
  if (explicit) return finish(explicit, 'field');

  // ① 관리자 승인 문서(kcc_2027_approvals/{uid}.approved) — 말문클릭 학생증 승인과 같은 기준
  if (approval && typeof approval.approved === 'boolean') {
    return finish(approval.approved === true ? ENROLLMENT.APPROVED_2027 : ENROLLMENT.PENDING, approval.approved === true ? 'admin' : 'admin_denied');
  }

  // ② 2027 모집 지원서 상태
  const appStatus = str(student.appRawStatus || student.appStatus).toLowerCase();
  if (appStatus === 'rejected') return finish(ENROLLMENT.REJECTED, 'rejected');
  if (appStatus === 'assigned') return finish(ENROLLMENT.APPROVED_2027, 'assigned');
  if (appStatus) {
    // received · video_checked · level_tested · on_hold → 아직 정식 승인 전(승인 대기)
    if (looksLikeTestAccount(student)) return finish(ENROLLMENT.TEST, 'pattern');
    return finish(ENROLLMENT.PENDING, 'application');
  }

  // ③ 2027 지원서가 없는 계정 = 테스트·비신청 계정(안전한 기본 분류)
  return finish(ENROLLMENT.TEST, looksLikeTestAccount(student) ? 'pattern' : 'default');
}

/* ───────────────────────────── 패널티 (경고 → 영구제적) ───────────────────────────── */

export const PENALTY_COLLECTION = 'kct_penalties';
export const PENALTY_KINDS = { warning: 'warning', undo: 'undo', permanent: 'permanent', reinstate: 'reinstate' };

export const PENALTY_STAGES = {
  NORMAL: { key: 'NORMAL', count: 0, label: '정상', badge: '정상 0', tone: 'emerald' },
  WARN1: { key: 'WARN1', count: 1, label: '경고 1', badge: '경고 1', tone: 'amber' },
  WARN2: { key: 'WARN2', count: 2, label: '경고 2 (자격 보류)', badge: '경고 2 · 자격 보류', tone: 'orange' },
  WARN3: { key: 'WARN3', count: 3, label: '경고 3 (영구제적 후보)', badge: '경고 3 · 영구제적 후보', tone: 'rose' },
  EXPELLED: { key: 'EXPELLED', count: 3, label: '영구제적', badge: '영구제적', tone: 'black' },
};

/** 경고 개수 → 단계 메타 */
export function penaltyStageOf(warnings = 0, permanent = false) {
  if (permanent) return PENALTY_STAGES.EXPELLED;
  const n = Math.max(0, Math.round(Number(warnings) || 0));
  if (n >= 3) return PENALTY_STAGES.WARN3;
  if (n === 2) return PENALTY_STAGES.WARN2;
  if (n === 1) return PENALTY_STAGES.WARN1;
  return PENALTY_STAGES.NORMAL;
}

/**
 * 학생 1명의 패널티 기록을 시간순으로 재생해 현재 상태를 계산한다.
 *   warning(+1) · undo(-1, 되돌리기) · permanent(영구제적 확정) · reinstate(영구제적 해제)
 * @returns {{ warnings:number, permanent:boolean, stage:object, events:object[] }}
 */
export function summarizePenalties(penalties = [], uid = '') {
  const key = str(uid);
  const list = (Array.isArray(penalties) ? penalties : [])
    .filter((p) => p && typeof p === 'object' && str(p.student_uid) === key)
    .slice()
    .sort((a, b) => (Number(a.created_ts) || Date.parse(a.created_at || '') || 0) - (Number(b.created_ts) || Date.parse(b.created_at || '') || 0));
  let warnings = 0;
  let permanent = false;
  for (const ev of list) {
    const kind = str(ev.kind || (Number(ev.delta) > 0 ? 'warning' : '')).toLowerCase();
    if (kind === PENALTY_KINDS.warning) warnings += 1;
    else if (kind === PENALTY_KINDS.undo) warnings = Math.max(0, warnings - 1);
    else if (kind === PENALTY_KINDS.permanent) permanent = true;
    else if (kind === PENALTY_KINDS.reinstate) permanent = false;
  }
  return { warnings, permanent, stage: penaltyStageOf(warnings, permanent), events: list };
}

/* ───────────────────────────── 교실 주차 진행(불빛 4칸) ───────────────────────────── */

export const CLASSROOM_STEP_COUNT = 4;
export const CLASSROOM_WEEK_COUNT = 5;

function progressMapOf(progress) {
  if (progress && typeof progress === 'object' && progress.progress && typeof progress.progress === 'object') return progress.progress;
  return progress && typeof progress === 'object' ? progress : {};
}

export function stepDoneOf(progress, cls, week, step) {
  const map = progressMapOf(progress);
  const node = map && map[cls] && map[cls][`w${week}`] && map[cls][`w${week}`][`s${step}`];
  return Boolean(node && typeof node === 'object' && node.done);
}

export function countDoneStepsOf(progress, cls, week) {
  let n = 0;
  for (let s = 1; s <= CLASSROOM_STEP_COUNT; s += 1) if (stepDoneOf(progress, cls, week, s)) n += 1;
  return n;
}

export function isWeekCompleteOf(progress, cls, week) {
  return countDoneStepsOf(progress, cls, week) === CLASSROOM_STEP_COUNT;
}

/** 지금 공부할 주차 = 4칸을 다 못 켠 첫 주차(모두 끝났으면 5) */
export function activeWeekOf(progress, cls) {
  for (let w = 1; w <= CLASSROOM_WEEK_COUNT; w += 1) {
    if (!isWeekCompleteOf(progress, cls, w)) return w;
  }
  return CLASSROOM_WEEK_COUNT;
}

export function countDoneWeeksOf(progress, cls) {
  let n = 0;
  for (let w = 1; w <= CLASSROOM_WEEK_COUNT; w += 1) if (isWeekCompleteOf(progress, cls, w)) n += 1;
  return n;
}

/* ───────────────────────────── 학생 상태(배지·요약 수치) ───────────────────────────── */

const DAY_MS = 24 * 60 * 60 * 1000;

function parseMs(v) {
  if (v == null || v === '') return 0;
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  const n = Date.parse(String(v));
  return Number.isFinite(n) ? n : 0;
}

function docTimeOf(doc) {
  if (!doc || typeof doc !== 'object') return 0;
  return Math.max(
    parseMs(doc.completed_at), parseMs(doc.ended_at), parseMs(doc.played_at), parseMs(doc.last_active_at),
    parseMs(doc.updated_at), parseMs(doc.updated_date), parseMs(doc.created_date), parseMs(doc.created_ts),
  );
}

function rowsOfUid(list, uid) {
  return (Array.isArray(list) ? list : []).filter((x) => x && typeof x === 'object' && str(x.owner_user_id || x.user_id || x.student_uid) === uid);
}

/**
 * 학생 1명의 학습·패널티 상태 계산 (실제 기록만).
 * @returns {{
 *   enrollment:object, penalty:object, official:boolean,
 *   week:number, weekDone:number, weekComplete:boolean, doneWeeks:number, stamps:number,
 *   lastActiveMs:number, inactiveDays:number|null, isInactive3:boolean,
 *   lastAccuracy:number|null, wrongFocus:boolean,
 *   statusKey:'COMPLETED'|'IN_PROGRESS'|'NOT_SUBMITTED', statusLabel:string, detail:string,
 *   badges:Array<{code:string,label:string,tone:string}>
 * }}
 */
export function buildStudentStatus(student = {}, sources = {}, { now = Date.now(), approvalsByUid = null } = {}) {
  const uid = str(student.uid);
  const enrollment = classifyEnrollment(student, { approvalsByUid });
  const penalty = summarizePenalties(sources.penalties || [], uid);
  const official = enrollment.official && !penalty.permanent;

  const classRows = rowsOfUid(sources.classroom, uid);
  const classRow = classRows.length ? classRows[classRows.length - 1] : null;
  const cls = str(student.classId || (classRow && classRow.class_id) || 'beginner') || 'beginner';
  const progress = (classRow && classRow.progress) || {};
  // 말문클릭 불빛 길과 같은 규칙: 이번 주차를 다 켜서 다음 주차로 넘어갔는데 아직 다음 주차를 시작하지 않았으면
  // 마지막으로 완주한 주차를 보여 준다(주차 완주 → 「완료」 · 다음 주차 첫 칸 전까지는 미제출로 보지 않는다).
  const rawWeek = activeWeekOf(progress, cls);
  const rawDone = countDoneStepsOf(progress, cls, rawWeek);
  const week = rawWeek > 1 && rawDone === 0 ? rawWeek - 1 : rawWeek;
  const weekDone = countDoneStepsOf(progress, cls, week);
  const weekComplete = weekDone === CLASSROOM_STEP_COUNT;
  const doneWeeks = countDoneWeeksOf(progress, cls);

  const stampRows = rowsOfUid(sources.studyStamps, uid);
  const sessionRows = rowsOfUid(sources.learningSessions, uid);
  const stamps = stampRows.length;

  // 마지막 학습 활동 시각 = 교실 방문 · 게임 세션 · 스탬프 중 가장 최근 (실제 기록만)
  let lastActiveMs = Math.max(
    parseMs(student.lastActiveAt),
    ...classRows.map(docTimeOf),
    ...sessionRows.map(docTimeOf),
    ...stampRows.map(docTimeOf),
  );
  if (!Number.isFinite(lastActiveMs) || lastActiveMs < 0) lastActiveMs = 0;
  const inactiveDays = lastActiveMs ? Math.floor(Math.max(0, now - lastActiveMs) / DAY_MS) : null;
  const isInactive3 = Boolean(lastActiveMs && now - lastActiveMs > 3 * DAY_MS);

  // 최근 정답률 = 스탬프(accuracy) · 세션(accuracy_percent) 중 가장 최근 값
  const accCandidates = [];
  for (const st of stampRows) {
    const a = Number(st.accuracy);
    if (Number.isFinite(a) && a >= 0 && a <= 100) accCandidates.push({ ms: docTimeOf(st), acc: a });
  }
  for (const se of sessionRows) {
    let a = Number(se.accuracy_percent);
    if (!Number.isFinite(a) || se.accuracy_percent == null) {
      const tot = Number(se.total_questions || se.asked_count || 0);
      const cor = Number(se.correct_count);
      a = tot > 0 && Number.isFinite(cor) ? Math.round((cor / tot) * 100) : NaN;
    }
    if (Number.isFinite(a) && a >= 0 && a <= 100) accCandidates.push({ ms: docTimeOf(se), acc: a });
  }
  accCandidates.sort((a, b) => b.ms - a.ms);
  const lastAccuracy = accCandidates.length ? accCandidates[0].acc : null;
  const wrongFocus = lastAccuracy != null && lastAccuracy < 60;

  let statusKey = 'NOT_SUBMITTED';
  let statusLabel = '미제출';
  if (weekComplete) { statusKey = 'COMPLETED'; statusLabel = '완료'; }
  else if (weekDone > 0) { statusKey = 'IN_PROGRESS'; statusLabel = '진행중'; }

  const clsLabel = cls === 'intermediate' ? '중급반' : cls === 'advanced' ? '고급반' : '초급반';
  let detail = '';
  if (official) {
    detail = weekComplete
      ? `${week}주차 100% · 스탬프 ${stamps}/${week}`
      : `${week}주차 ${weekDone}/${CLASSROOM_STEP_COUNT}칸 완료${stamps ? ` · 스탬프 ${stamps}개` : ''}`;
    if (isInactive3 && inactiveDays != null) detail += ` · 마지막 접속 ${inactiveDays}일 전`;
    if (lastAccuracy != null) detail += ` · 정답률 ${lastAccuracy}%`;
  } else if (enrollment.code === ENROLLMENT.REJECTED) detail = '2027 지원 반려';
  else detail = '2027 지원서 없음(테스트·체험 계정)';

  const badges = [];
  if (penalty.stage.key !== 'NORMAL') badges.push({ code: `PENALTY_${penalty.stage.key}`, label: penalty.stage.badge, tone: penalty.stage.tone });
  if (official) {
    badges.push({ code: statusKey, label: statusLabel, tone: statusKey === 'COMPLETED' ? 'emerald' : statusKey === 'IN_PROGRESS' ? 'indigo' : 'rose' });
    if (isInactive3) badges.push({ code: 'INACTIVE3', label: '미접속 3일', tone: 'orange' });
    if (wrongFocus) badges.push({ code: 'WRONG_FOCUS', label: '오답 집중', tone: 'rose' });
  }

  return {
    uid,
    enrollment,
    penalty,
    official,
    classId: cls,
    classLabel: student.classLabel || clsLabel,
    week,
    weekDone,
    weekComplete,
    doneWeeks,
    stamps,
    lastActiveMs,
    inactiveDays,
    isInactive3,
    lastAccuracy,
    wrongFocus,
    statusKey,
    statusLabel,
    detail,
    badges,
  };
}

/** 학생 카드 필터 — [전체] [초급반] [중급반] [숙제 미제출] [3일 미접속] [답장 대기] [경고/패널티] [제적 후보] */
export const STUDENT_FILTERS = [
  { key: 'all', label: '전체' },
  { key: 'beginner', label: '초급반' },
  { key: 'intermediate', label: '중급반' },
  { key: 'notSubmitted', label: '숙제 미제출' },
  { key: 'inactive3', label: '3일 미접속' },
  { key: 'pendingReply', label: '답장 대기' },
  { key: 'penalty', label: '⚠️ 경고/패널티' },
  { key: 'expelCandidate', label: '🚨 제적 후보' },
];

export function matchesStudentFilter(row, filterKey) {
  if (!row || !row.status) return false;
  const st = row.status;
  const pending = Boolean(row.pendingReply);
  switch (filterKey) {
    case 'beginner': return st.classId === 'beginner' && st.official;
    case 'intermediate': return st.classId === 'intermediate' && st.official;
    case 'notSubmitted': return st.official && st.statusKey === 'NOT_SUBMITTED';
    case 'inactive3': return st.official && st.isInactive3;
    case 'pendingReply': return pending;
    case 'penalty': return st.penalty.warnings > 0 || st.penalty.permanent;
    case 'expelCandidate': return st.penalty.stage.key === 'WARN3' || st.penalty.permanent;
    default: return true;
  }
}

/** 필터 칩에 표시할 개수(실제 계산값) */
export function countStudentFilters(rows = []) {
  const out = {};
  for (const f of STUDENT_FILTERS) out[f.key] = (rows || []).filter((r) => matchesStudentFilter(r, f.key)).length;
  return out;
}

/** 상단 집계 바 — 정식 대상 N · 완료 N · 진행중 N · 숙제 미제출 N · 3일 미접속 N (+ 승인/대기/테스트/반려/패널티) */
export function buildTeacherSummary(rows = []) {
  const list = Array.isArray(rows) ? rows : [];
  const sum = {
    total: list.length,
    targets: 0, approved: 0, pending: 0, test: 0, rejected: 0,
    completed: 0, inProgress: 0, notSubmitted: 0, inactive3: 0, wrongFocus: 0,
    penalized: 0, expelCandidates: 0, expelled: 0,
  };
  for (const r of list) {
    const st = r && r.status;
    if (!st) continue;
    const code = st.enrollment.code;
    if (code === ENROLLMENT.APPROVED_2027) sum.approved += 1;
    else if (code === ENROLLMENT.PENDING) sum.pending += 1;
    else if (code === ENROLLMENT.TEST) sum.test += 1;
    else if (code === ENROLLMENT.REJECTED) sum.rejected += 1;
    if (st.penalty.permanent) sum.expelled += 1;
    if (st.official) {
      sum.targets += 1;
      if (st.statusKey === 'COMPLETED') sum.completed += 1;
      else if (st.statusKey === 'IN_PROGRESS') sum.inProgress += 1;
      else sum.notSubmitted += 1;
      if (st.isInactive3) sum.inactive3 += 1;
      if (st.wrongFocus) sum.wrongFocus += 1;
      if (st.penalty.warnings > 0 || st.penalty.permanent) sum.penalized += 1;
      if (st.penalty.stage.key === 'WARN3' || st.penalty.permanent) sum.expelCandidates += 1;
    }
  }
  return sum;
}

/* ───────────────────────────── 알림 가드 (기획서 3.3 · 스팸 방지) ───────────────────────────── */

export const QUIET_START_MIN = 22 * 60;       // 22:00 KST
export const QUIET_END_MIN = 8 * 60 + 30;     // 08:30 KST
export const QUIET_RELEASE_MIN = 9 * 60;      // 보류 알림은 09:00 KST 부터 발송
export const MAX_DAILY_PER_STUDENT = 2;

/** KST 기준 { ymd:'YYYY-MM-DD', minutes: 하루 중 분(0..1439) } */
export function kstClock(now = Date.now()) {
  const ms = typeof now === 'number' ? now : Date.parse(String(now));
  const d = new Date((Number.isFinite(ms) ? ms : Date.now()) + 9 * 60 * 60 * 1000);
  return {
    ymd: `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`,
    minutes: d.getUTCHours() * 60 + d.getUTCMinutes(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
  };
}

export function kstYmdOf(value, fallbackNow = Date.now()) {
  if (value == null || value === '') return '';
  let ms = NaN;
  if (typeof value === 'number') ms = value;
  else if (/^\d+$/.test(String(value))) ms = Number(value);
  else ms = Date.parse(String(value));
  if (!Number.isFinite(ms) || ms <= 0) return kstClock(fallbackNow).ymd;
  return kstClock(ms).ymd;
}

/** 22:00 ~ 08:30 KST 야간 방해금지 시간인가? */
export function isQuietHours(now = Date.now()) {
  const { minutes } = kstClock(now);
  return minutes >= QUIET_START_MIN || minutes < QUIET_END_MIN;
}

/** 지금이 방해금지 시간이면 다음 발송 가능 시각(당일 09:00 또는 익일 09:00 KST)의 epoch ms. 아니면 null. */
export function quietReleaseMs(now = Date.now()) {
  const ms = typeof now === 'number' ? now : Date.parse(String(now));
  if (!isQuietHours(ms)) return null;
  const { minutes } = kstClock(ms);
  const oneDay = DAY_MS;
  // 08:30 이전이면 같은 날 09:00, 22:00 이후면 다음 날 09:00
  const base = minutes < QUIET_END_MIN ? ms - minutes * 60000 : ms - minutes * 60000 + oneDay;
  return base + QUIET_RELEASE_MIN * 60000;
}

/** dedup_key — 같은 트리거 · 같은 학생 · 같은 날(KST) 은 한 번만 */
export function buildDedupKey({ trigger = '', uid = '', now = Date.now() } = {}) {
  const trig = str(trigger).toUpperCase();
  const id = str(uid);
  if (!trig || !id) return '';
  return `${trig}:${id}:${kstClock(now).ymd}`;
}

/** 오늘(KST) 그 학생에게 보낸 선생님 메시지 수 */
export function countDailyMessages(messages = [], uid = '', now = Date.now()) {
  const today = kstClock(now).ymd;
  return (Array.isArray(messages) ? messages : []).filter((m) => {
    if (!m || typeof m !== 'object') return false;
    if (str(m.student_uid) !== str(uid)) return false;
    const ts = Number(m.created_ts) || Date.parse(m.created_at || '') || 0;
    return ts > 0 && kstClock(ts).ymd === today;
  }).length;
}

/**
 * 발송 전 가드 — 학생별로 { allowed, reasons[] } 를 돌려준다.
 *   reasons: 'DAILY_LIMIT'(오늘 이미 2건) · 'DUPLICATE'(같은 dedup_key 이미 발송/보류)
 * @returns {{ quiet:boolean, releaseAt:number|null, allowed:object[], blocked:Array<{uid:string,name:string,reasons:string[]}>, perUid:Object }}
 */
export function checkNotifyGuard({ recipients = [], messages = [], held = [], trigger = '', now = Date.now() } = {}) {
  const quiet = isQuietHours(now);
  const releaseAt = quietReleaseMs(now);
  const perUid = {};
  const allowed = [];
  const blocked = [];
  const heldKeys = new Set((Array.isArray(held) ? held : []).map((h) => str(h && h.dedupKey)).filter(Boolean));
  for (const s of Array.isArray(recipients) ? recipients : []) {
    const uid = str(s && s.uid);
    if (!uid) continue;
    const reasons = [];
    const dedupKey = buildDedupKey({ trigger, uid, now });
    if (countDailyMessages(messages, uid, now) >= MAX_DAILY_PER_STUDENT) reasons.push('DAILY_LIMIT');
    if (dedupKey) {
      const sent = (Array.isArray(messages) ? messages : []).some((m) => m && str(m.dedup_key) === dedupKey);
      if (sent || heldKeys.has(dedupKey)) reasons.push('DUPLICATE');
    }
    perUid[uid] = { allowed: reasons.length === 0, reasons, dedupKey, dailyCount: countDailyMessages(messages, uid, now) };
    if (reasons.length === 0) allowed.push(s);
    else blocked.push({ uid, name: str(s.name), reasons });
  }
  return { quiet, releaseAt, allowed, blocked, perUid };
}

export const GUARD_REASON_LABEL = {
  DAILY_LIMIT: '오늘 이미 2건 보냄 (1일 최대 2건)',
  DUPLICATE: '오늘 같은 알림을 이미 보냄 (dedup_key 중복)',
};

/* ───────────────────────────── 학생 카드 빠른 액션 ───────────────────────────── */

export const STUDENT_WEBZINE_URL = 'https://malmoonclick.com/#/textbooks';

export const QUICK_ACTIONS = [
  { key: 'remind', label: '독려 톡', emoji: '📣', trigger: 'REMIND_TALK', tone: 'indigo' },
  { key: 'care', label: '케어 톡', emoji: '🤝', trigger: 'CARE_TALK', tone: 'amber' },
  { key: 'webzine', label: '웹진 링크', emoji: '📚', trigger: 'WEBZINE_LINK', tone: 'teal' },
];

/** 빠른 액션별 한국어 본문 템플릿 (학생 언어로 자동 번역되어 발송됨) */
export function quickActionBody(actionKey, student = {}) {
  const name = str(student.name) || '학생';
  const week = Number(student.week) || 1;
  if (actionKey === 'remind') {
    return `${name}님, 이번 주 ${week}주차 숙제가 아직 남아 있어요! 오늘 15분만 투자해서 불빛을 켜 볼까요? 💪`;
  }
  if (actionKey === 'care') {
    return `${name}님, 3일째 소식이 없어요! 선생님과 하나 쌤이 기다리고 있어요. 오늘 5분만 들어와 볼까요?`;
  }
  if (actionKey === 'webzine') {
    return `${name}님, 틀린 문제는 카드형 웹진으로 1분 만에 정리해 봐요! 📚 ${STUDENT_WEBZINE_URL}`;
  }
  return '';
}

export function quickActionByKey(key) {
  return QUICK_ACTIONS.find((a) => a.key === key) || null;
}

/* ───────────────────────────── 보류(방해금지 시간) 저장소 ───────────────────────────── */

export const HELD_STORAGE_KEY = 'kct.held_notifications.v1';

export function readHeld(storage) {
  try {
    const raw = storage && storage.getItem(HELD_STORAGE_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch { return []; }
}

export function writeHeld(storage, list) {
  try { storage && storage.setItem(HELD_STORAGE_KEY, JSON.stringify(Array.isArray(list) ? list : [])); } catch { /* noop */ }
  return Array.isArray(list) ? list : [];
}

export const PENALTY_REASON_PRESETS = ['숙제 미제출', '3일 미접속', '오답 복습 안 함', '목요일 수업 무단 불참'];

/* ───────────────────────────── 학생이 먼저 보낸 대화(direct 스레드) ─────────────────────────────
 * 선생님 메시지(student_messages)가 없어도 학생이 먼저 보낸 메시지(student_message_replies ·
 * message_id = direct_<uid>)가 선생님 인박스에 보이도록, 학생별 요약 행(map)에 반영한다.
 *   · map: uid → { messages, lastTs, lastText, lastKind, unconfirmed, pendingReply }
 *   · messageIds: 이미 있는 student_messages 문서 id (거기 붙은 일반 답장은 기존 경로가 처리)
 */
export function applyDirectRepliesToSummaries(map, replies = [], messageIds = []) {
  if (!(map instanceof Map)) return map;
  const ids = messageIds instanceof Set ? messageIds : new Set(messageIds || []);
  const tsOf = (r) => Number(r && r.created_ts) || Date.parse((r && r.created_at) || '') || 0;
  const byUid = new Map();
  for (const r of Array.isArray(replies) ? replies : []) {
    if (!r || !isDirectThreadReply(r)) continue;
    if (ids.has(r.message_id)) continue;
    const uid = str(r.student_uid);
    if (!map.has(uid)) continue;
    if (!byUid.has(uid)) byUid.set(uid, []);
    byUid.get(uid).push(r);
  }
  for (const [uid, list] of byUid) {
    const hit = map.get(uid);
    for (const r of list) {
      const ts = tsOf(r);
      if (ts > (Number(hit.lastTs) || 0)) {
        hit.lastTs = ts;
        if (r.from_role === 'teacher') {
          hit.lastKind = 'text';
          hit.lastText = `↩️ ${r.text_ko || ''}`;
        } else {
          hit.lastKind = 'student_reply';
          hit.lastText = `💬 ${r.text_ko || r.text_original || ''}`;
        }
      }
    }
    const students = list.filter((r) => r.from_role !== 'teacher').sort((a, b) => tsOf(b) - tsOf(a));
    const teachers = list.filter((r) => r.from_role === 'teacher').sort((a, b) => tsOf(b) - tsOf(a));
    const lastStudent = students[0];
    const lastTeacher = teachers[0];
    const directPending = !!(lastStudent && (!lastTeacher || tsOf(lastStudent) > tsOf(lastTeacher)));
    if (directPending) hit.pendingReply = true;
    // 선생님 메시지가 아직 없는 학생이면 direct 스레드가 유일한 대화 → 선생님이 답장하면 답장 대기 해제
    else if (!hit.messages || hit.messages.length === 0) hit.pendingReply = false;
    hit.directThread = true;
    hit.directCount = list.length;
  }
  return map;
}
