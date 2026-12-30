import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  GROUP_COLLECTION,
  GROUP_REPORT_COLLECTION,
  GROUP_TUTORIAL_KEY,
  GROUP_ROOMS,
  GROUP_ROOM_IDS,
  DEFAULT_GROUP_ROOM,
  GROUP_COOLDOWN_MS,
  GROUP_POLL_MS,
  GROUP_POLL_OVERLAP_MS,
  GROUP_RESYNC_MS,
  GROUP_REPORT_REASONS,
  GROUP_REPORT_REASON_KEYS,
  isGroupRoomId,
  roomOf,
  groupThreadId,
  isGroupMessageDoc,
  normalizeGroupText,
  groupCooldownState,
  cooldownSec,
  sortGroupMessages,
  visibleGroupMessages,
  splitPinnedGroupMessages,
  isMyGroupMessage,
  groupAuthorName,
  translationForViewer,
  translationSource,
  needsViewerTranslation,
  viewerTextPlan,
  buildGroupMessage,
  buildGroupReport,
  countReportsByMessage,
  reportedIdsFor,
  parseReportedIds,
  groupMaxTs,
  initialGroupCursor,
  groupPollSince,
  nextGroupCursor,
  sameGroupMessage,
  mergeGroupMessages,
  groupMessagesSignature,
  isNearBottom,
  groupLiveState,
  groupDayKey,
  groupLangBadge,
  groupTimelineItems,
  countNewGroupMessages,
  hasNewMyGroupMessage,
} from '../src/lib/groupRoomsCore.js';
import { translate, DICTS, UI_LOCALE_CODES } from '../src/lib/i18n.js';

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const HANGUL = /[\u3131-\u318E\uAC00-\uD7A3]/;

const UID = 'u_eddie_123';
const STUDENT = { uid: UID, display_name: 'Eddie', email: 'eddie@example.com' };
const TEACHER = { uid: 'admin_1', full_name: '선생님', email: 'admin@malmunclick.com' };

describe('🏘️ 단체방 3개 — 방 정의 (🌍 전체 라운지 · 🇳🇬 글로벌반 · 🇲🇲 미얀마반)', () => {
  it('방 3개 ID·국기·이름 키가 계획과 정확히 일치한다', () => {
    expect(GROUP_ROOMS).toHaveLength(3);
    expect(GROUP_ROOM_IDS).toEqual(['global_lounge', 'global_class', 'myanmar_class']);
    expect(GROUP_ROOMS.map((r) => r.flag)).toEqual(['🌍', '🇳🇬', '🇲🇲']);
    expect(GROUP_ROOMS.map((r) => r.id)).toEqual(['global_lounge', 'global_class', 'myanmar_class']);
    expect(DEFAULT_GROUP_ROOM).toBe('global_lounge');
    expect(isGroupRoomId('global_lounge')).toBe(true);
    expect(isGroupRoomId('global_class')).toBe(true);
    expect(isGroupRoomId('myanmar_class')).toBe(true);
    expect(isGroupRoomId('other_room')).toBe(false);
    expect(isGroupRoomId('')).toBe(false);
    expect(roomOf('myanmar_class').nameKey).toBe('app.groupMyanmarClass');
    expect(roomOf('nope')).toBe(null);
  });

  it('한국어 방 이름 = 전체 라운지 · 글로벌반 · 미얀마반 / English = Global Lounge · Global Class · Myanmar Class', () => {
    expect(translate('ko', 'app.groupGlobalLounge')).toBe('전체 라운지');
    expect(translate('ko', 'app.groupGlobalClass')).toBe('글로벌반');
    expect(translate('ko', 'app.groupMyanmarClass')).toBe('미얀마반');
    expect(translate('en', 'app.groupGlobalLounge')).toBe('Global Lounge');
    expect(translate('en', 'app.groupGlobalClass')).toBe('Global Class');
    expect(translate('en', 'app.groupMyanmarClass')).toBe('Myanmar Class');
  });

  it('단체방 스레드 키는 group_<room_id> — 1:1 direct_<uid> 와 절대 겹치지 않는다', () => {
    expect(groupThreadId('global_lounge')).toBe('group_global_lounge');
    expect(groupThreadId('global_class')).toBe('group_global_class');
    expect(groupThreadId('myanmar_class')).toBe('group_myanmar_class');
    for (const id of GROUP_ROOM_IDS) {
      expect(groupThreadId(id).startsWith('group_')).toBe(true);
      expect(groupThreadId(id).startsWith('direct_')).toBe(false);
    }
    expect(isGroupMessageDoc({ thread: 'group', message_id: 'group_global_lounge' })).toBe(true);
    expect(isGroupMessageDoc({ message_id: 'group_myanmar_class' })).toBe(true);
    expect(isGroupMessageDoc({ thread: 'direct', message_id: `direct_${UID}` })).toBe(false);
    expect(isGroupMessageDoc({ message_id: 'msg_abc' })).toBe(false);
    expect(isGroupMessageDoc(null)).toBe(false);
  });
});

describe('🏘️ 메시지 문서 · 자동 번역 (양방향)', () => {
  it('학생 글 — 내 언어 원문(text_original) + 무료 번역 한국어(text_ko) + translated[내 언어]', () => {
    const doc = buildGroupMessage({
      roomId: 'global_lounge',
      user: STUDENT,
      textOriginal: '  Hello everyone! 화이팅  ',
      lang: 'en',
      koreanText: '안녕하세요 여러분!',
      translationOk: true,
      translationProvider: 'groq',
      now: 1000,
    });
    expect(doc.room_id).toBe('global_lounge');
    expect(doc.thread).toBe('group');
    expect(doc.message_id).toBe('group_global_lounge');
    expect(doc.from_role).toBe('student');
    expect(doc.student_uid).toBe(UID);
    expect(doc.owner_user_id).toBe(UID);
    expect(doc.student_name).toBe('Eddie');
    expect(doc.text_original).toBe('Hello everyone! 화이팅');
    expect(doc.text_ko).toBe('안녕하세요 여러분!');
    expect(doc.translated).toEqual({ en: 'Hello everyone! 화이팅' });
    expect(doc.original_lang).toBe('en');
    expect(doc.student_lang).toBe('en');
    expect(doc.translation_ok).toBe(true);
    expect(doc.translation_provider).toBe('groq');
    expect(doc.pinned).toBe(false);
    expect(doc.deleted).toBe(false);
    expect(doc.created_ts).toBe(1000);
    expect(doc.created_at).toBe(new Date(1000).toISOString());
    expect(doc.qa).toBe(false);
  });

  it('QA 표시 — 본문에 QA-DELETE 가 있으면 qa:true (나중에 전량 삭제 대상)', () => {
    const doc = buildGroupMessage({ roomId: 'global_class', user: STUDENT, textOriginal: 'QA-DELETE 테스트', lang: 'en', koreanText: '테스트' });
    expect(doc.qa).toBe(true);
  });

  it('번역 실패 시 text_ko = 원문 그대로(지어내지 않음) · translation_ok:false', () => {
    const doc = buildGroupMessage({ roomId: 'global_class', user: STUDENT, textOriginal: 'Hi', lang: 'en', koreanText: '', translationOk: false });
    expect(doc.text_ko).toBe('Hi');
    expect(doc.translation_ok).toBe(false);
  });

  it('선생님 공지 — 한국어 원문 그대로(text_ko == text_original), from_role teacher, pinned 가능', () => {
    const doc = buildGroupMessage({
      roomId: 'myanmar_class',
      teacher: TEACHER,
      role: 'teacher',
      textOriginal: '내일 20시 수업 꼭 참석해 주세요!',
      pinned: true,
      now: 2000,
    });
    expect(doc.from_role).toBe('teacher');
    expect(doc.original_lang).toBe('ko');
    expect(doc.text_ko).toBe('내일 20시 수업 꼭 참석해 주세요!');
    expect(doc.text_original).toBe(doc.text_ko);
    expect(doc.pinned).toBe(true);
    expect(doc.owner_user_id).toBe('admin_1');
    expect(doc.student_name).toBe('선생님');
  });

  it('잘못된 방이면 buildGroupMessage 는 오류', () => {
    expect(() => buildGroupMessage({ roomId: 'nope', user: STUDENT, textOriginal: 'hi' })).toThrow('bad_room');
  });

  it('normalizeGroupText — 앞뒤 공백 제거 · 500자 제한', () => {
    expect(normalizeGroupText('  hi  ')).toBe('hi');
    expect(normalizeGroupText('x'.repeat(800)).length).toBe(500);
    expect(normalizeGroupText(null)).toBe('');
  });

  it('보는 사람 언어별 문장 — 내 언어 원문 / 한국어는 text_ko / 다른 언어는 화면 번역 필요', () => {
    const msg = { id: 'm1', text_original: 'Hello from Nigeria', text_ko: '나이지리아에서 인사해요', original_lang: 'en', translated: { en: 'Hello from Nigeria' }, student_lang: 'en' };
    // 영어로 보는 학생 → 원문 그대로
    expect(translationForViewer(msg, 'en')).toBe('Hello from Nigeria');
    expect(needsViewerTranslation(msg, 'en')).toBe(false);
    // 한국어로 보는 사람 → 저장된 한국어 번역
    expect(translationForViewer(msg, 'ko')).toBe('나이지리아에서 인사해요');
    expect(needsViewerTranslation(msg, 'ko')).toBe(false);
    // 미얀마어로 보는 학생 → 아직 없음 → 화면에서 무료 번역
    expect(translationForViewer(msg, 'my')).toBe('');
    expect(needsViewerTranslation(msg, 'my')).toBe(true);
    expect(translationSource(msg)).toBe('나이지리아에서 인사해요');
  });

  it('선생님 한국어 공지 — 한국어 보는 학생은 그대로, 영어 보는 학생은 번역 필요', () => {
    const msg = { id: 't1', text_original: '모두 화이팅!', text_ko: '모두 화이팅!', original_lang: 'ko', translated: { ko: '모두 화이팅!' }, student_lang: 'ko' };
    expect(translationForViewer(msg, 'ko')).toBe('모두 화이팅!');
    expect(needsViewerTranslation(msg, 'ko')).toBe(false);
    expect(needsViewerTranslation(msg, 'en')).toBe(true);
    expect(translationSource(msg)).toBe('모두 화이팅!');
  });

  it('viewerTextPlan — done / pending / failed / manual 4상태', () => {
    const msg = { id: 'm2', text_original: 'Hi', text_ko: '안녕', original_lang: 'en', translated: { en: 'Hi' } };
    expect(viewerTextPlan(msg, 'en').status).toBe('done');
    expect(viewerTextPlan(msg, 'ko')).toEqual({ main: '안녕', originalLine: 'Hi', status: 'done' });
    // 아직 번역 시도 전 → manual (원문 대신 기준 문장 보여줌)
    const manual = viewerTextPlan(msg, 'my');
    expect(manual.status).toBe('manual');
    expect(manual.main).toBe('안녕');
    // 번역 중
    expect(viewerTextPlan(msg, 'my', { pending: true }).status).toBe('pending');
    // 번역 성공
    const done = viewerTextPlan(msg, 'my', { ok: true, text: 'မင်္ဂလာပါ' });
    expect(done).toEqual({ main: 'မင်္ဂလာပါ', originalLine: 'Hi', status: 'done' });
    // 번역 실패 → 기준 문장(한국어 번역)으로 보여주고 + failed 안내
    const failed = viewerTextPlan(msg, 'my', { ok: false, text: '' });
    expect(failed.status).toBe('failed');
    expect(failed.main).toBe('안녕');
    expect(failed.originalLine).toBe('Hi');
  });
});

describe('🏘️ 도배 방지 3초 쿨다운 · 정렬 · 고정/삭제', () => {
  it('groupCooldownState — 마지막 전송에서 3초 전에는 막힌다', () => {
    expect(GROUP_COOLDOWN_MS).toBe(3000);
    expect(groupCooldownState(0, 5000)).toEqual({ ok: true, remainMs: 0 });
    expect(groupCooldownState(1000, 1000)).toEqual({ ok: false, remainMs: 3000 });
    expect(groupCooldownState(1000, 2500)).toEqual({ ok: false, remainMs: 1500 });
    expect(groupCooldownState(1000, 3999)).toEqual({ ok: false, remainMs: 1 });
    expect(groupCooldownState(1000, 4000)).toEqual({ ok: true, remainMs: 0 });
    expect(cooldownSec(1)).toBe(1);
    expect(cooldownSec(1500)).toBe(2);
    expect(cooldownSec(3000)).toBe(3);
    expect(cooldownSec(0)).toBe(0);
  });

  it('정렬 — 오래된 → 최신 · 📌 고정은 위에 최신순 · 숨김(삭제)은 기본 숨김', () => {
    const rows = [
      { id: 'b', thread: 'group', message_id: 'group_global_lounge', created_ts: 200, text_original: 'B' },
      { id: 'a', thread: 'group', message_id: 'group_global_lounge', created_ts: 100, text_original: 'A' },
      { id: 'p1', thread: 'group', message_id: 'group_global_lounge', created_ts: 50, text_original: '공지1', pinned: true },
      { id: 'p2', thread: 'group', message_id: 'group_global_lounge', created_ts: 80, text_original: '공지2', pinned: true },
      { id: 'd1', thread: 'group', message_id: 'group_global_lounge', created_ts: 150, text_original: '숨김', deleted: true },
      { id: 'x', thread: 'direct', message_id: 'direct_u1', created_ts: 300, text_original: '1:1' },
    ];
    expect(sortGroupMessages(rows).map((m) => m.id)).toEqual(['p1', 'p2', 'a', 'd1', 'b']);
    expect(visibleGroupMessages(rows).map((m) => m.id)).toEqual(['p1', 'p2', 'a', 'b']);
    expect(visibleGroupMessages(rows, { includeDeleted: true }).map((m) => m.id)).toEqual(['p1', 'p2', 'a', 'd1', 'b']);
    const { pinned, timeline } = splitPinnedGroupMessages(rows);
    expect(pinned.map((m) => m.id)).toEqual(['p2', 'p1']);
    expect(timeline.map((m) => m.id)).toEqual(['a', 'b']);
    expect(visibleGroupMessages(null)).toEqual([]);
  });

  it('내 메시지 판별 · 작성자 이름', () => {
    const mine = { owner_user_id: UID, student_uid: UID, student_name: 'Eddie' };
    const other = { owner_user_id: 'u2', student_uid: 'u2', student_name: 'Mina' };
    expect(isMyGroupMessage(mine, UID)).toBe(true);
    expect(isMyGroupMessage(other, UID)).toBe(false);
    expect(isMyGroupMessage(mine, '')).toBe(false);
    expect(groupAuthorName(mine)).toBe('Eddie');
    expect(groupAuthorName({ from_role: 'teacher', student_name: '' })).toBe('선생님');
    expect(groupAuthorName({ from_role: 'student', student_name: '' })).toBe('');
  });
});

describe('🏘️ 🚨 신고 저장 · 집계', () => {
  it('buildGroupReport — 신고자 본인 문서 · 사유 3종(rude/spam/other) · 원문 300자 제한', () => {
    expect(GROUP_REPORT_REASONS).toEqual(['rude', 'spam', 'other']);
    const msg = { id: 'm9', room_id: 'global_lounge', owner_user_id: 'u2', student_name: 'Mina', text_original: 'x'.repeat(500) };
    const rep = buildGroupReport({ message: msg, reporter: STUDENT, reason: 'spam', now: 5000 });
    expect(rep.owner_user_id).toBe(UID);
    expect(rep.reporter_uid).toBe(UID);
    expect(rep.reporter_name).toBe('Eddie');
    expect(rep.message_id).toBe('m9');
    expect(rep.room_id).toBe('global_lounge');
    expect(rep.reported_uid).toBe('u2');
    expect(rep.reported_name).toBe('Mina');
    expect(rep.message_text.length).toBe(300);
    expect(rep.reason).toBe('spam');
    expect(rep.created_ts).toBe(5000);
    // 알 수 없는 사유는 other
    expect(buildGroupReport({ message: msg, reporter: STUDENT, reason: 'weird' }).reason).toBe('other');
    for (const r of GROUP_REPORT_REASONS) {
      expect(translate('ko', GROUP_REPORT_REASON_KEYS[r])).toBeTruthy();
      expect(translate('en', GROUP_REPORT_REASON_KEYS[r])).toBeTruthy();
    }
  });

  it('countReportsByMessage · reportedIdsFor · parseReportedIds', () => {
    const reports = [
      { id: 'r1', message_id: 'm1', reporter_uid: UID, reason: 'rude' },
      { id: 'r2', message_id: 'm1', reporter_uid: 'u2', reason: 'spam' },
      { id: 'r3', message_id: 'm2', reporter_uid: UID, reason: 'other' },
    ];
    const map = countReportsByMessage(reports);
    expect(map.get('m1')).toBe(2);
    expect(map.get('m2')).toBe(1);
    expect(map.get('m3')).toBeUndefined();
    expect([...reportedIdsFor(reports, UID)].sort()).toEqual(['m1', 'm2']);
    expect([...reportedIdsFor(reports, 'u9')]).toEqual([]);
    expect(parseReportedIds('["m1","m2"]')).toEqual(['m1', 'm2']);
    expect(parseReportedIds('broken')).toEqual([]);
    expect(parseReportedIds(null)).toEqual([]);
  });
});

describe('🏘️ 저장 방식 — 새 컬렉션 talk_group_messages (1:1 과 완전 분리 · 규칙 변경 0 · ₩0)', () => {
  it('단체방은 talk_group_messages · 신고는 talk_group_reports · 1:1 컬렉션은 건드리지 않는다', () => {
    expect(GROUP_COLLECTION).toBe('talk_group_messages');
    expect(GROUP_REPORT_COLLECTION).toBe('talk_group_reports');
    const svc = read('src/lib/groupService.js');
    // 1:1 컬렉션을 단체방 서비스가 전혀 쓰지 않는다(섞임 0)
    expect(svc).not.toMatch(/['"]student_message_replies['"]/);
    expect(svc).not.toMatch(/['"]student_messages['"]/);
    expect(svc).not.toContain('REPLY_COL');
    expect(svc).not.toContain('MSG_COL');
    expect(svc).toContain("collection(db, GROUP_COLLECTION)");
    expect(svc).toContain("collection(db, GROUP_REPORT_COLLECTION)");
    expect(svc).toContain("where('room_id', '==', roomId)");
    expect(svc).toContain('limit(max)');
    expect(svc).toContain("updateDoc(doc(db, GROUP_COLLECTION, String(messageId)), { pinned: !!pinned })");
    expect(svc).toContain('deleted: true');
    expect(svc).toContain("deleted_by: String(by || '')");
    expect(svc).toContain('deleteDoc(doc(db, GROUP_COLLECTION, String(messageId)))');
    expect(svc).toContain('deleted: false');
  });

  it('무료만 — onSnapshot 없음 · tier free helper 재사용 · 유료 API 없음', () => {
    const svc = read('src/lib/groupService.js');
    expect(svc).not.toMatch(/onSnapshot\s*\(/);
    expect(svc).not.toMatch(/tier\s*:\s*['"](?!free)/);
    expect(svc).toContain('translateToKorean');
    expect(svc).toContain('translateFreeText');
    expect(svc).not.toMatch(/https?:\/\//);
    const core = read('src/lib/groupRoomsCore.js');
    expect(core).not.toMatch(/fetch\s*\(/);
    expect(core).not.toMatch(/onSnapshot\s*\(/);
  });

  it('1:1 메신저 서비스는 그대로 — student_message_replies 조회·저장 무손상', () => {
    const ms = read('src/lib/messengerService.js');
    expect(ms).toContain("export const REPLY_COL = 'student_message_replies'");
    expect(ms).toContain("export const MSG_COL = 'student_messages'");
    expect(ms).toContain('export async function sendStudentDirectMessage');
    expect(ms).toContain('export async function sendStudentReply');
    expect(ms).not.toContain('talk_group_messages');
    expect(ms).not.toContain('thread: \'group\'');
  });
});

describe('🏘️ 학생 화면 — 독립 탭 · 3초 안내 카드 · 신고 · 삭제 · 3초 쿨다운', () => {
  it('StudentApp — 🏘️ 단체방 탭 추가(기존 💬 선생님 · 🎙️ 보이스 짝꿍 그대로)', () => {
    const app = read('src/components/StudentApp.jsx');
    expect(app).toContain("import GroupRoomsApp from './GroupRoomsApp.jsx';");
    expect(app).toContain('data-testid="tab-groups"');
    expect(app).toContain("t('app.groupTab')");
    expect(app).toContain("tab === 'groups' ? (");
    expect(app).toContain('<GroupRoomsApp user={user} t={t} lang={lang} />');
    // 기존 탭·보이스·공지·1:1 입력 바 무손상
    for (const s of ['data-testid="tab-chat"', 'data-testid="tab-voice"', '<VoicePairApp user={user} t={t} lang={lang} />', '<OfficialAnnouncementCard lang={lang} />', 'data-testid="composer-bar"', 'sendStudentDirectMessage({']) {
      expect(app).toContain(s);
    }
    // 해시 라우팅 groups
    expect(app).toContain('/(^|[#&?/])groups/.test(hash)');
  });

  it('GroupRoomsApp — 큰 방 탭 3개 · 첫 접속 3단계 안내 카드(닫으면 다시 안 뜸) · 입력/전송/마이크', () => {
    const g = read('src/components/GroupRoomsApp.jsx');
    expect(g).toContain('GROUP_ROOMS.map((r) => (');
    expect(g).toContain('data-testid={`group-room-tab-${r.id}`}');
    expect(g).toContain('data-testid="group-room-tabs"');
    // 3단계 안내 카드: 방 고르기 → 인사 쓰기 → 자동 번역으로 소통!
    expect(g).toContain('title={t(\'app.groupTutorialTitle\')}');
    expect(g).toContain("tid: 'group-tutorial-step-1'");
    expect(g).toContain("tid: 'group-tutorial-step-2'");
    expect(g).toContain("tid: 'group-tutorial-step-3'");
    expect(g).toContain('onFinish={finishTutorial}');
    expect(g).toContain('lsSet(GROUP_TUTORIAL_KEY, \'1\')');
    expect(g).toContain('useState(() => lsGet(GROUP_TUTORIAL_KEY) !== \'1\')');
    expect(g).toContain('data-testid="group-tutorial-reopen"');
    // 입력·전송·새로고침·빈 상태
    for (const tid of ['group-input', 'group-send', 'group-mic', 'group-refresh', 'group-empty', 'group-composer-bar', 'group-pinned-section']) {
      expect(g).toContain(`data-testid="${tid}"`);
    }
  });

  it('GroupRoomsApp — 🚨 신고(사유 저장) · 내 메시지 🗑 삭제 · 3초 쿨다운', () => {
    const g = read('src/components/GroupRoomsApp.jsx');
    expect(g).toContain('data-testid={`group-report-${id}`}');
    expect(g).toContain('data-testid="group-report-sheet"');
    expect(g).toContain('data-testid={`group-report-reason-${r}`}');
    expect(g).toContain('data-testid="group-report-submit"');
    expect(g).toContain('reportGroupMessage({ message: reportMsg, reporter: user || {}, reason: reportReason })');
    expect(g).toContain('data-testid={`group-delete-${id}`}');
    expect(g).toContain('data-testid={`group-delete-confirm-${id}`}');
    expect(g).toContain('softDeleteGroupMessage(id, { by: \'student\', uid })');
    // 내 메시지에만 삭제 · 남의 메시지에만 신고
    expect(g).toContain('{mine ? (');
    // 3초 쿨다운
    expect(g).toContain('groupCooldownState(lastSentRef.current, Date.now())');
    expect(g).toContain('setCooldownUntil(lastSentRef.current + 3000)');
    expect(g).toContain('disabled={sending || cooldownActive || !text.trim()}');
    expect(g).toContain('data-testid="group-cooldown"');
    expect(g).toContain("t('app.groupCooldown', { n: cooldownLeft })");
    // 번역: 자동(최신 15건) + 수동 버튼 + 원문 줄
    expect(g).toContain('translateGroupTextForViewer(translationSource(m), code)');
    expect(g).toContain('data-testid={`group-translate-${id}`}');
    expect(g).toContain('data-testid={`group-original-${id}`}');
    expect(g).toContain('splitPinnedGroupMessages(messages)');
  });
});

describe('🏘️ 선생님(관리자) — 공지 상단 고정 · 숨김/복원/완전 삭제 · 단체방 공지 보내기', () => {
  it('TeacherApp — 🏘️ 단체방 탭 추가, 기존 인박스·보낸 공지 그대로', () => {
    const tapp = read('src/components/TeacherApp.jsx');
    expect(tapp).toContain("import GroupRoomsAdmin from './GroupRoomsAdmin.jsx';");
    expect(tapp).toContain('data-testid="tab-groups"');
    expect(tapp).toContain('🏘️ 단체방');
    expect(tapp).toContain(") : tab === 'groups' ? (");
    expect(tapp).toContain('<GroupRoomsAdmin user={user} t={t} showToast={showToast} />');
    for (const s of ['data-testid="tab-chats"', 'data-testid="tab-sent"', 'data-testid="chat-list"', 'data-testid="messenger-sent"', 'applyDirectRepliesToSummaries(map, feed.replies, feed.messages.map((m) => m.id));']) {
      expect(tapp).toContain(s);
    }
  });

  it('GroupRoomsAdmin — 📌 고정 · 🙈 소프트 삭제 · ♻️ 복원 · ❌ 확인 후 하드 삭제 · 신고 목록 · 선생님 글쓰기', () => {
    const a = read('src/components/GroupRoomsAdmin.jsx');
    expect(a).toContain('loadGroupAdminBundle()');
    expect(a).toContain('data-testid={`group-admin-room-tab-${r.id}`}');
    expect(a).toContain('data-testid={`group-admin-pin-${id}`}');
    expect(a).toContain('setGroupMessagePinned(id, !m.pinned)');
    expect(a).toContain('data-testid={`group-admin-softdelete-${id}`}');
    expect(a).toContain("softDeleteGroupMessage(id, { by: 'teacher', uid: String(user?.uid || '') })");
    expect(a).toContain('data-testid={`group-admin-restore-${id}`}');
    expect(a).toContain('restoreGroupMessage(id)');
    expect(a).toContain('data-testid={`group-admin-harddelete-${id}`}');
    expect(a).toContain('data-testid={`group-admin-harddelete-confirm-${id}`}');
    expect(a).toContain('hardDeleteGroupMessage(id)');
    expect(a).toContain('data-testid="group-admin-report-list"');
    expect(a).toContain('data-testid="group-admin-input"');
    expect(a).toContain('data-testid="group-admin-send"');
    expect(a).toContain('data-testid="group-admin-pin-new"');
    expect(a).toContain("role: 'teacher'");
    expect(a).toContain('pinned: pinNew');
    // 1:1 학생 메시지 컬렉션은 건드리지 않는다
    expect(a).not.toContain('student_message_replies');
    expect(a).not.toContain('student_messages');
  });
});

describe('🏘️ 문구 (11개 언어) · 금지어 0건 · SW kct-v1.0.5', () => {
  const KEYS = [
    'groupTab', 'groupSubtitle', 'groupGlobalLounge', 'groupGlobalClass', 'groupMyanmarClass',
    'groupGlobalLoungeDesc', 'groupGlobalClassDesc', 'groupMyanmarClassDesc',
    'groupTutorialTitle', 'groupT1Title', 'groupT1Desc', 'groupT2Title', 'groupT2Desc', 'groupT3Title', 'groupT3Desc',
    'groupStartBtn', 'groupSkipBtn', 'groupReopen', 'groupInputPlaceholder', 'groupEmpty', 'groupLoading',
    'groupCooldown', 'groupSent', 'groupSendFail', 'groupMyMsg', 'groupDelete', 'groupDeleteConfirm', 'groupDeleted',
    'groupReport', 'groupReportTitle', 'groupReportRude', 'groupReportSpam', 'groupReportOther', 'groupReported',
    'groupTranslating', 'groupTranslateFail', 'groupTranslateNow', 'groupTeacher', 'groupPinnedNotice', 'groupRefresh',
    'groupLiveOn', 'groupLivePaused', 'groupLiveOffline', 'groupLiveConnecting', 'groupNewMessages',
  ];

  it('11개 언어 모두 단체방 키가 있고, 한국어 외 언어에는 한글이 없다', () => {
    expect(UI_LOCALE_CODES).toHaveLength(11);
    for (const c of UI_LOCALE_CODES) {
      for (const k of KEYS) {
        expect(DICTS[c][`app.${k}`], `${c} app.${k}`).toBeTruthy();
      }
    }
    for (const c of UI_LOCALE_CODES.filter((x) => x !== 'ko')) {
      for (const k of KEYS) {
        expect(HANGUL.test(DICTS[c][`app.${k}`]), `${c} app.${k}`).toBe(false);
      }
    }
  });

  it('3단계 안내 문구 — 방 고르기 → 인사 쓰기 → 자동 번역으로 소통! (ko) / en', () => {
    expect(translate('ko', 'app.groupT1Title')).toContain('방 고르기');
    expect(translate('ko', 'app.groupT2Title')).toContain('인사 쓰기');
    expect(translate('ko', 'app.groupT3Title')).toContain('자동 번역으로 소통');
    expect(translate('en', 'app.groupTutorialTitle')).toMatch(/3 seconds/);
    expect(translate('en', 'app.groupT1Title')).toMatch(/Pick a room/i);
    expect(translate('en', 'app.groupT2Title')).toMatch(/Say hello/i);
    expect(translate('en', 'app.groupT3Title')).toMatch(/auto-translate/i);
    expect(translate('en', 'app.groupTab')).toBe('Group Rooms');
    expect(translate('my', 'app.groupTab')).toContain('အဖွဲ့ခန်');
  });

  it('금지어 0건 — e스포츠 · 국가공인 · 취업 보장 · 무료 자격증 없음 (에듀스포츠/EduSports 만)', () => {
    const files = [
      'src/lib/groupRoomsCore.js', 'src/lib/groupService.js', 'src/lib/groupTranslations.js',
      'src/components/GroupRoomsApp.jsx', 'src/components/GroupRoomsAdmin.jsx',
      'src/components/StudentApp.jsx', 'src/components/TeacherApp.jsx', 'src/lib/i18n.js', 'public/sw.js',
    ];
    const bad = /e\s*스포츠|국가공인|취업\s*보장|무료\s*자격증/i;
    for (const f of files) {
      expect(bad.test(read(f)), f).toBe(false);
    }
  });

  it('SW kct-v1.0.6 · 단체방 3개 · 3초 자동 반영 기록', () => {
    const sw = read('public/sw.js');
    expect(sw).toContain("const VERSION = 'kct-v1.0.8';");
    expect(sw).toContain('단체방 3개');
    expect(sw).toContain('global_lounge');
    expect(sw).toContain('global_class');
    expect(sw).toContain('myanmar_class');
    expect(sw).toContain('talk_group_messages');
    expect(sw).toContain('3초 쿨다운');
    expect(sw).toContain('진짜 실시간');
  });
});

describe('⚡ v1.0.6 — 진짜 실시간(3초 자동 반영) · 카톡형 말풍선 · 자동 스크롤', () => {
  it('실시간 상수 — 3초 폴링 · 3초 겹침 · 2분 재동기화 (무료 Spark 보호)', () => {
    expect(GROUP_POLL_MS).toBe(3000);
    expect(GROUP_POLL_OVERLAP_MS).toBe(3000);
    expect(GROUP_RESYNC_MS).toBe(120000);
  });

  it('커서 — 첫 커서는 지금-15초(시계 오차 여유) · 증분 조회는 3초 겹침 · 다음 커서는 최신 ts', () => {
    const now = 1000000;
    // 빈 방 → now-15초
    expect(initialGroupCursor([], now)).toBe(now - 15000);
    // 오래된 글만 있는 방 → 여전히 now-15초
    expect(initialGroupCursor([{ created_ts: now - 999999 }], now)).toBe(now - 15000);
    // 방금 온 글 → 그 시각
    expect(initialGroupCursor([{ created_ts: now - 1000 }], now)).toBe(now - 1000);
    // 미래로 튀는 기기 시계는 now+5초로 제한
    expect(initialGroupCursor([{ created_ts: now + 999999 }], now)).toBe(now + 5000);
    expect(groupMaxTs([{ created_ts: 50 }, { created_ts: 900 }, { created_ts: 'x' }])).toBe(900);
    expect(groupPollSince(0)).toBe(0);
    expect(groupPollSince(10000)).toBe(7000);
    expect(groupPollSince(2000)).toBe(1);
    expect(nextGroupCursor([{ created_ts: 12000 }, { created_ts: 11000 }], 10000)).toBe(12000);
    expect(nextGroupCursor([], 10000)).toBe(10000);
  });

  it('병합 — id 기준 새 문서 우선 · 바뀐 게 없으면 changed:false(화면 갱신 0)', () => {
    const a = { id: 'm1', room_id: 'global_lounge', created_ts: 100, text_original: 'hi', text_ko: '안녕', original_lang: 'en', deleted: false, pinned: false, student_name: 'Eddie' };
    const b = { id: 'm2', room_id: 'global_lounge', created_ts: 200, text_original: 'yo', text_ko: '요', original_lang: 'en', deleted: false, pinned: false, student_name: 'Mina' };
    const first = mergeGroupMessages([], [a]);
    expect(first.changed).toBe(true);
    expect(first.list.map((m) => m.id)).toEqual(['m1']);
    // 같은 문서 다시 → changed:false
    expect(mergeGroupMessages(first.list, [{ ...a }]).changed).toBe(false);
    // 새 문서 → changed:true
    const second = mergeGroupMessages(first.list, [b]);
    expect(second.changed).toBe(true);
    expect(second.list.map((m) => m.id).sort()).toEqual(['m1', 'm2']);
    // 수정(삭제/고정) → changed:true · 새 문서 우선
    const third = mergeGroupMessages(second.list, [{ ...a, deleted: true }]);
    expect(third.changed).toBe(true);
    expect(third.list.find((m) => m.id === 'm1').deleted).toBe(true);
    expect(sameGroupMessage(a, { ...a })).toBe(true);
    expect(sameGroupMessage(a, { ...a, pinned: true })).toBe(false);
    // 정렬은 기존 sortGroupMessages 몫 — 병합은 id 중복만 제거
    expect(mergeGroupMessages(second.list, [b]).changed).toBe(false);
  });

  it('목록 지문 — 내용이 같으면 같은 지문, 다르면 달라진다', () => {
    const rows = [
      { id: 'm1', created_ts: 100, text_ko: '안녕', deleted: false, pinned: false },
      { id: 'm2', created_ts: 200, text_ko: '요', deleted: false, pinned: false },
    ];
    expect(groupMessagesSignature(rows)).toBe(groupMessagesSignature([...rows]));
    expect(groupMessagesSignature(rows)).not.toBe(groupMessagesSignature([{ ...rows[0], deleted: true }, rows[1]]));
    expect(groupMessagesSignature(rows)).not.toBe(groupMessagesSignature([rows[0]]));
  });

  it('isNearBottom — 맨 아래 근처면 true, 위로 올려 읽는 중이면 false', () => {
    expect(isNearBottom({ scrollTop: 900, scrollHeight: 1400, clientHeight: 500 })).toBe(true);
    expect(isNearBottom({ scrollTop: 860, scrollHeight: 1400, clientHeight: 500 })).toBe(true);
    expect(isNearBottom({ scrollTop: 400, scrollHeight: 1400, clientHeight: 500 })).toBe(false);
    expect(isNearBottom({ scrollTop: 0, scrollHeight: 0, clientHeight: 0 })).toBe(true);
  });

  it('groupLiveState — live / paused / connecting / offline', () => {
    const now = 100000;
    expect(groupLiveState({ visible: false, connected: true, lastOkAt: now, now })).toBe('paused');
    expect(groupLiveState({ visible: true, connected: false, now })).toBe('connecting');
    expect(groupLiveState({ visible: true, connected: true, lastOkAt: now, now })).toBe('live');
    expect(groupLiveState({ visible: true, connected: true, lastOkAt: now - 20000, now })).toBe('offline');
  });

  it('날짜 구분선 · 언어 배지 · 타임라인 항목', () => {
    const d1 = Date.UTC(2026, 11, 30, 1, 0, 0); // 2026-12-30 10:00 KST
    const d2 = Date.UTC(2026, 11, 30, 15, 30, 0); // 2026-12-31 00:30 KST
    const rows = [
      { id: 'a', created_ts: d1, original_lang: 'en' },
      { id: 'b', created_ts: d1 + 1000, original_lang: 'my' },
      { id: 'c', created_ts: d2, original_lang: 'ko' },
    ];
    expect(groupDayKey(rows[0])).toBe('2026-12-30');
    expect(groupDayKey(rows[2])).toBe('2026-12-31');
    expect(groupLangBadge(rows[0])).toBe('EN');
    expect(groupLangBadge(rows[1])).toBe('MY');
    expect(groupLangBadge({ student_lang: 'hi' })).toBe('HI');
    expect(groupLangBadge({})).toBe('');
    const items = groupTimelineItems(rows);
    expect(items.map((it) => it.type)).toEqual(['day', 'msg', 'msg', 'day', 'msg']);
    expect(items[0].day).toBe('2026-12-30');
    expect(items[3].day).toBe('2026-12-31');
  });

  it('새 메시지 수 — 남의 새 글만 세고(내 글 제외) · 내 새 글은 따로 감지', () => {
    const me = { id: 'me1', owner_user_id: UID, student_uid: UID, created_ts: 300 };
    const other = { id: 'o1', owner_user_id: 'u2', student_uid: 'u2', created_ts: 400 };
    const prev = [{ id: 'p1', owner_user_id: UID, created_ts: 100 }];
    expect(countNewGroupMessages(prev, [{ id: 'p1', owner_user_id: UID }, other], UID)).toBe(1);
    expect(countNewGroupMessages(prev, [{ id: 'p1' }, other, me], UID)).toBe(1);
    expect(countNewGroupMessages(prev, [{ id: 'p1' }, me], UID)).toBe(0);
    expect(hasNewMyGroupMessage(prev, [{ id: 'p1' }, me], UID)).toBe(true);
    expect(hasNewMyGroupMessage(prev, [{ id: 'p1' }, other], UID)).toBe(false);
  });

  it('서비스 — pollGroupUpdates 는 created_ts 증분(단일 필드) + orderBy + limit · onSnapshot 없음 · 무료만', () => {
    const svc = read('src/lib/groupService.js');
    expect(svc).toContain('export async function pollGroupUpdates(sinceTs');
    expect(svc).toContain("where('created_ts', '>', since)");
    expect(svc).toContain("orderBy('created_ts', 'asc')");
    expect(svc).toContain('limit(max)');
    expect(svc).toContain('if (since <= 0) return [];');
    expect(svc).not.toMatch(/onSnapshot\s*\(/);
    expect(svc).not.toMatch(/https?:\/\//);
    // 1:1 컬렉션과 여전히 완전 분리
    expect(svc).not.toMatch(/['"]student_message_replies['"]/);
    expect(svc).not.toMatch(/['"]student_messages['"]/);
  });

  it('학생 GroupRoomsApp — 3초 자동 반영 · 🟢 실시간 연결됨 · 엔터 즉시 전송 · ↓ 새 메시지 · 📌 1줄 배너 · 날짜 구분선 · 언어 배지', () => {
    const g = read('src/components/GroupRoomsApp.jsx');
    expect(g).toContain('pollGroupUpdates(groupPollSince(cursorRef.current))');
    expect(g).toContain('setInterval(poll, GROUP_POLL_MS)');
    expect(g).toContain('GROUP_RESYNC_MS');
    expect(g).toContain("document.visibilityState !== 'hidden'");
    expect(g).toContain("addEventListener('visibilitychange', onVis)");
    expect(g).toContain('data-testid="group-live-status"');
    expect(g).toContain("t('app.groupLiveOn')");
    expect(g).toContain("t('app.groupLivePaused')");
    expect(g).toContain("t('app.groupLiveOffline')");
    expect(g).toContain('data-testid="group-new-messages-btn"');
    expect(g).toContain("t('app.groupNewMessages', { n: newBelow })");
    expect(g).toContain('data-testid="group-pinned-banner"');
    expect(g).toContain('groupTimelineItems(timeline)');
    expect(g).toContain('className="day-sep"');
    expect(g).toContain('data-testid={`group-lang-${id}`}');
    expect(g).toContain('type="text"');
    expect(g).toContain("e.key === 'Enter' && !e.nativeEvent?.isComposing");
    expect(g).toContain('enterKeyHint="send"');
    expect(g).toContain('scrollToBottom');
    expect(g).toContain('group-new-btn');
    expect(g).toContain('mergeGroupMessages(prev, incoming)');
    expect(g).toContain('isNearBottom(');
    expect(g).toContain('initialGroupCursor(');
    // 기존 기능 무손상
    for (const s of ['GROUP_TUTORIAL_KEY', 'groupCooldownState', 'softDeleteGroupMessage', 'reportGroupMessage', 'translateGroupTextForViewer', 'startSpeechSession']) {
      expect(g).toContain(s);
    }
  });

  it('선생님 GroupRoomsAdmin — 카톡형 타임라인 · 고정된 하단 입력바(엔터 전송 + 📌 핀 토글 + 🎤) · ⋯ 메뉴 · 🚨 신고 배지/시트 · 숨긴 메시지 섹션', () => {
    const a = read('src/components/GroupRoomsAdmin.jsx');
    expect(a).toContain('pollGroupUpdates(groupPollSince(cursorRef.current))');
    expect(a).toContain('setInterval(poll, GROUP_POLL_MS)');
    expect(a).toContain("addEventListener('visibilitychange', onVis)");
    expect(a).toContain('data-testid="group-admin-live-status"');
    expect(a).toContain('data-testid="group-admin-composer-bar"');
    expect(a).toContain('data-testid="group-admin-mic"');
    expect(a).toContain('data-testid="group-admin-pin-new"');
    expect(a).toContain('data-testid={`group-admin-menu-${id}`}');
    expect(a).toContain('data-testid={`group-admin-actions-${id}`}');
    expect(a).toContain('data-testid="group-admin-report-badge"');
    expect(a).toContain('data-testid="group-admin-report-sheet"');
    expect(a).toContain('data-testid="group-admin-hidden-section"');
    expect(a).toContain('data-testid="group-admin-hidden-toggle"');
    expect(a).toContain('data-testid="group-pinned-banner"');
    expect(a).toContain('groupTimelineItems(timeline)');
    expect(a).toContain('data-testid="group-admin-new-messages-btn"');
    expect(a).toContain("e.key === 'Enter' && !e.nativeEvent?.isComposing");
    expect(a).toContain('type="text"');
    expect(a).toContain('initialGroupCursor(');
    expect(a).toContain('mergeGroupMessages(prev[rid] || [], [r])');
    // 기존 기능 무손상
    for (const s of ['setGroupMessagePinned', 'softDeleteGroupMessage', 'restoreGroupMessage', 'hardDeleteGroupMessage', 'countReportsByMessage', 'startSpeechSession']) {
      expect(a).toContain(s);
    }
    expect(a).not.toContain('student_message_replies');
    expect(a).not.toContain('student_messages');
    expect(a).not.toMatch(/onSnapshot\s*\(/);
  });

  it('TeacherApp — 단체방 탭은 카톡형 채팅에 집중(인박스 히어로 숨김) · 아래 입력바 공간 확보 · 다른 탭 그대로', () => {
    const tapp = read('src/components/TeacherApp.jsx');
    expect(tapp).toContain("tab === 'groups' ? 'group-tab-scroll' : ''");
    expect(tapp).toContain("tab !== 'groups' && tab !== 'learning' ? (\n            <div className=\"inbox-hero\">");
    expect(tapp).toContain("{tab !== 'groups' && tab !== 'learning' && showTutorial ? (");
    expect(tapp).toContain('data-testid="tab-chats"');
    expect(tapp).toContain('data-testid="tab-sent"');
    expect(tapp).toContain('<GroupRoomsAdmin user={user} t={t} showToast={showToast} />');
    const css = read('src/styles.css');
    expect(css).toContain('.group-tab-scroll');
    expect(css).toContain('.group-sticky-head');
    expect(css).toContain('.gmsg.is-mine .gmsg-bubble');
    expect(css).toContain('.group-new-btn');
    expect(css).toContain('.group-pin-toggle.is-on');
  });

  it('v1.0.6 문구 — 실시간 상태 5키가 11개 언어에 있고 한국어 외에는 한글이 없다', () => {
    const keys = ['groupLiveOn', 'groupLivePaused', 'groupLiveOffline', 'groupLiveConnecting', 'groupNewMessages'];
    for (const c of UI_LOCALE_CODES) {
      for (const k of keys) {
        expect(DICTS[c][`app.${k}`], `${c} app.${k}`).toBeTruthy();
      }
    }
    for (const c of UI_LOCALE_CODES.filter((x) => x !== 'ko')) {
      for (const k of keys) {
        expect(HANGUL.test(DICTS[c][`app.${k}`]), `${c} app.${k}`).toBe(false);
      }
    }
    expect(translate('ko', 'app.groupLiveOn')).toBe('실시간 연결됨');
    expect(translate('ko', 'app.groupNewMessages', { n: 3 })).toBe('↓ 새 메시지 3개');
    expect(translate('en', 'app.groupLiveOn')).toBe('Live');
    expect(translate('en', 'app.groupNewMessages', { n: 2 })).toBe('↓ 2 new messages');
  });
});
