import React, { useCallback, useEffect, useState } from 'react';
import {
  ROOM_GAMES, ROOM_MODES, DEFAULT_ROOM_MODE,
  roomGameOf, battleEscapeUrl, battleRoomsUrl, roomModeOf,
} from '../lib/battleRoom.js';
import { createBattleRoom } from '../lib/battleRoom.js';
import { sendGameRoomCard } from '../lib/groupService.js';

/**
 * 🎮 게임 방 열기 서랍 (v1.0.8 · 선생님 전용 · ₩0)
 *   단체방 하단 [＋] → 이 서랍 → 큰 [🎮 게임 방 열기] → 게임 1개 고르면
 *     ① 배틀링고에 매치룸 자동 생성  ② 중계화면 새 창  ③ 단체방에 「▶ 바로 입장」 카드 자동 전송
 *   · 방탈출은 배틀링고 방탈출 화면으로 딥링크(맵·25문항은 배틀링고 서버 로직이라 자동 생성 안 함)
 *   · 팝업이 막히면 결과 카드의 [📺 중계화면 열기] 버튼으로 열 수 있다.
 */
export default function GameRoomSheet({ open, onClose, user, roomId, roomLabel = '', showToast, onCardSent }) {
  const [step, setStep] = useState('menu');
  const [mode, setMode] = useState(DEFAULT_ROOM_MODE);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [cardSent, setCardSent] = useState(false);
  const [popupOpened, setPopupOpened] = useState(false);
  const [busy, setBusy] = useState(false);
  const [escapeSent, setEscapeSent] = useState(false);

  useEffect(() => {
    if (!open) return;
    setStep('menu');
    setResult(null);
    setError('');
    setCardSent(false);
    setPopupOpened(false);
    setEscapeSent(false);
    setBusy(false);
  }, [open]);

  const toast = useCallback((m) => { if (typeof showToast === 'function') showToast(m); }, [showToast]);

  const chooseGame = useCallback(async (game) => {
    if (busy) return;
    if (!game.auto) { setStep('escape'); return; }
    // 팝업 차단을 피하려고 클릭 직후(동기) 빈 창을 먼저 연다 — 방 코드가 나오면 그 주소로 이동
    let win = null;
    try { win = window.open('', '_blank'); } catch { win = null; }
    setBusy(true);
    setError('');
    setStep('busy');
    try {
      const res = await createBattleRoom({ gameId: game.id, mode, teacher: user || {}, now: Date.now() });
      if (!res.ok) {
        try { win?.close?.(); } catch { /* noop */ }
        setError(res.reason || 'failed');
        setStep('error');
        return;
      }
      const opened = !!(win && !win.closed);
      if (opened) {
        try { win.location.href = res.broadcastUrl; win.opener = null; } catch { /* noop */ }
      }
      setPopupOpened(opened);
      setResult(res);
      try {
        const sent = await sendGameRoomCard({
          roomId, teacher: user || {}, gameId: res.gameId, gameLabel: res.gameLabel,
          mode: res.modeLabel, code: res.code, joinUrl: res.joinUrl, broadcastUrl: res.broadcastUrl,
        });
        setCardSent(!!sent.ok);
        if (sent.ok && onCardSent) onCardSent();
      } catch {
        setCardSent(false);
      }
      setStep('done');
    } catch (e) {
      try { win?.close?.(); } catch { /* noop */ }
      setError(String((e && e.message) || e || 'failed'));
      setStep('error');
    } finally {
      setBusy(false);
    }
  }, [busy, mode, user, roomId, onCardSent]);

  const copyJoin = useCallback(async () => {
    if (!result?.joinUrl) return;
    try {
      await navigator.clipboard.writeText(result.joinUrl);
      toast('🔗 방 링크를 복사했어요.');
    } catch {
      toast(result.joinUrl);
    }
  }, [result, toast]);

  const sendEscapeCard = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      const sent = await sendGameRoomCard({
        roomId, teacher: user || {}, gameId: 'escape', gameLabel: '방탈출', mode: '',
        code: '', joinUrl: battleEscapeUrl(), broadcastUrl: '',
      });
      if (sent.ok) {
        setEscapeSent(true);
        if (onCardSent) onCardSent();
        toast('📢 단체방에 방탈출 안내 카드를 보냈어요.');
      } else {
        toast('카드를 보내지 못했어요.');
      }
    } catch {
      toast('카드를 보내지 못했어요.');
    } finally {
      setBusy(false);
    }
  }, [busy, roomId, user, onCardSent, toast]);

  if (!open) return null;

  const stepTitle = {
    menu: '더 보기',
    game: '🎮 어떤 게임으로 놀까요?',
    busy: '방을 여는 중…',
    done: '✅ 게임 방이 열렸어요!',
    escape: '🚪 방탈출',
    error: '방을 못 만들었어요',
  }[step] || '게임 방';

  return (
    <div className="sheet-backdrop" role="dialog" aria-modal="true" aria-label="게임 방 열기" data-testid="game-room-sheet" onClick={() => { if (!busy) onClose?.(); }}>
      <div className="sheet-card game-room-card" data-testid="game-room-card" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h2 className="sheet-title">{stepTitle}</h2>
          <button type="button" className="sheet-close" aria-label="닫기" data-testid="game-room-close" onClick={() => onClose?.()} disabled={busy}>✕</button>
        </div>
        <div className="sheet-body game-room-body">
          {step === 'menu' ? (
            <>
              <button type="button" className="game-big-btn" data-testid="game-open-btn" onClick={() => setStep('game')}>
                <span className="game-big-emoji" aria-hidden="true">🎮</span>
                <span className="game-big-main">게임 방 열기</span>
                <span className="game-big-sub">배틀링고 방을 만들고 단체방에 입장 카드를 보내요</span>
              </button>
              <p className="field-hint game-room-hint">보내는 방: {roomLabel || '지금 보고 있는 단체방'}</p>
            </>
          ) : null}

          {step === 'game' ? (
            <>
              <div className="game-pick-grid" role="group" aria-label="게임 고르기">
                {ROOM_GAMES.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    className="game-pick-btn"
                    data-testid={`game-pick-${g.id}`}
                    disabled={busy}
                    onClick={() => chooseGame(g)}
                  >
                    <span className="game-pick-emoji" aria-hidden="true">{g.emoji}</span>
                    <span className="game-pick-label">{g.label}</span>
                    <span className="game-pick-desc">{g.desc}</span>
                  </button>
                ))}
              </div>
              <div className="game-mode-row" data-testid="game-mode-row">
                <span className="game-mode-label">인원</span>
                {ROOM_MODES.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    className={`example-chip ${mode === m.id ? 'is-on' : ''}`}
                    data-testid={`game-mode-${m.id}`}
                    aria-pressed={mode === m.id}
                    onClick={() => setMode(m.id)}
                  >
                    {m.label}
                  </button>
                ))}
                <span className="game-mode-note">한 방에 {roomModeOf(mode).teamSize * 2}명까지</span>
              </div>
              <button type="button" className="link-btn small game-back-btn" data-testid="game-back-btn" onClick={() => setStep('menu')}>← 돌아가기</button>
            </>
          ) : null}

          {step === 'busy' ? (
            <div className="game-busy" data-testid="game-busy">
              <span className="game-busy-emoji" aria-hidden="true">⏳</span>
              <p>배틀링고에 방을 만들고 있어요…</p>
            </div>
          ) : null}

          {step === 'done' && result ? (
            <>
              <div className="game-result-code" data-testid="game-result-code">
                <span className="game-result-label">방 코드</span>
                <b className="game-result-code-text">{result.code}</b>
                <span className="game-result-meta">{result.gameLabel} · {result.modeLabel}</span>
              </div>
              <div className="game-result-lines">
                <p className="ok-note" data-testid="game-result-opened">
                  {popupOpened ? '✅ 중계화면을 새 창으로 열었어요' : '↗ 중계화면은 아래 [📺 중계화면 열기]를 눌러 주세요'}
                </p>
                <p className={cardSent ? 'ok-note' : 'warn-note'} data-testid="game-result-card">
                  {cardSent ? `✅ 단체방에 「▶ 바로 입장」 카드를 보냈어요` : '⚠️ 입장 카드를 보내지 못했어요 — 방 코드를 복사해 보내 주세요'}
                </p>
              </div>
              <div className="game-result-actions">
                <a className="btn btn-primary btn-big btn-block" data-testid="game-result-broadcast" href={result.broadcastUrl} target="_blank" rel="noopener noreferrer">
                  📺 중계화면 열기
                </a>
                <div className="game-result-sub-actions">
                  <a className="btn btn-ghost game-result-half" data-testid="game-result-join" href={result.joinUrl} target="_blank" rel="noopener noreferrer">▶ 방 링크</a>
                  <button type="button" className="btn btn-ghost game-result-half" data-testid="game-result-copy" onClick={copyJoin}>🔗 링크 복사</button>
                </div>
              </div>
              <p className="field-hint game-room-hint">학생이 처음 들어갈 때만 배틀링고 무료 로그인(이메일·Google)이 한 번 필요해요. 중계화면은 로그인 없이 볼 수 있어요.</p>
              <div className="game-result-foot">
                <button type="button" className="btn btn-ghost" data-testid="game-again-btn" onClick={() => { setResult(null); setStep('game'); }}>🔄 다른 게임</button>
                <button type="button" className="btn btn-primary" data-testid="game-done-btn" onClick={() => onClose?.()}>닫기</button>
              </div>
            </>
          ) : null}

          {step === 'escape' ? (
            <>
              <p className="game-escape-lead">🚪 방탈출은 배틀링고 방탈출 화면에서 <b>[방 만들기]</b>를 한 번 눌러 주세요.<br />(맵·25문항을 배틀링고가 만들어요)</p>
              <a className="btn btn-primary btn-big btn-block" data-testid="escape-open-btn" href={battleEscapeUrl()} target="_blank" rel="noopener noreferrer">
                🚪 방탈출 화면 열기
              </a>
              <button type="button" className="btn btn-ghost btn-big btn-block" data-testid="escape-send-card-btn" onClick={sendEscapeCard} disabled={busy}>
                {escapeSent ? '✅ 단체방에 안내 카드를 보냈어요' : '📢 단체방에 방탈출 안내 카드 보내기'}
              </button>
              <p className="field-hint game-room-hint">단체방 학생들은 카드의 버튼을 눌러 방탈출 화면으로 바로 갈 수 있어요.</p>
              <button type="button" className="link-btn small game-back-btn" data-testid="escape-back-btn" onClick={() => setStep('game')}>← 다른 게임 고르기</button>
            </>
          ) : null}

          {step === 'error' ? (
            <>
              <p className="warn-note" data-testid="game-error-note">⚠️ 방을 만들지 못했어요 ({error || 'unknown'}).</p>
              <p className="game-escape-lead">배틀링고에서 직접 방을 만들어 주세요 — 로그인 후 [매치룸 만들기]를 누르면 돼요.</p>
              <a className="btn btn-primary btn-big btn-block" data-testid="game-fallback-open" href={battleRoomsUrl()} target="_blank" rel="noopener noreferrer">
                🌐 배틀링고 방 만들기 열기
              </a>
              <div className="game-result-foot">
                <button type="button" className="btn btn-ghost" data-testid="game-retry-btn" onClick={() => setStep('game')}>🔄 다시 시도</button>
                <button type="button" className="btn btn-primary" onClick={() => onClose?.()}>닫기</button>
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
