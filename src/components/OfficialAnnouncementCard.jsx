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
 *  · v1.0.4: 기본은 슬림한 **1줄 접기 배너** (`📢 2027 시작 가이드 (90초 영상)` + `[열기 ▼]`)
 *            → [열기]를 누르면 기존 4줄 요약 + [🎬 90초 안내 영상 보기] 전체 카드가 펼쳐지고, [접기 ▲]로 다시 닫힌다.
 *            (공지 카드가 폰 화면을 다 가려 하단 입력 칸이 안 보이던 문제 수리 · 학생 제보 2026-12-30)
 *  · 큰 [🎬 90초 안내 영상 보기] 1탭 버튼 (새 창 · 로그인 불필요)
 *  · 4줄 요약: ① KoreanClick Talk · ② Level Test (30 Qs)
 *              · ③ 3×/week 60-min Class + Day 1/2/3 Game Clip (My Page Step 5)
 *              · ④ KO·EN Speak — 5 min EVERY DAY!
 */
export default function OfficialAnnouncementCard({ lang }) {
  const [collapsed, setCollapsed] = useState(true);
  const [showOther, setShowOther] = useState(false);
  const isKo = lang === 'ko';
  const primary = officialAnnouncementFor(lang);
  const other = otherOfficialAnnouncementFor(lang);

  return (
    <section
      data-testid="official-announcement-card"
      data-lang-primary={isKo ? 'ko' : 'en'}
      data-collapsed={collapsed ? 'true' : 'false'}
      aria-label={primary.title}
      className={`official-card ${collapsed ? 'is-collapsed' : 'is-open'}`}
    >
      {/* 1줄 접기 배너 — 기본 상태. 전체 배너가 버튼이라 어디를 눌러도 열리고 닫힌다. */}
      <button
        type="button"
        data-testid="official-toggle"
        aria-expanded={collapsed ? 'false' : 'true'}
        aria-controls="official-announcement-body"
        onClick={() => setCollapsed((v) => !v)}
        className="official-banner"
      >
        <span data-testid="official-banner-title" className="official-banner-text">{primary.bannerTitle}</span>
        <span data-testid="official-banner-btn" className="official-banner-btn">
          {collapsed ? primary.openBtn : primary.closeBtn}
        </span>
      </button>

      {collapsed ? null : (
        <div id="official-announcement-body" data-testid="official-announcement-body" className="official-body">
          <div className="official-head">
            <span className="chip chip-amber">{primary.badge}</span>
            <span className="official-date">{primary.dateLabel}</span>
          </div>

          <h2 data-testid="official-title" className="official-title">{primary.title}</h2>
          <p className="official-sub">{primary.sub}</p>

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
        </div>
      )}
    </section>
  );
}
