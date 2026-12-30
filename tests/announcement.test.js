import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  OFFICIAL_ANNOUNCEMENT,
  KCT_OFFICIAL_VIDEO_URL,
  KCT_START_URL,
  officialAnnouncementFor,
  otherOfficialAnnouncementFor,
} from '../src/lib/officialAnnouncement.js';

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const flat = (o) => Object.values(o.items || []).flatMap((it) => [it.title, it.desc]);

describe('📢 전체 학생 상단 고정 — 2027 시작 가이드 공식 공지', () => {
  it('언어 선택 — ko 는 한국어 먼저, 그 밖의 언어는 English 먼저', () => {
    expect(officialAnnouncementFor('ko')).toBe(OFFICIAL_ANNOUNCEMENT.ko);
    expect(officialAnnouncementFor('en')).toBe(OFFICIAL_ANNOUNCEMENT.en);
    expect(officialAnnouncementFor('vi')).toBe(OFFICIAL_ANNOUNCEMENT.en);
    expect(officialAnnouncementFor('ar')).toBe(OFFICIAL_ANNOUNCEMENT.en);
    expect(otherOfficialAnnouncementFor('ko')).toBe(OFFICIAL_ANNOUNCEMENT.en);
    expect(otherOfficialAnnouncementFor('my')).toBe(OFFICIAL_ANNOUNCEMENT.ko);
  });

  it('ko/en 모두 4줄 요약 — ① KoreanClick Talk · ② Level Test (30 Qs) · ③ 3×/week 60-min + Day 1/2/3 Game Clip (My Page Step 5) · ④ KO·EN Speak 5 min EVERY DAY', () => {
    for (const lang of ['ko', 'en']) {
      const a = OFFICIAL_ANNOUNCEMENT[lang];
      expect(a.items.length).toBe(4);
      expect(a.items[0].title).toContain('KoreanClick Talk');
      expect(a.items[1].title).toMatch(/Level Test \(30 Qs\)|레벨테스트 \(30문항\)/);
      expect(a.items[2].title).toMatch(/Day 1\/2\/3/);
      expect(a.items[2].desc).toMatch(/Step 5/);
      expect(a.items[3].title).toMatch(/KO·EN Speak|한영 입트임/);
      expect(a.items[3].title).toMatch(/EVERY DAY|매일/);
      expect(a.videoBtn).toBeTruthy();
      expect(a.videoHint).toBeTruthy();
      expect(a.startLink).toBeTruthy();
    }
  });

  it('영상 링크 — https 공개 호스팅(mp4) · 시작 링크 https', () => {
    expect(KCT_OFFICIAL_VIDEO_URL).toBe('https://henry88587113-tech.github.io/kc2027-guide/kc2027_onboarding_v2_9x16.mp4');
    expect(KCT_START_URL).toMatch(/^https:\/\/malmoonclick\.com\//);
  });

  it('EN 문구에 한글 없음 (언어 토글 라벨 제외) · 한국어 문구에 한글 있음', () => {
    const en = OFFICIAL_ANNOUNCEMENT.en;
    const enTexts = [en.badge, en.title, en.sub, en.videoBtn, en.videoHint, en.startLink, ...flat(en)];
    expect(enTexts.filter((t) => /[가-힣]/.test(t))).toEqual([]);
    const ko = OFFICIAL_ANNOUNCEMENT.ko;
    const koTexts = [ko.badge, ko.title, ko.sub, ko.videoBtn, ko.videoHint, ko.startLink, ...flat(ko)];
    expect(koTexts.filter((t) => !/[가-힣]/.test(t))).toEqual([]);
  });

  it('배선 — StudentApp 채팅 맨 위(첫 진입 안내 카드보다 위)에 렌더 · 1탭 버튼 새 창 + noopener', () => {
    const app = read('src/components/StudentApp.jsx');
    expect(app).toContain("import OfficialAnnouncementCard from './OfficialAnnouncementCard.jsx'");
    expect(app.indexOf('<OfficialAnnouncementCard lang={lang} />')).toBeGreaterThan(0);
    expect(app.indexOf('<OfficialAnnouncementCard lang={lang} />')).toBeLessThan(app.indexOf('{showTutorial ? ('));
    const card = read('src/components/OfficialAnnouncementCard.jsx');
    expect(card).toContain('data-testid="official-announcement-card"');
    expect(card).toContain('data-testid="official-video-btn"');
    expect(card).toContain('href={KCT_OFFICIAL_VIDEO_URL}');
    expect(card).toContain('target="_blank"');
    expect(card).toContain('rel="noopener noreferrer"');
    expect(card).toContain('data-testid="official-other-toggle"');
  });

  it('정적 코드(₩0) — 네트워크 요청·Firestore 쓰기 없음 · SW kct-v1.0.2', () => {
    const card = read('src/components/OfficialAnnouncementCard.jsx');
    const lib = read('src/lib/officialAnnouncement.js');
    expect(/\bfetch\s*\(|XMLHttpRequest|axios/.test(card + lib)).toBe(false);
    expect(/addDoc|setDoc|updateDoc|deleteDoc/.test(card + lib)).toBe(false);
    expect(read('public/sw.js')).toContain("const VERSION = 'kct-v1.0.7';");
    expect(read('public/sw.js')).toContain('2027 시작 가이드');
  });
});
