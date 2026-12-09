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

        lastOverpassFetch: { lat: null, lon: null, ts: 0 },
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
            return document.documentElement.classList.contains('dark');
        },

        applyTileTheme() {
            if (!this.map || typeof L === 'undefined') return;
            const dark = this.isDarkTheme();
            const mapBox = document.getElementById('cockpit-nav-map');
            if (mapBox) mapBox.classList.toggle('nav-map-dark', dark);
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

        ensureMap() {
            const box = document.getElementById('cockpit-nav-map');
            if (!box) return false;
            if (typeof L === 'undefined') {
                box.innerHTML = `<div class="h-full flex items-center justify-center text-xs text-slate-400 p-4 text-center">Carregando biblioteca de mapa Leaflet...</div>`;
                return false;
            }
            if (!this.map) {
                this.map = L.map(box, { zoomControl: false, attributionControl: true }).setView([this.currentPos.lat, this.currentPos.lon], 15);
                L.control.zoom({ position: 'bottomright' }).addTo(this.map);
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
                this.renderCustomMarkers();
                this.syncGeoFallbackCenter();
            } else {
                this.applyTileTheme();
                setTimeout(() => { try { this.map?.invalidateSize(); } catch {} }, 120);
            }
            return true;
        },

        async syncGeoFallbackCenter() {
            if (this.currentPos.real) return;
            try {
                const g = await fetchJsonSafe('https://get.geojs.io/v1/ip/geo.json', {}, 3500);
                if (!this.currentPos.real && g?.latitude && g?.longitude) {
                    this.currentPos.lat = Number(g.latitude);
                    this.currentPos.lon = Number(g.longitude);
                    this.map?.setView([this.currentPos.lat, this.currentPos.lon], 14);
                    this.updateCarMarker();
                    this.subscribeP2pAround(this.currentPos.lat, this.currentPos.lon);
                }
            } catch {}
        },

        updateCarMarker() {
            if (!this.map || typeof L === 'undefined') return;
            const rot = Number.isFinite(this.currentPos.heading) ? this.currentPos.heading : 0;
            const icon = L.divIcon({
                className: 'nav-car-marker',
                iconSize: [34, 34],
                iconAnchor: [17, 17],
                html: `<div style="width:34px;height:34px;border-radius:9999px;background:rgba(16,185,129,0.22);display:flex;align-items:center;justify-content:center;border:2px solid #10b981;box-shadow:0 4px 12px rgba(0,0,0,.35);transform:rotate(${rot}deg);transition:transform 0.3s ease;">
                    <i class="fas fa-location-arrow" style="color:#10b981;font-size:14px;transform:rotate(-45deg);"></i>
                </div>`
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

            // Auto-refresh Overpass apenas se andou > 2.2 km e passou > 60s
            if (this.lastOverpassFetch.lat === null || (
                haversineMeters(this.lastOverpassFetch.lat, this.lastOverpassFetch.lon, lat, lon) > 2200 &&
                now - this.lastOverpassFetch.ts > 60000
            )) {
                this.fetchOsmCamerasAndSigns(false);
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

                this.routeLayer?.clearLayers();
                if (this.map && typeof L !== 'undefined' && coords.length) {
                    const poly = L.polyline(coords, { color: '#3b82f6', weight: 6, opacity: 0.88 }).addTo(this.routeLayer);
                    L.marker([destLat, destLon]).bindPopup(`<strong>${esc(destName)}</strong>`).addTo(this.routeLayer);
                    this.map.fitBounds(poly.getBounds(), { padding: [36, 36] });
                    this.autoFollow = false;
                    this.syncControlButtons();
                }

                this.evaluateActiveRoute();
                const firstText = steps[0] ? this.formatManeuverPt(steps[0]) : 'Rota iniciada';
                this.speak(`Rota para ${destName}. ${fmtDist(route.distance)}, aproximadamente ${fmtDuration(route.duration)}. ${firstText}`);
                this.fetchOsmCamerasAndSigns(true);
            } catch {
                toast('Não foi possível calcular a rota OSRM agora.', 'error');
                if (banner) banner.classList.add('hidden');
            }
        },

        clearRoute() {
            this.activeRoute = null;
            this.routeLayer?.clearLayers();
            document.getElementById('nav-maneuver-banner')?.classList.add('hidden');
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
        },

        async fetchOsmCamerasAndSigns(force = false) {
            const { lat, lon } = this.currentPos;
            const now = Date.now();
            if (!force && this.lastOverpassFetch.ts && now - this.lastOverpassFetch.ts < 60000) return;

            const bucketKey = `${lat.toFixed(2)}_${lon.toFixed(2)}`;
            try {
                const rawCache = JSON.parse(localStorage.getItem(OVERPASS_CACHE_KEY) || '{}');
                const cached = rawCache[bucketKey];
                if (!force && cached && now - cached.ts < 30 * 60 * 1000 && Array.isArray(cached.items)) {
                    this.osmFeatures = cached.items;
                    this.lastOverpassFetch = { lat, lon, ts: now };
                    this.renderOsmMarkers();
                    this.updateCurrentRoadLimit();
                    return;
                }
            } catch {}

            const radius = 2500;
            const query = `[out:json][timeout:14];
(
  node["highway"="speed_camera"](around:${radius},${lat},${lon});
  node["enforcement"~"maxspeed|red_light"](around:${radius},${lat},${lon});
  node["man_made"="surveillance"]["surveillance:type"="ALPR"](around:${radius},${lat},${lon});
  node["highway"="traffic_signals"](around:${radius},${lat},${lon});
  node["traffic_calming"~"bump|table|hump"](around:${radius},${lat},${lon});
  node["highway"~"stop|give_way"](around:${radius},${lat},${lon});
  way["highway"]["maxspeed"](around:120,${lat},${lon});
);
out center 250;`;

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
            if (!data || !Array.isArray(data.elements)) {
                if (force) toast('Overpass temporariamente ocupado; tente novamente em instantes.', 'warning');
                return;
            }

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

            this.osmFeatures = items;
            if (roadLimit) this.currentRoadLimit = roadLimit;
            if (roadName) this.currentRoadName = roadName;
            this.lastOverpassFetch = { lat, lon, ts: now };

            try {
                const rawCache = JSON.parse(localStorage.getItem(OVERPASS_CACHE_KEY) || '{}');
                rawCache[bucketKey] = { ts: now, items: items.slice(0, 350) };
                const keys = Object.keys(rawCache);
                if (keys.length > 8) delete rawCache[keys[0]];
                localStorage.setItem(OVERPASS_CACHE_KEY, JSON.stringify(rawCache));
            } catch {}

            this.renderOsmMarkers();
            this.updateSpeedHud();
            if (force) {
                const cams = items.filter((x) => x.kind === 'radar_fixo' || x.kind === 'semaforo_radar').length;
                const sigs = items.filter((x) => x.kind === 'semaforo' || x.kind === 'lombada' || x.kind === 'pare').length;
                toast(`Área mapeada: ${cams} radar(es) e ${sigs} semáforo(s)/sinais via OSM.`, 'success');
            }
        },

        updateCurrentRoadLimit() {
            // já atualizado via fetchOsmCamerasAndSigns e proximidade
        },

        markerBadge(kind, speed) {
            const cfg = {
                radar_fixo: { bg: '#dc2626', icon: 'fa-camera', title: speed ? `${speed}` : 'R' },
                radar_movel: { bg: '#f97316', icon: 'fa-satellite-dish', title: speed ? `${speed}` : 'M' },
                semaforo_radar: { bg: '#b91c1c', icon: 'fa-traffic-light', title: 'S+R' },
                semaforo: { bg: '#eab308', icon: 'fa-traffic-light', title: '' },
                lombada: { bg: '#f59e0b', icon: 'fa-road', title: '' },
                pare: { bg: '#ef4444', icon: 'fa-octagon-exclamation', title: 'P' },
                alpr: { bg: '#6366f1', icon: 'fa-video', title: 'LPR' },
                blitz: { bg: '#2563eb', icon: 'fa-shield-alt', title: 'P2P' },
                perigo: { bg: '#ea580c', icon: 'fa-exclamation-triangle', title: '!' }
            }[kind] || { bg: '#64748b', icon: 'fa-map-pin', title: '' };

            return L.divIcon({
                className: 'nav-poi-pin',
                iconSize: [26, 26],
                iconAnchor: [13, 13],
                html: `<div style="width:26px;height:26px;border-radius:9999px;background:${cfg.bg};color:#fff;border:2px solid #fff;display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:900;box-shadow:0 2px 6px rgba(0,0,0,.4);">
                    ${cfg.title && kind.includes('radar') ? esc(cfg.title) : `<i class="fas ${cfg.icon}"></i>`}
                </div>`
            });
        },

        renderOsmMarkers() {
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
            if (!this.customLayer || typeof L === 'undefined') return;
            this.customLayer.clearLayers();
            for (const f of this.customRadars) {
                const icon = this.markerBadge(f.kind, f.speed);
                L.marker([f.lat, f.lon], { icon })
                    .bindPopup(`<strong>${esc(f.label)}</strong>${f.speed ? `<br>Limite: <b>${f.speed} km/h</b>` : ''}<br><span style="opacity:.7">Arquivo MapaRadar / GPX local</span>`)
                    .addTo(this.customLayer);
            }
            const cntEl = document.getElementById('nav-custom-count');
            if (cntEl) cntEl.textContent = `${this.customRadars.length}`;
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
            if (!this.osmFeatures.length) {
                this.fetchOsmCamerasAndSigns(false);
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
                if (this.autoFollow && this.map) {
                    this.map.setView([this.currentPos.lat, this.currentPos.lon], Math.max(this.map.getZoom(), 15));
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
            document.getElementById('nav-scan-osm-btn')?.addEventListener('click', () => this.fetchOsmCamerasAndSigns(true));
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
