import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { auth, mapFirebaseUser } from './lib/firebase.js';
import { detectInitialLang, saveLang, makeT } from './lib/i18n.js';
import LoginScreen from './components/LoginScreen.jsx';
import StudentApp from './components/StudentApp.jsx';
import TeacherApp from './components/TeacherApp.jsx';

export default function App() {
  const [ready, setReady] = useState(false);
  const [user, setUser] = useState(null);
  const [lang, setLang] = useState(() => detectInitialLang(
    typeof localStorage !== 'undefined' ? localStorage : null,
    typeof navigator !== 'undefined' ? navigator.language : 'en'
  ));

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (fbUser) => {
      setUser(mapFirebaseUser(fbUser));
      setReady(true);
    });
    return unsub;
  }, []);

  useEffect(() => {
    try {
      document.documentElement.lang = lang;
      document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    } catch { /* noop */ }
  }, [lang]);

  const changeLang = useCallback((code) => {
    const saved = saveLang(code, typeof localStorage !== 'undefined' ? localStorage : null);
    setLang(saved);
  }, []);

  const logout = useCallback(() => {
    signOut(auth).catch(() => {});
  }, []);

  // 선생님 화면은 한국어 고정(말문클릭 관리자 화면과 동일) · 학생 화면은 선택 언어
  const uiLang = user?.isAdmin ? 'ko' : lang;
  const t = useMemo(() => makeT(uiLang), [uiLang]);

  if (!ready) {
    const splashT = makeT(lang);
    return (
      <div className="login-screen" data-testid="app-splash">
        <main className="login-main" style={{ justifyContent: 'center', alignItems: 'center', textAlign: 'center' }}>
          <img src="./icons/icon-192.png" alt="" className="login-logo" width="96" height="96" />
          <p className="login-welcome" style={{ marginBottom: 0 }}>{splashT('app.name')}</p>
          <p className="login-sub">{splashT('msg.loading')}</p>
        </main>
      </div>
    );
  }

  if (!user) {
    return <LoginScreen t={makeT(lang)} lang={lang} onLangChange={changeLang} />;
  }

  if (user.isAdmin) {
    return <TeacherApp user={user} t={t} lang={uiLang} onLogout={logout} />;
  }

  return <StudentApp user={user} t={t} lang={lang} onLangChange={changeLang} onLogout={logout} />;
}
