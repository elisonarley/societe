/* =====================================================================
 * SOCIÉTÉ UNIVERSAL — REDE & DIAGNÓSTICO (MEU IP + SPEEDTEST)
 *  1. NetworkIPApp (myip): IPv4/IPv6 real, Provedor/ISP, ASN, Geo, rDNS & WebRTC/CGNAT check
 *  2. SpeedTestApp (speedtest): Ping, Jitter, Download & Upload em tempo real + Histórico local
 * ===================================================================== */
(function () {
    'use strict';

    const SPEED_HISTORY_KEY = 'societe_speedtest_v1';

    const esc = (val) => (typeof window.escapeHtml === 'function'
        ? window.escapeHtml(String(val ?? ''))
        : String(val ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;'));

    const toast = (msg, type = 'info') => {
        if (typeof window.showToast === 'function') window.showToast(msg, type);
    };

    const syncBadges = () => {
        if (typeof window.ToolsAccordion !== 'undefined') window.ToolsAccordion.syncLivePills();
    };

    async function fetchJsonTimed(url, ms = 7000) {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), ms);
        try {
            const res = await fetch(url, { signal: ctrl.signal, cache: 'no-store' });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return await res.json();
        } finally {
            clearTimeout(t);
        }
    }

    async function fetchTextTimed(url, ms = 6000) {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), ms);
        try {
            const res = await fetch(url, { signal: ctrl.signal, cache: 'no-store' });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return await res.text();
        } finally {
            clearTimeout(t);
        }
    }

    // =================================================================
    // 1. MEU IP & PROVEDOR (IPv4 / IPv6 + ISP / ASN / GEO / rDNS / NAT)
    // =================================================================
    const NetworkIPApp = {
        state: {
            loading: false,
            info: null,
            ipv4: '',
            ipv6: '',
            rdns: '',
            localIps: [],
        },

        $(id) { return document.getElementById(id); },

        async detectWebRtcLocalIps() {
            if (typeof RTCPeerConnection === 'undefined') return [];
            return new Promise((resolve) => {
                const found = new Set();
                let pc = null;
                let done = false;
                const finish = () => {
                    if (done) return;
                    done = true;
                    try { pc?.close(); } catch (_) {}
                    resolve([...found]);
                };
                try {
                    pc = new RTCPeerConnection({ iceServers: [] });
                    pc.createDataChannel('societe-ip');
                    pc.onicecandidate = (e) => {
                        const cand = e?.candidate?.candidate || '';
                        const matches = cand.match(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g);
                        if (matches) matches.forEach(ip => found.add(ip));
                    };
                    pc.createOffer()
                        .then(offer => pc.setLocalDescription(offer))
                        .catch(() => finish());
                    setTimeout(finish, 900);
                } catch (_) {
                    finish();
                }
            });
        },

        async resolvePtr(ip) {
            if (!ip || ip.includes(':')) return '';
            const rev = ip.split('.').reverse().join('.') + '.in-addr.arpa';
            try {
                const res = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(rev)}&type=PTR`, {
                    headers: { accept: 'application/dns-json' },
                    cache: 'no-store',
                });
                if (!res.ok) return '';
                const data = await res.json();
                const ans = Array.isArray(data?.Answer) ? data.Answer[0]?.data : '';
                return ans ? String(ans).replace(/\.$/, '') : '';
            } catch (_) {
                return '';
            }
        },

        async fetchIspMetadata(targetIp = '') {
            const suffix = targetIp ? encodeURIComponent(targetIp) : '';
            const providers = [
                async () => {
                    const d = await fetchJsonTimed(`https://ipwho.is/${suffix}`, 6500);
                    if (!d || d.success === false) throw new Error(d?.message || 'ipwho.is failed');
                    return {
                        ip: d.ip,
                        type: d.type || (d.ip?.includes(':') ? 'IPv6' : 'IPv4'),
                        isp: d.connection?.isp || d.connection?.org || '',
                        org: d.connection?.org || d.connection?.isp || '',
                        asn: d.connection?.asn ? `AS${d.connection.asn}` : '',
                        domain: d.connection?.domain || '',
                        city: d.city || '',
                        region: d.region || d.region_code || '',
                        country: d.country || '',
                        countryCode: d.country_code || '',
                        postal: d.postal || '',
                        lat: d.latitude,
                        lon: d.longitude,
                        timezone: d.timezone?.id || '',
                        utcOffset: d.timezone?.utc || '',
                        isProxy: Boolean(d.security?.proxy || d.security?.vpn || d.security?.tor),
                        isHosting: Boolean(d.security?.hosting),
                        providerSource: 'ipwho.is',
                    };
                },
                async () => {
                    const url = targetIp ? `https://ipapi.co/${suffix}/json/` : 'https://ipapi.co/json/';
                    const d = await fetchJsonTimed(url, 6500);
                    if (!d || d.error) throw new Error(d?.reason || 'ipapi.co failed');
                    return {
                        ip: d.ip,
                        type: d.version || (d.ip?.includes(':') ? 'IPv6' : 'IPv4'),
                        isp: d.org || '',
                        org: d.org || '',
                        asn: d.asn || '',
                        domain: '',
                        city: d.city || '',
                        region: d.region || d.region_code || '',
                        country: d.country_name || d.country || '',
                        countryCode: d.country_code || '',
                        postal: d.postal || '',
                        lat: d.latitude,
                        lon: d.longitude,
                        timezone: d.timezone || '',
                        utcOffset: d.utc_offset || '',
                        isProxy: false,
                        isHosting: false,
                        providerSource: 'ipapi.co',
                    };
                },
                async () => {
                    const url = targetIp ? `https://ipinfo.io/${suffix}/json` : 'https://ipinfo.io/json';
                    const d = await fetchJsonTimed(url, 6500);
                    if (!d?.ip) throw new Error('ipinfo.io failed');
                    const [lat, lon] = String(d.loc || '').split(',');
                    const orgMatch = String(d.org || '').match(/^(AS\d+)\s+(.*)$/);
                    return {
                        ip: d.ip,
                        type: d.ip?.includes(':') ? 'IPv6' : 'IPv4',
                        isp: orgMatch ? orgMatch[2] : (d.org || ''),
                        org: d.org || '',
                        asn: orgMatch ? orgMatch[1] : '',
                        domain: '',
                        city: d.city || '',
                        region: d.region || '',
                        country: d.country || '',
                        countryCode: d.country || '',
                        postal: d.postal || '',
                        lat: lat || '',
                        lon: lon || '',
                        timezone: d.timezone || '',
                        utcOffset: '',
                        isProxy: false,
                        isHosting: false,
                        providerSource: 'ipinfo.io',
                    };
                },
            ];

            for (const fn of providers) {
                try {
                    const out = await fn();
                    if (out?.ip) return out;
                } catch (_) {}
            }
            return null;
        },

        async detectAll() {
            if (this.state.loading) return;
            this.state.loading = true;
            this.renderStatus('Consultando IP real, provedor, ASN e rota...');

            const [v4Res, v6Res, cfTraceRes, localIps] = await Promise.allSettled([
                fetchJsonTimed('https://api4.ipify.org?format=json', 4500).then(d => d?.ip || ''),
                fetchJsonTimed('https://api6.ipify.org?format=json', 4500).then(d => d?.ip || ''),
                fetchTextTimed('https://1.1.1.1/cdn-cgi/trace', 4500),
                this.detectWebRtcLocalIps(),
            ]);

            let ipv4 = v4Res.status === 'fulfilled' ? v4Res.value : '';
            let ipv6 = v6Res.status === 'fulfilled' ? v6Res.value : '';
            if (cfTraceRes.status === 'fulfilled') {
                const m = cfTraceRes.value.match(/^ip=(.+)$/m);
                const traceIp = m ? m[1].trim() : '';
                if (traceIp && traceIp.includes(':') && !ipv6) ipv6 = traceIp;
                if (traceIp && !traceIp.includes(':') && !ipv4) ipv4 = traceIp;
            }

            const primaryIp = ipv4 || ipv6 || '';
            const info = await this.fetchIspMetadata(primaryIp);
            if (info && !ipv4 && info.ip && !info.ip.includes(':')) ipv4 = info.ip;
            if (info && !ipv6 && info.ip && info.ip.includes(':')) ipv6 = info.ip;

            const rdns = (ipv4 ? await this.resolvePtr(ipv4) : '');

            this.state.ipv4 = ipv4 || (info?.ip && !info.ip.includes(':') ? info.ip : '');
            this.state.ipv6 = ipv6;
            this.state.info = info;
            this.state.rdns = rdns;
            this.state.localIps = localIps.status === 'fulfilled' ? localIps.value : [];
            this.state.loading = false;

            this.render();
            syncBadges();
        },

        renderStatus(msg) {
            const box = this.$('myip-main-card');
            if (box && !this.state.info) {
                box.innerHTML = `<div class="p-6 text-center text-xs text-slate-400"><i class="fas fa-circle-notch fa-spin mr-1.5"></i>${esc(msg)}</div>`;
            }
        },

        render() {
            const box = this.$('myip-main-card');
            const grid = this.$('myip-details-grid');
            if (!box || !grid) return;

            const info = this.state.info;
            const mainIp = this.state.ipv4 || this.state.ipv6 || info?.ip || 'Indisponível';
            const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
            const connText = conn ? `${conn.effectiveType || '-'} · ${conn.downlink ? conn.downlink + ' Mbps est.' : ''} · RTT ${conn.rtt ?? '-'}ms` : 'Navegador padrão';

            if (!info && !this.state.ipv4 && !this.state.ipv6) {
                box.innerHTML = `<div class="p-6 text-center text-xs text-rose-500">Não foi possível consultar provedores externos de IP neste ambiente. Verifique sua conexão e clique em Atualizar.</div>`;
                grid.innerHTML = '';
                return;
            }

            const ispName = info?.isp || info?.org || 'Provedor não identificado';
            const locText = [info?.city, info?.region, info?.country].filter(Boolean).join(', ') || '-';
            const badges = [];
            if (info?.asn) badges.push(`<span class="px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-600 dark:text-sky-400 text-[10px] font-bold">${esc(info.asn)}</span>`);
            if (this.state.ipv6) badges.push(`<span class="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold">IPv6 Ativo</span>`);
            else badges.push(`<span class="px-2 py-0.5 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-500 text-[10px] font-bold">Somente IPv4</span>`);
            if (info?.isProxy) badges.push(`<span class="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-300 text-[10px] font-bold">VPN / Proxy Detectado</span>`);
            if (info?.isHosting) badges.push(`<span class="px-2 py-0.5 rounded-full bg-violet-500/15 text-violet-600 dark:text-violet-300 text-[10px] font-bold">Datacenter / Cloud</span>`);

            box.innerHTML = `
                <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div class="space-y-1.5 min-w-0">
                        <div class="text-[11px] uppercase tracking-wider font-bold text-slate-400">Seu IP Público Real</div>
                        <div class="text-2xl sm:text-3xl font-black font-mono tracking-tight text-slate-900 dark:text-white break-all">${esc(mainIp)}</div>
                        <div class="flex flex-wrap items-center gap-1.5">${badges.join('')}</div>
                    </div>
                    <div class="text-left sm:text-right space-y-1 shrink-0">
                        <div class="text-xs font-extrabold text-emerald-600 dark:text-emerald-400">${esc(ispName)}</div>
                        <div class="text-xs text-slate-500 dark:text-slate-400">${esc(locText)}</div>
                        <div class="text-[10px] font-mono text-slate-400">Fonte: ${esc(info?.providerSource || 'ipify')}</div>
                    </div>
                </div>
            `;

            const cards = [
                { k: 'IPv4 Público', v: this.state.ipv4 || 'Não detectado' },
                { k: 'IPv6 Público', v: this.state.ipv6 || 'Não disponível' },
                { k: 'Provedor (ISP)', v: info?.isp || '-' },
                { k: 'Organização / ASN', v: [info?.asn, info?.org].filter(Boolean).join(' · ') || '-' },
                { k: 'Hostname Reverso (rDNS)', v: this.state.rdns || 'Sem registro PTR' },
                { k: 'Localização', v: locText },
                { k: 'Coordenadas / CEP', v: (info?.lat && info?.lon) ? `${info.lat}, ${info.lon}${info.postal ? ` · ${info.postal}` : ''}` : '-' },
                { k: 'Fuso Horário', v: [info?.timezone, info?.utcOffset].filter(Boolean).join(' ') || Intl.DateTimeFormat().resolvedOptions().timeZone },
                { k: 'IP Local / LAN (WebRTC)', v: this.state.localIps.length ? this.state.localIps.join(', ') : 'Protegido / mDNS' },
                { k: 'Link / Navegador', v: connText },
            ];

            grid.innerHTML = cards.map(c => `
                <div class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-100 dark:border-slate-800">
                    <div class="text-[10px] font-bold uppercase text-slate-400">${esc(c.k)}</div>
                    <div class="text-xs font-mono font-bold mt-0.5 break-all text-slate-800 dark:text-slate-100">${esc(c.v)}</div>
                </div>
            `).join('');
        },

        bindEvents() {
            this.$('myip-refresh-btn')?.addEventListener('click', () => this.detectAll());
            this.$('myip-copy-btn')?.addEventListener('click', async () => {
                const ip = this.state.ipv4 || this.state.ipv6 || this.state.info?.ip;
                if (!ip) return;
                try { await navigator.clipboard.writeText(ip); toast(`IP ${ip} copiado!`, 'success'); } catch (_) {}
            });
            this.$('myip-osint-btn')?.addEventListener('click', () => {
                const ip = this.state.ipv4 || this.state.ipv6 || this.state.info?.ip;
                if (typeof window.ToolsAccordion !== 'undefined') window.ToolsAccordion.openApp('osint');
                const inp = document.getElementById('osint-input') || document.getElementById('osint-query');
                if (inp && ip) {
                    inp.value = ip;
                    toast(`IP ${ip} enviado para OSINT & IP!`, 'info');
                }
            });
            this.$('myip-export-btn')?.addEventListener('click', () => {
                const payload = {
                    checkedAt: new Date().toISOString(),
                    ipv4: this.state.ipv4,
                    ipv6: this.state.ipv6,
                    rdns: this.state.rdns,
                    localIps: this.state.localIps,
                    details: this.state.info,
                };
                const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8;' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `meu-ip-${this.state.ipv4 || 'rede'}.json`;
                a.click();
                URL.revokeObjectURL(url);
            });
        },
    };

    // =================================================================
    // 2. SPEEDTEST PRO (PING, JITTER, DOWNLOAD & UPLOAD)
    // =================================================================
    const SpeedTestApp = {
        state: {
            running: false,
            aborted: false,
            ctrl: null,
            ping: null,
            jitter: null,
            download: null,
            upload: null,
            phase: 'Pronto',
            history: [],
        },

        $(id) { return document.getElementById(id); },

        loadHistory() {
            try {
                const raw = localStorage.getItem(SPEED_HISTORY_KEY);
                const parsed = raw ? JSON.parse(raw) : [];
                if (Array.isArray(parsed)) this.state.history = parsed.slice(0, 20);
            } catch (_) {}
        },

        saveHistory() {
            try { localStorage.setItem(SPEED_HISTORY_KEY, JSON.stringify(this.state.history.slice(0, 20))); } catch (_) {}
        },

        updateGauge(mbps, phaseLabel, progressPct = 0) {
            const valEl = this.$('spd-gauge-val');
            const phaseEl = this.$('spd-phase-label');
            const barEl = this.$('spd-progress-bar');
            const arcEl = this.$('spd-gauge-arc');

            if (valEl) valEl.textContent = mbps != null ? Number(mbps).toFixed(1) : '0.0';
            if (phaseEl) phaseEl.textContent = phaseLabel || 'Pronto';
            if (barEl) barEl.style.width = `${Math.max(0, Math.min(100, progressPct))}%`;

            if (arcEl) {
                const ratio = Math.min(1, Math.log10((mbps || 0) + 1) / Math.log10(1001)); // escala log até 1 Gbps
                const total = 251.2;
                arcEl.style.strokeDashoffset = String(total * (1 - ratio));
            }
        },

        renderKpis() {
            const p = this.$('spd-kpi-ping');
            const j = this.$('spd-kpi-jitter');
            const d = this.$('spd-kpi-down');
            const u = this.$('spd-kpi-up');
            if (p) p.textContent = this.state.ping != null ? `${this.state.ping.toFixed(0)} ms` : '-';
            if (j) j.textContent = this.state.jitter != null ? `${this.state.jitter.toFixed(1)} ms` : '-';
            if (d) d.textContent = this.state.download != null ? `${this.state.download.toFixed(1)} Mbps` : '-';
            if (u) u.textContent = this.state.upload != null ? `${this.state.upload.toFixed(1)} Mbps` : (this.state.uploadNote || '-');

            const verdictEl = this.$('spd-verdict');
            if (verdictEl) {
                const dl = this.state.download || 0;
                const pg = this.state.ping ?? 999;
                if (!this.state.download && !this.state.ping) {
                    verdictEl.innerHTML = `<span class="text-xs text-slate-400">Clique em Iniciar Speedtest para medir latência, download e upload em tempo real.</span>`;
                } else {
                    const items = [
                        { label: 'Streaming 4K', ok: dl >= 25 },
                        { label: 'Videochamadas HD', ok: dl >= 5 && pg <= 120 },
                        { label: 'Jogos Online', ok: pg <= 60 && (this.state.jitter ?? 99) <= 20 },
                        { label: 'VPN / Trabalho Remoto', ok: dl >= 10 && pg <= 150 },
                    ];
                    verdictEl.innerHTML = items.map(it => `
                        <span class="px-2.5 py-1 rounded-xl text-[11px] font-bold ${it.ok ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' : 'bg-amber-500/15 text-amber-600 dark:text-amber-300'}">
                            <i class="fas ${it.ok ? 'fa-check-circle' : 'fa-exclamation-circle'} mr-1"></i>${esc(it.label)}
                        </span>
                    `).join('');
                }
            }
        },

        renderHistory() {
            const tbody = this.$('spd-history-tbody');
            if (!tbody) return;
            if (!this.state.history.length) {
                tbody.innerHTML = `<tr><td colspan="5" class="p-4 text-center text-xs text-slate-400">Nenhum teste registrado ainda.</td></tr>`;
                return;
            }
            tbody.innerHTML = this.state.history.map(h => `
                <tr class="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td class="p-2 text-[11px] font-mono text-slate-400">${esc(new Date(h.at).toLocaleString('pt-BR'))}</td>
                    <td class="p-2 font-mono font-bold">${esc(h.ping != null ? h.ping.toFixed(0) + ' ms' : '-')}</td>
                    <td class="p-2 font-mono text-slate-500">${esc(h.jitter != null ? h.jitter.toFixed(1) + ' ms' : '-')}</td>
                    <td class="p-2 font-mono font-black text-emerald-600 dark:text-emerald-400">${esc(h.download != null ? h.download.toFixed(1) + ' Mbps' : '-')}</td>
                    <td class="p-2 font-mono font-bold text-sky-600 dark:text-sky-400">${esc(h.upload != null ? h.upload.toFixed(1) + ' Mbps' : 'N/D')}</td>
                </tr>
            `).join('');
        },

        async measurePing(signal) {
            const candidates = [
                'https://speed.cloudflare.com/__down?bytes=0',
                'https://cdn.jsdelivr.net/npm/jquery@3.7.1/package.json',
                window.location.href.split('#')[0],
            ];
            let target = candidates[0];
            for (const url of candidates) {
                try {
                    const r = await fetch(`${url}${url.includes('?') ? '&' : '?'}t=${Date.now()}`, { cache: 'no-store', signal });
                    if (r.ok) { target = url; break; }
                } catch (_) {}
            }

            const samples = [];
            for (let i = 0; i < 6; i++) {
                if (this.state.aborted) break;
                const t0 = performance.now();
                await fetch(`${target}${target.includes('?') ? '&' : '?'}r=${Date.now()}_${i}`, { cache: 'no-store', signal });
                samples.push(performance.now() - t0);
                this.updateGauge(0, `Medindo Ping (${i + 1}/6)...`, Math.round(((i + 1) / 6) * 20));
            }
            if (!samples.length) return { ping: 0, jitter: 0, target };
            const sorted = [...samples].sort((a, b) => a - b);
            const ping = sorted[Math.floor(sorted.length / 2)];
            let diffSum = 0;
            for (let i = 1; i < samples.length; i++) diffSum += Math.abs(samples[i] - samples[i - 1]);
            const jitter = samples.length > 1 ? diffSum / (samples.length - 1) : 0;
            return { ping, jitter, target };
        },

        async measureDownload(signal) {
            const sizes = [1_000_000, 4_000_000, 10_000_000];
            let weightedMbps = 0;
            let totalBytesAll = 0;
            let totalMsAll = 0;

            for (let idx = 0; idx < sizes.length; idx++) {
                if (this.state.aborted) break;
                const bytes = sizes[idx];
                const cfUrl = `https://speed.cloudflare.com/__down?bytes=${bytes}&t=${Date.now()}_${idx}`;
                const t0 = performance.now();
                let res;
                try {
                    res = await fetch(cfUrl, { cache: 'no-store', signal });
                    if (!res.ok) throw new Error('CF down fail');
                } catch (_) {
                    // Fallback CORS payload (Three.js ~1.2MB em jsDelivr)
                    const fallbackUrl = `https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.min.js?t=${Date.now()}_${idx}`;
                    res = await fetch(fallbackUrl, { cache: 'no-store', signal });
                }

                let loaded = 0;
                if (res.body && res.body.getReader) {
                    const reader = res.body.getReader();
                    while (true) {
                        const { done, value } = await reader.read();
                        if (done) break;
                        loaded += value.byteLength;
                        const dt = Math.max(20, performance.now() - t0);
                        const curMbps = (loaded * 8) / (dt * 1000);
                        const pct = 20 + Math.round(((idx + loaded / bytes) / sizes.length) * 50);
                        this.updateGauge(curMbps, `Download · Passo ${idx + 1}/${sizes.length}`, pct);
                    }
                } else {
                    const buf = await res.arrayBuffer();
                    loaded = buf.byteLength;
                }

                const elapsed = Math.max(10, performance.now() - t0);
                totalBytesAll += loaded;
                totalMsAll += elapsed;
                weightedMbps = (totalBytesAll * 8) / (totalMsAll * 1000);
                this.state.download = weightedMbps;
                this.renderKpis();
                if (elapsed > 3500) break; // já obteve amostra longa suficiente
            }
            return weightedMbps;
        },

        async measureUpload(signal) {
            const payloads = [512_000, 1_500_000, 3_000_000];
            let totalBytes = 0;
            let totalMs = 0;
            let lastMbps = null;

            for (let idx = 0; idx < payloads.length; idx++) {
                if (this.state.aborted) break;
                const size = payloads[idx];
                const body = new Uint8Array(size);
                crypto.getRandomValues(body.subarray(0, Math.min(65536, size)));
                const t0 = performance.now();
                const res = await fetch(`https://speed.cloudflare.com/__up?t=${Date.now()}_${idx}`, {
                    method: 'POST',
                    body,
                    cache: 'no-store',
                    signal,
                });
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                await res.text().catch(() => '');
                const dt = Math.max(15, performance.now() - t0);
                totalBytes += size;
                totalMs += dt;
                lastMbps = (totalBytes * 8) / (totalMs * 1000);
                this.state.upload = lastMbps;
                const pct = 70 + Math.round(((idx + 1) / payloads.length) * 30);
                this.updateGauge(lastMbps, `Upload · Passo ${idx + 1}/${payloads.length}`, pct);
                this.renderKpis();
                if (dt > 3500) break;
            }
            return lastMbps;
        },

        async start() {
            if (this.state.running) {
                this.state.aborted = true;
                this.state.ctrl?.abort();
                return;
            }
            this.state.running = true;
            this.state.aborted = false;
            this.state.ctrl = new AbortController();
            this.state.ping = null;
            this.state.jitter = null;
            this.state.download = null;
            this.state.upload = null;
            this.state.uploadNote = '';

            const btn = this.$('spd-start-btn');
            if (btn) btn.innerHTML = `<i class="fas fa-stop mr-1.5"></i>Parar Teste`;
            this.renderKpis();

            try {
                const { ping, jitter } = await this.measurePing(this.state.ctrl.signal);
                this.state.ping = ping;
                this.state.jitter = jitter;
                this.renderKpis();

                const dl = await this.measureDownload(this.state.ctrl.signal);
                this.state.download = dl;

                let ul = null;
                try {
                    ul = await this.measureUpload(this.state.ctrl.signal);
                    this.state.upload = ul;
                } catch (err) {
                    if (err?.name === 'AbortError') throw err;
                    this.state.upload = null;
                    this.state.uploadNote = 'CORS / Bloqueado';
                }

                this.updateGauge(dl, 'Teste Concluído!', 100);
                this.renderKpis();

                this.state.history.unshift({
                    at: new Date().toISOString(),
                    ping,
                    jitter,
                    download: dl,
                    upload: ul,
                });
                this.state.history = this.state.history.slice(0, 20);
                this.saveHistory();
                this.renderHistory();
                syncBadges();
                toast(`Speedtest: ${dl.toFixed(1)} Mbps down · ${ping.toFixed(0)} ms ping`, 'success');
            } catch (err) {
                if (err?.name === 'AbortError' || this.state.aborted) {
                    this.updateGauge(this.state.download || 0, 'Teste cancelado', 0);
                    toast('Speedtest cancelado.', 'info');
                } else {
                    this.updateGauge(0, 'Falha na medição', 0);
                    toast('Erro ao executar teste de velocidade neste ambiente.', 'error');
                }
            } finally {
                this.state.running = false;
                if (btn) btn.innerHTML = `<i class="fas fa-gauge-high mr-1.5"></i>Iniciar Speedtest`;
            }
        },

        bindEvents() {
            this.loadHistory();
            this.renderKpis();
            this.renderHistory();
            this.updateGauge(0, 'Pronto', 0);

            this.$('spd-start-btn')?.addEventListener('click', () => this.start());
            this.$('spd-clear-btn')?.addEventListener('click', () => {
                this.state.history = [];
                this.saveHistory();
                this.renderHistory();
                syncBadges();
                toast('Histórico de speedtest limpo.', 'info');
            });
        },
    };

    window.NetworkIPApp = NetworkIPApp;
    window.SpeedTestApp = SpeedTestApp;
    document.addEventListener('DOMContentLoaded', () => {
        NetworkIPApp.bindEvents();
        SpeedTestApp.bindEvents();
    });
})();
