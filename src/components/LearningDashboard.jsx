import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  buildLearningRows,
  filterRowsByClass,
  gamePopularity,
  studentTrend,
  praiseDraft,
  cheerDraft,
  formatKstShort,
  CLASS_LABEL,
} from '../lib/learningCore.js';
import { loadLearningData } from '../lib/learningService.js';

/**
 * 📊 학습 현황 탭 (선생님 전용 · v1.0.8 · 읽기 전용 · ₩0)
 *   ① 큰 숫자 3개 — 오늘 한 학생 수 · 총 게임 판수 · 지난주보다 실력 오른 학생 수
 *   ② 누가 얼마나 했나 — 이름 · 초급/중급 필터 · 최근 접속 · 가장 많이 한 게임 · 총 판수(최근 안 한 학생 빨간 점)
 *   ③ 실력 오르는지 — 학생 이름을 누르면 날짜별 정확도 꺾은선(SVG) + ↑ +12% 변화량 (1일치면 '측정 중')
 *   ④ 어떤 게임이 인기인가 — 배틀링고·말문클릭·읽기클릭·영고·방탈출 비중 막대
 *   ⑤ 👏 칭찬 톡 / 📢 격려 톡 — 누르면 1:1 톡방에 초안이 채워져 열림(자동 발송 아님!)
 */
function recentLabelOf(row) {
  if (!row.lastAt) return '기록 없음';
  if (row.daysSince === 0) return '오늘';
  if (row.daysSince === 1) return '어제';
  return `${row.daysSince}일 전`;
}

function TrendChart({ row }) {
  const trend = studentTrend(row);
  const days = trend.days || [];
  if (trend.status === 'none') {
    return <div className="trend-empty state-card" data-testid="trend-empty">아직 학습 기록이 없어요.</div>;
  }
  if (trend.status === 'single') {
    const d = days[0];
    return (
      <div className="trend-single" data-testid="trend-measuring">
        <div className="trend-single-dot" aria-hidden="true">📍</div>
        <p className="trend-single-title">측정 중</p>
        <p className="trend-single-desc">{d.d} 기록 1일치 · 정확도 <b>{Math.round(d.acc)}%</b> ({d.count}판)<br />하루 더 하면 꺾은선 그래프가 그려져요.</p>
      </div>
    );
  }
  const W = 320;
  const H = 150;
  const x0 = 42;
  const x1 = 300;
  const yTop = 24;
  const yBot = 112;
  const accs = days.map((x) => x.acc);
  const lo = Math.max(0, Math.floor((Math.min(...accs) - 8) / 10) * 10);
  const hi = 100;
  const span = Math.max(10, hi - lo);
  const xOf = (i) => (days.length === 1 ? (x0 + x1) / 2 : x0 + (i * (x1 - x0)) / (days.length - 1));
  const yOf = (v) => yBot - ((v - lo) / span) * (yBot - yTop);
  const pts = days.map((d, i) => `${xOf(i).toFixed(1)},${yOf(d.acc).toFixed(1)}`).join(' ');
  const step = days.length > 6 ? Math.ceil(days.length / 6) : 1;
  return (
    <div className="trend-chart" data-testid="trend-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${row.name} 정확도 추이`} className="trend-svg">
        <line x1={x0} y1={yOf(hi)} x2={x1} y2={yOf(hi)} className="trend-grid" />
        <line x1={x0} y1={yOf(lo)} x2={x1} y2={yOf(lo)} className="trend-grid" />
        <text x={x0 - 4} y={yOf(hi) + 4} textAnchor="end" className="trend-axis">{hi}</text>
        <text x={x0 - 4} y={yOf(lo) + 4} textAnchor="end" className="trend-axis">{lo}</text>
        <polyline points={pts} fill="none" className="trend-line" />
        {days.map((d, i) => {
          const first = i === 0;
          const last = i === days.length - 1;
          return (
            <g key={d.d}>
              <circle cx={xOf(i)} cy={yOf(d.acc)} r="4.5" className="trend-dot" />
              <text
                x={xOf(i) + (first ? 7 : last ? -7 : 0)}
                y={yOf(d.acc) - 9}
                textAnchor={first ? 'start' : last ? 'end' : 'middle'}
                className="trend-val"
              >{Math.round(d.acc)}%</text>
              {i % step === 0 || last ? (
                <text x={xOf(i)} y={H - 10} textAnchor={first ? 'start' : last ? 'end' : 'middle'} className="trend-axis">{d.d.slice(5)}</text>
              ) : null}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export default function LearningDashboard({ applications = [], roster = [], showToast, onOpenStudent }) {
  const [state, setState] = useState({ loading: true, error: '', historyDocs: [], fetchedAt: 0 });
  const [classFilter, setClassFilter] = useState('all');
  const [selectedKey, setSelectedKey] = useState('');
  const [nowTick, setNowTick] = useState(() => Date.now());

  const load = useCallback(async () => {
    setState((p) => ({ ...p, loading: true, error: '' }));
    try {
      const d = await loadLearningData({ applications });
      setState({ loading: false, error: '', historyDocs: d.historyDocs || [], fetchedAt: d.fetchedAt || Date.now() });
    } catch (e) {
      setState((p) => ({ ...p, loading: false, error: String((e && e.message) || e || 'load_failed') }));
    }
  }, [applications]);

  useEffect(() => { load(); }, [load]);

  // 날짜가 바뀌면 '오늘 한 학생'이 새로 계산되게 60초마다 시각만 갱신
  useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), 60000);
    return () => clearInterval(id);
  }, []);

  const rosterByUid = useMemo(() => new Map((roster || []).map((s) => [s.uid, s])), [roster]);

  const { rows, meta } = useMemo(
    () => buildLearningRows({ applications, historyDocs: state.historyDocs, nowMs: nowTick }),
    [applications, state.historyDocs, nowTick],
  );
  const visibleRows = useMemo(() => filterRowsByClass(rows, classFilter), [rows, classFilter]);
  const counts = useMemo(() => ({
    all: rows.length,
    beginner: rows.filter((r) => r.classId === 'BEGINNER').length,
    intermediate: rows.filter((r) => r.classId === 'INTERMEDIATE').length,
  }), [rows]);

  const selectedRow = useMemo(
    () => rows.find((r) => r.key === selectedKey) || rows.find((r) => r.days && r.days.length >= 2) || rows.find((r) => r.total > 0) || rows[0] || null,
    [rows, selectedKey],
  );
  const popularity = useMemo(() => gamePopularity(rows), [rows]);

  const sendPraise = (row, kind) => {
    const draft = kind === 'praise' ? praiseDraft(row) : cheerDraft(row);
    const student = rosterByUid.get(row.uid);
    if (!student) {
      if (typeof showToast === 'function') showToast(`⚠️ ${row.name}님은 코리언클릭 톡 학생 명단에 없어요.`);
      return;
    }
    if (typeof onOpenStudent === 'function') onOpenStudent(row.uid, draft);
  };

  return (
    <section className="learn-wrap" data-testid="learning-dashboard">
      <header className="learn-head">
        <div className="learn-head-titles">
          <h2 className="learn-title">📊 학습 현황</h2>
          <p className="field-hint learn-sub">
            2027 학생 {meta.studentCount}명 기준 · {state.fetchedAt ? `${formatKstShort(state.fetchedAt)} 불러옴` : '불러오는 중…'}
          </p>
        </div>
        <button type="button" className="seg-btn" data-testid="learning-refresh" onClick={load} disabled={state.loading}>↻ 새로고침</button>
      </header>

      {state.loading && state.historyDocs.length === 0 ? <div className="state-card" data-testid="learning-loading">학습 기록을 불러오는 중…</div> : null}
      {state.error ? (
        <div className="error-card" data-testid="learning-error">
          학습 기록을 못 불러왔어요 ({state.error}). [↻ 새로고침]을 눌러 주세요.
        </div>
      ) : null}

      {/* ① 맨 위 큰 숫자 3개 */}
      <div className="learn-big3" data-testid="learning-big3">
        <div className="learn-big-card learn-big-today" data-testid="learn-big-today">
          <div className="learn-big-num"><span data-testid="learn-today-students">{meta.todayStudents}</span><small>명</small></div>
          <div className="learn-big-label">오늘 한 학생</div>
        </div>
        <div className="learn-big-card learn-big-total" data-testid="learn-big-total">
          <div className="learn-big-num"><span data-testid="learn-total-sessions">{meta.totalSessions}</span><small>판</small></div>
          <div className="learn-big-label">총 게임 판수</div>
        </div>
        <div className="learn-big-card learn-big-up" data-testid="learn-big-improved">
          <div className="learn-big-num"><span data-testid="learn-improved-students">{meta.improvedStudents}</span><small>명</small></div>
          <div className="learn-big-label">지난주보다<br />실력 오른 학생</div>
          <div className="learn-big-sub" data-testid="learn-improved-compared">비교 가능 {meta.measuredStudents}명</div>
        </div>
      </div>
      <p className="field-hint learn-foot-note" data-testid="learn-foot-note">
        오늘 = {meta.today.slice(5)} (한국 시간) · 실력 ↑ = 최근 7일 정확도가 그 전보다 오른 학생(비교 가능 {meta.measuredStudents}명) · 5대 앱 전체 기록 {meta.allRealSessions}판 중 2027 학생 {meta.totalSessions}판
      </p>

      {/* ② 누가 얼마나 했나 */}
      <section className="learn-card" data-testid="learning-table-section">
        <div className="learn-card-head">
          <h3 className="learn-h3">👥 누가 얼마나 했나</h3>
          <div className="chip-row" role="group" aria-label="반 필터">
            {[
              { k: 'all', label: '전체' },
              { k: 'beginner', label: CLASS_LABEL.BEGINNER },
              { k: 'intermediate', label: CLASS_LABEL.INTERMEDIATE },
            ].map((f) => (
              <button
                key={f.k}
                type="button"
                className={`filter-chip ${classFilter === f.k ? 'is-on' : ''}`}
                data-testid={`learn-class-${f.k}`}
                aria-pressed={classFilter === f.k}
                onClick={() => setClassFilter(f.k)}
              >
                {f.label} <b>{counts[f.k]}</b>
              </button>
            ))}
          </div>
        </div>
        <p className="field-hint learn-legend"><span className="learn-red-dot" aria-hidden="true" /> = 3일 넘게 안 했어요 · 이름을 누르면 아래 그래프가 바뀌어요</p>
        <div className="learn-table" data-testid="learn-table">
          {visibleRows.map((r) => (
            <div
              key={r.key}
              className={`learn-row ${selectedRow && selectedRow.key === r.key ? 'is-selected' : ''}`}
              data-testid={`learn-row-${r.key}`}
              data-inactive={r.inactive ? 'true' : 'false'}
            >
              <div className="learn-row-main">
                <button
                  type="button"
                  className="learn-name-btn"
                  data-testid={`learn-name-${r.key}`}
                  aria-label={`${r.name} 그래프 보기`}
                  onClick={() => setSelectedKey(r.key)}
                >
                  {r.inactive ? <span className="learn-red-dot" data-testid={`learn-dot-${r.key}`} title="3일 넘게 안 했어요" /> : null}
                  <span className="learn-name">{r.name}</span>
                  <span className={`chip tiny ${r.classId === 'BEGINNER' ? 'chip-emerald' : r.classId === 'INTERMEDIATE' ? 'chip-indigo' : 'chip-muted'}`}>{r.classLabel}</span>
                </button>
                <div className="learn-row-sub">
                  <span className="learn-recent" title={r.lastAt || ''}>최근 접속 <b>{recentLabelOf(r)}</b></span>
                  <span className="learn-dot-sep" aria-hidden="true">·</span>
                  <span className="learn-top-game">많이 한 게임: <b>{r.topGame ? r.topGame.label : '—'}</b></span>
                </div>
              </div>
              <div className="learn-row-side">
                <span className="learn-total" data-testid={`learn-total-${r.key}`}><b>{r.total}</b>판</span>
              </div>
              <div className="learn-row-actions">
                <button type="button" className="quick-act qa-amber" data-testid={`learn-praise-${r.key}`} onClick={() => sendPraise(r, 'praise')}>👏 칭찬 톡</button>
                <button type="button" className="quick-act qa-indigo" data-testid={`learn-cheer-${r.key}`} onClick={() => sendPraise(r, 'cheer')}>📢 격려 톡</button>
              </div>
            </div>
          ))}
          {!state.loading && visibleRows.length === 0 ? <div className="state-card">조건에 맞는 학생이 없어요.</div> : null}
        </div>
      </section>

      {/* ③ 실력 오르는지 — 꺾은선 */}
      <section className="learn-card" data-testid="learning-trend-section">
        <div className="learn-card-head">
          <h3 className="learn-h3">📈 실력 오르는지</h3>
          <select
            className="lang-select learn-student-select"
            data-testid="trend-student-select"
            aria-label="그래프 볼 학생"
            value={selectedRow ? selectedRow.key : ''}
            onChange={(e) => setSelectedKey(e.target.value)}
          >
            {rows.map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}
          </select>
        </div>
        {selectedRow ? (
          <>
            <div className="trend-head">
              <span className="trend-name" data-testid="trend-student-name">{selectedRow.name}</span>
              <span className={`trend-badge trend-badge-${studentTrend(selectedRow).status}`} data-testid="trend-badge">{studentTrend(selectedRow).label}</span>
            </div>
            <TrendChart row={selectedRow} />
            {studentTrend(selectedRow).status === 'ok' ? (
              <p className="field-hint" data-testid="trend-caption">
                {selectedRow.days[0].d.slice(5)} 정확도 {Math.round(selectedRow.days[0].acc)}% → {selectedRow.days[selectedRow.days.length - 1].d.slice(5)} {Math.round(selectedRow.days[selectedRow.days.length - 1].acc)}% · 날짜별 정확도(문제 수 가중)
              </p>
            ) : null}
          </>
        ) : <div className="state-card">학생이 없어요.</div>}
      </section>

      {/* ④ 어떤 게임이 인기인가 */}
      <section className="learn-card" data-testid="learning-popularity-section">
        <div className="learn-card-head">
          <h3 className="learn-h3">🎮 어떤 게임이 인기인가</h3>
          <span className="field-hint">총 {popularity.total}판</span>
        </div>
        <div className="pop-list">
          {popularity.list.map((b) => (
            <div key={b.id} className="pop-row" data-testid={`pop-${b.id}`}>
              <span className="pop-label">{b.emoji} {b.label}</span>
              <div className="pop-track" role="presentation">
                <div className={`pop-bar pop-bar-${b.id}`} style={{ width: `${b.count > 0 ? Math.max(3, b.pct) : 0}%` }} />
              </div>
              <span className="pop-count"><b>{b.count}</b>판 <span className="pop-pct">{b.pct}%</span></span>
            </div>
          ))}
        </div>
      </section>
    </section>
  );
}
