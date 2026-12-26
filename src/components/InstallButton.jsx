import React, { useEffect, useState } from 'react';
import { detectPlatform } from '../lib/ui.js';

/* beforeinstallprompt 는 앱이 뜨기 전에 올 수 있어서 모듈 로드 시점부터 붙잡아 둔다. */
let deferredPrompt = null;
let installedFlag = false;
const subs = new Set();
function notify() { subs.forEach((fn) => { try { fn(); } catch { /* noop */ } }); }

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    installedFlag = true;
    notify();
  });
}

export function useInstallPrompt() {
  const [, bump] = useState(0);
  useEffect(() => {
    const fn = () => bump((n) => n + 1);
    subs.add(fn);
    return () => subs.delete(fn);
  }, []);
  return {
    canPrompt: !!deferredPrompt,
    installed: installedFlag,
    async promptInstall() {
      if (!deferredPrompt) return 'no-prompt';
      const ev = deferredPrompt;
      deferredPrompt = null;
      try {
        ev.prompt();
        const choice = await ev.userChoice;
        notify();
        return choice?.outcome || 'dismissed';
      } catch {
        return 'error';
      }
    },
  };
}

export function guideKeyFor(platform) {
  if (platform.inApp) return 'app.installBodyKakao';
  if (platform.ios) return 'app.installBodyIos';
  if (platform.android) return 'app.installBodyChrome';
  return 'app.installBodyDesktop';
}

export default function InstallButton({ t }) {
  const { canPrompt, promptInstall } = useInstallPrompt();
  const [showGuide, setShowGuide] = useState(false);
  const [justInstalled, setJustInstalled] = useState(false);
  const platform = detectPlatform();

  const onClick = async () => {
    if (canPrompt) {
      const outcome = await promptInstall();
      if (outcome === 'accepted') {
        setJustInstalled(true);
        setTimeout(() => setJustInstalled(false), 5000);
      }
      return; // 사용자가 취소했으면 안내를 띄우지 않는다(같은 창 두 번 방해 금지)
    }
    setShowGuide(true);
  };

  return (
    <>
      <button type="button" className="pill-btn install-btn" data-testid="install-btn" onClick={onClick} title={t('app.installTitle')}>
        <span aria-hidden="true">📲</span>
        <span className="install-label">{t('app.install')}</span>
      </button>
      {justInstalled ? (
        <div className="toast" role="status" data-testid="install-done-toast">{t('app.installInstalled')}</div>
      ) : null}
      {showGuide ? (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={t('app.installTitle')} data-testid="install-guide" onClick={() => setShowGuide(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h2 className="modal-title">{t('app.installTitle')}</h2>
            <p className="modal-body">{t(guideKeyFor(platform))}</p>
            {platform.standalone ? <p className="modal-note">✅ {t('app.installInstalled')}</p> : null}
            <div className="modal-actions">
              <button type="button" className="btn btn-primary" data-testid="install-guide-close" onClick={() => setShowGuide(false)}>
                {t('app.close')}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
