/**
 * 📊 「학습 현황」 데이터 로더 (v1.0.8 · 읽기 전용 · ₩0 · 새 서버 0)
 *
 *   · student_history 는 playon-academy Firestore 프로젝트에 있고 공개 읽기(read: true)다.
 *     → Firestore SDK(db 는 korean-click-flow 프로젝트) 대신 REST GET(페이지네이션)으로 읽는다.
 *   · recruit_applications_2027 은 TeacherApp 번들(bundle.sources.applications · korean-click-flow)에서 받는다.
 *   · 어떤 쓰기도 하지 않는다 · 보안 규칙 변경 0 · 유료 API 0원.
 */
import {
  HISTORY_PROJECT, HISTORY_API_KEY, HISTORY_COLLECTION,
} from './learningCore.js';

const MAX_PAGES = 20;

function fromFs(v) {
  if (!v || typeof v !== 'object') return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('booleanValue' in v) return !!v.booleanValue;
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromFs);
  if ('mapValue' in v) {
    const out = {};
    for (const [k, x] of Object.entries(v.mapValue.fields || {})) out[k] = fromFs(x);
    return out;
  }
  return null;
}

function docToObj(doc) {
  if (!doc) return null;
  const out = {};
  for (const [k, x] of Object.entries((doc && doc.fields) || {})) out[k] = fromFs(x);
  out.__id = String((doc && doc.name) || '').split('/').pop() || '';
  return out;
}

/** student_history 전체 — 읽기 전용 REST 목록 (nextPageToken 페이지네이션) */
export async function fetchStudentHistoryDocs({ fetchImpl = fetch, maxPages = MAX_PAGES } = {}) {
  const out = [];
  let token = '';
  for (let page = 0; page < maxPages; page += 1) {
    const qs = new URLSearchParams({ pageSize: '300', key: HISTORY_API_KEY });
    if (token) qs.set('pageToken', token);
    const url = `https://firestore.googleapis.com/v1/projects/${HISTORY_PROJECT}/databases/(default)/documents/${HISTORY_COLLECTION}?${qs.toString()}`;
    // eslint-disable-next-line no-await-in-loop
    const res = await fetchImpl(url);
    if (!res.ok) throw new Error(`student_history ${res.status}`);
    // eslint-disable-next-line no-await-in-loop
    const j = await res.json().catch(() => ({}));
    for (const d of j.documents || []) out.push(docToObj(d));
    token = j.nextPageToken || '';
    if (!token) break;
  }
  return out;
}

/** 학습 현황 1회 조회 — student_history + 접수판(이미 로드된 것) */
export async function loadLearningData({ applications = [], fetchImpl = fetch } = {}) {
  const historyDocs = await fetchStudentHistoryDocs({ fetchImpl });
  return { historyDocs, applications: applications || [], fetchedAt: Date.now() };
}

export const __learningServiceInternals = { fromFs, docToObj };
