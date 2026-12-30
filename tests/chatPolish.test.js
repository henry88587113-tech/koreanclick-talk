import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

/** v1.0.7~8 — 💬 카톡·왓츠앱 수준 초심플 채팅 UI (선생님 1:1 · 학생 1:1 · 단체방 3개 공통) */
describe('💬 v1.0.7 — 100dvh flex 채팅 레이아웃 · 하단바가 메시지를 안 가림', () => {
  const css = read('src/styles.css');

  it('chat-app = 100dvh 세로 flex · chat-scroll = flex 1 + min-height 0 + overflow-y auto', () => {
    expect(css).toMatch(/\.chat-app\s*\{[^}]*height:\s*100dvh/s);
    expect(css).toMatch(/\.chat-app\s*\{[^}]*flex-direction:\s*column/s);
    expect(css).toMatch(/\.chat-scroll\s*\{[^}]*flex:\s*1 1 auto/s);
    expect(css).toMatch(/\.chat-scroll\s*\{[^}]*min-height:\s*0/s);
    expect(css).toMatch(/\.chat-scroll\s*\{[^}]*overflow-y:\s*auto/s);
  });

  it('composer-bar = 흐름 안(flex 0 0 auto) · position: fixed 아님 → 메시지를 0px도 안 가림', () => {
    const block = css.match(/\.composer-bar\s*\{[^}]*\}/s)?.[0] || '';
    expect(block).toContain('flex: 0 0 auto');
    expect(block).not.toContain('position: fixed');
    expect(css).not.toContain('padding-bottom: 190px');
    expect(css).not.toContain('padding-bottom: 104px');
    expect(css).not.toContain('padding-bottom: 120px');
  });

  it('입력창 1줄 44px · placeholder 한 줄 말줄임 · 충분한 세로 패딩', () => {
    const block = css.match(/\.composer-input\s*\{[^}]*\}/s)?.[0] || '';
    expect(block).toContain('min-height: 44px');
    expect(block).toContain('line-height: 1.35');
    expect(block).toContain('padding: 9px 14px');
    expect(css).toContain('.composer-input::placeholder');
    expect(css).toMatch(/\.composer-input::placeholder\s*\{[^}]*text-overflow:\s*ellipsis/s);
  });

  it('카톡 표준 말풍선 — 15px · 원문 12.5px 1줄 연회색 · max 82% · 긴 URL 줄바꿈', () => {
    expect(css).toMatch(/\.bubble-text\s*\{[^}]*font-size:\s*15px/s);
    expect(css).toMatch(/\.bubble-text\s*\{[^}]*overflow-wrap:\s*anywhere/s);
    expect(css).toMatch(/\.bubble-original\s*\{[^}]*font-size:\s*12\.5px/s);
    expect(css).toMatch(/\.bubble-original\s*\{[^}]*white-space:\s*nowrap/s);
    expect(css).toMatch(/\.bubble-original\s*\{[^}]*text-overflow:\s*ellipsis/s);
    expect(css).toMatch(/\.translated-mini\s*\{[^}]*font-size:\s*12\.5px/s);
    expect(css).toMatch(/\.msg-col\s*\{[^}]*max-width:\s*82%/s);
    expect(css).toMatch(/\.gmsg-bubble\s*\{[^}]*overflow-wrap:\s*anywhere/s);
  });

  it('빠른 답장 칩 = 1줄 슬림 가로 스크롤', () => {
    expect(css).toMatch(/\.quick-chips\s*\{[^}]*overflow-x:\s*auto/s);
    expect(css).toMatch(/\.quick-chips \.example-chip\s*\{[^}]*min-height:\s*28px/s);
  });

  it('선생님 1:1방 — 슬림 1줄 헤더 · 자동 스크롤 · 긴 설명 배지 제거', () => {
    const room = read('src/components/TeacherRoom.jsx');
    expect(room).toContain('className="room-head"');
    expect(room).toContain('className="room-name"');
    expect(room).toContain('className="room-class"');
    expect(room).not.toContain('학생 답장 → 한국어 자동 번역');
    expect(room).not.toContain('학생이 먼저 보낸 메시지 → 한국어 자동 번역');
    expect(room).not.toContain('↩️ 선생님 답장');
    expect(room).toContain('님께 메시지…');
    expect(room).toContain('data-testid="room-reply-input"');
    expect(room).toContain('className="composer-input room-reply-input"');
    expect(room).toContain('bubble-original');
    expect(room).toContain('scrollRef');
    expect(room).toContain('scrollToBottom');
    expect(room).toContain('el.scrollHeight');
  });

  it('선생님 1:1방·단체방 탭에서는 앱 상단바 숨김 — 채팅에 집중(헤더 1개)', () => {
    const tapp = read('src/components/TeacherApp.jsx');
    expect(tapp).toContain("!(roomUid && roomStudent) && tab !== 'groups' ? (");
  });

  it('학생 1:1 — 입력바 1줄 심플(복잡한 답장 대상 칩 제거) · 새 메시지 자동 스크롤', () => {
    const app = read('src/components/StudentApp.jsx');
    expect(app).not.toContain('reply-target-chip');
    expect(app).toContain('scrollRef');
    expect(app).toContain('el.scrollHeight');
    expect(app).toContain('data-testid="composer-bar"');
    expect(app).toContain("'reply-input-empty'");
    expect(app).toContain("'reply-mic-empty'");
    expect(app).toContain("'reply-send-empty'");
  });

  it('단체방 3개 — 학생/선생님 모두 footer 흐름 안 · 선생님 목록만 따로 스크롤', () => {
    const ga = read('src/components/GroupRoomsApp.jsx');
    expect(ga).toContain('<main className="chat-scroll group-scroll"');
    expect(ga).toContain('<footer className="composer-bar group-composer"');
    const admin = read('src/components/GroupRoomsAdmin.jsx');
    expect(admin).toContain('className="group-admin-scroll"');
    expect(admin).toContain('<footer className="composer-bar group-composer"');
    expect(css).toMatch(/\.group-admin-scroll\s*\{[^}]*min-height:\s*0/s);
    expect(css).toMatch(/\.group-admin-scroll\s*\{[^}]*overflow-y:\s*auto/s);
    expect(css).toContain('.chat-scroll.group-tab-scroll');
  });

  it('SW kct-v1.0.8 기록', () => {
    const sw = read('public/sw.js');
    expect(sw).toContain("const VERSION = 'kct-v1.0.8';");
    expect(sw).toContain('v1.0.7');
    expect(sw).toContain('100dvh');
  });
});
