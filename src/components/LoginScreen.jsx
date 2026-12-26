import React, { useRef, useState } from 'react';
import {
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
} from 'firebase/auth';
import { auth } from '../lib/firebase.js';
import { languageOptions } from '../lib/i18n.js';
import InstallButton from './InstallButton.jsx';

/**
 * 🔐 첫 화면 — 아주 큰 Google 로그인 버튼 하나 (+ 언어 선택 · 이메일 로그인 접기)
 *    로그인 전에는 Firestore 를 전혀 읽지 않는다(메시지 데이터 조회 0).
 */
export default function LoginScreen({ t, lang, onLangChange }) {
  const [showEmail, setShowEmail] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const popupBusy = useRef(false);

  const googleSignIn = async () => {
    if (popupBusy.current) return;
    popupBusy.current = true;
    setBusy('google');
    setError('');
    setNote('');
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      await signInWithPopup(auth, provider);
    } catch (e) {
      const code = String(e?.code || '');
      if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
        try { await signInWithRedirect(auth, new GoogleAuthProvider()); return; } catch { /* 아래 공통 안내 */ }
      }
      if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        setError(t('app.loginGoogleFailed'));
      }
    } finally {
      popupBusy.current = false;
      setBusy('');
    }
  };

  const emailSignIn = async (e) => {
    e.preventDefault();
    const id = email.trim();
    if (!id || !password) return;
    setBusy('email');
    setError('');
    setNote('');
    try {
      await signInWithEmailAndPassword(auth, id, password);
    } catch (err) {
      setError(t('app.loginFailed'));
    } finally {
      setBusy('');
    }
  };

  const resetPassword = async () => {
    const id = email.trim();
    if (!id) { setError(t('app.resetNeedEmail')); return; }
    setError('');
    try {
      await sendPasswordResetEmail(auth, id);
      setNote(t('app.resetSent'));
    } catch {
      setError(t('app.loginFailed'));
    }
  };

  return (
    <div className="login-screen" data-testid="login-screen" dir={t.rtl ? 'rtl' : 'ltr'}>
      <header className="login-top">
        <div className="brand">
          <img src="./icons/icon-192.png" alt="" className="brand-icon" width="40" height="40" />
          <span className="brand-name">{t('app.name')}</span>
        </div>
        <div className="login-top-actions">
          <InstallButton t={t} />
        </div>
      </header>

      <main className="login-main">
        <section className="login-hero">
          <img src="./icons/icon-192.png" alt="" className="login-logo" width="104" height="104" />
          <h1 className="login-welcome">{t('app.loginWelcome')}</h1>
          <p className="login-sub">{t('app.loginSub')}</p>
        </section>

        <section className="login-card">
          <label htmlFor="login-lang" className="field-label">{t('app.langChoose')}</label>
          <select
            id="login-lang"
            data-testid="lang-select"
            className="lang-select lang-select-big"
            value={lang}
            onChange={(e) => onLangChange(e.target.value)}
          >
            {languageOptions().map((l) => (
              <option key={l.code} value={l.code}>{l.label}</option>
            ))}
          </select>

          <button
            type="button"
            className="google-btn"
            data-testid="google-login-btn"
            onClick={googleSignIn}
            disabled={busy === 'google'}
          >
            <svg className="google-g" viewBox="0 0 48 48" width="24" height="24" aria-hidden="true">
              <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.3 6.1 29.4 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
              <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.3 6.1 29.4 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
              <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.6 39.6 16.3 44 24 44z" />
              <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.3-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
            </svg>
            <span>{busy === 'google' ? t('app.loggingIn') : t('app.loginGoogle')}</span>
          </button>

          <div className="divider"><span>{t('app.loginOr')}</span></div>

          <button
            type="button"
            className="link-btn"
            data-testid="email-toggle"
            aria-expanded={showEmail}
            onClick={() => { setShowEmail((v) => !v); setError(''); setNote(''); }}
          >
            ✉️ {t('app.loginEmailToggle')} {showEmail ? '▲' : '▼'}
          </button>

          {showEmail ? (
            <form className="email-form" onSubmit={emailSignIn} data-testid="email-form">
              <label className="field-label" htmlFor="login-email">{t('app.email')}</label>
              <input
                id="login-email"
                data-testid="login-email"
                className="text-input"
                type="email"
                autoComplete="email"
                inputMode="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                required
              />
              <label className="field-label" htmlFor="login-password">{t('app.password')}</label>
              <input
                id="login-password"
                data-testid="login-password"
                className="text-input"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                required
              />
              <button type="submit" className="btn btn-primary btn-big btn-block" data-testid="email-login-btn" disabled={busy === 'email'}>
                {busy === 'email' ? t('app.loggingIn') : t('app.loginBtn')}
              </button>
              <button type="button" className="link-btn small" data-testid="forgot-password-btn" onClick={resetPassword}>
                {t('app.forgotPassword')}
              </button>
            </form>
          ) : null}

          {error ? <p className="form-error" role="alert" data-testid="login-error">{error}</p> : null}
          {note ? <p className="form-note" role="status" data-testid="login-note">{note}</p> : null}
        </section>
      </main>
    </div>
  );
}
