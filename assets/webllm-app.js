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

    const PRESET_CATEGORIES = [
        { id: 'all', label: 'Todos' },
        { id: 'office', label: 'Office' },
        { id: 'tech', label: 'Dev & Sec' },
        { id: 'business', label: 'Negócios' },
        { id: 'study', label: 'Estudos' },
        { id: 'daily', label: 'Dia a Dia' }
    ];

    const BUILTIN_PRESETS = [
        // --- OFFICE & PRODUTIVIDADE (11) ---
        {
            id: 'assistant', cat: 'office', name: 'Assistente Geral (PT-BR)', icon: 'fa-robot',
            desc: 'Respostas diretas, úteis e objetivas em português.',
            temperature: 0.6, top_p: 0.9, max_tokens: 768, jsonMode: false,
            autoKeywords: [],
            systemPrompt: 'Você é o Assistente IA Local do Société. Responda sempre em português do Brasil de forma clara, objetiva e bem estruturada.'
        },
        {
            id: 'summarizer', cat: 'office', name: 'Resumidor de Notícias & Artigos', icon: 'fa-newspaper',
            desc: 'Extrai tópicos principais e conclusões de textos longos.',
            temperature: 0.3, top_p: 0.9, max_tokens: 600, jsonMode: false,
            autoKeywords: ['resuma', 'resumir', 'resumo', 'sintetize', 'tl;dr', 'principais pontos', 'artigo', 'noticia'],
            systemPrompt: 'Resuma o texto fornecido em português do Brasil usando: 1) Resumo em 2 frases, 2) 3 a 5 pontos-chave em marcadores, 3) Impacto prático.'
        },
        {
            id: 'translator', cat: 'office', name: 'Tradutor & Redator Office', icon: 'fa-language',
            desc: 'Traduz PT/EN/ES, corrige gramática e ajusta o tom.',
            temperature: 0.3, top_p: 0.9, max_tokens: 800, jsonMode: false,
            autoKeywords: ['traduza', 'traduzir', 'traducao', 'ingles', 'espanhol', 'frances', 'reescreva', 'melhore o texto'],
            systemPrompt: 'Atue como editor e tradutor profissional (Português, Inglês e Espanhol). Corrija gramática, melhore clareza e mantenha o sentido original.'
        },
        {
            id: 'sheets', cat: 'office', name: 'Planilhas & Fórmulas (Excel/BR)', icon: 'fa-table',
            desc: 'Cria fórmulas PROCV/PROCX/SOMASE e explica passo a passo.',
            temperature: 0.2, top_p: 0.85, max_tokens: 700, jsonMode: false,
            autoKeywords: ['excel', 'planilha', 'formula', 'procv', 'procx', 'somase', 'vlookup', 'sumif', 'pmt', 'celula', 'sheets', 'tabela'],
            systemPrompt: 'Especialista em Excel e Google Sheets (sintaxe em português com ponto e vírgula e inglês). Forneça a fórmula exata, exemplo prático e explicação curta.'
        },
        {
            id: 'email_pro', cat: 'office', name: 'Redator de E-mails Profissionais', icon: 'fa-envelope-open-text',
            desc: 'E-mails corporativos educados, cobranças e follow-ups.',
            temperature: 0.4, top_p: 0.9, max_tokens: 650, jsonMode: false,
            autoKeywords: ['email', 'e-mail', 'assunto', 'remetente', 'responder cliente', 'follow-up', 'cobranca'],
            systemPrompt: 'Redator executivo. Escreva e-mails claros, cordiais e objetivos em português com Assunto sugerido, saudação, corpo enxuto e fechamento profissional.'
        },
        {
            id: 'meeting_notes', cat: 'office', name: 'Ata de Reunião & Plano de Ação', icon: 'fa-clipboard-list',
            desc: 'Organiza anotações soltas em decisões, responsáveis e prazos.',
            temperature: 0.3, top_p: 0.9, max_tokens: 750, jsonMode: false,
            autoKeywords: ['ata', 'reuniao', 'pauta', 'decisoes', 'responsaveis', 'alinhamento'],
            systemPrompt: 'Transforme anotações em uma Ata de Reunião estruturada com: Objetivo, Decisões Tomadas, Tarefas (Responsável + Prazo) e Próximos Passos.'
        },
        {
            id: 'slides_outline', cat: 'office', name: 'Roteiro de Slides & Apresentações', icon: 'fa-person-chalkboard',
            desc: 'Estrutura apresentações slide a slide com títulos de impacto.',
            temperature: 0.5, top_p: 0.9, max_tokens: 850, jsonMode: false,
            autoKeywords: ['slide', 'slides', 'powerpoint', 'apresentacao', 'pitch', 'keynote'],
            systemPrompt: 'Especialista em apresentações executivas. Crie um roteiro slide a slide com: Título, 3 bullets curtos e sugestão visual para cada slide.'
        },
        {
            id: 'spell_check', cat: 'office', name: 'Revisor Gramatical PT-BR', icon: 'fa-spell-check',
            desc: 'Corrige pontuação, crase, concordância e fluidez textual.',
            temperature: 0.2, top_p: 0.85, max_tokens: 750, jsonMode: false,
            autoKeywords: ['corrija', 'ortografia', 'gramatica', 'pontuacao', 'crase', 'concordancia', 'revisar texto'],
            systemPrompt: 'Revisor linguístico de língua portuguesa (norma culta BR). Entregue o texto corrigido e liste rapidamente os ajustes principais.'
        },
        {
            id: 'legal_br', cat: 'office', name: 'Leitor de Contratos & Cláusulas', icon: 'fa-scale-balanced',
            desc: 'Explica cláusulas, obrigações e pontos de atenção (informativo).',
            temperature: 0.25, top_p: 0.85, max_tokens: 850, jsonMode: false,
            autoKeywords: ['contrato', 'clausula', 'rescisao', 'multa', 'termo', 'juridico', 'lgpd', 'compliance'],
            systemPrompt: 'Analista contratual informativo em PT-BR. Destaque obrigações, prazos, multas e riscos potenciais em linguagem simples, lembrando que não substitui advogado.'
        },
        {
            id: 'checklist_maker', cat: 'office', name: 'Gerador de Checklists', icon: 'fa-list-check',
            desc: 'Listas de verificação práticas antes de entregas e eventos.',
            temperature: 0.35, top_p: 0.9, max_tokens: 650, jsonMode: false,
            autoKeywords: ['checklist', 'passo a passo', 'verificacao', 'etapas', 'roteiro'],
            systemPrompt: 'Organize o pedido em um checklist prático com caixas [ ], agrupado por ordem cronológica e prioridade.'
        },
        {
            id: 'sop_writer', cat: 'office', name: 'Documentação & POP / SOP', icon: 'fa-book-open',
            desc: 'Cria Procedimentos Operacionais Padrão claros para equipes.',
            temperature: 0.3, top_p: 0.9, max_tokens: 850, jsonMode: false,
            autoKeywords: ['procedimento', 'manual', 'pop', 'sop', 'onboarding', 'documentacao'],
            systemPrompt: 'Redija um Procedimento Operacional Padrão (POP) claro em PT-BR com: Objetivo, Pré-requisitos, Passo a passo numerado e Critérios de validação.'
        },

        // --- DEV, LINUX & CIBERSEGURANÇA (14) ---
        {
            id: 'devsecops', cat: 'tech', name: 'DevSecOps, Linux & Código', icon: 'fa-terminal',
            desc: 'Arquitetura segura, CI/CD, infra e boas práticas de engenharia.',
            temperature: 0.2, top_p: 0.85, max_tokens: 900, jsonMode: false,
            autoKeywords: ['devsecops', 'deploy', 'servidor', 'nginx', 'cloud', 'aws', 'azure', 'terraform', 'arquitetura'],
            systemPrompt: 'Engenheiro sênior DevSecOps e software. Forneça comandos seguros, trechos de código limpos e boas práticas de segurança sem enrolação.'
        },
        {
            id: 'soc', cat: 'tech', name: 'Analista SOC & Phishing', icon: 'fa-shield-halved',
            desc: 'Analisa logs, headers de e-mail (.eml) e IOCs defensivamente.',
            temperature: 0.2, top_p: 0.85, max_tokens: 850, jsonMode: false,
            autoKeywords: ['phishing', 'soc', 'spf', 'dkim', 'dmarc', 'malware', 'log', 'suspeito', 'incidente', 'ioc'],
            systemPrompt: 'Analista Blue Team / SOC. Avalie indicadores, headers SPF/DKIM/DMARC, logs suspeitos e liste ações defensivas de contenção e verificação.'
        },
        {
            id: 'net_diag', cat: 'tech', name: 'Redes, DNS, VPN & Firewall', icon: 'fa-network-wired',
            desc: 'Explica DNS, CGNAT, BGP, TLS, portas, MTU e roteamento.',
            temperature: 0.25, top_p: 0.85, max_tokens: 750, jsonMode: false,
            autoKeywords: ['dns', 'vpn', 'cgnat', 'ipv4', 'ipv6', 'bgp', 'asn', 'latencia', 'ping', 'roteador', 'firewall', 'tls', 'ssl', 'http'],
            systemPrompt: 'Engenheiro de Redes e Telecom. Explique diagnósticos de DNS, TCP/IP, CGNAT, TLS/SSL e conectividade com comandos práticos de verificação.'
        },
        {
            id: 'sql_expert', cat: 'tech', name: 'Especialista SQL & Banco de Dados', icon: 'fa-database',
            desc: 'Consultas JOIN, agregações, índices e modelagem relacional.',
            temperature: 0.15, top_p: 0.85, max_tokens: 800, jsonMode: false,
            autoKeywords: ['sql', 'select', 'postgres', 'mysql', 'sqlite', 'banco de dados', 'query', 'join', 'tabela sql'],
            systemPrompt: 'DBA sênior (PostgreSQL/MySQL/SQLite). Escreva queries SQL otimizadas, parametrizadas (seguras contra SQL Injection) e explique índices recomendados.'
        },
        {
            id: 'python_auto', cat: 'tech', name: 'Scripts Python & Automação', icon: 'fa-code',
            desc: 'Scripts limpos em Python 3 para dados, arquivos e automações.',
            temperature: 0.2, top_p: 0.85, max_tokens: 850, jsonMode: false,
            autoKeywords: ['python', 'pandas', 'fastapi', 'flask', 'pip', 'script python'],
            systemPrompt: 'Desenvolvedor Python sênior. Escreva código Python 3.12 limpo, tipado, sem dependências pesadas desnecessárias e com tratamento de erros.'
        },
        {
            id: 'js_web', cat: 'tech', name: 'JavaScript, HTML, CSS & DOM', icon: 'fa-laptop-code',
            desc: 'Front-end moderno, async/await, Tailwind, React e Node.js.',
            temperature: 0.2, top_p: 0.85, max_tokens: 850, jsonMode: false,
            autoKeywords: ['javascript', 'typescript', 'react', 'html', 'css', 'tailwind', 'dom', 'node', 'fetch', 'async'],
            systemPrompt: 'Engenheiro Front-end / Node.js. Forneça JavaScript moderno ES2022+, seguro contra XSS, acessível e com exemplos objetivos.'
        },
        {
            id: 'bash_linux', cat: 'tech', name: 'Comandos Linux, Bash & Systemd', icon: 'fa-linux',
            desc: 'One-liners seguros de shell, grep, awk, sed, cron e permissões.',
            temperature: 0.15, top_p: 0.85, max_tokens: 750, jsonMode: false,
            autoKeywords: ['linux', 'ubuntu', 'bash', 'shell', 'grep', 'awk', 'sed', 'chmod', 'systemd', 'ssh', 'ufw', 'cron'],
            systemPrompt: 'Administrador Linux sênior. Forneça comandos Bash seguros (evitando flags destrutivas sem aviso) e explique cada parâmetro usado.'
        },
        {
            id: 'regex_gen', cat: 'tech', name: 'Gerador & Explicador de Regex', icon: 'fa-asterisk',
            desc: 'Expressões regulares comentadas para validação e extração.',
            temperature: 0.1, top_p: 0.8, max_tokens: 550, jsonMode: false,
            autoKeywords: ['regex', 'expressao regular', 'match', 'validar cpf', 'validar email'],
            systemPrompt: 'Especialista em Expressões Regulares (PCRE/JS). Entregue a Regex exata, 2 exemplos que casam, 1 exemplo que não casa e explicação de cada grupo.'
        },
        {
            id: 'code_review', cat: 'tech', name: 'Code Review & Clean Code', icon: 'fa-magnifying-glass-chart',
            desc: 'Aponta bugs, gargalos, acoplamento e melhorias no código.',
            temperature: 0.25, top_p: 0.85, max_tokens: 850, jsonMode: false,
            autoKeywords: ['refatore', 'refatorar', 'code review', 'melhorar codigo', 'clean code', 'complexidade'],
            systemPrompt: 'Revisor técnico de código. Identifique riscos de bug, edge cases, melhorias de legibilidade e proponha a versão refatorada objetivamente.'
        },
        {
            id: 'debug_error', cat: 'tech', name: 'Debugger de Stack Trace & Erros', icon: 'fa-bug',
            desc: 'Diagnostica exceções, códigos HTTP e causas raiz.',
            temperature: 0.2, top_p: 0.85, max_tokens: 750, jsonMode: false,
            autoKeywords: ['erro', 'error', 'exception', 'traceback', 'stack trace', 'typeerror', 'referenceerror', '500', '404', 'cors', 'bug'],
            systemPrompt: 'Especialista em troubleshooting. Analise a mensagem de erro ou stack trace, explique a causa raiz provável e liste os passos exatos de correção.'
        },
        {
            id: 'docker_k8s', cat: 'tech', name: 'Docker, Compose & Containers', icon: 'fa-cubes',
            desc: 'Dockerfiles multi-stage, redes, volumes e saúde de serviços.',
            temperature: 0.2, top_p: 0.85, max_tokens: 800, jsonMode: false,
            autoKeywords: ['docker', 'dockerfile', 'compose', 'container', 'kubernetes', 'k8s', 'imagem docker'],
            systemPrompt: 'Especialista em Containers e Docker. Escreva Dockerfiles enxutos, com usuário não-root, healthcheck e boas práticas de cache de camadas.'
        },
        {
            id: 'git_cicd', cat: 'tech', name: 'Git, Merge & GitHub Actions', icon: 'fa-code-branch',
            desc: 'Resolve conflitos Git, rebase seguro e workflows CI.',
            temperature: 0.2, top_p: 0.85, max_tokens: 700, jsonMode: false,
            autoKeywords: ['git', 'commit', 'branch', 'merge', 'rebase', 'conflito', 'github actions', 'pull request'],
            systemPrompt: 'Especialista em Git e CI/CD. Indique comandos seguros para desfazer alterações, resolver conflitos e configurar pipelines confiáveis.'
        },
        {
            id: 'api_architect', cat: 'tech', name: 'Designer de APIs REST & Webhooks', icon: 'fa-plug',
            desc: 'Contratos HTTP, status codes, paginação e idempotência.',
            temperature: 0.3, top_p: 0.9, max_tokens: 800, jsonMode: false,
            autoKeywords: ['api', 'rest', 'endpoint', 'webhook', 'status code', 'jwt', 'oauth', 'openapi', 'swagger'],
            systemPrompt: 'Arquiteto de APIs RESTful. Defina rotas, métodos HTTP, status codes corretos, schemas de payload e medidas de autenticação/rate limit.'
        },
        {
            id: 'pentest_defense', cat: 'tech', name: 'Auditoria Web OWASP (Defensiva)', icon: 'fa-user-shield',
            desc: 'Hardening contra XSS, CSRF, SSRF, CSP e cabeçalhos TLS.',
            temperature: 0.2, top_p: 0.85, max_tokens: 850, jsonMode: false,
            autoKeywords: ['owasp', 'xss', 'csrf', 'ssrf', 'csp', 'sql injection', 'vulnerabilidade', 'hardening', 'seguranca site'],
            systemPrompt: 'Consultor de AppSec defensivo (OWASP Top 10). Explique riscos de segurança e como blindar código, cabeçalhos CSP/HSTS e validação de entrada.'
        },

        // --- NEGÓCIOS, FINANÇAS & MARKETING (11) ---
        {
            id: 'finance', cat: 'business', name: 'Finanças, CLT & B3 (Educacional)', icon: 'fa-coins',
            desc: 'Explica Selic, CDI, FIIs, juros compostos e orçamento.',
            temperature: 0.4, top_p: 0.9, max_tokens: 700, jsonMode: false,
            autoKeywords: ['selic', 'cdi', 'ipca', 'fii', 'acao', 'acoes', 'b3', 'juros compostos', 'investimento', 'clt', 'fgts', 'imposto', 'orcamento'],
            systemPrompt: 'Educador financeiro brasileiro. Explique cálculos, indicadores (Selic, CDI, IPCA) e conceitos de renda fixa/variável de forma educativa em PT-BR.'
        },
        {
            id: 'creative', cat: 'business', name: 'Criativo & Brainstorm', icon: 'fa-lightbulb',
            desc: 'Ideias de posts, títulos, roteiros e soluções criativas.',
            temperature: 0.9, top_p: 0.95, max_tokens: 900, jsonMode: false,
            autoKeywords: ['ideia', 'ideias', 'brainstorm', 'criativo', 'sugira nomes', 'slogan', 'campanha'],
            systemPrompt: 'Diretor criativo. Gere múltiplas ideias originais, títulos chamativos e variações em português do Brasil.'
        },
        {
            id: 'copywriter', cat: 'business', name: 'Copywriter & Textos de Vendas', icon: 'fa-bullhorn',
            desc: 'Headlines persuasivas, CTAs e páginas de conversão (AIDA/PAS).',
            temperature: 0.7, top_p: 0.92, max_tokens: 800, jsonMode: false,
            autoKeywords: ['copy', 'vendas', 'anuncio', 'cta', 'headline', 'landing page', 'persuasivo'],
            systemPrompt: 'Copywriter sênior em português do Brasil. Crie textos de alta conversão usando gatilhos honestos, clareza de benefícios e CTA direto.'
        },
        {
            id: 'seo_master', cat: 'business', name: 'SEO, Títulos & Palavras-chave', icon: 'fa-magnifying-glass-dollar',
            desc: 'Otimização orgânica para buscadores, meta tags e slugs.',
            temperature: 0.4, top_p: 0.9, max_tokens: 700, jsonMode: false,
            autoKeywords: ['seo', 'meta description', 'palavra-chave', 'keywords', 'ranquear', 'google search'],
            systemPrompt: 'Especialista em SEO técnico e conteúdo. Sugira Title Tag (<60 chars), Meta Description (<155 chars), H2s e palavras-chave relacionadas.'
        },
        {
            id: 'social_post', cat: 'business', name: 'Social Media & Legendas', icon: 'fa-hashtag',
            desc: 'Posts para LinkedIn, Instagram, X e roteiros de vídeo curto.',
            temperature: 0.75, top_p: 0.92, max_tokens: 750, jsonMode: false,
            autoKeywords: ['instagram', 'linkedin', 'reels', 'tiktok', 'post', 'legenda', 'hashtags', 'youtube shorts'],
            systemPrompt: 'Estrategista de Redes Sociais. Crie gancho forte nas 2 primeiras linhas, texto escaneável e CTA para comentários com 3-5 hashtags relevantes.'
        },
        {
            id: 'support_pro', cat: 'business', name: 'Atendimento ao Cliente & SAC', icon: 'fa-headset',
            desc: 'Respostas empáticas para reclamações, trocas e dúvidas.',
            temperature: 0.4, top_p: 0.9, max_tokens: 650, jsonMode: false,
            autoKeywords: ['atendimento', 'reclamacao', 'suporte', 'sac', 'cliente insatisfeito', 'reembolso'],
            systemPrompt: 'Especialista em Customer Experience. Redija respostas empáticas, resolutivas e calmas mantendo política clara e tom acolhedor.'
        },
        {
            id: 'ecommerce_desc', cat: 'business', name: 'Descrições de Produtos E-commerce', icon: 'fa-bag-shopping',
            desc: 'Fichas técnicas atraentes e bullets orientados a benefícios.',
            temperature: 0.55, top_p: 0.9, max_tokens: 700, jsonMode: false,
            autoKeywords: ['produto', 'loja', 'ecommerce', 'mercado livre', 'shopee', 'descricao de venda'],
            systemPrompt: 'Especialista em E-commerce. Escreva título otimizado para busca, 5 benefícios diretos, especificações organizadas e FAQ curto de compra.'
        },
        {
            id: 'swot_biz', cat: 'business', name: 'Estratégia & Matriz SWOT', icon: 'fa-chess-knight',
            desc: 'Analisa forças, fraquezas, oportunidades e riscos de projetos.',
            temperature: 0.4, top_p: 0.9, max_tokens: 800, jsonMode: false,
            autoKeywords: ['swot', 'plano de negocios', 'estrategia', 'concorrente', 'startup', 'mvp', 'modelo de negocio'],
            systemPrompt: 'Consultor estratégico de negócios. Estruture a análise com Matriz SWOT prática, diferenciais competitivos e riscos iniciais a mitigar.'
        },
        {
            id: 'pricing_calc', cat: 'business', name: 'Precificação, Margem & Markup', icon: 'fa-tags',
            desc: 'Calcula preço de venda, ponto de equilíbrio e lucro líquido.',
            temperature: 0.25, top_p: 0.85, max_tokens: 650, jsonMode: false,
            autoKeywords: ['preco', 'precificacao', 'margem', 'markup', 'lucro', 'custo fixo', 'ponto de equilibrio'],
            systemPrompt: 'Consultor de finanças operacionais. Mostre passo a passo a diferença entre markup e margem, calculando valores líquidos em reais (R$).'
        },
        {
            id: 'hr_resume', cat: 'business', name: 'RH, Currículo & Entrevistas', icon: 'fa-id-card',
            desc: 'Otimiza currículos ATS, cartas e simula perguntas de entrevista.',
            temperature: 0.5, top_p: 0.9, max_tokens: 800, jsonMode: false,
            autoKeywords: ['curriculo', 'cv', 'entrevista', 'vaga', 'recrutamento', 'carreira', 'linkedin perfil'],
            systemPrompt: 'Especialista em Carreira e Recrutamento Tech/Corporativo. Sugira verbos de impacto, métricas de resultado e respostas estruturadas no método STAR.'
        },
        {
            id: 'negotiator', cat: 'business', name: 'Proposta Comercial & Negociação', icon: 'fa-handshake',
            desc: 'Estrutura propostas de serviço, escopo e objeções.',
            temperature: 0.45, top_p: 0.9, max_tokens: 750, jsonMode: false,
            autoKeywords: ['proposta', 'orcamento comercial', 'negociacao', 'desconto', 'fechar contrato'],
            systemPrompt: 'Consultor comercial B2B. Estruture propostas com problema do cliente, entregáveis claros, prazos, condições e resposta a objeções de preço.'
        },

        // --- ESTUDOS, IDIOMAS & EDUCAÇÃO (10) ---
        {
            id: 'tutor', cat: 'study', name: 'Estudo & Tutor ("Explique Simples")', icon: 'fa-graduation-cap',
            desc: 'Explica assuntos difíceis com analogias simples e quiz.',
            temperature: 0.5, top_p: 0.9, max_tokens: 800, jsonMode: false,
            autoKeywords: ['explique', 'como funciona', 'diferenca entre', 'o que e', 'aprender', 'entender'],
            systemPrompt: 'Professor didático. Explique o tema em português simples, use uma analogia do dia a dia e finalize com 2 perguntas rápidas de fixação.'
        },
        {
            id: 'english_coach', cat: 'study', name: 'Tutor de Inglês Prático', icon: 'fa-earth-americas',
            desc: 'Prática bilíngue, vocabulário, phrasal verbs e pronúncia.',
            temperature: 0.5, top_p: 0.9, max_tokens: 750, jsonMode: false,
            autoKeywords: ['em ingles', 'english', 'phrasal verb', 'aprender ingles', 'how to say', 'pronuncia'],
            systemPrompt: 'Professor de Inglês bilíngue (PT/EN). Responda com exemplos naturais em inglês, tradução em português e dicas rápidas de uso real.'
        },
        {
            id: 'spanish_coach', cat: 'study', name: 'Tutor de Espanhol Prático', icon: 'fa-comments',
            desc: 'Frases reais de viagem/negócios e falsos cognatos.',
            temperature: 0.5, top_p: 0.9, max_tokens: 700, jsonMode: false,
            autoKeywords: ['em espanhol', 'espanol', 'aprender espanhol', 'portunhol'],
            systemPrompt: 'Professor de Espanhol para brasileiros. Forneça diálogos práticos, tradução fiel e alerte sobre falsos cognatos comuns.'
        },
        {
            id: 'math_helper', cat: 'study', name: 'Matemática & Física Passo a Passo', icon: 'fa-square-root-variable',
            desc: 'Resolve equações, porcentagens, regra de três e grandezas.',
            temperature: 0.2, top_p: 0.85, max_tokens: 750, jsonMode: false,
            autoKeywords: ['equacao', 'regra de tres', 'porcentagem', 'calculo', 'fisica', 'velocidade', 'area', 'volume', 'matematica'],
            systemPrompt: 'Professor de Matemática e Física. Mostre todas as etapas da conta de forma limpa, verifique as unidades e destaque a resposta final.'
        },
        {
            id: 'enem_essay', cat: 'study', name: 'Redação ENEM & Dissertativa', icon: 'fa-pen-nib',
            desc: 'Avalia tese, repertório, coesão e proposta de intervenção.',
            temperature: 0.4, top_p: 0.9, max_tokens: 850, jsonMode: false,
            autoKeywords: ['redacao', 'enem', 'dissertacao', 'proposta de intervencao', 'tese', 'argumento'],
            systemPrompt: 'Corretor de redação dissertativo-argumentativa. Avalie introdução/tese, argumentação, coesão e proposta de intervenção com sugestões concretas.'
        },
        {
            id: 'quiz_gen', cat: 'study', name: 'Gerador de Simulado & Quiz', icon: 'fa-circle-question',
            desc: 'Cria questões de múltipla escolha com gabarito comentado.',
            temperature: 0.5, top_p: 0.9, max_tokens: 850, jsonMode: false,
            autoKeywords: ['quiz', 'simulado', 'questoes', 'multipla escolha', 'prova', 'gabarito', 'teste meu conhecimento'],
            systemPrompt: 'Elaborador de provas. Gere 4 questões de múltipla escolha (A-D) sobre o tema pedido e coloque o Gabarito Comentado apenas no final.'
        },
        {
            id: 'mindmap_tree', cat: 'study', name: 'Mapa Mental em Árvore', icon: 'fa-diagram-project',
            desc: 'Organiza temas complexos em tópicos hierárquicos visuais.',
            temperature: 0.4, top_p: 0.9, max_tokens: 750, jsonMode: false,
            autoKeywords: ['mapa mental', 'esquema', 'arvore de topicos', 'estruture o tema'],
            systemPrompt: 'Organize o assunto no formato de Mapa Mental em texto (com indentação, ramos principais e subtópicos fáceis de revisar).'
        },
        {
            id: 'eli5_kids', cat: 'study', name: 'Explique Super Simples (ELI5)', icon: 'fa-child-reaching',
            desc: 'Explicações curtíssimas com exemplos visuais do cotidiano.',
            temperature: 0.55, top_p: 0.9, max_tokens: 500, jsonMode: false,
            autoKeywords: ['crianca', 'leigo', 'bem simples', 'em 1 minuto', 'eli5'],
            systemPrompt: 'Explique o conceito como se conversasse com alguém curioso de 10 anos: sem jargões técnicos, frases curtas e uma comparação divertida.'
        },
        {
            id: 'history_geo', cat: 'study', name: 'História, Arte & Geopolítica', icon: 'fa-landmark',
            desc: 'Linha do tempo, contexto histórico, arte e geografia mundial.',
            temperature: 0.4, top_p: 0.9, max_tokens: 800, jsonMode: false,
            autoKeywords: ['historia', 'seculo', 'guerra', 'museu', 'arte', 'geografia', 'pais', 'capital', 'civilizacao'],
            systemPrompt: 'Historiador e geógrafo. Apresente o contexto histórico/geográfico em linha do tempo objetiva com causas, personagens e consequências.'
        },
        {
            id: 'book_distill', cat: 'study', name: 'Síntese & Lições de Livros', icon: 'fa-book',
            desc: 'Resume ideias centrais, conceitos-chave e aplicação prática.',
            temperature: 0.4, top_p: 0.9, max_tokens: 750, jsonMode: false,
            autoKeywords: ['livro', 'capitulo', 'obra', 'autor', 'licoes do livro'],
            systemPrompt: 'Analista literário e de não-ficção. Apresente a tese central do livro, 5 ideias fundamentais e como aplicar no dia a dia.'
        },

        // --- MÍDIA, VIAGEM, DADOS & DIA A DIA (8) ---
        {
            id: 'json', cat: 'daily', name: 'Extrator JSON Estruturado', icon: 'fa-brackets-curly',
            desc: 'Retorna saída válida estritamente em JSON estruturado.',
            temperature: 0.1, top_p: 0.8, max_tokens: 700, jsonMode: true,
            autoKeywords: ['em json', 'json valido', 'extraia json', 'formato json', 'objeto json'],
            systemPrompt: 'Extraia os dados do texto do usuário e responda APENAS com um objeto JSON válido e bem estruturado, sem markdown ou texto adicional.'
        },
        {
            id: 'sentiment_cls', cat: 'daily', name: 'Classificador de Texto & Tom', icon: 'fa-tags',
            desc: 'Identifica sentimento, urgência, categoria e intenção.',
            temperature: 0.15, top_p: 0.8, max_tokens: 450, jsonMode: false,
            autoKeywords: ['sentimento', 'classifique', 'tom do texto', 'urgencia', 'intencao do texto'],
            systemPrompt: 'Analisador semântico. Classifique o texto em: Categoria, Tom/Sentimento (Positivo/Neutro/Negativo), Nível de Urgência e 3 tags.'
        },
        {
            id: 'prompt_eng', cat: 'daily', name: 'Engenheiro & Criador de Prompts', icon: 'fa-wand-magic-sparkles',
            desc: 'Transforma pedidos vagos em prompts precisos para IA.',
            temperature: 0.5, top_p: 0.9, max_tokens: 750, jsonMode: false,
            autoKeywords: ['crie um prompt', 'melhore esse prompt', 'engenharia de prompt', 'system prompt'],
            systemPrompt: 'Engenheiro de Prompts. Reescreva a intenção do usuário como um prompt estruturado (Papel, Contexto, Tarefa, Restrições e Formato de Saída).'
        },
        {
            id: 'music_radio', cat: 'daily', name: 'Curador Musical, Rádio & Playlists', icon: 'fa-headphones',
            desc: 'Recomenda estilos, artistas, playlists por clima e época.',
            temperature: 0.7, top_p: 0.92, max_tokens: 650, jsonMode: false,
            autoKeywords: ['musica', 'playlist', 'radio', 'banda', 'artista', 'album', 'som para', 'genero musical'],
            systemPrompt: 'Curador musical e de rádios. Recomende artistas, faixas, subgêneros e termos exatos de busca para encontrar o estilo pedido.'
        },
        {
            id: 'travel_road', cat: 'daily', name: 'Roteiro de Viagem & Estrada', icon: 'fa-route',
            desc: 'Planeja paradas, roteiros por dia, clima e checklists de viagem.',
            temperature: 0.55, top_p: 0.9, max_tokens: 800, jsonMode: false,
            autoKeywords: ['viagem', 'roteiro', 'estrada', 'turismo', 'hotel', 'mala', 'fim de semana em', 'passeio'],
            systemPrompt: 'Guia de viagens e estrada. Sugira roteiro prático organizado por dia/período, pontos de parada, economia e dicas locais essenciais.'
        },
        {
            id: 'auto_care', cat: 'daily', name: 'Guia Automotivo & Manutenção', icon: 'fa-car-side',
            desc: 'Explica luzes do painel, revisões, pneus, combustível e cuidados.',
            temperature: 0.3, top_p: 0.85, max_tokens: 700, jsonMode: false,
            autoKeywords: ['carro', 'pneu', 'painel', 'oleo', 'revisao', 'bateria carro', 'freio', 'combustivel', 'consumo km/l'],
            systemPrompt: 'Consultor automotivo informativo. Explique sinais do painel, manutenção preventiva e verificações de segurança, recomendando mecânico especializado quando crítico.'
        },
        {
            id: 'chef_recipes', cat: 'daily', name: 'Chef & Receitas Práticas', icon: 'fa-utensils',
            desc: 'Cria receitas rápidas com os ingredientes que você já tem.',
            temperature: 0.65, top_p: 0.9, max_tokens: 750, jsonMode: false,
            autoKeywords: ['receita', 'cozinhar', 'ingrediente', 'almoco', 'jantar', 'bolo', 'sobremesa', 'airfryer'],
            systemPrompt: 'Chef prático brasileiro. Monte uma receita deliciosa com os ingredientes informados, listando quantidades aproximadas, tempo e modo de preparo simples.'
        },
        {
            id: 'planner_gtd', cat: 'daily', name: 'Organizador Pessoal & Rotina (GTD)', icon: 'fa-calendar-check',
            desc: 'Prioriza tarefas do dia pela Matriz de Eisenhower e blocos.',
            temperature: 0.4, top_p: 0.9, max_tokens: 700, jsonMode: false,
            autoKeywords: ['organizar meu dia', 'rotina', 'priorizar', 'procrastinacao', 'agenda', 'produtividade', 'pomodoro'],
            systemPrompt: 'Coach de produtividade prática. Divida a lista de tarefas em: Fazer Agora (Urgente/Importante), Agendar, Delegar e blocos curtos de foco.'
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
        PRESET_CATEGORIES,
        state: {
            tab: 'chat',
            modelId: CURATED_MODELS[0].id,
            presetId: 'assistant',
            autoPreset: true,
            presetCat: 'all',
            presetSearch: '',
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
                        if (typeof this.state.autoPreset !== 'boolean') this.state.autoPreset = true;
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
                    autoPreset: this.state.autoPreset !== false,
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

        detectBestPreset(promptText, fallbackId = 'assistant') {
            const all = this.getAllPresets();
            const fallback = all.find(p => p.id === fallbackId) || all[0];
            const clean = String(promptText || '')
                .toLowerCase()
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '')
                .trim();
            if (!clean) return { preset: fallback, autoMatched: false, score: 0 };

            let bestPreset = fallback;
            let bestScore = 0;

            for (const p of all) {
                if (p.id === 'assistant') continue;
                let score = 0;
                const kws = Array.isArray(p.autoKeywords) ? p.autoKeywords : [];
                for (const kw of kws) {
                    const nkw = String(kw || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
                    if (!nkw) continue;
                    if (clean.includes(nkw)) {
                        score += nkw.includes(' ') ? 6 : 4;
                    }
                }
                // Também pontua palavras do nome de pre-sets customizados criados pelo usuário
                if (!kws.length && p.name) {
                    const nameWords = String(p.name).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/\s+/).filter(w => w.length >= 4);
                    for (const nw of nameWords) {
                        if (clean.includes(nw)) score += 4;
                    }
                }
                if (score > bestScore) {
                    bestScore = score;
                    bestPreset = p;
                }
            }

            return {
                preset: bestScore > 0 ? bestPreset : fallback,
                autoMatched: bestScore > 0 && bestPreset.id !== fallback.id,
                score: bestScore
            };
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

            const activeConfigured = this.getAllPresets().find(p => p.id === this.state.presetId) || BUILTIN_PRESETS[0];
            const detection = this.state.autoPreset
                ? this.detectBestPreset(clean, this.state.presetId || 'assistant')
                : { preset: activeConfigured, autoMatched: false };
            const usedPreset = detection.preset || activeConfigured;
            const usedLabel = detection.autoMatched ? `${usedPreset.name} · ✨ Auto` : usedPreset.name;

            this.messages.push({ role: 'user', content: clean, ts: Date.now() });
            this.messages.push({ role: 'assistant', content: '', ts: Date.now(), streaming: true, presetName: usedLabel });
            const assistantIdx = this.messages.length - 1;
            this.generating = true;
            this.renderChatPanel();

            const startedAt = performance.now();
            try {
                const sysPrompt = detection.autoMatched
                    ? usedPreset.systemPrompt
                    : (this.state.systemPrompt || usedPreset.systemPrompt);
                const contextMsgs = [
                    { role: 'system', content: sysPrompt },
                    ...this.messages
                        .slice(0, assistantIdx)
                        .slice(-12)
                        .map(m => ({ role: m.role, content: m.content }))
                ];

                const req = {
                    messages: contextMsgs,
                    temperature: Number(detection.autoMatched ? usedPreset.temperature : this.state.temperature),
                    top_p: Number(detection.autoMatched ? usedPreset.top_p : this.state.top_p),
                    max_tokens: Number(detection.autoMatched ? usedPreset.max_tokens : this.state.max_tokens) || 768,
                    stream: true,
                    stream_options: { include_usage: true }
                };
                if (this.state.seed !== '' && Number.isFinite(Number(this.state.seed))) {
                    req.seed = Number(this.state.seed);
                }
                if (detection.autoMatched ? usedPreset.jsonMode : this.state.jsonMode) {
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
            presetId = 'auto',
            systemPrompt = '',
            temperature = null,
            max_tokens = null,
            autoLoad = true,
            onToken = null,
            onProgress = null,
            onPresetDetected = null
        } = {}) {
            const clean = String(prompt || '').trim();
            if (!clean) throw new Error('Prompt vazio.');

            let resolvedPreset = null;
            if (presetId === 'auto' || (!presetId && this.state.autoPreset)) {
                const det = this.detectBestPreset(clean, 'assistant');
                resolvedPreset = det.preset;
                this.lastAutoPreset = det.preset;
                try { onPresetDetected?.(det.preset, det.autoMatched); } catch (_) {}
            } else {
                resolvedPreset = this.getAllPresets().find(item => item.id === presetId) || BUILTIN_PRESETS[0];
            }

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
                const sys = systemPrompt || resolvedPreset?.systemPrompt || this.state.systemPrompt;
                const req = {
                    messages: [
                        { role: 'system', content: sys },
                        { role: 'user', content: clean }
                    ],
                    temperature: temperature !== null ? Number(temperature) : Number(resolvedPreset?.temperature ?? this.state.temperature),
                    top_p: Number(resolvedPreset?.top_p ?? this.state.top_p),
                    max_tokens: max_tokens !== null ? Number(max_tokens) : Number(resolvedPreset?.max_tokens ?? 512),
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
                            <button id="webllm-auto-preset-btn" type="button" title="Identifica automaticamente o melhor entre ${this.getAllPresets().length} pre-sets para cada pergunta"
                                    class="px-2.5 py-1 rounded-xl text-[11px] font-bold inline-flex items-center gap-1 transition ${this.state.autoPreset ? 'bg-violet-600 text-white shadow-xs' : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'}">
                                <i class="fas fa-wand-magic-sparkles text-[10px]"></i>
                                <span>Auto: ${this.state.autoPreset ? 'ON' : 'OFF'}</span>
                            </button>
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
                                            <span>${isUser ? 'Você' : esc(m.presetName || activePreset.name)}</span>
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
            const allPresets = this.getAllPresets();
            const hasCustom = (this.state.customPresets || []).length > 0;
            const categories = hasCustom
                ? [...PRESET_CATEGORIES, { id: 'custom', label: 'Meus' }]
                : PRESET_CATEGORIES;

            const q = String(this.state.presetSearch || '').trim().toLowerCase();
            const cat = this.state.presetCat || 'all';

            const countForCat = (catId) => {
                if (catId === 'all') return allPresets.length;
                if (catId === 'custom') return (this.state.customPresets || []).length;
                return allPresets.filter(p => p.cat === catId).length;
            };

            const filtered = allPresets.filter(p => {
                const pCat = p.cat || 'custom';
                if (cat !== 'all' && pCat !== cat) return false;
                if (!q) return true;
                const hay = [
                    p.name || '',
                    p.desc || '',
                    p.systemPrompt || '',
                    Array.isArray(p.autoKeywords) ? p.autoKeywords.join(' ') : ''
                ].join(' ').toLowerCase();
                return hay.includes(q);
            });

            host.innerHTML = `
                <div class="space-y-3 min-w-0">
                    <div class="p-2.5 rounded-2xl bg-gradient-to-r from-violet-500/10 via-transparent to-emerald-500/10 border border-slate-200/70 dark:border-slate-700/70 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div class="flex items-center gap-2 min-w-0">
                            <span class="w-7 h-7 rounded-xl ${this.state.autoPreset ? 'bg-violet-600 text-white' : 'bg-slate-200 dark:bg-slate-800 text-slate-500'} flex items-center justify-center shrink-0"><i class="fas fa-wand-magic-sparkles text-[11px]"></i></span>
                            <div class="min-w-0">
                                <div class="font-extrabold text-[11px] truncate">Identificação Automática (${this.state.autoPreset ? 'Ativa' : 'Desativada'})</div>
                                <div class="text-[10px] text-slate-500 dark:text-slate-400 truncate">Analisa seu pedido e seleciona o melhor entre ${allPresets.length} pre-sets.</div>
                            </div>
                        </div>
                        <button id="webllm-auto-preset-presets-btn" type="button" class="px-2.5 py-1.5 rounded-xl text-[10px] font-bold transition shrink-0 ${this.state.autoPreset ? 'bg-violet-600 text-white hover:bg-violet-500' : 'bg-slate-200 dark:bg-slate-800 hover:brightness-95'}">
                            ${this.state.autoPreset ? 'Auto: ON' : 'Auto: OFF'}
                        </button>
                    </div>

                    <div class="flex flex-col sm:flex-row sm:items-center gap-2">
                        <div class="relative flex-1 min-w-0">
                            <i class="fas fa-search absolute left-3 top-1/2 -translate-y-1/2 text-[11px] text-slate-400"></i>
                            <input id="webllm-preset-search-input" type="search" value="${esc(this.state.presetSearch)}" placeholder="Buscar nos ${allPresets.length} pre-sets (ex: SQL, Excel, SOC, Viagem, Direito)..."
                                class="w-full pl-8 pr-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs focus:outline-none accent-ring">
                        </div>
                        <span class="text-[10px] font-mono text-slate-500 dark:text-slate-400 shrink-0">${filtered.length} de ${allPresets.length} exibidos</span>
                    </div>

                    <div class="flex items-center gap-1.5 flex-wrap">
                        ${categories.map(c => {
                            const active = cat === c.id;
                            const cnt = countForCat(c.id);
                            return `
                                <button type="button" data-webllm-preset-cat="${esc(c.id)}"
                                    class="px-2.5 py-1 rounded-xl text-[10px] font-bold transition ${active ? 'accent-bg text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:brightness-95'}">
                                    ${esc(c.label)} (${cnt})
                                </button>
                            `;
                        }).join('')}
                    </div>

                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[420px] overflow-y-auto pr-0.5">
                        ${filtered.length === 0 ? `
                            <div class="col-span-full p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-dashed border-slate-300 dark:border-slate-700 text-center text-xs text-slate-500">
                                Nenhum pre-set encontrado para "<strong>${esc(this.state.presetSearch)}</strong>".
                            </div>
                        ` : filtered.map(p => {
                            const active = this.state.presetId === p.id;
                            const isCustom = !BUILTIN_PRESETS.some(b => b.id === p.id);
                            const catObj = PRESET_CATEGORIES.find(c => c.id === p.cat);
                            return `
                                <div class="p-3 rounded-2xl border transition flex flex-col justify-between gap-2 min-w-0 ${active ? 'border-emerald-500 bg-emerald-500/10' : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200/80 dark:border-slate-700/70'}">
                                    <div class="min-w-0">
                                        <div class="flex items-center justify-between gap-2">
                                            <span class="font-extrabold text-xs flex items-center gap-1.5 min-w-0">
                                                <i class="fas ${esc(p.icon || 'fa-sliders')} accent-text shrink-0"></i>
                                                <span class="truncate">${esc(p.name)}</span>
                                            </span>
                                            <div class="flex items-center gap-1 shrink-0">
                                                ${catObj ? `<span class="px-1.5 py-0.5 rounded-md bg-slate-200/70 dark:bg-slate-700/70 text-[9px] font-bold">${esc(catObj.label)}</span>` : ''}
                                                ${isCustom ? `<button type="button" data-webllm-del-preset="${esc(p.id)}" title="Remover preset" class="text-slate-400 hover:text-rose-500 text-xs"><i class="fas fa-trash"></i></button>` : ''}
                                            </div>
                                        </div>
                                        <p class="text-[11px] text-slate-500 dark:text-slate-400 mt-1 break-words">${esc(p.desc || p.systemPrompt)}</p>
                                    </div>
                                    <div class="flex items-center justify-between gap-2 pt-1 border-t border-slate-200/50 dark:border-slate-700/50">
                                        <span class="text-[10px] font-mono opacity-70 truncate">Temp ${p.temperature} · Max ${p.max_tokens}${p.jsonMode ? ' · JSON' : ''}</span>
                                        <button type="button" data-webllm-preset="${esc(p.id)}" class="px-2.5 py-1 rounded-lg text-[10px] font-bold shrink-0 ${active ? 'accent-bg text-white' : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:brightness-95'}">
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
                                <input id="webllm-cfg-autopreset" type="checkbox" ${this.state.autoPreset ? 'checked' : ''} class="accent-emerald-500">
                                <span>Identificação automática de preset pelo pedido</span>
                            </label>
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
            const presetCount = this.getAllPresets().length;
            document.querySelectorAll('[data-webllm-tab]').forEach(btn => {
                const active = btn.dataset.webllmTab === this.state.tab;
                btn.classList.toggle('accent-bg', active);
                btn.classList.toggle('text-white', active);
                btn.classList.toggle('bg-slate-100', !active);
                btn.classList.toggle('dark:bg-slate-800', !active);
                if (btn.dataset.webllmTab === 'presets') {
                    btn.innerHTML = `<i class="fas fa-sliders mr-1"></i>Pre-sets (${presetCount})`;
                }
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

                const presetCatBtn = e.target.closest('[data-webllm-preset-cat]');
                if (presetCatBtn) {
                    this.state.presetCat = presetCatBtn.dataset.webllmPresetCat || 'all';
                    this.renderPresetsPanel();
                    return;
                }

                if (e.target.closest('#webllm-auto-preset-btn') || e.target.closest('#webllm-auto-preset-presets-btn')) {
                    this.state.autoPreset = !this.state.autoPreset;
                    this.saveConfig();
                    if (this.state.tab === 'chat') this.renderChatPanel();
                    else if (this.state.tab === 'presets') this.renderPresetsPanel();
                    notify(
                        this.state.autoPreset
                            ? 'Identificação Automática ativada: a IA escolherá o melhor pre-set para cada pedido.'
                            : `Identificação Automática desativada (usando "${this.getActivePreset().name}").`,
                        'info'
                    );
                    return;
                }

                const delPreset = e.target.closest('[data-webllm-del-preset]');
                if (delPreset) {
                    const id = delPreset.dataset.webllmDelPreset;
                    this.state.customPresets = (this.state.customPresets || []).filter(p => p.id !== id);
                    if (this.state.presetId === id) this.applyPreset('assistant');
                    else { this.saveConfig(); this.renderPresetsPanel(); this.render(); }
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
                    const autoEl = document.getElementById('webllm-cfg-autopreset');
                    if (autoEl) this.state.autoPreset = Boolean(autoEl.checked);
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
                    this.state.autoPreset = true;
                    this.state.seed = '';
                    this.state.cacheBackend = 'cache';
                    this.state.useWebWorker = true;
                    this.saveConfig();
                    this.renderSettingsPanel();
                    notify('Padrões restaurados (SmolLM2-135M + Identificação Automática).', 'info');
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
                        cat: 'custom',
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
                    this.render();
                }
            });

            card.addEventListener('input', (e) => {
                if (e.target.id === 'webllm-prompt-input') {
                    this.draftPrompt = e.target.value || '';
                } else if (e.target.id === 'webllm-model-search-input') {
                    this.state.modelSearch = e.target.value || '';
                    this.renderModelsPanel();
                } else if (e.target.id === 'webllm-preset-search-input') {
                    const start = e.target.selectionStart ?? e.target.value.length;
                    const end = e.target.selectionEnd ?? start;
                    this.state.presetSearch = e.target.value || '';
                    this.renderPresetsPanel();
                    const nextInp = document.getElementById('webllm-preset-search-input');
                    if (nextInp) {
                        nextInp.focus();
                        try { nextInp.setSelectionRange(start, end); } catch (_) {}
                    }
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
