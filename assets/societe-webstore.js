/* =====================================================================
 * SOCIÉTÉ WEB STORE & APP RUNTIME — Experiência Real de App (Mobile & PC)
 * Catálogo PWA/Web Apps + Instalação + App Shell Embutido + Launcher + PWA
 * ===================================================================== */
(function () {
    'use strict';

    const KEY = 'societe_webstore_v1';
    const $ = (id) => document.getElementById(id);
    const esc = (v) => String(v ?? '').replace(/[&<>'"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c]));
    const toast = (msg, type = 'success') => {
        if (typeof window.showToast === 'function') window.showToast(msg, type);
    };

    const CATEGORIES = [
        ['produtividade', 'Produtividade', 'fa-briefcase'],
        ['desenvolvimento', 'Desenvolvimento', 'fa-code'],
        ['design', 'Design', 'fa-palette'],
        ['comunicacao', 'Comunicação', 'fa-comments'],
        ['seguranca', 'Segurança', 'fa-shield-halved'],
        ['infraestrutura', 'Infraestrutura', 'fa-server'],
        ['monitoramento', 'Monitoramento', 'fa-chart-line'],
        ['dados', 'Dados e BI', 'fa-database'],
        ['ia', 'Inteligência Artificial', 'fa-robot'],
        ['educacao', 'Educação', 'fa-graduation-cap'],
        ['financas', 'Finanças', 'fa-coins'],
        ['utilitarios', 'Utilitários', 'fa-screwdriver-wrench']
    ];

    // mode: 'embed' (roda dentro do App Shell da Société) | 'standalone' (janela dedicada por X-Frame-Options do site)
    const DEFAULTS = [
        // --- DESIGN & MÍDIA ---
        ['photopea', 'Photopea', 'https://www.photopea.com', 'design', 'Editor avançado de imagens, PSD, Sketch e Figma no navegador', 'fa-wand-magic-sparkles', '#10b981', 'embed'],
        ['excalidraw', 'Excalidraw', 'https://excalidraw.com', 'design', 'Quadro branco colaborativo para arquitetura e esboços', 'fa-pen-nib', '#6366f1', 'embed'],
        ['tldraw', 'tldraw', 'https://www.tldraw.com', 'design', 'Canvas infinito ultra-rápido para diagramas e ideias', 'fa-draw-polygon', '#0ea5e9', 'embed'],
        ['vectr', 'Vectorpea', 'https://www.vectorpea.com', 'design', 'Editor vetorial SVG / AI gratuito no navegador', 'fa-bezier-curve', '#14b8a6', 'embed'],
        ['coolors', 'Coolors', 'https://coolors.co/generate', 'design', 'Gerador instantâneo de paletas de cores harmônicas', 'fa-swatchbook', '#ec4899', 'embed'],
        ['figma', 'Figma', 'https://www.figma.com', 'design', 'Design de interfaces e prototipagem colaborativa', 'fa-figma', '#a855f7', 'standalone'],
        ['canva', 'Canva', 'https://www.canva.com', 'design', 'Criação visual rápida para redes, vídeos e apresentações', 'fa-palette', '#06b6d4', 'standalone'],
        ['spline', 'Spline 3D', 'https://app.spline.design', 'design', 'Modelagem e cenas 3D interativas para web', 'fa-cube', '#8b5cf6', 'standalone'],

        // --- PRODUTIVIDADE ---
        ['drawio', 'diagrams.net', 'https://embed.diagrams.net/?embed=1&ui=dark&spin=1&proto=json', 'produtividade', 'Diagramas de rede, UML, fluxogramas e organogramas', 'fa-diagram-project', '#f97316', 'embed'],
        ['cryptpad', 'CryptPad', 'https://cryptpad.fr', 'produtividade', 'Suíte Office criptografada ponta a ponta (Docs, Planilhas, Kanban)', 'fa-file-shield', '#0284c7', 'embed'],
        ['stackedit', 'StackEdit', 'https://stackedit.io/app', 'produtividade', 'Editor Markdown completo com sincronização e PDF', 'fa-file-lines', '#334155', 'embed'],
        ['pomofocus', 'Pomofocus', 'https://pomofocus.io', 'produtividade', 'Timer Pomodoro e lista de tarefas para foco profundo', 'fa-stopwatch', '#ef4444', 'embed'],
        ['m365', 'Microsoft 365', 'https://www.microsoft365.com', 'produtividade', 'Word, Excel, PowerPoint e OneDrive online', 'fa-microsoft', '#e11d48', 'standalone'],
        ['notion', 'Notion', 'https://www.notion.so', 'produtividade', 'Workspace tudo-em-um para notas, wikis e projetos', 'fa-note-sticky', '#1e293b', 'standalone'],
        ['trello', 'Trello', 'https://trello.com', 'produtividade', 'Quadros Kanban visuais para times e tarefas', 'fa-table-columns', '#2563eb', 'standalone'],
        ['todoist', 'Todoist', 'https://app.todoist.com', 'produtividade', 'Gerenciador de tarefas e agenda multiplataforma', 'fa-check-double', '#dc2626', 'standalone'],

        // --- DESENVOLVIMENTO ---
        ['regex101', 'Regex101', 'https://regex101.com', 'desenvolvimento', 'Testador e depurador interativo de expressões regulares', 'fa-terminal', '#2563eb', 'embed'],
        ['devdocs', 'DevDocs', 'https://devdocs.io', 'desenvolvimento', 'Documentação offline unificada (JS, Python, Linux, SQL, Docker)', 'fa-book', '#10b981', 'embed'],
        ['jsoncrack', 'JSON Crack', 'https://jsoncrack.com/editor', 'desenvolvimento', 'Visualize e edite JSON/YAML/XML como grafos interativos', 'fa-diagram-next', '#7c3aed', 'embed'],
        ['transform', 'Transform Tools', 'https://transform.tools', 'desenvolvimento', 'Conversor instantâneo JSON, TypeScript, GraphQL, SVG e CSS', 'fa-arrows-rotate', '#0ea5e9', 'embed'],
        ['hoppscotch', 'Hoppscotch', 'https://hoppscotch.io', 'desenvolvimento', 'Cliente de API REST, GraphQL e WebSocket estilo Postman', 'fa-bolt', '#22c55e', 'embed'],
        ['stackblitz', 'StackBlitz', 'https://stackblitz.com', 'desenvolvimento', 'IDE Web instantânea com Node.js rodando no navegador', 'fa-code-branch', '#3b82f6', 'standalone'],
        ['github', 'GitHub', 'https://github.com', 'desenvolvimento', 'Repositórios, pull requests, issues e GitHub Actions', 'fa-github', '#334155', 'standalone'],
        ['vscode', 'VS Code Web', 'https://vscode.dev', 'desenvolvimento', 'Visual Studio Code oficial direto no navegador', 'fa-code', '#0284c7', 'standalone'],
        ['codepen', 'CodePen', 'https://codepen.io/pen/', 'desenvolvimento', 'Sandbox rápido para HTML, CSS e JavaScript', 'fa-laptop-code', '#0f172a', 'standalone'],

        // --- SEGURANÇA & FORENSE ---
        ['cyberchef', 'CyberChef', 'https://gchq.github.io/CyberChef/', 'seguranca', 'Canivete suíço de criptografia, Base64, hashes e forense', 'fa-shield-halved', '#0ea5e9', 'embed'],
        ['jwtio', 'JWT.io', 'https://jwt.io', 'seguranca', 'Decodificador e verificador de JSON Web Tokens', 'fa-key', '#d946ef', 'embed'],
        ['crtsh', 'crt.sh', 'https://crt.sh', 'seguranca', 'Busca de certificados SSL/TLS e transparência de domínios', 'fa-certificate', '#059669', 'embed'],
        ['virustotal', 'VirusTotal', 'https://www.virustotal.com', 'seguranca', 'Análise de arquivos, hashes, URLs e IPs suspeitos', 'fa-bug-slash', '#2563eb', 'standalone'],
        ['shodan', 'Shodan', 'https://www.shodan.io', 'seguranca', 'Mecanismo de busca para dispositivos e serviços expostos', 'fa-radar', '#dc2626', 'standalone'],
        ['bitwarden', 'Bitwarden Web', 'https://vault.bitwarden.com', 'seguranca', 'Cofre open-source de senhas e chaves 2FA', 'fa-vault', '#1d4ed8', 'standalone'],

        // --- COMUNICAÇÃO ---
        ['pairdrop', 'PairDrop', 'https://pairdrop.net', 'comunicacao', 'Envio instantâneo P2P de arquivos entre celular e PC', 'fa-paper-plane', '#3b82f6', 'embed'],
        ['jitsi', 'Jitsi Meet', 'https://meet.jit.si', 'comunicacao', 'Videoconferências gratuitas e criptografadas sem cadastro', 'fa-video', '#0284c7', 'embed'],
        ['tlkio', 'Element Web', 'https://app.element.io', 'comunicacao', 'Mensageiro federado Matrix com criptografia E2EE', 'fa-comments', '#10b981', 'standalone'],
        ['teams', 'Microsoft Teams', 'https://teams.microsoft.com', 'comunicacao', 'Colaboração, chat corporativo e reuniões', 'fa-users', '#4f46e5', 'standalone'],
        ['whatsapp', 'WhatsApp Web', 'https://web.whatsapp.com', 'comunicacao', 'Mensagens e chamadas sincronizadas com seu smartphone', 'fa-comment-dots', '#22c55e', 'standalone'],
        ['telegram', 'Telegram Web', 'https://web.telegram.org', 'comunicacao', 'Mensageiro rápido em nuvem com canais e bots', 'fa-paper-plane', '#0ea5e9', 'standalone'],

        // --- INFRAESTRUTURA & CLOUD ---
        ['crontab', 'Crontab Guru', 'https://crontab.guru', 'infraestrutura', 'Editor visual e explicador de expressões cron Linux', 'fa-clock', '#f59e0b', 'embed'],
        ['subnetcalc', 'Visual Subnet', 'https://www.davidc.net/sites/default/subnets/subnets.html', 'infraestrutura', 'Planejador visual de sub-redes IPv4 / CIDR', 'fa-network-wired', '#0d9488', 'embed'],
        ['azure', 'Microsoft Azure', 'https://portal.azure.com', 'infraestrutura', 'Portal completo de serviços em nuvem Azure', 'fa-cloud', '#0078d4', 'standalone'],
        ['aws', 'AWS Console', 'https://console.aws.amazon.com', 'infraestrutura', 'Console da Amazon Web Services', 'fa-aws', '#f59e0b', 'standalone'],
        ['cloudflare', 'Cloudflare', 'https://dash.cloudflare.com', 'infraestrutura', 'DNS, WAF, CDN, Tunnels e Workers', 'fa-shield-virus', '#f97316', 'standalone'],
        ['vercel', 'Vercel', 'https://vercel.com/dashboard', 'infraestrutura', 'Deploys, funções serverless e domínios', 'fa-triangle-exclamation', '#0f172a', 'standalone'],

        // --- MONITORAMENTO & MAPAS ---
        ['windy', 'Windy Radar', 'https://embed.windy.com/embed.html?type=map&location=coordinates&metricRain=mm&metricTemp=°C&metricWind=km/h&zoom=5&overlay=rain&lat=-23.55&lon=-46.63', 'monitoramento', 'Radar meteorológico, vento, chuva e nuvens ao vivo', 'fa-cloud-sun-rain', '#06b6d4', 'embed'],
        ['osm', 'OpenStreetMap', 'https://www.openstreetmap.org/export/embed.html?bbox=-46.75,-23.65,-46.55,-23.48&layer=mapnik', 'monitoramento', 'Mapa colaborativo aberto com rotas e pontos de interesse', 'fa-map-location-dot', '#16a34a', 'embed'],
        ['flightradar', 'ADS-B Exchange', 'https://globe.adsbexchange.com', 'monitoramento', 'Rastreamento aéreo ao vivo em mapa global', 'fa-plane', '#0284c7', 'embed'],
        ['grafana', 'Grafana', 'https://grafana.com', 'monitoramento', 'Observabilidade, métricas Prometheus e dashboards', 'fa-chart-line', '#ea580c', 'standalone'],
        ['zabbix', 'Zabbix', 'https://www.zabbix.com', 'monitoramento', 'Monitoramento corporativo de redes e servidores', 'fa-server', '#dc2626', 'standalone'],
        ['downdetector', 'Downdetector BR', 'https://downdetector.com.br', 'monitoramento', 'Status em tempo real de bancos, operadoras e nuvens', 'fa-signal', '#ef4444', 'standalone'],

        // --- DADOS & BI ---
        ['sqliteviz', 'SQLite Viewer', 'https://inloop.github.io/sqlite-viewer/', 'dados', 'Abra e consulte bancos SQLite localmente no navegador', 'fa-database', '#0ea5e9', 'embed'],
        ['rawgraphs', 'RAWGraphs', 'https://app.rawgraphs.io', 'dados', 'Crie gráficos avançados a partir de CSV e planilhas', 'fa-chart-pie', '#10b981', 'embed'],
        ['archive', 'Internet Archive', 'https://archive.org', 'dados', 'Biblioteca digital com livros, filmes, jogos e Wayback Machine', 'fa-landmark', '#d97706', 'embed'],
        ['looker', 'Looker Studio', 'https://lookerstudio.google.com', 'dados', 'Dashboards interativos e relatórios de BI do Google', 'fa-chart-column', '#2563eb', 'standalone'],

        // --- INTELIGÊNCIA ARTIFICIAL ---
        ['huggingface', 'HF Spaces', 'https://huggingface.co/spaces', 'ia', 'Centenas de demos open-source de IA (imagem, áudio, LLM)', 'fa-microchip', '#f59e0b', 'standalone'],
        ['copilot', 'Microsoft Copilot', 'https://copilot.microsoft.com', 'ia', 'Assistente de inteligência artificial e produtividade', 'fa-robot', '#14b8a6', 'standalone'],
        ['gemini', 'Google Gemini', 'https://gemini.google.com', 'ia', 'IA multimodal do Google para texto, código e pesquisa', 'fa-wand-magic-sparkles', '#3b82f6', 'standalone'],
        ['perplexity', 'Perplexity AI', 'https://www.perplexity.ai', 'ia', 'Pesquisa inteligente com fontes verificadas em tempo real', 'fa-magnifying-glass-chart', '#06b6d4', 'standalone'],

        // --- EDUCAÇÃO ---
        ['desmos', 'Desmos', 'https://www.desmos.com/calculator?lang=pt-BR', 'educacao', 'Calculadora gráfica interativa em tempo real', 'fa-wave-square', '#22c55e', 'embed'],
        ['geogebra', 'GeoGebra', 'https://www.geogebra.org/calculator', 'educacao', 'Geometria, álgebra e gráficos 3D interativos', 'fa-shapes', '#8b5cf6', 'embed'],
        ['wikipedia', 'Wikipédia', 'https://pt.m.wikipedia.org', 'educacao', 'Enciclopédia livre em modo aplicativo móvel', 'fa-book-open', '#64748b', 'embed'],
        ['duolingo', 'Duolingo', 'https://www.duolingo.com', 'educacao', 'Aprendizado gamificado de idiomas', 'fa-graduation-cap', '#22c55e', 'standalone'],

        // --- FINANÇAS ---
        ['tradingview', 'TradingView', 'https://www.tradingview.com/chart/', 'financas', 'Gráficos avançados de ações, cripto, dólar e índices', 'fa-chart-area', '#2563eb', 'standalone'],
        ['bcb', 'Calculadora BCB', 'https://www3.bcb.gov.br/CALCIDADAO/', 'financas', 'Calculadora do Cidadão (Selic, IPCA, CDI, financiamentos)', 'fa-calculator', '#059669', 'embed'],
        ['investidor10', 'Investidor10', 'https://investidor10.com.br', 'financas', 'Indicadores de ações, FIIs e carteira de investimentos', 'fa-coins', '#eab308', 'standalone'],

        // --- UTILITÁRIOS ---
        ['squoosh', 'Squoosh', 'https://squoosh.app', 'utilitarios', 'Compressor profissional de imagens (WebP, AVIF, PNG)', 'fa-compress', '#ec4899', 'embed'],
        ['cobalt', 'IT-Tools', 'https://it-tools.tech', 'utilitarios', 'Mais de 80 utilitários rápidos (QR, UUID, Hash, PDF, Cores)', 'fa-screwdriver-wrench', '#10b981', 'embed'],
        ['radiogarden', 'Radio Garden', 'https://radio.garden', 'utilitarios', 'Explore rádios ao vivo do mundo inteiro no globo 3D', 'fa-earth-americas', '#16a34a', 'embed'],
        ['speedtest', 'OpenSpeedTest', 'https://openspeedtest.com/speedtest', 'utilitarios', 'Teste de velocidade de internet HTML5 sem anúncios', 'fa-gauge-high', '#0ea5e9', 'embed'],
        ['pdf24', 'PDF24 Tools', 'https://tools.pdf24.org/pt/', 'utilitarios', 'Juntar, dividir, comprimir e converter PDFs gratuitamente', 'fa-file-pdf', '#ef4444', 'embed']
    ].map((a) => ({
        id: a[0], name: a[1], url: a[2], category: a[3], desc: a[4],
        icon: a[5], color: a[6], mode: a[7], custom: false
    }));

    const IMPORT_PACKS = {
        'awesome-pwa': [
            ['snapdrop', 'Sharedrop', 'https://www.sharedrop.io', 'comunicacao', 'Compartilhamento P2P simples na rede local', 'fa-share-nodes', '#0ea5e9', 'embed'],
            ['tldr', 'DevDocs', 'https://devdocs.io', 'desenvolvimento', 'Documentação offline unificada para dezenas de linguagens', 'fa-book', '#10b981', 'embed'],
            ['photoscape', 'Remove/Pixlr', 'https://pixlr.com/express/', 'design', 'Edição rápida de fotos no navegador', 'fa-image', '#8b5cf6', 'embed']
        ],
        'wvw': [
            ['radio-garden', 'Radio Garden', 'https://radio.garden', 'utilitarios', 'Explore estações de rádio do mundo todo no globo 3D', 'fa-earth-americas', '#22c55e', 'embed'],
            ['pomofocus', 'Pomofocus', 'https://pomofocus.io', 'produtividade', 'Temporizador Pomodoro minimalista para foco', 'fa-stopwatch', '#ef4444', 'embed'],
            ['tradingview', 'TradingView', 'https://www.tradingview.com/chart/', 'financas', 'Gráficos financeiros interativos em tempo real', 'fa-chart-area', '#2563eb', 'standalone']
        ],
        'awesome-privacy': [
            ['ddg', 'DuckDuckGo', 'https://duckduckgo.com', 'seguranca', 'Busca focada em privacidade sem rastreadores', 'fa-user-shield', '#f97316', 'standalone'],
            ['proton', 'Proton Mail', 'https://mail.proton.me', 'seguranca', 'E-mail criptografado de ponta a ponta', 'fa-lock', '#7c3aed', 'standalone'],
            ['bitwarden', 'Bitwarden Web', 'https://vault.bitwarden.com', 'seguranca', 'Cofre open-source de senhas', 'fa-key', '#2563eb', 'standalone']
        ]
    };

    const BRAND_ICONS = new Set(['fa-github', 'fa-aws', 'fa-microsoft', 'fa-figma']);
    const iconClass = (ic) => `${BRAND_ICONS.has(ic) ? 'fab' : 'fas'} ${esc(ic || 'fa-globe')}`;
    const catInfo = (id) => CATEGORIES.find((c) => c[0] === id) || ['utilitarios', 'Utilitários', 'fa-screwdriver-wrench'];

    function validUrl(value) {
        try {
            const u = new URL(String(value || '').trim());
            return ['http:', 'https:'].includes(u.protocol) ? u.href : null;
        } catch {
            return null;
        }
    }

    function loadSaved() {
        try {
            return JSON.parse(localStorage.getItem(KEY) || '{}') || {};
        } catch {
            return {};
        }
    }

    const saved = loadSaved();
    const state = {
        custom: Array.isArray(saved.custom) ? saved.custom : [],
        favorites: new Set(Array.isArray(saved.favorites) ? saved.favorites : []),
        installed: new Set(Array.isArray(saved.installed) ? saved.installed : ['photopea', 'excalidraw', 'drawio', 'cyberchef']),
        removed: new Set(Array.isArray(saved.removed) ? saved.removed : []),
        modeOverrides: (saved.modeOverrides && typeof saved.modeOverrides === 'object') ? saved.modeOverrides : {},
        recent: Array.isArray(saved.recent) ? saved.recent : [],
        query: '',
        category: 'all',
        view: 'all',
        activeApp: null,
        detailAppId: null,
        deferredInstallPrompt: null,
        isMaximized: false
    };

    function persist() {
        try {
            localStorage.setItem(KEY, JSON.stringify({
                custom: state.custom,
                favorites: [...state.favorites],
                installed: [...state.installed],
                removed: [...state.removed],
                modeOverrides: state.modeOverrides,
                recent: state.recent.slice(0, 12),
                updatedAt: Date.now()
            }));
        } catch {}
    }

    function reloadFromStorage() {
        const s = loadSaved();
        state.custom = Array.isArray(s.custom) ? s.custom : [];
        state.favorites = new Set(Array.isArray(s.favorites) ? s.favorites : []);
        state.installed = new Set(Array.isArray(s.installed) ? s.installed : ['photopea', 'excalidraw', 'drawio', 'cyberchef']);
        state.removed = new Set(Array.isArray(s.removed) ? s.removed : []);
        state.modeOverrides = (s.modeOverrides && typeof s.modeOverrides === 'object') ? s.modeOverrides : {};
        state.recent = Array.isArray(s.recent) ? s.recent : [];
        render();
        setTimeout(() => {
            try { window.AppWindowManager?.scanUnknownStageCards?.();
            window.AppWindowManager?.renderSidebars?.(); } catch {}
        }, 400);
    }

    function allApps() {
        return [...DEFAULTS, ...state.custom].filter((a) => !state.removed.has(a.id)).map((a) => ({
            ...a,
            effectiveMode: state.modeOverrides[a.id] || a.mode || 'embed'
        }));
    }

    function getApp(id) {
        return allApps().find((a) => a.id === id) || null;
    }

    function getSidebarPinSide(appId) {
        return window.AppWindowManager?.getPinSide?.('ws_' + appId) || null;
    }

    function pinAppToSidebar(appId, side = 'right') {
        const app = getApp(appId);
        if (!app || !window.AppWindowManager) return;
        const key = 'ws_' + app.id;
        const cur = getSidebarPinSide(app.id);
        if (cur === side) {
            window.AppWindowManager.unpinApp(key);
            toast(`${app.name} removido da barra lateral.`, 'info');
        } else {
            window.AppWindowManager.pinApp(key, side);
            toast(`${app.name} fixado na barra ${side === 'left' ? 'esquerda' : 'direita'}!`, 'success');
        }
        render();
        if (state.detailAppId === app.id) openDetailModal(app.id);
    }

    function getSidebarMeta(wsKey) {
        const id = String(wsKey || '').replace(/^ws_/, '');
        const app = getApp(id);
        if (!app) return null;
        return {
            key: 'ws_' + app.id,
            wsId: app.id,
            name: app.name,
            title: app.name,
            desc: app.desc || 'Web App da Loja Société',
            icon: app.icon || 'fa-globe',
            iconClass: iconClass(app.icon),
            grad: app.color || '#10b981',
            badge: 'WEB',
            url: app.url,
            effectiveMode: app.effectiveMode,
            isWebStoreApp: true
        };
    }

    function injectStyles() {
        if (document.getElementById('ws-app-runtime-css')) return;
        const st = document.createElement('style');
        st.id = 'ws-app-runtime-css';
        st.textContent = `
            #ws-app-runner {
                position: fixed;
                inset: 0;
                z-index: 9998;
                background: rgba(6, 10, 18, 0.82);
                backdrop-filter: blur(12px);
                display: flex;
                align-items: center;
                justify-content: center;
                padding: 0;
            }
            #ws-app-runner.hidden { display: none !important; }
            #ws-app-shell {
                width: 100vw;
                height: 100dvh;
                background: #0b1220;
                display: flex;
                flex-direction: column;
                overflow: hidden;
                padding-top: env(safe-area-inset-top);
                padding-bottom: env(safe-area-inset-bottom);
                transition: all 0.2s ease;
            }
            @media (min-width: 900px) {
                #ws-app-runner:not(.ws-fullscreen) {
                    padding: 20px;
                }
                #ws-app-runner:not(.ws-fullscreen) #ws-app-shell {
                    width: min(1240px, 95vw);
                    height: min(860px, 92dvh);
                    border-radius: 24px;
                    border: 1px solid rgba(255, 255, 255, 0.14);
                    box-shadow: 0 28px 80px rgba(0, 0, 0, 0.65);
                }
            }
            .ws-squircle {
                border-radius: 26%;
                box-shadow: 0 8px 18px -6px rgba(0, 0, 0, 0.35), inset 0 1px 0 rgba(255, 255, 255, 0.25);
            }
            @keyframes wsInstallPulse {
                0%, 100% { transform: scale(1); }
                50% { transform: scale(0.95); }
            }

            .awm-sidebar-hosted #ws-catalog-grid {
                grid-template-columns: 1fr !important;
            }
            .awm-sidebar-hosted #ws-installed-grid {
                grid-template-columns: repeat(3, minmax(0, 1fr)) !important;
            }
            .awm-sidebar-hosted #ws-pwa-banner {
                display: none !important;
            }

            .ws-installing { animation: wsInstallPulse 0.45s ease-in-out infinite; }
        `;
        document.head.appendChild(st);
    }

    function ensureOverlays() {
        injectStyles();

        // 1. App Runtime (Container de Aplicativo Embutido em Tela Cheia / Janela)
        if (!$('ws-app-runner')) {
            const runner = document.createElement('div');
            runner.id = 'ws-app-runner';
            runner.className = 'hidden';
            runner.setAttribute('role', 'dialog');
            runner.setAttribute('aria-modal', 'true');
            runner.innerHTML = `
                <div id="ws-app-shell">
                    <header class="h-12 px-3 bg-slate-950/95 border-b border-white/10 flex items-center justify-between gap-2 shrink-0 text-white select-none">
                        <div class="flex items-center gap-2.5 min-w-0">
                            <button type="button" id="ws-runner-back" title="Voltar para a Société" class="w-8 h-8 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0 transition">
                                <i class="fas fa-arrow-left text-xs"></i>
                            </button>
                            <span id="ws-runner-icon" class="w-7 h-7 ws-squircle flex items-center justify-center text-white text-xs shrink-0"></span>
                            <div class="min-w-0">
                                <div id="ws-runner-title" class="text-xs sm:text-sm font-extrabold truncate leading-tight">App</div>
                                <div id="ws-runner-host" class="text-[10px] text-slate-400 truncate leading-tight">Web App</div>
                            </div>
                        </div>
                        <div class="flex items-center gap-1.5 shrink-0">
                            <button type="button" id="ws-runner-reload" title="Recarregar aplicativo" class="w-8 h-8 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center transition">
                                <i class="fas fa-rotate-right text-xs"></i>
                            </button>
                            <button type="button" id="ws-runner-fs" title="Tela cheia" class="w-8 h-8 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center transition">
                                <i id="ws-runner-fs-icon" class="fas fa-expand text-xs"></i>
                            </button>
                            <button type="button" id="ws-runner-ext" title="Abrir em janela externa (caso o site bloqueie incorporação)" class="px-2.5 h-8 rounded-xl bg-sky-500/20 hover:bg-sky-500 text-sky-300 hover:text-white text-[11px] font-bold flex items-center gap-1 transition">
                                <i class="fas fa-up-right-from-square text-[10px]"></i><span class="hidden sm:inline">Externo</span>
                            </button>
                            <button type="button" id="ws-runner-close" title="Fechar app (Esc)" class="w-8 h-8 rounded-xl bg-rose-500/20 hover:bg-rose-500 text-rose-300 hover:text-white flex items-center justify-center transition">
                                <i class="fas fa-times text-xs"></i>
                            </button>
                        </div>
                    </header>
                    <div class="relative flex-1 min-h-0 bg-slate-950">
                        <div id="ws-runner-splash" class="absolute inset-0 z-20 bg-slate-950 flex flex-col items-center justify-center gap-3 text-white transition-opacity duration-300">
                            <span id="ws-splash-icon" class="w-16 h-16 ws-squircle flex items-center justify-center text-2xl shadow-2xl"></span>
                            <div id="ws-splash-name" class="text-base font-black tracking-tight">Iniciando...</div>
                            <div class="text-[11px] text-slate-400 flex items-center gap-1.5"><i class="fas fa-circle-notch fa-spin text-emerald-400"></i><span>Abrindo ambiente do aplicativo</span></div>
                        </div>
                        <iframe id="ws-runner-frame" title="Web App Runtime" class="w-full h-full border-0 bg-white"
                                allow="clipboard-read; clipboard-write; fullscreen; camera; microphone; geolocation; autoplay"
                                referrerpolicy="no-referrer-when-downgrade"></iframe>
                        <div id="ws-runner-fallback-bar" class="hidden absolute bottom-3 left-1/2 -translate-x-1/2 z-30 px-3.5 py-2 rounded-2xl bg-slate-900/95 border border-white/15 text-white text-xs shadow-2xl flex items-center gap-2.5 max-w-[92%]">
                            <span class="truncate">Tela em branco? Alguns sites bloqueiam modo embutido.</span>
                            <button type="button" id="ws-runner-fallback-btn" class="px-2.5 py-1 rounded-xl bg-emerald-500 text-slate-950 font-black text-[11px] shrink-0">Abrir Janela</button>
                            <button type="button" id="ws-runner-fallback-dismiss" class="text-slate-400 hover:text-white"><i class="fas fa-times"></i></button>
                        </div>
                    </div>
                </div>
            `;
            document.body.appendChild(runner);

            $('ws-runner-back').addEventListener('click', closeRunner);
            $('ws-runner-close').addEventListener('click', closeRunner);
            $('ws-runner-reload').addEventListener('click', () => {
                const fr = $('ws-runner-frame');
                if (fr && state.activeApp) fr.src = state.activeApp.url;
            });
            $('ws-runner-ext').addEventListener('click', () => {
                if (state.activeApp) openStandaloneWindow(state.activeApp);
            });
            $('ws-runner-fallback-btn').addEventListener('click', () => {
                if (state.activeApp) {
                    const app = state.activeApp;
                    closeRunner();
                    openStandaloneWindow(app);
                }
            });
            $('ws-runner-fallback-dismiss').addEventListener('click', () => {
                $('ws-runner-fallback-bar')?.classList.add('hidden');
            });
            $('ws-runner-fs').addEventListener('click', () => {
                const r = $('ws-app-runner');
                if (!r) return;
                if (document.fullscreenElement) {
                    document.exitFullscreen?.().catch(() => {});
                    r.classList.remove('ws-fullscreen');
                } else {
                    r.classList.add('ws-fullscreen');
                    r.requestFullscreen?.({ navigationUI: 'hide' })?.catch?.(() => {});
                }
            });
            $('ws-runner-frame').addEventListener('load', () => {
                const sp = $('ws-runner-splash');
                if (sp) {
                    sp.style.opacity = '0';
                    setTimeout(() => sp.classList.add('hidden'), 280);
                }
            });
        }

        // 2. Modal / Bottom-Sheet de Detalhes do Aplicativo (Estilo Play Store / App Store)
        if (!$('ws-detail-modal')) {
            const modal = document.createElement('div');
            modal.id = 'ws-detail-modal';
            modal.className = 'hidden fixed inset-0 z-[9990] bg-slate-950/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4';
            modal.innerHTML = `<div id="ws-detail-card" class="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-2xl space-y-4"></div>`;
            document.body.appendChild(modal);
            modal.addEventListener('click', (e) => {
                if (e.target === modal) closeDetailModal();
            });
        }
    }

    function openStandaloneWindow(app) {
        const isMobile = window.innerWidth < 768;
        if (isMobile) {
            window.open(app.url, '_blank', 'noopener,noreferrer');
        } else {
            const w = Math.min(1280, Math.round(window.screen.availWidth * 0.86));
            const h = Math.min(860, Math.round(window.screen.availHeight * 0.88));
            const left = Math.max(0, Math.round((window.screen.availWidth - w) / 2));
            const top = Math.max(0, Math.round((window.screen.availHeight - h) / 2));
            const popup = window.open(app.url, `societe_app_${app.id}`, `popup=yes,width=${w},height=${h},left=${left},top=${top},menubar=no,toolbar=no,status=no,resizable=yes,scrollbars=yes`);
            if (!popup) window.open(app.url, '_blank', 'noopener,noreferrer');
        }
        toast(`${app.name} aberto em janela dedicada.`, 'info');
    }

    let fallbackHintTimer = null;
    function launchApp(appOrId) {
        const app = typeof appOrId === 'string' ? getApp(appOrId) : appOrId;
        if (!app) return;
        ensureOverlays();
        closeDetailModal();

        state.recent = [app.id, ...state.recent.filter((x) => x !== app.id)].slice(0, 12);
        persist();

        const mode = app.effectiveMode || state.modeOverrides[app.id] || app.mode || 'embed';
        if (mode === 'standalone') {
            openStandaloneWindow(app);
            return;
        }

        state.activeApp = app;
        const runner = $('ws-app-runner');
        const frame = $('ws-runner-frame');
        const splash = $('ws-runner-splash');
        const host = (() => { try { return new URL(app.url).hostname; } catch { return 'Web App'; } })();

        $('ws-runner-title').textContent = app.name;
        $('ws-runner-host').textContent = `${host} · App Embutido`;
        const bg = app.color || '#10b981';
        $('ws-runner-icon').style.background = bg;
        $('ws-runner-icon').innerHTML = `<i class="${iconClass(app.icon)}"></i>`;
        $('ws-splash-icon').style.background = bg;
        $('ws-splash-icon').innerHTML = `<i class="${iconClass(app.icon)}"></i>`;
        $('ws-splash-name').textContent = app.name;

        splash.classList.remove('hidden');
        splash.style.opacity = '1';
        $('ws-runner-fallback-bar')?.classList.add('hidden');

        runner.classList.remove('hidden');
        document.body.classList.add('overflow-hidden');

        // Em smartphones, tenta tela cheia nativa automaticamente no clique do usuário
        const isSmall = window.innerWidth < 768;
        if (isSmall && !navigator.webdriver) {
            runner.classList.add('ws-fullscreen');
            runner.requestFullscreen?.({ navigationUI: 'hide' })?.catch?.(() => {});
        }

        frame.src = app.url;

        clearTimeout(fallbackHintTimer);
        fallbackHintTimer = setTimeout(() => {
            if (state.activeApp?.id === app.id) {
                splash.style.opacity = '0';
                setTimeout(() => splash.classList.add('hidden'), 280);
            }
        }, 2800);
    }

    function closeRunner() {
        clearTimeout(fallbackHintTimer);
        const runner = $('ws-app-runner');
        const frame = $('ws-runner-frame');
        if (runner) runner.classList.add('hidden');
        if (frame) frame.src = 'about:blank';
        state.activeApp = null;
        document.body.classList.remove('overflow-hidden');
        if (document.fullscreenElement === runner) {
            document.exitFullscreen?.().catch(() => {});
        }
    }

    function installApp(id, btnEl) {
        const app = getApp(id);
        if (!app) return;
        if (state.installed.has(id)) {
            launchApp(app);
            return;
        }
        if (btnEl) {
            btnEl.classList.add('ws-installing');
            btnEl.innerHTML = '<i class="fas fa-circle-notch fa-spin mr-1"></i>Instalando...';
        }
        setTimeout(() => {
            state.installed.add(id);
            state.favorites.add(id);
            persist();
            render();
            if (state.detailAppId === id) openDetailModal(id);
            toast(`${app.name} instalado na sua tela de apps!`, 'success');
        }, 380);
    }

    function uninstallApp(id) {
        const app = getApp(id);
        state.installed.delete(id);
        persist();
        render();
        if (state.detailAppId === id) openDetailModal(id);
        if (app) toast(`${app.name} desinstalado.`, 'info');
    }

    function openDetailModal(id) {
        const app = getApp(id);
        if (!app) return;
        ensureOverlays();
        state.detailAppId = id;
        const modal = $('ws-detail-modal');
        const card = $('ws-detail-card');
        const c = catInfo(app.category);
        const isInst = state.installed.has(app.id);
        const isFav = state.favorites.has(app.id);
        const mode = app.effectiveMode;
        const host = (() => { try { return new URL(app.url).hostname; } catch { return ''; } })();

        card.innerHTML = `
            <div class="flex items-start justify-between gap-3">
                <div class="flex items-center gap-3.5 min-w-0">
                    <span class="w-16 h-16 ws-squircle text-white flex items-center justify-center text-2xl shrink-0" style="background:${esc(app.color || '#10b981')}">
                        <i class="${iconClass(app.icon)}"></i>
                    </span>
                    <div class="min-w-0">
                        <h3 class="text-lg font-black truncate">${esc(app.name)}</h3>
                        <div class="text-xs font-semibold text-emerald-600 dark:text-emerald-400">${esc(c[1])}</div>
                        <div class="text-[11px] text-slate-400 truncate mt-0.5">${esc(host)}</div>
                    </div>
                </div>
                <button type="button" data-ws-detail="close" class="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0"><i class="fas fa-times text-xs"></i></button>
            </div>

            <div class="grid grid-cols-3 gap-2 text-center py-2.5 border-y border-slate-100 dark:border-slate-800">
                <div>
                    <div class="text-xs font-black">${mode === 'embed' ? 'Embutido' : 'Standalone'}</div>
                    <div class="text-[10px] text-slate-400">Execução</div>
                </div>
                <div>
                    <div class="text-xs font-black">Web / PWA</div>
                    <div class="text-[10px] text-slate-400">Sem download</div>
                </div>
                <div>
                    <div class="text-xs font-black text-emerald-500">Gratuito</div>
                    <div class="text-[10px] text-slate-400">Licença</div>
                </div>
            </div>

            <p class="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">${esc(app.desc || 'Web app instalado na Société.')}</p>

            <div class="flex items-center justify-between gap-2 p-2.5 rounded-2xl bg-slate-50 dark:bg-slate-800/70 text-xs">
                <span class="font-bold text-slate-600 dark:text-slate-300">Modo de abertura:</span>
                <div class="flex items-center gap-1">
                    <button type="button" data-ws-mode="embed" class="px-2.5 py-1 rounded-xl font-bold text-[11px] transition ${mode === 'embed' ? 'accent-bg text-white' : 'bg-white dark:bg-slate-900 text-slate-500'}">App Embutido</button>
                    <button type="button" data-ws-mode="standalone" class="px-2.5 py-1 rounded-xl font-bold text-[11px] transition ${mode === 'standalone' ? 'accent-bg text-white' : 'bg-white dark:bg-slate-900 text-slate-500'}">Janela Externa</button>
                </div>
            </div>

            <div class="flex items-center justify-between gap-2 p-2.5 rounded-2xl bg-slate-50 dark:bg-slate-800/70 text-xs">
                <span class="font-bold text-slate-600 dark:text-slate-300"><i class="fas fa-thumbtack text-emerald-500 mr-1"></i>Barra lateral:</span>
                <div class="flex items-center gap-1">
                    <button type="button" data-ws-pin-side="left" class="px-2.5 py-1 rounded-xl font-bold text-[11px] transition ${getSidebarPinSide(app.id) === 'left' ? 'accent-bg text-white' : 'bg-white dark:bg-slate-900 text-slate-500'}">Esquerda</button>
                    <button type="button" data-ws-pin-side="right" class="px-2.5 py-1 rounded-xl font-bold text-[11px] transition ${getSidebarPinSide(app.id) === 'right' ? 'accent-bg text-white' : 'bg-white dark:bg-slate-900 text-slate-500'}">Direita</button>
                </div>
            </div>

            <div class="flex items-center gap-2">
                ${isInst
                    ? `<button type="button" data-ws-detail="open" class="flex-1 py-2.5 rounded-2xl accent-bg text-white font-black text-sm hover:brightness-110 transition shadow"><i class="fas fa-play mr-1.5 text-xs"></i>Abrir App</button>
                       <button type="button" data-ws-detail="uninstall" class="px-3.5 py-2.5 rounded-2xl bg-rose-500/12 text-rose-600 dark:text-rose-400 font-bold text-xs hover:bg-rose-500/20 transition">Desinstalar</button>`
                    : `<button type="button" data-ws-detail="install" class="flex-1 py-2.5 rounded-2xl accent-bg text-white font-black text-sm hover:brightness-110 transition shadow"><i class="fas fa-download mr-1.5 text-xs"></i>Instalar na Société</button>`}
                <button type="button" data-ws-detail="fav" title="Favoritar" class="w-11 h-11 rounded-2xl ${isFav ? 'bg-amber-500 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-500'} flex items-center justify-center shrink-0 transition">
                    <i class="${isFav ? 'fas' : 'far'} fa-star"></i>
                </button>
            </div>
        `;

        card.onclick = (e) => {
            const act = e.target.closest('[data-ws-detail]')?.dataset.wsDetail;
            if (act === 'close') closeDetailModal();
            else if (act === 'open') launchApp(app);
            else if (act === 'install') installApp(app.id, e.target.closest('[data-ws-detail]'));
            else if (act === 'uninstall') uninstallApp(app.id);
            else if (act === 'fav') {
                state.favorites.has(app.id) ? state.favorites.delete(app.id) : state.favorites.add(app.id);
                persist();
                render();
                openDetailModal(app.id);
            }
            const pBtn = e.target.closest('[data-ws-pin-side]');
            if (pBtn) {
                pinAppToSidebar(app.id, pBtn.dataset.wsPinSide);
                return;
            }
            const mBtn = e.target.closest('[data-ws-mode]');
            if (mBtn) {
                state.modeOverrides[app.id] = mBtn.dataset.wsMode;
                persist();
                render();
                openDetailModal(app.id);
            }
        };

        modal.classList.remove('hidden');
    }

    function closeDetailModal() {
        state.detailAppId = null;
        $('ws-detail-modal')?.classList.add('hidden');
    }

    function ensureStoreSections() {
        const body = $('tool-body-webstore');
        if (!body) return;

        // Banner PWA (Instalar Société como App Nativo)
        if (!$('ws-pwa-banner')) {
            const banner = document.createElement('div');
            banner.id = 'ws-pwa-banner';
            banner.className = 'p-3.5 rounded-2xl bg-gradient-to-r from-emerald-500/15 via-teal-500/10 to-sky-500/15 border border-emerald-500/25 flex flex-wrap items-center justify-between gap-2.5';
            banner.innerHTML = `
                <div class="flex items-center gap-3 min-w-0">
                    <img src="/assets/societe-logo.png" alt="Société" class="w-10 h-10 ws-squircle bg-slate-900 p-1.5 shrink-0">
                    <div class="min-w-0">
                        <div class="text-xs sm:text-sm font-black">Instalar Société como App no Smartphone / PC</div>
                        <p id="ws-pwa-desc" class="text-[11px] text-slate-500 dark:text-slate-300">Use em tela cheia sem barra de navegador, com seus apps instalados sempre à mão.</p>
                    </div>
                </div>
                <button id="ws-pwa-install-btn" type="button" class="px-3.5 py-2 rounded-xl accent-bg text-white text-xs font-black hover:brightness-110 transition shadow-sm shrink-0">
                    <i class="fas fa-mobile-screen-button mr-1.5"></i>Instalar App
                </button>
            `;
            body.insertBefore(banner, body.firstChild);
            $('ws-pwa-install-btn').addEventListener('click', async () => {
                if (state.deferredInstallPrompt) {
                    state.deferredInstallPrompt.prompt();
                    try { await state.deferredInstallPrompt.userChoice; } catch {}
                    state.deferredInstallPrompt = null;
                } else {
                    toast('No celular: toque no menu do navegador (⋮ ou Compartilhar) → "Adicionar à tela inicial".', 'info');
                }
            });
        }

        // Prateleira "Meus Apps Instalados" (Launcher estilo smartphone)
        if (!$('ws-installed-launcher')) {
            const launcher = document.createElement('div');
            launcher.id = 'ws-installed-launcher';
            launcher.className = 'p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/70 space-y-2.5';
            launcher.innerHTML = `
                <div class="flex items-center justify-between gap-2">
                    <div class="text-xs font-extrabold flex items-center gap-1.5">
                        <i class="fas fa-grid-2 text-emerald-500"></i>
                        <i class="fas fa-mobile-screen text-emerald-500"></i>
                        <span>Meus Apps Instalados (Toque para abrir no App Shell)</span>
                    </div>
                    <span id="ws-installed-count" class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">0</span>
                </div>
                <div id="ws-installed-grid" class="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-8 gap-2.5"></div>
            `;
            const folders = $('ws-fav-folders-wrap');
            if (folders) folders.parentNode.insertBefore(launcher, folders);
            else body.appendChild(launcher);
        }

        // Atualiza os filtros de visualização para incluir "Instalados"
        const viewBar = document.querySelector('.ws-view-btn')?.parentElement;
        if (viewBar && !viewBar.querySelector('[data-ws-view="installed"]')) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.dataset.wsView = 'installed';
            btn.className = 'ws-view-btn px-2.5 py-1 rounded-lg text-[11px] font-semibold text-slate-600 dark:text-slate-300 transition';
            btn.textContent = 'Instalados';
            viewBar.insertBefore(btn, viewBar.children[1] || null);
            btn.addEventListener('click', () => { state.view = 'installed'; render(); });
        }
    }

    function render() {
        ensureStoreSections();
        const apps = allApps();
        const q = state.query.trim().toLocaleLowerCase('pt-BR');
        const visible = apps.filter((a) => {
            const viewOk =
                state.view === 'all' ||
                (state.view === 'installed' && state.installed.has(a.id)) ||
                (state.view === 'favorites' && state.favorites.has(a.id)) ||
                (state.view === 'custom' && a.custom);
            const catOk = state.category === 'all' || a.category === state.category;
            const text = `${a.name} ${a.desc} ${catInfo(a.category)[1]} ${a.effectiveMode}`.toLocaleLowerCase('pt-BR');
            return viewOk && catOk && (!q || text.includes(q));
        });

        const installedList = apps.filter((a) => state.installed.has(a.id));
        if ($('ws-total-pill')) $('ws-total-pill').textContent = `${apps.length} app${apps.length === 1 ? '' : 's'}`;
        if ($('ws-fav-pill')) $('ws-fav-pill').textContent = `${installedList.length} instalado${installedList.length === 1 ? '' : 's'}`;
        const grouped = CATEGORIES.map((c) => [c, apps.filter((a) => a.category === c[0] && (state.favorites.has(a.id) || state.installed.has(a.id)))]).filter((x) => x[1].length);
        if ($('ws-folder-pill')) $('ws-folder-pill').textContent = `${grouped.length} pasta${grouped.length === 1 ? '' : 's'}`;
        if ($('ws-restore-btn')) $('ws-restore-btn').classList.toggle('hidden', state.removed.size === 0);
        if ($('ws-restore-label')) $('ws-restore-label').textContent = `Restaurar (${state.removed.size})`;

        // Prateleira Launcher de Apps Instalados (estilo Tela Inicial de Smartphone)
        const instWrap = $('ws-installed-launcher');
        const instGrid = $('ws-installed-grid');
        if ($('ws-installed-count')) $('ws-installed-count').textContent = String(installedList.length);
        if (instWrap && instGrid) {
            instWrap.classList.toggle('hidden', installedList.length === 0);
            instGrid.innerHTML = installedList.map((a) => `
                <button type="button" data-ws-launch="${esc(a.id)}" class="group flex flex-col items-center gap-1.5 p-1.5 rounded-2xl hover:bg-slate-200/60 dark:hover:bg-slate-700/50 transition text-center">
                    <span class="relative w-12 h-12 sm:w-14 sm:h-14 ws-squircle text-white flex items-center justify-center text-lg sm:text-xl group-hover:scale-105 transition" style="background:${esc(a.color || '#10b981')}">
                        <i class="${iconClass(a.icon)}"></i>
                        ${a.effectiveMode === 'embed' ? '<span title="Roda embutido na Société" class="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-emerald-400 text-slate-950 text-[8px] font-black flex items-center justify-center border-2 border-white dark:border-slate-900"><i class="fas fa-bolt"></i></span>' : ''}
                    </span>
                    <span class="text-[11px] font-bold leading-tight line-clamp-1 w-full">${esc(a.name)}</span>
                </button>
            `).join('');
        }

        if ($('ws-cat-pills')) {
            $('ws-cat-pills').innerHTML = [['all', 'Todas', 'fa-border-all'], ...CATEGORIES].map((c) => `
                <button type="button" data-ws-cat="${c[0]}" class="px-2.5 py-1 rounded-lg text-[11px] font-semibold transition ${state.category === c[0] ? 'accent-bg text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}">
                    <i class="fas ${c[2]} mr-1"></i>${esc(c[1])}
                </button>
            `).join('');
        }

        if ($('ws-catalog-grid')) {
            $('ws-catalog-grid').innerHTML = visible.length ? visible.map((a) => {
                const c = catInfo(a.category);
                const isInst = state.installed.has(a.id);
                const fav = state.favorites.has(a.id);
                const isEmbed = a.effectiveMode === 'embed';
                return `
                    <article data-ws-card="${esc(a.id)}" class="p-3.5 rounded-2xl border border-slate-200/90 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:border-emerald-500/50 transition flex flex-col gap-3 cursor-pointer">
                        <div class="flex items-start gap-3">
                            <span class="w-12 h-12 ws-squircle text-white flex items-center justify-center text-lg shrink-0" style="background:${esc(a.color || '#10b981')}">
                                <i class="${iconClass(a.icon)}"></i>
                            </span>
                            <div class="min-w-0 flex-1">
                                <h4 class="text-sm font-extrabold truncate">${esc(a.name)}</h4>
                                <div class="flex items-center gap-1.5 flex-wrap mt-0.5">
                                    <span class="px-1.5 py-0.5 rounded-md text-[9px] font-extrabold ${isEmbed ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' : 'bg-sky-500/15 text-sky-600 dark:text-sky-400'}">
                                        ${isEmbed ? 'App Embutido' : 'Janela App'}
                                    </span>
                                    <span class="text-[10px] text-slate-400 truncate">${esc(c[1])}</span>
                                </div>
                                <p class="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 mt-1">${esc(a.desc || 'Web app')}</p>
                            </div>
                        </div>
                        <div class="flex gap-1.5 mt-auto">
                            <button type="button" data-ws-primary="${esc(a.id)}" class="flex-1 px-3 py-2 rounded-xl ${isInst ? 'accent-bg text-white' : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500 hover:text-white'} text-xs font-extrabold text-center transition">
                                ${isInst ? '<i class="fas fa-play mr-1 text-[10px]"></i>Abrir' : '<i class="fas fa-download mr-1 text-[10px]"></i>Instalar'}
                            </button>
                            <button type="button" data-ws-pin="${esc(a.id)}" title="${getSidebarPinSide(a.id) ? 'Fixado na barra (' + (getSidebarPinSide(a.id) === 'left' ? 'Esquerda' : 'Direita') + ') · Clique para desafixar' : 'Fixar na barra lateral'}" class="w-9 rounded-xl ${getSidebarPinSide(a.id) ? 'bg-sky-500 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-sky-500'} flex items-center justify-center transition">
                                <i class="fas fa-thumbtack text-xs"></i>
                            </button>
                            <button type="button" data-ws-fav="${esc(a.id)}" title="Favoritar" class="w-9 rounded-xl ${fav ? 'bg-amber-500 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-500'} flex items-center justify-center">
                                <i class="${fav ? 'fas' : 'far'} fa-star"></i>
                            </button>
                            <button type="button" data-ws-remove="${esc(a.id)}" title="Remover da loja" class="w-9 rounded-xl bg-rose-500/10 text-rose-600 flex items-center justify-center">
                                <i class="fas fa-trash text-xs"></i>
                            </button>
                        </div>
                    </article>
                `;
            }).join('') : '<div class="col-span-full p-6 rounded-2xl bg-slate-50 dark:bg-slate-800 text-center text-sm text-slate-400">Nenhum aplicativo encontrado.</div>';
        }

        if ($('ws-fav-folders-wrap')) $('ws-fav-folders-wrap').classList.toggle('hidden', grouped.length === 0);
        if ($('ws-fav-folders-grid')) {
            $('ws-fav-folders-grid').innerHTML = grouped.map(([c, list]) => `
                <button type="button" data-ws-folder="${c[0]}" class="p-3 rounded-xl bg-white dark:bg-slate-900 border border-amber-500/20 hover:border-amber-500/50 text-left transition">
                    <div class="font-bold text-xs"><i class="fas fa-folder text-amber-500 mr-1.5"></i>${esc(c[1])}</div>
                    <div class="text-[10px] text-slate-400 mt-1">${list.length} app${list.length === 1 ? '' : 's'}</div>
                </button>
            `).join('');
        }

        document.querySelectorAll('.ws-view-btn').forEach((b) => {
            const active = b.dataset.wsView === state.view;
            b.classList.toggle('accent-bg', active);
            b.classList.toggle('text-white', active);
            b.classList.toggle('font-bold', active);
        });
    }

    function init() {
        if (!$('tool-card-webstore')) return;
        ensureOverlays();
        ensureStoreSections();

        if ($('ws-add-cat')) {
            $('ws-add-cat').innerHTML = CATEGORIES.map((c) => `<option value="${c[0]}">${esc(c[1])}</option>`).join('');
        }

        const header = $('tool-card-webstore').querySelector(':scope > div:first-child');
        if (header) {
            header.style.cursor = 'pointer';
            header.addEventListener('click', (e) => {
                if (!e.target.closest('button,a,input')) $('tool-body-webstore').classList.toggle('hidden');
            });
        }

        $('ws-toggle-add-btn')?.addEventListener('click', () => {
            $('ws-add-form')?.classList.toggle('hidden');
            $('ws-import-panel')?.classList.add('hidden');
        });
        $('ws-close-add-btn')?.addEventListener('click', () => $('ws-add-form')?.classList.add('hidden'));
        $('ws-toggle-import-btn')?.addEventListener('click', () => {
            $('ws-import-panel')?.classList.toggle('hidden');
            $('ws-add-form')?.classList.add('hidden');
        });
        $('ws-close-import-btn')?.addEventListener('click', () => $('ws-import-panel')?.classList.add('hidden'));
        $('ws-search-input')?.addEventListener('input', (e) => { state.query = e.target.value; render(); });

        $('ws-add-form')?.addEventListener('submit', (e) => {
            e.preventDefault();
            const name = $('ws-add-name').value.trim();
            const url = validUrl($('ws-add-url').value.trim());
            if (!name || !url) {
                toast('Informe um nome e uma URL HTTP/HTTPS válida.', 'error');
                return;
            }
            const app = {
                id: `custom-${Date.now()}`,
                name,
                url,
                category: $('ws-add-cat').value,
                desc: $('ws-add-desc').value.trim() || 'Web app personalizado',
                icon: 'fa-globe',
                color: '#10b981',
                mode: 'embed',
                custom: true
            };
            state.custom.push(app);
            state.installed.add(app.id);
            if ($('ws-add-fav')?.checked) state.favorites.add(app.id);
            persist();
            e.target.reset();
            if ($('ws-add-fav')) $('ws-add-fav').checked = true;
            $('ws-add-form').classList.add('hidden');
            render();
            toast(`${name} instalado na sua loja!`, 'success');
        });

        $('ws-restore-btn')?.addEventListener('click', () => {
            state.removed.clear();
            persist();
            render();
            toast('Aplicativos restaurados.');
        });

        document.querySelectorAll('.ws-view-btn').forEach((b) => {
            b.addEventListener('click', () => { state.view = b.dataset.wsView; render(); });
        });
        $('ws-cat-pills')?.addEventListener('click', (e) => {
            const b = e.target.closest('[data-ws-cat]');
            if (b) { state.category = b.dataset.wsCat; render(); }
        });
        $('ws-fav-folders-grid')?.addEventListener('click', (e) => {
            const b = e.target.closest('[data-ws-folder]');
            if (b) { state.category = b.dataset.wsFolder; state.view = 'all'; render(); }
        });

        $('ws-installed-grid')?.addEventListener('click', (e) => {
            const b = e.target.closest('[data-ws-launch]');
            if (b) launchApp(b.dataset.wsLaunch);
        });

        $('ws-catalog-grid')?.addEventListener('click', (e) => {
            const prim = e.target.closest('[data-ws-primary]');
            if (prim) {
                e.stopPropagation();
                installApp(prim.dataset.wsPrimary, prim);
                return;
            }
            const pin = e.target.closest('[data-ws-pin]');
            if (pin) {
                e.stopPropagation();
                const id = pin.dataset.wsPin;
                const cur = getSidebarPinSide(id);
                pinAppToSidebar(id, cur || 'right');
                return;
            }
            const fav = e.target.closest('[data-ws-fav]');
            if (fav) {
                e.stopPropagation();
                const id = fav.dataset.wsFav;
                state.favorites.has(id) ? state.favorites.delete(id) : state.favorites.add(id);
                persist();
                render();
                return;
            }
            const rem = e.target.closest('[data-ws-remove]');
            if (rem) {
                e.stopPropagation();
                const id = rem.dataset.wsRemove;
                state.favorites.delete(id);
                state.installed.delete(id);
                const idx = state.custom.findIndex((a) => a.id === id);
                if (idx >= 0) state.custom.splice(idx, 1);
                else state.removed.add(id);
                persist();
                render();
                return;
            }
            const card = e.target.closest('[data-ws-card]');
            if (card) openDetailModal(card.dataset.wsCard);
        });

        $('ws-import-panel')?.addEventListener('click', (e) => {
            const b = e.target.closest('[data-ws-import]');
            if (!b) return;
            const packKey = b.dataset.wsImport;
            const pack = IMPORT_PACKS[packKey] || [];
            let added = 0;
            const existing = new Set(allApps().map((a) => a.id));
            pack.forEach((p) => {
                if (existing.has(p[0])) return;
                state.custom.push({
                    id: p[0], name: p[1], url: p[2], category: p[3], desc: p[4],
                    icon: p[5], color: p[6], mode: p[7], custom: true
                });
                added++;
            });
            persist();
            render();
            toast(added ? `${added} novos apps importados para sua loja!` : 'Todos os apps desse pacote já estão na loja.', 'success');
        });

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                if (state.activeApp) closeRunner();
                else if (state.detailAppId) closeDetailModal();
            }
        });

        window.addEventListener('beforeinstallprompt', (e) => {
            e.preventDefault();
            state.deferredInstallPrompt = e;
            const desc = $('ws-pwa-desc');
            if (desc) desc.textContent = 'Instalação nativa pronta! Clique em "Instalar App" para colocar na tela inicial.';
        });

        render();
    }

    window.SocieteWebStore = {
        render,
        launchApp,
        closeRunner,
        installApp,
        uninstallApp,
        openDetailModal,
        reloadFromStorage,
        getSidebarMeta,
        pinAppToSidebar,
        getSidebarPinSide,
        getInstalledApps: () => allApps().filter((a) => state.installed.has(a.id))
    };

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
    else init();
})();
