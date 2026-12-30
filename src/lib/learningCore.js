/**
 * 📊 코리언클릭 톡 — 「학습 현황」 탭 순수 집계 엔진 (v1.0.8 · ₩0 · 읽기 전용)
 *
 *   · 원천 ① playon-academy Firestore `student_history/{key}` (5대 앱 공용 통합 이력 · 공개 읽기)
 *   · 원천 ② korean-click-flow `recruit_applications_2027` (2027 접수 명단 · 반배정)
 *   · 이 파일은 네트워크·Firestore·React 없이 계산만 한다(단위 테스트 대상).
 *   · 가짜 숫자를 만들지 않는다 — 기록이 없으면 0 / '측정 중' 그대로 보여 준다.
 *   · 테스트 키(c_lingolive* · c_test* · c_qa* · c_demo* · c_sample*)는 연구 엔진과 같은 규칙으로 제외.
 */
import { gameLabelOf as baseGameLabelOf } from './unifiedGameLabels.js';

export const HISTORY_PROJECT = 'playon-academy';
export const HISTORY_API_KEY = 'AIzaSyC9HzfiqS21HlJfK31lkr7YpIV4HLUTMqQ';
export const HISTORY_COLLECTION = 'student_history';

export const TEST_KEY_RE = /^c_(lingolive|test|qa|demo|sample)/i;
export function isTestKey(key) {
  return !!key && TEST_KEY_RE.test(String(key));
}

export const CLASS_LABEL = { BEGINNER: '초급', INTERMEDIATE: '중급' };

/* ───────────────────────── SHA-256 (동기 · 순수 JS) ─────────────────────────
   korean-click-flow unifiedHistory.js 와 **같은 해시** — 이메일 → student_history 키(e_…) */
const SHA_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

export function sha256Hex(str) {
  const s = String(str);
  const bytes = [];
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    if (c < 0x80) bytes.push(c);
    else if (c < 0x800) { bytes.push(0xc0 | (c >> 6), 0x80 | (c & 63)); }
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      const c2 = s.charCodeAt(++i);
      const cp = 0x10000 + ((c - 0xd800) << 10) + (c2 - 0xdc00);
      bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
    } else { bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63)); }
  }
  const bitLen = bytes.length * 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  const hi = Math.floor(bitLen / 0x100000000);
  const lo = bitLen >>> 0;
  bytes.push((hi >>> 24) & 255, (hi >>> 16) & 255, (hi >>> 8) & 255, hi & 255);
  bytes.push((lo >>> 24) & 255, (lo >>> 16) & 255, (lo >>> 8) & 255, lo & 255);
  const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const W = new Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < bytes.length; off += 64) {
    for (let i = 0; i < 16; i += 1) {
      W[i] = ((bytes[off + i * 4] << 24) | (bytes[off + i * 4 + 1] << 16) | (bytes[off + i * 4 + 2] << 8) | bytes[off + i * 4 + 3]) | 0;
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3);
      const s1 = rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) | 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + SHA_K[i] + W[i]) | 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
    H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
  }
  return H.map((x) => (x >>> 0).toString(16).padStart(8, '0')).join('');
}

export function cleanEmail(e) {
  return String(e || '').trim().toLowerCase();
}

/** 이메일 → student_history 키 (`e_` + sha256('unified-history-v1:' + 소문자 이메일) 앞 32자) */
export function emailToKey(email) {
  const e = cleanEmail(email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return '';
  return `e_${sha256Hex(`unified-history-v1:${e}`).slice(0, 32)}`;
}

/* ───────────────────────── 날짜 (KST) ───────────────────────── */
const DAY_MS = 86400000;
const KST = 9 * 3600 * 1000;

/** ms → KST 날짜 문자열 YYYY-MM-DD */
export function kstDayOf(ms = Date.now()) {
  const n = Number(ms);
  if (!Number.isFinite(n)) return '';
  const d = new Date(n + KST);
  const p = (x) => String(x).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
}

export function kstDayOfIso(iso) {
  const ms = Date.parse(String(iso || ''));
  return Number.isFinite(ms) ? kstDayOf(ms) : '';
}

/** ISO → KST "12.31 04:23" (학습 현황 최근 접속 표시용) */
export function formatKstShort(iso) {
  const ms = typeof iso === 'number' ? iso : Date.parse(String(iso || ''));
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms + KST);
  const p = (x) => String(x).padStart(2, '0');
  return `${p(d.getUTCMonth() + 1)}.${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

function dayMs(dayStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dayStr || ''));
  if (!m) return NaN;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

/** ISO/ms → 오늘(KST)까지 며칠 지났나 (없으면 null) */
export function daysSinceKst(isoOrMs, nowMs = Date.now()) {
  const ms = typeof isoOrMs === 'number' ? isoOrMs : Date.parse(String(isoOrMs || ''));
  if (!Number.isFinite(ms)) return null;
  const a = dayMs(kstDayOf(ms));
  const b = dayMs(kstDayOf(nowMs));
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.round((b - a) / DAY_MS));
}

/** 반(초급/중급) 표기 정규화 — korean-click-flow normalizeClassId 와 같은 규칙 */
export function normalizeClassId(value) {
  const s = String(value || '').trim().toUpperCase();
  if (!s) return '';
  if (s.includes('INT') || s.includes('중급') || s.startsWith('B1') || s.startsWith('B2')) return 'INTERMEDIATE';
  if (s.includes('BEG') || s.includes('초급') || s.startsWith('A1') || s.startsWith('A2')) return 'BEGINNER';
  return '';
}

/* ───────────────────────── 게임 · 앱 분류 ───────────────────────── */
export const appGameLabelOf = baseGameLabelOf;

export const APP_BUCKETS = [
  { id: 'battlelingo', label: '배틀링고', emoji: '⚔️' },
  { id: 'malmun', label: '말문클릭', emoji: '💬' },
  { id: 'readclick', label: '읽기클릭', emoji: '📖' },
  { id: 'younggo', label: '영고', emoji: '🎓' },
  { id: 'escape', label: '방탈출', emoji: '🚪' },
  { id: 'other', label: '기타', emoji: '🎯' },
];

/** 세션 → 인기 막대 5개+기타 버킷 (방탈출은 배틀링고 안의 게임이지만 따로 센다) */
export function appBucketOf(session) {
  const site = String(session?.site || '').toLowerCase();
  const game = String(session?.game || '').toLowerCase();
  if (game.includes('escape') || site === 'escape') return 'escape';
  if (site === 'battlelingo' || site === 'battlelingo-gh') return 'battlelingo';
  if (site === 'malmun' || site === 'malmunclick') return 'malmun';
  if (site === 'readclick') return 'readclick';
  if (site === 'younggo') return 'younggo';
  return 'other';
}

/** 세션 1건 정규화 — 기록이 깨져 있어도 절대 throw 하지 않는다 */
export function normalizeSession(s) {
  if (!s || typeof s !== 'object') return null;
  const at = String(s.at || '');
  const ms = Date.parse(at);
  const accNum = Number(s.acc != null ? s.acc : s.accuracy);
  const totalNum = Number(s.total != null ? s.total : s.items);
  const scoreNum = Number(s.score);
  const minNum = Number(s.min != null ? s.min : s.minutes);
  return {
    at,
    ms: Number.isFinite(ms) ? ms : 0,
    d: String(s.d || (Number.isFinite(ms) ? kstDayOf(ms) : '')),
    site: String(s.site || ''),
    game: String(s.game || ''),
    acc: Number.isFinite(accNum) ? Math.max(0, Math.min(100, accNum)) : null,
    total: Number.isFinite(totalNum) ? Math.max(0, Math.round(totalNum)) : 0,
    score: Number.isFinite(scoreNum) ? Math.max(0, Math.round(scoreNum)) : 0,
    min: Number.isFinite(minNum) ? Math.max(0, Math.round(minNum)) : 0,
  };
}

/** 가중 정확도(문제 수 가중 · 최소 가중치 1) — 기록 없으면 null */
export function weightedAcc(sessions = []) {
  let sum = 0;
  let w = 0;
  for (const s of sessions || []) {
    if (!s || s.acc == null || !Number.isFinite(Number(s.acc))) continue;
    const weight = Math.max(1, Number(s.total) || 0);
    sum += Number(s.acc) * weight;
    w += weight;
  }
  return w > 0 ? Math.round((sum / w) * 10) / 10 : null;
}

/** 같은 학생의 지원서 여러 개 중 하나 고르기 — 반려 아닌 것 우선, 그다음 최신 */
function pickApplication(list) {
  const arr = (list || []).slice().sort((a, b) => String(b.created_date || b.updated_at || '').localeCompare(String(a.created_date || a.updated_at || '')));
  return arr.find((a) => String(a.status || '') !== 'rejected') || arr[0] || null;
}

/** 지원서 → 반(초급/중급): placement.class_id → class_id → korean_level */
function classIdOfApplication(app) {
  return normalizeClassId(
    (app && app.placement && app.placement.class_id)
    || (app && app.class_id)
    || (app && app.korean_level)
    || '',
  );
}

/** 날짜별 정확도·판수 시리즈 (오래된 날 → 최신 날) */
export function dailySeries(sessions = []) {
  const byDay = new Map();
  for (const s of sessions || []) {
    if (!s) continue;
    const day = s.d || (s.ms ? kstDayOf(s.ms) : '');
    if (!day) continue;
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push(s);
  }
  return [...byDay.entries()]
    .map(([d, list]) => ({
      d,
      count: list.length,
      acc: weightedAcc(list),
      score: list.reduce((a, x) => a + (Number(x.score) || 0), 0),
    }))
    .filter((x) => x.acc != null)
    .sort((a, b) => a.d.localeCompare(b.d));
}

/**
 * 학생별 학습 현황 행 만들기
 * @param {object} src { applications, historyDocs, nowMs }
 * @returns {{rows: object[], meta: object}}
 */
export function buildLearningRows({ applications = [], historyDocs = [], nowMs = Date.now() } = {}) {
  const now = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();

  /* 1) student_history — 테스트 키 제외 · 키별 */
  const histByKey = new Map();
  let testKeyCount = 0;
  let allRealSessions = 0;
  for (const doc of historyDocs || []) {
    if (!doc || typeof doc !== 'object') continue;
    const key = String(doc.key || doc.__id || doc._id || '').trim();
    if (!key) continue;
    if (isTestKey(key)) { testKeyCount += 1; continue; }
    histByKey.set(key, doc);
    allRealSessions += Array.isArray(doc.sessions) ? doc.sessions.length : 0;
  }

  /* 2) 접수판 — 이메일 해시 키로 묶고, 반려 아닌 지원서만 학생 명단에 넣는다 */
  const appsByKey = new Map();
  for (const app of applications || []) {
    if (!app || typeof app !== 'object') continue;
    const key = emailToKey(app.owner_email || app.email);
    if (!key) continue;
    if (!appsByKey.has(key)) appsByKey.set(key, []);
    appsByKey.get(key).push(app);
  }

  const rows = [];
  for (const [key, list] of appsByKey.entries()) {
    const app = pickApplication(list);
    if (!app) continue;
    if (String(app.status || '') === 'rejected') continue;

    const hist = histByKey.get(key) || null;
    const sessions = (Array.isArray(hist?.sessions) ? hist.sessions : [])
      .map(normalizeSession)
      .filter(Boolean)
      .sort((a, b) => (a.ms - b.ms));

    const email = cleanEmail(app.email || app.owner_email);
    const name = String(app.name || (email ? email.split('@')[0] : '') || key.slice(0, 8)).trim();
    const classId = classIdOfApplication(app);
    const classLabel = CLASS_LABEL[classId] || '미배정';

    const today = kstDayOf(now);
    const cutoff7 = now - 7 * DAY_MS;
    const todaySessions = sessions.filter((s) => (s.d || (s.ms ? kstDayOf(s.ms) : '')) === today);
    const recent = sessions.filter((s) => s.ms > cutoff7);
    const earlier = sessions.filter((s) => s.ms > 0 && s.ms <= cutoff7);

    const accAll = weightedAcc(sessions);
    const todayAcc = weightedAcc(todaySessions);
    const recentAcc = weightedAcc(recent);
    const prevAcc = weightedAcc(earlier);
    const improved = recentAcc != null && prevAcc != null && recentAcc > prevAcc + 0.5;
    const deltaPp = recentAcc != null && prevAcc != null ? Math.round((recentAcc - prevAcc) * 10) / 10 : null;

    // 가장 많이 한 게임
    const gameCounts = new Map();
    for (const s of sessions) {
      if (!s.game) continue;
      gameCounts.set(s.game, (gameCounts.get(s.game) || 0) + 1);
    }
    let topGame = null;
    for (const [g, c] of gameCounts.entries()) {
      if (!topGame || c > topGame.count) topGame = { id: g, label: appGameLabelOf(g), count: c };
    }

    let lastAt = '';
    let lastMs = 0;
    for (const s of sessions) {
      if (s.ms >= lastMs) { lastMs = s.ms; lastAt = s.at || lastAt; }
    }
    const lastDay = lastAt ? kstDayOf(lastMs) : '';
    const daysSince = lastAt ? daysSinceKst(lastMs, now) : null;
    const inactive = !lastAt || daysSince == null || daysSince >= 3;

    rows.push({
      key,
      uid: String(app.owner_user_id || app.user_id || '').trim(),
      name,
      email,
      appCode: String(app.app_code || ''),
      classId,
      classLabel,
      total: sessions.length,
      todayCount: todaySessions.length,
      todayAcc,
      accAll,
      recentAcc,
      prevAcc,
      improved,
      deltaPp,
      topGame,
      lastAt,
      lastMs,
      lastDay,
      daysSince,
      inactive,
      sessions,
      days: dailySeries(sessions),
    });
  }

  rows.sort((a, b) => (b.total - a.total) || String(a.name).localeCompare(String(b.name), 'ko'));

  const today = kstDayOf(now);
  const meta = {
    nowMs: now,
    today,
    studentCount: rows.length,
    todayStudents: rows.filter((r) => r.todayCount > 0).length,
    totalSessions: rows.reduce((a, r) => a + r.total, 0),
    improvedStudents: rows.filter((r) => r.improved).length,
    measuredStudents: rows.filter((r) => r.recentAcc != null && r.prevAcc != null).length,
    allRealSessions,
    historyDocCount: histByKey.size,
    testKeyCount,
  };
  return { rows, meta };
}

/** 초급/중급 필터 — 'all' | 'beginner' | 'intermediate' */
export function filterRowsByClass(rows = [], filter = 'all') {
  if (filter === 'beginner') return (rows || []).filter((r) => r.classId === 'BEGINNER');
  if (filter === 'intermediate') return (rows || []).filter((r) => r.classId === 'INTERMEDIATE');
  return rows || [];
}

/** 인기 게임(앱) 막대 — 배틀링고·말문클릭·읽기클릭·영고·방탈출 (+기타) 비중 */
export function gamePopularity(rows = []) {
  const counts = new Map(APP_BUCKETS.map((b) => [b.id, 0]));
  let total = 0;
  for (const r of rows || []) {
    for (const s of r.sessions || []) {
      const bucket = appBucketOf(s);
      counts.set(bucket, (counts.get(bucket) || 0) + 1);
      total += 1;
    }
  }
  const list = APP_BUCKETS.map((b) => {
    const count = counts.get(b.id) || 0;
    return { ...b, count, pct: total > 0 ? Math.round((count / total) * 100) : 0 };
  }).filter((b) => b.id !== 'other' || b.count > 0);
  return { list, total };
}

/** 학생 꺾은선 그래프 — 날짜별 정확도 · 변화량(첫날 → 마지막 날) */
export function studentTrend(row) {
  const days = Array.isArray(row?.days) ? row.days : [];
  if (!days.length) return { status: 'none', days: [], deltaPp: null, label: '기록 없음' };
  const first = days[0];
  const last = days[days.length - 1];
  if (days.length < 2) {
    return { status: 'single', days, deltaPp: null, label: '측정 중' };
  }
  const deltaPp = Math.round((last.acc - first.acc) * 10) / 10;
  return { status: 'ok', days, deltaPp, label: deltaPp > 0 ? `↑ +${deltaPp}%` : deltaPp < 0 ? `↓ ${deltaPp}%` : '변화 없음' };
}

/** 👏 칭찬 톡 초안 (한국어 · 선생님이 편집 후 보내기) */
export function praiseDraft(row) {
  const name = String(row?.name || '학생');
  if (row?.todayCount > 0) {
    const acc = row.todayAcc != null ? ` · 정확도 ${Math.round(row.todayAcc)}%` : '';
    return `${name}님, 오늘 ${row.todayCount}판이나 풀었어요!${acc} 정말 잘하고 있어요 👏 이 기세로 계속 가요!`;
  }
  if (row?.total > 0) {
    const acc = row.accAll != null ? ` · 정확도 ${Math.round(row.accAll)}%` : '';
    return `${name}님, 지금까지 ${row.total}판${acc}! 정말 잘하고 있어요 👏 오늘도 한 판 해볼까요?`;
  }
  return `${name}님, 코리언클릭 톡에서 만나서 반가워요 😊 오늘부터 한국어 재밌게 같이 배워요!`;
}

/** 📢 격려 톡 초안 (한국어 · 선생님이 편집 후 보내기) */
export function cheerDraft(row) {
  const name = String(row?.name || '학생');
  if (row?.inactive) {
    return `${name}님, 요즘 안 보여서 궁금해요 😊 오늘 짧게 1판만 해볼까요? 선생님이 응원할게요!`;
  }
  if (row?.accAll != null && row.accAll < 60) {
    return `${name}님, 조금만 더 하면 금방 늘어요! 오늘 5분만 연습해 봐요 💪`;
  }
  return `${name}님, 오늘도 화이팅이에요! 조금만 더 힘내요 💪`;
}
