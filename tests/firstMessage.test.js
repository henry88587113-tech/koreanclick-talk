import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  DIRECT_THREAD_PREFIX,
  directThreadId,
  isDirectThreadReply,
  directThreadReplies,
} from '../src/lib/messengerCore.js';
import { applyDirectRepliesToSummaries } from '../src/lib/teacherCore.js';
import { translate, DICTS, UI_LOCALE_CODES } from '../src/lib/i18n.js';
import {
  OFFICIAL_ANNOUNCEMENT,
  officialAnnouncementFor,
} from '../src/lib/officialAnnouncement.js';

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

describe('📢 공지 카드 기본 1줄 접기 배너 (v1.0.4)', () => {
  it('ko/en 배너 문구 — 📢 2027 시작 가이드 (90초 영상) + [열기 ▼] / [접기 ▲]', () => {
    const ko = OFFICIAL_ANNOUNCEMENT.ko;
    expect(ko.bannerTitle).toBe('📢 2027 시작 가이드 (90초 영상)');
    expect(ko.openBtn).toBe('열기 ▼');
    expect(ko.closeBtn).toBe('접기 ▲');
    const en = OFFICIAL_ANNOUNCEMENT.en;
    expect(en.bannerTitle).toMatch(/2027 Start Guide/);
    expect(en.bannerTitle).toMatch(/90/);
    expect(en.openBtn).toMatch(/Open/);
    expect(en.closeBtn).toMatch(/Close/);
    // 다른 언어는 English 폴백 (기존 규칙 그대로)
    expect(officialAnnouncementFor('vi').bannerTitle).toBe(en.bannerTitle);
    // EN 문구에 한글 없음 · KO 문구에 한글 있음
    expect(/[가-힣]/.test(en.bannerTitle + en.openBtn + en.closeBtn)).toBe(false);
    expect(/[가-힣]/.test(ko.bannerTitle + ko.openBtn + ko.closeBtn)).toBe(true);
  });

  it('카드 기본값 = 접힘(collapsed=true) · [열기] 토글 버튼 · 펼치면 기존 4단계 카드+영상 버튼 그대로', () => {
    const card = read('src/components/OfficialAnnouncementCard.jsx');
    expect(card).toContain('const [collapsed, setCollapsed] = useState(true);');
    expect(card).toContain('data-testid="official-toggle"');
    expect(card).toContain('data-collapsed={collapsed ? \'true\' : \'false\'}');
    expect(card).toContain('aria-expanded={collapsed ? \'false\' : \'true\'}');
    expect(card).toContain('{collapsed ? null : (');
    expect(card).toContain('data-testid="official-banner-title"');
    expect(card).toContain('data-testid="official-announcement-body"');
    // 펼친 카드의 기존 요소(무손상)
    for (const tid of ['official-title', 'official-video-btn', 'official-item-${i + 1}', 'official-start-link', 'official-other-toggle']) {
      expect(card).toContain(tid);
    }
    expect(card).toContain('target="_blank"');
    expect(card).toContain('rel="noopener noreferrer"');
    // 펼친 카드 = 영상 버튼이 본문 안에 있음(접힘 상태에서는 렌더 안 함)
    expect(card.indexOf('{collapsed ? null : (')).toBeLessThan(card.indexOf('data-testid="official-video-btn"'));
    // 정적 코드(₩0) — 네트워크·Firestore 쓰기 없음
    const lib = read('src/lib/officialAnnouncement.js');
    expect(/\bfetch\s*\(|XMLHttpRequest|axios/.test(card + lib)).toBe(false);
    expect(/addDoc|setDoc|updateDoc|deleteDoc/.test(card + lib)).toBe(false);
    // CSS — 접힌 카드·배너 스타일 존재
    const css = read('src/styles.css');
    expect(css).toContain('.official-card.is-collapsed');
    expect(css).toContain('.official-banner');
  });
});

describe('💬 학생이 선생님께 먼저 메시지 보내기 (direct 스레드 · 규칙 변경 0)', () => {
  const UID = 'u_eddie_123';
  const KEY = `${DIRECT_THREAD_PREFIX}${UID}`;

  it('directThreadId · isDirectThreadReply — 학생 uid 별 스레드 키', () => {
    expect(DIRECT_THREAD_PREFIX).toBe('direct_');
    expect(directThreadId(UID)).toBe(KEY);
    expect(directThreadId('')).toBe('direct_');
    expect(isDirectThreadReply({ message_id: KEY, student_uid: UID })).toBe(true);
    // 다른 학생 스레드·일반 선생님 메시지 답장은 direct 가 아니다
    expect(isDirectThreadReply({ message_id: KEY, student_uid: 'other' })).toBe(false);
    expect(isDirectThreadReply({ message_id: 'msg_abc', student_uid: UID })).toBe(false);
    expect(isDirectThreadReply({ message_id: 'msg_direct_1', student_uid: UID })).toBe(false);
    expect(isDirectThreadReply(null)).toBe(false);
  });

  it('directThreadReplies — 내 direct 스레드만 시간순 · 일반 답장은 제외', () => {
    const replies = [
      { id: 't2', message_id: KEY, student_uid: UID, from_role: 'teacher', created_ts: 200 },
      { id: 'm1', message_id: 'msg_abc', student_uid: UID, from_role: 'student', created_ts: 150 },
      { id: 's1', message_id: KEY, student_uid: UID, from_role: 'student', created_ts: 100 },
      { id: 'x1', message_id: 'direct_other', student_uid: 'other', from_role: 'student', created_ts: 120 },
    ];
    expect(directThreadReplies(replies, UID).map((r) => r.id)).toEqual(['s1', 't2']);
    expect(directThreadReplies(replies, '')).toEqual([]);
    expect(directThreadReplies(null, UID)).toEqual([]);
  });

  it('서비스 — sendStudentDirectMessage 는 기존 student_message_replies 컬렉션·같은 스키마로 저장', () => {
    const svc = read('src/lib/messengerService.js');
    expect(svc).toContain('export async function sendStudentDirectMessage');
    expect(svc).toContain('message_id: directThreadId(uid)');
    expect(svc).toContain("thread: 'direct'");
    expect(svc).toContain("owner_user_id: uid");
    expect(svc).toContain("addDoc(collection(db, REPLY_COL), reply)");
    expect(svc).toContain("export const REPLY_COL = 'student_message_replies'");
    expect(svc).not.toMatch(/onSnapshot\s*\(/);
    expect(svc).not.toMatch(/tier\s*:\s*['"](?!free)/);
  });

  it('학생 화면 — 입력칸·마이크·전송이 targetMessage 없이도 항상 활성 · 초1·70대 placeholder', () => {
    const app = read('src/components/StudentApp.jsx');
    expect(app).not.toContain('disabled={!targetMessage}');
    expect(app).toContain('disabled={sending || !replyText.trim()}');
    expect(app).toContain("t('app.firstMessagePlaceholder')");
    expect(app).toContain('sendStudentDirectMessage(');
    expect(app).toContain('directThreadReplies(replies, user?.uid)');
    expect(app).toContain('data-testid="student-direct-thread"');
    expect(app).toContain('data-testid="first-message-hint"');
    // 학생이 먼저 메시지를 보내면 '메시지 없음' 환영 카드는 숨김
    expect(app).toContain('messages.length === 0 && directReplies.length === 0');
    // targetMessage 가 있으면 기존 답장 흐름(sendStudentReply) 그대로
    expect(app).toContain('await sendStudentReply({ message: targetMessage, textOriginal: text, lang: studentLang })');
    expect(app).toContain('await sendStudentDirectMessage({');
    // 기존 탭·보이스 짝꿍·공지 카드·입력 바 무손상
    for (const s of ['data-testid="tab-chat"', 'data-testid="tab-voice"', '<VoicePairApp user={user} t={t} lang={lang} />', '<OfficialAnnouncementCard lang={lang} />', 'data-testid="composer-bar"', "'reply-input-empty'", "'reply-mic-empty'", "'reply-send-empty'"]) {
      expect(app).toContain(s);
    }
  });

  it('선생님 인박스 — 학생이 먼저 보낸 메시지가 요약(미리보기·답장 대기)에 반영', () => {
    const map = new Map([
      [UID, { student: { uid: UID, name: 'Eddie' }, messages: [], lastTs: 0, lastText: '', lastKind: '', unconfirmed: 0, pendingReply: false }],
      ['u2', { student: { uid: 'u2', name: 'Mina' }, messages: [], lastTs: 0, lastText: '', lastKind: '', unconfirmed: 0, pendingReply: false }],
    ]);
    const replies = [
      { id: 's1', message_id: KEY, student_uid: UID, from_role: 'student', text_ko: '안녕하세요 선생님! 메시지는 어떻게 보내나요?', text_original: 'Hello teacher!', created_ts: 1000 },
      // 일반 선생님 메시지에 붙은 답장은 여기서 처리하지 않는다(기존 경로)
      { id: 'r9', message_id: 'msg_abc', student_uid: UID, from_role: 'student', text_ko: '일반 답장', created_ts: 5000 },
    ];
    applyDirectRepliesToSummaries(map, replies, ['msg_abc']);
    const hit = map.get(UID);
    expect(hit.directThread).toBe(true);
    expect(hit.lastTs).toBe(1000);
    expect(hit.lastText).toContain('💬');
    expect(hit.lastText).toContain('메시지는 어떻게 보내나요');
    expect(hit.pendingReply).toBe(true);
    expect(hit.unconfirmed).toBe(0); // 선생님 공지 확인 수는 건드리지 않는다
    // 다른 학생은 그대로
    expect(map.get('u2').pendingReply).toBe(false);
    expect(map.get('u2').lastText).toBe('');

    // 선생님이 답장하면 → 답장 대기 해제 · 마지막 문구는 선생님 답장
    replies.push({ id: 't1', message_id: KEY, student_uid: UID, from_role: 'teacher', text_ko: '안녕하세요! 아래 칸에 쓰면 돼요.', created_ts: 2000 });
    applyDirectRepliesToSummaries(map, replies, ['msg_abc']);
    expect(hit.pendingReply).toBe(false);
    expect(hit.lastTs).toBe(2000);
    expect(hit.lastText).toContain('↩️');
    expect(hit.lastText).toContain('아래 칸에 쓰면 돼요');
  });

  it('선생님 화면 — 인박스 요약 반영 · 채팅방에서 학생 선메시지 수신·답장 가능', () => {
    const tapp = read('src/components/TeacherApp.jsx');
    expect(tapp).toContain('applyDirectRepliesToSummaries(map, feed.replies, feed.messages.map((m) => m.id));');
    expect(tapp).toContain('applyDirectRepliesToSummaries,');
    const room = read('src/components/TeacherRoom.jsx');
    expect(room).toContain("directThreadId,");
    expect(room).toContain("directThreadReplies(replies || [], student?.uid)");
    expect(room).toContain('data-testid="room-direct-thread"');
    // v1.0.7 — 말풍선 렌더 헬퍼로 정리(같은 data-testid: room-direct-msg-<id> · room-direct-reply-<id>)
    expect(room).toContain("testPrefix: 'room-direct-msg'");
    expect(room).toContain('`room-direct-reply-${r.id || r._id}`');
    // 선생님 메시지가 없어도 direct 스레드가 있으면 입력창·마이크·전송 활성 + 그 스레드로 답장
    expect(room).toContain('const sendTarget = useMemo(() => {');
    expect(room).toContain('id: directThreadId(student.uid)');
    expect(room).toContain('sendTeacherReply({ teacher: user || {}, message: sendTarget, textKo: ko })');
    // v1.0.8 — 대화가 아직 없어도(student.uid 있으면) 첫 1:1 메시지 입력창·마이크·전송 활성
    expect(room).toContain('disabled={!(sendTarget || student?.uid)}');
    expect(room).toContain('disabled={sending || !text.trim() || !(sendTarget || student?.uid)}');
    // 학생이 먼저 보낸 메시지가 있으면 '아직 대화가 없어요' 카드는 숨김
    expect(room).toContain('sortedAsc.length === 0 && directReplies.length === 0');
  });

  it('placeholder — ko 선생님께 메시지를 입력하세요… / en Type a message to your teacher… · 11개 언어 모두 존재', () => {
    expect(translate('ko', 'app.firstMessagePlaceholder')).toBe('선생님께 메시지를 입력하세요…');
    expect(translate('en', 'app.firstMessagePlaceholder')).toBe('Type a message to your teacher…');
    for (const c of UI_LOCALE_CODES) {
      for (const k of ['app.firstMessagePlaceholder', 'app.firstMessageHint', 'app.myMessage']) {
        expect(DICTS[c][k], `${c} ${k}`).toBeTruthy();
      }
    }
    const HANGUL = /[\u3131-\u318E\uAC00-\uD7A3]/;
    for (const c of UI_LOCALE_CODES.filter((x) => x !== 'ko')) {
      for (const k of ['app.firstMessagePlaceholder', 'app.firstMessageHint', 'app.myMessage']) {
        expect(HANGUL.test(DICTS[c][k]), `${c} ${k}`).toBe(false);
      }
    }
  });

  it('SW kct-v1.0.4 · 기존 3분 보이스 짝꿍 · 공지 접기·선메시지 기록', () => {
    const sw = read('public/sw.js');
    expect(sw).toContain("const VERSION = 'kct-v1.0.8';");
    expect(sw).toContain('3분 보이스 짝꿍');
    expect(sw).toContain('2027 시작 가이드');
    expect(sw).toContain('direct_<uid>');
  });
});
