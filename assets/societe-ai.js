/* =====================================================================
 * SOCIÉTÉ UNIVERSAL — BARRAMENTO GLOBAL DE IA LOCAL (SocieteAI)
 * Conecta o motor WebLLM (e roteamento instantâneo zero-latência) às
 * barras de pesquisa global/mídia, Feed, Office, Chat e todos os Apps.
 * ===================================================================== */
(function () {
    'use strict';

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

    const normalizeText = (str) => String(str || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim();

    const MOOD_QUERY_MAP = [
        { rx: /(calma|relax|dormir|chill|chuva|suave|descansar)/, radio: 'chillout ambient lo-fi lounge', music: 'lo-fi chill beats relaxing', tv: 'music' },
        { rx: /(dirigir|viagem|estrada|carro|rodovia)/, radio: 'classic rock pop hits road', music: 'driving hits mix playlist', tv: 'news' },
        { rx: /(foco|estudar|programar|codigo|trabalho|concentr)/, radio: 'somafm groove salad synthwave ambient', music: 'synthwave ambient focus study beats', tv: 'tech' },
        { rx: /(treino|academia|corrida|energia|animad|malhar)/, radio: 'electronic dance workout hits', music: 'workout energetic electronic mix', tv: 'sports' },
        { rx: /(anos\s*80|80s|flashback|retro)/, radio: '80s classic hits flashback', music: '80s best hits throwback', tv: 'classic' },
        { rx: /(anos\s*90|90s)/, radio: '90s hits pop rock', music: '90s classic hits playlist', tv: 'music' },
        { rx: /(noticia|jornal|aovivo|informativo|transito)/, radio: 'cbn bandnews noticias brasil', music: 'podcast noticias brasil hoje', tv: 'news' },
        { rx: /(futebol|esporte|jogo|campeonato)/, radio: 'esporte futebol radio', music: 'hinos futebol torcida', tv: 'sports' },
        { rx: /(jazz|blues|bossa|mpb|cafe)/, radio: 'jazz bossa nova mpb', music: 'smooth jazz bossa nova cafe', tv: 'culture' },
        { rx: /(rock|metal|guitarra)/, radio: 'rock classic alternative', music: 'classic rock best songs', tv: 'music' },
        { rx: /(gospel|louvor|crista)/, radio: 'gospel louvor brasil', music: 'louvor gospel atual', tv: 'religion' },
        { rx: /(sertanejo|modao|piseiro|forro)/, radio: 'sertanejo brasil hits', music: 'sertanejo universitario modao', tv: 'music' }
    ];

    const QUICK_FORMULA_RULES = [
        { rx: /soma.*se|somase|sumif|maior|acima/, formula: '=SUMIF(B2:B20;">500";C2:C20)', note: 'Soma condicional (SUMIF)' },
        { rx: /procv|buscar|procurar|vlookup/, formula: '=VLOOKUP(A2;A2:D20;2;FALSE)', note: 'Busca vertical exata (VLOOKUP)' },
        { rx: /media|average/, formula: '=AVERAGE(B2:B20)', note: 'Média aritmética (AVERAGE)' },
        { rx: /parcela|emprestimo|financiamento|pmt|juros/, formula: '=PMT(0.01;12;-10000)', note: 'Cálculo de parcela fixa (PMT)' },
        { rx: /\bse\b|condic|aprova|meta|\bif\b/, formula: '=IF(B2>=1000;"Meta OK";"Abaixo")', note: 'Condição lógica (IF)' },
        { rx: /cont|quantos|countif/, formula: '=COUNTIF(B2:B20;">0")', note: 'Contagem condicional (COUNTIF)' },
        { rx: /hoje|data/, formula: '=TODAY()', note: 'Data atual dinâmica' },
        { rx: /soma|total|somar|\bsum\b/, formula: '=SUM(B2:B20)', note: 'Soma de intervalo (SUM)' }
    ];

    const SocieteAI = {
        _lastSearchQuery: '',
        _lastSearchAnswer: '',
        _lastSearchRunning: false,
        _modalState: { open: false, title: '', prompt: '', answer: '', presetId: 'assistant', targetInsertCb: null },
        _observer: null,
        _initialized: false,

        getFolders() {
            return Array.isArray(window.ToolsAccordion?.APP_FOLDERS) ? window.ToolsAccordion.APP_FOLDERS : [];
        },

        flattenApps() {
            const out = [];
            this.getFolders().forEach(f => {
                (f.apps || []).forEach(a => out.push({ ...a, folderName: f.name }));
            });
            return out;
        },

        // ---------- 1. ROTEADOR INSTANTÂNEO DE COMANDOS E INTENÇÕES ----------
        parseCommandIntent(rawQuery) {
            const raw = String(rawQuery || '').trim();
            const q = normalizeText(raw);
            if (!q || q.length < 3) return null;

            // Controles do Player & Estrada
            if (/^(modo\s*estrada|ativar\s*estrada|economia\s*movel|modo\s*movimento)/.test(q)) {
                return { type: 'road_mode', label: 'Alternar Modo Estrada (Rede Instável)', icon: 'fa-route', badge: 'Player' };
            }
            if (/^(abrir\s*)?(central\s*multimidia|modo\s*cockpit|android\s*auto|cockpit)/.test(q)) {
                return { type: 'open_cockpit', label: 'Abrir Central Multimídia (Android Auto)', icon: 'fa-car', badge: 'Cockpit' };
            }
            if (/^(pausar|pause)\s*(musica|radio|som|player|tv)?$/.test(q)) {
                return { type: 'media_action', action: 'pause', label: 'Pausar Reprodução Atual', icon: 'fa-pause', badge: 'Player' };
            }
            if (/^(proxima|avancar|pular)\s*(musica|faixa|radio|estacao)?$/.test(q)) {
                return { type: 'media_action', action: 'next', label: 'Avançar para Próxima Faixa/Estação', icon: 'fa-forward', badge: 'Player' };
            }
            if (/^(parar|stop)\s*(musica|radio|som|player)?$/.test(q)) {
                return { type: 'media_action', action: 'stop', label: 'Parar Player', icon: 'fa-stop', badge: 'Player' };
            }

            const playRadioMatch = raw.match(/^(?:tocar|ouvir|sintonizar)\s+(?:r[aá]dio|esta[cç][aã]o)\s+(.+)$/i);
            if (playRadioMatch) {
                return { type: 'search_radio', query: playRadioMatch[1].trim(), label: `Buscar e abrir Rádio: "${playRadioMatch[1].trim()}"`, icon: 'fa-radio', badge: 'Rádio' };
            }
            const playMusicMatch = raw.match(/^(?:tocar|ouvir|buscar\s+m[uú]sica)\s+(.+)$/i);
            if (playMusicMatch) {
                return { type: 'search_music', query: playMusicMatch[1].trim(), label: `Buscar Música: "${playMusicMatch[1].trim()}"`, icon: 'fa-music', badge: 'Música' };
            }

            // Fixar aplicativo nas barras laterais
            const pinMatch = q.match(/^fixar\s+(.+?)(?:\s+(?:na\s+)?(?:barra\s+)?(esquerda|direita))?$/);
            if (pinMatch) {
                const targetQ = pinMatch[1].trim();
                const side = pinMatch[2] === 'esquerda' ? 'left' : 'right';
                const app = this.findBestAppMatch(targetQ);
                if (app) {
                    return {
                        type: 'pin_app',
                        key: app.key,
                        side,
                        label: `Fixar "${app.name}" na Barra ${side === 'left' ? 'Esquerda' : 'Direita'}`,
                        icon: 'fa-thumbtack',
                        badge: 'Fixar'
                    };
                }
            }

            // Abrir aplicativo ou categoria do Feed
            const openMatch = q.match(/^(?:abrir|abre|abra|ir\s+para|acessar|iniciar|mostrar)\s+(.+)$/);
            if (openMatch) {
                const target = openMatch[1].trim();
                const catMap = [
                    { rx: /cyber|seguranca|hacker|soc/, cat: 'security', label: 'Filtrar Feed: CyberSegurança' },
                    { rx: /futebol|esporte/, cat: 'football', label: 'Filtrar Feed: Futebol' },
                    { rx: /financ|mercado|bolsa|economia/, cat: 'finance', label: 'Filtrar Feed: Finanças' },
                    { rx: /tech|tecnologia|ia|dev/, cat: 'tech', label: 'Filtrar Feed: Tech & Dev' },
                    { rx: /arte|historia|museu/, cat: 'art', label: 'Filtrar Feed: Arte & História' },
                    { rx: /acervo|arquivo|livro/, cat: 'archive', label: 'Filtrar Feed: Acervo' }
                ];
                for (const c of catMap) {
                    if (c.rx.test(target)) {
                        return { type: 'filter_feed', cat: c.cat, label: c.label, icon: 'fa-layer-group', badge: 'Feed' };
                    }
                }
                const app = this.findBestAppMatch(target);
                if (app) {
                    return { type: 'open_app', key: app.key, label: `Abrir App: ${app.name}`, icon: app.icon || 'fa-cube', grad: app.grad, badge: 'App' };
                }
            }

            // Match direto por nome exato ou palavra-chave forte de App
            if (q.split(/\s+/).length <= 3) {
                const directApp = this.findBestAppMatch(q, true);
                if (directApp) {
                    return { type: 'open_app', key: directApp.key, label: `Abrir App: ${directApp.name}`, icon: directApp.icon || 'fa-cube', grad: directApp.grad, badge: 'App' };
                }
            }

            return null;
        },

        findBestAppMatch(q, strict = false) {
            const nq = normalizeText(q);
            if (!nq || nq.length < 3) return null;
            const apps = this.flattenApps();
            let best = null;
            let bestScore = 0;
            for (const a of apps) {
                const name = normalizeText(a.name);
                const key = normalizeText(a.key);
                const kw = normalizeText(a.keywords || '');
                let score = 0;
                if (name === nq || key === nq) score = 100;
                else if (name.includes(nq)) score = 70;
                else if (!strict && kw.split(/\s+/).some(w => w === nq || (nq.length >= 4 && w.startsWith(nq)))) score = 45;
                else if (strict && kw.split(/\s+/).includes(nq)) score = 55;
                if (score > bestScore) {
                    bestScore = score;
                    best = a;
                }
            }
            return bestScore >= 45 ? best : null;
        },

        executeIntent(intent) {
            if (!intent) return false;
            window.SmartSearchHub?.closeDropdown?.();
            if (intent.type === 'road_mode') {
                window.PlayerResilience?.cycleMode?.();
                return true;
            }
            if (intent.type === 'open_cockpit') {
                if (!window.GoogleAuth?.requireAuth?.('Entre com o Google para abrir a Central Multimídia.')) return false;
                window.MediaDeck?.enterCockpit?.();
                return true;
            }
            if (intent.type === 'media_action') {
                if (intent.action === 'pause') window.MediaDeck?.unifiedPause?.();
                else if (intent.action === 'next') window.MediaDeck?.unifiedNext?.();
                else if (intent.action === 'stop') window.MediaDeck?.unifiedStop?.();
                return true;
            }
            if (intent.type === 'filter_feed') {
                window.switchTab?.('home');
                if (window.AppState) window.AppState.feedFilter = intent.cat;
                document.querySelector(`.filter-btn[data-filter="${intent.cat}"]`)?.click?.();
                return true;
            }
            if (intent.type === 'open_app') {
                if (!window.GoogleAuth?.requireAuth?.('Entre com o Google para abrir os Apps.')) return false;
                window.switchTab?.('services');
                window.ToolsAccordion?.openApp?.(intent.key);
                return true;
            }
            if (intent.type === 'pin_app') {
                if (!window.GoogleAuth?.requireAuth?.('Entre com o Google para fixar aplicativos.')) return false;
                window.AppWindowManager?.pinApp?.(intent.key, intent.side);
                return true;
            }
            if (intent.type === 'search_radio') {
                if (!window.GoogleAuth?.requireAuth?.('Entre com o Google para ouvir rádios.')) return false;
                this.runSmartMediaSearch('radio', intent.query, true);
                return true;
            }
            if (intent.type === 'search_music') {
                if (!window.GoogleAuth?.requireAuth?.('Entre com o Google para buscar músicas.')) return false;
                this.runSmartMediaSearch('music', intent.query, true);
                return true;
            }
            return false;
        },

        // ---------- 2. TRADUÇÃO SEMÂNTICA PARA BUSCAS DE MÍDIA ----------
        async rewriteMediaQuery(rawQuery, kind = 'radio') {
            const clean = String(rawQuery || '').trim();
            if (!clean) return clean;
            const norm = normalizeText(clean);

            // Se WebLLM já está carregado em VRAM, gera termos curtos precisos com IA generativa
            if (window.WebLLMApp?.isReady?.() && clean.split(/\s+/).length >= 3) {
                try {
                    const hint = kind === 'radio'
                        ? 'Converta o pedido em no máximo 3 palavras-chave em inglês ou português para buscar estações de rádio (responda APENAS as palavras-chave, sem aspas nem pontuação).'
                        : 'Converta o pedido musical em no máximo 4 palavras-chave de busca para músicas/playlists (responda APENAS os termos de busca, sem explicação).';
                    const out = await window.WebLLMApp.askOneShot({
                        prompt: `Pedido do usuário: "${clean}"`,
                        systemPrompt: hint,
                        temperature: 0.2,
                        max_tokens: 24,
                        autoLoad: false
                    });
                    const sanitized = String(out || '').replace(/["'\n.,:;!?]/g, ' ').replace(/\s+/g, ' ').trim();
                    if (sanitized && sanitized.length >= 2 && sanitized.length <= 50) {
                        return sanitized;
                    }
                } catch (_) {}
            }

            for (const rule of MOOD_QUERY_MAP) {
                if (rule.rx.test(norm)) {
                    return rule[kind] || rule.radio;
                }
            }
            return clean;
        },

        async runSmartMediaSearch(kind, rawText, openAppFirst = false) {
            const base = String(rawText || '').trim();
            const query = base || (kind === 'radio' ? 'música calma para estrada' : 'lo-fi chill focus');
            const rewritten = await this.rewriteMediaQuery(query, kind);
            if (rewritten !== query) {
                notify(`✨ IA traduziu para: "${rewritten}"`, 'info');
            }

            if (kind === 'radio') {
                if (openAppFirst) {
                    window.switchTab?.('services');
                    window.ToolsAccordion?.openApp?.('radio');
                }
                const inp = document.getElementById('radio-search-input');
                if (inp) inp.value = rewritten;
                if (window.AppState) window.AppState.radioQuery = rewritten;
                window.MediaHub?.searchRadios?.();
            } else if (kind === 'music') {
                if (openAppFirst) {
                    window.switchTab?.('services');
                    window.ToolsAccordion?.openApp?.('mediaplayer');
                }
                const inp = document.getElementById('mp-music-search-input');
                if (inp) inp.value = rewritten;
                window.MediaHub?.searchMusicLibrary?.(rewritten, window.AppState?.musicSourceFilter || 'all');
            } else if (kind === 'cockpit') {
                const inp = document.getElementById('cockpit-search-input');
                if (inp) inp.value = rewritten;
                window.MediaDeck?.searchCockpitMedia?.(rewritten);
            }
        },

        // ---------- 3. INTEGRAÇÃO COM A BARRA DE PESQUISA GLOBAL ----------
        renderSearchBanner(q) {
            const clean = String(q || '').trim();
            if (clean.length < 2) return '';

            const intent = this.parseCommandIntent(clean);
            const intentHtml = intent ? `
                <button type="button" data-ai-exec-intent="${esc(clean)}"
                        class="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-2xl accent-bg text-white text-left text-xs font-bold shadow-sm hover:brightness-110 transition">
                    <span class="flex items-center gap-2 min-w-0">
                        <i class="fas ${esc(intent.icon || 'fa-bolt')} text-[11px] shrink-0"></i>
                        <span class="truncate">${esc(intent.label)}</span>
                    </span>
                    <span class="px-1.5 py-0.5 rounded-md bg-white/20 text-[9px] uppercase shrink-0">${esc(intent.badge || 'Ação')}</span>
                </button>
            ` : '';

            const isSameQ = this._lastSearchQuery === clean;
            const hasAnswer = isSameQ && this._lastSearchAnswer;
            const readyBadge = window.WebLLMApp?.isReady?.()
                ? `<span class="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">IA Pronta</span>`
                : `<span class="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-violet-500/15 text-violet-600 dark:text-violet-300">WebLLM Local</span>`;

            const presetBadge = (isSameQ && this._lastSearchPreset) ? `
                <div class="flex items-center justify-between gap-2 pb-1 border-b border-slate-100 dark:border-slate-800">
                    <span id="global-search-ai-preset" class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-violet-500/15 text-violet-600 dark:text-violet-300">
                        <i class="fas fa-wand-magic-sparkles text-[9px]"></i>Preset: ${esc(this._lastSearchPreset)}
                    </span>
                </div>
            ` : `<div id="global-search-ai-preset-wrap" class="hidden pb-1 border-b border-slate-100 dark:border-slate-800"><span id="global-search-ai-preset" class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-violet-500/15 text-violet-600 dark:text-violet-300"></span></div>`;

            const answerBox = (hasAnswer || (isSameQ && this._lastSearchRunning)) ? `
                <div id="global-search-ai-box" class="mt-2 p-2.5 rounded-2xl bg-white dark:bg-slate-900 border border-violet-500/25 text-xs space-y-2">
                    ${presetBadge}
                    <div id="global-search-ai-text" class="text-[11px] leading-relaxed text-slate-700 dark:text-slate-200 whitespace-pre-wrap break-words max-h-40 overflow-y-auto">${esc(this._lastSearchAnswer || 'Pensando localmente...')}</div>
                    ${!this._lastSearchRunning ? `
                        <div class="flex items-center justify-end gap-1.5 pt-1 border-t border-slate-100 dark:border-slate-800">
                            <button type="button" data-ai-copy-search class="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-[10px] font-bold hover:brightness-95">Copiar</button>
                            <button type="button" data-ai-open-chat="${esc(clean)}" class="px-2 py-1 rounded-lg accent-bg text-white text-[10px] font-bold hover:brightness-110">Continuar no Chat</button>
                        </div>
                    ` : ''}
                </div>
            ` : '';

            return `
                <div class="p-2.5 border-b border-slate-100 dark:border-slate-800 bg-gradient-to-r from-violet-500/8 via-transparent to-cyan-500/8 space-y-2">
                    ${intentHtml}
                    <div class="flex items-center justify-between gap-2 flex-wrap">
                        <div class="flex items-center gap-1.5 min-w-0">
                            <span class="w-6 h-6 rounded-lg bg-violet-600 text-white flex items-center justify-center text-[10px] shrink-0"><i class="fas fa-brain"></i></span>
                            <span class="text-[11px] font-extrabold truncate text-slate-700 dark:text-slate-200">IA Local · "${esc(clean)}"</span>
                            ${readyBadge}
                        </div>
                        <div class="flex items-center gap-1 shrink-0">
                            <button type="button" data-ai-search-ask="${esc(clean)}" class="px-2.5 py-1 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-[10px] font-bold transition inline-flex items-center gap-1">
                                <i class="fas fa-sparkles text-[9px]"></i><span>Responder aqui</span>
                            </button>
                            <button type="button" data-ai-open-chat="${esc(clean)}" title="Abrir conversa completa no card da IA" class="px-2 py-1 rounded-xl bg-slate-200/80 dark:bg-slate-800 hover:brightness-95 text-[10px] font-bold transition">
                                Chat IA
                            </button>
                        </div>
                    </div>
                    ${answerBox}
                </div>
            `;
        },

        async answerInDropdown(q) {
            const clean = String(q || '').trim();
            if (!clean) return;
            this._lastSearchQuery = clean;
            this._lastSearchPreset = '';
            this._lastSearchAnswer = 'Inicializando IA Local no navegador...';
            this._lastSearchRunning = true;
            window.SmartSearchHub?.renderDropdown?.();

            const useAuto = window.WebLLMApp?.state?.autoPreset !== false;
            try {
                const reply = await window.WebLLMApp.askOneShot({
                    prompt: clean,
                    presetId: useAuto ? 'auto' : (window.WebLLMApp?.state?.presetId || 'assistant'),
                    max_tokens: 320,
                    autoLoad: true,
                    onPresetDetected: (preset, autoMatched) => {
                        if (!preset) return;
                        this._lastSearchPreset = `${preset.name}${autoMatched ? ' · ✨ Auto' : ''}`;
                        const wrap = document.getElementById('global-search-ai-preset-wrap');
                        const badge = document.getElementById('global-search-ai-preset');
                        if (wrap) wrap.classList.remove('hidden');
                        if (badge) badge.innerHTML = `<i class="fas fa-wand-magic-sparkles text-[9px]"></i>Preset: ${esc(this._lastSearchPreset)}`;
                    },
                    onProgress: (txt) => {
                        this._lastSearchAnswer = txt || 'Carregando modelo local...';
                        const el = document.getElementById('global-search-ai-text');
                        if (el) el.textContent = this._lastSearchAnswer;
                    },
                    onToken: (full) => {
                        this._lastSearchAnswer = full;
                        const el = document.getElementById('global-search-ai-text');
                        if (el) el.textContent = full;
                    }
                });
                this._lastSearchAnswer = reply || this._lastSearchAnswer;
            } catch (err) {
                this._lastSearchAnswer = `⚠️ ${err?.message || 'WebGPU indisponível neste dispositivo.'}\nVocê pode clicar em "Google IA" ou "Google" abaixo para pesquisar na web.`;
            } finally {
                this._lastSearchRunning = false;
                window.SmartSearchHub?.renderDropdown?.();
            }
        },

        // ---------- 4. MODAL CONTEXTUAL UNIVERSAL (FEED / APPS / OFFICE / CHAT) ----------
        ensureModal() {
            let modal = document.getElementById('societe-ai-modal');
            if (modal) return modal;
            modal = document.createElement('div');
            modal.id = 'societe-ai-modal';
            modal.className = 'hidden fixed inset-0 z-[130] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-md fade-in';
            modal.setAttribute('role', 'dialog');
            modal.setAttribute('aria-modal', 'true');
            modal.innerHTML = `
                <div class="w-full max-w-xl rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700/80 shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
                    <div class="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50/70 dark:bg-slate-800/40">
                        <div class="flex items-center gap-2.5 min-w-0">
                            <span class="w-8 h-8 rounded-xl bg-violet-600 text-white flex items-center justify-center shrink-0"><i class="fas fa-brain text-xs"></i></span>
                            <div class="min-w-0">
                                <div id="societe-ai-modal-title" class="text-sm font-extrabold truncate">Assistente IA Local</div>
                                <div id="societe-ai-modal-sub" class="text-[10px] text-slate-400 truncate">Processamento 100% local · WebLLM</div>
                            </div>
                        </div>
                        <button type="button" id="societe-ai-modal-close" class="w-8 h-8 rounded-xl bg-slate-200/70 dark:bg-slate-800 hover:brightness-95 flex items-center justify-center text-xs transition shrink-0">
                            <i class="fas fa-times"></i>
                        </button>
                    </div>
                    <div class="p-4 sm:p-5 space-y-3 overflow-y-auto flex-1">
                        <div class="space-y-1">
                            <label class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Comando / Contexto</label>
                            <textarea id="societe-ai-modal-input" rows="3" class="w-full px-3 py-2 rounded-2xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs focus:outline-none accent-ring resize-y"></textarea>
                        </div>
                        <div class="flex flex-wrap items-center justify-between gap-2">
                            <div class="flex items-center gap-1.5">
                                <button type="button" id="societe-ai-modal-run" class="px-4 py-2 rounded-xl accent-bg text-white text-xs font-bold inline-flex items-center gap-1.5 hover:brightness-110 transition">
                                    <i class="fas fa-bolt text-[10px]"></i><span>Gerar com IA Local</span>
                                </button>
                                <button type="button" id="societe-ai-modal-chat" class="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold hover:brightness-95 transition">
                                    Abrir no Chat
                                </button>
                            </div>
                            <span id="societe-ai-modal-status" class="text-[10px] font-mono text-slate-400"></span>
                        </div>
                        <div id="societe-ai-modal-output" class="min-h-[110px] max-h-[280px] overflow-y-auto p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800 text-xs leading-relaxed whitespace-pre-wrap break-words text-slate-700 dark:text-slate-200">Clique em "Gerar com IA Local" para processar.</div>
                    </div>
                    <div class="px-5 py-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-2 bg-slate-50/70 dark:bg-slate-800/40">
                        <button type="button" id="societe-ai-modal-apply" class="hidden px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition">Aplicar no Editor</button>
                        <button type="button" id="societe-ai-modal-copy" class="px-3.5 py-2 rounded-xl bg-slate-200/80 dark:bg-slate-800 hover:brightness-95 text-xs font-bold transition">Copiar Resposta</button>
                    </div>
                </div>
            `;
            document.body.appendChild(modal);

            modal.querySelector('#societe-ai-modal-close')?.addEventListener('click', () => modal.classList.add('hidden'));
            modal.addEventListener('click', (e) => { if (e.target === modal) modal.classList.add('hidden'); });
            modal.querySelector('#societe-ai-modal-run')?.addEventListener('click', () => this.runModal());
            modal.querySelector('#societe-ai-modal-chat')?.addEventListener('click', () => {
                const txt = modal.querySelector('#societe-ai-modal-input')?.value || '';
                modal.classList.add('hidden');
                window.WebLLMApp?.openChatWithPrompt?.(txt, this._modalState.presetId, false);
            });
            modal.querySelector('#societe-ai-modal-copy')?.addEventListener('click', () => {
                const out = modal.querySelector('#societe-ai-modal-output')?.textContent || '';
                if (typeof window.copyTextToClipboard === 'function') window.copyTextToClipboard(out);
                else navigator.clipboard?.writeText(out).then(() => notify('Resposta copiada!', 'success'));
            });
            modal.querySelector('#societe-ai-modal-apply')?.addEventListener('click', () => {
                const out = modal.querySelector('#societe-ai-modal-output')?.textContent || '';
                if (typeof this._modalState.targetInsertCb === 'function' && out) {
                    this._modalState.targetInsertCb(out);
                    modal.classList.add('hidden');
                }
            });
            return modal;
        },

        openAssistantModal({ title = 'Assistente IA Local', subtitle = 'Processamento privado no navegador', prompt = '', presetId = 'auto', applyLabel = '', onApply = null, autoRun = true } = {}) {
            const modal = this.ensureModal();
            const resolvedId = presetId || 'auto';
            this._modalState = { open: true, title, prompt, answer: '', presetId: resolvedId, targetInsertCb: onApply };
            modal.querySelector('#societe-ai-modal-title').textContent = title;
            modal.querySelector('#societe-ai-modal-sub').textContent = subtitle;
            modal.querySelector('#societe-ai-modal-input').value = prompt;
            modal.querySelector('#societe-ai-modal-output').textContent = autoRun ? 'Iniciando IA Local...' : 'Pronto para gerar.';
            modal.querySelector('#societe-ai-modal-status').textContent = resolvedId === 'auto'
                ? 'Preset: ✨ Identificação Automática'
                : `Preset: ${resolvedId}`;

            const applyBtn = modal.querySelector('#societe-ai-modal-apply');
            if (applyBtn) {
                applyBtn.classList.toggle('hidden', typeof onApply !== 'function');
                if (applyLabel) applyBtn.textContent = applyLabel;
            }
            modal.classList.remove('hidden');
            if (autoRun) this.runModal();
        },

        async runModal() {
            const modal = this.ensureModal();
            const inp = modal.querySelector('#societe-ai-modal-input');
            const outEl = modal.querySelector('#societe-ai-modal-output');
            const statusEl = modal.querySelector('#societe-ai-modal-status');
            const prompt = (inp?.value || '').trim();
            if (!prompt) return;

            let detectedLabel = '';
            const useAuto = this._modalState.presetId === 'auto' || (!this._modalState.presetId && window.WebLLMApp?.state?.autoPreset !== false);
            if (outEl) outEl.textContent = 'Processando com WebLLM...';
            try {
                const reply = await window.WebLLMApp.askOneShot({
                    prompt,
                    presetId: useAuto ? 'auto' : (this._modalState.presetId || 'assistant'),
                    autoLoad: true,
                    onPresetDetected: (preset, autoMatched) => {
                        if (!preset) return;
                        detectedLabel = `${preset.name}${autoMatched ? ' (Auto)' : ''}`;
                        if (statusEl) statusEl.textContent = `✨ ${detectedLabel}`;
                    },
                    onProgress: (txt) => {
                        if (statusEl) statusEl.textContent = detectedLabel ? `✨ ${detectedLabel} · ${txt}` : txt;
                        if (outEl) outEl.textContent = txt;
                    },
                    onToken: (full) => {
                        if (outEl) outEl.textContent = full;
                    }
                });
                this._modalState.answer = reply;
                if (outEl) outEl.textContent = reply || 'Sem resposta gerada.';
                if (statusEl) statusEl.textContent = detectedLabel ? `Concluído · ✨ ${detectedLabel}` : 'Concluído';
            } catch (err) {
                if (outEl) outEl.textContent = `⚠️ ${err?.message || 'Erro ao executar IA local.'}`;
                if (statusEl) statusEl.textContent = 'Indisponível';
            }
        },

        // ---------- 5. INJEÇÃO NAS BARRAS DE PESQUISA E FERRAMENTAS ----------
        injectSmartSearchButtons() {
            const addBtn = (container, id, label, title, classes, onClick) => {
                if (!container || document.getElementById(id)) return;
                const btn = document.createElement('button');
                btn.id = id;
                btn.type = 'button';
                btn.title = title;
                btn.className = classes;
                btn.innerHTML = `<i class="fas fa-sparkles text-[10px]"></i><span>${esc(label)}</span>`;
                btn.addEventListener('click', onClick);
                container.appendChild(btn);
            };

            // Rádio Browser
            addBtn(
                document.getElementById('radio-search-form'),
                'radio-ai-search-btn',
                'IA',
                'Buscar estações por humor, gênero ou linguagem natural (ex: música calma para estrada)',
                'px-3 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-bold transition shrink-0 flex items-center gap-1',
                () => this.runSmartMediaSearch('radio', document.getElementById('radio-search-input')?.value || '')
            );

            // Música BitChord / YouTube
            addBtn(
                document.getElementById('mp-music-search-form'),
                'mp-music-ai-btn',
                'IA',
                'Traduzir pedido em linguagem natural para busca musical',
                'px-3 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-bold transition shrink-0 flex items-center gap-1',
                () => this.runSmartMediaSearch('music', document.getElementById('mp-music-search-input')?.value || '')
            );

            // Cockpit Busca Unificada
            addBtn(
                document.getElementById('cockpit-search-form'),
                'cockpit-ai-btn',
                'IA',
                'Buscar por intenção com IA (músicas, rádios ou notícias)',
                'px-3 py-2.5 min-h-[44px] rounded-2xl bg-violet-600 hover:bg-violet-500 text-white text-xs sm:text-sm font-bold shrink-0 transition flex items-center gap-1',
                () => this.runSmartMediaSearch('cockpit', document.getElementById('cockpit-search-input')?.value || '')
            );

            // Botão contextual universal na barra superior dos Apps (#apps-active-bar)
            const existingAiAppBtn = document.getElementById('societe-ai-app-btn');
            if (existingAiAppBtn) {
                if (!existingAiAppBtn.dataset.aiBound) {
                    existingAiAppBtn.dataset.aiBound = '1';
                    existingAiAppBtn.addEventListener('click', () => this.analyzeActiveAppWithAI());
                }
            } else {
                const ctrlHost = document.getElementById('awm-window-controls-host');
                if (ctrlHost) {
                    const aiBtn = document.createElement('button');
                    aiBtn.id = 'societe-ai-app-btn';
                    aiBtn.type = 'button';
                    aiBtn.title = 'Analisar conteúdo ou resultado deste App com IA Local';
                    aiBtn.className = 'h-7 px-2 rounded-xl bg-violet-600/15 hover:bg-violet-600 text-violet-600 dark:text-violet-300 hover:text-white text-[11px] font-bold flex items-center gap-1 transition shrink-0';
                    aiBtn.innerHTML = `<i class="fas fa-brain text-[10px]"></i><span class="hidden sm:inline">IA</span>`;
                    aiBtn.dataset.aiBound = '1';
                    aiBtn.addEventListener('click', () => this.analyzeActiveAppWithAI());
                    ctrlHost.prepend(aiBtn);
                }
            }

            // Messenger Chat IA
            const chatForm = document.getElementById('chat-form');
            const chatSendBtn = chatForm?.querySelector('button[type="submit"]');
            if (chatForm && chatSendBtn && !document.getElementById('chat-ai-btn')) {
                const cBtn = document.createElement('button');
                cBtn.id = 'chat-ai-btn';
                cBtn.type = 'button';
                cBtn.title = 'Sugerir ou melhorar mensagem com IA Local';
                cBtn.className = 'px-2.5 py-2 rounded-2xl bg-violet-600/15 hover:bg-violet-600 text-violet-600 dark:text-violet-300 hover:text-white text-xs font-bold transition shrink-0 flex items-center gap-1';
                cBtn.innerHTML = `<i class="fas fa-sparkles text-[10px]"></i><span class="hidden sm:inline">IA</span>`;
                cBtn.addEventListener('click', () => this.suggestChatMessage());
                chatForm.insertBefore(cBtn, chatSendBtn);
            }

            // Planilha Office: botão Fórmula IA
            const sheetFormula = document.getElementById('off-sheet-formula');
            if (sheetFormula?.parentElement && !document.getElementById('off-sheet-ai-btn')) {
                const sBtn = document.createElement('button');
                sBtn.id = 'off-sheet-ai-btn';
                sBtn.type = 'button';
                sBtn.title = 'Gerar fórmula Excel a partir de descrição em português';
                sBtn.className = 'px-2 py-0.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-[10px] font-bold shrink-0 inline-flex items-center gap-1 transition';
                sBtn.innerHTML = `<i class="fas fa-sparkles text-[9px]"></i><span>IA Fórmula</span>`;
                sBtn.addEventListener('click', () => this.assistSpreadsheetFormula());
                sheetFormula.parentElement.appendChild(sBtn);
            }

            // Docs A4 Office: botão Revisar/Gerar Texto IA
            const docPrintBtn = document.getElementById('off-doc-print-btn');
            if (docPrintBtn?.parentElement && !document.getElementById('off-doc-ai-btn')) {
                const dBtn = document.createElement('button');
                dBtn.id = 'off-doc-ai-btn';
                dBtn.type = 'button';
                dBtn.title = 'Melhorar, resumir ou gerar texto no documento com IA Local';
                dBtn.className = 'px-2.5 py-1.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-bold inline-flex items-center gap-1 transition';
                dBtn.innerHTML = `<i class="fas fa-sparkles text-[10px]"></i><span>IA Texto</span>`;
                dBtn.addEventListener('click', () => this.assistOfficeDocument());
                docPrintBtn.parentElement.appendChild(dBtn);
            }
        },

        analyzeActiveAppWithAI() {
            const activeKey = window.ToolsAccordion?.activeAppKey || '';
            const card = document.querySelector('#apps-stage .tool-card:not(.hidden)');
            const body = card?.querySelector('[id^="tool-body-"]') || card;
            const title = document.getElementById('apps-active-title')?.textContent?.trim() || activeKey || 'Aplicativo';
            const rawText = String(body?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 1400);

            const useAuto = window.WebLLMApp?.state?.autoPreset !== false;
            let presetId = useAuto ? 'auto' : 'assistant';
            if (/websec|forensics|kali/i.test(activeKey)) presetId = 'devsecops';
            else if (/inframon|netdiag/i.test(activeKey)) presetId = 'net_diag';
            else if (/finance|market/i.test(activeKey)) presetId = 'finance';
            else if (/office|calc/i.test(activeKey)) presetId = 'sheets';

            const presetObj = presetId === 'auto'
                ? null
                : window.WebLLMApp?.getAllPresets?.().find(p => p.id === presetId);
            const subtitle = presetId === 'auto'
                ? 'Preset: ✨ Identificação Automática'
                : `Preset sugerido: ${presetObj?.name || presetId}`;

            this.openAssistantModal({
                title: `Analisar "${title}" com IA`,
                subtitle,
                presetId,
                prompt: `Analise os dados atuais exibidos na ferramenta "${title}" e destaque pontos importantes ou próximos passos práticos em português:\n\n${rawText}`,
                autoRun: Boolean(window.WebLLMApp?.isReady?.())
            });
        },

        suggestChatMessage() {
            const inp = document.getElementById('chat-input');
            const draft = inp?.value?.trim() || '';
            const recentMsgs = [...document.querySelectorAll('#chat-messages .chat-msg-text, #chat-messages p')]
                .slice(-4)
                .map(el => el.textContent.trim())
                .filter(Boolean)
                .join('\n');

            this.openAssistantModal({
                title: 'Sugestão de Mensagem (Messenger)',
                subtitle: 'Escreva melhor ou gere uma resposta rápida',
                presetId: 'translator',
                prompt: draft
                    ? `Melhore, corrija e deixe mais claro e cordial este rascunho de mensagem em português (responda apenas com o texto final pronto para enviar):\n\n"${draft}"`
                    : `Sugira uma resposta curta, simpática e útil em português para continuar esta conversa no chat:\n\n${recentMsgs || 'Conversa aberta no chat da comunidade Société.'}`,
                applyLabel: 'Inserir no Chat',
                onApply: (txt) => {
                    if (inp) {
                        inp.value = txt.replace(/^["']|["']$/g, '').slice(0, 300);
                        inp.focus();
                    }
                },
                autoRun: Boolean(window.WebLLMApp?.isReady?.())
            });
        },

        assistSpreadsheetFormula() {
            const fxEl = document.getElementById('off-sheet-formula');
            const current = fxEl?.value?.trim() || '';
            // Checa correspondência instantânea se o usuário digitou descrição em português na barra de fórmulas
            if (current && !current.startsWith('=')) {
                const norm = normalizeText(current);
                for (const r of QUICK_FORMULA_RULES) {
                    if (r.rx.test(norm)) {
                        fxEl.value = r.formula;
                        fxEl.focus();
                        notify(`✨ Fórmula aplicada (${r.note}) — pressione Enter na barra para calcular.`, 'success');
                        return;
                    }
                }
            }
            this.openAssistantModal({
                title: 'Assistente de Fórmulas (Planilhas)',
                subtitle: 'Descreva o cálculo desejado em português',
                presetId: 'sheets',
                prompt: current
                    ? `Gere a fórmula de Excel/planilha para: "${current}". Responda começando pela fórmula com = e uma breve explicação de 1 linha.`
                    : 'Crie uma fórmula de Excel em português (ex: somar valores da coluna B quando a coluna A for "Vendas") e explique em 1 linha.',
                applyLabel: 'Inserir na Célula',
                onApply: (txt) => {
                    const match = txt.match(/=[A-Z0-9_.\(\);:",><=+\-*/\s]+/i);
                    const formula = match ? match[0].trim() : txt.trim();
                    if (fxEl) {
                        fxEl.value = formula;
                        fxEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
                    }
                },
                autoRun: Boolean(window.WebLLMApp?.isReady?.() || current)
            });
        },

        assistOfficeDocument() {
            const editor = document.getElementById('off-doc-editor');
            const sel = window.getSelection?.()?.toString()?.trim() || '';
            const docText = sel || String(editor?.innerText || '').trim().slice(0, 1200);
            this.openAssistantModal({
                title: 'Assistente de Redação (Docs A4)',
                subtitle: sel ? 'Usando trecho selecionado' : 'Usando texto atual do documento',
                presetId: 'translator',
                prompt: docText
                    ? `Revise, melhore a clareza e corrija a ortografia deste texto mantendo o sentido original em português:\n\n${docText}`
                    : 'Redija uma introdução profissional de relatório executivo em português do Brasil com título e 3 tópicos.',
                applyLabel: 'Inserir no Documento',
                onApply: (txt) => {
                    if (!editor) return;
                    const p = document.createElement('p');
                    p.textContent = txt;
                    editor.appendChild(p);
                    editor.dispatchEvent(new Event('input', { bubbles: true }));
                    notify('Texto inserido no documento!', 'success');
                },
                autoRun: Boolean(window.WebLLMApp?.isReady?.())
            });
        },

        summarizeFeedArticle(articleEl) {
            if (!articleEl) return;
            const title = articleEl.querySelector('h2, h3, h4')?.textContent?.trim() || 'Publicação';
            const body = articleEl.querySelector('.post-body-text, p')?.textContent?.trim() || '';
            const link = articleEl.querySelector('a[href^="http"]')?.href || '';
            this.openAssistantModal({
                title: `Resumo IA · ${title.slice(0, 48)}`,
                subtitle: 'Preset: Resumidor de Notícias & Artigos',
                presetId: 'summarizer',
                prompt: `Resuma esta publicação de forma objetiva em 3 tópicos em português:\n\nTítulo: ${title}\n${body ? `Conteúdo: ${body}\n` : ''}${link ? `Fonte: ${link}` : ''}`,
                autoRun: true
            });
        },

        init() {
            if (this._initialized) return;
            this._initialized = true;
            this.injectSmartSearchButtons();

            // Observa reaberturas/injeções de UI (chat, office, toolbar) sem custo pesado
            if (typeof MutationObserver !== 'undefined') {
                let rafPending = false;
                this._observer = new MutationObserver(() => {
                    if (rafPending) return;
                    rafPending = true;
                    requestAnimationFrame(() => {
                        rafPending = false;
                        this.injectSmartSearchButtons();
                    });
                });
                const root = document.getElementById('services-view') || document.body;
                this._observer.observe(root, { childList: true, subtree: false });
            }

            // Delegação global para botões "✨ Resumir" nos cards do Feed
            document.addEventListener('click', (e) => {
                const sumBtn = e.target.closest('[data-ai-summarize-post]');
                if (sumBtn) {
                    const article = sumBtn.closest('article');
                    this.summarizeFeedArticle(article);
                }
            });
        }
    };

    window.SocieteAI = SocieteAI;
})();
