/**
 * 🎙️ 3분 보이스 짝꿍 — 순수 로직 (브라우저·Firestore 없이 단위 테스트 가능)
 *
 *  1단계 MVP 규칙 (₩0 · 얼굴·전화번호 0% · 녹음 0)
 *   · 같은 목표 언어(한국어) + 같은 레벨(초급↔초급, 중급↔중급)
 *   · 하루 2타임 예약제(20:00 / 22:00 KST)
 *   · 오늘의 3분 대화 카드 3장 (① 인사 → ② 오늘 단어 → ③ 짧은 질문)
 *   · 3분 카운트다운 자동 종료 · [연장할까요?] · [신고·차단] · 녹음·저장 OFF
 *   · 종료 직후 별점 1탭 → 맞춤 취업센터 카드 (https://malmoonclick.com/#/career-center)
 *   · 시그널링: 같은 Firebase 프로젝트의 Firestore(무료 Spark) — 문서 단위 폴링 (onSnapshot 없음)
 *   · ICE 서버: 무료 STUN 만. 유료 TURN·외부 통화 API 절대 없음.
 */

export const VOICE_CAREER_URL = 'https://malmoonclick.com/#/career-center';
export const VOICE_TARGET_LANG = 'ko'; // 목표 언어: 한국어 (2단계에서 다른 목표 언어 확장)
export const VOICE_CALL_SECONDS = 180;
export const VOICE_EXTEND_SECONDS = 180;
export const VOICE_WAIT_TIMEOUT_MS = 8000; // 상대 미접속 → 0초 전환(AI 연습) 까지 기다려 주는 시간
export const VOICE_SIGNAL_TIMEOUT_MS = 12000;
export const VOICE_CONNECT_TIMEOUT_MS = 15000;
export const VOICE_LOBBY_TTL_MS = 90000;
export const VOICE_SLOTS = ['20:00', '22:00'];
export const VOICE_LEVELS = ['beginner', 'intermediate'];
export const SLOT_ACTIVE_BEFORE_MIN = 10;
export const SLOT_ACTIVE_AFTER_MIN = 20;

/** 무료 STUN 만 (유료 TURN 금지) */
export const VOICE_STUN_URLS = ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'];
export const VOICE_ICE_SERVERS = VOICE_STUN_URLS.map((urls) => ({ urls }));

/** Firestore 컬렉션 (korean-click-flow · 기존 규칙 그대로: 읽기 공개 · create=로그인 · update/delete=owner_user_id 본인) */
export const VOICE_LOBBY_COL = 'kct_voice_lobby';
export const VOICE_SIGNAL_COL = 'kct_voice_signals';
export const VOICE_REPORT_COL = 'kct_voice_reports';

export const VOICE_LS_LEVEL = 'kct.voice.level.v1';
export const VOICE_LS_BLOCKED = 'kct.voice.blocked.v1';
export const VOICE_LS_TUTORIAL = 'kct.voice.tutorial.v1';

/* ─────────────── KST 시간 ─────────────── */
export function kstNowParts(now = Date.now()) {
  const dtf = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  const parts = {};
  for (const p of dtf.formatToParts(new Date(now))) parts[p.type] = p.value;
  return { year: +parts.year, month: +parts.month, day: +parts.day, hour: +parts.hour, minute: +parts.minute };
}

export function kstDateKey(now = Date.now()) {
  const p = kstNowParts(now);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

export function kstMinutesOfDay(now = Date.now()) {
  const p = kstNowParts(now);
  return p.hour * 60 + p.minute;
}

export function slotMinutes(slot) {
  const [h, m] = String(slot).split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

/** 오늘(KST) 그 타임의 시작 시각(epoch ms) */
export function slotStartTs(slot, now = Date.now()) {
  const p = kstNowParts(now);
  return Date.UTC(p.year, p.month - 1, p.day, Math.floor(slotMinutes(slot) / 60), slotMinutes(slot) % 60) - 9 * 3600 * 1000;
}

/** 'active' (지금 진행 중) | 'upcoming' | 'past' */
export function slotStatus(slot, now = Date.now()) {
  const diff = kstMinutesOfDay(now) - slotMinutes(slot);
  if (diff >= -SLOT_ACTIVE_BEFORE_MIN && diff <= SLOT_ACTIVE_AFTER_MIN) return 'active';
  return diff < -SLOT_ACTIVE_BEFORE_MIN ? 'upcoming' : 'past';
}

/** 지금 화면에서 기본으로 고를 타임: 진행 중 → 다음 타임 → 오늘 마지막 타임 */
export function defaultSlot(now = Date.now()) {
  const active = VOICE_SLOTS.find((s) => slotStatus(s, now) === 'active');
  if (active) return active;
  const next = VOICE_SLOTS.find((s) => slotStatus(s, now) === 'upcoming');
  if (next) return next;
  return VOICE_SLOTS[VOICE_SLOTS.length - 1];
}

/** 남은 시간을 '2시간 15분' 처럼 */
export function formatDuration(ms) {
  const totalMin = Math.max(0, Math.ceil(ms / 60000));
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h > 0 && m > 0) return `${h}시간 ${m}분`;
  if (h > 0) return `${h}시간`;
  return `${m}분`;
}

/** MM:SS (0 이하 → 00:00) */
export function formatClock(totalSec) {
  const s = Math.max(0, Math.ceil(Number(totalSec) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

/* ─────────────── 방 · 매칭 ─────────────── */
/** 로비 문서를 묶는 키: 날짜_타임_목표언어_레벨 (예: 2026-12-30_2000_ko_beginner) */
export function lobbyKey(slot, level, now = Date.now()) {
  const s = String(slot || '').replace(':', '');
  return `${kstDateKey(now)}_${s}_${VOICE_TARGET_LANG}_${LEVEL_SAFE(level)}`;
}

function LEVEL_SAFE(level) {
  return VOICE_LEVELS.includes(level) ? level : 'beginner';
}

/** 두 학생의 방 id — 결정적(누가 먼저 계산해도 같은 방) · '/' 없음 */
export function roomIdFor(uidA, uidB, base) {
  const pair = [String(uidA || ''), String(uidB || '')].sort();
  return `${base}__${pair.join('_')}`;
}

export function signalDocId(roomId, role) {
  return `${roomId}__${role === 'b' ? 'b' : 'a'}`;
}

export function entryFresh(entry, now = Date.now(), ttl = VOICE_LOBBY_TTL_MS) {
  if (!entry || typeof entry.joined_ts !== 'number') return false;
  const age = now - entry.joined_ts;
  return age >= -5000 && age <= ttl;
}

function byJoinOrder(a, b) {
  if (a.joined_ts !== b.joined_ts) return a.joined_ts - b.joined_ts;
  return String(a.uid) < String(b.uid) ? -1 : String(a.uid) > String(b.uid) ? 1 : 0;
}

/**
 * 내 역할 결정.
 *  · 같은 키(slot_key)의 '대기 중(waiting)' 학생 중 (나보다 먼저 온) 학생이 있으면 → 내가 guest(그 학생 방으로 들어감)
 *  · 없으면 → 내가 host(먼저 기다림)
 *  · 차단한 학생은 후보에서 제외.
 */
export function decidePartnerRole(entries, me, blockedUids = [], now = Date.now(), nonce = '') {
  const blocked = new Set((blockedUids || []).map(String));
  const mine = {
    uid: String(me?.uid || ''),
    joined_ts: Number(me?.joined_ts) || 0,
    slot_key: String(me?.slot_key || ''),
  };
  const pool = (entries || [])
    .filter((e) => e && e.uid && String(e.uid) !== mine.uid)
    .filter((e) => e.status === 'waiting')
    .filter((e) => !mine.slot_key || !e.slot_key || e.slot_key === mine.slot_key)
    .filter((e) => !blocked.has(String(e.uid)))
    .filter((e) => entryFresh(e, now))
    .sort(byJoinOrder);
  const earlier = pool.find((e) => e.joined_ts < mine.joined_ts || (e.joined_ts === mine.joined_ts && String(e.uid) < mine.uid));
  if (earlier) {
    const base = roomIdFor(mine.uid, earlier.uid, mine.slot_key || earlier.slot_key || 'room');
    return { role: 'guest', host: earlier, roomId: nonce ? `${base}__${nonce}` : base };
  }
  return { role: 'host', host: null, roomId: '' };
}

/** 매칭 1회마다 새 방 id 를 만들기 위한 짧은 무작위 꼬리 — 같은 짝이 다시 만나도 지난 통화의 offer/answer 를 읽지 않게 */
export function makeRoomNonce() {
  return Math.random().toString(36).slice(2, 8).padEnd(6, '0');
}

/** 내가 host 로 기다리는 중 — 나에게 'joining' 한 guest 찾기 (가장 먼저 온 1명) */
export function findJoinerForHost(entries, myUid, blockedUids = [], now = Date.now()) {
  const blocked = new Set((blockedUids || []).map(String));
  const list = (entries || [])
    .filter((e) => e && e.uid && e.status === 'joining' && String(e.joining_uid || '') === String(myUid))
    .filter((e) => !blocked.has(String(e.uid)))
    .filter((e) => entryFresh(e, now))
    .sort(byJoinOrder);
  return list[0] || null;
}

/** host 가 아직 이 방을 기다리는지 (guest 가 이탈 감지할 때) */
export function hostStillWaiting(entries, hostUid, roomId, now = Date.now()) {
  const host = (entries || []).find((e) => e && String(e.uid) === String(hostUid));
  if (!host) return false;
  if (!entryFresh(host, now)) return false;
  return (host.status === 'waiting' && !host.room_id) || (host.status === 'hosting' && host.room_id === roomId);
}

/* ─────────────── 익명 짝꿍 이름 (이름·국적·나이는 절대 안 보임) ─────────────── */
export const BUDDIES = [
  { emoji: '🐯', ko: '호랑이', en: 'Tiger' },
  { emoji: '🐰', ko: '토끼', en: 'Rabbit' },
  { emoji: '🐻', ko: '곰', en: 'Bear' },
  { emoji: '🐼', ko: '판다', en: 'Panda' },
  { emoji: '🦊', ko: '여우', en: 'Fox' },
  { emoji: '🐨', ko: '코알라', en: 'Koala' },
  { emoji: '🦁', ko: '사자', en: 'Lion' },
  { emoji: '🐳', ko: '고래', en: 'Whale' },
];

export function hashStr(s) {
  let h = 0;
  const str = String(s || '');
  for (let i = 0; i < str.length; i += 1) h = ((h << 5) - h + str.charCodeAt(i)) | 0;
  return Math.abs(h);
}

export function buddyFor(roomId) {
  return BUDDIES[hashStr(roomId) % BUDDIES.length];
}

/* ─────────────── 오늘의 3분 대화 카드 3장 ─────────────── */
/** 8세트를 날짜로 돌려 쓴다. 카드: ① 인사 → ② 오늘 단어 → ③ 짧은 질문 */
export const VOICE_CARD_SETS = [
  [
    {
      id: 'greet', step: 1, emoji: '👋',
      title: { ko: '① 인사', en: '① Greet' },
      line: { ko: '안녕하세요! 만나서 반가워요.', en: 'Hello! Nice to meet you.' },
      example: { ko: '오늘 기분이 좋아요.', en: 'I feel good today.' },
      tip: { ko: '3초 말하고 → 짝꿍 차례 → 둘 다 말해요', en: 'Speak 3 sec → partner’s turn → both say it' },
      aiSay: ['안녕하세요! 오늘 만나서 반가워요. 저는 하나 쌤이에요.', '같이 따라 해 볼까요? 안녕하세요, 만나서 반가워요!'],
    },
    {
      id: 'word', step: 2, emoji: '📒',
      title: { ko: '② 오늘 단어', en: '② Today’s word' },
      line: { ko: '오늘 단어: 기분 (feeling)\n“오늘 기분이 어때요?” — “저는 기분이 좋아요.”', en: 'Today’s word: 기분 (feeling)\n“How do you feel today?” — “I feel good.”' },
      example: { ko: '저는 조금 피곤해요. 기분이 그래요.', en: 'I am a little tired. That’s how I feel.' },
      tip: { ko: '단어를 두 번 말하고, 내 문장으로 바꿔요', en: 'Say the word twice, then make your own sentence' },
      aiSay: ['오늘의 단어는 기분이에요. 기분, 기분! 오늘 기분이 어때요?', '저는 기분이 좋아요. 따라 해 보세요. 오늘 기분이 좋아요!'],
    },
    {
      id: 'question', step: 3, emoji: '❓',
      title: { ko: '③ 짧은 질문', en: '③ Short question' },
      line: { ko: '주말에 뭐 했어요?', en: 'What did you do on the weekend?' },
      example: { ko: '저는 친구를 만났어요. 그리고 김치를 먹었어요.', en: 'I met my friend. And I ate kimchi.' },
      tip: { ko: '답한 다음 “너는요?” 하고 되물어요', en: 'Answer, then ask back: “How about you?”' },
      aiSay: ['이번에는 질문이에요. 주말에 뭐 했어요?', '저는 친구를 만났어요. 이제 내 차례예요. 주말에 뭐 했어요?'],
    },
  ],
  [
    {
      id: 'greet', step: 1, emoji: '👋',
      title: { ko: '① 인사', en: '① Greet' },
      line: { ko: '안녕하세요! 오늘도 만나서 반가워요.', en: 'Hello! Good to see you again today.' },
      example: { ko: '저는 오늘 아침에 빵을 먹었어요.', en: 'I ate bread this morning.' },
      tip: { ko: '3초 말하고 → 짝꿍 차례 → 둘 다 말해요', en: 'Speak 3 sec → partner’s turn → both say it' },
      aiSay: ['안녕하세요! 오늘도 만나서 반가워요. 아침에 뭐 먹었어요?'],
    },
    {
      id: 'word', step: 2, emoji: '📒',
      title: { ko: '② 오늘 단어', en: '② Today’s word' },
      line: { ko: '오늘 단어: 맛있다 (delicious)\n“이 음식은 맛있어요.”', en: 'Today’s word: 맛있다 (delicious)\n“This food is delicious.”' },
      example: { ko: '저는 매운 음식을 좋아해요.', en: 'I like spicy food.' },
      tip: { ko: '단어를 두 번 말하고, 내 문장으로 바꿔요', en: 'Say the word twice, then make your own sentence' },
      aiSay: ['오늘의 단어는 맛있다예요. 맛있다, 맛있다! 이 음식은 맛있어요. 따라 해 보세요!'],
    },
    {
      id: 'question', step: 3, emoji: '❓',
      title: { ko: '③ 짧은 질문', en: '③ Short question' },
      line: { ko: '무슨 음식을 제일 좋아해요?', en: 'What food do you like the most?' },
      example: { ko: '저는 김치찌개를 제일 좋아해요.', en: 'I like kimchi stew the most.' },
      tip: { ko: '답한 다음 “너는요?” 하고 되물어요', en: 'Answer, then ask back: “How about you?”' },
      aiSay: ['무슨 음식을 제일 좋아해요? 저는 김치찌개를 좋아해요. 이제 내 차례예요!'],
    },
  ],
  [
    {
      id: 'greet', step: 1, emoji: '👋',
      title: { ko: '① 인사', en: '① Greet' },
      line: { ko: '안녕하세요! 잘 들려요?', en: 'Hello! Can you hear me well?' },
      example: { ko: '네, 잘 들려요. 고마워요!', en: 'Yes, I can hear you well. Thanks!' },
      tip: { ko: '3초 말하고 → 짝꿍 차례 → 둘 다 말해요', en: 'Speak 3 sec → partner’s turn → both say it' },
      aiSay: ['안녕하세요! 잘 들려요? 저는 잘 들려요. 같이 따라 해 볼까요?'],
    },
    {
      id: 'word', step: 2, emoji: '📒',
      title: { ko: '② 오늘 단어', en: '② Today’s word' },
      line: { ko: '오늘 단어: 바쁘다 (busy)\n“오늘은 조금 바빠요.”', en: 'Today’s word: 바쁘다 (busy)\n“I am a little busy today.”' },
      example: { ko: '어제는 아주 바빴어요.', en: 'I was very busy yesterday.' },
      tip: { ko: '단어를 두 번 말하고, 내 문장으로 바꿔요', en: 'Say the word twice, then make your own sentence' },
      aiSay: ['오늘의 단어는 바쁘다예요. 바쁘다, 바쁘다! 오늘은 조금 바빠요. 따라 해 보세요!'],
    },
    {
      id: 'question', step: 3, emoji: '❓',
      title: { ko: '③ 짧은 질문', en: '③ Short question' },
      line: { ko: '오늘 뭐 했어요?', en: 'What did you do today?' },
      example: { ko: '저는 한국어를 공부했어요.', en: 'I studied Korean.' },
      tip: { ko: '답한 다음 “너는요?” 하고 되물어요', en: 'Answer, then ask back: “How about you?”' },
      aiSay: ['오늘 뭐 했어요? 저는 한국어를 공부했어요. 이제 내 차례예요!'],
    },
  ],
  [
    {
      id: 'greet', step: 1, emoji: '👋',
      title: { ko: '① 인사', en: '① Greet' },
      line: { ko: '안녕하세요! 반가워요. 잘 부탁해요.', en: 'Hello! Nice to meet you. Let’s have fun.' },
      example: { ko: '저는 한국어를 배워요.', en: 'I am learning Korean.' },
      tip: { ko: '3초 말하고 → 짝꿍 차례 → 둘 다 말해요', en: 'Speak 3 sec → partner’s turn → both say it' },
      aiSay: ['안녕하세요! 반가워요. 저는 한국어를 배워요. 따라 해 보세요!'],
    },
    {
      id: 'word', step: 2, emoji: '📒',
      title: { ko: '② 오늘 단어', en: '② Today’s word' },
      line: { ko: '오늘 단어: 가족 (family)\n“우리 가족은 네 명이에요.”', en: 'Today’s word: 가족 (family)\n“There are four people in my family.”' },
      example: { ko: '저는 가족과 같이 살아요.', en: 'I live with my family.' },
      tip: { ko: '단어를 두 번 말하고, 내 문장으로 바꿔요', en: 'Say the word twice, then make your own sentence' },
      aiSay: ['오늘의 단어는 가족이에요. 가족, 가족! 우리 가족은 네 명이에요. 따라 해 보세요!'],
    },
    {
      id: 'question', step: 3, emoji: '❓',
      title: { ko: '③ 짧은 질문', en: '③ Short question' },
      line: { ko: '취미가 뭐예요?', en: 'What is your hobby?' },
      example: { ko: '제 취미는 노래예요.', en: 'My hobby is singing.' },
      tip: { ko: '답한 다음 “너는요?” 하고 되물어요', en: 'Answer, then ask back: “How about you?”' },
      aiSay: ['취미가 뭐예요? 제 취미는 노래예요. 이제 내 차례예요!'],
    },
  ],
  [
    {
      id: 'greet', step: 1, emoji: '👋',
      title: { ko: '① 인사', en: '① Greet' },
      line: { ko: '안녕하세요! 오늘 날씨가 어때요?', en: 'Hello! How is the weather today?' },
      example: { ko: '오늘 날씨가 좋아요.', en: 'The weather is nice today.' },
      tip: { ko: '3초 말하고 → 짝꿍 차례 → 둘 다 말해요', en: 'Speak 3 sec → partner’s turn → both say it' },
      aiSay: ['안녕하세요! 오늘 날씨가 어때요? 저는 오늘 날씨가 좋아요. 따라 해 보세요!'],
    },
    {
      id: 'word', step: 2, emoji: '📒',
      title: { ko: '② 오늘 단어', en: '② Today’s word' },
      line: { ko: '오늘 단어: 날씨 (weather)\n“오늘 날씨가 좋아요.”', en: 'Today’s word: 날씨 (weather)\n“The weather is nice today.”' },
      example: { ko: '비가 와요. 우산이 있어요.', en: 'It is raining. I have an umbrella.' },
      tip: { ko: '단어를 두 번 말하고, 내 문장으로 바꿔요', en: 'Say the word twice, then make your own sentence' },
      aiSay: ['오늘의 단어는 날씨예요. 날씨, 날씨! 오늘 날씨가 좋아요. 따라 해 보세요!'],
    },
    {
      id: 'question', step: 3, emoji: '❓',
      title: { ko: '③ 짧은 질문', en: '③ Short question' },
      line: { ko: '어디에 살아요?', en: 'Where do you live?' },
      example: { ko: '저는 서울에 살아요.', en: 'I live in Seoul.' },
      tip: { ko: '답한 다음 “너는요?” 하고 되물어요', en: 'Answer, then ask back: “How about you?”' },
      aiSay: ['어디에 살아요? 저는 서울에 살아요. 이제 내 차례예요!'],
    },
  ],
  [
    {
      id: 'greet', step: 1, emoji: '👋',
      title: { ko: '① 인사', en: '① Greet' },
      line: { ko: '안녕하세요! 오늘 기분이 어때요?', en: 'Hello! How do you feel today?' },
      example: { ko: '저는 오늘 기분이 좋아요.', en: 'I feel good today.' },
      tip: { ko: '3초 말하고 → 짝꿍 차례 → 둘 다 말해요', en: 'Speak 3 sec → partner’s turn → both say it' },
      aiSay: ['안녕하세요! 오늘 기분이 어때요? 저는 오늘 기분이 좋아요. 따라 해 보세요!'],
    },
    {
      id: 'word', step: 2, emoji: '📒',
      title: { ko: '② 오늘 단어', en: '② Today’s word' },
      line: { ko: '오늘 단어: 일하다 (to work)\n“저는 회사에서 일해요.”', en: 'Today’s word: 일하다 (to work)\n“I work at a company.”' },
      example: { ko: '어제 많이 일했어요.', en: 'I worked a lot yesterday.' },
      tip: { ko: '단어를 두 번 말하고, 내 문장으로 바꿔요', en: 'Say the word twice, then make your own sentence' },
      aiSay: ['오늘의 단어는 일하다예요. 일하다, 일하다! 저는 회사에서 일해요. 따라 해 보세요!'],
    },
    {
      id: 'question', step: 3, emoji: '❓',
      title: { ko: '③ 짧은 질문', en: '③ Short question' },
      line: { ko: '무슨 일을 하고 싶어요?', en: 'What job do you want to do?' },
      example: { ko: '저는 선생님이 되고 싶어요.', en: 'I want to be a teacher.' },
      tip: { ko: '답한 다음 “너는요?” 하고 되물어요', en: 'Answer, then ask back: “How about you?”' },
      aiSay: ['무슨 일을 하고 싶어요? 저는 선생님이 되고 싶어요. 이제 내 차례예요!'],
    },
  ],
  [
    {
      id: 'greet', step: 1, emoji: '👋',
      title: { ko: '① 인사', en: '① Greet' },
      line: { ko: '안녕하세요! 만나서 반갑습니다.', en: 'Hello! Nice to meet you.' },
      example: { ko: '저는 한국 음악을 좋아해요.', en: 'I like Korean music.' },
      tip: { ko: '3초 말하고 → 짝꿍 차례 → 둘 다 말해요', en: 'Speak 3 sec → partner’s turn → both say it' },
      aiSay: ['안녕하세요! 만나서 반갑습니다. 저는 한국 음악을 좋아해요. 따라 해 보세요!'],
    },
    {
      id: 'word', step: 2, emoji: '📒',
      title: { ko: '② 오늘 단어', en: '② Today’s word' },
      line: { ko: '오늘 단어: 좋아하다 (to like)\n“저는 한국 음악을 좋아해요.”', en: 'Today’s word: 좋아하다 (to like)\n“I like Korean music.”' },
      example: { ko: '저는 축구를 좋아해요.', en: 'I like football.' },
      tip: { ko: '단어를 두 번 말하고, 내 문장으로 바꿔요', en: 'Say the word twice, then make your own sentence' },
      aiSay: ['오늘의 단어는 좋아하다예요. 좋아하다, 좋아하다! 저는 한국 음악을 좋아해요. 따라 해 보세요!'],
    },
    {
      id: 'question', step: 3, emoji: '❓',
      title: { ko: '③ 짧은 질문', en: '③ Short question' },
      line: { ko: '한국에서 어디에 가 보고 싶어요?', en: 'Where in Korea do you want to visit?' },
      example: { ko: '저는 부산에 가 보고 싶어요.', en: 'I want to visit Busan.' },
      tip: { ko: '답한 다음 “너는요?” 하고 되물어요', en: 'Answer, then ask back: “How about you?”' },
      aiSay: ['한국에서 어디에 가 보고 싶어요? 저는 부산에 가 보고 싶어요. 이제 내 차례예요!'],
    },
  ],
  [
    {
      id: 'greet', step: 1, emoji: '👋',
      title: { ko: '① 인사', en: '① Greet' },
      line: { ko: '안녕하세요! 오늘 잘 부탁해요.', en: 'Hello! Let’s practice well today.' },
      example: { ko: '오늘도 한국어로 말해요.', en: 'Today we speak Korean again.' },
      tip: { ko: '3초 말하고 → 짝꿍 차례 → 둘 다 말해요', en: 'Speak 3 sec → partner’s turn → both say it' },
      aiSay: ['안녕하세요! 오늘 잘 부탁해요. 오늘도 한국어로 말해요. 따라 해 보세요!'],
    },
    {
      id: 'word', step: 2, emoji: '📒',
      title: { ko: '② 오늘 단어', en: '② Today’s word' },
      line: { ko: '오늘 단어: 계획 (plan)\n“주말에 계획이 있어요?”', en: 'Today’s word: 계획 (plan)\n“Do you have plans for the weekend?”' },
      example: { ko: '저는 주말에 쉬고 싶어요.', en: 'I want to rest on the weekend.' },
      tip: { ko: '단어를 두 번 말하고, 내 문장으로 바꿔요', en: 'Say the word twice, then make your own sentence' },
      aiSay: ['오늘의 단어는 계획이에요. 계획, 계획! 주말에 계획이 있어요? 따라 해 보세요!'],
    },
    {
      id: 'question', step: 3, emoji: '❓',
      title: { ko: '③ 짧은 질문', en: '③ Short question' },
      line: { ko: '내일 뭐 할 거예요?', en: 'What will you do tomorrow?' },
      example: { ko: '저는 내일 공부할 거예요.', en: 'I will study tomorrow.' },
      tip: { ko: '답한 다음 “너는요?” 하고 되물어요', en: 'Answer, then ask back: “How about you?”' },
      aiSay: ['내일 뭐 할 거예요? 저는 내일 공부할 거예요. 이제 내 차례예요!'],
    },
  ],
];

/** 오늘(KST)의 카드 3장 — 날짜로 돌려 쓴다 */
export function cardsForDate(now = Date.now()) {
  const p = kstNowParts(now);
  const dayNum = Math.floor(Date.UTC(p.year, p.month - 1, p.day) / 86400000);
  return VOICE_CARD_SETS[((dayNum % VOICE_CARD_SETS.length) + VOICE_CARD_SETS.length) % VOICE_CARD_SETS.length];
}

/** 3분 동안 1분마다 다음 카드로 (0→1→2) */
export function cardIndexAtElapsed(elapsedSec) {
  const i = Math.floor(Math.max(0, Number(elapsedSec) || 0) / 60);
  return Math.min(2, Math.max(0, i));
}

/* ─────────────── 연장 · 별점 · 신고 ─────────────── */
/** 둘 다 [연장]을 누르면(min(my,other) > 이미 적용한 횟수) → 3분 연장 */
export function shouldGrantExtend(myCount, otherCount, grantedCount) {
  return Math.min(Number(myCount) || 0, Number(otherCount) || 0) > (Number(grantedCount) || 0);
}

export const VOICE_REPORT_REASONS = [
  { id: 'rude', ko: '불쾌한 말을 해요 (욕설·놀림)', en: 'Rude words (swearing, teasing)' },
  { id: 'personal', ko: '나이·성별·연락처를 물어봐요', en: 'Asks age, gender or contact info' },
  { id: 'ads', ko: '광고하거나 다른 앱으로 오라고 해요', en: 'Ads or asks to move to another app' },
  { id: 'other', ko: '기타', en: 'Other' },
];

export function reportReasonLabel(id, lang) {
  const hit = VOICE_REPORT_REASONS.find((r) => r.id === id);
  if (!hit) return '';
  return lang === 'ko' ? hit.ko : hit.en;
}

/* ─────────────── 맞춤 취업센터 카드 (종료 직후 별점 1탭 → 노출) ─────────────── */
export function careerCardFor(level, lang = 'en') {
  const ko = lang === 'ko';
  if (level === 'intermediate') {
    return {
      badge: ko ? '💼 맞춤 취업센터 · 중급' : '💼 Career Center · Intermediate',
      title: ko ? '중급 → 일하는 한국어' : 'Intermediate → Korean at work',
      points: ko
        ? ['한국어활용전문가 자격증 (등록번호 2022-005474) 안내', '외국인 채용 포털 5곳 · 채용 공고 알림', '이력서·면접 준비 정보']
        : ['Korean Proficiency Specialist certificate (Reg. 2022-005474)', '5 official job portals for foreigners · job alerts', 'Résumé & interview prep'],
      cta: ko ? '💼 맞춤 취업센터 열기 →' : '💼 Open your Career Center →',
      url: VOICE_CAREER_URL,
      level: 'intermediate',
    };
  }
  return {
    badge: ko ? '💼 맞춤 취업센터 · 초급' : '💼 Career Center · Beginner',
    title: ko ? '초급 → 중급으로 가는 길' : 'Beginner → up to Intermediate',
    points: ko
      ? ['TOPIK 모의시험장에서 지금 실력 확인 (무료)', '외국인 채용 포털 5곳 미리 구경하기', '한국어활용전문가 자격증 안내 보기']
      : ['Check your level in the free TOPIK mock test', 'Preview 5 job portals for foreigners', 'See the Korean Proficiency Specialist certificate'],
    cta: ko ? '💼 맞춤 취업센터 열기 →' : '💼 Open your Career Center →',
    url: VOICE_CAREER_URL,
    level: 'beginner',
  };
}

/* ─────────────── 차단 목록(이 기기) ─────────────── */
export function parseBlocked(raw) {
  try {
    const arr = JSON.parse(raw || '[]');
    if (!Array.isArray(arr)) return [];
    return arr.map(String).filter(Boolean).slice(0, 200);
  } catch { return []; }
}

export function addBlocked(list, uid) {
  const set = new Set((list || []).map(String));
  if (uid) set.add(String(uid));
  return [...set].slice(-200);
}
