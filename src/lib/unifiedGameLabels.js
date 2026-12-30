/**
 * 🎮 student_history 세션의 game id → 사람이 읽는 이름
 *    korean-click-flow unifiedHistory.js 의 GAME_LABELS 와 같은 표기(읽기 전용 사본 · 공용 집계용).
 */
export const GAME_LABELS = {
  // 배틀링고
  typing: '타자 배틀', 'sentence-order': '문장 순서', 'verb-typing': '동사 타이핑', 'fill-blank': '빈칸 채우기',
  listening: '듣기', 'listening-dictation': '듣기 받아쓰기', 'image-click': '이미지 클릭', tikkitaka: '티키타카', tikitaka: '티키타카',
  escape: '방탈출', escape_room: '방탈출', 'spelling-bee': '한·영 스펠링 비',
  'word-defense': '몬스터 단어 막기', 'tidy-speed': '싹 정리 스피드',
  // 영고
  spelling: '스펠링', pattern: '패턴 변환', 'timed-quiz': '시간제한 퀴즈', 'pattern-training': '패턴 훈련',
  shadowing: '쉐도잉', 'pattern-expansion': '문장 늘리기', 'vocab-match': '단어 매치', 'synonym-hunt': '유의어 사냥',
  'context-vocab': '문맥 어휘', 'mock-exam': '모의고사', 'card-flip': '카드 뒤집기',
  // 말문클릭
  fill_blank: '빈칸 채우기', sentence_order: '문장 배열', sentence_transform: '문장 바꾸기', verb_typing: '동사 타이핑',
  listening_dictation: '받아쓰기', image_word_typing: '이미지 단어', wrong_sentence: '틀린 문장 찾기',
  word_match: '단어 매칭', word_puzzle: '낱말 퍼즐', word_rush: '워드 러시', topik_exam: 'TOPIK 실전',
  sentence_chain_ai: '문장 연결 AI', initial_consonant_ai: '초성 AI',
  lingo_match: '링고 매치', word_rain: '링고 클릭: 워드 레인', word_defense: '몬스터 단어 막기',
  hangul_roulette: '한글 소리 룰렛', topik: 'TOPIK',
  // PLAY ON 3D 미니게임
  run100: '100m 달리기', hurdle: '장애물 달리기', relay: '계주 달리기', gourd: '박 터뜨리기',
  cooking: '요리하기', convenience: '편의점 계산', basketball: '농구 슛', soccer: '축구 슛',
  swimming: '수영 레이스', bowling: '볼링', climb: '계단 오르기', gate: '문 통과',
  // 읽기클릭 · 동물 헌터 · 한영 입트임
  reading: '읽기 훈련',
  animal_hunt: '동물 찾기',
  speaking: '말하기 세션',
};

export function gameLabelOf(game) {
  const k = String(game || '');
  return GAME_LABELS[k] || GAME_LABELS[k.replace(/-/g, '_')] || GAME_LABELS[k.replace(/_/g, '-')] || k || '게임';
}
