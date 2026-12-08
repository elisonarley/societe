/* ==========================================================================
   Societe Universal - Pack Retro & Power Tools (7 apps client-side)
   HpCalcApp, MessengerApp, ChecksumApp, CltFinanceApp, UnitsClockApp, TerminalCliApp, ArcadeApp
   ========================================================================== */
(function () {
    'use strict';

    const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));

    const toast = (msg, type = 'info') => {
        if (typeof showToast === 'function') showToast(msg, type);
    };

    /* ----------------------------------------------------------------------
       1. Calculadora HP-12C RPN + Cientifica / Programador
       ---------------------------------------------------------------------- */
    const HpCalcApp = {
        mode: 'rpn', // 'rpn' | 'alg'
        stack: [0, 0, 0, 0], // [X, Y, Z, T]
        entry: '',
        entering: false,
        liftPending: false,
        cptMode: false,
        tvm: { n: 12, i: 1.5, pv: -10000, pmt: 0, fv: 0 },
        mem: [0, 0, 0, 0],
        algPrev: 0,
        algOp: null,
        bound: false,

        fmt(v) {
            if (!Number.isFinite(v)) return 'Erro';
            if (Math.abs(v) < 1e-12) return '0';
            if (Math.abs(v) >= 1e12 || (Math.abs(v) > 0 && Math.abs(v) < 1e-7)) return v.toExponential(6);
            return Number(v.toPrecision(12)).toLocaleString('en-US', { maximumFractionDigits: 8 });
        },

        x() { return this.stack[0]; },

        setX(val, resetEntry = true) {
            this.stack[0] = Number.isFinite(val) ? val : 0;
            if (resetEntry) {
                this.entering = false;
                this.entry = '';
            }
            this.render();
        },

        push(val) {
            this.stack = [Number(val) || 0, this.stack[0], this.stack[1], this.stack[2]];
        },

        dropWith(val) {
            this.stack = [Number.isFinite(val) ? val : 0, this.stack[2], this.stack[3], this.stack[3]];
            this.entering = false;
            this.entry = '';
            this.liftPending = true;
            this.render();
        },

        commitEntry() {
            if (this.entering) {
                const parsed = parseFloat(this.entry || '0');
                this.stack[0] = Number.isFinite(parsed) ? parsed : 0;
                this.entering = false;
                this.entry = '';
            }
        },

        solveTvm(target) {
            let { n, i, pv, pmt, fv } = this.tvm;
            const r = i / 100;
            if (target === 'fv') {
                const res = r === 0
                    ? -(pv + pmt * n)
                    : -(pv * Math.pow(1 + r, n) + pmt * ((Math.pow(1 + r, n) - 1) / r));
                this.tvm.fv = res;
                return res;
            }
            if (target === 'pv') {
                const res = r === 0
                    ? -(fv + pmt * n)
                    : -(fv + pmt * ((Math.pow(1 + r, n) - 1) / r)) / Math.pow(1 + r, n);
                this.tvm.pv = res;
                return res;
            }
            if (target === 'pmt') {
                const res = r === 0
                    ? -(pv + fv) / (n || 1)
                    : -((pv * Math.pow(1 + r, n) + fv) * r) / (Math.pow(1 + r, n) - 1);
                this.tvm.pmt = res;
                return res;
            }
            if (target === 'n') {
                if (r === 0) {
                    this.tvm.n = pmt !== 0 ? -(pv + fv) / pmt : 0;
                    return this.tvm.n;
                }
                const num = pmt - fv * r;
                const den = pmt + pv * r;
                const res = (num > 0 && den > 0) ? Math.log(num / den) / Math.log(1 + r) : 0;
                this.tvm.n = res;
                return res;
            }
            if (target === 'i') {
                // Newton-Raphson for periodic rate r
                let rate = 0.01;
                for (let k = 0; k < 60; k++) {
                    if (Math.abs(rate) < 1e-9) rate = 1e-6;
                    const g = Math.pow(1 + rate, n);
                    const f = pv * g + pmt * ((g - 1) / rate) + fv;
                    const dg = n * Math.pow(1 + rate, n - 1);
                    const df = pv * dg + pmt * ((dg * rate - (g - 1)) / (rate * rate));
                    if (!Number.isFinite(df) || Math.abs(df) < 1e-12) break;
                    const next = rate - f / df;
                    if (Math.abs(next - rate) < 1e-10) { rate = next; break; }
                    rate = Math.max(-0.99, Math.min(10, next));
                }
                this.tvm.i = rate * 100;
                return this.tvm.i;
            }
            return 0;
        },

        pressKey(key) {
            if (/^[0-9]$/.test(key) || key === '.') {
                if (this.mode === 'rpn' && this.liftPending && !this.entering) {
                    this.push(0);
                    this.liftPending = false;
                }
                if (!this.entering) {
                    this.entry = key === '.' ? '0.' : key;
                    this.entering = true;
                } else {
                    if (key === '.' && this.entry.includes('.')) return;
                    if (this.entry.length < 16) this.entry += key;
                }
                this.stack[0] = parseFloat(this.entry || '0') || 0;
                this.render();
                return;
            }

            if (key === 'BACK') {
                if (this.entering && this.entry.length > 1) {
                    this.entry = this.entry.slice(0, -1);
                    this.stack[0] = parseFloat(this.entry) || 0;
                } else {
                    this.entry = '';
                    this.entering = false;
                    this.stack[0] = 0;
                }
                this.render();
                return;
            }

            this.commitEntry();

            if (key === 'ENTER') {
                if (this.mode === 'rpn') {
                    this.push(this.stack[0]);
                    this.liftPending = false;
                } else if (this.algOp) {
                    this.pressKey('=');
                    return;
                }
                this.render();
                return;
            }

            if (key === 'CLX') { this.stack[0] = 0; this.liftPending = false; this.render(); return; }
            if (key === 'CLRALL') { this.stack = [0, 0, 0, 0]; this.algPrev = 0; this.algOp = null; this.liftPending = false; this.render(); return; }
            if (key === 'SWAP') { const t = this.stack[0]; this.stack[0] = this.stack[1]; this.stack[1] = t; this.liftPending = true; this.render(); return; }
            if (key === 'RDOWN') { this.stack = [this.stack[1], this.stack[2], this.stack[3], this.stack[0]]; this.liftPending = true; this.render(); return; }
            if (key === 'CHS') { this.setX(-this.stack[0]); return; }
            if (key === 'PI') { if (this.mode === 'rpn' && this.liftPending) this.push(Math.PI); else this.stack[0] = Math.PI; this.liftPending = true; this.render(); return; }

            // Binary arithmetic
            if (['+', '-', '*', '/', 'POWY', 'PCT'].includes(key)) {
                if (this.mode === 'alg') {
                    if (this.algOp) this.evalAlg();
                    this.algPrev = this.stack[0];
                    this.algOp = key;
                    this.liftPending = true;
                    this.entering = false;
                    this.entry = '';
                    this.render();
                    return;
                }
                const a = this.stack[1];
                const b = this.stack[0];
                let res = 0;
                if (key === '+') res = a + b;
                else if (key === '-') res = a - b;
                else if (key === '*') res = a * b;
                else if (key === '/') res = b === 0 ? NaN : a / b;
                else if (key === 'POWY') res = Math.pow(a, b);
                else if (key === 'PCT') res = a * (b / 100);
                this.dropWith(res);
                return;
            }

            if (key === '=') {
                if (this.mode === 'alg' && this.algOp) this.evalAlg();
                return;
            }

            // Unary scientific
            const v = this.stack[0];
            let res = v;
            if (key === 'SIN') res = Math.sin(v * Math.PI / 180);
            else if (key === 'COS') res = Math.cos(v * Math.PI / 180);
            else if (key === 'TAN') res = Math.tan(v * Math.PI / 180);
            else if (key === 'SQRT') res = v < 0 ? NaN : Math.sqrt(v);
            else if (key === 'POW2') res = v * v;
            else if (key === 'INV') res = v === 0 ? NaN : 1 / v;
            else if (key === 'LN') res = v <= 0 ? NaN : Math.log(v);
            else if (key === 'LOG') res = v <= 0 ? NaN : Math.log10(v);
            else if (key === 'EXP') res = Math.exp(v);
            else if (key === 'FACT') {
                const n = Math.floor(v);
                if (n < 0 || n > 170) res = NaN;
                else { res = 1; for (let k = 2; k <= n; k++) res *= k; }
            } else if (key === 'STO0') { this.mem[0] = v; toast(`M0 = ${this.fmt(v)}`, 'success'); this.render(); return; }
            else if (key === 'RCL0') { if (this.mode === 'rpn' && this.liftPending) this.push(this.mem[0]); else this.stack[0] = this.mem[0]; this.liftPending = true; this.render(); return; }

            this.stack[0] = res;
            this.liftPending = true;
            this.render();
        },

        evalAlg() {
            const a = this.algPrev;
            const b = this.stack[0];
            let res = b;
            if (this.algOp === '+') res = a + b;
            else if (this.algOp === '-') res = a - b;
            else if (this.algOp === '*') res = a * b;
            else if (this.algOp === '/') res = b === 0 ? NaN : a / b;
            else if (this.algOp === 'POWY') res = Math.pow(a, b);
            else if (this.algOp === 'PCT') res = a * (b / 100);
            this.algOp = null;
            this.stack[0] = res;
            this.liftPending = true;
            this.entering = false;
            this.entry = '';
            this.render();
        },

        handleTvmKey(reg) {
            this.commitEntry();
            if (this.cptMode) {
                const res = this.solveTvm(reg);
                this.cptMode = false;
                this.stack[0] = res;
                this.liftPending = true;
                toast(`Calculado ${reg.toUpperCase()} = ${this.fmt(res)}`, 'success');
            } else {
                this.tvm[reg] = this.stack[0];
                this.liftPending = true;
                toast(`${reg.toUpperCase()} = ${this.fmt(this.stack[0])} armazenado`, 'info');
            }
            this.render();
        },

        render() {
            const mainEl = document.getElementById('hp-lcd-main');
            const stackEl = document.getElementById('hp-lcd-stack');
            const basesEl = document.getElementById('hp-lcd-bases');
            const cptBtn = document.getElementById('hp-cpt-btn');
            const rpnBtn = document.getElementById('hp-mode-rpn');
            const algBtn = document.getElementById('hp-mode-alg');

            if (mainEl) mainEl.textContent = this.entering ? this.entry : this.fmt(this.stack[0]);
            if (stackEl) {
                stackEl.innerHTML = this.mode === 'rpn'
                    ? `<span>T: ${esc(this.fmt(this.stack[3]))}</span><span>Z: ${esc(this.fmt(this.stack[2]))}</span><span>Y: ${esc(this.fmt(this.stack[1]))}</span>`
                    : `<span>MEM M0: ${esc(this.fmt(this.mem[0]))}</span><span>${this.algOp ? `OP: ${esc(this.algOp)} (${esc(this.fmt(this.algPrev))})` : 'ALGÉBRICO PRONTO'}</span>`;
            }
            if (basesEl) {
                const intVal = Math.trunc(Number.isFinite(this.stack[0]) ? this.stack[0] : 0);
                const u = intVal >>> 0;
                basesEl.innerHTML = `<span>HEX <b>${u.toString(16).toUpperCase()}</b></span><span>DEC <b>${intVal}</b></span><span>OCT <b>${u.toString(8)}</b></span><span>BIN <b>${(u & 0xFFFF).toString(2)}</b></span>`;
            }
            if (cptBtn) {
                cptBtn.className = this.cptMode
                    ? 'px-2.5 py-1.5 rounded-lg text-[11px] font-extrabold bg-amber-500 text-slate-950 ring-2 ring-amber-300 shadow-sm'
                    : 'px-2.5 py-1.5 rounded-lg text-[11px] font-extrabold bg-amber-500/20 text-amber-300 hover:bg-amber-500/35';
            }
            if (rpnBtn && algBtn) {
                rpnBtn.className = this.mode === 'rpn' ? 'px-2.5 py-1 rounded-lg text-[11px] font-bold bg-emerald-600 text-white' : 'px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-800 text-slate-300';
                algBtn.className = this.mode === 'alg' ? 'px-2.5 py-1 rounded-lg text-[11px] font-bold bg-emerald-600 text-white' : 'px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-800 text-slate-300';
            }
            ['n', 'i', 'pv', 'pmt', 'fv'].forEach(k => {
                const lbl = document.getElementById(`hp-tvm-val-${k}`);
                if (lbl) lbl.textContent = this.fmt(this.tvm[k]);
            });
        },

        bindEvents() {
            if (this.bound) return;
            this.bound = true;
            const root = document.getElementById('tool-body-hpcalc');
            if (!root) return;
            root.addEventListener('click', e => {
                const keyBtn = e.target.closest('[data-hp-key]');
                if (keyBtn) { this.pressKey(keyBtn.dataset.hpKey); return; }
                const tvmBtn = e.target.closest('[data-hp-tvm]');
                if (tvmBtn) { this.handleTvmKey(tvmBtn.dataset.hpTvm); return; }
                const solveBtn = e.target.closest('[data-hp-solve]');
                if (solveBtn) {
                    const res = this.solveTvm(solveBtn.dataset.hpSolve);
                    this.stack[0] = res;
                    this.liftPending = true;
                    this.render();
                    return;
                }
            });
            document.getElementById('hp-mode-rpn')?.addEventListener('click', () => { this.mode = 'rpn'; this.algOp = null; this.render(); });
            document.getElementById('hp-mode-alg')?.addEventListener('click', () => { this.mode = 'alg'; this.render(); });
            document.getElementById('hp-cpt-btn')?.addEventListener('click', () => { this.cptMode = !this.cptMode; this.render(); });
            document.addEventListener('keydown', e => {
                if (typeof ToolsAccordion === 'undefined' || ToolsAccordion.activeAppKey !== 'hpcalc') return;
                if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
                if (/^[0-9.]$/.test(e.key)) { e.preventDefault(); this.pressKey(e.key); }
                else if (['+', '-', '*', '/'].includes(e.key)) { e.preventDefault(); this.pressKey(e.key); }
                else if (e.key === 'Enter') { e.preventDefault(); this.pressKey('ENTER'); }
                else if (e.key === 'Backspace') { e.preventDefault(); this.pressKey('BACK'); }
            });
            this.render();
        }
    };

    /* ----------------------------------------------------------------------
       2. Societe Messenger (Estilo ICQ / MSN Live sobre Gun.js + BroadcastChannel)
       ---------------------------------------------------------------------- */
    const MessengerApp = {
        ROOM_LIST: [
            { id: 'lobby', name: 'MSN Lounge #geral', status: 'online', subnick: 'Bem-vindo ao clássico P2P!' },
            { id: 'bot-icq', name: 'ICQ Bot #1999', status: 'online', subnick: 'Teste som "uh-oh" e Nudge aqui!' },
            { id: 'tech-cafe', name: 'Café Cloud & Sec', status: 'away', subnick: 'AWS, Linux, SOC & Scripts' }
        ],
        EMOTICONS: [
            { code: ':)', glyph: '😊' },
            { code: ':D', glyph: '😄' },
            { code: ';)', glyph: '😉' },
            { code: ':P', glyph: '😛' },
            { code: '(H)', glyph: '😎' },
            { code: '(L)', glyph: '❤️' },
            { code: '(*)', glyph: '⭐' },
            { code: '(rock)', glyph: '🤘' }
        ],
        activePeerId: 'lobby',
        myStatus: 'online',
        mySubnick: 'Online no Société Universal ✨',
        muted: false,
        peers: new Map(),
        threads: {},
        subscribedRooms: new Set(),
        seenIds: new Set(),
        bc: null,
        audioCtx: null,
        bound: false,

        me() {
            const u = (typeof GoogleAuth !== 'undefined' && GoogleAuth.currentUser) || null;
            return {
                id: u?.sub || u?.email || 'guest_' + (localStorage.getItem('societe_msg_uid') || (() => {
                    const id = Math.random().toString(36).slice(2, 8);
                    localStorage.setItem('societe_msg_uid', id);
                    return id;
                })()),
                name: u?.name || 'Visitante Société',
                avatar: u?.picture || ''
            };
        },

        playTone(type) {
            if (this.muted) return;
            try {
                const Ctx = window.AudioContext || window.webkitAudioContext;
                if (!Ctx) return;
                if (!this.audioCtx) this.audioCtx = new Ctx();
                const ctx = this.audioCtx;
                if (ctx.state === 'suspended') ctx.resume?.();
                const now = ctx.currentTime;
                if (type === 'uhoh') {
                    // Classic ICQ two-note pop
                    [[988, 0, 0.09], [659, 0.11, 0.14]].forEach(([freq, delay, dur]) => {
                        const osc = ctx.createOscillator();
                        const g = ctx.createGain();
                        osc.type = 'triangle';
                        osc.frequency.setValueAtTime(freq, now + delay);
                        g.gain.setValueAtTime(0.12, now + delay);
                        g.gain.exponentialRampToValueAtTime(0.001, now + delay + dur);
                        osc.connect(g); g.connect(ctx.destination);
                        osc.start(now + delay); osc.stop(now + delay + dur);
                    });
                } else if (type === 'nudge') {
                    const osc = ctx.createOscillator();
                    const g = ctx.createGain();
                    osc.type = 'sawtooth';
                    osc.frequency.setValueAtTime(140, now);
                    osc.frequency.linearRampToValueAtTime(95, now + 0.35);
                    g.gain.setValueAtTime(0.11, now);
                    g.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
                    osc.connect(g); g.connect(ctx.destination);
                    osc.start(now); osc.stop(now + 0.4);
                }
            } catch (_) {}
        },

        triggerShake() {
            const card = document.getElementById('msn-chat-card');
            if (!card || !card.animate) return;
            card.animate([
                { transform: 'translate(0, 0)' },
                { transform: 'translate(-8px, 4px)' },
                { transform: 'translate(8px, -4px)' },
                { transform: 'translate(-6px, -3px)' },
                { transform: 'translate(6px, 3px)' },
                { transform: 'translate(0, 0)' }
            ], { duration: 420, iterations: 1 });
        },

        formatEmoticons(text) {
            let safe = esc(text);
            this.EMOTICONS.forEach(em => {
                safe = safe.split(esc(em.code)).join(`<span title="${esc(em.code)}">${em.glyph}</span>`);
            });
            return safe;
        },

        dmRoomId(peerId) {
            if (this.ROOM_LIST.some(r => r.id === peerId)) return `room_${peerId}`;
            const pair = [this.me().id, peerId].sort();
            return `dm_${pair[0]}__${pair[1]}`;
        },

        pushMsg(threadKey, msg, fromRemote = false) {
            if (!msg || !msg.id || this.seenIds.has(msg.id)) return;
            this.seenIds.add(msg.id);
            if (!this.threads[threadKey]) this.threads[threadKey] = [];
            this.threads[threadKey].push(msg);
            this.threads[threadKey].sort((a, b) => (a.ts || 0) - (b.ts || 0));
            if (fromRemote && msg.authorId !== this.me().id) {
                if (msg.type === 'nudge') {
                    this.playTone('nudge');
                    this.triggerShake();
                } else {
                    this.playTone('uhoh');
                }
            }
            this.renderMessages();
        },

        ensureSubscription(roomKey) {
            if (this.subscribedRooms.has(roomKey)) return;
            this.subscribedRooms.add(roomKey);
            const gun = (typeof CommunitySync !== 'undefined' && CommunitySync.getGun?.()) || null;
            if (!gun) return;
            gun.get('societe_universal_v2_shared_v1').get('messenger_v1').get(roomKey).map().on((node, id) => {
                if (!node || !node.text || !id) return;
                this.pushMsg(roomKey, {
                    id,
                    authorId: node.authorId || '',
                    author: node.author || 'Usuário',
                    text: node.text,
                    type: node.type || 'msg',
                    ts: Number(node.ts) || Date.now()
                }, true);
            });
        },

        publishPresence() {
            const me = this.me();
            const packet = {
                id: me.id,
                name: me.name,
                status: this.myStatus,
                subnick: this.mySubnick,
                updatedAt: Date.now()
            };
            this.peers.set(me.id, packet);
            try { this.bc?.postMessage({ kind: 'presence', data: packet }); } catch (_) {}
            const gun = (typeof CommunitySync !== 'undefined' && CommunitySync.getGun?.()) || null;
            if (gun) {
                gun.get('societe_universal_v2_shared_v1').get('messenger_presence_v1').get(me.id).put(packet);
            }
            this.renderContacts();
        },

        sendMessage(rawText, type = 'msg') {
            const text = String(rawText || '').trim();
            if (!text) return;
            const me = this.me();
            const roomKey = this.dmRoomId(this.activePeerId);
            const msg = {
                id: `m_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
                authorId: me.id,
                author: me.name,
                text,
                type,
                ts: Date.now()
            };
            this.pushMsg(roomKey, msg, false);
            if (type === 'nudge') { this.playTone('nudge'); this.triggerShake(); }
            else this.playTone('uhoh');

            try { this.bc?.postMessage({ kind: 'msg', roomKey, data: msg }); } catch (_) {}
            const gun = (typeof CommunitySync !== 'undefined' && CommunitySync.getGun?.()) || null;
            if (gun && this.activePeerId !== 'bot-icq') {
                gun.get('societe_universal_v2_shared_v1').get('messenger_v1').get(roomKey).get(msg.id).put(msg);
            }

            if (this.activePeerId === 'bot-icq') {
                setTimeout(() => {
                    const reply = type === 'nudge'
                        ? { id: `bot_${Date.now()}`, authorId: 'bot-icq', author: 'ICQ Bot #1999', text: 'Tremeu tudo aí?! :) Recebi seu Chamar Atenção!', type: 'nudge', ts: Date.now() }
                        : { id: `bot_${Date.now()}`, authorId: 'bot-icq', author: 'ICQ Bot #1999', text: `Uh-oh! Recebido: "${text}" (H) Conectado via Société P2P.`, type: 'msg', ts: Date.now() };
                    this.pushMsg(roomKey, reply, true);
                }, 480);
            }
        },

        statusDot(st) {
            if (st === 'online') return 'bg-emerald-500';
            if (st === 'away') return 'bg-amber-400';
            if (st === 'busy') return 'bg-rose-500';
            return 'bg-slate-400';
        },

        renderContacts() {
            const box = document.getElementById('msn-contacts-list');
            if (!box) return;
            const me = this.me();
            const dynamicPeers = [];
            this.peers.forEach((p, id) => {
                if (id !== me.id && p.status !== 'offline') dynamicPeers.push(p);
            });
            const visitors = (typeof AppState !== 'undefined' && Array.isArray(AppState.recentVisitors)) ? AppState.recentVisitors : [];
            visitors.forEach(v => {
                if (v.sub && v.sub !== me.id && !this.peers.has(v.sub)) {
                    dynamicPeers.push({ id: v.sub, name: v.name || 'Visitante', status: 'away', subnick: 'Visitante recente' });
                }
            });

            const all = [...this.ROOM_LIST, ...dynamicPeers.slice(0, 12)];
            box.innerHTML = all.map(c => {
                const active = c.id === this.activePeerId;
                return `
                    <button type="button" data-msn-peer="${esc(c.id)}"
                            class="w-full p-2.5 rounded-xl flex items-center gap-2.5 text-left transition ${active ? 'bg-sky-500/15 border border-sky-500/35' : 'hover:bg-slate-100 dark:hover:bg-slate-800/80 border border-transparent'}">
                        <span class="relative w-8 h-8 rounded-lg bg-gradient-to-br from-sky-500 to-teal-500 text-white flex items-center justify-center text-xs font-extrabold shrink-0">
                            ${esc((c.name || 'U').slice(0, 2).toUpperCase())}
                            <span class="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-white dark:border-slate-900 ${this.statusDot(c.status)}"></span>
                        </span>
                        <span class="min-w-0 flex-1">
                            <span class="block text-xs font-bold text-slate-800 dark:text-slate-100 truncate">${esc(c.name)}</span>
                            <span class="block text-[10px] text-slate-400 truncate">${esc(c.subnick || 'Disponível')}</span>
                        </span>
                    </button>
                `;
            }).join('');
        },

        renderMessages() {
            const box = document.getElementById('msn-messages');
            const titleEl = document.getElementById('msn-peer-title');
            if (!box) return;
            const peer = this.ROOM_LIST.find(r => r.id === this.activePeerId) || this.peers.get(this.activePeerId) || { name: 'Contato' };
            if (titleEl) titleEl.textContent = peer.name;

            const roomKey = this.dmRoomId(this.activePeerId);
            this.ensureSubscription(roomKey);
            const list = this.threads[roomKey] || [];
            const meId = this.me().id;

            if (!list.length) {
                box.innerHTML = `<div class="py-10 text-center text-xs text-slate-400">Nenhuma mensagem nesta janela ainda. Diga olá ou envie um <b>Chamar Atenção!</b></div>`;
                return;
            }
            box.innerHTML = list.slice(-80).map(m => {
                if (m.type === 'nudge') {
                    return `<div class="text-center text-[11px] font-bold text-amber-600 dark:text-amber-400 bg-amber-500/10 py-1.5 px-3 rounded-xl">⚡ ${esc(m.author)} acabou de chamar a atenção!</div>`;
                }
                const mine = m.authorId === meId;
                const time = new Date(m.ts || Date.now()).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
                return `
                    <div class="flex flex-col ${mine ? 'items-end' : 'items-start'}">
                        <div class="text-[10px] font-bold text-slate-400 mb-0.5">${esc(m.author)} · ${time}</div>
                        <div class="max-w-[85%] px-3.5 py-2 rounded-2xl text-xs leading-relaxed ${mine ? 'bg-sky-600 text-white rounded-br-sm' : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 rounded-bl-sm'}">
                            ${this.formatEmoticons(m.text)}
                        </div>
                    </div>
                `;
            }).join('');
            box.scrollTop = box.scrollHeight;
        },

        bindEvents() {
            if (this.bound) return;
            this.bound = true;
            try {
                this.bc = new BroadcastChannel('societe_messenger_bc_v1');
                this.bc.onmessage = (ev) => {
                    const d = ev.data || {};
                    if (d.kind === 'msg' && d.roomKey && d.data) this.pushMsg(d.roomKey, d.data, true);
                    else if (d.kind === 'presence' && d.data?.id) {
                        this.peers.set(d.data.id, d.data);
                        this.renderContacts();
                    }
                };
            } catch (_) {}

            const gun = (typeof CommunitySync !== 'undefined' && CommunitySync.getGun?.()) || null;
            if (gun) {
                gun.get('societe_universal_v2_shared_v1').get('messenger_presence_v1').map().on((node, id) => {
                    if (!node || !node.name || !id) return;
                    if (Date.now() - (Number(node.updatedAt) || 0) < 3600 * 1000 * 24) {
                        this.peers.set(id, { id, name: node.name, status: node.status || 'online', subnick: node.subnick || '' });
                        this.renderContacts();
                    }
                });
            }

            document.getElementById('msn-contacts-list')?.addEventListener('click', e => {
                const btn = e.target.closest('[data-msn-peer]');
                if (!btn) return;
                this.activePeerId = btn.dataset.msnPeer;
                this.renderContacts();
                this.renderMessages();
            });
            document.getElementById('msn-form')?.addEventListener('submit', e => {
                e.preventDefault();
                const inp = document.getElementById('msn-input');
                if (!inp || !inp.value.trim()) return;
                this.sendMessage(inp.value, 'msg');
                inp.value = '';
            });
            document.getElementById('msn-nudge-btn')?.addEventListener('click', () => {
                this.sendMessage('Chamou a atenção!', 'nudge');
            });
            document.getElementById('msn-emo-btn')?.addEventListener('click', () => {
                document.getElementById('msn-emo-bar')?.classList.toggle('hidden');
            });
            document.getElementById('msn-emo-bar')?.addEventListener('click', e => {
                const btn = e.target.closest('[data-msn-emo]');
                const inp = document.getElementById('msn-input');
                if (btn && inp) {
                    inp.value = `${inp.value} ${btn.dataset.msnEmo}`.trimStart();
                    inp.focus();
                }
            });
            document.getElementById('msn-my-status')?.addEventListener('change', e => {
                this.myStatus = e.target.value || 'online';
                this.publishPresence();
            });
            document.getElementById('msn-subnick-inp')?.addEventListener('change', e => {
                this.mySubnick = e.target.value || '';
                this.publishPresence();
            });
            document.getElementById('msn-sound-btn')?.addEventListener('click', e => {
                this.muted = !this.muted;
                e.currentTarget.innerHTML = this.muted
                    ? '<i class="fas fa-volume-mute text-rose-500"></i>'
                    : '<i class="fas fa-volume-up text-emerald-500"></i>';
            });

            this.publishPresence();
            this.renderMessages();
        }
    };

    /* ----------------------------------------------------------------------
       3. Verificador Checksum & Hash (SHA-256 / SHA-512 / SHA-1 / MD5 / CRC32)
       ---------------------------------------------------------------------- */
    const ChecksumApp = {
        lastHashes: {},
        bound: false,

        crc32(bytes) {
            let crc = 0xFFFFFFFF;
            for (let i = 0; i < bytes.length; i++) {
                crc ^= bytes[i];
                for (let j = 0; j < 8; j++) {
                    crc = (crc >>> 1) ^ (crc & 1 ? 0xEDB88320 : 0);
                }
            }
            return ((crc ^ 0xFFFFFFFF) >>> 0).toString(16).padStart(8, '0');
        },

        md5(bytes) {
            const cmn = (q, a, b, x, s, t) => {
                a = (((a + q) | 0) + ((x + t) | 0)) | 0;
                return (((a << s) | (a >>> (32 - s))) + b) | 0;
            };
            const ff = (a, b, c, d, x, s, t) => cmn((b & c) | ((~b) & d), a, b, x, s, t);
            const gg = (a, b, c, d, x, s, t) => cmn((b & d) | (c & (~d)), a, b, x, s, t);
            const hh = (a, b, c, d, x, s, t) => cmn(b ^ c ^ d, a, b, x, s, t);
            const ii = (a, b, c, d, x, s, t) => cmn(c ^ (b | (~d)), a, b, x, s, t);

            const len = bytes.length;
            const paddedLen = (((len + 8) >>> 6) + 1) << 6;
            const msg = new Uint8Array(paddedLen);
            msg.set(bytes);
            msg[len] = 0x80;
            const bitLen = len * 8;
            const dv = new DataView(msg.buffer);
            dv.setUint32(paddedLen - 8, bitLen >>> 0, true);
            dv.setUint32(paddedLen - 4, Math.floor(bitLen / 0x100000000) >>> 0, true);

            let a = 0x67452301, b = 0xefcdab89, c = 0x98badcfe, d = 0x10325476;
            const k = new Int32Array(16);
            for (let i = 0; i < paddedLen; i += 64) {
                for (let j = 0; j < 16; j++) k[j] = dv.getInt32(i + j * 4, true);
                const oa = a, ob = b, oc = c, od = d;
                a = ff(a, b, c, d, k[0], 7, -680876936); d = ff(d, a, b, c, k[1], 12, -389564586); c = ff(c, d, a, b, k[2], 17, 606105819); b = ff(b, c, d, a, k[3], 22, -1044525330);
                a = ff(a, b, c, d, k[4], 7, -176418897); d = ff(d, a, b, c, k[5], 12, 1200080426); c = ff(c, d, a, b, k[6], 17, -1473231341); b = ff(b, c, d, a, k[7], 22, -45705983);
                a = ff(a, b, c, d, k[8], 7, 1770035416); d = ff(d, a, b, c, k[9], 12, -1958414417); c = ff(c, d, a, b, k[10], 17, -42063); b = ff(b, c, d, a, k[11], 22, -1990404162);
                a = ff(a, b, c, d, k[12], 7, 1804603682); d = ff(d, a, b, c, k[13], 12, -40341101); c = ff(c, d, a, b, k[14], 17, -1502002290); b = ff(b, c, d, a, k[15], 22, 1236535329);

                a = gg(a, b, c, d, k[1], 5, -165796510); d = gg(d, a, b, c, k[6], 9, -1069501632); c = gg(c, d, a, b, k[11], 14, 643717713); b = gg(b, c, d, a, k[0], 20, -373897302);
                a = gg(a, b, c, d, k[5], 5, -701558691); d = gg(d, a, b, c, k[10], 9, 38016083); c = gg(c, d, a, b, k[15], 14, -660478335); b = gg(b, c, d, a, k[4], 20, -405537848);
                a = gg(a, b, c, d, k[9], 5, 568446438); d = gg(d, a, b, c, k[14], 9, -1019803690); c = gg(c, d, a, b, k[3], 14, -187363961); b = gg(b, c, d, a, k[8], 20, 1163531501);
                a = gg(a, b, c, d, k[13], 5, -1444681467); d = gg(d, a, b, c, k[2], 9, -51403784); c = gg(c, d, a, b, k[7], 14, 1735328473); b = gg(b, c, d, a, k[12], 20, -1926607734);

                a = hh(a, b, c, d, k[5], 4, -378558); d = hh(d, a, b, c, k[8], 11, -2022574463); c = hh(c, d, a, b, k[11], 16, 1839030562); b = hh(b, c, d, a, k[14], 23, -35309556);
                a = hh(a, b, c, d, k[1], 4, -1530992060); d = hh(d, a, b, c, k[4], 11, 1272893353); c = hh(c, d, a, b, k[7], 16, -155497632); b = hh(b, c, d, a, k[10], 23, -1094730640);
                a = hh(a, b, c, d, k[13], 4, 681279174); d = hh(d, a, b, c, k[0], 11, -358537222); c = hh(c, d, a, b, k[3], 16, -722521979); b = hh(b, c, d, a, k[6], 23, 76029189);
                a = hh(a, b, c, d, k[9], 4, -640364487); d = hh(d, a, b, c, k[12], 11, -421815835); c = hh(c, d, a, b, k[15], 16, 530742520); b = hh(b, c, d, a, k[2], 23, -995338651);

                a = ii(a, b, c, d, k[0], 6, -198630844); d = ii(d, a, b, c, k[7], 10, 1126891415); c = ii(c, d, a, b, k[14], 15, -1416354905); b = ii(b, c, d, a, k[5], 21, -57434055);
                a = ii(a, b, c, d, k[12], 6, 1700485571); d = ii(d, a, b, c, k[3], 10, -1894986606); c = ii(c, d, a, b, k[10], 15, -1051523); b = ii(b, c, d, a, k[1], 21, -2054922799);
                a = ii(a, b, c, d, k[8], 6, 1873313359); d = ii(d, a, b, c, k[15], 10, -30611744); c = ii(c, d, a, b, k[6], 15, -1560198380); b = ii(b, c, d, a, k[13], 21, 1309151649);
                a = ii(a, b, c, d, k[4], 6, -145523070); d = ii(d, a, b, c, k[11], 10, -1120210379); c = ii(c, d, a, b, k[2], 15, 718787259); b = ii(b, c, d, a, k[9], 21, -343485551);

                a = (a + oa) | 0; b = (b + ob) | 0; c = (c + oc) | 0; d = (d + od) | 0;
            }
            const toHexLe = (n) => {
                let s = '';
                for (let i = 0; i < 4; i++) s += ((n >>> (i * 8)) & 0xFF).toString(16).padStart(2, '0');
                return s;
            };
            return toHexLe(a) + toHexLe(b) + toHexLe(c) + toHexLe(d);
        },

        toHex(buf) {
            return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
        },

        async computeBytes(bytes, label = 'Texto local') {
            const metaEl = document.getElementById('chk-file-meta');
            if (metaEl) metaEl.textContent = `${label} · ${bytes.length.toLocaleString('pt-BR')} bytes (processado localmente)`;

            const md5 = this.md5(bytes);
            const crc32 = this.crc32(bytes);
            const sha1 = this.toHex(await crypto.subtle.digest('SHA-1', bytes));
            const sha256 = this.toHex(await crypto.subtle.digest('SHA-256', bytes));
            const sha512 = this.toHex(await crypto.subtle.digest('SHA-512', bytes));

            this.lastHashes = { md5, crc32, sha1, sha256, sha512 };
            ['md5', 'sha1', 'sha256', 'sha512', 'crc32'].forEach(alg => {
                const el = document.getElementById(`chk-${alg}`);
                if (el) el.value = this.lastHashes[alg];
            });
            this.compare();
        },

        compare() {
            const badge = document.getElementById('chk-compare-badge');
            const val = (document.getElementById('chk-compare-input')?.value || '').trim().toLowerCase();
            if (!badge) return;
            if (!val) {
                badge.className = 'px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-500';
                badge.textContent = 'Cole um hash oficial para comparar automaticamente.';
                return;
            }
            const matchedAlg = Object.entries(this.lastHashes).find(([, h]) => h === val)?.[0];
            if (matchedAlg) {
                badge.className = 'px-3 py-1.5 rounded-xl bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-xs font-extrabold';
                badge.textContent = `MATCH VÁLIDO (${matchedAlg.toUpperCase()}) ✓ Integridade confirmada!`;
            } else {
                badge.className = 'px-3 py-1.5 rounded-xl bg-rose-500/15 text-rose-700 dark:text-rose-300 text-xs font-extrabold';
                badge.textContent = 'DIVERGENTE ✕ O hash informado não confere com nenhum algoritmo.';
            }
        },

        bindEvents() {
            if (this.bound) return;
            this.bound = true;
            document.getElementById('chk-file-input')?.addEventListener('change', async e => {
                const file = e.target.files?.[0];
                if (!file) return;
                const buf = await file.arrayBuffer();
                await this.computeBytes(new Uint8Array(buf), file.name);
            });
            const dz = document.getElementById('chk-dropzone');
            dz?.addEventListener('dragover', e => { e.preventDefault(); dz.classList.add('ring-2', 'ring-emerald-500'); });
            dz?.addEventListener('dragleave', () => dz.classList.remove('ring-2', 'ring-emerald-500'));
            dz?.addEventListener('drop', async e => {
                e.preventDefault();
                dz.classList.remove('ring-2', 'ring-emerald-500');
                const file = e.dataTransfer?.files?.[0];
                if (file) await this.computeBytes(new Uint8Array(await file.arrayBuffer()), file.name);
            });
            document.getElementById('chk-text-btn')?.addEventListener('click', () => {
                const txt = document.getElementById('chk-text-input')?.value || '';
                this.computeBytes(new TextEncoder().encode(txt), 'Entrada de Texto UTF-8');
            });
            document.getElementById('chk-compare-input')?.addEventListener('input', () => this.compare());
            document.getElementById('tool-body-checksum')?.addEventListener('click', e => {
                const copyBtn = e.target.closest('[data-chk-copy]');
                if (!copyBtn) return;
                const val = this.lastHashes[copyBtn.dataset.chkCopy];
                if (val) { navigator.clipboard?.writeText(val); toast(`Hash ${copyBtn.dataset.chkCopy.toUpperCase()} copiado!`, 'success'); }
            });
            this.computeBytes(new TextEncoder().encode('Societe Universal 2.0'), 'Exemplo inicial UTF-8');
        }
    };

    /* ----------------------------------------------------------------------
       4. Calculadora Brasil · Salario Liquido (INSS/IRRF) & SAC vs Price
       ---------------------------------------------------------------------- */
    const CltFinanceApp = {
        bound: false,
        fmtBrl(v) {
            return (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
        },

        calcInss(gross) {
            // Tabela INSS progressiva (faixas vigentes 2025/2026 aproximadas)
            const brackets = [
                { limit: 1518.00, rate: 0.075 },
                { limit: 2793.88, rate: 0.09 },
                { limit: 4190.83, rate: 0.12 },
                { limit: 8157.41, rate: 0.14 }
            ];
            let inss = 0;
            let prev = 0;
            for (const b of brackets) {
                if (gross <= prev) break;
                const slice = Math.min(gross, b.limit) - prev;
                if (slice > 0) inss += slice * b.rate;
                prev = b.limit;
            }
            return inss;
        },

        calcIrrf(base) {
            const brackets = [
                { max: 2259.20, rate: 0, ded: 0 },
                { max: 2826.65, rate: 0.075, ded: 169.44 },
                { max: 3751.05, rate: 0.15, ded: 381.44 },
                { max: 4664.68, rate: 0.225, ded: 662.77 },
                { max: Infinity, rate: 0.275, ded: 896.00 }
            ];
            const b = brackets.find(x => base <= x.max) || brackets[brackets.length - 1];
            return Math.max(0, base * b.rate - b.ded);
        },

        calculateSalary() {
            const gross = Math.max(0, parseFloat(document.getElementById('clt-gross')?.value) || 0);
            const deps = Math.max(0, parseInt(document.getElementById('clt-deps')?.value, 10) || 0);
            const other = Math.max(0, parseFloat(document.getElementById('clt-other')?.value) || 0);
            const useSimplified = Boolean(document.getElementById('clt-simplified')?.checked);

            const inss = this.calcInss(gross);
            const legalDed = inss + deps * 189.59;
            const simpDed = 564.80;
            const activeDed = useSimplified ? Math.max(legalDed, simpDed) : legalDed;
            const irrfBase = Math.max(0, gross - activeDed);
            const irrf = this.calcIrrf(irrfBase);

            const totalDiscounts = inss + irrf + other;
            const net = Math.max(0, gross - totalDiscounts);
            const fgts = gross * 0.08;
            const ferias13 = net + (net / 3);

            const out = document.getElementById('clt-salary-out');
            if (!out) return;
            out.innerHTML = `
                <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div class="p-3 rounded-xl bg-emerald-500/12 border border-emerald-500/25"><div class="text-[10px] font-bold text-slate-500">Salário Líquido</div><div class="text-lg font-extrabold text-emerald-600 dark:text-emerald-400">${esc(this.fmtBrl(net))}</div></div>
                    <div class="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20"><div class="text-[10px] font-bold text-slate-500">INSS</div><div class="text-sm font-extrabold text-rose-600 dark:text-rose-400">- ${esc(this.fmtBrl(inss))}</div><div class="text-[10px] text-slate-400">${gross ? ((inss / gross) * 100).toFixed(1) : '0.0'}% efetivo</div></div>
                    <div class="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20"><div class="text-[10px] font-bold text-slate-500">IRRF</div><div class="text-sm font-extrabold text-amber-600 dark:text-amber-400">- ${esc(this.fmtBrl(irrf))}</div><div class="text-[10px] text-slate-400">Base: ${esc(this.fmtBrl(irrfBase))}</div></div>
                    <div class="p-3 rounded-xl bg-sky-500/10 border border-sky-500/20"><div class="text-[10px] font-bold text-slate-500">FGTS (8% empresa)</div><div class="text-sm font-extrabold text-sky-600 dark:text-sky-400">${esc(this.fmtBrl(fgts))}</div><div class="text-[10px] text-slate-400">Férias +1/3 ≈ ${esc(this.fmtBrl(ferias13))}</div></div>
                </div>
            `;
        },

        calculateLoan() {
            const total = Math.max(0, parseFloat(document.getElementById('clt-loan-val')?.value) || 0);
            const down = Math.max(0, parseFloat(document.getElementById('clt-loan-down')?.value) || 0);
            const rateYear = Math.max(0, parseFloat(document.getElementById('clt-loan-rate')?.value) || 0);
            const months = Math.max(1, Math.min(480, parseInt(document.getElementById('clt-loan-months')?.value, 10) || 12));
            const principal = Math.max(0, total - down);
            const rm = Math.pow(1 + rateYear / 100, 1 / 12) - 1;

            // SAC
            const amortSac = principal / months;
            let balSac = principal, sacTotal = 0;
            const sacFirst = amortSac + balSac * rm;
            const sacLast = amortSac + amortSac * rm;
            const previewRows = [];
            for (let m = 1; m <= months; m++) {
                const j = balSac * rm;
                const p = amortSac + j;
                sacTotal += p;
                balSac -= amortSac;
                if (m <= 6) previewRows.push({ m, sacP: p, sacBal: Math.max(0, balSac) });
            }

            // Price
            const pmtPrice = rm === 0 ? principal / months : principal * (rm * Math.pow(1 + rm, months)) / (Math.pow(1 + rm, months) - 1);
            const priceTotal = pmtPrice * months;
            let balPrice = principal;
            for (let m = 1; m <= Math.min(6, months); m++) {
                const j = balPrice * rm;
                balPrice = Math.max(0, balPrice - (pmtPrice - j));
                previewRows[m - 1].priceP = pmtPrice;
                previewRows[m - 1].priceBal = balPrice;
            }

            const out = document.getElementById('clt-loan-out');
            if (!out) return;
            out.innerHTML = `
                <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div class="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 space-y-1 text-xs">
                        <div class="font-extrabold text-emerald-700 dark:text-emerald-300">Sistema SAC (Parcela Decrescente)</div>
                        <div>Financiado: <b>${esc(this.fmtBrl(principal))}</b> · Taxa: <b>${(rm * 100).toFixed(2)}% a.m.</b></div>
                        <div>1ª Parcela: <b>${esc(this.fmtBrl(sacFirst))}</b> · Última: <b>${esc(this.fmtBrl(sacLast))}</b></div>
                        <div>Total Pago: <b>${esc(this.fmtBrl(sacTotal))}</b> (Juros: ${esc(this.fmtBrl(sacTotal - principal))})</div>
                    </div>
                    <div class="p-3.5 rounded-2xl bg-indigo-500/10 border border-indigo-500/25 space-y-1 text-xs">
                        <div class="font-extrabold text-indigo-700 dark:text-indigo-300">Tabela Price (Parcela Fixa)</div>
                        <div>Parcela Fixa: <b>${esc(this.fmtBrl(pmtPrice))}</b> × ${months} meses</div>
                        <div>Total Pago: <b>${esc(this.fmtBrl(priceTotal))}</b> (Juros: ${esc(this.fmtBrl(priceTotal - principal))})</div>
                        <div>Economia no SAC: <b class="text-emerald-600">${esc(this.fmtBrl(priceTotal - sacTotal))}</b></div>
                    </div>
                </div>
                <div class="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700 mt-2">
                    <table class="w-full text-[11px] font-mono text-left">
                        <thead class="bg-slate-100 dark:bg-slate-800 text-slate-500">
                            <tr><th class="px-3 py-1.5">Mês</th><th class="px-3 py-1.5">SAC Parcela</th><th class="px-3 py-1.5">SAC Saldo</th><th class="px-3 py-1.5">Price Parcela</th><th class="px-3 py-1.5">Price Saldo</th></tr>
                        </thead>
                        <tbody>
                            ${previewRows.map(r => `<tr class="border-t border-slate-100 dark:border-slate-800"><td class="px-3 py-1">#${r.m}</td><td class="px-3 py-1">${esc(this.fmtBrl(r.sacP))}</td><td class="px-3 py-1">${esc(this.fmtBrl(r.sacBal))}</td><td class="px-3 py-1">${esc(this.fmtBrl(r.priceP))}</td><td class="px-3 py-1">${esc(this.fmtBrl(r.priceBal))}</td></tr>`).join('')}
                        </tbody>
                    </table>
                </div>
            `;
        },

        setTab(tab) {
            const sal = tab === 'salary';
            document.getElementById('clt-panel-salary')?.classList.toggle('hidden', !sal);
            document.getElementById('clt-panel-loan')?.classList.toggle('hidden', sal);
            const bs = document.getElementById('clt-tab-salary');
            const bl = document.getElementById('clt-tab-loan');
            if (bs) bs.className = sal ? 'px-3 py-1.5 rounded-xl text-xs font-bold accent-bg text-white' : 'px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800 text-slate-500';
            if (bl) bl.className = !sal ? 'px-3 py-1.5 rounded-xl text-xs font-bold accent-bg text-white' : 'px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800 text-slate-500';
        },

        bindEvents() {
            if (this.bound) return;
            this.bound = true;
            document.getElementById('clt-tab-salary')?.addEventListener('click', () => this.setTab('salary'));
            document.getElementById('clt-tab-loan')?.addEventListener('click', () => this.setTab('loan'));
            document.getElementById('clt-calc-btn')?.addEventListener('click', () => this.calculateSalary());
            document.getElementById('clt-loan-btn')?.addEventListener('click', () => this.calculateLoan());
            this.calculateSalary();
            this.calculateLoan();
        }
    };

    /* ----------------------------------------------------------------------
       5. Conversor Universal & Fusos Cloud
       ---------------------------------------------------------------------- */
    const UnitsClockApp = {
        timer: null,
        bound: false,
        ZONES: [
            { label: 'São Paulo (sa-east-1)', tz: 'America/Sao_Paulo', flag: 'BR' },
            { label: 'UTC (Zulu / Logs)', tz: 'UTC', flag: 'UTC' },
            { label: 'N. Virginia (us-east-1)', tz: 'America/New_York', flag: 'US-E' },
            { label: 'Oregon (us-west-2)', tz: 'America/Los_Angeles', flag: 'US-W' },
            { label: 'Frankfurt (eu-central-1)', tz: 'Europe/Berlin', flag: 'EU' },
            { label: 'Londres (eu-west-2)', tz: 'Europe/London', flag: 'UK' },
            { label: 'Tóquio (ap-northeast-1)', tz: 'Asia/Tokyo', flag: 'JP' }
        ],

        updateBand() {
            const val = parseFloat(document.getElementById('uni-band-val')?.value) || 0;
            const unit = document.getElementById('uni-band-unit')?.value || 'Mbps';
            const factorsToBps = { bps: 1, Kbps: 1e3, Mbps: 1e6, Gbps: 1e9, 'KB/s': 8e3, 'MB/s': 8e6, 'MiB/s': 8 * 1048576 };
            const bps = val * (factorsToBps[unit] || 1e6);
            const out = document.getElementById('uni-band-out');
            if (out) {
                out.innerHTML = Object.entries(factorsToBps).map(([u, f]) =>
                    `<div class="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/80"><div class="text-[10px] text-slate-400">${esc(u)}</div><div class="font-mono font-bold text-xs">${(bps / f).toLocaleString('en-US', { maximumFractionDigits: 4 })}</div></div>`
                ).join('');
            }
            const dlSize = parseFloat(document.getElementById('uni-dl-size')?.value) || 0;
            const dlOut = document.getElementById('uni-dl-out');
            if (dlOut) {
                const bits = dlSize * 8e9; // GB -> bits
                const sec = bps > 0 ? bits / bps : 0;
                const mins = Math.floor(sec / 60);
                const remSec = Math.round(sec % 60);
                dlOut.textContent = `${dlSize} GB a ${val} ${unit} ≈ ${mins > 0 ? `${mins}m ${remSec}s` : `${remSec}s`}`;
            }
        },

        updateBase(source) {
            const decEl = document.getElementById('uni-base-dec');
            const hexEl = document.getElementById('uni-base-hex');
            const binEl = document.getElementById('uni-base-bin');
            let n = 0;
            if (source === 'dec') n = parseInt(decEl?.value || '0', 10);
            else if (source === 'hex') n = parseInt(hexEl?.value || '0', 16);
            else if (source === 'bin') n = parseInt(binEl?.value || '0', 2);
            if (!Number.isFinite(n)) n = 0;
            if (source !== 'dec' && decEl) decEl.value = String(n);
            if (source !== 'hex' && hexEl) hexEl.value = n.toString(16).toUpperCase();
            if (source !== 'bin' && binEl) binEl.value = (n >>> 0).toString(2);
        },

        updateClocks() {
            const grid = document.getElementById('uni-clock-grid');
            if (!grid) return;
            const refVal = document.getElementById('uni-clock-ref')?.value;
            const now = refVal ? new Date(refVal) : new Date();
            if (Number.isNaN(now.getTime())) return;
            grid.innerHTML = this.ZONES.map(z => {
                const timeStr = new Intl.DateTimeFormat('pt-BR', { timeZone: z.tz, hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(now);
                const dateStr = new Intl.DateTimeFormat('pt-BR', { timeZone: z.tz, weekday: 'short', day: '2-digit', month: '2-digit' }).format(now);
                return `
                    <div class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700/60">
                        <div class="flex items-center justify-between text-[10px] font-bold text-slate-400"><span>${esc(z.label)}</span><span class="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-700">${esc(z.flag)}</span></div>
                        <div class="text-lg font-mono font-extrabold text-slate-800 dark:text-slate-100 mt-1">${esc(timeStr)}</div>
                        <div class="text-[10px] text-slate-500">${esc(dateStr)}</div>
                    </div>
                `;
            }).join('');
        },

        bindEvents() {
            if (this.bound) return;
            this.bound = true;
            ['uni-band-val', 'uni-band-unit', 'uni-dl-size'].forEach(id => {
                document.getElementById(id)?.addEventListener('input', () => this.updateBand());
                document.getElementById(id)?.addEventListener('change', () => this.updateBand());
            });
            document.getElementById('uni-base-dec')?.addEventListener('input', () => this.updateBase('dec'));
            document.getElementById('uni-base-hex')?.addEventListener('input', () => this.updateBase('hex'));
            document.getElementById('uni-base-bin')?.addEventListener('input', () => this.updateBase('bin'));
            document.getElementById('uni-temp-c')?.addEventListener('input', e => {
                const c = parseFloat(e.target.value) || 0;
                const fEl = document.getElementById('uni-temp-f');
                if (fEl) fEl.value = (c * 9 / 5 + 32).toFixed(2);
            });
            document.getElementById('uni-temp-f')?.addEventListener('input', e => {
                const f = parseFloat(e.target.value) || 0;
                const cEl = document.getElementById('uni-temp-c');
                if (cEl) cEl.value = ((f - 32) * 5 / 9).toFixed(2);
            });
            document.getElementById('uni-clock-ref')?.addEventListener('input', () => this.updateClocks());
            document.getElementById('uni-clock-now-btn')?.addEventListener('click', () => {
                const ref = document.getElementById('uni-clock-ref');
                if (ref) ref.value = '';
                this.updateClocks();
            });
            this.updateBand();
            this.updateBase('dec');
            this.updateClocks();
            this.timer = setInterval(() => {
                if (typeof ToolsAccordion !== 'undefined' && ToolsAccordion.activeAppKey === 'units') {
                    this.updateClocks();
                }
            }, 1000);
        }
    };

    /* ----------------------------------------------------------------------
       6. Terminal CLI Sandbox (DevOps & Rede)
       ---------------------------------------------------------------------- */
    const TerminalCliApp = {
        history: [],
        histIdx: -1,
        bound: false,

        append(html) {
            const out = document.getElementById('cli-output');
            if (!out) return;
            const row = document.createElement('div');
            row.className = 'whitespace-pre-wrap break-all leading-relaxed';
            row.innerHTML = html;
            out.appendChild(row);
            out.scrollTop = out.scrollHeight;
        },

        async run(raw) {
            const cmdLine = String(raw || '').trim();
            if (!cmdLine) return;
            this.history.unshift(cmdLine);
            this.histIdx = -1;
            this.append(`<span class="text-emerald-400 font-bold">antigravity@societe:~$</span> <span class="text-slate-100">${esc(cmdLine)}</span>`);

            const parts = cmdLine.match(/"[^"]+"|'[^']+'|\S+/g) || [];
            const cmd = (parts[0] || '').toLowerCase();
            const args = parts.slice(1).map(a => a.replace(/^['"]|['"]$/g, ''));
            const rest = cmdLine.slice(cmd.length).trim();

            if (cmd === 'clear') {
                const out = document.getElementById('cli-output');
                if (out) out.innerHTML = '';
                return;
            }
            if (cmd === 'help') {
                this.append(`<span class="text-cyan-300">Comandos disponíveis:</span>
  dig &lt;domínio&gt; [tipo]  · Consulta DNS real via Google DoH
  cidr &lt;ip/mask&gt;        · Calcula rede, máscara, broadcast e hosts
  chmod &lt;755|rwxr-xr-x&gt; · Converte permissões Linux octal ↔ simbólico
  epoch [ts|now]        · Converte Unix Timestamp ↔ ISO/BRT
  b64enc / b64dec &lt;txt&gt; · Codifica/decodifica Base64 UTF-8
  sha256 &lt;txt&gt;          · Calcula SHA-256 via Web Crypto
  jq &lt;json&gt;             · Formata e valida JSON
  uuid / whoami / date / uname / history / clear`);
                return;
            }
            if (cmd === 'whoami') { this.append('antigravity (Société Cloud Sandbox · WebAssembly/JS)'); return; }
            if (cmd === 'uname') { this.append('Linux societe-sandbox 6.8.0-cloud #1 SMP Browser x86_64 GNU/Linux'); return; }
            if (cmd === 'date') { this.append(new Date().toString()); return; }
            if (cmd === 'uuid') { this.append(crypto.randomUUID ? crypto.randomUUID() : String(Date.now())); return; }
            if (cmd === 'history') { this.append(this.history.slice(0, 15).map((h, i) => `${i + 1}  ${esc(h)}`).join('\n')); return; }
            if (cmd === 'epoch') {
                const v = args[0];
                const d = !v || v === 'now' ? new Date() : new Date(Number(v) < 1e12 ? Number(v) * 1000 : Number(v));
                this.append(`Unix (s): ${Math.floor(d.getTime() / 1000)}\nISO UTC : ${d.toISOString()}\nBRT     : ${d.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}`);
                return;
            }
            if (cmd === 'b64enc') {
                this.append(esc(btoa(unescape(encodeURIComponent(rest)))));
                return;
            }
            if (cmd === 'b64dec') {
                try { this.append(esc(decodeURIComponent(escape(atob(rest))))); }
                catch { this.append('<span class="text-rose-400">Erro: Base64 inválido.</span>'); }
                return;
            }
            if (cmd === 'sha256') {
                const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rest));
                this.append(Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join(''));
                return;
            }
            if (cmd === 'jq') {
                try { this.append(esc(JSON.stringify(JSON.parse(rest), null, 2))); }
                catch (err) { this.append(`<span class="text-rose-400">JSON inválido: ${esc(err.message)}</span>`); }
                return;
            }
            if (cmd === 'chmod') {
                const arg = args[0] || '755';
                if (/^[0-7]{3}$/.test(arg)) {
                    const map = ['---', '--x', '-w-', '-wx', 'r--', 'r-x', 'rw-', 'rwx'];
                    this.append(`${arg} = ${arg.split('').map(d => map[Number(d)]).join('')}`);
                } else {
                    this.append('<span class="text-amber-300">Use 3 dígitos octais, ex: chmod 755 ou chmod 640</span>');
                }
                return;
            }
            if (cmd === 'cidr') {
                const m = (args[0] || '192.168.1.0/24').match(/^(\d+\.\d+\.\d+\.\d+)\/(\d{1,2})$/);
                if (!m) { this.append('<span class="text-rose-400">Formato: cidr 10.0.0.0/24</span>'); return; }
                const prefix = Math.min(32, Math.max(0, Number(m[2])));
                const ipNum = m[1].split('.').reduce((acc, o) => ((acc << 8) | (Number(o) & 255)) >>> 0, 0);
                const mask = prefix === 0 ? 0 : (0xFFFFFFFF << (32 - prefix)) >>> 0;
                const net = (ipNum & mask) >>> 0;
                const bcast = (net | (~mask >>> 0)) >>> 0;
                const toIp = n => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
                const hosts = prefix >= 31 ? Math.pow(2, 32 - prefix) : Math.pow(2, 32 - prefix) - 2;
                this.append(`Rede      : ${toIp(net)}/${prefix}\nMáscara   : ${toIp(mask)}\nBroadcast : ${toIp(bcast)}\nHosts út. : ${hosts.toLocaleString('pt-BR')}`);
                return;
            }
            if (cmd === 'dig') {
                const dom = args[0] || 'google.com';
                const rtype = (args[1] || 'A').toUpperCase();
                this.append(`<span class="text-slate-400">; Consultando ${esc(dom)} (${esc(rtype)})...</span>`);
                try {
                    const res = await fetch(`https://dns.google/resolve?name=${encodeURIComponent(dom)}&type=${encodeURIComponent(rtype)}`, { signal: AbortSignal.timeout(6000) });
                    const data = await res.json();
                    const ans = data.Answer || [];
                    if (!ans.length) this.append('<span class="text-amber-300">; Sem registros retornados.</span>');
                    else this.append(ans.map(a => `${esc(a.name)}  ${a.TTL}s  ${esc(a.data)}`).join('\n'));
                } catch (err) {
                    this.append(`<span class="text-rose-400">Erro DNS: ${esc(err.message)}</span>`);
                }
                return;
            }
            this.append(`<span class="text-rose-400">bash: ${esc(cmd)}: comando não encontrado (digite "help")</span>`);
        },

        bindEvents() {
            if (this.bound) return;
            this.bound = true;
            this.append(`<span class="text-cyan-400 font-bold">Société DevOps Terminal v2.0</span> · Digite <span class="text-amber-300">help</span> ou clique em um atalho acima.`);
            const form = document.getElementById('cli-form');
            const inp = document.getElementById('cli-input');
            form?.addEventListener('submit', e => {
                e.preventDefault();
                if (!inp) return;
                const val = inp.value;
                inp.value = '';
                this.run(val);
            });
            inp?.addEventListener('keydown', e => {
                if (e.key === 'ArrowUp' && this.history.length) {
                    e.preventDefault();
                    this.histIdx = Math.min(this.history.length - 1, this.histIdx + 1);
                    inp.value = this.history[this.histIdx];
                } else if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    this.histIdx = Math.max(-1, this.histIdx - 1);
                    inp.value = this.histIdx >= 0 ? this.history[this.histIdx] : '';
                }
            });
            document.getElementById('tool-body-cli')?.addEventListener('click', e => {
                const btn = e.target.closest('[data-cli-cmd]');
                if (btn) this.run(btn.dataset.cliCmd);
            });
        }
    };

    /* ----------------------------------------------------------------------
       7. Fliperama Retro (Campo Minado 9x9 + Snake + 2048)
       ---------------------------------------------------------------------- */
    const ArcadeApp = {
        activeGame: 'mines',
        bound: false,
        // Minesweeper
        minesSize: 9,
        minesTotal: 10,
        minesBoard: [],
        minesOver: false,
        minesStarted: false,
        minesTimerVal: 0,
        minesInterval: null,
        flagMode: false,
        // Snake
        snake: [{ x: 8, y: 8 }],
        snakeDir: { x: 1, y: 0 },
        snakeFood: { x: 12, y: 8 },
        snakeScore: 0,
        snakeBest: Number(localStorage.getItem('societe_snake_best') || 0),
        snakeLoop: null,
        // 2048
        g2048: [],
        score2048: 0,
        best2048: Number(localStorage.getItem('societe_2048_best') || 0),

        /* --- Campo Minado --- */
        initMines() {
            clearInterval(this.minesInterval);
            this.minesOver = false;
            this.minesStarted = false;
            this.minesTimerVal = 0;
            this.minesBoard = Array.from({ length: 81 }, () => ({ mine: false, rev: false, flag: false, adj: 0 }));
            this.renderMines();
            const st = document.getElementById('arc-mines-status');
            if (st) st.textContent = 'Clique em uma célula para iniciar.';
        },

        placeMines(safeIdx) {
            let placed = 0;
            while (placed < this.minesTotal) {
                const idx = Math.floor(Math.random() * 81);
                if (idx === safeIdx || this.minesBoard[idx].mine) continue;
                this.minesBoard[idx].mine = true;
                placed++;
            }
            for (let i = 0; i < 81; i++) {
                if (this.minesBoard[i].mine) continue;
                const r = Math.floor(i / 9), c = i % 9;
                let count = 0;
                for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
                    const nr = r + dr, nc = c + dc;
                    if (nr >= 0 && nr < 9 && nc >= 0 && nc < 9 && this.minesBoard[nr * 9 + nc].mine) count++;
                }
                this.minesBoard[i].adj = count;
            }
        },

        revealMineCell(idx) {
            if (this.minesOver) return;
            const cell = this.minesBoard[idx];
            if (!cell || cell.rev) return;
            if (this.flagMode) { cell.flag = !cell.flag; this.renderMines(); return; }
            if (cell.flag) return;
            if (!this.minesStarted) {
                this.minesStarted = true;
                this.placeMines(idx);
                this.minesInterval = setInterval(() => {
                    this.minesTimerVal++;
                    const t = document.getElementById('arc-mines-timer');
                    if (t) t.textContent = `${this.minesTimerVal}s`;
                }, 1000);
            }
            if (cell.mine) {
                cell.rev = true;
                this.minesOver = true;
                clearInterval(this.minesInterval);
                this.minesBoard.forEach(c => { if (c.mine) c.rev = true; });
                const st = document.getElementById('arc-mines-status');
                if (st) st.textContent = '💥 Boom! Você acertou uma mina.';
                this.renderMines();
                return;
            }
            const flood = [idx];
            while (flood.length) {
                const cur = flood.pop();
                const item = this.minesBoard[cur];
                if (!item || item.rev || item.flag || item.mine) continue;
                item.rev = true;
                if (item.adj === 0) {
                    const r = Math.floor(cur / 9), c = cur % 9;
                    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
                        const nr = r + dr, nc = c + dc;
                        if (nr >= 0 && nr < 9 && nc >= 0 && nc < 9) flood.push(nr * 9 + nc);
                    }
                }
            }
            const safeLeft = this.minesBoard.filter(c => !c.mine && !c.rev).length;
            if (safeLeft === 0) {
                this.minesOver = true;
                clearInterval(this.minesInterval);
                const st = document.getElementById('arc-mines-status');
                if (st) st.textContent = `🏆 Vitória em ${this.minesTimerVal}s!`;
            }
            this.renderMines();
        },

        renderMines() {
            const grid = document.getElementById('arc-mines-grid');
            const leftEl = document.getElementById('arc-mines-left');
            const timerEl = document.getElementById('arc-mines-timer');
            if (leftEl) leftEl.textContent = String(this.minesTotal - this.minesBoard.filter(c => c.flag).length);
            if (timerEl) timerEl.textContent = `${this.minesTimerVal}s`;
            if (!grid) return;
            grid.innerHTML = this.minesBoard.map((c, idx) => {
                if (!c.rev) {
                    return `<button type="button" data-mine-idx="${idx}" class="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-slate-300 dark:bg-slate-700 hover:brightness-95 font-bold text-xs flex items-center justify-center shadow-xs">${c.flag ? '🚩' : ''}</button>`;
                }
                if (c.mine) {
                    return `<div class="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-rose-500 text-white text-xs flex items-center justify-center">💣</div>`;
                }
                const colors = ['', 'text-blue-600', 'text-emerald-600', 'text-rose-600', 'text-indigo-700', 'text-amber-700'];
                return `<div class="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-slate-100 dark:bg-slate-800/80 font-mono font-extrabold text-xs flex items-center justify-center ${colors[c.adj] || ''}">${c.adj || ''}</div>`;
            }).join('');
        },

        /* --- Snake --- */
        startSnake() {
            clearInterval(this.snakeLoop);
            this.snake = [{ x: 8, y: 8 }, { x: 7, y: 8 }];
            this.snakeDir = { x: 1, y: 0 };
            this.snakeScore = 0;
            this.snakeFood = { x: 12, y: 8 };
            this.drawSnake();
            this.snakeLoop = setInterval(() => this.stepSnake(), 130);
        },

        stepSnake() {
            const head = { x: this.snake[0].x + this.snakeDir.x, y: this.snake[0].y + this.snakeDir.y };
            if (head.x < 0 || head.y < 0 || head.x >= 16 || head.y >= 16 || this.snake.some(s => s.x === head.x && s.y === head.y)) {
                clearInterval(this.snakeLoop);
                toast(`Fim de jogo! Pontos: ${this.snakeScore}`, 'info');
                return;
            }
            this.snake.unshift(head);
            if (head.x === this.snakeFood.x && head.y === this.snakeFood.y) {
                this.snakeScore += 10;
                if (this.snakeScore > this.snakeBest) {
                    this.snakeBest = this.snakeScore;
                    localStorage.setItem('societe_snake_best', String(this.snakeBest));
                }
                this.snakeFood = { x: Math.floor(Math.random() * 16), y: Math.floor(Math.random() * 16) };
            } else {
                this.snake.pop();
            }
            this.drawSnake();
        },

        drawSnake() {
            const c = document.getElementById('arc-snake-canvas');
            const sc = document.getElementById('arc-snake-score');
            const bs = document.getElementById('arc-snake-best');
            if (sc) sc.textContent = String(this.snakeScore);
            if (bs) bs.textContent = String(this.snakeBest);
            if (!c) return;
            const ctx = c.getContext('2d');
            ctx.fillStyle = '#0f172a';
            ctx.fillRect(0, 0, 320, 320);
            ctx.fillStyle = '#f43f5e';
            ctx.fillRect(this.snakeFood.x * 20 + 2, this.snakeFood.y * 20 + 2, 16, 16);
            this.snake.forEach((s, i) => {
                ctx.fillStyle = i === 0 ? '#10b981' : '#34d399';
                ctx.fillRect(s.x * 20 + 1, s.y * 20 + 1, 18, 18);
            });
        },

        /* --- 2048 --- */
        init2048() {
            this.g2048 = Array(16).fill(0);
            this.score2048 = 0;
            this.spawn2048();
            this.spawn2048();
            this.render2048();
        },

        spawn2048() {
            const empty = this.g2048.map((v, i) => v === 0 ? i : -1).filter(i => i >= 0);
            if (!empty.length) return;
            const idx = empty[Math.floor(Math.random() * empty.length)];
            this.g2048[idx] = Math.random() < 0.9 ? 2 : 4;
        },

        move2048(dir) {
            const slideLine = (line) => {
                const nz = line.filter(v => v > 0);
                for (let i = 0; i < nz.length - 1; i++) {
                    if (nz[i] === nz[i + 1]) {
                        nz[i] *= 2;
                        this.score2048 += nz[i];
                        nz.splice(i + 1, 1);
                    }
                }
                while (nz.length < 4) nz.push(0);
                return nz;
            };
            const before = this.g2048.join(',');
            for (let i = 0; i < 4; i++) {
                let line = [];
                for (let j = 0; j < 4; j++) {
                    const idx = (dir === 'left' || dir === 'right') ? i * 4 + j : j * 4 + i;
                    line.push(this.g2048[idx]);
                }
                if (dir === 'right' || dir === 'down') line.reverse();
                line = slideLine(line);
                if (dir === 'right' || dir === 'down') line.reverse();
                for (let j = 0; j < 4; j++) {
                    const idx = (dir === 'left' || dir === 'right') ? i * 4 + j : j * 4 + i;
                    this.g2048[idx] = line[j];
                }
            }
            if (this.g2048.join(',') !== before) {
                if (this.score2048 > this.best2048) {
                    this.best2048 = this.score2048;
                    localStorage.setItem('societe_2048_best', String(this.best2048));
                }
                this.spawn2048();
                this.render2048();
            }
        },

        render2048() {
            const grid = document.getElementById('arc-2048-grid');
            const sc = document.getElementById('arc-2048-score');
            const bs = document.getElementById('arc-2048-best');
            if (sc) sc.textContent = String(this.score2048);
            if (bs) bs.textContent = String(this.best2048);
            if (!grid) return;
            const palette = {
                0: 'bg-slate-200 dark:bg-slate-800 text-transparent',
                2: 'bg-amber-100 text-slate-800',
                4: 'bg-amber-200 text-slate-900',
                8: 'bg-orange-400 text-white',
                16: 'bg-orange-500 text-white',
                32: 'bg-rose-500 text-white',
                64: 'bg-rose-600 text-white',
                128: 'bg-emerald-500 text-white',
                256: 'bg-teal-500 text-white',
                512: 'bg-sky-500 text-white',
                1024: 'bg-indigo-600 text-white',
                2048: 'bg-yellow-500 text-slate-950'
            };
            grid.innerHTML = this.g2048.map(v =>
                `<div class="h-16 rounded-xl font-mono font-extrabold text-lg flex items-center justify-center shadow-xs ${palette[v] || 'bg-violet-600 text-white'}">${v || ''}</div>`
            ).join('');
        },

        setGame(game) {
            this.activeGame = game;
            ['mines', 'snake', '2048'].forEach(g => {
                document.getElementById(`arc-panel-${g}`)?.classList.toggle('hidden', g !== game);
                const tab = document.getElementById(`arc-tab-${g}`);
                if (tab) tab.className = g === game
                    ? 'px-3 py-1.5 rounded-xl text-xs font-bold accent-bg text-white'
                    : 'px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800 text-slate-500';
            });
        },

        bindEvents() {
            if (this.bound) return;
            this.bound = true;
            document.getElementById('arc-tab-mines')?.addEventListener('click', () => this.setGame('mines'));
            document.getElementById('arc-tab-snake')?.addEventListener('click', () => this.setGame('snake'));
            document.getElementById('arc-tab-2048')?.addEventListener('click', () => this.setGame('2048'));

            document.getElementById('arc-mines-grid')?.addEventListener('click', e => {
                const btn = e.target.closest('[data-mine-idx]');
                if (btn) this.revealMineCell(Number(btn.dataset.mineIdx));
            });
            document.getElementById('arc-mines-grid')?.addEventListener('contextmenu', e => {
                const btn = e.target.closest('[data-mine-idx]');
                if (!btn) return;
                e.preventDefault();
                const cell = this.minesBoard[Number(btn.dataset.mineIdx)];
                if (cell && !cell.rev) { cell.flag = !cell.flag; this.renderMines(); }
            });
            document.getElementById('arc-mines-flag')?.addEventListener('click', e => {
                this.flagMode = !this.flagMode;
                e.currentTarget.classList.toggle('bg-amber-500', this.flagMode);
                e.currentTarget.classList.toggle('text-white', this.flagMode);
            });
            document.getElementById('arc-mines-reset')?.addEventListener('click', () => this.initMines());

            document.getElementById('arc-snake-start')?.addEventListener('click', () => this.startSnake());
            document.getElementById('arc-2048-reset')?.addEventListener('click', () => this.init2048());

            document.getElementById('tool-body-arcade')?.addEventListener('click', e => {
                const sDir = e.target.closest('[data-snake-dir]');
                if (sDir) {
                    const m = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[sDir.dataset.snakeDir];
                    if (m && (this.snakeDir.x + m[0] !== 0 || this.snakeDir.y + m[1] !== 0)) this.snakeDir = { x: m[0], y: m[1] };
                }
                const gDir = e.target.closest('[data-2048-dir]');
                if (gDir) this.move2048(gDir.dataset['2048Dir']);
            });

            document.addEventListener('keydown', e => {
                if (typeof ToolsAccordion === 'undefined' || ToolsAccordion.activeAppKey !== 'arcade') return;
                const map = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
                const d = map[e.key];
                if (!d) return;
                if (this.activeGame === 'snake') {
                    e.preventDefault();
                    const vec = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[d];
                    if (this.snakeDir.x + vec[0] !== 0 || this.snakeDir.y + vec[1] !== 0) this.snakeDir = { x: vec[0], y: vec[1] };
                } else if (this.activeGame === '2048') {
                    e.preventDefault();
                    this.move2048(d);
                }
            });

            this.initMines();
            this.drawSnake();
            this.init2048();
        }
    };

    window.HpCalcApp = HpCalcApp;
    window.MessengerApp = MessengerApp;
    window.ChecksumApp = ChecksumApp;
    window.CltFinanceApp = CltFinanceApp;
    window.UnitsClockApp = UnitsClockApp;
    window.TerminalCliApp = TerminalCliApp;
    window.ArcadeApp = ArcadeApp;

    document.addEventListener('DOMContentLoaded', () => {
        HpCalcApp.bindEvents();
        MessengerApp.bindEvents();
        ChecksumApp.bindEvents();
        CltFinanceApp.bindEvents();
        UnitsClockApp.bindEvents();
        TerminalCliApp.bindEvents();
        ArcadeApp.bindEvents();
    });
})();
