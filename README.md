# 코리언클릭 톡 · KoreanClick Talk

> 말문클릭(`malmoonclick.com`) **학생 전달함 ↔ 선생님 메시지**를 아주 단순한 **1:1 채팅 앱**으로 독립시킨 설치형 PWA (₩0).

- 라이브: https://henry88587113-tech.github.io/koreanclick-talk/
- 말문클릭과 **같은 Firebase 프로젝트(`korean-click-flow`) · 같은 컬렉션(`student_messages`, `student_message_replies`) · 같은 스키마**를 그대로 씁니다. 그래서 말문클릭에서 보낸 메시지가 여기에, 여기서 보낸 답장이 말문클릭 선생님 화면에 바로 보입니다. (규칙·말문클릭 코드는 건드리지 않음)
- 아주 단순한 채팅 UX — 초1·70대도 3초에 이해: 큰 말풍선 · 큰 `[✅ 확인했어요]` 버튼 · 하단 입력 바(🎤 + ➤) · 첫 진입 3단계 안내 카드

## 무엇을 하나요

### 학생 (로그인 → 자동으로 학생 채팅방)
- 선생님과의 **1:1 채팅방**: 내 언어로 번역된 메시지가 큰 말풍선으로 보임
- 📌 고정 공지 · ⏳ 기한 배지 · 📊 내 학습 리포트(선생님이 보낸 실제 기록만, 지어내지 않음)
- `🔊 읽어주기`(브라우저 Web Speech, 무료) · `한국어 원문 보기` 토글
- 큰 초록 `[✅ 확인했어요]` 한 번 → 선생님께 바로 전달
- 내 언어로 답장(+🎤 음성 입력) → 한국어로 자동 번역되어 저장 · 선생님 답장도 내 언어로
- 안 읽은 메시지 빨간 배지 · 첫 진입 3단계 안내 카드(`?` 버튼으로 언제든 다시)
- 11개 언어 UI: 한국어 · English · Tiếng Việt · Bahasa Indonesia · हिन्दी · မြန်မာ · 日本語 · 中文(简体) · Español · ไทย · العربية

### 선생님 (관리자 이메일로 로그인 → 자동으로 선생님 전달함)
- **채팅 인박스**: 학생 목록(마지막 메시지 미리보기 · 안 읽음 배지 · 답장 대기 표시 · 검색)
- 학생을 누르면 **1:1 채팅방**: 학생의 외국어 답장이 한국어로 자동 번역(크게) + 원문 보기 · 빠른 답장 칩 · 🎤 음성 입력(ko-KR) · 답장 자동 번역
- **＋ 📢 공지·숙제 보내기**: 한 줄 지시(`초급반한테 내일까지 숙제 내라고 전해줘`) 또는 원터치 템플릿 7종(📊 학습이력 보내기 포함) → **미리보기 확인 카드**(대상·기한·📌 고정·학생별 번역 수정·리포트 수치) → `[보내기]`를 눌러야만 전송
- **📢 보낸 공지** 탭: 대상/확인/미확인/답장 통계 · 학생별 보기 · 🔔 안 읽은 학생만 다시 알림 · 📌 고정 · 📋 카톡·왓츠앱 복사 · 🗑 삭제 · 필터/검색
- **🎓 2027 정식 학생 모수 분리 (2026-12-28)**: 지원서 상태 · `kcc_2027_approvals`(말문클릭 학생증 승인과 같은 기준) · QA/테스트 계정을 구분해
  상단 집계 `정식 대상 N · 완료 N · 진행중 N · 숙제 미제출 N · 3일 미접속 N` + 분류 칩(정식 승인/승인 대기/테스트/반려)을 모두 **실제 기록**으로만 계산
  - 필터 칩: `전체 · 초급반 · 중급반 · 숙제 미제출 · 3일 미접속 · 답장 대기 · ⚠️ 경고/패널티 · 🚨 제적 후보`
  - 학생 카드 배지: `완료 / 진행중 / 미제출 / 미접속 3일 / 오답 집중` + 패널티 `경고 1 · 경고 2(자격 보류) · 경고 3(영구제적 후보) · 영구제적`
  - 빠른 액션: `[독려 톡] [케어 톡] [웹진 링크]` → 확인 카드를 거쳐 발송(기존 번역·템플릿 재사용)
  - 패널티 관리: `[⚠️ 경고 +1]` 사유·날짜 기록(Firestore `kct_penalties`, 되돌리기 가능) · 영구제적은 **확인 모달에서 성헌님이 직접 눌러야만** 확정(자동 제적 없음)
  - 알림 가드(기획서 3.3): 같은 학생 1일 최대 2건 · `22:00~08:30 KST` 야간 방해금지 안내/보류(보류함 → 08:30 이후 [지금 발송]) · `dedup_key` 중복 방지

### 📢 공지 카드 접기 · 💬 학생이 먼저 말 걸기 — UX 2건 수리 (2026-12-30 · SW `kct-v1.0.4`)
- **공지 카드 기본 1줄 접기 배너**: 「📢 2027 시작 가이드 (90초 영상)」+ `[열기 ▼]` → 누르면 기존 4단계 카드 + `[🎬 90초 안내 영상 보기]` 펼침, `[접기 ▲]`로 닫힘. (폰 화면을 다 가려 하단 입력 칸이 안 보이던 문제 수리 · 학생 제보)
- **학생이 선생님께 먼저 메시지**: 선생님 메시지(`student_messages`)가 아직 없어도 하단 입력창·🎤·➤ **항상 활성화**(`선생님께 메시지를 입력하세요…` / `Type a message to your teacher…`).
  - 저장 방식: 새 컬렉션·새 문서 종류 0 — 기존 `student_message_replies` 에 `message_id = direct_<uid>` (`thread:'direct'`) 인 학생 메시지로 저장(학생 발신 → 무료 번역으로 `text_ko` 저장 → 선생님 화면에 한국어로 보임).
  - 선생님 답장도 같은 `message_id` 로 저장 → 학생 화면(오른쪽 노란 내 메시지 · 왼쪽 선생님 답장)과 선생님 채팅방(`💬 학생이 먼저 보낸 메시지`)에서 한 실처럼 이어짐.
  - 선생님 인박스: 학생 카드에 `💬 …` 미리보기 · `답장 대기` 배지 · 대화 탭 점 표시.
  - 기존 선생님 메시지 답장 흐름·`✅ 확인했어요`·`🎙️ 3분 보이스 짝꿍` 탭은 그대로(회귀 테스트 통과).
  - ⚠️ 말문클릭 `#/teacher-messages`(학생)·관리자 학생 전달함은 선생님 메시지에 붙은 답장만 보므로 이 direct 스레드는 코리언클릭 톡에서만 보입니다.

### 🎮📊 게임 방 열기 + 학습 현황 탭 — 선생님 전용 1탭 수업 도구 (2026-12-31 · SW `kct-v1.0.8`)

**🎮 게임 방 열기 (Zoom 수업용 1탭 연동 · 선생님 전용)**
- 선생님 단체방 하단 **`＋` 버튼 → 서랍 → 큰 `[🎮 게임 방 열기]`** → **빈칸 · 티키타카 · 타이핑 · 방탈출** 중 1개 고르면(인원 1:1·2:2·3:3, 기본 3:3) 한 번에:
  1. **`battlelingo.com`에 실제 매치룸 자동 생성** — `battlelingo-app-gh` Firebase에 익명 로그인(공개 웹 설정 · ₩0) → `MatchRoom/{id}` + `_rt/arenaV5/rooms/{CODE}` + `_rt/arenaV5/lobby/{CODE}` 를 battlelingo-app `createRoomFor` 와 같은 규격으로 기록 → **실제 6자리 방 코드** 발급(중복 확인 6회). 배틀링고 소스·저장소는 건드리지 않음(읽기 전용 참고만).
  2. **선생님용 중계화면 새 창** — `https://battlelingo.com/broadcast?code={CODE}` (팝업 차단 시 결과 카드의 `[📺 중계화면 열기]` 버튼).
  3. **단체방에 학생용 큰 `▶ 바로 입장` 카드 자동 전송** — 기존 `talk_group_messages` 문서에 선택 필드(`card:'game_room'`, `room_url`, `room_code`, `game_label`, `broadcast_url`)만 더해 저장(스키마·5분 감시 그대로 — `from_role:'teacher'` 라 알림/자동응답 대상 아님). 학생 화면 말풍선 안에 큰 `[▶ 바로 입장]` 버튼(`https://battlelingo.com/rooms/{CODE}` · 새 탭) + `방 코드`. 그 밖에 `[▶ 방 링크]` · `[🔗 링크 복사]` · `[🔄 다른 게임]`.
- **⚠️ 정직한 한계**: 학생이 방에 들어가려면 **battlelingo.com 무료 로그인(이메일·Google)이 처음 한 번** 필요(배틀링고 매치룸 규칙 — 로그인 후 `/rooms/{CODE}` 로 자동 복귀). 중계화면은 로그인 없이 볼 수 있음. 선생님은 방을 만든 이메일(`host_email`)로 로그인하면 RED 팀·방장(시작 버튼)이 됨.
- **방탈출**은 맵·25문항을 배틀링고 서버 로직이 만들어 자동 생성하지 않고 **딥링크**(`battlelingo.com/escape`)로 안내 — 화면에서 `[방 만들기]` 1번 + `[📢 단체방에 방탈출 안내 카드 보내기]`.
- 자동 생성 실패(네트워크·권한) 시 `ok:false` 로 정직하게 실패 카드 + `[🌐 배틀링고 방 만들기 열기]` 대체 링크.

**📊 학습 현황 탭 (선생님 전용 대시보드 · 읽기 전용 · ₩0 · 새 서버 0)**
- 원천: `playon-academy` Firestore **`student_history`** (5대 앱 공용 통합 이력 · 공개 읽기 · REST GET 페이징) + `korean-click-flow` **`recruit_applications_2027`** (반려 아닌 2027 명단 · 반배정 초급/중급). 이메일 → `e_…` 키 해시는 `unifiedHistory.js` 와 동일한 SHA-256. 테스트 키(`c_lingolive*`·`c_qa*`…)는 제외.
  1. **맨 위 큰 숫자 3개** — 오늘 한 학생 수 · 총 게임 판수 · 지난주보다 실력 오른 학생 수(최근 7일 정확도 vs 그 전 · 비교 가능 인원 표시).
  2. **누가 얼마나 했나** — 학생 이름 · 초급/중급 필터 · 최근 접속(오늘/어제/N일 전) · 가장 많이 한 게임 · 총 판수 · **3일 넘게 안 한 학생 빨간 점**.
  3. **실력 오르는지** — 학생 이름을 누르거나 선택하면 **날짜별 정확도 꺾은선(SVG)** + `↑ +2.7%` 변화량 · 데이터가 1일치면 **'측정 중'** 정직 표시.
  4. **어떤 게임이 인기인가** — 배틀링고 · 말문클릭 · 읽기클릭 · 영고 · 방탈출 비중 막대(판수·%).
  5. **👏 칭찬 톡 / 📢 격려 톡** — 누르면 그 학생 **1:1 톡방이 열리고 입력창에 초안이 채워짐**(`initialDraft`) — **자동 발송 아님**, 선생님이 확인하고 `➤`를 눌러야 전송. 아직 대화가 없는 학생에게도 첫 메시지를 보낼 수 있음(`sendTeacherMessages`).
- `↻ 새로고침` 버튼 · 날짜가 바뀌면 60초마다 '오늘' 재계산 · 모바일 `390×844` 가로 넘침 0 · 4탭(💬 대화 · 📢 보낸 공지 · 🏘️ 단체방 · 📊 학습 현황)이 한 줄에.
- 코드: `src/components/GameRoomSheet.jsx` · `src/lib/battleRoom.js` · `src/lib/learningCore.js` · `learningService.js` · `src/components/LearningDashboard.jsx` · `tests/gameRoom.test.js` · `tests/learning.test.js`
- 실측(2026-12-31 07:47 KST): 2027 학생 20명 · 오늘 한 학생 4명 · 총 297판(전체 624판 중) · 실력 오른 학생 0명(비교 가능 2명) · 테스트 방·카드는 확인 후 즉시 삭제(0건).

### 💬 초심플 카톡형 채팅 UI — 가림·잘림·과대글씨 4대 결함 수리 (2026-12-31 · SW `kct-v1.0.7`)
- 성헌님 폰 캡처(하단 입력바가 학생 메시지를 가림 · placeholder 2줄 잘림 · 글자 과대 → 메시지 1개가 화면을 꽉 채움) + `"너무 어려워 ㅜㅜ"` 지적 반영.
- **레이아웃을 `100dvh` 세로 flex로 교체**: `chat-app`(100dvh·flex column) 안에 스크롤 영역(`flex:1 · min-height:0 · overflow-y:auto`) + **입력바(`flex:0 0 auto` · 더 이상 `position:fixed` 아님)**. 하단 입력바·빠른 답장 칩이 메시지를 **0px도 가리지 않음**(`rect.bottom ≤ footer.top` 실측 0px).
- **말풍선 카톡 표준 크기**: 본문 `15px`(진한 한국어) + 아래 원문·번역 서브텍스트 `12.5px` → `14.5~15px`, 말풍선 최대 `82%`, 긴 URL은 `overflow-wrap:anywhere`로 어디서든 줄바꿈. 긴 설명 배지(`학생 답장 → 한국어 자동 번역`, `↩️ 선생님 답장`) 제거.
- **선생님 1:1방 슬림 1줄 헤더**: `← · 학생 이름 · 반`(+ 작은 📢 공지). 방에 들어가면 앱 상단바를 숨겨 헤더 1개·채팅에 집중.
- **1줄 입력창**: placeholder `"Chisom Brave님께 메시지…"`(한 줄 · 넘치면 말줄임) · `min-height:44px` · 자동 높이(최대 96px, 글자 150% 확대에도 안 잘림) · 빠른 답장 칩은 1줄 슬림 가로 스크롤.
- **자동 스크롤**: 방 진입 · 새 메시지/답장 도착 시 맨 아래 최신 메시지로 이동(위로 읽는 중엔 방해 안 함).
- **학생 화면도 동일 적용**: 1:1 선생님 채팅 + 단체방 3개 모두 컴팩트 `100dvh` flex 레이아웃 · 복잡한 답장 대상 칩/설명 배지 제거 · 1줄 입력창 + 큰 ➤ · 공지 배너는 슬림 1줄 sticky. 선생님 단체방 탭은 목록(`group-admin-scroll`)만 따로 스크롤.
- 검증: Playwright `390×844` · `360×640`(글자 150% 확대) · `1280×800` — 가림 0px · placeholder 잘림 0 · 가로 스크롤 0 · 채팅 영역 74~84% (스크린샷 `downloads/talk-polish-v107-20261231/after-*.png`).
- 기존 Firestore(`student_message_replies` · `talk_group_messages`) · 스키마 · 기능 100% 보존(₩0).

### 🏘️ 단체방 3개 — 진짜 실시간 카톡·왓츠앱형 채팅방 (2026-12-30 · SW `kct-v1.0.6`)
- 성헌님 지적("실시간 단체채팅방 몰라?") 반영: **`↻ 새로고침` 없이도 새 말풍선이 바로 뜨는** 단체방으로 업그레이드.
- **⚡ 3초 자동 반영(학생 + 선생님 둘 다)**: Firestore lite 유지 · `pollGroupUpdates`가 `created_ts > 커서` 증분 조회(단일 필드 인덱스만 · limit 60 · 3초 겹침 버퍼) → 세 방을 한 번에 읽고 화면에서 `room_id` 로 나눠 병합(보통 0건 → 최소 1 read). `document.visibilityState === 'visible'`일 때만 동작(숨기면 일시정지, 다시 보이면 즉시 재동기화) · 새 글이 왔을 때만 `setMessages` · 2분마다 전체 재동기화(고정·숨김 반영).
- **상태 표시**: `🟢 실시간 연결됨` / `⏸ 잠시 멈춤` / `🟡 연결 중…` / `🔴 다시 연결 중…` (`data-testid="group-live-status"`).
- **카톡·왓츠앱형 공통 레이아웃**(학생 `GroupRoomsApp` + 선생님 `GroupRoomsAdmin`): 위 방 선택 3칩 + 📌 1줄 접기 공지 배너 → 가운데 말풍선 타임라인(날짜 구분선 · 남 = 왼쪽 흰/연보라 말풍선 + 이름·언어 배지 + 자동 번역 + 원문 작게 · 내 말 = 오른쪽 노란 말풍선 + 시간) → 아래 **항상 고정된 한 줄 입력바**(엔터 즉시 전송 · 🎤 마이크 · ➤, 선생님은 📌 핀 토글 1개).
- **자동 스크롤**: 새 글이 오면 맨 아래로 자동 이동. 위로 올려 읽는 중이면 방해하지 않고 `↓ 새 메시지 N개` 버튼만 띄움(누르면 맨 아래로).
- **선생님 관리 정리**: 📌 고정/해제 · 🙈 숨김 · ♻️ 복원 · ❌ 완전 삭제는 말풍선의 작은 `⋯` 메뉴로, 🚨 신고는 상단 `🚨 신고 N` 배지 → 시트에서 확인. 숨긴 메시지는 `🙈 숨긴 메시지 N개` 접기 섹션에서 복원·완전 삭제.
- **그대로 유지**: 1:1 선생님 톡 · 보이스 짝꿍 · 학생 선메시지 · 자동 번역(한↔영↔미얀마어 등) · 도배 방지 3초 쿨다운 · 신고/삭제 · 금지어 0건 · 규칙 변경 0.

### 🏘️ 단체방 3개 — 🌍 전체 라운지 · 🇳🇬 글로벌반 · 🇲🇲 미얀마반 (2026-12-30 · SW `kct-v1.0.5`)
- 학생 화면 탭 **`💬 선생님` ↔ `🏘️ 단체방` ↔ `🎙️ 보이스 짝꿍`** — 단체방은 독립 탭이라 기존 1:1 선생님 톡·보이스 짝꿍 흐름은 그대로.
- **큰 방 탭 3개** (초1·70대도 3초에 고름): `🌍 전체 라운지`(`room_id: global_lounge`) · `🇳🇬 글로벌반`(`global_class`) · `🇲🇲 미얀마반`(`myanmar_class`).
- **첫 접속 3초 3단계 안내 카드**: ① 방 고르기 → ② 인사 쓰기 → ③ 자동 번역으로 소통! · 닫으면 다시 안 뜸(`localStorage kct.tutorial.groups.v1`) · `❓` 버튼으로 다시 보기.
- **글 보내기 + 실시간 보기(무료 · ₩0)**: 내 언어 원문(`text_original`) → 무료 번역 helper(`translateToKorean`, `tier:'free'`)로 한국어(`text_ko`) 저장 · 다른 친구 글은 보는 사람 언어로 화면 번역(`translateFreeText`, 최신 15건 자동 + `🌐 내 언어로 보기` 버튼) · 실패하면 원문 그대로.
- **학생 안전 장치**: `🚨 신고`(사유 `rude/spam/other` → `talk_group_reports` 저장) · 내 메시지 `🗑 삭제`(소프트 삭제 `deleted:true`) · **도배 방지 3초 쿨다운**.
- **선생님(관리자) 탭 `🏘️ 단체방`**: 방별 메시지 보기(원문 + 🇰🇷 한국어 번역) · `📌 공지 상단 고정` · `🙈 숨김(소프트)` · `♻️ 복원` · `❌ 완전 삭제`(확인 후) · `🚨 신고 접수` 목록 · `📢 단체방에 공지·응원 보내기`(한국어 원문 → 학생 화면에서 각자 언어로 번역 · 새 글 `📌 공지` 고정 체크).
- **저장 방식(새 컬렉션 · 규칙 변경 0)**: `talk_group_messages` — `thread:'group'`, `message_id:'group_<room_id>'`, `room_id`, `owner_user_id`(작성자). 1:1 `student_messages` · `student_message_replies`와 **다른 컬렉션이라 섞임 0** (5분 감시 `check.sh`의 `student_message_replies`에도 잡히지 않음). 신고는 `talk_group_reports`(신고자 `owner_user_id`).
- **라이브 규칙 확인(2026-12-30)**: 비로그인 `talk_group_messages` 읽기 200(공개 읽기) · 비로그인 create 403 · 로그인 학생 create 200 · 본인(owner) delete 200 — 기존 규칙 그대로 동작.
- 코드: `src/components/GroupRoomsApp.jsx`(학생) · `GroupRoomsAdmin.jsx`(선생님) · `src/lib/groupRoomsCore.js`(순수 로직) · `groupService.js`(Firestore) · `groupTranslations.js`(11개 언어) · `tests/groupRooms.test.js`

### 🎙️ 3분 보이스 짝꿍 — 학생↔학생 3분 음성 대화 + 취업센터 (1단계 MVP · 2026-12-30 · SW `kct-v1.0.3`)
- 학생 화면 상단 탭 **`💬 선생님` ↔ `🎙️ 보이스 짝꿍`** — 기존 선생님 메시지·공지·입력 바 흐름은 그대로(기본 탭 = 선생님).
- **얼굴·전화번호 0%**: `getUserMedia({ audio, video:false })` 만 — 카메라 기능 없음. 무료 STUN WebRTC(`stun.l.google.com` / `stun1`)만 사용, TURN·유료 통화 API 없음. 녹음(`MediaRecorder`) 없음.
- **매칭 규칙**: 같은 목표 언어(한국어) + 같은 레벨(`초급↔초급`, `중급↔중급`) · 하루 2타임(`20:00` / `22:00` KST, 타임 10분 전~20분 후 진행 창) · 로비 대기 8초 안에 상대가 없으면 **AI 선생님 연습 모드(무료 브라우저 TTS)** 로 자동 전환.
- **오늘의 3분 대화 카드 3장**: ① 인사 → ② 오늘 단어 → ③ 짧은 질문 (8세트 날짜 순환 · 1분마다 자동으로 다음 카드 · 한국어 + English).
- **안전 장치**: 3분(180초) 카운트다운 자동 종료 · 큰 **`[➕ 3분 더 연장할까요?]`**(둘 다 누르면만 +3분) · **`[🚨 신고·차단]`** 4가지 사유 → `kct_voice_reports` 기록 + 이 기기 차단 목록(`localStorage`)으로 다시 만나지 않음 · 첫 진입 3단계 안내 카드(초1·70대 눈높이).
- **취업센터 동선**: 홈·대기 화면에 `💼 맞춤 취업센터` 링크, 종료 후 **별점 1탭 → 맞춤 취업센터 카드** → `https://malmoonclick.com/#/career-center` (초급/중급별 문구).
- **시그널링(Firestore 무료 Spark · 기존 규칙 변경 0 · onSnapshot 없음)**: `kct_voice_lobby/{uid}`(대기) · `kct_voice_signals/{room}__a|b`(host offer / guest answer · 연장 횟수 · 종료 · 별점, 매칭마다 무작위 nonce) · `kct_voice_reports/{auto}`(신고). 저장하는 것에 이름·이메일·전화·사진 없음(익명 동물 이름만 표시).
- 코드: `src/components/VoicePairApp.jsx` · `src/lib/voicePairCore.js`(순수 로직) · `voicePairService.js`(Firestore) · `voicePairMedia.js`(WebRTC/TTS) · `voicePairTranslations.js`(ko/en) · `tests/voicePair.test.js`
- ⚠️ 한계: 유료 TURN 미사용이라 대칭 NAT·방화벽 망에서는 미디어가 붙지 않을 수 있음(그 경우 자동으로 AI 연습 모드로 전환). 실제 서로 다른 망(LTE/Wi-Fi) 폰 2대에서의 통화는 실기기 확인 필요.

## 비용 ₩0 · 안전
- 번역: 기존 무료 `younggo-voice-api /api/tutor` (`tier: 'free'`) + 템플릿 정적 번역 폴백. 실패하면 원문 그대로(`translation_ok:false`). 유료 API 호출 없음.
- 음성 입력: 브라우저 `SpeechRecognition`(무료) — 텍스트만 입력칸에 채움, 자동 발송 없음, 음성·영상 파일 저장 없음.
- 읽어주기: 브라우저 `speechSynthesis`(무료).
- Firestore: 실시간 구독(`onSnapshot`) 없음 — `firebase/firestore/lite` REST 로 화면을 열 때·창에 돌아올 때·`↻` 때만 bounded 조회.
- 로그인 전에는 Firestore 를 전혀 읽지 않음. 학생 조회는 `where('student_uid','==',내 uid)` 뿐.
- 모든 메시지·답장 문서에 `owner_user_id = student_uid` → 학생은 자기 문서만 갱신(기존 규칙 그대로).
- 기존 규칙은 **읽기 공개** 그대로입니다(말문클릭과 동일 — 규칙 변경 없음).

## 개발

```bash
npm install
npm run dev        # 로컬 개발
npm test           # 단위테스트 188개 (파서·리포트·i18n·PWA 계약 + 단체방 + 학습 현황 + 게임 방)
npm run build      # dist/ 빌드 (상대 경로 base './')
```

배포: `dist/` 를 `gh-pages` 브랜치 루트에 올리면 GitHub Pages(`https://henry88587113-tech.github.io/koreanclick-talk/`)로 서빙됩니다.

## 구조

```
index.html
public/
  manifest.json         # 코리언클릭 톡 / 클릭톡 · standalone · 아이콘 4종
  sw.js                 # 네트워크 우선 + 오프라인 캐시 (VERSION = kct-v1.0.8)
  icons/                # 192 · 512 · maskable · apple-touch · favicon
src/
  App.jsx               # 로그인 상태 → 역할(관리자=선생님 / 그 외=학생) 자동 분기
  components/
    LoginScreen.jsx     # 큰 Google 로그인 + 언어 선택 + 이메일 로그인 접기
    InstallButton.jsx   # 📲 앱 설치 (beforeinstallprompt + iOS/카톡 안내)
    OnboardingCard.jsx  # 첫 진입 3단계 안내 카드
    StudentApp.jsx      # 학생 1:1 채팅방
    TeacherApp.jsx      # 선생님 채팅 인박스 · 보낸 공지
    TeacherRoom.jsx     # 선생님 ↔ 학생 1:1 채팅방
    BroadcastSheet.jsx  # 한 줄 지시/템플릿 → 확인 카드 → 보내기
  lib/
    firebase.js         # korean-click-flow Firebase 초기화 + 관리자 이메일
    messengerCore.js    # 말문클릭 studentMessenger.js 순수 로직(파서·명부·리포트·번역)
    messengerService.js # Firestore 읽기/쓰기 (같은 컬렉션·스키마)
    p21Translations.js  # 말문클릭 p21 메신저 문구 10개 언어
    uiTranslations.js   # 독립 앱 문구 11개 언어 (+zh)
    i18n.js · speech.js · gameNames.js · ui.js
tests/messenger.test.js
```
