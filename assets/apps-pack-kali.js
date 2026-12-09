/* =====================================================================
 * SOCIÉTÉ UNIVERSAL — KALI & BLUE TEAM SECOPS PACK
 * Módulos defensivos client-side + integração com /api/inspect-web & /api/proxy-intel:
 *  - NetPrivacyLab (WebRTC Leak + Browser Fingerprinting + IP/ASN/VPN)
 *  - ForensicsLab (Exifr + Canvas Cleaner, Magic Bytes, Entropia Shannon, Strings, Hex, PDF Triage, PCAP)
 *  - OSINT Enricher (Shodan InternetDB, RIPEstat, GreyNoise, Wayback CDX, CertSpotter, urlscan, Grafo OSINT)
 *  - WebSec Enricher (/api/inspect-web TLS/WAF/Headers + MDN Observatory + CSP Evaluator + DNS Extra)
 *  - Threat/SupplyChain Enricher (FIRST EPSS, Nuclei Templates, OSV Batch package.json/requirements.txt)
 *  - Cripto/BlueTeam Enricher (Name-That-Hash, JWT deep audit, Password Crack-Time, MITRE/SigmaHQ/LOLBAS)
 * ===================================================================== */
(function () {
    'use strict';

    const esc = (v) => (typeof window.escapeHtml === 'function'
        ? window.escapeHtml(String(v ?? ''))
        : String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));

    const toast = (msg, type = 'info') => {
        if (typeof window.showToast === 'function') window.showToast(msg, type);
    };

    async function fetchDirectJson(url, opts = {}, ms = 7500) {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), ms);
        try {
            const res = await fetch(url, { ...opts, signal: ctrl.signal });
            const txt = await res.text();
            let data = txt;
            try { data = JSON.parse(txt); } catch {}
            return { ok: res.ok, status: res.status, data };
        } finally {
            clearTimeout(t);
        }
    }

    async function intelFetch(targetUrl, opts = {}) {
        const method = String(opts.method || 'GET').toUpperCase();
        const proxyEndpoint = `/api/proxy-intel?target=${encodeURIComponent(targetUrl)}`;
        try {
            const pOpts = method === 'POST'
                ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body || {}) }
                : { method: 'GET' };
            const r = await fetchDirectJson(proxyEndpoint, pOpts, 8500);
            if (r?.data && typeof r.data === 'object' && ('data' in r.data)) {
                return { ok: Boolean(r.data.ok), status: r.data.status || r.status, data: r.data.data };
            }
        } catch {}
        return fetchDirectJson(targetUrl, opts, 8500);
    }

    // ------------------------------------------------------------------
    // 1. AUTO-AUDITORIA DE REDE & PRIVACIDADE (WebRTC + Fingerprint)
    // ------------------------------------------------------------------
    const NetPrivacyLab = {
        running: false,

        async detectWebRtcLeaks() {
            if (typeof RTCPeerConnection === 'undefined') {
                return { supported: false, localIps: [], publicIps: [], note: 'RTCPeerConnection indisponível neste navegador.' };
            }
            return new Promise((resolve) => {
                const localIps = new Set();
                const publicIps = new Set();
                let pc = null;
                let done = false;
                const finish = () => {
                    if (done) return;
                    done = true;
                    try { pc?.close(); } catch {}
                    resolve({
                        supported: true,
                        localIps: [...localIps],
                        publicIps: [...publicIps],
                        leakedLocal: localIps.size > 0
                    });
                };
                try {
                    pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
                    pc.createDataChannel('societe-probe');
                    pc.onicecandidate = (ev) => {
                        if (!ev || !ev.candidate || !ev.candidate.candidate) {
                            if (ev && !ev.candidate) finish();
                            return;
                        }
                        const cand = ev.candidate.candidate;
                        const ipMatch = cand.match(/(\d{1,3}(?:\.\d{1,3}){3}|[0-9a-f:]{6,})/i);
                        if (!ipMatch) return;
                        const ip = ipMatch[1];
                        if (ip.endsWith('.local')) {
                            localIps.add(`${ip} (mDNS privado)`);
                        } else if (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|127\.|fe80:|fc|fd)/i.test(ip)) {
                            localIps.add(ip);
                        } else if (/^\d{1,3}\./.test(ip) || ip.includes(':')) {
                            publicIps.add(ip);
                        }
                    };
                    pc.createOffer().then((offer) => pc.setLocalDescription(offer)).catch(finish);
                    setTimeout(finish, 2600);
                } catch (e) {
                    resolve({ supported: false, localIps: [], publicIps: [], note: e.message });
                }
            });
        },

        async collectFingerprint() {
            let gpuVendor = 'Desconhecido';
            let gpuRenderer = 'Desconhecido';
            try {
                const c = document.createElement('canvas');
                const gl = c.getContext('webgl') || c.getContext('experimental-webgl');
                if (gl) {
                    const ext = gl.getExtension('WEBGL_debug_renderer_info');
                    if (ext) {
                        gpuVendor = gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) || gpuVendor;
                        gpuRenderer = gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || gpuRenderer;
                    } else {
                        gpuRenderer = gl.getParameter(gl.RENDERER) || gpuRenderer;
                    }
                }
            } catch {}

            let canvasDigest = '--';
            try {
                const c2 = document.createElement('canvas');
                c2.width = 240;
                c2.height = 44;
                const ctx = c2.getContext('2d');
                ctx.textBaseline = 'top';
                ctx.font = '14px Inter, sans-serif';
                ctx.fillStyle = '#0ea5e9';
                ctx.fillRect(0, 0, 120, 22);
                ctx.fillStyle = '#f43f5e';
                ctx.fillText('SocieteFP-2026!@#', 4, 6);
                const raw = c2.toDataURL();
                const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
                canvasDigest = [...new Uint8Array(buf)].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('');
            } catch {}

            return {
                screen: `${window.screen?.width || 0}×${window.screen?.height || 0} (@${window.devicePixelRatio || 1}x)`,
                timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || '--',
                languages: (navigator.languages || [navigator.language]).slice(0, 4).join(', '),
                cpuCores: navigator.hardwareConcurrency || '--',
                memoryGb: navigator.deviceMemory ? `${navigator.deviceMemory} GB` : 'Oculto',
                cookiesEnabled: navigator.cookieEnabled ? 'Sim' : 'Bloqueado',
                dnt: navigator.doNotTrack === '1' || navigator.globalPrivacyControl ? 'Ativo' : 'Desligado',
                touchPoints: navigator.maxTouchPoints || 0,
                gpuVendor,
                gpuRenderer,
                canvasId: canvasDigest,
                userAgent: navigator.userAgent
            };
        },

        async runAudit() {
            const box = document.getElementById('np-audit-box');
            if (!box || this.running) return;
            this.running = true;
            box.innerHTML = `<div class="py-6 text-center text-xs text-slate-400"><i class="fas fa-circle-notch fa-spin mr-1.5"></i>Analisando exposição IP, túneis WebRTC e impressão digital do navegador...</div>`;
            try {
                const [ipRes, webrtc, fp] = await Promise.all([
                    fetchDirectJson('https://ipwho.is/', {}, 5500).catch(() => fetchDirectJson('https://ipapi.co/json/', {}, 5500)).catch(() => ({ ok: false })),
                    this.detectWebRtcLeaks(),
                    this.collectFingerprint()
                ]);
                const ipData = ipRes?.ok && ipRes.data && !ipRes.data.error ? ipRes.data : {};
                const pubIp = ipData.ip || '--';
                const isp = ipData.connection?.isp || ipData.org || '--';
                const asn = ipData.connection?.asn ? `AS${ipData.connection.asn}` : (ipData.asn || '--');
                const geo = [ipData.city, ipData.region, ipData.country_code || ipData.country].filter(Boolean).join(' · ') || '--';

                const webrtcMismatch = webrtc.publicIps.length && pubIp !== '--' && !webrtc.publicIps.includes(pubIp);
                const webrtcStatus = !webrtc.supported
                    ? { cls: 'bg-slate-500/10 text-slate-500', label: 'Indisponível / Bloqueado' }
                    : webrtcMismatch
                        ? { cls: 'bg-rose-500/15 text-rose-600 dark:text-rose-400', label: 'Vazamento Detectado (IP VPN vs WebRTC)' }
                        : webrtc.localIps.length || webrtc.publicIps.length
                            ? { cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300', label: 'Candidatos ICE Expostos' }
                            : { cls: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400', label: 'Sem Vazamento WebRTC' };

                box.innerHTML = `
                    <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div class="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 space-y-2">
                            <div class="flex items-center justify-between gap-2">
                                <span class="text-xs font-extrabold uppercase tracking-wider text-slate-500"><i class="fas fa-network-wired text-emerald-500 mr-1.5"></i>Exposição de Rede</span>
                                <span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">${esc(asn)}</span>
                            </div>
                            <div class="grid grid-cols-2 gap-2 text-xs">
                                <div><span class="text-[10px] text-slate-400 block">IP Público</span><strong class="font-mono">${esc(pubIp)}</strong></div>
                                <div><span class="text-[10px] text-slate-400 block">Localidade</span><strong>${esc(geo)}</strong></div>
                                <div class="col-span-2"><span class="text-[10px] text-slate-400 block">Provedor / Operadora</span><strong>${esc(isp)}</strong></div>
                            </div>
                        </div>

                        <div class="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 space-y-2">
                            <div class="flex items-center justify-between gap-2">
                                <span class="text-xs font-extrabold uppercase tracking-wider text-slate-500"><i class="fas fa-shield-alt text-amber-500 mr-1.5"></i>Teste WebRTC Leak</span>
                                <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${webrtcStatus.cls}">${esc(webrtcStatus.label)}</span>
                            </div>
                            <div class="text-[11px] space-y-1 font-mono">
                                <div><span class="text-slate-400 font-sans">IPs Locais (LAN):</span> ${webrtc.localIps.length ? esc(webrtc.localIps.join(', ')) : '<span class="text-emerald-500">Protegido / Oculto</span>'}</div>
                                <div><span class="text-slate-400 font-sans">IPs Públicos ICE:</span> ${webrtc.publicIps.length ? esc(webrtc.publicIps.join(', ')) : '<span class="text-emerald-500">Nenhum exposto</span>'}</div>
                            </div>
                        </div>
                    </div>

                    <div class="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 space-y-2.5">
                        <div class="flex items-center justify-between gap-2">
                            <span class="text-xs font-extrabold uppercase tracking-wider text-slate-500"><i class="fas fa-fingerprint text-sky-500 mr-1.5"></i>Raio-X de Browser Fingerprinting</span>
                            <span class="px-2 py-0.5 rounded-md bg-slate-200/80 dark:bg-slate-900 font-mono text-[10px] font-bold">Canvas ID: ${esc(fp.canvasId)}</span>
                        </div>
                        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-[11px]">
                            <div><span class="text-[10px] text-slate-400 block">Tela &amp; Escala</span><strong>${esc(fp.screen)}</strong></div>
                            <div><span class="text-[10px] text-slate-400 block">Fuso Horário</span><strong>${esc(fp.timezone)}</strong></div>
                            <div><span class="text-[10px] text-slate-400 block">Núcleos / RAM</span><strong>${esc(fp.cpuCores)} threads · ${esc(fp.memoryGb)}</strong></div>
                            <div><span class="text-[10px] text-slate-400 block">DNT/GPC · Cookies</span><strong>${esc(fp.dnt)} · ${esc(fp.cookiesEnabled)}</strong></div>
                            <div class="col-span-2"><span class="text-[10px] text-slate-400 block">GPU (WebGL Renderer)</span><strong class="font-mono text-[10px] break-all">${esc(fp.gpuRenderer)}</strong></div>
                            <div class="col-span-2"><span class="text-[10px] text-slate-400 block">Idiomas</span><strong>${esc(fp.languages)}</strong></div>
                        </div>
                    </div>
                `;
            } finally {
                this.running = false;
            }
        },

        bindEvents() {
            document.getElementById('np-run-audit-btn')?.addEventListener('click', () => this.runAudit());
        }
    };

    // ------------------------------------------------------------------
    // 2. LABORATÓRIO FORENSE LOCAL (100% Client-Side: Magic Bytes, Entropia,
    //    Strings, Hex xxd, PDF Triage, PCAP Parser, Exifr + Foto Limpa Canvas)
    // ------------------------------------------------------------------
    const MAGIC_SIGS = [
        { hex: '4D5A', mime: 'application/x-msdownload', desc: 'Executável Windows PE (.exe / .dll)' },
        { hex: '7F454C46', mime: 'application/x-elf', desc: 'Binário Linux ELF' },
        { hex: '25504446', mime: 'application/pdf', desc: 'Documento PDF' },
        { hex: '89504E470D0A1A0A', mime: 'image/png', desc: 'Imagem PNG' },
        { hex: 'FFD8FF', mime: 'image/jpeg', desc: 'Imagem JPEG' },
        { hex: '47494638', mime: 'image/gif', desc: 'Imagem GIF' },
        { hex: '52494646', mime: 'audio/wav-webp-avi', desc: 'Container RIFF (WebP / WAV / AVI)' },
        { hex: '504B0304', mime: 'application/zip', desc: 'Arquivo ZIP / DOCX / XLSX / JAR / APK' },
        { hex: '1F8B', mime: 'application/gzip', desc: 'Arquivo GZIP' },
        { hex: '52617221', mime: 'application/x-rar', desc: 'Arquivo RAR' },
        { hex: '377ABCAF271C', mime: 'application/x-7z', desc: 'Arquivo 7-Zip' },
        { hex: 'D4C3B2A1', mime: 'application/vnd.tcpdump.pcap', desc: 'Captura de Rede Wireshark (.pcap LE)' },
        { hex: 'A1B2C3D4', mime: 'application/vnd.tcpdump.pcap', desc: 'Captura de Rede Wireshark (.pcap BE)' },
        { hex: '0A0D0D0A', mime: 'application/x-pcapng', desc: 'Captura de Rede NextGen (.pcapng)' },
        { hex: '494433', mime: 'audio/mpeg', desc: 'Áudio MP3 (ID3)' }
    ];

    const ForensicsLab = {
        currentImageFile: null,

        computeEntropy(bytes) {
            if (!bytes.length) return 0;
            const counts = new Uint32Array(256);
            const len = Math.min(bytes.length, 2 * 1024 * 1024); // analisa até 2MB rápido
            for (let i = 0; i < len; i++) counts[bytes[i]]++;
            let h = 0;
            for (let i = 0; i < 256; i++) {
                if (!counts[i]) continue;
                const p = counts[i] / len;
                h -= p * Math.log2(p);
            }
            return h;
        },

        extractStrings(bytes, minLen = 5, maxItems = 80) {
            const limit = Math.min(bytes.length, 1024 * 1024);
            const out = [];
            let cur = '';
            for (let i = 0; i < limit; i++) {
                const c = bytes[i];
                if (c >= 32 && c <= 126) {
                    cur += String.fromCharCode(c);
                } else {
                    if (cur.length >= minLen) {
                        out.push(cur);
                        if (out.length >= maxItems) break;
                    }
                    cur = '';
                }
            }
            if (cur.length >= minLen && out.length < maxItems) out.push(cur);
            return out;
        },

        formatHexDump(bytes, maxBytes = 256) {
            const slice = bytes.subarray(0, Math.min(bytes.length, maxBytes));
            const lines = [];
            for (let i = 0; i < slice.length; i += 16) {
                const off = i.toString(16).padStart(6, '0');
                let hex = '';
                let asc = '';
                for (let j = 0; j < 16; j++) {
                    if (i + j < slice.length) {
                        const b = slice[i + j];
                        hex += b.toString(16).padStart(2, '0') + ' ';
                        asc += b >= 32 && b <= 126 ? String.fromCharCode(b) : '.';
                    } else {
                        hex += '   ';
                    }
                }
                lines.push(`${off}  ${hex} |${asc}|`);
            }
            return lines.join('\n');
        },

        inspectPdfMaldoc(bytes) {
            const sample = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(bytes.length, 2 * 1024 * 1024)));
            const riskTags = ['/JavaScript', '/JS', '/OpenAction', '/AA', '/Launch', '/EmbeddedFile', '/RichMedia', '/SubmitForm', '/URI'];
            const hits = riskTags.map((tag) => {
                const matches = sample.match(new RegExp(tag.replace('/', '\\/') + '\\b', 'g'));
                return { tag, count: matches ? matches.length : 0 };
            });
            const uris = [...new Set((sample.match(/https?:\/\/[^\s\)\]>"]+/gi) || []).slice(0, 20))];
            return { hits, uris };
        },

        parseClassicPcap(bytes) {
            if (bytes.length < 24) return null;
            const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
            const magicLE = view.getUint32(0, true);
            const magicBE = view.getUint32(0, false);
            let little = null;
            if (magicLE === 0xa1b2c3d4 || magicLE === 0xa1b23c4d) little = true;
            else if (magicBE === 0xa1b2c3d4 || magicBE === 0xa1b23c4d) little = false;
            else return null;

            const linkType = view.getUint32(20, little);
            const packets = [];
            let offset = 24;
            while (offset + 16 <= bytes.length && packets.length < 40) {
                const tsSec = view.getUint32(offset, little);
                const inclLen = view.getUint32(offset + 8, little);
                offset += 16;
                if (offset + inclLen > bytes.length) break;
                const pkt = bytes.subarray(offset, offset + inclLen);
                offset += inclLen;

                let src = '--';
                let dst = '--';
                let proto = `Link(${linkType})`;
                let ports = '';
                if (linkType === 1 && pkt.length >= 34) {
                    const ethType = (pkt[12] << 8) | pkt[13];
                    if (ethType === 0x0800) {
                        const ihl = (pkt[14] & 0x0f) * 4;
                        const pNum = pkt[14 + 9];
                        src = `${pkt[26]}.${pkt[27]}.${pkt[28]}.${pkt[29]}`;
                        dst = `${pkt[30]}.${pkt[31]}.${pkt[32]}.${pkt[33]}`;
                        proto = pNum === 6 ? 'TCP' : pNum === 17 ? 'UDP' : pNum === 1 ? 'ICMP' : `IP(${pNum})`;
                        if ((pNum === 6 || pNum === 17) && pkt.length >= 14 + ihl + 4) {
                            const sp = (pkt[14 + ihl] << 8) | pkt[14 + ihl + 1];
                            const dp = (pkt[14 + ihl + 2] << 8) | pkt[14 + ihl + 3];
                            ports = `${sp} → ${dp}`;
                        }
                    } else if (ethType === 0x0806) {
                        proto = 'ARP';
                    } else if (ethType === 0x86dd) {
                        proto = 'IPv6';
                    }
                }
                packets.push({
                    no: packets.length + 1,
                    time: new Date(tsSec * 1000).toISOString().slice(11, 19),
                    src, dst, proto, ports, len: inclLen
                });
            }
            return packets;
        },

        async loadExifrIfNeeded() {
            if (window.exifr) return window.exifr;
            try {
                await new Promise((resolve, reject) => {
                    const s = document.createElement('script');
                    s.src = 'https://cdn.jsdelivr.net/npm/exifr/dist/full.umd.js';
                    s.onload = resolve;
                    s.onerror = reject;
                    document.head.appendChild(s);
                });
                return window.exifr || null;
            } catch {
                return null;
            }
        },

        async inspectFile(file) {
            const box = document.getElementById('forensics-result-box');
            if (!file || !box) return;
            box.innerHTML = `<div class="py-6 text-center text-xs text-slate-400"><i class="fas fa-circle-notch fa-spin mr-1.5"></i>Analisando ${esc(file.name)} localmente no navegador...</div>`;

            const buf = await file.arrayBuffer();
            const bytes = new Uint8Array(buf);
            const hexHead = [...bytes.subarray(0, 12)].map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
            const magicMatch = MAGIC_SIGS.find((m) => hexHead.startsWith(m.hex));

            const ext = (file.name.split('.').pop() || '').toLowerCase();
            const extMismatch = magicMatch && (
                (magicMatch.hex === '4D5A' && !['exe', 'dll', 'sys', 'scr'].includes(ext)) ||
                (magicMatch.hex === '7F454C46' && ext === 'pdf') ||
                (magicMatch.hex === '25504446' && ['png', 'jpg', 'jpeg', 'exe'].includes(ext))
            );

            const entropy = this.computeEntropy(bytes);
            const [sha256Buf, sha1Buf] = await Promise.all([
                crypto.subtle.digest('SHA-256', bytes),
                crypto.subtle.digest('SHA-1', bytes)
            ]);
            const sha256 = [...new Uint8Array(sha256Buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
            const sha1 = [...new Uint8Array(sha1Buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

            const stringsList = this.extractStrings(bytes, 5, 65);
            const hexDump = this.formatHexDump(bytes, 256);

            // Se PDF: triagem de maldoc
            let pdfHtml = '';
            if (magicMatch?.hex === '25504446' || ext === 'pdf') {
                const pdf = this.inspectPdfMaldoc(bytes);
                const risky = pdf.hits.filter((h) => h.count > 0);
                pdfHtml = `
                    <div class="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 space-y-2">
                        <div class="text-xs font-extrabold uppercase tracking-wider text-rose-500"><i class="fas fa-file-pdf mr-1.5"></i>Triagem Segura de PDF (pdfid style)</div>
                        <div class="flex flex-wrap gap-1.5">
                            ${pdf.hits.map((h) => `<span class="px-2 py-0.5 rounded-lg text-[10px] font-mono font-bold ${h.count > 0 && ['/JavaScript', '/JS', '/OpenAction', '/Launch', '/EmbeddedFile'].includes(h.tag) ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400' : 'bg-slate-200/70 dark:bg-slate-900 text-slate-600 dark:text-slate-300'}">${esc(h.tag)}: ${h.count}</span>`).join('')}
                        </div>
                        ${risky.some((r) => ['/JavaScript', '/JS', '/OpenAction', '/Launch'].includes(r.tag)) ? `<div class="text-[11px] font-bold text-rose-500">Alerta: PDF contém ações automáticas ou scripts embutidos!</div>` : `<div class="text-[11px] text-emerald-600 dark:text-emerald-400">Nenhuma ação automática suspeita (/JS /OpenAction /Launch) detectada.</div>`}
                        ${pdf.uris.length ? `<div class="text-[10px] font-mono text-slate-500 break-all">URIs embutidas (${pdf.uris.length}): ${pdf.uris.map((u) => esc(u)).join(' · ')}</div>` : ''}
                    </div>
                `;
            }

            // Se PCAP: listar pacotes
            let pcapHtml = '';
            const pkts = this.parseClassicPcap(bytes);
            if (pkts && pkts.length) {
                pcapHtml = `
                    <div class="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 space-y-2">
                        <div class="text-xs font-extrabold uppercase tracking-wider text-sky-500"><i class="fas fa-network-wired mr-1.5"></i>Pacotes Capturados (.pcap · ${pkts.length} primeiros)</div>
                        <div class="max-h-52 overflow-y-auto text-[11px] font-mono">
                            <table class="w-full text-left border-collapse">
                                <thead><tr class="text-[10px] text-slate-400 border-b border-slate-200 dark:border-slate-700"><th class="py-1 pr-2">#</th><th class="pr-2">Hora</th><th class="pr-2">Proto</th><th class="pr-2">Origem</th><th class="pr-2">Destino</th><th>Portas</th></tr></thead>
                                <tbody>${pkts.map((p) => `<tr class="border-b border-slate-200/50 dark:border-slate-800"><td class="py-1 pr-2">${p.no}</td><td class="pr-2">${esc(p.time)}</td><td class="pr-2 font-bold">${esc(p.proto)}</td><td class="pr-2">${esc(p.src)}</td><td class="pr-2">${esc(p.dst)}</td><td>${esc(p.ports)} (${p.len}B)</td></tr>`).join('')}</tbody>
                            </table>
                        </div>
                    </div>
                `;
            }

            // Se Imagem: Exifr + Limpar Metadados via Canvas
            let exifHtml = '';
            const isImage = file.type.startsWith('image/') || ['jpg', 'jpeg', 'png', 'webp', 'heic'].includes(ext);
            if (isImage) {
                this.currentImageFile = file;
                let meta = null;
                const exifrLib = await this.loadExifrIfNeeded();
                if (exifrLib) {
                    try { meta = await exifrLib.parse(file); } catch {}
                }
                const entries = meta ? Object.entries(meta).filter(([, v]) => v != null && typeof v !== 'object').slice(0, 18) : [];
                const gpsLat = meta?.latitude;
                const gpsLon = meta?.longitude;
                exifHtml = `
                    <div class="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 space-y-2.5">
                        <div class="flex flex-wrap items-center justify-between gap-2">
                            <div class="text-xs font-extrabold uppercase tracking-wider text-amber-500"><i class="fas fa-camera mr-1.5"></i>Metadados EXIF &amp; Limpeza Privada</div>
                            <button id="forensics-clean-img-btn" type="button" class="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold flex items-center gap-1.5 transition">
                                <i class="fas fa-eraser"></i><span>Baixar Foto Limpa (Sem EXIF/GPS)</span>
                            </button>
                        </div>
                        ${Number.isFinite(gpsLat) && Number.isFinite(gpsLon) ? `<div class="p-2 rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 text-[11px] font-bold">GPS EXPOSTO NA FOTO: ${gpsLat.toFixed(5)}, ${gpsLon.toFixed(5)} (<a href="https://maps.google.com/?q=${gpsLat},${gpsLon}" target="_blank" rel="noopener noreferrer" class="underline">Ver no Mapa</a>)</div>` : ''}
                        ${entries.length ? `<div class="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px]">${entries.map(([k, v]) => `<div><span class="text-[10px] text-slate-400 block truncate">${esc(k)}</span><strong class="font-mono text-[10px] break-all">${esc(String(v).slice(0, 80))}</strong></div>`).join('')}</div>` : `<div class="text-[11px] text-slate-400">Nenhum metadado EXIF/GPS sensível encontrado nesta imagem (ou já removidos).</div>`}
                    </div>
                `;
            }

            const entropyColor = entropy >= 7.3 ? 'text-rose-500' : entropy >= 5.5 ? 'text-amber-500' : 'text-emerald-500';
            const entropyDesc = entropy >= 7.3 ? 'Alta entropia (Compactado, criptografado ou packer)' : entropy >= 5.5 ? 'Entropia moderada (Binário / mídia)' : 'Baixa entropia (Texto / estruturado)';

            box.innerHTML = `
                ${extMismatch ? `<div class="p-3 rounded-2xl bg-rose-600 text-white text-xs font-extrabold flex items-center gap-2"><i class="fas fa-exclamation-triangle"></i><span>ALERTA DE SPOOFING: A extensão é .${esc(ext)}, mas os Magic Bytes revelam ${esc(magicMatch.desc)}!</span></div>` : ''}

                <div class="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                    <div class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70">
                        <div class="text-[10px] text-slate-400 uppercase font-bold">Magic Bytes (Assinatura Real)</div>
                        <div class="text-xs font-extrabold mt-0.5">${esc(magicMatch ? magicMatch.desc : 'Desconhecido / Texto Puro')}</div>
                        <div class="text-[10px] font-mono text-slate-400 mt-0.5">Head: ${esc(hexHead.slice(0, 16))}</div>
                    </div>
                    <div class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70">
                        <div class="text-[10px] text-slate-400 uppercase font-bold">Entropia de Shannon H(X)</div>
                        <div class="text-sm font-extrabold font-mono mt-0.5 ${entropyColor}">${entropy.toFixed(3)} / 8.000</div>
                        <div class="text-[10px] text-slate-400 mt-0.5">${esc(entropyDesc)}</div>
                    </div>
                    <div class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 space-y-1">
                        <div class="text-[10px] text-slate-400 uppercase font-bold">Hashes Locais &amp; Threat Intel</div>
                        <div class="text-[10px] font-mono truncate" title="${esc(sha256)}">SHA256: ${esc(sha256.slice(0, 24))}…</div>
                        <div class="flex flex-wrap gap-1.5 pt-0.5">
                            <a href="https://www.virustotal.com/gui/file/${esc(sha256)}" target="_blank" rel="noopener noreferrer" class="px-2 py-0.5 rounded-lg bg-sky-500/15 text-sky-600 dark:text-sky-400 text-[10px] font-bold hover:brightness-95">VirusTotal</a>
                            <a href="https://bazaar.abuse.ch/browse.php?search=sha256%3A${esc(sha256)}" target="_blank" rel="noopener noreferrer" class="px-2 py-0.5 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400 text-[10px] font-bold hover:brightness-95">MalwareBazaar</a>
                            <button type="button" class="copy-link-btn px-2 py-0.5 rounded-lg bg-slate-200 dark:bg-slate-700 text-[10px] font-bold" data-link="${esc(sha256)}" title="Copiar SHA-256">Copiar SHA256</button>
                            <button type="button" class="copy-link-btn px-2 py-0.5 rounded-lg bg-slate-200 dark:bg-slate-700 text-[10px] font-bold" data-link="${esc(sha1)}" title="Copiar SHA-1">SHA1</button>
                        </div>
                    </div>
                </div>

                ${exifHtml}
                ${pdfHtml}
                ${pcapHtml}

                <div class="grid grid-cols-1 lg:grid-cols-2 gap-3">
                    <div class="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 space-y-1.5">
                        <div class="text-xs font-extrabold uppercase tracking-wider text-slate-500"><i class="fas fa-font mr-1.5"></i>Strings Legíveis (${stringsList.length})</div>
                        <pre class="max-h-44 overflow-auto text-[10px] font-mono bg-white dark:bg-slate-900 p-2.5 rounded-xl border border-slate-200/60 dark:border-slate-800 whitespace-pre-wrap break-all">${esc(stringsList.join('\n') || 'Nenhuma string ASCII legível.')}</pre>
                    </div>
                    <div class="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 space-y-1.5">
                        <div class="text-xs font-extrabold uppercase tracking-wider text-slate-500"><i class="fas fa-microchip mr-1.5"></i>Visualizador Hex / ASCII (xxd · primeiros 256B)</div>
                        <pre class="max-h-44 overflow-auto text-[10px] font-mono bg-slate-950 text-emerald-400 p-2.5 rounded-xl">${esc(hexDump)}</pre>
                    </div>
                </div>
            `;

            document.getElementById('forensics-clean-img-btn')?.addEventListener('click', () => this.downloadCleanedImage());
        },

        downloadCleanedImage() {
            if (!this.currentImageFile) return;
            const img = new Image();
            const url = URL.createObjectURL(this.currentImageFile);
            img.onload = () => {
                const canvas = document.createElement('canvas');
                canvas.width = img.naturalWidth || img.width;
                canvas.height = img.naturalHeight || img.height;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0);
                URL.revokeObjectURL(url);
                canvas.toBlob((blob) => {
                    if (!blob) return;
                    const a = document.createElement('a');
                    const dlUrl = URL.createObjectURL(blob);
                    const base = this.currentImageFile.name.replace(/\.[^.]+$/, '');
                    a.href = dlUrl;
                    a.download = `${base}-limpa-sem-exif.png`;
                    document.body.appendChild(a);
                    a.click();
                    a.remove();
                    URL.revokeObjectURL(dlUrl);
                    toast('Foto limpa (sem EXIF/GPS) baixada!', 'success');
                }, 'image/png');
            };
            img.onerror = () => {
                URL.revokeObjectURL(url);
                toast('Não foi possível decodificar esta imagem no Canvas.', 'error');
            };
            img.src = url;
        },

        bindEvents() {
            const input = document.getElementById('forensics-file-input');
            const drop = document.getElementById('forensics-dropzone');
            input?.addEventListener('change', (e) => {
                const f = e.target.files?.[0];
                if (f) this.inspectFile(f);
            });
            drop?.addEventListener('dragover', (e) => {
                e.preventDefault();
                drop.classList.add('border-emerald-500', 'bg-emerald-500/5');
            });
            drop?.addEventListener('dragleave', () => {
                drop.classList.remove('border-emerald-500', 'bg-emerald-500/5');
            });
            drop?.addEventListener('drop', (e) => {
                e.preventDefault();
                drop.classList.remove('border-emerald-500', 'bg-emerald-500/5');
                const f = e.dataTransfer?.files?.[0];
                if (f) this.inspectFile(f);
            });
        }
    };

    // ------------------------------------------------------------------
    // 3. IDENTIFICADOR DE HASHES & ANÁLISE DE SENHAS & IOCS
    // ------------------------------------------------------------------
    const HASH_PATTERNS = [
        { name: 'MD5 / NTLM (32 hex)', re: /^[a-f0-9]{32}$/i },
        { name: 'SHA-1 (40 hex)', re: /^[a-f0-9]{40}$/i },
        { name: 'SHA-224 (56 hex)', re: /^[a-f0-9]{56}$/i },
        { name: 'SHA-256 (64 hex)', re: /^[a-f0-9]{64}$/i },
        { name: 'SHA-384 (96 hex)', re: /^[a-f0-9]{96}$/i },
        { name: 'SHA-512 (128 hex)', re: /^[a-f0-9]{128}$/i },
        { name: 'bcrypt ($2a$/$2b$/$2y$)', re: /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/ },
        { name: 'Argon2 ($argon2i$/$argon2id$)', re: /^\$argon2(?:id|i|d)\$/ },
        { name: 'SHA-512 crypt Linux ($6$)', re: /^\$6\$/ },
        { name: 'SHA-256 crypt Linux ($5$)', re: /^\$5\$/ },
        { name: 'MD5 crypt ($1$)', re: /^\$1\$/ },
        { name: 'PBKDF2-SHA256 (Django/Werkzeug)', re: /^(?:pbkdf2_sha256|pbkdf2:sha256)/i },
        { name: 'CRC-32 (8 hex)', re: /^[a-f0-9]{8}$/i },
        { name: 'JWT (JSON Web Token)', re: /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*$/ }
    ];

    function identifyHashFormats(raw) {
        const lines = String(raw || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean).slice(0, 20);
        if (!lines.length) return 'Cole um hash ou token para identificar.';
        return lines.map((item) => {
            const matches = HASH_PATTERNS.filter((p) => p.re.test(item)).map((p) => p.name);
            return `${item.slice(0, 48)}${item.length > 48 ? '…' : ''}\n  → ${matches.length ? matches.join(' | ') : 'Formato não identificado'}`;
        }).join('\n\n');
    }

    function evaluatePasswordStrengthLocal(pw) {
        const s = String(pw || '');
        if (!s) return null;
        let charset = 0;
        if (/[a-z]/.test(s)) charset += 26;
        if (/[A-Z]/.test(s)) charset += 26;
        if (/\d/.test(s)) charset += 10;
        if (/[^a-zA-Z0-9]/.test(s)) charset += 32;
        const bits = s.length * Math.log2(Math.max(charset, 1));
        const commonPenalty = /(1234|qwerty|asdf|admin|password|senha|brasil|202\d)/i.test(s) ? 25 : 0;
        const effBits = Math.max(0, bits - commonPenalty);
        const guessesPerSec = 1e10; // GPU cracking rig est.
        const sec = Math.pow(2, effBits) / guessesPerSec;
        const fmtTime = (t) => t < 1 ? 'Instantâneo' : t < 60 ? `${Math.round(t)} seg` : t < 3600 ? `${Math.round(t / 60)} min` : t < 86400 ? `${Math.round(t / 3600)} h` : t < 31536000 ? `${Math.round(t / 86400)} dias` : t < 31536000000 ? `${Math.round(t / 31536000)} anos` : 'Séculos+';
        const level = effBits >= 72 ? 'Forte' : effBits >= 48 ? 'Moderada' : 'Fraca';
        return { bits: Math.round(effBits), crackTime: fmtTime(sec), level, hasPattern: commonPenalty > 0 };
    }

    // ------------------------------------------------------------------
    // 4. ENCILOPÉDIA BLUE TEAM (MITRE ATT&CK · LOLBAS · Nuclei Templates)
    // ------------------------------------------------------------------
    const MITRE_QUICK_SAMPLES = [
        { id: 'T1059', name: 'Command and Scripting Interpreter', tactic: 'Execution', detect: 'Monitorar criação de processos powershell.exe, cmd.exe, bash, python e logs ScriptBlock (EventID 4104).' },
        { id: 'T1566', name: 'Phishing (Spearphishing Link/Attachment)', tactic: 'Initial Access', detect: 'Auditar SPF/DKIM/DMARC, sandboxing de anexos .eml/.pdf e cliques em URLs recém-registradas.' },
        { id: 'T1003', name: 'OS Credential Dumping (LSASS / SAM)', tactic: 'Credential Access', detect: 'Sysmon EventID 10 (acesso a lsass.exe), habilitar Credential Guard e bloqueio LSA Protection.' },
        { id: 'T1078', name: 'Valid Accounts (Cloud & Local)', tactic: 'Persistence / Defense Evasion', detect: 'Correlacionar logins impossíveis, MFA fatigue e eventos sts:AssumeRole atípicos no AWS CloudTrail.' },
        { id: 'T1055', name: 'Process Injection', tactic: 'Privilege Escalation / Evasion', detect: 'Monitorar chamadas API VirtualAllocEx/WriteProcessMemory/CreateRemoteThread via EDR/Sysmon EventID 8.' },
        { id: 'T1190', name: 'Exploit Public-Facing Application', tactic: 'Initial Access', detect: 'Priorizar patches por EPSS + CISA KEV, WAF ativo e inspeção de logs de erro HTTP 500/400 anômalos.' },
        { id: 'T1547', name: 'Boot or Logon Autostart Execution', tactic: 'Persistence', detect: 'Monitorar chaves Run/RunOnce no Registro, Scheduled Tasks (EventID 4698) e systemd units.' },
        { id: 'T1105', name: 'Ingress Tool Transfer', tactic: 'Command and Control', detect: 'Alertar downloads via certutil.exe, curl, wget ou bitsadmin iniciados por processos Office/Web.' }
    ];

    const BlueTeamEncyclopedia = {
        lolbasCache: null,

        async search(query, mode = 'mitre') {
            const box = document.getElementById('blueteam-results-box');
            if (!box) return;
            const q = String(query || '').trim().toLowerCase();

            if (mode === 'mitre') {
                const items = q
                    ? MITRE_QUICK_SAMPLES.filter((m) => `${m.id} ${m.name} ${m.tactic} ${m.detect}`.toLowerCase().includes(q))
                    : MITRE_QUICK_SAMPLES;
                box.innerHTML = items.length
                    ? items.map((m) => `
                        <div class="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-700/70 space-y-1">
                            <div class="flex items-center justify-between gap-2">
                                <a href="https://attack.mitre.org/techniques/${esc(m.id)}/" target="_blank" rel="noopener noreferrer" class="font-mono font-extrabold text-xs text-rose-500 hover:underline">${esc(m.id)} · ${esc(m.name)}</a>
                                <span class="px-2 py-0.5 rounded-md bg-rose-500/10 text-rose-600 dark:text-rose-400 text-[10px] font-bold">${esc(m.tactic)}</span>
                            </div>
                            <p class="text-[11px] text-slate-600 dark:text-slate-300">${esc(m.detect)}</p>
                        </div>
                    `).join('')
                    : `<div class="text-xs text-slate-400 py-3 text-center">Nenhuma técnica local encontrada. <a href="https://attack.mitre.org/" target="_blank" rel="noopener noreferrer" class="underline accent-text">Buscar no attack.mitre.org</a></div>`;
                return;
            }

            if (mode === 'lolbas') {
                box.innerHTML = `<div class="py-4 text-center text-xs text-slate-400"><i class="fas fa-circle-notch fa-spin mr-1.5"></i>Consultando base LOLBAS (Windows Living Off The Land)...</div>`;
                try {
                    if (!this.lolbasCache) {
                        const r = await intelFetch('https://lolbas-project.github.io/api/lolbas.json');
                        if (r?.ok && Array.isArray(r.data)) this.lolbasCache = r.data;
                    }
                    const list = (this.lolbasCache || [])
                        .filter((b) => !q || `${b.Name} ${b.Description || ''}`.toLowerCase().includes(q))
                        .slice(0, 10);
                    box.innerHTML = list.length
                        ? list.map((b) => `
                            <div class="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-700/70 space-y-1">
                                <div class="flex items-center justify-between gap-2">
                                    <a href="${esc(b.url || 'https://lolbas-project.github.io/')}" target="_blank" rel="noopener noreferrer" class="font-mono font-extrabold text-xs text-amber-600 dark:text-amber-400 hover:underline">${esc(b.Name)}</a>
                                    <span class="px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px] font-bold">${esc(b.Commands?.[0]?.Category || 'LOLBin')}</span>
                                </div>
                                <p class="text-[11px] text-slate-600 dark:text-slate-300 line-clamp-2">${esc(b.Description || '')}</p>
                            </div>
                        `).join('')
                        : `<div class="text-xs text-slate-400 py-3 text-center">Nenhum binário LOLBAS encontrado para "${esc(q)}".</div>`;
                } catch {
                    box.innerHTML = `<div class="text-xs text-rose-500 py-3 text-center">Falha ao consultar API LOLBAS.</div>`;
                }
                return;
            }

            if (mode === 'sigma' || mode === 'nuclei') {
                const repo = mode === 'sigma' ? 'SigmaHQ/sigma' : 'projectdiscovery/nuclei-templates';
                box.innerHTML = `<div class="py-4 text-center text-xs text-slate-400"><i class="fas fa-circle-notch fa-spin mr-1.5"></i>Consultando ${esc(repo)} no GitHub...</div>`;
                try {
                    const apiUrl = q
                        ? `https://api.github.com/search/repositories?q=${encodeURIComponent(q)}+in:name,description`
                        : `https://api.github.com/repos/${repo}/commits?per_page=8`;
                    const r = await intelFetch(apiUrl);
                    const items = Array.isArray(r?.data) ? r.data : [];
                    if (items.length) {
                        box.innerHTML = items.slice(0, 8).map((c) => `
                            <div class="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-700/70 flex items-center justify-between gap-2">
                                <div class="min-w-0">
                                    <div class="text-xs font-bold truncate">${esc((c.commit?.message || '').split('\n')[0])}</div>
                                    <div class="text-[10px] text-slate-400 font-mono">${esc(c.commit?.author?.name || 'community')} · ${esc((c.commit?.author?.date || '').slice(0, 10))}</div>
                                </div>
                                <a href="${esc(c.html_url || '#')}" target="_blank" rel="noopener noreferrer" class="px-2.5 py-1 rounded-lg accent-bg text-white text-[10px] font-bold shrink-0">Ver YAML</a>
                            </div>
                        `).join('');
                    } else {
                        box.innerHTML = `<div class="text-xs text-slate-400 py-3 text-center">Acesse <a href="https://github.com/${esc(repo)}" target="_blank" rel="noopener noreferrer" class="underline accent-text">${esc(repo)}</a> para buscar regras detalhadas.</div>`;
                    }
                } catch {
                    box.innerHTML = `<div class="text-xs text-slate-400 py-3 text-center">Limite de consultas anônimas do GitHub atingido temporariamente.</div>`;
                }
            }
        }
    };

    // ------------------------------------------------------------------
    // 5. ENRIQUECIMENTO DOS PAINEIS EXISTENTES (OSINT, DNS, Headers, CVEs, OSV, SOC)
    // ------------------------------------------------------------------
    const KaliSecOpsPack = {
        initialized: false,

        drawOsintGraph(container, rootLabel, nodes) {
            if (!container) return;
            const W = 680;
            const H = 260;
            const cx = W / 2;
            const cy = 50;
            const radiusX = 250;
            const radiusY = 145;
            const safeNodes = nodes.slice(0, 12);
            const edgesSvg = safeNodes.map((n, i) => {
                const angle = Math.PI * (0.12 + (0.76 * i) / Math.max(1, safeNodes.length - 1));
                const nx = Math.round(cx + Math.cos(angle) * radiusX * (i % 2 === 0 ? 1 : 0.72) * (i < safeNodes.length / 2 ? -1 : 1));
                const ny = Math.round(cy + 70 + Math.sin(angle) * radiusY * 0.85);
                n._x = Math.max(70, Math.min(W - 70, Math.round(65 + ((W - 130) * (i + 0.5)) / Math.max(1, safeNodes.length))));
                n._y = i % 2 === 0 ? 150 : 215;
                return `<line x1="${cx}" y1="${cy}" x2="${n._x}" y2="${n._y}" stroke="currentColor" stroke-opacity="0.28" stroke-width="1.5" stroke-dasharray="4 3"/>`;
            }).join('');

            const nodesSvg = safeNodes.map((n) => `
                <g transform="translate(${n._x}, ${n._y})">
                    <rect x="-58" y="-16" width="116" height="32" rx="10" fill="${esc(n.color || '#0ea5e9')}" fill-opacity="0.16" stroke="${esc(n.color || '#0ea5e9')}" stroke-width="1.2"/>
                    <text text-anchor="middle" y="-1" fill="currentColor" font-size="9.5" font-weight="700">${esc(String(n.label).slice(0, 18))}</text>
                    <text text-anchor="middle" y="10" fill="currentColor" fill-opacity="0.65" font-size="8">${esc(String(n.kind || '').slice(0, 18))}</text>
                </g>
            `).join('');

            container.innerHTML = `
                <div class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 space-y-2">
                    <div class="flex items-center justify-between text-[11px] font-bold text-sky-600 dark:text-sky-400">
                        <span><i class="fas fa-project-diagram mr-1.5"></i>Grafo OSINT Passivo (Domínio / IP → Ativos &amp; Riscos)</span>
                        <span class="text-[10px] text-slate-400 font-mono">${safeNodes.length} nós</span>
                    </div>
                    <svg viewBox="0 0 ${W} ${H}" class="w-full h-56 text-slate-800 dark:text-slate-100 select-none">
                        ${edgesSvg}
                        <g transform="translate(${cx}, ${cy})">
                            <rect x="-85" y="-18" width="170" height="36" rx="12" fill="var(--accent, #00A86B)" />
                            <text text-anchor="middle" y="4" fill="#ffffff" font-size="11" font-weight="800">${esc(rootLabel.slice(0, 26))}</text>
                        </g>
                        ${nodesSvg}
                    </svg>
                </div>
            `;
        },

        async runLiveWebInspect(rawTarget) {
            const box = document.getElementById('hdr-live-inspect-box');
            if (!box) return;
            const target = String(rawTarget || '').trim();
            if (!target) return toast('Informe um domínio (ex: vercel.com) para inspecionar.', 'info');
            box.classList.remove('hidden');
            box.innerHTML = `<div class="py-4 text-center text-xs text-slate-400"><i class="fas fa-circle-notch fa-spin mr-1.5"></i>Conectando via /api/inspect-web (TLS X.509 + Headers HTTP + WAF)...</div>`;
            try {
                const res = await fetchDirectJson(`/api/inspect-web?target=${encodeURIComponent(target)}`, {}, 10000);
                const d = res?.data;
                if (!res?.ok || !d?.ok) {
                    box.innerHTML = `<div class="p-3 rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 text-xs">${esc(d?.error || 'Não foi possível inspecionar este domínio.')}</div>`;
                    return;
                }
                const tls = d.tls || {};
                const h = d.http || {};
                const gradeClr = h.grade?.startsWith('A') ? 'bg-emerald-500 text-white' : ['B', 'C'].includes(h.grade) ? 'bg-amber-500 text-white' : 'bg-rose-600 text-white';

                if (h.cspRaw && document.getElementById('hdr-csp-input')) {
                    document.getElementById('hdr-csp-input').value = h.cspRaw;
                    this.evaluateCspPolicy(h.cspRaw);
                }

                box.innerHTML = `
                    <div class="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 space-y-3 text-xs">
                        <div class="flex flex-wrap items-center justify-between gap-2">
                            <div>
                                <span class="font-extrabold text-sm">${esc(d.hostname)}</span>
                                <span class="text-[11px] font-mono text-slate-400 ml-2">IP: ${esc(d.resolvedIp)} · HTTP ${esc(h.statusCode || '--')}</span>
                            </div>
                            <span class="px-2.5 py-1 rounded-xl text-xs font-extrabold ${gradeClr}">Nota Headers: ${esc(h.grade)} (${h.score}/100)</span>
                        </div>

                        <div class="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                            <div class="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/60 dark:border-slate-700/60 space-y-1">
                                <div class="text-[10px] font-extrabold uppercase text-slate-400">Certificado TLS / X.509</div>
                                ${tls.ok ? `
                                    <div><strong>Protocolo:</strong> ${esc(tls.protocol || '--')} · <span class="font-mono text-[10px]">${esc(tls.cipher || '')}</span></div>
                                    <div><strong>Emissor:</strong> ${esc(tls.issuer)}</div>
                                    <div><strong>Expira em:</strong> <span class="${(tls.daysRemaining ?? 99) < 20 ? 'text-rose-500 font-bold' : 'text-emerald-600 dark:text-emerald-400 font-bold'}">${tls.daysRemaining ?? '--'} dias</span> (${esc((tls.validTo || '').slice(0, 16))})</div>
                                ` : `<div class="text-rose-500">${esc(tls.error || 'TLS indisponível')}</div>`}
                            </div>
                            <div class="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/60 dark:border-slate-700/60 space-y-1">
                                <div class="text-[10px] font-extrabold uppercase text-slate-400">WAF / CDN &amp; security.txt</div>
                                <div class="flex flex-wrap gap-1 pt-0.5">
                                    ${(h.wafCdn || []).length ? h.wafCdn.map((w) => `<span class="px-2 py-0.5 rounded-md bg-sky-500/15 text-sky-600 dark:text-sky-400 text-[10px] font-bold">${esc(w)}</span>`).join('') : '<span class="text-slate-400 text-[11px]">Sem WAF/CDN evidente nos headers</span>'}
                                </div>
                                <div class="pt-1 text-[11px]">
                                    <strong>/.well-known/security.txt:</strong> ${d.securityTxt?.found ? '<span class="text-emerald-500 font-bold">Presente</span>' : '<span class="text-slate-400">Não encontrado</span>'}
                                </div>
                            </div>
                        </div>

                        <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                            ${(h.checks || []).map((c) => `
                                <div class="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800 flex items-center justify-between gap-2">
                                    <span class="font-mono text-[10px] truncate">${esc(c.label)}</span>
                                    <span class="px-1.5 py-0.5 rounded text-[9px] font-extrabold shrink-0 ${c.present ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'}">${c.present ? 'OK' : 'AUSENTE'}</span>
                                </div>
                            `).join('')}
                        </div>
                    </div>
                `;
            } catch (e) {
                box.innerHTML = `<div class="p-3 rounded-xl bg-rose-500/10 text-rose-500 text-xs">${esc(e.message)}</div>`;
            }
        },

        async runMdnObservatory(rawHost) {
            const box = document.getElementById('hdr-live-inspect-box');
            const host = String(rawHost || '').trim().replace(/^https?:\/\//i, '').split('/')[0];
            if (!box || !host) return toast('Informe um domínio para consultar o MDN HTTP Observatory.', 'info');
            box.classList.remove('hidden');
            box.innerHTML = `<div class="py-4 text-center text-xs text-slate-400"><i class="fas fa-circle-notch fa-spin mr-1.5"></i>Consultando MDN HTTP Observatory para ${esc(host)}...</div>`;
            const res = await intelFetch(`https://observatory-api.mdn.mozilla.net/api/v2/scan?host=${encodeURIComponent(host)}`, { method: 'POST', body: {} });
            const d = res?.data;
            if (!res?.ok || !d || d.error) {
                box.innerHTML = `<div class="p-3 rounded-xl bg-amber-500/10 text-amber-700 dark:text-amber-300 text-xs">MDN Observatory indisponível para ${esc(host)} no momento (${esc(d?.message || res?.status)}). Use o botão Inspecionar Live TLS acima.</div>`;
                return;
            }
            box.innerHTML = `
                <div class="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 space-y-2 text-xs">
                    <div class="flex items-center justify-between">
                        <span class="font-extrabold">MDN HTTP Observatory · ${esc(host)}</span>
                        <span class="px-2.5 py-1 rounded-xl accent-bg text-white font-extrabold">Nota ${esc(d.grade || '--')} · Score ${esc(d.score ?? '--')}/100</span>
                    </div>
                    <div class="text-[11px] text-slate-500 dark:text-slate-400">Testes aprovados: <strong>${esc(d.tests_passed)}/${esc(d.tests_quantity)}</strong> · Detalhes em <a href="https://developer.mozilla.org/en-US/observatory/analyze?host=${encodeURIComponent(host)}" target="_blank" rel="noopener noreferrer" class="underline accent-text">developer.mozilla.org/observatory</a></div>
                </div>
            `;
        },

        evaluateCspPolicy(rawCsp) {
            const out = document.getElementById('hdr-csp-findings');
            if (!out) return;
            const policy = String(rawCsp || '').trim();
            if (!policy) { out.innerHTML = ''; return; }
            const findings = [];
            if (/unsafe-inline/i.test(policy)) findings.push({ sev: 'HIGH', msg: "Diretiva contém 'unsafe-inline': permite execução de scripts XSS inline." });
            if (/unsafe-eval/i.test(policy)) findings.push({ sev: 'HIGH', msg: "Diretiva contém 'unsafe-eval': permite eval() e injeção dinâmica." });
            if (/(^|\s)\*(\s|;|$)/.test(policy)) findings.push({ sev: 'MED', msg: 'Wildcard "*" amplo permite carregar recursos de qualquer domínio.' });
            if (/http:\/\//i.test(policy)) findings.push({ sev: 'MED', msg: 'Contém origem HTTP não criptografada (http://).' });
            if (!/default-src/i.test(policy)) findings.push({ sev: 'LOW', msg: 'Falta diretiva fallback default-src.' });
            if (!/frame-ancestors/i.test(policy)) findings.push({ sev: 'LOW', msg: 'Considere adicionar frame-ancestors contra Clickjacking.' });

            out.innerHTML = findings.length
                ? findings.map((f) => `<div class="px-2.5 py-1.5 rounded-lg text-[11px] ${f.sev === 'HIGH' ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400' : f.sev === 'MED' ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300' : 'bg-sky-500/10 text-sky-600 dark:text-sky-400'}"><strong>[${f.sev}]</strong> ${esc(f.msg)}</div>`).join('')
                : `<div class="px-2.5 py-1.5 rounded-lg text-[11px] bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">Política CSP consistente sem unsafe-inline/unsafe-eval ou wildcards perigosos!</div>`;
        },

        injectEnhancementsIntoDom() {
            // A) Enriquecer DNS Lookup (#tool-body-dns): adicionar DNSSEC, CAA, MTA-STS, BIMI + Cert Spotter
            const dnsSel = document.getElementById('dns-record-type');
            if (dnsSel && !dnsSel.querySelector('option[value="SEC_EXTRA"]')) {
                const opts = [
                    ['SEC_EXTRA', 'Auditoria Extra (DNSSEC · CAA · MTA-STS · BIMI)'],
                    ['CAA', 'Registro CAA (Autoridade SSL)'],
                    ['CERTSPOTTER', 'Subdomínios CT (Cert Spotter)']
                ];
                opts.forEach(([v, lbl]) => {
                    const o = document.createElement('option');
                    o.value = v;
                    o.textContent = lbl;
                    dnsSel.appendChild(o);
                });
            }

            // B) Enriquecer OSINT (#tool-body-osint): acrescentar painel extra de Recon Passivo + Grafo
            const osintBody = document.getElementById('tool-body-osint');
            if (osintBody && !document.getElementById('osint-kali-panel')) {
                const div = document.createElement('div');
                div.id = 'osint-kali-panel';
                div.className = 'space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800';
                div.innerHTML = `
                    <div class="flex flex-wrap items-center justify-between gap-2">
                        <span class="text-[11px] font-bold text-slate-500">Reconhecimento Passivo Extra (Shodan InternetDB · RIPEstat · GreyNoise · Wayback · urlscan):</span>
                        <div class="flex flex-wrap gap-1.5">
                            <button id="osint-deep-btn" type="button" class="px-3 py-1 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold transition flex items-center gap-1"><i class="fas fa-satellite-dish"></i><span>Recon Completo + Grafo</span></button>
                            <button id="osint-wayback-btn" type="button" class="px-2.5 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 hover:brightness-95 text-[11px] font-semibold transition">Wayback URLs</button>
                            <button id="osint-urlscan-btn" type="button" class="px-2.5 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 hover:brightness-95 text-[11px] font-semibold transition">urlscan.io</button>
                        </div>
                    </div>
                    <div id="osint-kali-results" class="space-y-2"></div>
                    <div id="osint-graph-box"></div>
                `;
                osintBody.appendChild(div);
                document.getElementById('osint-deep-btn')?.addEventListener('click', () => this.runDeepOsint(document.getElementById('osint-lookup-input')?.value));
                document.getElementById('osint-wayback-btn')?.addEventListener('click', () => this.runWaybackLookup(document.getElementById('osint-lookup-input')?.value));
                document.getElementById('osint-urlscan-btn')?.addEventListener('click', () => this.runUrlscanSearch(document.getElementById('osint-lookup-input')?.value));
            }

            // C) Enriquecer Headers (#tool-body-headers): Live Inspector /api/inspect-web + MDN Observatory + CSP Evaluator
            const hdrBody = document.getElementById('tool-body-headers');
            if (hdrBody && !document.getElementById('hdr-kali-wrap')) {
                const div = document.createElement('div');
                div.id = 'hdr-kali-wrap';
                div.className = 'mb-4 p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/70 space-y-3';
                div.innerHTML = `
                    <div class="flex flex-wrap items-center justify-between gap-2">
                        <div>
                            <div class="text-xs font-extrabold flex items-center gap-1.5"><i class="fas fa-lock text-emerald-500"></i><span>Auditoria Live (TLS X.509 + Headers Reais + WAF/CDN + security.txt)</span></div>
                            <p class="text-[11px] text-slate-400">Supera CORS via /api/inspect-web.js e consulta nota oficial no MDN HTTP Observatory</p>
                        </div>
                    </div>
                    <div class="flex flex-wrap gap-2">
                        <input id="hdr-live-host-input" type="text" placeholder="Ex: github.com, vercel.com, gov.br..." class="flex-1 min-w-[180px] px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-mono focus:outline-none accent-ring">
                        <button id="hdr-live-inspect-btn" type="button" class="px-3.5 py-2 rounded-xl accent-bg text-white text-xs font-bold hover:brightness-110 transition">Inspecionar Live TLS</button>
                        <button id="hdr-mdn-obs-btn" type="button" class="px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition">MDN Observatory</button>
                    </div>
                    <div id="hdr-live-inspect-box" class="hidden space-y-2"></div>
                    <details class="pt-1 text-xs">
                        <summary class="cursor-pointer font-bold text-[11px] text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"><i class="fas fa-shield-virus text-amber-500 mr-1"></i>Google CSP Evaluator (Auditar Content-Security-Policy para XSS)</summary>
                        <div class="mt-2 space-y-2">
                            <textarea id="hdr-csp-input" rows="2" placeholder="Cole um cabeçalho Content-Security-Policy (ou clique em Inspecionar Live TLS para preencher automaticamente)..." class="w-full p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-mono focus:outline-none"></textarea>
                            <div id="hdr-csp-findings" class="space-y-1"></div>
                        </div>
                    </details>
                `;
                hdrBody.prepend(div);
                document.getElementById('hdr-live-inspect-btn')?.addEventListener('click', () => this.runLiveWebInspect(document.getElementById('hdr-live-host-input')?.value));
                document.getElementById('hdr-mdn-obs-btn')?.addEventListener('click', () => this.runMdnObservatory(document.getElementById('hdr-live-host-input')?.value));
                document.getElementById('hdr-csp-input')?.addEventListener('input', (e) => this.evaluateCspPolicy(e.target.value));
            }

            // D) Enriquecer OSV (#tool-body-osv): Upload/Drag-drop de package.json ou requirements.txt (Batch OSV API)
            const osvBody = document.getElementById('tool-body-osv');
            if (osvBody && !document.getElementById('osv-batch-wrap')) {
                const div = document.createElement('div');
                div.id = 'osv-batch-wrap';
                div.className = 'p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-dashed border-emerald-500/40 flex flex-wrap items-center justify-between gap-2 text-xs';
                div.innerHTML = `
                    <div class="min-w-0">
                        <div class="font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5"><i class="fas fa-file-code"></i><span>Auditoria em Lote (package.json ou requirements.txt)</span></div>
                        <div class="text-[11px] text-slate-400">Estilo Trivy / npm audit — verifica todas as dependências via OSV querybatch</div>
                    </div>
                    <label class="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer transition shrink-0">
                        <i class="fas fa-upload mr-1"></i>Carregar Manifesto
                        <input id="osv-manifest-input" type="file" accept=".json,.txt" class="hidden">
                    </label>
                `;
                osvBody.insertBefore(div, document.getElementById('osv-results-box'));
                document.getElementById('osv-manifest-input')?.addEventListener('change', (e) => {
                    const f = e.target.files?.[0];
                    if (f) this.auditDependencyManifest(f);
                });
            }

            // E) Enriquecer CyberChef (#tool-body-cyberchef) com Name-That-Hash + Rot13 + Timestamp
            const chefOps = document.getElementById('cyberchef-ops');
            if (chefOps && !chefOps.querySelector('[data-chef-extra="hashid"]')) {
                const mkBtn = (id, label) => {
                    const b = document.createElement('button');
                    b.type = 'button';
                    b.dataset.chefExtra = id;
                    b.className = 'px-3 py-1.5 rounded-xl bg-violet-500/15 text-violet-700 dark:text-violet-300 hover:brightness-95 text-[11px] font-bold transition';
                    b.textContent = label;
                    chefOps.appendChild(b);
                    return b;
                };
                mkBtn('hashid', 'Identificar Hash (Name-That-Hash)').addEventListener('click', () => {
                    const inp = document.getElementById('cyberchef-input')?.value || '';
                    const out = document.getElementById('cyberchef-output');
                    if (out) out.value = identifyHashFormats(inp);
                });
                mkBtn('rot13', 'ROT13').addEventListener('click', () => {
                    const inp = document.getElementById('cyberchef-input')?.value || '';
                    const out = document.getElementById('cyberchef-output');
                    if (out) out.value = inp.replace(/[a-zA-Z]/g, (c) => String.fromCharCode((c <= 'Z' ? 90 : 122) >= (c = c.charCodeAt(0) + 13) ? c : c - 26));
                });
            }

            // F) Enriquecer HIBP (#tool-body-hibp) com zxcvbn crack-time estimativa ao digitar
            const hibpInput = document.getElementById('hibp-password-input');
            const hibpForm = document.getElementById('hibp-check-form');
            if (hibpInput && hibpForm && !document.getElementById('hibp-entropy-hint')) {
                const hint = document.createElement('div');
                hint.id = 'hibp-entropy-hint';
                hint.className = 'text-[11px] text-slate-400';
                hibpForm.parentElement?.insertBefore(hint, document.getElementById('hibp-result-box'));
                hibpInput.addEventListener('input', () => {
                    const ev = evaluatePasswordStrengthLocal(hibpInput.value);
                    if (!ev) { hint.innerHTML = ''; return; }
                    const clr = ev.level === 'Forte' ? 'text-emerald-500' : ev.level === 'Moderada' ? 'text-amber-500' : 'text-rose-500';
                    hint.innerHTML = `Força local: <strong class="${clr}">${ev.level}</strong> (~${ev.bits} bits · quebra offline GPU: <strong>${esc(ev.crackTime)}</strong>)${ev.hasPattern ? ' · <span class="text-rose-500">Contém padrão comum!</span>' : ''}`;
                });
            }

            // G) Enriquecer SOC Logs (#tool-body-soclogs) com Enciclopédia Blue Team (MITRE / LOLBAS / SigmaHQ / Nuclei)
            const socBody = document.getElementById('tool-body-soclogs');
            if (socBody && !document.getElementById('blueteam-kb-panel')) {
                const div = document.createElement('div');
                div.id = 'blueteam-kb-panel';
                div.className = 'mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3';
                div.innerHTML = `
                    <div class="flex flex-wrap items-center justify-between gap-2">
                        <div>
                            <div class="text-xs font-extrabold flex items-center gap-1.5"><i class="fas fa-book-dead text-rose-500"></i><span>Enciclopédia Blue Team · MITRE ATT&amp;CK, LOLBAS, SigmaHQ &amp; Nuclei</span></div>
                            <p class="text-[11px] text-slate-400">Consulte táticas ATT&amp;CK, binários Windows abusados e assinaturas de detecção abertas</p>
                        </div>
                        <div class="flex flex-wrap gap-1" id="blueteam-mode-tabs">
                            <button type="button" data-bt-mode="mitre" class="bt-mode-btn px-2.5 py-1 rounded-xl text-[11px] font-bold accent-bg text-white">MITRE ATT&amp;CK</button>
                            <button type="button" data-bt-mode="lolbas" class="bt-mode-btn px-2.5 py-1 rounded-xl text-[11px] font-semibold bg-slate-100 dark:bg-slate-800">LOLBAS</button>
                            <button type="button" data-bt-mode="sigma" class="bt-mode-btn px-2.5 py-1 rounded-xl text-[11px] font-semibold bg-slate-100 dark:bg-slate-800">SigmaHQ</button>
                            <button type="button" data-bt-mode="nuclei" class="bt-mode-btn px-2.5 py-1 rounded-xl text-[11px] font-semibold bg-slate-100 dark:bg-slate-800">Nuclei</button>
                        </div>
                    </div>
                    <form id="blueteam-search-form" class="flex gap-2">
                        <input id="blueteam-search-input" type="text" placeholder="Ex: T1059, certutil, powershell, Phishing..." class="flex-1 px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-mono focus:outline-none accent-ring">
                        <button type="submit" class="px-4 py-2 rounded-xl accent-bg text-white text-xs font-bold hover:brightness-110 transition shrink-0">Consultar</button>
                    </form>
                    <div id="blueteam-results-box" class="space-y-2 max-h-64 overflow-y-auto pr-1"></div>
                `;
                socBody.appendChild(div);
                let btMode = 'mitre';
                document.getElementById('blueteam-mode-tabs')?.addEventListener('click', (e) => {
                    const btn = e.target.closest('.bt-mode-btn');
                    if (!btn) return;
                    btMode = btn.dataset.btMode;
                    document.querySelectorAll('.bt-mode-btn').forEach((b) => {
                        const on = b === btn;
                        b.className = `bt-mode-btn px-2.5 py-1 rounded-xl text-[11px] font-bold transition ${on ? 'accent-bg text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}`;
                    });
                    BlueTeamEncyclopedia.search(document.getElementById('blueteam-search-input')?.value, btMode);
                });
                document.getElementById('blueteam-search-form')?.addEventListener('submit', (e) => {
                    e.preventDefault();
                    BlueTeamEncyclopedia.search(document.getElementById('blueteam-search-input')?.value, btMode);
                });
                BlueTeamEncyclopedia.search('', 'mitre');
            }
        },

        async runDeepOsint(rawTarget) {
            const out = document.getElementById('osint-kali-results');
            const graphBox = document.getElementById('osint-graph-box');
            if (!out) return;
            const target = String(rawTarget || '').trim().replace(/^https?:\/\//i, '').split('/')[0];
            if (!target) return toast('Digite um domínio ou IP no campo Inspecionar acima.', 'info');

            out.innerHTML = `<div class="py-3 text-center text-xs text-slate-400"><i class="fas fa-circle-notch fa-spin mr-1.5"></i>Executando Recon Passivo (DNS DoH + Shodan InternetDB + RIPEstat + GreyNoise)...</div>`;
            let ip = /^\d{1,3}(?:\.\d{1,3}){3}$/.test(target) ? target : '';
            if (!ip) {
                try {
                    const dns = await fetchDirectJson(`https://dns.google/resolve?name=${encodeURIComponent(target)}&type=A`);
                    ip = dns?.data?.Answer?.find((a) => a.type === 1)?.data || '';
                } catch {}
            }
            if (!ip) {
                out.innerHTML = `<div class="p-3 rounded-xl bg-amber-500/10 text-amber-700 dark:text-amber-300 text-xs">Não foi possível resolver um IPv4 público para ${esc(target)}.</div>`;
                return;
            }

            const [shodanRes, ripeRes, gnRes] = await Promise.all([
                intelFetch(`https://internetdb.shodan.io/${encodeURIComponent(ip)}`).catch(() => ({ ok: false })),
                intelFetch(`https://stat.ripe.net/data/network-info/data.json?resource=${encodeURIComponent(ip)}`).catch(() => ({ ok: false })),
                intelFetch(`https://api.greynoise.io/v3/community/${encodeURIComponent(ip)}`).catch(() => ({ ok: false }))
            ]);

            const sh = shodanRes?.ok ? shodanRes.data : {};
            const ripe = ripeRes?.ok ? ripeRes.data?.data : {};
            const gn = gnRes?.ok ? gnRes.data : {};

            const ports = Array.isArray(sh.ports) ? sh.ports : [];
            const vulns = Array.isArray(sh.vulns) ? sh.vulns : [];
            const cpes = Array.isArray(sh.cpes) ? sh.cpes : [];
            const asns = Array.isArray(ripe?.asns) ? ripe.asns.map((a) => `AS${a}`).join(', ') : '--';
            const prefix = ripe?.prefix || '--';

            out.innerHTML = `
                <div class="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 space-y-2 text-xs">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                        <span class="font-extrabold">Recon IP: <span class="font-mono text-sky-500">${esc(ip)}</span> (${esc(asns)} · ${esc(prefix)})</span>
                        ${gn?.classification ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${gn.classification === 'benign' ? 'bg-emerald-500/15 text-emerald-600' : 'bg-rose-500/15 text-rose-500'}">GreyNoise: ${esc(gn.name || gn.classification)}</span>` : ''}
                    </div>
                    <div><strong>Portas Abertas (Shodan InternetDB):</strong> ${ports.length ? ports.map((p) => `<span class="px-1.5 py-0.5 mr-1 rounded bg-sky-500/15 text-sky-600 dark:text-sky-400 font-mono text-[10px] font-bold">${p}</span>`).join('') : '<span class="text-slate-400">Nenhuma listada</span>'}</div>
                    ${vulns.length ? `<div><strong>CVEs associadas (${vulns.length}):</strong> ${vulns.slice(0, 8).map((v) => `<span class="px-1.5 py-0.5 mr-1 rounded bg-rose-500/15 text-rose-600 dark:text-rose-400 font-mono text-[10px] font-bold">${esc(v)}</span>`).join('')}</div>` : ''}
                    ${cpes.length ? `<div class="text-[10px] font-mono text-slate-400 truncate">CPEs: ${esc(cpes.slice(0, 4).join(' · '))}</div>` : ''}
                </div>
            `;

            const nodes = [
                { label: ip, kind: 'IPv4', color: '#0ea5e9' },
                ...(asns !== '--' ? [{ label: asns, kind: 'RIPEstat ASN', color: '#8b5cf6' }] : []),
                ...ports.slice(0, 4).map((p) => ({ label: `Porta ${p}`, kind: 'Shodan Port', color: '#10b981' })),
                ...vulns.slice(0, 4).map((v) => ({ label: v, kind: 'CVE', color: '#f43f5e' }))
            ];
            this.drawOsintGraph(graphBox, target, nodes);
        },

        async runWaybackLookup(rawTarget) {
            const out = document.getElementById('osint-kali-results');
            const domain = String(rawTarget || '').trim().replace(/^https?:\/\//i, '').split('/')[0];
            if (!out || !domain) return toast('Digite um domínio acima.', 'info');
            out.innerHTML = `<div class="py-3 text-center text-xs text-slate-400"><i class="fas fa-circle-notch fa-spin mr-1.5"></i>Consultando Wayback Machine CDX para *.${esc(domain)}...</div>`;
            const url = `https://web.archive.org/cdx/search/cdx?url=${encodeURIComponent('*.' + domain + '/*')}&output=json&collapse=urlkey&limit=18`;
            const r = await intelFetch(url);
            const rows = Array.isArray(r?.data) ? r.data.slice(1) : [];
            out.innerHTML = rows.length
                ? `<div class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 space-y-1.5 text-xs"><div class="font-bold text-amber-600 dark:text-amber-400">Wayback URLs Históricas (${rows.length}):</div><div class="max-h-40 overflow-y-auto space-y-1 font-mono text-[10px]">${rows.map((row) => `<div class="truncate text-slate-600 dark:text-slate-300">${esc(row[2] || row[0])}</div>`).join('')}</div></div>`
                : `<div class="p-3 rounded-xl bg-slate-50 dark:bg-slate-800 text-xs text-slate-400">Nenhuma URL histórica retornada para ${esc(domain)}.</div>`;
        },

        async runUrlscanSearch(rawTarget) {
            const out = document.getElementById('osint-kali-results');
            const domain = String(rawTarget || '').trim().replace(/^https?:\/\//i, '').split('/')[0];
            if (!out || !domain) return toast('Digite um domínio ou URL acima.', 'info');
            out.innerHTML = `<div class="py-3 text-center text-xs text-slate-400"><i class="fas fa-circle-notch fa-spin mr-1.5"></i>Buscando varreduras passivas no urlscan.io para ${esc(domain)}...</div>`;
            const r = await intelFetch(`https://urlscan.io/api/v1/search/?q=domain:${encodeURIComponent(domain)}&size=6`);
            const list = Array.isArray(r?.data?.results) ? r.data.results : [];
            out.innerHTML = list.length
                ? `<div class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 space-y-1.5 text-xs"><div class="font-bold text-sky-600 dark:text-sky-400">urlscan.io Passivo (sem abrir o site):</div>${list.map((it) => `<div class="flex items-center justify-between gap-2 text-[11px]"><span class="font-mono truncate">${esc(it.page?.url || domain)} (${esc(it.page?.ip || '--')})</span><a href="${esc(it.result || '#')}" target="_blank" rel="noopener noreferrer" class="underline accent-text shrink-0 font-bold">Ver Sandbox</a></div>`).join('')}</div>`
                : `<div class="p-3 rounded-xl bg-slate-50 dark:bg-slate-800 text-xs text-slate-400">Nenhuma captura pública recente no urlscan.io para ${esc(domain)}.</div>`;
        },

        async auditDependencyManifest(file) {
            const box = document.getElementById('osv-results-box');
            if (!box) return;
            const txt = await file.text();
            const queries = [];
            if (file.name.endsWith('.json')) {
                try {
                    const pkg = JSON.parse(txt);
                    const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
                    Object.entries(deps).slice(0, 60).forEach(([name, ver]) => {
                        const cleanVer = String(ver || '').replace(/^[^0-9]*/, '');
                        queries.push(cleanVer ? { package: { name, ecosystem: 'npm' }, version: cleanVer } : { package: { name, ecosystem: 'npm' } });
                    });
                } catch {}
            } else {
                txt.split(/\r?\n/).slice(0, 60).forEach((line) => {
                    const m = line.trim().match(/^([a-zA-Z0-9._-]+)(?:==([0-9a-zA-Z._-]+))?/);
                    if (m && !line.trim().startsWith('#')) {
                        queries.push(m[2] ? { package: { name: m[1], ecosystem: 'PyPI' }, version: m[2] } : { package: { name: m[1], ecosystem: 'PyPI' } });
                    }
                });
            }
            if (!queries.length) {
                box.innerHTML = `<div class="p-3 rounded-xl bg-amber-500/10 text-xs text-amber-600">Nenhuma dependência identificada em ${esc(file.name)}.</div>`;
                return;
            }
            box.innerHTML = `<div class="py-4 text-center text-xs text-slate-400"><i class="fas fa-circle-notch fa-spin mr-1.5"></i>Auditando ${queries.length} pacotes via Google OSV.dev querybatch...</div>`;
            const res = await intelFetch('https://api.osv.dev/v1/querybatch', { method: 'POST', body: { queries } });
            const results = Array.isArray(res?.data?.results) ? res.data.results : [];
            const vulnerable = [];
            results.forEach((r, idx) => {
                if (Array.isArray(r.vulns) && r.vulns.length) {
                    vulnerable.push({ pkg: queries[idx].package.name, ver: queries[idx].version || 'any', vulns: r.vulns });
                }
            });
            box.innerHTML = `
                <div class="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 space-y-2">
                    <div class="font-extrabold text-xs">${esc(file.name)}: ${queries.length} pacotes verificados · <span class="${vulnerable.length ? 'text-rose-500' : 'text-emerald-500'}">${vulnerable.length} com vulnerabilidades</span></div>
                    ${vulnerable.length ? vulnerable.slice(0, 15).map((v) => `
                        <div class="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/60 dark:border-slate-800 flex items-center justify-between gap-2 text-[11px]">
                            <span><strong class="font-mono">${esc(v.pkg)}@${esc(v.ver)}</strong> (${v.vulns.length} CVEs/OSV)</span>
                            <a href="https://osv.dev/vulnerability/${esc(v.vulns[0].id)}" target="_blank" rel="noopener noreferrer" class="font-mono font-bold text-rose-500 underline">${esc(v.vulns[0].id)}</a>
                        </div>
                    `).join('') : '<div class="text-emerald-600 dark:text-emerald-400 text-[11px]">Nenhuma vulnerabilidade conhecida listada no Google OSV!</div>'}
                </div>
            `;
        },

        patchSecurityIntelAndDns() {
            if (typeof window.SecurityIntelHub === 'undefined') return;
            // Enriquecer CVEs com EPSS Score (FIRST.org)
            const origRenderCve = window.SecurityIntelHub.renderCveList.bind(window.SecurityIntelHub);
            window.SecurityIntelHub.renderCveList = function (list) {
                origRenderCve(list);
                const box = document.getElementById('cve-results-box');
                if (!box) return;
                const links = [...box.querySelectorAll('a')];
                const ids = links.map((a) => a.textContent.trim()).filter((id) => /^CVE-\d{4}-\d+$/i.test(id));
                if (!ids.length) return;
                intelFetch(`https://api.first.org/data/v1/epss?cve=${encodeURIComponent(ids.join(','))}`).then((r) => {
                    const map = new Map((r?.data?.data || []).map((row) => [String(row.cve).toUpperCase(), Number(row.epss || 0)]));
                    links.forEach((a) => {
                        const cve = a.textContent.trim().toUpperCase();
                        if (!map.has(cve)) return;
                        const pct = (map.get(cve) * 100).toFixed(1);
                        if (a.parentElement?.querySelector('.epss-badge')) return;
                        const sp = document.createElement('span');
                        sp.className = 'epss-badge ml-1.5 px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-600 dark:text-violet-400 text-[9px] font-extrabold';
                        sp.title = 'Probabilidade de exploração em 30 dias (FIRST.org EPSS)';
                        sp.textContent = `EPSS ${pct}%`;
                        a.parentElement?.appendChild(sp);
                    });
                }).catch(() => {});
            };
        },

        init() {
            if (this.initialized) return;
            this.initialized = true;
            this.injectEnhancementsIntoDom();
            this.patchSecurityIntelAndDns();
            NetPrivacyLab.bindEvents();
            ForensicsLab.bindEvents();
        }
    };

    window.KaliSecOpsPack = KaliSecOpsPack;
    window.NetPrivacyLab = NetPrivacyLab;
    window.ForensicsLab = ForensicsLab;

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => KaliSecOpsPack.init());
    } else {
        KaliSecOpsPack.init();
    }
})();
