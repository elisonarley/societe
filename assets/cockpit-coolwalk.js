/* =====================================================================
 * SOCIÉTÉ COCKPIT COOLWALK — Android Auto (Material 3 Expressive) UI
 * Rail compacta + Split-Screen 65/35 + Card Messenger/TTS + Player Material You
 * ===================================================================== */
(function () {
    'use strict';

    const esc = (v) => (typeof window.escapeHtml === 'function'
        ? window.escapeHtml(String(v ?? ''))
        : String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));

    const toast = (m, t = 'info') => { try { window.showToast?.(m, t); } catch {} };

    const QUICK_REPLIES = [
        'Estou dirigindo, já respondo!',
        'Ok, combinado!',
        'Chegando em breve.',
        'Pode ligar se for urgente.'
    ];

    const Coolwalk = {
        mounted: false,
        expandedDeck: false,
        drawerOpen: false,
        replyOpen: false,
        lightMode: false,
        batteryPct: null,
        batteryCharging: false,
        lastMsg: null,
        syncTimer: null,

        injectStyles() {
            if (document.getElementById('cockpit-coolwalk-css')) return;
            const st = document.createElement('style');
            st.id = 'cockpit-coolwalk-css';
            st.textContent = `
                #media-cockpit-overlay.coolwalk-active {
                    position: fixed !important;
                    inset: 0 !important;
                    width: 100vw !important;
                    height: 100dvh !important;
                    max-height: 100dvh !important;
                    z-index: 9999 !important;
                    background: #060911 !important;
                    color: #f8fafc;
                    padding: max(6px, env(safe-area-inset-top)) max(6px, env(safe-area-inset-right)) max(6px, env(safe-area-inset-bottom)) max(6px, env(safe-area-inset-left)) !important;
                    gap: 8px !important;
                }
                #media-cockpit-overlay.coolwalk-active:fullscreen,
                #media-cockpit-overlay.coolwalk-active:-webkit-full-screen {
                    width: 100vw !important;
                    height: 100vh !important;
                    max-height: 100vh !important;
                }
                #media-cockpit-overlay.coolwalk-active.coolwalk-light {
                    background: #e9eef6 !important;
                    color: #0f172a;
                }
                #media-cockpit-overlay.coolwalk-active > .cockpit-panel:first-child {
                    display: none !important;
                }
                #media-cockpit-overlay.coolwalk-active #cockpit-app-rail {
                    display: none !important;
                }
                #media-cockpit-overlay.coolwalk-active .cockpit-main-split {
                    display: flex !important;
                    flex-direction: column;
                    gap: 8px !important;
                    padding: 0 !important;
                }
                #media-cockpit-overlay.coolwalk-active .cockpit-news-pane {
                    order: 1 !important;
                    flex: 1 1 0% !important;
                    min-height: 0 !important;
                    max-height: none !important;
                    gap: 8px !important;
                }
                #media-cockpit-overlay.coolwalk-active .cockpit-player-pane {
                    order: 2 !important;
                    flex: 0 0 auto !important;
                    max-height: 46dvh !important;
                    min-height: 0 !important;
                    width: 100% !important;
                    display: flex !important;
                    flex-direction: column !important;
                    justify-content: flex-start !important;
                    align-items: stretch !important;
                    gap: 8px !important;
                }
                #media-cockpit-overlay.coolwalk-active #cw-rail {
                    order: 3;
                    display: flex;
                    flex-direction: row;
                    align-items: center;
                    justify-content: space-between;
                    gap: 6px;
                    padding: 6px 10px;
                    border-radius: 22px;
                    background: rgba(12, 17, 29, 0.96);
                    border: 1px solid rgba(255, 255, 255, 0.09);
                    flex-shrink: 0;
                }
                #media-cockpit-overlay.coolwalk-active.coolwalk-light #cw-rail {
                    background: rgba(255, 255, 255, 0.94);
                    border-color: rgba(15, 23, 42, 0.12);
                    color: #0f172a;
                }
                #media-cockpit-overlay.coolwalk-active .cockpit-panel {
                    background: rgba(14, 20, 33, 0.94) !important;
                    border: 1px solid rgba(255, 255, 255, 0.1) !important;
                    border-radius: 24px !important;
                    color: #f8fafc !important;
                }
                #media-cockpit-overlay.coolwalk-active.coolwalk-light .cockpit-panel {
                    background: rgba(255, 255, 255, 0.95) !important;
                    border-color: rgba(15, 23, 42, 0.12) !important;
                    color: #0f172a !important;
                }
                #media-cockpit-overlay.coolwalk-active #cockpit-nav-panel {
                    padding: 8px !important;
                    gap: 6px !important;
                }
                #media-cockpit-overlay.coolwalk-active #cockpit-nav-panel .cockpit-nav-map-wrap {
                    border-radius: 20px !important;
                    border-color: rgba(255, 255, 255, 0.12) !important;
                }
                #media-cockpit-overlay.coolwalk-active #cw-right-stack {
                    display: flex !important;
                    flex-direction: column !important;
                    gap: 8px;
                    width: 100% !important;
                    height: 100% !important;
                    min-height: 0 !important;
                    flex: 1 1 0% !important;
                }
                #media-cockpit-overlay.coolwalk-active #cw-media-card {
                    flex: 1 1 0% !important;
                    width: 100% !important;
                    min-height: 0 !important;
                }
                #media-cockpit-overlay.coolwalk-active.cw-deck-expanded #cw-right-stack {
                    display: none !important;
                }
                #media-cockpit-overlay.coolwalk-active:not(.cw-deck-expanded) #cockpit-player-slot {
                    display: none !important;
                }
                #media-cockpit-overlay.coolwalk-active.cw-deck-expanded #cockpit-player-slot {
                    display: flex !important;
                    flex-direction: column !important;
                    justify-content: flex-start !important;
                    align-items: stretch !important;
                    width: 100% !important;
                    height: 100% !important;
                    flex: 1 1 0% !important;
                    min-height: 0 !important;
                }
                .cw-app-btn {
                    width: 44px;
                    height: 44px;
                    border-radius: 9999px;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    position: relative;
                    transition: transform 0.16s ease, box-shadow 0.16s ease;
                    flex-shrink: 0;
                }
                .cw-app-btn:hover { transform: scale(1.07); }
                .cw-app-btn.cw-active {
                    box-shadow: 0 0 0 2.5px #060911, 0 0 0 4.5px #38bdf8;
                }
                .cw-card {
                    border-radius: 24px;
                    background: rgba(15, 21, 34, 0.96);
                    border: 1px solid rgba(255, 255, 255, 0.1);
                    overflow: hidden;
                    position: relative;
                }
                #media-cockpit-overlay.coolwalk-active.coolwalk-light .cw-card {
                    background: rgba(255, 255, 255, 0.96);
                    border-color: rgba(15, 23, 42, 0.12);
                    color: #0f172a;
                }
                @keyframes cwSquiggleMove {
                    from { transform: translateX(0); }
                    to { transform: translateX(-24px); }
                }

                #media-cockpit-overlay.coolwalk-active #nav-maneuver-banner {
                    display: none !important;
                }
                #media-cockpit-overlay.coolwalk-active .cockpit-news-pane > div:last-child:not(#cockpit-news-strip):not(#cockpit-nav-panel):not(#cockpit-news-card-box) {
                    display: none !important;
                }
                #media-cockpit-overlay.coolwalk-active #nav-hud-speed-card {
                    bottom: auto !important;
                    left: auto !important;
                    top: 10px !important;
                    right: 10px !important;
                }
                #media-cockpit-overlay.coolwalk-active #nav-aa-eta-card {
                    left: 56px !important;
                    bottom: 12px !important;
                }
                #media-cockpit-overlay.coolwalk-active:not(.coolwalk-light) input,
                #media-cockpit-overlay.coolwalk-active:not(.coolwalk-light) select,
                #media-cockpit-overlay.coolwalk-active:not(.coolwalk-light) textarea {
                    background: rgba(255, 255, 255, 0.11) !important;
                    color: #f8fafc !important;
                    caret-color: #38bdf8 !important;
                    border-color: rgba(255, 255, 255, 0.22) !important;
                    color-scheme: dark;
                }
                #media-cockpit-overlay.coolwalk-active:not(.coolwalk-light) input::placeholder {
                    color: rgba(203, 213, 225, 0.72) !important;
                }
                #media-cockpit-overlay.coolwalk-active.coolwalk-light input,
                #media-cockpit-overlay.coolwalk-active.coolwalk-light select,
                #media-cockpit-overlay.coolwalk-active.coolwalk-light textarea {
                    background: #f1f5f9 !important;
                    color: #0f172a !important;
                    caret-color: #0f172a !important;
                    border-color: rgba(15, 23, 42, 0.18) !important;
                    color-scheme: light;
                }
                #media-cockpit-overlay.coolwalk-active.coolwalk-light input::placeholder {
                    color: rgba(71, 85, 105, 0.72) !important;
                }


                #media-cockpit-overlay.coolwalk-active,
                #media-cockpit-overlay.coolwalk-active .cockpit-main-split,
                #media-cockpit-overlay.coolwalk-active .cockpit-news-pane,
                #media-cockpit-overlay.coolwalk-active .cockpit-player-pane {
                    max-width: 100% !important;
                    min-width: 0 !important;
                    box-sizing: border-box !important;
                }
                @media (max-width: 559px) {
                    #media-cockpit-overlay.coolwalk-active #cw-rail {
                        padding: 6px 8px !important;
                        gap: 4px !important;
                        overflow: hidden !important;
                    }
                    #media-cockpit-overlay.coolwalk-active .cw-app-btn {
                        width: 36px !important;
                        height: 36px !important;
                    }
                    #media-cockpit-overlay.coolwalk-active #cw-rail .gap-2\.5 {
                        gap: 6px !important;
                    }
                    #media-cockpit-overlay.coolwalk-active #cw-rail-bat,
                    #media-cockpit-overlay.coolwalk-active #cw-rail [data-cw-view="search"] {
                        display: none !important;
                    }
                    #media-cockpit-overlay.coolwalk-active #nav-hud-speed-card {
                        display: none !important;
                    }
                }
                @media (max-height: 500px) {
                    #media-cockpit-overlay.coolwalk-active #cockpit-nav-panel > div:first-child {
                        flex-wrap: nowrap !important;
                        overflow-x: auto !important;
                    }
                    #media-cockpit-overlay.coolwalk-active #nav-aa-turn-card {
                        padding: 6px 10px !important;
                        top: 6px !important;
                    }
                    #media-cockpit-overlay.coolwalk-active #nav-aa-eta-card {
                        padding: 6px 10px !important;
                        bottom: 6px !important;
                    }
                    #media-cockpit-overlay.coolwalk-active #nav-aa-eta-card .mt-2\.5 {
                        margin-top: 4px !important;
                    }
                    #media-cockpit-overlay.coolwalk-active #cockpit-nav-panel .grid.grid-cols-3 {
                        display: none !important;
                    }
                }


                #media-cockpit-overlay.coolwalk-active #cockpit-news-card-box {
                    position: relative !important;
                    overflow: hidden !important;
                    padding: 18px !important;
                }
                #media-cockpit-overlay.coolwalk-active #cockpit-news-card-box.cw-news-fullbleed > *:not(.cw-news-bg-layer) {
                    position: relative !important;
                    z-index: 2 !important;
                }
                #media-cockpit-overlay.coolwalk-active #cockpit-news-card-box.cw-news-fullbleed .cockpit-hero-media {
                    display: none !important;
                }
                #media-cockpit-overlay.coolwalk-active #cockpit-news-card-box.cw-news-fullbleed #cockpit-news-hero {
                    justify-content: flex-end !important;
                }
                #media-cockpit-overlay.coolwalk-active #cockpit-news-card-box.cw-news-fullbleed .cockpit-hero-split {
                    display: flex !important;
                    flex-direction: column !important;
                    justify-content: flex-end !important;
                    grid-template-columns: 1fr !important;
                }
                #media-cockpit-overlay.coolwalk-active #cockpit-news-card-box.cw-news-fullbleed h3 {
                    color: #ffffff !important;
                    text-shadow: 0 2px 14px rgba(0, 0, 0, 0.8) !important;
                    font-size: clamp(1.1rem, 2.3vw, 1.75rem) !important;
                    line-height: 1.2 !important;
                }
                #media-cockpit-overlay.coolwalk-active #cockpit-news-card-box.cw-news-fullbleed p {
                    color: rgba(241, 245, 249, 0.9) !important;
                    text-shadow: 0 1px 8px rgba(0, 0, 0, 0.75) !important;
                }
                #media-cockpit-overlay.coolwalk-active #cockpit-news-card-box.cw-news-fullbleed #cockpit-prev-news-btn,
                #media-cockpit-overlay.coolwalk-active #cockpit-news-card-box.cw-news-fullbleed #cockpit-next-news-btn {
                    background: rgba(15, 23, 42, 0.72) !important;
                    color: #ffffff !important;
                    border: 1px solid rgba(255, 255, 255, 0.2) !important;
                    backdrop-filter: blur(8px);
                }
                .cw-news-bg-layer {
                    position: absolute;
                    inset: 0;
                    z-index: 0;
                    pointer-events: none;
                    overflow: hidden;
                    border-radius: inherit;
                }
                .cw-news-bg-layer img,
                .cw-news-bg-layer video {
                    position: absolute;
                    inset: 0;
                    width: 100%;
                    height: 100%;
                    object-fit: cover;
                    transform: scale(1.03);
                    transition: opacity 0.35s ease;
                }
                .cw-news-bg-layer iframe {
                    position: absolute;
                    inset: 0;
                    width: 100%;
                    height: 100%;
                    border: 0;
                    transform: scale(1.14);
                    pointer-events: none;
                }
                .cw-news-bg-scrim {
                    position: absolute;
                    inset: 0;
                    background: linear-gradient(
                        to top,
                        rgba(6, 9, 17, 0.96) 0%,
                        rgba(6, 9, 17, 0.80) 38%,
                        rgba(6, 9, 17, 0.36) 72%,
                        rgba(6, 9, 17, 0.20) 100%
                    );
                }


                #media-cockpit-overlay.coolwalk-active.cw-deck-expanded .cockpit-news-pane {
                    display: none !important;
                }
                #media-cockpit-overlay.coolwalk-active.cw-deck-expanded .cockpit-player-pane {
                    max-height: none !important;
                    height: 100% !important;
                    flex: 1 1 0% !important;
                    min-height: 0 !important;
                }
                #media-cockpit-overlay.coolwalk-active #cw-deck-collapse-bar {
                    min-height: 44px !important;
                    padding: 8px 14px !important;
                    border-radius: 20px !important;
                    margin-bottom: 6px !important;
                    flex-shrink: 0 !important;
                    width: 100% !important;
                    background: rgba(15, 21, 34, 0.96) !important;
                    border: 1px solid rgba(255, 255, 255, 0.1) !important;
                    color: #f8fafc !important;
                    box-shadow: 0 8px 24px -10px rgba(0, 0, 0, 0.5) !important;
                }
                #media-cockpit-overlay.coolwalk-active.coolwalk-light #cw-deck-collapse-bar {
                    background: rgba(255, 255, 255, 0.96) !important;
                    border-color: rgba(15, 23, 42, 0.12) !important;
                    color: #0f172a !important;
                }
                #media-cockpit-overlay.coolwalk-active #sidebar-media-player.in-cockpit,
                #media-cockpit-overlay.coolwalk-active #sidebar-media-player.in-cockpit[style*="--deck-art-rgb"] {
                    background: rgba(15, 21, 34, 0.96) !important;
                    background-image: radial-gradient(circle at 20% 0%, rgba(var(--deck-art-rgb, 6, 182, 212), 0.18), transparent 58%) !important;
                    color: #f8fafc !important;
                    border: 1px solid rgba(255, 255, 255, 0.1) !important;
                    border-radius: 24px !important;
                    box-shadow: 0 20px 50px -16px rgba(0, 0, 0, 0.65) !important;
                    max-width: 100% !important;
                    width: 100% !important;
                    height: auto !important;
                    max-height: none !important;
                    min-height: 0 !important;
                    flex: 1 1 0% !important;
                    display: flex !important;
                    flex-direction: column !important;
                }
                #media-cockpit-overlay.coolwalk-active.coolwalk-light #sidebar-media-player.in-cockpit,
                #media-cockpit-overlay.coolwalk-active.coolwalk-light #sidebar-media-player.in-cockpit[style*="--deck-art-rgb"] {
                    background: rgba(255, 255, 255, 0.97) !important;
                    background-image: radial-gradient(circle at 20% 0%, rgba(var(--deck-art-rgb, 14, 165, 233), 0.12), transparent 58%) !important;
                    color: #0f172a !important;
                    border-color: rgba(15, 23, 42, 0.12) !important;
                    box-shadow: 0 18px 42px -16px rgba(15, 23, 42, 0.22) !important;
                }
                /* Remove a barra retrô Winamp redundante dentro da Central (header único é #cw-deck-collapse-bar) */
                #media-cockpit-overlay.coolwalk-active #sidebar-media-player.in-cockpit .winamp-titlebar {
                    display: none !important;
                }
                #media-cockpit-overlay.coolwalk-active #sidebar-media-player.in-cockpit .amp-body {
                    padding: 14px !important;
                    gap: 10px !important;
                    overflow-y: auto !important;
                    flex: 1 1 0% !important;
                    min-height: 0 !important;
                    display: flex !important;
                    flex-direction: column !important;
                }
                #media-cockpit-overlay.coolwalk-active #sidebar-media-player.in-cockpit .amp-body > * {
                    flex-shrink: 0 !important;
                }
                #media-cockpit-overlay.coolwalk-active #sidebar-media-player.in-cockpit .amp-body > #deck-playlist-drawer:not(.hidden) {
                    flex: 1 1 0% !important;
                    min-height: 140px !important;
                    display: flex !important;
                    flex-direction: column !important;
                }
                /* Estágio Now-Playing integrado no estilo Material 3 (sem scanlines nem borda retrô) */
                #media-cockpit-overlay.coolwalk-active #sidebar-media-player.in-cockpit .winamp-lcd {
                    background: rgba(255, 255, 255, 0.04) !important;
                    border: 1px solid rgba(255, 255, 255, 0.08) !important;
                    border-radius: 18px !important;
                    box-shadow: none !important;
                    padding: 12px !important;
                    color: #f8fafc !important;
                }
                #media-cockpit-overlay.coolwalk-active.coolwalk-light #sidebar-media-player.in-cockpit .winamp-lcd {
                    background: rgba(15, 23, 42, 0.04) !important;
                    border-color: rgba(15, 23, 42, 0.09) !important;
                    color: #0f172a !important;
                }
                #media-cockpit-overlay.coolwalk-active.coolwalk-light #sidebar-media-player.in-cockpit #deck-radio-station,
                #media-cockpit-overlay.coolwalk-active.coolwalk-light #sidebar-media-player.in-cockpit #deck-tv-name,
                #media-cockpit-overlay.coolwalk-active.coolwalk-light #sidebar-media-player.in-cockpit #deck-rds-track {
                    color: #0f172a !important;
                }
                #media-cockpit-overlay.coolwalk-active #sidebar-media-player.in-cockpit .winamp-lcd::after {
                    display: none !important;
                }
                #media-cockpit-overlay.coolwalk-active #sidebar-media-player.in-cockpit #deck-radio-cover {
                    border-radius: 14px !important;
                    border-color: rgba(255, 255, 255, 0.14) !important;
                }
                #media-cockpit-overlay.coolwalk-active #sidebar-media-player.in-cockpit .winamp-digits {
                    font-family: inherit !important;
                    color: #67e8f9 !important;
                    text-shadow: none !important;
                }
                #media-cockpit-overlay.coolwalk-active.coolwalk-light #sidebar-media-player.in-cockpit .winamp-digits {
                    color: #0284c7 !important;
                }
                #media-cockpit-overlay.coolwalk-active #sidebar-media-player.in-cockpit #winamp-eq-canvas {
                    height: 34px !important;
                    border-radius: 12px !important;
                    background: rgba(6, 9, 17, 0.52) !important;
                    border-color: rgba(255, 255, 255, 0.08) !important;
                }
                #media-cockpit-overlay.coolwalk-active #sidebar-media-player.in-cockpit #deck-rds-badge {
                    background: rgba(103, 232, 249, 0.2) !important;
                    color: #67e8f9 !important;
                    border-radius: 9999px !important;
                    padding: 2px 8px !important;
                }
                #media-cockpit-overlay.coolwalk-active #sidebar-media-player.in-cockpit #deck-rds-badge + div,
                #media-cockpit-overlay.coolwalk-active #sidebar-media-player.in-cockpit #deck-stage-radio > div:nth-child(3) {
                    background: rgba(255, 255, 255, 0.05) !important;
                    border-color: rgba(255, 255, 255, 0.08) !important;
                    border-radius: 9999px !important;
                    padding: 4px 10px !important;
                }
                #media-cockpit-overlay.coolwalk-active #sidebar-media-player.in-cockpit #deck-yt-wrap.yt-audio-only {
                    display: none !important;
                }
                /* Sliders & Volume em estilo pílula Material 3 */
                #media-cockpit-overlay.coolwalk-active #sidebar-media-player.in-cockpit .winamp-slider {
                    height: 6px !important;
                    background: rgba(255, 255, 255, 0.16) !important;
                    box-shadow: none !important;
                }
                #media-cockpit-overlay.coolwalk-active.coolwalk-light #sidebar-media-player.in-cockpit .winamp-slider {
                    background: rgba(15, 23, 42, 0.14) !important;
                }
                #media-cockpit-overlay.coolwalk-active #sidebar-media-player.in-cockpit .winamp-slider::-webkit-slider-thumb {
                    width: 16px !important;
                    height: 16px !important;
                    border-radius: 9999px !important;
                    background: #67e8f9 !important;
                    border: 2px solid #0f1522 !important;
                    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.45) !important;
                }
                #media-cockpit-overlay.coolwalk-active #sidebar-media-player.in-cockpit .winamp-slider::-moz-range-thumb {
                    width: 16px !important;
                    height: 16px !important;
                    border-radius: 9999px !important;
                    background: #67e8f9 !important;
                    border: 2px solid #0f1522 !important;
                    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.45) !important;
                }
                #media-cockpit-overlay.coolwalk-active:not(.coolwalk-light) #sidebar-media-player.in-cockpit #deck-volume-row {
                    background: rgba(255, 255, 255, 0.06) !important;
                    border: 1px solid rgba(255, 255, 255, 0.09) !important;
                    border-radius: 9999px !important;
                    padding: 5px 10px !important;
                }
                #media-cockpit-overlay.coolwalk-active.coolwalk-light #sidebar-media-player.in-cockpit #deck-volume-row {
                    background: rgba(15, 23, 42, 0.05) !important;
                    border: 1px solid rgba(15, 23, 42, 0.1) !important;
                    border-radius: 9999px !important;
                    padding: 5px 10px !important;
                }
                #media-cockpit-overlay.coolwalk-active #sidebar-media-player.in-cockpit #deck-volume-row button {
                    border-radius: 9999px !important;
                    width: 30px !important;
                    height: 30px !important;
                }
                #media-cockpit-overlay.coolwalk-active:not(.coolwalk-light) #sidebar-media-player.in-cockpit #deck-vol-down-btn,
                #media-cockpit-overlay.coolwalk-active:not(.coolwalk-light) #sidebar-media-player.in-cockpit #deck-vol-up-btn,
                #media-cockpit-overlay.coolwalk-active:not(.coolwalk-light) #sidebar-media-player.in-cockpit #deck-mute-btn {
                    background: rgba(255, 255, 255, 0.1) !important;
                    color: #f1f5f9 !important;
                }
                #media-cockpit-overlay.coolwalk-active:not(.coolwalk-light) #sidebar-media-player.in-cockpit #deck-vol-pct {
                    color: #cbd5e1 !important;
                }
                /* Controles de Transporte Material You */
                #media-cockpit-overlay.coolwalk-active #sidebar-media-player.in-cockpit .grid.grid-cols-6 {
                    gap: 8px !important;
                }
                #media-cockpit-overlay.coolwalk-active #sidebar-media-player.in-cockpit .grid.grid-cols-6 .winamp-btn {
                    height: 42px !important;
                    border-radius: 9999px !important;
                    box-shadow: none !important;
                }
                #media-cockpit-overlay.coolwalk-active:not(.coolwalk-light) #sidebar-media-player.in-cockpit .winamp-btn:not(.winamp-btn-active):not(.accent-bg) {
                    background: rgba(255, 255, 255, 0.08) !important;
                    color: #f1f5f9 !important;
                    border: 1px solid rgba(255, 255, 255, 0.1) !important;
                    box-shadow: none !important;
                }
                #media-cockpit-overlay.coolwalk-active:not(.coolwalk-light) #sidebar-media-player.in-cockpit .winamp-btn:not(.winamp-btn-active):not(.accent-bg):hover {
                    background: rgba(255, 255, 255, 0.16) !important;
                    border-color: rgba(103, 232, 249, 0.45) !important;
                    color: #67e8f9 !important;
                }
                #media-cockpit-overlay.coolwalk-active.coolwalk-light #sidebar-media-player.in-cockpit .winamp-btn:not(.winamp-btn-active):not(.accent-bg) {
                    background: rgba(15, 23, 42, 0.06) !important;
                    color: #0f172a !important;
                    border: 1px solid rgba(15, 23, 42, 0.11) !important;
                    box-shadow: none !important;
                }
                #media-cockpit-overlay.coolwalk-active #sidebar-media-player.in-cockpit .winamp-btn-active,
                #media-cockpit-overlay.coolwalk-active #sidebar-media-player.in-cockpit .winamp-btn.accent-bg {
                    background: #67e8f9 !important;
                    color: #020617 !important;
                    border-color: transparent !important;
                    box-shadow: 0 4px 14px rgba(103, 232, 249, 0.35) !important;
                }
                /* Chips utilitários em grade simétrica 4x2 (sem botão cortado na borda) */
                #media-cockpit-overlay.coolwalk-active #sidebar-media-player.in-cockpit .deck-util-row {
                    display: grid !important;
                    grid-template-columns: repeat(4, minmax(0, 1fr)) !important;
                    gap: 6px !important;
                    padding: 2px 0 !important;
                    overflow: visible !important;
                }
                #media-cockpit-overlay.coolwalk-active #sidebar-media-player.in-cockpit .deck-util-row .winamp-btn {
                    border-radius: 9999px !important;
                    height: 32px !important;
                    min-height: 32px !important;
                    min-width: 0 !important;
                    width: 100% !important;
                    padding: 0 6px !important;
                    font-size: 11px !important;
                    white-space: nowrap !important;
                    justify-content: center !important;
                }
                /* Gavetas e Playlist integradas no padrão Material 3 */
                #media-cockpit-overlay.coolwalk-active:not(.coolwalk-light) #sidebar-media-player.in-cockpit #deck-lyrics-drawer,
                #media-cockpit-overlay.coolwalk-active:not(.coolwalk-light) #sidebar-media-player.in-cockpit #deck-stats-drawer {
                    background: rgba(255, 255, 255, 0.05) !important;
                    border-color: rgba(255, 255, 255, 0.1) !important;
                    color: #e2e8f0 !important;
                    border-radius: 18px !important;
                }
                #media-cockpit-overlay.coolwalk-active:not(.coolwalk-light) #sidebar-media-player.in-cockpit #deck-playlist-drawer {
                    border-top-color: rgba(255, 255, 255, 0.1) !important;
                    padding-top: 10px !important;
                }
                #media-cockpit-overlay.coolwalk-active #sidebar-media-player.in-cockpit #deck-playlist-drawer > div:first-child {
                    flex-wrap: nowrap !important;
                    overflow-x: auto !important;
                    gap: 6px !important;
                    scrollbar-width: none !important;
                }
                #media-cockpit-overlay.coolwalk-active #sidebar-media-player.in-cockpit #deck-playlist-drawer > div:first-child > div:first-child {
                    flex-wrap: nowrap !important;
                    flex-shrink: 0 !important;
                }
                #media-cockpit-overlay.coolwalk-active #sidebar-media-player.in-cockpit #deck-playlist-filter-row {
                    display: flex !important;
                }
                #media-cockpit-overlay.coolwalk-active #sidebar-media-player.in-cockpit .deck-pl-tab-btn,
                #media-cockpit-overlay.coolwalk-active #sidebar-media-player.in-cockpit #deck-playlist-more-btn,
                #media-cockpit-overlay.coolwalk-active #sidebar-media-player.in-cockpit #deck-playlist-fav-only-btn {
                    border-radius: 9999px !important;
                    padding: 4px 10px !important;
                    font-size: 11px !important;
                    white-space: nowrap !important;
                    flex-shrink: 0 !important;
                }
                #media-cockpit-overlay.coolwalk-active:not(.coolwalk-light) #sidebar-media-player.in-cockpit #deck-playlist-more-btn,
                #media-cockpit-overlay.coolwalk-active:not(.coolwalk-light) #sidebar-media-player.in-cockpit #deck-playlist-fav-only-btn:not(.bg-amber-500),
                #media-cockpit-overlay.coolwalk-active:not(.coolwalk-light) #sidebar-media-player.in-cockpit .deck-pl-tab-btn:not(.accent-bg) {
                    background: rgba(255, 255, 255, 0.09) !important;
                    color: #e2e8f0 !important;
                    border: 1px solid rgba(255, 255, 255, 0.1) !important;
                }
                #media-cockpit-overlay.coolwalk-active #sidebar-media-player.in-cockpit #deck-playlist-fav-only-btn.bg-amber-500 {
                    background: #f59e0b !important;
                    color: #020617 !important;
                    border-color: transparent !important;
                }
                #media-cockpit-overlay.coolwalk-active #sidebar-media-player.in-cockpit .deck-pl-tab-btn.accent-bg {
                    background: #67e8f9 !important;
                    color: #020617 !important;
                }
                #media-cockpit-overlay.coolwalk-active #sidebar-media-player.in-cockpit #deck-playlist-count,
                #media-cockpit-overlay.coolwalk-active #sidebar-media-player.in-cockpit #deck-radio-state-label {
                    display: inline-block !important;
                    white-space: nowrap !important;
                    flex-shrink: 0 !important;
                }
                #media-cockpit-overlay.coolwalk-active:not(.coolwalk-light) #sidebar-media-player.in-cockpit #deck-playlist-count {
                    background: rgba(255, 255, 255, 0.09) !important;
                    color: #cbd5e1 !important;
                }
                #media-cockpit-overlay.coolwalk-active #sidebar-media-player.in-cockpit #deck-playlist-list {
                    flex-direction: column !important;
                    overflow-x: hidden !important;
                    overflow-y: auto !important;
                    flex: 1 1 0% !important;
                    min-height: 90px !important;
                    max-height: none !important;
                    gap: 6px !important;
                }
                #media-cockpit-overlay.coolwalk-active #sidebar-media-player.in-cockpit #deck-playlist-list > button {
                    border-radius: 16px !important;
                    padding: 8px 11px !important;
                    min-width: 0 !important;
                    width: 100% !important;
                }
                #media-cockpit-overlay.coolwalk-active:not(.coolwalk-light) #sidebar-media-player.in-cockpit #deck-playlist-list > button {
                    background: rgba(255, 255, 255, 0.06) !important;
                    color: #f1f5f9 !important;
                    border: 1px solid rgba(255, 255, 255, 0.09) !important;
                }
                #media-cockpit-overlay.coolwalk-active:not(.coolwalk-light) #sidebar-media-player.in-cockpit #deck-playlist-list > button.accent-bg {
                    background: rgba(103, 232, 249, 0.18) !important;
                    border-color: rgba(103, 232, 249, 0.55) !important;
                    color: #ffffff !important;
                }

                .cw-squiggle-anim {
                    animation: cwSquiggleMove 1.4s linear infinite;
                }
                @media (min-width: 560px) and (orientation: landscape), (min-width: 820px) {
                    #media-cockpit-overlay.coolwalk-active {
                        padding: 10px !important;
                    }
                    #media-cockpit-overlay.coolwalk-active .cockpit-main-split {
                        flex-direction: row !important;
                        align-items: stretch !important;
                        gap: 10px !important;
                    }
                    #media-cockpit-overlay.coolwalk-active #cw-rail {
                        order: 1 !important;
                        flex-direction: column !important;
                        flex: 0 0 68px !important;
                        width: 68px !important;
                        padding: 12px 6px !important;
                        border-radius: 26px !important;
                    }
                    #media-cockpit-overlay.coolwalk-active .cockpit-news-pane,
                    #media-cockpit-overlay.coolwalk-active.cw-deck-expanded .cockpit-news-pane {
                        display: flex !important;
                        order: 2 !important;
                        flex: 1 1 63% !important;
                    }
                    #media-cockpit-overlay.coolwalk-active .cockpit-player-pane,
                    #media-cockpit-overlay.coolwalk-active.cw-deck-expanded .cockpit-player-pane {
                        order: 3 !important;
                        flex: 0 0 36% !important;
                        min-width: 300px !important;
                        max-width: 460px !important;
                        max-height: none !important;
                        height: 100% !important;
                        justify-content: flex-start !important;
                        align-items: stretch !important;
                    }
                    #media-cockpit-overlay.coolwalk-active #cw-msg-card {
                        flex: 0 0 auto;
                    }
                    #media-cockpit-overlay.coolwalk-active #cw-media-card {
                        flex: 1 1 0% !important;
                        min-height: 210px;
                    }
                }
            `;
            document.head.appendChild(st);
        },

        mount() {
            const overlay = document.getElementById('media-cockpit-overlay');
            const split = overlay?.querySelector('.cockpit-main-split');
            const playerPane = overlay?.querySelector('.cockpit-player-pane');
            const playerSlot = document.getElementById('cockpit-player-slot');
            if (!overlay || !split || !playerPane || !playerSlot) return;

            this.injectStyles();
            overlay.classList.add('coolwalk-active');

            if (!document.getElementById('cw-rail')) {
                const rail = document.createElement('aside');
                rail.id = 'cw-rail';
                rail.setAttribute('aria-label', 'Barra Android Auto');
                rail.innerHTML = `
                    <div class="flex flex-row sm:flex-col items-center gap-1 text-center select-none">
                        <div class="flex items-center gap-1 text-[10px] text-emerald-400 font-bold">
                            <i class="fas fa-signal text-[9px]"></i>
                            <span id="cw-rail-bat">--%</span>
                        </div>
                        <div id="cw-rail-clock" class="text-xs font-black tabular-nums tracking-tight">--:--</div>
                    </div>

                    <div class="flex flex-row sm:flex-col items-center gap-2.5">
                        <button type="button" data-cw-view="nav" title="Navegação GPS 3D" class="cw-app-btn bg-gradient-to-br from-emerald-400 to-cyan-500 text-slate-950 shadow-lg">
                            <i class="fas fa-location-arrow text-lg"></i>
                        </button>
                        <button type="button" data-cw-view="channels" title="Rádios, Músicas & Favoritos" class="cw-app-btn bg-gradient-to-br from-green-500 to-emerald-600 text-white shadow-lg">
                            <i class="fas fa-music text-lg"></i>
                        </button>
                        <button type="button" data-cw-action="messenger" title="Mensagens & Ouvir DMs" class="cw-app-btn bg-gradient-to-br from-sky-500 to-blue-600 text-white shadow-lg">
                            <i class="fas fa-comment-dots text-lg"></i>
                            <span id="cw-rail-msg-badge" class="hidden absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-black flex items-center justify-center border-2 border-[#0c111d]">0</span>
                        </button>
                        <button type="button" data-cw-view="split" title="Painel de Notícias & Vídeos" class="cw-app-btn bg-gradient-to-br from-orange-500 to-rose-500 text-white shadow-lg">
                            <i class="fas fa-newspaper text-base"></i>
                        </button>
                    </div>

                    <div class="flex flex-row sm:flex-col items-center gap-1.5">
                        <button type="button" data-cw-view="search" title="Busca Unificada (Música, Rádio, TV)" class="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-white/10 hover:bg-white/20 text-cyan-300 flex items-center justify-center transition">
                            <i class="fas fa-wand-magic-sparkles text-sm"></i>
                        </button>
                        <button type="button" id="cw-rail-fs-btn" data-cw-action="fullscreen" title="Tela Cheia (ocultar barra do navegador)" class="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-white/10 hover:bg-white/20 text-emerald-300 flex items-center justify-center transition">
                            <i id="cw-rail-fs-icon" class="fas fa-expand text-xs"></i>
                        </button>
                        <button type="button" data-cw-action="drawer" title="Menu de Apps & Controles" class="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition">
                            <i class="fas fa-th text-sm"></i>
                        </button>
                        <button type="button" id="cw-rail-exit-btn" data-cw-action="exit" title="Voltar para a Société" class="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-rose-500/20 hover:bg-rose-500 text-rose-300 hover:text-white border border-rose-400/30 flex items-center justify-center transition">
                            <i class="fas fa-arrow-left text-xs"></i>
                        </button>
                    </div>
                `;
                split.insertBefore(rail, split.firstChild);
            }

            if (!document.getElementById('cw-right-stack')) {
                const stack = document.createElement('div');
                stack.id = 'cw-right-stack';
                stack.innerHTML = `
                    <!-- Card Superior: Messenger / Notificação com TTS e Resposta Rápida -->
                    <section id="cw-msg-card" class="cw-card p-3.5 flex flex-col gap-2.5 shadow-xl">
                        <div class="flex items-center justify-between gap-2.5">
                            <div class="flex items-center gap-2.5 min-w-0">
                                <div id="cw-msg-avatar-wrap" class="relative shrink-0">
                                    <img id="cw-msg-avatar" src="https://placehold.co/48x48/0ea5e9/FFFFFF?text=M" alt="" class="w-10 h-10 rounded-full object-cover bg-slate-800 border border-white/15">
                                    <span class="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-sky-500 text-white text-[8px] flex items-center justify-center border border-slate-950"><i class="fas fa-comment"></i></span>
                                </div>
                                <div class="min-w-0">
                                    <div id="cw-msg-title" class="text-sm font-extrabold truncate">Société Messenger</div>
                                    <div id="cw-msg-sub" class="text-xs opacity-70 truncate">Sem mensagens pendentes</div>
                                </div>
                            </div>
                            <span id="cw-msg-count" class="w-6 h-6 rounded-full bg-indigo-300/90 text-slate-950 text-xs font-black flex items-center justify-center shrink-0">0</span>
                        </div>
                        <div class="grid grid-cols-2 gap-2">
                            <button id="cw-msg-play-btn" type="button" class="h-11 rounded-full bg-indigo-200 hover:bg-indigo-100 text-slate-950 font-black text-sm flex items-center justify-center gap-1.5 transition shadow">
                                <i class="fas fa-play text-xs"></i><span id="cw-msg-play-lbl">Ouvir</span>
                            </button>
                            <button id="cw-msg-reply-btn" type="button" class="h-11 rounded-full bg-white/12 hover:bg-white/20 font-bold text-sm flex items-center justify-center gap-1.5 transition">
                                <i class="fas fa-reply text-xs"></i><span id="cw-msg-reply-lbl">Responder</span>
                            </button>
                        </div>
                        <div id="cw-quick-replies" class="hidden flex-wrap gap-1.5 pt-1 border-t border-white/10"></div>
                    </section>

                    <!-- Card Inferior: Media Player Material You equilibrado com capa nítida e glow suave -->
                    <section id="cw-media-card" class="cw-card flex flex-col justify-between p-4 shadow-2xl text-white">
                        <div id="cw-media-bg" class="absolute inset-0 bg-cover bg-center scale-125 blur-3xl opacity-25 pointer-events-none transition-all duration-500" style="background-image:linear-gradient(135deg,#0f766e,#1e3a8a);"></div>
                        <div class="absolute inset-0 bg-gradient-to-b from-slate-900/75 via-slate-950/82 to-slate-950/96 pointer-events-none"></div>

                        <div class="relative z-10 flex items-center justify-between gap-2">
                            <div class="flex items-center gap-2 min-w-0">
                                <span id="cw-media-source-icon" class="w-6 h-6 rounded-full bg-emerald-400/20 text-emerald-300 flex items-center justify-center text-xs shrink-0"><i class="fas fa-broadcast-tower"></i></span>
                                <span id="cw-media-source-lbl" class="text-[11px] font-bold uppercase tracking-wider text-slate-200/85 truncate">Société AMP</span>
                            </div>
                            <div class="flex items-center gap-1.5 shrink-0">
                                <button id="cw-media-fav-btn" type="button" title="Favoritar música ou rádio" class="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-slate-200 flex items-center justify-center transition">
                                    <i class="far fa-star text-xs"></i>
                                </button>
                                <button id="cw-media-expand-btn" type="button" title="Abrir controles completos (EQ, DTS, Fila, Volume)" class="px-2.5 h-8 rounded-full bg-white/10 hover:bg-white/20 text-slate-100 text-[10px] font-bold flex items-center gap-1 transition">
                                    <i class="fas fa-sliders-h text-[10px]"></i><span>EQ/Fila</span>
                                </button>
                            </div>
                        </div>

                        <div class="relative z-10 my-auto py-3 flex items-center gap-3.5">
                            <div class="relative w-16 h-16 sm:w-20 sm:h-20 rounded-2xl overflow-hidden bg-gradient-to-br from-emerald-500/30 to-cyan-500/30 border border-white/15 shadow-xl shrink-0 flex items-center justify-center">
                                <i class="fas fa-music text-xl text-cyan-300/80"></i>
                                <img id="cw-media-cover" src="" alt="" referrerpolicy="no-referrer" class="hidden absolute inset-0 w-full h-full object-cover">
                            </div>
                            <div class="min-w-0 flex-1">
                                <div id="cw-media-title" class="text-base sm:text-lg font-black leading-tight line-clamp-2 drop-shadow">Selecione uma rádio ou música</div>
                                <div id="cw-media-artist" class="text-xs text-slate-300/85 truncate mt-1">Toque em Mídia ou Buscar para começar</div>
                            </div>
                        </div>

                        <div class="relative z-10 space-y-3">
                            <!-- Barra de progresso ondulada Material 3 -->
                            <div class="flex items-center gap-2">
                                <div class="relative flex-1 h-3 overflow-hidden flex items-center">
                                    <svg id="cw-squiggle-svg" class="h-3 w-[160%] shrink-0 text-cyan-300" viewBox="0 0 240 12" fill="none" preserveAspectRatio="none">
                                        <path d="M0 6 Q 6 1, 12 6 T 24 6 T 36 6 T 48 6 T 60 6 T 72 6 T 84 6 T 96 6 T 108 6 T 120 6 T 132 6 T 144 6 T 156 6 T 168 6 T 180 6 T 192 6 T 204 6 T 216 6 T 228 6 T 240 6"
                                              stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>
                                    </svg>
                                </div>
                                <span id="cw-media-time" class="text-[10px] font-mono font-bold text-slate-200/80 tabular-nums shrink-0">AO VIVO</span>
                            </div>

                            <div class="flex items-center justify-between gap-2">
                                <button id="cw-media-play-btn" type="button" title="Reproduzir / Pausar" class="h-12 px-7 rounded-2xl bg-cyan-300 hover:bg-cyan-200 text-slate-950 font-black text-base flex items-center justify-center shadow-lg transition">
                                    <i id="cw-media-play-icon" class="fas fa-play"></i>
                                </button>
                                <div class="flex items-center gap-1.5">
                                    <button id="cw-media-prev-btn" type="button" title="Anterior" class="w-11 h-11 rounded-full bg-white/12 hover:bg-white/25 text-white flex items-center justify-center transition">
                                        <i class="fas fa-step-backward text-sm"></i>
                                    </button>
                                    <button id="cw-media-next-btn" type="button" title="Próxima" class="w-11 h-11 rounded-full bg-white/12 hover:bg-white/25 text-white flex items-center justify-center transition">
                                        <i class="fas fa-step-forward text-sm"></i>
                                    </button>
                                </div>
                            </div>
                        </div>
                    </section>
                `;
                playerPane.insertBefore(stack, playerSlot);

                // Botão para recolher o player completo de volta para o card Coolwalk
                const collapseBar = document.createElement('div');
                collapseBar.id = 'cw-deck-collapse-bar';
                collapseBar.className = 'hidden mb-1.5 flex items-center justify-between gap-2 px-3.5 py-2 rounded-2xl text-xs font-bold shrink-0';
                collapseBar.innerHTML = `
                    <span class="flex items-center gap-2 min-w-0">
                        <span class="w-6 h-6 rounded-full bg-cyan-400/20 text-cyan-300 flex items-center justify-center shrink-0"><i class="fas fa-sliders-h text-[10px]"></i></span>
                        <span class="truncate font-extrabold tracking-tight">Controles Avançados · EQ & Fila</span>
                    </span>
                    <button id="cw-deck-collapse-btn" type="button" class="px-3.5 py-1.5 rounded-full bg-cyan-300 hover:bg-cyan-200 text-slate-950 font-black text-[11px] flex items-center gap-1.5 shadow transition shrink-0">
                        <i class="fas fa-chevron-left text-[9px]"></i><span>Voltar ao Card</span>
                    </button>
                `;
                playerSlot.insertBefore(collapseBar, playerSlot.firstChild);
            }

            if (!document.getElementById('cw-drawer-overlay')) {
                const drawer = document.createElement('div');
                drawer.id = 'cw-drawer-overlay';
                drawer.className = 'hidden absolute inset-0 z-[520] bg-slate-950/85 backdrop-blur-xl flex items-center justify-center p-4';
                drawer.innerHTML = `
                    <div class="w-full max-w-lg rounded-3xl bg-slate-900/95 border border-white/15 p-5 shadow-2xl space-y-4 text-white">
                        <div class="flex items-center justify-between">
                            <div class="flex items-center gap-2.5">
                                <img src="/assets/societe-logo.png" alt="Société" class="w-6 h-6 object-contain">
                                <span class="text-base font-black tracking-tight">Central Android Auto · Société</span>
                            </div>
                            <button type="button" data-cw-drawer="close" class="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center"><i class="fas fa-times"></i></button>
                        </div>
                        <div class="grid grid-cols-3 sm:grid-cols-4 gap-3">
                            <button type="button" data-cw-drawer="nav" class="flex flex-col items-center gap-1.5 p-3 rounded-2xl bg-white/5 hover:bg-white/12 transition">
                                <span class="w-12 h-12 rounded-full bg-gradient-to-br from-emerald-400 to-cyan-500 text-slate-950 flex items-center justify-center text-lg"><i class="fas fa-location-arrow"></i></span>
                                <span class="text-xs font-bold">GPS 3D</span>
                            </button>
                            <button type="button" data-cw-drawer="channels" class="flex flex-col items-center gap-1.5 p-3 rounded-2xl bg-white/5 hover:bg-white/12 transition">
                                <span class="w-12 h-12 rounded-full bg-gradient-to-br from-green-500 to-emerald-600 text-white flex items-center justify-center text-lg"><i class="fas fa-broadcast-tower"></i></span>
                                <span class="text-xs font-bold">Rádios & TV</span>
                            </button>
                            <button type="button" data-cw-drawer="search" class="flex flex-col items-center gap-1.5 p-3 rounded-2xl bg-white/5 hover:bg-white/12 transition">
                                <span class="w-12 h-12 rounded-full bg-gradient-to-br from-violet-500 to-indigo-600 text-white flex items-center justify-center text-lg"><i class="fas fa-search"></i></span>
                                <span class="text-xs font-bold">Buscar</span>
                            </button>
                            <button type="button" data-cw-drawer="lyrics" class="flex flex-col items-center gap-1.5 p-3 rounded-2xl bg-white/5 hover:bg-white/12 transition">
                                <span class="w-12 h-12 rounded-full bg-gradient-to-br from-pink-500 to-rose-600 text-white flex items-center justify-center text-lg"><i class="fas fa-align-left"></i></span>
                                <span class="text-xs font-bold">Letras</span>
                            </button>
                            <button type="button" data-cw-drawer="split" class="flex flex-col items-center gap-1.5 p-3 rounded-2xl bg-white/5 hover:bg-white/12 transition">
                                <span class="w-12 h-12 rounded-full bg-gradient-to-br from-orange-500 to-amber-600 text-white flex items-center justify-center text-lg"><i class="fas fa-newspaper"></i></span>
                                <span class="text-xs font-bold">Notícias</span>
                            </button>
                            <button type="button" data-cw-drawer="expand" class="flex flex-col items-center gap-1.5 p-3 rounded-2xl bg-white/5 hover:bg-white/12 transition">
                                <span class="w-12 h-12 rounded-full bg-gradient-to-br from-cyan-500 to-sky-600 text-white flex items-center justify-center text-lg"><i class="fas fa-sliders-h"></i></span>
                                <span class="text-xs font-bold">EQ & Fila</span>
                            </button>
                            <button type="button" data-cw-drawer="theme" class="flex flex-col items-center gap-1.5 p-3 rounded-2xl bg-white/5 hover:bg-white/12 transition">
                                <span class="w-12 h-12 rounded-full bg-slate-700 text-amber-300 flex items-center justify-center text-lg"><i class="fas fa-circle-half-stroke"></i></span>
                                <span class="text-xs font-bold">Dia / Noite</span>
                            </button>
                            <button type="button" data-cw-drawer="fullscreen" class="flex flex-col items-center gap-1.5 p-3 rounded-2xl bg-emerald-500/15 hover:bg-emerald-500/30 text-emerald-300 transition">
                                <span class="w-12 h-12 rounded-full bg-emerald-500 text-slate-950 flex items-center justify-center text-lg"><i class="fas fa-expand"></i></span>
                                <span class="text-xs font-bold">Tela Cheia</span>
                            </button>
                            <button type="button" data-cw-drawer="exit" class="flex flex-col items-center gap-1.5 p-3 rounded-2xl bg-rose-500/15 hover:bg-rose-500/30 text-rose-300 transition">
                                <span class="w-12 h-12 rounded-full bg-rose-500 text-white flex items-center justify-center text-lg"><i class="fas fa-compress"></i></span>
                                <span class="text-xs font-bold">Minimizar</span>
                            </button>
                        </div>
                    </div>
                `;
                overlay.appendChild(drawer);
            }

            if (!this.mounted) {
                this.mounted = true;
                this.bindEvents();
                this.initBattery();
            }
            this.syncAll();
            this.enhanceNewsHero();
        },

        initBattery() {
            if (!navigator.getBattery) return;
            navigator.getBattery().then((b) => {
                const up = () => {
                    this.batteryPct = Math.round((b.level || 0) * 100);
                    this.batteryCharging = !!b.charging;
                    this.syncClockAndBattery();
                };
                up();
                b.addEventListener('levelchange', up);
                b.addEventListener('chargingchange', up);
            }).catch(() => {});
        },

        setExpandedDeck(expanded) {
            this.expandedDeck = !!expanded;
            const overlay = document.getElementById('media-cockpit-overlay');
            const bar = document.getElementById('cw-deck-collapse-bar');
            overlay?.classList.toggle('cw-deck-expanded', this.expandedDeck);
            bar?.classList.toggle('hidden', !this.expandedDeck);
            setTimeout(() => { try { window.CockpitNav?.glMap?.resize(); window.CockpitNav?.map?.invalidateSize(); } catch {} }, 120);
        },

        isFullscreen() {
            return !!(document.fullscreenElement || document.webkitFullscreenElement);
        },

        requestNativeFullscreen() {
            const overlay = document.getElementById('media-cockpit-overlay');
            const target = overlay || document.documentElement;
            if (!target || this.isFullscreen()) return;
            try {
                if (target.requestFullscreen) {
                    const p = target.requestFullscreen({ navigationUI: 'hide' });
                    if (p && p.catch) p.catch(() => {
                        try { document.documentElement.requestFullscreen?.({ navigationUI: 'hide' })?.catch?.(() => {}); } catch {}
                    });
                } else if (target.webkitRequestFullscreen) {
                    target.webkitRequestFullscreen();
                } else if (document.documentElement.webkitRequestFullscreen) {
                    document.documentElement.webkitRequestFullscreen();
                }
            } catch {}
        },

        exitNativeFullscreen() {
            try {
                if (document.fullscreenElement && document.exitFullscreen) {
                    document.exitFullscreen().catch(() => {});
                } else if (document.webkitFullscreenElement && document.webkitExitFullscreen) {
                    document.webkitExitFullscreen();
                }
            } catch {}
        },

        toggleFullscreen() {
            if (this.isFullscreen()) this.exitNativeFullscreen();
            else this.requestNativeFullscreen();
            setTimeout(() => this.syncFullscreenIcon(), 180);
        },

        syncFullscreenIcon() {
            const ic = document.getElementById('cw-rail-fs-icon');
            if (ic) ic.className = `fas ${this.isFullscreen() ? 'fa-compress' : 'fa-expand'} text-xs`;
        },

        toggleDrawer(force) {
            this.drawerOpen = typeof force === 'boolean' ? force : !this.drawerOpen;
            document.getElementById('cw-drawer-overlay')?.classList.toggle('hidden', !this.drawerOpen);
        },

        speakPt(text) {
            if (!text || !('speechSynthesis' in window)) return;
            try {
                window.speechSynthesis.cancel();
                const u = new SpeechSynthesisUtterance(String(text).slice(0, 260));
                u.lang = 'pt-BR';
                u.rate = 1.05;
                window.speechSynthesis.speak(u);
            } catch {}
        },

        readLatestMessage() {
            try {
                const mySub = window.GoogleAuth?.user?.sub || '';
                const raw = JSON.parse(localStorage.getItem('societe_messenger_dms_v1') || '{}');
                let latest = null;
                let unread = 0;
                Object.entries(raw || {}).forEach(([peerId, msgs]) => {
                    if (!Array.isArray(msgs)) return;
                    msgs.forEach((m) => {
                        if (!m || !m.text) return;
                        if (m.fromId && mySub && m.fromId !== mySub) unread++;
                        if (!latest || (Number(m.time) || 0) > (Number(latest.time) || 0)) {
                            latest = { ...m, peerId };
                        }
                    });
                });
                if (latest) return { ...latest, unread: Math.min(99, unread || 1) };
            } catch {}
            return null;
        },

        syncClockAndBattery() {
            const now = new Date();
            const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
            const ck = document.getElementById('cw-rail-clock');
            if (ck) ck.textContent = hhmm;
            const bat = document.getElementById('cw-rail-bat');
            if (bat) bat.textContent = this.batteryPct !== null ? `${this.batteryPct}%` : (navigator.onLine ? '4G' : 'OFF');
        },

        syncRailActive() {
            const mode = window.MediaDeck?.cockpitViewMode || 'split';
            document.querySelectorAll('#cw-rail [data-cw-view]').forEach((b) => {
                b.classList.toggle('cw-active', b.dataset.cwView === mode);
            });
        },

        syncMessageCard() {
            const msg = this.readLatestMessage();
            this.lastMsg = msg;
            const titleEl = document.getElementById('cw-msg-title');
            const subEl = document.getElementById('cw-msg-sub');
            const cntEl = document.getElementById('cw-msg-count');
            const avEl = document.getElementById('cw-msg-avatar');
            const badgeEl = document.getElementById('cw-rail-msg-badge');
            const playLbl = document.getElementById('cw-msg-play-lbl');
            const replyLbl = document.getElementById('cw-msg-reply-lbl');

            if (msg) {
                const name = msg.author || msg.fromName || 'Mensagem';
                if (titleEl) titleEl.textContent = name;
                if (subEl) subEl.textContent = msg.text;
                if (cntEl) { cntEl.textContent = String(msg.unread || 1); cntEl.classList.remove('hidden'); }
                if (badgeEl) { badgeEl.textContent = String(msg.unread || 1); badgeEl.classList.remove('hidden'); }
                if (avEl) avEl.src = msg.avatar || `https://placehold.co/48x48/0ea5e9/FFFFFF?text=${encodeURIComponent(name[0] || 'M')}`;
                if (playLbl) playLbl.textContent = 'Ouvir';
                if (replyLbl) replyLbl.textContent = 'Responder';
            } else {
                if (titleEl) titleEl.textContent = 'Société Messenger';
                if (subEl) subEl.textContent = 'Sem novas DMs · Toque para ouvir notícias';
                if (cntEl) cntEl.classList.add('hidden');
                if (badgeEl) badgeEl.classList.add('hidden');
                if (playLbl) playLbl.textContent = 'Ouvir Feed';
                if (replyLbl) replyLbl.textContent = 'Abrir Chat';
            }
        },

        syncMediaCard() {
            const tr = window.AppState?.currentAudioTrack;
            const mode = window.AppState?.mediaDeckMode;
            const isTv = mode === 'tv';

            // Se estiver em TV ao Vivo com vídeo, expande o slot automaticamente para mostrar o vídeo
            if (isTv && !this.expandedDeck) {
                this.setExpandedDeck(true);
            }

            const titleEl = document.getElementById('cw-media-title');
            const artistEl = document.getElementById('cw-media-artist');
            const bgEl = document.getElementById('cw-media-bg');
            const srcLbl = document.getElementById('cw-media-source-lbl');
            const timeEl = document.getElementById('cw-media-time');
            const playIcon = document.getElementById('cw-media-play-icon');
            const squiggle = document.getElementById('cw-squiggle-svg');
            const favBtn = document.getElementById('cw-media-fav-btn');

            const stationText = document.getElementById('deck-radio-station')?.textContent?.trim();
            const subText = document.getElementById('deck-radio-subtitle')?.textContent?.trim();
            const deckTime = document.getElementById('deck-radio-time')?.textContent?.trim();

            if (titleEl) titleEl.textContent = tr?.title || stationText || 'Selecione uma rádio ou música';
            if (artistEl) artistEl.textContent = tr?.artist || subText || 'Toque em Mídia ou Buscar';
            if (srcLbl) srcLbl.textContent = tr?.sourceLabel || (tr?.isLive === false ? 'Música' : 'Rádio FM · Ao Vivo');
            if (timeEl) timeEl.textContent = tr?.isLive === false ? (deckTime || '00:00') : 'AO VIVO';

            const coverEl = document.getElementById('cw-media-cover');
            const deckCover = document.getElementById('deck-radio-cover')?.getAttribute('src') || '';
            const coverSrc = tr?.cover || (deckCover && !deckCover.includes('placehold.co') ? deckCover : '');
            if (coverEl) {
                if (coverSrc) {
                    coverEl.src = coverSrc;
                    coverEl.classList.remove('hidden');
                    coverEl.onerror = () => coverEl.classList.add('hidden');
                } else {
                    coverEl.classList.add('hidden');
                }
            }
            if (bgEl && coverSrc) {
                bgEl.style.backgroundImage = `url("${coverSrc.replace(/"/g, '')}")`;
            }

            const audioEl = document.getElementById('global-audio-player');
            const dspEl = document.getElementById('global-audio-dsp');
            const playing = typeof window.MediaDeck?.isMediaPlaying === 'function'
                ? window.MediaDeck.isMediaPlaying()
                : (!!((audioEl && !audioEl.paused && (audioEl.currentSrc || audioEl.src)) ||
                      (dspEl && !dspEl.paused && (dspEl.currentSrc || dspEl.src))) ||
                   document.getElementById('deck-radio-state-icon')?.classList.contains('fa-play'));
            if (playIcon) playIcon.className = `fas ${playing ? 'fa-pause' : 'fa-play'}`;
            if (squiggle) squiggle.classList.toggle('cw-squiggle-anim', playing);

            if (favBtn && tr && window.SocieteFav) {
                const kind = tr.isLive === false ? 'tracks' : 'radios';
                const key = String(tr.id || tr.url || '');
                const on = key && window.SocieteFav.isFav(kind, key);
                favBtn.classList.toggle('text-amber-400', on);
                favBtn.innerHTML = `<i class="${on ? 'fas' : 'far'} fa-star text-xs"></i>`;
            }
        },

        enhanceNewsHero() {
            const box = document.getElementById('cockpit-news-card-box');
            const hero = document.getElementById('cockpit-news-hero');
            if (!box || !hero) return;

            const iframe = hero.querySelector('iframe');
            const video = hero.querySelector('video');
            const heroImg = hero.querySelector('.cockpit-hero-media img');
            const posterSrc = heroImg?.getAttribute('src') || video?.getAttribute('poster') || '';
            const rawVid = video?.dataset?.cwOrigSrc || video?.getAttribute('src') || '';
            const rawEmb = iframe?.dataset?.cwOrigSrc || iframe?.getAttribute('src') || '';
            const videoSrc = rawVid && rawVid !== 'about:blank' ? rawVid : '';
            const embedSrc = rawEmb && rawEmb !== 'about:blank' ? rawEmb : '';
            if (iframe && embedSrc) iframe.dataset.cwOrigSrc = embedSrc;
            if (video && videoSrc) video.dataset.cwOrigSrc = videoSrc;
            const mediaKey = `${videoSrc}|${embedSrc}|${posterSrc}`;

            let bgLayer = box.querySelector('.cw-news-bg-layer');
            if (!bgLayer) {
                bgLayer = document.createElement('div');
                bgLayer.className = 'cw-news-bg-layer';
                bgLayer.innerHTML = `<div class="cw-news-bg-fallback" style="position:absolute;inset:0;background:radial-gradient(circle at 75% 25%, rgba(16,185,129,0.28), rgba(15,23,42,0.96) 65%);"></div><img alt="" referrerpolicy="no-referrer" class="hidden"><div class="cw-news-video-slot" style="position:absolute;inset:0;"></div><div class="cw-news-bg-scrim" style="z-index:2;"></div>`;
                box.insertBefore(bgLayer, box.firstChild);
            }

            if (bgLayer.dataset.mediaKey !== mediaKey) {
                bgLayer.dataset.mediaKey = mediaKey;
                const bgImg = bgLayer.querySelector('img');
                const fbBg = bgLayer.querySelector('.cw-news-bg-fallback');
                const vSlot = bgLayer.querySelector('.cw-news-video-slot');

                // 1) Miniatura/poster sempre por baixo para nunca mostrar tela preta enquanto o vídeo carrega
                if (posterSrc && bgImg) {
                    bgImg.src = posterSrc;
                    bgImg.classList.remove('hidden');
                    if (fbBg) fbBg.classList.add('hidden');
                    bgImg.onerror = () => {
                        bgImg.classList.add('hidden');
                        if (fbBg) fbBg.classList.remove('hidden');
                    };
                } else if (bgImg) {
                    bgImg.classList.add('hidden');
                    if (fbBg) fbBg.classList.remove('hidden');
                }

                // 2) Autoplay Full-Bleed real para <video> nativo e <iframe> (YouTube / Dailymotion)
                if (vSlot) {
                    vSlot.innerHTML = '';
                    if (videoSrc) {
                        const v = document.createElement('video');
                        v.src = videoSrc;
                        if (posterSrc) v.poster = posterSrc;
                        v.autoplay = true;
                        v.muted = true;
                        v.loop = true;
                        v.playsInline = true;
                        v.setAttribute('muted', '');
                        v.setAttribute('playsinline', '');
                        vSlot.appendChild(v);
                        v.play?.().catch(() => {});
                    } else if (embedSrc) {
                        const fr = document.createElement('iframe');
                        fr.src = embedSrc;
                        fr.title = 'Vídeo em destaque';
                        fr.allow = 'autoplay; encrypted-media; picture-in-picture';
                        fr.referrerPolicy = 'no-referrer-when-downgrade';
                        fr.allow = 'autoplay; fullscreen; encrypted-media; picture-in-picture';
                        fr.style.opacity = '1';
                        vSlot.appendChild(fr);
                    }
                }
            }

            // Remove o iframe/video duplicado oculto de dentro de .cockpit-hero-media para economizar banda e CPU
            if (iframe) iframe.src = 'about:blank';
            if (video) { try { video.pause(); } catch {} }

            box.classList.add('cw-news-fullbleed');
            let watchBtn = box.querySelector('#cw-watch-video-btn');
            const linkBtn = document.getElementById('cockpit-news-link');
            if ((embedSrc || videoSrc) && linkBtn && linkBtn.parentElement) {
                if (!watchBtn) {
                    watchBtn = document.createElement('a');
                    watchBtn.id = 'cw-watch-video-btn';
                    watchBtn.target = '_blank';
                    watchBtn.rel = 'noopener noreferrer';
                    watchBtn.className = 'px-3.5 py-2 min-h-[42px] rounded-xl lg:rounded-2xl bg-rose-500/90 hover:bg-rose-500 text-white text-[11px] lg:text-xs font-extrabold flex items-center gap-1.5 shadow-sm transition';
                    watchBtn.innerHTML = '<i class="fas fa-volume-up text-[10px]"></i><span>Abrir com Som</span>';
                    linkBtn.parentElement.insertBefore(watchBtn, linkBtn);
                }
                watchBtn.href = linkBtn.getAttribute('href') || embedSrc || videoSrc;
                watchBtn.classList.remove('hidden');
            } else if (watchBtn) {
                watchBtn.classList.add('hidden');
            }
        },

        syncAll() {
            this.syncClockAndBattery();
            this.syncRailActive();
            this.syncMessageCard();
            this.syncMediaCard();
        },

        startSyncLoop() {
            clearInterval(this.syncTimer);
            this.syncAll();
            this.syncTimer = setInterval(() => {
                if (window.MediaDeck?.isCockpitOpen) this.syncAll();
                else clearInterval(this.syncTimer);
            }, 1000);
        },

        bindEvents() {
            const overlay = document.getElementById('media-cockpit-overlay');
            if (!overlay) return;

            const onViewportChange = () => {
                this.syncFullscreenIcon();
                setTimeout(() => {
                    try {
                        window.CockpitNav?.glMap?.resize();
                        window.CockpitNav?.map?.invalidateSize();
                        window.MediaDeck?.syncYtPortalRect?.();
                    } catch {}
                }, 180);
            };
            document.addEventListener('fullscreenchange', onViewportChange);
            document.addEventListener('webkitfullscreenchange', onViewportChange);
            window.addEventListener('orientationchange', onViewportChange);

            overlay.addEventListener('click', (e) => {
                const railView = e.target.closest('#cw-rail [data-cw-view]');
                if (railView) {
                    const v = railView.dataset.cwView;
                    window.MediaDeck?.setCockpitViewMode?.(v);
                    this.syncRailActive();
                    return;
                }
                const railAct = e.target.closest('#cw-rail [data-cw-action]');
                if (railAct) {
                    const act = railAct.dataset.cwAction;
                    if (act === 'drawer') this.toggleDrawer();
                    else if (act === 'fullscreen') this.toggleFullscreen();
                    else if (act === 'exit') window.MediaDeck?.exitCockpit?.();
                    else if (act === 'messenger') {
                        if (this.lastMsg) {
                            this.speakPt(`Mensagem de ${this.lastMsg.author || 'contato'}: ${this.lastMsg.text}`);
                            toast('Lendo última mensagem em voz alta...', 'info');
                        } else {
                            window.MediaDeck?.exitCockpit?.();
                            window.switchTab?.('chat');
                        }
                    }
                    return;
                }
                const drBtn = e.target.closest('[data-cw-drawer]');
                if (drBtn) {
                    const act = drBtn.dataset.cwDrawer;
                    this.toggleDrawer(false);
                    if (act === 'close') return;
                    if (act === 'exit') window.MediaDeck?.exitCockpit?.();
                    else if (act === 'fullscreen') this.toggleFullscreen();
                    else if (act === 'exit') window.MediaDeck?.exitCockpit?.();
                    else if (act === 'expand') this.setExpandedDeck(!this.expandedDeck);
                    else if (act === 'theme') {
                        this.lightMode = !this.lightMode;
                        overlay.classList.toggle('coolwalk-light', this.lightMode);
                        window.CockpitNav?.applyTileTheme?.();
                    } else {
                        window.MediaDeck?.setCockpitViewMode?.(act);
                        this.syncRailActive();
                    }
                    return;
                }
                if (e.target.closest('#cw-media-expand-btn')) {
                    this.setExpandedDeck(true);
                    return;
                }
                if (e.target.closest('#cw-deck-collapse-btn')) {
                    this.setExpandedDeck(false);
                    return;
                }
                if (e.target.closest('#cw-media-play-btn')) {
                    const md = window.MediaDeck;
                    const audioEl = document.getElementById('global-audio-player');
                    const dspEl = document.getElementById('global-audio-dsp');
                    const playing = typeof md?.isMediaPlaying === 'function'
                        ? md.isMediaPlaying()
                        : !!((audioEl && !audioEl.paused && (audioEl.currentSrc || audioEl.src)) ||
                             (dspEl && !dspEl.paused && (dspEl.currentSrc || dspEl.src)));
                    if (playing) {
                        if (md?.unifiedPause) md.unifiedPause();
                        else document.getElementById('deck-pause-btn')?.click();
                    } else {
                        if (md?.unifiedPlay) {
                            if (!window.AppState?.mediaDeckMode) md.openStandbyDock?.();
                            md.unifiedPlay();
                        } else {
                            document.getElementById('deck-play-btn')?.click();
                        }
                    }
                    this.syncMediaCard();
                    setTimeout(() => this.syncMediaCard(), 150);
                    return;
                }
                if (e.target.closest('#cw-media-prev-btn')) {
                    document.getElementById('deck-prev-btn')?.click();
                    setTimeout(() => this.syncMediaCard(), 200);
                    return;
                }
                if (e.target.closest('#cw-media-next-btn')) {
                    document.getElementById('deck-next-btn')?.click();
                    setTimeout(() => this.syncMediaCard(), 200);
                    return;
                }
                if (e.target.closest('#cw-media-fav-btn')) {
                    document.getElementById('deck-now-fav-btn')?.click();
                    setTimeout(() => this.syncMediaCard(), 150);
                    return;
                }
                if (e.target.closest('#cw-msg-play-btn')) {
                    if (this.lastMsg) {
                        this.speakPt(`Mensagem de ${this.lastMsg.author || 'contato'}: ${this.lastMsg.text}`);
                    } else {
                        document.getElementById('cockpit-tts-btn')?.click();
                    }
                    return;
                }
                if (e.target.closest('#cw-msg-reply-btn')) {
                    const box = document.getElementById('cw-quick-replies');
                    if (this.lastMsg && box) {
                        this.replyOpen = !this.replyOpen;
                        box.classList.toggle('hidden', !this.replyOpen);
                        box.classList.toggle('flex', this.replyOpen);
                        if (this.replyOpen) {
                            box.innerHTML = QUICK_REPLIES.map((txt) =>
                                `<button type="button" data-cw-send-reply="${esc(txt)}" class="px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-cyan-400 hover:text-slate-950 text-[11px] font-bold transition">${esc(txt)}</button>`
                            ).join('');
                        }
                    } else {
                        window.MediaDeck?.exitCockpit?.();
                        window.switchTab?.('chat');
                    }
                    return;
                }
                const sendRep = e.target.closest('[data-cw-send-reply]');
                if (sendRep && this.lastMsg) {
                    const text = sendRep.dataset.cwSendReply;
                    try {
                        if (window.SocieteMessenger?.sendMessage && this.lastMsg.peerId) {
                            window.SocieteMessenger.sendMessage(`dm:${this.lastMsg.peerId}`, text);
                        }
                    } catch {}
                    toast(`Resposta enviada: "${text}"`, 'success');
                    this.replyOpen = false;
                    const box = document.getElementById('cw-quick-replies');
                    box?.classList.add('hidden');
                    box?.classList.remove('flex');
                }
            });
        },

        hookMediaDeck() {
            const md = window.MediaDeck;
            if (!md || md._coolwalkHooked) return;
            md._coolwalkHooked = true;

            const origEnter = md.enterCockpit?.bind(md);
            if (origEnter) {
                md.enterCockpit = (...args) => {
                    const res = origEnter(...args);
                    this.mount();
                    this.startSyncLoop();
                    const isTouchOrSmall = (window.matchMedia?.('(pointer: coarse)')?.matches) || Math.min(window.innerWidth, window.innerHeight) <= 900;
                    if (isTouchOrSmall && !navigator.webdriver) {
                        this.requestNativeFullscreen();
                    }
                    this.syncFullscreenIcon();
                    return res;
                };
            }
            const origSetView = md.setCockpitViewMode?.bind(md);
            if (origSetView) {
                md.setCockpitViewMode = (...args) => {
                    const res = origSetView(...args);
                    this.syncRailActive();
                    return res;
                };
            }
            const origRenderNews = md.renderCockpitNews?.bind(md);
            if (origRenderNews) {
                md.renderCockpitNews = (...args) => {
                    const res = origRenderNews(...args);
                    this.enhanceNewsHero();
                    return res;
                };
            }
            const origExit = md.exitCockpit?.bind(md);
            if (origExit) {
                md.exitCockpit = (...args) => {
                    this.toggleDrawer(false);
                    clearInterval(this.syncTimer);
                    this.exitNativeFullscreen();
                    return origExit(...args);
                };
            }
        }
    };

    window.CockpitCoolwalk = Coolwalk;
    const boot = () => {
        Coolwalk.hookMediaDeck();
        setTimeout(() => Coolwalk.hookMediaDeck(), 800);
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
})();
