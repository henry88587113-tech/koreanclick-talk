import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  TEST_KEY_RE, isTestKey, sha256Hex, emailToKey, cleanEmail,
  kstDayOf, kstDayOfIso, formatKstShort, daysSinceKst, normalizeClassId,
  appBucketOf, normalizeSession, weightedAcc, dailySeries,
  buildLearningRows, filterRowsByClass, gamePopularity, studentTrend,
  praiseDraft, cheerDraft, APP_BUCKETS, CLASS_LABEL,
} from '../src/lib/learningCore.js';
import { fetchStudentHistoryDocs, loadLearningData, __learningServiceInternals } from '../src/lib/learningService.js';

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

describe('📊 학습 현황 — 이메일 키 · KST 날짜 · 분류', () => {
  it('emailToKey — korean-click-flow unifiedHistory 와 같은 SHA-256 키 (실데이터 검증값)', () => {
    expect(emailToKey('nigerianseolli@gmail.com')).toBe('e_c30f6f3b95d9a62f0261ab028bbee134');
    expect(emailToKey('  OPECODED2018@gmail.com ')).toBe('e_2a5c0fe0318cea5f5d8b64e7aeb6f292');
    expect(emailToKey('not-an-email')).toBe('');
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(cleanEmail('  A@B.COM ')).toBe('a@b.com');
  });

  it('테스트 키(c_lingolive*·c_qa*…)는 제외 — 연구 엔진과 같은 규칙', () => {
    for (const k of ['c_lingolivekcf1228', 'c_qa-wave3b-1228', 'c_test1', 'c_demo2', 'c_sample3']) expect(isTestKey(k)).toBe(true);
    for (const k of ['e_2a5c0fe0318cea5f5d8b64e7aeb6f292', 'c_kcf2027abc', '']) expect(isTestKey(k)).toBe(false);
    expect(TEST_KEY_RE.test('c_lingolive')).toBe(true);
  });

  it('KST 날짜 — UTC 날짜가 아니라 한국 날짜', () => {
    expect(kstDayOf(Date.parse('2026-12-30T19:23:51.954Z'))).toBe('2026-12-31');
    expect(kstDayOfIso('2026-12-30T19:23:51.954Z')).toBe('2026-12-31');
    expect(formatKstShort('2026-12-30T19:23:51.954Z')).toBe('12.31 04:23');
    expect(daysSinceKst('2026-12-30T19:23:51.954Z', Date.parse('2026-12-31T07:00:00+09:00'))).toBe(0);
    expect(daysSinceKst('2026-12-29T10:00:00.000Z', Date.parse('2026-12-31T07:00:00+09:00'))).toBe(2);
    expect(daysSinceKst('', Date.now())).toBeNull();
  });

  it('반 정규화 · 앱 버킷(방탈출은 따로) · 게임 라벨', () => {
    expect(normalizeClassId('beginner')).toBe('BEGINNER');
    expect(normalizeClassId('INTERMEDIATE')).toBe('INTERMEDIATE');
    expect(normalizeClassId('중급')).toBe('INTERMEDIATE');
    expect(normalizeClassId('')).toBe('');
    expect(appBucketOf({ site: 'battlelingo', game: 'typing' })).toBe('battlelingo');
    expect(appBucketOf({ site: 'battlelingo', game: 'escape' })).toBe('escape');
    expect(appBucketOf({ site: 'battlelingo', game: 'escape_room' })).toBe('escape');
    expect(appBucketOf({ site: 'malmun', game: 'word_rain' })).toBe('malmun');
    expect(appBucketOf({ site: 'readclick', game: 'reading' })).toBe('readclick');
    expect(appBucketOf({ site: 'younggo', game: 'spelling' })).toBe('younggo');
    expect(appBucketOf({ site: 'drive_tikitaka', game: 'speaking' })).toBe('other');
    expect(APP_BUCKETS.map((b) => b.label).slice(0, 5)).toEqual(['배틀링고', '말문클릭', '읽기클릭', '영고', '방탈출']);
  });

  it('weightedAcc — 문제 수 가중 정확도 · 기록 없으면 null', () => {
    expect(weightedAcc([])).toBeNull();
    expect(weightedAcc([{ acc: 100, total: 0 }, { acc: 50, total: 4 }])).toBe(60);
    expect(weightedAcc([{ acc: null, total: 3 }, { acc: 80, total: 10 }])).toBe(80);
    expect(dailySeries([
      { at: '2026-12-30T19:00:00Z', ms: Date.parse('2026-12-30T19:00:00Z'), d: '2026-12-31', acc: 100, total: 4, score: 40 },
      { at: '2026-12-30T19:10:00Z', ms: Date.parse('2026-12-30T19:10:00Z'), d: '2026-12-31', acc: 50, total: 4, score: 20 },
      { at: '2026-12-29T19:00:00Z', ms: Date.parse('2026-12-29T19:00:00Z'), d: '2026-12-30', acc: 80, total: 5, score: 50 },
    ])).toEqual([
      { d: '2026-12-30', count: 1, acc: 80, score: 50 },
      { d: '2026-12-31', count: 2, acc: 75, score: 60 },
    ]);
  });
});

/* ───────── 픽스처로 집계 검증 ───────── */
const NOW = Date.parse('2026-12-31T07:00:00+09:00'); // 2026-12-30T22:00:00Z
const APPS = [
  { name: 'Minaah', email: 'opecoded2018@gmail.com', owner_email: 'opecoded2018@gmail.com', owner_user_id: 'u1', status: 'received', placement: { class_id: 'INTERMEDIATE' } },
  { name: 'Aribidesi mariam', email: 'ari@example.com', owner_email: 'ari@example.com', owner_user_id: 'u2', status: 'received', class_id: 'beginner' },
  { name: 'Rejected Kim', email: 'rej@example.com', owner_email: 'rej@example.com', owner_user_id: 'u3', status: 'rejected' },
];
const K1 = emailToKey('opecoded2018@gmail.com');
const K2 = emailToKey('ari@example.com');
const HISTORY = [
  { __id: K1, key: K1, sessions: [
    { site: 'malmun', game: 'lingo_match', acc: 60, total: 10, score: 600, at: '2026-12-23T05:00:00.000Z', d: '2026-12-23' },
    { site: 'readclick', game: 'reading', acc: 80, total: 10, score: 80, at: '2026-12-30T05:00:00.000Z', d: '2026-12-30' },
    { site: 'malmun', game: 'lingo_match', acc: 90, total: 10, score: 900, at: '2026-12-30T19:00:00.000Z', d: '2026-12-31' },
  ] },
  { __id: K2, key: K2, sessions: [
    { site: 'battlelingo', game: 'typing', acc: 50, total: 10, score: 100, at: '2026-12-30T05:00:00.000Z', d: '2026-12-30' },
    { site: 'battlelingo', game: 'escape', acc: 100, total: 10, score: 250, at: '2026-12-30T19:10:00.000Z', d: '2026-12-31' },
  ] },
  { __id: 'c_lingolivekcf1228', key: 'c_lingolivekcf1228', sessions: [{ site: 'malmun', game: 'word_rain', acc: 100, total: 5, at: '2026-12-30T19:00:00.000Z' }] },
];

describe('📊 buildLearningRows — 학생별 집계', () => {
  const { rows, meta } = buildLearningRows({ applications: APPS, historyDocs: HISTORY, nowMs: NOW });
  const byName = Object.fromEntries(rows.map((r) => [r.name, r]));

  it('반려 지원서 · 테스트 키는 학생 명단에서 제외', () => {
    expect(rows).toHaveLength(2);
    expect(byName['Rejected Kim']).toBeUndefined();
    expect(meta.testKeyCount).toBe(1);
    expect(meta.studentCount).toBe(2);
  });

  it('① 큰 숫자 3개 — 오늘 한 학생 2명 · 총 판수 5판 · 실력 오른 학생 1명', () => {
    expect(meta.todayStudents).toBe(2);
    expect(meta.totalSessions).toBe(5);
    expect(meta.improvedStudents).toBe(1);
    expect(meta.measuredStudents).toBe(1);
    expect(meta.allRealSessions).toBe(5);
    expect(meta.today).toBe('2026-12-31');
  });

  it('② 학생 행 — 이름 · 반 · 최근 접속 · 가장 많이 한 게임 · 총 판수 · 빨간 점(3일↑ 없음)', () => {
    const m = byName.Minaah;
    expect(m.classId).toBe('INTERMEDIATE');
    expect(m.classLabel).toBe('중급');
    expect(m.total).toBe(3);
    expect(m.todayCount).toBe(1);
    expect(m.topGame).toEqual({ id: 'lingo_match', label: '링고 매치', count: 2 });
    expect(m.lastDay).toBe('2026-12-31');
    expect(m.daysSince).toBe(0);
    expect(m.inactive).toBe(false);
    expect(m.uid).toBe('u1');
    const a = byName['Aribidesi mariam'];
    expect(a.classId).toBe('BEGINNER');
    expect(a.classLabel).toBe('초급');
    expect(['typing', 'escape']).toContain(a.topGame.id);
    expect(a.total).toBe(2);
  });

  it('지난주랑 비교 — 최근 7일 가중 정확도(85) > 그 전(60) → ↑ +25%p', () => {
    const m = byName.Minaah;
    expect(m.prevAcc).toBe(60);
    expect(m.recentAcc).toBe(85);
    expect(m.improved).toBe(true);
    expect(m.deltaPp).toBe(25);
    const a = byName['Aribidesi mariam'];
    expect(a.prevAcc).toBeNull();
    expect(a.improved).toBe(false);
  });

  it('③ 꺾은선 — 날짜별 정확도 추이 · ↑ +30% / 데이터 1건이면 측정 중', () => {
    const t = studentTrend(byName.Minaah);
    expect(t.status).toBe('ok');
    expect(t.days.map((d) => d.d)).toEqual(['2026-12-23', '2026-12-30', '2026-12-31']);
    expect(t.deltaPp).toBe(30);
    expect(t.label).toBe('↑ +30%');
    // 1일치뿐인 학생은 '측정 중' 정직 표시
    const single = studentTrend({ days: [{ d: '2026-12-31', count: 2, acc: 90, score: 0 }] });
    expect(single.status).toBe('single');
    expect(single.label).toBe('측정 중');
    expect(studentTrend({ days: [] }).status).toBe('none');
  });

  it('초급/중급 필터', () => {
    expect(filterRowsByClass(rows, 'all')).toHaveLength(2);
    expect(filterRowsByClass(rows, 'beginner').map((r) => r.name)).toEqual(['Aribidesi mariam']);
    expect(filterRowsByClass(rows, 'intermediate').map((r) => r.name)).toEqual(['Minaah']);
  });

  it('④ 인기 게임 막대 — 말문클릭 2 · 읽기클릭 1 · 배틀링고 1 · 방탈출 1 (영고 0)', () => {
    const pop = gamePopularity(rows);
    expect(pop.total).toBe(5);
    const byId = Object.fromEntries(pop.list.map((b) => [b.id, b]));
    expect(byId.malmun.count).toBe(2);
    expect(byId.malmun.pct).toBe(40);
    expect(byId.readclick.count).toBe(1);
    expect(byId.battlelingo.count).toBe(1);
    expect(byId.escape.count).toBe(1);
    expect(byId.younggo.count).toBe(0);
    expect(byId.other).toBeUndefined();
    expect(pop.list.reduce((a, b) => a + b.count, 0)).toBe(5);
  });

  it('⑤ 칭찬·격려 톡 초안 — 학생 이름과 기록이 들어간 한국어 문장', () => {
    const m = byName.Minaah;
    expect(praiseDraft(m)).toContain('Minaah님');
    expect(praiseDraft(m)).toContain('오늘 1판');
    expect(cheerDraft(m)).toContain('Minaah님');
    const none = { name: 'Nelly', total: 0, todayCount: 0, inactive: true, accAll: null };
    expect(praiseDraft(none)).toContain('Nelly님');
    expect(cheerDraft(none)).toContain('요즘 안 보여서');
    expect(CLASS_LABEL.BEGINNER).toBe('초급');
  });

  it('학습 기록이 아예 없는 학생도 명단에 남는다 (0판 · 기록 없음 · 빨간 점)', () => {
    const { rows: r2 } = buildLearningRows({
      applications: [{ name: 'Nelly', email: 'nelly@example.com', owner_email: 'nelly@example.com', owner_user_id: 'u9', status: 'received' }],
      historyDocs: [], nowMs: NOW,
    });
    expect(r2).toHaveLength(1);
    expect(r2[0].total).toBe(0);
    expect(r2[0].lastAt).toBe('');
    expect(r2[0].inactive).toBe(true);
    expect(r2[0].days).toEqual([]);
    expect(studentTrend(r2[0]).status).toBe('none');
  });
});

describe('📊 learningService — student_history REST 읽기 전용', () => {
  const v = (x) => x;
  it('REST 문서 → 객체 변환 (문자열·정수·불리언·배열·맵)', () => {
    const { docToObj } = __learningServiceInternals;
    const o = docToObj({
      name: 'projects/playon-academy/databases/(default)/documents/student_history/e_abc',
      fields: {
        v: { integerValue: '1' },
        key: { stringValue: 'e_abc' },
        research_consent: { booleanValue: true },
        sessions: { arrayValue: { values: [
          { mapValue: { fields: { site: { stringValue: 'malmun' }, acc: { integerValue: '90' } } } },
        ] } },
      },
    });
    expect(o.__id).toBe('e_abc');
    expect(o.v).toBe(1);
    expect(o.research_consent).toBe(true);
    expect(o.sessions[0]).toEqual({ site: 'malmun', acc: 90 });
    expect(v(o.key)).toBe('e_abc');
  });

  it('fetchStudentHistoryDocs — nextPageToken 페이지네이션 · 어떤 쓰기도 없음(GET)', async () => {
    const calls = [];
    const fetchImpl = async (url, opts = {}) => {
      calls.push({ url, method: opts.method || 'GET' });
      const page = calls.length === 1 ? 1 : 2;
      return {
        ok: true,
        json: async () => (page === 1
          ? { documents: [{ name: 'projects/playon-academy/databases/(default)/documents/student_history/e_1', fields: { key: { stringValue: 'e_1' } } }], nextPageToken: 'tok2' }
          : { documents: [{ name: 'projects/playon-academy/databases/(default)/documents/student_history/e_2', fields: { key: { stringValue: 'e_2' } } }] }),
      };
    };
    const docs = await fetchStudentHistoryDocs({ fetchImpl });
    expect(docs.map((d) => d.__id)).toEqual(['e_1', 'e_2']);
    expect(calls).toHaveLength(2);
    for (const c of calls) {
      expect(c.method).toBe('GET');
      expect(c.url).toContain('projects/playon-academy/databases/(default)/documents/student_history');
      expect(c.url).toContain('key=');
    }
    expect(calls[1].url).toContain('pageToken=tok2');
  });

  it('REST 오류는 그대로 던진다 — 화면은 오류 카드로 정직하게 보여 준다', async () => {
    const fetchImpl = async () => ({ ok: false, status: 503, json: async () => ({}) });
    await expect(loadLearningData({ applications: [], fetchImpl })).rejects.toThrow('student_history 503');
  });

  it('learningService 는 읽기 전용 — 쓰기(fetch method POST/PATCH/DELETE) 없음', () => {
    const src = read('src/lib/learningService.js');
    expect(src).not.toMatch(/method:\s*['"](POST|PUT|PATCH|DELETE)['"]/i);
    expect(src).toContain('HISTORY_PROJECT');
    expect(src).toContain('fetchImpl');
  });
});

describe('📊 화면 — 학습 현황 탭 · 칭찬/격려 톡 · 초심플 5요소', () => {
  it('TeacherApp — 📊 학습 현황 탭 추가 · LearningDashboard 연결 · 칭찬/격려는 1:1방에 초안만 채워 연다', () => {
    const tapp = read('src/components/TeacherApp.jsx');
    expect(tapp).toContain('data-testid="tab-learning"');
    expect(tapp).toContain('📊 학습 현황');
    expect(tapp).toContain('<LearningDashboard');
    expect(tapp).toContain('initialDraft={roomDraft}');
    expect(tapp).toContain('onOpenStudent={openStudentRoom}');
    // 자동 발송이 아니라 초안만 채워 열기 — openStudentRoom 은 roomDraft·roomUid 만 바꾼다
    expect(tapp).toContain('setRoomDraft(String(draft || \'\'));');
    expect(tapp).toContain('setRoomUid(uid);');
  });

  it('LearningDashboard — 5요소 testid · 한글 라벨 · SVG 꺾은선 · 측정 중 정직 표시', () => {
    const d = read('src/components/LearningDashboard.jsx');
    for (const s of [
      'data-testid="learning-dashboard"',
      'data-testid="learn-big-today"', 'data-testid="learn-big-total"', 'data-testid="learn-big-improved"',
      'data-testid="learning-table-section"', 'data-testid="learning-trend-section"', 'data-testid="learning-popularity-section"',
      'data-testid="trend-badge"', 'data-testid="trend-measuring"', 'data-testid="trend-chart"',
      'data-testid={`learn-praise-${r.key}`}', 'data-testid={`learn-cheer-${r.key}`}',
      'data-testid={`learn-dot-${r.key}`}', 'data-testid={`learn-class-${f.k}`}',
      '👏 칭찬 톡', '📢 격려 톡', '오늘 한 학생', '총 게임 판수', '지난주보다', '실력 오른 학생',
      '누가 얼마나 했나', '실력 오르는지', '어떤 게임이 인기인가',
      '<svg viewBox={`0 0 ${W} ${H}`}', '<polyline points={pts}', '측정 중',
    ]) expect(d, s).toContain(s);
    expect(d).not.toContain('e스포츠');
  });

  it('TeacherRoom — initialDraft · 대화가 없는 학생에게도 첫 1:1 메시지(선생님이 눌러 보내기)', () => {
    const room = read('src/components/TeacherRoom.jsx');
    expect(room).toContain('initialDraft = \'\'');
    expect(room).toContain('useState(() => String(initialDraft || \'\'))');
    expect(room).toContain('sendTeacherMessages');
    expect(room).toContain('translationOk: !!tr?.ok');
  });

  it('CSS — 학습 현황 카드·막대·꺾은선 · 좁은 폰 탭 4개 한 줄', () => {
    const css = read('src/styles.css');
    for (const s of ['.learn-big3', '.learn-row', '.learn-red-dot', '.trend-line', '.trend-svg', '.pop-track', '.pop-bar-escape', '.game-join-btn', '.group-plus-btn']) {
      expect(css).toContain(s);
    }
    expect(css).toMatch(/@media \(max-width: 480px\)[\s\S]{0,400}\.inbox-tab \{ font-size: 12px;/);
  });

  it('SW kct-v1.0.8 — 게임 방 열기 · 학습 현황 기록', () => {
    const sw = read('public/sw.js');
    expect(sw).toContain("const VERSION = 'kct-v1.0.8';");
    expect(sw).toContain('게임 방 열기');
    expect(sw).toContain('학습 현황');
    expect(sw).toContain('student_history');
    expect(sw).toContain('talk_group_messages');
  });
});
