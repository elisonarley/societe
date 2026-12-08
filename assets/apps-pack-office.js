/* =====================================================================
 * SOCIÉTÉ UNIVERSAL — OFFICE & PDF PRO (APACHE-2.0 / MIT COMBO)
 * Suíte nativa client-side sem AGPL / sem iframe externo:
 *  - PDF Pro: @embedpdf/viewer (PDFium WASM, Apache-2.0) + fallback pdf-lib
 *  - Planilhas: Motor offline com fórmulas + SheetJS (.xlsx/.csv) + opção Univer SDK (Apache-2.0)
 *  - Documentos: Editor A4 paginado + exportação .docx OOXML pura + Mammoth + opção Canvas-Editor (MIT)
 * ===================================================================== */
(function () {
    'use strict';

    const DOC_KEY = 'societe_office_doc_v1';
    const SHEETS_KEY = 'societe_office_sheets_v1';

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

    function downloadBlob(filename, blob) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1500);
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

    function loadCssOnce(url) {
        if (document.querySelector(`link[href="${url}"]`)) return;
        const l = document.createElement('link');
        l.rel = 'stylesheet';
        l.href = url;
        l.crossOrigin = 'anonymous';
        document.head.appendChild(l);
    }

    // -----------------------------------------------------------------
    // MINI ZIP STORE + INFLATE FALLBACK (para .docx 100% client-side)
    // -----------------------------------------------------------------
    const CRC_TABLE = (() => {
        const t = new Uint32Array(256);
        for (let i = 0; i < 256; i++) {
            let c = i;
            for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
            t[i] = c >>> 0;
        }
        return t;
    })();

    function crc32(bytes) {
        let c = 0xffffffff;
        for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
        return (c ^ 0xffffffff) >>> 0;
    }

    function buildZipStore(entries) {
        const enc = new TextEncoder();
        const locals = [];
        const centrals = [];
        let offset = 0;

        entries.forEach(({ name, data }) => {
            const nameBytes = enc.encode(name);
            const payload = typeof data === 'string' ? enc.encode(data) : data;
            const crc = crc32(payload);
            const size = payload.length;

            const lh = new Uint8Array(30 + nameBytes.length);
            const lv = new DataView(lh.buffer);
            lv.setUint32(0, 0x04034b50, true);
            lv.setUint16(4, 20, true);
            lv.setUint16(8, 0, true); // STORE
            lv.setUint32(14, crc, true);
            lv.setUint32(18, size, true);
            lv.setUint32(22, size, true);
            lv.setUint16(26, nameBytes.length, true);
            lh.set(nameBytes, 30);

            locals.push(lh, payload);

            const ch = new Uint8Array(46 + nameBytes.length);
            const cv = new DataView(ch.buffer);
            cv.setUint32(0, 0x02014b50, true);
            cv.setUint16(4, 20, true);
            cv.setUint16(6, 20, true);
            cv.setUint16(10, 0, true); // STORE
            cv.setUint32(16, crc, true);
            cv.setUint32(20, size, true);
            cv.setUint32(24, size, true);
            cv.setUint16(28, nameBytes.length, true);
            cv.setUint32(42, offset, true);
            ch.set(nameBytes, 46);
            centrals.push(ch);

            offset += lh.length + payload.length;
        });

        const cdSize = centrals.reduce((s, b) => s + b.length, 0);
        const eocd = new Uint8Array(22);
        const ev = new DataView(eocd.buffer);
        ev.setUint32(0, 0x06054b50, true);
        ev.setUint16(8, entries.length, true);
        ev.setUint16(10, entries.length, true);
        ev.setUint32(12, cdSize, true);
        ev.setUint32(16, offset, true);

        return new Blob([...locals, ...centrals, eocd], {
            type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        });
    }

    async function extractDocxParagraphsFallback(arrayBuffer) {
        const u8 = new Uint8Array(arrayBuffer);
        const dv = new DataView(arrayBuffer);
        const dec = new TextDecoder();
        let pos = 0;
        while (pos + 30 < u8.length) {
            if (dv.getUint32(pos, true) !== 0x04034b50) { pos++; continue; }
            const method = dv.getUint16(pos + 8, true);
            const compSize = dv.getUint32(pos + 18, true);
            const nameLen = dv.getUint16(pos + 26, true);
            const extraLen = dv.getUint16(pos + 28, true);
            const name = dec.decode(u8.subarray(pos + 30, pos + 30 + nameLen));
            const dataStart = pos + 30 + nameLen + extraLen;
            const rawSlice = u8.subarray(dataStart, dataStart + compSize);
            if (name === 'word/document.xml') {
                let xmlStr = '';
                if (method === 0) {
                    xmlStr = dec.decode(rawSlice);
                } else if (method === 8 && typeof DecompressionStream !== 'undefined') {
                    const ds = new DecompressionStream('deflate-raw');
                    const stream = new Blob([rawSlice]).stream().pipeThrough(ds);
                    xmlStr = await new Response(stream).text();
                }
                if (xmlStr) {
                    const dom = new DOMParser().parseFromString(xmlStr, 'application/xml');
                    const paras = [...dom.getElementsByTagName('w:p')];
                    return paras.map(p => [...p.getElementsByTagName('w:t')].map(t => t.textContent).join('')).filter(Boolean);
                }
            }
            pos = Math.max(pos + 4, dataStart + compSize);
        }
        return [];
    }

    function htmlToDocxBlob(title, containerEl) {
        const xmlEsc = (s) => String(s || '')
            .replace(/&/g, '&amp;').replace(/</g, '&lt;')
            .replace(/>/g, '&gt;').replace(/"/g, '&quot;');

        const lines = [];
        const walk = (node) => {
            if (!node) return;
            if (node.nodeType === 3) {
                const t = node.textContent.replace(/\s+/g, ' ').trim();
                if (t) lines.push({ tag: 'p', text: t });
                return;
            }
            if (node.nodeType !== 1) return;
            const tag = node.tagName.toLowerCase();
            if (['h1', 'h2', 'h3', 'p', 'li', 'blockquote'].includes(tag)) {
                const txt = node.innerText.trim();
                if (txt) lines.push({ tag, text: txt });
                return;
            }
            if (tag === 'tr') {
                const cells = [...node.children].map(c => c.innerText.trim()).filter(Boolean);
                if (cells.length) lines.push({ tag: 'p', text: cells.join(' | ') });
                return;
            }
            [...node.childNodes].forEach(walk);
        };
        if (containerEl) [...containerEl.childNodes].forEach(walk);
        if (!lines.length && title) lines.push({ tag: 'h1', text: title });

        const bodyXml = lines.map(item => {
            const isHeading = item.tag === 'h1' || item.tag === 'h2' || item.tag === 'h3';
            const sizeHalfPt = item.tag === 'h1' ? 36 : item.tag === 'h2' ? 28 : item.tag === 'h3' ? 24 : 22;
            const boldXml = isHeading ? '<w:b/>' : '';
            const prefix = item.tag === 'li' ? '• ' : '';
            return `<w:p><w:r><w:rPr>${boldXml}<w:sz w:val="${sizeHalfPt}"/></w:rPr><w:t xml:space="preserve">${xmlEsc(prefix + item.text)}</w:t></w:r></w:p>`;
        }).join('');

        const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:body>${bodyXml}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:body>
</w:document>`;

        const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

        const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

        const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>`;

        return buildZipStore([
            { name: '[Content_Types].xml', data: contentTypes },
            { name: '_rels/.rels', data: rootRels },
            { name: 'word/_rels/document.xml.rels', data: docRels },
            { name: 'word/document.xml', data: docXml },
        ]);
    }

    // -----------------------------------------------------------------
    // AVALIADOR DE FÓRMULAS PARA PLANILHAS (Sheet Engine Offline)
    // -----------------------------------------------------------------
    function colLabel(idx) {
        let s = '';
        let n = idx + 1;
        while (n > 0) {
            const r = (n - 1) % 26;
            s = String.fromCharCode(65 + r) + s;
            n = Math.floor((n - 1) / 26);
        }
        return s;
    }

    function parseCellRef(ref) {
        const m = String(ref || '').trim().toUpperCase().match(/^([A-Z]+)(\d+)$/);
        if (!m) return null;
        let col = 0;
        for (let i = 0; i < m[1].length; i++) col = col * 26 + (m[1].charCodeAt(i) - 64);
        return { r: Number(m[2]) - 1, c: col - 1 };
    }

    function createDefaultWorkbook() {
        return {
            activeIdx: 0,
            sheets: [
                {
                    name: 'Orçamento TI',
                    rows: [
                        ['Item', 'Qtd', 'Unitário (R$)', 'Subtotal'],
                        ['Firewall HA', '2', '4800', '=B2*C2'],
                        ['Switch L3 48p', '3', '3200', '=B3*C3'],
                        ['Licenças SIEM', '12', '450', '=B4*C4'],
                        ['Total Geral', '=SUM(B2:B4)', '=AVERAGE(C2:C4)', '=SUM(D2:D4)'],
                    ],
                },
                {
                    name: 'Inventário IP',
                    rows: [
                        ['Site', 'Sub-rede', 'VLAN', 'Status'],
                        ['SP-DC1', '10.10.1.0/24', '100', 'Ativo'],
                        ['RJ-FILIAL', '10.20.4.0/24', '204', 'Reservado'],
                    ],
                },
            ],
        };
    }

    function createDefaultDoc() {
        return {
            title: 'Relatório Executivo — Société Office',
            watermark: '',
            html: '<h1>Relatório Técnico Operacional</h1><p>Documento editado localmente no navegador com exportação nativa para <b>.docx</b>, <b>HTML</b>, <b>Markdown</b> e impressão <b>PDF</b>.</p><h2>1. Resumo de Atividades</h2><ul><li>Revisão de infraestrutura e inventário de rede</li><li>Auditoria de certificados TLS e logs de segurança</li><li>Consolidação financeira do trimestre</li></ul><h2>2. Próximos Passos</h2><p>Clique em <b>Exportar .docx</b> para baixar um arquivo compatível com Word e LibreOffice.</p>',
        };
    }

    // -----------------------------------------------------------------
    // CONTROLLER UNIFICADO: OFFICE & PDF PRO
    // -----------------------------------------------------------------
    const OfficeProApp = {
        state: {
            tab: 'pdf',
            pdfUrl: null,
            pdfName: '',
            embedPdfLoaded: false,
            univerActive: false,
            canvasEditorActive: false,
            canvasEditorInstance: null,
            selectedCell: { r: 1, c: 3 },
            workbook: createDefaultWorkbook(),
            doc: createDefaultDoc(),
        },

        $(id) { return document.getElementById(id); },

        loadState() {
            try {
                const rawSheet = localStorage.getItem(SHEETS_KEY);
                if (rawSheet) {
                    const parsed = JSON.parse(rawSheet);
                    if (Array.isArray(parsed?.sheets) && parsed.sheets.length) this.state.workbook = parsed;
                }
            } catch (_) {}
            try {
                const rawDoc = localStorage.getItem(DOC_KEY);
                if (rawDoc) {
                    const parsed = JSON.parse(rawDoc);
                    if (typeof parsed?.html === 'string') this.state.doc = parsed;
                }
            } catch (_) {}
        },

        saveWorkbook() {
            try { localStorage.setItem(SHEETS_KEY, JSON.stringify(this.state.workbook)); } catch (_) {}
        },

        saveDoc() {
            try { localStorage.setItem(DOC_KEY, JSON.stringify(this.state.doc)); } catch (_) {}
        },

        setTab(tab) {
            this.state.tab = tab;
            document.querySelectorAll('.off-tab-btn').forEach(btn => {
                const active = btn.dataset.offTab === tab;
                btn.classList.toggle('accent-bg', active);
                btn.classList.toggle('text-white', active);
                btn.classList.toggle('bg-slate-100', !active);
                btn.classList.toggle('dark:bg-slate-800', !active);
            });
            document.querySelectorAll('.off-pane').forEach(pane => {
                pane.classList.toggle('hidden', pane.dataset.offPane !== tab);
            });
            if (tab === 'pdf') this.ensureEmbedPdf();
            if (tab === 'sheets') this.renderSpreadsheet();
            if (tab === 'docs') this.renderDocEditor();
        },

        // ---------- ABA 1: PDF PRO (EmbedPDF + pdf-lib fallback) ----------
        async ensureEmbedPdf() {
            const stage = this.$('off-pdf-stage');
            if (!stage) return;
            if (!stage.querySelector('embedpdf-viewer')) {
                stage.innerHTML = `<embedpdf-viewer id="off-embedpdf-viewer" style="width:100%;height:68vh;min-height:520px;display:block;border-radius:16px;overflow:hidden;"></embedpdf-viewer>`;
            }
            if (this.state.embedPdfLoaded) return;
            const status = this.$('off-pdf-status');
            if (status) status.textContent = 'Carregando EmbedPDF (PDFium WASM, Apache-2.0)...';
            try {
                await new Promise((resolve, reject) => {
                    if (customElements.get('embedpdf-viewer')) return resolve();
                    const s = document.createElement('script');
                    s.type = 'module';
                    s.src = 'https://cdn.jsdelivr.net/npm/@embedpdf/viewer@3/dist/embedpdf.js';
                    s.onload = () => resolve();
                    s.onerror = () => reject(new Error('CDN EmbedPDF indisponível'));
                    document.head.appendChild(s);
                });
                this.state.embedPdfLoaded = true;
                if (status) status.textContent = 'EmbedPDF pronto (leitura, anotações, assinatura, formulários e redação).';
            } catch (_) {
                if (status) status.textContent = 'Modo fallback nativo (EmbedPDF CDN offline — abra um PDF local).';
            }
        },

        async openPdfSource(url, label = 'Documento.pdf', fileObj = null) {
            await this.ensureEmbedPdf();
            if (this.state.pdfUrl && this.state.pdfUrl.startsWith('blob:')) {
                URL.revokeObjectURL(this.state.pdfUrl);
            }
            this.state.pdfUrl = url;
            this.state.pdfName = label;

            const viewer = this.$('off-embedpdf-viewer');
            if (viewer && customElements.get('embedpdf-viewer')) {
                viewer.setAttribute('src', url);
                try {
                    const isDark = document.documentElement.classList.contains('dark');
                    viewer.config = { src: url, theme: isDark ? 'dark' : 'light' };
                } catch (_) {}
            } else {
                const stage = this.$('off-pdf-stage');
                if (stage) {
                    stage.innerHTML = `<iframe src="${esc(url)}" class="w-full h-[68vh] min-h-[520px] rounded-2xl border border-slate-200 dark:border-slate-700 bg-white"></iframe>`;
                }
            }

            const metaEl = this.$('off-pdf-meta');
            if (metaEl && fileObj) {
                metaEl.textContent = `${label} · ${(fileObj.size / 1024).toFixed(1)} KB`;
                try {
                    await loadScript('https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js', () => Boolean(window.PDFLib));
                    const bytes = await fileObj.arrayBuffer();
                    const doc = await window.PDFLib.PDFDocument.load(bytes, { ignoreEncryption: true });
                    metaEl.textContent = `${label} · ${(fileObj.size / 1024).toFixed(1)} KB · ${doc.getPageCount()} página(s)`;
                } catch (_) {}
            } else if (metaEl) {
                metaEl.textContent = label;
            }
        },

        // ---------- ABA 2: PLANILHAS (Offline Formulas + SheetJS + Univer) ----------
        currentSheet() {
            const wb = this.state.workbook;
            if (!wb.sheets[wb.activeIdx]) wb.activeIdx = 0;
            return wb.sheets[wb.activeIdx];
        },

        evalCell(sheet, r, c, visited = new Set()) {
            const raw = sheet.rows?.[r]?.[c] ?? '';
            const str = String(raw);
            if (!str.startsWith('=')) {
                const num = Number(str.replace(',', '.'));
                return str !== '' && !Number.isNaN(num) && /^-?\d+([.,]\d+)?$/.test(str.trim()) ? num : str;
            }
            const key = `${r}:${c}`;
            if (visited.has(key)) return '#REF!';
            const nextVisited = new Set(visited);
            nextVisited.add(key);

            let expr = str.slice(1).trim();
            // Funções agregadas SUM/SOMA, AVERAGE/MEDIA, MIN, MAX, COUNT
            expr = expr.replace(/\b(SUM|SOMA|AVERAGE|AVG|MEDIA|MIN|MAX|COUNT|CONT)\(\s*([A-Z]+\d+)\s*:\s*([A-Z]+\d+)\s*\)/gi, (_, fn, a, b) => {
                const p1 = parseCellRef(a);
                const p2 = parseCellRef(b);
                if (!p1 || !p2) return '0';
                const vals = [];
                for (let rr = Math.min(p1.r, p2.r); rr <= Math.max(p1.r, p2.r); rr++) {
                    for (let cc = Math.min(p1.c, p2.c); cc <= Math.max(p1.c, p2.c); cc++) {
                        const v = this.evalCell(sheet, rr, cc, nextVisited);
                        if (typeof v === 'number' && Number.isFinite(v)) vals.push(v);
                    }
                }
                const f = fn.toUpperCase();
                if (f === 'SUM' || f === 'SOMA') return String(vals.reduce((s, x) => s + x, 0));
                if (f === 'AVERAGE' || f === 'AVG' || f === 'MEDIA') return String(vals.length ? vals.reduce((s, x) => s + x, 0) / vals.length : 0);
                if (f === 'MIN') return String(vals.length ? Math.min(...vals) : 0);
                if (f === 'MAX') return String(vals.length ? Math.max(...vals) : 0);
                if (f === 'COUNT' || f === 'CONT') return String(vals.length);
                return '0';
            });

            // Referências simples A1..Z99
            expr = expr.replace(/\b([A-Z]{1,2}\d+)\b/gi, (_, ref) => {
                const p = parseCellRef(ref);
                if (!p) return '0';
                const v = this.evalCell(sheet, p.r, p.c, nextVisited);
                return typeof v === 'number' && Number.isFinite(v) ? String(v) : '0';
            });

            if (!/^[\d+\-*/().\s]+$/.test(expr)) return '#ERR';
            try {
                const res = Function(`"use strict"; return (${expr});`)();
                if (typeof res === 'number' && Number.isFinite(res)) {
                    return Math.round(res * 10000) / 10000;
                }
                return '#ERR';
            } catch (_) {
                return '#ERR';
            }
        },

        renderSpreadsheet() {
            const wb = this.state.workbook;
            const sheet = this.currentSheet();
            const tabsEl = this.$('off-sheet-tabs');
            if (tabsEl) {
                tabsEl.innerHTML = wb.sheets.map((s, idx) => `
                    <button type="button" data-off-sheet-idx="${idx}" class="px-3 py-1 rounded-lg text-xs font-bold transition ${idx === wb.activeIdx ? 'accent-bg text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}">${esc(s.name)}</button>
                `).join('') + `<button id="off-sheet-addtab" type="button" class="px-2.5 py-1 rounded-lg bg-slate-200 dark:bg-slate-700 text-xs font-bold">+ Aba</button>`;
            }

            const numRows = Math.max(sheet.rows.length, 6);
            const numCols = Math.max(...sheet.rows.map(r => r.length), 5);
            while (sheet.rows.length < numRows) sheet.rows.push(Array(numCols).fill(''));
            sheet.rows.forEach(r => { while (r.length < numCols) r.push(''); });

            const sel = this.state.selectedCell;
            const refEl = this.$('off-sheet-cellref');
            const fxEl = this.$('off-sheet-formula');
            if (refEl) refEl.textContent = `${colLabel(sel.c)}${sel.r + 1}`;
            if (fxEl) fxEl.value = String(sheet.rows?.[sel.r]?.[sel.c] ?? '');

            const head = `<tr><th class="w-10 p-1.5 text-center bg-slate-100 dark:bg-slate-800 text-[10px] text-slate-400 border border-slate-200 dark:border-slate-700">#</th>` +
                Array.from({ length: numCols }, (_, c) => `<th class="min-w-[110px] p-1.5 text-center bg-slate-100 dark:bg-slate-800 text-[11px] font-mono text-slate-500 border border-slate-200 dark:border-slate-700">${colLabel(c)}</th>`).join('') +
                `</tr>`;

            const body = sheet.rows.map((row, r) => {
                const cells = row.map((raw, c) => {
                    const isSel = sel.r === r && sel.c === c;
                    const evaluated = this.evalCell(sheet, r, c);
                    const isFormula = String(raw).startsWith('=');
                    const display = typeof evaluated === 'number' && !Number.isInteger(evaluated) ? evaluated.toFixed(2) : String(evaluated);
                    return `<td data-r="${r}" data-c="${c}" contenteditable="true" class="off-cell p-1.5 text-xs border border-slate-200 dark:border-slate-700 outline-none ${isSel ? 'ring-2 ring-inset ring-emerald-500 bg-emerald-500/5' : ''} ${r === 0 ? 'font-bold bg-slate-50 dark:bg-slate-800/40' : ''} ${isFormula ? 'text-sky-600 dark:text-sky-400 font-mono font-semibold' : ''}">${esc(isSel ? String(raw) : display)}</td>`;
                }).join('');
                return `<tr><td class="p-1.5 text-center text-[10px] font-mono text-slate-400 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">${r + 1}</td>${cells}</tr>`;
            }).join('');

            const table = this.$('off-sheet-table');
            if (table) table.innerHTML = `<thead>${head}</thead><tbody>${body}</tbody>`;
        },

        async ensureSheetJs() {
            await loadScript('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js', () => Boolean(window.XLSX));
            return window.XLSX;
        },

        async importSpreadsheetFile(file) {
            if (!file) return;
            if (file.name.toLowerCase().endsWith('.csv')) {
                const text = await file.text();
                const rows = text.trim().split(/\r?\n/).map(l => l.split(/[,;]/).map(x => x.replace(/^"|"$/g, '').trim()));
                if (rows.length) {
                    this.state.workbook.sheets.push({ name: file.name.slice(0, 20), rows });
                    this.state.workbook.activeIdx = this.state.workbook.sheets.length - 1;
                    this.saveWorkbook();
                    this.renderSpreadsheet();
                    toast(`CSV "${file.name}" importado!`, 'success');
                }
                return;
            }
            try {
                const XLSX = await this.ensureSheetJs();
                const buf = await file.arrayBuffer();
                const wb = XLSX.read(buf, { type: 'array' });
                const imported = wb.SheetNames.map(name => ({
                    name: name.slice(0, 24),
                    rows: XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: false }).map(r => r.map(v => v ?? '')),
                })).filter(s => s.rows.length);
                if (imported.length) {
                    this.state.workbook = { activeIdx: 0, sheets: imported };
                    this.saveWorkbook();
                    this.renderSpreadsheet();
                    toast(`Planilha "${file.name}" importada (${imported.length} aba(s))!`, 'success');
                }
            } catch (_) {
                toast('Não foi possível carregar SheetJS para este .xlsx offline.', 'error');
            }
        },

        async exportSpreadsheet(format) {
            const sheet = this.currentSheet();
            const evaluatedRows = sheet.rows.map((row, r) => row.map((_, c) => this.evalCell(sheet, r, c)));
            if (format === 'csv') {
                const csv = evaluatedRows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
                downloadBlob(`${sheet.name || 'planilha'}.csv`, new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
                toast('CSV exportado!', 'success');
                return;
            }
            try {
                const XLSX = await this.ensureSheetJs();
                const wb = XLSX.utils.book_new();
                this.state.workbook.sheets.forEach(s => {
                    const rows = s.rows.map((row, r) => row.map((_, c) => this.evalCell(s, r, c)));
                    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), (s.name || 'Sheet').slice(0, 31));
                });
                XLSX.writeFile(wb, 'societe-planilha.xlsx');
                toast('Arquivo .xlsx exportado!', 'success');
            } catch (_) {
                toast('SheetJS indisponível offline; exporte como CSV.', 'warning');
            }
        },

        async toggleUniverMode() {
            const mount = this.$('off-univer-mount');
            const nativeWrap = this.$('off-sheet-native-wrap');
            const btn = this.$('off-univer-btn');
            if (!mount || !nativeWrap) return;

            if (this.state.univerActive) {
                this.state.univerActive = false;
                mount.classList.add('hidden');
                nativeWrap.classList.remove('hidden');
                if (btn) btn.textContent = 'Ativar Univer SDK (Canvas)';
                return;
            }

            if (btn) btn.textContent = 'Carregando Univer SDK...';
            try {
                loadCssOnce('https://unpkg.com/@univerjs/preset-sheets-core@0.5.5/lib/index.css');
                await loadScript('https://unpkg.com/react@18.3.1/umd/react.production.min.js', () => Boolean(window.React));
                await loadScript('https://unpkg.com/react-dom@18.3.1/umd/react-dom.production.min.js', () => Boolean(window.ReactDOM));
                if (window.ReactDOM && !window.ReactDOM.createRoot && window.ReactDOM.render) {
                    window.ReactDOM.createRoot = (el) => ({ render: (node) => window.ReactDOM.render(node, el) });
                }
                await loadScript('https://unpkg.com/rxjs@7.8.1/dist/bundles/rxjs.umd.min.js', () => Boolean(window.rxjs));
                await loadScript('https://unpkg.com/@univerjs/presets@0.5.5/lib/umd/index.js', () => Boolean(window.UniverPresets));
                await loadScript('https://unpkg.com/@univerjs/preset-sheets-core@0.5.5/lib/umd/index.js', () => Boolean(window.UniverPresetSheetsCore));
                await loadScript('https://unpkg.com/@univerjs/preset-sheets-core@0.5.5/lib/umd/locales/en-US.js', () => Boolean(window.UniverPresetSheetsCoreEnUS));

                nativeWrap.classList.add('hidden');
                mount.classList.remove('hidden');
                mount.innerHTML = '';

                const { createUniver, LocaleType, mergeLocales } = window.UniverPresets;
                const { UniverSheetsCorePreset } = window.UniverPresetSheetsCore;
                const { univerAPI } = createUniver({
                    locale: LocaleType.EN_US,
                    locales: { [LocaleType.EN_US]: mergeLocales(window.UniverPresetSheetsCoreEnUS || {}) },
                    presets: [UniverSheetsCorePreset({ container: mount })],
                });

                const cellData = {};
                const s = this.currentSheet();
                s.rows.forEach((row, r) => {
                    cellData[r] = {};
                    row.forEach((v, c) => {
                        if (v !== '' && v != null) cellData[r][c] = { v: this.evalCell(s, r, c) };
                    });
                });
                univerAPI.createWorkbook({
                    name: s.name || 'Société',
                    sheets: { s1: { id: 's1', name: s.name || 'Planilha', cellData } },
                });

                this.state.univerActive = true;
                if (btn) btn.textContent = 'Voltar para Motor Nativo';
                toast('Univer Sheets SDK ativado!', 'success');
            } catch (err) {
                mount.classList.add('hidden');
                nativeWrap.classList.remove('hidden');
                if (btn) btn.textContent = 'Ativar Univer SDK (Canvas)';
                toast('Univer CDN indisponível; mantendo motor offline com fórmulas.', 'warning');
            }
        },

        // ---------- ABA 3: DOCUMENTOS (Paginado A4 + .docx + Canvas-Editor) ----------
        renderDocEditor() {
            const titleInp = this.$('off-doc-title');
            const editor = this.$('off-doc-surface');
            const wmEl = this.$('off-doc-watermark');
            if (titleInp && document.activeElement !== titleInp) titleInp.value = this.state.doc.title || '';
            if (editor && document.activeElement !== editor && editor.innerHTML !== this.state.doc.html) {
                editor.innerHTML = this.state.doc.html || '';
            }
            if (wmEl) {
                const wm = (this.state.doc.watermark || '').trim();
                wmEl.textContent = wm;
                wmEl.classList.toggle('hidden', !wm);
            }
            this.updateDocStats();
        },

        updateDocStats() {
            const editor = this.$('off-doc-surface');
            const stats = this.$('off-doc-stats');
            if (!editor || !stats) return;
            const text = (editor.innerText || '').trim();
            const words = text ? text.split(/\s+/).length : 0;
            stats.textContent = `${words} palavra(s) · ${text.length} caracteres`;
        },

        async importDocFile(file) {
            if (!file) return;
            const lower = file.name.toLowerCase();
            this.state.doc.title = file.name.replace(/\.[^.]+$/, '');
            if (lower.endsWith('.docx')) {
                const buf = await file.arrayBuffer();
                try {
                    await loadScript('https://cdn.jsdelivr.net/npm/mammoth@1.8.0/mammoth.browser.min.js', () => Boolean(window.mammoth));
                    const res = await window.mammoth.convertToHtml({ arrayBuffer: buf });
                    this.state.doc.html = res.value || '<p>(Documento vazio)</p>';
                    this.saveDoc();
                    this.renderDocEditor();
                    toast(`DOCX "${file.name}" importado via Mammoth!`, 'success');
                    return;
                } catch (_) {
                    const paras = await extractDocxParagraphsFallback(buf);
                    if (paras.length) {
                        this.state.doc.html = paras.map(p => `<p>${esc(p)}</p>`).join('');
                        this.saveDoc();
                        this.renderDocEditor();
                        toast(`DOCX "${file.name}" extraído localmente (${paras.length} parágrafos).`, 'info');
                        return;
                    }
                }
            }
            const text = await file.text();
            if (lower.endsWith('.html') || lower.endsWith('.htm')) {
                this.state.doc.html = text;
            } else {
                this.state.doc.html = text.split(/\r?\n/).map(line => {
                    if (line.startsWith('### ')) return `<h3>${esc(line.slice(4))}</h3>`;
                    if (line.startsWith('## ')) return `<h2>${esc(line.slice(3))}</h2>`;
                    if (line.startsWith('# ')) return `<h1>${esc(line.slice(2))}</h1>`;
                    if (line.startsWith('- ')) return `<li>${esc(line.slice(2))}</li>`;
                    return line.trim() ? `<p>${esc(line)}</p>` : '';
                }).join('');
            }
            this.saveDoc();
            this.renderDocEditor();
            toast(`Documento "${file.name}" carregado!`, 'success');
        },

        exportDoc(format) {
            const title = (this.state.doc.title || 'documento').trim();
            const safeName = title.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').slice(0, 48) || 'documento';
            const surface = this.$('off-doc-surface');

            if (format === 'docx') {
                const blob = htmlToDocxBlob(title, surface);
                downloadBlob(`${safeName}.docx`, blob);
                toast('Arquivo .docx gerado localmente!', 'success');
                return;
            }
            if (format === 'html') {
                const fullHtml = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(title)}</title><style>body{font-family:system-ui,sans-serif;max-width:800px;margin:40px auto;line-height:1.6;padding:0 20px;color:#0f172a}</style></head><body>${surface?.innerHTML || ''}</body></html>`;
                downloadBlob(`${safeName}.html`, new Blob([fullHtml], { type: 'text/html;charset=utf-8;' }));
                toast('HTML exportado!', 'success');
                return;
            }
            if (format === 'print') {
                const w = window.open('', '_blank', 'width=900,height=700');
                if (!w) { toast('Permita pop-ups para imprimir/salvar em PDF.', 'warning'); return; }
                w.document.write(`<!doctype html><html><head><title>${esc(title)}</title><style>body{font-family:system-ui,sans-serif;max-width:780px;margin:32px auto;line-height:1.6;color:#111}h1,h2,h3{margin-top:1.2em}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccc;padding:6px}</style></head><body>${surface?.innerHTML || ''}</body></html>`);
                w.document.close();
                w.focus();
                setTimeout(() => w.print(), 250);
            }
        },

        async toggleCanvasEditorMode() {
            const mount = this.$('off-canvas-ed-mount');
            const pageWrap = this.$('off-doc-a4-wrap');
            const btn = this.$('off-canvas-ed-btn');
            if (!mount || !pageWrap) return;

            if (this.state.canvasEditorActive) {
                this.state.canvasEditorActive = false;
                mount.classList.add('hidden');
                pageWrap.classList.remove('hidden');
                if (btn) btn.textContent = 'Modo Canvas-Editor (MIT)';
                return;
            }

            if (btn) btn.textContent = 'Carregando Canvas-Editor...';
            try {
                const mod = await import('https://cdn.jsdelivr.net/npm/@hufe921/canvas-editor@1/+esm');
                const Editor = mod.default || mod.Editor;
                if (!Editor) throw new Error('Export Editor não encontrado');
                pageWrap.classList.add('hidden');
                mount.classList.remove('hidden');
                mount.innerHTML = '';
                const text = (this.$('off-doc-surface')?.innerText || this.state.doc.title || 'Documento').trim();
                this.state.canvasEditorInstance = new Editor(mount, {
                    main: text.split(/\n+/).map(v => ({ value: v + '\n' })),
                });
                this.state.canvasEditorActive = true;
                if (btn) btn.textContent = 'Voltar para Editor A4';
                toast('Canvas-Editor (MIT) ativado!', 'success');
            } catch (_) {
                mount.classList.add('hidden');
                pageWrap.classList.remove('hidden');
                if (btn) btn.textContent = 'Modo Canvas-Editor (MIT)';
                toast('Canvas-Editor CDN indisponível; mantendo editor A4 nativo.', 'warning');
            }
        },

        bindEvents() {
            this.loadState();

            document.querySelectorAll('.off-tab-btn').forEach(btn => {
                btn.addEventListener('click', () => this.setTab(btn.dataset.offTab));
            });

            // PDF events
            this.$('off-pdf-file')?.addEventListener('change', (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                const url = URL.createObjectURL(f);
                this.openPdfSource(url, f.name, f);
            });
            this.$('off-pdf-sample-btn')?.addEventListener('click', () => {
                this.openPdfSource('https://www.embedpdf.com/pdfs/welcome.pdf', 'Exemplo EmbedPDF');
            });

            // Spreadsheet events
            this.$('off-sheet-tabs')?.addEventListener('click', (e) => {
                const tabBtn = e.target.closest('[data-off-sheet-idx]');
                if (tabBtn) {
                    this.state.workbook.activeIdx = Number(tabBtn.dataset.offSheetIdx);
                    this.state.selectedCell = { r: 0, c: 0 };
                    this.saveWorkbook();
                    this.renderSpreadsheet();
                    return;
                }
                if (e.target.id === 'off-sheet-addtab') {
                    const n = this.state.workbook.sheets.length + 1;
                    this.state.workbook.sheets.push({
                        name: `Aba ${n}`,
                        rows: [['Coluna A', 'Coluna B', 'Coluna C'], ['', '', ''], ['', '', ''], ['', '', '']],
                    });
                    this.state.workbook.activeIdx = this.state.workbook.sheets.length - 1;
                    this.saveWorkbook();
                    this.renderSpreadsheet();
                }
            });

            this.$('off-sheet-table')?.addEventListener('focusin', (e) => {
                const td = e.target.closest('.off-cell');
                if (!td) return;
                const r = Number(td.dataset.r);
                const c = Number(td.dataset.c);
                this.state.selectedCell = { r, c };
                const s = this.currentSheet();
                const raw = String(s.rows?.[r]?.[c] ?? '');
                td.textContent = raw;
                const refEl = this.$('off-sheet-cellref');
                const fxEl = this.$('off-sheet-formula');
                if (refEl) refEl.textContent = `${colLabel(c)}${r + 1}`;
                if (fxEl) fxEl.value = raw;
            });

            this.$('off-sheet-table')?.addEventListener('focusout', (e) => {
                const td = e.target.closest('.off-cell');
                if (!td) return;
                const r = Number(td.dataset.r);
                const c = Number(td.dataset.c);
                const s = this.currentSheet();
                s.rows[r][c] = td.textContent.trim();
                this.saveWorkbook();
                this.renderSpreadsheet();
            });

            this.$('off-sheet-formula')?.addEventListener('keydown', (e) => {
                if (e.key !== 'Enter') return;
                e.preventDefault();
                const { r, c } = this.state.selectedCell;
                const s = this.currentSheet();
                s.rows[r][c] = e.target.value.trim();
                this.saveWorkbook();
                this.renderSpreadsheet();
            });

            this.$('off-sheet-addrow')?.addEventListener('click', () => {
                const s = this.currentSheet();
                const cols = s.rows[0]?.length || 4;
                s.rows.push(Array(cols).fill(''));
                this.saveWorkbook();
                this.renderSpreadsheet();
            });
            this.$('off-sheet-addcol')?.addEventListener('click', () => {
                const s = this.currentSheet();
                s.rows.forEach((r, idx) => r.push(idx === 0 ? `Col ${r.length + 1}` : ''));
                this.saveWorkbook();
                this.renderSpreadsheet();
            });
            this.$('off-sheet-file')?.addEventListener('change', (e) => {
                const f = e.target.files?.[0];
                if (f) this.importSpreadsheetFile(f);
                e.target.value = '';
            });
            this.$('off-sheet-csv-btn')?.addEventListener('click', () => this.exportSpreadsheet('csv'));
            this.$('off-sheet-xlsx-btn')?.addEventListener('click', () => this.exportSpreadsheet('xlsx'));
            this.$('off-univer-btn')?.addEventListener('click', () => this.toggleUniverMode());

            // Docs events
            this.$('off-doc-title')?.addEventListener('input', (e) => {
                this.state.doc.title = e.target.value;
                this.saveDoc();
            });
            this.$('off-doc-surface')?.addEventListener('input', (e) => {
                this.state.doc.html = e.target.innerHTML;
                this.saveDoc();
                this.updateDocStats();
            });
            document.querySelectorAll('[data-off-cmd]').forEach(btn => {
                btn.addEventListener('click', () => {
                    const cmd = btn.dataset.offCmd;
                    const arg = btn.dataset.offArg || null;
                    this.$('off-doc-surface')?.focus();
                    if (cmd === 'insertTable') {
                        document.execCommand('insertHTML', false, '<table class="w-full border-collapse my-2 text-xs"><tr><th class="border p-1.5">Coluna 1</th><th class="border p-1.5">Coluna 2</th></tr><tr><td class="border p-1.5">Dado 1</td><td class="border p-1.5">Dado 2</td></tr></table>');
                    } else if (cmd === 'watermark') {
                        const cur = this.state.doc.watermark || '';
                        this.state.doc.watermark = cur ? '' : 'CONFIDENCIAL';
                        this.saveDoc();
                        this.renderDocEditor();
                        return;
                    } else {
                        document.execCommand(cmd, false, arg);
                    }
                    const surface = this.$('off-doc-surface');
                    if (surface) {
                        this.state.doc.html = surface.innerHTML;
                        this.saveDoc();
                        this.updateDocStats();
                    }
                });
            });
            this.$('off-doc-file')?.addEventListener('change', (e) => {
                const f = e.target.files?.[0];
                if (f) this.importDocFile(f);
                e.target.value = '';
            });
            this.$('off-doc-docx-btn')?.addEventListener('click', () => this.exportDoc('docx'));
            this.$('off-doc-html-btn')?.addEventListener('click', () => this.exportDoc('html'));
            this.$('off-doc-print-btn')?.addEventListener('click', () => this.exportDoc('print'));
            this.$('off-canvas-ed-btn')?.addEventListener('click', () => this.toggleCanvasEditorMode());

            this.renderSpreadsheet();
            this.renderDocEditor();
        },
    };

    window.OfficeProApp = OfficeProApp;
    document.addEventListener('DOMContentLoaded', () => {
        OfficeProApp.bindEvents();
    });
})();
