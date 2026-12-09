(function () {
    'use strict';

    const STORAGE_KEY = 'societe_player_road_mode_v1';
    const MODES = ['auto', 'road', 'quality'];
    const BACKOFF_DELAYS = [1500, 3000, 6000, 10000];

    const PlayerResilience = {
        mode: (() => {
            try {
                const v = localStorage.getItem(STORAGE_KEY);
                return MODES.includes(v) ? v : 'auto';
            } catch (_) {
                return 'auto';
            }
        })(),
        statusText: '',
        waitingForNetwork: false,
        audioRetryCount: 0,
        _audioRetryTimer: null,
        _stallTimer: null,
        _ytWatchdogTimer: null,
        _prefetchedUrls: new Set(),
        _lastStatusTime: 0,
        _deckRef: null,
        _stateRef: null,
        _installed: false,

        getMode() {
            return this.mode;
        },

        setMode(nextMode) {
            this.mode = MODES.includes(nextMode) ? nextMode : 'auto';
            try { localStorage.setItem(STORAGE_KEY, this.mode); } catch (_) {}
            this.applyLiveAdaptation();
            this.updateUiBadges();
            return this.mode;
        },

        cycleMode() {
            const idx = MODES.indexOf(this.mode);
            const next = MODES[(idx + 1) % MODES.length];
            this.setMode(next);
            const labels = {
                auto: 'Modo Adaptativo Automático (3G/4G/Wi-Fi)',
                road: 'Modo Estrada ON (Buffer 45s + Baixo Consumo + Auto-Reconexão)',
                quality: 'Alta Qualidade (Sem limite de banda)'
            };
            try { window.showToast?.(labels[next], 'info'); } catch (_) {}
            return next;
        },

        getConnectionInfo() {
            const online = typeof navigator !== 'undefined' ? navigator.onLine !== false : true;
            const conn = typeof navigator !== 'undefined'
                ? (navigator.connection || navigator.mozConnection || navigator.webkitConnection || null)
                : null;
            const effectiveType = conn?.effectiveType || '';
            const downlink = typeof conn?.downlink === 'number' ? conn.downlink : null;
            const rtt = typeof conn?.rtt === 'number' ? conn.rtt : null;
            const saveData = Boolean(conn?.saveData);

            let lowBandwidth = false;
            if (this.mode === 'road') {
                lowBandwidth = true;
            } else if (this.mode === 'quality') {
                lowBandwidth = !online;
            } else {
                lowBandwidth = !online
                    || saveData
                    || ['slow-2g', '2g', '3g'].includes(effectiveType)
                    || (downlink !== null && downlink > 0 && downlink < 2.2)
                    || (rtt !== null && rtt > 380);
            }

            let netBadge = effectiveType ? effectiveType.toUpperCase() : (online ? 'REDE' : 'OFFLINE');
            if (this.mode === 'road') netBadge = effectiveType ? `${effectiveType.toUpperCase()}·ESTRADA` : 'ESTRADA';
            else if (this.mode === 'quality') netBadge = effectiveType ? `${effectiveType.toUpperCase()}·HQ` : 'ALTA';

            return { online, effectiveType, downlink, rtt, saveData, lowBandwidth, netBadge };
        },

        isLowBandwidth() {
            return this.getConnectionInfo().lowBandwidth;
        },

        getBufferTargetSec(kind = 'radio') {
            if (this.isLowBandwidth()) return kind === 'tv' ? 36 : 45;
            return kind === 'tv' ? 20 : 25;
        },

        getHlsConfig(kind = 'radio') {
            const low = this.isLowBandwidth();
            if (low) {
                return {
                    enableWorker: true,
                    lowLatencyMode: false,
                    maxBufferLength: kind === 'tv' ? 36 : 45,
                    maxMaxBufferLength: kind === 'tv' ? 75 : 90,
                    backBufferLength: 15,
                    maxBufferHole: 1.5,
                    nudgeMaxRetry: 8,
                    manifestLoadingTimeOut: 18000,
                    manifestLoadingMaxRetry: 4,
                    manifestLoadingRetryDelay: 1500,
                    levelLoadingTimeOut: 16000,
                    levelLoadingMaxRetry: 4,
                    fragLoadingTimeOut: 22000,
                    fragLoadingMaxRetry: 6,
                    fragLoadingRetryDelay: 1500,
                    startLevel: 0,
                    capLevelToPlayerSize: true,
                    abrEwmaDefaultEstimate: 360000,
                    abrBandWidthFactor: 0.72,
                    abrBandWidthUpFactor: 0.55
                };
            }
            return {
                enableWorker: true,
                lowLatencyMode: false,
                maxBufferLength: kind === 'tv' ? 22 : 28,
                maxMaxBufferLength: kind === 'tv' ? 45 : 60,
                backBufferLength: 12,
                manifestLoadingTimeOut: 12000,
                manifestLoadingMaxRetry: 3,
                fragLoadingTimeOut: 14000,
                fragLoadingMaxRetry: 4,
                capLevelToPlayerSize: true
            };
        },

        attachHlsRecovery(hls, kind = 'radio', callbacks = {}) {
            if (!hls || typeof window.Hls === 'undefined') return;
            let netRetries = 0;
            let mediaRetries = 0;
            let retryTimer = null;

            hls.on(window.Hls.Events.MANIFEST_PARSED, () => {
                netRetries = 0;
                mediaRetries = 0;
                this.waitingForNetwork = false;
                this.setTransientStatus('');
                if (kind === 'tv' && this.isLowBandwidth() && Array.isArray(hls.levels) && hls.levels.length > 1) {
                    // Trava em qualidade leve (<= 480p ou menor nível) quando em movimento / 3G
                    let capIdx = 0;
                    for (let i = 0; i < hls.levels.length; i++) {
                        if ((hls.levels[i]?.height || 0) <= 480) capIdx = i;
                    }
                    hls.autoLevelCapping = capIdx;
                    hls.nextLevel = 0;
                } else {
                    hls.autoLevelCapping = -1;
                }
            });

            hls.on(window.Hls.Events.FRAG_BUFFERED, () => {
                netRetries = 0;
                mediaRetries = 0;
                if (this.waitingForNetwork || this.statusText) {
                    this.waitingForNetwork = false;
                    this.setTransientStatus('');
                }
            });

            hls.on(window.Hls.Events.ERROR, (_, data) => {
                if (!data || !data.fatal) return;

                if (data.type === window.Hls.ErrorTypes.NETWORK_ERROR) {
                    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
                        this.waitingForNetwork = true;
                        this.setTransientStatus('Sem sinal · Aguardando...');
                        callbacks.onWaitingNetwork?.();
                        return;
                    }
                    if (netRetries < 3) {
                        netRetries++;
                        const delay = BACKOFF_DELAYS[netRetries - 1] || 3000;
                        this.setTransientStatus(`Reconectando (${netRetries}/3)...`);
                        callbacks.onRecovering?.(netRetries);
                        clearTimeout(retryTimer);
                        retryTimer = setTimeout(() => {
                            try { hls.startLoad(); } catch (_) {}
                        }, delay);
                        return;
                    }
                }

                if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR && mediaRetries < 2) {
                    mediaRetries++;
                    this.setTransientStatus(`Recuperando áudio (${mediaRetries}/2)...`);
                    try {
                        if (mediaRetries === 2 && typeof hls.swapAudioCodec === 'function') {
                            hls.swapAudioCodec();
                        }
                        hls.recoverMediaError();
                        return;
                    } catch (_) {}
                }

                clearTimeout(retryTimer);
                this.setTransientStatus('');
                callbacks.onFatalExhausted?.(data);
            });

            hls.__cleanupResilience = () => clearTimeout(retryTimer);
        },

        withCacheBuster(url) {
            if (!url) return url;
            try {
                const u = new URL(url, window.location.href);
                u.searchParams.set('__rt', String(Date.now()));
                return u.toString();
            } catch (_) {
                const sep = url.includes('?') ? '&' : '?';
                return `${url}${sep}__rt=${Date.now()}`;
            }
        },

        clearAudioTimers() {
            if (this._audioRetryTimer) {
                clearTimeout(this._audioRetryTimer);
                this._audioRetryTimer = null;
            }
            if (this._stallTimer) {
                clearTimeout(this._stallTimer);
                this._stallTimer = null;
            }
        },

        resetAudioRetries() {
            this.clearAudioTimers();
            this.audioRetryCount = 0;
            this.waitingForNetwork = false;
            this.setTransientStatus('');
        },

        scheduleStallCheck(el, onStallTimeout) {
            if (this._stallTimer) clearTimeout(this._stallTimer);
            const startTime = Number(el?.currentTime || 0);
            this._stallTimer = setTimeout(() => {
                const deck = this._deckRef;
                if (!deck || deck._userPausedIntent || deck.activeAudioEngine !== 'audio') return;
                const activeEl = deck.getActiveAudioEl?.();
                if (!activeEl || activeEl !== el || activeEl.paused) return;
                const nowTime = Number(activeEl.currentTime || 0);
                // Se ficou > 5.5s travado em readyState <= 2 sem avançar playback
                if (activeEl.readyState <= 2 && Math.abs(nowTime - startTime) < 0.15) {
                    onStallTimeout?.();
                }
            }, 5500);
        },

        attemptAudioReconnect(track, el, onOk, onGiveUp) {
            const deck = this._deckRef;
            if (!deck || !track || !track.url || deck._userPausedIntent) return false;
            if (typeof navigator !== 'undefined' && navigator.onLine === false) {
                this.waitingForNetwork = true;
                this.setTransientStatus('Sem sinal · Aguardando...');
                deck.updateTransportButtons?.('loading');
                return true;
            }
            if (this.audioRetryCount >= BACKOFF_DELAYS.length) {
                this.resetAudioRetries();
                onGiveUp?.();
                return false;
            }
            const delay = BACKOFF_DELAYS[this.audioRetryCount];
            this.audioRetryCount++;
            this.setTransientStatus(`Reconectando (${this.audioRetryCount}/${BACKOFF_DELAYS.length})...`);
            deck.updateTransportButtons?.('loading');

            clearTimeout(this._audioRetryTimer);
            const tokenAtSchedule = deck._radioPlayToken;
            this._audioRetryTimer = setTimeout(() => {
                if (deck._radioPlayToken !== tokenAtSchedule || deck._userPausedIntent) return;
                if (typeof navigator !== 'undefined' && navigator.onLine === false) {
                    this.waitingForNetwork = true;
                    this.setTransientStatus('Sem sinal · Aguardando...');
                    return;
                }
                const target = deck.getActiveAudioEl?.() || el;
                if (!target) return;
                const prevTime = track.isLive === false && Number.isFinite(target.currentTime) ? target.currentTime : 0;
                const srcUrl = track.isLive === false ? track.url : this.withCacheBuster(track.url);
                try {
                    target.src = srcUrl;
                    target.load();
                    if (prevTime > 0) {
                        const seekRestore = () => {
                            try { target.currentTime = prevTime; } catch (_) {}
                            target.removeEventListener('loadedmetadata', seekRestore);
                        };
                        target.addEventListener('loadedmetadata', seekRestore, { once: true });
                    }
                    target.play().then(() => {
                        this.resetAudioRetries();
                        onOk?.();
                    }).catch(() => {
                        this.attemptAudioReconnect(track, target, onOk, onGiveUp);
                    });
                } catch (_) {
                    this.attemptAudioReconnect(track, target, onOk, onGiveUp);
                }
            }, delay);
            return true;
        },

        pickPreferredRadioStreams(stations = []) {
            if (!Array.isArray(stations) || stations.length < 2) return stations;
            if (!this.isLowBandwidth()) return stations;
            // Em movimento / rede lenta, prioriza streams MP3/AAC entre 32–128 kbps com menor taxa de queda
            return [...stations].sort((a, b) => {
                const score = (s) => {
                    const br = Number(s?.bitrate) || 128;
                    const codec = String(s?.codec || '').toUpperCase();
                    let pts = 0;
                    if (br > 0 && br <= 96) pts += 40;
                    else if (br > 96 && br <= 128) pts += 25;
                    else if (br > 192) pts -= 25;
                    if (codec.includes('AAC') || codec.includes('MP3')) pts += 12;
                    if (codec.includes('FLAC') || codec.includes('OGG')) pts -= 15;
                    return pts;
                };
                return score(b) - score(a);
            });
        },

        prefetchAudioUrl(url) {
            if (!url || typeof url !== 'string' || !/^https?:\/\//i.test(url)) return;
            if (this._prefetchedUrls.has(url) || url.includes('.m3u8')) return;
            if (this.getConnectionInfo().saveData) return; // respeita Economia de Dados estrita do SO
            this._prefetchedUrls.add(url);
            if (this._prefetchedUrls.size > 20) {
                const first = this._prefetchedUrls.values().next().value;
                this._prefetchedUrls.delete(first);
            }
            try {
                const audio = document.createElement('audio');
                audio.preload = 'metadata';
                audio.src = url;
            } catch (_) {}
        },

        startYtWatchdog() {
            this.stopYtWatchdog();
            let lastTime = -1;
            let frozenTicks = 0;
            this._ytWatchdogTimer = setInterval(() => {
                const deck = this._deckRef;
                if (!deck || deck.activeAudioEngine !== 'youtube-iframe' || deck._userPausedIntent) return;
                const p = deck.ytPlayer;
                if (!p || typeof p.getPlayerState !== 'function') return;

                let st = -1;
                try { st = p.getPlayerState(); } catch (_) { return; }

                // 5 = CUED (autoplay bloqueado após carga), 3 = BUFFERING
                if (st === 5 && !deck._userPausedIntent) {
                    try { p.playVideo(); } catch (_) {}
                    return;
                }
                if (st === 3) {
                    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
                        this.waitingForNetwork = true;
                        this.setTransientStatus('Sem sinal · YT aguardando');
                        return;
                    }
                    const cur = Number(p.getCurrentTime?.() || 0);
                    if (Math.abs(cur - lastTime) < 0.2) {
                        frozenTicks++;
                        if (frozenTicks >= 4) { // ~12s travado no buffering
                            frozenTicks = 0;
                            this.setTransientStatus('Destravando YouTube...');
                            try {
                                if (this.isLowBandwidth() && !deck.ytVideoVisible) {
                                    p.setPlaybackQuality?.('small');
                                }
                                p.seekTo?.(Math.max(0, cur), true);
                                p.playVideo?.();
                            } catch (_) {}
                        }
                    } else {
                        frozenTicks = 0;
                        lastTime = cur;
                    }
                } else if (st === 1) {
                    frozenTicks = 0;
                    lastTime = Number(p.getCurrentTime?.() || 0);
                    if (this.waitingForNetwork || this.statusText) {
                        this.waitingForNetwork = false;
                        this.setTransientStatus('');
                    }
                }
            }, 3000);
        },

        stopYtWatchdog() {
            if (this._ytWatchdogTimer) {
                clearInterval(this._ytWatchdogTimer);
                this._ytWatchdogTimer = null;
            }
        },

        applyLiveAdaptation() {
            const deck = this._deckRef;
            const st = this._stateRef;
            if (!deck || !st) return;
            const low = this.isLowBandwidth();

            // Ajusta qualidade do YouTube ativo em tempo real sem interromper áudio
            if (deck.activeAudioEngine === 'youtube-iframe' && deck.ytPlayer) {
                try {
                    const q = (low && !deck.ytVideoVisible) ? 'small' : 'default';
                    deck.ytPlayer.setPlaybackQuality?.(q);
                } catch (_) {}
            }

            // Ajusta capping de nível da TV HLS ativa em tempo real
            if (st.mediaDeckMode === 'tv' && st.hls && Array.isArray(st.hls.levels) && st.hls.levels.length > 1) {
                if (low) {
                    let capIdx = 0;
                    for (let i = 0; i < st.hls.levels.length; i++) {
                        if ((st.hls.levels[i]?.height || 0) <= 480) capIdx = i;
                    }
                    st.hls.autoLevelCapping = capIdx;
                } else {
                    st.hls.autoLevelCapping = -1;
                }
            }
            deck.renderStatsForNerds?.();
        },

        setTransientStatus(text) {
            this.statusText = text || '';
            this.updateUiBadges();
        },

        updateUiBadges() {
            const info = this.getConnectionInfo();
            const isRoadActive = this.mode === 'road' || (this.mode === 'auto' && info.lowBandwidth);
            const pillText = this.statusText
                ? this.statusText
                : `${info.netBadge} · Buffer ${this.getBufferTargetSec(this._stateRef?.mediaDeckMode === 'tv' ? 'tv' : 'radio')}s`;

            ['deck-net-pill', 'mp-net-pill'].forEach(id => {
                const el = document.getElementById(id);
                if (!el) return;
                el.textContent = pillText;
                el.classList.toggle('text-amber-400', Boolean(this.statusText) || this.waitingForNetwork);
                el.classList.toggle('text-emerald-400', !this.statusText && !this.waitingForNetwork && !isRoadActive);
                el.classList.toggle('text-cyan-400', !this.statusText && !this.waitingForNetwork && isRoadActive);
            });

            [
                { id: 'deck-road-btn', compact: true },
                { id: 'mp-road-btn', compact: false },
                { id: 'cockpit-road-btn', compact: false }
            ].forEach(({ id, compact }) => {
                const btn = document.getElementById(id);
                if (!btn) return;
                const active = this.mode === 'road' || (this.mode === 'auto' && info.lowBandwidth);
                btn.classList.toggle('accent-bg', this.mode === 'road');
                btn.classList.toggle('text-white', this.mode === 'road');
                btn.classList.toggle('winamp-btn-active', this.mode === 'road' || (this.mode === 'auto' && info.lowBandwidth));
                const sp = btn.querySelector('span');
                if (sp) {
                    if (this.mode === 'road') sp.textContent = compact ? 'Estrada' : 'Estrada ON';
                    else if (this.mode === 'quality') sp.textContent = compact ? 'HQ' : 'Alta Qual.';
                    else sp.textContent = info.lowBandwidth ? (compact ? 'Auto·3G' : 'Estrada Auto') : (compact ? 'Auto' : 'Rede Auto');
                }
                btn.title = `Modo de Conexão: ${this.mode.toUpperCase()} (${info.netBadge}) — clique para alternar Auto / Estrada / Alta`;
            });
        },

        install(MediaDeck, AppState) {
            if (this._installed) return;
            this._installed = true;
            this._deckRef = MediaDeck;
            this._stateRef = AppState;

            const resumeOnSignalReturn = () => {
                this.waitingForNetwork = false;
                this.setTransientStatus('');
                if (!MediaDeck || !AppState || MediaDeck._userPausedIntent) return;
                if (AppState.mediaDeckMode === 'radio' && AppState.currentAudioTrack) {
                    if (MediaDeck.activeAudioEngine === 'youtube-iframe') {
                        try {
                            const st = MediaDeck.ytPlayer?.getPlayerState?.();
                            if (st !== 1) MediaDeck.ytPlayer?.playVideo?.();
                        } catch (_) {}
                    } else {
                        const el = MediaDeck.getActiveAudioEl?.();
                        if (el && el.paused) {
                            this.audioRetryCount = 0;
                            MediaDeck.playRadio(AppState.currentAudioTrack);
                        }
                    }
                } else if (AppState.mediaDeckMode === 'tv' && AppState.currentChannel && AppState.hls) {
                    try { AppState.hls.startLoad(); } catch (_) {}
                }
            };

            window.addEventListener('online', resumeOnSignalReturn);
            window.addEventListener('offline', () => {
                this.waitingForNetwork = true;
                this.setTransientStatus('Sem sinal · Aguardando...');
                this.updateUiBadges();
            });

            const conn = typeof navigator !== 'undefined'
                ? (navigator.connection || navigator.mozConnection || navigator.webkitConnection || null)
                : null;
            conn?.addEventListener?.('change', () => {
                this.applyLiveAdaptation();
                this.updateUiBadges();
            });

            document.addEventListener('visibilitychange', () => {
                if (document.visibilityState === 'visible' && !MediaDeck._userPausedIntent) {
                    if (MediaDeck.activeAudioEngine === 'youtube-iframe' && AppState.mediaDeckMode === 'radio') {
                        try {
                            const st = MediaDeck.ytPlayer?.getPlayerState?.();
                            if (st === 5 || st === 2) MediaDeck.ytPlayer?.playVideo?.();
                        } catch (_) {}
                    }
                }
            });

            this.updateUiBadges();
        }
    };

    window.PlayerResilience = PlayerResilience;
})();
