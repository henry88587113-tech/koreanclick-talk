/**
 * 🎮 코리언클릭 톡 → 배틀링고(battlelingo.com) 「1탭 게임 방 열기」(v1.0.8 · ₩0 · 새 서버 0)
 *
 *   배틀링고 GitHub 배포판(battlelingo-app-gh Firebase · 공개 웹 설정 · 익명 로그인)에
 *   **실제 매치룸 1개**를 만든다 — 수업 중 1탭으로.
 *     · MatchRoom/{id}           : 방 기록 (createRoomFor 와 같은 필드)
 *     · _rt/arenaV5/rooms/CODE   : 실시간 방 상태(로비·중계가 읽는 곳)
 *     · _rt/arenaV5/lobby/CODE   : 열린 방 로비 카드
 *   배틀링고 소스는 전혀 건드리지 않는다(읽기 전용으로 필드 규격만 맞춤).
 *   ⚠️ 학생이 방에 들어가려면 battlelingo.com 무료 로그인(이메일/Google)이 한 번 필요하다
 *      (배틀링고 매치룸 규칙 — 로그인 후 방으로 자동 복귀). 중계화면은 로그인 없이 볼 수 있다.
 *   · 방탈출은 맵·25문항 생성이 서버 로직이라 자동 생성하지 않고 배틀링고 방탈출 화면으로 딥링크한다.
 */
export const BATTLE_ORIGIN = 'https://battlelingo.com';
export const BATTLE_PROJECT = 'battlelingo-app-gh';
export const BATTLE_API_KEY = 'AIzaSyC8pjfIjxip0xc-PY9Dl-HSU4YHv-raXGM';
const FS_BASE = `https://firestore.googleapis.com/v1/projects/${BATTLE_PROJECT}/databases/(default)/documents`;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const RELAY_DEFAULT = ['typing', 'sentence-order', 'fill-blank', 'verb-typing', 'listening'];
const DEFAULT_QUESTIONS_PER_GAME = 8;

export const ROOM_GAMES = [
  { id: 'fill-blank', emoji: '📝', label: '빈칸', desc: '빈칸에 맞는 말 고르기', auto: true },
  { id: 'tikkitaka', emoji: '💬', label: '티키타카', desc: '상황에 맞는 대화 고르기', auto: true },
  { id: 'typing', emoji: '⌨️', label: '타이핑', desc: '문장 따라 치기', auto: true },
  { id: 'escape', emoji: '🚪', label: '방탈출', desc: '25문항 방탈출', auto: false },
];

export const ROOM_MODES = [
  { id: '1v1', label: '1:1', teamSize: 1 },
  { id: '2v2', label: '2:2', teamSize: 2 },
  { id: '3v3', label: '3:3', teamSize: 3 },
];
export const DEFAULT_ROOM_MODE = '3v3';

export function roomGameOf(id) {
  return ROOM_GAMES.find((g) => g.id === String(id || '')) || null;
}
export function roomModeOf(id) {
  return ROOM_MODES.find((m) => m.id === String(id || '')) || ROOM_MODES.find((m) => m.id === DEFAULT_ROOM_MODE);
}

export function randomRoomCode(rand = Math.random) {
  let out = '';
  for (let i = 0; i < 6; i += 1) out += CODE_ALPHABET[Math.floor((Number(rand()) || 0) * CODE_ALPHABET.length) % CODE_ALPHABET.length];
  return out;
}

export function battleJoinUrl(code) {
  return `${BATTLE_ORIGIN}/rooms/${encodeURIComponent(String(code || '').trim().toUpperCase())}`;
}
export function battleBroadcastUrl(code) {
  return `${BATTLE_ORIGIN}/broadcast?code=${encodeURIComponent(String(code || '').trim().toUpperCase())}`;
}
export function battleEscapeUrl() {
  return `${BATTLE_ORIGIN}/escape`;
}
export function battleRoomsUrl() {
  return `${BATTLE_ORIGIN}/korean-battle/rooms`;
}

export function roomTitleOf({ gameLabel = '', now = Date.now() } = {}) {
  const d = new Date(Number(now) + 9 * 3600 * 1000);
  const md = `${String(d.getUTCMonth() + 1).padStart(2, '0')}/${String(d.getUTCDate()).padStart(2, '0')}`;
  return `🎮 코리언클릭 수업 ${md} · ${gameLabel || '게임'}`;
}

/** MatchRoom 문서 — battlelingo-app `createRoomFor` 와 같은 필드 규격 */
export function buildMatchRoom({
  id, code, gameId, mode = DEFAULT_ROOM_MODE, title = '', hostEmail = '', hostName = '코리언클릭 선생님', now = Date.now(),
} = {}) {
  const m = roomModeOf(mode);
  const iso = new Date(Number(now) || Date.now()).toISOString();
  const host = String(hostEmail || '').trim().toLowerCase();
  const name = String(hostName || '코리언클릭 선생님');
  return {
    id: String(id || ''),
    code: String(code || '').toUpperCase(),
    title: String(title || ''),
    mode: m.id,
    format: 'single',
    difficulty: 'all',
    questions_per_game: DEFAULT_QUESTIONS_PER_GAME,
    language: 'ko',
    status: 'waiting',
    host_email: host,
    host_name: name,
    team_size: m.teamSize,
    red_label: 'RED TEAM',
    blue_label: 'BLUE TEAM',
    red_names: [name],
    red_emails: host ? [host] : [],
    blue_names: [],
    blue_emails: [],
    red_score: 0,
    blue_score: 0,
    round_index: 1,
    game_type: String(gameId || 'typing'),
    relay_games: RELAY_DEFAULT.slice(),
    created_date: iso,
    updated_date: iso,
    created_by: host,
  };
}

/** 실시간 방 상태(_rt/arenaV5/rooms/CODE) — battlelingo-app roomEntry 와 같은 규격 */
export function roomEntryOf(room, now = Date.now()) {
  const m = roomModeOf(room?.mode);
  const created = Date.parse(room?.created_date || '') || Number(now) || Date.now();
  return {
    code: String(room?.code || '').toUpperCase(),
    title: room?.title || '',
    language: room?.language === 'en' ? 'en' : 'ko',
    gameId: room?.game_type || '',
    mode: m.id,
    teamSize: m.teamSize,
    maxPlayers: m.teamSize * 2,
    status: 'waiting',
    currentRound: 1,
    currentQuestionIndex: 0,
    phase: 'waiting',
    timerEndsAt: 0,
    countdownEndsAt: 0,
    pendingGameId: '',
    startedAt: 0,
    startedBy: '',
    redScore: 0,
    blueScore: 0,
    submittedCount: 0,
    createdAt: created,
    updatedAt: Number(now) || Date.now(),
    players: {},
  };
}

/** 로비 카드(_rt/arenaV5/lobby/CODE) — battlelingo-app lobbyEntry 와 같은 규격 */
export function lobbyEntryOf(room, now = Date.now()) {
  const m = roomModeOf(room?.mode);
  const created = Date.parse(room?.created_date || '') || Number(now) || Date.now();
  return {
    code: String(room?.code || '').toUpperCase(),
    title: room?.title || '',
    language: room?.language === 'en' ? 'en' : 'ko',
    gameId: room?.game_type || '',
    gameType: room?.game_type || '',
    format: room?.format || 'single',
    difficulty: room?.difficulty || 'all',
    questionsPerGame: Number(room?.questions_per_game) || DEFAULT_QUESTIONS_PER_GAME,
    relayGames: Array.isArray(room?.relay_games) ? room.relay_games : RELAY_DEFAULT.slice(),
    mode: m.id,
    teamSize: m.teamSize,
    maxPlayers: m.teamSize * 2,
    playersCount: 0,
    status: 'waiting',
    hostName: room?.host_name || '',
    hostEmail: String(room?.host_email || '').toLowerCase(),
    createdAt: created,
    updatedAt: Number(now) || Date.now(),
  };
}

/* ───────────── Firestore REST 값 변환 ───────────── */
export function toFsValue(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'string') return { stringValue: v };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toFsValue) } };
  if (typeof v === 'object') {
    const fields = {};
    for (const [k, x] of Object.entries(v)) if (x !== undefined) fields[k] = toFsValue(x);
    return { mapValue: { fields } };
  }
  return { nullValue: null };
}
export function fieldsOf(obj) {
  const fields = {};
  for (const [k, v] of Object.entries(obj || {})) if (v !== undefined) fields[k] = toFsValue(v);
  return fields;
}

/* ───────────── 익명 로그인 토큰(세션 캐시) ───────────── */
let anonTokenCache = '';
let anonTokenExp = 0;
export function __resetBattleRoomCache() { anonTokenCache = ''; anonTokenExp = 0; }

async function getAnonToken(fetchImpl) {
  if (anonTokenCache && Date.now() < anonTokenExp) return anonTokenCache;
  const res = await fetchImpl(`https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${BATTLE_API_KEY}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ returnSecureToken: true }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.idToken) throw new Error(`auth_${res.status}`);
  anonTokenCache = j.idToken;
  const ttl = Math.max(300, Number(j.expiresIn) || 3600) - 300;
  anonTokenExp = Date.now() + ttl * 1000;
  return anonTokenCache;
}

function genDocId(cryptoImpl) {
  const c = cryptoImpl || (typeof globalThis !== 'undefined' ? globalThis.crypto : null);
  if (c && typeof c.getRandomValues === 'function') {
    return Array.from(c.getRandomValues(new Uint8Array(12))).map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  return Array.from({ length: 24 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
}

async function roomCodeTaken(code, token, fetchImpl) {
  const body = {
    structuredQuery: {
      from: [{ collectionId: 'MatchRoom' }],
      where: { fieldFilter: { field: { fieldPath: 'code' }, op: 'EQUAL', value: { stringValue: code } } },
      limit: 1,
    },
  };
  const res = await fetchImpl(`${FS_BASE}:runQuery?key=${BATTLE_API_KEY}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`code_check_${res.status}`);
  const j = await res.json().catch(() => []);
  return (Array.isArray(j) ? j : []).some((x) => x && x.document);
}

async function patchRtDoc(path, value, token, fetchImpl) {
  const docId = String(path).split('/').map(encodeURIComponent).join('%2F');
  const res = await fetchImpl(`${FS_BASE}/_rt/${docId}?key=${BATTLE_API_KEY}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ fields: fieldsOf({ p: docId, path, v: value, updated: new Date().toISOString() }) }),
  });
  return res.ok;
}

/**
 * 배틀링고에 실제 매치룸을 만든다.
 * @returns {Promise<{ok:boolean, code?:string, joinUrl?:string, broadcastUrl?:string, gameLabel?:string, mode?:string, reason?:string, needsDeeplink?:boolean, deepLink?:string}>}
 */
export async function createBattleRoom({
  gameId, mode = DEFAULT_ROOM_MODE, teacher = {}, title = '', now = Date.now(),
  fetchImpl = fetch, rand = Math.random, cryptoImpl = null,
} = {}) {
  const game = roomGameOf(gameId);
  if (!game) return { ok: false, reason: 'bad_game' };
  if (!game.auto) {
    return { ok: false, reason: 'needs_deeplink', needsDeeplink: true, gameId: game.id, gameLabel: game.label, deepLink: battleEscapeUrl() };
  }
  const m = roomModeOf(mode);
  try {
    const token = await getAnonToken(fetchImpl);
    let code = '';
    for (let i = 0; i < 6; i += 1) {
      const candidate = randomRoomCode(rand);
      // eslint-disable-next-line no-await-in-loop
      const taken = await roomCodeTaken(candidate, token, fetchImpl);
      if (!taken) { code = candidate; break; }
    }
    if (!code) return { ok: false, reason: 'no_code' };
    const id = genDocId(cryptoImpl);
    const roomTitle = title || roomTitleOf({ gameLabel: game.label, now });
    const room = buildMatchRoom({
      id, code, gameId: game.id, mode: m.id, title: roomTitle,
      hostEmail: teacher.email || '', hostName: teacher.full_name || teacher.name || '코리언클릭 선생님', now,
    });
    const r1 = await fetchImpl(`${FS_BASE}/MatchRoom?documentId=${id}&key=${BATTLE_API_KEY}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ fields: fieldsOf(room) }),
    });
    if (!r1.ok) return { ok: false, reason: `room_create_${r1.status}` };
    const [roomOk, lobbyOk] = await Promise.all([
      patchRtDoc(`arenaV5/rooms/${code}`, roomEntryOf(room, now), token, fetchImpl),
      patchRtDoc(`arenaV5/lobby/${code}`, lobbyEntryOf(room, now), token, fetchImpl),
    ]);
    return {
      ok: true,
      code,
      roomId: id,
      gameId: game.id,
      gameLabel: game.label,
      mode: m.id,
      modeLabel: m.label,
      title: roomTitle,
      joinUrl: battleJoinUrl(code),
      broadcastUrl: battleBroadcastUrl(code),
      rtOk: !!(roomOk && lobbyOk),
    };
  } catch (e) {
    return { ok: false, reason: String((e && e.message) || e || 'failed').slice(0, 80) };
  }
}
