/**
 * 🎙️ 3분 보이스 짝꿍 — 무료 WebRTC(음성 전용) + 무료 TTS 도우미 (₩0)
 *
 *   · 카메라: 절대 요청하지 않는다 (getUserMedia 는 { video: false } · audio 만)
 *   · 녹음·저장: MediaRecorder 를 쓰지 않는다. 음성은 브라우저 ↔ 브라우저로만 흐른다.
 *   · ICE 서버: 무료 STUN 만 (VOICE_ICE_SERVERS). 유료 TURN·외부 통화 API 없음.
 *   · 읽어주기: 브라우저 speechSynthesis (ko-KR · 무료). 유료 TTS 없음.
 */
import { VOICE_ICE_SERVERS } from './voicePairCore.js';

export function supportsVoiceCall(win = typeof window !== 'undefined' ? window : null) {
  if (!win) return false;
  try {
    return typeof win.RTCPeerConnection === 'function'
      && !!(win.navigator?.mediaDevices?.getUserMedia);
  } catch { return false; }
}

/** 마이크만 — video:false 고정 (카메라 기능 아예 없음) */
export async function getMicStream() {
  if (!(typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia)) {
    const e = new Error('unsupported'); e.code = 'unsupported'; throw e;
  }
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: false,
    });
  } catch (err) {
    const e = new Error('mic'); e.code = 'mic'; e.cause = err; throw e;
  }
}

export function stopStream(stream) {
  try { stream?.getTracks?.().forEach((tr) => { try { tr.stop(); } catch { /* noop */ } }); } catch { /* noop */ }
}

/** 음성 전용 RTCPeerConnection — 무료 STUN 만 */
export function createPeerConnection() {
  return new RTCPeerConnection({ iceServers: VOICE_ICE_SERVERS, iceCandidatePoolSize: 0 });
}

export function waitIceGathering(pc, timeoutMs = 2500) {
  return new Promise((resolve) => {
    if (!pc || pc.iceGatheringState === 'complete') { resolve(); return; }
    let done = false;
    const finish = () => { if (!done) { done = true; try { pc.removeEventListener('icegatheringstatechange', onChange); } catch { /* noop */ } clearTimeout(timer); resolve(); } };
    const onChange = () => { if (pc.iceGatheringState === 'complete') finish(); };
    const timer = setTimeout(finish, timeoutMs);
    try { pc.addEventListener('icegatheringstatechange', onChange); } catch { finish(); }
  });
}

/** 연결 상태가 'connected' 될 때까지 (실패·시간 초과 포함) — token.alive 가 false 면 'canceled' */
export function waitConnected(pc, token, timeoutMs = 15000) {
  return new Promise((resolve) => {
    const started = Date.now();
    let done = false;
    const finish = (s) => {
      if (done) return;
      done = true;
      clearInterval(iv);
      resolve(s);
    };
    const iv = setInterval(() => {
      if (!token?.alive) { finish('canceled'); return; }
      const cs = pc.connectionState || pc.iceConnectionState;
      if (cs === 'connected' || cs === 'completed') { finish('connected'); return; }
      if (cs === 'failed' || cs === 'closed') { finish('failed'); return; }
      if (Date.now() - started > timeoutMs) finish('timeout');
    }, 250);
    try {
      pc.addEventListener('connectionstatechange', () => {
        const cs = pc.connectionState;
        if (cs === 'connected') finish('connected');
        if (cs === 'failed') finish('failed');
      });
    } catch { /* noop */ }
  });
}

/* ─────────────── 무료 읽어주기 (speechSynthesis · 한국어) ─────────────── */
export function isTtsSupported(win = typeof window !== 'undefined' ? window : null) {
  return !!(win && 'speechSynthesis' in win && typeof win.SpeechSynthesisUtterance === 'function');
}

function pickKoreanVoice(synth) {
  try {
    const voices = synth.getVoices?.() || [];
    return voices.find((v) => /^ko([-_]|$)/i.test(v.lang || '')) || null;
  } catch { return null; }
}

/** 한국어 문장 읽어주기 — 성공 여부 반환 */
export function speakKorean(text, { rate = 0.88, onEnd } = {}) {
  try {
    if (!isTtsSupported()) { if (onEnd) onEnd(); return false; }
    const synth = window.speechSynthesis;
    const u = new SpeechSynthesisUtterance(String(text || ''));
    u.lang = 'ko-KR';
    u.rate = rate;
    u.pitch = 1.05;
    const voice = pickKoreanVoice(synth);
    if (voice) u.voice = voice;
    u.onend = () => { if (onEnd) onEnd(); };
    u.onerror = () => { if (onEnd) onEnd(); };
    synth.speak(u);
    return true;
  } catch { if (onEnd) onEnd(); return false; }
}

export function cancelSpeech() {
  try { if (typeof window !== 'undefined' && window.speechSynthesis) window.speechSynthesis.cancel(); } catch { /* noop */ }
}
