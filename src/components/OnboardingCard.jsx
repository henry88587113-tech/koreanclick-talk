import React from 'react';

/**
 * 🧭 첫 진입 3단계 '어떻게 하는지' 안내 카드 (초1·70대도 3초에 이해)
 * — 학생·선생님 공용. '건너뛰기'(data-testid="tutorial-skip") 와 [시작하기] 둘 다 닫힘.
 */
export default function OnboardingCard({ title, steps, startLabel, skipLabel, onFinish, accent = 'indigo' }) {
  return (
    <section data-testid="tutorial-card" aria-label={title} className={`onboarding-card accent-${accent}`}>
      <div className="onboarding-head">
        <h2 className="onboarding-title">🧭 {title}</h2>
        <button type="button" onClick={onFinish} data-testid="tutorial-skip" className="onboarding-skip">
          {skipLabel}
        </button>
      </div>
      <ol className="onboarding-steps">
        {steps.map((s, i) => (
          <li key={s.tid || i} data-testid={s.tid || `tutorial-step-${i + 1}`} className="onboarding-step">
            <span className="onboarding-num" aria-hidden="true">{i + 1}</span>
            <div className="onboarding-text">
              <div className="onboarding-step-title">{s.title}</div>
              <div className="onboarding-step-desc">{s.desc}</div>
            </div>
          </li>
        ))}
      </ol>
      <div className="onboarding-foot">
        <button type="button" onClick={onFinish} data-testid="tutorial-start" className="btn btn-primary btn-big">
          {startLabel} ▶
        </button>
      </div>
    </section>
  );
}
