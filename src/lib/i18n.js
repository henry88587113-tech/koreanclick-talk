/**
 * 코리언클릭 톡 i18n — 말문클릭 p21 메신저 문구(10개 언어) + 독립 앱 문구(11개 언어).
 *   · 키 규칙: p21 의 `p21.msg.*` → `msg.*`, 앱 문구 → `app.*`
 *   · 선택한 언어에 없는 키는 English → Korean 순서로 조용히 보완(빈 문자열 없음)
 */
import { P21_TRANSLATIONS } from './p21Translations.js';
import { APP_TRANSLATIONS, ZH_MSG } from './uiTranslations.js';
import { GROUP_TRANSLATIONS } from './groupTranslations.js';
import { MESSENGER_LANGUAGES, normalizeLangCode } from './messengerCore.js';

export const UI_LOCALE_CODES = ['ko', 'en', 'vi', 'id', 'hi', 'my', 'ja', 'zh', 'es', 'th', 'ar'];
export const LANG_STORAGE_KEY = 'kct_lang_v1';
export const MANUAL_LANG_KEY = 'kct_lang_manual_v1';

const RTL_LANGS = new Set(['ar']);

function flatten(prefix, obj, out) {
  for (const [k, v] of Object.entries(obj || {})) {
    if (v && typeof v === 'object') flatten(`${prefix}.${k}`, v, out);
    else if (typeof v === 'string') out[`${prefix}.${k}`] = v;
  }
  return out;
}

const DICTS = (() => {
  const out = {};
  for (const code of UI_LOCALE_CODES) {
    const dict = {};
    const msg = code === 'zh' ? ZH_MSG : (P21_TRANSLATIONS[code]?.msg || {});
    flatten('msg', msg, dict);
    flatten('app', { ...(APP_TRANSLATIONS[code] || APP_TRANSLATIONS.en || {}), ...(GROUP_TRANSLATIONS[code] || GROUP_TRANSLATIONS.en || {}) }, dict);
    out[code] = dict;
  }
  return out;
})();

export function isUiLocale(code) {
  return UI_LOCALE_CODES.includes(String(code || ''));
}

/** 브라우저/저장값에서 UI 언어 결정 — 저장값 → 브라우저 언어 → English */
export function detectInitialLang(storage, navLang) {
  try {
    const saved = storage?.getItem?.(LANG_STORAGE_KEY);
    if (isUiLocale(saved)) return saved;
  } catch { /* noop */ }
  const norm = normalizeLangCode(navLang || '');
  if (isUiLocale(norm)) return norm;
  return 'en';
}

export function saveLang(lang, storage) {
  const code = isUiLocale(lang) ? lang : 'en';
  try {
    storage?.setItem?.(LANG_STORAGE_KEY, code);
    storage?.setItem?.(MANUAL_LANG_KEY, '1');
  } catch { /* noop */ }
  return code;
}

/** 키 → 문구. params 의 {n} 등을 치환. 없으면 en → ko → 키 그대로. */
export function translate(lang, key, params) {
  const code = isUiLocale(lang) ? lang : 'en';
  const k = String(key || '').replace(/^p21\./, '');
  let s = DICTS[code]?.[k];
  if (s == null) s = DICTS.en?.[k];
  if (s == null) s = DICTS.ko?.[k];
  if (s == null) return k;
  if (!params) return s;
  return s.replace(/\{(\w+)\}/g, (_, name) => (params[name] != null ? String(params[name]) : `{${name}}`));
}

export function makeT(lang) {
  const code = isUiLocale(lang) ? lang : 'en';
  const t = (key, params) => translate(code, key, params);
  t.lang = code;
  t.rtl = RTL_LANGS.has(code);
  return t;
}

export function languageMeta(code) {
  const c = normalizeLangCode(code) || 'en';
  return MESSENGER_LANGUAGES.find((l) => l.code === c) || MESSENGER_LANGUAGES.find((l) => l.code === 'en');
}

export function languageOptions() {
  return MESSENGER_LANGUAGES.map((l) => ({ code: l.code, label: l.label, englishName: l.englishName, locale: l.locale }));
}

export { DICTS };
