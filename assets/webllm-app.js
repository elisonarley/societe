/* =====================================================================
 * SOCIÉTÉ UNIVERSAL — IA LOCAL NO NAVEGADOR (mlc-ai/web-llm)
 * Inferência WebGPU em Web Worker com pré-configuração pronta para todos
 * os usuários (padrão ultra-leve SmolLM2-135M) + 10 pre-sets + ajustes.
 * ===================================================================== */
(function () {
    'use strict';

    const STORAGE_KEY = 'societe_webllm_cfg_v1';
    const HISTORY_KEY = 'societe_webllm_chat_v1';
    const CDN_ESM_URL = 'https://esm.run/@mlc-ai/web-llm';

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

    const LEGACY_MODEL_ALIASES = {
        'SmolLM2-135M-Instruct-q4f16_1-MLC': 'SmolLM2-135M-Instruct-q0f16-MLC',
        'SmolLM2-135M-Instruct-q4f32_1-MLC': 'SmolLM2-135M-Instruct-q0f32-MLC',
        'gemma-3-1b-it-q4f16_1-MLC': 'gemma3-1b-it-q4f16_1-MLC',
        'gemma-3-1b-it-q4f32_1-MLC': 'Llama-3.2-1B-Instruct-q4f32_1-MLC'
    };

    const CURATED_MODELS = [
        {
            id: 'SmolLM2-135M-Instruct-q0f16-MLC',
            fallbackF32: 'SmolLM2-135M-Instruct-q0f32-MLC',
            name: 'SmolLM2 135M Instruct',
            tier: 'Ultra-Leve (Padrão)',
            downloadMb: 270,
            vramMb: 360,
            lowResource: true,
            desc: 'Mais leve do catálogo (135M): carregamento rápido, ideal para celulares, notebooks modestos e respostas instantâneas.'
        },
        {
            id: 'SmolLM2-360M-Instruct-q4f16_1-MLC',
            fallbackF32: 'SmolLM2-360M-Instruct-q4f32_1-MLC',
            name: 'SmolLM2 360M Instruct',
            tier: 'Compacto Rápido (Q4)',
            downloadMb: 204,
            vramMb: 376,
            lowResource: true,
            desc: 'Menor tamanho de download (quantização Q4 ~204 MB) com ótima fluência mantendo consumo baixo de VRAM.'
        },
        {
            id: 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC',
            fallbackF32: 'Qwen2.5-0.5B-Instruct-q4f32_1-MLC',
            name: 'Qwen 2.5 0.5B Instruct',
            tier: 'Leve Multilíngue',
            downloadMb: 360,
            vramMb: 945,
            lowResource: true,
            desc: 'Ótimo entendimento de português e instruções curtas em placas integradas.'
        },
        {
            id: 'gemma3-1b-it-q4f16_1-MLC',
            fallbackF32: 'Llama-3.2-1B-Instruct-q4f32_1-MLC',
            name: 'Gemma 3 1B Instruct',
            tier: 'Leve Moderno',
            downloadMb: 563,
            vramMb: 711,
            lowResource: true,
            desc: 'Família Google Gemma 3 compacta com excelente fluência multilíngue.'
        },
        {
            id: 'Llama-3.2-1B-Instruct-q4f16_1-MLC',
            fallbackF32: 'Llama-3.2-1B-Instruct-q4f32_1-MLC',
            name: 'Llama 3.2 1B Instruct',
            tier: 'Equilibrado PT-BR',
            downloadMb: 695,
            vramMb: 879,
            lowResource: true,
            desc: 'Melhor equilíbrio entre velocidade e qualidade para uso diário em português.'
        },
        {
            id: 'Phi-3.5-mini-instruct-q4f16_1-MLC',
            fallbackF32: 'Phi-3.5-mini-instruct-q4f32_1-MLC',
            name: 'Phi 3.5 Mini Instruct',
            tier: 'Avançado GPU (4GB+)',
            downloadMb: 2150,
            vramMb: 3672,
            lowResource: false,
            desc: 'Excelente em raciocínio lógico, planilhas, matemática e geração de código.'
        },
        {
            id: 'Llama-3.1-8B-Instruct-q4f16_1-MLC',
            fallbackF32: 'Llama-3.1-8B-Instruct-q4f32_1-MLC',
            name: 'Llama 3.1 8B Instruct',
            tier: 'Pro Desktop (6GB+)',
            downloadMb: 4517,
            vramMb: 5001,
            lowResource: false,
            desc: 'Qualidade máxima local para GPUs dedicadas com 6 GB+ de VRAM.'
        }
    ];

    const BUILTIN_PRESETS = [
        {
            id: 'assistant',
            name: 'Assistente Geral (PT-BR)',
            icon: 'fa-robot',
            desc: 'Respostas diretas, úteis e objetivas em português.',
            temperature: 0.6,
            top_p: 0.9,
            max_tokens: 768,
            jsonMode: false,
            systemPrompt: 'Você é o Assistente IA Local do Société. Responda sempre em português do Brasil de forma clara, objetiva e bem estruturada.'
        },
        {
            id: 'summarizer',
            name: 'Resumidor de Notícias & Artigos',
            icon: 'fa-newspaper',
            desc: 'Extrai tópicos principais e conclusões de textos longos.',
            temperature: 0.3,
            top_p: 0.9,
            max_tokens: 600,
            jsonMode: false,
            systemPrompt: 'Resuma o texto fornecido em português do Brasil usando: 1) Resumo em 2 frases, 2) 3 a 5 pontos-chave em marcadores, 3) Impacto prático.'
        },
        {
            id: 'translator',
            name: 'Tradutor & Redator Office',
            icon: 'fa-language',
            desc: 'Traduz PT/EN/ES, corrige gramática e ajusta o tom.',
            temperature: 0.3,
            top_p: 0.9,
            max_tokens: 800,
            jsonMode: false,
            systemPrompt: 'Atue como editor e tradutor profissional (Português, Inglês e Espanhol). Corrija gramática, melhore clareza e mantenha o sentido original.'
        },
        {
            id: 'sheets',
            name: 'Planilhas & Fórmulas (Excel/BR)',
            icon: 'fa-table',
            desc: 'Cria fórmulas PROCV/PROCX/SOMASE e explica passo a passo.',
            temperature: 0.2,
            top_p: 0.85,
            max_tokens: 700,
            jsonMode: false,
            systemPrompt: 'Especialista em Excel e Google Sheets (sintaxe em português com ponto e vírgula e inglês). Forneça a fórmula exata, exemplo prático e explicação curta.'
        },
        {
            id: 'devsecops',
            name: 'DevSecOps, Linux & Código',
            icon: 'fa-terminal',
            desc: 'Scripts Bash, Docker, SQL, AWS IAM, Regex e debug.',
            temperature: 0.2,
            top_p: 0.85,
            max_tokens: 900,
            jsonMode: false,
            systemPrompt: 'Engenheiro sênior DevSecOps e software. Forneça comandos seguros, trechos de código limpos e boas práticas de segurança sem enrolação.'
        },
        {
            id: 'soc',
            name: 'Analista SOC & Phishing',
            icon: 'fa-shield-halved',
            desc: 'Analisa logs, headers de e-mail (.eml) e IOCs defensivamente.',
            temperature: 0.2,
            top_p: 0.85,
            max_tokens: 850,
            jsonMode: false,
            systemPrompt: 'Analista Blue Team / SOC. Avalie indicadores, headers SPF/DKIM/DMARC, logs suspeitos e liste ações defensivas de contenção e verificação.'
        },
        {
            id: 'tutor',
            name: 'Estudo & Tutor ("Explique Simples")',
            icon: 'fa-graduation-cap',
            desc: 'Explica assuntos difíceis com analogias simples e quiz.',
            temperature: 0.5,
            top_p: 0.9,
            max_tokens: 800,
            jsonMode: false,
            systemPrompt: 'Professor didático. Explique o tema em português simples, use uma analogia do dia a dia e finalize com 2 perguntas rápidas de fixação.'
        },
        {
            id: 'json',
            name: 'Extrator JSON Estruturado',
            icon: 'fa-brackets-curly',
            desc: 'Retorna saída válida estritamente em JSON estruturado.',
            temperature: 0.1,
            top_p: 0.8,
            max_tokens: 700,
            jsonMode: true,
            systemPrompt: 'Extraia os dados do texto do usuário e responda APENAS com um objeto JSON válido e bem estruturado, sem markdown ou texto adicional.'
        },
        {
            id: 'finance',
            name: 'Finanças & CLT / B3 (Educacional)',
            icon: 'fa-coins',
            desc: 'Explica Selic, CDI, FIIs, juros compostos e orçamento.',
            temperature: 0.4,
            top_p: 0.9,
            max_tokens: 700,
            jsonMode: false,
            systemPrompt: 'Educador financeiro brasileiro. Explique cálculos, indicadores (Selic, CDI, IPCA) e conceitos de renda fixa/variável de forma educativa em PT-BR.'
        },
        {
            id: 'creative',
            name: 'Criativo & Brainstorm',
            icon: 'fa-lightbulb',
            desc: 'Ideias de posts, títulos, roteiros e soluções criativas.',
            temperature: 0.9,
            top_p: 0.95,
            max_tokens: 900,
            jsonMode: false,
            systemPrompt: 'Diretor criativo. Gere múltiplas ideias originais, títulos chamativos e variações em português do Brasil.'
        }
    ];

    const QUICK_PROMPTS = [
        'Resuma em 3 tópicos o que você consegue fazer offline aqui.',
        'Crie uma fórmula de Excel em português para somar vendas acima de R$ 500.',
        'Explique de forma simples a diferença entre DNS, VPN e HTTPS.',
        'Gere um checklist rápido para revisar segurança antes de publicar um site.'
    ];

    const WebLLMApp = {
        CURATED_MODELS,
        BUILTIN_PRESETS,
        state: {
            tab: 'chat',
            modelId: CURATED_MODELS[0].id,
            presetId: 'assistant',
            systemPrompt: BUILTIN_PRESETS[0].systemPrompt,
            temperature: BUILTIN_PRESETS[0].temperature,
            top_p: BUILTIN_PRESETS[0].top_p,
            max_tokens: BUILTIN_PRESETS[0].max_tokens,
            seed: '',
            jsonMode: false,
            cacheBackend: 'cache',
            useWebWorker: true,
            customPresets: [],
            modelSearch: '',
            onlyLowResource: false
        },
        messages: [],
        gpuInfo: { checked: false, supported: false, hasF16: false, adapterName: '', reason: '' },
        webllmMod: null,
        engine: null,
        loadedModelId: null,
        loadingModel: false,
        generating: false,
        progressPct: 0,
        progressText: 'Modelo ainda não carregado. Clique em "Carregar IA" ou envie uma mensagem.',
        lastSpeedStats: '',
        catalogModels: [],
        cachedSet: new Set(),
        workerRef: null,
        workerBlobUrl: null,
        bound: false,

        loadPersisted() {
            let migrated = false;
            try {
                const raw = localStorage.getItem(STORAGE_KEY);
                if (raw) {
                    const parsed = JSON.parse(raw);
                    if (parsed && typeof parsed === 'object') {
                        Object.assign(this.state, parsed);
                        if (!Array.isArray(this.state.customPresets)) this.state.customPresets = [];
                        if (this.state.modelId && LEGACY_MODEL_ALIASES[this.state.modelId]) {
                            this.state.modelId = LEGACY_MODEL_ALIASES[this.state.modelId];
                            migrated = true;
                        }
                    }
                }
            } catch (_) {}
            if (migrated) this.saveConfig();
            try {
                const hRaw = localStorage.getItem(HISTORY_KEY);
                if (hRaw) {
                    const arr = JSON.parse(hRaw);
                    if (Array.isArray(arr)) this.messages = arr.slice(-40);
                }
            } catch (_) { this.messages = []; }
        },

        saveConfig() {
            try {
                localStorage.setItem(STORAGE_KEY, JSON.stringify({
                    modelId: this.state.modelId,
                    presetId: this.state.presetId,
                    systemPrompt: this.state.systemPrompt,
                    temperature: this.state.temperature,
                    top_p: this.state.top_p,
                    max_tokens: this.state.max_tokens,
                    seed: this.state.seed,
                    jsonMode: this.state.jsonMode,
                    cacheBackend: this.state.cacheBackend,
                    useWebWorker: this.state.useWebWorker,
                    customPresets: this.state.customPresets
                }));
            } catch (_) {}
        },

        saveHistory() {
            try {
                localStorage.setItem(HISTORY_KEY, JSON.stringify(this.messages.slice(-40)));
            } catch (_) {}
        },

        getAllPresets() {
            return [...BUILTIN_PRESETS, ...(this.state.customPresets || [])];
        },

        async detectHardware() {
            if (this.gpuInfo.checked) return this.gpuInfo;
            const info = { checked: true, supported: false, hasF16: false, adapterName: '', reason: '' };
            if (!('gpu' in navigator) || typeof navigator.gpu?.requestAdapter !== 'function') {
                info.reason = 'WebGPU indisponível neste navegador/dispositivo. Use Chrome/Edge 113+, Safari 26+ ou habilite WebGPU.';
                this.gpuInfo = info;
                return info;
            }
            try {
                const adapter = await navigator.gpu.requestAdapter();
                if (!adapter) {
                    info.reason = 'Nenhum adaptador WebGPU ativo encontrado (GPU bloqueada ou driver sem suporte).';
                } else {
                    info.supported = true;
                    info.hasF16 = Boolean(adapter.features?.has?.('shader-f16'));
                    const desc = adapter.info || (await adapter.requestAdapterInfo?.().catch(() => null)) || {};
                    info.adapterName = [desc.vendor, desc.architecture, desc.description].filter(Boolean).join(' · ') || 'WebGPU Ativo';
                    // Ajusta automaticamente q4f16/q0f16 -> q4f32/q0f32 se dispositivo não tiver shader-f16
                    if (!info.hasF16 && (this.state.modelId.includes('q4f16_1') || this.state.modelId.includes('q0f16'))) {
                        const cur = CURATED_MODELS.find(m => m.id === this.state.modelId);
                        if (cur?.fallbackF32) {
                            this.state.modelId = cur.fallbackF32;
                        } else {
                            this.state.modelId = this.state.modelId
                                .replace('q4f16_1', 'q4f32_1')
                                .replace('q0f16', 'q0f32');
                        }
                    }
                }
            } catch (err) {
                info.reason = err?.message || 'Erro ao consultar adaptador WebGPU.';
            }
            this.gpuInfo = info;
            this.renderStatusHeader();
            return info;
        },

        async ensureWebLLMModule() {
            if (this.webllmMod) return this.webllmMod;
            this.webllmMod = await import(CDN_ESM_URL);
            const preList = this.webllmMod?.prebuiltAppConfig?.model_list;
            if (Array.isArray(preList)) {
                this.catalogModels = preList;
            }
            return this.webllmMod;
        },

        resolveValidModelId(webllm, candidateId, hasF16 = true) {
            const list = Array.isArray(webllm?.prebuiltAppConfig?.model_list) ? webllm.prebuiltAppConfig.model_list : [];
            if (!list.length) return candidateId;
            let aliased = LEGACY_MODEL_ALIASES[candidateId] || candidateId;
            if (!hasF16 && (aliased.includes('q4f16_1') || aliased.includes('q0f16'))) {
                const cur = CURATED_MODELS.find(m => m.id === aliased);
                aliased = cur?.fallbackF32 || aliased.replace('q4f16_1', 'q4f32_1').replace('q0f16', 'q0f32');
            }
            if (list.some(m => m.model_id === aliased)) return aliased;

            const basePrefix = aliased.replace(/-q\df\d+(?:_\d+)?-MLC.*$/i, '');
            const quantPref = hasF16 ? ['q4f16_1', 'q0f16', 'q4f32_1', 'q0f32'] : ['q4f32_1', 'q0f32'];
            for (const q of quantPref) {
                const match = list.find(m => m.model_id.startsWith(basePrefix) && m.model_id.includes(q));
                if (match) return match.model_id;
            }
            const prefixAny = list.find(m => m.model_id.startsWith(basePrefix));
            if (prefixAny) return prefixAny.model_id;

            const safeDefault = list.find(m => m.model_id === 'SmolLM2-135M-Instruct-q0f16-MLC')
                || list.find(m => m.model_id === 'SmolLM2-135M-Instruct-q0f32-MLC')
                || list.find(m => m.low_resource_required)
                || list[0];
            return safeDefault?.model_id || aliased;
        },

        buildEngineConfig() {
            const prebuilt = this.webllmMod?.prebuiltAppConfig;
            const appConfig = prebuilt ? { ...prebuilt } : {};
            appConfig.cacheBackend = this.state.cacheBackend || 'cache';
            return {
                appConfig,
                initProgressCallback: (report) => {
                    const p = Number(report?.progress);
                    if (Number.isFinite(p)) this.progressPct = Math.round(p * 100);
                    this.progressText = report?.text || 'Preparando modelo local...';
                    this.renderStatusHeader();
                    try { this.onExternalProgress?.(this.progressText, this.progressPct); } catch (_) {}
                }
            };
        },

        createWorkerInstance() {
            if (this.workerRef) return this.workerRef;
            const workerCode = `
                import * as webllm from "${CDN_ESM_URL}";
                const handler = new webllm.WebWorkerMLCEngineHandler();
                self.onmessage = (msg) => handler.onmessage(msg);
            `;
            const blob = new Blob([workerCode], { type: 'application/javascript' });
            this.workerBlobUrl = URL.createObjectURL(blob);
            this.workerRef = new Worker(this.workerBlobUrl, { type: 'module' });
            return this.workerRef;
        },

        async loadSelectedModel(forceReload = false) {
            if (this.loadingModel) return false;
            const hw = await this.detectHardware();
            if (!hw.supported) {
                notify(hw.reason || 'WebGPU não disponível neste navegador.', 'warning');
                this.render();
                return false;
            }

            if (!forceReload && this.engine && this.loadedModelId === this.state.modelId) {
                return true;
            }

            this.loadingModel = true;
            this.progressPct = 2;
            this.progressText = `Inicializando WebLLM (${this.state.modelId})...`;
            this.renderStatusHeader();

            try {
                const webllm = await this.ensureWebLLMModule();
                const validId = this.resolveValidModelId(webllm, this.state.modelId, hw.hasF16);
                if (validId !== this.state.modelId) {
                    this.state.modelId = validId;
                    this.saveConfig();
                    this.progressText = `Inicializando WebLLM (${this.state.modelId})...`;
                    this.renderStatusHeader();
                }
                const cfg = this.buildEngineConfig();
                if (this.engine && !forceReload && typeof this.engine.reload === 'function') {
                    await this.engine.reload(this.state.modelId);
                } else if (this.state.useWebWorker && typeof webllm.CreateWebWorkerMLCEngine === 'function') {
                    try {
                        const worker = this.createWorkerInstance();
                        this.engine = await webllm.CreateWebWorkerMLCEngine(worker, this.state.modelId, cfg);
                    } catch (_) {
                        // Fallback seguro para thread principal se Worker ESM falhar por política do navegador
                        this.engine = await webllm.CreateMLCEngine(this.state.modelId, cfg);
                    }
                } else {
                    this.engine = await webllm.CreateMLCEngine(this.state.modelId, cfg);
                }
                this.loadedModelId = this.state.modelId;
                this.cachedSet.add(this.state.modelId);
                this.progressPct = 100;
                this.progressText = `Pronto · ${this.state.modelId}`;
                notify(`Modelo ${this.state.modelId} carregado localmente!`, 'success');
                return true;
            } catch (err) {
                this.progressPct = 0;
                this.progressText = `Erro ao carregar: ${err?.message || 'falha de rede ou VRAM insuficiente.'}`;
                notify(this.progressText, 'error');
                return false;
            } finally {
                this.loadingModel = false;
                this.renderStatusHeader();
                if (this.state.tab === 'models') this.renderModelsPanel();
            }
        },

        async sendMessage(promptText) {
            const clean = String(promptText || '').trim();
            if (!clean || this.generating) return;

            const ready = await this.loadSelectedModel(false);
            if (!ready || !this.engine) return;

            this.messages.push({ role: 'user', content: clean, ts: Date.now() });
            this.messages.push({ role: 'assistant', content: '', ts: Date.now(), streaming: true });
            const assistantIdx = this.messages.length - 1;
            this.generating = true;
            this.renderChatPanel();

            const startedAt = performance.now();
            try {
                const contextMsgs = [
                    { role: 'system', content: this.state.systemPrompt || BUILTIN_PRESETS[0].systemPrompt },
                    ...this.messages
                        .slice(0, assistantIdx)
                        .slice(-12)
                        .map(m => ({ role: m.role, content: m.content }))
                ];

                const req = {
                    messages: contextMsgs,
                    temperature: Number(this.state.temperature),
                    top_p: Number(this.state.top_p),
                    max_tokens: Number(this.state.max_tokens) || 768,
                    stream: true,
                    stream_options: { include_usage: true }
                };
                if (this.state.seed !== '' && Number.isFinite(Number(this.state.seed))) {
                    req.seed = Number(this.state.seed);
                }
                if (this.state.jsonMode) {
                    req.response_format = { type: 'json_object' };
                }

                const chunks = await this.engine.chat.completions.create(req);
                let reply = '';
                let usage = null;
                for await (const chunk of chunks) {
                    const delta = chunk?.choices?.[0]?.delta?.content || '';
                    if (delta) {
                        reply += delta;
                        this.messages[assistantIdx].content = reply;
                        this.updateLastAssistantBubble(reply);
                    }
                    if (chunk?.usage) usage = chunk.usage;
                }
                if (!reply && typeof this.engine.getMessage === 'function') {
                    reply = await this.engine.getMessage();
                    this.messages[assistantIdx].content = reply;
                }
                const elapsedSec = Math.max(0.1, (performance.now() - startedAt) / 1000);
                const compTok = usage?.completion_tokens;
                const tps = compTok ? `${(compTok / elapsedSec).toFixed(1)} tok/s · ${compTok} tokens` : `${elapsedSec.toFixed(1)}s`;
                this.lastSpeedStats = tps;
            } catch (err) {
                this.messages[assistantIdx].content = `⚠️ Erro na inferência local: ${err?.message || 'interrompido'}`;
            } finally {
                if (this.messages[assistantIdx]) delete this.messages[assistantIdx].streaming;
                this.generating = false;
                this.saveHistory();
                this.renderChatPanel();
                this.renderStatusHeader();
            }
        },

        stopGeneration() {
            if (!this.generating) return;
            try { this.engine?.interruptGenerate?.(); } catch (_) {}
            this.generating = false;
            notify('Geração interrompida.', 'info');
            this.renderChatPanel();
        },

        isReady() {
            return Boolean(this.engine && this.loadedModelId);
        },

        async askOneShot({
            prompt,
            presetId = 'assistant',
            systemPrompt = '',
            temperature = null,
            max_tokens = null,
            autoLoad = true,
            onToken = null,
            onProgress = null
        } = {}) {
            const clean = String(prompt || '').trim();
            if (!clean) throw new Error('Prompt vazio.');

            if (!this.isReady()) {
                if (!autoLoad) throw new Error('MODEL_NOT_LOADED');
                const origHook = this.onExternalProgress;
                this.onExternalProgress = (txt, pct) => {
                    onProgress?.(txt, pct);
                };
                try {
                    const ok = await this.loadSelectedModel(false);
                    if (!ok || !this.engine) {
                        throw new Error(this.gpuInfo?.reason || 'Não foi possível carregar o modelo WebLLM.');
                    }
                } finally {
                    this.onExternalProgress = origHook || null;
                }
            }

            if (this.generating) throw new Error('A IA local está ocupada gerando outra resposta.');
            this.generating = true;
            try {
                const preset = this.getAllPresets().find(item => item.id === presetId) || BUILTIN_PRESETS[0];
                const sys = systemPrompt || preset?.systemPrompt || this.state.systemPrompt;
                const req = {
                    messages: [
                        { role: 'system', content: sys },
                        { role: 'user', content: clean }
                    ],
                    temperature: temperature !== null ? Number(temperature) : Number(preset?.temperature ?? this.state.temperature),
                    top_p: Number(preset?.top_p ?? this.state.top_p),
                    max_tokens: max_tokens !== null ? Number(max_tokens) : Number(preset?.max_tokens ?? 512),
                    stream: true
                };
                const chunks = await this.engine.chat.completions.create(req);
                let reply = '';
                for await (const chunk of chunks) {
                    const delta = chunk?.choices?.[0]?.delta?.content || '';
                    if (delta) {
                        reply += delta;
                        onToken?.(reply, delta);
                    }
                }
                if (!reply && typeof this.engine.getMessage === 'function') {
                    reply = await this.engine.getMessage();
                    if (reply) onToken?.(reply, reply);
                }
                return reply.trim();
            } finally {
                this.generating = false;
            }
        },

        openChatWithPrompt(text = '', presetId = 'assistant', autoSend = false) {
            if (presetId) {
                const p = this.getAllPresets().find(item => item.id === presetId);
                if (p) {
                    this.state.presetId = p.id;
                    this.state.systemPrompt = p.systemPrompt;
                    this.state.temperature = p.temperature;
                    this.state.top_p = p.top_p;
                    this.state.max_tokens = p.max_tokens;
                    this.state.jsonMode = Boolean(p.jsonMode);
                }
            }
            this.state.tab = 'chat';
            this.draftPrompt = String(text || '');
            this.saveConfig();

            const card = document.getElementById('tool-card-webllm');
            const isHostedVisible = card && card.classList.contains('awm-sidebar-hosted') && card.offsetParent !== null;
            if (!isHostedVisible) {
                if (typeof window.switchTab === 'function' && window.AppState?.activeTab !== 'services') {
                    window.switchTab('services');
                }
                if (typeof window.ToolsAccordion?.openApp === 'function') {
                    window.ToolsAccordion.openApp('webllm');
                }
            } else {
                card.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
            }

            this.render();
            const inp = document.getElementById('webllm-prompt-input');
            if (inp) {
                inp.value = String(text || '');
                inp.focus();
            }
            if (autoSend && String(text || '').trim()) {
                setTimeout(() => this.sendMessage(String(text || '').trim()), 60);
            }
        },

        applyPreset(presetId) {
            const p = this.getAllPresets().find(item => item.id === presetId);
            if (!p) return;
            this.state.presetId = p.id;
            this.state.systemPrompt = p.systemPrompt;
            this.state.temperature = p.temperature;
            this.state.top_p = p.top_p;
            this.state.max_tokens = p.max_tokens;
            this.state.jsonMode = Boolean(p.jsonMode);
            this.saveConfig();
            this.render();
            notify(`Pre-set aplicado: ${p.name}`, 'success');
        },

        async refreshCacheStatus() {
            try {
                const webllm = await this.ensureWebLLMModule();
                const cfg = this.buildEngineConfig().appConfig;
                const list = CURATED_MODELS.map(m => m.id);
                for (const id of list) {
                    const has = await webllm.hasModelInCache?.(id, cfg).catch(() => false);
                    if (has) this.cachedSet.add(id);
                    else this.cachedSet.delete(id);
                }
            } catch (_) {}
        },

        async clearModelCache(modelId = null) {
            try {
                const webllm = await this.ensureWebLLMModule();
                const cfg = this.buildEngineConfig().appConfig;
                const targets = modelId ? [modelId] : [...new Set([this.state.modelId, ...CURATED_MODELS.map(m => m.id), ...this.cachedSet])];
                for (const id of targets) {
                    await webllm.deleteModelAllInfoInCache?.(id, cfg).catch(() => {});
                    this.cachedSet.delete(id);
                }
                if (!modelId || modelId === this.loadedModelId) {
                    this.loadedModelId = null;
                }
                notify('Cache de modelos WebLLM limpo com sucesso.', 'success');
            } catch (err) {
                notify(`Não foi possível limpar cache: ${err?.message || 'indisponível'}`, 'warning');
            }
            if (this.state.tab === 'models') this.renderModelsPanel();
        },

        // ---------- RENDERIZAÇÃO DE UI ----------
        setTab(tab) {
            if (!['chat', 'models', 'presets', 'settings'].includes(tab)) return;
            this.state.tab = tab;
            this.render();
            if (tab === 'models' && this.gpuInfo.supported && !this.catalogModels.length) {
                this.ensureWebLLMModule()
                    .then(() => this.refreshCacheStatus())
                    .then(() => { if (this.state.tab === 'models') this.renderModelsPanel(); })
                    .catch(() => {});
            }
        },

        renderStatusHeader() {
            const badgeEl = document.getElementById('webllm-gpu-badge');
            const barWrap = document.getElementById('webllm-progress-wrap');
            const barFill = document.getElementById('webllm-progress-fill');
            const statusTxt = document.getElementById('webllm-progress-text');
            const modelPill = document.getElementById('webllm-active-model-pill');
            const speedEl = document.getElementById('webllm-speed-pill');

            if (badgeEl) {
                if (!this.gpuInfo.checked) {
                    badgeEl.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-200 dark:bg-slate-800 text-slate-500';
                    badgeEl.textContent = 'Detectando WebGPU...';
                } else if (this.gpuInfo.supported) {
                    badgeEl.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400';
                    badgeEl.textContent = `WebGPU${this.gpuInfo.hasF16 ? ' (FP16)' : ' (FP32)'}`;
                    badgeEl.title = this.gpuInfo.adapterName;
                } else {
                    badgeEl.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-600 dark:text-amber-400';
                    badgeEl.textContent = 'WebGPU Offline';
                    badgeEl.title = this.gpuInfo.reason;
                }
            }
            if (modelPill) {
                const short = this.state.modelId.replace(/-q4f\d+_\d+-MLC|-MLC/g, '');
                modelPill.textContent = `${short}${this.loadedModelId === this.state.modelId ? ' · Carregado' : ''}`;
            }
            if (speedEl) {
                speedEl.classList.toggle('hidden', !this.lastSpeedStats);
                speedEl.textContent = this.lastSpeedStats;
            }
            if (barWrap) barWrap.classList.toggle('hidden', !this.loadingModel && this.progressPct === 0);
            if (barFill) barFill.style.width = `${Math.min(100, Math.max(0, this.progressPct))}%`;
            if (statusTxt) statusTxt.textContent = this.progressText;
        },

        updateLastAssistantBubble(text) {
            const el = document.getElementById('webllm-stream-bubble');
            if (el) {
                el.textContent = text || '...';
                const scroller = document.getElementById('webllm-chat-scroll');
                if (scroller) scroller.scrollTop = scroller.scrollHeight;
            }
        },

        renderChatPanel() {
            const host = document.getElementById('webllm-panel-host');
            if (!host) return;
            const liveInp = document.getElementById('webllm-prompt-input');
            if (liveInp && typeof liveInp.value === 'string') {
                this.draftPrompt = liveInp.value;
            }
            const activePreset = this.getAllPresets().find(p => p.id === this.state.presetId) || BUILTIN_PRESETS[0];
            const hwWarn = (this.gpuInfo.checked && !this.gpuInfo.supported)
                ? `<div class="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-700 dark:text-amber-300 flex items-start gap-2">
                        <i class="fas fa-triangle-exclamation mt-0.5 shrink-0"></i>
                        <div><strong>WebGPU não detectado:</strong> ${esc(this.gpuInfo.reason)} Você ainda pode explorar pre-sets e configurações.</div>
                   </div>`
                : '';

            host.innerHTML = `
                <div class="space-y-3">
                    ${hwWarn}
                    <div class="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70">
                        <div class="flex flex-wrap items-center gap-1.5 max-w-full py-0.5">
                            ${this.getAllPresets().slice(0, 6).map(p => `
                                <button type="button" data-webllm-preset="${esc(p.id)}"
                                        class="px-2.5 py-1 rounded-xl text-[11px] font-bold inline-flex items-center gap-1 transition ${p.id === activePreset.id ? 'accent-bg text-white shadow-xs' : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:brightness-95'}">
                                    <i class="fas ${esc(p.icon || 'fa-sliders')} text-[10px]"></i>
                                    <span>${esc(p.name.split(' (')[0])}</span>
                                </button>
                            `).join('')}
                        </div>
                        <div class="flex items-center gap-1.5 flex-wrap">
                            <button id="webllm-load-btn" type="button" ${this.loadingModel ? 'disabled' : ''} class="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-[11px] font-bold inline-flex items-center gap-1.5 transition">
                                <i class="fas ${this.loadingModel ? 'fa-circle-notch fa-spin' : 'fa-bolt'} text-[10px]"></i>
                                <span>${this.loadedModelId === this.state.modelId ? 'Recarregar' : (this.loadingModel ? 'Carregando...' : 'Carregar IA')}</span>
                            </button>
                            <button id="webllm-clear-chat-btn" type="button" title="Nova conversa" class="px-2.5 py-1.5 rounded-xl bg-slate-200/80 dark:bg-slate-700 hover:brightness-95 text-[11px] font-bold transition">
                                <i class="fas fa-trash-alt text-[10px]"></i>
                            </button>
                        </div>
                    </div>

                    <div id="webllm-chat-scroll" class="h-[310px] sm:h-[360px] overflow-y-auto overflow-x-hidden rounded-2xl bg-slate-50/80 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 p-3 space-y-3">
                        ${this.messages.length ? this.messages.map((m) => {
                            const isUser = m.role === 'user';
                            const bubbleId = m.streaming ? 'id="webllm-stream-bubble"' : '';
                            return `
                                <div class="flex ${isUser ? 'justify-end' : 'justify-start'}">
                                    <div class="max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed shadow-xs ${isUser ? 'accent-bg text-white rounded-br-sm' : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 rounded-bl-sm'}">
                                        <div class="text-[9px] font-bold uppercase tracking-wider opacity-60 mb-1 flex items-center justify-between gap-2">
                                            <span>${isUser ? 'Você' : esc(activePreset.name)}</span>
                                            ${!isUser && !m.streaming ? `<button type="button" data-webllm-copy="${esc(m.content)}" title="Copiar resposta" class="hover:opacity-100"><i class="fas fa-copy"></i></button>` : ''}
                                        </div>
                                        <div ${bubbleId} class="whitespace-pre-wrap break-words">${esc(m.content || (m.streaming ? '...' : ''))}</div>
                                    </div>
                                </div>
                            `;
                        }).join('') : `
                            <div class="min-h-full flex flex-col items-center justify-start py-1.5 text-center gap-2.5 px-1.5">
                                <span class="w-10 h-10 rounded-2xl accent-bg text-white flex items-center justify-center shadow-md shrink-0"><i class="fas fa-brain text-base"></i></span>
                                <div>
                                    <div class="text-xs sm:text-sm font-extrabold leading-snug">IA Local Privada no Navegador (WebLLM)</div>
                                    <p class="text-[11px] text-slate-500 dark:text-slate-400 max-w-md mt-1">
                                        Pré-configurada com <strong>${esc(this.state.modelId.replace(/-q4f\d+_\d+-MLC|-MLC/g, ''))}</strong> e preset <strong>${esc(activePreset.name)}</strong>. Nada sai do seu dispositivo.
                                    </p>
                                </div>
                                <div class="flex flex-wrap justify-center gap-1.5 max-w-xl w-full">
                                    ${QUICK_PROMPTS.map(q => `
                                        <button type="button" data-webllm-quick="${esc(q)}" class="px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-emerald-500/50 text-[11px] font-medium text-left transition max-w-full">
                                            ${esc(q)}
                                        </button>
                                    `).join('')}
                                </div>
                            </div>
                        `}
                    </div>

                    <form id="webllm-chat-form" class="flex items-end gap-2">
                        <textarea id="webllm-prompt-input" rows="2" placeholder="Digite sua pergunta ou cole um texto para a IA local processar..."
                                  class="flex-1 px-3.5 py-2.5 rounded-2xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm resize-none focus:outline-none accent-ring">${esc(this.draftPrompt || '')}</textarea>
                        ${this.generating
                            ? `<button id="webllm-stop-btn" type="button" class="h-11 px-4 rounded-2xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0 transition"><i class="fas fa-stop"></i><span>Parar</span></button>`
                            : `<button id="webllm-send-btn" type="submit" class="h-11 px-4 rounded-2xl accent-bg text-white text-xs font-bold inline-flex items-center gap-1.5 hover:brightness-110 shrink-0 transition"><i class="fas fa-paper-plane"></i><span>Enviar</span></button>`}
                    </form>
                </div>
            `;
            const scroller = document.getElementById('webllm-chat-scroll');
            if (scroller) scroller.scrollTop = this.messages.length ? scroller.scrollHeight : 0;
        },

        renderModelsPanel() {
            const host = document.getElementById('webllm-panel-host');
            if (!host) return;
            const q = (this.state.modelSearch || '').trim().toLowerCase();
            const fullList = (this.catalogModels || []).filter(m => {
                if (this.state.onlyLowResource && !m.low_resource_required) return false;
                if (!q) return true;
                return String(m.model_id || '').toLowerCase().includes(q);
            }).slice(0, 30);

            host.innerHTML = `
                <div class="space-y-4">
                    <div class="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div>
                            <div class="font-extrabold">Hardware Detectado: ${esc(this.gpuInfo.supported ? (this.gpuInfo.adapterName || 'WebGPU Pronto') : 'Sem WebGPU')}</div>
                            <div class="text-[11px] text-slate-400">Shader FP16: ${this.gpuInfo.hasF16 ? 'Suportado' : 'Usar variantes q4f32_1'} · Cache: ${esc(this.state.cacheBackend)}</div>
                        </div>
                        <button id="webllm-clear-cache-btn" type="button" class="px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500 text-rose-500 hover:text-white text-[11px] font-bold transition">
                            <i class="fas fa-broom mr-1"></i>Limpar Cache de Modelos
                        </button>
                    </div>

                    <div>
                        <div class="text-xs font-extrabold uppercase tracking-wider text-slate-400 mb-2">Modelos Recomendados (Pré-selecionados)</div>
                        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            ${CURATED_MODELS.map(m => {
                                const targetId = (!this.gpuInfo.hasF16 && this.gpuInfo.checked && m.fallbackF32) ? m.fallbackF32 : m.id;
                                const active = this.state.modelId === targetId || this.state.modelId === m.id;
                                const loaded = this.loadedModelId === targetId || this.loadedModelId === m.id;
                                const cached = this.cachedSet.has(targetId) || this.cachedSet.has(m.id);
                                return `
                                    <button type="button" data-webllm-select-model="${esc(targetId)}"
                                            class="p-3 rounded-2xl border text-left transition flex flex-col gap-1 ${active ? 'border-emerald-500 bg-emerald-500/10' : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200/80 dark:border-slate-700/70 hover:border-slate-400'}">
                                        <div class="flex items-center justify-between gap-2">
                                            <span class="font-extrabold text-xs">${esc(m.name)}</span>
                                            <span class="px-2 py-0.5 rounded-full text-[9px] font-bold ${loaded ? 'bg-emerald-500 text-white' : (cached ? 'bg-sky-500/15 text-sky-500' : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300')}">
                                                ${loaded ? 'Ativo' : (cached ? 'Em cache' : esc(m.tier))}
                                            </span>
                                        </div>
                                        <div class="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">${esc(m.desc)}</div>
                                        <div class="text-[10px] font-mono opacity-75 mt-0.5">Download ~${m.downloadMb} MB · VRAM ~${m.vramMb} MB</div>
                                    </button>
                                `;
                            }).join('')}
                        </div>
                    </div>

                    <div class="space-y-2 pt-2 border-t border-slate-200/70 dark:border-slate-800">
                        <div class="flex flex-wrap items-center justify-between gap-2">
                            <span class="text-xs font-extrabold uppercase tracking-wider text-slate-400">Catálogo Completo WebLLM (${this.catalogModels.length || 'Sob demanda'})</span>
                            <label class="text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer">
                                <input id="webllm-low-vram-filter" type="checkbox" ${this.state.onlyLowResource ? 'checked' : ''} class="accent-emerald-500">
                                <span>Somente modelos leves</span>
                            </label>
                        </div>
                        <input id="webllm-model-search-input" type="search" value="${esc(this.state.modelSearch)}" placeholder="Filtrar no catálogo completo (ex: Qwen3, Llama-3.2, Phi, Gemma, DeepSeek)..."
                               class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs focus:outline-none accent-ring">
                        ${fullList.length ? `
                            <div class="max-h-52 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5 pr-1">
                                ${fullList.map(m => `
                                    <button type="button" data-webllm-select-model="${esc(m.model_id)}"
                                            class="px-3 py-2 rounded-xl border text-left text-[11px] transition flex items-center justify-between gap-2 ${this.state.modelId === m.model_id ? 'border-emerald-500 bg-emerald-500/10 font-bold' : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'}">
                                        <span class="truncate font-mono">${esc(m.model_id)}</span>
                                        <span class="text-[10px] opacity-65 shrink-0">${m.vram_required_MB ? `${Math.round(m.vram_required_MB)} MB` : ''}</span>
                                    </button>
                                `).join('')}
                            </div>
                        ` : `<p class="text-[11px] text-slate-400">O catálogo completo será carregado automaticamente ao consultar o WebLLM ou iniciar um modelo.</p>`}
                    </div>
                </div>
            `;
        },

        renderPresetsPanel() {
            const host = document.getElementById('webllm-panel-host');
            if (!host) return;
            host.innerHTML = `
                <div class="space-y-4">
                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        ${this.getAllPresets().map(p => {
                            const active = this.state.presetId === p.id;
                            const isCustom = !BUILTIN_PRESETS.some(b => b.id === p.id);
                            return `
                                <div class="p-3 rounded-2xl border transition flex flex-col justify-between gap-2 ${active ? 'border-emerald-500 bg-emerald-500/10' : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200/80 dark:border-slate-700/70'}">
                                    <div>
                                        <div class="flex items-center justify-between gap-2">
                                            <span class="font-extrabold text-xs flex items-center gap-1.5"><i class="fas ${esc(p.icon || 'fa-sliders')} accent-text"></i><span>${esc(p.name)}</span></span>
                                            ${isCustom ? `<button type="button" data-webllm-del-preset="${esc(p.id)}" title="Remover preset" class="text-slate-400 hover:text-rose-500 text-xs"><i class="fas fa-trash"></i></button>` : ''}
                                        </div>
                                        <p class="text-[11px] text-slate-500 dark:text-slate-400 mt-1">${esc(p.desc || p.systemPrompt)}</p>
                                    </div>
                                    <div class="flex items-center justify-between gap-2 pt-1 border-t border-slate-200/50 dark:border-slate-700/50">
                                        <span class="text-[10px] font-mono opacity-70">Temp ${p.temperature} · Max ${p.max_tokens}${p.jsonMode ? ' · JSON' : ''}</span>
                                        <button type="button" data-webllm-preset="${esc(p.id)}" class="px-2.5 py-1 rounded-lg text-[10px] font-bold ${active ? 'accent-bg text-white' : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:brightness-95'}">
                                            ${active ? 'Ativo' : 'Usar'}
                                        </button>
                                    </div>
                                </div>
                            `;
                        }).join('')}
                    </div>

                    <form id="webllm-custom-preset-form" class="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 space-y-2.5">
                        <div class="text-xs font-extrabold">Criar Meu Pre-set Personalizado</div>
                        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <input id="webllm-cp-name" type="text" required placeholder="Nome do preset (ex: Revisor Jurídico)" class="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs">
                            <input id="webllm-cp-temp" type="number" step="0.1" min="0" max="1.5" value="0.4" placeholder="Temperatura (0.0 - 1.5)" class="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs">
                        </div>
                        <textarea id="webllm-cp-prompt" rows="2" required placeholder="System Prompt (instrução permanente deste preset)..." class="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"></textarea>
                        <button type="submit" class="px-3.5 py-2 rounded-xl accent-bg text-white text-xs font-bold hover:brightness-110 transition">Salvar &amp; Ativar Pre-set</button>
                    </form>
                </div>
            `;
        },

        renderSettingsPanel() {
            const host = document.getElementById('webllm-panel-host');
            if (!host) return;
            host.innerHTML = `
                <div class="space-y-3.5 text-xs">
                    <div>
                        <label class="block font-bold mb-1">System Prompt (Instrução Base da IA)</label>
                        <textarea id="webllm-cfg-system" rows="3" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs focus:outline-none accent-ring">${esc(this.state.systemPrompt)}</textarea>
                    </div>
                    <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70">
                            <div class="flex justify-between font-bold mb-1"><span>Temperatura</span><span id="webllm-cfg-temp-val" class="font-mono">${this.state.temperature}</span></div>
                            <input id="webllm-cfg-temp" type="range" min="0" max="1.5" step="0.05" value="${this.state.temperature}" class="w-full accent-emerald-500">
                        </div>
                        <div class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70">
                            <div class="flex justify-between font-bold mb-1"><span>Top-P</span><span id="webllm-cfg-topp-val" class="font-mono">${this.state.top_p}</span></div>
                            <input id="webllm-cfg-topp" type="range" min="0.1" max="1" step="0.05" value="${this.state.top_p}" class="w-full accent-emerald-500">
                        </div>
                        <div class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70">
                            <label class="block font-bold mb-1">Max Tokens</label>
                            <input id="webllm-cfg-maxtok" type="number" min="128" max="4096" step="64" value="${this.state.max_tokens}" class="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono">
                        </div>
                    </div>
                    <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70">
                            <label class="block font-bold mb-1">Seed (Opcional)</label>
                            <input id="webllm-cfg-seed" type="number" value="${esc(this.state.seed)}" placeholder="Aleatória" class="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono">
                        </div>
                        <div class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70">
                            <label class="block font-bold mb-1">Armazenamento Cache</label>
                            <select id="webllm-cfg-cache" class="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-semibold">
                                <option value="cache" ${this.state.cacheBackend === 'cache' ? 'selected' : ''}>Cache API (Padrão)</option>
                                <option value="indexeddb" ${this.state.cacheBackend === 'indexeddb' ? 'selected' : ''}>IndexedDB</option>
                                <option value="opfs" ${this.state.cacheBackend === 'opfs' ? 'selected' : ''}>OPFS (File System)</option>
                            </select>
                        </div>
                        <div class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 space-y-2">
                            <label class="flex items-center gap-2 font-bold cursor-pointer">
                                <input id="webllm-cfg-json" type="checkbox" ${this.state.jsonMode ? 'checked' : ''} class="accent-emerald-500">
                                <span>Modo JSON Estruturado</span>
                            </label>
                            <label class="flex items-center gap-2 font-bold cursor-pointer">
                                <input id="webllm-cfg-worker" type="checkbox" ${this.state.useWebWorker ? 'checked' : ''} class="accent-emerald-500">
                                <span>Executar em Web Worker</span>
                            </label>
                        </div>
                    </div>
                    <div class="flex flex-wrap items-center justify-between gap-2 pt-2">
                        <button id="webllm-cfg-reset" type="button" class="px-3 py-2 rounded-xl bg-slate-200/80 dark:bg-slate-800 hover:brightness-95 font-bold">Restaurar Padrão Ultra-Leve</button>
                        <button id="webllm-cfg-save" type="button" class="px-4 py-2 rounded-xl accent-bg text-white font-bold hover:brightness-110">Aplicar Configurações</button>
                    </div>
                </div>
            `;
        },

        render() {
            document.querySelectorAll('[data-webllm-tab]').forEach(btn => {
                const active = btn.dataset.webllmTab === this.state.tab;
                btn.classList.toggle('accent-bg', active);
                btn.classList.toggle('text-white', active);
                btn.classList.toggle('bg-slate-100', !active);
                btn.classList.toggle('dark:bg-slate-800', !active);
            });
            this.renderStatusHeader();
            if (this.state.tab === 'chat') this.renderChatPanel();
            else if (this.state.tab === 'models') this.renderModelsPanel();
            else if (this.state.tab === 'presets') this.renderPresetsPanel();
            else if (this.state.tab === 'settings') this.renderSettingsPanel();
        },

        bindEvents() {
            if (this.bound) return;
            this.bound = true;
            this.loadPersisted();

            const card = document.getElementById('tool-card-webllm');
            if (!card) return;

            card.addEventListener('click', (e) => {
                const tabBtn = e.target.closest('[data-webllm-tab]');
                if (tabBtn) { this.setTab(tabBtn.dataset.webllmTab); return; }

                const presetBtn = e.target.closest('[data-webllm-preset]');
                if (presetBtn) { this.applyPreset(presetBtn.dataset.webllmPreset); return; }

                const delPreset = e.target.closest('[data-webllm-del-preset]');
                if (delPreset) {
                    const id = delPreset.dataset.webllmDelPreset;
                    this.state.customPresets = (this.state.customPresets || []).filter(p => p.id !== id);
                    if (this.state.presetId === id) this.applyPreset('assistant');
                    else { this.saveConfig(); this.renderPresetsPanel(); }
                    return;
                }

                const quickBtn = e.target.closest('[data-webllm-quick]');
                if (quickBtn) {
                    const inp = document.getElementById('webllm-prompt-input');
                    if (inp) inp.value = quickBtn.dataset.webllmQuick;
                    this.sendMessage(quickBtn.dataset.webllmQuick);
                    return;
                }

                const copyBtn = e.target.closest('[data-webllm-copy]');
                if (copyBtn) {
                    navigator.clipboard?.writeText?.(copyBtn.dataset.webllmCopy || '').then(() => notify('Resposta copiada.', 'success'));
                    return;
                }

                const modelBtn = e.target.closest('[data-webllm-select-model]');
                if (modelBtn) {
                    this.state.modelId = modelBtn.dataset.webllmSelectModel;
                    this.saveConfig();
                    this.renderModelsPanel();
                    this.renderStatusHeader();
                    notify(`Modelo selecionado: ${this.state.modelId}`, 'info');
                    return;
                }

                if (e.target.closest('#webllm-load-btn')) { this.loadSelectedModel(true); return; }
                if (e.target.closest('#webllm-stop-btn')) { this.stopGeneration(); return; }
                if (e.target.closest('#webllm-clear-chat-btn')) {
                    this.messages = [];
                    this.saveHistory();
                    this.renderChatPanel();
                    return;
                }
                if (e.target.closest('#webllm-clear-cache-btn')) { this.clearModelCache(); return; }
                if (e.target.closest('#webllm-cfg-save')) {
                    this.state.systemPrompt = document.getElementById('webllm-cfg-system')?.value || BUILTIN_PRESETS[0].systemPrompt;
                    this.state.temperature = Number(document.getElementById('webllm-cfg-temp')?.value ?? 0.6);
                    this.state.top_p = Number(document.getElementById('webllm-cfg-topp')?.value ?? 0.9);
                    this.state.max_tokens = Number(document.getElementById('webllm-cfg-maxtok')?.value ?? 768);
                    this.state.seed = document.getElementById('webllm-cfg-seed')?.value ?? '';
                    this.state.cacheBackend = document.getElementById('webllm-cfg-cache')?.value || 'cache';
                    this.state.jsonMode = Boolean(document.getElementById('webllm-cfg-json')?.checked);
                    this.state.useWebWorker = Boolean(document.getElementById('webllm-cfg-worker')?.checked);
                    this.saveConfig();
                    notify('Configurações WebLLM salvas!', 'success');
                    this.setTab('chat');
                    return;
                }
                if (e.target.closest('#webllm-cfg-reset')) {
                    this.state.modelId = CURATED_MODELS[0].id;
                    this.applyPreset('assistant');
                    this.state.seed = '';
                    this.state.cacheBackend = 'cache';
                    this.state.useWebWorker = true;
                    this.saveConfig();
                    this.renderSettingsPanel();
                    notify('Padrões restaurados (SmolLM2-135M + Assistente PT-BR).', 'info');
                    return;
                }
            });

            card.addEventListener('submit', (e) => {
                if (e.target.id === 'webllm-chat-form') {
                    e.preventDefault();
                    const inp = document.getElementById('webllm-prompt-input');
                    const txt = inp?.value || '';
                    if (!txt.trim()) return;
                    this.draftPrompt = '';
                    if (inp) inp.value = '';
                    this.sendMessage(txt);
                } else if (e.target.id === 'webllm-custom-preset-form') {
                    e.preventDefault();
                    const name = document.getElementById('webllm-cp-name')?.value?.trim();
                    const prompt = document.getElementById('webllm-cp-prompt')?.value?.trim();
                    const temp = Number(document.getElementById('webllm-cp-temp')?.value ?? 0.4);
                    if (!name || !prompt) return;
                    const cp = {
                        id: `cp_${Date.now().toString(36)}`,
                        name,
                        icon: 'fa-star',
                        desc: prompt.slice(0, 72),
                        temperature: Math.min(1.5, Math.max(0, temp)),
                        top_p: 0.9,
                        max_tokens: 768,
                        jsonMode: false,
                        systemPrompt: prompt
                    };
                    this.state.customPresets.push(cp);
                    this.applyPreset(cp.id);
                    this.renderPresetsPanel();
                }
            });

            card.addEventListener('input', (e) => {
                if (e.target.id === 'webllm-prompt-input') {
                    this.draftPrompt = e.target.value || '';
                } else if (e.target.id === 'webllm-model-search-input') {
                    this.state.modelSearch = e.target.value || '';
                    this.renderModelsPanel();
                } else if (e.target.id === 'webllm-cfg-temp') {
                    const v = document.getElementById('webllm-cfg-temp-val');
                    if (v) v.textContent = e.target.value;
                } else if (e.target.id === 'webllm-cfg-topp') {
                    const v = document.getElementById('webllm-cfg-topp-val');
                    if (v) v.textContent = e.target.value;
                }
            });

            card.addEventListener('change', (e) => {
                if (e.target.id === 'webllm-low-vram-filter') {
                    this.state.onlyLowResource = Boolean(e.target.checked);
                    this.renderModelsPanel();
                }
            });

            card.addEventListener('keydown', (e) => {
                if (e.target.id === 'webllm-prompt-input' && e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    document.getElementById('webllm-chat-form')?.requestSubmit?.();
                }
            });

            this.render();
        }
    };

    window.WebLLMApp = WebLLMApp;
})();
