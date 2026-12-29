import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { makeVt, vpText } from '../lib/voicePairTranslations.js';
import {
  VOICE_CAREER_URL,
  VOICE_CALL_SECONDS,
  VOICE_EXTEND_SECONDS,
  VOICE_WAIT_TIMEOUT_MS,
  VOICE_SIGNAL_TIMEOUT_MS,
  VOICE_CONNECT_TIMEOUT_MS,
  VOICE_SLOTS,
  VOICE_LEVELS,
  VOICE_REPORT_REASONS,
  VOICE_LS_LEVEL,
  VOICE_LS_BLOCKED,
  VOICE_LS_TUTORIAL,
  slotStatus,
  slotStartTs,
  defaultSlot,
  formatDuration,
  formatClock,
  lobbyKey,
  signalDocId,
  decidePartnerRole,
  makeRoomNonce,
  findJoinerForHost,
  hostStillWaiting,
  buddyFor,
  cardsForDate,
  cardIndexAtElapsed,
  shouldGrantExtend,
  reportReasonLabel,
  careerCardFor,
  parseBlocked,
  addBlocked,
} from '../lib/voicePairCore.js';
import {
  joinLobby, updateLobby, leaveLobby, listLobby, getSignal, createSignal, updateSignal, writeVoiceReport,
} from '../lib/voicePairService.js';
import {
  supportsVoiceCall, getMicStream, createPeerConnection, waitIceGathering, waitConnected,
  isTtsSupported, speakKorean, cancelSpeech,
} from '../lib/voicePairMedia.js';
import { startSpeechSession, micHintKey } from '../lib/speech.js';
import OnboardingCard from './OnboardingCard.jsx';

/* ─────────────── 로컬 저장(이 기기) ─────────────── */
function readLS(key) {
  try { return localStorage.getItem(key) || ''; } catch { return ''; }
}
function writeLS(key, value) {
  try { localStorage.setItem(key, value); } catch { /* noop */ }
}

/* ─────────────── 세션 토큰 · 타이머 유틸 ─────────────── */
function makeToken() {
  return { alive: true, timeouts: new Set(), intervals: new Set(), pc: null, stream: null };
}
function tokenSleep(token, ms) {
  return new Promise((resolve) => {
    if (!token.alive) { resolve(false); return; }
    const id = setTimeout(() => { token.timeouts.delete(id); resolve(token.alive); }, ms);
    token.timeouts.add(id);
  });
}
function killToken(token) {
  if (!token) return;
  token.alive = false;
  try { token.timeouts.forEach((id) => clearTimeout(id)); } catch { /* noop */ }
  token.timeouts.clear();
  try { token.intervals.forEach((id) => clearInterval(id)); } catch { /* noop */ }
  token.intervals.clear();
}
function cleanupPeerToken(token) {
  if (!token) return;
  try { token.pc?.close?.(); } catch { /* noop */ }
  try { token.stream?.getTracks?.().forEach((tr) => { try { tr.stop(); } catch { /* noop */ } }); } catch { /* noop */ }
  token.pc = null;
  token.stream = null;
}

/**
 * 🎙️ 3분 보이스 짝꿍 — 학생↔학생 3분 음성 대화 + 취업센터 (1단계 MVP · ₩0)
 *  · 얼굴·전화번호 0% · 카메라 없음 · 녹음 없음 · 무료 STUN WebRTC
 *  · 같은 목표 언어(한국어) + 같은 레벨 · 20:00 / 22:00 타임
 *  · 상대 미접속 → AI 선생님 연습 모드로 자동 전환 (무료 브라우저 TTS)
 *  · 3분 자동 종료 · [연장할까요?] · [신고·차단] · 종료 후 별점 1탭 → 맞춤 취업센터 카드
 */
export default function VoicePairApp({ user, t, lang }) {
  const uid = String(user?.uid || '');
  const isKo = lang === 'ko';
  const vt = useMemo(() => makeVt(lang), [lang]);
  const langRef = useRef(lang);
  langRef.current = lang;

  const [phase, setPhase] = useState('home'); // home | searching | connecting | call | ai | ended
  const [level, setLevel] = useState(() => {
    const saved = readLS(VOICE_LS_LEVEL);
    return VOICE_LEVELS.includes(saved) ? saved : '';
  });
  const [slot, setSlot] = useState(() => defaultSlot());
  const [now, setNow] = useState(() => Date.now());
  const [showTutorial, setShowTutorial] = useState(() => readLS(VOICE_LS_TUTORIAL) !== '1');
  const [waitSec, setWaitSec] = useState(0);
  const [cards] = useState(() => cardsForDate(Date.now()));
  const [cardIdx, setCardIdx] = useState(0);
  const [remaining, setRemaining] = useState(VOICE_CALL_SECONDS);
  const [elapsed, setElapsed] = useState(0);
  const [extendUi, setExtendUi] = useState('idle'); // idle | waiting | invited
  const [muted, setMuted] = useState(false);
  const [buddy, setBuddy] = useState(null);
  const [result, setResult] = useState(null);
  const [rating, setRating] = useState(0);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('rude');
  const [reportBusy, setReportBusy] = useState(false);
  const [toast, setToast] = useState('');
  const [micDenied, setMicDenied] = useState(false);
  const [aiListening, setAiListening] = useState(false);
  const [aiHeard, setAiHeard] = useState('');
  const [aiHint, setAiHint] = useState('');
  const [aiSpeaking, setAiSpeaking] = useState(false);

  const toastTimerRef = useRef(null);
  const blockedRef = useRef(parseBlocked(readLS(VOICE_LS_BLOCKED)));
  const tokenRef = useRef(null);
  const lobbyPresentRef = useRef(false);
  const sessionRef = useRef(null);
  const deadlineRef = useRef(0);
  const callStartRef = useRef(0);
  const elapsedRef = useRef(0);
  const cardIdxRef = useRef(0);
  const manualCardRef = useRef(false);
  const myExtendRef = useRef(0);
  const otherExtendRef = useRef(0);
  const grantedRef = useRef(0);
  const extendUiRef = useRef('idle');
  const endingRef = useRef(false);
  const mutedRef = useRef(false);
  const remoteStreamRef = useRef(null);
  const audioRef = useRef(null);
  const aiSpeechRef = useRef(null);
  const finishRef = useRef(null);
  const enterAiRef = useRef(null);

  const showToast = useCallback((msg) => {
    if (!msg) return;
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(''), 3400);
  }, []);

  /** 로비 문서는 내가 만든 뒤 한 번만 지운다 — 이미 지운 문서를 또 지우면 403 이 콘솔에 찍힌다 */
  const leaveLobbyOnce = useCallback(async () => {
    if (!lobbyPresentRef.current) return false;
    lobbyPresentRef.current = false;
    return leaveLobby(uid);
  }, [uid]);

  const applyExtendUi = useCallback((v) => {
    extendUiRef.current = v;
    setExtendUi(v);
  }, []);

  const applyCard = useCallback((i) => {
    const idx = Math.min(2, Math.max(0, i));
    cardIdxRef.current = idx;
    setCardIdx(idx);
  }, []);

  /* ─────────────── WebRTC (음성 전용 · 무료 STUN) ─────────────── */
  const setupLocalPeer = useCallback(async (token) => {
    if (!supportsVoiceCall()) {
      const e = new Error('unsupported');
      e.code = 'unsupported';
      throw e;
    }
    const stream = await getMicStream(); // { audio, video:false } — 카메라 없음
    token.stream = stream;
    const pc = createPeerConnection();
    token.pc = pc;
    stream.getAudioTracks().forEach((trk) => pc.addTrack(trk, stream));
    pc.ontrack = (ev) => {
      const rs = ev.streams && ev.streams[0];
      if (!rs) return;
      remoteStreamRef.current = rs;
      const el = audioRef.current;
      if (el) {
        try {
          el.srcObject = rs;
          const p = el.play?.();
          if (p && p.catch) p.catch(() => {});
        } catch { /* noop */ }
      }
    };
    return { pc, stream };
  }, []);

  /* ─────────────── 통화 종료 ─────────────── */
  const finishCall = useCallback((reason) => {
    if (endingRef.current) return;
    endingRef.current = true;
    const sess = sessionRef.current;
    if (sess) {
      killToken(sess.token);
      cleanupPeerToken(sess.token);
      if (sess.mode === 'partner' && sess.mySig) {
        updateSignal(sess.mySig, {
          status: reason === 'blocked' ? 'blocked' : 'ended',
          ended_ts: Date.now(),
          ended_reason: String(reason || ''),
        }).catch(() => {});
      }
    }
    if (tokenRef.current) {
      killToken(tokenRef.current);
      cleanupPeerToken(tokenRef.current);
      tokenRef.current = null;
    }
    leaveLobbyOnce();
    try { if (audioRef.current) audioRef.current.srcObject = null; } catch { /* noop */ }
    remoteStreamRef.current = null;
    cancelSpeech();
    try { aiSpeechRef.current?.abort?.(); } catch { /* noop */ }
    aiSpeechRef.current = null;
    setAiListening(false);
    setAiSpeaking(false);
    setReportOpen(false);
    mutedRef.current = false;
    setMuted(false);
    setPhase('ended');
    setResult({
      mode: sess?.mode || 'ai',
      reason,
      level,
      roomId: sess?.roomId || '',
      partnerUid: sess?.partnerUid || '',
      mySig: sess?.mySig || '',
      spokeSec: elapsedRef.current,
      cardsSeen: cardIdxRef.current + 1,
      buddy: sess?.mode === 'partner' ? buddyFor(sess.roomId) : null,
    });
    sessionRef.current = null;
    setTimeout(() => { endingRef.current = false; }, 400);
  }, [uid, level, leaveLobbyOnce]);
  finishRef.current = finishCall;

  /* ─────────────── AI 선생님 연습 모드 (무료 TTS · ₩0) ─────────────── */
  const enterAi = useCallback((why = '') => {
    if (tokenRef.current) { killToken(tokenRef.current); cleanupPeerToken(tokenRef.current); tokenRef.current = null; }
    if (sessionRef.current) { killToken(sessionRef.current.token); cleanupPeerToken(sessionRef.current.token); sessionRef.current = null; }
    cancelSpeech();
    const token = makeToken();
    tokenRef.current = token;
    sessionRef.current = { token, mode: 'ai', roomId: '', mySig: '', otherSig: '', partnerUid: '' };
    callStartRef.current = Date.now();
    deadlineRef.current = Date.now() + VOICE_CALL_SECONDS * 1000;
    elapsedRef.current = 0;
    grantedRef.current = 0;
    myExtendRef.current = 0;
    otherExtendRef.current = 0;
    endingRef.current = false;
    applyExtendUi('idle');
    manualCardRef.current = false;
    applyCard(0);
    setElapsed(0);
    setRemaining(VOICE_CALL_SECONDS);
    setAiHeard('');
    setAiHint('');
    setAiListening(false);
    setPhase('ai');
    const l = langRef.current;
    if (why === 'timeout') showToast(vpText(l, 'noPartner'));
    else if (why === 'fallback') showToast(vpText(l, 'connFail'));
    else if (why === 'mic') { setMicDenied(true); showToast(vpText(l, 'micFail')); }
    else if (!isTtsSupported()) showToast(vpText(l, 'ttsUnsupported'));
  }, [applyCard, applyExtendUi, showToast]);
  enterAiRef.current = enterAi;

  /* ─────────────── 연결 실패 → AI 연습으로 자동 전환 ─────────────── */
  const failConnecting = useCallback((token, kind, mySig) => {
    killToken(token);
    cleanupPeerToken(token);
    leaveLobbyOnce();
    if (mySig) updateSignal(mySig, { status: 'canceled' }).catch(() => {});
    try { if (audioRef.current) audioRef.current.srcObject = null; } catch { /* noop */ }
    remoteStreamRef.current = null;
    if (tokenRef.current === token) tokenRef.current = null;
    enterAiRef.current?.(kind === 'mic' ? 'mic' : 'fallback');
  }, [leaveLobbyOnce]);

  /* ─────────────── 연결 성공 → 3분 카운트다운 시작 ─────────────── */
  const goConnected = useCallback((token, { roomId, mySig, otherSig, partnerUid }) => {
    if (!token.alive) return;
    sessionRef.current = { token, mode: 'partner', roomId, mySig, otherSig, partnerUid };
    callStartRef.current = Date.now();
    deadlineRef.current = Date.now() + VOICE_CALL_SECONDS * 1000;
    elapsedRef.current = 0;
    grantedRef.current = 0;
    myExtendRef.current = 0;
    otherExtendRef.current = 0;
    endingRef.current = false;
    applyExtendUi('idle');
    manualCardRef.current = false;
    applyCard(0);
    setElapsed(0);
    setRemaining(VOICE_CALL_SECONDS);
    setMuted(false);
    mutedRef.current = false;
    setBuddy(buddyFor(roomId));
    setPhase('call');

    // 짝꿍 신호 감시 — 연장(둘 다 누르면 +3분) · 짝꿍이 먼저 나감/차단
    (async () => {
      while (token.alive) {
        // eslint-disable-next-line no-await-in-loop
        if (!(await tokenSleep(token, 1200))) return;
        const sess = sessionRef.current;
        if (!sess || sess.token !== token) return;
        let other = null;
        try {
          // eslint-disable-next-line no-await-in-loop
          other = await getSignal(otherSig);
        } catch { continue; }
        if (!other) continue;
        otherExtendRef.current = Number(other.extend_count) || 0;
        if (shouldGrantExtend(myExtendRef.current, otherExtendRef.current, grantedRef.current)) {
          grantedRef.current += 1;
          deadlineRef.current += VOICE_EXTEND_SECONDS * 1000;
          applyExtendUi('idle');
          showToast(vpText(langRef.current, 'extendDone'));
        } else if (otherExtendRef.current > grantedRef.current && extendUiRef.current === 'idle') {
          applyExtendUi('invited');
        }
        if (Number(other.ended_ts) > 0 || other.status === 'ended' || other.status === 'blocked') {
          const wasBlocked = other.status === 'blocked';
          // 둘 다 3분이 끝나 같은 순간에 끝난 것이면 '짝꿍이 먼저 나갔어요'가 아니라 '3분 끝!'으로
          const nearEnd = deadlineRef.current - Date.now() <= 1500;
          if (!nearEnd) showToast(vpText(langRef.current, wasBlocked ? 'reported' : 'partnerLeft'));
          finishRef.current?.(wasBlocked ? 'partner_blocked' : (nearEnd ? 'timeup' : 'partner_left'));
          return;
        }
      }
    })();
  }, [showToast, applyCard, applyExtendUi]);

  /* ─────────────── guest: offer 기다림 → answer ─────────────── */
  const runGuest = useCallback(async (token, host, roomId, sk) => {
    const mySig = signalDocId(roomId, 'b');
    const hostSig = signalDocId(roomId, 'a');
    setBuddy(buddyFor(roomId));
    setPhase('connecting');
    try {
      await createSignal(mySig, {
        owner_user_id: uid, uid, role: 'b', room_id: roomId, status: 'joining',
        created_ts: Date.now(), answered_ts: 0, extend_count: 0, rating: 0, ended_ts: 0, ended_reason: '',
      });
    } catch {
      failConnecting(token, 'signal', null);
      return;
    }
    let offer = '';
    const deadline = Date.now() + VOICE_SIGNAL_TIMEOUT_MS;
    while (token.alive && Date.now() < deadline) {
      // eslint-disable-next-line no-await-in-loop
      if (!(await tokenSleep(token, 800))) return;
      let a = null;
      try {
        // eslint-disable-next-line no-await-in-loop
        a = await getSignal(hostSig);
      } catch { continue; }
      if (a && a.offer) { offer = a.offer; break; }
      if (a && a.status === 'canceled') break;
      if (!a) {
        try {
          // eslint-disable-next-line no-await-in-loop
          const entries = await listLobby(sk);
          if (!hostStillWaiting(entries, host.uid, roomId, Date.now())) break;
        } catch { /* noop */ }
      }
    }
    if (!token.alive) return;
    if (!offer) { failConnecting(token, 'timeout', mySig); return; }
    let peer;
    try {
      peer = await setupLocalPeer(token);
    } catch (e) {
      failConnecting(token, e?.code === 'mic' ? 'mic' : 'peer', mySig);
      return;
    }
    try {
      await peer.pc.setRemoteDescription({ type: 'offer', sdp: offer });
      const ans = await peer.pc.createAnswer();
      await peer.pc.setLocalDescription(ans);
      await waitIceGathering(peer.pc, 2500);
      await updateSignal(mySig, { answer: peer.pc.localDescription.sdp, status: 'answered', answered_ts: Date.now() });
    } catch {
      failConnecting(token, 'signal', mySig);
      return;
    }
    const st = await waitConnected(peer.pc, token, VOICE_CONNECT_TIMEOUT_MS);
    if (!token.alive) return;
    if (st === 'connected') goConnected(token, { roomId, mySig, otherSig: hostSig, partnerUid: host.uid });
    else failConnecting(token, 'conn', mySig);
  }, [uid, setupLocalPeer, goConnected, failConnecting]);

  /* ─────────────── host: offer → answer 기다림 ─────────────── */
  const runHost = useCallback(async (token, joiner, roomId) => {
    const mySig = signalDocId(roomId, 'a');
    const guestSig = signalDocId(roomId, 'b');
    setBuddy(buddyFor(roomId));
    setPhase('connecting');
    let peer;
    try {
      peer = await setupLocalPeer(token);
    } catch (e) {
      failConnecting(token, e?.code === 'mic' ? 'mic' : 'peer', null);
      return;
    }
    try {
      const offer = await peer.pc.createOffer({ offerToReceiveAudio: true, offerToReceiveVideo: false });
      await peer.pc.setLocalDescription(offer);
      await waitIceGathering(peer.pc, 2500);
      await createSignal(mySig, {
        owner_user_id: uid, uid, role: 'a', room_id: roomId, status: 'offered',
        offer: peer.pc.localDescription.sdp, created_ts: Date.now(), answered_ts: 0,
        extend_count: 0, rating: 0, ended_ts: 0, ended_reason: '',
      });
    } catch {
      failConnecting(token, 'signal', null);
      return;
    }
    let answer = '';
    const deadline = Date.now() + VOICE_SIGNAL_TIMEOUT_MS;
    while (token.alive && Date.now() < deadline) {
      // eslint-disable-next-line no-await-in-loop
      if (!(await tokenSleep(token, 800))) return;
      let b = null;
      try {
        // eslint-disable-next-line no-await-in-loop
        b = await getSignal(guestSig);
      } catch { continue; }
      if (b && b.answer) { answer = b.answer; break; }
      if (b && b.status === 'canceled') break;
    }
    if (!token.alive) return;
    if (!answer) { failConnecting(token, 'timeout', mySig); return; }
    try {
      await peer.pc.setRemoteDescription({ type: 'answer', sdp: answer });
    } catch {
      failConnecting(token, 'signal', mySig);
      return;
    }
    const st = await waitConnected(peer.pc, token, VOICE_CONNECT_TIMEOUT_MS);
    if (!token.alive) return;
    if (st === 'connected') goConnected(token, { roomId, mySig, otherSig: guestSig, partnerUid: joiner.uid });
    else failConnecting(token, 'conn', mySig);
  }, [uid, setupLocalPeer, goConnected, failConnecting]);

  /* ─────────────── 짝꿍 찾기 (로비 폴링 · 8초 안 오면 AI 연습 자동 전환) ─────────────── */
  const startSearch = useCallback(async () => {
    const lv = level;
    if (!lv) { showToast(vpText(langRef.current, 'needLevel')); return; }
    if (!supportsVoiceCall()) { showToast(vpText(langRef.current, 'unsupportedVoice')); return; }
    cancelSpeech();
    if (tokenRef.current) { killToken(tokenRef.current); cleanupPeerToken(tokenRef.current); }
    const token = makeToken();
    tokenRef.current = token;
    endingRef.current = false;
    setMicDenied(false);
    setRating(0);
    setResult(null);
    manualCardRef.current = false;
    applyCard(0);
    const joinedTs = Date.now();
    const sk = lobbyKey(slot, lv, joinedTs);
    setPhase('searching');
    setWaitSec(0);
    try {
      await joinLobby({ uid, level: lv, slot, slotKey: sk, joinedTs, lang: langRef.current });
      lobbyPresentRef.current = true;
    } catch {
      if (!token.alive) return;
      showToast(vpText(langRef.current, 'offlineErr'));
      setPhase('home');
      return;
    }
    if (!token.alive) { leaveLobbyOnce(); return; }
    const t0 = Date.now();
    while (token.alive) {
      // eslint-disable-next-line no-await-in-loop
      if (!(await tokenSleep(token, 800))) return;
      const waited = Date.now() - t0;
      setWaitSec(Math.floor(waited / 1000));
      if (waited >= VOICE_WAIT_TIMEOUT_MS) {
        // eslint-disable-next-line no-await-in-loop
        await leaveLobbyOnce();
        killToken(token);
        if (tokenRef.current === token) tokenRef.current = null;
        enterAiRef.current?.('timeout');
        return;
      }
      let entries = [];
      try {
        // eslint-disable-next-line no-await-in-loop
        entries = await listLobby(sk);
      } catch { continue; }
      if (!token.alive) return;
      const me = { uid, joined_ts: joinedTs, slot_key: sk };
      const dec = decidePartnerRole(entries, me, blockedRef.current, Date.now(), makeRoomNonce());
      if (dec.role === 'guest' && dec.host) {
        try {
          // eslint-disable-next-line no-await-in-loop
          await updateLobby(uid, { status: 'joining', joining_uid: dec.host.uid, room_id: dec.roomId });
        } catch { continue; }
        if (!token.alive) return;
        // eslint-disable-next-line no-await-in-loop
        await runGuest(token, dec.host, dec.roomId, sk);
        return;
      }
      const joiner = findJoinerForHost(entries, uid, blockedRef.current, Date.now());
      if (joiner && joiner.room_id) {
        try {
          // eslint-disable-next-line no-await-in-loop
          await updateLobby(uid, { status: 'hosting', room_id: joiner.room_id });
        } catch { continue; }
        if (!token.alive) return;
        // eslint-disable-next-line no-await-in-loop
        await runHost(token, joiner, joiner.room_id);
        return;
      }
    }
  }, [level, slot, uid, showToast, applyCard, runGuest, runHost, leaveLobbyOnce]);

  const cancelSearch = useCallback(() => {
    const token = tokenRef.current;
    if (token) { killToken(token); cleanupPeerToken(token); tokenRef.current = null; }
    leaveLobbyOnce();
    setPhase('home');
    setNow(Date.now());
  }, [leaveLobbyOnce]);

  /* ─────────────── 카운트다운 티커 (call · ai) ─────────────── */
  useEffect(() => {
    if (phase !== 'call' && phase !== 'ai') return undefined;
    const id = setInterval(() => {
      const leftMs = deadlineRef.current - Date.now();
      const leftSec = Math.max(0, Math.ceil(leftMs / 1000));
      setRemaining(leftSec);
      const el = Math.max(0, Math.floor((Date.now() - callStartRef.current) / 1000));
      elapsedRef.current = el;
      setElapsed(el);
      // 오늘의 카드 3장 — 1분마다 자동으로 다음 카드 (사용자가 직접 넘기지 않았을 때만)
      const autoIdx = cardIndexAtElapsed(el);
      if (!manualCardRef.current && autoIdx > cardIdxRef.current) applyCard(autoIdx);
      if (leftMs <= 0) finishRef.current?.('timeup');
    }, 250);
    return () => clearInterval(id);
  }, [phase, applyCard]);

  /* ─────────────── AI 모드: 카드가 바뀌면 한국어로 읽어 준다 (무료 TTS) ─────────────── */
  useEffect(() => {
    if (phase !== 'ai') return undefined;
    const card = cards[cardIdx];
    if (!card || !isTtsSupported()) return undefined;
    const lines = Array.isArray(card.aiSay) ? card.aiSay : [card.aiSay];
    let cancelled = false;
    let i = 0;
    let timer = null;
    const speakNext = () => {
      if (cancelled || i >= lines.length) { if (!cancelled) setAiSpeaking(false); return; }
      const line = lines[i];
      i += 1;
      setAiSpeaking(true);
      speakKorean(line, {
        rate: 0.88,
        onEnd: () => {
          if (cancelled) return;
          timer = setTimeout(() => { if (!cancelled) speakNext(); }, 300);
        },
      });
    };
    cancelSpeech();
    const startTimer = setTimeout(speakNext, 500);
    return () => { cancelled = true; clearTimeout(startTimer); if (timer) clearTimeout(timer); cancelSpeech(); setAiSpeaking(false); };
  }, [phase, cardIdx, cards]);

  /* ─────────────── 정리(언마운트 · 탭 이동) ─────────────── */
  useEffect(() => {
    return () => {
      const sess = sessionRef.current;
      if (sess) {
        killToken(sess.token);
        cleanupPeerToken(sess.token);
        if (sess.mode === 'partner' && sess.mySig) {
          updateSignal(sess.mySig, { status: 'ended', ended_ts: Date.now(), ended_reason: 'page_left' }).catch(() => {});
        }
      }
      if (tokenRef.current) { killToken(tokenRef.current); cleanupPeerToken(tokenRef.current); }
      if (lobbyPresentRef.current) { lobbyPresentRef.current = false; leaveLobby(uid); }
      cancelSpeech();
      try { aiSpeechRef.current?.abort?.(); } catch { /* noop */ }
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ─────────────── 타임 라벨 갱신 ─────────────── */
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 20000);
    return () => clearInterval(id);
  }, []);

  /* ─────────────── 동작 핸들러 ─────────────── */
  const pickLevel = useCallback((lv) => {
    setLevel(lv);
    writeLS(VOICE_LS_LEVEL, lv);
  }, []);

  const finishTutorial = useCallback(() => {
    writeLS(VOICE_LS_TUTORIAL, '1');
    setShowTutorial(false);
  }, []);

  const goCard = useCallback((i) => {
    manualCardRef.current = true;
    applyCard(i);
    cancelSpeech();
  }, [applyCard]);

  const replayCard = useCallback(() => {
    const card = cards[cardIdxRef.current];
    if (!card) return;
    cancelSpeech();
    if (phase === 'ai' && !isTtsSupported()) { showToast(vpText(langRef.current, 'ttsUnsupported')); return; }
    speakKorean(card.line.ko, { rate: 0.88 });
  }, [cards, phase, showToast]);

  const toggleAiListen = useCallback(() => {
    if (aiListening) {
      try { aiSpeechRef.current?.stop?.(); } catch { /* noop */ }
      aiSpeechRef.current = null;
      setAiListening(false);
      return;
    }
    setAiHint('');
    setAiHeard('');
    const session = startSpeechSession({
      lang: 'ko',
      onText: (txt) => { setAiHeard(String(txt).slice(0, 80)); setAiHint(vpText(langRef.current, 'said')); },
      onError: (kind) => setAiHint(t(micHintKey(kind))),
      onEnd: () => { aiSpeechRef.current = null; setAiListening(false); },
    });
    if (!session.supported) { setAiListening(false); return; }
    aiSpeechRef.current = session;
    setAiListening(true);
    setAiHint(vpText(langRef.current, 'saying'));
  }, [aiListening, t]);

  const onExtend = useCallback(async () => {
    const sess = sessionRef.current;
    if (!sess) return;
    if (sess.mode === 'ai') {
      myExtendRef.current += 1;
      grantedRef.current = myExtendRef.current;
      deadlineRef.current += VOICE_EXTEND_SECONDS * 1000;
      showToast(vpText(langRef.current, 'extendSolo'));
      return;
    }
    if (extendUiRef.current === 'waiting') return;
    myExtendRef.current += 1;
    applyExtendUi('waiting');
    try {
      await updateSignal(sess.mySig, { extend_count: myExtendRef.current });
    } catch {
      myExtendRef.current -= 1;
      applyExtendUi('idle');
      showToast(vpText(langRef.current, 'offlineErr'));
      return;
    }
    if (shouldGrantExtend(myExtendRef.current, otherExtendRef.current, grantedRef.current)) {
      grantedRef.current += 1;
      deadlineRef.current += VOICE_EXTEND_SECONDS * 1000;
      applyExtendUi('idle');
      showToast(vpText(langRef.current, 'extendDone'));
    }
  }, [applyExtendUi, showToast]);

  const toggleMute = useCallback(() => {
    const sess = sessionRef.current;
    const stream = sess?.token?.stream;
    if (!stream) return;
    const next = !mutedRef.current;
    mutedRef.current = next;
    setMuted(next);
    try { stream.getAudioTracks().forEach((tr) => { tr.enabled = !next; }); } catch { /* noop */ }
  }, []);

  const openReport = useCallback(() => {
    setReportReason('rude');
    setReportOpen(true);
  }, []);

  const submitReport = useCallback(async () => {
    if (reportBusy) return;
    setReportBusy(true);
    const sess = sessionRef.current;
    const reported = sess?.partnerUid || result?.partnerUid || '';
    blockedRef.current = addBlocked(blockedRef.current, reported);
    writeLS(VOICE_LS_BLOCKED, JSON.stringify(blockedRef.current));
    let ok = true;
    try {
      await writeVoiceReport({ uid, roomId: sess?.roomId || result?.roomId || '', reportedUid: reported, reason: reportReason, level });
    } catch { ok = false; }
    setReportBusy(false);
    showToast(vpText(langRef.current, ok ? 'reported' : 'reportFail'));
    if (sess) finishRef.current?.('blocked');
    else setReportOpen(false);
  }, [reportBusy, result, reportReason, level, uid, showToast]);

  const onRate = useCallback(async (n) => {
    if (rating) return;
    setRating(n);
    showToast(vpText(langRef.current, 'rateThanks'));
    if (result?.mySig) {
      try { await updateSignal(result.mySig, { rating: n }); } catch { /* 별점 저장 실패해도 화면은 그대로 */ }
    }
  }, [rating, result, showToast]);

  const goHome = useCallback(() => {
    setRating(0);
    setResult(null);
    setPhase('home');
    setNow(Date.now());
    setSlot(defaultSlot());
  }, []);

  /* ─────────────── 화면 조각 ─────────────── */
  const levelLabel = vt(level === 'intermediate' ? 'lvIntermediate' : 'lvBeginner');

  const renderCardsPreview = () => (
    <section className="voice-card" data-testid="voice-cards-preview">
      <h3 className="voice-step-title">📝 {vt('stepCards')}</h3>
      <ol className="voice-preview-list">
        {cards.map((c, i) => (
          <li key={c.id} className="voice-preview-item" data-testid={`voice-preview-card-${i + 1}`}>
            <span className="voice-preview-emoji" aria-hidden="true">{c.emoji}</span>
            <div className="voice-preview-text">
              <div className="voice-preview-title">{c.title[isKo ? 'ko' : 'en']}</div>
              <div className="voice-preview-line">{c.line.ko}</div>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );

  const renderCareerCard = () => {
    const cc = careerCardFor(level, isKo ? 'ko' : 'en');
    return (
      <section className="voice-career" data-testid="voice-career-card">
        <div className="voice-career-badge">{cc.badge}</div>
        <h3 className="voice-career-title">{cc.title}</h3>
        <ul className="voice-career-points">
          {cc.points.map((p, i) => (
            <li key={p} data-testid={`voice-career-point-${i + 1}`}>✓ {p}</li>
          ))}
        </ul>
        <a
          className="voice-career-cta"
          data-testid="voice-career-link"
          href={cc.url}
          target="_blank"
          rel="noopener noreferrer"
        >
          {cc.cta}
        </a>
      </section>
    );
  };

  const activeCard = cards[Math.min(2, cardIdx)] || cards[0];
  const isAi = phase === 'ai';
  const buddyView = buddy || buddyFor('default');
  const totalBudget = VOICE_CALL_SECONDS + grantedRef.current * VOICE_EXTEND_SECONDS;
  const timerPct = Math.min(100, Math.max(0, (remaining / totalBudget) * 100));
  const showRate = !!result && result.mode === 'partner' && result.reason !== 'blocked' && result.reason !== 'partner_blocked';
  const careerShown = !!result && (result.mode === 'ai' || rating > 0 || !showRate);

  let endedTitleKey = 'timeUp';
  if (result) {
    if (result.mode === 'ai') endedTitleKey = 'aiEnd';
    else if (result.reason === 'blocked' || result.reason === 'partner_blocked') endedTitleKey = 'reported';
    else if (result.reason === 'partner_left') endedTitleKey = 'partnerLeft';
  }

  return (
    <main className="chat-scroll voice-scroll" data-testid="voice-pair-page">
      <div className="chat-column voice-column">
        <audio ref={audioRef} data-testid="voice-remote-audio" autoPlay playsInline className="voice-audio-el" />

        {/* ───────────── 홈: 레벨 · 타임 · 카드 3장 · 시작 버튼 ───────────── */}
        {phase === 'home' ? (
          <>
            <section className="voice-hero" data-testid="voice-home">
              <h2 className="voice-title">{vt('title')}</h2>
              <p className="voice-sub">{vt('sub')}</p>
              <div className="voice-chips">
                <span className="chip chip-emerald">{vt('chipCam')}</span>
                <span className="chip chip-indigo">{vt('chipPhone')}</span>
                <span className="chip chip-amber">{vt('chipRec')}</span>
              </div>
            </section>

            {showTutorial ? (
              <OnboardingCard
                title={vt('tutTitle')}
                steps={[
                  { title: vt('tut1Title'), desc: vt('tut1Desc'), tid: 'voice-tut-1' },
                  { title: vt('tut2Title'), desc: vt('tut2Desc'), tid: 'voice-tut-2' },
                  { title: vt('tut3Title'), desc: vt('tut3Desc'), tid: 'voice-tut-3' },
                ]}
                startLabel={vt('start')}
                skipLabel={vt('skip')}
                onFinish={finishTutorial}
              />
            ) : null}

            <section className="voice-card" data-testid="voice-level-card">
              <h3 className="voice-step-title">{vt('stepLevel')}</h3>
              <div className="voice-level-row">
                {VOICE_LEVELS.map((lv) => (
                  <button
                    key={lv}
                    type="button"
                    data-testid={`voice-level-${lv}`}
                    aria-pressed={level === lv}
                    className={`voice-level-btn ${level === lv ? 'is-on' : ''}`}
                    onClick={() => pickLevel(lv)}
                  >
                    {vt(lv === 'beginner' ? 'lvBeginner' : 'lvIntermediate')}
                  </button>
                ))}
              </div>
            </section>

            <section className="voice-card" data-testid="voice-time-card">
              <h3 className="voice-step-title">{vt('stepTime')}</h3>
              <div className="voice-slot-row">
                {VOICE_SLOTS.map((s) => {
                  const st = slotStatus(s, now);
                  const active = st === 'active';
                  const sub = active
                    ? vt('slotLiveHint')
                    : st === 'upcoming'
                      ? `${vt('slotIn', { d: formatDuration(slotStartTs(s, now) - now) })} · ${vt('slotPreHint')}`
                      : vt('slotPastHint');
                  return (
                    <button
                      key={s}
                      type="button"
                      data-testid={`voice-slot-${s}`}
                      aria-pressed={slot === s}
                      className={`voice-slot-btn ${slot === s ? 'is-on' : ''} ${active ? 'is-live' : ''}`}
                      onClick={() => setSlot(s)}
                    >
                      <span className="voice-slot-time">{s}</span>
                      <span className={`chip ${active ? 'chip-emerald' : st === 'upcoming' ? 'chip-amber' : 'chip-muted'}`}>
                        {active ? vt('slotActive') : st === 'upcoming' ? vt('slotUpcoming') : vt('slotPast')}
                      </span>
                      <span className="voice-slot-sub">{sub}</span>
                    </button>
                  );
                })}
              </div>
              <div className="voice-target-row">
                <span className="chip chip-indigo">{vt('targetChip')}</span>
                <span className="chip chip-muted">{vt('noRecordChip')}</span>
              </div>
            </section>

            {renderCardsPreview()}

            <div className="voice-cta">
              <button
                type="button"
                data-testid="voice-find-btn"
                className="btn btn-primary btn-big btn-block"
                onClick={startSearch}
                disabled={!level}
              >
                {vt('findBtn')}
              </button>
              {!level ? <p className="voice-need-level" data-testid="voice-need-level">👆 {vt('needLevel')}</p> : null}
              <button
                type="button"
                data-testid="voice-ai-btn"
                className="btn btn-big btn-block voice-btn-ai"
                onClick={() => enterAi('manual')}
              >
                {vt('aiBtn')}
              </button>
              <p className="voice-note">{vt('privacyNote')}</p>
            </div>

            <a
              className="voice-career-mini"
              data-testid="voice-career-mini"
              href={VOICE_CAREER_URL}
              target="_blank"
              rel="noopener noreferrer"
            >
              <span className="voice-career-mini-title">{vt('careerMiniTitle')}</span>
              <span className="voice-career-mini-sub">{vt('careerMiniSub')}</span>
            </a>
          </>
        ) : null}

        {/* ───────────── 짝꿍 찾는 중 ───────────── */}
        {phase === 'searching' ? (
          <>
            <section className="voice-card voice-search" data-testid="voice-searching">
              <div className="voice-pulse" aria-hidden="true">🎙️</div>
              <h2 className="voice-search-title">{vt('searching')}</h2>
              <p className="voice-search-sub">{vt('searchingSub', { slot, level: levelLabel })}</p>
              <div className="voice-search-timer" data-testid="voice-wait-sec">{vt('searchingSec', { n: waitSec })}</div>
              <div className="voice-search-actions">
                <button
                  type="button"
                  data-testid="voice-ai-switch-btn"
                  className="btn btn-big btn-block voice-btn-ai"
                  onClick={() => { cancelSearch(); enterAi('manual'); }}
                >
                  {vt('aiSwitch')}
                </button>
                <button type="button" data-testid="voice-cancel-btn" className="btn btn-big btn-block btn-ghost" onClick={cancelSearch}>
                  {vt('cancel')}
                </button>
              </div>
            </section>
            {renderCardsPreview()}
            <a className="voice-career-mini" data-testid="voice-career-mini-wait" href={VOICE_CAREER_URL} target="_blank" rel="noopener noreferrer">
              <span className="voice-career-mini-title">{vt('careerMiniTitle')}</span>
              <span className="voice-career-mini-sub">{vt('careerMiniSub')}</span>
            </a>
          </>
        ) : null}

        {/* ───────────── 연결 중 ───────────── */}
        {phase === 'connecting' ? (
          <section className="voice-card voice-search" data-testid="voice-connecting">
            <div className="voice-pulse" aria-hidden="true">🔗</div>
            <h2 className="voice-search-title">{vt('connecting')}</h2>
            <p className="voice-search-sub">{vt('connectingSub')}</p>
            <div className="voice-partner-mini">
              <span className="voice-call-avatar" aria-hidden="true">{buddyView.emoji}</span>
              <span>{vt('callSubPartner', { level: levelLabel, buddy: isKo ? buddyView.ko : buddyView.en })}</span>
            </div>
            <button type="button" data-testid="voice-connecting-cancel" className="btn btn-big btn-block btn-ghost" onClick={cancelSearch}>
              {vt('cancel')}
            </button>
          </section>
        ) : null}

        {/* ───────────── 3분 통화 / AI 연습 ───────────── */}
        {(phase === 'call' || phase === 'ai') ? (
          <section className="voice-call" data-testid={isAi ? 'voice-ai-screen' : 'voice-call-screen'}>
            <div className="voice-call-head">
              <div className="voice-call-avatar" aria-hidden="true">{isAi ? '🤖' : buddyView.emoji}</div>
              <div className="voice-call-meta">
                <div className="voice-call-name" data-testid="voice-call-name">
                  {isAi ? vt('callWithAi') : `${vt('callWithPartner')} · ${isKo ? buddyView.ko : buddyView.en}`}
                </div>
                <div className="voice-call-sub">
                  {isAi ? vt('callSubAi') : vt('callSubPartner', { level: levelLabel, buddy: isKo ? buddyView.ko : buddyView.en })}
                </div>
                <div className="voice-call-chips">
                  {isAi
                    ? <span className="chip chip-indigo">{vt('aiBanner')}</span>
                    : <span className={`chip ${muted ? 'chip-rose' : 'chip-emerald'}`} data-testid="voice-mic-chip">{muted ? vt('micOffChip') : vt('micOnChip')}</span>}
                  <span className="chip chip-muted">{vt('noRecordChip')}</span>
                </div>
              </div>
            </div>

            <div className="voice-timer" data-testid="voice-timer">
              <div className="voice-timer-label">{vt('timeLeft')}</div>
              <div className="voice-timer-clock" data-testid="voice-timer-clock">{formatClock(remaining)}</div>
              <div className="voice-timer-bar" aria-hidden="true">
                <div className="voice-timer-fill" style={{ width: `${timerPct}%` }} />
              </div>
            </div>

            <div className="voice-cards" data-testid="voice-card-box">
              <div className="voice-cards-head">
                <span className="voice-cards-label">{vt('cardLabel')}</span>
                <div className="voice-card-tabs">
                  {cards.map((c, i) => (
                    <button
                      key={c.id}
                      type="button"
                      data-testid={`voice-card-tab-${i + 1}`}
                      aria-label={vt('cardOf', { n: i + 1 })}
                      aria-pressed={i === cardIdx}
                      className={`voice-card-tab ${i === cardIdx ? 'is-on' : ''}`}
                      onClick={() => goCard(i)}
                    >
                      {i + 1}
                    </button>
                  ))}
                </div>
              </div>
              <div className="voice-card-face" data-testid="voice-card-face" data-step={activeCard.step}>
                <div className="voice-card-top">
                  <span className={`voice-card-emoji ${isAi && aiSpeaking ? 'is-speaking' : ''}`} aria-hidden="true">{activeCard.emoji}</span>
                  <span className="voice-card-title">{activeCard.title[isKo ? 'ko' : 'en']}</span>
                </div>
                <p className="voice-card-line" data-testid="voice-card-line">{activeCard.line.ko}</p>
                {!isKo ? <p className="voice-card-en">{activeCard.line.en}</p> : null}
                <p className="voice-card-example">💡 {activeCard.example[isKo ? 'ko' : 'en']}</p>
                <p className="voice-card-tip">👉 {activeCard.tip[isKo ? 'ko' : 'en']}</p>
              </div>
              <div className="voice-card-nav">
                <button
                  type="button"
                  className="btn btn-big voice-card-nav-btn"
                  data-testid="voice-card-prev"
                  onClick={() => goCard(cardIdx - 1)}
                  disabled={cardIdx === 0}
                >
                  {vt('prevCard')}
                </button>
                <button
                  type="button"
                  className="btn btn-big voice-card-nav-btn"
                  data-testid="voice-card-next"
                  onClick={() => goCard(cardIdx + 1)}
                  disabled={cardIdx === 2}
                >
                  {vt('nextCard')}
                </button>
              </div>
              <div className="voice-card-audio-row">
                <button type="button" className="mini-btn" data-testid="voice-card-listen" onClick={replayCard}>
                  {vt('listenBtn')}
                </button>
                {isAi ? (
                  <button
                    type="button"
                    className={`mini-btn ${aiListening ? 'mic-listening' : ''}`}
                    data-testid="voice-ai-say"
                    onClick={toggleAiListen}
                  >
                    {aiListening ? vt('saying') : vt('sayBtn')}
                  </button>
                ) : null}
                {isAi && aiHeard ? <span className="voice-ai-heard" data-testid="voice-ai-heard">✅ {aiHeard}</span> : null}
              </div>
              {isAi && aiHint ? <p className="form-error tiny" data-testid="voice-ai-hint">{aiHint}</p> : null}
              {isAi && !isTtsSupported() ? <p className="warn-note">{vt('ttsUnsupported')}</p> : null}
            </div>

            <div className="voice-actions">
              <button
                type="button"
                data-testid="voice-extend-btn"
                className={`btn btn-big btn-block voice-extend-btn ${extendUi === 'invited' ? 'is-invited' : ''}`}
                onClick={onExtend}
                disabled={!isAi && extendUi === 'waiting'}
              >
                {!isAi && extendUi === 'waiting' ? vt('extendWaiting') : vt('extendBtn')}
              </button>
              {!isAi ? (
                <div className="voice-actions-row">
                  <button type="button" data-testid="voice-report-btn" className="btn btn-big voice-report-btn" onClick={openReport}>
                    {vt('reportBtn')}
                  </button>
                  <button type="button" data-testid="voice-mute-btn" className="btn btn-big btn-ghost" onClick={toggleMute}>
                    {muted ? vt('muteOff') : vt('muteOn')}
                  </button>
                </div>
              ) : (
                <button type="button" data-testid="voice-ai-stop-btn" className="btn btn-big btn-block btn-ghost" onClick={() => finishRef.current?.('ai_stop')}>
                  {vt('stopBtn')}
                </button>
              )}
              <p className="voice-note">{isAi ? vt('aiSpeakHint') : vt('safetyNote')}</p>
              {micDenied ? (
                <div className="voice-mic-hint" data-testid="voice-mic-denied">
                  <div className="voice-mic-hint-title">{vt('micDeniedTitle')}</div>
                  <div className="voice-mic-hint-body">{vt('micDeniedBody')}</div>
                </div>
              ) : null}
            </div>
          </section>
        ) : null}

        {/* ───────────── 종료: 별점 1탭 → 맞춤 취업센터 카드 ───────────── */}
        {phase === 'ended' && result ? (
          <section className="voice-ended" data-testid="voice-ended">
            <div className="voice-ended-card">
              <div className="voice-ended-emoji" aria-hidden="true">🎉</div>
              <h2 className="voice-ended-title" data-testid="voice-ended-title">{vt(endedTitleKey)}</h2>
              <p className="voice-ended-note">{vt('endedNote')} · {formatClock(result.spokeSec)}</p>
              <div className="voice-ended-chips">
                <span className="chip chip-indigo">{vt('endedMode', { mode: vt(result.mode === 'ai' ? 'modeAi' : 'modePartner') })}</span>
                {result.buddy ? (
                  <span className="chip chip-muted" data-testid="voice-ended-buddy">
                    {vt('endedPartnerLabel', { buddy: isKo ? result.buddy.ko : result.buddy.en })}
                  </span>
                ) : null}
                <span className="chip chip-muted">{levelLabel}</span>
              </div>

              {showRate ? (
                <div className="voice-rate" data-testid="voice-rate">
                  <div className="voice-rate-title">⭐ {vt('rateTitle')}</div>
                  <div className="voice-rate-stars" role="group" aria-label={vt('rateTitle')}>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button
                        key={n}
                        type="button"
                        data-testid={`voice-rate-${n}`}
                        className={`voice-star ${rating >= n ? 'is-on' : ''}`}
                        aria-label={vt('rateBtn', { n })}
                        aria-pressed={rating === n}
                        disabled={rating > 0}
                        onClick={() => onRate(n)}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                  {rating > 0 ? <p className="voice-rate-thanks" data-testid="voice-rate-thanks">✅ {vt('rateThanks')}</p> : null}
                </div>
              ) : null}

              {careerShown ? renderCareerCard() : (
                <p className="voice-career-lock" data-testid="voice-career-lock">
                  👆 ⭐ 1탭 → {vt('careerMiniTitle')}
                </p>
              )}

              <div className="voice-ended-actions">
                <button type="button" data-testid="voice-again-btn" className="btn btn-primary btn-big btn-block" onClick={goHome}>
                  {vt('againBtn')}
                </button>
                <button type="button" data-testid="voice-home-btn" className="btn btn-big btn-block btn-ghost" onClick={goHome}>
                  {vt('homeBtn')}
                </button>
              </div>
            </div>
          </section>
        ) : null}

        {/* ───────────── 신고 · 차단 시트 ───────────── */}
        {reportOpen ? (
          <div className="sheet-backdrop" data-testid="voice-report-sheet" role="dialog" aria-modal="true" aria-label={vt('reportTitle')}>
            <div className="sheet-card">
              <div className="sheet-head">
                <h3 className="sheet-title">{vt('reportTitle')}</h3>
                <button type="button" className="sheet-close" data-testid="voice-report-close" aria-label={vt('reportClose')} onClick={() => setReportOpen(false)}>
                  ✕
                </button>
              </div>
              <div className="sheet-body">
                <p className="voice-report-sub">{vt('reportSub')}</p>
                <div className="voice-report-reasons" role="radiogroup" aria-label={vt('reportTitle')}>
                  {VOICE_REPORT_REASONS.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      role="radio"
                      aria-checked={reportReason === r.id}
                      data-testid={`voice-reason-${r.id}`}
                      className={`voice-reason ${reportReason === r.id ? 'is-on' : ''}`}
                      onClick={() => setReportReason(r.id)}
                    >
                      {reportReasonLabel(r.id, isKo ? 'ko' : 'en')}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="btn btn-big btn-block voice-report-confirm"
                  data-testid="voice-report-confirm"
                  disabled={reportBusy}
                  onClick={submitReport}
                >
                  {vt('reportConfirm')}
                </button>
                <button type="button" className="btn btn-big btn-block btn-ghost" data-testid="voice-report-cancel" onClick={() => setReportOpen(false)}>
                  {vt('reportClose')}
                </button>
              </div>
            </div>
          </div>
        ) : null}

        {toast ? <div className="toast" role="status" data-testid="voice-toast">{toast}</div> : null}
      </div>
    </main>
  );
}
