import React, { useState } from 'react';
import {
  KCT_OFFICIAL_VIDEO_URL,
  KCT_START_URL,
  officialAnnouncementFor,
  otherOfficialAnnouncementFor,
} from '../lib/officialAnnouncement.js';

/**
 * 📢 전체 학생 상단 고정「2027 시작 가이드」공식 공지 카드 — 채팅 맨 위, 항상 보임.
 *  · 한국어 사용자 → 한국어 먼저, 그 밖의 언어 → English 먼저 (bilingual EN/KO)
 *  · 큰 [🎬 90초 안내 영상 보기] 1탭 버튼 (새 창 · 로그인 불필요)
 *  · 4줄 요약: ① KoreanClick Talk · ② Level Test (30 Qs)
 *              · ③ 3×/week 60-min Class + Day 1/2/3 Game Clip (My Page Step 5)
 *              · ④ KO·EN Speak — 5 min EVERY DAY!
 */
export default function OfficialAnnouncementCard({ lang }) {
  const [showOther, setShowOther] = useState(false);
  const isKo = lang === 'ko';
  const primary = officialAnnouncementFor(lang);
  const other = otherOfficialAnnouncementFor(lang);

  return (
    <section
      data-testid="official-announcement-card"
      data-lang-primary={isKo ? 'ko' : 'en'}
      aria-label={primary.title}
      className="official-card"
    >
      <div className="official-head">
        <span className="chip chip-amber">{primary.badge}</span>
        <span className="official-date">{primary.dateLabel}</span>
      </div>

      <h2 data-testid="official-title" className="official-title">{primary.title}</h2>
      <p className="official-sub">{primary.sub}</p>

      <ol className="official-items">
        {primary.items.map((it, i) => (
          <li key={it.title} data-testid={`official-item-${i + 1}`} className="official-item">
            <span className="official-item-emoji" aria-hidden="true">{it.emoji}</span>
            <div className="official-item-text">
              <div className="official-item-title">{it.title}</div>
              <div className="official-item-desc">{it.desc}</div>
            </div>
          </li>
        ))}
      </ol>

      <a
        data-testid="official-video-btn"
        href={KCT_OFFICIAL_VIDEO_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="official-video-btn"
      >
        {primary.videoBtn}
      </a>
      <p className="official-video-hint">{primary.videoHint}</p>

      <div className="official-foot">
        <a
          data-testid="official-start-link"
          href={KCT_START_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="official-start-link"
        >
          {primary.startLink}
        </a>
        <button
          type="button"
          data-testid="official-other-toggle"
          aria-expanded={showOther ? 'true' : 'false'}
          onClick={() => setShowOther((v) => !v)}
          className="official-other-toggle"
        >
          {showOther ? primary.otherClose : primary.otherToggle}
        </button>
      </div>

      {showOther ? (
        <div data-testid="official-other" data-lang={isKo ? 'en' : 'ko'} className="official-other">
          <p className="official-other-title">{other.title}</p>
          <p className="official-other-sub">{other.sub}</p>
          <ol className="official-other-items">
            {other.items.map((it) => (
              <li key={it.title} className="official-other-item">
                <span className="official-other-item-title">{it.emoji} {it.title}</span>
                <span className="official-other-item-desc"> — {it.desc}</span>
              </li>
            ))}
          </ol>
          <a
            href={KCT_OFFICIAL_VIDEO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="official-other-video"
          >
            {other.videoBtn}
          </a>
        </div>
      ) : null}
    </section>
  );
}
