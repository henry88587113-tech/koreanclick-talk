/* 코리언클릭 톡 서비스워커 — 네트워크 우선(항상 최신) · 오프라인이면 마지막 캐시.
   v1.0.0 (2026-12-27): 말문클릭 학생 전달함(student_messages · student_message_replies) 독립 채팅 PWA
   v1.0.1 (2026-12-28): 선생님 화면 — 2027 정식 모수 분리(정식 대상·완료·진행중·숙제 미제출·3일 미접속) · 필터 칩 ·
     학생 카드 배지+빠른 액션(독려 톡·케어 톡·웹진 링크) · 경고/영구제적 패널티 관리(kct_penalties) ·
     알림 가드(1일 2건 상한 · 22:00~08:30 KST 보류 · dedup_key 중복 방지)
   v1.0.2 (2026-12-29): 학생 화면 맨 위 「📢 2027 시작 가이드」 공식 공지 카드 — 90초 안내 영상 1탭 버튼(GitHub Pages 공개 호스팅 · 비로그인 200) ·
     4줄 요약(① KoreanClick Talk · ② Level Test 30 Qs · ③ 3×/week 60-min Class + Day 1/2/3 Game Clip(My Page Step 5) · ④ KO·EN Speak 5 min EVERY DAY!) ·
     한국어 ↔ English 병기(다른 언어는 English) · 정적 코드(₩0 · Firestore 쓰기 0)
   v1.0.3 (2026-12-30): 학생 화면에 🎙️ 「3분 보이스 짝꿍」 독립 탭 — 같은 레벨끼리 3분 음성 대화(무료 WebRTC STUN · 카메라·전화번호 0% · 녹음 0) ·
     20:00 / 22:00 타임 로비 · 오늘의 대화 카드 3장 · 3분 자동 종료 + [연장할까요?] + [신고·차단] · 상대 미접속 시 AI 선생님 연습(무료 TTS) · 종료 후 별점 1탭 → 맞춤 취업센터 카드
   v1.0.4 (2026-12-30): 학생 제보 UX 2건 수리 — ① 「📢 2027 시작 가이드」 공지 카드를 기본 1줄 접기 배너(📢 2027 시작 가이드 (90초 영상) + [열기 ▼])로 줄여 폰 화면을 다 가리지 않게(펼치면 기존 4줄 카드+영상 버튼 그대로 · [접기 ▲]) ·
     ② 선생님이 먼저 메시지를 보내지 않은 신규 학생도 하단 입력창·마이크·전송 항상 활성화 — 학생이 먼저 보낸 메시지는 기존 student_message_replies 에 message_id direct_<uid> 스레드로 저장(새 컬렉션·규칙 변경 0) · 선생님 인박스·채팅방에서 수신·답장 가능
   v1.0.5 (2026-12-30): 🏘️ 단체방 3개 추가 — 🌍 전체 라운지(global_lounge) · 🇳🇬 글로벌반(global_class) · 🇲🇲 미얀마반(myanmar_class) 학생 독립 탭 ·
     큰 방 탭 3개 + 첫 접속 3단계 안내 카드(방 고르기 → 인사 쓰기 → 자동 번역으로 소통!) · 글은 내 언어 원문 + 무료 번역 한국어(text_ko) 저장, 다른 친구 글은 내 언어로 화면 번역 ·
     🚨 신고(talk_group_reports 저장) · 내 메시지 🗑 삭제 · 도배 방지 3초 쿨다운 · 선생님 관리 탭: 📌 공지 상단 고정 · 🙈 숨김(소프트) · ♻️ 복원 · ❌ 완전 삭제 · 📢 단체방 공지 보내기
     · 새 컬렉션 talk_group_messages(thread:'group' · message_id:'group_<room_id>') → 1:1 선생님 톡(student_messages · student_message_replies)과 완전히 분리(규칙 변경 0)
   v1.0.6 (2026-12-30): 🏘️ 단체방 3개(🌍 전체 라운지 · 🇳🇬 글로벌반 · 🇲🇲 미얀마반)를 진짜 실시간 카톡·왓츠앱형 채팅방으로 업그레이드 —
     ⚡ 3초 자동 반영(증분 조회 created_ts > 커서 · 화면이 보일 때만 · 새 글이 올 때만 화면 갱신 · Firestore lite 유지 · ₩0) → 새로고침 0번!
     위: 방 선택 3칩 + 🟢 실시간 연결됨 + 📌 1줄 접기 공지 배너 · 가운데: 말풍선 타임라인(날짜 구분선 · 자동 스크롤 · ↓ 새 메시지 버튼 · 이름/언어 배지 · 자동 번역 + 원문 작게) ·
     아래: 항상 고정된 한 줄 입력바(엔터 즉시 전송 · 🎤 마이크 · ➤, 선생님은 📌 핀 토글) · 선생님 관리(📌 고정 · 🙈 숨김 · ♻️ 복원 · ❌ 완전 삭제)는 ⋯ 메뉴 + 상단 🚨 신고 배지로 정리
     3초 쿨다운 · 신고/삭제 · 금지어 0건 · 기능 무손상
   v1.0.7 (2026-12-31): 💬 카톡·왓츠앱 수준 초심플 채팅 UI (성헌님 폰 갤처 4대 결함 수리 + 초1·70대도 3초에 쓰는 화면) —
     · 하단 입력바·빠른 답장 칩을 position:fixed에서 100dvh flex column 흐름 안(shrink-0)으로 교체 → 메시지를 0px도 가리지 않음
     · 슬림 1줄 헤더(← · 이름 · 반) · 카톡 표준 말풍선(15px · 진한 한국어 + 작은 연회색 원문 1줄 · max 82%) · 긴 URL 어디서든 줄바꿈
     · 1줄 입력창(“…님께 메시지…” · 44px · placeholder 한 줄 … 잘림 0) · 슬림 빠른 답장 1줄 칩
     · 방 진입·새 메시지 도착 시 맨 아래 최신 메시지 자동 스크롤 · 선생님 1:1방 들어가면 앱 상단바 숨겨 채팅 영역 75~80%
     · 학생 화면(1:1 + 단체방 3개)도 같은 컴팩트 100dvh flex 레이아웃 · 긴 설명 배지 제거 · 선생님 단체방도 목록만 따로 스크롤
     · 기존 Firestore(student_message_replies · talk_group_messages) · 5분 감시 check.sh · 기능 그대로(₩0)
   v1.0.8 (2026-12-31): 🎮 게임 방 열기 + 📊 학습 현황 탭 (선생님 전용 · ₩0 · 새 서버 0) —
     · 단체방 하단 [＋] 서랍 → 큰 [🎮 게임 방 열기] → 빈칸·티키타카·타이핑 중 1개 고르면 battlelingo.com 에 매치룸 자동 생성(실제 방 코드) · 선생님 중계화면 새 창(/broadcast?code=) · 단체방에 「▶ 바로 입장」 카드 자동 전송(talk_group_messages 선택 필드 card·room_url·room_code)
     · 방탈출은 배틀링고 방탈출 화면으로 딥링크 · 학생은 처음 한 번 배틀링고 무료 로그인 후 방으로 자동 복귀
     · 📊 학습 현황 탭 — student_history(5대 앱 · 읽기 전용 REST) + recruit_applications_2027 으로 오늘 한 학생 수 · 총 게임 판수 · 실력 오른 학생 수 · 누가 얼마나 했나(초급/중급 · 최근 접속 · 빨간 점) · 날짜별 정확도 꺾은선(SVG) · 게임 인기 막대 · 👏 칭찬 톡 / 📢 격려 톡(1:1 톡방에 초안만 채워 열기 · 자동 발송 아님)
     · 기존 100dvh flex 초심플 UI · 5분 감시(student_message_replies · talk_group_messages 스키마) 그대로
   · ₩0: 유료 API 없음 · 실시간 구독(onSnapshot) 없음 · 음성/영상 파일 저장 없음 */
const VERSION = 'kct-v1.0.8';
const CORE = [
  './',
  './index.html',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-64.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(VERSION);
      await Promise.allSettled(CORE.map((u) => cache.add(new Request(u, { cache: 'reload' }))));
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)));
      await self.clients.claim();
    })()
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
  if (event.data === 'GET_VERSION' && event.source) {
    event.source.postMessage({ type: 'VERSION', version: VERSION });
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // Firebase·번역 API 등은 그대로 네트워크

  event.respondWith(
    (async () => {
      const cache = await caches.open(VERSION);
      try {
        const fresh = await fetch(req);
        if (fresh && fresh.ok) {
          cache.put(req, fresh.clone()).catch(() => {});
        }
        return fresh;
      } catch (e) {
        const hit = await cache.match(req, { ignoreSearch: true });
        if (hit) return hit;
        if (req.mode === 'navigate') {
          const fallback = (await cache.match('./index.html')) || (await cache.match('./'));
          if (fallback) return fallback;
        }
        return new Response('offline', { status: 503, statusText: 'Offline' });
      }
    })()
  );
});
