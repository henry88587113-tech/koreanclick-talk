/** 작은 UI 유틸 — 클립보드 복사 · 시각 표시 · 플랫폼 감지 */

export async function copyToClipboard(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fallback */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

/** KST 'HH:MM' — 말풍선 옆 시각 */
export function timeKst(value) {
  let ms = typeof value === 'number' ? value : Date.parse(String(value || ''));
  if (!Number.isFinite(ms) || ms <= 0) return '';
  const d = new Date(ms + 9 * 60 * 60 * 1000);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

/** KST 'YYYY-MM-DD' — 날짜 구분선 */
export function dayKst(value) {
  let ms = typeof value === 'number' ? value : Date.parse(String(value || ''));
  if (!Number.isFinite(ms) || ms <= 0) return '';
  const d = new Date(ms + 9 * 60 * 60 * 1000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

export function msOf(doc) {
  const n = Number(doc?.created_ts);
  if (Number.isFinite(n) && n > 0) return n;
  const p = Date.parse(String(doc?.created_at || ''));
  return Number.isFinite(p) ? p : 0;
}

export function detectPlatform(ua = (typeof navigator !== 'undefined' ? navigator.userAgent : ''), win = (typeof window !== 'undefined' ? window : null)) {
  const s = String(ua || '');
  const inApp = /KAKAOTALK|Instagram|FBAN|FBAV|Line\/|NAVER\(inapp|DaumApps|everytime/i.test(s);
  const ios = /iPhone|iPad|iPod/i.test(s) || (Boolean(win?.navigator?.standalone) && /Macintosh/i.test(s));
  const android = /Android/i.test(s);
  const standalone = Boolean(
    (win && win.matchMedia && win.matchMedia('(display-mode: standalone)').matches)
    || win?.navigator?.standalone === true
  );
  return { inApp, ios, android, standalone };
}

export function initials(name) {
  const s = String(name || '').trim();
  if (!s) return '?';
  // 한글 이름은 성을 뺀 이름 1글자, 그 외는 첫 글자
  if (/^[가-힣]/.test(s) && s.length >= 3) return s.slice(1, 2);
  return s.slice(0, 1).toUpperCase();
}
