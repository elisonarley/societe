/* =====================================================================
 * SOCIÉTÉ COCKPIT NAV — GPS, Rota OSRM, Radares OSM/MapaRadar & P2P
 * 100% Client-Side + APIs Abertas sem Chave (Photon, OSRM, Overpass, GunDB)
 * ===================================================================== */
(function () {
    'use strict';

    const CUSTOM_RADARS_KEY = 'societe_nav_custom_radars_v1';
    const OVERPASS_CACHE_KEY = 'societe_nav_osm_cache_v1';
    const NAV_PREFS_KEY = 'societe_nav_prefs_v1';

    const OVERPASS_MIRRORS = [
        'https://overpass-api.de/api/interpreter',
        'https://overpass.kumi.systems/api/interpreter',
        'https://maps.mail.ru/osm/tools/overpass/api/interpreter'
    ];

    const esc = (v) => (typeof window.escapeHtml === 'function'
        ? window.escapeHtml(String(v ?? ''))
        : String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));

    const toast = (msg, type = 'info') => {
        if (typeof window.showToast === 'function') window.showToast(msg, type);
    };

    const toRad = (d) => (d * Math.PI) / 180;
    const toDeg = (r) => (r * 180) / Math.PI;

    function haversineMeters(lat1, lon1, lat2, lon2) {
        const R = 6371000;
        const dLat = toRad(lat2 - lat1);
        const dLon = toRad(lon2 - lon1);
        const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
        return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    }

    function calcBearing(lat1, lon1, lat2, lon2) {
        const y = Math.sin(toRad(lon2 - lon1)) * Math.cos(toRad(lat2));
        const x = Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) - Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lon2 - lon1));
        return (toDeg(Math.atan2(y, x)) + 360) % 360;
    }

    function angleDiff(a, b) {
        const d = Math.abs((a - b + 540) % 360 - 180);
        return d;
    }

    function fmtDist(m) {
        if (!Number.isFinite(m)) return '--';
        if (m < 1000) return `${Math.round(m)} m`;
        return `${(m / 1000).toFixed(m >= 10000 ? 0 : 1)} km`;
    }

    function fmtDuration(sec) {
        if (!Number.isFinite(sec) || sec <= 0) return '--';
        const mins = Math.round(sec / 60);
        if (mins < 60) return `${mins} min`;
        const h = Math.floor(mins / 60);
        const m = mins % 60;
        return `${h}h ${m < 10 ? '0' : ''}${m}m`;
    }

    async function fetchJsonSafe(url, opts = {}, ms = 9000) {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), ms);
        try {
            const res = await fetch(url, { ...opts, signal: ctrl.signal });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return await res.json();
        } finally {
            clearTimeout(t);
        }
    }

    const CockpitNav = {
        map: null,
        glMap: null,
        glReady: false,
        glCarMarker: null,
        glPoiMarkers: { osm: [], custom: [], p2p: [], route: [] },
        engine: 'none',
        is3d: true,
        batteryPct: null,
        tileLayer: null,
        lastThemeDark: null,
        initialized: false,
        bound: false,
        watchId: null,
        autoFollow: true,
        voiceEnabled: true,
        coneOnlyEnabled: true,

        currentPos: { lat: -23.5505, lon: -46.6333, speedKmh: 0, heading: null, ts: 0, real: false },
        prevPosForSpeed: null,
        manualSpeedLimit: 0, // 0 = Auto (OSM maxspeed / radar), >0 = override km/h
        currentRoadLimit: null,
        currentRoadName: '',

        routeLayer: null,
        carMarker: null,
        destMarker: null,
        activeRoute: null, // { destLat, destLon, destName, coords, steps, stepIdx }
        announcedSteps: new Set(),

        osmLayer: null,
        customLayer: null,
        p2pLayer: null,
        osmFeatures: [],
        customRadars: [],
        p2pAlerts: new Map(), // id -> alert
        p2pSubscribedCells: new Set(),

        lastOverpassFetch: { lat: null, lon: null, ts: 0, real: false },
        lastAlertKey: '',
        lastAlertTs: 0,
        lastSpeedBeepTs: 0,
        searchTimer: null,

        loadPrefs() {
            try {
                const p = JSON.parse(localStorage.getItem(NAV_PREFS_KEY) || '{}');
                if (typeof p.voiceEnabled === 'boolean') this.voiceEnabled = p.voiceEnabled;
                if (typeof p.coneOnlyEnabled === 'boolean') this.coneOnlyEnabled = p.coneOnlyEnabled;
                if (Number.isFinite(p.manualSpeedLimit)) this.manualSpeedLimit = p.manualSpeedLimit;
            } catch {}
            try {
                const c = JSON.parse(localStorage.getItem(CUSTOM_RADARS_KEY) || '[]');
                if (Array.isArray(c)) this.customRadars = c;
            } catch {}
        },

        savePrefs() {
            try {
                localStorage.setItem(NAV_PREFS_KEY, JSON.stringify({
                    voiceEnabled: this.voiceEnabled,
                    coneOnlyEnabled: this.coneOnlyEnabled,
                    manualSpeedLimit: this.manualSpeedLimit
                }));
            } catch {}
        },

        saveCustomRadars() {
            try {
                localStorage.setItem(CUSTOM_RADARS_KEY, JSON.stringify(this.customRadars.slice(0, 5000)));
            } catch {
                toast('Lista grande demais para o cache local; mantendo apenas os primeiros 5000 pontos.', 'warning');
            }
        },

        playBeep(freq = 880, count = 2) {
            try {
                const Ctx = window.AudioContext || window.webkitAudioContext;
                if (!Ctx) return;
                if (!this._audioCtx) this._audioCtx = new Ctx();
                const ctx = this._audioCtx;
                if (ctx.state === 'suspended') ctx.resume();
                for (let i = 0; i < count; i++) {
                    const osc = ctx.createOscillator();
                    const gain = ctx.createGain();
                    const start = ctx.currentTime + i * 0.22;
                    osc.type = 'sine';
                    osc.frequency.setValueAtTime(freq, start);
                    gain.gain.setValueAtTime(0.08, start);
                    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.16);
                    osc.connect(gain);
                    gain.connect(ctx.destination);
                    osc.start(start);
                    osc.stop(start + 0.17);
                }
            } catch {}
        },

        speak(text) {
            if (!this.voiceEnabled || !text || !('speechSynthesis' in window)) return;
            try {
                window.speechSynthesis.cancel();
                const u = new SpeechSynthesisUtterance(text);
                u.lang = 'pt-BR';
                u.rate = 1.06;
                window.speechSynthesis.speak(u);
            } catch {}
        },

        isDarkTheme() {
            const ov = document.getElementById('media-cockpit-overlay');
            if (ov && ov.classList.contains('coolwalk-active')) {
                return !ov.classList.contains('coolwalk-light');
            }
            return document.documentElement.classList.contains('dark');
        },

        canUseWebGL() {
            if (typeof maplibregl === 'undefined') return false;
            try {
                const c = document.createElement('canvas');
                const opts = { failIfMajorPerformanceCaveat: true };
                return !!(window.WebGLRenderingContext && (c.getContext('webgl2', opts) || c.getContext('webgl', opts)));
            } catch {
                return false;
            }
        },

        buildCarSvgHtml(rotDeg = 0, perspective = true) {
            if (perspective) {
                return `<div class="nav-car-3d" style="width:46px;height:46px;display:flex;align-items:center;justify-content:center;transform:rotate(${rotDeg}deg);transition:transform 0.35s ease;filter:drop-shadow(0 8px 10px rgba(0,0,0,.65));">
                    <svg viewBox="0 0 64 64" width="44" height="44" aria-hidden="true">
                        <ellipse cx="32" cy="36" rx="17" ry="22" fill="rgba(0,229,255,0.22)"/>
                        <rect x="17" y="10" width="30" height="44" rx="11" fill="#f8fafc" stroke="#0f172a" stroke-width="2.2"/>
                        <path d="M21 20 Q32 14 43 20 L41 30 Q32 27 23 30 Z" fill="#38bdf8" stroke="#0f172a" stroke-width="1.4"/>
                        <path d="M23 38 Q32 41 41 38 L42 46 Q32 49 22 46 Z" fill="#1e293b"/>
                        <rect x="20" y="11" width="6" height="3" rx="1.5" fill="#fef08a"/>
                        <rect x="38" y="11" width="6" height="3" rx="1.5" fill="#fef08a"/>
                        <rect x="20" y="50" width="7" height="3" rx="1.5" fill="#ef4444"/>
                        <rect x="37" y="50" width="7" height="3" rx="1.5" fill="#ef4444"/>
                    </svg>
                </div>`;
            }
            return `<div style="width:34px;height:34px;border-radius:9999px;background:rgba(0,229,255,0.22);display:flex;align-items:center;justify-content:center;border:2px solid #00e5ff;box-shadow:0 4px 12px rgba(0,0,0,.35);transform:rotate(${rotDeg}deg);transition:transform 0.3s ease;">
                <i class="fas fa-location-arrow" style="color:#00e5ff;font-size:14px;transform:rotate(-45deg);"></i>
            </div>`;
        },

        applyGlAutomotiveStyle() {
            const m = this.glMap;
            if (!m || !this.glReady) return;
            const dark = this.isDarkTheme();
            try {
                const style = m.getStyle();
                const layers = style?.layers || [];
                const setPaint = (id, prop, val) => { try { m.setPaintProperty(id, prop, val); } catch {} };

                for (const l of layers) {
                    const id = String(l.id || '').toLowerCase();
                    if (l.type === 'background') {
                        setPaint(l.id, 'background-color', dark ? '#0b1424' : '#e8eef5');
                    } else if (l.type === 'fill') {
                        if (id.includes('water')) setPaint(l.id, 'fill-color', dark ? '#08263d' : '#a8d5f7');
                        else if (id.includes('park') || id.includes('grass') || id.includes('wood') || id.includes('green') || id.includes('landuse')) {
                            setPaint(l.id, 'fill-color', dark ? '#0d2b2e' : '#cfead6');
                        } else if (id.includes('building')) {
                            setPaint(l.id, 'fill-color', dark ? '#17263f' : '#cbd5e1');
                        } else if (id.includes('landcover') || id.includes('residential')) {
                            setPaint(l.id, 'fill-color', dark ? '#0f1c31' : '#e2e8f0');
                        }
                    } else if (l.type === 'line') {
                        if (id.includes('motorway') || id.includes('trunk') || id.includes('highway')) {
                            setPaint(l.id, 'line-color', dark ? (id.includes('casing') ? '#09111f' : '#2a4166') : (id.includes('casing') ? '#cbd5e1' : '#ffffff'));
                        } else if (id.includes('road') || id.includes('street') || id.includes('primary') || id.includes('secondary') || id.includes('tertiary') || id.includes('minor')) {
                            setPaint(l.id, 'line-color', dark ? (id.includes('casing') ? '#0a1220' : '#243652') : (id.includes('casing') ? '#cbd5e1' : '#f8fafc'));
                        } else if (id.includes('water')) {
                            setPaint(l.id, 'line-color', dark ? '#0a3352' : '#93c5fd');
                        }
                    } else if (l.type === 'fill-extrusion') {
                        setPaint(l.id, 'fill-extrusion-color', dark ? '#1b2c4a' : '#cbd5e1');
                        setPaint(l.id, 'fill-extrusion-opacity', dark ? 0.88 : 0.72);
                    } else if (l.type === 'symbol') {
                        setPaint(l.id, 'text-color', dark ? '#cbd5e1' : '#1e293b');
                        setPaint(l.id, 'text-halo-color', dark ? '#09111f' : '#ffffff');
                    }
                }

                // Garante camada de prédios 3D extrudados caso o estilo não tenha uma ativa
                const has3d = layers.some((l) => l.type === 'fill-extrusion');
                const bldLayer = layers.find((l) => l['source-layer'] === 'building');
                if (!has3d && bldLayer && !m.getLayer('societe-3d-buildings')) {
                    m.addLayer({
                        id: 'societe-3d-buildings',
                        source: bldLayer.source,
                        'source-layer': 'building',
                        type: 'fill-extrusion',
                        minzoom: 14,
                        paint: {
                            'fill-extrusion-color': dark ? '#1b2c4a' : '#cbd5e1',
                            'fill-extrusion-height': ['coalesce', ['get', 'render_height'], ['get', 'height'], 14],
                            'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], ['get', 'min_height'], 0],
                            'fill-extrusion-opacity': dark ? 0.86 : 0.72
                        }
                    });
                }

                // Camadas da rota neon ciano estilo Android Auto
                if (!m.getSource('societe-route')) {
                    m.addSource('societe-route', {
                        type: 'geojson',
                        data: { type: 'FeatureCollection', features: [] }
                    });
                }
                if (!m.getLayer('societe-route-glow')) {
                    m.addLayer({
                        id: 'societe-route-glow',
                        type: 'line',
                        source: 'societe-route',
                        layout: { 'line-join': 'round', 'line-cap': 'round' },
                        paint: { 'line-color': '#00e5ff', 'line-width': 16, 'line-opacity': 0.24, 'line-blur': 6 }
                    });
                }
                if (!m.getLayer('societe-route-casing')) {
                    m.addLayer({
                        id: 'societe-route-casing',
                        type: 'line',
                        source: 'societe-route',
                        layout: { 'line-join': 'round', 'line-cap': 'round' },
                        paint: { 'line-color': '#03435e', 'line-width': 11, 'line-opacity': 0.95 }
                    });
                }
                if (!m.getLayer('societe-route-line')) {
                    m.addLayer({
                        id: 'societe-route-line',
                        type: 'line',
                        source: 'societe-route',
                        layout: { 'line-join': 'round', 'line-cap': 'round' },
                        paint: { 'line-color': '#00e5ff', 'line-width': 7, 'line-opacity': 0.98 }
                    });
                }
            } catch {}
        },

        ensureAndroidAutoOverlays() {
            const wrap = document.querySelector('.cockpit-nav-map-wrap');
            if (!wrap || wrap.dataset.aaOverlays === '1') return;
            wrap.dataset.aaOverlays = '1';

            // Botões flutuantes laterais estilo Android Auto (esquerda do mapa)
            const leftRail = document.createElement('div');
            leftRail.id = 'nav-aa-left-controls';
            leftRail.className = 'absolute left-2.5 top-2.5 z-[460] flex flex-col gap-1.5 pointer-events-auto';
            leftRail.innerHTML = `
                <button type="button" data-aa-nav="voice" title="Voz / Mudo" class="w-9 h-9 rounded-full bg-slate-950/85 hover:bg-slate-800 text-white border border-white/15 shadow-lg flex items-center justify-center transition">
                    <i class="fas fa-volume-up text-xs text-emerald-400"></i>
                </button>
                <button type="button" data-aa-nav="3d" title="Alternar câmera 3D / 2D" class="w-9 h-9 rounded-full bg-slate-950/85 hover:bg-slate-800 text-cyan-300 border border-cyan-400/35 shadow-lg flex items-center justify-center text-[10px] font-black transition">
                    3D
                </button>
                <button type="button" data-aa-nav="report" title="Reportar radar/perigo P2P" class="w-9 h-9 rounded-full bg-slate-950/85 hover:bg-slate-800 text-amber-400 border border-white/15 shadow-lg flex items-center justify-center transition">
                    <i class="fas fa-exclamation-triangle text-xs"></i>
                </button>
                <div class="mt-1 flex flex-col rounded-full bg-slate-950/85 border border-white/15 shadow-lg overflow-hidden">
                    <button type="button" data-aa-nav="zoom-in" title="Aproximar" class="w-9 h-8 hover:bg-white/10 text-white flex items-center justify-center text-xs font-bold transition">+</button>
                    <div class="h-px bg-white/15"></div>
                    <button type="button" data-aa-nav="zoom-out" title="Afastar" class="w-9 h-8 hover:bg-white/10 text-white flex items-center justify-center text-xs font-bold transition">−</button>
                </div>
            `;
            wrap.appendChild(leftRail);

            // Banner verde flutuante de próxima manobra (topo esquerdo ao lado dos botões)
            const topBanner = document.createElement('div');
            topBanner.id = 'nav-aa-turn-card';
            topBanner.className = 'hidden absolute top-2.5 left-14 right-3 sm:right-auto sm:min-w-[220px] sm:max-w-[320px] z-[460] rounded-2xl text-white border border-emerald-300/30 shadow-2xl px-3.5 py-2 backdrop-blur-md pointer-events-auto';
            topBanner.style.background = 'rgba(13, 110, 67, 0.95)';
            wrap.appendChild(topBanner);

            // Card escuro de ETA e ações rápidas na base esquerda (estilo Android Auto)
            const etaCard = document.createElement('div');
            etaCard.id = 'nav-aa-eta-card';
            etaCard.className = 'hidden absolute bottom-3 left-14 z-[460] rounded-3xl text-white border border-white/15 shadow-2xl px-3.5 py-2 backdrop-blur-md min-w-[205px] max-w-[280px] pointer-events-auto';
            etaCard.style.background = 'rgba(9, 14, 24, 0.94)';
            wrap.appendChild(etaCard);

            leftRail.addEventListener('click', (e) => {
                const btn = e.target.closest('[data-aa-nav]');
                if (!btn) return;
                const act = btn.dataset.aaNav;
                if (act === 'voice') {
                    this.voiceEnabled = !this.voiceEnabled;
                    this.savePrefs();
                    this.syncControlButtons();
                } else if (act === '3d') {
                    this.toggle3dMode();
                } else if (act === 'report') {
                    this.reportP2pAlert('radar_movel');
                } else if (act === 'zoom-in') {
                    if (this.glMap) this.glMap.zoomIn({ duration: 250 });
                    else this.map?.zoomIn();
                } else if (act === 'zoom-out') {
                    if (this.glMap) this.glMap.zoomOut({ duration: 250 });
                    else this.map?.zoomOut();
                }
            });

            if (navigator.getBattery) {
                navigator.getBattery().then((b) => {
                    const syncBat = () => { this.batteryPct = Math.round((b.level || 0) * 100); };
                    syncBat();
                    b.addEventListener('levelchange', syncBat);
                }).catch(() => {});
            }
        },

        toggle3dMode() {
            this.is3d = !this.is3d;
            if (this.glMap) {
                this.glMap.easeTo({
                    pitch: this.is3d ? 60 : 0,
                    bearing: this.is3d && Number.isFinite(this.currentPos.heading) ? this.currentPos.heading : 0,
                    duration: 450
                });
            }
            this.syncControlButtons();
            toast(this.is3d ? 'Câmera 3D Android Auto ativada' : 'Câmera 2D de topo ativada', 'info');
        },

        applyTileTheme() {
            const dark = this.isDarkTheme();
            const mapBox = document.getElementById('cockpit-nav-map');
            if (mapBox) mapBox.classList.toggle('nav-map-dark', dark && this.engine === 'leaflet');
            if (this.engine === 'maplibre') {
                if (this.lastThemeDark !== dark && this.glReady) {
                    this.lastThemeDark = dark;
                    this.applyGlAutomotiveStyle();
                }
                return;
            }
            if (!this.map || typeof L === 'undefined') return;
            if (this.tileLayer && this.lastThemeDark === dark) return;
            this.lastThemeDark = dark;
            if (!this.tileLayer) {
                let errCount = 0;
                this.tileLayer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
                    maxZoom: 19,
                    attribution: '© OpenStreetMap'
                });
                this.tileLayer.on('tileerror', () => {
                    errCount++;
                    if (errCount === 4 && !this._switchedFallback) {
                        this._switchedFallback = true;
                        try { this.map?.removeLayer(this.tileLayer); } catch {}
                        this.tileLayer = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', {
                            maxZoom: 19,
                            attribution: '© Esri · OpenStreetMap'
                        }).addTo(this.map);
                    }
                });
                this.tileLayer.addTo(this.map);
            }
        },

        initLeafletFallback(box) {
            if (this.glMap) {
                try { this.glMap.remove(); } catch {}
                this.glMap = null;
                this.glReady = false;
            }
            box.innerHTML = '';
            if (typeof L === 'undefined') {
                box.innerHTML = `<div class="h-full flex items-center justify-center text-xs text-slate-400 p-4 text-center">Carregando mapa...</div>`;
                return false;
            }
            this.engine = 'leaflet';
            this.map = L.map(box, { zoomControl: false, attributionControl: true }).setView([this.currentPos.lat, this.currentPos.lon], 15);
            this.routeLayer = L.layerGroup().addTo(this.map);
            this.osmLayer = L.layerGroup().addTo(this.map);
            this.customLayer = L.layerGroup().addTo(this.map);
            this.p2pLayer = L.layerGroup().addTo(this.map);
            this.map.on('dragstart', () => {
                this.autoFollow = false;
                this.syncControlButtons();
            });
            this.applyTileTheme();
            this.updateCarMarker();
            this.renderOsmMarkers();
            this.renderCustomMarkers();
            this.renderP2pMarkers();
            if (this.activeRoute) this.drawRouteOnMap();
            this.syncGeoFallbackCenter();
            return true;
        },

        ensureMap() {
            const box = document.getElementById('cockpit-nav-map');
            if (!box) return false;
            this.ensureAndroidAutoOverlays();

            if (this.engine === 'maplibre' && this.glMap) {
                this.applyTileTheme();
                setTimeout(() => { try { this.glMap?.resize(); } catch {} }, 120);
                return true;
            }
            if (this.engine === 'leaflet' && this.map) {
                this.applyTileTheme();
                setTimeout(() => { try { this.map?.invalidateSize(); } catch {} }, 120);
                return true;
            }

            if (this.canUseWebGL()) {
                if (this._glBooting) return true;
                this._glBooting = true;
                this.engine = 'maplibre';
                box.innerHTML = `<div class="h-full flex items-center justify-center text-xs text-slate-400"><i class="fas fa-circle-notch fa-spin mr-2 text-cyan-400"></i>Iniciando GPS 3D...</div>`;
                setTimeout(() => {
                    this._glBooting = false;
                    if (this.glMap || this.engine !== 'maplibre') return;
                    try {
                        box.innerHTML = '';
                        this.glMap = new maplibregl.Map({
                            container: box,
                            style: 'https://tiles.openfreemap.org/styles/liberty',
                            center: [this.currentPos.lon, this.currentPos.lat],
                            zoom: 16.5,
                            pitch: this.is3d ? 60 : 0,
                            bearing: Number.isFinite(this.currentPos.heading) ? this.currentPos.heading : 0,
                            antialias: true,
                            attributionControl: true
                        });
                        const glTimeout = setTimeout(() => {
                            if (!this.glReady && this.engine === 'maplibre') {
                                this.initLeafletFallback(box);
                            }
                        }, 7000);
                        this.glMap.on('load', () => {
                            clearTimeout(glTimeout);
                            this.glReady = true;
                            this.lastThemeDark = this.isDarkTheme();
                            this.applyGlAutomotiveStyle();
                            this.updateCarMarker();
                            this.renderOsmMarkers();
                            this.renderCustomMarkers();
                            this.renderP2pMarkers();
                            if (this.activeRoute) this.drawRouteOnMap();
                        });
                        this.glMap.on('dragstart', () => {
                            this.autoFollow = false;
                            this.syncControlButtons();
                        });
                        let glErrCount = 0;
                        this.glMap.on('error', () => {
                            glErrCount++;
                            if (!this.glReady && glErrCount >= 3) {
                                clearTimeout(glTimeout);
                                this.initLeafletFallback(box);
                            }
                        });
                        this.syncGeoFallbackCenter();
                        setTimeout(() => { try { this.glMap?.resize(); } catch {} }, 250);
                    } catch {
                        this.initLeafletFallback(box);
                    }
                }, 30);
                return true;
            }

            return this.initLeafletFallback(box);
        },

        async syncGeoFallbackCenter() {
            if (this.currentPos.real) return;
            try {
                const g = await fetchJsonSafe('https://get.geojs.io/v1/ip/geo.json', {}, 3500);
                if (!this.currentPos.real && g?.latitude && g?.longitude) {
                    this.currentPos.lat = Number(g.latitude);
                    this.currentPos.lon = Number(g.longitude);
                    if (this.glMap) {
                        this.glMap.jumpTo({ center: [this.currentPos.lon, this.currentPos.lat], zoom: 15.8, pitch: this.is3d ? 60 : 0 });
                    } else {
                        this.map?.setView([this.currentPos.lat, this.currentPos.lon], 14);
                    }
                    this.updateCarMarker();
                    this.subscribeP2pAround(this.currentPos.lat, this.currentPos.lon);
                    this.fetchOsmCamerasAndSigns(false, { radius: 8000, silent: true });
                }
            } catch {}
        },

        updateCarMarker() {
            const rot = Number.isFinite(this.currentPos.heading) ? this.currentPos.heading : 0;
            if (this.engine === 'maplibre' && this.glMap) {
                if (!this.glCarMarker) {
                    const el = document.createElement('div');
                    el.innerHTML = this.buildCarSvgHtml(0, true);
                    this.glCarMarker = new maplibregl.Marker({ element: el, anchor: 'center', rotationAlignment: 'map', pitchAlignment: 'map' })
                        .setLngLat([this.currentPos.lon, this.currentPos.lat])
                        .setRotation(rot)
                        .addTo(this.glMap);
                } else {
                    this.glCarMarker.setLngLat([this.currentPos.lon, this.currentPos.lat]);
                    this.glCarMarker.setRotation(rot);
                }
                if (this.autoFollow) {
                    this.glMap.easeTo({
                        center: [this.currentPos.lon, this.currentPos.lat],
                        bearing: this.is3d ? rot : 0,
                        pitch: this.is3d ? 60 : 0,
                        duration: 500
                    });
                }
                return;
            }
            if (!this.map || typeof L === 'undefined') return;
            const icon = L.divIcon({
                className: 'nav-car-marker',
                iconSize: [44, 44],
                iconAnchor: [22, 22],
                html: this.buildCarSvgHtml(rot, true)
            });
            if (!this.carMarker) {
                this.carMarker = L.marker([this.currentPos.lat, this.currentPos.lon], { icon, zIndexOffset: 1000 }).addTo(this.map);
            } else {
                this.carMarker.setLatLng([this.currentPos.lat, this.currentPos.lon]);
                this.carMarker.setIcon(icon);
            }
            if (this.autoFollow) {
                this.map.panTo([this.currentPos.lat, this.currentPos.lon], { animate: true, duration: 0.45 });
            }
        },

        drawRouteOnMap() {
            if (!this.activeRoute) return;
            const { coords, destLat, destLon, destName, steps } = this.activeRoute;
            if (this.engine === 'maplibre' && this.glMap) {
                this.glPoiMarkers.route.forEach((m) => { try { m.remove(); } catch {} });
                this.glPoiMarkers.route = [];
                const geoCoords = (coords || []).map(([la, lo]) => [lo, la]);
                const src = this.glMap.getSource('societe-route');
                if (src && geoCoords.length) {
                    src.setData({
                        type: 'FeatureCollection',
                        features: [{ type: 'Feature', geometry: { type: 'LineString', coordinates: geoCoords }, properties: {} }]
                    });
                }
                // Pin de destino vermelho estilo Android Auto
                const destEl = document.createElement('div');
                destEl.innerHTML = `<div style="display:flex;flex-direction:column;align-items:center;filter:drop-shadow(0 4px 8px rgba(0,0,0,.6));">
                    <div style="background:#ef4444;color:#fff;width:28px;height:28px;border-radius:9999px;border:2.5px solid #fff;display:flex;align-items:center;justify-content:center;"><i class="fas fa-map-marker-alt text-xs"></i></div>
                    <div style="margin-top:2px;padding:2px 8px;border-radius:9999px;background:#0f172a;color:#fff;font-size:10px;font-weight:800;border:1px solid rgba(255,255,255,.25);white-space:nowrap;max-width:160px;overflow:hidden;text-overflow:ellipsis;">${esc(destName)}</div>
                </div>`;
                this.glPoiMarkers.route.push(
                    new maplibregl.Marker({ element: destEl, anchor: 'bottom' }).setLngLat([destLon, destLat]).addTo(this.glMap)
                );
                // Balões de nome de rua nos próximos 2 passos (estilo "Seneca St")
                (steps || []).filter((st) => st?.name && st?.maneuver?.location).slice(0, 2).forEach((st) => {
                    const pill = document.createElement('div');
                    pill.innerHTML = `<div style="padding:3px 9px;border-radius:9999px;background:#38bdf8;color:#082f49;font-size:10px;font-weight:900;box-shadow:0 4px 12px rgba(0,0,0,.45);border:1.5px solid #e0f2fe;white-space:nowrap;">${esc(st.name)}</div>`;
                    this.glPoiMarkers.route.push(
                        new maplibregl.Marker({ element: pill, anchor: 'bottom' }).setLngLat([st.maneuver.location[0], st.maneuver.location[1]]).addTo(this.glMap)
                    );
                });
                if (geoCoords.length >= 2) {
                    const b = geoCoords.reduce((acc, c) => acc.extend(c), new maplibregl.LngLatBounds(geoCoords[0], geoCoords[0]));
                    this.glMap.fitBounds(b, { padding: { top: 85, bottom: 110, left: 65, right: 45 }, pitch: this.is3d ? 58 : 0, duration: 700 });
                }
                return;
            }
            this.routeLayer?.clearLayers();
            if (this.map && typeof L !== 'undefined' && coords.length) {
                L.polyline(coords, { color: '#03435e', weight: 10, opacity: 0.85 }).addTo(this.routeLayer);
                const poly = L.polyline(coords, { color: '#00e5ff', weight: 6, opacity: 0.96 }).addTo(this.routeLayer);
                L.marker([destLat, destLon]).bindPopup(`<strong>${esc(destName)}</strong>`).addTo(this.routeLayer);
                this.map.fitBounds(poly.getBounds(), { padding: [36, 36] });
            }
        },

        startGps() {
            if (!('geolocation' in navigator) || this.watchId !== null) return;
            this.watchId = navigator.geolocation.watchPosition(
                (pos) => this.onGpsPosition(pos),
                () => {},
                { enableHighAccuracy: true, maximumAge: 1200, timeout: 10000 }
            );
        },

        stopGps() {
            if (this.watchId !== null && 'geolocation' in navigator) {
                try { navigator.geolocation.clearWatch(this.watchId); } catch {}
                this.watchId = null;
            }
        },

        onGpsPosition(pos) {
            const lat = pos?.coords?.latitude;
            const lon = pos?.coords?.longitude;
            if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
            const now = Date.now();

            let kmh = (pos.coords.speed !== null && Number.isFinite(pos.coords.speed) && pos.coords.speed >= 0)
                ? Math.round(pos.coords.speed * 3.6)
                : null;
            let heading = (pos.coords.heading !== null && Number.isFinite(pos.coords.heading))
                ? pos.coords.heading
                : this.currentPos.heading;

            if (this.prevPosForSpeed) {
                const dist = haversineMeters(this.prevPosForSpeed.lat, this.prevPosForSpeed.lon, lat, lon);
                const dt = (now - this.prevPosForSpeed.ts) / 1000;
                if (kmh === null && dt > 0.6 && dist > 1.5 && dist < 350) {
                    kmh = Math.round((dist / dt) * 3.6);
                }
                if (!Number.isFinite(pos.coords.heading) && dist > 4) {
                    heading = calcBearing(this.prevPosForSpeed.lat, this.prevPosForSpeed.lon, lat, lon);
                }
            }
            this.prevPosForSpeed = { lat, lon, ts: now };
            this.currentPos = { lat, lon, speedKmh: kmh ?? 0, heading, ts: now, real: true };

            const pill = document.getElementById('cockpit-gps-pill');
            if (pill && window.MediaDeck?.isCockpitOpen) {
                pill.innerHTML = `<i class="fas fa-gauge-high text-[10px] accent-text"></i><span>${this.currentPos.speedKmh} km/h</span>`;
            }

            this.updateCarMarker();
            this.subscribeP2pAround(lat, lon);
            this.evaluateActiveRoute();
            this.evaluateNearbyHazards();
            this.updateSpeedHud();

            // Busca e baixa radares automaticamente no primeiro fix GPS real ou ao deslocar > 4 km
            const movedFar = this.lastOverpassFetch.lat === null ||
                haversineMeters(this.lastOverpassFetch.lat, this.lastOverpassFetch.lon, lat, lon) > 4000;
            if (!this.lastOverpassFetch.real || (movedFar && now - this.lastOverpassFetch.ts > 45000)) {
                this.fetchOsmCamerasAndSigns(!this.lastOverpassFetch.real, { radius: 8000, silent: true, realGps: true });
            }
        },

        updateSpeedHud() {
            const spdEl = document.getElementById('nav-hud-speed-val');
            const limEl = document.getElementById('nav-hud-limit-val');
            const cardEl = document.getElementById('nav-hud-speed-card');
            const roadEl = document.getElementById('nav-hud-road-name');
            const lim = this.manualSpeedLimit > 0 ? this.manualSpeedLimit : (this.currentRoadLimit || 0);
            const cur = this.currentPos.speedKmh || 0;
            const over = lim > 0 && cur > lim + 3;

            if (spdEl) spdEl.textContent = String(cur);
            if (limEl) limEl.textContent = lim > 0 ? String(lim) : '--';
            if (roadEl) roadEl.textContent = this.currentRoadName || (this.currentPos.real ? 'GPS Ativo' : 'Aguardando GPS');
            if (cardEl) {
                cardEl.classList.toggle('ring-2', over);
                cardEl.classList.toggle('ring-rose-500', over);
                cardEl.classList.toggle('bg-rose-600/20', over);
            }

            if (over && Date.now() - this.lastSpeedBeepTs > 12000) {
                this.lastSpeedBeepTs = Date.now();
                this.playBeep(980, 2);
                this.speak(`Velocidade acima de ${lim} quilômetros por hora`);
            }
        },

        cycleManualSpeedLimit() {
            const steps = [0, 40, 50, 60, 70, 80, 100, 110];
            const idx = steps.indexOf(this.manualSpeedLimit);
            this.manualSpeedLimit = steps[(idx + 1) % steps.length];
            this.savePrefs();
            this.updateSpeedHud();
            toast(this.manualSpeedLimit ? `Limite manual: ${this.manualSpeedLimit} km/h` : 'Limite automático (via OSM / Radar)', 'info');
        },

        async searchDestination(query) {
            const q = String(query || '').trim();
            const resBox = document.getElementById('nav-search-results');
            if (!resBox) return;
            if (q.length < 3) {
                resBox.classList.add('hidden');
                resBox.innerHTML = '';
                return;
            }
            resBox.classList.remove('hidden');
            resBox.innerHTML = `<div class="p-2.5 text-[11px] opacity-70"><i class="fas fa-circle-notch fa-spin mr-1.5"></i>Buscando endereços...</div>`;

            let items = [];
            try {
                const phUrl = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=6&lat=${this.currentPos.lat}&lon=${this.currentPos.lon}`;
                const data = await fetchJsonSafe(phUrl, {}, 6500);
                if (Array.isArray(data?.features)) {
                    items = data.features.map((f) => {
                        const p = f.properties || {};
                        const coords = f.geometry?.coordinates || [];
                        const parts = [p.name || p.street, p.housenumber, p.district || p.suburb, p.city || p.state, p.country].filter(Boolean);
                        return {
                            name: p.name || p.street || q,
                            label: parts.join(', '),
                            lon: Number(coords[0]),
                            lat: Number(coords[1])
                        };
                    }).filter((x) => Number.isFinite(x.lat) && Number.isFinite(x.lon));
                }
            } catch {}

            if (!items.length) {
                try {
                    const nomUrl = `https://nominatim.openstreetmap.org/search?format=json&limit=6&q=${encodeURIComponent(q)}`;
                    const data = await fetchJsonSafe(nomUrl, {}, 6500);
                    if (Array.isArray(data)) {
                        items = data.map((it) => ({
                            name: String(it.display_name || '').split(',')[0],
                            label: it.display_name || '',
                            lat: Number(it.lat),
                            lon: Number(it.lon)
                        })).filter((x) => Number.isFinite(x.lat) && Number.isFinite(x.lon));
                    }
                } catch {}
            }

            if (!items.length) {
                resBox.innerHTML = `<div class="p-2.5 text-[11px] opacity-65">Nenhum endereço encontrado.</div>`;
                return;
            }

            resBox.innerHTML = items.map((it, idx) => `
                <button type="button" data-nav-pick-dest="${idx}" data-lat="${it.lat}" data-lon="${it.lon}" data-name="${esc(it.name)}"
                        class="w-full text-left px-3 py-2 text-xs hover:bg-slate-500/15 border-b last:border-b-0 border-slate-500/15 transition flex items-start gap-2">
                    <i class="fas fa-map-marker-alt text-emerald-500 mt-0.5 shrink-0"></i>
                    <span class="min-w-0">
                        <span class="block font-bold truncate">${esc(it.name)}</span>
                        <span class="block text-[10px] opacity-70 truncate">${esc(it.label)}</span>
                    </span>
                </button>
            `).join('');
        },

        formatManeuverPt(step) {
            const m = step?.maneuver || {};
            const type = m.type || '';
            const mod = m.modifier || '';
            const name = step?.name ? ` na ${step.name}` : '';
            const modPt = {
                left: 'à esquerda',
                'sharp left': 'acentuada à esquerda',
                'slight left': 'levemente à esquerda',
                right: 'à direita',
                'sharp right': 'acentuada à direita',
                'slight right': 'levemente à direita',
                uturn: 'retorno',
                straight: 'em frente'
            }[mod] || '';

            if (type === 'arrive') return `Você chegou ao destino${name}`;
            if (type === 'depart') return `Siga${modPt ? ' ' + modPt : ''}${name}`;
            if (type === 'roundabout' || type === 'rotary') return `Na rotatória, pegue a ${m.exit || 1}ª saída${name}`;
            if (type === 'merge') return `Entre na pista${modPt ? ' ' + modPt : ''}${name}`;
            if (type === 'fork') return `Mantenha-se ${modPt || 'na via'}${name}`;
            if (type === 'turn' || type === 'end of road' || type === 'continue') {
                return mod === 'uturn' ? `Faça o retorno${name}` : `Vire ${modPt || 'à frente'}${name}`;
            }
            return `Siga${modPt ? ' ' + modPt : ' em frente'}${name}`;
        },

        maneuverIcon(step) {
            const m = step?.maneuver || {};
            if (m.type === 'arrive') return 'fa-flag-checkered';
            if (m.type === 'roundabout' || m.type === 'rotary') return 'fa-sync-alt';
            if (String(m.modifier || '').includes('left')) return 'fa-arrow-left';
            if (String(m.modifier || '').includes('right')) return 'fa-arrow-right';
            if (m.modifier === 'uturn') return 'fa-undo';
            return 'fa-arrow-up';
        },

        async routeTo(destLat, destLon, destName = 'Destino') {
            this.ensureMap();
            const resBox = document.getElementById('nav-search-results');
            if (resBox) resBox.classList.add('hidden');
            const banner = document.getElementById('nav-maneuver-banner');
            if (banner) {
                banner.classList.remove('hidden');
                banner.innerHTML = `<div class="text-xs font-bold flex items-center gap-2"><i class="fas fa-circle-notch fa-spin accent-text"></i><span>Calculando melhor rota...</span></div>`;
            }

            try {
                const url = `https://router.project-osrm.org/route/v1/driving/${this.currentPos.lon},${this.currentPos.lat};${destLon},${destLat}?overview=full&geometries=geojson&steps=true`;
                const data = await fetchJsonSafe(url, {}, 10000);
                const route = data?.routes?.[0];
                if (!route) throw new Error('Rota indisponível');

                const coords = (route.geometry?.coordinates || []).map(([lo, la]) => [la, lo]);
                const steps = (route.legs || []).flatMap((l) => l.steps || []);
                this.activeRoute = {
                    destLat,
                    destLon,
                    destName,
                    coords,
                    steps,
                    totalDist: route.distance,
                    totalDur: route.duration
                };
                this.announcedSteps.clear();

                this.drawRouteOnMap();
                this.autoFollow = false;
                this.syncControlButtons();

                this.evaluateActiveRoute();
                const firstText = steps[0] ? this.formatManeuverPt(steps[0]) : 'Rota iniciada';
                this.speak(`Rota para ${destName}. ${fmtDist(route.distance)}, aproximadamente ${fmtDuration(route.duration)}. ${firstText}`);
                this.fetchOsmAlongRoute(coords);
            } catch {
                toast('Não foi possível calcular a rota OSRM agora.', 'error');
                if (banner) banner.classList.add('hidden');
            }
        },

        clearRoute() {
            this.activeRoute = null;
            this.routeLayer?.clearLayers();
            if (this.glMap) {
                const src = this.glMap.getSource('societe-route');
                if (src) src.setData({ type: 'FeatureCollection', features: [] });
                this.glPoiMarkers.route.forEach((m) => { try { m.remove(); } catch {} });
                this.glPoiMarkers.route = [];
            }
            document.getElementById('nav-maneuver-banner')?.classList.add('hidden');
            document.getElementById('nav-aa-turn-card')?.classList.add('hidden');
            document.getElementById('nav-aa-eta-card')?.classList.add('hidden');
            const inp = document.getElementById('nav-dest-input');
            if (inp) inp.value = '';
        },

        evaluateActiveRoute() {
            const banner = document.getElementById('nav-maneuver-banner');
            if (!banner || !this.activeRoute) return;
            const steps = this.activeRoute.steps || [];
            if (!steps.length) return;

            let nextIdx = 0;
            let bestDist = Infinity;
            for (let i = 0; i < steps.length; i++) {
                const loc = steps[i]?.maneuver?.location;
                if (!loc) continue;
                const d = haversineMeters(this.currentPos.lat, this.currentPos.lon, loc[1], loc[0]);
                if (d < 45 && i + 1 < steps.length) {
                    nextIdx = i + 1;
                    break;
                }
                if (d < bestDist) {
                    bestDist = d;
                    nextIdx = i;
                }
            }

            const step = steps[nextIdx];
            const loc = step?.maneuver?.location;
            const distToStep = loc ? haversineMeters(this.currentPos.lat, this.currentPos.lon, loc[1], loc[0]) : step.distance;
            const remainToDest = haversineMeters(this.currentPos.lat, this.currentPos.lon, this.activeRoute.destLat, this.activeRoute.destLon);
            const instr = this.formatManeuverPt(step);

            if (distToStep < 220 && !this.announcedSteps.has(nextIdx)) {
                this.announcedSteps.add(nextIdx);
                this.speak(`Em ${Math.max(20, Math.round(distToStep / 10) * 10)} metros, ${instr}`);
            }

            const wazeUrl = `https://waze.com/ul?ll=${this.activeRoute.destLat},${this.activeRoute.destLon}&navigate=yes`;
            const gmapsUrl = `https://www.google.com/maps/dir/?api=1&destination=${this.activeRoute.destLat},${this.activeRoute.destLon}&travelmode=driving`;

            banner.classList.remove('hidden');
            banner.innerHTML = `
                <div class="flex items-center justify-between gap-2.5 flex-wrap">
                    <div class="flex items-center gap-2.5 min-w-0 flex-1">
                        <div class="w-10 h-10 rounded-xl accent-bg text-white flex items-center justify-center shrink-0 shadow">
                            <i class="fas ${this.maneuverIcon(step)} text-base"></i>
                        </div>
                        <div class="min-w-0">
                            <div class="text-xs sm:text-sm font-extrabold truncate">${esc(instr)}</div>
                            <div class="text-[11px] opacity-80 flex items-center gap-2 flex-wrap">
                                <span><strong>${fmtDist(distToStep)}</strong> · Destino: ${fmtDist(remainToDest)}</span>
                                <span>· Total: ${fmtDuration(this.activeRoute.totalDur)}</span>
                            </div>
                        </div>
                    </div>
                    <div class="flex items-center gap-1.5 shrink-0">
                        <a href="${wazeUrl}" target="_blank" rel="noopener noreferrer" class="px-2.5 py-1.5 rounded-xl bg-sky-500/15 text-sky-500 hover:bg-sky-500/25 text-[10px] font-bold">Waze</a>
                        <a href="${gmapsUrl}" target="_blank" rel="noopener noreferrer" class="px-2.5 py-1.5 rounded-xl bg-emerald-500/15 text-emerald-500 hover:bg-emerald-500/25 text-[10px] font-bold">Maps</a>
                        <button type="button" id="nav-clear-route-inline" class="w-8 h-8 rounded-xl bg-rose-500/15 text-rose-500 hover:bg-rose-500/25 flex items-center justify-center" title="Cancelar rota">
                            <i class="fas fa-times text-xs"></i>
                        </button>
                    </div>
                </div>
            `;
            document.getElementById('nav-clear-route-inline')?.addEventListener('click', () => this.clearRoute());

            // Atualiza os cards flutuantes estilo Android Auto (banner verde + card ETA escuro)
            const aaTurn = document.getElementById('nav-aa-turn-card');
            if (aaTurn) {
                const lanes = step?.intersections?.[0]?.lanes || [];
                const lanesHtml = lanes.length
                    ? `<div class="flex items-center justify-center gap-2 pb-1 mb-1 border-b border-white/15">${lanes.slice(0, 4).map((ln) => {
                        const ind = (ln.indications || ['straight'])[0];
                        const ic = ind.includes('left') ? 'fa-arrow-turn-up -scale-x-100' : ind.includes('right') ? 'fa-arrow-turn-up' : 'fa-arrow-up';
                        return `<i class="fas ${ic} text-sm ${ln.valid ? 'text-white' : 'text-white/35'}"></i>`;
                    }).join('')}</div>`
                    : '';
                aaTurn.classList.remove('hidden');
                aaTurn.innerHTML = `${lanesHtml}<div class="flex items-center gap-2.5">
                    <i class="fas ${this.maneuverIcon(step)} text-2xl text-white shrink-0"></i>
                    <div class="min-w-0">
                        <div class="text-xs font-bold text-emerald-100 leading-tight">${fmtDist(distToStep)}</div>
                        <div class="text-sm sm:text-base font-black text-white truncate leading-tight">${esc(step?.name || instr)}</div>
                    </div>
                </div>`;
            }

            const aaEta = document.getElementById('nav-aa-eta-card');
            if (aaEta) {
                const etaDate = new Date(Date.now() + (this.activeRoute.totalDur || 0) * 1000);
                const etaClock = `${String(etaDate.getHours()).padStart(2, '0')}:${String(etaDate.getMinutes()).padStart(2, '0')}`;
                const batHtml = this.batteryPct !== null ? ` · <i class="fas fa-battery-three-quarters text-[10px]"></i> ${this.batteryPct}%` : '';
                aaEta.classList.remove('hidden');
                aaEta.innerHTML = `
                    <div class="text-lg font-black text-emerald-400 leading-none">${fmtDuration(this.activeRoute.totalDur)}</div>
                    <div class="text-[11px] text-slate-300 font-semibold mt-1">${fmtDist(remainToDest)} · ${etaClock}${batHtml}</div>
                    <div class="flex items-center gap-2 mt-2.5">
                        <button type="button" data-aa-eta="cancel" title="Cancelar rota" class="w-9 h-9 rounded-full bg-white/12 hover:bg-rose-500 text-white flex items-center justify-center transition"><i class="fas fa-times text-xs"></i></button>
                        <button type="button" data-aa-eta="3d" title="Alternar 3D / 2D" class="w-9 h-9 rounded-full bg-white/12 hover:bg-white/25 text-white flex items-center justify-center transition"><i class="fas fa-cube text-xs"></i></button>
                        <button type="button" data-aa-eta="search" title="Buscar destino" class="w-9 h-9 rounded-full bg-white/12 hover:bg-white/25 text-white flex items-center justify-center transition"><i class="fas fa-search text-xs"></i></button>
                        <button type="button" data-aa-eta="recenter" title="Centralizar" class="w-9 h-9 rounded-full bg-white/12 hover:bg-emerald-500 text-white flex items-center justify-center transition"><i class="fas fa-location-dot text-xs"></i></button>
                    </div>
                `;
                aaEta.onclick = (ev) => {
                    const b = ev.target.closest('[data-aa-eta]');
                    if (!b) return;
                    const act = b.dataset.aaEta;
                    if (act === 'cancel') this.clearRoute();
                    else if (act === '3d') this.toggle3dMode();
                    else if (act === 'search') document.getElementById('nav-dest-input')?.focus();
                    else if (act === 'recenter') {
                        this.autoFollow = true;
                        this.updateCarMarker();
                        this.syncControlButtons();
                    }
                };
            }
        },

        updateOsmCountBadge() {
            const el = document.getElementById('nav-osm-count');
            if (!el) return;
            const cams = this.osmFeatures.filter((x) => x.kind === 'radar_fixo' || x.kind === 'semaforo_radar' || x.kind === 'alpr').length;
            el.textContent = String(cams || this.osmFeatures.length);
        },

        mergeOsmFeatures(newItems = []) {
            const byId = new Map();
            for (const item of this.osmFeatures) {
                if (item?.id) byId.set(item.id, item);
            }
            for (const item of newItems) {
                if (item?.id) byId.set(item.id, item);
            }
            this.osmFeatures = [...byId.values()].slice(-900);
            this.updateOsmCountBadge();
        },

        async queryOverpassAround(lat, lon, radius = 8000) {
            const query = `[out:json][timeout:16];
(
  node["highway"="speed_camera"](around:${radius},${lat},${lon});
  node["enforcement"~"maxspeed|red_light"](around:${radius},${lat},${lon});
  node["man_made"="surveillance"]["surveillance:type"="ALPR"](around:${radius},${lat},${lon});
  node["highway"="traffic_signals"](around:${radius},${lat},${lon});
  node["traffic_calming"~"bump|table|hump"](around:${radius},${lat},${lon});
  node["highway"~"stop|give_way"](around:${radius},${lat},${lon});
  way["highway"]["maxspeed"](around:150,${lat},${lon});
);
out center 500;`;

            let data = null;
            for (const mirror of OVERPASS_MIRRORS) {
                try {
                    const res = await fetch(mirror, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
                        body: `data=${encodeURIComponent(query)}`,
                        signal: AbortSignal.timeout(12000)
                    });
                    if (res.ok) {
                        data = await res.json();
                        break;
                    }
                } catch {}
            }
            if (!data || !Array.isArray(data.elements)) return null;

            const items = [];
            let roadLimit = null;
            let roadName = '';
            for (const el of data.elements) {
                const tags = el.tags || {};
                if (el.type === 'way' && tags.maxspeed) {
                    const num = parseInt(String(tags.maxspeed).replace(/\D/g, ''), 10);
                    if (Number.isFinite(num) && num >= 20 && num <= 140) {
                        roadLimit = num;
                        if (tags.name) roadName = tags.name;
                    }
                    continue;
                }
                const elLat = el.lat ?? el.center?.lat;
                const elLon = el.lon ?? el.center?.lon;
                if (!Number.isFinite(elLat) || !Number.isFinite(elLon)) continue;

                let kind = 'sign';
                let label = 'Sinalização';
                if (tags.highway === 'speed_camera' || tags.enforcement === 'maxspeed') {
                    kind = 'radar_fixo';
                    label = 'Radar Fixo';
                } else if (tags.enforcement === 'red_light') {
                    kind = 'semaforo_radar';
                    label = 'Semáforo c/ Radar';
                } else if (tags['surveillance:type'] === 'ALPR') {
                    kind = 'alpr';
                    label = 'Câmera ALPR';
                } else if (tags.highway === 'traffic_signals') {
                    kind = 'semaforo';
                    label = 'Semáforo';
                } else if (tags.traffic_calming) {
                    kind = 'lombada';
                    label = 'Lombada';
                } else if (tags.highway === 'stop') {
                    kind = 'pare';
                    label = 'Placa PARE';
                }

                const maxspeed = tags.maxspeed ? parseInt(String(tags.maxspeed).replace(/\D/g, ''), 10) : null;
                items.push({
                    id: `osm_${el.id}`,
                    lat: elLat,
                    lon: elLon,
                    kind,
                    label,
                    speed: Number.isFinite(maxspeed) ? maxspeed : null,
                    dir: tags.direction ? parseFloat(tags.direction) : null
                });
            }
            return { items, roadLimit, roadName };
        },

        async fetchOsmCamerasAndSigns(force = false, opts = {}) {
            const lat = Number.isFinite(opts.lat) ? opts.lat : this.currentPos.lat;
            const lon = Number.isFinite(opts.lon) ? opts.lon : this.currentPos.lon;
            const radius = opts.radius || 8000;
            const silent = !!opts.silent;
            const now = Date.now();
            if (!force && this.lastOverpassFetch.ts && now - this.lastOverpassFetch.ts < 45000) return;

            const bucketKey = `${lat.toFixed(1)}_${lon.toFixed(1)}`;
            try {
                const rawCache = JSON.parse(localStorage.getItem(OVERPASS_CACHE_KEY) || '{}');
                const cached = rawCache[bucketKey];
                // Cache offline regional por 24 horas para funcionar mesmo sem internet na estrada
                if (!force && cached && now - cached.ts < 24 * 60 * 60 * 1000 && Array.isArray(cached.items)) {
                    this.mergeOsmFeatures(cached.items);
                    this.lastOverpassFetch = { lat, lon, ts: now, real: Boolean(opts.realGps || this.lastOverpassFetch.real) };
                    this.renderOsmMarkers();
                    this.updateCurrentRoadLimit();
                    return;
                }
            } catch {}

            const parsed = await this.queryOverpassAround(lat, lon, radius);
            if (!parsed) {
                if (force && !silent) toast('Overpass temporariamente ocupado; tentando novamente ao mover.', 'warning');
                return;
            }

            this.mergeOsmFeatures(parsed.items);
            if (parsed.roadLimit) this.currentRoadLimit = parsed.roadLimit;
            if (parsed.roadName) this.currentRoadName = parsed.roadName;
            this.lastOverpassFetch = { lat, lon, ts: now, real: Boolean(opts.realGps || this.currentPos.real || this.lastOverpassFetch.real) };

            try {
                const rawCache = JSON.parse(localStorage.getItem(OVERPASS_CACHE_KEY) || '{}');
                rawCache[bucketKey] = { ts: now, items: parsed.items.slice(0, 450) };
                const keys = Object.keys(rawCache);
                if (keys.length > 16) delete rawCache[keys[0]];
                localStorage.setItem(OVERPASS_CACHE_KEY, JSON.stringify(rawCache));
            } catch {}

            this.renderOsmMarkers();
            this.updateSpeedHud();
            const cams = parsed.items.filter((x) => x.kind === 'radar_fixo' || x.kind === 'semaforo_radar' || x.kind === 'alpr').length;
            if (force && !silent) {
                const sigs = parsed.items.filter((x) => x.kind === 'semaforo' || x.kind === 'lombada' || x.kind === 'pare').length;
                toast(`Baixados ${cams} radar(es) e ${sigs} semáforo(s) na região (8 km).`, 'success');
            } else if (cams > 0) {
                toast(`${cams} radar(es) baixado(s) automaticamente para sua região.`, 'info');
            }
        },

        async fetchOsmAlongRoute(coords = []) {
            await this.fetchOsmCamerasAndSigns(true, { radius: 8000, silent: true });
            if (!Array.isArray(coords) || coords.length < 2) return;
            const picks = [];
            let last = coords[0];
            for (let i = 1; i < coords.length; i++) {
                const pt = coords[i];
                if (haversineMeters(last[0], last[1], pt[0], pt[1]) >= 9000 || i === coords.length - 1) {
                    picks.push(pt);
                    last = pt;
                    if (picks.length >= 3) break;
                }
            }
            for (const [pLat, pLon] of picks) {
                const parsed = await this.queryOverpassAround(pLat, pLon, 6000);
                if (parsed?.items?.length) this.mergeOsmFeatures(parsed.items);
            }
            this.renderOsmMarkers();
        },

        downloadLocalRadars() {
            const all = [
                ...this.osmFeatures,
                ...this.customRadars,
                ...[...this.p2pAlerts.values()]
            ].filter((f) => ['radar_fixo', 'radar_movel', 'semaforo_radar', 'alpr', 'lombada'].includes(f.kind));

            if (!all.length) {
                toast('Buscando radares da sua localização para baixar...', 'info');
                this.fetchOsmCamerasAndSigns(true, { radius: 8000 });
                return;
            }
            const typeMap = { radar_fixo: 1, radar_movel: 2, semaforo_radar: 3, alpr: 5, lombada: 8 };
            const lines = ['X,Y,TYPE,SPEED,DirType,Direction'];
            const seen = new Set();
            for (const r of all) {
                const key = `${Number(r.lat).toFixed(5)}_${Number(r.lon).toFixed(5)}`;
                if (seen.has(key)) continue;
                seen.add(key);
                lines.push(`${Number(r.lon).toFixed(6)},${Number(r.lat).toFixed(6)},${typeMap[r.kind] || 1},${r.speed || 60},${Number.isFinite(r.dir) ? 1 : 0},${Math.round(r.dir || 0)}`);
            }
            const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `societe-radares-${this.currentPos.lat.toFixed(2)}_${this.currentPos.lon.toFixed(2)}.txt`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            toast(`Base offline com ${seen.size} ponto(s) baixada (.txt MapaRadar/iGO).`, 'success');
        },

        updateCurrentRoadLimit() {
            // já atualizado via fetchOsmCamerasAndSigns e proximidade
        },

        markerBadgeHtml(kind, speed) {
            if (kind === 'semaforo' || kind === 'semaforo_radar') {
                return `<div style="width:18px;height:32px;border-radius:9px;background:#0f172a;border:2px solid #e2e8f0;display:flex;flex-direction:column;align-items:center;justify-content:space-evenly;padding:2px 0;box-shadow:0 4px 10px rgba(0,0,0,.55);">
                    <span style="width:6px;height:6px;border-radius:9999px;background:#ef4444;box-shadow:0 0 4px #ef4444;"></span>
                    <span style="width:6px;height:6px;border-radius:9999px;background:#facc15;box-shadow:0 0 4px #facc15;"></span>
                    <span style="width:6px;height:6px;border-radius:9999px;background:#22c55e;box-shadow:0 0 4px #22c55e;"></span>
                </div>`;
            }
            const cfg = {
                radar_fixo: { bg: '#dc2626', icon: 'fa-camera', title: speed ? `${speed}` : 'R' },
                radar_movel: { bg: '#f97316', icon: 'fa-satellite-dish', title: speed ? `${speed}` : 'M' },
                lombada: { bg: '#f59e0b', icon: 'fa-road', title: '' },
                pare: { bg: '#ef4444', icon: 'fa-octagon-exclamation', title: 'P' },
                alpr: { bg: '#6366f1', icon: 'fa-video', title: 'LPR' },
                blitz: { bg: '#2563eb', icon: 'fa-shield-alt', title: 'P2P' },
                perigo: { bg: '#ea580c', icon: 'fa-exclamation-triangle', title: '!' }
            }[kind] || { bg: '#64748b', icon: 'fa-map-pin', title: '' };
            return `<div style="width:26px;height:26px;border-radius:9999px;background:${cfg.bg};color:#fff;border:2px solid #fff;display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:900;box-shadow:0 3px 8px rgba(0,0,0,.45);">
                ${cfg.title && kind.includes('radar') ? esc(cfg.title) : `<i class="fas ${cfg.icon}"></i>`}
            </div>`;
        },

        markerBadge(kind, speed) {
            return L.divIcon({
                className: 'nav-poi-pin',
                iconSize: [26, 32],
                iconAnchor: [13, 16],
                html: this.markerBadgeHtml(kind, speed)
            });
        },

        renderGlMarkerBucket(bucketKey, items, popupFn) {
            if (!this.glMap || typeof maplibregl === 'undefined') return;
            (this.glPoiMarkers[bucketKey] || []).forEach((m) => { try { m.remove(); } catch {} });
            this.glPoiMarkers[bucketKey] = [];
            for (const f of items.slice(0, 120)) {
                const el = document.createElement('div');
                el.style.cursor = 'pointer';
                el.innerHTML = this.markerBadgeHtml(f.kind, f.speed);
                const popup = new maplibregl.Popup({ offset: 16, closeButton: false }).setHTML(popupFn(f));
                const mk = new maplibregl.Marker({ element: el, anchor: 'center' })
                    .setLngLat([f.lon, f.lat])
                    .setPopup(popup)
                    .addTo(this.glMap);
                this.glPoiMarkers[bucketKey].push(mk);
            }
        },

        renderOsmMarkers() {
            if (this.engine === 'maplibre' && this.glMap) {
                this.renderGlMarkerBucket('osm', this.osmFeatures, (f) => `<strong>${esc(f.label)}</strong>${f.speed ? `<br>Limite: <b>${f.speed} km/h</b>` : ''}<br><span style="opacity:.7">Fonte: OpenStreetMap</span>`);
                return;
            }
            if (!this.osmLayer || typeof L === 'undefined') return;
            this.osmLayer.clearLayers();
            for (const f of this.osmFeatures) {
                const icon = this.markerBadge(f.kind, f.speed);
                L.marker([f.lat, f.lon], { icon })
                    .bindPopup(`<strong>${esc(f.label)}</strong>${f.speed ? `<br>Limite: <b>${f.speed} km/h</b>` : ''}<br><span style="opacity:.7">Fonte: OpenStreetMap</span>`)
                    .addTo(this.osmLayer);
            }
        },

        renderCustomMarkers() {
            const cntEl = document.getElementById('nav-custom-count');
            if (cntEl) cntEl.textContent = `${this.customRadars.length}`;
            if (this.engine === 'maplibre' && this.glMap) {
                this.renderGlMarkerBucket('custom', this.customRadars, (f) => `<strong>${esc(f.label)}</strong>${f.speed ? `<br>Limite: <b>${f.speed} km/h</b>` : ''}<br><span style="opacity:.7">MapaRadar / GPX local</span>`);
                return;
            }
            if (!this.customLayer || typeof L === 'undefined') return;
            this.customLayer.clearLayers();
            for (const f of this.customRadars) {
                const icon = this.markerBadge(f.kind, f.speed);
                L.marker([f.lat, f.lon], { icon })
                    .bindPopup(`<strong>${esc(f.label)}</strong>${f.speed ? `<br>Limite: <b>${f.speed} km/h</b>` : ''}<br><span style="opacity:.7">Arquivo MapaRadar / GPX local</span>`)
                    .addTo(this.customLayer);
            }
        },

        subscribeP2pAround(lat, lon) {
            const gun = (typeof window.CommunitySync !== 'undefined' && window.CommunitySync.getGun?.()) || null;
            if (!gun) return;
            const latB = Math.round(lat * 10);
            const lonB = Math.round(lon * 10);
            const cellKey = `${latB}_${lonB}`;
            if (this.p2pSubscribedCells.has(cellKey)) return;
            this.p2pSubscribedCells.add(cellKey);

            gun.get('societe_nav_alerts_v1').get(cellKey).map().on((val, id) => {
                if (!val || typeof val !== 'object' || !Number.isFinite(val.lat) || !Number.isFinite(val.lon)) return;
                const now = Date.now();
                if (val.expiresAt && now > val.expiresAt) {
                    this.p2pAlerts.delete(id);
                    this.renderP2pMarkers();
                    return;
                }
                if (Number(val.dismiss || 0) >= 2 && Number(val.dismiss || 0) > Number(val.confirm || 0)) {
                    this.p2pAlerts.delete(id);
                } else {
                    this.p2pAlerts.set(id, { ...val, id, cellKey });
                }
                this.renderP2pMarkers();
            });
        },

        reportP2pAlert(kind) {
            const gun = (typeof window.CommunitySync !== 'undefined' && window.CommunitySync.getGun?.()) || null;
            const { lat, lon, heading } = this.currentPos;
            const now = Date.now();
            const labels = {
                radar_movel: 'Radar Móvel (Comunidade)',
                blitz: 'Blitz / Polícia (Comunidade)',
                perigo: 'Perigo / Via Interditada'
            };
            const ttlMs = kind === 'perigo' ? 3 * 3600000 : 2 * 3600000;
            const id = `nav_${now}_${Math.random().toString(36).slice(2, 7)}`;
            const latB = Math.round(lat * 10);
            const lonB = Math.round(lon * 10);
            const cellKey = `${latB}_${lonB}`;
            const payload = {
                lat,
                lon,
                heading: Number.isFinite(heading) ? heading : null,
                kind,
                label: labels[kind] || 'Alerta na Via',
                createdAt: now,
                expiresAt: now + ttlMs,
                confirm: 1,
                dismiss: 0,
                author: (window.AppState?.username || 'Motorista').slice(0, 24)
            };

            this.p2pAlerts.set(id, { ...payload, id, cellKey });
            this.renderP2pMarkers();
            if (gun) {
                gun.get('societe_nav_alerts_v1').get(cellKey).get(id).put(payload);
                toast(`${payload.label} compartilhado via rede P2P!`, 'success');
            } else {
                toast(`${payload.label} marcado localmente neste dispositivo.`, 'info');
            }
            this.playBeep(740, 1);
        },

        renderP2pMarkers() {
            if (this.engine === 'maplibre' && this.glMap) {
                const now = Date.now();
                const list = [];
                for (const [id, a] of this.p2pAlerts.entries()) {
                    if (a.expiresAt && now > a.expiresAt) continue;
                    list.push({ ...a, id });
                }
                this.renderGlMarkerBucket('p2p', list, (a) => {
                    const minsAgo = Math.max(0, Math.round((now - (a.createdAt || now)) / 60000));
                    return `<div style="min-width:165px;font-size:12px;color:#0f172a;"><strong>${esc(a.label)}</strong><br><span style="opacity:.75">Há ${minsAgo} min · ${esc(a.author || 'Comunidade')}</span><div style="display:flex;gap:6px;margin-top:6px;"><button type="button" onclick="CockpitNav.voteP2p('${esc(a.id)}', true)" style="padding:3px 8px;border-radius:6px;background:#10b981;color:#fff;font-weight:700;">Ainda lá (${a.confirm || 1})</button><button type="button" onclick="CockpitNav.voteP2p('${esc(a.id)}', false)" style="padding:3px 8px;border-radius:6px;background:#ef4444;color:#fff;font-weight:700;">Já saiu</button></div></div>`;
                });
                return;
            }
            if (!this.p2pLayer || typeof L === 'undefined') return;
            this.p2pLayer.clearLayers();
            const now = Date.now();
            for (const [id, a] of this.p2pAlerts.entries()) {
                if (a.expiresAt && now > a.expiresAt) continue;
                const minsAgo = Math.max(0, Math.round((now - (a.createdAt || now)) / 60000));
                const icon = this.markerBadge(a.kind, null);
                const m = L.marker([a.lat, a.lon], { icon }).addTo(this.p2pLayer);
                m.bindPopup(`
                    <div style="min-width:170px;font-size:12px;">
                        <strong>${esc(a.label)}</strong><br>
                        <span style="opacity:.75">Há ${minsAgo} min · por ${esc(a.author || 'Comunidade')}</span><br>
                        <div style="display:flex;gap:6px;margin-top:6px;">
                            <button type="button" onclick="CockpitNav.voteP2p('${esc(id)}', true)" style="padding:3px 8px;border-radius:6px;background:#10b981;color:#fff;font-weight:700;">Ainda lá (${a.confirm || 1})</button>
                            <button type="button" onclick="CockpitNav.voteP2p('${esc(id)}', false)" style="padding:3px 8px;border-radius:6px;background:#ef4444;color:#fff;font-weight:700;">Já saiu</button>
                        </div>
                    </div>
                `);
            }
        },

        voteP2p(id, stillThere) {
            const a = this.p2pAlerts.get(id);
            if (!a) return;
            const next = {
                ...a,
                confirm: stillThere ? Number(a.confirm || 1) + 1 : Number(a.confirm || 1),
                dismiss: !stillThere ? Number(a.dismiss || 0) + 1 : Number(a.dismiss || 0),
                expiresAt: stillThere ? Date.now() + 30 * 60000 : a.expiresAt
            };
            const gun = (typeof window.CommunitySync !== 'undefined' && window.CommunitySync.getGun?.()) || null;
            if (gun && a.cellKey) {
                const { id: _i, cellKey: _c, ...clean } = next;
                gun.get('societe_nav_alerts_v1').get(a.cellKey).get(id).put(clean);
            }
            if (!stillThere && next.dismiss >= 2) this.p2pAlerts.delete(id);
            else this.p2pAlerts.set(id, next);
            this.renderP2pMarkers();
            this.map?.closePopup();
        },

        importCustomRadarFile(file) {
            if (!file) return;
            const reader = new FileReader();
            reader.onload = () => {
                const text = String(reader.result || '');
                const parsed = [];
                const name = file.name.toLowerCase();

                if (name.endsWith('.gpx') || text.includes('<gpx') || text.includes('<wpt')) {
                    const doc = new DOMParser().parseFromString(text, 'text/xml');
                    doc.querySelectorAll('wpt').forEach((wpt, idx) => {
                        const lat = parseFloat(wpt.getAttribute('lat'));
                        const lon = parseFloat(wpt.getAttribute('lon'));
                        const wName = wpt.querySelector('name')?.textContent || '';
                        const spdMatch = wName.match(/(\d{2,3})/);
                        const speed = spdMatch ? parseInt(spdMatch[1], 10) : null;
                        const isMobile = /m[oó]vel|mobile|pol[ií]cia/i.test(wName);
                        if (Number.isFinite(lat) && Number.isFinite(lon)) {
                            parsed.push({
                                id: `gpx_${idx}`,
                                lat,
                                lon,
                                speed,
                                kind: isMobile ? 'radar_movel' : 'radar_fixo',
                                label: wName || (isMobile ? 'Radar Móvel (GPX)' : 'Radar Fixo (GPX)')
                            });
                        }
                    });
                } else {
                    // iGO / MapaRadar TXT (X,Y,TYPE,SPEED,DirType,Direction) ou CSV (lat,lon,...)
                    const lines = text.split(/\r?\n/);
                    for (let i = 0; i < lines.length; i++) {
                        const ln = lines[i].trim();
                        if (!ln || ln.startsWith('#') || /^x[,;\t ]+y/i.test(ln) || /^lat/i.test(ln)) continue;
                        const cols = ln.split(/[,;\t]/).map((s) => s.trim().replace(/^"|"$/g, ''));
                        if (cols.length < 2) continue;
                        const c0 = parseFloat(cols[0]);
                        const c1 = parseFloat(cols[1]);
                        if (!Number.isFinite(c0) || !Number.isFinite(c1)) continue;

                        // Heurística iGO vs lat/lon: Brasil lat ~ -34..+5, lon ~ -74..-34
                        let lat = c0, lon = c1;
                        const looksLikeIgoLonLat = Math.abs(c0) > 33 && Math.abs(c1) < 35;
                        if (looksLikeIgoLonLat || cols.length >= 5) {
                            lon = c0;
                            lat = c1;
                        }
                        const rawType = Number(cols[2]);
                        const speed = Number.isFinite(Number(cols[3])) && Number(cols[3]) > 0 ? Number(cols[3]) : null;
                        const dir = Number.isFinite(Number(cols[5])) ? Number(cols[5]) : null;
                        let kind = 'radar_fixo';
                        let label = 'Radar Fixo (MapaRadar)';
                        if (rawType === 5) { kind = 'radar_movel'; label = 'Radar Móvel (MapaRadar)'; }
                        else if (rawType === 2 || rawType === 3) { kind = 'semaforo_radar'; label = 'Semáforo c/ Radar'; }
                        parsed.push({ id: `mr_${i}`, lat, lon, speed, dir, kind, label });
                    }
                }

                if (!parsed.length) {
                    toast('Nenhum ponto de radar válido encontrado neste arquivo.', 'warning');
                    return;
                }
                this.customRadars = parsed;
                this.saveCustomRadars();
                this.renderCustomMarkers();
                toast(`${parsed.length} radares importados com sucesso (armazenados offline)!`, 'success');
                if (this.map && parsed[0]) {
                    this.map.setView([parsed[0].lat, parsed[0].lon], 13);
                    this.autoFollow = false;
                    this.syncControlButtons();
                }
            };
            reader.readAsText(file);
        },

        evaluateNearbyHazards() {
            const alertEl = document.getElementById('nav-radar-alert');
            if (!alertEl) return;

            const all = [
                ...this.osmFeatures,
                ...this.customRadars,
                ...[...this.p2pAlerts.values()]
            ];
            const { lat, lon, heading, speedKmh } = this.currentPos;

            let closest = null;
            let closestDist = Infinity;
            for (const item of all) {
                const d = haversineMeters(lat, lon, item.lat, item.lon);
                if (d > 520) continue;

                // Filtro de cone direcional (±48°) estilo catchcam/radares-anunciados quando temos heading
                if (this.coneOnlyEnabled && Number.isFinite(heading) && speedKmh >= 6) {
                    const bearing = calcBearing(lat, lon, item.lat, item.lon);
                    if (angleDiff(heading, bearing) > 48) continue;
                    if (Number.isFinite(item.dir) && angleDiff(heading, item.dir) > 65) continue;
                }

                const priority = item.kind.includes('radar') || item.kind === 'blitz' ? 0 : 1;
                if (!closest || (priority === 0 && d < closestDist) || (d < closestDist && priority <= 1)) {
                    closest = item;
                    closestDist = d;
                }
            }

            if (!closest) {
                alertEl.classList.add('hidden');
                return;
            }

            const urgent = closestDist <= 260;
            alertEl.classList.remove('hidden');
            alertEl.className = `rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-3 border shadow-lg transition ${
                urgent ? 'bg-rose-600 text-white border-rose-400 animate-pulse' : 'bg-amber-500/95 text-slate-950 border-amber-300'
            }`;
            alertEl.innerHTML = `
                <div class="flex items-center gap-2.5 min-w-0">
                    <i class="fas ${closest.kind.includes('radar') ? 'fa-camera' : closest.kind === 'blitz' ? 'fa-shield-alt' : 'fa-traffic-light'} text-base shrink-0"></i>
                    <div class="min-w-0">
                        <div class="text-xs font-extrabold truncate">${esc(closest.label)} à frente</div>
                        <div class="text-[11px] font-bold opacity-90">${Math.round(closestDist)} metros${closest.speed ? ` · Limite ${closest.speed} km/h` : ''}</div>
                    </div>
                </div>
                ${closest.speed ? `<span class="w-9 h-9 rounded-full bg-white text-rose-700 border-2 border-rose-600 font-black text-xs flex items-center justify-center shrink-0">${closest.speed}</span>` : ''}
            `;

            const key = `${closest.id}_${urgent ? 'u' : 'w'}`;
            if (urgent && (this.lastAlertKey !== key || Date.now() - this.lastAlertTs > 15000)) {
                this.lastAlertKey = key;
                this.lastAlertTs = Date.now();
                this.playBeep(880, 2);
                const spdPart = closest.speed ? ` de ${closest.speed} quilômetros por hora` : '';
                this.speak(`Atenção: ${closest.label}${spdPart} a ${Math.round(closestDist)} metros.`);
            }
        },

        syncControlButtons() {
            const followBtn = document.getElementById('nav-follow-btn');
            const voiceBtn = document.getElementById('nav-voice-btn');
            const coneBtn = document.getElementById('nav-cone-btn');
            if (followBtn) {
                followBtn.className = `px-2.5 py-2 min-h-[40px] rounded-xl text-[11px] font-bold flex items-center gap-1 transition ${
                    this.autoFollow ? 'accent-bg text-white shadow-sm' : 'bg-slate-500/15 hover:bg-slate-500/25'
                }`;
            }
            if (voiceBtn) {
                voiceBtn.innerHTML = `<i class="fas ${this.voiceEnabled ? 'fa-volume-up text-emerald-500' : 'fa-volume-mute opacity-50'}"></i><span class="hidden sm:inline">${this.voiceEnabled ? 'Voz' : 'Mudo'}</span>`;
            }
            if (coneBtn) {
                coneBtn.className = `px-2.5 py-2 min-h-[40px] rounded-xl text-[11px] font-bold flex items-center gap-1 transition ${
                    this.coneOnlyEnabled ? 'accent-bg text-white shadow-sm' : 'bg-slate-500/15 hover:bg-slate-500/25'
                }`;
            }
            const aa3d = document.querySelector('[data-aa-nav="3d"]');
            if (aa3d) {
                aa3d.textContent = this.is3d ? '3D' : '2D';
                aa3d.classList.toggle('border-cyan-400/60', this.is3d);
            }
            const aaVoice = document.querySelector('[data-aa-nav="voice"]');
            if (aaVoice) {
                aaVoice.innerHTML = `<i class="fas ${this.voiceEnabled ? 'fa-volume-up text-emerald-400' : 'fa-volume-mute text-slate-400'} text-xs"></i>`;
            }
        },

        onOpenPanel() {
            if (!this.initialized) {
                this.initialized = true;
                this.loadPrefs();
                this.bindEvents();
            }
            this.ensureMap();
            this.startGps();
            this.syncControlButtons();
            this.updateSpeedHud();
            this.subscribeP2pAround(this.currentPos.lat, this.currentPos.lon);
            this.updateOsmCountBadge();
            if (!this.osmFeatures.length) {
                this.fetchOsmCamerasAndSigns(false, { radius: 8000 });
            }
        },

        bindEvents() {
            if (this.bound) return;
            this.bound = true;

            const destInput = document.getElementById('nav-dest-input');
            destInput?.addEventListener('input', (e) => {
                clearTimeout(this.searchTimer);
                this.searchTimer = setTimeout(() => this.searchDestination(e.target.value), 380);
            });
            document.getElementById('nav-search-form')?.addEventListener('submit', (e) => {
                e.preventDefault();
                this.searchDestination(destInput?.value || '');
            });
            document.getElementById('nav-search-results')?.addEventListener('click', (e) => {
                const btn = e.target.closest('[data-nav-pick-dest]');
                if (!btn) return;
                const lat = Number(btn.dataset.lat);
                const lon = Number(btn.dataset.lon);
                const name = btn.dataset.name || 'Destino';
                if (destInput) destInput.value = name;
                this.routeTo(lat, lon, name);
            });

            document.getElementById('nav-follow-btn')?.addEventListener('click', () => {
                this.autoFollow = !this.autoFollow;
                if (this.autoFollow) {
                    if (this.glMap) {
                        this.glMap.easeTo({ center: [this.currentPos.lon, this.currentPos.lat], zoom: Math.max(this.glMap.getZoom(), 16.5), pitch: this.is3d ? 60 : 0, duration: 450 });
                    } else if (this.map) {
                        this.map.setView([this.currentPos.lat, this.currentPos.lon], Math.max(this.map.getZoom(), 15));
                    }
                }
                this.syncControlButtons();
            });
            document.getElementById('nav-voice-btn')?.addEventListener('click', () => {
                this.voiceEnabled = !this.voiceEnabled;
                this.savePrefs();
                this.syncControlButtons();
            });
            document.getElementById('nav-cone-btn')?.addEventListener('click', () => {
                this.coneOnlyEnabled = !this.coneOnlyEnabled;
                this.savePrefs();
                this.syncControlButtons();
                toast(this.coneOnlyEnabled ? 'Alertas filtrados só no sentido da via (±48°)' : 'Alertas em 360° ao redor', 'info');
            });
            document.getElementById('nav-scan-osm-btn')?.addEventListener('click', () => this.fetchOsmCamerasAndSigns(true, { radius: 8000 }));
            document.getElementById('nav-download-radars-btn')?.addEventListener('click', () => this.downloadLocalRadars());
            document.getElementById('nav-hud-speed-card')?.addEventListener('click', () => this.cycleManualSpeedLimit());

            document.getElementById('nav-maparadar-input')?.addEventListener('change', (e) => {
                const f = e.target.files?.[0];
                if (f) this.importCustomRadarFile(f);
                e.target.value = '';
            });
            document.getElementById('nav-clear-custom-btn')?.addEventListener('click', () => {
                if (!this.customRadars.length) return;
                this.customRadars = [];
                this.saveCustomRadars();
                this.renderCustomMarkers();
                toast('Radares importados removidos.', 'info');
            });

            document.getElementById('nav-report-mobile-btn')?.addEventListener('click', () => this.reportP2pAlert('radar_movel'));
            document.getElementById('nav-report-blitz-btn')?.addEventListener('click', () => this.reportP2pAlert('blitz'));
            document.getElementById('nav-report-hazard-btn')?.addEventListener('click', () => this.reportP2pAlert('perigo'));
        }
    };

    window.CockpitNav = CockpitNav;
})();
