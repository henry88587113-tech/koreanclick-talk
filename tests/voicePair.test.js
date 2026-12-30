import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  VOICE_CAREER_URL,
  VOICE_CALL_SECONDS,
  VOICE_EXTEND_SECONDS,
  VOICE_WAIT_TIMEOUT_MS,
  VOICE_LOBBY_TTL_MS,
  VOICE_SLOTS,
  VOICE_LEVELS,
  VOICE_ICE_SERVERS,
  VOICE_CARD_SETS,
  VOICE_REPORT_REASONS,
  kstDateKey,
  kstMinutesOfDay,
  slotStartTs,
  slotStatus,
  defaultSlot,
  lobbyKey,
  roomIdFor,
  signalDocId,
  entryFresh,
  decidePartnerRole,
  findJoinerForHost,
  hostStillWaiting,
  buddyFor,
  cardsForDate,
  cardIndexAtElapsed,
  shouldGrantExtend,
  formatClock,
  formatDuration,
  careerCardFor,
  reportReasonLabel,
  parseBlocked,
  addBlocked,
} from '../src/lib/voicePairCore.js';
import { VP_TEXT, vpText, makeVt } from '../src/lib/voicePairTranslations.js';

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

// 2026-12-30 20:05 KST = 2026-12-30T11:05:00Z
const T_2005 = Date.UTC(2026, 11, 30, 11, 5, 0);
const T_1800 = Date.UTC(2026, 11, 30, 9, 0, 0); // 18:00 KST
const T_1955 = Date.UTC(2026, 11, 30, 10, 55, 0); // 19:55 KST (20:00 타임 10분 전 = 열림)
const T_2130 = Date.UTC(2026, 11, 30, 12, 30, 0); // 21:30 KST
const T_2155 = Date.UTC(2026, 11, 30, 12, 55, 0); // 21:55 KST (22:00 타임 5분 전 = 열림)
const T_2245 = Date.UTC(2026, 11, 30, 13, 45, 0); // 22:45 KST
const T_0030 = Date.UTC(2026, 11, 29, 15, 30, 0); // 12-30 00:30 KST

describe('🎙️ 3분 보이스 짝꿍 — 시간 · 타임 (KST)', () => {
  it('KST 날짜 키 — UTC 날짜가 아니라 한국 날짜', () => {
    expect(kstDateKey(T_0030)).toBe('2026-12-30');
    expect(kstMinutesOfDay(T_0030)).toBe(30);
    expect(kstMinutesOfDay(T_2005)).toBe(20 * 60 + 5);
  });

  it('하루 2타임(20:00 · 22:00) 상태 — 진행 중 / 곧 시작 / 끝', () => {
    expect(VOICE_SLOTS).toEqual(['20:00', '22:00']);
    expect(slotStatus('20:00', T_2005)).toBe('active');
    expect(slotStatus('20:00', T_1955)).toBe('active'); // 10분 전부터 열림
    expect(slotStatus('22:00', T_1800)).toBe('upcoming');
    expect(slotStatus('20:00', T_2130)).toBe('past');
    expect(slotStatus('22:00', T_2130)).toBe('upcoming');
    expect(slotStatus('22:00', T_2155)).toBe('active');
    expect(slotStatus('22:00', T_2245)).toBe('past');
  });

  it('기본 타임 — 진행 중 → 다음 타임 → 오늘 마지막 타임', () => {
    expect(defaultSlot(T_1800)).toBe('20:00'); // 곧 시작 → 다음 타임
    expect(defaultSlot(T_1955)).toBe('20:00');
    expect(defaultSlot(T_2005)).toBe('20:00'); // 진행 중
    expect(defaultSlot(T_2130)).toBe('22:00'); // 20:00 지남 → 다음 타임
    expect(defaultSlot(T_2155)).toBe('22:00');
    expect(defaultSlot(T_2245)).toBe('22:00'); // 둘 다 지남 → 오늘 마지막 타임
  });

  it('타임 시작 시각 — KST 20:00 = 11:00 UTC', () => {
    expect(slotStartTs('20:00', T_2005)).toBe(Date.UTC(2026, 11, 30, 11, 0, 0));
    expect(slotStartTs('22:00', T_2005)).toBe(Date.UTC(2026, 11, 30, 13, 0, 0));
  });

  it('MM:SS · 남은 시간 문구', () => {
    expect(formatClock(180)).toBe('03:00');
    expect(formatClock(59)).toBe('00:59');
    expect(formatClock(0)).toBe('00:00');
    expect(formatClock(-5)).toBe('00:00');
    expect(formatDuration(2 * 3600000 + 15 * 60000)).toBe('2시간 15분');
    expect(formatDuration(45 * 60000)).toBe('45분');
  });
});

describe('🎙️ 매칭 규칙 — 같은 목표 언어 + 같은 레벨 · 하루 2타임', () => {
  it('로비 키 — 날짜_타임_목표언어_레벨', () => {
    expect(lobbyKey('20:00', 'beginner', T_2005)).toBe('2026-12-30_2000_ko_beginner');
    expect(lobbyKey('22:00', 'intermediate', T_2005)).toBe('2026-12-30_2200_ko_intermediate');
    expect(lobbyKey('20:00', 'beginner', T_2005)).not.toBe(lobbyKey('20:00', 'intermediate', T_2005));
  });

  it('방 id — 결정적(누가 계산해도 같은 방) · 교환해도 같음 · host/guest 문서 분리', () => {
    const base = lobbyKey('20:00', 'beginner', T_2005);
    const a = roomIdFor('uidA', 'uidB', base);
    const b = roomIdFor('uidB', 'uidA', base);
    expect(a).toBe(b);
    expect(a).not.toContain('/');
    expect(signalDocId(a, 'a')).toBe(`${a}__a`);
    expect(signalDocId(a, 'b')).toBe(`${a}__b`);
    expect(signalDocId(a, 'a')).not.toBe(signalDocId(a, 'b'));
  });

  it('혼자면 host · 먼저 온 학생이 있으면 guest 로 그 학생 방에 들어감', () => {
    const sk = lobbyKey('20:00', 'beginner', T_2005);
    const now = T_2005 + 1000;
    const me = { uid: 'me', joined_ts: now, slot_key: sk };
    expect(decidePartnerRole([], me, [], now).role).toBe('host');
    const earlier = { uid: 'senior', slot_key: sk, status: 'waiting', joined_ts: now - 2000 };
    const dec = decidePartnerRole([earlier, { ...me, status: 'waiting' }], me, [], now);
    expect(dec.role).toBe('guest');
    expect(dec.host.uid).toBe('senior');
    expect(dec.roomId).toBe(roomIdFor('me', 'senior', sk));
    // 같은 시각이면 uid 순서로 결정적
    const tie = decidePartnerRole([{ uid: 'aaa', slot_key: sk, status: 'waiting', joined_ts: now }], me, [], now);
    expect(tie.role).toBe('guest');
    const tie2 = decidePartnerRole([{ uid: 'zzz', slot_key: sk, status: 'waiting', joined_ts: now }], me, [], now);
    expect(tie2.role).toBe('host');
  });

  it('같은 짝이 다시 만나도 방 id 에 새 꼬리(무작위) — 지난 통화 offer/answer 재사용 방지', async () => {
    const core = await import('../src/lib/voicePairCore.js');
    const n1 = core.makeRoomNonce();
    const n2 = core.makeRoomNonce();
    expect(n1.length).toBe(6);
    expect(n1).not.toBe(n2);
    const sk = lobbyKey('20:00', 'beginner', T_2005);
    const now = T_2005 + 1000;
    const me = { uid: 'me', joined_ts: now, slot_key: sk };
    const earlier = { uid: 'senior', slot_key: sk, status: 'waiting', joined_ts: now - 2000 };
    const d1 = decidePartnerRole([earlier], me, [], now, n1);
    const d2 = decidePartnerRole([earlier], me, [], now, n2);
    expect(d1.roomId).toContain(`__${n1}`);
    expect(d1.roomId).not.toBe(d2.roomId);
    expect(d1.roomId).toBe(roomIdFor('me', 'senior', sk) + `__${n1}`);
  });

  it('다른 레벨·다른 타임·오래된 대기·이미 짝이 있는 학생은 매칭하지 않는다', () => {
    const sk = lobbyKey('20:00', 'beginner', T_2005);
    const now = T_2005 + 1000;
    const me = { uid: 'me', joined_ts: now, slot_key: sk };
    const otherLevel = { uid: 'x1', slot_key: lobbyKey('20:00', 'intermediate', T_2005), status: 'waiting', joined_ts: now - 5 };
    const otherSlot = { uid: 'x2', slot_key: lobbyKey('22:00', 'beginner', T_2005), status: 'waiting', joined_ts: now - 5 };
    const stale = { uid: 'x3', slot_key: sk, status: 'waiting', joined_ts: now - VOICE_LOBBY_TTL_MS - 1 };
    const joining = { uid: 'x4', slot_key: sk, status: 'joining', joined_ts: now - 5 };
    const hosting = { uid: 'x5', slot_key: sk, status: 'hosting', joined_ts: now - 5 };
    expect(decidePartnerRole([otherLevel, otherSlot, stale, joining, hosting], me, [], now).role).toBe('host');
    expect(entryFresh(stale, now)).toBe(false);
    expect(entryFresh({ joined_ts: now - 10 }, now)).toBe(true);
  });

  it('차단한 학생은 후보에서 빠진다', () => {
    const sk = lobbyKey('20:00', 'beginner', T_2005);
    const now = T_2005 + 1000;
    const me = { uid: 'me', joined_ts: now, slot_key: sk };
    const blocked = { uid: 'bad', slot_key: sk, status: 'waiting', joined_ts: now - 500 };
    const ok = { uid: 'good', slot_key: sk, status: 'waiting', joined_ts: now - 100 };
    expect(decidePartnerRole([blocked, ok], me, ['bad'], now).host.uid).toBe('good');
    expect(decidePartnerRole([blocked], me, ['bad'], now).role).toBe('host');
  });

  it('host — 나에게 joining 한 guest 1명(가장 먼저 온)을 고른다', () => {
    const sk = lobbyKey('20:00', 'beginner', T_2005);
    const now = T_2005 + 1000;
    const entries = [
      { uid: 'g1', status: 'joining', joining_uid: 'host1', room_id: 'r1', joined_ts: now - 100 },
      { uid: 'g2', status: 'joining', joining_uid: 'host1', room_id: 'r2', joined_ts: now - 300 },
      { uid: 'g3', status: 'joining', joining_uid: 'host2', room_id: 'r3', joined_ts: now - 400 },
    ];
    expect(findJoinerForHost(entries, 'host1', [], now).uid).toBe('g2');
    expect(findJoinerForHost(entries, 'host3', [], now)).toBe(null);
    expect(hostStillWaiting(entries, 'host1', 'r1', now)).toBe(false); // host 문서가 로비에 없음
    const lobbyHost = { uid: 'host1', status: 'hosting', room_id: 'r1', joined_ts: now - 900 };
    expect(hostStillWaiting([lobbyHost], 'host1', 'r1', now)).toBe(true);
    expect(hostStillWaiting([lobbyHost], 'host1', 'rX', now)).toBe(false);
  });
});

describe('🎙️ 오늘의 3분 대화 카드 3장 — ① 인사 → ② 오늘 단어 → ③ 짧은 질문', () => {
  it('카드 세트 8개 모두 3장 — 단계·제목·문장·예시·팁 ko/en·AI 대사', () => {
    expect(VOICE_CARD_SETS.length).toBeGreaterThanOrEqual(8);
    for (const set of VOICE_CARD_SETS) {
      expect(set.length).toBe(3);
      expect(set.map((c) => c.step)).toEqual([1, 2, 3]);
      for (const c of set) {
        for (const field of ['title', 'line', 'example', 'tip']) {
          expect(c[field].ko.length).toBeGreaterThan(0);
          expect(c[field].en.length).toBeGreaterThan(0);
        }
        expect(c.line.ko).toMatch(/[가-힣]/); // 한국어 학습 문장에는 한국어가 있어야 한다
        expect(Array.isArray(c.aiSay) ? c.aiSay.length : 1).toBeGreaterThan(0);
      }
    }
  });

  it('날짜로 오늘 카드를 고른다 · 1분마다 다음 카드(0→1→2에서 멈춤)', () => {
    const c = cardsForDate(T_2005);
    expect(c.length).toBe(3);
    expect(c[0].step).toBe(1);
    expect(cardsForDate(T_2005)).toBe(cardsForDate(T_2005 + 3600000));
    expect(cardIndexAtElapsed(0)).toBe(0);
    expect(cardIndexAtElapsed(59)).toBe(0);
    expect(cardIndexAtElapsed(60)).toBe(1);
    expect(cardIndexAtElapsed(120)).toBe(2);
    expect(cardIndexAtElapsed(179)).toBe(2);
    expect(cardIndexAtElapsed(999)).toBe(2);
  });
});

describe('🎙️ 안전장치 — 3분 자동 종료 · 연장 · 신고·차단', () => {
  it('3분(180초) 자동 종료 · 연장 +3분', () => {
    expect(VOICE_CALL_SECONDS).toBe(180);
    expect(VOICE_EXTEND_SECONDS).toBe(180);
    expect(VOICE_WAIT_TIMEOUT_MS).toBe(8000);
  });

  it('연장 — 둘 다 눌렀을 때만(이미 적용한 횟수보다 클 때) 3분 추가', () => {
    expect(shouldGrantExtend(0, 0, 0)).toBe(false);
    expect(shouldGrantExtend(1, 0, 0)).toBe(false);
    expect(shouldGrantExtend(1, 1, 0)).toBe(true);
    expect(shouldGrantExtend(1, 1, 1)).toBe(false);
    expect(shouldGrantExtend(2, 1, 1)).toBe(false);
    expect(shouldGrantExtend(2, 2, 1)).toBe(true);
  });

  it('신고 사유 4종 — 불쾌한 말 · 개인정보 질문 · 광고 · 기타 (ko/en)', () => {
    expect(VOICE_REPORT_REASONS.map((r) => r.id)).toEqual(['rude', 'personal', 'ads', 'other']);
    expect(reportReasonLabel('rude', 'ko')).toContain('불쾌');
    expect(reportReasonLabel('rude', 'en')).toMatch(/Rude/);
    expect(reportReasonLabel('nope', 'en')).toBe('');
  });

  it('차단 목록 — 이 기기(localStorage) 저장 · 중복 제거 · 깨진 값은 빈 목록', () => {
    expect(parseBlocked('')).toEqual([]);
    expect(parseBlocked('not-json')).toEqual([]);
    let list = addBlocked([], 'u1');
    list = addBlocked(list, 'u1');
    list = addBlocked(list, 'u2');
    expect(list).toEqual(['u1', 'u2']);
    expect(parseBlocked(JSON.stringify(list))).toEqual(['u1', 'u2']);
  });
});

describe('🎙️ 취업센터 동선 — 별점 1탭 → 맞춤 취업센터 카드', () => {
  it('링크는 https://malmoonclick.com/#/career-center', () => {
    expect(VOICE_CAREER_URL).toBe('https://malmoonclick.com/#/career-center');
    for (const level of VOICE_LEVELS) {
      for (const lang of ['ko', 'en']) {
        const cc = careerCardFor(level, lang);
        expect(cc.url).toBe(VOICE_CAREER_URL);
        expect(cc.title.length).toBeGreaterThan(0);
        expect(cc.points.length).toBe(3);
        expect(cc.cta.length).toBeGreaterThan(0);
      }
    }
    expect(careerCardFor('beginner', 'ko').title).not.toBe(careerCardFor('intermediate', 'ko').title);
    expect(careerCardFor('intermediate', 'ko').points.join(' ')).toContain('2022-005474');
  });
});

describe('🎙️ 익명 · ₩0 · 개인정보 0% 계약', () => {
  it('ICE 서버는 무료 STUN 만 — TURN·유료 서버 없음', () => {
    expect(VOICE_ICE_SERVERS.length).toBeGreaterThan(0);
    for (const s of VOICE_ICE_SERVERS) {
      expect(String(s.urls)).toMatch(/^stun:/);
      expect(s.credential).toBeUndefined();
    }
    const media = read('src/lib/voicePairMedia.js');
    expect(media.replace(/return/g, '').match(/turn:/i)).toBe(null);
    expect(/['"]turns?:/i.test(media)).toBe(false);
    expect(media).toContain('video: false');
    expect(media).not.toMatch(/new\s+MediaRecorder|MediaRecorder\s*\(/);
  });

  it('짝꿍 이름은 방 해시로 고른 동물 이름뿐 — 이름·국적·나이·전화·이메일 표시 없음', () => {
    expect(buddyFor('room-x')).toBe(buddyFor('room-x'));
    expect(buddyFor('room-x').emoji.length).toBeGreaterThan(0);
    const app = read('src/components/VoicePairApp.jsx');
    expect(app).not.toContain('user.email');
    expect(app).not.toContain('user.photoURL');
    expect(/getUserMedia\s*\([^)]*video\s*:\s*true/.test(app + read('src/lib/voicePairMedia.js'))).toBe(false);
    expect(app).not.toMatch(/new\s+MediaRecorder|MediaRecorder\s*\(/);
    expect(app).toContain('voice-remote-audio');
  });

  it('학생 화면 — 기존 선생님 메시지 탭 그대로 + 🎙️ 보이스 짝꿍 독립 탭', () => {
    const app = read('src/components/StudentApp.jsx');
    expect(app).toContain("import VoicePairApp from './VoicePairApp.jsx'");
    expect(app).toContain('data-testid="tab-chat"');
    expect(app).toContain('data-testid="tab-voice"');
    expect(app).toContain('<VoicePairApp user={user} t={t} lang={lang} />');
    expect(app).toContain('<OfficialAnnouncementCard lang={lang} />'); // 기존 공지 카드 유지
    expect(app).toContain('data-testid="composer-bar"'); // 기존 입력 바 유지
    expect(app.indexOf('data-testid="student-tabbar"')).toBeLessThan(app.indexOf('<VoicePairApp'));
  });

  it('화면 필수 요소 — 3단계 안내 카드 · 3분 타이머 · 연장 · 신고·차단 · 별점 · 취업센터 카드 · AI 연습', () => {
    const app = read('src/components/VoicePairApp.jsx');
    for (const tid of [
      'voice-tut-1', 'voice-tut-2', 'voice-tut-3',
      'voice-timer-clock', 'voice-extend-btn', 'voice-report-btn', 'voice-report-sheet', 'voice-report-confirm',
      'voice-rate', 'voice-rate-', 'voice-star', 'voice-career-link', 'voice-career-mini', 'voice-ai-btn', 'voice-ai-switch-btn',
      'voice-card-face', 'voice-card-next', 'voice-card-prev', 'voice-ai-say', 'voice-cancel-btn',
    ]) {
      expect(app).toContain(tid);
    }
    expect(app).toContain("target=\"_blank\"");
    expect(app).toContain('rel="noopener noreferrer"');
  });

  it('서비스 — 새 Firestore 컬렉션 3개만 사용(기존 컬렉션·규칙 변경 0) · onSnapshot 없음 · 유료 API 없음', () => {
    const svc = read('src/lib/voicePairService.js');
    const core = read('src/lib/voicePairCore.js');
    expect(core).toContain("'kct_voice_lobby'");
    expect(core).toContain("'kct_voice_signals'");
    expect(core).toContain("'kct_voice_reports'");
    expect(svc).not.toContain('student_messages');
    expect(svc).not.toMatch(/onSnapshot\s*\(/);
    expect(svc).not.toMatch(/from 'firebase\/firestore'/);
    expect(/fetch\s*\(|axios|younggo-voice-api|generativelanguage|openai/i.test(svc + core)).toBe(false);
  });

  it('문구 — ko/en 모두 존재 · 다른 언어는 English 폴백 · 키 누락 없음', () => {
    const koKeys = Object.keys(VP_TEXT.ko).sort();
    const enKeys = Object.keys(VP_TEXT.en).sort();
    expect(koKeys).toEqual(enKeys);
    for (const k of koKeys) {
      expect(VP_TEXT.ko[k].length).toBeGreaterThan(0);
      expect(VP_TEXT.en[k].length).toBeGreaterThan(0);
    }
    expect(vpText('ko', 'title')).toContain('3분 보이스 짝꿍');
    expect(vpText('vi', 'title')).toBe(VP_TEXT.en.title);
    expect(vpText('en', 'searchingSec', { n: 3 })).toBe('3s');
    expect(makeVt('ko')('rateBtn', { n: 5 })).toBe('5점');
  });

  it('PWA — SW kct-v1.0.3 · 탭 문구가 11개 언어에 있다', () => {
    expect(read('public/sw.js')).toContain("const VERSION = 'kct-v1.0.4';");
    expect(read('public/sw.js')).toContain('3분 보이스 짝꿍');
    const ui = read('src/lib/uiTranslations.js');
    expect((ui.match(/voiceTab:/g) || []).length).toBe(11);
  });
});
