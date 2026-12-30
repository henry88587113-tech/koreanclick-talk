import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  ROOM_GAMES, ROOM_MODES, DEFAULT_ROOM_MODE,
  roomGameOf, roomModeOf, randomRoomCode,
  battleJoinUrl, battleBroadcastUrl, battleEscapeUrl, battleRoomsUrl,
  roomTitleOf, buildMatchRoom, roomEntryOf, lobbyEntryOf,
  toFsValue, fieldsOf, createBattleRoom, __resetBattleRoomCache,
} from '../src/lib/battleRoom.js';
import {
  GAME_CARD_TYPE, buildGameRoomCardMessage, isGameRoomCard, buildGroupMessage,
} from '../src/lib/groupRoomsCore.js';

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

describe('🎮 게임 고르기 · 딥링크 URL · 코드', () => {
  it('게임 4개 — 빈칸 · 티키타카 · 타이핑(자동 생성) + 방탈출(딥링크)', () => {
    expect(ROOM_GAMES.map((g) => g.id)).toEqual(['fill-blank', 'tikkitaka', 'typing', 'escape']);
    expect(ROOM_GAMES.map((g) => g.label)).toEqual(['빈칸', '티키타카', '타이핑', '방탈출']);
    expect(roomGameOf('typing').auto).toBe(true);
    expect(roomGameOf('escape').auto).toBe(false);
    expect(roomGameOf('nope')).toBeNull();
  });

  it('인원 — 1:1 · 2:2 · 3:3 (기본 3:3 = 6명까지)', () => {
    expect(ROOM_MODES.map((m) => m.id)).toEqual(['1v1', '2v2', '3v3']);
    expect(DEFAULT_ROOM_MODE).toBe('3v3');
    expect(roomModeOf('nope').id).toBe('3v3');
    expect(roomModeOf('1v1').teamSize).toBe(1);
  });

  it('방 코드 — 6자리 · 헷갈리는 O·0·I·1 없는 알파벳', () => {
    expect(randomRoomCode(() => 0)).toBe('AAAAAA');
    const code = randomRoomCode();
    expect(code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);
    expect(code).not.toMatch(/[O0I1]/);
  });

  it('딥링크 URL — 입장(방) · 중계(?code=) · 방탈출 · 방 만들기', () => {
    expect(battleJoinUrl('abc123')).toBe('https://battlelingo.com/rooms/ABC123');
    expect(battleBroadcastUrl('abc123')).toBe('https://battlelingo.com/broadcast?code=ABC123');
    expect(battleEscapeUrl()).toBe('https://battlelingo.com/escape');
    expect(battleRoomsUrl()).toBe('https://battlelingo.com/korean-battle/rooms');
  });
});

describe('🎮 buildMatchRoom — battlelingo-app createRoomFor 와 같은 필드 규격', () => {
  const NOW = Date.parse('2026-12-31T00:00:00+09:00');
  const room = buildMatchRoom({
    id: 'abc123', code: 'q7x2k9', gameId: 'typing', mode: '3v3',
    title: roomTitleOf({ gameLabel: '타이핑', now: NOW }), hostEmail: 'Henry@Gmail.com', hostName: '성헌 선생님', now: NOW,
  });

  it('방 기록 — 대기 상태 · 한국어 · 단판 · 게임 id · 호스트가 RED', () => {
    expect(room.code).toBe('Q7X2K9');
    expect(room.title).toBe('🎮 코리언클릭 수업 12/31 · 타이핑');
    expect(room.mode).toBe('3v3');
    expect(room.team_size).toBe(3);
    expect(room.format).toBe('single');
    expect(room.language).toBe('ko');
    expect(room.status).toBe('waiting');
    expect(room.game_type).toBe('typing');
    expect(room.difficulty).toBe('all');
    expect(room.questions_per_game).toBe(8);
    expect(room.host_email).toBe('henry@gmail.com');
    expect(room.host_name).toBe('성헌 선생님');
    expect(room.red_names).toEqual(['성헌 선생님']);
    expect(room.red_emails).toEqual(['henry@gmail.com']);
    expect(room.blue_names).toEqual([]);
    expect(room.red_score).toBe(0);
    expect(room.blue_score).toBe(0);
    expect(room.relay_games).toEqual(['typing', 'sentence-order', 'fill-blank', 'verb-typing', 'listening']);
    expect(room.created_by).toBe('henry@gmail.com');
    expect(room.created_date).toBe(new Date(NOW).toISOString());
  });

  it('실시간 방(_rt/rooms) · 로비(_rt/lobby) 문서 규격', () => {
    const re = roomEntryOf(room, NOW);
    expect(re).toMatchObject({ code: 'Q7X2K9', status: 'waiting', phase: 'waiting', teamSize: 3, maxPlayers: 6, gameId: 'typing', redScore: 0, blueScore: 0 });
    expect(re.players).toEqual({});
    expect(re.updatedAt).toBe(NOW);
    const le = lobbyEntryOf(room, NOW);
    expect(le).toMatchObject({ code: 'Q7X2K9', status: 'waiting', mode: '3v3', teamSize: 3, maxPlayers: 6, playersCount: 0, hostEmail: 'henry@gmail.com', gameType: 'typing' });
    expect(le.relayGames).toHaveLength(5);
  });

  it('Firestore REST 값 변환', () => {
    expect(toFsValue('a')).toEqual({ stringValue: 'a' });
    expect(toFsValue(3)).toEqual({ integerValue: '3' });
    expect(toFsValue(1.5)).toEqual({ doubleValue: 1.5 });
    expect(toFsValue(true)).toEqual({ booleanValue: true });
    expect(toFsValue(null)).toEqual({ nullValue: null });
    expect(toFsValue(['x'])).toEqual({ arrayValue: { values: [{ stringValue: 'x' }] } });
    expect(fieldsOf({ a: 1, b: undefined, c: 'x' })).toEqual({ a: { integerValue: '1' }, c: { stringValue: 'x' } });
  });
});

/* ───────── 모의 fetch 로 createBattleRoom 검증 ───────── */
const B64 = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function mockFetch({ taken = [], failStep = '' } = {}) {
  const calls = [];
  const fetchImpl = async (url, opts = {}) => {
    const method = opts.method || 'GET';
    const body = opts.body ? JSON.parse(opts.body) : null;
    calls.push({ url, method, body, auth: opts.headers?.Authorization || '' });
    if (url.includes('identitytoolkit')) {
      if (failStep === 'auth') return { ok: false, status: 403, json: async () => ({}) };
      return { ok: true, json: async () => ({ idToken: 'anon-token-1', expiresIn: '3600' }) };
    }
    if (url.includes(':runQuery')) {
      const c = body.structuredQuery.where.fieldFilter.value.stringValue;
      return { ok: true, json: async () => (taken.includes(c) ? [{ document: { name: 'x' } }] : [{}]) };
    }
    if (url.includes('/MatchRoom?')) {
      if (failStep === 'matchroom') return { ok: false, status: 403, json: async () => ({}) };
      return { ok: true, status: 200, json: async () => ({ name: 'ok' }) };
    }
    if (url.includes('/_rt/')) return { ok: true, status: 200, json: async () => ({ name: 'ok' }) };
    return { ok: false, status: 404, json: async () => ({}) };
  };
  return { fetchImpl, calls };
}

describe('🎮 createBattleRoom — 배틀링고에 실제 매치룸 자동 생성', () => {
  beforeEach(() => __resetBattleRoomCache());

  it('익명 로그인 → 코드 중복 확인 → MatchRoom + _rt 방·로비 2개 → 방 코드·링크 반환', async () => {
    const { fetchImpl, calls } = mockFetch();
    const seq = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6]; // 결정적 코드
    let j = 0;
    const seqRand = () => seq[j++ % seq.length];
    const expectedCode = randomRoomCode(seqRand); // 같은 시퀀스 6개 → 같은 코드
    j = 0;
    const rand = () => seq[j++ % seq.length];
    const res = await createBattleRoom({ gameId: 'typing', mode: '3v3', teacher: { email: 'henry88587113@gmail.com', full_name: '성헌 선생님' }, now: 1798646400000, fetchImpl, rand });
    expect(res.ok).toBe(true);
    const code = expectedCode;
    expect(res.code).toBe(code);
    expect(res.gameId).toBe('typing');
    expect(res.gameLabel).toBe('타이핑');
    expect(res.modeLabel).toBe('3:3');
    expect(res.joinUrl).toBe(`https://battlelingo.com/rooms/${code}`);
    expect(res.broadcastUrl).toBe(`https://battlelingo.com/broadcast?code=${code}`);
    expect(res.rtOk).toBe(true);
    const urls = calls.map((c) => c.url);
    expect(urls[0]).toContain('identitytoolkit.googleapis.com/v1/accounts:signUp');
    expect(calls.some((c) => c.url.includes(':runQuery') && c.method === 'POST')).toBe(true);
    const create = calls.find((c) => c.method === 'POST' && c.url.includes('/MatchRoom?documentId='));
    expect(create.body.fields.code.stringValue).toBe(code);
    expect(create.body.fields.game_type.stringValue).toBe('typing');
    expect(create.body.fields.status.stringValue).toBe('waiting');
    expect(create.body.fields.host_email.stringValue).toBe('henry88587113@gmail.com');
    expect(create.auth).toBe('Bearer anon-token-1');
    const rts = calls.filter((c) => c.method === 'PATCH' && c.url.includes('/_rt/'));
    expect(rts).toHaveLength(2);
    expect(rts[0].url).toContain(`_rt/arenaV5%2Frooms%2F${code}`);
    expect(rts[1].url).toContain(`_rt/arenaV5%2Flobby%2F${code}`);
    expect(rts[0].body.fields.p.stringValue).toBe(`arenaV5%2Frooms%2F${code}`);
    expect(rts[0].body.fields.v.mapValue.fields.players.mapValue.fields).toEqual({});
    expect(rts[1].body.fields.v.mapValue.fields.playersCount.integerValue).toBe('0');
  });

  it('코드가 이미 있으면 다음 코드로 다시 시도', async () => {
    // rand 시퀀스: 첫 후보는 항상 'A...' 가 아닌 결정적 값 — 미리 계산
    let i = 0;
    const seq = [0, 0, 0.5];
    const seqRand = () => { const v = seq[i] ?? 0; i += 1; return v; };
    const first = randomRoomCode(seqRand); // 첫 후보 코드(미리 계산)
    i = 0;
    const { fetchImpl, calls } = mockFetch({ taken: [first] });
    const res = await createBattleRoom({ gameId: 'fill-blank', fetchImpl, rand: seqRand, now: 1798646400000 });
    expect(res.ok).toBe(true);
    expect(res.code).not.toBe(first);
    expect(calls.filter((c) => c.url.includes(':runQuery')).length).toBeGreaterThanOrEqual(2);
    expect(res.gameLabel).toBe('빈칸');
  });

  it('방탈출은 자동 생성하지 않고 딥링크로 안내(needs_deeplink)', async () => {
    const { fetchImpl, calls } = mockFetch();
    const res = await createBattleRoom({ gameId: 'escape', fetchImpl });
    expect(res.ok).toBe(false);
    expect(res.needsDeeplink).toBe(true);
    expect(res.deepLink).toBe('https://battlelingo.com/escape');
    expect(calls).toHaveLength(0);
  });

  it('익명 로그인이 막히면 ok:false (거짓 성공 없음)', async () => {
    const { fetchImpl } = mockFetch({ failStep: 'auth' });
    const res = await createBattleRoom({ gameId: 'typing', fetchImpl });
    expect(res.ok).toBe(false);
    expect(res.reason).toContain('auth_403');
  });

  it('MatchRoom 생성 실패도 ok:false 로 정직하게', async () => {
    const { fetchImpl } = mockFetch({ failStep: 'matchroom' });
    const res = await createBattleRoom({ gameId: 'tikkitaka', fetchImpl });
    expect(res.ok).toBe(false);
    expect(res.reason).toContain('room_create_403');
  });

  it('토큰은 세션 캐시 — 두 번째 방은 익명 로그인을 다시 하지 않는다', async () => {
    const { fetchImpl, calls } = mockFetch();
    await createBattleRoom({ gameId: 'typing', fetchImpl });
    await createBattleRoom({ gameId: 'tikkitaka', fetchImpl });
    expect(calls.filter((c) => c.url.includes('identitytoolkit')).length).toBe(1);
  });
});

describe('🎮 「▶ 바로 입장」 카드 — talk_group_messages 스키마 호환', () => {
  const TEACHER = { uid: 't1', email: 'henry88587113@gmail.com', full_name: '성헌 선생님' };
  const NOW = 1798646400000;
  const msg = buildGameRoomCardMessage({
    roomId: 'global_lounge', teacher: TEACHER, gameId: 'typing', gameLabel: '타이핑', mode: '3:3',
    code: 'abc123', joinUrl: 'https://battlelingo.com/rooms/ABC123', broadcastUrl: 'https://battlelingo.com/broadcast?code=ABC123', now: NOW,
  });

  it('기존 단체방 메시지 필드(thread·message_id·from_role·deleted)를 그대로 유지', () => {
    expect(msg.thread).toBe('group');
    expect(msg.message_id).toBe('group_global_lounge');
    expect(msg.room_id).toBe('global_lounge');
    expect(msg.from_role).toBe('teacher');
    expect(msg.owner_user_id).toBe('t1');
    expect(msg.deleted).toBe(false);
    expect(msg.pinned).toBe(false);
    expect(msg.text_original).toBe(msg.text_ko);
    expect(msg.original_lang).toBe('ko');
    expect(msg.created_ts).toBe(NOW);
    // 5분 감시 check.sh 는 from_role === 'student' 만 본다 → 선생님 카드는 알림/자동응답 대상 아님
    expect(msg.from_role).not.toBe('student');
  });

  it('카드 선택 필드 — card · room_url · room_code(대문자) · game_label · broadcast_url', () => {
    expect(msg.card).toBe(GAME_CARD_TYPE);
    expect(msg.room_url).toBe('https://battlelingo.com/rooms/ABC123');
    expect(msg.room_code).toBe('ABC123');
    expect(msg.game_label).toBe('타이핑');
    expect(msg.game_id).toBe('typing');
    expect(msg.broadcast_url).toContain('broadcast?code=ABC123');
    expect(msg.text_ko).toContain('🎮 게임 방이 열렸어요!');
    expect(msg.text_ko).toContain('▶ 아래 「바로 입장」 버튼을 누르세요!');
    expect(msg.text_ko).toContain('ABC123');
    expect(isGameRoomCard(msg)).toBe(true);
    expect(isGameRoomCard({ ...msg, deleted: true })).toBe(false);
    expect(isGameRoomCard({ ...msg, card: 'other' })).toBe(false);
    expect(isGameRoomCard(buildGroupMessage({ roomId: 'global_lounge', teacher: TEACHER, role: 'teacher', textOriginal: '안녕', now: NOW }))).toBe(false);
  });

  it('방탈출 안내 카드 — 코드 없이 방탈출 링크 버튼', () => {
    const esc = buildGameRoomCardMessage({ roomId: 'global_lounge', teacher: TEACHER, gameId: 'escape', gameLabel: '방탈출', joinUrl: battleEscapeUrl(), now: NOW });
    expect(esc.room_code).toBe('');
    expect(esc.room_url).toBe('https://battlelingo.com/escape');
    expect(esc.text_ko).toContain('방탈출');
    expect(isGameRoomCard(esc)).toBe(true);
  });
});

describe('🎮 화면 — 단체방 ＋ 서랍 · 학생 ▶ 바로 입장 버튼', () => {
  it('선생님 GroupRoomsAdmin — 하단 ＋ 버튼 · GameRoomSheet 연결 · 카드 표시', () => {
    const a = read('src/components/GroupRoomsAdmin.jsx');
    expect(a).toContain('data-testid="group-admin-plus"');
    expect(a).toContain('<GameRoomSheet');
    expect(a).toContain('onCardSent={() => load(true, false)}');
    expect(a).toContain('isGameRoomCard(m)');
    expect(a).toContain('▶ 바로 입장');
    // 기존 1:1 컬렉션은 여전히 건드리지 않는다
    expect(a).not.toContain('student_messages');
    expect(a).not.toContain('student_message_replies');
  });

  it('GameRoomSheet — 서랍 → 게임 고르기 → 결과(방 코드 · 중계화면 · 입장 카드) · 방탈출 딥링크', () => {
    const s = read('src/components/GameRoomSheet.jsx');
    for (const k of [
      'data-testid="game-room-sheet"', 'data-testid="game-open-btn"', '🎮', '게임 방 열기',
      'data-testid={`game-pick-${g.id}`}', 'data-testid="game-mode-row"',
      'data-testid="game-result-code"', 'data-testid="game-result-broadcast"', 'data-testid="game-result-card"',
      'data-testid="escape-open-btn"', 'data-testid="escape-send-card-btn"',
      'data-testid="game-fallback-open"', 'createBattleRoom', 'sendGameRoomCard',
      "window.open('', '_blank')", '중계화면 열기', '▶ 바로 입장',
    ]) expect(s, k).toContain(k);
    // 자동 발송은 단체방 카드(선생님이 게임을 고른 뒤)뿐 — 1:1 학생 메시지 자동 발송 없음
    expect(s).not.toContain('student_messages');
    expect(s).not.toContain('sendTeacherMessages');
  });

  it('학생 GroupRoomsApp — 카드 말풍선에 큰 「▶ 바로 입장」 링크 버튼', () => {
    const g = read('src/components/GroupRoomsApp.jsx');
    expect(g).toContain('isGameRoomCard(m)');
    expect(g).toContain('data-testid={`game-join-btn-${id}`}');
    expect(g).toContain('▶ 바로 입장');
    expect(g).toContain('href={m.room_url}');
    expect(g).toContain('target="_blank"');
    expect(g).toContain('rel="noopener noreferrer"');
  });

  it('groupService — sendGameRoomCard 는 talk_group_messages 에만 쓴다', () => {
    const svc = read('src/lib/groupService.js');
    expect(svc).toContain('export async function sendGameRoomCard');
    expect(svc).toContain('buildGameRoomCardMessage');
    expect(svc).toContain('GROUP_COLLECTION');
  });

  it('battlelingo-app 저장소는 읽기 전용 — 이 저장소(koreanclick-talk) 안에서만 작업한다', () => {
    const room = read('src/lib/battleRoom.js');
    expect(room).toContain("BATTLE_ORIGIN = 'https://battlelingo.com'");
    expect(room).toContain("BATTLE_PROJECT = 'battlelingo-app-gh'");
    // 배틀링고 코드를 복사하지 않고 REST 로만 방을 만든다
    expect(room).not.toContain('@/');
    expect(room).toContain('identitytoolkit');
  });
});
