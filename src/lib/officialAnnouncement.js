/**
 * 📢 코리언클릭 톡 — 전체 학생 상단 고정「공식 공지」(2027 시작 가이드 · 90초 영상)
 *
 *  · 학생이 로그인하면 Firestore 메시지 유무와 관계없이 채팅 맨 위에 항상 보인다.
 *  · 정적 코드(₩0) · Firestore 쓰기 0 · 배포만으로 모든 학생에게 즉시 보인다.
 *  · 한국어 사용자는 한국어 먼저, 그 밖의 언어는 English 먼저 (bilingual EN/KO · 다른 언어는 English).
 *  · 아래 토글 버튼으로 다른 언어(한국어 ↔ English) 요약을 펼쳐 볼 수 있다.
 */

/** 2027 시작 안내 영상(90초, v2) — GitHub Pages 공개 호스팅 (비로그인 HTTP 200 · video/mp4 · Range 지원 · ₩0) */
export const KCT_OFFICIAL_VIDEO_URL =
  'https://henry88587113-tech.github.io/kc2027-guide/kc2027_onboarding_v2_9x16.mp4';

/** 말문클릭 마이페이지 (Day 1 시작) */
export const KCT_START_URL = 'https://malmoonclick.com/#/my-learning';

export const OFFICIAL_ANNOUNCEMENT = {
  ko: {
    badge: '📢 공식 공지 · 코리언클릭 2027',
    dateLabel: '2026-12-29',
    // 접힌 1줄 배너(v1.0.4) — 기본 상태. [열기 ▼]를 누르면 아래 전체 카드가 펼쳐진다.
    bannerTitle: '📢 2027 시작 가이드 (90초 영상)',
    openBtn: '열기 ▼',
    closeBtn: '접기 ▲',
    title: '코리언클릭 2027 — 시작 가이드 (90초 영상)',
    sub: '처음이세요? 🎬 90초 영상부터 보고, 아래 4가지만 따라오세요!',
    items: [
      {
        emoji: '💬',
        title: '① KoreanClick Talk — 여기가 우리 반 공지방!',
        desc: '공지·숙제·선생님 1:1 메시지를 여기서 모두 받아요.',
      },
      {
        emoji: '📝',
        title: '② 레벨테스트 (30문항)',
        desc: '약 15분, 딱 한 번! 60% 이상 → 중급, 그 아래 → 초급으로 자동 배정돼요.',
      },
      {
        emoji: '🎮',
        title: '③ 주 3회 60분 수업 + Day 1/2/3 게임 영상',
        desc: 'Day 1 링고 매치 · Day 2 워드 레인 · Day 3 몬스터 단어 막기 / 말문 월드 3D → 15~30초 화면 녹화(얼굴 X) → Google Drive 또는 YouTube ‘일부공개’에 올려 링크 복사 → 마이페이지 Step 5에 붙여넣고 저장!',
      },
      {
        emoji: '🗣️',
        title: '④ 한영 입트임 — 매일 5분!',
        desc: '수업 없는 날에도 매일 소리 내어 말해요. 마이페이지 → Step 1 → [한영 입트임 열기 ↗]',
      },
    ],
    videoBtn: '🎬 90초 안내 영상 보기',
    videoHint: '새 창에서 열려요 · 로그인 없이 바로 볼 수 있어요',
    startLink: 'Day 1 시작하기 → malmoonclick.com',
    otherToggle: 'See in English',
    otherClose: '접기',
  },
  en: {
    badge: '📢 Official Notice · KoreanClick 2027',
    dateLabel: '2026-12-29',
    bannerTitle: '📢 2027 Start Guide (90-sec video)',
    openBtn: 'Open ▼',
    closeBtn: 'Close ▲',
    title: 'KoreanClick 2027 — Start Guide (90-sec video)',
    sub: 'New here? 🎬 Watch the 90-second video first, then follow these 4 steps!',
    items: [
      {
        emoji: '💬',
        title: '① KoreanClick Talk — your class chat',
        desc: 'All class news, homework & 1:1 teacher messages arrive right here.',
      },
      {
        emoji: '📝',
        title: '② Level Test (30 Qs)',
        desc: 'About 15 minutes, once! 60%+ → Intermediate · below 60% → Beginner (set automatically).',
      },
      {
        emoji: '🎮',
        title: '③ 3×/week 60-min Class + Day 1/2/3 Game Clip',
        desc: 'Day 1 Lingo Match · Day 2 Word Rain · Day 3 Monster Word Defense / Malmun World 3D → record 15–30s (no face) → upload to Google Drive or YouTube Unlisted → paste the link in My Page Step 5 → tick → Save!',
      },
      {
        emoji: '🗣️',
        title: '④ KO·EN Speak — 5 min EVERY DAY!',
        desc: 'Outside class days too — speak out loud for 5 minutes. My Page → Step 1 → [Open KO·EN Speak ↗]',
      },
    ],
    videoBtn: '🎬 Watch the 90-sec Guide Video',
    videoHint: 'Opens in a new tab · no login needed',
    startLink: 'Start Day 1 → malmoonclick.com',
    otherToggle: '한국어로 보기',
    otherClose: 'Close',
  },
};

/** 학생 UI 언어 → 먼저 보여 줄 공지 언어 (ko → ko, 그 밖 → en) */
export function officialAnnouncementFor(lang) {
  return lang === 'ko' ? OFFICIAL_ANNOUNCEMENT.ko : OFFICIAL_ANNOUNCEMENT.en;
}

/** 토글로 펼쳐 볼 다른 언어 공지 */
export function otherOfficialAnnouncementFor(lang) {
  return lang === 'ko' ? OFFICIAL_ANNOUNCEMENT.en : OFFICIAL_ANNOUNCEMENT.ko;
}
