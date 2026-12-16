/* =========================================================================
 * SOCIÉTÉ MESSENGER UNIFICADO (Chat Global + MSN/ICQ P2P + E2EE + IA)
 * Unifica #chat-view e #tool-body-messenger em uma única engine compartilhada:
 *  - Salas Públicas (#geral, #cybersec, #noticias, #futebol, #financas, #tech-cafe + Salas Customizadas)
 *  - DMs Privadas 1-a-1 com Criptografia E2EE (WebCrypto AES-256-GCM) via Gun.js
 *  - Bots Integrados (ICQ Bot #1999 & Société IA Local WebLLM)
 *  - Persistência Local + SyncHub (SocieteSync) + CloudSync (/api/sync) + Multi-aba (BroadcastChannel)
 *  - Mensageria Rica: Não-lidas, Digitando..., Reply/Citação, Reações, Editar/Apagar,
 *    Imagens/Áudio/Anexos (/api/upload), Filtro Família, Bloqueio, /resumir & /ia
 *  - Layout responsivo 2-colunas (Desktop) e Master-Detail (Smartphone / Barra Lateral)
 * ========================================================================= */
(function () {
    'use strict';

    const DM_STORAGE_KEY = 'societe_messenger_dms_v1';
    const PREFS_STORAGE_KEY = 'societe_messenger_prefs_v1';
    const LAST_READ_KEY = 'societe_messenger_last_read_v1';
    const CHAT_HISTORY_KEY = 'societe_chat_history';
    const UID_KEY = 'societe_msg_uid';
    const GUN_ROOT = 'societe_universal_v2_shared_v1';
    const LOBBY_ROOM_ID = 'societe_messenger_lobby_v2';

    const DEFAULT_PUBLIC_ROOMS = [
        { id: 'geral', kind: 'room', name: '#geral · Lounge', desc: 'Chat principal da comunidade & MSN Lounge', icon: 'fa-hashtag', color: 'from-emerald-500 to-teal-600' },
        { id: 'cybersec', kind: 'room', name: '#cybersec', desc: 'Segurança, OSINT, CVE & Defesa', icon: 'fa-shield-halved', color: 'from-rose-500 to-orange-500' },
        { id: 'noticias', kind: 'room', name: '#noticias', desc: 'Debate de notícias em tempo real', icon: 'fa-newspaper', color: 'from-sky-500 to-indigo-600' },
        { id: 'futebol', kind: 'room', name: '#futebol', desc: 'Jogos, placares & resenha', icon: 'fa-futbol', color: 'from-amber-500 to-emerald-600' },
        { id: 'financas', kind: 'room', name: '#financas', desc: 'Mercado, bolsa, câmbio & cripto', icon: 'fa-chart-line', color: 'from-teal-500 to-cyan-600' },
        { id: 'tech-cafe', kind: 'room', name: '#tech-cafe', desc: 'Cloud, Linux, DevOps & Café', icon: 'fa-mug-hot', color: 'from-amber-600 to-orange-600' }
    ];

    const BOT_THREADS = [
        { id: 'bot-ai', kind: 'bot', name: 'Société IA · Copiloto', desc: 'Chat privado com a IA Local (WebLLM)', status: 'online', icon: 'fa-brain', color: 'from-violet-600 to-fuchsia-600' },
        { id: 'bot-icq', kind: 'bot', name: 'ICQ Bot #1999', desc: 'Teste som "uh-oh" e Nudge clássico aqui!', status: 'online', icon: 'fa-bolt', color: 'from-amber-500 to-yellow-500' }
    ];

    const EMOTICONS = [
        { code: ':)', glyph: '😊' },
        { code: ':D', glyph: '😄' },
        { code: ';)', glyph: '😉' },
        { code: ':P', glyph: '😛' },
        { code: '(H)', glyph: '😎' },
        { code: '(L)', glyph: '❤️' },
        { code: '(*)', glyph: '⭐' },
        { code: '(rock)', glyph: '🤘' }
    ];

    const MODERN_EMOJIS = ['😀', '🛡️', '🚨', '🔥', '❤️', '👍', '😂', '🚀', '📈', '⚡'];
    const REACTION_CHOICES = ['👍', '❤️', '🔥', '😂', '⚡'];

    function esc(val) {
        if (typeof window.escapeHtml === 'function') return window.escapeHtml(String(val ?? ''));
        return String(val ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function toast(msg, type = 'info') {
        if (typeof window.showToast === 'function') window.showToast(msg, type);
    }

    function fmtRelTime(ts) {
        if (typeof window.formatRelativeTime === 'function') {
            return window.formatRelativeTime(ts);
        }
        return new Date(ts || Date.now()).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    }

    function bytesToB64(bytes) {
        let bin = '';
        const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
        for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
        return btoa(bin);
    }

    function b64ToBytes(b64) {
        const bin = atob(b64);
        const out = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
        return out;
    }

    function fileToBase64(file) {
        return new Promise((resolve, reject) => {
            const r = new FileReader();
            r.onload = () => {
                const res = String(r.result || '');
                const idx = res.indexOf(',');
                resolve(idx >= 0 ? res.slice(idx + 1) : res);
            };
            r.onerror = () => reject(new Error('Falha ao ler arquivo'));
            r.readAsDataURL(file);
        });
    }

    async function compressImageFile(file, maxDim = 960, quality = 0.78) {
        return new Promise((resolve, reject) => {
            const url = URL.createObjectURL(file);
            const img = new Image();
            img.onload = () => {
                try {
                    let { width, height } = img;
                    if (width > maxDim || height > maxDim) {
                        const scale = Math.min(maxDim / width, maxDim / height);
                        width = Math.max(1, Math.round(width * scale));
                        height = Math.max(1, Math.round(height * scale));
                    }
                    const canvas = document.createElement('canvas');
                    canvas.width = width;
                    canvas.height = height;
                    const ctx = canvas.getContext('2d');
                    ctx.drawImage(img, 0, 0, width, height);
                    let dataUrl = canvas.toDataURL('image/webp', quality);
                    if (!dataUrl.startsWith('data:image/webp')) {
                        dataUrl = canvas.toDataURL('image/jpeg', quality);
                    }
                    const mime = dataUrl.startsWith('data:image/webp') ? 'image/webp' : 'image/jpeg';
                    const b64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
                    URL.revokeObjectURL(url);
                    resolve({ dataUrl, b64, mimeType: mime, width, height });
                } catch (e) {
                    URL.revokeObjectURL(url);
                    reject(e);
                }
            };
            img.onerror = () => {
                URL.revokeObjectURL(url);
                reject(new Error('Imagem inválida'));
            };
            img.src = url;
        });
    }

    const _dmKeyCache = new Map();
    async function deriveDmCryptoKey(dmRoomId, secretSalt = '') {
        const cacheKey = `${dmRoomId}::${secretSalt}`;
        if (_dmKeyCache.has(cacheKey)) return _dmKeyCache.get(cacheKey);
        if (!window.crypto?.subtle) return null;
        const enc = new TextEncoder();
        const seed = `${dmRoomId}::societe_dm_e2ee_v2::${secretSalt}`;
        const hash = await crypto.subtle.digest('SHA-256', enc.encode(seed));
        const key = await crypto.subtle.importKey('raw', hash, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
        _dmKeyCache.set(cacheKey, key);
        return key;
    }

    async function encryptDmPayload(obj, dmRoomId, secretSalt = '') {
        const key = await deriveDmCryptoKey(dmRoomId, secretSalt);
        if (!key) return JSON.stringify(obj);
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const enc = new TextEncoder().encode(JSON.stringify(obj));
        const buf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc);
        return JSON.stringify({
            enc: 'AES-GCM-1',
            iv: bytesToB64(iv),
            ct: bytesToB64(new Uint8Array(buf))
        });
    }

    async function decryptDmPayload(rawCipher, dmRoomId, secretSalt = '') {
        if (!rawCipher || typeof rawCipher !== 'string') return null;
        let parsed;
        try { parsed = JSON.parse(rawCipher); } catch { return null; }
        if (!parsed || typeof parsed !== 'object') return null;
        if (parsed.enc !== 'AES-GCM-1' || !parsed.iv || !parsed.ct) {
            return parsed; // fallback se não cifrado
        }
        const key = await deriveDmCryptoKey(dmRoomId, secretSalt);
        if (!key) return null;
        try {
            const pt = await crypto.subtle.decrypt(
                { name: 'AES-GCM', iv: b64ToBytes(parsed.iv) },
                key,
                b64ToBytes(parsed.ct)
            );
            return JSON.parse(new TextDecoder().decode(pt));
        } catch {
            return null;
        }
    }

    async function sha256HexShort(str, len = 28) {
        const txt = String(str || '');
        if (window.crypto?.subtle) {
            const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(txt));
            const hex = [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
            return hex.slice(0, len);
        }
        let h = 2166136261;
        for (let i = 0; i < txt.length; i++) {
            h ^= txt.charCodeAt(i);
            h = Math.imul(h, 16777619);
        }
        return (h >>> 0).toString(16).padStart(len, '0').slice(0, len);
    }

    const SocieteMessenger = {
        activeThreadKey: 'room:geral',
        filterMode: 'all', // 'all' | 'rooms' | 'dms' | 'bots'
        listSearch: '',
        msgSearch: '',
        showMsgSearch: false,
        replyTo: null, // { id, author, text }
        editingMsgId: null,
        dmThreads: {}, // 'dm:<peerId>' -> [msgs]
        privateAiCards: {}, // threadKey -> [local ephemeral AI summary/answer cards]
        peers: new Map(), // peerId -> { id, name, status, subnick, avatar, updatedAt }
        typingMap: {}, // threadKey -> { [userId]: { name, ts } }
        seenDmIds: new Set(),
        seenCloudSignals: new Set(),
        dmCloudRevMap: {},
        subscribedPublicRooms: new Set(),
        subscribedDmRooms: new Set(),
        subscribedTyping: new Set(),
        prefs: {
            myStatus: 'online',
            mySubnick: 'Online no Société Universal ✨',
            muted: false,
            customRooms: [], // [{ id, name, desc }]
            blockedIds: [],
            knownPeers: {}, // peerId -> { id, name, subnick }
            lastReadMap: {}, // threadKey -> ts
            dmSecrets: {} // 'dm:<peerId>' -> optional passphrase
        },
        mountState: {
            main: { mobileView: 'list', emoOpen: false },
            widget: { mobileView: 'list', emoOpen: false }
        },
        bc: null,
        audioCtx: null,
        mediaRecorder: null,
        recStream: null,
        recChunks: [],
        recTimer: null,
        recStartedAt: 0,
        lastNudgeSentAt: 0,
        lastTypingSentAt: 0,
        presenceTimer: null,
        cloudPollTimer: null,
        cloudPollBusy: false,
        cloudPollTick: 0,
        typingPruneTimer: null,
        initialized: false,

        me() {
            const u = (typeof window.GoogleAuth !== 'undefined' && window.GoogleAuth.user)
                || (typeof window.GoogleAuth !== 'undefined' && window.GoogleAuth.currentUser)
                || null;
            let uid = u?.sub || u?.email;
            if (!uid) {
                uid = localStorage.getItem(UID_KEY);
                if (!uid) {
                    uid = 'guest_' + Math.random().toString(36).slice(2, 8);
                    try { localStorage.setItem(UID_KEY, uid); } catch (_) {}
                }
            } else {
                uid = String(uid);
            }
            return {
                id: uid,
                logged: Boolean(u && (u.sub || u.email)),
                name: u?.name || window.AppState?.username || 'Visitante Société',
                avatar: u?.picture || ''
            };
        },

        isBlocked(userId) {
            return Array.isArray(this.prefs.blockedIds) && this.prefs.blockedIds.includes(userId);
        },

        loadStorage() {
            try {
                const rawPrefs = localStorage.getItem(PREFS_STORAGE_KEY);
                if (rawPrefs) {
                    const p = JSON.parse(rawPrefs);
                    if (p && typeof p === 'object') {
                        this.prefs = {
                            ...this.prefs,
                            ...p,
                            customRooms: Array.isArray(p.customRooms) ? p.customRooms : [],
                            blockedIds: Array.isArray(p.blockedIds) ? p.blockedIds : [],
                            knownPeers: (p.knownPeers && typeof p.knownPeers === 'object') ? p.knownPeers : {},
                            dmSecrets: (p.dmSecrets && typeof p.dmSecrets === 'object') ? p.dmSecrets : {}
                        };
                    }
                }
            } catch (_) {}

            try {
                const rawReads = localStorage.getItem(LAST_READ_KEY);
                if (rawReads) {
                    const r = JSON.parse(rawReads);
                    if (r && typeof r === 'object') this.lastReadMap = r;
                }
            } catch (_) {}
            if (!this.lastReadMap || typeof this.lastReadMap !== 'object') {
                this.lastReadMap = (this.prefs.lastReadMap && typeof this.prefs.lastReadMap === 'object') ? { ...this.prefs.lastReadMap } : {};
            }

            try {
                const rawDms = localStorage.getItem(DM_STORAGE_KEY);
                if (rawDms) {
                    const d = JSON.parse(rawDms);
                    if (d && typeof d === 'object') {
                        this.dmThreads = d;
                        Object.values(d).forEach(arr => {
                            if (Array.isArray(arr)) arr.forEach(m => { if (m?.id) this.seenDmIds.add(m.id); });
                        });
                    }
                }
            } catch (_) {}

            // Restaura contatos conhecidos para a lista de peers offline/recentes
            Object.values(this.prefs.knownPeers || {}).forEach(kp => {
                if (kp?.id && !this.peers.has(kp.id)) {
                    this.peers.set(kp.id, {
                        id: kp.id,
                        name: kp.name || 'Contato',
                        status: 'offline',
                        subnick: kp.subnick || 'Contato salvo',
                        updatedAt: 0
                    });
                }
            });
        },

        savePrefs() {
            const { lastReadMap, ...rest } = this.prefs || {};
            try { localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(rest)); } catch (_) {}
        },

        saveLastRead() {
            try { localStorage.setItem(LAST_READ_KEY, JSON.stringify(this.lastReadMap || {})); } catch (_) {}
        },

        saveDmThreads() {
            try { localStorage.setItem(DM_STORAGE_KEY, JSON.stringify(this.dmThreads)); } catch (_) {}
        },

        reloadFromStorage() {
            this.loadStorage();
            this.renderAllMounts();
            this.updateGlobalUnreadBadges();
        },

        getPublicRooms() {
            const custom = (this.prefs.customRooms || []).map(r => ({
                id: r.id,
                kind: 'room',
                custom: true,
                name: `#${r.id}`,
                desc: r.desc || 'Sala personalizada da comunidade',
                icon: 'fa-hashtag',
                color: 'from-indigo-500 to-violet-600'
            }));
            return [...DEFAULT_PUBLIC_ROOMS, ...custom];
        },

        parseThreadKey(key) {
            const str = String(key || 'room:geral');
            if (str.startsWith('room:')) return { kind: 'room', id: str.slice(5) };
            if (str.startsWith('bot:')) return { kind: 'bot', id: str.slice(4) };
            if (str.startsWith('dm:')) return { kind: 'dm', id: str.slice(3) };
            return { kind: 'room', id: 'geral' };
        },

        getGun() {
            return (typeof window.CommunitySync !== 'undefined' && window.CommunitySync.getGun?.()) || null;
        },

        getPublicHistory(roomId) {
            const map = window.AppState?.chatHistoryMap || {};
            if (!Array.isArray(map[roomId])) map[roomId] = [];
            return map[roomId];
        },

        savePublicHistory() {
            try {
                localStorage.setItem(CHAT_HISTORY_KEY, JSON.stringify(window.AppState?.chatHistoryMap || {}));
            } catch (_) {}
        },

        getMessagesForThread(threadKey) {
            const parsed = this.parseThreadKey(threadKey);
            let base = [];
            if (parsed.kind === 'room') {
                base = this.getPublicHistory(parsed.id);
            } else {
                base = Array.isArray(this.dmThreads[threadKey]) ? this.dmThreads[threadKey] : [];
            }
            const aiExtras = Array.isArray(this.privateAiCards[threadKey]) ? this.privateAiCards[threadKey] : [];
            const combined = [...base, ...aiExtras].filter(m => m && !m.deleted);

            // Filtro de usuários bloqueados nas DMs/salas
            const visible = combined.filter(m => !m.authorId || !this.isBlocked(m.authorId));
            visible.sort((a, b) => (a.ts || a.time || 0) - (b.ts || b.time || 0));
            return visible;
        },

        applyFamilyFilterIfRoom(threadKey, msgs) {
            const parsed = this.parseThreadKey(threadKey);
            if (parsed.kind !== 'room') return { items: msgs, hiddenCount: 0 };
            const enabled = Boolean(window.AppState?.familyFilterEnabled);
            if (!enabled || typeof window.FamilyContentFilter === 'undefined') {
                return { items: msgs, hiddenCount: 0 };
            }
            let hiddenCount = 0;
            const safe = msgs.filter(m => {
                if (m.kind === 'ai_local' || m.type === 'nudge') return true;
                const checkStr = `${m.author || ''} ${m.text || ''} ${m.attachment?.name || ''}`;
                const ok = window.FamilyContentFilter.analyzeText(checkStr).ok;
                if (!ok) hiddenCount++;
                return ok;
            });
            return { items: safe, hiddenCount };
        },

        dmPairKey(peerId) {
            const pair = [this.me().id, peerId].sort();
            return `dm_${pair[0]}__${pair[1]}`;
        },

        isThreadOpenOnScreen(threadKey) {
            if (this.activeThreadKey !== threadKey) return false;
            const mainVisible = !document.getElementById('chat-view')?.classList.contains('hidden');
            const widgetVisible = Boolean(document.querySelector('[data-messenger-mount="widget"]')?.offsetParent);
            return mainVisible || widgetVisible;
        },

        markThreadRead(threadKey, ts = Date.now()) {
            if (!this.lastReadMap) this.lastReadMap = {};
            const prev = Number(this.lastReadMap[threadKey] || 0);
            if (ts > prev) {
                this.lastReadMap[threadKey] = ts;
                this.saveLastRead();
                this.updateGlobalUnreadBadges();
            }
        },

        getThreadUnreadCount(threadKey) {
            const lastRead = Number((this.lastReadMap || {})[threadKey] || 0);
            const meId = this.me().id;
            const msgs = this.getMessagesForThread(threadKey);
            return msgs.filter(m => {
                const t = Number(m.ts || m.time || 0);
                const isMine = (m.authorId && m.authorId === meId) || (!m.authorId && m.author === this.me().name && window.GoogleAuth?.isLoggedIn?.());
                return t > lastRead && !isMine && m.kind !== 'ai_local';
            }).length;
        },

        getTotalUnreadCount() {
            const keys = new Set([
                ...this.getPublicRooms().map(r => `room:${r.id}`),
                ...BOT_THREADS.map(b => `bot:${b.id}`),
                ...Object.keys(this.dmThreads || {})
            ]);
            let total = 0;
            keys.forEach(k => { total += this.getThreadUnreadCount(k); });
            return total;
        },

        updateGlobalUnreadBadges() {
            const total = this.getTotalUnreadCount();
            document.querySelectorAll('[data-chat-unread-badge]').forEach(el => {
                if (total > 0) {
                    el.textContent = total > 99 ? '99+' : String(total);
                    el.classList.remove('hidden');
                } else {
                    el.textContent = '0';
                    el.classList.add('hidden');
                }
            });
            const headerBadge = document.getElementById('chat-history-badge');
            if (headerBadge) {
                const curMsgs = this.getMessagesForThread(this.activeThreadKey).length;
                headerBadge.textContent = total > 0 ? `${curMsgs} msgs · ${total} não lidas` : `${curMsgs} msgs`;
            }
        },

        // ---------- SOM RETRÔ ICQ / MSN & SHAKE ----------
        playTone(type) {
            if (this.prefs.muted) return;
            try {
                const Ctx = window.AudioContext || window.webkitAudioContext;
                if (!Ctx) return;
                if (!this.audioCtx) this.audioCtx = new Ctx();
                const ctx = this.audioCtx;
                if (ctx.state === 'suspended') ctx.resume?.();
                const now = ctx.currentTime;
                if (type === 'uhoh') {
                    [[988, 0, 0.09], [659, 0.11, 0.14]].forEach(([freq, delay, dur]) => {
                        const osc = ctx.createOscillator();
                        const g = ctx.createGain();
                        osc.type = 'triangle';
                        osc.frequency.setValueAtTime(freq, now + delay);
                        g.gain.setValueAtTime(0.11, now + delay);
                        g.gain.exponentialRampToValueAtTime(0.001, now + delay + dur);
                        osc.connect(g); g.connect(ctx.destination);
                        osc.start(now + delay); osc.stop(now + delay + dur);
                    });
                } else if (type === 'nudge') {
                    const osc = ctx.createOscillator();
                    const g = ctx.createGain();
                    osc.type = 'sawtooth';
                    osc.frequency.setValueAtTime(145, now);
                    osc.frequency.linearRampToValueAtTime(92, now + 0.35);
                    g.gain.setValueAtTime(0.10, now);
                    g.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
                    osc.connect(g); g.connect(ctx.destination);
                    osc.start(now); osc.stop(now + 0.4);
                }
            } catch (_) {}
        },

        triggerShake() {
            try { navigator.vibrate?.([140, 70, 140]); } catch (_) {}
            let shookVisible = false;
            document.querySelectorAll('[data-messenger-mount]').forEach(card => {
                if (card.offsetParent && card.animate) {
                    shookVisible = true;
                    card.animate([
                        { transform: 'translate(0, 0)' },
                        { transform: 'translate(-8px, 4px)' },
                        { transform: 'translate(8px, -4px)' },
                        { transform: 'translate(-6px, -3px)' },
                        { transform: 'translate(6px, 3px)' },
                        { transform: 'translate(0, 0)' }
                    ], { duration: 420, iterations: 1 });
                }
            });
            if (!shookVisible) {
                const mainCol = document.getElementById('main-column') || document.body;
                mainCol?.animate?.([
                    { transform: 'translate(0, 0)' },
                    { transform: 'translate(-5px, 3px)' },
                    { transform: 'translate(5px, -3px)' },
                    { transform: 'translate(-4px, 2px)' },
                    { transform: 'translate(0, 0)' }
                ], { duration: 380, iterations: 1 });
            }
        },

        formatBodyHtml(text) {
            let safe = esc(text || '');
            EMOTICONS.forEach(em => {
                safe = safe.split(esc(em.code)).join(`<span title="${esc(em.code)}">${em.glyph}</span>`);
            });
            // Converte URLs http/https seguras em links clicáveis
            safe = safe.replace(/(https?:\/\/[^\s<>"']+)/gi, (url) => {
                return `<a href="${url}" target="_blank" rel="noopener noreferrer" class="underline decoration-dotted break-all hover:opacity-80">${url}</a>`;
            });
            return safe.replace(/\n/g, '<br>');
        },

        // ---------- RECEPÇÃO & MUTAÇÃO DE MENSAGENS ----------
        upsertPublicMessage(roomId, msgObj, fromRemote = false) {
            if (!roomId || !msgObj || !msgObj.id) return false;
            const list = this.getPublicHistory(roomId);
            const idx = list.findIndex(m => m.id === msgObj.id);
            const normalized = {
                id: msgObj.id,
                authorId: msgObj.authorId || '',
                author: msgObj.author || 'Usuário',
                avatar: msgObj.avatar || '',
                text: msgObj.text || '',
                type: msgObj.type || 'msg',
                time: Number(msgObj.time || msgObj.ts) || Date.now(),
                ts: Number(msgObj.ts || msgObj.time) || Date.now(),
                replyTo: msgObj.replyTo || null,
                reactions: (msgObj.reactions && typeof msgObj.reactions === 'object') ? msgObj.reactions : {},
                attachment: msgObj.attachment || null,
                editedAt: msgObj.editedAt || 0,
                deleted: Boolean(msgObj.deleted)
            };

            let isBrandNew = false;
            if (idx >= 0) {
                list[idx] = { ...list[idx], ...normalized };
            } else {
                list.push(normalized);
                isBrandNew = true;
            }
            list.sort((a, b) => (a.time || a.ts || 0) - (b.time || b.ts || 0));
            window.AppState.chatHistoryMap[roomId] = list.slice(-180);
            this.savePublicHistory();

            const threadKey = `room:${roomId}`;
            const me = this.me();
            if (fromRemote && isBrandNew && normalized.authorId !== me.id && normalized.author !== me.name) {
                if (normalized.type === 'nudge' && !normalized.deleted) {
                    this.playTone('nudge');
                    this.triggerShake();
                    toast(`⚡ ${normalized.author} chamou a atenção em #${roomId}!`, 'warning');
                } else if (!normalized.deleted) {
                    this.playTone('uhoh');
                }
            }

            if (this.isThreadOpenOnScreen(threadKey)) {
                this.markThreadRead(threadKey, Date.now());
            }
            this.renderMessagesOnly();
            this.renderContactsOnly();
            this.updateGlobalUnreadBadges();
            return true;
        },

        upsertDmMessage(threadKey, msgObj, fromRemote = false) {
            if (!threadKey || !msgObj || !msgObj.id) return false;
            if (!Array.isArray(this.dmThreads[threadKey])) this.dmThreads[threadKey] = [];
            const list = this.dmThreads[threadKey];
            const idx = list.findIndex(m => m.id === msgObj.id);
            const normalized = {
                id: msgObj.id,
                authorId: msgObj.authorId || '',
                author: msgObj.author || 'Usuário',
                avatar: msgObj.avatar || '',
                text: msgObj.text || '',
                type: msgObj.type || 'msg',
                ts: Number(msgObj.ts || msgObj.time) || Date.now(),
                time: Number(msgObj.time || msgObj.ts) || Date.now(),
                replyTo: msgObj.replyTo || null,
                reactions: (msgObj.reactions && typeof msgObj.reactions === 'object') ? msgObj.reactions : {},
                attachment: msgObj.attachment || null,
                editedAt: msgObj.editedAt || 0,
                deleted: Boolean(msgObj.deleted)
            };

            let isBrandNew = false;
            if (idx >= 0) {
                list[idx] = { ...list[idx], ...normalized };
            } else {
                list.push(normalized);
                this.seenDmIds.add(normalized.id);
                isBrandNew = true;
            }
            list.sort((a, b) => (a.ts || 0) - (b.ts || 0));
            this.dmThreads[threadKey] = list.slice(-200);
            this.saveDmThreads();

            const me = this.me();
            if (fromRemote && isBrandNew && normalized.authorId !== me.id && !normalized.deleted) {
                if (normalized.type === 'nudge') {
                    this.playTone('nudge');
                    this.triggerShake();
                    toast(`⚡ ${normalized.author} chamou sua atenção no privado!`, 'warning');
                } else {
                    this.playTone('uhoh');
                    if (!this.isThreadOpenOnScreen(threadKey) && !threadKey.startsWith('bot:')) {
                        toast(`💬 Nova DM de ${normalized.author}`, 'info');
                    }
                }
            }
            if (this.isThreadOpenOnScreen(threadKey)) {
                this.markThreadRead(threadKey, Date.now());
            }
            this.renderMessagesOnly();
            this.renderContactsOnly();
            this.updateGlobalUnreadBadges();
            return true;
        },

        // ---------- INSCRIÇÕES GUN.JS + PRESENÇA + TYPING ----------
        subscribeThread(threadKey) {
            const parsed = this.parseThreadKey(threadKey);
            const gun = this.getGun();
            if (!gun) return;

            if (parsed.kind === 'room') {
                const roomId = parsed.id;
                if (!this.subscribedPublicRooms.has(roomId)) {
                    this.subscribedPublicRooms.add(roomId);
                    gun.get(GUN_ROOT).get(`chat_room_${roomId}`).map().on((node, msgId) => {
                        if (!node || !msgId || (!node.text && !node.attachment && !node.deleted)) return;
                        let replyTo = null;
                        let reactions = {};
                        let attachment = null;
                        try { if (node.replyToJson) replyTo = JSON.parse(node.replyToJson); } catch (_) {}
                        try { if (node.reactionsJson) reactions = JSON.parse(node.reactionsJson); } catch (_) {}
                        try { if (node.attachmentJson) attachment = JSON.parse(node.attachmentJson); } catch (_) {}

                        this.upsertPublicMessage(roomId, {
                            id: msgId,
                            authorId: node.authorId || '',
                            author: node.author || 'Usuário',
                            avatar: node.avatar || '',
                            text: node.text || '',
                            type: node.type || 'msg',
                            time: Number(node.time) || Date.now(),
                            replyTo,
                            reactions,
                            attachment,
                            editedAt: Number(node.editedAt) || 0,
                            deleted: Boolean(node.deleted)
                        }, true);
                    });
                }
            } else if (parsed.kind === 'dm') {
                const peerId = parsed.id;
                const pairKey = this.dmPairKey(peerId);
                if (!this.subscribedDmRooms.has(pairKey)) {
                    this.subscribedDmRooms.add(pairKey);
                    const salt = this.prefs.dmSecrets[threadKey] || '';

                    // Canal cifrado E2EE (v2)
                    gun.get(GUN_ROOT).get('messenger_dm_v2').get(pairKey).map().on(async (node, id) => {
                        if (!node || !id) return;
                        let obj = null;
                        if (typeof node.payload === 'string') {
                            obj = await decryptDmPayload(node.payload, pairKey, salt);
                        } else if (node.text || node.deleted || node.attachmentJson) {
                            obj = node;
                        }
                        if (!obj || (!obj.text && !obj.attachment && !obj.deleted)) return;
                        this.upsertDmMessage(threadKey, { ...obj, id }, true);
                    });

                    // Retrocompatibilidade com canal legado v1
                    gun.get(GUN_ROOT).get('messenger_v1').get(pairKey).map().on((node, id) => {
                        if (!node || !node.text || !id) return;
                        this.upsertDmMessage(threadKey, {
                            id,
                            authorId: node.authorId || '',
                            author: node.author || 'Usuário',
                            text: node.text,
                            type: node.type || 'msg',
                            ts: Number(node.ts) || Date.now()
                        }, true);
                    });
                }
            }

            // Typing channel por thread
            if (!this.subscribedTyping.has(threadKey) && parsed.kind !== 'bot') {
                this.subscribedTyping.add(threadKey);
                gun.get(GUN_ROOT).get('messenger_typing_v1').get(threadKey).map().on((node, uid) => {
                    if (!node || !uid || uid === this.me().id) return;
                    const ts = Number(node.ts) || 0;
                    if (Date.now() - ts < 3800) {
                        this.handleTypingSignal(threadKey, uid, node.name || 'Alguém', ts);
                    }
                });
            }
        },

        handleTypingSignal(threadKey, userId, name, ts = Date.now()) {
            if (!userId || userId === this.me().id) return;
            if (!this.typingMap[threadKey]) this.typingMap[threadKey] = {};
            this.typingMap[threadKey][userId] = { name, ts };
            if (this.activeThreadKey === threadKey) this.renderHeaderStatusOnly();
        },

        sendTypingPing() {
            const parsed = this.parseThreadKey(this.activeThreadKey);
            if (parsed.kind === 'bot') return;
            const now = Date.now();
            if (now - this.lastTypingSentAt < 1800) return;
            this.lastTypingSentAt = now;
            const me = this.me();
            try { this.bc?.postMessage({ kind: 'typing', threadKey: this.activeThreadKey, userId: me.id, name: me.name, ts: now }); } catch (_) {}
            const gun = this.getGun();
            if (gun) {
                gun.get(GUN_ROOT).get('messenger_typing_v1').get(this.activeThreadKey).get(me.id).put({
                    name: me.name,
                    ts: now
                });
            }
        },

        publishPresence() {
            const me = this.me();
            const packet = {
                id: me.id,
                name: me.name,
                avatar: me.avatar || '',
                status: this.prefs.myStatus || 'online',
                subnick: this.prefs.mySubnick || '',
                updatedAt: Date.now()
            };
            this.peers.set(me.id, packet);
            try { this.bc?.postMessage({ kind: 'presence', data: packet }); } catch (_) {}
            const gun = this.getGun();
            if (gun) {
                gun.get(GUN_ROOT).get('messenger_presence_v1').get(me.id).put(packet);
            }
            fetch(`/api/sync?room=${encodeURIComponent(LOBBY_ROOM_ID)}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    devices: {
                        [me.id]: {
                            id: me.id,
                            name: me.name,
                            status: packet.status,
                            subnick: packet.subnick,
                            avatar: packet.avatar,
                            lastSeen: packet.updatedAt
                        }
                    }
                })
            })
                .then(r => r.ok ? r.json() : null)
                .then(j => { if (j?.ok && j.room) this.ingestCloudLobby(j.room); })
                .catch(() => {});
            this.renderContactsOnly();
        },

        // ---------- ENVIO / EDIÇÃO / EXCLUSÃO / REAÇÕES ----------
        async sendMessage({ rawText = '', type = 'msg', attachment = null } = {}) {
            const threadKey = this.activeThreadKey;
            const parsed = this.parseThreadKey(threadKey);
            const text = String(rawText || '').trim();

            // Comandos de barra (/resumir, /ia, /nudge)
            if (type === 'msg' && !attachment && text.startsWith('/')) {
                const lower = text.toLowerCase();
                if (lower === '/nudge') {
                    return this.triggerNudge();
                }
                if (lower === '/resumir' || lower === '/resumo') {
                    await this.runAiSummarize(threadKey);
                    return true;
                }
                if (lower.startsWith('/ia ')) {
                    const query = text.slice(4).trim();
                    await this.runInlineAiPrompt(threadKey, query);
                    return true;
                }
            }

            if (!text && !attachment && type !== 'nudge') return false;

            // Edição de mensagem existente
            if (this.editingMsgId && type === 'msg' && !attachment) {
                const okEdit = await this.commitEditMessage(threadKey, this.editingMsgId, text);
                this.editingMsgId = null;
                this.renderComposerExtras();
                return okEdit;
            }

            // Regras para salas públicas (Login + Filtro Família)
            if (parsed.kind === 'room') {
                if (!window.GoogleAuth?.requireAuth?.('Para enviar mensagens nas salas públicas, entre com sua conta Google.')) {
                    return false;
                }
                if (window.AppState?.familyFilterEnabled && typeof window.FamilyContentFilter !== 'undefined') {
                    const check = window.FamilyContentFilter.analyzeText(`${text} ${attachment?.name || ''}`);
                    if (!check.ok) {
                        toast(check.reason, 'warning');
                        return false;
                    }
                }
            }

            const me = this.me();
            const now = Date.now();
            const msg = {
                id: `${parsed.kind === 'room' ? 'msg' : 'dm'}_${now}_${Math.random().toString(36).slice(2, 7)}`,
                authorId: me.id,
                author: me.name,
                avatar: me.avatar || '',
                text: type === 'nudge' ? (text || 'Chamou a atenção!') : text,
                type,
                ts: now,
                time: now,
                replyTo: this.replyTo ? { ...this.replyTo } : null,
                reactions: {},
                attachment: attachment || null,
                editedAt: 0,
                deleted: false
            };

            this.replyTo = null;
            this.renderComposerExtras();

            if (type === 'nudge') {
                this.playTone('nudge');
                this.triggerShake();
            } else {
                this.playTone('uhoh');
            }

            await this.persistAndDispatch(threadKey, msg);
            this.markThreadRead(threadKey, now);

            // Respostas automáticas dos Bots
            if (parsed.kind === 'bot') {
                if (parsed.id === 'bot-icq') {
                    setTimeout(() => {
                        const reply = type === 'nudge'
                            ? { id: `bot_${Date.now()}`, authorId: 'bot-icq', author: 'ICQ Bot #1999', text: '⚡ Tremeu tudo aqui! :) Recebi seu Nudge clássico.', type: 'nudge', ts: Date.now(), time: Date.now() }
                            : { id: `bot_${Date.now()}`, authorId: 'bot-icq', author: 'ICQ Bot #1999', text: `Uh-oh! Recebido: "${text || attachment?.name || 'mídia'}" (H) Dica: experimente /resumir ou /ia!`, type: 'msg', ts: Date.now(), time: Date.now() };
                        this.upsertDmMessage(threadKey, reply, true);
                    }, 420);
                } else if (parsed.id === 'bot-ai') {
                    await this.replyFromAiBot(threadKey, text || 'Analisar conversa');
                }
            }
            return true;
        },

        async dmCloudRoomId(peerId) {
            const h = await sha256HexShort(this.dmPairKey(peerId), 28);
            return `dm_${h}`;
        },

        async pushDmToCloud(peerId, msg) {
            try {
                const me = this.me();
                const threadKey = `dm:${peerId}`;
                const pairKey = this.dmPairKey(peerId);
                const salt = this.prefs.dmSecrets[threadKey] || '';
                const encryptedMsg = await encryptDmPayload(msg, pairKey, salt);

                // 1) Ping instantâneo no Lobby Global para entrega imediata (<2.5s) e notificação Nudge
                const signalType = msg.type === 'nudge' ? 'nudge' : 'dm_msg';
                const sigPayload = encryptedMsg.length <= 15000
                    ? encryptedMsg
                    : await encryptDmPayload({
                        id: msg.id,
                        authorId: me.id,
                        author: me.name,
                        text: msg.text || `[Anexo: ${msg.attachment?.name || 'Mídia'}]`,
                        type: 'msg',
                        ts: msg.ts,
                        hasFullInCloud: true
                    }, pairKey, salt);

                fetch(`/api/sync?room=${encodeURIComponent(LOBBY_ROOM_ID)}`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        devices: {
                            [me.id]: {
                                id: me.id,
                                name: me.name,
                                status: this.prefs.myStatus || 'online',
                                subnick: this.prefs.mySubnick || '',
                                avatar: me.avatar || '',
                                lastSeen: Date.now()
                            }
                        },
                        signals: [{
                            id: `sig_${msg.id}`,
                            from: me.id,
                            to: peerId,
                            type: signalType,
                            payload: sigPayload,
                            ts: Date.now()
                        }]
                    })
                }).catch(() => {});

                // 2) Caixa postal DM persistente cifrada E2EE no /api/sync (retém últimas 60 mensagens mesmo se destinatário offline)
                const dmList = (this.dmThreads[threadKey] || []).slice(-60);
                const threadCipher = await encryptDmPayload(dmList, pairKey, salt);
                if (threadCipher.length <= 580000) {
                    const cloudRoom = await this.dmCloudRoomId(peerId);
                    const dmHash = await sha256HexShort(threadCipher, 32);
                    const nextRev = (Number(this.dmCloudRevMap[threadKey] || 0) || dmList.length || 1) + 1;
                    this.dmCloudRevMap[threadKey] = nextRev;
                    await fetch(`/api/sync?room=${encodeURIComponent(cloudRoom)}`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            folders: {
                                dm: {
                                    rev: nextRev,
                                    hash: dmHash,
                                    updatedAt: Date.now(),
                                    updatedBy: me.name,
                                    cipher: threadCipher
                                }
                            }
                        })
                    });
                }
            } catch (_) {}
        },

        async pullDmFromCloud(peerId) {
            if (!peerId || peerId === this.me().id) return false;
            try {
                const cloudRoom = await this.dmCloudRoomId(peerId);
                const res = await fetch(`/api/sync?room=${encodeURIComponent(cloudRoom)}&_=${Date.now()}`, {
                    method: 'GET',
                    cache: 'no-store'
                });
                if (!res.ok) return false;
                const j = await res.json();
                const remoteDm = j?.room?.folders?.dm;
                if (!remoteDm?.cipher) return false;
                const threadKey = `dm:${peerId}`;
                const pairKey = this.dmPairKey(peerId);
                const salt = this.prefs.dmSecrets[threadKey] || '';
                const decoded = await decryptDmPayload(remoteDm.cipher, pairKey, salt);
                if (Array.isArray(decoded)) {
                    decoded.forEach(m => {
                        if (m?.id) this.upsertDmMessage(threadKey, m, true);
                    });
                    if (Number(remoteDm.rev || 0) > (this.dmCloudRevMap[threadKey] || 0)) {
                        this.dmCloudRevMap[threadKey] = Number(remoteDm.rev);
                    }
                    return true;
                }
            } catch (_) {}
            return false;
        },

        async pollCloudLobby(force = false) {
            if (this.cloudPollBusy) return;
            this.cloudPollBusy = true;
            try {
                const res = await fetch(`/api/sync?room=${encodeURIComponent(LOBBY_ROOM_ID)}${force ? '&force=1' : ''}&_=${Date.now()}`, {
                    method: 'GET',
                    cache: 'no-store'
                });
                if (!res.ok) return;
                const j = await res.json();
                if (j?.ok && j.room) {
                    await this.ingestCloudLobby(j.room);
                }
            } catch (_) {
            } finally {
                this.cloudPollBusy = false;
            }
        },

        async ingestCloudLobby(roomData) {
            if (!roomData || typeof roomData !== 'object') return;
            const me = this.me();
            let peersChanged = false;

            if (roomData.devices && typeof roomData.devices === 'object') {
                Object.values(roomData.devices).forEach(dev => {
                    if (!dev?.id) return;
                    const prev = this.peers.get(dev.id);
                    const nextTs = Number(dev.lastSeen || 0);
                    if (!prev || nextTs >= (prev.updatedAt || 0)) {
                        this.peers.set(dev.id, {
                            id: dev.id,
                            name: dev.name || prev?.name || 'Usuário',
                            avatar: dev.avatar || prev?.avatar || '',
                            status: dev.status || prev?.status || 'online',
                            subnick: typeof dev.subnick === 'string' ? dev.subnick : (prev?.subnick || ''),
                            updatedAt: nextTs || Date.now()
                        });
                        if (dev.id !== me.id) this.subscribeThread(`dm:${dev.id}`);
                        peersChanged = true;
                    }
                });
            }

            if (Array.isArray(roomData.signals)) {
                for (const sig of roomData.signals) {
                    if (!sig?.id || this.seenCloudSignals.has(sig.id)) continue;
                    if (sig.from === me.id) {
                        this.seenCloudSignals.add(sig.id);
                        continue;
                    }
                    if (sig.to !== me.id && sig.to !== 'all') continue;
                    this.seenCloudSignals.add(sig.id);

                    if ((sig.type === 'dm_msg' || sig.type === 'nudge') && sig.to === me.id && sig.from) {
                        const threadKey = `dm:${sig.from}`;
                        const pairKey = this.dmPairKey(sig.from);
                        const salt = this.prefs.dmSecrets[threadKey] || '';
                        const dec = await decryptDmPayload(sig.payload, pairKey, salt);
                        if (dec && (dec.text || dec.attachment || dec.deleted)) {
                            if (!this.peers.has(sig.from)) {
                                this.peers.set(sig.from, {
                                    id: sig.from,
                                    name: dec.author || 'Usuário',
                                    avatar: dec.avatar || '',
                                    status: 'online',
                                    subnick: 'Online agora',
                                    updatedAt: Date.now()
                                });
                                peersChanged = true;
                            }
                            this.prefs.knownPeers[sig.from] = {
                                id: sig.from,
                                name: dec.author || this.peers.get(sig.from)?.name || sig.from,
                                subnick: this.peers.get(sig.from)?.subnick || ''
                            };
                            this.savePrefs();
                            this.upsertDmMessage(threadKey, { ...dec, id: dec.id || sig.id }, true);
                            if (dec.hasFullInCloud) {
                                this.pullDmFromCloud(sig.from).catch(() => {});
                            }
                        }
                    } else if (sig.type === 'room_nudge' && sig.to === 'all') {
                        try {
                            const data = JSON.parse(sig.payload);
                            if (data?.roomId && data?.msg) {
                                this.upsertPublicMessage(data.roomId, data.msg, true);
                            }
                        } catch (_) {}
                    }
                }
            }

            if (peersChanged) this.renderContactsOnly();
        },

        async persistAndDispatch(threadKey, msg) {
            const parsed = this.parseThreadKey(threadKey);
            const gun = this.getGun();
            const me = this.me();

            if (parsed.kind === 'room') {
                this.upsertPublicMessage(parsed.id, msg, false);
                try { this.bc?.postMessage({ kind: 'pub', roomId: parsed.id, msg }); } catch (_) {}
                if (gun) {
                    gun.get(GUN_ROOT).get(`chat_room_${parsed.id}`).get(msg.id).put({
                        authorId: msg.authorId || '',
                        author: msg.author,
                        avatar: msg.avatar || '',
                        text: msg.text || '',
                        type: msg.type || 'msg',
                        time: msg.time || msg.ts || Date.now(),
                        replyToJson: msg.replyTo ? JSON.stringify(msg.replyTo) : '',
                        reactionsJson: JSON.stringify(msg.reactions || {}),
                        attachmentJson: msg.attachment ? JSON.stringify(msg.attachment) : '',
                        editedAt: msg.editedAt || 0,
                        deleted: Boolean(msg.deleted)
                    });
                }
                if (msg.type === 'nudge') {
                    fetch(`/api/sync?room=${encodeURIComponent(LOBBY_ROOM_ID)}`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            signals: [{
                                id: `sig_${msg.id}`,
                                from: me.id,
                                to: 'all',
                                type: 'room_nudge',
                                payload: JSON.stringify({ roomId: parsed.id, msg }),
                                ts: Date.now()
                            }]
                        })
                    }).catch(() => {});
                }
                window.CloudSync?.push?.(false);
            } else if (parsed.kind === 'dm') {
                this.upsertDmMessage(threadKey, msg, false);
                try { this.bc?.postMessage({ kind: 'dm', fromId: me.id, toId: parsed.id, threadKey, msg }); } catch (_) {}
                if (gun) {
                    const pairKey = this.dmPairKey(parsed.id);
                    const salt = this.prefs.dmSecrets[threadKey] || '';
                    const encrypted = await encryptDmPayload(msg, pairKey, salt);
                    gun.get(GUN_ROOT).get('messenger_dm_v2').get(pairKey).get(msg.id).put({
                        payload: encrypted,
                        senderId: msg.authorId,
                        ts: msg.ts
                    });
                }
                await this.pushDmToCloud(parsed.id, msg);
                // Dispara push instantâneo no SyncHub QR se sala P2P ativa
                window.SocieteSync?.scanFolders?.({ triggerAutoTargets: true });
            } else {
                this.upsertDmMessage(threadKey, msg, false);
                try { this.bc?.postMessage({ kind: 'dm', fromId: me.id, toId: parsed.id, threadKey, msg }); } catch (_) {}
            }
        },

        async toggleReaction(threadKey, msgId, emoji) {
            const parsed = this.parseThreadKey(threadKey);
            const list = parsed.kind === 'room' ? this.getPublicHistory(parsed.id) : (this.dmThreads[threadKey] || []);
            const target = list.find(m => m.id === msgId);
            if (!target) return;
            const meId = this.me().id;
            const reactions = { ...(target.reactions || {}) };
            const cur = Array.isArray(reactions[emoji]) ? [...reactions[emoji]] : [];
            const i = cur.indexOf(meId);
            if (i >= 0) cur.splice(i, 1);
            else cur.push(meId);
            if (cur.length) reactions[emoji] = cur;
            else delete reactions[emoji];

            const updated = { ...target, reactions };
            await this.persistAndDispatch(threadKey, updated);
        },

        async commitEditMessage(threadKey, msgId, newText) {
            const clean = String(newText || '').trim();
            if (!clean) return false;
            const parsed = this.parseThreadKey(threadKey);
            if (parsed.kind === 'room' && window.AppState?.familyFilterEnabled && typeof window.FamilyContentFilter !== 'undefined') {
                const check = window.FamilyContentFilter.analyzeText(clean);
                if (!check.ok) {
                    toast(check.reason, 'warning');
                    return false;
                }
            }
            const list = parsed.kind === 'room' ? this.getPublicHistory(parsed.id) : (this.dmThreads[threadKey] || []);
            const target = list.find(m => m.id === msgId);
            if (!target) return false;
            const updated = { ...target, text: clean, editedAt: Date.now() };
            await this.persistAndDispatch(threadKey, updated);
            toast('Mensagem editada.', 'success');
            return true;
        },

        async deleteMessage(threadKey, msgId) {
            const parsed = this.parseThreadKey(threadKey);
            const list = parsed.kind === 'room' ? this.getPublicHistory(parsed.id) : (this.dmThreads[threadKey] || []);
            const target = list.find(m => m.id === msgId);
            if (!target) return;
            const updated = { ...target, text: '', attachment: null, deleted: true, editedAt: Date.now() };
            await this.persistAndDispatch(threadKey, updated);
            toast('Mensagem apagada.', 'info');
        },

        triggerNudge() {
            const now = Date.now();
            if (now - this.lastNudgeSentAt < 8000) {
                const wait = Math.ceil((8000 - (now - this.lastNudgeSentAt)) / 1000);
                toast(`Aguarde ${wait}s para enviar outro ⚡ Nudge.`, 'warning');
                return false;
            }
            this.lastNudgeSentAt = now;
            return this.sendMessage({ rawText: 'Chamou a atenção!', type: 'nudge' });
        },

        // ---------- MÍDIA (UPLOAD / COMPRESSÃO / ÁUDIO) ----------
        async uploadOrInline(fileName, mimeType, b64Data, fallbackDataUrl) {
            try {
                const res = await fetch('/api/upload', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ filename: fileName, contentType: mimeType, base64: b64Data })
                });
                if (res.ok) {
                    const j = await res.json();
                    if (j?.ok && (j.webViewLink || j.imageUrl)) {
                        return { url: j.imageUrl || j.webViewLink, provider: 'societe-cloud' };
                    }
                }
            } catch (_) {}
            // Fallback local/P2P compacto se /api/upload não tiver Vercel Blob configurado
            if (fallbackDataUrl && fallbackDataUrl.length <= 260000) {
                return { url: fallbackDataUrl, provider: 'inline' };
            }
            throw new Error('Armazenamento em nuvem indisponível e arquivo grande demais (>250KB) para envio direto P2P.');
        },

        async handleFileSelection(file) {
            if (!file) return;
            try {
                toast('Processando anexo...', 'info');
                if (file.type.startsWith('image/')) {
                    const comp = await compressImageFile(file, 900, 0.76);
                    const up = await this.uploadOrInline(file.name.replace(/\.[^.]+$/, '.webp'), comp.mimeType, comp.b64, comp.dataUrl);
                    await this.sendMessage({
                        rawText: '',
                        type: 'msg',
                        attachment: { kind: 'image', name: file.name, mime: comp.mimeType, url: up.url, size: file.size }
                    });
                } else {
                    if (file.size > 3_000_000) {
                        toast('Tamanho máximo por arquivo: 3 MB.', 'warning');
                        return;
                    }
                    const b64 = await fileToBase64(file);
                    const fallback = file.size <= 160_000 ? `data:${file.type || 'application/octet-stream'};base64,${b64}` : '';
                    const up = await this.uploadOrInline(file.name, file.type || 'application/octet-stream', b64, fallback);
                    await this.sendMessage({
                        rawText: '',
                        type: 'msg',
                        attachment: {
                            kind: file.type.startsWith('audio/') ? 'audio' : 'file',
                            name: file.name,
                            mime: file.type || 'application/octet-stream',
                            url: up.url,
                            size: file.size
                        }
                    });
                }
            } catch (err) {
                toast(err?.message || 'Não foi possível anexar o arquivo.', 'error');
            }
        },

        async toggleVoiceRecord() {
            if (this.mediaRecorder && this.mediaRecorder.state === 'recording') {
                try { this.mediaRecorder.stop(); } catch (_) {}
                return;
            }
            if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
                toast('Gravação de áudio não suportada neste navegador.', 'warning');
                return;
            }
            try {
                const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
                this.recStream = stream;
                this.recChunks = [];
                const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
                    ? 'audio/webm;codecs=opus'
                    : (MediaRecorder.isTypeSupported('audio/mp4') ? 'audio/mp4' : 'audio/webm');
                const mr = new MediaRecorder(stream, { mimeType: mime });
                this.mediaRecorder = mr;
                this.recStartedAt = Date.now();
                mr.ondataavailable = (ev) => { if (ev.data?.size > 0) this.recChunks.push(ev.data); };
                mr.onstop = async () => {
                    clearInterval(this.recTimer);
                    this.recTimer = null;
                    try { this.recStream?.getTracks().forEach(t => t.stop()); } catch (_) {}
                    this.recStream = null;
                    this.updateRecordingUi(false);

                    if (!this.recChunks.length || this._recCancelled) {
                        this._recCancelled = false;
                        return;
                    }
                    const blob = new Blob(this.recChunks, { type: mr.mimeType || 'audio/webm' });
                    this.recChunks = [];
                    if (blob.size < 400) return;
                    try {
                        const file = new File([blob], `voz_${Date.now()}.webm`, { type: blob.type || 'audio/webm' });
                        const b64 = await fileToBase64(file);
                        const fallback = blob.size <= 220_000 ? `data:${file.type};base64,${b64}` : '';
                        const up = await this.uploadOrInline(file.name, file.type, b64, fallback);
                        await this.sendMessage({
                            rawText: '',
                            type: 'msg',
                            attachment: { kind: 'audio', name: 'Mensagem de voz', mime: file.type, url: up.url, size: blob.size }
                        });
                    } catch (e) {
                        toast(e?.message || 'Áudio muito longo para envio sem nuvem.', 'warning');
                    }
                };
                this._recCancelled = false;
                mr.start(250);
                this.updateRecordingUi(true);
                this.recTimer = setInterval(() => {
                    const sec = Math.floor((Date.now() - this.recStartedAt) / 1000);
                    document.querySelectorAll('[data-msn-rec-timer]').forEach(el => {
                        el.textContent = `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
                    });
                    if (sec >= 45 && this.mediaRecorder?.state === 'recording') {
                        try { this.mediaRecorder.stop(); } catch (_) {}
                    }
                }, 400);
            } catch (_) {
                toast('Permissão do microfone negada ou indisponível.', 'warning');
            }
        },

        cancelVoiceRecord() {
            if (this.mediaRecorder && this.mediaRecorder.state === 'recording') {
                this._recCancelled = true;
                try { this.mediaRecorder.stop(); } catch (_) {}
            }
        },

        updateRecordingUi(active) {
            document.querySelectorAll('[data-msn-rec-bar]').forEach(el => el.classList.toggle('hidden', !active));
            document.querySelectorAll('[data-msn-rec-btn]').forEach(btn => {
                btn.classList.toggle('bg-rose-600', active);
                btn.classList.toggle('text-white', active);
            });
        },

        // ---------- IA LOCAL INTEGRADA (/resumir, /ia, Bot IA) ----------
        pushLocalAiCard(threadKey, title, body) {
            if (!Array.isArray(this.privateAiCards[threadKey])) this.privateAiCards[threadKey] = [];
            this.privateAiCards[threadKey].push({
                id: `ai_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                kind: 'ai_local',
                authorId: 'bot-ai',
                author: title || 'Société IA (Privado)',
                text: body,
                ts: Date.now(),
                time: Date.now()
            });
            this.renderMessagesOnly();
        },

        async generateAiReply(promptText, presetId = 'auto') {
            if (window.WebLLMApp?.isReady?.() && typeof window.WebLLMApp.runPrompt === 'function') {
                try {
                    const ans = await window.WebLLMApp.runPrompt(promptText, presetId);
                    if (ans) return String(ans).trim();
                } catch (_) {}
            }
            if (window.WebLLMApp?.generateSmartFallback) {
                return window.WebLLMApp.generateSmartFallback(promptText, presetId);
            }
            return null;
        },

        async runAiSummarize(threadKey) {
            const msgs = this.getMessagesForThread(threadKey)
                .filter(m => m.kind !== 'ai_local' && m.text)
                .slice(-25);
            if (!msgs.length) {
                this.pushLocalAiCard(threadKey, '✨ Resumo IA (Privado)', 'Ainda não há mensagens suficientes nesta conversa para resumir.');
                return;
            }
            const transcript = msgs.map(m => `${m.author}: ${m.text}`).join('\n');
            let summary = null;
            if (window.WebLLMApp?.isReady?.() && typeof window.WebLLMApp.runPrompt === 'function') {
                summary = await this.generateAiReply(`Resuma em português em até 4 tópicos curtos os pontos principais desta conversa:\n\n${transcript}`, 'summary');
            }
            if (!summary) {
                const authors = [...new Set(msgs.map(m => m.author))].slice(0, 6);
                const last = msgs[msgs.length - 1];
                summary = `Resumo rápido (${msgs.length} mensagens recentes):\n• Participantes ativos: ${authors.join(', ')}\n• Última mensagem (${last.author}): "${last.text.slice(0, 140)}"\n(Carregue um modelo em "IA Local" para resumo semântico completo via WebGPU.)`;
            }
            this.pushLocalAiCard(threadKey, '✨ Resumo IA (Privado)', summary);
        },

        async runInlineAiPrompt(threadKey, query) {
            if (!query) {
                toast('Digite sua pergunta após /ia (ex.: /ia resumir erro HTTP 502)', 'info');
                return;
            }
            if (window.WebLLMApp?.isReady?.() && typeof window.WebLLMApp.runPrompt === 'function') {
                const ans = await this.generateAiReply(query, 'auto');
                if (ans) {
                    this.pushLocalAiCard(threadKey, '✨ Resposta IA (Privado)', ans);
                    return;
                }
            }
            if (window.SocieteAI?.openAssistantModal) {
                window.SocieteAI.openAssistantModal({
                    title: 'Consulta IA no Messenger',
                    subtitle: 'Preset Automático · WebLLM Local',
                    presetId: 'auto',
                    prompt: query,
                    autoRun: Boolean(window.WebLLMApp?.isReady?.()),
                    applyLabel: 'Colar no Chat',
                    onApply: (txt) => {
                        const inp = this.getActiveInput();
                        if (inp) { inp.value = String(txt || '').slice(0, 500); inp.focus(); }
                    }
                });
            }
        },

        async replyFromAiBot(threadKey, userPrompt) {
            if (window.WebLLMApp?.isReady?.() && typeof window.WebLLMApp.runPrompt === 'function') {
                const ans = await this.generateAiReply(userPrompt, 'auto');
                if (ans) {
                    this.upsertDmMessage(threadKey, {
                        id: `ai_rep_${Date.now()}`,
                        authorId: 'bot-ai',
                        author: 'Société IA · Copiloto',
                        text: ans,
                        type: 'msg',
                        ts: Date.now()
                    }, true);
                    return;
                }
            }
            setTimeout(() => {
                this.upsertDmMessage(threadKey, {
                    id: `ai_rep_${Date.now()}`,
                    authorId: 'bot-ai',
                    author: 'Société IA · Copiloto',
                    text: `Recebi: "${userPrompt}". Dica: ative um modelo leve na pasta **IA Local** para respostas WebGPU 100% offline direto aqui, ou use o botão ✨ IA ao lado para abrir o painel assistido!`,
                    type: 'msg',
                    ts: Date.now()
                }, true);
            }, 350);
        },

        openAiAssistForInput(mountId) {
            const root = document.querySelector(`[data-messenger-mount="${mountId}"]`);
            const inp = root?.querySelector('[data-msn-input]');
            const draft = inp?.value?.trim() || '';
            const recent = this.getMessagesForThread(this.activeThreadKey)
                .filter(m => m.text)
                .slice(-5)
                .map(m => `${m.author}: ${m.text}`)
                .join('\n');

            if (window.SocieteAI?.openAssistantModal) {
                window.SocieteAI.openAssistantModal({
                    title: 'Assistente IA · Messenger',
                    subtitle: draft ? 'Melhorar seu rascunho' : 'Sugerir resposta contextual ou resumir',
                    presetId: draft ? 'translator' : 'auto',
                    prompt: draft
                        ? `Melhore, corrija e deixe mais claro e natural este rascunho de mensagem em português (responda apenas com o texto pronto):\n\n"${draft}"`
                        : `Sugira uma resposta curta, simpática e objetiva em português para continuar esta conversa:\n\n${recent || 'Conversa no Société Messenger.'}`,
                    applyLabel: 'Inserir no Chat',
                    onApply: (txt) => {
                        if (inp) {
                            inp.value = String(txt || '').replace(/^["']|["']$/g, '').slice(0, 500);
                            inp.focus();
                        }
                    },
                    autoRun: Boolean(window.WebLLMApp?.isReady?.())
                });
            }
        },

        // ---------- GESTÃO DE SALAS, CONTATOS E BLOQUEIO ----------
        selectThread(threadKey, mountId = null) {
            this.activeThreadKey = threadKey;
            this.replyTo = null;
            this.editingMsgId = null;
            this.subscribeThread(threadKey);
            this.markThreadRead(threadKey, Date.now());

            const parsed = this.parseThreadKey(threadKey);
            if (parsed.kind === 'room' && window.AppState) {
                window.AppState.chatRoom = parsed.id;
            } else if (parsed.kind === 'dm') {
                this.pullDmFromCloud(parsed.id).catch(() => {});
            }
            if (mountId && this.mountState[mountId]) {
                this.mountState[mountId].mobileView = 'chat';
            }
            this.renderAllMounts();
            window.CloudSync?.pull?.(false);
        },

        backToList(mountId) {
            if (this.mountState[mountId]) {
                this.mountState[mountId].mobileView = 'list';
                this.renderMount(mountId);
            }
        },

        createCustomRoom(rawName) {
            const slug = String(rawName || '')
                .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
                .toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '')
                .slice(0, 28);
            if (!slug || slug.length < 2) {
                toast('Nome da sala inválido (use letras/números).', 'warning');
                return;
            }
            if (!this.getPublicRooms().some(r => r.id === slug)) {
                this.prefs.customRooms.push({ id: slug, desc: 'Sala personalizada' });
                this.savePrefs();
            }
            this.selectThread(`room:${slug}`);
            toast(`Sala #${slug} aberta!`, 'success');
        },

        startDmWithPeer(peerId, peerName = '', mountId = null) {
            const cleanId = String(peerId || '').trim().slice(0, 80);
            if (!cleanId || cleanId === this.me().id) return;
            if (!this.peers.has(cleanId)) {
                const info = { id: cleanId, name: peerName || cleanId, status: 'offline', subnick: 'Contato direto', updatedAt: 0 };
                this.peers.set(cleanId, info);
            }
            const cur = this.peers.get(cleanId);
            this.prefs.knownPeers[cleanId] = { id: cleanId, name: cur.name, subnick: cur.subnick || '' };
            this.savePrefs();
            this.selectThread(`dm:${cleanId}`, mountId);
        },

        toggleBlockPeer(peerId) {
            if (!peerId) return;
            const list = this.prefs.blockedIds || [];
            const idx = list.indexOf(peerId);
            if (idx >= 0) {
                list.splice(idx, 1);
                toast('Usuário desbloqueado.', 'info');
            } else {
                list.push(peerId);
                toast('Usuário bloqueado nas suas conversas.', 'warning');
            }
            this.prefs.blockedIds = list;
            this.savePrefs();
            this.renderAllMounts();
        },

        exportActiveThread() {
            const msgs = this.getMessagesForThread(this.activeThreadKey).filter(m => m.kind !== 'ai_local');
            const content = msgs.map(m => `[${new Date(m.ts || m.time || Date.now()).toLocaleString('pt-BR')}] ${m.author}: ${m.text || m.attachment?.name || ''}`).join('\n');
            const blob = new Blob([content || 'Sem mensagens.'], { type: 'text/plain;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `societe-${this.activeThreadKey.replace(/[^a-z0-9_-]+/gi, '_')}.txt`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
        },

        // ---------- RENDERIZAÇÃO UNIFICADA ----------
        statusDot(st) {
            if (st === 'online') return 'bg-emerald-500';
            if (st === 'away') return 'bg-amber-400';
            if (st === 'busy') return 'bg-rose-500';
            return 'bg-slate-400';
        },

        getThreadMeta(threadKey) {
            const parsed = this.parseThreadKey(threadKey);
            if (parsed.kind === 'room') {
                const r = this.getPublicRooms().find(x => x.id === parsed.id);
                return r || { id: parsed.id, kind: 'room', name: `#${parsed.id}`, desc: 'Sala pública · Filtro Família aplicado', icon: 'fa-hashtag', color: 'from-sky-500 to-teal-500' };
            }
            if (parsed.kind === 'bot') {
                return BOT_THREADS.find(b => b.id === parsed.id) || BOT_THREADS[0];
            }
            const peer = this.peers.get(parsed.id) || this.prefs.knownPeers[parsed.id] || { id: parsed.id, name: parsed.id, status: 'offline', subnick: 'DM Privada' };
            const isOnline = peer.updatedAt && (Date.now() - peer.updatedAt) < 95000 && peer.status !== 'offline';
            return {
                id: parsed.id,
                kind: 'dm',
                name: peer.name || 'Contato',
                desc: peer.subnick || (isOnline ? 'Online agora · DM Cifrada E2EE' : 'Offline · Mensagens salvas com E2EE'),
                status: isOnline ? (peer.status || 'online') : 'offline',
                avatar: peer.avatar || '',
                color: 'from-sky-500 to-cyan-600'
            };
        },

        buildDirectoryItems() {
            const me = this.me();
            const q = this.listSearch.trim().toLowerCase();
            const items = [];

            if (this.filterMode === 'all' || this.filterMode === 'rooms') {
                this.getPublicRooms().forEach(r => items.push({ key: `room:${r.id}`, ...r }));
            }
            if (this.filterMode === 'all' || this.filterMode === 'bots') {
                BOT_THREADS.forEach(b => items.push({ key: `bot:${b.id}`, ...b }));
            }
            if (this.filterMode === 'all' || this.filterMode === 'dms') {
                const seenIds = new Set();
                const pushPeer = (p) => {
                    if (!p?.id || p.id === me.id || seenIds.has(p.id) || this.isBlocked(p.id)) return;
                    seenIds.add(p.id);
                    const meta = this.getThreadMeta(`dm:${p.id}`);
                    items.push({ key: `dm:${p.id}`, ...meta });
                };
                this.peers.forEach(p => pushPeer(p));
                (window.AppState?.recentVisitors || []).forEach(v => {
                    if (v?.sub && !seenIds.has(v.sub)) {
                        pushPeer({ id: v.sub, name: v.name || 'Visitante', avatar: v.picture || '', status: 'away', subnick: 'Visitante recente', updatedAt: v.lastLogin || 0 });
                    }
                });
                Object.keys(this.dmThreads || {}).forEach(k => {
                    if (k.startsWith('dm:')) pushPeer({ id: k.slice(3), name: this.prefs.knownPeers[k.slice(3)]?.name || k.slice(3) });
                });
            }

            return items.filter(it => !q || String(it.name || '').toLowerCase().includes(q) || String(it.desc || '').toLowerCase().includes(q));
        },

        getActiveInput() {
            const mainVisible = !document.getElementById('chat-view')?.classList.contains('hidden');
            const pref = mainVisible ? 'main' : 'widget';
            return document.querySelector(`[data-messenger-mount="${pref}"] [data-msn-input]`)
                || document.querySelector('[data-messenger-mount] [data-msn-input]');
        },

        renderMountSkeleton(mountEl, mountId) {
            const me = this.me();
            mountEl.innerHTML = `
                <div data-messenger-mount="${mountId}" class="msn-unified-root rounded-3xl border border-slate-200/80 dark:border-slate-700/80 overflow-hidden bg-white dark:bg-slate-900 shadow-sm flex flex-col ${mountId === 'main' ? 'h-[74vh] min-h-[520px]' : 'min-h-[440px] max-h-[600px]'}">
                    <!-- Top Status Bar (MSN/ICQ Profile + Presence) -->
                    <div class="px-3.5 py-2.5 bg-gradient-to-r from-sky-600 via-teal-600 to-emerald-600 text-white flex flex-wrap items-center justify-between gap-2 shrink-0">
                        <div class="flex items-center gap-2 min-w-0">
                            <span class="w-7 h-7 rounded-xl bg-white/20 flex items-center justify-center text-xs font-extrabold shrink-0"><i class="fas fa-comments"></i></span>
                            <div class="min-w-0">
                                <div class="text-xs sm:text-sm font-extrabold truncate flex items-center gap-1.5">
                                    <span>Société Messenger</span>
                                    <span class="px-1.5 py-0.5 rounded-md bg-white/20 text-[9px] font-bold">E2EE + P2P</span>
                                </div>
                                <div class="text-[10px] text-white/80 truncate">${esc(me.name)} · ID: <span class="font-mono">${esc(me.id)}</span></div>
                            </div>
                        </div>
                        <div class="flex items-center gap-1.5 flex-wrap">
                            <select data-msn-status aria-label="Status de presença" class="px-2 py-1 rounded-lg bg-white/20 text-white text-[11px] font-bold focus:outline-none cursor-pointer">
                                <option value="online" class="text-slate-900" ${this.prefs.myStatus === 'online' ? 'selected' : ''}>🟢 Online</option>
                                <option value="away" class="text-slate-900" ${this.prefs.myStatus === 'away' ? 'selected' : ''}>🟡 Ausente</option>
                                <option value="busy" class="text-slate-900" ${this.prefs.myStatus === 'busy' ? 'selected' : ''}>🔴 Ocupado</option>
                                <option value="offline" class="text-slate-900" ${this.prefs.myStatus === 'offline' ? 'selected' : ''}>⚪ Invisível</option>
                            </select>
                            <input data-msn-subnick type="text" maxlength="60" value="${esc(this.prefs.mySubnick || '')}" placeholder="Seu subnick..." class="hidden sm:block w-36 px-2 py-1 rounded-lg bg-white/20 placeholder-white/75 text-white text-[11px] focus:outline-none">
                            <button type="button" data-msn-mute title="Silenciar/Ativar sons" class="w-7 h-7 rounded-lg bg-white/20 hover:bg-white/30 flex items-center justify-center text-xs transition">
                                <i class="fas ${this.prefs.muted ? 'fa-volume-mute text-rose-200' : 'fa-volume-up text-emerald-200'}"></i>
                            </button>
                        </div>
                    </div>

                    <!-- Master-Detail Body -->
                    <div class="flex-1 min-h-0 flex relative overflow-hidden">
                        <!-- Coluna Esquerda: Lista de Salas, DMs e Bots -->
                        <aside data-msn-sidebar class="flex-col min-h-0 border-r border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 shrink-0 ${mountId === 'main' ? 'w-full md:w-72 lg:w-80' : 'w-full'}">
                            <div class="p-2.5 border-b border-slate-200/80 dark:border-slate-800 space-y-2 shrink-0">
                                <div class="flex items-center gap-1.5">
                                    <div class="relative flex-1 min-w-0">
                                        <i class="fas fa-search absolute left-2.5 top-1/2 -translate-y-1/2 text-[10px] text-slate-400"></i>
                                        <input data-msn-search type="search" value="${esc(this.listSearch)}" placeholder="Buscar sala ou contato..." class="w-full pl-7 pr-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs focus:outline-none">
                                    </div>
                                    <button type="button" data-msn-add-dm title="Nova DM privada por ID/e-mail" class="w-8 h-8 rounded-xl bg-emerald-600/15 hover:bg-emerald-600 text-emerald-700 dark:text-emerald-300 hover:text-white flex items-center justify-center text-xs transition shrink-0">
                                        <i class="fas fa-user-plus"></i>
                                    </button>
                                    <button type="button" data-msn-new-room title="Criar/Entrar em Sala Personalizada" class="w-8 h-8 rounded-xl bg-sky-600/15 hover:bg-sky-600 text-sky-700 dark:text-sky-300 hover:text-white flex items-center justify-center text-xs transition shrink-0">
                                        <i class="fas fa-plus"></i>
                                    </button>
                                </div>
                                <div class="flex items-center gap-1 overflow-x-auto no-scrollbar" data-msn-filters></div>
                            </div>
                            <div data-msn-contacts class="flex-1 min-h-0 overflow-y-auto p-2 space-y-1"></div>
                        </aside>

                        <!-- Coluna Direita: Conversa Ativa -->
                        <div data-msn-pane class="flex-1 min-w-0 min-h-0 flex-col bg-white dark:bg-slate-900">
                            <!-- Thread Header -->
                            <div data-msn-thread-header class="px-3 py-2 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0 bg-white/95 dark:bg-slate-900/95"></div>

                            <!-- Barra de Busca na Conversa (oculta por padrão) -->
                            <div data-msn-msg-search-bar class="hidden px-3 py-1.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 flex items-center gap-2 shrink-0">
                                <i class="fas fa-search text-[11px] text-slate-400"></i>
                                <input data-msn-msg-search type="search" value="${esc(this.msgSearch)}" placeholder="Filtrar mensagens desta conversa..." class="flex-1 bg-transparent text-xs focus:outline-none">
                                <button type="button" data-msn-msg-search-close class="text-[11px] text-slate-400 hover:text-slate-700"><i class="fas fa-times"></i></button>
                            </div>

                            <!-- Mensagens -->
                            <div data-msn-messages class="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-2.5 bg-slate-50/50 dark:bg-slate-950/35"></div>

                            <!-- Barra de Gravação de Áudio / Reply / Edição -->
                            <div data-msn-composer-extras class="shrink-0"></div>
                            <div data-msn-rec-bar class="hidden px-3 py-2 bg-rose-500/10 border-t border-rose-500/20 flex items-center justify-between gap-2 text-xs shrink-0">
                                <span class="flex items-center gap-2 font-bold text-rose-600 dark:text-rose-400">
                                    <span class="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse"></span>
                                    <span>Gravando áudio... <span data-msn-rec-timer class="font-mono">00:00</span></span>
                                </span>
                                <div class="flex items-center gap-1.5">
                                    <button type="button" data-msn-rec-cancel class="px-2.5 py-1 rounded-lg bg-slate-200 dark:bg-slate-700 text-[11px] font-bold">Cancelar</button>
                                    <button type="button" data-msn-rec-send class="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold">Enviar Áudio</button>
                                </div>
                            </div>

                            <!-- Emoticons + Emojis -->
                            <div data-msn-emo-bar class="hidden px-3 py-1.5 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-1 bg-white dark:bg-slate-900 shrink-0">
                                ${EMOTICONS.map(e => `<button type="button" data-msn-emo="${esc(e.code)}" class="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-xs">${e.glyph} <span class="text-[10px] text-slate-400">${esc(e.code)}</span></button>`).join('')}
                                <span class="mx-1 text-slate-300">|</span>
                                ${MODERN_EMOJIS.map(g => `<button type="button" data-msn-emo="${g}" class="px-1 py-0.5 rounded hover:scale-110 transition text-sm">${g}</button>`).join('')}
                            </div>

                            <!-- Lock ou Composer -->
                            <div data-msn-footer class="shrink-0 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                                <form data-msn-form class="p-2.5 flex items-center gap-1.5">
                                    <input type="file" data-msn-file-input class="hidden" accept="image/*,audio/*,.pdf,.txt,.json,.zip">
                                    <button type="button" data-msn-emo-toggle title="Emoticons & Emojis" class="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs flex items-center justify-center shrink-0">😊</button>
                                    <button type="button" data-msn-attach title="Enviar Imagem ou Arquivo" class="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 text-xs flex items-center justify-center shrink-0"><i class="fas fa-paperclip"></i></button>
                                    <button type="button" data-msn-rec-btn title="Gravar Mensagem de Voz" class="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 text-xs flex items-center justify-center shrink-0"><i class="fas fa-microphone"></i></button>
                                    <button type="button" data-msn-nudge title="Chamar atenção (Nudge)" class="px-2 h-8 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 text-[11px] font-bold shrink-0">⚡</button>
                                    <input data-msn-input type="text" maxlength="500" placeholder="Mensagem, /resumir ou /ia ..." class="flex-1 min-w-0 px-3 py-2 rounded-2xl bg-slate-100 dark:bg-slate-800 text-xs sm:text-sm focus:outline-none accent-ring">
                                    <button type="button" data-msn-ai title="Sugerir ou melhorar com IA Local" class="px-2.5 h-8 rounded-xl bg-violet-600/15 hover:bg-violet-600 text-violet-600 dark:text-violet-300 hover:text-white text-[11px] font-bold flex items-center gap-1 transition shrink-0">
                                        <i class="fas fa-sparkles text-[10px]"></i><span class="hidden sm:inline">IA</span>
                                    </button>
                                    <button type="submit" class="px-3.5 h-8 rounded-2xl accent-bg text-white text-xs font-bold hover:brightness-110 transition shrink-0">Enviar</button>
                                </form>
                                <div data-msn-login-lock class="hidden px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                                    <span class="text-slate-500 dark:text-slate-400 flex items-center gap-2"><i class="fas fa-lock text-amber-500"></i> Entre com Google para enviar mensagens em salas públicas.</span>
                                    <button type="button" data-msn-login-btn class="px-3 py-1.5 rounded-xl accent-bg text-white text-xs font-bold">Entrar com Google</button>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            `;
            this.bindMountEvents(mountEl, mountId);
        },

        renderMount(mountId) {
            const host = document.getElementById(mountId === 'main' ? 'chat-unified-host' : 'msn-unified-host');
            if (!host) return;
            if (!host.querySelector(`[data-messenger-mount="${mountId}"]`)) {
                this.renderMountSkeleton(host, mountId);
            }
            const root = host.querySelector(`[data-messenger-mount="${mountId}"]`);
            if (!root) return;

            const st = this.mountState[mountId] || { mobileView: 'list' };
            const sidebar = root.querySelector('[data-msn-sidebar]');
            const pane = root.querySelector('[data-msn-pane]');
            const isMobileOrWidget = mountId === 'widget' || window.innerWidth < 768;

            if (isMobileOrWidget) {
                if (st.mobileView === 'list') {
                    sidebar.classList.remove('hidden'); sidebar.classList.add('flex');
                    pane.classList.add('hidden'); pane.classList.remove('flex');
                } else {
                    sidebar.classList.add('hidden'); sidebar.classList.remove('flex');
                    pane.classList.remove('hidden'); pane.classList.add('flex');
                }
            } else {
                sidebar.classList.remove('hidden'); sidebar.classList.add('flex');
                pane.classList.remove('hidden'); pane.classList.add('flex');
            }

            this.renderFiltersInto(root);
            this.renderContactsInto(root);
            this.renderHeaderInto(root, mountId);
            this.renderMessagesInto(root);
            this.renderComposerExtrasInto(root);
            this.syncLockForMount(root);
        },

        renderAllMounts() {
            this.renderMount('main');
            this.renderMount('widget');
            this.updateGlobalUnreadBadges();
        },

        renderContactsOnly() {
            document.querySelectorAll('[data-messenger-mount]').forEach(root => {
                this.renderFiltersInto(root);
                this.renderContactsInto(root);
            });
        },

        renderMessagesOnly() {
            document.querySelectorAll('[data-messenger-mount]').forEach(root => {
                this.renderMessagesInto(root);
            });
        },

        renderHeaderStatusOnly() {
            document.querySelectorAll('[data-messenger-mount]').forEach(root => {
                const mountId = root.dataset.messengerMount;
                this.renderHeaderInto(root, mountId);
            });
        },

        renderComposerExtras() {
            document.querySelectorAll('[data-messenger-mount]').forEach(root => {
                this.renderComposerExtrasInto(root);
            });
        },

        syncLockForMount(root) {
            const parsed = this.parseThreadKey(this.activeThreadKey);
            const logged = Boolean(window.GoogleAuth?.isLoggedIn?.());
            const locked = parsed.kind === 'room' && !logged;
            root.querySelector('[data-msn-form]')?.classList.toggle('hidden', locked);
            root.querySelector('[data-msn-login-lock]')?.classList.toggle('hidden', !locked);
        },

        renderFiltersInto(root) {
            const box = root.querySelector('[data-msn-filters]');
            if (!box) return;
            const tabs = [
                { id: 'all', label: 'Tudo' },
                { id: 'rooms', label: 'Salas' },
                { id: 'dms', label: 'DMs' },
                { id: 'bots', label: 'Bots/IA' }
            ];
            box.innerHTML = tabs.map(t => {
                const active = this.filterMode === t.id;
                return `<button type="button" data-msn-filter="${t.id}" class="px-2 py-1 rounded-lg text-[10px] font-bold transition shrink-0 ${active ? 'accent-bg text-white' : 'bg-white dark:bg-slate-900 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200/70 dark:border-slate-700'}">${t.label}</button>`;
            }).join('');
        },

        renderContactsInto(root) {
            const box = root.querySelector('[data-msn-contacts]');
            if (!box) return;
            const items = this.buildDirectoryItems();
            if (!items.length) {
                box.innerHTML = `<div class="py-6 px-3 text-center text-[11px] text-slate-400">Nenhuma conversa encontrada.<br>Crie uma sala no <b>+</b> acima.</div>`;
                return;
            }
            box.innerHTML = items.map(c => {
                const active = c.key === this.activeThreadKey;
                const unread = this.getThreadUnreadCount(c.key);
                const msgs = this.getMessagesForThread(c.key);
                const last = msgs[msgs.length - 1];
                const preview = last ? (last.text || last.attachment?.name || 'Anexo') : c.desc;
                const badge = unread > 0 ? `<span class="px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[9px] font-extrabold shrink-0">${unread > 99 ? '99+' : unread}</span>` : '';
                const avatarHtml = c.avatar
                    ? `<img src="${esc(c.avatar)}" alt="" class="w-8 h-8 rounded-xl object-cover shrink-0">`
                    : `<span class="w-8 h-8 rounded-xl bg-gradient-to-br ${c.color || 'from-sky-500 to-teal-500'} text-white flex items-center justify-center text-xs shrink-0"><i class="fas ${c.icon || 'fa-user'}"></i></span>`;
                const dot = c.kind === 'dm' || c.kind === 'bot'
                    ? `<span class="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-white dark:border-slate-900 ${this.statusDot(c.status)}"></span>`
                    : '';
                return `
                    <button type="button" data-msn-thread="${esc(c.key)}"
                            class="w-full p-2 rounded-2xl flex items-center gap-2.5 text-left transition ${active ? 'bg-sky-500/15 border border-sky-500/35' : 'hover:bg-white dark:hover:bg-slate-800/80 border border-transparent'}">
                        <span class="relative shrink-0">${avatarHtml}${dot}</span>
                        <span class="min-w-0 flex-1">
                            <span class="flex items-center justify-between gap-1">
                                <span class="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">${esc(c.name)}</span>
                                ${badge}
                            </span>
                            <span class="block text-[10px] text-slate-400 truncate">${esc(preview)}</span>
                        </span>
                    </button>
                `;
            }).join('');
        },

        renderHeaderInto(root, mountId) {
            const hdr = root.querySelector('[data-msn-thread-header]');
            if (!hdr) return;
            const meta = this.getThreadMeta(this.activeThreadKey);
            const parsed = this.parseThreadKey(this.activeThreadKey);
            const typingUsers = Object.values(this.typingMap[this.activeThreadKey] || {}).filter(t => Date.now() - t.ts < 3800);
            const typingLabel = typingUsers.length
                ? `<span class="text-emerald-600 dark:text-emerald-400 font-bold animate-pulse">${esc(typingUsers[0].name)} está digitando...</span>`
                : esc(meta.desc);

            const isBlocked = parsed.kind === 'dm' && this.isBlocked(parsed.id);
            hdr.innerHTML = `
                <div class="flex items-center gap-2 min-w-0">
                    <button type="button" data-msn-back class="${mountId === 'main' ? 'md:hidden' : ''} w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-xs shrink-0" title="Voltar para conversas">
                        <i class="fas fa-arrow-left"></i>
                    </button>
                    <div class="min-w-0">
                        <div class="flex items-center gap-1.5">
                            <span class="font-extrabold text-xs sm:text-sm truncate">${esc(meta.name)}</span>
                            ${parsed.kind === 'dm' ? '<span title="Mensagens cifradas de ponta a ponta (AES-GCM)" class="text-[10px] text-emerald-600 dark:text-emerald-400"><i class="fas fa-lock"></i></span>' : ''}
                            ${parsed.kind === 'room' && window.AppState?.familyFilterEnabled ? '<span title="Filtro Família ativo" class="px-1.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[9px] font-bold">Família</span>' : ''}
                        </div>
                        <div class="text-[10px] text-slate-400 truncate">${typingLabel}</div>
                    </div>
                </div>
                <div class="flex items-center gap-1 shrink-0">
                    <button type="button" data-msn-summarize title="Resumir conversa com IA (/resumir)" class="px-2 py-1 rounded-lg bg-violet-500/10 hover:bg-violet-500/20 text-violet-600 dark:text-violet-300 text-[10px] font-bold">✨ Resumir</button>
                    <button type="button" data-msn-msg-search-toggle title="Buscar na conversa" class="w-7 h-7 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 text-xs flex items-center justify-center"><i class="fas fa-search"></i></button>
                    <button type="button" data-msn-export title="Exportar histórico (.txt)" class="w-7 h-7 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 text-xs flex items-center justify-center"><i class="fas fa-download"></i></button>
                    ${parsed.kind === 'dm' ? `<button type="button" data-msn-block="${esc(parsed.id)}" title="${isBlocked ? 'Desbloquear' : 'Bloquear contato'}" class="w-7 h-7 rounded-lg hover:bg-rose-500/10 text-rose-500 text-xs flex items-center justify-center"><i class="fas ${isBlocked ? 'fa-user-check' : 'fa-ban'}"></i></button>` : ''}
                </div>
            `;
        },

        renderComposerExtrasInto(root) {
            const box = root.querySelector('[data-msn-composer-extras]');
            if (!box) return;
            if (this.editingMsgId) {
                box.innerHTML = `
                    <div class="px-3 py-1.5 bg-amber-500/10 border-t border-amber-500/20 flex items-center justify-between gap-2 text-[11px]">
                        <span class="font-bold text-amber-700 dark:text-amber-300 truncate"><i class="fas fa-pen mr-1"></i> Editando mensagem...</span>
                        <button type="button" data-msn-cancel-extra class="text-slate-500 hover:text-slate-800 font-bold">Cancelar</button>
                    </div>`;
            } else if (this.replyTo) {
                box.innerHTML = `
                    <div class="px-3 py-1.5 bg-sky-500/10 border-t border-sky-500/20 flex items-center justify-between gap-2 text-[11px]">
                        <span class="truncate"><b class="text-sky-600 dark:text-sky-300">Respondendo a ${esc(this.replyTo.author)}:</b> ${esc(this.replyTo.text)}</span>
                        <button type="button" data-msn-cancel-extra class="text-slate-500 hover:text-slate-800 font-bold shrink-0"><i class="fas fa-times"></i></button>
                    </div>`;
            } else {
                box.innerHTML = '';
            }
        },

        renderMessagesInto(root) {
            const box = root.querySelector('[data-msn-messages]');
            if (!box) return;
            const rawMsgs = this.getMessagesForThread(this.activeThreadKey);
            const { items: familyFiltered, hiddenCount } = this.applyFamilyFilterIfRoom(this.activeThreadKey, rawMsgs);

            const q = this.msgSearch.trim().toLowerCase();
            const list = q
                ? familyFiltered.filter(m => String(m.text || '').toLowerCase().includes(q) || String(m.author || '').toLowerCase().includes(q))
                : familyFiltered;

            const me = this.me();
            if (!list.length) {
                box.innerHTML = `
                    <div class="py-10 text-center text-xs text-slate-400 space-y-1">
                        <div>Nenhuma mensagem visível ainda nesta conversa.</div>
                        ${hiddenCount > 0 ? `<div class="text-[11px] text-amber-500 font-semibold">🛡️ ${hiddenCount} mensagem(ns) oculta(s) pelo Filtro Família.</div>` : '<div>Diga olá, envie uma imagem/áudio ou digite <b>/resumir</b> / <b>/ia</b>!</div>'}
                    </div>`;
                return;
            }

            const banner = hiddenCount > 0
                ? `<div class="text-center text-[10px] font-bold text-amber-600 dark:text-amber-400 bg-amber-500/10 py-1 px-2.5 rounded-xl">🛡️ ${hiddenCount} mensagem(ns) filtrada(s) pelo Filtro Família</div>`
                : '';

            const html = list.slice(-120).map(m => {
                if (m.type === 'nudge') {
                    return `<div data-msn-msg-id="${esc(m.id)}" class="text-center text-[11px] font-bold text-amber-600 dark:text-amber-400 bg-amber-500/10 py-1.5 px-3 rounded-xl">⚡ ${esc(m.author)} acabou de chamar a atenção!</div>`;
                }
                if (m.kind === 'ai_local') {
                    return `
                        <div class="p-3 rounded-2xl bg-violet-500/10 border border-violet-500/25 text-xs space-y-1">
                            <div class="font-extrabold text-violet-700 dark:text-violet-300 text-[11px]">${esc(m.author)}</div>
                            <div class="text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">${this.formatBodyHtml(m.text)}</div>
                        </div>`;
                }

                const mine = (m.authorId && m.authorId === me.id) || (!m.authorId && m.author === me.name && me.logged);
                const tsLabel = fmtRelTime(m.ts || m.time);
                const editedTag = m.editedAt ? ' <span class="opacity-70">(editada)</span>' : '';

                const replyHtml = m.replyTo
                    ? `<button type="button" data-msn-jump="${esc(m.replyTo.id)}" class="block w-full text-left mb-1.5 px-2.5 py-1 rounded-lg border-l-2 ${mine ? 'bg-white/15 border-white/60 text-white/90' : 'bg-slate-100 dark:bg-slate-700/60 border-sky-500 text-slate-600 dark:text-slate-300'} text-[10px] truncate"><b>${esc(m.replyTo.author)}:</b> ${esc(m.replyTo.text)}</button>`
                    : '';

                let attachHtml = '';
                if (m.attachment && m.attachment.url) {
                    if (m.attachment.kind === 'image') {
                        attachHtml = `<a href="${esc(m.attachment.url)}" target="_blank" rel="noopener noreferrer" class="block mt-1"><img src="${esc(m.attachment.url)}" alt="${esc(m.attachment.name || 'Imagem')}" class="max-h-52 rounded-xl object-cover border border-black/10"></a>`;
                    } else if (m.attachment.kind === 'audio') {
                        attachHtml = `<div class="mt-1"><audio controls preload="metadata" src="${esc(m.attachment.url)}" class="max-w-full h-9"></audio></div>`;
                    } else {
                        attachHtml = `<a href="${esc(m.attachment.url)}" download="${esc(m.attachment.name || 'arquivo')}" target="_blank" rel="noopener noreferrer" class="mt-1 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl ${mine ? 'bg-white/20 text-white' : 'bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200'} text-[11px] font-bold"><i class="fas fa-file-arrow-down"></i><span>${esc(m.attachment.name || 'Arquivo')}</span></a>`;
                    }
                }

                const reactEntries = Object.entries(m.reactions || {}).filter(([, arr]) => Array.isArray(arr) && arr.length > 0);
                const reactHtml = reactEntries.length
                    ? `<div class="flex flex-wrap gap-1 mt-1">${reactEntries.map(([emo, arr]) => {
                        const reacted = arr.includes(me.id);
                        return `<button type="button" data-msn-react="${esc(m.id)}|${esc(emo)}" class="px-1.5 py-0.5 rounded-full text-[10px] font-bold border ${reacted ? 'bg-sky-500/20 border-sky-500 text-sky-700 dark:text-sky-300' : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'}">${emo} ${arr.length}</button>`;
                    }).join('')}</div>`
                    : '';

                const canEdit = mine && !m.attachment && (Date.now() - (m.ts || m.time || 0)) < 15 * 60 * 1000;
                const dmActionBtn = (!mine && m.authorId && !String(m.authorId).startsWith('bot-'))
                    ? `<button type="button" data-msn-dm-user="${esc(m.authorId)}|${esc(m.author)}" title="Conversar no privado (DM)" class="hover:text-sky-600">DM</button>`
                    : '';

                return `
                    <div data-msn-msg-id="${esc(m.id)}" class="group flex flex-col ${mine ? 'items-end' : 'items-start'}">
                        <div class="text-[10px] font-bold text-slate-400 mb-0.5 flex items-center gap-1.5">
                            <span>${esc(m.author)} · ${tsLabel}${editedTag}</span>
                        </div>
                        <div class="max-w-[85%] px-3.5 py-2 rounded-2xl text-xs sm:text-sm leading-relaxed ${mine ? 'accent-bg text-white rounded-br-sm' : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 rounded-bl-sm'}">
                            ${replyHtml}
                            ${m.text ? `<div class="chat-msg-text break-words">${this.formatBodyHtml(m.text)}</div>` : ''}
                            ${attachHtml}
                        </div>
                        ${reactHtml}
                        <div class="flex items-center gap-2 mt-0.5 text-[10px] text-slate-400 opacity-80 sm:opacity-0 sm:group-hover:opacity-100 transition">
                            ${REACTION_CHOICES.map(em => `<button type="button" data-msn-react="${esc(m.id)}|${em}" class="hover:scale-125 transition">${em}</button>`).join('')}
                            <button type="button" data-msn-reply="${esc(m.id)}" class="hover:text-sky-600 font-semibold">Responder</button>
                            ${dmActionBtn}
                            ${canEdit ? `<button type="button" data-msn-edit="${esc(m.id)}" class="hover:text-amber-600 font-semibold">Editar</button>` : ''}
                            ${mine ? `<button type="button" data-msn-del="${esc(m.id)}" class="hover:text-rose-600 font-semibold">Apagar</button>` : ''}
                        </div>
                    </div>
                `;
            }).join('');

            box.innerHTML = banner + html;
            box.scrollTop = box.scrollHeight;
        },

        // ---------- EVENTOS POR HOST ----------
        bindMountEvents(root, mountId) {
            if (root.dataset.msnBound === '1') return;
            root.dataset.msnBound = '1';

            root.addEventListener('click', (e) => {
                const filterBtn = e.target.closest('[data-msn-filter]');
                if (filterBtn) {
                    this.filterMode = filterBtn.dataset.msnFilter || 'all';
                    this.renderContactsOnly();
                    return;
                }
                const threadBtn = e.target.closest('[data-msn-thread]');
                if (threadBtn) {
                    this.selectThread(threadBtn.dataset.msnThread, mountId);
                    return;
                }
                if (e.target.closest('[data-msn-back]')) {
                    this.backToList(mountId);
                    return;
                }
                if (e.target.closest('[data-msn-new-room]')) {
                    const name = window.prompt('Nome da nova sala pública (ex.: devops, linux, musica):');
                    if (name) this.createCustomRoom(name);
                    return;
                }
                if (e.target.closest('[data-msn-add-dm]')) {
                    const targetId = window.prompt(`Informe o ID ou e-mail do usuário para DM (seu ID: ${this.me().id}):`);
                    if (targetId && targetId.trim()) {
                        this.startDmWithPeer(targetId.trim(), targetId.trim(), mountId);
                    }
                    return;
                }
                if (e.target.closest('[data-msn-mute]')) {
                    this.prefs.muted = !this.prefs.muted;
                    this.savePrefs();
                    document.querySelectorAll('[data-msn-mute] i').forEach(ic => {
                        ic.className = `fas ${this.prefs.muted ? 'fa-volume-mute text-rose-200' : 'fa-volume-up text-emerald-200'}`;
                    });
                    return;
                }
                if (e.target.closest('[data-msn-emo-toggle]')) {
                    root.querySelector('[data-msn-emo-bar]')?.classList.toggle('hidden');
                    return;
                }
                const emoBtn = e.target.closest('[data-msn-emo]');
                if (emoBtn) {
                    const inp = root.querySelector('[data-msn-input]');
                    if (inp) {
                        inp.value = `${inp.value} ${emoBtn.dataset.msnEmo}`.trimStart();
                        inp.focus();
                    }
                    return;
                }
                if (e.target.closest('[data-msn-attach]')) {
                    root.querySelector('[data-msn-file-input]')?.click();
                    return;
                }
                if (e.target.closest('[data-msn-rec-btn]') || e.target.closest('[data-msn-rec-send]')) {
                    this.toggleVoiceRecord();
                    return;
                }
                if (e.target.closest('[data-msn-rec-cancel]')) {
                    this.cancelVoiceRecord();
                    return;
                }
                if (e.target.closest('[data-msn-nudge]')) {
                    this.triggerNudge();
                    return;
                }
                if (e.target.closest('[data-msn-ai]')) {
                    this.openAiAssistForInput(mountId);
                    return;
                }
                if (e.target.closest('[data-msn-summarize]')) {
                    this.runAiSummarize(this.activeThreadKey);
                    return;
                }
                if (e.target.closest('[data-msn-msg-search-toggle]')) {
                    this.showMsgSearch = !this.showMsgSearch;
                    root.querySelector('[data-msn-msg-search-bar]')?.classList.toggle('hidden', !this.showMsgSearch);
                    if (this.showMsgSearch) root.querySelector('[data-msn-msg-search]')?.focus();
                    return;
                }
                if (e.target.closest('[data-msn-msg-search-close]')) {
                    this.showMsgSearch = false;
                    this.msgSearch = '';
                    root.querySelector('[data-msn-msg-search-bar]')?.classList.add('hidden');
                    this.renderMessagesOnly();
                    return;
                }
                if (e.target.closest('[data-msn-export]')) {
                    this.exportActiveThread();
                    return;
                }
                const blockBtn = e.target.closest('[data-msn-block]');
                if (blockBtn) {
                    this.toggleBlockPeer(blockBtn.dataset.msnBlock);
                    return;
                }
                if (e.target.closest('[data-msn-login-btn]')) {
                    window.GoogleAuth?.openLoginModal?.('Entre com o Google para conversar nas salas da comunidade.');
                    return;
                }
                if (e.target.closest('[data-msn-cancel-extra]')) {
                    this.replyTo = null;
                    this.editingMsgId = null;
                    this.renderComposerExtras();
                    return;
                }
                const reactBtn = e.target.closest('[data-msn-react]');
                if (reactBtn) {
                    const [mid, emo] = reactBtn.dataset.msnReact.split('|');
                    if (mid && emo) this.toggleReaction(this.activeThreadKey, mid, emo);
                    return;
                }
                const replyBtn = e.target.closest('[data-msn-reply]');
                if (replyBtn) {
                    const target = this.getMessagesForThread(this.activeThreadKey).find(m => m.id === replyBtn.dataset.msnReply);
                    if (target) {
                        this.replyTo = { id: target.id, author: target.author, text: (target.text || target.attachment?.name || 'Mídia').slice(0, 80) };
                        this.editingMsgId = null;
                        this.renderComposerExtras();
                        root.querySelector('[data-msn-input]')?.focus();
                    }
                    return;
                }
                const editBtn = e.target.closest('[data-msn-edit]');
                if (editBtn) {
                    const target = this.getMessagesForThread(this.activeThreadKey).find(m => m.id === editBtn.dataset.msnEdit);
                    if (target) {
                        this.editingMsgId = target.id;
                        this.replyTo = null;
                        this.renderComposerExtras();
                        const inp = root.querySelector('[data-msn-input]');
                        if (inp) { inp.value = target.text || ''; inp.focus(); }
                    }
                    return;
                }
                const delBtn = e.target.closest('[data-msn-del]');
                if (delBtn) {
                    this.deleteMessage(this.activeThreadKey, delBtn.dataset.msnDel);
                    return;
                }
                const dmUserBtn = e.target.closest('[data-msn-dm-user]');
                if (dmUserBtn) {
                    const [uid, uname] = dmUserBtn.dataset.msnDmUser.split('|');
                    this.startDmWithPeer(uid, uname);
                    return;
                }
                const jumpBtn = e.target.closest('[data-msn-jump]');
                if (jumpBtn) {
                    const targetEl = root.querySelector(`[data-msn-msg-id="${CSS.escape(jumpBtn.dataset.msnJump)}"]`);
                    targetEl?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                }
            });

            root.addEventListener('input', (e) => {
                if (e.target.matches('[data-msn-search]')) {
                    this.listSearch = e.target.value || '';
                    this.renderContactsOnly();
                } else if (e.target.matches('[data-msn-msg-search]')) {
                    this.msgSearch = e.target.value || '';
                    this.renderMessagesOnly();
                } else if (e.target.matches('[data-msn-input]')) {
                    if (e.target.value.trim()) this.sendTypingPing();
                }
            });

            root.addEventListener('change', (e) => {
                if (e.target.matches('[data-msn-status]')) {
                    this.prefs.myStatus = e.target.value || 'online';
                    this.savePrefs();
                    this.publishPresence();
                } else if (e.target.matches('[data-msn-subnick]')) {
                    this.prefs.mySubnick = e.target.value || '';
                    this.savePrefs();
                    this.publishPresence();
                } else if (e.target.matches('[data-msn-file-input]')) {
                    const file = e.target.files?.[0];
                    if (file) this.handleFileSelection(file);
                    e.target.value = '';
                }
            });

            root.addEventListener('submit', async (e) => {
                if (!e.target.matches('[data-msn-form]')) return;
                e.preventDefault();
                const inp = root.querySelector('[data-msn-input]');
                if (!inp) return;
                const val = inp.value;
                inp.value = '';
                await this.sendMessage({ rawText: val, type: 'msg' });
            });
        },

        // ---------- COMPATIBILIDADE RETROATIVA (initChatRoom / renderMessages / AppWindowManager) ----------
        renderMessages() {
            this.renderAllMounts();
        },

        openRoom(roomName = 'geral') {
            this.selectThread(`room:${roomName || 'geral'}`);
        },

        init() {
            if (this.initialized) return;
            this.initialized = true;
            this.loadStorage();

            if (window.AppState?.chatRoom) {
                this.activeThreadKey = `room:${window.AppState.chatRoom}`;
            }

            try {
                this.bc = new BroadcastChannel('societe_messenger_bc_v2');
                this.bc.onmessage = (ev) => {
                    const d = ev.data || {};
                    const myId = this.me().id;
                    if (d.kind === 'pub' && d.roomId && d.msg) {
                        this.upsertPublicMessage(d.roomId, d.msg, true);
                    } else if (d.kind === 'dm' && d.msg) {
                        let targetKey = d.threadKey || '';
                        if (d.fromId && d.toId) {
                            if (d.toId === myId && d.fromId !== myId) targetKey = `dm:${d.fromId}`;
                            else if (d.fromId === myId && d.toId !== myId) targetKey = `dm:${d.toId}`;
                            else return;
                        }
                        if (targetKey) this.upsertDmMessage(targetKey, d.msg, true);
                    } else if (d.kind === 'presence' && d.data?.id) {
                        this.peers.set(d.data.id, d.data);
                        if (d.data.id !== myId) this.subscribeThread(`dm:${d.data.id}`);
                        this.renderContactsOnly();
                    } else if (d.kind === 'typing' && d.threadKey && d.userId) {
                        this.handleTypingSignal(d.threadKey, d.userId, d.name, d.ts);
                    }
                };
            } catch (_) {}

            const gun = this.getGun();
            if (gun) {
                gun.get(GUN_ROOT).get('messenger_presence_v1').map().on((node, id) => {
                    if (!node || !node.name || !id) return;
                    if (Date.now() - (Number(node.updatedAt) || 0) < 24 * 3600 * 1000) {
                        this.peers.set(id, {
                            id,
                            name: node.name,
                            avatar: node.avatar || '',
                            status: node.status || 'online',
                            subnick: node.subnick || '',
                            updatedAt: Number(node.updatedAt) || Date.now()
                        });
                        if (id !== this.me().id) this.subscribeThread(`dm:${id}`);
                        this.renderContactsOnly();
                    }
                });
            }

            // Pré-inscreve todas as salas públicas, DMs salvas e visitantes recentes para badge de não-lidas em tempo real
            this.getPublicRooms().forEach(r => this.subscribeThread(`room:${r.id}`));
            Object.keys(this.dmThreads || {}).forEach(k => this.subscribeThread(k));
            (window.AppState?.recentVisitors || []).forEach(v => {
                if (v?.sub && v.sub !== this.me().id) this.subscribeThread(`dm:${v.sub}`);
            });

            this.publishPresence();
            this.pollCloudLobby(true).catch(() => {});

            this.presenceTimer = setInterval(() => {
                if (!document.hidden) this.publishPresence();
            }, 25000);

            this.cloudPollTimer = setInterval(() => {
                if (document.hidden) return;
                this.cloudPollTick++;
                this.pollCloudLobby(false).catch(() => {});
                const parsed = this.parseThreadKey(this.activeThreadKey);
                if (parsed.kind === 'dm' && this.cloudPollTick % 2 === 0) {
                    this.pullDmFromCloud(parsed.id).catch(() => {});
                }
            }, 2500);

            this.typingPruneTimer = setInterval(() => {
                let changed = false;
                const now = Date.now();
                Object.entries(this.typingMap).forEach(([tk, users]) => {
                    Object.entries(users).forEach(([uid, info]) => {
                        if (now - info.ts >= 3800) {
                            delete users[uid];
                            if (tk === this.activeThreadKey) changed = true;
                        }
                    });
                });
                if (changed) this.renderHeaderStatusOnly();
            }, 1500);

            window.addEventListener('resize', () => {
                if (this._resizeTick) clearTimeout(this._resizeTick);
                this._resizeTick = setTimeout(() => this.renderAllMounts(), 120);
            });

            this.renderAllMounts();
        }
    };

    window.SocieteMessenger = SocieteMessenger;
    window.MessengerApp = SocieteMessenger;

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => SocieteMessenger.init());
    } else {
        SocieteMessenger.init();
    }
})();
