/* =====================================================================
 * SOCIÉTÉ SYNC — SINCRONIZAÇÃO CONTÍNUA INSPIRADA NO SYNCTHING
 *  - Identidade por Device ID + Nome do Dispositivo
 *  - Pastas sincronizáveis por App (Kanban, Notas, Despesas, Office, IPAM,
 *    Incidentes, Radares, Whiteboard, Pomodoro, IA Local, Janelas)
 *  - Indexação contínua por hash SHA-256 + Revisão + Relógio de Modificação
 *  - Política anti-perda .sync-conflict (preserva cópia em conflito simultâneo)
 *  - 4 Transportes integrados sem adicionar rotas serverless:
 *      1. Tempo real multi-aba (BroadcastChannel)
 *      2. Pasta Local Real (File System Access API — compatível com Syncthing Desktop)
 *      3. P2P Direto entre Dispositivos (WebRTC DataChannel + Token/QR)
 *      4. Google Drive Privado + Cofre .societe-sync.json (com AES-256-GCM opcional)
 * ===================================================================== */
(function () {
    'use strict';

    const META_STORAGE_KEY = 'societe_sync_meta_v1';
    const CONFLICTS_STORAGE_KEY = 'societe_sync_conflicts_v1';
    const IDB_NAME = 'societe_sync_idb_v1';
    const IDB_STORE = 'handles';
    const CHANNEL_NAME = 'societe_syncthing_v1';

    const esc = (v) => (typeof window.escapeHtml === 'function'
        ? window.escapeHtml(String(v ?? ''))
        : String(v ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;'));

    const notify = (msg, type = 'info') => {
        if (typeof window.showToast === 'function') window.showToast(msg, type);
    };

    const FOLDER_CATALOG = [
        {
            id: 'kanban',
            name: 'Kanban & Tarefas',
            cat: 'Produtividade',
            icon: 'fa-columns',
            storageKeys: ['societe_kanban_v1'],
            btnSelector: '#kb-export-btn',
            refresh: () => { try { if (window.KanbanApp) { window.KanbanApp.load?.(); window.KanbanApp.render?.(); } } catch (_) {} }
        },
        {
            id: 'notes',
            name: 'Notas & Markdown',
            cat: 'Produtividade',
            icon: 'fa-note-sticky',
            storageKeys: ['societe_notes_v1'],
            btnSelector: '#locamo-export-json-btn',
            refresh: () => { try { if (window.LocamoNotesApp) { window.LocamoNotesApp.load?.(); window.LocamoNotesApp.render?.(); } } catch (_) {} }
        },
        {
            id: 'expenses',
            name: 'Finanças & Despesas',
            cat: 'Finanças',
            icon: 'fa-wallet',
            storageKeys: ['societe_expenses_v1'],
            btnSelector: '#exp-export-json-btn',
            refresh: () => { try { if (window.ExpenseTrackerApp) { window.ExpenseTrackerApp.load?.(); window.ExpenseTrackerApp.render?.(); } } catch (_) {} }
        },
        {
            id: 'gubbins',
            name: 'Inventário & Listas (Gubbins)',
            cat: 'Produtividade',
            icon: 'fa-boxes-stacked',
            storageKeys: ['societe_gubbins_v1'],
            btnSelector: '#gub-export-json-btn',
            refresh: () => { try { if (window.GubbinsAssetsApp) { window.GubbinsAssetsApp.load?.(); window.GubbinsAssetsApp.render?.(); } } catch (_) {} }
        },
        {
            id: 'office_sheets',
            name: 'Planilhas Office',
            cat: 'Office',
            icon: 'fa-table',
            storageKeys: ['societe_office_sheets_v1'],
            btnSelector: '#off-sheet-xlsx-btn',
            refresh: () => { try { if (window.OfficeProApp) { window.OfficeProApp.loadState?.(); window.OfficeProApp.renderSpreadsheet?.(); } } catch (_) {} }
        },
        {
            id: 'office_doc',
            name: 'Documentos A4 Office',
            cat: 'Office',
            icon: 'fa-file-word',
            storageKeys: ['societe_office_doc_v1'],
            btnSelector: '#off-doc-docx-btn',
            refresh: () => { try { if (window.OfficeProApp) { window.OfficeProApp.loadState?.(); window.OfficeProApp.renderDocEditor?.(); } } catch (_) {} }
        },
        {
            id: 'ipam',
            name: 'IPAM & Sub-redes',
            cat: 'Redes & Ops',
            icon: 'fa-network-wired',
            storageKeys: ['societe_ipam_v1'],
            btnSelector: '#sub-netbox-csv-btn',
            refresh: () => { try { if (window.SubnetPlannerApp) { window.SubnetPlannerApp.loadIpam?.(); window.SubnetPlannerApp.renderIpam?.(); } } catch (_) {} }
        },
        {
            id: 'incidents',
            name: 'Incidentes & Postmortem',
            cat: 'Redes & Ops',
            icon: 'fa-fire-extinguisher',
            storageKeys: ['societe_incidents_v1'],
            btnSelector: '#inc-export-json-btn',
            refresh: () => { try { if (window.IncidentCanvasApp) { window.IncidentCanvasApp.load?.(); window.IncidentCanvasApp.render?.(); } } catch (_) {} }
        },
        {
            id: 'radars',
            name: 'Radares GPS (Cockpit)',
            cat: 'Navegação',
            icon: 'fa-map-location-dot',
            storageKeys: ['societe_nav_custom_radars_v1', 'societe_nav_prefs_v1'],
            btnSelector: '#nav-clear-custom-btn',
            refresh: () => { try { if (window.CockpitNav) { window.CockpitNav.loadPrefs?.(); window.CockpitNav.renderCustomMarkers?.(); } } catch (_) {} }
        },
        {
            id: 'inventory',
            name: 'Inventário & Estoque TI',
            cat: 'Redes & Ops',
            icon: 'fa-warehouse',
            storageKeys: ['societe_inventory_v1'],
            btnSelector: '#inv-export-json-btn',
            refresh: () => { try { if (window.SingleInventoryApp) { window.SingleInventoryApp.loadData?.(); window.SingleInventoryApp.render?.(); } } catch (_) {} }
        },
        {
            id: 'speedtest',
            name: 'Speedtest & Histórico',
            cat: 'Redes & Ops',
            icon: 'fa-gauge-high',
            storageKeys: ['societe_speedtest_v1'],
            btnSelector: '#spd-clear-btn',
            refresh: () => { try { if (window.SpeedTestApp) { window.SpeedTestApp.loadHistory?.(); window.SpeedTestApp.renderHistory?.(); } } catch (_) {} }
        },
        {
            id: 'whiteboard',
            name: 'Whiteboard (Quadro Branco)',
            cat: 'Produtividade',
            icon: 'fa-chalkboard',
            storageKeys: ['societe_whiteboard_v1'],
            btnSelector: '#wb-png-btn',
            refresh: () => { try { if (window.WhiteboardApp) { window.WhiteboardApp.load?.(); window.WhiteboardApp.redraw?.(); } } catch (_) {} }
        },
        {
            id: 'pomodoro',
            name: 'Pomodoro & Foco',
            cat: 'Produtividade',
            icon: 'fa-stopwatch',
            storageKeys: ['societe_pomodoro_v1'],
            btnSelector: '#pom-start-btn',
            refresh: () => { try { if (window.PomodoroApp) { window.PomodoroApp.load?.(); window.PomodoroApp.render?.(); } } catch (_) {} }
        },
        {
            id: 'webllm',
            name: 'IA Local (Pre-sets & Chat)',
            cat: 'IA Local',
            icon: 'fa-brain',
            storageKeys: ['societe_webllm_cfg_v1', 'societe_webllm_chat_v1'],
            btnSelector: '#webllm-clear-chat-btn',
            refresh: () => { try { if (window.WebLLMApp) { window.WebLLMApp.loadPersisted?.(); window.WebLLMApp.render?.(); } } catch (_) {} }
        },
        {
            id: 'windows',
            name: 'Layout & Apps Fixados',
            cat: 'Sistema',
            icon: 'fa-window-restore',
            storageKeys: ['societe_app_wm_v2'],
            btnSelector: null,
            refresh: () => { try { if (window.AppWindowManager) { window.AppWindowManager.loadState?.(); window.AppWindowManager.renderSidebars?.(); } } catch (_) {} }
        },
        {
            id: 'messenger',
            name: 'Messenger & DMs E2EE',
            cat: 'Comunicação',
            icon: 'fa-comments',
            storageKeys: ['societe_messenger_dms_v1', 'societe_messenger_prefs_v1', 'societe_chat_history'],
            btnSelector: null,
            refresh: () => { try { window.SocieteMessenger?.reloadFromStorage?.(); } catch (_) {} }
        },
        {
            id: 'favorites',
            name: 'Favoritos & Termômetro',
            cat: 'Perfil',
            icon: 'fa-star',
            storageKeys: ['societe_favorites_v1', 'societe_temp_votes_v1'],
            btnSelector: null,
            refresh: () => { try { window.SocieteFav?.reloadFromStorage?.(); } catch (_) {} }
        },
        {
            id: 'webstore',
            name: 'Loja de Apps & Instalados',
            cat: 'Aplicativos',
            icon: 'fa-store',
            storageKeys: ['societe_webstore_v1'],
            btnSelector: null,
            refresh: () => { try { window.SocieteWebStore?.reloadFromStorage?.(); } catch (_) {} }
        }
    ];

    function generateSyncthingDeviceId() {
        const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
        const bytes = new Uint8Array(28);
        if (window.crypto?.getRandomValues) {
            window.crypto.getRandomValues(bytes);
        } else {
            for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
        }
        let raw = '';
        for (let i = 0; i < 28; i++) raw += alphabet[bytes[i] % alphabet.length];
        return raw.match(/.{1,7}/g).join('-');
    }

    async function sha256Hex(text) {
        const str = String(text ?? '');
        try {
            if (window.crypto?.subtle) {
                const buf = new TextEncoder().encode(str);
                const digest = await window.crypto.subtle.digest('SHA-256', buf);
                return Array.from(new Uint8Array(digest))
                    .map(b => b.toString(16).padStart(2, '0'))
                    .join('');
            }
        } catch (_) {}
        // Fallback determinístico caso WebCrypto não esteja em contexto seguro
        let h1 = 0xdeadbeef ^ str.length;
        let h2 = 0x41c6ce57 ^ str.length;
        for (let i = 0; i < str.length; i++) {
            const ch = str.charCodeAt(i);
            h1 = Math.imul(h1 ^ ch, 2654435761);
            h2 = Math.imul(h2 ^ ch, 1597334677);
        }
        h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
        h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
        return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
    }

    async function deriveAesKey(passphrase, saltBytes) {
        const enc = new TextEncoder();
        const keyMaterial = await window.crypto.subtle.importKey(
            'raw',
            enc.encode(passphrase),
            'PBKDF2',
            false,
            ['deriveKey']
        );
        return window.crypto.subtle.deriveKey(
            { name: 'PBKDF2', salt: saltBytes, iterations: 100000, hash: 'SHA-256' },
            keyMaterial,
            { name: 'AES-GCM', length: 256 },
            false,
            ['encrypt', 'decrypt']
        );
    }

    function toB64(u8) {
        let bin = '';
        for (let i = 0; i < u8.length; i++) bin += String.fromCharCode(u8[i]);
        return btoa(bin);
    }

    function fromB64(b64) {
        const bin = atob(b64);
        const out = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
        return out;
    }

    async function encryptPayloadIfNeeded(jsonText, passphrase) {
        const cleanPass = String(passphrase || '');
        if (!cleanPass) return jsonText;
        if (!window.crypto?.subtle) throw new Error('WebCrypto AES-GCM indisponível neste navegador.');
        const salt = window.crypto.getRandomValues(new Uint8Array(16));
        const iv = window.crypto.getRandomValues(new Uint8Array(12));
        const key = await deriveAesKey(cleanPass, salt);
        const cipher = await window.crypto.subtle.encrypt(
            { name: 'AES-GCM', iv },
            key,
            new TextEncoder().encode(jsonText)
        );
        return JSON.stringify({
            __societeEncrypted: true,
            alg: 'AES-256-GCM',
            salt: toB64(salt),
            iv: toB64(iv),
            data: toB64(new Uint8Array(cipher))
        });
    }

    async function decryptPayloadIfNeeded(rawText, passphrase) {
        let parsed = null;
        try { parsed = JSON.parse(rawText); } catch (_) { return rawText; }
        if (!parsed || !parsed.__societeEncrypted) return rawText;
        const cleanPass = String(passphrase || '');
        if (!cleanPass) throw new Error('Cofre cifrado (AES-256-GCM). Informe a Senha Mestra em Ajustes.');
        if (!window.crypto?.subtle) throw new Error('WebCrypto indisponível para decifrar.');
        try {
            const salt = fromB64(parsed.salt);
            const iv = fromB64(parsed.iv);
            const cipher = fromB64(parsed.data);
            const key = await deriveAesKey(cleanPass, salt);
            const plainBuf = await window.crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipher);
            return new TextDecoder().decode(plainBuf);
        } catch (_) {
            throw new Error('Senha Mestra incorreta ou pacote corrompido.');
        }
    }

    function formatBytes(n) {
        const v = Number(n || 0);
        if (v < 1024) return `${v} B`;
        if (v < 1048576) return `${(v / 1024).toFixed(1)} KB`;
        return `${(v / 1048576).toFixed(2)} MB`;
    }

    function timeAgoPt(ts) {
        if (!ts) return 'nunca';
        const diff = Math.max(0, Math.floor((Date.now() - ts) / 1000));
        if (diff < 10) return 'agora';
        if (diff < 60) return `há ${diff}s`;
        const m = Math.floor(diff / 60);
        if (m < 60) return `há ${m}m`;
        const h = Math.floor(m / 60);
        if (h < 24) return `há ${h}h`;
        return new Date(ts).toLocaleDateString('pt-BR');
    }

    const QR_LIB_URL = 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.min.js';

    function randomToken(len = 16) {
        const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
        const arr = new Uint8Array(len);
        if (window.crypto?.getRandomValues) window.crypto.getRandomValues(arr);
        else for (let i = 0; i < len; i++) arr[i] = Math.floor(Math.random() * 256);
        return Array.from(arr, b => chars[b % chars.length]).join('');
    }

    const SocieteSync = {
        initialized: false,
        activeTab: 'folders', // folders | peers | conflicts | settings
        meta: {
            deviceId: '',
            deviceName: '',
            passphrase: '',
            autoWatch: true,
            autoBroadcast: true,
            autoFolder: true,
            autoDrive: false,
            lastDriveSyncAt: 0,
            lastFolderSyncAt: 0,
            room: {
                active: false,
                roomId: '',
                roomKey: '',
                pairedAt: 0,
                lastPullAt: 0
            },
            enabledFolders: {}, // folderId -> bool
            folders: {} // folderId -> { rev, hash, lastSyncedHash, updatedAt, sizeBytes, updatedBy }
        },
        conflicts: [], // { id, folderId, folderName, deviceName, ts, hash, rawData, preview }
        logs: [], // { ts, type, text }
        peers: new Map(), // peerKey -> { id, name, kind: 'tab'|'webrtc'|'room', status, lastSeen, pc, dc, manifest }
        roomSignalsSeen: new Set(),
        localDirHandle: null,
        localDirName: '',
        bc: null,
        watchTimer: null,
        folderTimer: null,
        roomTimer: null,
        roomPollBusy: false,
        roomPushBusy: false,
        driveDebounceTimer: null,
        _p2pPendingOffer: null,
        _p2pLastAnswerToken: '',
        _p2pLastOfferToken: '',
        _isApplyingRemote: false,
        _injectObserver: null,
        _storageDebouncedTimer: null,
        _qrStream: null,
        _qrScanTimer: null,
        _qrScanning: false,

        loadMeta() {
            try {
                const raw = localStorage.getItem(META_STORAGE_KEY);
                if (raw) {
                    const p = JSON.parse(raw);
                    if (p && typeof p === 'object') {
                        this.meta = { ...this.meta, ...p };
                    }
                }
            } catch (_) {}
            if (!this.meta.deviceId) {
                this.meta.deviceId = generateSyncthingDeviceId();
            }
            if (!this.meta.deviceName) {
                const isMob = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent || '');
                this.meta.deviceName = isMob ? 'Société-Mobile' : 'Société-Desktop';
            }
            if (!this.meta.room || typeof this.meta.room !== 'object') {
                this.meta.room = { active: false, roomId: '', roomKey: '', pairedAt: 0, lastPullAt: 0 };
            }
            if (!this.meta.enabledFolders || typeof this.meta.enabledFolders !== 'object') {
                this.meta.enabledFolders = {};
            }
            FOLDER_CATALOG.forEach(f => {
                if (typeof this.meta.enabledFolders[f.id] !== 'boolean') {
                    this.meta.enabledFolders[f.id] = true;
                }
                if (!this.meta.folders[f.id]) {
                    this.meta.folders[f.id] = { rev: 0, hash: '', lastSyncedHash: '', supersededHashes: [], updatedAt: 0, sizeBytes: 0, updatedBy: this.meta.deviceName };
                } else if (!Array.isArray(this.meta.folders[f.id].supersededHashes)) {
                    this.meta.folders[f.id].supersededHashes = [];
                }
            });
            try {
                const rawC = localStorage.getItem(CONFLICTS_STORAGE_KEY);
                if (rawC) this.conflicts = JSON.parse(rawC) || [];
            } catch (_) {
                this.conflicts = [];
            }
            this.saveMeta();
        },

        saveMeta() {
            try {
                localStorage.setItem(META_STORAGE_KEY, JSON.stringify(this.meta));
            } catch (_) {}
        },

        saveConflicts() {
            try {
                localStorage.setItem(CONFLICTS_STORAGE_KEY, JSON.stringify((this.conflicts || []).slice(0, 30)));
            } catch (_) {}
        },

        addLog(text, type = 'info') {
            this.logs.unshift({ ts: Date.now(), type, text: String(text || '') });
            if (this.logs.length > 60) this.logs.length = 60;
            if (this.activeTab === 'conflicts') this.render();
        },

        readFolderData(folderId) {
            const def = FOLDER_CATALOG.find(f => f.id === folderId);
            if (!def) return null;
            const entries = {};
            let hasAny = false;
            def.storageKeys.forEach(k => {
                const v = localStorage.getItem(k);
                if (v !== null) {
                    entries[k] = v;
                    hasAny = true;
                }
            });
            if (!hasAny) return { folderId, empty: true, entries: {} };
            return { folderId, empty: false, entries };
        },

        serializeFolderCanonical(folderId) {
            const payload = this.readFolderData(folderId);
            if (!payload || payload.empty) return '';
            const ordered = {};
            Object.keys(payload.entries).sort().forEach(k => { ordered[k] = payload.entries[k]; });
            return JSON.stringify(ordered);
        },

        async scanFolders({ triggerAutoTargets = false } = {}) {
            const changedIds = [];
            for (const f of FOLDER_CATALOG) {
                const serialized = this.serializeFolderCanonical(f.id);
                const hash = serialized ? await sha256Hex(serialized) : '';
                const sizeBytes = serialized ? serialized.length : 0;
                const cur = this.meta.folders[f.id] || { rev: 0, hash: '', lastSyncedHash: '', supersededHashes: [], updatedAt: 0, sizeBytes: 0 };

                if (hash !== cur.hash) {
                    const prevSup = Array.isArray(cur.supersededHashes) ? cur.supersededHashes : [];
                    const nextSup = [...prevSup, ...(cur.hash ? [cur.hash] : [])]
                        .filter((h, idx, arr) => h && h !== hash && arr.indexOf(h) === idx)
                        .slice(-15);
                    this.meta.folders[f.id] = {
                        rev: (cur.rev || 0) + 1,
                        hash,
                        lastSyncedHash: cur.lastSyncedHash || (cur.rev === 0 ? hash : cur.lastSyncedHash),
                        supersededHashes: nextSup,
                        updatedAt: Date.now(),
                        sizeBytes,
                        updatedBy: this.meta.deviceName
                    };
                    changedIds.push(f.id);
                }
            }
            if (changedIds.length) {
                this.saveMeta();
                this.refreshInjectedBadges();
                if (document.getElementById('sync-panel-host')) this.renderStatusBadges();
                if (triggerAutoTargets && !this._isApplyingRemote) {
                    this.addLog(`Alteração detectada (${changedIds.join(', ')})`, 'local');
                    if (this.meta.autoBroadcast) {
                        this.broadcastFolders(changedIds);
                    }
                    if (this.localDirHandle && this.meta.autoFolder) {
                        this.syncWithLocalFolder({ silent: true, specificIds: changedIds }).catch(() => {});
                    }
                    this.pushChangedToWebRtcPeers(changedIds);
                    if (this.meta.room?.active && this.meta.room.roomId) {
                        this.syncRoomPush(changedIds).catch(() => {});
                    }
                    if (this.meta.autoDrive && window.GoogleDriveManager?.hasValidToken?.(false)) {
                        this.scheduleAutoDriveSync();
                    }
                }
            }
            return changedIds;
        },

        // ---------- RESOLUÇÃO DE CONFLITOS (.sync-conflict) ----------
        async applyIncomingFolder(folderId, incomingObj, sourceLabel = 'Remoto') {
            if (!this.meta.enabledFolders[folderId]) return { status: 'disabled' };
            const def = FOLDER_CATALOG.find(f => f.id === folderId);
            if (!def || !incomingObj || typeof incomingObj !== 'object') return { status: 'invalid' };

            const entries = incomingObj.entries && typeof incomingObj.entries === 'object' ? incomingObj.entries : {};
            const ordered = {};
            def.storageKeys.forEach(k => {
                if (typeof entries[k] === 'string') ordered[k] = entries[k];
            });
            const remoteSerialized = Object.keys(ordered).length ? JSON.stringify(ordered) : '';
            if (!remoteSerialized) return { status: 'empty' };

            const remoteHash = incomingObj.hash || await sha256Hex(remoteSerialized);
            const remoteRev = Math.max(1, Number(incomingObj.rev || 1));
            const remoteUpdatedAt = Number(incomingObj.updatedAt || Date.now());
            const localSerialized = this.serializeFolderCanonical(folderId);
            const localState = this.meta.folders[folderId] || { rev: 0, hash: '', lastSyncedHash: '', supersededHashes: [], updatedAt: 0 };
            const superseded = Array.isArray(localState.supersededHashes) ? localState.supersededHashes : [];

            if (remoteHash === localState.hash) {
                if (localState.lastSyncedHash !== remoteHash) {
                    localState.lastSyncedHash = remoteHash;
                    this.saveMeta();
                }
                return { status: 'up_to_date' };
            }

            const remotePrev = Array.isArray(incomingObj.prevHashes) ? incomingObj.prevHashes : [];
            if (remoteHash && superseded.includes(remoteHash) && (!localState.hash || !remotePrev.includes(localState.hash))) {
                return { status: 'stale_ignored' };
            }

            const localDirty = Boolean(localState.hash && localState.lastSyncedHash && localState.hash !== localState.lastSyncedHash);
            const remoteDirty = Boolean(remoteHash && localState.lastSyncedHash && remoteHash !== localState.lastSyncedHash);

            if (!localDirty && localState.lastSyncedHash && localState.hash) {
                const isOlderRevAndTime = remoteRev < (localState.rev || 0) && remoteUpdatedAt <= (localState.updatedAt || 0);
                const isSameRevOlderTime = remoteRev === (localState.rev || 0) && remoteUpdatedAt < (localState.updatedAt || 0);
                if (isOlderRevAndTime || isSameRevOlderTime) {
                    return { status: 'stale_ignored' };
                }
            }

            let winner = 'remote';
            if (localDirty && remoteDirty) {
                // Conflito real: edições concorrentes offline! Nunca descarta dados.
                const localWins = (localState.updatedAt || 0) > remoteUpdatedAt;
                winner = localWins ? 'local' : 'remote';
                const losingEntries = localWins ? ordered : (this.readFolderData(folderId)?.entries || {});
                const losingHash = localWins ? remoteHash : localState.hash;
                const losingOrigin = localWins ? sourceLabel : `${this.meta.deviceName} (Local)`;

                const conflictRec = {
                    id: `conf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
                    folderId,
                    folderName: def.name,
                    deviceName: losingOrigin,
                    ts: Date.now(),
                    hash: losingHash,
                    entries: losingEntries,
                    preview: JSON.stringify(losingEntries).slice(0, 260)
                };
                if (!this.conflicts.some(c => c.folderId === folderId && c.hash === losingHash)) {
                    this.conflicts.unshift(conflictRec);
                    this.conflicts = this.conflicts.slice(0, 30);
                    this.saveConflicts();
                    if (this.localDirHandle) {
                        this.writeConflictFileToLocalDir(conflictRec).catch(() => {});
                    }
                }
                this.addLog(`Conflito preservado (.sync-conflict) em "${def.name}" (${sourceLabel})`, 'conflict');
                notify(`Conflito detectado em "${def.name}": cópia preservada na aba Conflitos.`, 'warning');
            }

            if (winner === 'remote') {
                clearTimeout(this._storageDebouncedTimer);
                this._isApplyingRemote = true;
                try {
                    let mergedExtraLocal = false;
                    const mergeMsgMaps = (existingRaw, incomingRaw) => {
                        try {
                            const ex = existingRaw ? JSON.parse(existingRaw) : {};
                            const inc = incomingRaw ? JSON.parse(incomingRaw) : {};
                            if (!ex || typeof ex !== 'object' || !inc || typeof inc !== 'object') return { raw: incomingRaw, hadExtra: false };
                            const out = { ...inc };
                            let hadExtra = false;
                            Object.keys(ex).forEach(tKey => {
                                const exArr = Array.isArray(ex[tKey]) ? ex[tKey] : [];
                                const incArr = Array.isArray(out[tKey]) ? out[tKey] : [];
                                if (!exArr.length) return;
                                const byId = new Map();
                                exArr.forEach(m => { if (m?.id) byId.set(m.id, m); });
                                incArr.forEach(m => {
                                    if (!m?.id) return;
                                    const prev = byId.get(m.id);
                                    if (!prev || (m.editedAt || 0) >= (prev.editedAt || 0) || (m.deleted && !prev.deleted)) {
                                        byId.set(m.id, prev ? { ...prev, ...m } : m);
                                    }
                                });
                                if (byId.size > incArr.length) hadExtra = true;
                                out[tKey] = [...byId.values()].sort((a, b) => (a.ts || a.time || 0) - (b.ts || b.time || 0)).slice(-200);
                            });
                            return { raw: JSON.stringify(out), hadExtra };
                        } catch (_) {
                            return { raw: incomingRaw, hadExtra: false };
                        }
                    };

                    def.storageKeys.forEach(k => {
                        if (typeof ordered[k] === 'string') {
                            if (folderId === 'messenger' && (k === 'societe_messenger_dms_v1' || k === 'societe_chat_history')) {
                                const mRes = mergeMsgMaps(localStorage.getItem(k), ordered[k]);
                                if (mRes.hadExtra) mergedExtraLocal = true;
                                localStorage.setItem(k, mRes.raw);
                            } else if (folderId === 'favorites' && window.SocieteFav?.mergeRaw) {
                                const fRes = window.SocieteFav.mergeRaw(k, localStorage.getItem(k), ordered[k]);
                                if (fRes.hadExtra) mergedExtraLocal = true;
                                localStorage.setItem(k, fRes.raw);
                            } else {
                                localStorage.setItem(k, ordered[k]);
                            }
                        }
                    });

                    let finalHash = remoteHash;
                    let finalLastSynced = remoteHash;
                    let finalRev = Math.max(remoteRev, localState.rev || 1);
                    let finalSize = remoteSerialized.length;
                    if (mergedExtraLocal) {
                        const reSerialized = this.serializeFolderCanonical(folderId);
                        if (reSerialized) {
                            finalHash = await sha256Hex(reSerialized);
                            finalRev = finalRev + 1;
                            finalSize = reSerialized.length;
                        }
                    }

                    const nextSuperseded = [...superseded, ...remotePrev, ...(localState.hash ? [localState.hash] : []), ...(mergedExtraLocal ? [remoteHash] : [])]
                        .filter((h, idx, arr) => h && h !== finalHash && arr.indexOf(h) === idx)
                        .slice(-15);
                    this.meta.folders[folderId] = {
                        rev: finalRev,
                        hash: finalHash,
                        lastSyncedHash: finalLastSynced,
                        supersededHashes: nextSuperseded,
                        updatedAt: mergedExtraLocal ? Date.now() : remoteUpdatedAt,
                        sizeBytes: finalSize,
                        updatedBy: sourceLabel
                    };
                    this.saveMeta();
                    def.refresh?.();
                    this.addLog(`"${def.name}" atualizado via ${sourceLabel}`, 'sync');
                } finally {
                    setTimeout(() => { this._isApplyingRemote = false; }, 180);
                }
                return { status: localDirty ? 'conflict_remote_kept' : 'updated' };
            } else {
                // Local venceu; marca último sync como remoto para empurrar de volta sem loop
                localState.lastSyncedHash = remoteHash;
                if ((localState.rev || 0) <= remoteRev) {
                    localState.rev = remoteRev + 1;
                }
                if (remoteHash && !superseded.includes(remoteHash)) {
                    localState.supersededHashes = [...superseded, remoteHash].slice(-15);
                }
                this.saveMeta();
                return { status: 'conflict_local_kept' };
            }
        },

        async buildVaultEnvelope({ folderIds = null, encrypt = true } = {}) {
            await this.scanFolders({ triggerAutoTargets: false });
            const ids = Array.isArray(folderIds) && folderIds.length
                ? folderIds
                : FOLDER_CATALOG.filter(f => this.meta.enabledFolders[f.id]).map(f => f.id);

            const folders = {};
            for (const id of ids) {
                const data = this.readFolderData(id);
                if (!data || data.empty) continue;
                const st = this.meta.folders[id] || {};
                folders[id] = {
                    folderId: id,
                    rev: st.rev || 1,
                    hash: st.hash || await sha256Hex(this.serializeFolderCanonical(id)),
                    updatedAt: st.updatedAt || Date.now(),
                    updatedBy: st.updatedBy || this.meta.deviceName,
                    entries: data.entries
                };
            }

            const raw = JSON.stringify({
                schema: 'societe-sync-v1',
                deviceId: this.meta.deviceId,
                deviceName: this.meta.deviceName,
                exportedAt: Date.now(),
                folders
            }, null, 2);

            if (encrypt && this.meta.passphrase) {
                return encryptPayloadIfNeeded(raw, this.meta.passphrase);
            }
            return raw;
        },

        async applyVaultEnvelope(rawText, sourceLabel = 'Cofre') {
            const plain = await decryptPayloadIfNeeded(rawText, this.meta.passphrase);
            const parsed = JSON.parse(plain);
            if (!parsed || typeof parsed !== 'object' || !parsed.folders) {
                throw new Error('Formato de cofre SocieteSync inválido.');
            }
            const origin = parsed.deviceName || sourceLabel;
            let updated = 0;
            let conflicts = 0;
            for (const [folderId, fObj] of Object.entries(parsed.folders)) {
                const res = await this.applyIncomingFolder(folderId, fObj, origin);
                if (res.status === 'updated' || res.status === 'conflict_remote_kept') updated++;
                if (String(res.status).startsWith('conflict')) conflicts++;
            }
            this.render();
            this.refreshInjectedBadges();
            return { updated, conflicts, origin };
        },

        // ---------- TRANSPORTE 1: BROADCAST CHANNEL (MULTI-ABA TEMPO REAL) ----------
        initBroadcastChannel() {
            if (typeof BroadcastChannel === 'undefined') return;
            try {
                this.bc = new BroadcastChannel(CHANNEL_NAME);
                this.bc.onmessage = async (ev) => {
                    const msg = ev?.data;
                    if (!msg || msg.deviceId === this.meta.deviceId && msg.tabId === this._tabId) return;

                    this.peers.set(`tab_${msg.tabId}`, {
                        id: msg.deviceId || msg.tabId,
                        name: `${msg.deviceName || 'Aba'} (Aba)`,
                        kind: 'tab',
                        status: 'online',
                        lastSeen: Date.now()
                    });

                    if (msg.type === 'ANNOUNCE' && this.meta.autoBroadcast) {
                        this.bc?.postMessage({
                            type: 'PONG',
                            tabId: this._tabId,
                            deviceId: this.meta.deviceId,
                            deviceName: this.meta.deviceName
                        });
                    } else if (msg.type === 'FOLDERS_PUSH' && this.meta.autoBroadcast && msg.folders) {
                        let any = false;
                        for (const [fid, fObj] of Object.entries(msg.folders)) {
                            const r = await this.applyIncomingFolder(fid, fObj, `${msg.deviceName || 'Outra Aba'}`);
                            if (r.status === 'updated' || r.status === 'conflict_remote_kept') any = true;
                        }
                        if (any) {
                            this.render();
                            this.refreshInjectedBadges();
                        }
                    }
                    if (this.activeTab === 'peers') this.render();
                };
                this._tabId = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
                this.bc.postMessage({
                    type: 'ANNOUNCE',
                    tabId: this._tabId,
                    deviceId: this.meta.deviceId,
                    deviceName: this.meta.deviceName
                });
            } catch (_) {}
        },

        async broadcastFolders(folderIds = null) {
            if (!this.bc) return;
            const ids = folderIds || FOLDER_CATALOG.filter(f => this.meta.enabledFolders[f.id]).map(f => f.id);
            const payload = {};
            for (const id of ids) {
                const data = this.readFolderData(id);
                if (!data || data.empty) continue;
                const st = this.meta.folders[id] || {};
                payload[id] = {
                    folderId: id,
                    rev: st.rev || 1,
                    hash: st.hash,
                    updatedAt: st.updatedAt || Date.now(),
                    entries: data.entries
                };
            }
            if (!Object.keys(payload).length) return;
            this.bc.postMessage({
                type: 'FOLDERS_PUSH',
                tabId: this._tabId,
                deviceId: this.meta.deviceId,
                deviceName: this.meta.deviceName,
                folders: payload
            });
        },

        // ---------- TRANSPORTE 2: PASTA LOCAL REAL (FILE SYSTEM ACCESS API / SYNCTHING DESKTOP) ----------
        openHandleIdb() {
            return new Promise((resolve, reject) => {
                if (!window.indexedDB) return reject(new Error('IndexedDB indisponível.'));
                const req = window.indexedDB.open(IDB_NAME, 1);
                req.onupgradeneeded = () => {
                    const db = req.result;
                    if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
                };
                req.onsuccess = () => resolve(req.result);
                req.onerror = () => reject(req.error);
            });
        },

        async saveDirHandleToIdb(handle) {
            try {
                const db = await this.openHandleIdb();
                await new Promise((res, rej) => {
                    const tx = db.transaction(IDB_STORE, 'readwrite');
                    tx.objectStore(IDB_STORE).put(handle, 'localDir');
                    tx.oncomplete = () => res();
                    tx.onerror = () => rej(tx.error);
                });
            } catch (_) {}
        },

        async loadDirHandleFromIdb() {
            try {
                const db = await this.openHandleIdb();
                return await new Promise((res) => {
                    const tx = db.transaction(IDB_STORE, 'readonly');
                    const req = tx.objectStore(IDB_STORE).get('localDir');
                    req.onsuccess = () => res(req.result || null);
                    req.onerror = () => res(null);
                });
            } catch (_) {
                return null;
            }
        },

        async connectLocalFolder() {
            if (typeof window.showDirectoryPicker !== 'function') {
                notify('Pasta Local requer Chrome/Edge/Brave no Desktop. No celular, use P2P WebRTC ou Google Drive.', 'warning');
                return;
            }
            try {
                const handle = await window.showDirectoryPicker({ id: 'societe-sync-dir', mode: 'readwrite' });
                this.localDirHandle = handle;
                this.localDirName = handle.name || 'Pasta Local';
                await this.saveDirHandleToIdb(handle);
                this.addLog(`Pasta local conectada: "${this.localDirName}" (pronta para Syncthing Desktop)`, 'sync');
                notify(`Pasta "${this.localDirName}" conectada! Sincronizando...`, 'success');
                await this.syncWithLocalFolder({ silent: false });
                this.startFolderWatcher();
                this.render();
            } catch (err) {
                if (err?.name !== 'AbortError') {
                    notify(`Não foi possível abrir pasta: ${err?.message || 'permissão negada'}`, 'error');
                }
            }
        },

        async reconnectSavedLocalFolder() {
            const handle = await this.loadDirHandleFromIdb();
            if (!handle) return false;
            try {
                const perm = await handle.queryPermission?.({ mode: 'readwrite' });
                if (perm === 'granted') {
                    this.localDirHandle = handle;
                    this.localDirName = handle.name || 'Pasta Local';
                    this.startFolderWatcher();
                    return true;
                }
                const req = await handle.requestPermission?.({ mode: 'readwrite' });
                if (req === 'granted') {
                    this.localDirHandle = handle;
                    this.localDirName = handle.name || 'Pasta Local';
                    this.startFolderWatcher();
                    await this.syncWithLocalFolder({ silent: true });
                    return true;
                }
            } catch (_) {}
            return false;
        },

        async disconnectLocalFolder() {
            this.localDirHandle = null;
            this.localDirName = '';
            if (this.folderTimer) { clearInterval(this.folderTimer); this.folderTimer = null; }
            try {
                const db = await this.openHandleIdb();
                const tx = db.transaction(IDB_STORE, 'readwrite');
                tx.objectStore(IDB_STORE).delete('localDir');
            } catch (_) {}
            this.render();
            notify('Pasta local desconectada.', 'info');
        },

        async writeConflictFileToLocalDir(conflict) {
            if (!this.localDirHandle || !conflict) return;
            try {
                const safeName = `${conflict.folderId}.sync-conflict-${new Date(conflict.ts).toISOString().replace(/[:.]/g, '-')}.json`;
                const fh = await this.localDirHandle.getFileHandle(safeName, { create: true });
                const wr = await fh.createWritable();
                await wr.write(JSON.stringify(conflict, null, 2));
                await wr.close();
            } catch (_) {}
        },

        async syncWithLocalFolder({ silent = true, specificIds = null } = {}) {
            if (!this.localDirHandle) return;
            try {
                const perm = await this.localDirHandle.queryPermission?.({ mode: 'readwrite' });
                if (perm && perm !== 'granted') return;

                await this.scanFolders({ triggerAutoTargets: false });
                const targetList = specificIds
                    ? FOLDER_CATALOG.filter(f => specificIds.includes(f.id) && this.meta.enabledFolders[f.id])
                    : FOLDER_CATALOG.filter(f => this.meta.enabledFolders[f.id]);

                let pulled = 0;
                let pushed = 0;

                // 1) Ler arquivos .societe.json existentes na pasta (pull de outros PCs via Syncthing)
                for (const f of targetList) {
                    const fname = `${f.id}.societe.json`;
                    let diskObj = null;
                    try {
                        const fh = await this.localDirHandle.getFileHandle(fname, { create: false });
                        const file = await fh.getFile();
                        const raw = await file.text();
                        const plain = await decryptPayloadIfNeeded(raw, this.meta.passphrase);
                        diskObj = JSON.parse(plain);
                    } catch (_) {
                        diskObj = null;
                    }

                    const localSt = this.meta.folders[f.id] || {};
                    if (diskObj && diskObj.hash) {
                        if (diskObj.hash !== localSt.hash) {
                            const res = await this.applyIncomingFolder(f.id, diskObj, `Pasta (${diskObj.updatedBy || 'Disco'})`);
                            if (res.status === 'updated' || res.status === 'conflict_remote_kept') {
                                pulled++;
                                continue;
                            }
                        } else if (localSt.lastSyncedHash !== diskObj.hash) {
                            localSt.lastSyncedHash = diskObj.hash;
                            this.saveMeta();
                        }
                    }

                    // 2) Escrever dados locais na pasta se não existia ou local mudou / venceu conflito
                    const freshLocal = this.readFolderData(f.id);
                    const freshSt = this.meta.folders[f.id] || {};
                    if (freshLocal && !freshLocal.empty && (!diskObj || diskObj.hash !== freshSt.hash)) {
                        const outRaw = JSON.stringify({
                            schema: 'societe-sync-folder-v1',
                            folderId: f.id,
                            rev: freshSt.rev || 1,
                            hash: freshSt.hash,
                            updatedAt: freshSt.updatedAt || Date.now(),
                            updatedBy: this.meta.deviceName,
                            entries: freshLocal.entries
                        }, null, 2);
                        const finalStr = this.meta.passphrase
                            ? await encryptPayloadIfNeeded(outRaw, this.meta.passphrase)
                            : outRaw;
                        const fh = await this.localDirHandle.getFileHandle(fname, { create: true });
                        const wr = await fh.createWritable();
                        await wr.write(finalStr);
                        await wr.close();
                        freshSt.lastSyncedHash = freshSt.hash;
                        this.saveMeta();
                        pushed++;
                    }
                }

                // Atualiza manifesto resumido na pasta
                try {
                    const mfh = await this.localDirHandle.getFileHandle('societe-sync-manifest.json', { create: true });
                    const mwr = await mfh.createWritable();
                    await mwr.write(JSON.stringify({
                        deviceId: this.meta.deviceId,
                        deviceName: this.meta.deviceName,
                        syncedAt: Date.now(),
                        folders: this.meta.folders
                    }, null, 2));
                    await mwr.close();
                } catch (_) {}

                this.meta.lastFolderSyncAt = Date.now();
                this.saveMeta();
                if (pulled || pushed) {
                    this.addLog(`Pasta "${this.localDirName}": ${pushed} gravada(s), ${pulled} recebida(s)`, 'sync');
                    this.render();
                    this.refreshInjectedBadges();
                }
                if (!silent) {
                    notify(`Pasta sincronizada: ${pushed} enviada(s), ${pulled} recebida(s).`, 'success');
                }
            } catch (err) {
                if (!silent) notify(`Erro na pasta local: ${err?.message || 'falha de escrita'}`, 'error');
            }
        },

        startFolderWatcher() {
            if (this.folderTimer) clearInterval(this.folderTimer);
            if (!this.localDirHandle) return;
            this.folderTimer = setInterval(() => {
                if (!document.hidden && this.localDirHandle && this.meta.autoFolder) {
                    this.syncWithLocalFolder({ silent: true }).catch(() => {});
                }
            }, 5000);
        },

        // ---------- TRANSPORTE 3: GOOGLE DRIVE + COFRE JSON ----------
        scheduleAutoDriveSync() {
            if (this.driveDebounceTimer) clearTimeout(this.driveDebounceTimer);
            this.driveDebounceTimer = setTimeout(() => {
                this.syncWithGoogleDrive({ silent: true }).catch(() => {});
            }, 8000);
        },

        async syncWithGoogleDrive({ silent = false } = {}) {
            const gm = window.GoogleDriveManager;
            if (!gm || typeof gm.ensureToken !== 'function') {
                notify('Gerenciador do Google Drive não encontrado.', 'error');
                return;
            }
            try {
                if (!gm.hasValidToken(false)) {
                    if (silent) return;
                    await gm.ensureToken({ requireFullRead: false });
                }
                const folderId = await gm.getOrCreateAppFolder();
                const vaultName = 'societe-sync-vault.json';
                const q = `name = '${vaultName}' and '${folderId}' in parents and trashed = false`;
                const listRes = await gm.driveFetch(`https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name,modifiedTime)`);
                if (!listRes.ok) throw new Error(`Falha ao consultar Drive (HTTP ${listRes.status}).`);
                const listData = await listRes.json();
                const existingFile = Array.isArray(listData.files) && listData.files[0];

                let remoteUpdates = 0;
                if (existingFile?.id) {
                    const dlRes = await gm.driveFetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(existingFile.id)}?alt=media`);
                    if (dlRes.ok) {
                        const rawRemote = await dlRes.text();
                        if (rawRemote.trim()) {
                            const mergeRes = await this.applyVaultEnvelope(rawRemote, 'Google Drive');
                            remoteUpdates = mergeRes.updated;
                        }
                    }
                }

                // Envia estado mesclado de volta para o Drive
                const vaultJson = await this.buildVaultEnvelope({ encrypt: true });
                if (existingFile?.id) {
                    const upRes = await gm.driveFetch(
                        `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(existingFile.id)}?uploadType=media`,
                        {
                            method: 'PATCH',
                            headers: { 'Content-Type': 'application/json' },
                            body: vaultJson
                        }
                    );
                    if (!upRes.ok) throw new Error(`Falha ao atualizar cofre no Drive (HTTP ${upRes.status}).`);
                } else {
                    const boundary = `societe_sync_${Date.now().toString(36)}`;
                    const metaPart = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name: vaultName, parents: [folderId], mimeType: 'application/json' })}\r\n`;
                    const bodyPart = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${vaultJson}\r\n--${boundary}--`;
                    const createRes = await gm.driveFetch(
                        'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name',
                        {
                            method: 'POST',
                            headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
                            body: metaPart + bodyPart
                        }
                    );
                    if (!createRes.ok) throw new Error(`Falha ao criar cofre no Drive (HTTP ${createRes.status}).`);
                }

                // Marca hashes locais como sincronizados
                for (const f of FOLDER_CATALOG) {
                    if (this.meta.enabledFolders[f.id] && this.meta.folders[f.id]?.hash) {
                        this.meta.folders[f.id].lastSyncedHash = this.meta.folders[f.id].hash;
                    }
                }
                this.meta.lastDriveSyncAt = Date.now();
                this.saveMeta();
                this.addLog(`Google Drive sincronizado (${remoteUpdates} pasta(s) recebida(s))`, 'sync');
                this.render();
                this.refreshInjectedBadges();
                if (!silent) {
                    notify(`Google Drive sincronizado! (${remoteUpdates} pasta(s) atualizada(s))`, 'success');
                }
            } catch (err) {
                if (!silent) notify(`Erro no Google Drive: ${err?.message || 'falha de rede'}`, 'error');
            }
        },

        async exportVaultFile() {
            try {
                const payload = await this.buildVaultEnvelope({ encrypt: true });
                const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `societe-sync-vault_${new Date().toISOString().slice(0, 10)}.societe-sync.json`;
                document.body.appendChild(a);
                a.click();
                a.remove();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
                this.addLog('Cofre .societe-sync.json exportado manualmente', 'sync');
                notify('Cofre sincronizável exportado!', 'success');
            } catch (err) {
                notify(`Erro ao exportar: ${err?.message}`, 'error');
            }
        },

        async importVaultFile(file) {
            if (!file) return;
            try {
                const txt = await file.text();
                const res = await this.applyVaultEnvelope(txt, file.name);
                notify(`Cofre importado (${res.origin}): ${res.updated} pasta(s) atualizada(s), ${res.conflicts} conflito(s).`, 'success');
            } catch (err) {
                notify(`Falha ao importar cofre: ${err?.message || 'arquivo inválido'}`, 'error');
            }
        },

        // ---------- TRANSPORTE 4: P2P DIRETO (WEBRTC DATA CHANNEL ESTILO SYNCTHING) ----------
        buildRtcConfig() {
            return {
                iceServers: [
                    { urls: 'stun:stun.l.google.com:19302' },
                    { urls: 'stun:stun1.l.google.com:19302' }
                ]
            };
        },

        waitForIceComplete(pc, timeoutMs = 4500) {
            return new Promise((resolve) => {
                if (pc.iceGatheringState === 'complete') return resolve();
                const done = () => {
                    clearTimeout(timer);
                    pc.removeEventListener('icegatheringstatechange', onState);
                    resolve();
                };
                const onState = () => {
                    if (pc.iceGatheringState === 'complete') done();
                };
                const timer = setTimeout(done, timeoutMs);
                pc.addEventListener('icegatheringstatechange', onState);
            });
        },

        setupDataChannel(peerKey, pc, dc, initialLabel = 'Dispositivo P2P') {
            const peerObj = {
                id: peerKey,
                name: initialLabel,
                kind: 'webrtc',
                status: 'connecting',
                lastSeen: Date.now(),
                pc,
                dc,
                incomingChunks: new Map()
            };
            this.peers.set(peerKey, peerObj);

            const sendJson = (obj) => {
                try {
                    if (dc.readyState === 'open') dc.send(JSON.stringify(obj));
                } catch (_) {}
            };

            const sendManifest = async () => {
                await this.scanFolders({ triggerAutoTargets: false });
                const manifest = {};
                FOLDER_CATALOG.forEach(f => {
                    if (this.meta.enabledFolders[f.id] && this.meta.folders[f.id]?.hash) {
                        manifest[f.id] = {
                            hash: this.meta.folders[f.id].hash,
                            rev: this.meta.folders[f.id].rev,
                            updatedAt: this.meta.folders[f.id].updatedAt
                        };
                    }
                });
                sendJson({
                    type: 'HELLO',
                    deviceId: this.meta.deviceId,
                    deviceName: this.meta.deviceName,
                    manifest
                });
            };

            const sendFolderChunks = async (folderId) => {
                const rawFolder = this.readFolderData(folderId);
                if (!rawFolder || rawFolder.empty) return;
                const st = this.meta.folders[folderId] || {};
                const rawStr = JSON.stringify({
                    folderId,
                    rev: st.rev || 1,
                    hash: st.hash,
                    updatedAt: st.updatedAt || Date.now(),
                    updatedBy: this.meta.deviceName,
                    entries: rawFolder.entries
                });
                const payload = this.meta.passphrase ? await encryptPayloadIfNeeded(rawStr, this.meta.passphrase) : rawStr;
                const CHUNK = 14000;
                const total = Math.max(1, Math.ceil(payload.length / CHUNK));
                const transferId = `${folderId}_${Date.now().toString(36)}`;
                for (let i = 0; i < total; i++) {
                    sendJson({
                        type: 'FOLDER_CHUNK',
                        transferId,
                        folderId,
                        idx: i,
                        total,
                        data: payload.slice(i * CHUNK, (i + 1) * CHUNK)
                    });
                }
            };

            peerObj.sendManifest = sendManifest;
            peerObj.sendFolderChunks = sendFolderChunks;

            const handleOpen = async () => {
                if (peerObj.status === 'connected') return;
                peerObj.status = 'connected';
                peerObj.lastSeen = Date.now();
                this.addLog(`Conexão P2P WebRTC aberta com ${peerObj.name}`, 'p2p');
                notify(`P2P conectado com ${peerObj.name}! Trocando índices...`, 'success');
                await sendManifest();
                this.render();
            };

            dc.onopen = handleOpen;
            if (dc.readyState === 'open') {
                setTimeout(() => handleOpen(), 0);
            }

            dc.onclose = () => {
                peerObj.status = 'closed';
                this.addLog(`Conexão P2P encerrada com ${peerObj.name}`, 'p2p');
                this.render();
            };

            dc.onmessage = async (ev) => {
                peerObj.lastSeen = Date.now();
                let msg = null;
                try { msg = JSON.parse(ev.data); } catch (_) { return; }

                if (msg.type === 'HELLO') {
                    peerObj.name = msg.deviceName || peerObj.name;
                    peerObj.id = msg.deviceId || peerObj.id;
                    const want = [];
                    const remoteMan = msg.manifest || {};
                    for (const [fid, rMeta] of Object.entries(remoteMan)) {
                        if (!this.meta.enabledFolders[fid]) continue;
                        const localHash = this.meta.folders[fid]?.hash || '';
                        if (rMeta.hash && rMeta.hash !== localHash) {
                            want.push(fid);
                        }
                    }
                    if (want.length) {
                        sendJson({ type: 'WANT', folderIds: want });
                    }
                    this.render();
                } else if (msg.type === 'WANT' && Array.isArray(msg.folderIds)) {
                    for (const fid of msg.folderIds) {
                        await sendFolderChunks(fid);
                    }
                } else if (msg.type === 'FOLDER_CHUNK') {
                    let bucket = peerObj.incomingChunks.get(msg.transferId);
                    if (!bucket) {
                        bucket = new Array(msg.total);
                        peerObj.incomingChunks.set(msg.transferId, bucket);
                    }
                    bucket[msg.idx] = msg.data;
                    let readyCount = 0;
                    for (let i = 0; i < bucket.length; i++) if (typeof bucket[i] === 'string') readyCount++;
                    if (readyCount === msg.total) {
                        peerObj.incomingChunks.delete(msg.transferId);
                        try {
                            const fullText = bucket.join('');
                            const plain = await decryptPayloadIfNeeded(fullText, this.meta.passphrase);
                            const folderObj = JSON.parse(plain);
                            await this.applyIncomingFolder(msg.folderId, folderObj, `P2P (${peerObj.name})`);
                            this.render();
                            this.refreshInjectedBadges();
                        } catch (err) {
                            this.addLog(`Erro P2P ao receber "${msg.folderId}": ${err?.message}`, 'conflict');
                            notify(err?.message || 'Erro ao decifrar pacote P2P.', 'error');
                        }
                    }
                }
            };
        },

        pushChangedToWebRtcPeers(folderIds) {
            this.peers.forEach((peer) => {
                if (peer.kind === 'webrtc' && peer.status === 'connected' && typeof peer.sendFolderChunks === 'function') {
                    folderIds.forEach(fid => {
                        if (this.meta.enabledFolders[fid]) peer.sendFolderChunks(fid);
                    });
                }
            });
        },

        async createP2pOffer() {
            if (typeof RTCPeerConnection === 'undefined') {
                notify('WebRTC não suportado neste navegador.', 'error');
                return '';
            }
            const pc = new RTCPeerConnection(this.buildRtcConfig());
            const dc = pc.createDataChannel('societe-syncthing', { ordered: true });
            const key = `rtc_${Date.now().toString(36)}`;
            this.setupDataChannel(key, pc, dc, 'Peer Remoto');
            this._p2pPendingOffer = { key, pc, dc };

            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            await this.waitForIceComplete(pc);

            const tokenObj = {
                t: 'offer',
                id: this.meta.deviceId,
                name: this.meta.deviceName,
                sdp: pc.localDescription
            };
            const token = 'SYNC1:' + toB64(new TextEncoder().encode(JSON.stringify(tokenObj)));
            this._p2pLastOfferToken = token;
            this.addLog('Convite P2P (SYNC1) gerado para pareamento', 'p2p');
            this.render();
            return token;
        },

        async acceptP2pOffer(rawOfferToken) {
            const clean = String(rawOfferToken || '').trim();
            if (!clean.startsWith('SYNC1:')) throw new Error('Cole um convite válido iniciado por SYNC1:');
            const parsed = JSON.parse(new TextDecoder().decode(fromB64(clean.slice(6))));
            if (!parsed?.sdp) throw new Error('Convite SYNC1 inválido.');

            const pc = new RTCPeerConnection(this.buildRtcConfig());
            const key = `rtc_${Date.now().toString(36)}`;
            pc.ondatachannel = (ev) => {
                this.setupDataChannel(key, pc, ev.channel, parsed.name || 'Peer Oferta');
            };
            await pc.setRemoteDescription(parsed.sdp);
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            await this.waitForIceComplete(pc);

            const ansObj = {
                t: 'answer',
                id: this.meta.deviceId,
                name: this.meta.deviceName,
                sdp: pc.localDescription
            };
            const token = 'ANS1:' + toB64(new TextEncoder().encode(JSON.stringify(ansObj)));
            this._p2pLastAnswerToken = token;
            this.addLog(`Resposta P2P (ANS1) gerada para "${parsed.name || 'dispositivo'}"`, 'p2p');
            this.render();
            return token;
        },

        async finalizeP2pAnswer(rawAnswerToken) {
            if (!this._p2pPendingOffer?.pc) {
                throw new Error('Gere primeiro o Convite P2P (passo 1) neste dispositivo.');
            }
            const clean = String(rawAnswerToken || '').trim();
            if (!clean.startsWith('ANS1:')) throw new Error('Cole uma resposta válida iniciada por ANS1:');
            const parsed = JSON.parse(new TextDecoder().decode(fromB64(clean.slice(5))));
            if (!parsed?.sdp) throw new Error('Token ANS1 inválido.');

            const peer = this.peers.get(this._p2pPendingOffer.key);
            if (peer && parsed.name) peer.name = parsed.name;
            if (peer && parsed.id) peer.id = parsed.id;
            await this._p2pPendingOffer.pc.setRemoteDescription(parsed.sdp);
            this._p2pPendingOffer = null;
            this.addLog(`Handshake P2P finalizado com "${parsed.name || 'Peer'}"`, 'p2p');
            this.render();
        },

        async testP2pLoopback() {
            if (typeof RTCPeerConnection === 'undefined') {
                notify('WebRTC indisponível.', 'error');
                return;
            }
            const pcA = new RTCPeerConnection();
            const pcB = new RTCPeerConnection();
            const dcA = pcA.createDataChannel('societe-loopback');
            const dcBPromise = new Promise(res => { pcB.ondatachannel = ev => res(ev.channel); });

            pcA.onicecandidate = e => { if (e.candidate) pcB.addIceCandidate(e.candidate).catch(() => {}); };
            pcB.onicecandidate = e => { if (e.candidate) pcA.addIceCandidate(e.candidate).catch(() => {}); };

            await pcA.setLocalDescription(await pcA.createOffer());
            await pcB.setRemoteDescription(pcA.localDescription);
            await pcB.setLocalDescription(await pcB.createAnswer());
            await pcA.setRemoteDescription(pcB.localDescription);

            const dcB = await dcBPromise;
            this.setupDataChannel('loopback_a', pcA, dcA, 'Loopback Teste (Este PC)');
            dcB.onmessage = (ev) => {
                // Responde HELLO espelhado
                try {
                    const m = JSON.parse(ev.data);
                    if (m.type === 'HELLO') {
                        dcB.send(JSON.stringify({
                            type: 'HELLO',
                            deviceId: 'LOOPBACK-TEST',
                            deviceName: 'Loopback WebRTC OK',
                            manifest: {}
                        }));
                    }
                } catch (_) {}
            };
            notify('Loopback WebRTC DataChannel conectado com sucesso!', 'success');
        },

        // ---------- TRANSPORTE 5: SALA EM TEMPO REAL E2EE + QR CODE (PC <-> SMARTPHONE) ----------
        async ensureQrLib() {
            if (typeof window.qrcode === 'function') return true;
            if (this._qrLibPromise) return this._qrLibPromise;
            this._qrLibPromise = new Promise((resolve) => {
                const s = document.createElement('script');
                s.src = QR_LIB_URL;
                s.async = true;
                s.onload = () => resolve(typeof window.qrcode === 'function');
                s.onerror = () => resolve(false);
                document.head.appendChild(s);
            });
            return this._qrLibPromise;
        },

        buildQrSvg(text) {
            if (!text || typeof window.qrcode !== 'function') return '';
            try {
                const qr = window.qrcode(0, 'M');
                qr.addData(text);
                qr.make();
                return qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
            } catch (_) {
                return '';
            }
        },

        getRoomPairingUrl() {
            const r = this.meta.room;
            if (!r?.active || !r.roomId || !r.roomKey) return '';
            const base = `${window.location.origin}${window.location.pathname}`;
            return `${base}#syncRoom=${encodeURIComponent(r.roomId)}&k=${encodeURIComponent(r.roomKey)}`;
        },

        getRoomShortCode() {
            const r = this.meta.room;
            if (!r?.active || !r.roomId || !r.roomKey) return '';
            return `${r.roomId}:${r.roomKey}`;
        },

        parsePairingInput(raw) {
            const clean = String(raw || '').trim();
            if (!clean) return null;
            // Suporta URL completa com #syncRoom=...&k=... ou ?syncRoom=...&k=...
            try {
                if (clean.includes('syncRoom=')) {
                    const part = clean.includes('#') ? clean.split('#')[1] : (clean.includes('?') ? clean.split('?')[1] : clean);
                    const params = new URLSearchParams(part);
                    const roomId = (params.get('syncRoom') || '').trim();
                    const roomKey = (params.get('k') || '').trim();
                    if (/^[a-zA-Z0-9_-]{6,40}$/.test(roomId) && roomKey.length >= 8) {
                        return { roomId, roomKey };
                    }
                }
            } catch (_) {}
            // Suporta código curto ROOMID:KEY
            if (clean.includes(':')) {
                const [rId, rKey] = clean.split(':').map(s => s.trim());
                if (/^[a-zA-Z0-9_-]{6,40}$/.test(rId) && rKey && rKey.length >= 8) {
                    return { roomId: rId, roomKey: rKey };
                }
            }
            return null;
        },

        async createSyncRoom() {
            const roomId = `RM_${randomToken(10)}`;
            const roomKey = randomToken(24);
            this.meta.room = {
                active: true,
                roomId,
                roomKey,
                pairedAt: Date.now(),
                lastPullAt: 0
            };
            this.roomSignalsSeen.clear();
            this.saveMeta();
            await this.ensureQrLib();
            this.startRoomRealtime();
            await this.scanFolders({ triggerAutoTargets: false });
            await this.syncRoomPush(null, true);
            this.addLog(`Sala QR em tempo real criada (${roomId})`, 'sync');
            notify('QR Code gerado! Escaneie no smartphone para sincronizar em tempo real.', 'success');
            this.render();
            return this.meta.room;
        },

        async joinSyncRoom(roomId, roomKey, { openTab = false } = {}) {
            if (!/^[a-zA-Z0-9_-]{6,40}$/.test(String(roomId || '')) || String(roomKey || '').length < 8) {
                throw new Error('Código/QR da Sala inválido.');
            }
            this.meta.room = {
                active: true,
                roomId: String(roomId).trim(),
                roomKey: String(roomKey).trim(),
                pairedAt: Date.now(),
                lastPullAt: 0
            };
            this.roomSignalsSeen.clear();
            this.saveMeta();
            await this.ensureQrLib();
            this.startRoomRealtime();
            await this.syncRoomPull(true);
            await this.syncRoomPush(null, false);
            this.addLog(`Conectado em tempo real à Sala ${roomId}`, 'sync');
            notify('Dispositivo pareado! Sincronização em tempo real ativa.', 'success');
            if (openTab) this.activeTab = 'peers';
            this.render();
        },

        leaveSyncRoom() {
            if (this.roomTimer) { clearInterval(this.roomTimer); this.roomTimer = null; }
            this.stopQrScanner();
            this.meta.room = { active: false, roomId: '', roomKey: '', pairedAt: 0, lastPullAt: 0 };
            this.roomSignalsSeen.clear();
            for (const [k, p] of [...this.peers.entries()]) {
                if (p.kind === 'room') this.peers.delete(k);
            }
            this.saveMeta();
            this.addLog('Sala em tempo real desconectada', 'sync');
            notify('Sala desconectada.', 'info');
            this.render();
        },

        checkUrlPairingHash() {
            try {
                const rawHash = (window.location.hash || '').replace(/^#/, '');
                const rawSearch = (window.location.search || '').replace(/^\?/, '');
                const parsed = this.parsePairingInput(rawHash) || this.parsePairingInput(rawSearch);
                if (!parsed) return false;
                // Remove token sensível da URL imediatamente
                try {
                    const cleanUrl = `${window.location.pathname}${rawHash.includes('syncRoom=') ? '' : window.location.hash}`;
                    window.history.replaceState(null, '', cleanUrl || '/');
                } catch (_) {}
                this.joinSyncRoom(parsed.roomId, parsed.roomKey, { openTab: true }).catch(() => {});
                return true;
            } catch (_) {
                return false;
            }
        },

        async syncRoomPush(specificIds = null, includeAllIfEmpty = false) {
            const room = this.meta.room;
            if (!room?.active || !room.roomId || !room.roomKey) return false;
            if (this._isApplyingRemote) return false;
            if (this.roomPushBusy) {
                this._pendingPushIds = new Set([...(this._pendingPushIds || []), ...(Array.isArray(specificIds) ? specificIds : [])]);
                return false;
            }

            this.roomPushBusy = true;
            try {
                await this.scanFolders({ triggerAutoTargets: false });
                const ids = Array.isArray(specificIds) && specificIds.length
                    ? specificIds
                    : FOLDER_CATALOG.filter(f => this.meta.enabledFolders[f.id]).map(f => f.id);

                const foldersPayload = {};
                const pushedHashes = {};
                for (const id of ids) {
                    if (!this.meta.enabledFolders[id]) continue;
                    const data = this.readFolderData(id);
                    if (!data || data.empty) continue;
                    const st = this.meta.folders[id] || {};
                    const plain = JSON.stringify({
                        folderId: id,
                        rev: st.rev || 1,
                        hash: st.hash,
                        prevHashes: Array.isArray(st.supersededHashes) ? st.supersededHashes.slice(-15) : [],
                        updatedAt: st.updatedAt || Date.now(),
                        updatedBy: this.meta.deviceName,
                        entries: data.entries
                    });
                    const cipher = await encryptPayloadIfNeeded(plain, room.roomKey);
                    foldersPayload[id] = {
                        rev: st.rev || 1,
                        hash: st.hash,
                        prevHashes: Array.isArray(st.supersededHashes) ? st.supersededHashes.slice(-15) : [],
                        updatedAt: st.updatedAt || Date.now(),
                        updatedBy: this.meta.deviceName,
                        cipher
                    };
                    pushedHashes[id] = st.hash;
                }

                if (!includeAllIfEmpty && !Object.keys(foldersPayload).length && specificIds) {
                    return false;
                }

                const body = {
                    devices: {
                        [this.meta.deviceId]: {
                            id: this.meta.deviceId,
                            name: this.meta.deviceName,
                            lastSeen: Date.now()
                        }
                    },
                    folders: foldersPayload
                };

                const res = await fetch(`/api/sync?room=${encodeURIComponent(room.roomId)}`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(body)
                });
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                Object.entries(pushedHashes).forEach(([fid, h]) => {
                    if (this.meta.folders[fid] && this.meta.folders[fid].hash === h) {
                        this.meta.folders[fid].lastSyncedHash = h;
                    }
                });
                this.saveMeta();
                const json = await res.json();
                if (json?.ok && json.room) {
                    await this.ingestRoomSnapshot(json.room);
                }
                return true;
            } finally {
                this.roomPushBusy = false;
                if (this._pendingPushIds?.size) {
                    const queued = [...this._pendingPushIds];
                    this._pendingPushIds.clear();
                    this.syncRoomPush(queued, false).catch(() => {});
                }
            }
        },

        async sendRoomHeartbeat() {
            const room = this.meta.room;
            if (!room?.active || !room.roomId || !room.roomKey || this.roomPushBusy || this._isApplyingRemote) return false;
            try {
                const res = await fetch(`/api/sync?room=${encodeURIComponent(room.roomId)}`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        devices: {
                            [this.meta.deviceId]: {
                                id: this.meta.deviceId,
                                name: this.meta.deviceName,
                                lastSeen: Date.now()
                            }
                        }
                    })
                });
                if (!res.ok) return false;
                const json = await res.json();
                if (json?.ok && json.room && !this.roomPushBusy && !this._isApplyingRemote) {
                    await this.ingestRoomSnapshot(json.room);
                }
                return true;
            } catch (_) {
                return false;
            }
        },

        async syncRoomPull(force = false) {
            const room = this.meta.room;
            if (!room?.active || !room.roomId || !room.roomKey || this.roomPollBusy || this.roomPushBusy || this._isApplyingRemote) return false;
            this.roomPollBusy = true;
            try {
                const res = await fetch(`/api/sync?room=${encodeURIComponent(room.roomId)}${force ? '&force=1' : ''}&_=${Date.now()}`, {
                    method: 'GET',
                    cache: 'no-store',
                    headers: { 'Cache-Control': 'no-cache' }
                });
                if (!res.ok) return false;
                const json = await res.json();
                if (json?.ok && json.room && !this.roomPushBusy && !this._isApplyingRemote) {
                    this.meta.room.lastPullAt = Date.now();
                    await this.ingestRoomSnapshot(json.room);
                    return true;
                }
            } catch (_) {
            } finally {
                this.roomPollBusy = false;
            }
            return false;
        },

        async ingestRoomSnapshot(roomData) {
            if (!roomData || typeof roomData !== 'object') return;
            const room = this.meta.room;

            // Atualiza presença dos dispositivos conectados na sala
            if (roomData.devices && typeof roomData.devices === 'object') {
                Object.values(roomData.devices).forEach(dev => {
                    if (!dev?.id || dev.id === this.meta.deviceId) return;
                    const pKey = `room_${dev.id}`;
                    const online = (Date.now() - Number(dev.lastSeen || 0)) < 45000;
                    this.peers.set(pKey, {
                        id: dev.id,
                        name: `${dev.name || 'Dispositivo'} (Sala QR)`,
                        kind: 'room',
                        status: online ? 'online' : 'recent',
                        lastSeen: Number(dev.lastSeen || Date.now())
                    });
                });
            }

            // Aplica pastas atualizadas
            let updatedAny = false;
            if (roomData.folders && typeof roomData.folders === 'object' && room?.roomKey) {
                for (const [fid, remoteMeta] of Object.entries(roomData.folders)) {
                    if (!this.meta.enabledFolders[fid]) continue;
                    const localHash = this.meta.folders[fid]?.hash || '';
                    if (remoteMeta.hash && remoteMeta.hash === localHash) {
                        if (this.meta.folders[fid] && this.meta.folders[fid].lastSyncedHash !== localHash) {
                            this.meta.folders[fid].lastSyncedHash = localHash;
                            this.saveMeta();
                        }
                        continue;
                    }
                    if (!remoteMeta.cipher) continue;
                    try {
                        const plain = await decryptPayloadIfNeeded(remoteMeta.cipher, room.roomKey);
                        const folderObj = JSON.parse(plain);
                        const mergedPrev = [
                            ...(Array.isArray(folderObj.prevHashes) ? folderObj.prevHashes : []),
                            ...(Array.isArray(remoteMeta.prevHashes) ? remoteMeta.prevHashes : [])
                        ];
                        folderObj.prevHashes = mergedPrev;
                        const applyRes = await this.applyIncomingFolder(fid, folderObj, remoteMeta.updatedBy || 'Sala QR');
                        if (applyRes.status === 'updated' || applyRes.status === 'conflict_remote_kept') {
                            updatedAny = true;
                        }
                    } catch (_) {}
                }
            }

            // Sinalização WebRTC automática na sala (P2P < 50ms quando suportado pelo NAT)
            if (Array.isArray(roomData.signals) && room?.roomKey) {
                await this.handleRoomWebRtcSignals(roomData.signals, roomData.devices || {});
            }

            if (updatedAny) {
                this.render();
                this.refreshInjectedBadges();
            } else if (this.activeTab === 'peers' || document.getElementById('sync-room-devices-list')) {
                this.renderStatusBadges();
            }
        },

        async handleRoomWebRtcSignals(signals, devices) {
            if (typeof RTCPeerConnection === 'undefined') return;
            const room = this.meta.room;
            if (!room?.active) return;

            for (const sig of signals) {
                if (!sig?.id || sig.from === this.meta.deviceId || this.roomSignalsSeen.has(sig.id)) continue;
                if (sig.to !== 'all' && sig.to !== this.meta.deviceId) continue;
                this.roomSignalsSeen.add(sig.id);

                try {
                    const plain = await decryptPayloadIfNeeded(sig.payload, room.roomKey);
                    const msg = JSON.parse(plain);
                    const rtcKey = `room_rtc_${sig.from}`;
                    if (sig.type === 'offer' && msg?.sdp) {
                        const pc = new RTCPeerConnection(this.buildRtcConfig());
                        pc.ondatachannel = (ev) => {
                            this.setupDataChannel(rtcKey, pc, ev.channel, `${msg.name || 'Dispositivo'} (P2P Direto)`);
                        };
                        await pc.setRemoteDescription(msg.sdp);
                        const ans = await pc.createAnswer();
                        await pc.setLocalDescription(ans);
                        await this.waitForIceComplete(pc, 2500);
                        const ansPayload = await encryptPayloadIfNeeded(JSON.stringify({
                            name: this.meta.deviceName,
                            sdp: pc.localDescription
                        }), room.roomKey);
                        await fetch(`/api/sync?room=${encodeURIComponent(room.roomId)}`, {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                                signals: [{
                                    id: `ans_${this.meta.deviceId}_${sig.from}_${Date.now().toString(36)}`,
                                    from: this.meta.deviceId,
                                    to: sig.from,
                                    type: 'answer',
                                    payload: ansPayload,
                                    ts: Date.now()
                                }]
                            })
                        });
                    } else if (sig.type === 'answer' && msg?.sdp) {
                        const existing = this._roomRtcPending?.get(sig.from);
                        if (existing?.pc && existing.pc.signalingState === 'have-local-offer') {
                            await existing.pc.setRemoteDescription(msg.sdp);
                        }
                    }
                } catch (_) {}
            }

            // Dispositivo com ID lexicograficamente menor inicia oferta P2P automática se ainda não conectado
            this._roomRtcPending = this._roomRtcPending || new Map();
            const remoteIds = Object.keys(devices).filter(id => id !== this.meta.deviceId && (Date.now() - (devices[id]?.lastSeen || 0)) < 45000);
            for (const remoteId of remoteIds) {
                if (this.meta.deviceId >= remoteId) continue;
                const rtcKey = `room_rtc_${remoteId}`;
                const curPeer = this.peers.get(rtcKey);
                if (curPeer && (curPeer.status === 'connected' || curPeer.status === 'connecting')) continue;
                if (this._roomRtcPending.has(remoteId)) continue;

                const pc = new RTCPeerConnection(this.buildRtcConfig());
                const dc = pc.createDataChannel('societe-syncthing', { ordered: true });
                this.setupDataChannel(rtcKey, pc, dc, `${devices[remoteId]?.name || 'Dispositivo'} (P2P Direto)`);
                this._roomRtcPending.set(remoteId, { pc, ts: Date.now() });
                try {
                    const offer = await pc.createOffer();
                    await pc.setLocalDescription(offer);
                    await this.waitForIceComplete(pc, 2500);
                    const offerPayload = await encryptPayloadIfNeeded(JSON.stringify({
                        name: this.meta.deviceName,
                        sdp: pc.localDescription
                    }), room.roomKey);
                    await fetch(`/api/sync?room=${encodeURIComponent(room.roomId)}`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            signals: [{
                                id: `off_${this.meta.deviceId}_${remoteId}`,
                                from: this.meta.deviceId,
                                to: remoteId,
                                type: 'offer',
                                payload: offerPayload,
                                ts: Date.now()
                            }]
                        })
                    });
                } catch (_) {}
            }
        },

        startRoomRealtime() {
            if (this.roomTimer) clearInterval(this.roomTimer);
            if (!this.meta.room?.active || !this.meta.room.roomId) return;

            // Anuncia presença (apenas status do dispositivo, sem reenviar pastas) e puxa a cada 2s em segundo plano
            let heartbeatCounter = 0;
            this.roomTimer = setInterval(() => {
                if (!this.meta.room?.active || document.hidden) return;
                heartbeatCounter++;
                if (heartbeatCounter % 10 === 0) {
                    this.sendRoomHeartbeat().catch(() => {});
                } else {
                    this.syncRoomPull(heartbeatCounter % 2 === 0).catch(() => {});
                }
            }, 2000);
        },

        async startQrScanner() {
            const box = document.getElementById('sync-qr-scanner-box');
            const video = document.getElementById('sync-qr-video');
            const msgEl = document.getElementById('sync-qr-scanner-msg');
            if (!navigator.mediaDevices?.getUserMedia) {
                notify('Câmera indisponível neste navegador. Use a câmera nativa do celular no QR Code do PC ou cole o código.', 'warning');
                return;
            }
            if (box) box.classList.remove('hidden');
            try {
                this._qrStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
                if (video) {
                    video.srcObject = this._qrStream;
                    await video.play();
                }
                if (typeof window.BarcodeDetector !== 'function') {
                    if (msgEl) msgEl.textContent = 'Câmera ativa, mas este navegador não tem BarcodeDetector nativo. Aponte o app Câmera do celular para o QR Code ou cole o código ao lado.';
                    return;
                }
                const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
                if (msgEl) msgEl.textContent = 'Aponte a câmera para o QR Code exibido no PC...';
                this._qrScanning = true;
                const tick = async () => {
                    if (!this._qrScanning || !video || video.readyState < 2) return;
                    try {
                        const codes = await detector.detect(video);
                        if (codes?.length) {
                            const val = codes[0].rawValue || '';
                            const parsed = this.parsePairingInput(val);
                            if (parsed) {
                                this.stopQrScanner();
                                await this.joinSyncRoom(parsed.roomId, parsed.roomKey, { openTab: true });
                                return;
                            }
                        }
                    } catch (_) {}
                    if (this._qrScanning) this._qrScanTimer = setTimeout(tick, 280);
                };
                this._qrScanTimer = setTimeout(tick, 300);
            } catch (err) {
                if (msgEl) msgEl.textContent = `Câmera bloqueada (${err?.message || 'permissão negada'}). Aponte o app Câmera do celular ou cole o código.`;
            }
        },

        stopQrScanner() {
            this._qrScanning = false;
            if (this._qrScanTimer) { clearTimeout(this._qrScanTimer); this._qrScanTimer = null; }
            if (this._qrStream) {
                try { this._qrStream.getTracks().forEach(t => t.stop()); } catch (_) {}
                this._qrStream = null;
            }
            const video = document.getElementById('sync-qr-video');
            if (video) video.srcObject = null;
            document.getElementById('sync-qr-scanner-box')?.classList.add('hidden');
        },

        hookStorageWrites() {
            if (this._storageHooked || typeof Storage === 'undefined') return;
            this._storageHooked = true;
            const tracked = new Set(FOLDER_CATALOG.flatMap(f => f.storageKeys));
            const self = this;
            const origSet = Storage.prototype.setItem;
            Storage.prototype.setItem = function (key, value) {
                origSet.call(this, key, value);
                if (this === window.localStorage && tracked.has(key) && !self._isApplyingRemote) {
                    clearTimeout(self._storageDebouncedTimer);
                    self._storageDebouncedTimer = setTimeout(() => {
                        self.scanFolders({ triggerAutoTargets: true });
                    }, 120);
                }
            };
        },

        // ---------- SINCRONIZAÇÃO GERAL & BOTÕES NOS APPS ----------
        async syncAll(specificFolderId = null) {
            const ids = specificFolderId ? [specificFolderId] : null;
            await this.scanFolders({ triggerAutoTargets: false });
            this.broadcastFolders(ids);
            this.pushChangedToWebRtcPeers(ids || FOLDER_CATALOG.filter(f => this.meta.enabledFolders[f.id]).map(f => f.id));

            let usedTransport = 'Multi-aba';
            if (this.meta.room?.active && this.meta.room.roomId) {
                await this.syncRoomPull(true).catch(() => {});
                await this.syncRoomPush(ids, true).catch(() => {});
                usedTransport = `Sala QR Tempo Real (${this.meta.room.roomId})`;
            }
            if (this.localDirHandle) {
                await this.syncWithLocalFolder({ silent: true, specificIds: ids });
                usedTransport += ` + Pasta "${this.localDirName}"`;
            }
            if (window.GoogleDriveManager?.hasValidToken?.(false)) {
                await this.syncWithGoogleDrive({ silent: true });
                usedTransport += ' + Google Drive';
            }
            this.addLog(`Sincronização executada (${specificFolderId || 'todas as pastas'} · ${usedTransport})`, 'sync');
            notify(`Sincronizado via ${usedTransport}!`, 'success');
            this.render();
            this.refreshInjectedBadges();
        },

        injectAppButtons() {
            if (this._injecting) return;
            this._injecting = true;
            let added = 0;
            try {
                FOLDER_CATALOG.forEach(f => {
                    if (!f.btnSelector) return;
                    const anchor = document.querySelector(f.btnSelector);
                    if (!anchor || !anchor.parentElement) return;
                    const btnId = `societe-sync-btn-${f.id}`;
                    if (document.getElementById(btnId)) return;

                    const btn = document.createElement('button');
                    btn.id = btnId;
                    btn.type = 'button';
                    btn.dataset.syncAppBtn = f.id;
                    btn.title = `Sincronizar "${f.name}" (estilo Syncthing · P2P / Pasta / Drive)`;
                    btn.className = 'px-2.5 py-1.5 rounded-xl bg-teal-600/15 hover:bg-teal-600 text-teal-700 dark:text-teal-300 hover:text-white text-[11px] font-bold inline-flex items-center gap-1 transition shrink-0';
                    btn.innerHTML = `<i class="fas fa-rotate text-[10px]"></i><span>Sync</span>`;
                    btn.addEventListener('click', async () => {
                        btn.querySelector('i')?.classList.add('fa-spin');
                        try {
                            await this.syncAll(f.id);
                        } finally {
                            btn.querySelector('i')?.classList.remove('fa-spin');
                        }
                    });
                    anchor.parentElement.appendChild(btn);
                    added++;
                });
                if (added > 0) this.refreshInjectedBadges();
            } finally {
                this._injecting = false;
            }
        },

        refreshInjectedBadges() {
            FOLDER_CATALOG.forEach(f => {
                const btn = document.getElementById(`societe-sync-btn-${f.id}`);
                if (!btn) return;
                const hasConflict = this.conflicts.some(c => c.folderId === f.id);
                const st = this.meta.folders[f.id] || {};
                const pending = Boolean(st.hash && st.lastSyncedHash && st.hash !== st.lastSyncedHash);
                btn.classList.toggle('ring-2', hasConflict);
                btn.classList.toggle('ring-amber-500', hasConflict);
                const span = btn.querySelector('span');
                const nextLabel = hasConflict ? 'Conflito' : (pending ? 'Sync*' : 'Sync');
                if (span && span.textContent !== nextLabel) {
                    span.textContent = nextLabel;
                }
            });
        },

        renderStatusBadges() {
            const totalEnabled = FOLDER_CATALOG.filter(f => this.meta.enabledFolders[f.id]).length;
            const conflictCnt = this.conflicts.length;
            const peerCnt = [...this.peers.values()].filter(p => p.status === 'online' || p.status === 'connected').length;
            const roomActive = Boolean(this.meta.room?.active && this.meta.room.roomId);

            const sumEl = document.getElementById('sync-summary-pill');
            if (sumEl) {
                sumEl.textContent = conflictCnt
                    ? `${conflictCnt} conflito(s) · ${totalEnabled} pastas`
                    : (roomActive ? `Tempo Real (${this.meta.room.roomId})` : `${totalEnabled} pastas monitoradas`);
                sumEl.className = `px-2 py-0.5 rounded-full text-[10px] font-bold ${conflictCnt ? 'bg-amber-500/20 text-amber-600 dark:text-amber-300' : (roomActive ? 'bg-teal-500/20 text-teal-600 dark:text-teal-300' : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400')}`;
            }
            const dirEl = document.getElementById('sync-dir-pill');
            if (dirEl) {
                dirEl.textContent = this.localDirHandle ? `Pasta: ${this.localDirName}` : 'Pasta Local: não vinculada';
            }
            const peerEl = document.getElementById('sync-peers-pill');
            if (peerEl) {
                peerEl.textContent = `${peerCnt} nó(s) ativo(s)`;
            }
        },

        render() {
            this.renderStatusBadges();
            const card = document.getElementById('tool-card-sync');
            if (card) {
                card.querySelectorAll('[data-sync-tab]').forEach(b => {
                    const active = b.dataset.syncTab === this.activeTab;
                    b.classList.toggle('accent-bg', active);
                    b.classList.toggle('text-white', active);
                    b.classList.toggle('bg-slate-100', !active);
                    b.classList.toggle('dark:bg-slate-800', !active);
                });
            }

            const host = document.getElementById('sync-panel-host');
            if (!host) return;

            const roomActive = Boolean(this.meta.room?.active && this.meta.room.roomId);
            const pairingUrl = this.getRoomPairingUrl();

            if (this.activeTab === 'folders') {
                const hasFsApi = typeof window.showDirectoryPicker === 'function';
                const driveReady = Boolean(window.GoogleDriveManager?.hasValidToken?.(false));
                host.innerHTML = `
                    <div class="space-y-3 min-w-0">
                        <div class="p-3 rounded-2xl border ${roomActive ? 'border-teal-500/40 bg-teal-500/10' : 'border-violet-500/30 bg-gradient-to-r from-teal-500/10 via-transparent to-sky-500/10'} flex flex-wrap items-center justify-between gap-2.5 text-xs">
                            <div class="flex items-center gap-2.5 min-w-0">
                                <span class="w-8 h-8 rounded-xl ${roomActive ? 'bg-teal-600 text-white' : 'bg-teal-500/15 text-teal-600 dark:text-teal-300'} flex items-center justify-center shrink-0"><i class="fas fa-qrcode text-sm"></i></span>
                                <div class="min-w-0">
                                    <div class="font-extrabold truncate">${roomActive ? `Tempo Real PC ↔ Celular Ativo (${esc(this.meta.room.roomId)})` : 'Sincronizar PC ↔ Celular via QR Code'}</div>
                                    <div class="text-[10px] text-slate-500 dark:text-slate-400 truncate">${roomActive ? `Criptografado AES-256-GCM · Última verificação ${timeAgoPt(this.meta.room.lastPullAt)}` : 'Gere o QR Code no PC e escaneie com a câmera do smartphone.'}</div>
                                </div>
                            </div>
                            <div class="flex items-center gap-1.5 flex-wrap shrink-0">
                                ${roomActive ? `
                                    <button id="sync-show-qr-tab-btn" type="button" class="px-2.5 py-1.5 rounded-xl bg-teal-600 text-white text-[11px] font-bold hover:brightness-110 transition"><i class="fas fa-qrcode mr-1"></i>Ver QR Code</button>
                                    <button id="sync-room-sync-btn" type="button" class="px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-bold"><i class="fas fa-rotate mr-1"></i>Sync Sala</button>
                                ` : `
                                    <button id="sync-room-create-btn" type="button" class="px-2.5 py-1.5 rounded-xl accent-bg text-white text-[11px] font-bold hover:brightness-110 transition"><i class="fas fa-qrcode mr-1"></i>Gerar QR Code</button>
                                    <button id="sync-show-qr-tab-btn" type="button" class="px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-bold"><i class="fas fa-camera mr-1"></i>Escanear</button>
                                `}
                            </div>
                        </div>

                        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                            <button id="sync-now-all-btn" type="button" class="px-3 py-2.5 rounded-2xl accent-bg text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 hover:brightness-110 transition">
                                <i class="fas fa-rotate"></i><span>Sincronizar Tudo</span>
                            </button>
                            <button id="sync-folder-btn" type="button" class="px-3 py-2.5 rounded-2xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition border ${this.localDirHandle ? 'border-emerald-500 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300' : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 hover:brightness-95'}">
                                <i class="fas fa-folder-open"></i><span>${this.localDirHandle ? `Pasta: ${esc(this.localDirName)}` : (hasFsApi ? 'Conectar Pasta Local' : 'Pasta (Desktop)')}</span>
                            </button>
                            <button id="sync-drive-btn" type="button" class="px-3 py-2.5 rounded-2xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition border ${driveReady ? 'border-sky-500 bg-sky-500/10 text-sky-600 dark:text-sky-300' : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 hover:brightness-95'}">
                                <i class="fab fa-google-drive"></i><span>Google Drive Sync</span>
                            </button>
                            <div class="flex gap-1.5">
                                <button id="sync-export-vault-btn" type="button" title="Exportar cofre completo (.societe-sync.json)" class="flex-1 px-2.5 py-2.5 rounded-2xl bg-slate-100 dark:bg-slate-800 hover:brightness-95 text-[11px] font-bold transition">Exportar</button>
                                <label class="flex-1 px-2.5 py-2.5 rounded-2xl bg-slate-100 dark:bg-slate-800 hover:brightness-95 text-[11px] font-bold text-center cursor-pointer transition">
                                    Importar
                                    <input id="sync-import-vault-input" type="file" accept=".json" class="hidden">
                                </label>
                            </div>
                        </div>

                        ${this.localDirHandle ? `
                            <div class="p-2.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                <span><i class="fas fa-folder-tree text-emerald-500 mr-1.5"></i>Pasta local <strong>${esc(this.localDirName)}</strong> vinculada (${timeAgoPt(this.meta.lastFolderSyncAt)}). Aponte para a pasta do <strong>Syncthing Desktop</strong> para replicar entre PC e celular.</span>
                                <button id="sync-disconnect-folder-btn" type="button" class="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10px] font-bold text-rose-500">Desvincular</button>
                            </div>
                        ` : ''}

                        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[420px] overflow-y-auto pr-0.5">
                            ${FOLDER_CATALOG.map(f => {
                                const enabled = this.meta.enabledFolders[f.id] !== false;
                                const st = this.meta.folders[f.id] || {};
                                const confCount = this.conflicts.filter(c => c.folderId === f.id).length;
                                const hasData = Boolean(st.hash);
                                const shortHash = st.hash ? st.hash.slice(0, 8) : 'vazio';
                                return `
                                    <div class="p-3 rounded-2xl border transition flex flex-col justify-between gap-2 min-w-0 ${confCount ? 'border-amber-500/60 bg-amber-500/5' : (enabled ? 'bg-slate-50 dark:bg-slate-800/50 border-slate-200/80 dark:border-slate-700/70' : 'opacity-60 bg-slate-100/50 dark:bg-slate-900 border-slate-200/50 dark:border-slate-800')}">
                                        <div class="flex items-start justify-between gap-2">
                                            <div class="flex items-center gap-2 min-w-0">
                                                <span class="w-8 h-8 rounded-xl accent-soft-bg accent-text flex items-center justify-center shrink-0"><i class="fas ${esc(f.icon)} text-xs"></i></span>
                                                <div class="min-w-0">
                                                    <div class="font-extrabold text-xs truncate">${esc(f.name)}</div>
                                                    <div class="text-[10px] text-slate-400 truncate">${esc(f.cat)} · ${hasData ? `${formatBytes(st.sizeBytes)} · rev ${st.rev || 1}` : 'sem dados locais'}</div>
                                                </div>
                                            </div>
                                            <input type="checkbox" data-sync-toggle-folder="${esc(f.id)}" ${enabled ? 'checked' : ''} title="Ativar sincronização desta pasta" class="accent-emerald-500 mt-1 cursor-pointer">
                                        </div>
                                        <div class="flex items-center justify-between gap-2 pt-1 border-t border-slate-200/50 dark:border-slate-700/50 text-[10px]">
                                            <span class="font-mono text-slate-500 truncate">#${esc(shortHash)} · ${confCount ? `<strong class="text-amber-500">${confCount} conflito(s)</strong>` : timeAgoPt(st.updatedAt)}</span>
                                            <button type="button" data-sync-one="${esc(f.id)}" ${!enabled ? 'disabled' : ''} class="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-bold hover:brightness-95 disabled:opacity-40 shrink-0">
                                                <i class="fas fa-rotate mr-1"></i>Sync
                                            </button>
                                        </div>
                                    </div>
                                `;
                            }).join('')}
                        </div>
                    </div>
                `;
            } else if (this.activeTab === 'peers') {
                const peerList = [...this.peers.values()];
                const qrSvg = roomActive ? this.buildQrSvg(pairingUrl) : '';
                if (roomActive && !qrSvg) {
                    this.ensureQrLib().then((ok) => {
                        if (!ok) return;
                        const box = document.getElementById('sync-qr-box');
                        if (box) box.innerHTML = this.buildQrSvg(this.getRoomPairingUrl()) || '<span class="text-[10px] text-slate-400">Copie o link abaixo</span>';
                    });
                }
                host.innerHTML = `
                    <div class="space-y-3 text-xs min-w-0">
                        <div class="p-3.5 rounded-2xl bg-gradient-to-br from-teal-500/10 via-transparent to-sky-500/10 border border-teal-500/30 space-y-3">
                            <div class="flex flex-wrap items-center justify-between gap-2">
                                <div>
                                    <div class="font-extrabold text-sm flex items-center gap-1.5"><i class="fas fa-qrcode text-teal-500"></i><span>Pareamento Instantâneo PC ↔ Celular (Tempo Real)</span></div>
                                    <div class="text-[10px] text-slate-500 dark:text-slate-400">Escaneie o QR Code com a câmera do smartphone ou cole o código para sincronizar Kanban e apps em tempo real (E2EE).</div>
                                </div>
                                ${roomActive ? `<span class="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 text-[10px] font-bold">Sala Ativa</span>` : ''}
                            </div>

                            ${roomActive ? `
                                <div class="grid grid-cols-1 sm:grid-cols-[170px_1fr] gap-3 items-center">
                                    <div id="sync-qr-box" class="w-[164px] h-[164px] mx-auto p-2 rounded-2xl bg-white border border-slate-200 shadow-sm flex items-center justify-center overflow-hidden">
                                        ${qrSvg || '<span class="text-[10px] text-slate-500 text-center">Gerando QR Code...</span>'}
                                    </div>
                                    <div class="space-y-2 min-w-0">
                                        <div class="text-[11px]">Aponte a <strong>Câmera do Celular</strong> para este QR Code para conectar instantaneamente, ou envie o link/código abaixo:</div>
                                        <div class="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[10px] truncate">${esc(this.getRoomShortCode())}</div>
                                        <div class="flex flex-wrap gap-1.5">
                                            <button id="sync-room-copy-url-btn" type="button" class="px-2.5 py-1.5 rounded-xl accent-bg text-white text-[11px] font-bold hover:brightness-110">Copiar Link QR</button>
                                            <button id="sync-room-copy-code-btn" type="button" class="px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-bold">Copiar Código</button>
                                            <button id="sync-room-sync-btn" type="button" class="px-2.5 py-1.5 rounded-xl bg-emerald-600 text-white text-[11px] font-bold">Sync Agora</button>
                                            <button id="sync-room-leave-btn" type="button" class="px-2.5 py-1.5 rounded-xl bg-rose-500/15 text-rose-500 text-[11px] font-bold">Desconectar</button>
                                        </div>
                                    </div>
                                </div>
                            ` : `
                                <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                    <div class="p-3 rounded-2xl bg-white/80 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-700/70 space-y-2">
                                        <div class="font-bold">1. Estou no PC (Gerar QR)</div>
                                        <p class="text-[10px] text-slate-400">Cria uma sala criptografada AES-256-GCM com QR Code para seu celular escanear.</p>
                                        <button id="sync-room-create-btn" type="button" class="w-full px-3 py-2 rounded-xl accent-bg text-white font-bold text-[11px] hover:brightness-110 transition">
                                            <i class="fas fa-qrcode mr-1"></i>Gerar QR Code da Sala
                                        </button>
                                    </div>
                                    <div class="p-3 rounded-2xl bg-white/80 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-700/70 space-y-2">
                                        <div class="font-bold">2. Estou no Celular (Conectar)</div>
                                        <button id="sync-qr-scan-btn" type="button" class="w-full px-3 py-2 rounded-xl bg-teal-600 text-white font-bold text-[11px] hover:brightness-110 transition">
                                            <i class="fas fa-camera mr-1"></i>Escanear QR Code com Câmera
                                        </button>
                                        <div class="flex gap-1.5">
                                            <input id="sync-room-join-input" type="text" placeholder="Ou cole link/código RM_...:CHAVE" class="flex-1 min-w-0 px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-[10px]">
                                            <button id="sync-room-join-btn" type="button" class="px-2.5 py-1.5 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-[10px] font-bold shrink-0">Entrar</button>
                                        </div>
                                    </div>
                                </div>
                            `}

                            <div id="sync-qr-scanner-box" class="hidden p-3 rounded-2xl bg-slate-950 text-white space-y-2">
                                <div class="flex items-center justify-between gap-2">
                                    <span id="sync-qr-scanner-msg" class="text-[11px] font-bold">Iniciando câmera...</span>
                                    <button id="sync-qr-scan-stop-btn" type="button" class="px-2 py-1 rounded-lg bg-rose-600 text-white text-[10px] font-bold">Fechar Câmera</button>
                                </div>
                                <video id="sync-qr-video" playsinline muted class="w-full max-h-56 rounded-xl bg-black object-cover"></video>
                            </div>
                        </div>

                        <div class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 flex flex-wrap items-center justify-between gap-2">
                            <div class="min-w-0">
                                <div class="text-[10px] uppercase font-bold text-slate-400">Meu Device ID (Syncthing Style)</div>
                                <div class="font-mono font-bold text-[11px] sm:text-xs break-all text-teal-600 dark:text-teal-300">${esc(this.meta.deviceId)}</div>
                                <div class="text-[10px] text-slate-400 mt-0.5">Dispositivo: <strong>${esc(this.meta.deviceName)}</strong></div>
                            </div>
                            <div class="flex items-center gap-1.5 shrink-0">
                                <button id="sync-copy-deviceid-btn" type="button" class="px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-bold">Copiar ID</button>
                                <button id="sync-loopback-test-btn" type="button" class="px-2.5 py-1.5 rounded-xl bg-teal-600/15 text-teal-600 dark:text-teal-300 text-[11px] font-bold">Testar P2P</button>
                            </div>
                        </div>

                        <div class="space-y-2">
                            <div class="font-extrabold">Nós &amp; Dispositivos Detectados (${peerList.length})</div>
                            ${peerList.length === 0 ? `
                                <div class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-dashed border-slate-300 dark:border-slate-700 text-center text-[11px] text-slate-400">
                                    Nenhum outro dispositivo detectado ainda. Gere ou escaneie o QR Code acima.
                                </div>
                            ` : peerList.map(p => `
                                <div class="p-2.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/70 flex items-center justify-between gap-2">
                                    <div class="min-w-0">
                                        <div class="font-bold truncate">${esc(p.name)}</div>
                                        <div class="text-[10px] font-mono text-slate-400 truncate">${esc(p.id)} · ${p.kind.toUpperCase()} · ${timeAgoPt(p.lastSeen)}</div>
                                    </div>
                                    <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${p.status === 'connected' || p.status === 'online' ? 'bg-emerald-500/15 text-emerald-500' : 'bg-slate-200 dark:bg-slate-700 text-slate-400'}">${esc(p.status)}</span>
                                </div>
                            `).join('')}
                        </div>

                        <details class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/70">
                            <summary class="font-extrabold cursor-pointer">Pareamento Manual Offline P2P (WebRTC Token SYNC1/ANS1)</summary>
                            <div class="grid grid-cols-1 md:grid-cols-2 gap-2.5 mt-2.5">
                                <div class="space-y-1.5">
                                    <button id="sync-p2p-offer-btn" type="button" class="w-full px-3 py-2 rounded-xl accent-bg text-white font-bold text-[11px] hover:brightness-110 transition">1. Criar Convite P2P (Dispositivo A)</button>
                                    <textarea id="sync-p2p-offer-out" rows="2" readonly placeholder="Clique acima para gerar o código SYNC1:..." class="w-full px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[10px]">${esc(this._p2pLastOfferToken)}</textarea>
                                    <div class="flex gap-1.5">
                                        <input id="sync-p2p-answer-in" type="text" placeholder="3. Cole ANS1:... recebido do Dispositivo B" class="flex-1 min-w-0 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[10px]">
                                        <button id="sync-p2p-finalize-btn" type="button" class="px-2.5 py-1.5 rounded-xl bg-emerald-600 text-white text-[10px] font-bold shrink-0">Conectar</button>
                                    </div>
                                </div>
                                <div class="space-y-1.5">
                                    <div class="flex gap-1.5">
                                        <input id="sync-p2p-offer-in" type="text" placeholder="2. Cole SYNC1:... do Dispositivo A" class="flex-1 min-w-0 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[10px]">
                                        <button id="sync-p2p-accept-btn" type="button" class="px-2.5 py-1.5 rounded-xl bg-violet-600 text-white text-[10px] font-bold shrink-0">Aceitar</button>
                                    </div>
                                    <textarea id="sync-p2p-answer-out" rows="2" readonly placeholder="Aqui aparecerá o código ANS1:... para devolver ao Dispositivo A" class="w-full px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[10px]">${esc(this._p2pLastAnswerToken)}</textarea>
                                </div>
                            </div>
                        </details>
                    </div>
                `;
            } else if (this.activeTab === 'conflicts') {
                host.innerHTML = `
                    <div class="space-y-3 text-xs min-w-0">
                        <div class="flex items-center justify-between gap-2">
                            <div class="font-extrabold">Conflitos Preservados (.sync-conflict · ${this.conflicts.length})</div>
                            ${this.conflicts.length ? `<button id="sync-clear-conflicts-btn" type="button" class="px-2.5 py-1 rounded-xl bg-slate-200 dark:bg-slate-800 text-[10px] font-bold">Limpar todos</button>` : ''}
                        </div>
                        ${this.conflicts.length === 0 ? `
                            <div class="p-4 rounded-2xl bg-emerald-500/5 border border-emerald-500/20 text-center text-[11px] text-emerald-600 dark:text-emerald-400">
                                <i class="fas fa-check-circle mr-1"></i>Nenhum conflito pendente — todas as cópias estão íntegras.
                            </div>
                        ` : `
                            <div class="space-y-2 max-h-56 overflow-y-auto">
                                ${this.conflicts.map(c => `
                                    <div class="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 space-y-1.5">
                                        <div class="flex items-center justify-between gap-2">
                                            <span class="font-extrabold truncate">${esc(c.folderName)} · <span class="font-normal text-slate-500">${esc(c.deviceName)}</span></span>
                                            <span class="text-[10px] font-mono text-slate-400 shrink-0">${timeAgoPt(c.ts)}</span>
                                        </div>
                                        <div class="text-[10px] font-mono bg-white/70 dark:bg-slate-900/70 p-2 rounded-xl truncate">${esc(c.preview || '')}</div>
                                        <div class="flex justify-end gap-1.5">
                                            <button type="button" data-sync-restore-conflict="${esc(c.id)}" class="px-2.5 py-1 rounded-lg accent-bg text-white text-[10px] font-bold">Restaurar Esta Versão</button>
                                            <button type="button" data-sync-drop-conflict="${esc(c.id)}" class="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10px] font-bold">Descartar</button>
                                        </div>
                                    </div>
                                `).join('')}
                            </div>
                        `}
                        <div class="space-y-1.5">
                            <div class="font-extrabold">Histórico de Sincronização</div>
                            <div class="max-h-48 overflow-y-auto p-2.5 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800 space-y-1 font-mono text-[10px]">
                                ${this.logs.length === 0 ? '<div class="text-slate-400">Aguardando eventos de sincronização...</div>' : this.logs.slice(0, 30).map(l => `
                                    <div class="flex gap-2">
                                        <span class="text-slate-400 shrink-0">${new Date(l.ts).toLocaleTimeString('pt-BR')}</span>
                                        <span class="break-words ${l.type === 'conflict' ? 'text-amber-500 font-bold' : (l.type === 'p2p' ? 'text-violet-500' : 'text-slate-700 dark:text-slate-300')}">${esc(l.text)}</span>
                                    </div>
                                `).join('')}
                            </div>
                        </div>
                    </div>
                `;
            } else if (this.activeTab === 'settings') {
                host.innerHTML = `
                    <div class="space-y-3 text-xs min-w-0">
                        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 space-y-1.5">
                                <label class="block font-bold">Nome deste Dispositivo</label>
                                <input id="sync-cfg-devname" type="text" value="${esc(this.meta.deviceName)}" class="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs">
                            </div>
                            <div class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 space-y-1.5">
                                <label class="block font-bold">Senha Mestra AES-256-GCM (E2EE Cofres/Pasta)</label>
                                <input id="sync-cfg-pass" type="password" value="${esc(this.meta.passphrase)}" placeholder="Deixe vazio para JSON aberto" class="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs">
                            </div>
                        </div>
                        <div class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 space-y-2">
                            <label class="flex items-center gap-2 font-bold cursor-pointer">
                                <input id="sync-cfg-watch" type="checkbox" ${this.meta.autoWatch ? 'checked' : ''} class="accent-emerald-500">
                                <span>Monitoramento contínuo de alterações (SHA-256)</span>
                            </label>
                            <label class="flex items-center gap-2 font-bold cursor-pointer">
                                <input id="sync-cfg-bc" type="checkbox" ${this.meta.autoBroadcast ? 'checked' : ''} class="accent-emerald-500">
                                <span>Sincronizar em tempo real entre abas (BroadcastChannel)</span>
                            </label>
                            <label class="flex items-center gap-2 font-bold cursor-pointer">
                                <input id="sync-cfg-folder" type="checkbox" ${this.meta.autoFolder ? 'checked' : ''} class="accent-emerald-500">
                                <span>Auto-Sync contínuo com Pasta Local conectada (a cada 5s)</span>
                            </label>
                            <label class="flex items-center gap-2 font-bold cursor-pointer">
                                <input id="sync-cfg-drive" type="checkbox" ${this.meta.autoDrive ? 'checked' : ''} class="accent-emerald-500">
                                <span>Auto-Sync automático com Google Drive (quando autorizado)</span>
                            </label>
                        </div>
                        <div class="flex justify-end">
                            <button id="sync-cfg-save-btn" type="button" class="px-4 py-2 rounded-xl accent-bg text-white font-bold hover:brightness-110 transition">Salvar Ajustes de Sync</button>
                        </div>
                    </div>
                `;
            }
        },

        bindEvents() {
            if (this.bound) return;
            this.bound = true;

            const card = document.getElementById('tool-card-sync');
            if (card) {
                card.addEventListener('click', async (e) => {
                    const tabBtn = e.target.closest('[data-sync-tab]');
                    if (tabBtn) {
                        this.activeTab = tabBtn.dataset.syncTab;
                        if (this.activeTab !== 'peers') this.stopQrScanner();
                        this.render();
                        return;
                    }
                    const oneBtn = e.target.closest('[data-sync-one]');
                    if (oneBtn) {
                        await this.syncAll(oneBtn.dataset.syncOne);
                        return;
                    }
                    if (e.target.closest('#sync-show-qr-tab-btn')) {
                        this.activeTab = 'peers';
                        this.render();
                        return;
                    }
                    if (e.target.closest('#sync-room-create-btn')) {
                        await this.createSyncRoom();
                        this.activeTab = 'peers';
                        this.render();
                        return;
                    }
                    if (e.target.closest('#sync-room-copy-url-btn')) {
                        const url = this.getRoomPairingUrl();
                        if (url) navigator.clipboard?.writeText(url).then(() => notify('Link QR copiado! Abra no celular.', 'success'));
                        return;
                    }
                    if (e.target.closest('#sync-room-copy-code-btn')) {
                        const code = this.getRoomShortCode();
                        if (code) navigator.clipboard?.writeText(code).then(() => notify('Código da Sala copiado!', 'success'));
                        return;
                    }
                    if (e.target.closest('#sync-room-sync-btn')) {
                        await this.syncAll(null);
                        return;
                    }
                    if (e.target.closest('#sync-room-leave-btn')) {
                        this.leaveSyncRoom();
                        return;
                    }
                    if (e.target.closest('#sync-qr-scan-btn')) {
                        await this.startQrScanner();
                        return;
                    }
                    if (e.target.closest('#sync-qr-scan-stop-btn')) {
                        this.stopQrScanner();
                        return;
                    }
                    if (e.target.closest('#sync-room-join-btn')) {
                        try {
                            const raw = document.getElementById('sync-room-join-input')?.value || '';
                            const parsed = this.parsePairingInput(raw);
                            if (!parsed) throw new Error('Cole um Link QR válido ou código ROOMID:CHAVE.');
                            await this.joinSyncRoom(parsed.roomId, parsed.roomKey, { openTab: true });
                        } catch (err) {
                            notify(err?.message || 'Erro ao entrar na sala.', 'error');
                        }
                        return;
                    }

                    if (e.target.closest('#sync-now-all-btn')) { await this.syncAll(null); return; }
                    if (e.target.closest('#sync-folder-btn')) { await this.connectLocalFolder(); return; }
                    if (e.target.closest('#sync-disconnect-folder-btn')) { await this.disconnectLocalFolder(); return; }
                    if (e.target.closest('#sync-drive-btn')) { await this.syncWithGoogleDrive({ silent: false }); return; }
                    if (e.target.closest('#sync-export-vault-btn')) { await this.exportVaultFile(); return; }

                    if (e.target.closest('#sync-copy-deviceid-btn')) {
                        navigator.clipboard?.writeText(this.meta.deviceId).then(() => notify('Device ID copiado!', 'success'));
                        return;
                    }
                    if (e.target.closest('#sync-loopback-test-btn')) { await this.testP2pLoopback(); return; }
                    if (e.target.closest('#sync-p2p-offer-btn')) {
                        const tok = await this.createP2pOffer();
                        if (tok) navigator.clipboard?.writeText(tok).catch(() => {});
                        return;
                    }
                    if (e.target.closest('#sync-p2p-accept-btn')) {
                        try {
                            const raw = document.getElementById('sync-p2p-offer-in')?.value || '';
                            const ans = await this.acceptP2pOffer(raw);
                            navigator.clipboard?.writeText(ans).catch(() => {});
                            notify('Resposta ANS1 gerada e copiada! Cole no Dispositivo A.', 'success');
                        } catch (err) {
                            notify(err?.message || 'Erro ao aceitar convite P2P.', 'error');
                        }
                        return;
                    }
                    if (e.target.closest('#sync-p2p-finalize-btn')) {
                        try {
                            const raw = document.getElementById('sync-p2p-answer-in')?.value || '';
                            await this.finalizeP2pAnswer(raw);
                        } catch (err) {
                            notify(err?.message || 'Erro ao finalizar P2P.', 'error');
                        }
                        return;
                    }

                    const restoreC = e.target.closest('[data-sync-restore-conflict]');
                    if (restoreC) {
                        const cid = restoreC.dataset.syncRestoreConflict;
                        const rec = this.conflicts.find(c => c.id === cid);
                        if (rec) {
                            const def = FOLDER_CATALOG.find(f => f.id === rec.folderId);
                            this._isApplyingRemote = true;
                            try {
                                Object.entries(rec.entries || {}).forEach(([k, v]) => localStorage.setItem(k, v));
                                this.conflicts = this.conflicts.filter(c => c.id !== cid);
                                this.saveConflicts();
                                def?.refresh?.();
                                await this.scanFolders({ triggerAutoTargets: false });
                            } finally {
                                setTimeout(() => { this._isApplyingRemote = false; }, 150);
                            }
                            this.addLog(`Versão de conflito restaurada em "${rec.folderName}"`, 'sync');
                            notify(`Versão restaurada para "${rec.folderName}"!`, 'success');
                            this.render();
                            this.refreshInjectedBadges();
                        }
                        return;
                    }
                    const dropC = e.target.closest('[data-sync-drop-conflict]');
                    if (dropC) {
                        const cid = dropC.dataset.syncDropConflict;
                        this.conflicts = this.conflicts.filter(c => c.id !== cid);
                        this.saveConflicts();
                        this.render();
                        this.refreshInjectedBadges();
                        return;
                    }
                    if (e.target.closest('#sync-clear-conflicts-btn')) {
                        this.conflicts = [];
                        this.saveConflicts();
                        this.render();
                        this.refreshInjectedBadges();
                        return;
                    }

                    if (e.target.closest('#sync-cfg-save-btn')) {
                        const nameVal = document.getElementById('sync-cfg-devname')?.value?.trim();
                        if (nameVal) this.meta.deviceName = nameVal.slice(0, 48);
                        this.meta.passphrase = document.getElementById('sync-cfg-pass')?.value || '';
                        this.meta.autoWatch = Boolean(document.getElementById('sync-cfg-watch')?.checked);
                        this.meta.autoBroadcast = Boolean(document.getElementById('sync-cfg-bc')?.checked);
                        this.meta.autoFolder = Boolean(document.getElementById('sync-cfg-folder')?.checked);
                        this.meta.autoDrive = Boolean(document.getElementById('sync-cfg-drive')?.checked);
                        this.saveMeta();
                        notify('Ajustes de sincronização salvos!', 'success');
                        this.activeTab = 'folders';
                        this.render();
                    }
                });

                card.addEventListener('change', (e) => {
                    const tog = e.target.closest('[data-sync-toggle-folder]');
                    if (tog) {
                        const fid = tog.dataset.syncToggleFolder;
                        this.meta.enabledFolders[fid] = Boolean(tog.checked);
                        this.saveMeta();
                        this.renderStatusBadges();
                    } else if (e.target.id === 'sync-import-vault-input') {
                        const f = e.target.files?.[0];
                        if (f) this.importVaultFile(f);
                        e.target.value = '';
                    }
                });
            }

            window.addEventListener('storage', (e) => {
                if (e.key && e.key !== META_STORAGE_KEY && e.key !== CONFLICTS_STORAGE_KEY) {
                    const match = FOLDER_CATALOG.find(f => f.storageKeys.includes(e.key));
                    if (match) {
                        match.refresh?.();
                        this.scanFolders({ triggerAutoTargets: false }).then(() => this.render());
                    }
                }
            });

            document.addEventListener('visibilitychange', () => {
                if (!document.hidden && this.meta.room?.active) {
                    this.syncRoomPull(true).catch(() => {});
                }
            });
            window.addEventListener('focus', () => {
                if (this.meta.room?.active) {
                    this.syncRoomPull(false).catch(() => {});
                }
            });
        },

        onOpen() {
            this.bindEvents();
            if (this.meta.room?.active) this.ensureQrLib();
            this.scanFolders({ triggerAutoTargets: false }).then(() => this.render());
        },

        init() {
            if (this.initialized) return;
            this.initialized = true;
            this.loadMeta();
            this.hookStorageWrites();
            this.initBroadcastChannel();
            this.bindEvents();
            this.scanFolders({ triggerAutoTargets: false }).then(() => this.render());
            this.injectAppButtons();
            this.reconnectSavedLocalFolder().catch(() => {});

            const joinedFromUrl = this.checkUrlPairingHash();
            if (!joinedFromUrl && this.meta.room?.active && this.meta.room.roomId) {
                this.ensureQrLib();
                this.startRoomRealtime();
                this.syncRoomPull(true).catch(() => {});
            }

            if (this.watchTimer) clearInterval(this.watchTimer);
            this.watchTimer = setInterval(() => {
                if (this.meta.autoWatch && !document.hidden) {
                    this.scanFolders({ triggerAutoTargets: true });
                }
            }, 2500);

            const stage = document.getElementById('apps-stage');
            if (stage && typeof MutationObserver !== 'undefined') {
                this._injectObserver = new MutationObserver(() => {
                    if (this._injectTimer) return;
                    this._injectTimer = setTimeout(() => {
                        this._injectTimer = null;
                        this.injectAppButtons();
                    }, 120);
                });
                this._injectObserver.observe(stage, { childList: true, subtree: true });
            }
        }
    };

    SocieteSync.FOLDER_CATALOG = FOLDER_CATALOG;
    window.SocieteSync = SocieteSync;

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => SocieteSync.init());
    } else {
        SocieteSync.init();
    }
})();
