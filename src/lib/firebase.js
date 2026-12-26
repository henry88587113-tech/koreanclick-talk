/**
 * Firebase 초기화 — 말문클릭(malmoonclick.com)과 같은 프로젝트(korean-click-flow) · 같은 컬렉션.
 *
 * - Firestore: asia-northeast3 (서울) · 컬렉션 student_messages · student_message_replies
 * - Auth: Google + 이메일/비밀번호 (말문클릭 계정 그대로 로그인)
 * - 요금제: Spark (무료) · 유료 API 호출 0원
 * apiKey 는 공개 식별자로, 웹 페이지에 포함되는 것이 정상이다.
 */
import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  setPersistence,
  browserLocalPersistence,
  browserSessionPersistence,
  inMemoryPersistence,
} from 'firebase/auth';
import { getFirestore } from 'firebase/firestore/lite';

export const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || 'AIzaSyClwPnSFcLPbn3-urvwyhShoa_hBb-QlRQ',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'korean-click-flow.firebaseapp.com',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'korean-click-flow',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'korean-click-flow.firebasestorage.app',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '471044503667',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '1:471044503667:web:2dca350a1456265b2dd206',
};

export const firebaseApp = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
export const auth = getAuth(firebaseApp);
export const db = getFirestore(firebaseApp);

/** 관리자 이메일 — 말문클릭 firestore.rules · korean-click-flow firebase.js 와 같은 목록 */
export const ADMIN_EMAILS = ['henry88587113@gmail.com', 'admin@malmunclick.com'];

export function isAdminEmail(email) {
  return ADMIN_EMAILS.includes(String(email || '').toLowerCase());
}

/* IndexedDB 가 열리지 않는 기기(Safari 저장소 차단 등)에서는 로그인 지속성을
   sessionStorage(또는 메모리)로 내려 — 800ms 거부 폭주와 로그인 깨짐을 막는다. */
function probeIndexedDb(timeoutMs = 2000) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (ok) => { if (!done) { done = true; resolve(ok); } };
    try {
      if (typeof indexedDB === 'undefined' || !indexedDB) { finish(false); return; }
      const req = indexedDB.open('kct_idb_probe', 1);
      req.onupgradeneeded = () => { try { req.result.createObjectStore('t'); } catch { /* noop */ } };
      req.onerror = () => finish(false);
      req.onblocked = () => finish(false);
      req.onsuccess = () => {
        try {
          const pdb = req.result;
          const tx = pdb.transaction('t', 'readwrite');
          tx.objectStore('t').put('ok', 'k');
          tx.oncomplete = () => { try { pdb.close(); } catch { /* noop */ } finish(true); };
          tx.onerror = () => { try { pdb.close(); } catch { /* noop */ } finish(false); };
        } catch { finish(false); }
      };
      setTimeout(() => finish(false), timeoutMs);
    } catch { finish(false); }
  });
}

async function applySafeAuthPersistence() {
  try {
    if (await probeIndexedDb()) {
      await setPersistence(auth, browserLocalPersistence).catch(() => {});
      return;
    }
    let target = inMemoryPersistence;
    try {
      sessionStorage.setItem('__kct_s__', '1');
      sessionStorage.removeItem('__kct_s__');
      target = browserSessionPersistence;
    } catch { /* noop */ }
    await setPersistence(auth, target).catch(() => {});
  } catch { /* noop */ }
}
applySafeAuthPersistence();

/** Firebase 사용자 → 앱 공용 user 객체 */
export function mapFirebaseUser(u) {
  if (!u) return null;
  const email = String(u.email || '');
  const name = u.displayName || email.split('@')[0] || 'Student';
  return {
    uid: u.uid,
    email,
    full_name: name,
    display_name: name,
    photoURL: u.photoURL || '',
    isAdmin: isAdminEmail(email),
  };
}
