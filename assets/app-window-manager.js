/* =====================================================================
 * SOCIÉTÉ UNIVERSAL — GERENCIADOR GLOBAL DE JANELAS, NAVEGAÇÃO E PINAGEM
 * Centraliza para 100% das aplicações (atuais e futuras):
 *  - Fixação persistente nas barras laterais Esquerda e Direita (reorder, swap, remove)
 *  - Maximização preservando barra de navegação global + restauração suave
 *  - Minimização em barra de tarefas com preservação integral de estado/formulários
 *  - Barra unificada de navegação interna (Voltar, Avançar, Início, Atualizar, Breadcrumb)
 *  - Auto-registro de novas aplicações via MutationObserver + registerApp()
 * ===================================================================== */
(function () {
    'use strict';

    const STORAGE_KEY = 'societe_app_wm_v2';
    const LEGACY_STORAGE_KEY = 'societe_app_wm_v1';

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

    const NATIVE_CARD_IDS = {
        widget_visitors: 'sidebar-card-visitors',
        widget_market: 'sidebar-card-market',
        widget_status: 'sidebar-card-status'
    };

    const DEFAULT_PINS = {
        left: ['webllm'],
        right: ['widget_visitors', 'widget_market', 'widget_status']
    };

    const REFRESH_MAP = {
        ioda: () => window.IodaHealthMonitor?.loadHealth?.(),
        monitor: () => {
            if (typeof window.checkAllServices === 'function') window.checkAllServices();
            if (typeof window.checkOfficialCloudStatus === 'function') window.checkOfficialCloudStatus();
        },
        cve: () => window.SecurityIntelHub?.loadLatestCves?.(),
        iocs: () => window.SecurityIntelHub?.loadThreatFoxIocs?.(),
        eol: () => window.DevSecOpsTools?.loadEolProduct?.(document.getElementById('eol-product-input')?.value || 'nodejs'),
        myip: () => window.NetworkIPApp?.detectAll?.(),
        speedtest: () => {
            window.SpeedTestApp?.renderKpis?.();
            window.SpeedTestApp?.renderHistory?.();
        },
        netprivacy: () => window.NetPrivacyLab?.runAudit?.(),
        headers: () => window.SecurityHeadersApp?.audit?.(),
        dns: () => window.DevSecOpsTools?.lookupDns?.(),
        osint: () => window.DevSecOpsTools?.lookupOsint?.(),
        radio: () => window.MediaHub?.searchRadios?.(),
        tvlive: () => {
            if (!window.AppState?.tvChannels?.length && typeof window.loadTvPlaylist === 'function') {
                window.loadTvPlaylist('featured');
            } else if (typeof window.renderTvChannels === 'function') {
                window.renderTvChannels(document.getElementById('tv-search-input')?.value || '');
            }
        },
        mediaplayer: () => {
            window.MediaHub?.renderPlayerApp?.();
            window.MediaHub?.searchMusicLibrary?.();
        },
        widget_visitors: () => {
            if (typeof window.renderRecentVisitors === 'function') window.renderRecentVisitors();
        },
        widget_market: () => {
            window.MarketAssetsManager?.refreshQuotes?.();
            window.ContentProviders?.fetchMarketTicker?.();
        },
        widget_status: () => {
            if (typeof window.checkAllServices === 'function') window.checkAllServices();
            if (typeof window.updateSidebarQuickStatus === 'function') window.updateSidebarQuickStatus();
        },
        messenger: () => {
            window.SocieteMessenger?.publishPresence?.();
            window.SocieteMessenger?.renderMount?.('widget');
        },
        awslab: () => window.AwsLabApp?.auditIam?.(),
        brutils: () => window.BrasilUtilsApp?.lookupHolidays?.(),
        mermaid: () => window.DiagramasApp?.renderDiagram?.(),
        kanban: () => window.KanbanApp?.render?.(),
        notes: () => window.LocamoNotesApp?.render?.(),
        expenses: () => window.ExpenseTrackerApp?.render?.(),
        inventory: () => window.SingleInventoryApp?.render?.(),
        gubbins: () => window.GubbinsAssetsApp?.render?.(),
        explorer: () => window.LocalExplorerApp?.render?.(),
        webllm: () => {
            window.WebLLMApp?.detectHardware?.();
            window.WebLLMApp?.refreshCacheStatus?.().then(() => window.WebLLMApp?.render?.());
        },
        sync: () => window.SocieteSync?.syncAll?.(null)
    };

    const AppWindowManager = {
        pins: { left: [...DEFAULT_PINS.left], right: [...DEFAULT_PINS.right] },
        modes: {}, // appKey -> 'widget' | 'icon' (default 'widget' = exibicao completa smartphone)
        sidebarTabMap: {}, // multi-tab appKey -> current tabKey inside sidebar
        windows: new Map(), // canonical appKey -> { key, tabKey, minimized, scrollTop, history: [], histIdx }
        maximized: false,
        pinMenuOpen: false,
        initialized: false,
        _hookedTools: false,
        _hookedSwitchTab: false,
        _stageObserver: null,
        _extraRegistry: new Map(),

        loadState() {
            try {
                const rawV2 = localStorage.getItem(STORAGE_KEY);
                if (rawV2) {
                    const parsed = JSON.parse(rawV2);
                    if (parsed && typeof parsed === 'object') {
                        const left = Array.isArray(parsed.left) ? [...new Set(parsed.left.filter(Boolean))] : [...DEFAULT_PINS.left];
                        const right = Array.isArray(parsed.right) ? [...new Set(parsed.right.filter(k => k && !left.includes(k)))] : [...DEFAULT_PINS.right];
                        this.pins = { left, right };
                        this.modes = (parsed.modes && typeof parsed.modes === 'object') ? parsed.modes : {};
                        return;
                    }
                }
                // Migra estado legado (v1): preserva selecao do usuario e garante o card da IA Local pre-fixado na barra esquerda
                const rawV1 = localStorage.getItem(LEGACY_STORAGE_KEY);
                if (rawV1) {
                    const parsed = JSON.parse(rawV1);
                    if (parsed && typeof parsed === 'object') {
                        const prevLeft = Array.isArray(parsed.left) ? parsed.left.filter(Boolean) : [];
                        const prevRight = Array.isArray(parsed.right) ? parsed.right.filter(Boolean) : [...DEFAULT_PINS.right];
                        const left = [...new Set(['webllm', ...prevLeft.filter(k => k !== 'webllm')])];
                        const right = [...new Set(prevRight.filter(k => k && !left.includes(k)))];
                        this.pins = { left, right };
                        this.modes = {}; // redefine todos para visualizacao completa smartphone
                        this.saveState();
                        return;
                    }
                }
            } catch (_) {}
            this.pins = { left: [...DEFAULT_PINS.left], right: [...DEFAULT_PINS.right] };
            this.modes = {};
        },

        saveState() {
            try {
                localStorage.setItem(STORAGE_KEY, JSON.stringify({
                    left: this.pins.left,
                    right: this.pins.right,
                    modes: this.modes
                }));
            } catch (_) {}
        },

        getPinMode(key) {
            if (this.modes && (this.modes[key] === 'icon' || this.modes[key] === 'widget')) {
                return this.modes[key];
            }
            return 'widget';
        },

        reclaimHostedCards() {
            const stage = document.getElementById('apps-stage');
            if (!stage) return;
            const TA = window.ToolsAccordion;
            const activeTabKey = TA?.activeSuiteTab || TA?.activeAppKey || null;
            const servicesOpen = window.AppState?.activeTab === 'services';
            const hosted = document.querySelectorAll('.tool-card.awm-sidebar-hosted');
            hosted.forEach(card => {
                card.classList.remove('awm-sidebar-hosted', 'sidebar-secondary-card', 'glass-surface');
                card.querySelectorAll('.awm-hosted-bar').forEach(b => b.remove());
                const cardTabKey = card.dataset?.appKey || '';
                const body = card.querySelector('[id^="tool-body-"]');
                if (card.parentElement !== stage) {
                    stage.appendChild(card);
                }
                if (servicesOpen && activeTabKey && cardTabKey === activeTabKey) {
                    card.classList.remove('hidden');
                    if (body) body.classList.remove('hidden');
                } else {
                    card.classList.add('hidden');
                    if (body) body.classList.add('hidden');
                }
            });
        },

        togglePinMode(key) {
            const canon = this.getCanonicalMeta(key)?.key || key;
            const cur = this.getPinMode(canon);
            this.modes[canon] = cur === 'icon' ? 'widget' : 'icon';
            this.saveState();
            this.renderSidebars();
        },

        getCanonicalMeta(keyOrTab) {
            if (!keyOrTab) return null;
            if (String(keyOrTab).startsWith('ws_') && window.SocieteWebStore?.getSidebarMeta) {
                const wsMeta = window.SocieteWebStore.getSidebarMeta(keyOrTab);
                if (wsMeta) return wsMeta;
            }
            if (typeof window.ToolsAccordion !== 'undefined') {
                const found = window.ToolsAccordion.findAppMeta(keyOrTab);
                if (found) return found;
            }
            return this._extraRegistry.get(keyOrTab) || null;
        },

        getFolderForApp(appKey) {
            if (typeof window.ToolsAccordion === 'undefined') return null;
            return (window.ToolsAccordion.APP_FOLDERS || []).find(f => f.apps.some(a => a.key === appKey)) || null;
        },

        registerApp(meta, folderId = 'productivity') {
            if (!meta || !meta.key) return null;
            this._extraRegistry.set(meta.key, meta);
            if (typeof window.ToolsAccordion !== 'undefined') {
                const exists = window.ToolsAccordion.findAppMeta(meta.key);
                if (!exists) {
                    const targetFolder = (window.ToolsAccordion.APP_FOLDERS || []).find(f => f.id === folderId)
                        || window.ToolsAccordion.APP_FOLDERS?.[0];
                    if (targetFolder) targetFolder.apps.push(meta);
                }
                window.ToolsAccordion.indexAppCards?.();
                window.ToolsAccordion.renderDrawer?.();
            }
            this.renderSidebars();
            this.renderTaskbar();
            return meta;
        },

        scanUnknownStageCards() {
            const stage = document.getElementById('apps-stage');
            if (!stage || typeof window.ToolsAccordion === 'undefined') return;
            let added = false;
            stage.querySelectorAll('.tool-card').forEach(card => {
                const body = card.querySelector('[id^="tool-body-"]');
                if (!body) return;
                const key = body.id.replace('tool-body-', '');
                if (!card.dataset.appKey) card.dataset.appKey = key;
                if (!this.getCanonicalMeta(key)) {
                    const titleNode = card.querySelector('h3, h2, .font-extrabold, .font-bold');
                    const name = (card.dataset.appName || titleNode?.textContent || key).trim().slice(0, 28);
                    const iconEl = card.querySelector('i.fas, i.fab, i.far');
                    const icon = iconEl ? ([...iconEl.classList].find(c => c.startsWith('fa-') && c !== 'fa-spin') || 'fa-cube') : 'fa-cube';
                    this.registerApp({
                        key,
                        name,
                        title: card.dataset.appTitle || name,
                        desc: card.dataset.appDesc || 'Aplicação integrada automaticamente',
                        icon,
                        grad: card.dataset.appGrad || 'linear-gradient(135deg, #3b82f6 0%, #6366f1 100%)',
                        badge: card.dataset.appBadge || 'APP',
                        keywords: `${key} ${name}`.toLowerCase()
                    }, card.dataset.appFolder || 'productivity');
                    added = true;
                }
            });
            if (added) {
                this.renderSidebars();
                this.syncAllPinIndicators();
            }
        },

        // ---------- PINAGEM NAS BARRAS LATERAIS ----------
        getPinSide(appKey) {
            const canon = this.getCanonicalMeta(appKey)?.key || appKey;
            if (this.pins.left.includes(canon)) return 'left';
            if (this.pins.right.includes(canon)) return 'right';
            return null;
        },

        pinApp(appKey, side = 'right') {
            const meta = this.getCanonicalMeta(appKey);
            const canon = meta?.key || appKey;
            if (!canon) return;
            const target = side === 'left' ? 'left' : 'right';
            const other = target === 'left' ? 'right' : 'left';

            this.pins[other] = this.pins[other].filter(k => k !== canon);
            if (!this.pins[target].includes(canon)) {
                this.pins[target].push(canon);
            }
            this.saveState();
            this.renderSidebars();
            this.syncAllPinIndicators();
            this.renderToolbar();
            this.renderTaskbar();
            window.MediaDeck?.syncSidebarLayout?.();
            notify(`${meta?.name || canon} fixado na barra ${target === 'left' ? 'esquerda' : 'direita'}.`, 'success');
        },

        unpinApp(appKey) {
            const meta = this.getCanonicalMeta(appKey);
            const canon = meta?.key || appKey;
            const had = this.getPinSide(canon);
            if (!had) return;
            this.pins.left = this.pins.left.filter(k => k !== canon);
            this.pins.right = this.pins.right.filter(k => k !== canon);
            this.saveState();
            this.renderSidebars();
            this.syncAllPinIndicators();
            this.renderToolbar();
            this.renderTaskbar();
            window.MediaDeck?.syncSidebarLayout?.();
            notify(`${meta?.name || canon} removido da barra lateral.`, 'info');
        },

        movePinSide(appKey, newSide) {
            const target = newSide || (this.getPinSide(appKey) === 'left' ? 'right' : 'left');
            this.pinApp(appKey, target);
        },

        reorderPin(appKey, delta) {
            const canon = this.getCanonicalMeta(appKey)?.key || appKey;
            const side = this.getPinSide(canon);
            if (!side) return;
            const list = [...this.pins[side]];
            const idx = list.indexOf(canon);
            const nextIdx = idx + (delta < 0 ? -1 : 1);
            if (idx < 0 || nextIdx < 0 || nextIdx >= list.length) return;
            [list[idx], list[nextIdx]] = [list[nextIdx], list[idx]];
            this.pins[side] = list;
            this.saveState();
            this.renderSidebars();
        },

        getWidgetSummary(key) {
            try {
                if (key === 'suite_inframon') {
                    const br = document.getElementById('ioda-br-badge')?.textContent?.trim() || 'IODA ativo';
                    const mon = document.getElementById('monitor-header-online-badge')?.textContent?.trim() || '96 serviços';
                    return `${br} · ${mon}`;
                }
                if (key === 'suite_netdiag') {
                    const ip = document.getElementById('myip-v4-val')?.textContent?.trim();
                    const dl = window.SpeedTestApp?.state?.history?.[0]?.download;
                    if (ip && ip !== '--' && dl) return `${ip} · ${Math.round(dl)} Mbps`;
                    if (ip && ip !== '--') return `IP: ${ip}`;
                    if (dl) return `Último Speedtest: ${Math.round(dl)} Mbps`;
                }
                if (key === 'suite_boards') {
                    const boards = window.KanbanApp?.state?.boards?.length || 1;
                    const notes = window.LocamoNotesApp?.state?.notes?.length || 0;
                    const pom = document.getElementById('pomodoro-timer-display')?.textContent?.trim() || '25:00';
                    return `${boards} quadros · ${notes} notas · ${pom}`;
                }
                if (key === 'suite_assets') {
                    const count = window.SingleInventoryApp?.state?.inventory?.length || 0;
                    const low = window.SingleInventoryApp?.getLowStockCount?.() || 0;
                    return low > 0 ? `${count} itens (${low} em alerta)` : `${count} itens catalogados`;
                }
                if (key === 'suite_finance') {
                    const exp = window.ExpenseTrackerApp?.state?.expenses?.length || 0;
                    return `${exp} lançamentos · CLT & HP-12C`;
                }
                if (key === 'mediaplayer' || key === 'radio' || key === 'tvlive') {
                    const tr = window.AppState?.currentAudioTrack?.title;
                    const ch = window.AppState?.currentChannel?.name;
                    if (window.AppState?.mediaDeckMode === 'tv' && ch) return `TV: ${ch}`;
                    if (window.AppState?.mediaDeckMode === 'radio' && tr) return `Tocando: ${tr}`;
                }
                if (key === 'webllm' && typeof window.WebLLMApp !== 'undefined') {
                    const m = (window.WebLLMApp.state?.modelId || 'SmolLM2-135M').replace(/-q4f\d+_\d+-MLC|-MLC/g, '');
                    const n = window.WebLLMApp.messages?.length || 0;
                    return `${m} · ${n} msg(s)`;
                }
                if (key === 'sync' && typeof window.SocieteSync !== 'undefined') {
                    const folders = (window.SocieteSync.FOLDER_CATALOG || []).filter(f => window.SocieteSync.meta?.enabledFolders?.[f.id]).length;
                    const peers = [...(window.SocieteSync.peers?.values?.() || [])].filter(p => p.status === 'online' || p.status === 'connected').length;
                    return `${folders} pastas · ${peers} nó(s)`;
                }
            } catch (_) {}
            const win = this.windows.get(key);
            if (win) return win.minimized ? 'Minimizado · Estado preservado' : 'Em execução';
            return this.getCanonicalMeta(key)?.desc || 'Acesso rápido fixado';
        },

        renderSidebarIconTile(key, side) {
            const meta = this.getCanonicalMeta(key);
            if (!meta) return '';
            const win = this.windows.get(key);
            const otherSideLabel = side === 'left' ? 'Direita' : 'Esquerda';
            return `
                <div data-pinned-icon="${esc(key)}" class="relative group flex flex-col items-center text-center">
                    <button type="button" data-awm-open="${esc(key)}" title="${esc(meta.title || meta.name)}"
                            class="w-full flex flex-col items-center gap-1 focus:outline-none">
                        <span class="relative w-12 h-12 rounded-[16px] flex items-center justify-center text-white shadow-md group-hover:scale-105 transition" style="background: ${meta.grad};">
                            <i class="fas ${esc(meta.icon)} text-lg drop-shadow-sm"></i>
                            ${win ? `<span class="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full ${win.minimized ? 'bg-amber-400' : 'bg-emerald-400'} border-2 border-white dark:border-slate-900" title="${win.minimized ? 'Minimizado' : 'Aberto'}"></span>` : (meta.badge ? `<span class="absolute -top-1 -right-1 px-1 py-0.2 rounded-full text-[8px] font-extrabold bg-slate-900/90 text-white border border-white/30">${esc(meta.badge)}</span>` : '')}
                        </span>
                        <span class="text-[10px] font-bold leading-tight text-slate-700 dark:text-slate-200 truncate w-full px-0.5">${esc(meta.name)}</span>
                    </button>
                    <div class="opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition absolute -top-1.5 left-1/2 -translate-x-1/2 flex items-center gap-0.5 px-1 py-0.5 rounded-full bg-slate-900/90 text-white border border-white/20 shadow-lg z-10">
                        <button type="button" data-awm-toggle-mode="${esc(key)}" title="Expandir como Card Widget" class="w-4 h-4 rounded-full hover:bg-white/20 flex items-center justify-center text-[8px]">
                            <i class="fas fa-expand-alt"></i>
                        </button>
                        <button type="button" data-awm-swap="${esc(key)}" title="Mover para barra ${otherSideLabel}" class="w-4 h-4 rounded-full hover:bg-white/20 flex items-center justify-center text-[8px]">
                            <i class="fas fa-arrows-alt-h"></i>
                        </button>
                        <button type="button" data-awm-unpin="${esc(key)}" title="Remover da barra" class="w-4 h-4 rounded-full hover:bg-rose-500 flex items-center justify-center text-[8px]">
                            <i class="fas fa-times"></i>
                        </button>
                    </div>
                </div>
            `;
        },

        mountAppCardInSidebar(key, side) {
            const meta = this.getCanonicalMeta(key);
            if (!meta) return null;

            const list = this.pins[side] || [];
            const idx = list.indexOf(key);
            const otherSideLabel = side === 'left' ? 'Direita' : 'Esquerda';
            const tabs = Array.isArray(meta.tabs) ? meta.tabs : [];
            const defaultTab = tabs[0]?.key || meta.tabKey || key;
            const activeSubTab = (this.sidebarTabMap[key] && tabs.some(t => t.key === this.sidebarTabMap[key]))
                ? this.sidebarTabMap[key]
                : defaultTab;

            if (meta.isWebStoreApp) {
                const holder = document.createElement('div');
                holder.dataset.pinnedCard = key;
                holder.className = 'sidebar-secondary-card glass-surface bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-3xl p-3.5 shadow-sm space-y-2.5 fade-in';
                const canEmbed = meta.effectiveMode === 'embed';
                holder.innerHTML = `
                    <div class="flex items-center justify-between gap-1.5">
                        <button type="button" data-awm-open="${esc(key)}" title="Abrir ${esc(meta.name)}" class="flex items-center gap-2 min-w-0 flex-1 text-left group">
                            <span class="w-8 h-8 rounded-xl flex items-center justify-center text-white shadow-sm shrink-0 group-hover:scale-105 transition" style="background: ${meta.grad};">
                                <i class="${esc(meta.iconClass || ('fas ' + meta.icon))} text-xs"></i>
                            </span>
                            <div class="min-w-0 flex-1">
                                <div class="text-xs font-extrabold leading-tight truncate">${esc(meta.name)}</div>
                                <div class="text-[10px] text-slate-400 truncate">${canEmbed ? 'App Embutido · Web Store' : 'Janela App · Web Store'}</div>
                            </div>
                        </button>
                        <div class="flex items-center gap-0.5 shrink-0">
                            <button type="button" data-awm-toggle-mode="${esc(key)}" title="Alternar modo compacto (ícone)" class="w-5 h-5 rounded-md text-slate-400 hover:accent-text hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition">
                                <i class="fas fa-th-large text-[9px]"></i>
                            </button>
                            <button type="button" data-awm-up="${esc(key)}" title="Mover acima" ${idx <= 0 ? 'disabled' : ''} class="w-5 h-5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-25 flex items-center justify-center transition">
                                <i class="fas fa-chevron-up text-[9px]"></i>
                            </button>
                            <button type="button" data-awm-down="${esc(key)}" title="Mover abaixo" ${idx >= list.length - 1 ? 'disabled' : ''} class="w-5 h-5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-25 flex items-center justify-center transition">
                                <i class="fas fa-chevron-down text-[9px]"></i>
                            </button>
                            <button type="button" data-awm-swap="${esc(key)}" title="Mover para barra ${otherSideLabel}" class="w-5 h-5 rounded-md text-slate-400 hover:accent-text hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition">
                                <i class="fas fa-arrows-alt-h text-[9px]"></i>
                            </button>
                            <button type="button" data-awm-unpin="${esc(key)}" title="Remover da barra lateral" class="w-5 h-5 rounded-md text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 flex items-center justify-center transition">
                                <i class="fas fa-times text-[9px]"></i>
                            </button>
                        </div>
                    </div>
                    <p class="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 leading-snug">${esc(meta.desc || '')}</p>
                    <div class="ws-sb-mini-wrap hidden rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-700 h-[250px] bg-slate-950"></div>
                    <div class="flex items-center gap-1.5">
                        <button type="button" data-awm-open="${esc(key)}" class="flex-1 py-1.5 px-2.5 rounded-xl accent-bg text-white text-[11px] font-bold hover:brightness-110 transition flex items-center justify-center gap-1.5 shadow-xs">
                            <i class="fas fa-play text-[9px]"></i><span>Abrir App</span>
                        </button>
                        ${canEmbed ? `<button type="button" data-ws-sb-mini="${esc(meta.wsId)}" class="px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-[10px] font-bold text-slate-600 dark:text-slate-300 transition" title="Carregar mini-app direto na barra lateral">Mini</button>` : ''}
                    </div>
                `;
                const miniBtn = holder.querySelector('[data-ws-sb-mini]');
                if (miniBtn) {
                    miniBtn.addEventListener('click', () => {
                        const wrap = holder.querySelector('.ws-sb-mini-wrap');
                        if (!wrap) return;
                        const opening = wrap.classList.contains('hidden');
                        wrap.classList.toggle('hidden', !opening);
                        if (opening && !wrap.querySelector('iframe')) {
                            wrap.innerHTML = `<iframe src="${esc(meta.url)}" title="${esc(meta.name)}" class="w-full h-full border-0 bg-white" referrerpolicy="no-referrer-when-downgrade"></iframe>`;
                        }
                        miniBtn.textContent = opening ? 'Ocultar' : 'Mini';
                    });
                }
                return holder;
            }

            const servicesOpen = window.AppState?.activeTab === 'services';
            const activeMainKey = window.ToolsAccordion?.activeAppKey || null;
            const win = this.windows.get(key);

            // Se o app está aberto agora na área principal (#apps-stage), mantém um card de vínculo com botão para recolher de volta à barra
            if (servicesOpen && activeMainKey === key) {
                const holder = document.createElement('div');
                holder.dataset.pinnedCard = key;
                holder.className = 'sidebar-secondary-card glass-surface bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-3xl p-4 shadow-sm space-y-2.5 fade-in';
                holder.innerHTML = `
                    <div class="flex items-center justify-between gap-2">
                        <div class="flex items-center gap-2 min-w-0 flex-1">
                            <span class="w-7 h-7 rounded-xl flex items-center justify-center text-white shadow-sm shrink-0" style="background: ${meta.grad};">
                                <i class="fas ${esc(meta.icon)} text-[11px]"></i>
                            </span>
                            <div class="min-w-0">
                                <div class="text-xs font-extrabold leading-tight truncate">${esc(meta.name)}</div>
                                <div class="text-[10px] text-emerald-500 font-semibold truncate">Aberto na janela principal</div>
                            </div>
                        </div>
                        <div class="flex items-center gap-0.5 shrink-0">
                            <button type="button" data-awm-toggle-mode="${esc(key)}" title="Alternar modo compacto (ícone)" class="w-5 h-5 rounded-md text-slate-400 hover:accent-text hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition">
                                <i class="fas fa-th-large text-[9px]"></i>
                            </button>
                            <button type="button" data-awm-up="${esc(key)}" title="Mover acima" ${idx <= 0 ? 'disabled' : ''} class="w-5 h-5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-25 flex items-center justify-center transition">
                                <i class="fas fa-chevron-up text-[9px]"></i>
                            </button>
                            <button type="button" data-awm-down="${esc(key)}" title="Mover abaixo" ${idx >= list.length - 1 ? 'disabled' : ''} class="w-5 h-5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-25 flex items-center justify-center transition">
                                <i class="fas fa-chevron-down text-[9px]"></i>
                            </button>
                            <button type="button" data-awm-swap="${esc(key)}" title="Mover para barra ${otherSideLabel}" class="w-5 h-5 rounded-md text-slate-400 hover:accent-text hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition">
                                <i class="fas fa-arrows-alt-h text-[9px]"></i>
                            </button>
                            <button type="button" data-awm-unpin="${esc(key)}" title="Remover da barra lateral" class="w-5 h-5 rounded-md text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 flex items-center justify-center transition">
                                <i class="fas fa-times text-[9px]"></i>
                            </button>
                        </div>
                    </div>
                    <button type="button" data-awm-reclaim="${esc(key)}" class="w-full py-1.5 px-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 transition flex items-center justify-center gap-1.5">
                        <i class="fas fa-compress-arrows-alt text-[10px] accent-text"></i>
                        <span>Trazer para Barra ${side === 'left' ? 'Esquerda' : 'Direita'}</span>
                    </button>
                `;
                return holder;
            }

            const card = document.querySelector(`#apps-stage .tool-card[data-app-key="${activeSubTab}"]`)
                || document.querySelector(`.tool-card[data-app-key="${activeSubTab}"]`);
            if (!card) return null;

            card.classList.remove('hidden');
            card.classList.add('awm-sidebar-hosted', 'sidebar-secondary-card', 'glass-surface');
            const body = card.querySelector('[id^="tool-body-"]');
            if (body) body.classList.remove('hidden');

            card.querySelectorAll('.awm-hosted-bar').forEach(b => b.remove());
            const bar = document.createElement('div');
            bar.className = 'awm-hosted-bar px-3.5 py-2.5 border-b border-slate-100 dark:border-slate-800/80 space-y-2 bg-slate-50/70 dark:bg-slate-900/70';
            bar.innerHTML = `
                <div class="flex items-center justify-between gap-1.5">
                    <button type="button" data-awm-open="${esc(key)}" data-awm-tab="${esc(activeSubTab)}" title="Expandir na área principal" class="flex items-center gap-2 min-w-0 flex-1 text-left group">
                        <span class="w-6 h-6 rounded-lg flex items-center justify-center text-white shadow-xs shrink-0 group-hover:scale-105 transition" style="background: ${meta.grad};">
                            <i class="fas ${esc(meta.icon)} text-[10px]"></i>
                        </span>
                        <div class="min-w-0 flex-1">
                            <div class="text-[11px] font-extrabold leading-tight truncate flex items-center gap-1.5 text-slate-800 dark:text-slate-100">
                                <span class="truncate">${esc(meta.name)}</span>
                                ${win ? `<span class="w-1.5 h-1.5 rounded-full ${win.minimized ? 'bg-amber-500' : 'bg-emerald-500'} shrink-0" title="${win.minimized ? 'Minimizado' : 'Aberto'}"></span>` : ''}
                            </div>
                            <div class="text-[9px] text-slate-400 truncate">Fixado · ${side === 'left' ? 'Esquerda' : 'Direita'}</div>
                        </div>
                    </button>
                    <div class="flex items-center gap-0.5 shrink-0">
                        <button type="button" data-awm-toggle-mode="${esc(key)}" title="Recolher para ícone compacto" class="w-5 h-5 rounded-md text-slate-400 hover:accent-text hover:bg-slate-200/70 dark:hover:bg-slate-800 flex items-center justify-center transition">
                            <i class="fas fa-th-large text-[9px]"></i>
                        </button>
                        <button type="button" data-awm-up="${esc(key)}" title="Mover acima" ${idx <= 0 ? 'disabled' : ''} class="w-5 h-5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-25 flex items-center justify-center transition">
                            <i class="fas fa-chevron-up text-[9px]"></i>
                        </button>
                        <button type="button" data-awm-down="${esc(key)}" title="Mover abaixo" ${idx >= list.length - 1 ? 'disabled' : ''} class="w-5 h-5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-25 flex items-center justify-center transition">
                            <i class="fas fa-chevron-down text-[9px]"></i>
                        </button>
                        <button type="button" data-awm-swap="${esc(key)}" title="Mover para barra ${otherSideLabel}" class="w-5 h-5 rounded-md text-slate-400 hover:accent-text hover:bg-slate-200/70 dark:hover:bg-slate-800 flex items-center justify-center transition">
                            <i class="fas fa-arrows-alt-h text-[9px]"></i>
                        </button>
                        <button type="button" data-awm-open-max="${esc(key)}" title="Maximizar aplicação" class="w-5 h-5 rounded-md text-slate-400 hover:accent-text hover:bg-slate-200/70 dark:hover:bg-slate-800 flex items-center justify-center transition">
                            <i class="fas fa-expand text-[9px]"></i>
                        </button>
                        <button type="button" data-awm-unpin="${esc(key)}" title="Remover da barra lateral" class="w-5 h-5 rounded-md text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 flex items-center justify-center transition">
                            <i class="fas fa-times text-[9px]"></i>
                        </button>
                    </div>
                </div>
                ${tabs.length > 1 ? `
                    <div class="awm-hosted-tabs flex flex-wrap gap-1">
                        ${tabs.map(t => {
                            const active = t.key === activeSubTab;
                            return `<button type="button" data-awm-sidebar-tab="${esc(key)}:${esc(t.key)}" class="px-2 py-0.5 rounded-lg text-[10px] font-bold transition truncate max-w-[125px] ${active ? 'accent-bg text-white shadow-xs' : 'bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-300/70 dark:hover:bg-slate-700'}">${esc(t.label)}</button>`;
                        }).join('')}
                    </div>
                ` : ''}
            `;
            card.prepend(bar);

            if (!card.dataset.awmBooted) {
                card.dataset.awmBooted = '1';
                try {
                    window.ToolsAccordion?.onOpen?.(activeSubTab);
                } catch (_) {}
            }
            return card;
        },

        renderSidebarWidgetCard(key, side) {
            const meta = this.getCanonicalMeta(key);
            if (!meta) return null;

            const nativeId = NATIVE_CARD_IDS[key];
            if (nativeId) {
                const nativeCard = document.getElementById(nativeId);
                if (nativeCard) {
                    nativeCard.classList.remove('hidden');
                    nativeCard.classList.add('sidebar-secondary-card', 'glass-surface');
                    this.injectSidebarControlsIntoNativeCard(nativeCard, key, side);
                    return nativeCard;
                }
            }

            // Monta o card real da aplicacao na barra lateral em visualizacao completa estilo smartphone
            const hostedNode = this.mountAppCardInSidebar(key, side);
            if (hostedNode) return hostedNode;

            const win = this.windows.get(key);
            const list = this.pins[side] || [];
            const idx = list.indexOf(key);
            const otherSideLabel = side === 'left' ? 'Direita' : 'Esquerda';
            const tabs = Array.isArray(meta.tabs) ? meta.tabs : [];

            const card = document.createElement('div');
            card.dataset.pinnedCard = key;
            card.className = 'sidebar-secondary-card glass-surface bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-3xl p-4 shadow-sm space-y-2.5 fade-in';
            card.innerHTML = `
                <div class="flex items-center justify-between gap-2">
                    <button type="button" data-awm-open="${esc(key)}" class="flex items-center gap-2.5 min-w-0 flex-1 text-left group">
                        <span class="w-8 h-8 rounded-xl flex items-center justify-center text-white shadow-sm shrink-0 group-hover:scale-105 transition" style="background: ${meta.grad};">
                            <i class="fas ${esc(meta.icon)} text-xs"></i>
                        </span>
                        <div class="min-w-0">
                            <div class="text-xs font-extrabold leading-tight truncate flex items-center gap-1.5">
                                <span>${esc(meta.name)}</span>
                                ${win ? `<span class="w-1.5 h-1.5 rounded-full ${win.minimized ? 'bg-amber-500' : 'bg-emerald-500'} shrink-0" title="${win.minimized ? 'Minimizado' : 'Aberto'}"></span>` : ''}
                            </div>
                            <div class="text-[10px] text-slate-400 truncate">${side === 'left' ? 'Widget · Esq' : 'Widget · Dir'}</div>
                        </div>
                    </button>
                    <div class="flex items-center gap-0.5 shrink-0">
                        <button type="button" data-awm-toggle-mode="${esc(key)}" title="Recolher para ícone estilo smartphone" class="w-6 h-6 rounded-lg text-[10px] text-slate-400 hover:accent-text hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition">
                            <i class="fas fa-th-large"></i>
                        </button>
                        <button type="button" data-awm-up="${esc(key)}" title="Mover acima" ${idx <= 0 ? 'disabled' : ''} class="w-6 h-6 rounded-lg text-[10px] text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-25 flex items-center justify-center transition">
                            <i class="fas fa-chevron-up"></i>
                        </button>
                        <button type="button" data-awm-down="${esc(key)}" title="Mover abaixo" ${idx >= list.length - 1 ? 'disabled' : ''} class="w-6 h-6 rounded-lg text-[10px] text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-25 flex items-center justify-center transition">
                            <i class="fas fa-chevron-down"></i>
                        </button>
                        <button type="button" data-awm-swap="${esc(key)}" title="Mover para barra ${otherSideLabel}" class="w-6 h-6 rounded-lg text-[10px] text-slate-400 hover:accent-text hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition">
                            <i class="fas fa-arrows-alt-h"></i>
                        </button>
                        <button type="button" data-awm-unpin="${esc(key)}" title="Remover da barra lateral" class="w-6 h-6 rounded-lg text-[10px] text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 flex items-center justify-center transition">
                            <i class="fas fa-times"></i>
                        </button>
                    </div>
                </div>
                <p class="text-[11px] text-slate-500 dark:text-slate-400 leading-snug line-clamp-2">${esc(this.getWidgetSummary(key))}</p>
                ${tabs.length > 1 ? `
                    <div class="flex flex-wrap gap-1">
                        ${tabs.slice(0, 4).map(t => `
                            <button type="button" data-awm-open="${esc(key)}" data-awm-tab="${esc(t.key)}" class="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-[10px] font-semibold text-slate-600 dark:text-slate-300 transition truncate max-w-[110px]">
                                ${esc(t.label)}
                            </button>
                        `).join('')}
                    </div>
                ` : ''}
                <div class="flex items-center gap-1.5 pt-0.5">
                    <button type="button" data-awm-open="${esc(key)}" class="flex-1 py-1.5 px-2.5 rounded-xl accent-bg text-white text-[11px] font-bold hover:brightness-110 transition flex items-center justify-center gap-1.5 shadow-xs">
                        <i class="fas ${win?.minimized ? 'fa-window-restore' : 'fa-up-right-from-square'} text-[10px]"></i>
                        <span>${win?.minimized ? 'Restaurar' : 'Abrir App'}</span>
                    </button>
                    <button type="button" data-awm-open-max="${esc(key)}" title="Abrir Maximizado" class="w-8 h-7 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-300 flex items-center justify-center text-[10px] transition">
                        <i class="fas fa-expand"></i>
                    </button>
                </div>
            `;
            return card;
        },

        injectSidebarControlsIntoNativeCard(card, key, side) {
            const list = this.pins[side] || [];
            const idx = list.indexOf(key);
            const otherSideLabel = side === 'left' ? 'Direita' : 'Esquerda';
            let bar = card.querySelector('.awm-native-card-bar');
            if (!bar) {
                bar = document.createElement('div');
                bar.className = 'awm-native-card-bar flex items-center justify-between gap-1.5 pb-2.5 mb-2.5 border-b border-slate-100 dark:border-slate-800/80 text-[10px]';
                card.prepend(bar);
            }
            bar.innerHTML = `
                <button type="button" data-awm-open="${esc(key)}" title="Abrir como Aplicação completa" class="inline-flex items-center gap-1.5 font-bold text-slate-500 dark:text-slate-400 hover:accent-text transition truncate">
                    <i class="fas fa-thumbtack text-[9px] accent-text"></i>
                    <span>App · ${side === 'left' ? 'Esq' : 'Dir'}</span>
                    <span class="px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[9px] font-semibold">Abrir</span>
                </button>
                <div class="flex items-center gap-0.5 shrink-0">
                    <button type="button" data-awm-toggle-mode="${esc(key)}" title="Recolher para ícone estilo smartphone" class="w-5 h-5 rounded-md text-slate-400 hover:accent-text hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition">
                        <i class="fas fa-th-large text-[9px]"></i>
                    </button>
                    <button type="button" data-awm-up="${esc(key)}" title="Mover acima" ${idx <= 0 ? 'disabled' : ''} class="w-5 h-5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-25 flex items-center justify-center transition">
                        <i class="fas fa-chevron-up text-[9px]"></i>
                    </button>
                    <button type="button" data-awm-down="${esc(key)}" title="Mover abaixo" ${idx >= list.length - 1 ? 'disabled' : ''} class="w-5 h-5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-25 flex items-center justify-center transition">
                        <i class="fas fa-chevron-down text-[9px]"></i>
                    </button>
                    <button type="button" data-awm-swap="${esc(key)}" title="Mover para barra ${otherSideLabel}" class="w-5 h-5 rounded-md text-slate-400 hover:accent-text hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition">
                        <i class="fas fa-arrows-alt-h text-[9px]"></i>
                    </button>
                    <button type="button" data-awm-open-max="${esc(key)}" title="Maximizar aplicação" class="w-5 h-5 rounded-md text-slate-400 hover:accent-text hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition">
                        <i class="fas fa-expand text-[9px]"></i>
                    </button>
                    <button type="button" data-awm-unpin="${esc(key)}" title="Remover da barra lateral" class="w-5 h-5 rounded-md text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 flex items-center justify-center transition">
                        <i class="fas fa-times text-[9px]"></i>
                    </button>
                </div>
            `;
        },

        renderSidebarSlot(slotEl, keys, side) {
            slotEl.innerHTML = '';
            const iconKeys = [];
            const widgetKeys = [];
            keys.forEach(k => {
                if (this.getPinMode(k) === 'icon') iconKeys.push(k);
                else widgetKeys.push(k);
            });

            if (iconKeys.length) {
                const pod = document.createElement('div');
                pod.className = 'sidebar-secondary-card glass-surface bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-3xl p-4 shadow-sm space-y-3 fade-in';
                pod.innerHTML = `
                    <div class="flex items-center justify-between gap-2">
                        <span class="text-[11px] font-extrabold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                            <i class="fas fa-th accent-text text-[10px]"></i>
                            <span>Apps Fixados · ${side === 'left' ? 'Esq' : 'Dir'}</span>
                        </span>
                        <span class="px-2 py-0.5 rounded-full text-[9px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-500">${iconKeys.length}</span>
                    </div>
                    <div class="grid grid-cols-3 gap-x-2 gap-y-3 pt-0.5">
                        ${iconKeys.map(k => this.renderSidebarIconTile(k, side)).join('')}
                    </div>
                `;
                slotEl.appendChild(pod);
            }

            widgetKeys.forEach(key => {
                const node = this.renderSidebarWidgetCard(key, side);
                if (node) slotEl.appendChild(node);
            });
        },

        renderSidebars() {
            const leftSlot = document.getElementById('left-sidebar-pinned');
            const rightSlot = document.getElementById('right-sidebar-pinned');
            const vault = document.getElementById('sidebar-widget-vault');
            if (!leftSlot || !rightSlot || !vault) return;

            // Recolhe cards nativos e cards reais hospedados nas barras antes de remontar ordem atual
            Object.entries(NATIVE_CARD_IDS).forEach(([, domId]) => {
                const el = document.getElementById(domId);
                if (el && el.parentElement !== vault) vault.appendChild(el);
            });
            this.reclaimHostedCards();

            this.renderSidebarSlot(leftSlot, this.pins.left, 'left');
            this.renderSidebarSlot(rightSlot, this.pins.right, 'right');

            leftSlot.classList.toggle('hidden', this.pins.left.length === 0);
            rightSlot.classList.toggle('hidden', this.pins.right.length === 0);

            this.renderMobilePinnedStrip();
        },

        renderMobilePinnedStrip() {
            const strip = document.getElementById('mobile-pinned-strip');
            const listEl = document.getElementById('mobile-pinned-list');
            if (!strip || !listEl) return;

            const logged = typeof window.GoogleAuth !== 'undefined' && window.GoogleAuth.isLoggedIn();
            const allPinned = [...this.pins.left.map(k => ({ k, side: 'E' })), ...this.pins.right.map(k => ({ k, side: 'D' }))];
            if (!logged || !allPinned.length) {
                strip.classList.add('hidden');
                listEl.innerHTML = '';
                return;
            }
            strip.classList.remove('hidden');
            listEl.innerHTML = allPinned.map(({ k, side }) => {
                const meta = this.getCanonicalMeta(k);
                if (!meta) return '';
                return `
                    <div class="inline-flex items-center gap-1 pl-2 pr-1 py-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-xs shrink-0">
                        <button type="button" data-awm-open="${esc(k)}" class="inline-flex items-center gap-1.5 text-[11px] font-bold">
                            <span class="w-4 h-4 rounded-md flex items-center justify-center text-white text-[9px]" style="background:${meta.grad};"><i class="fas ${esc(meta.icon)}"></i></span>
                            <span class="max-w-[95px] truncate">${esc(meta.name)}</span>
                            <span class="text-[9px] text-slate-400 font-mono">${side}</span>
                        </button>
                        <button type="button" data-awm-unpin="${esc(k)}" title="Remover fixado" class="w-4 h-4 rounded-md text-slate-400 hover:text-rose-500 flex items-center justify-center text-[9px]">
                            <i class="fas fa-times"></i>
                        </button>
                    </div>
                `;
            }).join('');
        },

        syncAllPinIndicators() {
            document.querySelectorAll('[data-awm-tile-pin]').forEach(badge => {
                const key = badge.dataset.awmTilePin;
                const side = this.getPinSide(key);
                if (side) {
                    badge.classList.remove('hidden');
                    badge.title = `Fixado na barra ${side === 'left' ? 'esquerda' : 'direita'}`;
                    badge.innerHTML = `<i class="fas fa-thumbtack text-[8px]"></i>`;
                } else {
                    badge.classList.add('hidden');
                }
            });
        },

        // ---------- JANELAS: MINIMIZAR / MAXIMIZAR / HISTÓRICO ----------
        ensureWindow(appKey, tabKey) {
            const existing = this.windows.get(appKey);
            if (existing) {
                existing.minimized = false;
                if (tabKey) existing.tabKey = tabKey;
                return existing;
            }
            const meta = this.getCanonicalMeta(appKey);
            const firstTab = tabKey || meta?.tabs?.[0]?.key || appKey;
            const win = {
                key: appKey,
                tabKey: firstTab,
                minimized: false,
                scrollTop: 0,
                history: [{ tabKey: firstTab, innerId: null, label: this.resolveTabLabel(meta, firstTab) }],
                histIdx: 0
            };
            this.windows.set(appKey, win);
            return win;
        },

        resolveTabLabel(meta, tabKey, innerLabel = '') {
            const tabObj = Array.isArray(meta?.tabs) ? meta.tabs.find(t => t.key === tabKey) : null;
            const base = tabObj?.label || meta?.name || tabKey;
            return innerLabel ? `${base} · ${innerLabel}` : base;
        },

        pushHistory(appKey, tabKey, innerId = null, innerLabel = '') {
            const win = this.windows.get(appKey);
            if (!win) return;
            const meta = this.getCanonicalMeta(appKey);
            const label = this.resolveTabLabel(meta, tabKey, innerLabel);
            const cur = win.history[win.histIdx];
            if (cur && cur.tabKey === tabKey && cur.innerId === innerId) return;

            win.history = win.history.slice(0, win.histIdx + 1);
            win.history.push({ tabKey, innerId, label });
            if (win.history.length > 25) {
                win.history.shift();
            }
            win.histIdx = win.history.length - 1;
            this.renderToolbar();
        },

        canGoBack(appKey) {
            const win = this.windows.get(appKey);
            return Boolean(win && win.histIdx > 0);
        },

        canGoForward(appKey) {
            const win = this.windows.get(appKey);
            return Boolean(win && win.histIdx < win.history.length - 1);
        },

        goBack() {
            const key = window.ToolsAccordion?.activeAppKey;
            if (!key) return;
            const win = this.windows.get(key);
            if (!win || win.histIdx <= 0) return;
            win.histIdx -= 1;
            this.applyHistoryEntry(key, win.history[win.histIdx]);
        },

        goForward() {
            const key = window.ToolsAccordion?.activeAppKey;
            if (!key) return;
            const win = this.windows.get(key);
            if (!win || win.histIdx >= win.history.length - 1) return;
            win.histIdx += 1;
            this.applyHistoryEntry(key, win.history[win.histIdx]);
        },

        goAppHome() {
            const key = window.ToolsAccordion?.activeAppKey;
            if (!key) return;
            const meta = this.getCanonicalMeta(key);
            const firstTab = meta?.tabs?.[0]?.key || key;
            window.ToolsAccordion?.openApp(key, firstTab);
            notify(`Início de ${meta?.name || key}`, 'info');
        },

        applyHistoryEntry(appKey, entry) {
            if (!entry || typeof window.ToolsAccordion === 'undefined') return;
            window.ToolsAccordion.openApp(appKey, entry.tabKey, { fromHistory: true });
            if (entry.innerId) {
                const targetEl = document.getElementById(entry.innerId) || document.querySelector(`#apps-stage [data-awm-inner="${entry.innerId}"]`);
                if (targetEl) {
                    this._replaying = true;
                    try { targetEl.click(); } catch (_) {}
                    this._replaying = false;
                }
            }
            this.renderToolbar();
        },

        refreshActiveApp() {
            const key = window.ToolsAccordion?.activeAppKey;
            const tabKey = window.ToolsAccordion?.activeSuiteTab || key;
            if (!key) return;
            const icon = document.getElementById('awm-nav-refresh-icon');
            icon?.classList.add('fa-spin');
            setTimeout(() => icon?.classList.remove('fa-spin'), 750);

            const fn = REFRESH_MAP[tabKey] || REFRESH_MAP[key];
            if (typeof fn === 'function') {
                try { fn(); } catch (_) {}
                notify('Conteúdo atualizado.', 'success');
            } else {
                window.ToolsAccordion?.onOpen?.(tabKey);
                notify('Visualização sincronizada.', 'info');
            }
        },

        minimizeWindow(appKey = window.ToolsAccordion?.activeAppKey) {
            if (!appKey || typeof window.ToolsAccordion === 'undefined') return;
            const win = this.ensureWindow(appKey, window.ToolsAccordion.activeSuiteTab);
            const scroller = this.maximized ? document.getElementById('services-view') : window;
            win.scrollTop = this.maximized ? (scroller?.scrollTop || 0) : (window.scrollY || 0);
            win.minimized = true;

            if (this.maximized) {
                this.setMaximized(false);
            }
            // Recolhe para a gaveta mantendo o estado interno no DOM
            window.ToolsAccordion.activeAppKey = null;
            window.ToolsAccordion.activeSuiteTab = null;
            document.querySelectorAll('#apps-stage .tool-card').forEach(c => c.classList.add('hidden'));
            document.getElementById('apps-suite-tabs')?.classList.add('hidden');
            document.getElementById('apps-active-bar')?.classList.add('hidden');
            document.getElementById('apps-stage')?.classList.add('hidden');
            document.getElementById('apps-drawer-view')?.classList.remove('hidden');
            window.ToolsAccordion.renderDrawer();

            this.renderTaskbar();
            this.renderSidebars();
            window.UbuntuDock?.render?.();
            notify(`${this.getCanonicalMeta(appKey)?.name || appKey} minimizado (estado salvo).`, 'info');
        },

        restoreWindow(appKey) {
            if (!appKey || typeof window.ToolsAccordion === 'undefined') return;
            if (window.AppState?.activeTab !== 'services' && typeof window.switchTab === 'function') {
                window.switchTab('services');
            }
            const win = this.windows.get(appKey);
            const tabKey = win?.tabKey || null;
            const savedScroll = win?.scrollTop || 0;
            if (win) win.minimized = false;
            window.ToolsAccordion.openApp(appKey, tabKey, { fromHistory: true, preserveScroll: true });
            if (savedScroll > 0) {
                requestAnimationFrame(() => {
                    if (this.maximized) {
                        const sv = document.getElementById('services-view');
                        if (sv) sv.scrollTop = savedScroll;
                    } else {
                        window.scrollTo({ top: savedScroll });
                    }
                });
            }
        },

        closeWindow(appKey = window.ToolsAccordion?.activeAppKey) {
            if (!appKey || typeof window.ToolsAccordion === 'undefined') return;
            this.windows.delete(appKey);
            if (this.maximized && window.ToolsAccordion.activeAppKey === appKey) {
                this.setMaximized(false);
            }
            if (window.ToolsAccordion.activeAppKey === appKey) {
                window.ToolsAccordion.closeApp();
            }
            if (typeof window.UbuntuDock !== 'undefined') {
                window.UbuntuDock.openedKeys = window.UbuntuDock.openedKeys.filter(k => k !== appKey);
                window.UbuntuDock.saveOpened?.();
                window.UbuntuDock.render?.();
            }
            this.renderTaskbar();
            this.renderSidebars();
        },

        setMaximized(next) {
            const sv = document.getElementById('services-view');
            if (!sv) return;
            this.maximized = Boolean(next);

            const nav = document.getElementById('top-navbar');
            const navH = nav ? Math.round(nav.getBoundingClientRect().bottom) : 64;
            sv.style.setProperty('--awm-nav-bottom', `${Math.max(48, navH)}px`);
            sv.classList.toggle('awm-maximized', this.maximized);
            document.body.classList.toggle('awm-body-max', this.maximized);

            // Sincroniza espaço da dock lateral esquerda ao maximizar
            const dockCollapsed = window.UbuntuDock?.collapsed;
            sv.classList.toggle('lg:pl-[84px]', this.maximized && !dockCollapsed);

            if (window.ToolsAccordion?.activeSuiteTab === 'ioda') {
                setTimeout(() => window.IodaHealthMonitor?.invalidateMapSize?.(), 220);
            }
            this.renderToolbar();
        },

        toggleMaximize() {
            this.setMaximized(!this.maximized);
        },

        renderToolbar() {
            const activeKey = window.ToolsAccordion?.activeAppKey;
            const tabKey = window.ToolsAccordion?.activeSuiteTab || activeKey;
            if (!activeKey) return;
            const meta = this.getCanonicalMeta(activeKey);
            if (!meta) return;

            const navCluster = document.getElementById('awm-nav-cluster-host');
            const ctrlHost = document.getElementById('awm-window-controls-host');
            const breadcrumbEl = document.getElementById('awm-breadcrumb');
            const pinBadgeEl = document.getElementById('awm-pin-indicator');
            if (!ctrlHost) return;

            const folder = this.getFolderForApp(activeKey);
            const win = this.windows.get(activeKey);
            const curHistLabel = win?.history?.[win.histIdx]?.label || this.resolveTabLabel(meta, tabKey);
            if (breadcrumbEl) {
                breadcrumbEl.textContent = folder ? `${folder.name} › ${curHistLabel}` : curHistLabel;
            }

            const pinSide = this.getPinSide(activeKey);
            if (pinBadgeEl) {
                if (pinSide) {
                    pinBadgeEl.classList.remove('hidden');
                    pinBadgeEl.innerHTML = `<i class="fas fa-thumbtack text-[8px] mr-0.5"></i>${pinSide === 'left' ? 'Esq' : 'Dir'}`;
                } else {
                    pinBadgeEl.classList.add('hidden');
                }
            }

            const backDisabled = !this.canGoBack(activeKey);
            const fwdDisabled = !this.canGoForward(activeKey);
            const sideList = pinSide ? this.pins[pinSide] : [];
            const pinIdx = pinSide ? sideList.indexOf(activeKey) : -1;

            if (navCluster) {
                navCluster.innerHTML = `
                    <div class="inline-flex items-center gap-0.5 p-0.5 rounded-xl bg-slate-100/90 dark:bg-slate-800/90 border border-slate-200/70 dark:border-slate-700/70">
                        <button id="awm-nav-back" type="button" title="Voltar no histórico do app" ${backDisabled ? 'disabled' : ''}
                                class="w-7 h-7 rounded-lg flex items-center justify-center text-xs text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-700 disabled:opacity-30 disabled:pointer-events-none transition">
                            <i class="fas fa-arrow-left text-[10px]"></i>
                        </button>
                        <button id="awm-nav-fwd" type="button" title="Avançar no histórico do app" ${fwdDisabled ? 'disabled' : ''}
                                class="w-7 h-7 rounded-lg flex items-center justify-center text-xs text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-700 disabled:opacity-30 disabled:pointer-events-none transition">
                            <i class="fas fa-arrow-right text-[10px]"></i>
                        </button>
                        <button id="awm-nav-home" type="button" title="Voltar à tela inicial da aplicação"
                                class="w-7 h-7 rounded-lg flex items-center justify-center text-xs text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-700 hover:accent-text transition">
                            <i class="fas fa-home text-[10px]"></i>
                        </button>
                        <button id="awm-nav-refresh" type="button" title="Atualizar conteúdo da aplicação"
                                class="w-7 h-7 rounded-lg flex items-center justify-center text-xs text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-700 hover:accent-text transition">
                            <i id="awm-nav-refresh-icon" class="fas fa-sync-alt text-[10px]"></i>
                        </button>
                    </div>
                `;
            }

            ctrlHost.innerHTML = `
                <div class="relative">
                    <button id="awm-pin-menu-btn" type="button" title="Fixar / Gerenciar nas barras laterais"
                            class="px-2 h-8 rounded-xl text-[11px] font-bold inline-flex items-center gap-1 border transition ${pinSide ? 'accent-bg text-white border-transparent shadow-sm' : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border-slate-200/70 dark:border-slate-700/70'}">
                        <i class="fas fa-thumbtack text-[10px]"></i>
                        <span class="hidden md:inline">${pinSide ? (pinSide === 'left' ? 'Esq' : 'Dir') : 'Fixar'}</span>
                        <i class="fas fa-chevron-down text-[8px] opacity-75"></i>
                    </button>
                    <div id="awm-pin-popover" class="${this.pinMenuOpen ? '' : 'hidden'} absolute right-0 top-full mt-1.5 w-52 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl p-1.5 space-y-1 z-[80] fade-in">
                        <button type="button" data-awm-pin-side="left" class="w-full px-2.5 py-1.5 rounded-xl text-xs font-semibold flex items-center justify-between hover:bg-slate-100 dark:hover:bg-slate-800 transition text-left ${pinSide === 'left' ? 'accent-text font-bold' : ''}">
                            <span><i class="fas fa-arrow-to-left w-4 mr-1.5 opacity-70"></i>Fixar à Esquerda</span>
                            ${pinSide === 'left' ? '<i class="fas fa-check text-[10px]"></i>' : ''}
                        </button>
                        <button type="button" data-awm-pin-side="right" class="w-full px-2.5 py-1.5 rounded-xl text-xs font-semibold flex items-center justify-between hover:bg-slate-100 dark:hover:bg-slate-800 transition text-left ${pinSide === 'right' ? 'accent-text font-bold' : ''}">
                            <span><i class="fas fa-arrow-to-right w-4 mr-1.5 opacity-70"></i>Fixar à Direita</span>
                            ${pinSide === 'right' ? '<i class="fas fa-check text-[10px]"></i>' : ''}
                        </button>
                        ${pinSide ? `
                            <div class="border-t border-slate-100 dark:border-slate-800 my-1"></div>
                            <button type="button" data-awm-toggle-mode="${esc(activeKey)}" class="w-full px-2.5 py-1.5 rounded-xl text-xs font-semibold flex items-center justify-between hover:bg-slate-100 dark:hover:bg-slate-800 transition text-left">
                                <span><i class="fas fa-th-large w-4 mr-1.5 opacity-70"></i>${this.getPinMode(activeKey) === 'icon' ? 'Exibir como Card Widget' : 'Exibir como Ícone'}</span>
                            </button>
                            <div class="flex items-center gap-1 px-1">
                                <button type="button" data-awm-up="${esc(activeKey)}" ${pinIdx <= 0 ? 'disabled' : ''} class="flex-1 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] font-bold hover:brightness-95 disabled:opacity-30">↑ Subir</button>
                                <button type="button" data-awm-down="${esc(activeKey)}" ${pinIdx >= sideList.length - 1 ? 'disabled' : ''} class="flex-1 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] font-bold hover:brightness-95 disabled:opacity-30">↓ Descer</button>
                            </div>
                            <button type="button" data-awm-unpin="${esc(activeKey)}" class="w-full px-2.5 py-1.5 rounded-xl text-xs font-semibold text-rose-500 hover:bg-rose-500/10 flex items-center gap-2 transition text-left">
                                <i class="fas fa-trash-alt w-4 text-center"></i><span>Remover da Barra</span>
                            </button>
                        ` : ''}
                    </div>
                </div>

                <div class="inline-flex items-center gap-0.5 p-0.5 rounded-xl bg-slate-100/90 dark:bg-slate-800/90 border border-slate-200/70 dark:border-slate-700/70">
                    <button id="awm-min-btn" type="button" title="Minimizar aplicação (mantém estado)"
                            class="w-7 h-7 rounded-lg flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-amber-500/15 hover:text-amber-600 dark:hover:text-amber-400 transition">
                        <i class="fas fa-window-minimize text-[10px] -translate-y-0.5"></i>
                    </button>
                    <button id="awm-max-btn" type="button" title="${this.maximized ? 'Restaurar tamanho da janela' : 'Maximizar para toda a área de trabalho'}"
                            class="w-7 h-7 rounded-lg flex items-center justify-center ${this.maximized ? 'accent-bg text-white' : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-700 hover:accent-text'} transition">
                        <i class="fas ${this.maximized ? 'fa-compress' : 'fa-expand'} text-[10px]"></i>
                    </button>
                    <button id="awm-close-btn" type="button" title="Fechar aplicação"
                            class="w-7 h-7 rounded-lg flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-rose-500 hover:text-white transition">
                        <i class="fas fa-times text-[10px]"></i>
                    </button>
                </div>
            `;
        },

        renderTaskbar() {
            const drawerBar = document.getElementById('awm-taskbar');
            const drawerListEl = document.getElementById('awm-taskbar-list');
            const tabsStrip = document.getElementById('awm-window-tabs-strip');
            const items = [...this.windows.values()];
            const activeKey = window.ToolsAccordion?.activeAppKey;

            const buildPills = () => items.map(win => {
                const meta = this.getCanonicalMeta(win.key);
                if (!meta) return '';
                const isCur = activeKey === win.key && !win.minimized;
                const pinSide = this.getPinSide(win.key);
                return `
                    <div class="inline-flex items-center gap-1 pl-2 pr-1 py-1 rounded-xl border transition shrink-0 ${isCur ? 'accent-bg text-white border-transparent shadow-sm' : (win.minimized ? 'bg-amber-500/10 border-amber-500/30 border-dashed text-slate-700 dark:text-slate-200 hover:bg-amber-500/20' : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:brightness-95')}">
                        <button type="button" data-awm-restore="${esc(win.key)}" title="${win.minimized ? 'Restaurar aplicação minimizada' : 'Focar aplicação'}" class="inline-flex items-center gap-1.5 text-[11px] font-bold">
                            <span class="w-4 h-4 rounded-md flex items-center justify-center text-white text-[9px] shrink-0" style="background: ${meta.grad};">
                                <i class="fas ${esc(meta.icon)}"></i>
                            </span>
                            <span class="max-w-[120px] truncate">${esc(meta.name)}</span>
                            ${win.minimized ? `<span class="px-1 py-0.2 rounded bg-amber-500/20 text-amber-600 dark:text-amber-300 text-[9px] font-mono">Min</span>` : ''}
                            ${pinSide ? `<i class="fas fa-thumbtack text-[8px] opacity-75"></i>` : ''}
                        </button>
                        <button type="button" data-awm-close-win="${esc(win.key)}" title="Fechar ${esc(meta.name)}" class="w-4 h-4 rounded-md flex items-center justify-center text-[9px] opacity-70 hover:opacity-100 ${isCur ? 'hover:bg-white/20' : 'hover:bg-rose-500/15 hover:text-rose-500'} transition">
                            <i class="fas fa-times"></i>
                        </button>
                    </div>
                `;
            }).join('');

            // Na Gaveta: exibe #awm-taskbar apenas quando existem apps minimizados/abertos e nenhum app aberto na tela
            if (drawerBar && drawerListEl) {
                if (!items.length || activeKey) {
                    drawerBar.classList.add('hidden');
                    drawerListEl.innerHTML = '';
                } else {
                    drawerBar.classList.remove('hidden');
                    drawerListEl.innerHTML = buildPills();
                }
            }

            // Dentro da Barra da Janela: exibe abas estilo navegador apenas quando há 2+ janelas (ou minimizadas)
            if (tabsStrip) {
                if (!activeKey || items.length < 2) {
                    tabsStrip.classList.add('hidden');
                    tabsStrip.innerHTML = '';
                } else {
                    tabsStrip.classList.remove('hidden');
                    tabsStrip.innerHTML = `${buildPills()}<button id="awm-tabs-add-btn" type="button" title="Minimizar atual e abrir outro app" class="px-2 py-1 rounded-xl text-[10px] font-bold text-slate-500 hover:text-slate-800 dark:text-slate-300 dark:hover:text-white bg-slate-200/60 dark:bg-slate-800/70 hover:brightness-95 shrink-0 transition"><i class="fas fa-plus mr-1"></i>Abrir</button>`;
                }
            }
        },

        // ---------- BRIDGE WITH TOOLS ACCORDION & WIDGET APPS ----------
        hookToolsAccordion() {
            if (typeof window.switchTab === 'function' && !this._hookedSwitchTab) {
                this._hookedSwitchTab = true;
                const origSwitchTab = window.switchTab;
                const selfSwitch = this;
                window.switchTab = function (...args) {
                    const res = origSwitchTab.apply(this, args);
                    try { selfSwitch.renderSidebars(); } catch (_) {}
                    return res;
                };
            }
            if (this._hookedTools || typeof window.ToolsAccordion === 'undefined') return;
            this._hookedTools = true;
            const TA = window.ToolsAccordion;
            const self = this;

            const origOpenApp = TA.openApp.bind(TA);
            TA.openApp = function (key, explicitTab = null, opts = {}) {
                const route = this.resolveAppRoute(key, explicitTab);
                if (!route) return;
                const prevActive = this.activeAppKey;
                const prevWin = prevActive ? self.windows.get(prevActive) : null;
                if (prevWin && prevActive !== route.meta.key && !prevWin.minimized) {
                    // Ao trocar de app pelo dock/taskbar, preserva o anterior na barra de janelas como minimizado
                    prevWin.scrollTop = self.maximized ? (document.getElementById('services-view')?.scrollTop || 0) : (window.scrollY || 0);
                    prevWin.minimized = true;
                }

                const win = self.ensureWindow(route.meta.key, route.tabKey);
                win.minimized = false;
                if (!opts?.fromHistory) {
                    self.pushHistory(route.meta.key, route.tabKey);
                }

                // Recolhe cards hospedados nas barras de volta para #apps-stage antes de abrir no palco principal
                self.reclaimHostedCards();
                origOpenApp(key, explicitTab);
                self.pinMenuOpen = false;
                self.renderToolbar();
                self.renderTaskbar();
                self.renderSidebars();
                self.syncWidgetApp(route.tabKey);
            };

            const origCloseApp = TA.closeApp.bind(TA);
            TA.closeApp = function () {
                const closingKey = this.activeAppKey;
                if (self.maximized) self.setMaximized(false);
                if (closingKey) self.windows.delete(closingKey);
                origCloseApp();
                self.pinMenuOpen = false;
                self.renderTaskbar();
                self.renderSidebars();
                self.syncAllPinIndicators();
            };

            const origRenderDrawer = TA.renderDrawer.bind(TA);
            TA.renderDrawer = function () {
                origRenderDrawer();
                self.syncAllPinIndicators();
            };

            const origOpenFolder = TA.openFolder.bind(TA);
            TA.openFolder = function (folderId) {
                origOpenFolder(folderId);
                self.syncAllPinIndicators();
            };

            TA.registerApp = (meta, folderId) => self.registerApp(meta, folderId);
        },

        // ---------- SINCRONIZAÇÃO DAS 3 NOVAS APPS DOS CARDS ----------
        syncWidgetApp(tabKey = null) {
            if (!tabKey || tabKey === 'widget_visitors') this.renderVisitorsApp();
            if (!tabKey || tabKey === 'widget_market') this.renderMarketApp();
            if (!tabKey || tabKey === 'widget_status') this.renderStatusApp();
        },

        renderVisitorsApp() {
            const box = document.getElementById('app-visitors-list');
            const cnt = document.getElementById('app-visitors-count');
            if (!box) return;
            const q = (document.getElementById('app-visitors-search')?.value || '').trim().toLowerCase();
            const list = (window.AppState?.recentVisitors || []).filter(v => {
                if (!q) return true;
                return `${v.name || ''} ${v.locale || ''}`.toLowerCase().includes(q);
            });
            if (cnt) cnt.textContent = `${list.length} visitante(s)`;
            if (!list.length) {
                box.innerHTML = `<div class="col-span-full py-8 text-center text-xs text-slate-400">Nenhum visitante encontrado.</div>`;
                return;
            }
            box.innerHTML = list.map(v => `
                <button type="button"
                        class="profile-trigger p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/70 hover:border-emerald-500/40 flex items-center gap-3 text-left transition"
                        data-profile-sub="${esc(v.sub || '')}"
                        data-profile-name="${esc(v.name || 'Usuário')}"
                        data-profile-picture="${esc(v.picture || '')}">
                    <div class="relative shrink-0">
                        <img src="${esc(v.picture || (typeof window.buildAvatarUrl === 'function' ? window.buildAvatarUrl(v.name) : ''))}" alt="${esc(v.name)}" referrerpolicy="no-referrer"
                             onerror="this.src='https://placehold.co/64x64/00A86B/FFFFFF?text=U'"
                             class="w-10 h-10 rounded-full object-cover bg-slate-200 dark:bg-slate-700">
                        <span class="w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-900 absolute bottom-0 right-0"></span>
                    </div>
                    <div class="min-w-0 flex-1">
                        <div class="text-xs font-bold truncate">${esc(v.name || 'Visitante')}</div>
                        <div class="text-[10px] text-slate-400 truncate">${esc(v.locale || 'pt-BR')} · ${typeof window.formatRelativeTime === 'function' ? window.formatRelativeTime(v.lastLogin) : 'Recente'}</div>
                    </div>
                    <i class="fas fa-chevron-right text-[10px] text-slate-400 shrink-0"></i>
                </button>
            `).join('');
        },

        renderMarketApp() {
            const quotesEl = document.getElementById('app-market-overview');
            const assetsEl = document.getElementById('app-market-custom-list');
            const ratesEl = document.getElementById('app-market-rates');
            if (!quotesEl || !assetsEl) return;

            // Clona resumo limpo do ticker atual se disponível
            const sideTicker = document.getElementById('sidebar-market-ticker');
            if (sideTicker && sideTicker.innerHTML.trim()) {
                quotesEl.innerHTML = sideTicker.innerHTML;
            }
            const sideRates = document.getElementById('sidebar-brasilapi-rates');
            if (ratesEl && sideRates) {
                ratesEl.innerHTML = sideRates.innerHTML;
            }

            const assets = window.AppState?.customMarketAssets || [];
            const cache = window.AppState?.marketQuotesCache || {};
            const mgr = window.MarketAssetsManager;
            if (!assets.length) {
                assetsEl.innerHTML = `<div class="col-span-full py-6 text-center text-xs text-slate-400">Nenhum ativo monitorado. Adicione acima (ex: PETR4, MXRF11, VALE3).</div>`;
                return;
            }
            assetsEl.innerHTML = assets.map(a => {
                const quote = a.mode === 'auto' ? cache[String(a.symbol || '').toUpperCase()] : null;
                const price = quote?.price ?? a.manualPrice;
                const chg = quote?.changePct ?? a.manualChangePct;
                const formatted = mgr?.formatQuotePrice ? mgr.formatQuotePrice(price, quote?.currency || 'BRL', a.symbol) : (price || '—');
                const chgNum = Number(chg);
                const chgHtml = Number.isFinite(chgNum)
                    ? `<span class="px-1.5 py-0.5 rounded-md text-[10px] font-bold ${chgNum >= 0 ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'}">${chgNum >= 0 ? '+' : ''}${chgNum.toFixed(2)}%</span>`
                    : '';
                return `
                    <div class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/70 flex items-center justify-between gap-2">
                        <div class="min-w-0">
                            <span class="px-1.5 py-0.5 rounded text-[9px] font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 mr-1">${esc(mgr?.KIND_LABELS?.[a.kind] || a.kind || 'Ativo')}</span>
                            <span class="font-extrabold text-xs">${esc(a.label || a.symbol)}</span>
                            <div class="text-sm font-mono font-extrabold mt-1 flex items-center gap-1.5">${esc(formatted)} ${chgHtml}</div>
                        </div>
                        <button type="button" data-app-rm-asset="${esc(a.id)}" title="Remover ativo" class="w-7 h-7 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 flex items-center justify-center transition shrink-0">
                            <i class="fas fa-times text-xs"></i>
                        </button>
                    </div>
                `;
            }).join('');
        },

        renderStatusApp() {
            const listEl = document.getElementById('app-status-list');
            if (!listEl || typeof window.getAllServices !== 'function') return;
            const q = (document.getElementById('app-status-search')?.value || '').trim().toLowerCase();
            const map = window.AppState?.serviceStatusMap || {};
            const all = window.getAllServices().filter(s => {
                if (!q) return true;
                return `${s.name} ${s.desc} ${s.category}`.toLowerCase().includes(q);
            }).slice(0, 24);

            listEl.innerHTML = all.map(srv => {
                const info = map[srv.id];
                let badge = '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-200/80 dark:bg-slate-700 text-slate-500 dark:text-slate-300">Monitorado</span>';
                if (info?.status === 'online') badge = `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">Online · ${info.latency}ms</span>`;
                else if (info?.status === 'slow') badge = `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-600 dark:text-amber-400">Lento · ${info.latency}ms</span>`;
                else if (info?.status === 'offline') badge = `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-600 dark:text-rose-400">Instável</span>`;
                return `
                    <div class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/70 flex items-center justify-between gap-2">
                        <div class="flex items-center gap-2.5 min-w-0">
                            <span class="w-8 h-8 rounded-xl flex items-center justify-center text-white shrink-0 text-xs" style="background:${srv.color || '#0ea5e9'};">
                                <i class="fas ${esc(srv.icon || 'fa-server')}"></i>
                            </span>
                            <div class="min-w-0">
                                <div class="text-xs font-bold truncate">${esc(srv.name)}</div>
                                <div class="text-[10px] text-slate-400 truncate">${esc(srv.desc)}</div>
                            </div>
                        </div>
                        ${badge}
                    </div>
                `;
            }).join('');
        },

        // ---------- EVENTOS GLOBAIS ----------
        bindEvents() {
            if (this.initialized) return;
            this.initialized = true;
            this.loadState();
            this.hookToolsAccordion();
            this.scanUnknownStageCards();
            this.renderSidebars();
            this.syncAllPinIndicators();
            this.renderTaskbar();

            if ((this.pins.left.includes('webllm') || this.pins.right.includes('webllm')) && typeof window.WebLLMApp !== 'undefined') {
                try { window.WebLLMApp.onOpen?.(); } catch (_) {}
            }

            // Auto-registro de futuras aplicações injetadas no #apps-stage
            const stage = document.getElementById('apps-stage');
            if (stage && typeof MutationObserver !== 'undefined') {
                this._stageObserver = new MutationObserver(() => this.scanUnknownStageCards());
                this._stageObserver.observe(stage, { childList: true });
            }

            // Delegação global para controles de fixação, janelas e navegação
            document.addEventListener('click', (e) => {
                // Fecha popover de pinagem ao clicar fora
                if (this.pinMenuOpen && !e.target.closest('#awm-pin-menu-btn') && !e.target.closest('#awm-pin-popover')) {
                    this.pinMenuOpen = false;
                    document.getElementById('awm-pin-popover')?.classList.add('hidden');
                }

                const sidebarTabBtn = e.target.closest('[data-awm-sidebar-tab]');
                if (sidebarTabBtn) {
                    const raw = sidebarTabBtn.dataset.awmSidebarTab || '';
                    const sep = raw.indexOf(':');
                    if (sep > 0) {
                        const appKey = raw.slice(0, sep);
                        const tabKey = raw.slice(sep + 1);
                        this.sidebarTabMap[appKey] = tabKey;
                        this.renderSidebars();
                        try { window.ToolsAccordion?.onOpen?.(tabKey); } catch (_) {}
                    }
                    return;
                }

                const reclaimBtn = e.target.closest('[data-awm-reclaim]');
                if (reclaimBtn) {
                    const reclaimKey = reclaimBtn.dataset.awmReclaim;
                    if (window.ToolsAccordion?.activeAppKey === reclaimKey) {
                        this.minimizeWindow(reclaimKey);
                    } else {
                        this.renderSidebars();
                    }
                    return;
                }

                const openBtn = e.target.closest('[data-awm-open]');
                if (openBtn) {
                    const key = openBtn.dataset.awmOpen;
                    if (String(key).startsWith('ws_')) {
                        window.SocieteWebStore?.launchApp?.(key.slice(3));
                        return;
                    }
                    const tab = openBtn.dataset.awmTab || null;
                    if (typeof window.switchTab === 'function' && window.AppState?.activeTab !== 'services') {
                        window.switchTab('services');
                    }
                    window.ToolsAccordion?.openApp(key, tab);
                    return;
                }

                const openMaxBtn = e.target.closest('[data-awm-open-max]');
                if (openMaxBtn) {
                    const key = openMaxBtn.dataset.awmOpenMax;
                    if (String(key).startsWith('ws_')) {
                        window.SocieteWebStore?.launchApp?.(key.slice(3));
                        return;
                    }
                    if (typeof window.switchTab === 'function' && window.AppState?.activeTab !== 'services') {
                        window.switchTab('services');
                    }
                    window.ToolsAccordion?.openApp(key);
                    this.setMaximized(true);
                    return;
                }

                const upBtn = e.target.closest('[data-awm-up]');
                if (upBtn) { this.reorderPin(upBtn.dataset.awmUp, -1); this.renderToolbar(); return; }

                const downBtn = e.target.closest('[data-awm-down]');
                if (downBtn) { this.reorderPin(downBtn.dataset.awmDown, 1); this.renderToolbar(); return; }

                const swapBtn = e.target.closest('[data-awm-swap]');
                if (swapBtn) { this.movePinSide(swapBtn.dataset.awmSwap); return; }

                const modeBtn = e.target.closest('[data-awm-toggle-mode]');
                if (modeBtn) {
                    this.pinMenuOpen = false;
                    this.togglePinMode(modeBtn.dataset.awmToggleMode);
                    this.renderToolbar();
                    return;
                }

                if (e.target.closest('#awm-tabs-add-btn')) {
                    this.minimizeWindow();
                    return;
                }

                const unpinBtn = e.target.closest('[data-awm-unpin]');
                if (unpinBtn) { this.unpinApp(unpinBtn.dataset.awmUnpin); return; }

                const pinSideBtn = e.target.closest('[data-awm-pin-side]');
                if (pinSideBtn && window.ToolsAccordion?.activeAppKey) {
                    this.pinMenuOpen = false;
                    this.pinApp(window.ToolsAccordion.activeAppKey, pinSideBtn.dataset.awmPinSide);
                    return;
                }

                const tileQuickPin = e.target.closest('[data-awm-tile-pin-btn]');
                if (tileQuickPin) {
                    e.stopPropagation();
                    e.preventDefault();
                    const key = tileQuickPin.dataset.awmTilePinBtn;
                    if (this.getPinSide(key)) this.unpinApp(key);
                    else this.pinApp(key, 'right');
                    return;
                }

                const restoreBtn = e.target.closest('[data-awm-restore]');
                if (restoreBtn) { this.restoreWindow(restoreBtn.dataset.awmRestore); return; }

                const closeWinBtn = e.target.closest('[data-awm-close-win]');
                if (closeWinBtn) { this.closeWindow(closeWinBtn.dataset.awmCloseWin); return; }

                if (e.target.closest('#awm-nav-back')) { this.goBack(); return; }
                if (e.target.closest('#awm-nav-fwd')) { this.goForward(); return; }
                if (e.target.closest('#awm-nav-home')) { this.goAppHome(); return; }
                if (e.target.closest('#awm-nav-refresh')) { this.refreshActiveApp(); return; }
                if (e.target.closest('#awm-min-btn')) { this.minimizeWindow(); return; }
                if (e.target.closest('#awm-max-btn')) { this.toggleMaximize(); return; }
                if (e.target.closest('#awm-close-btn')) { this.closeWindow(); return; }
                if (e.target.closest('#awm-pin-menu-btn')) {
                    this.pinMenuOpen = !this.pinMenuOpen;
                    document.getElementById('awm-pin-popover')?.classList.toggle('hidden', !this.pinMenuOpen);
                    return;
                }

                // Rastreia sub-abas internas dentro de #apps-stage para histórico Back/Forward
                if (!this._replaying && window.ToolsAccordion?.activeAppKey) {
                    const innerTabBtn = e.target.closest('#apps-stage [data-jt-tab], #apps-stage [data-office-tab], #apps-stage [data-ws-tab], #apps-stage [data-subtab], #apps-stage [data-arcade-game], #apps-stage [data-webllm-tab], #apps-stage [data-sync-tab]');
                    if (innerTabBtn) {
                        if (!innerTabBtn.id) {
                            innerTabBtn.dataset.awmInner = innerTabBtn.dataset.awmInner || `awm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
                        }
                        const label = innerTabBtn.textContent.trim().slice(0, 26);
                        this.pushHistory(window.ToolsAccordion.activeAppKey, window.ToolsAccordion.activeSuiteTab, innerTabBtn.id || innerTabBtn.dataset.awmInner, label);
                    }
                }
            });

            // Eventos internos das 3 novas aplicações de cards
            document.getElementById('app-visitors-search')?.addEventListener('input', () => this.renderVisitorsApp());
            document.getElementById('app-visitors-refresh')?.addEventListener('click', () => {
                if (typeof window.renderRecentVisitors === 'function') window.renderRecentVisitors();
                this.renderVisitorsApp();
            });
            document.getElementById('app-status-search')?.addEventListener('input', () => this.renderStatusApp());
            document.getElementById('app-status-refresh')?.addEventListener('click', () => {
                REFRESH_MAP.widget_status();
                this.renderStatusApp();
            });
            document.getElementById('app-status-open-full')?.addEventListener('click', () => {
                window.ToolsAccordion?.openApp('suite_inframon', 'monitor');
            });
            document.getElementById('app-market-refresh-btn')?.addEventListener('click', () => REFRESH_MAP.widget_market());
            document.getElementById('app-market-add-form')?.addEventListener('submit', async (ev) => {
                ev.preventDefault();
                const sym = document.getElementById('app-market-symbol-input')?.value || '';
                const kind = document.getElementById('app-market-kind-input')?.value || 'stock';
                if (!sym.trim() || typeof window.MarketAssetsManager === 'undefined') return;
                await window.MarketAssetsManager.addAsset({ kind, mode: 'auto', symbolInput: sym });
                const inp = document.getElementById('app-market-symbol-input');
                if (inp) inp.value = '';
                this.renderMarketApp();
            });
            document.getElementById('app-market-custom-list')?.addEventListener('click', (ev) => {
                const rm = ev.target.closest('[data-app-rm-asset]');
                if (rm && window.MarketAssetsManager) {
                    window.AppState.customMarketAssets = (window.AppState.customMarketAssets || []).filter(a => a.id !== rm.dataset.appRmAsset);
                    window.MarketAssetsManager.persist();
                    window.MarketAssetsManager.render();
                    this.renderMarketApp();
                }
            });
            document.addEventListener('keydown', (e) => {
                if (e.key === 'Escape' && this.maximized && window.AppState?.activeTab === 'services') {
                    this.setMaximized(false);
                }
            });
        }
    };

    window.AppWindowManager = AppWindowManager;
})();
