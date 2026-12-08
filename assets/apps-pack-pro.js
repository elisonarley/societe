/* =====================================================================
 * SOCIÉTÉ UNIVERSAL — PACOTE PRO (10 NOVOS APPS CLIENT-SIDE)
 *  1. DiagramasApp (mermaid)      · Arquitetura & Fluxos (Mermaid, MIT)
 *  2. WhiteboardApp (whiteboard)  · Quadro Branco Vetorial (HTML5 Canvas)
 *  3. PomodoroApp (pomodoro)      · Timer de Foco & Metas
 *  4. AwsLabApp (awslab)          · Validador IAM JSON + Simulado CLF-C02
 *  5. CronStudioApp (cron)        · Cron (Linux/AWS) + Unix Epoch
 *  6. EmlAnalyzerApp (eml)        · Analisador de Phishing & Headers .eml
 *  7. RegexLabApp (regex)         · Testador Regex + Grupos & Presets
 *  8. SecurityHeadersApp (headers)· Auditor HTTP Security Headers + Snippets
 *  9. PixBoletoApp (pix)          · Parser/Gerador PIX EMV + Boletos
 * 10. BrasilUtilsApp (brutils)    · CEP, Tabela FIPE, Feriados & DDD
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

    const $ = (id) => document.getElementById(id);

    function downloadBlob(filename, blob) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1200);
    }

    function loadScript(url, checkFn) {
        if (checkFn && checkFn()) return Promise.resolve();
        window.__societeExtScripts = window.__societeExtScripts || new Map();
        if (window.__societeExtScripts.has(url)) return window.__societeExtScripts.get(url);
        const p = new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = url;
            s.async = true;
            s.crossOrigin = 'anonymous';
            s.onload = () => resolve();
            s.onerror = () => reject(new Error(`Falha ao carregar ${url}`));
            document.head.appendChild(s);
        });
        window.__societeExtScripts.set(url, p);
        return p;
    }

    // =================================================================
    // 1. DIAGRAMAS DE ARQUITETURA (MERMAID)
    // =================================================================
    const DiagramasApp = {
        PRESETS: {
            aws: `flowchart LR
    U[Usuario] --> CF[CloudFront + WAF]
    CF --> ALB[Application Load Balancer]
    subgraph VPC[AWS VPC Multi-AZ]
        ALB --> ECS1[ECS Fargate AZ-a]
        ALB --> ECS2[ECS Fargate AZ-b]
        ECS1 --> RDS[(Amazon RDS Multi-AZ)]
        ECS2 --> RDS
    end
    ECS1 --> S3[(Amazon S3)]`,
            incident: `flowchart TD
    A[Alerta Prometheus / SOC] --> B{Severidade SEV-1?}
    B -- Sim --> C[Acionar Incident Commander]
    B -- Nao --> D[Criar Ticket NOC]
    C --> E[Mitigacao & Rollback]
    E --> F[Postmortem MTTD/MTTR]`,
            oauth: `sequenceDiagram
    participant U as Usuario
    participant App as Societe Web
    participant IdP as Google OAuth
    U->>App: Clique Entrar
    App->>IdP: Solicita Token ID
    IdP-->>App: JWT Assinado
    App->>App: Valida & Sincroniza Perfil`,
            er: `erDiagram
    SITE ||--o{ SUBNET : possui
    SUBNET ||--o{ IP_ADDR : aloca
    SITE { string codigo string uf }
    SUBNET { string cidr int vlan }`
        },
        state: { mermaidApi: null, svg: '' },

        async ensureMermaid() {
            if (this.state.mermaidApi) return this.state.mermaidApi;
            const mod = await import('https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs');
            const api = mod.default;
            const dark = document.documentElement.classList.contains('dark');
            api.initialize({ startOnLoad: false, theme: dark ? 'dark' : 'default', securityLevel: 'strict' });
            this.state.mermaidApi = api;
            return api;
        },

        async renderDiagram() {
            const inp = $('mmd-input');
            const out = $('mmd-preview');
            if (!inp || !out) return;
            const code = inp.value.trim();
            if (!code) { out.innerHTML = `<div class="text-xs text-slate-400">Digite um diagrama Mermaid.</div>`; return; }
            out.innerHTML = `<div class="text-xs text-slate-400"><i class="fas fa-circle-notch fa-spin mr-1"></i>Renderizando...</div>`;
            try {
                const api = await this.ensureMermaid();
                const dark = document.documentElement.classList.contains('dark');
                api.initialize({ startOnLoad: false, theme: dark ? 'dark' : 'default', securityLevel: 'strict' });
                const id = `mmd_${Date.now()}`;
                const { svg } = await api.render(id, code);
                this.state.svg = svg;
                out.innerHTML = svg;
            } catch (err) {
                out.innerHTML = `<div class="p-3 rounded-xl bg-rose-500/10 text-rose-500 text-xs font-mono">Erro de sintaxe ou CDN offline: ${esc(err?.message || 'verifique o código')}</div>`;
            }
        },

        exportPng() {
            if (!this.state.svg) { toast('Renderize o diagrama primeiro.', 'warning'); return; }
            const svgBlob = new Blob([this.state.svg], { type: 'image/svg+xml;charset=utf-8' });
            const url = URL.createObjectURL(svgBlob);
            const img = new Image();
            img.onload = () => {
                const canvas = document.createElement('canvas');
                canvas.width = (img.width || 900) * 2;
                canvas.height = (img.height || 520) * 2;
                const ctx = canvas.getContext('2d');
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, canvas.width, canvas.height);
                ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                canvas.toBlob((png) => {
                    if (png) downloadBlob('diagrama-societe.png', png);
                    URL.revokeObjectURL(url);
                }, 'image/png');
            };
            img.src = url;
        },

        bindEvents() {
            const inp = $('mmd-input');
            if (inp && !inp.value.trim()) inp.value = this.PRESETS.aws;
            $('mmd-render-btn')?.addEventListener('click', () => this.renderDiagram());
            $('mmd-svg-btn')?.addEventListener('click', () => {
                if (!this.state.svg) return;
                downloadBlob('diagrama-societe.svg', new Blob([this.state.svg], { type: 'image/svg+xml' }));
            });
            $('mmd-png-btn')?.addEventListener('click', () => this.exportPng());
            document.querySelectorAll('[data-mmd-preset]').forEach(btn => {
                btn.addEventListener('click', () => {
                    if (inp && this.PRESETS[btn.dataset.mmdPreset]) {
                        inp.value = this.PRESETS[btn.dataset.mmdPreset];
                        this.renderDiagram();
                    }
                });
            });
        }
    };

    // =================================================================
    // 2. WHITEBOARD VETORIAL (HTML5 CANVAS OFFLINE)
    // =================================================================
    const WhiteboardApp = {
        STORAGE_KEY: 'societe_whiteboard_v1',
        state: { tool: 'pen', color: '#2563eb', size: 3, shapes: [], drawing: false, cur: null },

        load() {
            try {
                const raw = localStorage.getItem(this.STORAGE_KEY);
                const arr = raw ? JSON.parse(raw) : [];
                if (Array.isArray(arr)) this.state.shapes = arr;
            } catch (_) {}
        },
        save() {
            try { localStorage.setItem(this.STORAGE_KEY, JSON.stringify(this.state.shapes.slice(-200))); } catch (_) {}
        },

        redraw() {
            const canvas = $('wb-canvas');
            if (!canvas) return;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);

            // Grid sutil pontilhado estilo Excalidraw
            ctx.fillStyle = '#e2e8f0';
            for (let x = 20; x < canvas.width; x += 24) {
                for (let y = 20; y < canvas.height; y += 24) ctx.fillRect(x, y, 1.5, 1.5);
            }

            const list = this.state.cur ? [...this.state.shapes, this.state.cur] : this.state.shapes;
            list.forEach(s => {
                ctx.strokeStyle = s.color;
                ctx.fillStyle = s.color;
                ctx.lineWidth = s.size || 2;
                ctx.lineCap = 'round';
                ctx.lineJoin = 'round';
                if (s.type === 'pen' && s.pts?.length) {
                    ctx.beginPath();
                    ctx.moveTo(s.pts[0][0], s.pts[0][1]);
                    s.pts.slice(1).forEach(p => ctx.lineTo(p[0], p[1]));
                    ctx.stroke();
                } else if (s.type === 'rect') {
                    ctx.strokeRect(s.x, s.y, s.x2 - s.x, s.y2 - s.y);
                } else if (s.type === 'circle') {
                    const rx = Math.abs(s.x2 - s.x) / 2;
                    const ry = Math.abs(s.y2 - s.y) / 2;
                    ctx.beginPath();
                    ctx.ellipse((s.x + s.x2) / 2, (s.y + s.y2) / 2, Math.max(2, rx), Math.max(2, ry), 0, 0, Math.PI * 2);
                    ctx.stroke();
                } else if (s.type === 'arrow') {
                    ctx.beginPath();
                    ctx.moveTo(s.x, s.y);
                    ctx.lineTo(s.x2, s.y2);
                    const ang = Math.atan2(s.y2 - s.y, s.x2 - s.x);
                    const hl = 12;
                    ctx.lineTo(s.x2 - hl * Math.cos(ang - Math.PI / 6), s.y2 - hl * Math.sin(ang - Math.PI / 6));
                    ctx.moveTo(s.x2, s.y2);
                    ctx.lineTo(s.x2 - hl * Math.cos(ang + Math.PI / 6), s.y2 - hl * Math.sin(ang + Math.PI / 6));
                    ctx.stroke();
                } else if (s.type === 'text' && s.text) {
                    ctx.font = `bold ${Math.max(14, (s.size || 3) * 4)}px Inter, sans-serif`;
                    ctx.fillText(s.text, s.x, s.y);
                }
            });
        },

        coords(canvas, e) {
            const r = canvas.getBoundingClientRect();
            const pt = e.touches ? e.touches[0] : e;
            return [(pt.clientX - r.left) * (canvas.width / r.width), (pt.clientY - r.top) * (canvas.height / r.height)];
        },

        bindEvents() {
            this.load();
            const canvas = $('wb-canvas');
            if (!canvas) return;
            this.redraw();

            document.querySelectorAll('[data-wb-tool]').forEach(btn => {
                btn.addEventListener('click', () => {
                    this.state.tool = btn.dataset.wbTool;
                    document.querySelectorAll('[data-wb-tool]').forEach(b => {
                        const active = b === btn;
                        b.classList.toggle('accent-bg', active);
                        b.classList.toggle('text-white', active);
                        b.classList.toggle('bg-slate-100', !active);
                        b.classList.toggle('dark:bg-slate-800', !active);
                    });
                });
            });

            $('wb-color')?.addEventListener('input', e => { this.state.color = e.target.value; });
            $('wb-undo-btn')?.addEventListener('click', () => { this.state.shapes.pop(); this.save(); this.redraw(); });
            $('wb-clear-btn')?.addEventListener('click', () => { this.state.shapes = []; this.save(); this.redraw(); });
            $('wb-png-btn')?.addEventListener('click', () => {
                canvas.toBlob(b => { if (b) downloadBlob('quadro-societe.png', b); }, 'image/png');
            });

            const startDraw = (e) => {
                const [x, y] = this.coords(canvas, e);
                if (this.state.tool === 'text') {
                    const txt = ($('wb-text-inp')?.value || '').trim() || 'Nota';
                    this.state.shapes.push({ type: 'text', x, y, text: txt, color: this.state.color, size: 4 });
                    this.save();
                    this.redraw();
                    return;
                }
                this.state.drawing = true;
                this.state.cur = this.state.tool === 'pen'
                    ? { type: 'pen', pts: [[x, y]], color: this.state.color, size: this.state.size }
                    : { type: this.state.tool, x, y, x2: x, y2: y, color: this.state.color, size: this.state.size };
                this.redraw();
            };

            const moveDraw = (e) => {
                if (!this.state.drawing || !this.state.cur) return;
                const [x, y] = this.coords(canvas, e);
                if (this.state.cur.type === 'pen') this.state.cur.pts.push([x, y]);
                else { this.state.cur.x2 = x; this.state.cur.y2 = y; }
                this.redraw();
            };

            const endDraw = () => {
                if (!this.state.drawing) return;
                this.state.drawing = false;
                if (this.state.cur) {
                    this.state.shapes.push(this.state.cur);
                    this.state.cur = null;
                    this.save();
                    this.redraw();
                }
            };

            canvas.addEventListener('mousedown', startDraw);
            canvas.addEventListener('mousemove', moveDraw);
            window.addEventListener('mouseup', endDraw);
            canvas.addEventListener('touchstart', (e) => { e.preventDefault(); startDraw(e); }, { passive: false });
            canvas.addEventListener('touchmove', (e) => { e.preventDefault(); moveDraw(e); }, { passive: false });
            window.addEventListener('touchend', endDraw);
        }
    };

    // =================================================================
    // 3. FOCUS & POMODORO STUDIO
    // =================================================================
    const PomodoroApp = {
        STORAGE_KEY: 'societe_pomodoro_v1',
        state: { mode: 'focus', totalSec: 1500, remainSec: 1500, running: false, timer: null, sessions: [] },

        MODES: { focus: { sec: 1500, label: 'Foco 25m' }, short: { sec: 300, label: 'Pausa 5m' }, long: { sec: 900, label: 'Pausa 15m' }, deep: { sec: 3000, label: 'Deep Work 50m' } },

        load() {
            try {
                const raw = localStorage.getItem(this.STORAGE_KEY);
                const arr = raw ? JSON.parse(raw) : [];
                if (Array.isArray(arr)) this.state.sessions = arr.slice(0, 30);
            } catch (_) {}
        },
        save() {
            try { localStorage.setItem(this.STORAGE_KEY, JSON.stringify(this.state.sessions.slice(0, 30))); } catch (_) {}
        },
        beep() {
            try {
                const ctx = new (window.AudioContext || window.webkitAudioContext)();
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.type = 'sine';
                osc.frequency.value = 660;
                gain.gain.setValueAtTime(0.15, ctx.currentTime);
                gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.6);
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.start();
                osc.stop(ctx.currentTime + 0.6);
            } catch (_) {}
        },
        setMode(mode) {
            this.pause();
            const cfg = this.MODES[mode] || this.MODES.focus;
            this.state.mode = mode;
            this.state.totalSec = cfg.sec;
            this.state.remainSec = cfg.sec;
            document.querySelectorAll('[data-pomo-mode]').forEach(b => {
                const a = b.dataset.pomoMode === mode;
                b.classList.toggle('accent-bg', a);
                b.classList.toggle('text-white', a);
                b.classList.toggle('bg-slate-100', !a);
                b.classList.toggle('dark:bg-slate-800', !a);
            });
            this.render();
        },
        toggle() {
            if (this.state.running) this.pause();
            else {
                this.state.running = true;
                this.state.timer = setInterval(() => {
                    this.state.remainSec--;
                    if (this.state.remainSec <= 0) {
                        this.pause();
                        this.beep();
                        const task = ($('pomo-task-inp')?.value || '').trim() || this.MODES[this.state.mode].label;
                        this.state.sessions.unshift({ at: new Date().toISOString(), mode: this.MODES[this.state.mode].label, task });
                        this.save();
                        toast(`Ciclo concluído: ${task}!`, 'success');
                        this.state.remainSec = this.state.totalSec;
                    }
                    this.render();
                }, 1000);
                this.render();
            }
        },
        pause() {
            this.state.running = false;
            if (this.state.timer) { clearInterval(this.state.timer); this.state.timer = null; }
            this.render();
        },
        render() {
            const m = String(Math.floor(this.state.remainSec / 60)).padStart(2, '0');
            const s = String(this.state.remainSec % 60).padStart(2, '0');
            const clock = $('pomo-clock');
            const arc = $('pomo-arc');
            const btn = $('pomo-toggle-btn');
            const list = $('pomo-sessions-list');
            if (clock) clock.textContent = `${m}:${s}`;
            if (arc) {
                const ratio = this.state.remainSec / Math.max(1, this.state.totalSec);
                arc.style.strokeDashoffset = String(339.29 * (1 - ratio));
            }
            if (btn) btn.innerHTML = this.state.running ? `<i class="fas fa-pause mr-1.5"></i>Pausar` : `<i class="fas fa-play mr-1.5"></i>Iniciar`;
            if (list) {
                list.innerHTML = this.state.sessions.length
                    ? this.state.sessions.map(x => `<div class="flex items-center justify-between p-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 text-xs"><span class="font-bold truncate">${esc(x.task)}</span><span class="text-[10px] font-mono text-slate-400 shrink-0">${esc(x.mode)} · ${esc(new Date(x.at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }))}</span></div>`).join('')
                    : `<div class="text-xs text-slate-400">Nenhuma sessão concluída hoje.</div>`;
            }
        },
        bindEvents() {
            this.load();
            document.querySelectorAll('[data-pomo-mode]').forEach(b => b.addEventListener('click', () => this.setMode(b.dataset.pomoMode)));
            $('pomo-toggle-btn')?.addEventListener('click', () => this.toggle());
            $('pomo-reset-btn')?.addEventListener('click', () => this.setMode(this.state.mode));
            this.render();
        }
    };

    // =================================================================
    // 4. AWS CLOUD LAB (IAM POLICY AUDITOR + SIMULADO CLF-C02)
    // =================================================================
    const AwsLabApp = {
        IAM_PRESETS: {
            risky: JSON.stringify({ Version: '2012-10-17', Statement: [{ Effect: 'Allow', Action: '*', Resource: '*' }] }, null, 2),
            s3: JSON.stringify({ Version: '2012-10-17', Statement: [{ Effect: 'Allow', Action: ['s3:GetObject', 's3:PutObject'], Resource: 'arn:aws:s3:::societe-backups/*', Condition: { Bool: { 'aws:SecureTransport': 'true' } } }] }, null, 2),
            mfa: JSON.stringify({ Version: '2012-10-17', Statement: [{ Effect: 'Deny', NotAction: ['iam:ChangePassword', 'sts:GetSessionToken'], Resource: '*', Condition: { BoolIfExists: { 'aws:MultiFactorAuthPresent': 'false' } } }] }, null, 2)
        },
        QUESTIONS: [
            { q: 'No Modelo de Responsabilidade Compartilhada da AWS, quem é responsável pela segurança física dos datacenters?', opts: ['O cliente', 'A AWS', 'Ambos igualmente', 'O provedor de internet'], ans: 1, exp: 'A AWS é responsável PELA nuvem (hardware, datacenters físicos, rede física e virtualização).' },
            { q: 'Qual serviço permite auditar chamadas de API e eventos de conta na AWS para compliance?', opts: ['Amazon CloudWatch', 'AWS CloudTrail', 'AWS Shield', 'Amazon Inspector'], ans: 1, exp: 'CloudTrail registra chamadas de API e eventos de governança; CloudWatch monitora métricas e logs.' },
            { q: 'Qual classe de armazenamento do Amazon S3 tem menor custo para arquivamento raro com recuperação em horas?', opts: ['S3 Standard', 'S3 Intelligent-Tiering', 'S3 Glacier Deep Archive', 'S3 One Zone-IA'], ans: 2, exp: 'S3 Glacier Deep Archive oferece o menor custo para retenção de longo prazo (7-10 anos).' },
            { q: 'Qual modelo de compra EC2 oferece até 90% de desconto para workloads tolerantes a interrupção?', opts: ['On-Demand', 'Spot Instances', 'Dedicated Hosts', 'Reserved 1-Year'], ans: 1, exp: 'Spot Instances usam capacidade ociosa com grande desconto, podendo ser interrompidas com aviso de 2 minutos.' },
            { q: 'Qual serviço AWS protege aplicações web contra SQL Injection e XSS na camada HTTP?', opts: ['AWS WAF', 'Security Groups', 'Network ACL', 'AWS KMS'], ans: 0, exp: 'AWS WAF filtra tráfego HTTP/HTTPS na camada 7 (OWASP Top 10).' },
            { q: 'O que garante que uma VPC tenha isolamento sem acesso direto à internet pública para bancos de dados?', opts: ['Internet Gateway', 'Sub-rede Privada + Route Table sem rota IGW', 'CloudFront', 'Route 53'], ans: 1, exp: 'Sub-redes privadas não possuem rota padrão para um Internet Gateway.' },
            { q: 'Qual serviço estima custos mensais antes de provisionar arquitetura na AWS?', opts: ['AWS Cost Explorer', 'AWS Pricing Calculator', 'AWS Budgets', 'AWS Trusted Advisor'], ans: 1, exp: 'AWS Pricing Calculator projeta custos antes da implantação; Cost Explorer analisa custos passados.' },
            { q: 'Qual princípio recomenda conceder apenas as permissões mínimas necessárias no IAM?', opts: ['Elasticidade', 'Princípio do Menor Privilégio', 'Alta Disponibilidade', 'Desacoplamento'], ans: 1, exp: 'Least Privilege evita exposição desnecessária caso uma credencial seja comprometida.' }
        ],
        state: { qIdx: 0, score: 0, answered: false },

        auditIam() {
            const inp = $('aws-iam-input');
            const out = $('aws-iam-result');
            if (!inp || !out) return;
            try {
                const pol = JSON.parse(inp.value);
                const stmts = Array.isArray(pol?.Statement) ? pol.Statement : (pol?.Statement ? [pol.Statement] : []);
                if (!stmts.length) throw new Error('Campo "Statement" ausente.');
                let score = 100;
                const findings = [];
                stmts.forEach((st, i) => {
                    const eff = st.Effect || 'Allow';
                    const actions = Array.isArray(st.Action) ? st.Action : (st.Action ? [st.Action] : []);
                    const resources = Array.isArray(st.Resource) ? st.Resource : (st.Resource ? [st.Resource] : []);
                    if (eff === 'Allow' && actions.some(a => a === '*' || a.endsWith(':*'))) {
                        score -= 35;
                        findings.push({ sev: 'CRÍTICO', msg: `Statement #${i + 1}: Action wildcard (${actions.join(', ')}) viola Least Privilege.` });
                    }
                    if (eff === 'Allow' && resources.includes('*')) {
                        score -= 25;
                        findings.push({ sev: 'ALTO', msg: `Statement #${i + 1}: Resource "*" concede acesso irrestrito a todos os recursos.` });
                    }
                    if (eff === 'Allow' && !st.Condition) {
                        score -= 10;
                        findings.push({ sev: 'MÉDIO', msg: `Statement #${i + 1}: Sem bloco Condition (ex: MFA ou aws:SecureTransport).` });
                    }
                    if (st.NotAction && eff === 'Allow') {
                        score -= 25;
                        findings.push({ sev: 'ALTO', msg: `Statement #${i + 1}: Allow + NotAction é arriscado quando novos serviços surgem.` });
                    }
                });
                score = Math.max(0, score);
                const cls = score >= 80 ? 'text-emerald-600 bg-emerald-500/10' : score >= 50 ? 'text-amber-600 bg-amber-500/10' : 'text-rose-600 bg-rose-500/10';
                out.innerHTML = `
                    <div class="p-3 rounded-2xl ${cls} flex items-center justify-between text-xs font-bold">
                        <span>Score Least Privilege (${stmts.length} Statement)</span>
                        <span class="text-base font-black">${score}/100</span>
                    </div>
                    ${findings.length ? findings.map(f => `<div class="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 text-xs"><strong>[${esc(f.sev)}]</strong> ${esc(f.msg)}</div>`).join('') : `<div class="p-2.5 rounded-xl bg-emerald-500/10 text-emerald-600 text-xs font-bold">Nenhum risco crítico detectado!</div>`}
                `;
            } catch (e) {
                out.innerHTML = `<div class="p-3 rounded-xl bg-rose-500/10 text-rose-500 text-xs font-mono">JSON inválido: ${esc(e.message)}</div>`;
            }
        },

        renderQuiz() {
            const box = $('aws-quiz-box');
            if (!box) return;
            const item = this.QUESTIONS[this.state.qIdx];
            box.innerHTML = `
                <div class="flex items-center justify-between text-[11px] font-bold text-slate-400">
                    <span>Questão ${this.state.qIdx + 1} de ${this.QUESTIONS.length}</span>
                    <span class="text-emerald-600">Acertos: ${this.state.score}</span>
                </div>
                <div class="text-sm font-bold leading-snug">${esc(item.q)}</div>
                <div class="space-y-1.5">
                    ${item.opts.map((opt, idx) => `<button type="button" data-aws-opt="${idx}" class="w-full text-left px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-medium transition border border-slate-200/70 dark:border-slate-700">${esc(opt)}</button>`).join('')}
                </div>
                <div id="aws-quiz-fb" class="hidden p-3 rounded-xl text-xs"></div>
            `;
            box.querySelectorAll('[data-aws-opt]').forEach(btn => {
                btn.addEventListener('click', () => {
                    if (this.state.answered) return;
                    this.state.answered = true;
                    const chosen = Number(btn.dataset.awsOpt);
                    const ok = chosen === item.ans;
                    if (ok) this.state.score++;
                    const fb = $('aws-quiz-fb');
                    if (fb) {
                        fb.className = `p-3 rounded-xl text-xs ${ok ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'bg-rose-500/10 text-rose-700 dark:text-rose-300'}`;
                        fb.innerHTML = `<strong>${ok ? 'Correto!' : 'Incorreto.'}</strong> ${esc(item.exp)} <button id="aws-next-q" type="button" class="ml-2 underline font-bold">Próxima →</button>`;
                        fb.classList.remove('hidden');
                        $('aws-next-q')?.addEventListener('click', () => {
                            this.state.answered = false;
                            if (this.state.qIdx + 1 >= this.QUESTIONS.length) {
                                toast(`Simulado concluído: ${this.state.score}/${this.QUESTIONS.length}!`, 'success');
                                this.state.qIdx = 0;
                                this.state.score = 0;
                            } else {
                                this.state.qIdx++;
                            }
                            this.renderQuiz();
                        });
                    }
                });
            });
        },

        bindEvents() {
            const inp = $('aws-iam-input');
            if (inp && !inp.value.trim()) inp.value = this.IAM_PRESETS.risky;
            $('aws-iam-audit-btn')?.addEventListener('click', () => this.auditIam());
            document.querySelectorAll('[data-aws-iam-preset]').forEach(b => {
                b.addEventListener('click', () => {
                    if (inp && this.IAM_PRESETS[b.dataset.awsIamPreset]) {
                        inp.value = this.IAM_PRESETS[b.dataset.awsIamPreset];
                        this.auditIam();
                    }
                });
            });
            this.auditIam();
            this.renderQuiz();
        }
    };

    // =================================================================
    // 5. CRON & TIMESTAMP STUDIO
    // =================================================================
    const CronStudioApp = {
        matchField(expr, val, min, max) {
            if (expr === '*' || expr === '?') return true;
            return expr.split(',').some(part => {
                if (part.startsWith('*/')) {
                    const step = Number(part.slice(2));
                    return step > 0 && val % step === 0;
                }
                if (part.includes('-')) {
                    const [a, b] = part.split('-').map(Number);
                    return val >= a && val <= b;
                }
                return Number(part) === val;
            });
        },

        computeNextRuns(exprStr, count = 8) {
            const parts = String(exprStr || '').trim().split(/\s+/);
            if (parts.length !== 5 && parts.length !== 6) return { error: 'Use 5 campos (Linux) ou 6 campos (AWS EventBridge).' };
            const [minF, hrF, domF, monF, dowF] = parts;
            const out = [];
            const cursor = new Date();
            cursor.setSeconds(0, 0);
            cursor.setMinutes(cursor.getMinutes() + 1);
            const limit = 60 * 24 * 60; // até 60 dias em incrementos de 1 min
            for (let i = 0; i < limit && out.length < count; i++) {
                if (
                    this.matchField(monF, cursor.getMonth() + 1, 1, 12) &&
                    this.matchField(domF, cursor.getDate(), 1, 31) &&
                    this.matchField(dowF, cursor.getDay(), 0, 6) &&
                    this.matchField(hrF, cursor.getHours(), 0, 23) &&
                    this.matchField(minF, cursor.getMinutes(), 0, 59)
                ) {
                    out.push(new Date(cursor));
                }
                cursor.setMinutes(cursor.getMinutes() + 1);
            }
            return { parts, runs: out };
        },

        renderCron() {
            const inp = $('cron-expr-input');
            const out = $('cron-runs-list');
            if (!inp || !out) return;
            const res = this.computeNextRuns(inp.value, 8);
            if (res.error) {
                out.innerHTML = `<div class="p-3 rounded-xl bg-rose-500/10 text-rose-500 text-xs">${esc(res.error)}</div>`;
                return;
            }
            out.innerHTML = res.runs.length
                ? res.runs.map((d, i) => `<div class="flex items-center justify-between px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 text-xs font-mono"><span>#${i + 1}</span><span>${esc(d.toLocaleString('pt-BR'))}</span><span class="text-slate-400">${esc(d.toISOString().slice(0, 16) + 'Z')}</span></div>`).join('')
                : `<div class="text-xs text-slate-400">Nenhuma execução nos próximos 60 dias.</div>`;
        },

        convertEpoch() {
            const inp = $('cron-epoch-input');
            const out = $('cron-epoch-out');
            if (!inp || !out) return;
            const raw = inp.value.trim();
            let d;
            if (/^\d+$/.test(raw)) {
                const n = Number(raw);
                d = new Date(raw.length > 11 ? n : n * 1000);
            } else {
                d = new Date(raw);
            }
            if (!d || Number.isNaN(d.getTime())) {
                out.textContent = 'Timestamp ou data inválida.';
                return;
            }
            out.textContent = `BRT: ${d.toLocaleString('pt-BR')} · UTC: ${d.toISOString()} · Unix(s): ${Math.floor(d.getTime() / 1000)}`;
        },

        bindEvents() {
            $('cron-eval-btn')?.addEventListener('click', () => this.renderCron());
            document.querySelectorAll('[data-cron-preset]').forEach(b => {
                b.addEventListener('click', () => {
                    const inp = $('cron-expr-input');
                    if (inp) { inp.value = b.dataset.cronPreset; this.renderCron(); }
                });
            });
            const ep = $('cron-epoch-input');
            if (ep && !ep.value) ep.value = String(Math.floor(Date.now() / 1000));
            $('cron-epoch-btn')?.addEventListener('click', () => this.convertEpoch());
            this.renderCron();
            this.convertEpoch();
        }
    };

    // =================================================================
    // 6. ANALISADOR DE PHISHING / CABEÇALHOS .EML
    // =================================================================
    const EmlAnalyzerApp = {
        SAMPLE_PHISH: `Return-Path: <bounce@promo-urgente.xyz>
Received: from mail-suspicious.ru (185.220.101.9) by mx.empresa.com.br with SMTP; Tue, 08 Dec 2026 14:00:00 -0300
Authentication-Results: mx.empresa.com.br; spf=fail smtp.mailfrom=promo-urgente.xyz; dkim=none; dmarc=fail
From: "Suporte Banco" <seguranca@banco-oficial.com.br>
Reply-To: coleta@evil-domain.top
Subject: URGENTE: Sua conta sera bloqueada em 2 horas

Prezado cliente, clique imediatamente em http://185.220.101.9/login-seguro para evitar bloqueio.`,

        analyze() {
            const raw = $('eml-raw-input')?.value || '';
            const out = $('eml-result-box');
            if (!out) return;
            if (!raw.trim()) { out.innerHTML = `<div class="text-xs text-slate-400">Cole um e-mail completo com cabeçalhos ou carregue um arquivo .eml.</div>`; return; }

            const splitIdx = raw.search(/\r?\n\r?\n/);
            const headerBlock = splitIdx !== -1 ? raw.slice(0, splitIdx) : raw;
            const bodyBlock = splitIdx !== -1 ? raw.slice(splitIdx) : '';
            const unfolded = headerBlock.replace(/\r?\n[ \t]+/g, ' ');
            const headers = {};
            const received = [];

            unfolded.split(/\r?\n/).forEach(line => {
                const idx = line.indexOf(':');
                if (idx <= 0) return;
                const k = line.slice(0, idx).trim().toLowerCase();
                const v = line.slice(idx + 1).trim();
                if (k === 'received') received.push(v);
                else if (!headers[k]) headers[k] = v;
            });

            const getDomain = (s) => {
                const m = String(s || '').match(/@([a-z0-9.-]+\.[a-z]{2,})/i);
                return m ? m[1].toLowerCase() : '';
            };
            const fromDom = getDomain(headers['from']);
            const retDom = getDomain(headers['return-path']);
            const replyDom = getDomain(headers['reply-to']);
            const authRes = (headers['authentication-results'] || '').toLowerCase();

            const spf = /spf=pass/.test(authRes) ? 'PASS' : /spf=(fail|softfail)/.test(authRes) ? 'FAIL' : 'N/D';
            const dkim = /dkim=pass/.test(authRes) ? 'PASS' : /dkim=(fail|none)/.test(authRes) ? 'FAIL' : 'N/D';
            const dmarc = /dmarc=pass/.test(authRes) ? 'PASS' : /dmarc=(fail|none)/.test(authRes) ? 'FAIL' : 'N/D';

            let risk = 0;
            const flags = [];
            if (spf === 'FAIL') { risk += 30; flags.push('SPF falhou'); }
            if (dkim === 'FAIL') { risk += 20; flags.push('DKIM ausente/falho'); }
            if (dmarc === 'FAIL') { risk += 25; flags.push('DMARC falhou'); }
            if (fromDom && retDom && fromDom !== retDom) { risk += 20; flags.push(`Spoofing: From (${fromDom}) ≠ Return-Path (${retDom})`); }
            if (fromDom && replyDom && fromDom !== replyDom) { risk += 15; flags.push(`Reply-To suspeito (${replyDom})`); }

            const urls = [...new Set((bodyBlock.match(/https?:\/\/[^\s"'<>]+/gi) || []))];
            urls.forEach(u => {
                if (/https?:\/\/\d{1,3}\./.test(u)) { risk += 20; flags.push(`Link para IP direto: ${u.replace(/^http/i, 'hxxp')}`); }
            });
            risk = Math.min(100, risk);

            const badge = (lbl, st) => `<span class="px-2 py-0.5 rounded-lg text-[10px] font-bold ${st === 'PASS' ? 'bg-emerald-500/15 text-emerald-600' : st === 'FAIL' ? 'bg-rose-500/15 text-rose-600' : 'bg-slate-200 dark:bg-slate-700 text-slate-500'}">${lbl}: ${st}</span>`;

            out.innerHTML = `
                <div class="p-3.5 rounded-2xl ${risk >= 50 ? 'bg-rose-500/10 text-rose-600' : 'bg-emerald-500/10 text-emerald-600'} flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
                    <span>Score de Risco Phishing: ${risk}/100</span>
                    <div class="flex gap-1.5">${badge('SPF', spf)}${badge('DKIM', dkim)}${badge('DMARC', dmarc)}</div>
                </div>
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    <div class="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70"><span class="text-slate-400">From:</span> <span class="font-mono break-all">${esc(headers['from'] || '-')}</span></div>
                    <div class="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70"><span class="text-slate-400">Return-Path:</span> <span class="font-mono break-all">${esc(headers['return-path'] || '-')}</span></div>
                </div>
                ${flags.length ? `<div class="space-y-1">${flags.map(f => `<div class="p-2 rounded-xl bg-amber-500/10 text-amber-700 dark:text-amber-300 text-xs font-semibold">⚠ ${esc(f)}</div>`).join('')}</div>` : ''}
                <div class="text-xs space-y-1">
                    <div class="font-bold text-slate-500">Saltos Received (${received.length}) &amp; URLs Defang (${urls.length})</div>
                    ${received.slice(0, 4).map((r, i) => `<div class="p-2 rounded-xl bg-slate-50 dark:bg-slate-800 font-mono text-[11px] break-all">#${i + 1}: ${esc(r)}</div>`).join('')}
                    ${urls.slice(0, 6).map(u => `<div class="p-2 rounded-xl bg-slate-50 dark:bg-slate-800 font-mono text-[11px] break-all text-sky-600">${esc(u.replace(/^http/i, 'hxxp'))}</div>`).join('')}
                </div>
            `;
        },

        bindEvents() {
            $('eml-sample-btn')?.addEventListener('click', () => {
                const inp = $('eml-raw-input');
                if (inp) { inp.value = this.SAMPLE_PHISH; this.analyze(); }
            });
            $('eml-analyze-btn')?.addEventListener('click', () => this.analyze());
            $('eml-file-input')?.addEventListener('change', async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                const inp = $('eml-raw-input');
                if (inp) { inp.value = await f.text(); this.analyze(); }
            });
        }
    };

    // =================================================================
    // 7. REGEX LAB
    // =================================================================
    const RegexLabApp = {
        PRESETS: {
            ipv4: { pat: '\\b(?:\\d{1,3}\\.){3}\\d{1,3}\\b', flags: 'g', text: 'Conexões bloqueadas de 192.168.1.50 e 45.155.205.9 para 10.0.0.1' },
            email: { pat: '[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}', flags: 'gi', text: 'Contato: suporte@societe.com.br ou admin@empresa.io' },
            sha256: { pat: '\\b[a-f0-9]{64}\\b', flags: 'gi', text: 'IOC SHA256: e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' },
            jwt: { pat: 'eyJ[A-Za-z0-9_-]+\\.eyJ[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+', flags: 'g', text: 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NSJ9.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c' }
        },

        evaluate() {
            const pat = $('rx-pattern-input')?.value || '';
            const flags = $('rx-flags-input')?.value || 'g';
            const text = $('rx-text-input')?.value || '';
            const out = $('rx-result-box');
            if (!out) return;
            if (!pat) { out.innerHTML = `<div class="text-xs text-slate-400">Informe uma expressão regular.</div>`; return; }

            try {
                const safeFlags = flags.includes('g') ? flags : flags + 'g';
                const re = new RegExp(pat, safeFlags);
                const matches = [...text.matchAll(re)];
                let highlighted = '';
                let cursor = 0;
                matches.forEach(m => {
                    const idx = m.index ?? 0;
                    if (idx < cursor) return;
                    highlighted += esc(text.slice(cursor, idx)) + `<mark class="px-1 rounded bg-amber-400/40 font-bold">${esc(m[0])}</mark>`;
                    cursor = idx + m[0].length;
                });
                highlighted += esc(text.slice(cursor));

                out.innerHTML = `
                    <div class="text-xs font-bold text-emerald-600">${matches.length} correspondência(s) encontrada(s)</div>
                    <div class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70 font-mono text-xs whitespace-pre-wrap break-all">${highlighted || '<span class="text-slate-400">(vazio)</span>'}</div>
                `;
            } catch (e) {
                out.innerHTML = `<div class="p-3 rounded-xl bg-rose-500/10 text-rose-500 text-xs font-mono">Regex inválida: ${esc(e.message)}</div>`;
            }
        },

        bindEvents() {
            const p = $('rx-pattern-input');
            const f = $('rx-flags-input');
            const t = $('rx-text-input');
            if (p && !p.value) {
                p.value = this.PRESETS.ipv4.pat;
                if (f) f.value = this.PRESETS.ipv4.flags;
                if (t) t.value = this.PRESETS.ipv4.text;
            }
            [p, f, t].forEach(el => el?.addEventListener('input', () => this.evaluate()));
            document.querySelectorAll('[data-rx-preset]').forEach(b => {
                b.addEventListener('click', () => {
                    const pr = this.PRESETS[b.dataset.rxPreset];
                    if (pr && p && f && t) {
                        p.value = pr.pat; f.value = pr.flags; t.value = pr.text;
                        this.evaluate();
                    }
                });
            });
            this.evaluate();
        }
    };

    // =================================================================
    // 8. AUDITOR DE SECURITY HEADERS
    // =================================================================
    const SecurityHeadersApp = {
        RULES: [
            { name: 'strict-transport-security', label: 'HSTS (Strict-Transport-Security)', pts: 20, rec: 'max-age=31536000; includeSubDomains; preload' },
            { name: 'content-security-policy', label: 'CSP (Content-Security-Policy)', pts: 25, rec: "default-src 'self'; object-src 'none'" },
            { name: 'x-frame-options', label: 'X-Frame-Options', pts: 15, rec: 'DENY ou SAMEORIGIN' },
            { name: 'x-content-type-options', label: 'X-Content-Type-Options', pts: 15, rec: 'nosniff' },
            { name: 'referrer-policy', label: 'Referrer-Policy', pts: 10, rec: 'strict-origin-when-cross-origin' },
            { name: 'permissions-policy', label: 'Permissions-Policy', pts: 15, rec: 'geolocation=(), microphone=(), camera=()' }
        ],
        SAMPLE_GOOD: `HTTP/2 200\nstrict-transport-security: max-age=31536000; includeSubDomains\ncontent-security-policy: default-src 'self'\nx-frame-options: DENY\nx-content-type-options: nosniff\nreferrer-policy: strict-origin-when-cross-origin\npermissions-policy: camera=(), microphone=()`,

        audit() {
            const raw = $('hdr-raw-input')?.value || '';
            const out = $('hdr-result-box');
            if (!out) return;
            const map = {};
            raw.split(/\r?\n/).forEach(line => {
                const idx = line.indexOf(':');
                if (idx > 0) map[line.slice(0, idx).trim().toLowerCase()] = line.slice(idx + 1).trim();
            });
            let score = 0;
            const rows = this.RULES.map(r => {
                const val = map[r.name];
                if (val) score += r.pts;
                return `<div class="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div><div class="font-bold">${esc(r.label)}</div><div class="text-[11px] font-mono text-slate-400">${esc(val || 'Ausente · Recomendado: ' + r.rec)}</div></div>
                    <span class="px-2 py-0.5 rounded-lg text-[10px] font-bold ${val ? 'bg-emerald-500/15 text-emerald-600' : 'bg-rose-500/15 text-rose-600'}">${val ? 'OK +' + r.pts : 'FALTANDO'}</span>
                </div>`;
            }).join('');
            const grade = score >= 90 ? 'A+' : score >= 75 ? 'B' : score >= 50 ? 'C' : 'D';
            out.innerHTML = `<div class="p-3.5 rounded-2xl ${score >= 75 ? 'bg-emerald-500/10 text-emerald-600' : 'bg-amber-500/10 text-amber-600'} flex items-center justify-between text-xs font-bold"><span>Hardening Score: ${score}/100</span><span class="text-lg font-black">Nota ${grade}</span></div>${rows}`;
        },

        bindEvents() {
            const inp = $('hdr-raw-input');
            if (inp && !inp.value.trim()) inp.value = this.SAMPLE_GOOD;
            $('hdr-audit-btn')?.addEventListener('click', () => this.audit());
            $('hdr-sample-btn')?.addEventListener('click', () => { if (inp) { inp.value = this.SAMPLE_GOOD; this.audit(); } });
            this.audit();
        }
    };

    // =================================================================
    // 9. PIX EMV BR CODE & LEITOR DE BOLETOS
    // =================================================================
    const PixBoletoApp = {
        BANKS: { '001': 'Banco do Brasil', '033': 'Santander', '104': 'Caixa Econômica', '237': 'Bradesco', '341': 'Itaú', '260': 'Nubank', '077': 'Inter', '336': 'C6 Bank', '212': 'Banco Original' },

        crc16Ccitt(str) {
            let crc = 0xffff;
            for (let i = 0; i < str.length; i++) {
                crc ^= str.charCodeAt(i) << 8;
                for (let b = 0; b < 8; b++) crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) : (crc << 1);
            }
            return (crc & 0xffff).toString(16).toUpperCase().padStart(4, '0');
        },

        parseTlv(str) {
            const res = {};
            let i = 0;
            while (i + 4 <= str.length) {
                const tag = str.slice(i, i + 2);
                const len = Number(str.slice(i + 2, i + 4));
                if (Number.isNaN(len) || i + 4 + len > str.length) break;
                res[tag] = str.slice(i + 4, i + 4 + len);
                i += 4 + len;
            }
            return res;
        },

        decodePix() {
            const raw = ($('pix-emv-input')?.value || '').trim();
            const out = $('pix-decode-result');
            if (!out) return;
            if (!raw) { out.innerHTML = `<div class="text-xs text-slate-400">Cole um código PIX Copia e Cola acima.</div>`; return; }

            const tlv = this.parseTlv(raw);
            const m26 = tlv['26'] ? this.parseTlv(tlv['26']) : {};
            const add62 = tlv['62'] ? this.parseTlv(tlv['62']) : {};
            const bodyWithoutCrc = raw.slice(0, -4);
            const expectedCrc = this.crc16Ccitt(bodyWithoutCrc);
            const actualCrc = raw.slice(-4).toUpperCase();
            const crcOk = raw.length > 8 && expectedCrc === actualCrc;

            out.innerHTML = `
                <div class="p-3 rounded-2xl ${crcOk ? 'bg-emerald-500/10 text-emerald-600' : 'bg-rose-500/10 text-rose-600'} text-xs font-bold">
                    CRC-16 EMV: ${crcOk ? 'Válido (' + actualCrc + ')' : 'Inválido (esperado ' + expectedCrc + ')'}
                </div>
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    <div class="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70"><span class="text-slate-400">Recebedor:</span> <strong>${esc(tlv['59'] || '-')}</strong></div>
                    <div class="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70"><span class="text-slate-400">Cidade:</span> <strong>${esc(tlv['60'] || '-')}</strong></div>
                    <div class="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70"><span class="text-slate-400">Chave PIX:</span> <span class="font-mono break-all">${esc(m26['01'] || '-')}</span></div>
                    <div class="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70"><span class="text-slate-400">Valor (R$):</span> <strong class="text-emerald-600">${esc(tlv['54'] || 'Livre')}</strong></div>
                    <div class="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 sm:col-span-2"><span class="text-slate-400">TXID:</span> <span class="font-mono">${esc(add62['05'] || '***')}</span></div>
                </div>
            `;
        },

        async generatePix() {
            const key = ($('pix-gen-key')?.value || '').trim();
            const name = ($('pix-gen-name')?.value || 'SOCIETE').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').slice(0, 25).toUpperCase();
            const city = ($('pix-gen-city')?.value || 'SAO PAULO').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').slice(0, 15).toUpperCase();
            const valRaw = ($('pix-gen-val')?.value || '').trim().replace(',', '.');
            const out = $('pix-gen-out');
            if (!key || !out) { toast('Informe a chave PIX.', 'warning'); return; }

            const f = (id, v) => `${id}${String(v.length).padStart(2, '0')}${v}`;
            const gui = f('00', 'br.gov.bcb.pix') + f('01', key);
            let payload = f('00', '01') + f('26', gui) + f('52', '0000') + f('53', '986');
            if (valRaw && Number(valRaw) > 0) payload += f('54', Number(valRaw).toFixed(2));
            payload += f('58', 'BR') + f('59', name || 'RECEBEDOR') + f('60', city || 'BRASIL') + f('62', f('05', 'SOCIETE')) + '6304';
            payload += this.crc16Ccitt(payload);

            out.value = payload;
            const emvInp = $('pix-emv-input');
            if (emvInp) { emvInp.value = payload; this.decodePix(); }
            toast('Código PIX EMV gerado com CRC-16 válido!', 'success');
        },

        decodeBoleto() {
            const digits = ($('bol-line-input')?.value || '').replace(/\D/g, '');
            const out = $('bol-result-box');
            if (!out) return;
            if (digits.length !== 47 && digits.length !== 48) {
                out.innerHTML = `<div class="p-3 rounded-xl bg-amber-500/10 text-amber-600 text-xs">Informe 47 dígitos (boleto bancário) ou 48 dígitos (arrecadação). Digitado: ${digits.length}.</div>`;
                return;
            }
            if (digits.length === 47) {
                const bankCode = digits.slice(0, 3);
                const fator = Number(digits.slice(33, 37));
                const valorCents = Number(digits.slice(37, 47));
                let venc = 'Sem vencimento';
                if (fator > 0) {
                    const base = fator >= 1000 && new Date().getFullYear() >= 2025 ? new Date(Date.UTC(2025, 1, 22)) : new Date(Date.UTC(1997, 9, 7));
                    const offset = base.getUTCFullYear() === 2025 ? fator - 1000 : fator;
                    base.setUTCDate(base.getUTCDate() + offset);
                    venc = base.toISOString().slice(0, 10);
                }
                out.innerHTML = `
                    <div class="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                        <div class="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70"><span class="text-slate-400 block">Banco</span><strong>${esc(bankCode)} · ${esc(this.BANKS[bankCode] || 'Instituição Bancária')}</strong></div>
                        <div class="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70"><span class="text-slate-400 block">Vencimento</span><strong class="font-mono">${esc(venc)}</strong></div>
                        <div class="p-3 rounded-xl bg-emerald-500/10 text-emerald-600"><span class="text-emerald-600/80 block">Valor</span><strong class="text-base">R$ ${(valorCents / 100).toFixed(2)}</strong></div>
                    </div>
                `;
            } else {
                const valorCents = Number(digits.slice(4, 15).replace(/\D/g, ''));
                out.innerHTML = `<div class="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 text-xs">Arrecadação/Concessionária · Valor aproximado: <strong>R$ ${(valorCents / 100).toFixed(2)}</strong></div>`;
            }
        },

        bindEvents() {
            $('pix-decode-btn')?.addEventListener('click', () => this.decodePix());
            $('pix-gen-btn')?.addEventListener('click', () => this.generatePix());
            $('bol-decode-btn')?.addEventListener('click', () => this.decodeBoleto());
        }
    };

    // =================================================================
    // 10. BRASIL UTILIDADES (CEP, FIPE, FERIADOS & DDD VIA BRASILAPI)
    // =================================================================
    const BrasilUtilsApp = {
        async lookupCep() {
            const cep = ($('bru-cep-inp')?.value || '').replace(/\D/g, '');
            const out = $('bru-result-box');
            if (!out || cep.length !== 8) { toast('Digite um CEP válido com 8 dígitos.', 'warning'); return; }
            out.innerHTML = `<div class="text-xs text-slate-400">Consultando CEP...</div>`;
            try {
                const d = await (await fetch(`https://brasilapi.com.br/api/cep/v2/${cep}`)).json();
                if (d.errors) throw new Error('CEP não encontrado');
                out.innerHTML = `<div class="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/70 text-xs space-y-1">
                    <div class="font-extrabold text-sm text-emerald-600">${esc(d.street || 'Logradouro')} · ${esc(d.neighborhood || '')}</div>
                    <div>${esc(d.city)} / ${esc(d.state)} · CEP <span class="font-mono">${esc(d.cep)}</span></div>
                </div>`;
            } catch (_) { out.innerHTML = `<div class="text-xs text-rose-500">CEP não encontrado na BrasilAPI.</div>`; }
        },

        async lookupHolidays() {
            const yr = Number($('bru-year-inp')?.value || new Date().getFullYear());
            const out = $('bru-result-box');
            if (!out) return;
            out.innerHTML = `<div class="text-xs text-slate-400">Carregando feriados ${yr}...</div>`;
            try {
                const list = await (await fetch(`https://brasilapi.com.br/api/feriados/v1/${yr}`)).json();
                out.innerHTML = `<div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-64 overflow-y-auto">${list.map(h => `<div class="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 flex justify-between text-xs"><span class="font-bold">${esc(h.name)}</span><span class="font-mono text-slate-400">${esc(h.date)}</span></div>`).join('')}</div>`;
            } catch (_) { out.innerHTML = `<div class="text-xs text-rose-500">Erro ao consultar feriados.</div>`; }
        },

        async lookupDdd() {
            const ddd = ($('bru-ddd-inp')?.value || '').replace(/\D/g, '').slice(0, 2);
            const out = $('bru-result-box');
            if (!out || ddd.length !== 2) { toast('Digite um DDD com 2 dígitos.', 'warning'); return; }
            out.innerHTML = `<div class="text-xs text-slate-400">Consultando DDD ${ddd}...</div>`;
            try {
                const d = await (await fetch(`https://brasilapi.com.br/api/ddd/v1/${ddd}`)).json();
                if (!d.cities) throw new Error('DDD inválido');
                out.innerHTML = `<div class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70 text-xs space-y-2"><div class="font-bold text-emerald-600">Estado: ${esc(d.state)} (${d.cities.length} cidades)</div><div class="text-[11px] text-slate-500 max-h-40 overflow-y-auto">${esc(d.cities.join(', '))}</div></div>`;
            } catch (_) { out.innerHTML = `<div class="text-xs text-rose-500">DDD não encontrado.</div>`; }
        },

        async lookupFipe() {
            const tipo = $('bru-fipe-tipo')?.value || 'carros';
            const out = $('bru-result-box');
            if (!out) return;
            out.innerHTML = `<div class="text-xs text-slate-400">Consultando marcas FIPE (${tipo})...</div>`;
            try {
                const list = await (await fetch(`https://brasilapi.com.br/api/fipe/marcas/v1/${tipo}`)).json();
                out.innerHTML = `<div class="flex flex-wrap gap-1.5 max-h-60 overflow-y-auto">${(Array.isArray(list) ? list.slice(0, 48) : []).map(m => `<span class="px-2.5 py-1 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold">${esc(m.nome)} <span class="text-[10px] text-slate-400">#${esc(m.valor)}</span></span>`).join('')}</div>`;
            } catch (_) { out.innerHTML = `<div class="text-xs text-rose-500">Erro ao consultar FIPE.</div>`; }
        },

        bindEvents() {
            $('bru-cep-btn')?.addEventListener('click', () => this.lookupCep());
            $('bru-hol-btn')?.addEventListener('click', () => this.lookupHolidays());
            $('bru-ddd-btn')?.addEventListener('click', () => this.lookupDdd());
            $('bru-fipe-btn')?.addEventListener('click', () => this.lookupFipe());
        }
    };

    window.DiagramasApp = DiagramasApp;
    window.WhiteboardApp = WhiteboardApp;
    window.PomodoroApp = PomodoroApp;
    window.AwsLabApp = AwsLabApp;
    window.CronStudioApp = CronStudioApp;
    window.EmlAnalyzerApp = EmlAnalyzerApp;
    window.RegexLabApp = RegexLabApp;
    window.SecurityHeadersApp = SecurityHeadersApp;
    window.PixBoletoApp = PixBoletoApp;
    window.BrasilUtilsApp = BrasilUtilsApp;

    document.addEventListener('DOMContentLoaded', () => {
        DiagramasApp.bindEvents();
        WhiteboardApp.bindEvents();
        PomodoroApp.bindEvents();
        AwsLabApp.bindEvents();
        CronStudioApp.bindEvents();
        EmlAnalyzerApp.bindEvents();
        RegexLabApp.bindEvents();
        SecurityHeadersApp.bindEvents();
        PixBoletoApp.bindEvents();
        BrasilUtilsApp.bindEvents();
    });
})();
