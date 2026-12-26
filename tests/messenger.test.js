import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  MESSENGER_LANGUAGES,
  TEMPLATES,
  DEFAULT_REPORT_COMMENT,
  parseTeacherInstruction,
  detectDue,
  normalizeMessageBody,
  resolveStudentLang,
  buildRoster,
  buildLearningReport,
  getReportMetrics,
  reportImprovement,
  reportSummaryKo,
  lookupTemplateTranslation,
  normalizeLangCode,
  gameNameFor,
  addDaysYmd,
} from '../src/lib/messengerCore.js';
import { translate, makeT, detectInitialLang, saveLang, DICTS, UI_LOCALE_CODES, LANG_STORAGE_KEY } from '../src/lib/i18n.js';
import { gameNameForLang, GAME_NAME_MAP } from '../src/lib/gameNames.js';
import { TEMPLATE_TRANSLATIONS } from '../src/lib/templateTranslations.js';

const ROOT = path.resolve(__dirname, '..');
const TODAY = '2026-12-27';
const ROSTER = [
  { uid: 'u1', name: 'Amina Yusuf', classId: 'beginner', classLabel: '초급반', language: 'en', active: true },
  { uid: 'u2', name: 'Nguyen Van An', classId: 'beginner', classLabel: '초급반', language: 'vi', active: true },
  { uid: 'u3', name: 'QA1217', classId: '', classLabel: '미배정', language: 'en', active: true },
  { uid: 'u4', name: '무미낫', classId: 'advanced', classLabel: '고급반', language: 'my', active: true },
];

describe('자연어 지시 파서 (parseTeacherInstruction)', () => {
  it('반별 + 내일까지 + 전달체 → 대상/기한/공손한 문장', () => {
    const p = parseTeacherInstruction('초급반한테 내일까지 숙제 내라고 전해줘', ROSTER, { today: TODAY });
    expect(p.ok).toBe(true);
    expect(p.targetType).toBe('class');
    expect(p.classId).toBe('beginner');
    expect(p.mode).toBe('text');
    expect(p.dueDate).toBe(addDaysYmd(TODAY, 1));
    expect(p.dueLabel).toBe('내일까지');
    expect(p.message).toContain('숙제');
    expect(p.message.endsWith('세요')).toBe(true);
  });

  it('전체 + 학습이력 → report 모드 + 기본 리포트 코멘트', () => {
    const p = parseTeacherInstruction('전체한테 학습이력 보내줘', ROSTER, { today: TODAY });
    expect(p.mode).toBe('report');
    expect(p.targetType).toBe('all');
    expect(p.message).toBe(DEFAULT_REPORT_COMMENT);
  });

  it('학생 이름 지목 → 그 학생 uid만', () => {
    const p = parseTeacherInstruction('Amina한테 오늘 잘했다고 전해줘', ROSTER, { today: TODAY });
    expect(p.targetType).toBe('students');
    expect(p.studentUids).toEqual(['u1']);
    expect(p.message).toBe('오늘 잘했습니다');
  });

  it('긴급/중요 → 📌 고정', () => {
    const p = parseTeacherInstruction('긴급: 전체한테 공지 전해줘', ROSTER, { today: TODAY });
    expect(p.pinned).toBe(true);
    expect(p.targetType).toBe('all');
  });

  it('안 읽은 학생 대상', () => {
    const p = parseTeacherInstruction('안 읽은 학생한테 다시 알려줘', ROSTER, { today: TODAY });
    expect(p.targetType).toBe('unread');
  });

  it('빈 입력은 ok:false', () => {
    const p = parseTeacherInstruction('   ', ROSTER, { today: TODAY });
    expect(p.ok).toBe(false);
    expect(p.targetType).toBe('none');
  });
});

describe('기한 감지 (detectDue)', () => {
  it('내일/모레/요일/날짜', () => {
    expect(detectDue('내일까지 숙제', TODAY)).toEqual({ date: '2026-12-28', label: '내일까지' });
    expect(detectDue('모레까지', TODAY).date).toBe('2026-12-29');
    expect(detectDue('12월 30일까지', TODAY).date).toBe('2026-12-30');
    expect(detectDue('2027-01-02 까지', TODAY).date).toBe('2027-01-02');
    expect(detectDue('금요일까지', TODAY).date).toBe('2027-01-01');
    expect(detectDue('아무 말', TODAY)).toEqual({ date: '', label: '' });
  });
});

describe('문장 다듬기 · 언어 해석', () => {
  it('전달체 → 공손한 문장', () => {
    expect(normalizeMessageBody('숙제 내라고')).toBe('숙제 내세요');
    expect(normalizeMessageBody('10분 늦게 시작한다고')).toBe('10분 늦게 시작합니다');
    expect(normalizeMessageBody('오늘 잘했다고')).toBe('오늘 잘했습니다');
  });
  it('학생 언어 결정 — 신청서 언어 > 모국어 > 국적 > 기본 English', () => {
    expect(resolveStudentLang({ language: 'vi' })).toBe('vi');
    expect(resolveStudentLang({ native_language: 'my' })).toBe('my');
    expect(resolveStudentLang({ country_code: 'NG' })).toBe('en');
    expect(resolveStudentLang({ country: '미얀마' })).toBe('my');
    expect(resolveStudentLang({ ui_language: 'ko' })).toBe('en');
    expect(normalizeLangCode('en-US')).toBe('en');
    expect(normalizeLangCode('Tiếng Việt')).toBe('vi');
  });
});

describe('학생 명부 (buildRoster)', () => {
  it('신청서·프로필·진도 병합 + 관리자 제외', () => {
    const roster = buildRoster({
      applications: [
        { owner_user_id: 'a1', name: 'Amina', language: 'en', class_id: 'beginner', status: 'received' },
        { owner_user_id: 'admin1', name: 'Admin', status: 'received' },
      ],
      profiles: [{ user_id: 'a1', nickname: 'Ami', country_code: 'NG', ui_language: 'en' }],
      classroom: [{ owner_user_id: 'a1', class_id: 'intermediate', last_active_at: '2026-12-26T00:00:00Z' }],
      adminUids: ['admin1'],
    });
    expect(roster).toHaveLength(1);
    expect(roster[0].uid).toBe('a1');
    expect(roster[0].classId).toBe('intermediate');
    expect(roster[0].language).toBe('en');
  });
});

describe('학습 리포트 (실제 기록만)', () => {
  const now = Date.parse('2026-12-27T03:00:00Z');
  const sources = {
    learningSessions: [
      // word_match: total 10 인데 50쌍 맞힘 → 문항 수는 50, 정답률 100% 이하
      { _id: 's1', owner_user_id: 'u1', session_id: 's1', game_type: 'word_match', total_questions: 10, answered_count: 50, correct_count: 50, ended_at: '2026-12-26T02:00:00Z', completion_status: 'completed' },
      { _id: 's2', owner_user_id: 'u1', session_id: 's2', game_type: 'verb_typing', total_questions: 20, answered_count: 20, correct_count: 15, ended_at: '2026-12-25T02:00:00Z', completion_status: 'completed' },
      { _id: 's3', owner_user_id: 'u1', session_id: 's3', game_type: 'verb_typing', total_questions: 10, answered_count: 10, correct_count: 8, ended_at: '2026-12-24T02:00:00Z', completion_status: 'completed' },
      { _id: 'other', owner_user_id: 'u2', session_id: 'other', game_type: 'typing', total_questions: 10, answered_count: 10, correct_count: 1, ended_at: '2026-12-26T02:00:00Z', completion_status: 'completed' },
      { _id: 'dup', owner_user_id: 'u1', session_id: 's1', game_type: 'word_match', total_questions: 10, answered_count: 50, correct_count: 50, ended_at: '2026-12-26T02:00:00Z', completion_status: 'completed' },
    ],
    studyStamps: [{ owner_user_id: 'u1', total: 10, correct: 9, completed_at: '2026-12-26T02:00:00Z' }],
    koenLogs: [],
    listenSessions: [{ owner_user_id: 'u1', completed_steps: 3 }],
    classroom: [{ owner_user_id: 'u1', last_active_at: '2026-12-26T02:00:00Z' }],
  };

  it('다른 학생 기록은 섞이지 않고, 정답률은 100% 를 넘지 않는다', () => {
    const r = buildLearningReport('u1', sources, { now });
    expect(r.sessions).toBe(3);
    expect(r.questions).toBe(80);
    expect(r.correct).toBe(73);
    expect(r.accuracy).toBeLessThanOrEqual(100);
    expect(r.accuracy).toBe(91);
    expect(r.stamps).toBe(1);
    expect(r.stampAccuracy).toBe(90);
    expect(r.listenRepeat).toBe(1);
    expect(r.topGame).toBe('verb_typing');
    expect(r.streak).toBe(3);
    expect(r.hasAny).toBe(true);
    const rows = getReportMetrics(r);
    expect(rows.find((x) => x.key === 'accuracy').value).toBe('91%');
    expect(rows.find((x) => x.key === 'topGame').code).toBe('verb_typing');
    expect(reportSummaryKo(r)).toContain('학습 세션 3회');
    expect(reportSummaryKo(r)).toContain('정답률 91%');
  });

  it('기록이 없으면 수치를 지어내지 않는다', () => {
    const r = buildLearningReport('nobody', sources, { now });
    expect(r.hasAny).toBe(false);
    expect(getReportMetrics(r)).toEqual([]);
    expect(reportImprovement(r).dir).toBe('none');
    expect(reportSummaryKo(r)).toBe('기록 없음');
  });

  it('향상 배지 — 최근 7일 정답률이 5%p 이상 오르면 up', () => {
    const withPrev = {
      learningSessions: [
        ...sources.learningSessions,
        { _id: 'p1', owner_user_id: 'u1', session_id: 'p1', game_type: 'typing', total_questions: 10, answered_count: 10, correct_count: 5, ended_at: '2026-12-18T02:00:00Z', completion_status: 'completed' },
      ],
    };
    const r = buildLearningReport('u1', withPrev, { now });
    expect(r.prev7Accuracy).toBe(50);
    expect(r.recentAccuracy).toBe(91);
    expect(r.accuracyDelta).toBe(41);
    expect(reportImprovement(r)).toEqual({ dir: 'up', delta: 41, kind: 'accuracy' });
  });
});

describe('템플릿 7종 · 오프라인 번역', () => {
  it('7종 모두 11개 언어 오프라인 번역이 있다', () => {
    expect(TEMPLATES).toHaveLength(7);
    expect(TEMPLATES.find((t) => t.id === 'report').kind).toBe('report');
    const langs = ['ko', 'en', 'vi', 'id', 'hi', 'my', 'ja', 'zh', 'es', 'th', 'ar'];
    for (const tpl of TEMPLATES) {
      for (const l of langs) {
        expect(lookupTemplateTranslation(tpl.body, l), `${tpl.id}/${l}`).toBeTruthy();
      }
    }
    expect(lookupTemplateTranslation(TEMPLATES[0].body, 'en')).toBe(TEMPLATE_TRANSLATIONS.homework.en);
  });
});

describe('i18n — 11개 언어 · EN 한글 0', () => {
  const HANGUL = /[\u3131-\u318E\uAC00-\uD7A3]/;

  it('11개 로케일이 모두 있고, ko/en 에는 같은 키가 모두 있다', () => {
    expect(UI_LOCALE_CODES).toEqual(['ko', 'en', 'vi', 'id', 'hi', 'my', 'ja', 'zh', 'es', 'th', 'ar']);
    const koKeys = Object.keys(DICTS.ko);
    for (const k of koKeys) {
      expect(DICTS.en[k], `en missing ${k}`).toBeTruthy();
    }
    for (const l of UI_LOCALE_CODES) {
      for (const k of koKeys) {
        if (k.startsWith('app.teacher')) continue; // 선생님 안내는 한국어 화면 전용
        expect(DICTS[l][k], `${l} missing ${k}`).toBeTruthy();
      }
    }
  });

  it('EN 모드 문구에 한글이 0개다', () => {
    for (const [k, v] of Object.entries(DICTS.en)) {
      expect(HANGUL.test(v), `en ${k}: ${v}`).toBe(false);
    }
  });

  it('ko 외 언어의 UI 문구에도 한글이 없다(zh 포함)', () => {
    for (const l of UI_LOCALE_CODES.filter((x) => x !== 'ko')) {
      for (const [k, v] of Object.entries(DICTS[l])) {
        expect(HANGUL.test(v), `${l} ${k}: ${v}`).toBe(false);
      }
    }
  });

  it('번역·보간·폴백', () => {
    expect(translate('en', 'msg.confirm')).toBe('✅ Got it');
    expect(translate('en', 'p21.msg.title')).toBe('Teacher Messages');
    expect(translate('zh', 'msg.title')).toBe('老师的消息');
    expect(translate('en', 'msg.unreadAria', { n: 3 })).toBe('3 unread teacher messages');
    expect(translate('vi', 'msg.trendDelta', { n: '+5' })).toContain('+5');
    const t = makeT('ar');
    expect(t.rtl).toBe(true);
    expect(makeT('en').rtl).toBe(false);
  });

  it('언어 저장·감지', () => {
    const store = new Map();
    const fake = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, v) };
    expect(detectInitialLang(fake, 'ko-KR')).toBe('ko');
    expect(detectInitialLang(fake, 'fr-FR')).toBe('en');
    saveLang('my', fake);
    expect(store.get(LANG_STORAGE_KEY)).toBe('my');
    expect(detectInitialLang(fake, 'en-US')).toBe('my');
  });
});

describe('게임 이름 다국어', () => {
  it('verb_typing 을 학생 언어로', () => {
    expect(gameNameFor('verb_typing', 'en')).toBe('Verb Typing');
    expect(gameNameForLang('verb_typing', 'en')).toBe('Verb Typing');
    expect(gameNameForLang('typing', 'ko')).toBe('타이핑 게임');
    expect(gameNameForLang('unknown_code', 'en')).toBe('unknown_code');
    expect(Object.keys(GAME_NAME_MAP).sort()).toEqual(['ar', 'en', 'es', 'hi', 'id', 'ja', 'ko', 'my', 'th', 'vi', 'zh']);
  });
});

describe('PWA · 보안 계약 (파일 검사)', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/manifest.json'), 'utf8'));
  const sw = fs.readFileSync(path.join(ROOT, 'public/sw.js'), 'utf8');
  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

  it('manifest: 이름·standalone·아이콘', () => {
    expect(manifest.name).toBe('코리언클릭 톡');
    expect(manifest.short_name).toBe('클릭톡');
    expect(manifest.display).toBe('standalone');
    expect(manifest.icons.length).toBeGreaterThanOrEqual(3);
    for (const ic of manifest.icons) {
      const p = path.join(ROOT, 'public', ic.src.replace(/^\.\//, ''));
      expect(fs.existsSync(p), p).toBe(true);
      expect(fs.statSync(p).size).toBeGreaterThan(1000);
    }
    expect(indexHtml).toContain('manifest.json');
  });

  it('sw.js: 버전 · 네트워크 우선 · 오프라인 폴백', () => {
    expect(sw).toMatch(/const VERSION = 'kct-v\d+\.\d+\.\d+';/);
    expect(sw).toContain("addEventListener('fetch'");
    expect(sw).toContain('caches.open(VERSION)');
  });

  it('실시간 구독(onSnapshot) 없음 · 유료 API 없음 · 학생 조회는 student_uid == 내 uid', () => {
    const srcFiles = [];
    const walk = (dir) => {
      for (const name of fs.readdirSync(dir)) {
        const p = path.join(dir, name);
        if (fs.statSync(p).isDirectory()) walk(p);
        else if (/\.(js|jsx)$/.test(name)) srcFiles.push(p);
      }
    };
    walk(path.join(ROOT, 'src'));
    const all = srcFiles.map((p) => fs.readFileSync(p, 'utf8')).join('\n');
    expect(all).not.toMatch(/onSnapshot\s*\(/);
    expect(all).not.toMatch(/tier\s*:\s*['"](?!free)/);
    const svc = fs.readFileSync(path.join(ROOT, 'src/lib/messengerService.js'), 'utf8');
    expect(svc).toMatch(/where\('student_uid', '==', key\)/);
    expect(svc).toContain("MSG_COL = 'student_messages'");
    expect(svc).toContain("REPLY_COL = 'student_message_replies'");
    expect(svc).toContain('owner_user_id: uid');
    // 결제·유료 호출 경로 없음
    expect(all).not.toMatch(/stripe|checkout|billing/i);
  });
});

describe('메신저 언어 목록', () => {
  it('11개 언어(zh 포함)', () => {
    expect(MESSENGER_LANGUAGES.map((l) => l.code)).toEqual(['ko', 'en', 'vi', 'id', 'hi', 'my', 'ja', 'zh', 'es', 'th', 'ar']);
  });
});
