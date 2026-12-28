import { describe, it, expect } from 'vitest';
import {
  ENROLLMENT,
  classifyEnrollment,
  approvalMap,
  looksLikeTestAccount,
  summarizePenalties,
  penaltyStageOf,
  activeWeekOf,
  countDoneStepsOf,
  countDoneWeeksOf,
  buildStudentStatus,
  buildTeacherSummary,
  countStudentFilters,
  matchesStudentFilter,
  STUDENT_FILTERS,
  isQuietHours,
  quietReleaseMs,
  kstClock,
  buildDedupKey,
  countDailyMessages,
  checkNotifyGuard,
  quickActionBody,
  QUICK_ACTIONS,
  readHeld,
  writeHeld,
  MAX_DAILY_PER_STUDENT,
  STUDENT_WEBZINE_URL,
} from '../src/lib/teacherCore.js';

const DAY = 86400000;
// KST 시각 → epoch ms 헬퍼 (KST = UTC+9 → UTC 로는 −9시간)
const kst = (y, m, d, hh, mm = 0) => Date.UTC(y, m - 1, d, hh - 9, mm);
const NOW = kst(2026, 12, 28, 21, 0); // 2026-12-28 21:00 KST (방해금지 아님)

describe('2027 정식 학생 분류 (classifyEnrollment)', () => {
  it('관리자 승인 문서 approved:true → APPROVED_2027', () => {
    const approvals = approvalMap([{ _id: 'u1', owner_user_id: 'u1', approved: true }]);
    const r = classifyEnrollment({ uid: 'u1', name: 'Amina', appRawStatus: 'received' }, { approvalsByUid: approvals });
    expect(r.code).toBe(ENROLLMENT.APPROVED_2027);
    expect(r.official).toBe(true);
    expect(r.source).toBe('admin');
  });

  it('관리자 승인 문서 approved:false → PENDING(미승인 대기)', () => {
    const approvals = approvalMap([{ _id: 'u1', owner_user_id: 'u1', approved: false }]);
    const r = classifyEnrollment({ uid: 'u1', name: 'Amina', appRawStatus: 'received' }, { approvalsByUid: approvals });
    expect(r.code).toBe(ENROLLMENT.PENDING);
    expect(r.official).toBe(true);
    expect(r.source).toBe('admin_denied');
  });

  it('지원서 status assigned → APPROVED_2027 · rejected → REJECTED · received → PENDING', () => {
    expect(classifyEnrollment({ uid: 'a', appRawStatus: 'assigned' }).code).toBe(ENROLLMENT.APPROVED_2027);
    expect(classifyEnrollment({ uid: 'b', appRawStatus: 'rejected' }).code).toBe(ENROLLMENT.REJECTED);
    const pend = classifyEnrollment({ uid: 'c', name: 'Amina', appRawStatus: 'received' });
    expect(pend.code).toBe(ENROLLMENT.PENDING);
    expect(pend.official).toBe(true);
    expect(classifyEnrollment({ uid: 'd', appRawStatus: 'rejected' }).official).toBe(false);
  });

  it('지원서가 없으면 안전한 기본 분류 = TEST (공식 대상 아님)', () => {
    const r = classifyEnrollment({ uid: 'x', name: 'Saakir', appRawStatus: '' });
    expect(r.code).toBe(ENROLLMENT.TEST);
    expect(r.official).toBe(false);
  });

  it('QA·test 이름/이메일은 TEST (지원서가 있어도 승인 전이면 테스트로)', () => {
    expect(looksLikeTestAccount({ name: 'QA1217' })).toBe(true);
    expect(looksLikeTestAccount({ name: 'QA학습자' })).toBe(true);
    expect(looksLikeTestAccount({ email: 'henry88587113+kcfqa1217@gmail.com' })).toBe(true);
    expect(looksLikeTestAccount({ name: 'Amina Yusuf', email: 'amina@example.com' })).toBe(false);
    expect(classifyEnrollment({ uid: 'q', name: 'QA1217', appRawStatus: 'received' }).code).toBe(ENROLLMENT.TEST);
  });

  it('명시 필드(enrollment_status/cohort_status)가 있으면 그 값을 우선한다', () => {
    expect(classifyEnrollment({ uid: 'a', enrollmentField: 'APPROVED_2027', appRawStatus: 'received' }).code).toBe(ENROLLMENT.APPROVED_2027);
    expect(classifyEnrollment({ uid: 'b', profileEnrollmentField: 'TEST' }).code).toBe(ENROLLMENT.TEST);
    expect(classifyEnrollment({ uid: 'c', enrollment_status: 'PENDING' }).code).toBe(ENROLLMENT.PENDING);
  });
});

describe('패널티 단계 (summarizePenalties)', () => {
  const ev = (id, uid, kind, ts) => ({ id, student_uid: uid, kind, created_ts: ts, reason: kind });

  it('정상 0 → 경고 1 → 경고 2(자격 보류) → 경고 3(영구제적 후보)', () => {
    const uid = 'u1';
    expect(summarizePenalties([], uid).stage.key).toBe('NORMAL');
    expect(summarizePenalties([ev('e1', uid, 'warning', 1)], uid).stage.label).toBe('경고 1');
    expect(summarizePenalties([ev('e1', uid, 'warning', 1), ev('e2', uid, 'warning', 2)], uid).stage.label).toBe('경고 2 (자격 보류)');
    const w3 = summarizePenalties([ev('e1', uid, 'warning', 1), ev('e2', uid, 'warning', 2), ev('e3', uid, 'warning', 3)], uid);
    expect(w3.warnings).toBe(3);
    expect(w3.stage.label).toBe('경고 3 (영구제적 후보)');
    expect(w3.permanent).toBe(false);
  });

  it('되돌리기(undo)는 경고를 1 줄이고 0 아래로 내려가지 않는다', () => {
    const uid = 'u1';
    const list = [ev('e1', uid, 'warning', 1), ev('e2', uid, 'warning', 2), ev('e3', uid, 'undo', 3), ev('e4', uid, 'undo', 4), ev('e5', uid, 'undo', 5)];
    const r = summarizePenalties(list, uid);
    expect(r.warnings).toBe(0);
    expect(r.stage.key).toBe('NORMAL');
  });

  it('영구제적(permanent)은 경고 수와 별개로 EXPELLED · reinstate 로 해제', () => {
    const uid = 'u1';
    const list = [ev('e1', uid, 'warning', 1), ev('e2', uid, 'permanent', 2)];
    expect(summarizePenalties(list, uid).stage.key).toBe('EXPELLED');
    expect(summarizePenalties([...list, ev('e3', uid, 'reinstate', 3)], uid).permanent).toBe(false);
    expect(penaltyStageOf(2, true).label).toBe('영구제적');
  });

  it('다른 학생의 기록은 섞이지 않는다', () => {
    const list = [ev('e1', 'a', 'warning', 1), ev('e2', 'b', 'warning', 2)];
    expect(summarizePenalties(list, 'a').warnings).toBe(1);
    expect(summarizePenalties(list, 'b').warnings).toBe(1);
    expect(summarizePenalties(list, 'c').warnings).toBe(0);
  });
});

describe('교실 불빛 진행과 학생 상태 (buildStudentStatus)', () => {
  const mkProgress = (doneSteps) => ({ beginner: { w1: Object.fromEntries(doneSteps.map((s) => [`s${s}`, { done: true, at: '2026-12-28T01:00:00Z' }])) } });

  it('주차 진행: 0칸 = 미제출 · 1~3칸 = 진행중 · 4칸 = 완료', () => {
    expect(activeWeekOf({}, 'beginner')).toBe(1);
    expect(countDoneStepsOf(mkProgress([]), 'beginner', 1)).toBe(0);
    expect(countDoneStepsOf(mkProgress([1, 2]), 'beginner', 1)).toBe(2);
    expect(countDoneStepsOf(mkProgress([1, 2, 3, 4]), 'beginner', 1)).toBe(4);
    expect(countDoneWeeksOf(mkProgress([1, 2, 3, 4]), 'beginner')).toBe(1);
    expect(activeWeekOf(mkProgress([1, 2, 3, 4]), 'beginner')).toBe(2);
  });

  const sources = (over = {}) => ({
    classroom: over.classroom || [],
    learningSessions: over.learningSessions || [],
    studyStamps: over.studyStamps || [],
    penalties: over.penalties || [],
    approvals: over.approvals || [],
  });
  const student = { uid: 'u1', name: 'Amina Yusuf', classId: 'beginner', classLabel: '초급반', appRawStatus: 'received', lastActiveAt: '' };

  it('4칸 완주 → COMPLETED·완료 배지, 2칸 → IN_PROGRESS·진행중, 0칸 → NOT_SUBMITTED·미제출', () => {
    const base = { owner_user_id: 'u1', class_id: 'beginner', last_active_at: '2026-12-28T03:00:00Z' };
    const done = buildStudentStatus(student, sources({ classroom: [{ ...base, progress: mkProgress([1, 2, 3, 4]) }] }), { now: NOW });
    expect(done.statusKey).toBe('COMPLETED');
    expect(done.badges.map((b) => b.code)).toContain('COMPLETED');
    expect(done.detail).toContain('100%');
    const prog = buildStudentStatus(student, sources({ classroom: [{ ...base, progress: mkProgress([1, 2]) }] }), { now: NOW });
    expect(prog.statusKey).toBe('IN_PROGRESS');
    expect(prog.badges.map((b) => b.code)).toContain('IN_PROGRESS');
    const none = buildStudentStatus(student, sources({ classroom: [{ ...base, progress: {} }] }), { now: NOW });
    expect(none.statusKey).toBe('NOT_SUBMITTED');
    expect(none.badges.map((b) => b.code)).toContain('NOT_SUBMITTED');
  });

  it('3일(72시간) 초과 미접속 → isInactive3 · "미접속 3일" 배지 / 2일은 아님', () => {
    const old = buildStudentStatus(student, sources({ classroom: [{ owner_user_id: 'u1', class_id: 'beginner', last_active_at: new Date(NOW - 3 * DAY - 3600000).toISOString(), progress: {} }] }), { now: NOW });
    expect(old.isInactive3).toBe(true);
    expect(old.badges.map((b) => b.code)).toContain('INACTIVE3');
    const recent = buildStudentStatus(student, sources({ classroom: [{ owner_user_id: 'u1', class_id: 'beginner', last_active_at: new Date(NOW - 2 * DAY).toISOString(), progress: {} }] }), { now: NOW });
    expect(recent.isInactive3).toBe(false);
  });

  it('최근 정답률 < 60% → 오답 집중 배지', () => {
    const s = buildStudentStatus(student, sources({ studyStamps: [{ owner_user_id: 'u1', accuracy: 45, completed_at: '2026-12-28T02:00:00Z' }] }), { now: NOW });
    expect(s.lastAccuracy).toBe(45);
    expect(s.wrongFocus).toBe(true);
    expect(s.badges.map((b) => b.code)).toContain('WRONG_FOCUS');
    const ok = buildStudentStatus(student, sources({ studyStamps: [{ owner_user_id: 'u1', accuracy: 90, completed_at: '2026-12-28T02:00:00Z' }] }), { now: NOW });
    expect(ok.wrongFocus).toBe(false);
  });

  it('TEST·REJECTED 계정은 공식 대상이 아니므로 학습 배지·미제출 집계에서 빠진다', () => {
    const test = buildStudentStatus({ uid: 'q', name: 'QA1217', appRawStatus: '' }, sources({}), { now: NOW });
    expect(test.official).toBe(false);
    expect(test.badges).toHaveLength(0);
    const rejected = buildStudentStatus({ uid: 'r', name: 'Megha', appRawStatus: 'rejected' }, sources({}), { now: NOW });
    expect(rejected.official).toBe(false);
    expect(rejected.enrollment.code).toBe(ENROLLMENT.REJECTED);
  });

  it('영구제적 학생은 official=false 이고 영구제적 배지가 붙는다', () => {
    const s = buildStudentStatus(student, sources({ penalties: [{ id: 'p1', student_uid: 'u1', kind: 'permanent', created_ts: 1 }] }), { now: NOW });
    expect(s.penalty.stage.key).toBe('EXPELLED');
    expect(s.official).toBe(false);
    expect(s.badges.map((b) => b.code)).toContain('PENALTY_EXPELLED');
    expect(s.badges.map((b) => b.label)).toContain('영구제적');
  });
});

describe('상단 집계 · 필터 (buildTeacherSummary / countStudentFilters)', () => {
  const row = (uid, name, appRawStatus, extra = {}) => ({
    student: { uid, name, classId: extra.classId || 'beginner', classLabel: '초급반', appRawStatus, lastActiveAt: extra.lastActiveAt || '' },
    pendingReply: !!extra.pendingReply,
    status: buildStudentStatus({ uid, name, classId: extra.classId || 'beginner', classLabel: '초급반', appRawStatus, lastActiveAt: extra.lastActiveAt || '' }, {
      classroom: extra.classroom || [], learningSessions: [], studyStamps: extra.studyStamps || [], penalties: extra.penalties || [], approvals: extra.approvals || [],
    }, { now: NOW, approvalsByUid: approvalMap(extra.approvals || []) }),
  });
  const prog1 = { owner_user_id: 'u2', class_id: 'intermediate', last_active_at: new Date(NOW - 3600000).toISOString(), progress: { intermediate: { w1: { s1: { done: true } } } } };
  const doneP = { owner_user_id: 'u1', class_id: 'beginner', last_active_at: new Date(NOW - 3600000).toISOString(), progress: { beginner: { w1: { s1: { done: true }, s2: { done: true }, s3: { done: true }, s4: { done: true } } } } };
  const oldP = { owner_user_id: 'u3', class_id: 'beginner', last_active_at: new Date(NOW - 4 * DAY).toISOString(), progress: {} };
  const rows = [
    row('u1', 'Amina', 'received', { classroom: [doneP] }),
    row('u2', 'Lan', 'received', { classroom: [prog1], classId: 'intermediate' }),
    row('u3', 'Joseph', 'received', { classroom: [oldP], penalties: [{ id: 'p1', student_uid: 'u3', kind: 'warning', created_ts: 1 }, { id: 'p2', student_uid: 'u3', kind: 'warning', created_ts: 2 }, { id: 'p3', student_uid: 'u3', kind: 'warning', created_ts: 3 }] }),
    row('u4', 'Sulli', 'received', {}),
    row('q1', 'QA1217', ''),
    row('r1', 'Megha', 'rejected'),
  ];

  it('정식 대상 = 승인+승인 대기(반려·테스트 제외) · 완료/진행중/미제출/3일 미접속을 실제 기록으로 센다', () => {
    const s = buildTeacherSummary(rows);
    expect(s.total).toBe(6);
    expect(s.targets).toBe(4);
    expect(s.approved).toBe(0);
    expect(s.pending).toBe(4);
    expect(s.test).toBe(1);
    expect(s.rejected).toBe(1);
    expect(s.completed).toBe(1);
    expect(s.inProgress).toBe(1);
    expect(s.notSubmitted).toBe(2); // u3(미접속 4일·0칸) + u4(기록 없음)
    expect(s.inactive3).toBe(1); // u3
    expect(s.penalized).toBe(1);
    expect(s.expelCandidates).toBe(1); // u3 경고 3
    expect(s.expelled).toBe(0);
  });

  it('필터 칩 개수·매칭이 집계와 일치한다', () => {
    const c = countStudentFilters(rows);
    expect(STUDENT_FILTERS.map((f) => f.key)).toEqual(['all', 'beginner', 'intermediate', 'notSubmitted', 'inactive3', 'pendingReply', 'penalty', 'expelCandidate']);
    expect(c.all).toBe(6);
    expect(c.notSubmitted).toBe(2);
    expect(c.inactive3).toBe(1);
    expect(c.penalty).toBe(1);
    expect(c.expelCandidate).toBe(1);
    expect(c.beginner).toBe(3); // u1·u3·u4 (u2는 중급반)
    expect(matchesStudentFilter(rows[2], 'expelCandidate')).toBe(true);
    expect(matchesStudentFilter(rows[4], 'notSubmitted')).toBe(false); // QA 계정은 제외
  });
});

describe('알림 가드 (기획서 3.3) — 1일 2건 · 야간 방해금지 · dedup_key', () => {
  it('KST 시계: 21:00는 방해금지 아님 · 22:00~08:29는 방해금지 · 08:30부터 허용', () => {
    expect(kstClock(NOW)).toEqual({ ymd: '2026-12-28', minutes: 21 * 60, hour: 21, minute: 0 });
    expect(isQuietHours(NOW)).toBe(false);
    expect(isQuietHours(kst(2026, 12, 28, 21, 59))).toBe(false);
    expect(isQuietHours(kst(2026, 12, 28, 22, 0))).toBe(true);
    expect(isQuietHours(kst(2026, 12, 29, 3, 0))).toBe(true);
    expect(isQuietHours(kst(2026, 12, 29, 8, 29))).toBe(true);
    expect(isQuietHours(kst(2026, 12, 29, 8, 30))).toBe(false);
  });

  it('방해금지 보류 해제 시각 = 08:30 이전이면 같은 날 09:00 · 22:00 이후면 다음 날 09:00 KST', () => {
    expect(quietReleaseMs(NOW)).toBeNull();
    expect(quietReleaseMs(kst(2026, 12, 28, 22, 30))).toBe(kst(2026, 12, 29, 9, 0));
    expect(quietReleaseMs(kst(2026, 12, 29, 3, 0))).toBe(kst(2026, 12, 29, 9, 0));
    expect(quietReleaseMs(kst(2026, 12, 29, 8, 29))).toBe(kst(2026, 12, 29, 9, 0));
  });

  it('dedup_key = 트리거:uid:날짜(KST)', () => {
    expect(buildDedupKey({ trigger: 'remind_talk', uid: 'u1', now: NOW })).toBe('REMIND_TALK:u1:2026-12-28');
    expect(buildDedupKey({ trigger: '', uid: 'u1', now: NOW })).toBe('');
    expect(buildDedupKey({ trigger: 'X', uid: '', now: NOW })).toBe('');
  });

  it('같은 학생에게 오늘 보낸 메시지 2건이면 3번째는 DAILY_LIMIT 차단 · 어제 것은 안 센다', () => {
    const msg = (id, uid, ms) => ({ id, student_uid: uid, created_ts: ms, created_at: new Date(ms).toISOString() });
    const messages = [
      msg('m1', 'u1', NOW - 5 * 3600000), msg('m2', 'u1', NOW - 4 * 3600000),
      msg('y1', 'u2', NOW - DAY), // 어제
    ];
    expect(countDailyMessages(messages, 'u1', NOW)).toBe(2);
    expect(countDailyMessages(messages, 'u2', NOW)).toBe(0);
    const g = checkNotifyGuard({ recipients: [{ uid: 'u1', name: 'Amina' }, { uid: 'u2', name: 'Lan' }], messages, now: NOW, trigger: '' });
    expect(g.allowed.map((s) => s.uid)).toEqual(['u2']);
    expect(g.blocked[0]).toMatchObject({ uid: 'u1', reasons: ['DAILY_LIMIT'] });
    expect(MAX_DAILY_PER_STUDENT).toBe(2);
  });

  it('같은 trigger·같은 날 두 번째 알림은 DUPLICATE 차단 (이미 발송 · 보류 중 모두)', () => {
    const key = buildDedupKey({ trigger: 'REMIND_TALK', uid: 'u1', now: NOW });
    const messages = [{ id: 'm1', student_uid: 'u1', created_ts: NOW - 1000, dedup_key: key }];
    const g1 = checkNotifyGuard({ recipients: [{ uid: 'u1', name: 'Amina' }], messages, now: NOW, trigger: 'REMIND_TALK' });
    expect(g1.allowed).toHaveLength(0);
    expect(g1.blocked[0].reasons).toEqual(['DUPLICATE']);
    const held = [{ id: 'h1', trigger: 'CARE_TALK', dedupKey: buildDedupKey({ trigger: 'CARE_TALK', uid: 'u1', now: NOW }), recipients: [{ uid: 'u1' }] }];
    const g2 = checkNotifyGuard({ recipients: [{ uid: 'u1', name: 'Amina' }], messages: [], held, now: NOW, trigger: 'CARE_TALK' });
    expect(g2.blocked[0].reasons).toEqual(['DUPLICATE']);
    // 다른 트리거는 통과(오늘 2건 미만)
    const g3 = checkNotifyGuard({ recipients: [{ uid: 'u1', name: 'Amina' }], messages: [], held: [], now: NOW, trigger: 'WEBZINE_LINK' });
    expect(g3.allowed).toHaveLength(1);
  });

  it('야간(23:00 KST)에는 quiet:true · releaseAt 은 다음 날 09:00 KST', () => {
    const night = kst(2026, 12, 28, 23, 0);
    const g = checkNotifyGuard({ recipients: [{ uid: 'u1', name: 'Amina' }], messages: [], now: night, trigger: 'REMIND_TALK' });
    expect(g.quiet).toBe(true);
    expect(g.releaseAt).toBe(kst(2026, 12, 29, 9, 0));
    expect(g.allowed).toHaveLength(1); // 허용 자체는 되지만 화면에서는 보류를 권고
  });

  it('빠른 액션 템플릿: 이름이 들어가고 웹진 링크가 살아 있다', () => {
    expect(QUICK_ACTIONS.map((a) => a.key)).toEqual(['remind', 'care', 'webzine']);
    expect(quickActionBody('remind', { name: 'Amina', week: 2 })).toContain('Amina님');
    expect(quickActionBody('remind', { name: 'Amina', week: 2 })).toContain('2주차');
    expect(quickActionBody('care', { name: 'Lan' })).toContain('3일째');
    expect(quickActionBody('webzine', { name: 'Lan' })).toContain(STUDENT_WEBZINE_URL);
    expect(STUDENT_WEBZINE_URL).toBe('https://malmoonclick.com/#/textbooks');
  });

  it('보류 저장소 readHeld/writeHeld — localStorage 직렬화', () => {
    const mem = new Map();
    const storage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)) };
    expect(readHeld(storage)).toEqual([]);
    writeHeld(storage, [{ id: 'h1', trigger: 'REMIND_TALK', bodyKo: 'x', recipients: [{ uid: 'u1', name: 'A' }] }]);
    expect(readHeld(storage)).toHaveLength(1);
    expect(readHeld(storage)[0].id).toBe('h1');
  });
});
