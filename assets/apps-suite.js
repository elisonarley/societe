/* =====================================================================
 * SOCIÉTÉ UNIVERSAL — SUÍTE DE APPS OFFLINE-FIRST
 * Integração revisada e otimizada para a Gaveta de Apps:
 *  - KanbanApp (inspirado em apankrat/nullboard)
 *  - LocamoNotesApp (baseado em DaiAoki/locamo)
 *  - ExpenseTrackerApp (baseado em sonivachi/Expense-Tracker)
 *  - GubbinsAssetsApp (baseado em BootBlock/Gubbins - MIT)
 *  - JustToolsApp (baseado em s1lver091/JustTools - MIT)
 *  - LocalExplorerApp (baseado em sudo-vaibhav/file-explorer)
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

    const uid = (prefix = 'id') => `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    const clamp = (v, n = 140) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
    const syncBadges = () => {
        if (typeof window.ToolsAccordion !== 'undefined') window.ToolsAccordion.syncLivePills();
    };

    function downloadText(filename, content, mime = 'application/json;charset=utf-8;') {
        const blob = new Blob([content], { type: mime });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }

    function loadExternalScriptOnce(url, globalCheck) {
        if (globalCheck()) return Promise.resolve();
        window.__societeExtScripts = window.__societeExtScripts || new Map();
        if (window.__societeExtScripts.has(url)) return window.__societeExtScripts.get(url);
        const p = new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = url;
            s.async = true;
            s.onload = () => resolve();
            s.onerror = () => reject(new Error(`Falha ao carregar ${url}`));
            document.head.appendChild(s);
        });
        window.__societeExtScripts.set(url, p);
        return p;
    }

    // =========================================================================
    // 1. KANBANAPP (Minimalista & Compacto, inspirado em Nullboard)
    // =========================================================================
    const KanbanApp = {
        STORAGE_KEY: 'societe_kanban_v1',
        TAG_META: {
            normal: { label: 'Normal', cls: 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400' },
            focus: { label: 'Em foco', cls: 'bg-sky-500/15 text-sky-600 dark:text-sky-400' },
            urgent: { label: 'Urgente', cls: 'bg-rose-500/15 text-rose-600 dark:text-rose-400' },
            idea: { label: 'Ideia', cls: 'bg-violet-500/15 text-violet-600 dark:text-violet-400' }
        },
        state: {
            boards: [],
            activeBoardId: null,
            searchQuery: '',
            editingCard: null, // { listId, cardId }
            editingListId: null,
            renamingBoard: false,
            confirmDeleteBoard: false,
            dragPayload: null
        },

        makeDefaultBoard() {
            const bId = uid('brd');
            return {
                id: bId,
                name: 'Quadro Principal',
                lists: [
                    {
                        id: uid('lst'),
                        title: 'A Fazer',
                        collapsed: false,
                        cards: [
                            { id: uid('crd'), text: 'Mapear prioridades da semana', notes: 'Revisar entregas e pendências rápidas', tag: 'focus', done: false },
                            { id: uid('crd'), text: 'Configurar backup semanal JSON', notes: '', tag: 'normal', done: false }
                        ]
                    },
                    {
                        id: uid('lst'),
                        title: 'Em Andamento',
                        collapsed: false,
                        cards: [
                            { id: uid('crd'), text: 'Organizar ferramentas do workspace', notes: 'Arraste cards entre colunas ou use as setas', tag: 'idea', done: false }
                        ]
                    },
                    {
                        id: uid('lst'),
                        title: 'Concluído',
                        collapsed: false,
                        cards: [
                            { id: uid('crd'), text: 'Integrar Quadro Kanban ao Société', notes: '', tag: 'normal', done: true }
                        ]
                    }
                ]
            };
        },

        load() {
            try {
                const raw = localStorage.getItem(this.STORAGE_KEY);
                if (raw) {
                    const parsed = JSON.parse(raw);
                    if (Array.isArray(parsed?.boards) && parsed.boards.length) {
                        this.state.boards = parsed.boards.map(b => ({
                            id: String(b.id || uid('brd')),
                            name: clamp(b.name || 'Quadro', 60) || 'Quadro',
                            lists: (Array.isArray(b.lists) ? b.lists : []).map(l => ({
                                id: String(l.id || uid('lst')),
                                title: clamp(l.title || 'Lista', 50) || 'Lista',
                                collapsed: Boolean(l.collapsed),
                                cards: (Array.isArray(l.cards) ? l.cards : []).map(c => ({
                                    id: String(c.id || uid('crd')),
                                    text: clamp(c.text || '', 240),
                                    notes: clamp(c.notes || '', 600),
                                    tag: this.TAG_META[c.tag] ? c.tag : 'normal',
                                    done: Boolean(c.done)
                                })).filter(c => c.text)
                            }))
                        }));
                        this.state.activeBoardId = parsed.activeBoardId && this.state.boards.some(b => b.id === parsed.activeBoardId)
                            ? parsed.activeBoardId
                            : this.state.boards[0].id;
                        return;
                    }
                }
            } catch (_) {}
            const def = this.makeDefaultBoard();
            this.state.boards = [def];
            this.state.activeBoardId = def.id;
            this.save();
        },

        save() {
            try {
                localStorage.setItem(this.STORAGE_KEY, JSON.stringify({
                    version: 1,
                    activeBoardId: this.state.activeBoardId,
                    boards: this.state.boards
                }));
            } catch (_) {}
            syncBadges();
        },

        getActiveBoard() {
            return this.state.boards.find(b => b.id === this.state.activeBoardId) || this.state.boards[0];
        },

        getTotalCardsCount() {
            return this.state.boards.reduce((acc, b) => acc + b.lists.reduce((s, l) => s + l.cards.length, 0), 0);
        },

        addBoard(name) {
            const clean = clamp(name || '', 60) || `Quadro ${this.state.boards.length + 1}`;
            const nb = {
                id: uid('brd'),
                name: clean,
                lists: [
                    { id: uid('lst'), title: 'Backlog', collapsed: false, cards: [] },
                    { id: uid('lst'), title: 'Fazendo', collapsed: false, cards: [] },
                    { id: uid('lst'), title: 'Feito', collapsed: false, cards: [] }
                ]
            };
            this.state.boards.push(nb);
            this.state.activeBoardId = nb.id;
            this.save();
            this.render();
            toast(`Quadro "${clean}" criado.`, 'success');
        },

        deleteActiveBoard() {
            if (this.state.boards.length <= 1) {
                toast('Mantenha ao menos um quadro ativo.', 'warning');
                return;
            }
            if (!this.state.confirmDeleteBoard) {
                this.state.confirmDeleteBoard = true;
                this.renderHeader();
                setTimeout(() => {
                    if (this.state.confirmDeleteBoard) {
                        this.state.confirmDeleteBoard = false;
                        this.renderHeader();
                    }
                }, 3500);
                return;
            }
            const cur = this.getActiveBoard();
            this.state.boards = this.state.boards.filter(b => b.id !== cur.id);
            this.state.activeBoardId = this.state.boards[0].id;
            this.state.confirmDeleteBoard = false;
            this.save();
            this.render();
            toast(`Quadro "${cur.name}" excluído.`, 'info');
        },

        addList(title) {
            const clean = clamp(title || '', 50);
            if (!clean) return;
            const board = this.getActiveBoard();
            if (!board) return;
            board.lists.push({ id: uid('lst'), title: clean, collapsed: false, cards: [] });
            this.save();
            this.render();
        },

        moveList(listId, dir) {
            const board = this.getActiveBoard();
            if (!board) return;
            const idx = board.lists.findIndex(l => l.id === listId);
            const next = idx + dir;
            if (idx < 0 || next < 0 || next >= board.lists.length) return;
            const [item] = board.lists.splice(idx, 1);
            board.lists.splice(next, 0, item);
            this.save();
            this.renderLists();
        },

        deleteList(listId) {
            const board = this.getActiveBoard();
            if (!board) return;
            board.lists = board.lists.filter(l => l.id !== listId);
            this.save();
            this.render();
        },

        addCard(listId, text, tag = 'normal') {
            const clean = clamp(text || '', 240);
            if (!clean) return;
            const board = this.getActiveBoard();
            const list = board?.lists.find(l => l.id === listId);
            if (!list) return;
            list.cards.push({ id: uid('crd'), text: clean, notes: '', tag: this.TAG_META[tag] ? tag : 'normal', done: false });
            this.save();
            this.render();
        },

        moveCard(fromListId, cardId, targetListId, targetIdx = null) {
            const board = this.getActiveBoard();
            if (!board) return;
            const src = board.lists.find(l => l.id === fromListId);
            const dst = board.lists.find(l => l.id === targetListId);
            if (!src || !dst) return;
            const idx = src.cards.findIndex(c => c.id === cardId);
            if (idx < 0) return;
            const [card] = src.cards.splice(idx, 1);
            if (targetIdx != null && targetIdx >= 0 && targetIdx <= dst.cards.length) {
                dst.cards.splice(targetIdx, 0, card);
            } else {
                dst.cards.push(card);
            }
            this.save();
            this.render();
        },

        moveCardStep(listId, cardId, dir) {
            const board = this.getActiveBoard();
            if (!board) return;
            const lIdx = board.lists.findIndex(l => l.id === listId);
            const targetIdx = lIdx + dir;
            if (lIdx < 0 || targetIdx < 0 || targetIdx >= board.lists.length) return;
            this.moveCard(listId, cardId, board.lists[targetIdx].id);
        },

        toggleCardDone(listId, cardId) {
            const board = this.getActiveBoard();
            const card = board?.lists.find(l => l.id === listId)?.cards.find(c => c.id === cardId);
            if (!card) return;
            card.done = !card.done;
            this.save();
            this.renderLists();
        },

        deleteCard(listId, cardId) {
            const board = this.getActiveBoard();
            const list = board?.lists.find(l => l.id === listId);
            if (!list) return;
            list.cards = list.cards.filter(c => c.id !== cardId);
            this.save();
            this.render();
        },

        exportJson() {
            downloadText(`societe_kanban_${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({
                version: 1,
                exportedAt: new Date().toISOString(),
                activeBoardId: this.state.activeBoardId,
                boards: this.state.boards
            }, null, 2));
            toast('Backup Kanban exportado!', 'success');
        },

        importJson(file) {
            if (!file) return;
            const reader = new FileReader();
            reader.onload = (ev) => {
                try {
                    const parsed = JSON.parse(String(ev.target?.result || ''));
                    if (!Array.isArray(parsed?.boards) || !parsed.boards.length) {
                        toast('Arquivo JSON inválido para o Kanban.', 'error');
                        return;
                    }
                    localStorage.setItem(this.STORAGE_KEY, JSON.stringify(parsed));
                    this.load();
                    this.render();
                    toast(`Importados ${this.state.boards.length} quadro(s)!`, 'success');
                } catch (_) {
                    toast('Erro ao importar JSON do Kanban.', 'error');
                }
            };
            reader.readAsText(file);
        },

        renderHeader() {
            const sel = document.getElementById('kb-board-select');
            const stats = document.getElementById('kb-stats-label');
            const delBtn = document.getElementById('kb-delete-board-btn');
            const renameForm = document.getElementById('kb-rename-board-form');
            const renameInp = document.getElementById('kb-rename-board-input');
            const board = this.getActiveBoard();

            if (sel) {
                sel.innerHTML = this.state.boards.map(b =>
                    `<option value="${esc(b.id)}">${esc(b.name)} (${b.lists.reduce((s, l) => s + l.cards.length, 0)})</option>`
                ).join('');
                if (board) sel.value = board.id;
            }
            if (stats && board) {
                const total = board.lists.reduce((s, l) => s + l.cards.length, 0);
                const done = board.lists.reduce((s, l) => s + l.cards.filter(c => c.done).length, 0);
                stats.textContent = `${board.lists.length} colunas · ${done}/${total} concluídos`;
            }
            if (delBtn) {
                delBtn.textContent = this.state.confirmDeleteBoard ? 'Confirmar?' : 'Excluir Quadro';
                delBtn.className = `px-2.5 py-1.5 rounded-xl text-[11px] font-bold transition ${
                    this.state.confirmDeleteBoard
                        ? 'bg-rose-600 text-white'
                        : 'bg-rose-500/12 text-rose-600 dark:text-rose-400 hover:bg-rose-500/20'
                }`;
            }
            if (renameForm && renameInp && board) {
                renameForm.classList.toggle('hidden', !this.state.renamingBoard);
                if (this.state.renamingBoard) renameInp.value = board.name;
            }
        },

        renderLists() {
            const wrap = document.getElementById('kb-columns-wrap');
            const board = this.getActiveBoard();
            if (!wrap || !board) return;
            const q = (this.state.searchQuery || '').trim().toLowerCase();

            if (!board.lists.length) {
                wrap.innerHTML = '<div class="w-full p-8 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-dashed border-slate-300 dark:border-slate-700 text-center text-xs text-slate-400">Nenhuma coluna ainda. Adicione uma nova coluna acima.</div>';
                return;
            }

            wrap.innerHTML = board.lists.map((list, idx) => {
                const visibleCards = q
                    ? list.cards.filter(c => `${c.text} ${c.notes || ''}`.toLowerCase().includes(q))
                    : list.cards;
                const isEditingTitle = this.state.editingListId === list.id;

                return `
                    <div data-kb-list="${esc(list.id)}" class="w-[290px] sm:w-[310px] shrink-0 rounded-2xl bg-slate-50/90 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/70 p-3 flex flex-col gap-2.5 max-h-[68vh]">
                        <div class="flex items-center justify-between gap-1.5">
                            ${isEditingTitle ? `
                                <form data-kb-rename-list-form="${esc(list.id)}" class="flex-1 flex gap-1">
                                    <input type="text" value="${esc(list.title)}" class="kb-list-title-inp flex-1 min-w-0 px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 text-xs font-bold focus:outline-none">
                                    <button type="submit" class="px-2 py-1 rounded-lg accent-bg text-white text-[10px] font-bold">OK</button>
                                </form>
                            ` : `
                                <button type="button" data-kb-edit-list="${esc(list.id)}" title="Clique para renomear coluna" class="flex items-center gap-1.5 min-w-0 text-left group">
                                    <span class="text-xs font-extrabold text-slate-800 dark:text-slate-100 truncate">${esc(list.title)}</span>
                                    <span class="px-1.5 py-0.2 rounded-full text-[10px] font-mono font-bold bg-slate-200/80 dark:bg-slate-700 text-slate-600 dark:text-slate-300">${visibleCards.length}</span>
                                </button>
                            `}
                            <div class="flex items-center gap-0.5 shrink-0">
                                <button type="button" data-kb-move-list="-1" data-kb-list-id="${esc(list.id)}" ${idx === 0 ? 'disabled' : ''} title="Mover coluna para esquerda" class="w-6 h-6 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 text-[10px] text-slate-500 ${idx === 0 ? 'opacity-30' : ''}"><i class="fas fa-chevron-left"></i></button>
                                <button type="button" data-kb-move-list="1" data-kb-list-id="${esc(list.id)}" ${idx === board.lists.length - 1 ? 'disabled' : ''} title="Mover coluna para direita" class="w-6 h-6 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 text-[10px] text-slate-500 ${idx === board.lists.length - 1 ? 'opacity-30' : ''}"><i class="fas fa-chevron-right"></i></button>
                                <button type="button" data-kb-collapse-list="${esc(list.id)}" title="${list.collapsed ? 'Expandir' : 'Recolher'}" class="w-6 h-6 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 text-[10px] text-slate-500"><i class="fas ${list.collapsed ? 'fa-expand-alt' : 'fa-compress-alt'}"></i></button>
                                <button type="button" data-kb-del-list="${esc(list.id)}" title="Remover coluna" class="w-6 h-6 rounded-lg hover:bg-rose-500/15 hover:text-rose-600 text-[10px] text-slate-400"><i class="fas fa-times"></i></button>
                            </div>
                        </div>

                        ${list.collapsed ? '' : `
                            <div data-kb-dropzone="${esc(list.id)}" class="flex-1 overflow-y-auto space-y-2 pr-0.5 min-h-[40px]">
                                ${visibleCards.map(card => {
                                    const tagInfo = this.TAG_META[card.tag] || this.TAG_META.normal;
                                    const isEd = this.state.editingCard?.cardId === card.id;
                                    if (isEd) {
                                        return `
                                            <form data-kb-save-card-form="${esc(list.id)}|${esc(card.id)}" class="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-sky-500/50 space-y-2 shadow-sm">
                                                <input type="text" name="text" value="${esc(card.text)}" required class="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold focus:outline-none">
                                                <textarea name="notes" rows="2" placeholder="Observações..." class="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] focus:outline-none">${esc(card.notes || '')}</textarea>
                                                <div class="flex items-center justify-between gap-2">
                                                    <select name="tag" class="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold">
                                                        ${Object.entries(this.TAG_META).map(([k, v]) => `<option value="${k}" ${card.tag === k ? 'selected' : ''}>${v.label}</option>`).join('')}
                                                    </select>
                                                    <div class="flex gap-1">
                                                        <button type="button" data-kb-cancel-card class="px-2 py-1 rounded-lg bg-slate-200 dark:bg-slate-700 text-[10px] font-bold">Cancelar</button>
                                                        <button type="submit" class="px-2.5 py-1 rounded-lg accent-bg text-white text-[10px] font-bold">Salvar</button>
                                                    </div>
                                                </div>
                                            </form>
                                        `;
                                    }
                                    return `
                                        <div draggable="true" data-kb-card="${esc(card.id)}" data-kb-from-list="${esc(list.id)}" class="group p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700/80 shadow-xs hover:border-slate-300 dark:hover:border-slate-600 transition cursor-grab active:cursor-grabbing space-y-1.5 ${card.done ? 'opacity-65' : ''}">
                                            <div class="flex items-start gap-2">
                                                <button type="button" data-kb-toggle-done="${esc(list.id)}|${esc(card.id)}" class="mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 transition ${card.done ? 'accent-bg border-transparent text-white' : 'border-slate-300 dark:border-slate-600'}">
                                                    ${card.done ? '<i class="fas fa-check text-[9px]"></i>' : ''}
                                                </button>
                                                <div class="flex-1 min-w-0">
                                                    <div class="text-xs font-semibold text-slate-800 dark:text-slate-100 leading-snug break-words ${card.done ? 'line-through text-slate-400' : ''}">${esc(card.text)}</div>
                                                    ${card.notes ? `<p class="text-[11px] text-slate-500 dark:text-slate-400 mt-1 break-words">${esc(card.notes)}</p>` : ''}
                                                </div>
                                            </div>
                                            <div class="flex items-center justify-between gap-1 pt-0.5">
                                                <span class="px-1.5 py-0.2 rounded text-[9px] font-bold ${tagInfo.cls}">${tagInfo.label}</span>
                                                <div class="flex items-center gap-0.5 opacity-80 group-hover:opacity-100">
                                                    <button type="button" data-kb-move-card="-1|${esc(list.id)}|${esc(card.id)}" ${idx === 0 ? 'disabled' : ''} title="Mover card para coluna anterior" class="w-5 h-5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-[9px] text-slate-500 ${idx === 0 ? 'opacity-25' : ''}"><i class="fas fa-arrow-left"></i></button>
                                                    <button type="button" data-kb-move-card="1|${esc(list.id)}|${esc(card.id)}" ${idx === board.lists.length - 1 ? 'disabled' : ''} title="Mover card para próxima coluna" class="w-5 h-5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-[9px] text-slate-500 ${idx === board.lists.length - 1 ? 'opacity-25' : ''}"><i class="fas fa-arrow-right"></i></button>
                                                    <button type="button" data-kb-edit-card="${esc(list.id)}|${esc(card.id)}" title="Editar card" class="w-5 h-5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-[9px] text-slate-500"><i class="fas fa-pen"></i></button>
                                                    <button type="button" data-kb-del-card="${esc(list.id)}|${esc(card.id)}" title="Excluir card" class="w-5 h-5 rounded hover:bg-rose-500/15 hover:text-rose-600 text-[9px] text-slate-400"><i class="fas fa-trash"></i></button>
                                                </div>
                                            </div>
                                        </div>
                                    `;
                                }).join('')}
                            </div>
                            <form data-kb-add-card-form="${esc(list.id)}" class="flex gap-1.5 pt-1">
                                <input type="text" placeholder="+ Novo card..." class="flex-1 min-w-0 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs focus:outline-none accent-ring">
                                <button type="submit" class="px-2.5 py-1.5 rounded-xl accent-bg text-white text-[11px] font-bold hover:brightness-110 transition">+</button>
                            </form>
                        `}
                    </div>
                `;
            }).join('');
        },

        render() {
            this.renderHeader();
            this.renderLists();
        },

        bindEvents() {
            this.load();
            document.getElementById('kb-board-select')?.addEventListener('change', e => {
                this.state.activeBoardId = e.target.value;
                this.state.confirmDeleteBoard = false;
                this.save();
                this.render();
            });
            document.getElementById('kb-new-board-btn')?.addEventListener('click', () => this.addBoard());
            document.getElementById('kb-rename-board-btn')?.addEventListener('click', () => {
                this.state.renamingBoard = !this.state.renamingBoard;
                this.renderHeader();
            });
            document.getElementById('kb-rename-board-form')?.addEventListener('submit', e => {
                e.preventDefault();
                const val = clamp(document.getElementById('kb-rename-board-input')?.value || '', 60);
                const board = this.getActiveBoard();
                if (val && board) {
                    board.name = val;
                    this.state.renamingBoard = false;
                    this.save();
                    this.renderHeader();
                }
            });
            document.getElementById('kb-delete-board-btn')?.addEventListener('click', () => this.deleteActiveBoard());
            document.getElementById('kb-add-list-form')?.addEventListener('submit', e => {
                e.preventDefault();
                const inp = document.getElementById('kb-new-list-input');
                if (inp?.value) {
                    this.addList(inp.value);
                    inp.value = '';
                }
            });
            document.getElementById('kb-search-input')?.addEventListener('input', e => {
                this.state.searchQuery = e.target.value || '';
                this.renderLists();
            });
            document.getElementById('kb-export-btn')?.addEventListener('click', () => this.exportJson());
            document.getElementById('kb-import-btn')?.addEventListener('click', () => document.getElementById('kb-import-file')?.click());
            document.getElementById('kb-import-file')?.addEventListener('change', e => {
                const f = e.target.files?.[0];
                if (f) this.importJson(f);
                e.target.value = '';
            });

            const wrap = document.getElementById('kb-columns-wrap');
            wrap?.addEventListener('submit', e => {
                const addCardForm = e.target.closest('[data-kb-add-card-form]');
                if (addCardForm) {
                    e.preventDefault();
                    const inp = addCardForm.querySelector('input');
                    if (inp?.value) this.addCard(addCardForm.dataset.kbAddCardForm, inp.value);
                    return;
                }
                const renForm = e.target.closest('[data-kb-rename-list-form]');
                if (renForm) {
                    e.preventDefault();
                    const lId = renForm.dataset.kbRenameListForm;
                    const val = clamp(renForm.querySelector('.kb-list-title-inp')?.value || '', 50);
                    const lst = this.getActiveBoard()?.lists.find(l => l.id === lId);
                    if (lst && val) lst.title = val;
                    this.state.editingListId = null;
                    this.save();
                    this.renderLists();
                    return;
                }
                const saveCardForm = e.target.closest('[data-kb-save-card-form]');
                if (saveCardForm) {
                    e.preventDefault();
                    const [listId, cardId] = saveCardForm.dataset.kbSaveCardForm.split('|');
                    const card = this.getActiveBoard()?.lists.find(l => l.id === listId)?.cards.find(c => c.id === cardId);
                    if (card) {
                        const txt = clamp(saveCardForm.querySelector('[name="text"]')?.value || '', 240);
                        if (txt) card.text = txt;
                        card.notes = clamp(saveCardForm.querySelector('[name="notes"]')?.value || '', 600);
                        card.tag = saveCardForm.querySelector('[name="tag"]')?.value || 'normal';
                    }
                    this.state.editingCard = null;
                    this.save();
                    this.renderLists();
                }
            });

            wrap?.addEventListener('click', e => {
                const t = e.target;
                const doneBtn = t.closest('[data-kb-toggle-done]');
                if (doneBtn) {
                    const [lId, cId] = doneBtn.dataset.kbToggleDone.split('|');
                    this.toggleCardDone(lId, cId);
                    return;
                }
                const mvCard = t.closest('[data-kb-move-card]');
                if (mvCard) {
                    const [dir, lId, cId] = mvCard.dataset.kbMoveCard.split('|');
                    this.moveCardStep(lId, cId, Number(dir));
                    return;
                }
                const edCard = t.closest('[data-kb-edit-card]');
                if (edCard) {
                    const [listId, cardId] = edCard.dataset.kbEditCard.split('|');
                    this.state.editingCard = { listId, cardId };
                    this.renderLists();
                    return;
                }
                if (t.closest('[data-kb-cancel-card]')) {
                    this.state.editingCard = null;
                    this.renderLists();
                    return;
                }
                const delCard = t.closest('[data-kb-del-card]');
                if (delCard) {
                    const [lId, cId] = delCard.dataset.kbDelCard.split('|');
                    this.deleteCard(lId, cId);
                    return;
                }
                const edList = t.closest('[data-kb-edit-list]');
                if (edList) {
                    this.state.editingListId = edList.dataset.kbEditList;
                    this.renderLists();
                    return;
                }
                const mvList = t.closest('[data-kb-move-list]');
                if (mvList) {
                    this.moveList(mvList.dataset.kbListId, Number(mvList.dataset.kbMoveList));
                    return;
                }
                const colList = t.closest('[data-kb-collapse-list]');
                if (colList) {
                    const lst = this.getActiveBoard()?.lists.find(l => l.id === colList.dataset.kbCollapseList);
                    if (lst) { lst.collapsed = !lst.collapsed; this.save(); this.renderLists(); }
                    return;
                }
                const delList = t.closest('[data-kb-del-list]');
                if (delList) {
                    this.deleteList(delList.dataset.kbDelList);
                }
            });

            // Drag & Drop nativo
            wrap?.addEventListener('dragstart', e => {
                const cardEl = e.target.closest('[data-kb-card]');
                if (!cardEl) return;
                this.state.dragPayload = { cardId: cardEl.dataset.kbCard, fromListId: cardEl.dataset.kbFromList };
                cardEl.classList.add('opacity-40');
            });
            wrap?.addEventListener('dragend', () => {
                this.state.dragPayload = null;
                wrap.querySelectorAll('[data-kb-card]').forEach(el => el.classList.remove('opacity-40'));
            });
            wrap?.addEventListener('dragover', e => {
                if (e.target.closest('[data-kb-dropzone]')) e.preventDefault();
            });
            wrap?.addEventListener('drop', e => {
                const zone = e.target.closest('[data-kb-dropzone]');
                if (!zone || !this.state.dragPayload) return;
                e.preventDefault();
                const targetListId = zone.dataset.kbDropzone;
                const { cardId, fromListId } = this.state.dragPayload;
                this.state.dragPayload = null;
                this.moveCard(fromListId, cardId, targetListId);
            });

            this.render();
        }
    };

    // =========================================================================
    // 2. LOCAMONOTESAPP (Bloco de Notas Local-First, baseado em DaiAoki/locamo)
    // =========================================================================
    const LocamoNotesApp = {
        STORAGE_KEY: 'societe_notes_v1',
        state: {
            categories: ['Geral', 'Projetos', 'Ideias', 'Snippets'],
            activeCategory: 'all',
            notes: [],
            activeNoteId: null,
            searchQuery: '',
            previewMode: false,
            confirmDeleteNote: false
        },

        load() {
            try {
                const raw = localStorage.getItem(this.STORAGE_KEY);
                if (raw) {
                    const p = JSON.parse(raw);
                    if (Array.isArray(p?.notes)) {
                        this.state.categories = Array.isArray(p.categories) && p.categories.length
                            ? p.categories.map(c => clamp(c, 32)).filter(Boolean)
                            : ['Geral', 'Projetos', 'Ideias'];
                        this.state.notes = p.notes.map(n => ({
                            id: String(n.id || uid('nt')),
                            title: clamp(n.title || 'Sem título', 120) || 'Sem título',
                            body: typeof n.body === 'string' ? n.body.slice(0, 50000) : '',
                            category: clamp(n.category || this.state.categories[0], 32) || this.state.categories[0],
                            pinned: Boolean(n.pinned),
                            updatedAt: Number(n.updatedAt) || Date.now()
                        }));
                        this.state.activeNoteId = this.state.notes[0]?.id || null;
                        return;
                    }
                }
            } catch (_) {}
            const n1 = {
                id: uid('nt'),
                title: 'Bem-vindo ao Notas Locamo',
                category: 'Geral',
                pinned: true,
                updatedAt: Date.now(),
                body: '# Notas Rápidas Locamo\n\n- Tudo é salvo **automaticamente** no navegador (`localStorage`).\n- Alterne entre **Editar** e **Preview Markdown** acima.\n- Exporte suas notas em `.md` ou faça backup completo em `.json`.\n'
            };
            this.state.notes = [n1];
            this.state.activeNoteId = n1.id;
            this.save();
        },

        save() {
            try {
                localStorage.setItem(this.STORAGE_KEY, JSON.stringify({
                    version: 1,
                    categories: this.state.categories,
                    notes: this.state.notes
                }));
            } catch (_) {}
            syncBadges();
        },

        getActiveNote() {
            return this.state.notes.find(n => n.id === this.state.activeNoteId) || null;
        },

        createNote() {
            const cat = this.state.activeCategory !== 'all' ? this.state.activeCategory : (this.state.categories[0] || 'Geral');
            const note = {
                id: uid('nt'),
                title: 'Nova Nota',
                category: cat,
                pinned: false,
                updatedAt: Date.now(),
                body: ''
            };
            this.state.notes.unshift(note);
            this.state.activeNoteId = note.id;
            this.state.previewMode = false;
            this.state.confirmDeleteNote = false;
            this.save();
            this.render();
            document.getElementById('locamo-title-input')?.focus();
        },

        deleteActiveNote() {
            const cur = this.getActiveNote();
            if (!cur) return;
            if (!this.state.confirmDeleteNote) {
                this.state.confirmDeleteNote = true;
                this.renderEditor();
                setTimeout(() => {
                    if (this.state.confirmDeleteNote) {
                        this.state.confirmDeleteNote = false;
                        this.renderEditor();
                    }
                }, 3500);
                return;
            }
            this.state.notes = this.state.notes.filter(n => n.id !== cur.id);
            this.state.activeNoteId = this.state.notes[0]?.id || null;
            this.state.confirmDeleteNote = false;
            this.save();
            this.render();
            toast('Nota removida.', 'info');
        },

        renderSidebar() {
            const catBox = document.getElementById('locamo-cat-tabs');
            const listBox = document.getElementById('locamo-notes-list');
            const catSelect = document.getElementById('locamo-note-category');

            if (catBox) {
                const cats = ['all', ...this.state.categories];
                catBox.innerHTML = cats.map(c => {
                    const active = this.state.activeCategory === c;
                    return `<button type="button" data-locamo-cat="${esc(c)}" class="px-2.5 py-1 rounded-xl text-[11px] font-bold transition ${active ? 'accent-bg text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}">${c === 'all' ? `Todas (${this.state.notes.length})` : esc(c)}</button>`;
                }).join('');
            }
            if (catSelect) {
                catSelect.innerHTML = this.state.categories.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
            }

            if (!listBox) return;
            const q = (this.state.searchQuery || '').trim().toLowerCase();
            let list = [...this.state.notes];
            if (this.state.activeCategory !== 'all') {
                list = list.filter(n => n.category === this.state.activeCategory);
            }
            if (q) {
                list = list.filter(n => `${n.title} ${n.body} ${n.category}`.toLowerCase().includes(q));
            }
            list.sort((a, b) => (b.pinned - a.pinned) || (b.updatedAt - a.updatedAt));

            if (!list.length) {
                listBox.innerHTML = '<div class="text-xs text-slate-400 text-center py-6">Nenhuma nota encontrada.</div>';
                return;
            }
            listBox.innerHTML = list.map(n => {
                const active = n.id === this.state.activeNoteId;
                return `
                    <button type="button" data-locamo-note="${esc(n.id)}" class="w-full text-left p-2.5 rounded-xl border transition ${active ? 'bg-white dark:bg-slate-900 border-emerald-500/50 shadow-xs' : 'bg-white/60 dark:bg-slate-900/50 border-slate-200/60 dark:border-slate-800 hover:bg-white dark:hover:bg-slate-900'}">
                        <div class="flex items-center justify-between gap-1.5">
                            <span class="text-xs font-bold truncate">${n.pinned ? '<i class="fas fa-thumbtack text-[9px] text-amber-500 mr-1"></i>' : ''}${esc(n.title || 'Sem título')}</span>
                            <span class="text-[9px] px-1.5 py-0.2 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 shrink-0">${esc(n.category)}</span>
                        </div>
                        <p class="text-[11px] text-slate-400 truncate mt-0.5">${esc((n.body || 'Nota vazia...').replace(/[#*_`>-]/g, ' ').trim())}</p>
                    </button>
                `;
            }).join('');
        },

        renderEditor() {
            const note = this.getActiveNote();
            const titleInp = document.getElementById('locamo-title-input');
            const bodyInp = document.getElementById('locamo-body-input');
            const prevBox = document.getElementById('locamo-preview-box');
            const catSel = document.getElementById('locamo-note-category');
            const pinBtn = document.getElementById('locamo-pin-btn');
            const delBtn = document.getElementById('locamo-delete-btn');
            const statsEl = document.getElementById('locamo-stats');
            const modeBtn = document.getElementById('locamo-preview-btn');

            if (!note) {
                if (titleInp) { titleInp.value = ''; titleInp.disabled = true; }
                if (bodyInp) { bodyInp.value = ''; bodyInp.disabled = true; }
                if (statsEl) statsEl.textContent = 'Crie uma nota para começar';
                return;
            }
            if (titleInp) { titleInp.disabled = false; titleInp.value = note.title; }
            if (bodyInp) { bodyInp.disabled = false; bodyInp.value = note.body; }
            if (catSel) catSel.value = this.state.categories.includes(note.category) ? note.category : this.state.categories[0];

            if (pinBtn) {
                pinBtn.className = `px-2.5 py-1.5 rounded-xl text-xs font-bold transition ${note.pinned ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300' : 'bg-slate-100 dark:bg-slate-800 text-slate-500'}`;
            }
            if (delBtn) {
                delBtn.textContent = this.state.confirmDeleteNote ? 'Confirmar?' : 'Excluir';
                delBtn.className = `px-2.5 py-1.5 rounded-xl text-xs font-bold transition ${this.state.confirmDeleteNote ? 'bg-rose-600 text-white' : 'bg-rose-500/12 text-rose-600 dark:text-rose-400'}`;
            }
            if (modeBtn) {
                modeBtn.innerHTML = this.state.previewMode
                    ? '<i class="fas fa-edit text-[10px] mr-1"></i>Editar'
                    : '<i class="fas fa-eye text-[10px] mr-1"></i>Preview';
            }

            if (bodyInp && prevBox) {
                bodyInp.classList.toggle('hidden', this.state.previewMode);
                prevBox.classList.toggle('hidden', !this.state.previewMode);
                if (this.state.previewMode) {
                    prevBox.innerHTML = JustToolsApp.renderMarkdownSafe(note.body || '*Sem conteúdo.*');
                }
            }

            if (statsEl) {
                const words = (note.body.trim().match(/\S+/g) || []).length;
                const chars = note.body.length;
                statsEl.textContent = `${words} palavras · ${chars} caracteres · Salvo ${new Date(note.updatedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
            }
        },

        render() {
            this.renderSidebar();
            this.renderEditor();
        },

        bindEvents() {
            this.load();
            document.getElementById('locamo-new-btn')?.addEventListener('click', () => this.createNote());
            document.getElementById('locamo-search-input')?.addEventListener('input', e => {
                this.state.searchQuery = e.target.value || '';
                this.renderSidebar();
            });
            document.getElementById('locamo-cat-tabs')?.addEventListener('click', e => {
                const b = e.target.closest('[data-locamo-cat]');
                if (b) {
                    this.state.activeCategory = b.dataset.locamoCat;
                    this.renderSidebar();
                }
            });
            document.getElementById('locamo-add-cat-form')?.addEventListener('submit', e => {
                e.preventDefault();
                const inp = document.getElementById('locamo-new-cat-input');
                const name = clamp(inp?.value || '', 32);
                if (name && !this.state.categories.includes(name)) {
                    this.state.categories.push(name);
                    this.state.activeCategory = name;
                    if (inp) inp.value = '';
                    this.save();
                    this.render();
                }
            });
            document.getElementById('locamo-notes-list')?.addEventListener('click', e => {
                const b = e.target.closest('[data-locamo-note]');
                if (b) {
                    this.state.activeNoteId = b.dataset.locamoNote;
                    this.state.confirmDeleteNote = false;
                    this.render();
                }
            });
            document.getElementById('locamo-title-input')?.addEventListener('input', e => {
                const n = this.getActiveNote();
                if (!n) return;
                n.title = clamp(e.target.value, 120) || 'Sem título';
                n.updatedAt = Date.now();
                this.save();
                this.renderSidebar();
            });
            document.getElementById('locamo-body-input')?.addEventListener('input', e => {
                const n = this.getActiveNote();
                if (!n) return;
                n.body = e.target.value.slice(0, 50000);
                n.updatedAt = Date.now();
                this.save();
                const statsEl = document.getElementById('locamo-stats');
                if (statsEl) {
                    const words = (n.body.trim().match(/\S+/g) || []).length;
                    statsEl.textContent = `${words} palavras · ${n.body.length} caracteres · Salvo agora`;
                }
            });
            document.getElementById('locamo-note-category')?.addEventListener('change', e => {
                const n = this.getActiveNote();
                if (!n) return;
                n.category = e.target.value;
                n.updatedAt = Date.now();
                this.save();
                this.renderSidebar();
            });
            document.getElementById('locamo-pin-btn')?.addEventListener('click', () => {
                const n = this.getActiveNote();
                if (!n) return;
                n.pinned = !n.pinned;
                this.save();
                this.render();
            });
            document.getElementById('locamo-preview-btn')?.addEventListener('click', () => {
                this.state.previewMode = !this.state.previewMode;
                this.renderEditor();
            });
            document.getElementById('locamo-copy-btn')?.addEventListener('click', () => {
                const n = this.getActiveNote();
                if (!n) return;
                navigator.clipboard?.writeText(`# ${n.title}\n\n${n.body}`).catch(() => {});
                toast('Nota copiada!', 'success');
            });
            document.getElementById('locamo-dl-md-btn')?.addEventListener('click', () => {
                const n = this.getActiveNote();
                if (!n) return;
                const slug = (n.title || 'nota').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'nota';
                downloadText(`${slug}.md`, `# ${n.title}\n\n${n.body}`, 'text/markdown;charset=utf-8;');
            });
            document.getElementById('locamo-delete-btn')?.addEventListener('click', () => this.deleteActiveNote());
            document.getElementById('locamo-export-json-btn')?.addEventListener('click', () => {
                downloadText(`societe_notas_${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({
                    categories: this.state.categories,
                    notes: this.state.notes
                }, null, 2));
                toast('Backup das notas exportado!', 'success');
            });
            document.getElementById('locamo-import-btn')?.addEventListener('click', () => document.getElementById('locamo-import-file')?.click());
            document.getElementById('locamo-import-file')?.addEventListener('change', e => {
                const f = e.target.files?.[0];
                if (!f) return;
                const r = new FileReader();
                r.onload = (ev) => {
                    try {
                        const d = JSON.parse(String(ev.target?.result || ''));
                        if (Array.isArray(d?.notes)) {
                            localStorage.setItem(this.STORAGE_KEY, JSON.stringify(d));
                            this.load();
                            this.render();
                            toast('Notas importadas!', 'success');
                        } else if (Array.isArray(d?.pages)) {
                            // Compatibilidade com exportação legada do locamo.html
                            this.state.notes = d.pages.map(p => ({
                                id: uid('nt'),
                                title: clamp(p.name || 'Nota', 120),
                                category: clamp(p.category || 'Geral', 32) || 'Geral',
                                pinned: false,
                                updatedAt: Date.now(),
                                body: String(p.content || '')
                            }));
                            this.state.activeNoteId = this.state.notes[0]?.id || null;
                            this.save();
                            this.render();
                            toast('Backup legado Locamo importado!', 'success');
                        } else {
                            toast('JSON inválido para notas.', 'error');
                        }
                    } catch (_) {
                        toast('Falha ao importar notas.', 'error');
                    }
                };
                r.readAsText(f);
                e.target.value = '';
            });
            this.render();
        }
    };

    // =========================================================================
    // 3. EXPENSETRACKERAPP (Gastos & Orçamento, baseado em sonivachi/Expense-Tracker)
    // =========================================================================
    const ExpenseTrackerApp = {
        STORAGE_KEY: 'societe_expenses_v1',
        COLORS: ['#00A86B', '#0ea5e9', '#f59e0b', '#f43f5e', '#8b5cf6', '#ec4899', '#14b8a6', '#64748b'],
        DEFAULT_CATS: [
            { name: 'Alimentação', color: '#00A86B', budget: 1200 },
            { name: 'Moradia', color: '#0ea5e9', budget: 2500 },
            { name: 'Transporte', color: '#f59e0b', budget: 600 },
            { name: 'Saúde', color: '#f43f5e', budget: 400 },
            { name: 'Lazer', color: '#8b5cf6', budget: 500 },
            { name: 'Assinaturas', color: '#14b8a6', budget: 250 }
        ],
        state: {
            currency: 'BRL',
            month: new Date().toISOString().slice(0, 7),
            view: 'dashboard', // dashboard | entries | budgets
            categories: [],
            expenses: [],
            filterCat: '',
            searchQuery: '',
            editingId: null
        },

        formatMoney(val) {
            const num = Number(val) || 0;
            const map = {
                BRL: { locale: 'pt-BR', currency: 'BRL' },
                USD: { locale: 'en-US', currency: 'USD' },
                EUR: { locale: 'de-DE', currency: 'EUR' }
            };
            const cfg = map[this.state.currency] || map.BRL;
            return new Intl.NumberFormat(cfg.locale, { style: 'currency', currency: cfg.currency }).format(num);
        },

        load() {
            try {
                const raw = localStorage.getItem(this.STORAGE_KEY);
                if (raw) {
                    const p = JSON.parse(raw);
                    this.state.currency = ['BRL', 'USD', 'EUR'].includes(p?.currency) ? p.currency : 'BRL';
                    this.state.categories = Array.isArray(p?.categories) && p.categories.length
                        ? p.categories.map((c, idx) => ({
                            name: clamp(c.name || 'Outros', 30),
                            color: c.color || this.COLORS[idx % this.COLORS.length],
                            budget: Math.max(0, Number(c.budget) || 0)
                        })).filter(c => c.name)
                        : [...this.DEFAULT_CATS];
                    this.state.expenses = (Array.isArray(p?.expenses) ? p.expenses : []).map(e => ({
                        id: String(e.id || uid('exp')),
                        date: /^\d{4}-\d{2}-\d{2}$/.test(String(e.date || '')) ? e.date : new Date().toISOString().slice(0, 10),
                        category: clamp(e.category || 'Outros', 30),
                        desc: clamp(e.desc || 'Despesa', 120),
                        method: clamp(e.method || 'PIX', 24) || 'PIX',
                        amount: Math.max(0, Number(e.amount) || 0)
                    })).filter(e => e.amount > 0);
                    return;
                }
            } catch (_) {}
            this.state.categories = this.DEFAULT_CATS.map(c => ({ ...c }));
            this.state.expenses = [];
        },

        save() {
            try {
                localStorage.setItem(this.STORAGE_KEY, JSON.stringify({
                    version: 1,
                    currency: this.state.currency,
                    categories: this.state.categories,
                    expenses: this.state.expenses
                }));
            } catch (_) {}
            syncBadges();
        },

        loadSampleData() {
            const ym = this.state.month;
            const prevDate = (offsetMonths, day) => {
                const [y, m] = ym.split('-').map(Number);
                const d = new Date(y, m - 1 - offsetMonths, day);
                return d.toISOString().slice(0, 10);
            };
            this.state.expenses = [
                { id: uid('exp'), date: `${ym}-02`, category: 'Moradia', desc: 'Aluguel & Condomínio', method: 'PIX', amount: 2150 },
                { id: uid('exp'), date: `${ym}-04`, category: 'Alimentação', desc: 'Supermercado mensal', method: 'Cartão', amount: 640.5 },
                { id: uid('exp'), date: `${ym}-06`, category: 'Transporte', desc: 'Combustível', method: 'Débito', amount: 220 },
                { id: uid('exp'), date: `${ym}-07`, category: 'Assinaturas', desc: 'Fibra Internet + Cloud', method: 'Cartão', amount: 169.9 },
                { id: uid('exp'), date: `${ym}-08`, category: 'Lazer', desc: 'Cinema & Jantar', method: 'PIX', amount: 185 },
                { id: uid('exp'), date: prevDate(1, 15), category: 'Alimentação', desc: 'Mercado', method: 'Cartão', amount: 980 },
                { id: uid('exp'), date: prevDate(1, 5), category: 'Moradia', desc: 'Aluguel', method: 'PIX', amount: 2150 },
                { id: uid('exp'), date: prevDate(2, 10), category: 'Transporte', desc: 'Revisão', method: 'Cartão', amount: 490 }
            ];
            this.save();
            this.render();
            toast('Lançamentos de exemplo carregados!', 'success');
        },

        getMonthExpenses(ym = this.state.month) {
            return this.state.expenses.filter(e => e.date.startsWith(ym));
        },

        renderDashboard() {
            const monthExp = this.getMonthExpenses();
            const total = monthExp.reduce((s, e) => s + e.amount, 0);
            const totalBudget = this.state.categories.reduce((s, c) => s + (c.budget || 0), 0);
            const remaining = totalBudget - total;

            const byCat = new Map();
            monthExp.forEach(e => byCat.set(e.category, (byCat.get(e.category) || 0) + e.amount));
            const sortedCats = [...byCat.entries()].sort((a, b) => b[1] - a[1]);
            const topCat = sortedCats[0];

            const [y, m] = this.state.month.split('-').map(Number);
            const now = new Date();
            const isCurMonth = now.getFullYear() === y && (now.getMonth() + 1) === m;
            const daysDiv = isCurMonth ? Math.max(1, now.getDate()) : new Date(y, m, 0).getDate();
            const dailyAvg = total / daysDiv;

            const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
            setTxt('exp-kpi-total', this.formatMoney(total));
            setTxt('exp-kpi-budget', totalBudget > 0 ? this.formatMoney(remaining) : 'Sem limite');
            setTxt('exp-kpi-top', topCat ? topCat[0] : '--');
            setTxt('exp-kpi-top-sub', topCat ? `${this.formatMoney(topCat[1])} (${total ? Math.round((topCat[1] / total) * 100) : 0}%)` : 'Sem gastos');
            setTxt('exp-kpi-daily', this.formatMoney(dailyAvg));

            // Gráfico Donut SVG + Legenda
            const svgEl = document.getElementById('exp-donut-svg');
            const legendEl = document.getElementById('exp-donut-legend');
            if (svgEl && legendEl) {
                if (!sortedCats.length || total <= 0) {
                    svgEl.innerHTML = '<circle cx="60" cy="60" r="44" fill="none" stroke="currentColor" stroke-width="14" class="text-slate-200 dark:text-slate-700" />';
                    legendEl.innerHTML = '<li class="text-xs text-slate-400">Sem lançamentos neste mês.</li>';
                } else {
                    const r = 44;
                    const c = 2 * Math.PI * r;
                    let offset = 0;
                    svgEl.innerHTML = sortedCats.map(([catName, val], idx) => {
                        const catMeta = this.state.categories.find(ct => ct.name === catName);
                        const color = catMeta?.color || this.COLORS[idx % this.COLORS.length];
                        const pct = val / total;
                        const dash = pct * c;
                        const seg = `<circle cx="60" cy="60" r="${r}" fill="none" stroke="${color}" stroke-width="14" stroke-dasharray="${dash.toFixed(2)} ${c.toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 60 60)" />`;
                        offset += dash;
                        return seg;
                    }).join('');
                    legendEl.innerHTML = sortedCats.map(([catName, val], idx) => {
                        const catMeta = this.state.categories.find(ct => ct.name === catName);
                        const color = catMeta?.color || this.COLORS[idx % this.COLORS.length];
                        const pct = Math.round((val / total) * 100);
                        return `
                            <li class="flex items-center justify-between gap-2 text-xs">
                                <span class="flex items-center gap-2 min-w-0">
                                    <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${color}"></span>
                                    <span class="truncate font-semibold">${esc(catName)}</span>
                                </span>
                                <span class="font-mono font-bold shrink-0">${this.formatMoney(val)} <span class="text-slate-400 font-normal">(${pct}%)</span></span>
                            </li>
                        `;
                    }).join('');
                }
            }

            // Receipt Card ("Nota Mensal")
            const recMonth = document.getElementById('exp-receipt-month');
            const recLines = document.getElementById('exp-receipt-lines');
            const recTotal = document.getElementById('exp-receipt-total');
            if (recMonth) recMonth.textContent = this.state.month;
            if (recTotal) recTotal.textContent = this.formatMoney(total);
            if (recLines) {
                recLines.innerHTML = sortedCats.length
                    ? sortedCats.map(([catName, val]) => `
                        <div class="flex items-center justify-between text-[11px] font-mono border-b border-dashed border-slate-300 dark:border-slate-700 py-1">
                            <span class="truncate">${esc(catName)}</span>
                            <span class="font-bold">${this.formatMoney(val)}</span>
                        </div>
                    `).join('')
                    : '<div class="text-[11px] font-mono text-slate-400 text-center py-3">Sem itens lançados</div>';
            }

            // Tendência 6 meses
            const trendBox = document.getElementById('exp-trend-bars');
            if (trendBox) {
                const months = [];
                for (let i = 5; i >= 0; i--) {
                    const d = new Date(y, m - 1 - i, 1);
                    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
                    const sum = this.state.expenses.filter(e => e.date.startsWith(key)).reduce((s, e) => s + e.amount, 0);
                    months.push({ key, label: d.toLocaleDateString('pt-BR', { month: 'short' }), sum });
                }
                const maxVal = Math.max(1, ...months.map(x => x.sum));
                trendBox.innerHTML = months.map(mm => {
                    const hPct = Math.max(4, Math.round((mm.sum / maxVal) * 100));
                    const isActive = mm.key === this.state.month;
                    return `
                        <div class="flex-1 flex flex-col items-center gap-1 min-w-0">
                            <span class="text-[9px] font-mono text-slate-400 truncate max-w-full">${mm.sum > 0 ? this.formatMoney(mm.sum) : '-'}</span>
                            <div class="w-full h-24 bg-slate-100 dark:bg-slate-800 rounded-xl flex items-end overflow-hidden p-1">
                                <div class="w-full rounded-lg transition-all ${isActive ? 'accent-bg' : 'bg-sky-500/70'}" style="height:${mm.sum > 0 ? hPct : 4}%"></div>
                            </div>
                            <span class="text-[10px] font-bold uppercase ${isActive ? 'accent-text' : 'text-slate-400'}">${esc(mm.label)}</span>
                        </div>
                    `;
                }).join('');
            }
        },

        renderEntries() {
            const catSel = document.getElementById('exp-cat-select');
            const filterSel = document.getElementById('exp-filter-cat');
            if (catSel) {
                const prev = catSel.value;
                catSel.innerHTML = this.state.categories.map(c => `<option value="${esc(c.name)}">${esc(c.name)}</option>`).join('');
                if (prev && this.state.categories.some(c => c.name === prev)) catSel.value = prev;
            }
            if (filterSel) {
                const prev = filterSel.value;
                filterSel.innerHTML = `<option value="">Todas categorias</option>` + this.state.categories.map(c => `<option value="${esc(c.name)}">${esc(c.name)}</option>`).join('');
                filterSel.value = prev;
            }

            const tbody = document.getElementById('exp-table-body');
            if (!tbody) return;
            const q = (this.state.searchQuery || '').trim().toLowerCase();
            let list = this.getMonthExpenses();
            if (this.state.filterCat) list = list.filter(e => e.category === this.state.filterCat);
            if (q) list = list.filter(e => `${e.desc} ${e.category} ${e.method}`.toLowerCase().includes(q));
            list.sort((a, b) => b.date.localeCompare(a.date));

            if (!list.length) {
                tbody.innerHTML = '<tr><td colspan="6" class="py-6 text-center text-xs text-slate-400">Nenhum gasto neste mês/filtro.</td></tr>';
                return;
            }
            tbody.innerHTML = list.map(item => `
                <tr class="border-b border-slate-100 dark:border-slate-800/80 text-xs">
                    <td class="py-2 pr-2 font-mono text-[11px] text-slate-400 whitespace-nowrap">${esc(item.date.split('-').reverse().join('/'))}</td>
                    <td class="py-2 px-2"><span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 dark:bg-slate-800">${esc(item.category)}</span></td>
                    <td class="py-2 px-2 font-semibold">${esc(item.desc)}</td>
                    <td class="py-2 px-2 text-slate-400">${esc(item.method)}</td>
                    <td class="py-2 px-2 font-mono font-extrabold text-right text-rose-600 dark:text-rose-400">${this.formatMoney(item.amount)}</td>
                    <td class="py-2 pl-2 text-right whitespace-nowrap">
                        <button type="button" data-exp-edit="${esc(item.id)}" class="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-[10px] font-bold mr-1">Editar</button>
                        <button type="button" data-exp-del="${esc(item.id)}" class="px-2 py-0.5 rounded-lg bg-rose-500/12 text-rose-600 text-[10px] font-bold">Excluir</button>
                    </td>
                </tr>
            `).join('');
        },

        renderBudgets() {
            const box = document.getElementById('exp-budgets-list');
            if (!box) return;
            const monthExp = this.getMonthExpenses();
            box.innerHTML = this.state.categories.map(cat => {
                const spent = monthExp.filter(e => e.category === cat.name).reduce((s, e) => s + e.amount, 0);
                const limit = Number(cat.budget) || 0;
                const pct = limit > 0 ? Math.min(100, Math.round((spent / limit) * 100)) : 0;
                const barCls = pct >= 100 ? 'bg-rose-500' : (pct >= 75 ? 'bg-amber-500' : 'bg-emerald-500');
                return `
                    <div class="p-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 space-y-2">
                        <div class="flex flex-wrap items-center justify-between gap-2">
                            <span class="flex items-center gap-2 text-xs font-bold">
                                <span class="w-3 h-3 rounded-full" style="background:${esc(cat.color)}"></span>
                                <span>${esc(cat.name)}</span>
                            </span>
                            <div class="flex items-center gap-2">
                                <span class="text-[11px] font-mono text-slate-500">${this.formatMoney(spent)} /</span>
                                <input type="number" min="0" step="50" data-exp-budget-inp="${esc(cat.name)}" value="${limit}" class="w-24 px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-mono font-bold text-right">
                                <button type="button" data-exp-del-cat="${esc(cat.name)}" title="Remover categoria" class="w-6 h-6 rounded-lg hover:bg-rose-500/15 text-rose-500 text-[10px]"><i class="fas fa-times"></i></button>
                            </div>
                        </div>
                        ${limit > 0 ? `
                            <div class="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                                <div class="h-full ${barCls} transition-all" style="width:${pct}%"></div>
                            </div>
                        ` : '<div class="text-[10px] text-slate-400">Defina um limite mensal acima para acompanhar a barra de progresso.</div>'}
                    </div>
                `;
            }).join('');
        },

        render() {
            document.querySelectorAll('.exp-view-pane').forEach(p => {
                p.classList.toggle('hidden', p.dataset.expPane !== this.state.view);
            });
            document.querySelectorAll('.exp-tab-btn').forEach(b => {
                const act = b.dataset.expTab === this.state.view;
                b.className = `exp-tab-btn px-3 py-1.5 rounded-xl text-xs font-bold transition ${act ? 'accent-bg text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}`;
            });
            const mInp = document.getElementById('exp-month-picker');
            if (mInp) mInp.value = this.state.month;
            const curSel = document.getElementById('exp-currency-select');
            if (curSel) curSel.value = this.state.currency;
            document.getElementById('exp-sample-btn')?.classList.toggle('hidden', this.state.expenses.length > 0);

            this.renderDashboard();
            this.renderEntries();
            this.renderBudgets();
        },

        bindEvents() {
            this.load();
            const dInp = document.getElementById('exp-date-input');
            if (dInp && !dInp.value) dInp.value = new Date().toISOString().slice(0, 10);

            document.querySelectorAll('.exp-tab-btn').forEach(btn => {
                btn.addEventListener('click', () => {
                    this.state.view = btn.dataset.expTab;
                    this.render();
                });
            });
            document.getElementById('exp-month-picker')?.addEventListener('change', e => {
                if (e.target.value) { this.state.month = e.target.value; this.render(); }
            });
            document.getElementById('exp-currency-select')?.addEventListener('change', e => {
                this.state.currency = e.target.value;
                this.save();
                this.render();
            });
            document.getElementById('exp-sample-btn')?.addEventListener('click', () => this.loadSampleData());
            document.getElementById('exp-form')?.addEventListener('submit', e => {
                e.preventDefault();
                const date = document.getElementById('exp-date-input')?.value || new Date().toISOString().slice(0, 10);
                const category = document.getElementById('exp-cat-select')?.value || 'Geral';
                const desc = clamp(document.getElementById('exp-desc-input')?.value || '', 120);
                const method = document.getElementById('exp-method-select')?.value || 'PIX';
                const amount = Number.parseFloat(document.getElementById('exp-amount-input')?.value || '0');
                if (!desc || !Number.isFinite(amount) || amount <= 0) {
                    toast('Informe descrição e valor válido.', 'warning');
                    return;
                }
                if (this.state.editingId) {
                    const target = this.state.expenses.find(x => x.id === this.state.editingId);
                    if (target) Object.assign(target, { date, category, desc, method, amount });
                    this.state.editingId = null;
                    document.getElementById('exp-submit-btn').textContent = '+ Registrar Gasto';
                } else {
                    this.state.expenses.push({ id: uid('exp'), date, category, desc, method, amount });
                    this.state.month = date.slice(0, 7);
                }
                document.getElementById('exp-desc-input').value = '';
                document.getElementById('exp-amount-input').value = '';
                this.save();
                this.render();
                toast('Lançamento salvo!', 'success');
            });

            document.getElementById('exp-filter-cat')?.addEventListener('change', e => {
                this.state.filterCat = e.target.value;
                this.renderEntries();
            });
            document.getElementById('exp-search-input')?.addEventListener('input', e => {
                this.state.searchQuery = e.target.value || '';
                this.renderEntries();
            });
            document.getElementById('exp-table-body')?.addEventListener('click', e => {
                const ed = e.target.closest('[data-exp-edit]');
                if (ed) {
                    const item = this.state.expenses.find(x => x.id === ed.dataset.expEdit);
                    if (!item) return;
                    this.state.editingId = item.id;
                    document.getElementById('exp-date-input').value = item.date;
                    document.getElementById('exp-cat-select').value = item.category;
                    document.getElementById('exp-desc-input').value = item.desc;
                    document.getElementById('exp-method-select').value = item.method;
                    document.getElementById('exp-amount-input').value = String(item.amount);
                    document.getElementById('exp-submit-btn').textContent = 'Salvar Alteração';
                    return;
                }
                const del = e.target.closest('[data-exp-del]');
                if (del) {
                    this.state.expenses = this.state.expenses.filter(x => x.id !== del.dataset.expDel);
                    this.save();
                    this.render();
                }
            });

            document.getElementById('exp-budgets-list')?.addEventListener('change', e => {
                const inp = e.target.closest('[data-exp-budget-inp]');
                if (inp) {
                    const cat = this.state.categories.find(c => c.name === inp.dataset.expBudgetInp);
                    if (cat) {
                        cat.budget = Math.max(0, Number(inp.value) || 0);
                        this.save();
                        this.renderDashboard();
                    }
                }
            });
            document.getElementById('exp-budgets-list')?.addEventListener('click', e => {
                const del = e.target.closest('[data-exp-del-cat]');
                if (del && this.state.categories.length > 1) {
                    this.state.categories = this.state.categories.filter(c => c.name !== del.dataset.expDelCat);
                    this.save();
                    this.render();
                }
            });
            document.getElementById('exp-add-cat-form')?.addEventListener('submit', e => {
                e.preventDefault();
                const name = clamp(document.getElementById('exp-new-cat-name')?.value || '', 30);
                const budget = Math.max(0, Number(document.getElementById('exp-new-cat-budget')?.value) || 0);
                if (!name || this.state.categories.some(c => c.name.toLowerCase() === name.toLowerCase())) return;
                this.state.categories.push({ name, color: this.COLORS[this.state.categories.length % this.COLORS.length], budget });
                e.target.reset();
                this.save();
                this.render();
            });
            document.getElementById('exp-export-json-btn')?.addEventListener('click', () => {
                downloadText(`societe_gastos_${this.state.month}.json`, JSON.stringify({
                    currency: this.state.currency,
                    categories: this.state.categories,
                    expenses: this.state.expenses
                }, null, 2));
                toast('Backup financeiro exportado!', 'success');
            });
            document.getElementById('exp-export-csv-btn')?.addEventListener('click', () => {
                const rows = [['Data', 'Categoria', 'Descricao', 'Metodo', 'Valor'].join(';')];
                this.state.expenses.forEach(e => rows.push([e.date, `"${e.category}"`, `"${e.desc.replace(/"/g, '""')}"`, `"${e.method}"`, e.amount.toFixed(2)].join(';')));
                downloadText(`societe_gastos_${this.state.month}.csv`, '\ufeff' + rows.join('\n'), 'text/csv;charset=utf-8;');
            });
            document.getElementById('exp-import-btn')?.addEventListener('click', () => document.getElementById('exp-import-file')?.click());
            document.getElementById('exp-import-file')?.addEventListener('change', e => {
                const f = e.target.files?.[0];
                if (!f) return;
                const r = new FileReader();
                r.onload = (ev) => {
                    try {
                        const p = JSON.parse(String(ev.target?.result || ''));
                        if (Array.isArray(p?.expenses)) {
                            localStorage.setItem(this.STORAGE_KEY, JSON.stringify(p));
                            this.load();
                            this.render();
                            toast('Dados financeiros importados!', 'success');
                        }
                    } catch (_) { toast('JSON inválido.', 'error'); }
                };
                r.readAsText(f);
                e.target.value = '';
            });
            this.render();
        }
    };

    // =========================================================================
    // 4. GUBBINSASSETSAPP (Patrimônio, Locais & Empréstimos - MIT BootBlock/Gubbins)
    // =========================================================================
    const GubbinsAssetsApp = {
        STORAGE_KEY: 'societe_gubbins_v1',
        state: {
            locations: ['Escritório > Rack Principal', 'Laboratório > Bancada A', 'Almoxarifado > Caixa 01'],
            assets: [],
            loans: [],
            searchQuery: '',
            filterLocation: 'all',
            filterCondition: 'all',
            editingId: null,
            labelAssetId: null
        },

        load() {
            try {
                const raw = localStorage.getItem(this.STORAGE_KEY);
                if (raw) {
                    const p = JSON.parse(raw);
                    this.state.locations = Array.isArray(p?.locations) && p.locations.length ? p.locations : ['Escritório > Rack Principal'];
                    this.state.assets = Array.isArray(p?.assets) ? p.assets : [];
                    this.state.loans = Array.isArray(p?.loans) ? p.loans : [];
                    return;
                }
            } catch (_) {}
        },

        save() {
            try {
                localStorage.setItem(this.STORAGE_KEY, JSON.stringify({
                    version: 1,
                    locations: this.state.locations,
                    assets: this.state.assets,
                    loans: this.state.loans
                }));
            } catch (_) {}
            syncBadges();
        },

        loadSampleData() {
            this.state.locations = ['Escritório > Rack Principal', 'Laboratório > Bancada A', 'Maleta de Campo'];
            const a1 = { id: uid('ast'), name: 'MikroTik RB5009', location: 'Escritório > Rack Principal', mode: 'Serializado', qty: 1, serial: 'MK-RB5009-882', value: 1850, warrantyUntil: '2027-06-30', condition: 'Novo', notes: 'Roteador core Gigabit/SFP+' };
            const a2 = { id: uid('ast'), name: 'Analisador Fluke LinkIQ', location: 'Maleta de Campo', mode: 'Serializado', qty: 1, serial: 'FLK-LIQ-109', value: 6900, warrantyUntil: '2026-02-01', condition: 'Atenção', notes: 'Calibração anual pendente' };
            const a3 = { id: uid('ast'), name: 'ESP32-S3 DevKit', location: 'Laboratório > Bancada A', mode: 'Granel', qty: 8, serial: 'ESP32-S3-N16', value: 45, warrantyUntil: '', condition: 'Bom', notes: 'Protótipos IoT' };
            this.state.assets = [a1, a2, a3];
            this.state.loans = [
                { id: uid('ln'), assetId: a2.id, assetName: a2.name, borrower: 'Equipe Campo N2', dueDate: new Date(Date.now() - 86400000).toISOString().slice(0, 10), returnedAt: null }
            ];
            this.save();
            this.render();
            toast('Patrimônio de exemplo carregado!', 'success');
        },

        getActiveLoan(assetId) {
            return this.state.loans.find(l => l.assetId === assetId && !l.returnedAt) || null;
        },

        getOverdueCount() {
            const today = new Date().toISOString().slice(0, 10);
            return this.state.loans.filter(l => !l.returnedAt && l.dueDate && l.dueDate < today).length;
        },

        showQrLabel(assetId) {
            const asset = this.state.assets.find(a => a.id === assetId);
            const box = document.getElementById('gub-label-modal');
            if (!asset || !box) return;
            this.state.labelAssetId = asset.id;
            document.getElementById('gub-label-name').textContent = asset.name;
            document.getElementById('gub-label-meta').textContent = `${asset.location} · ${asset.serial || asset.mode}`;
            box.classList.remove('hidden');
            JustToolsApp.drawQrToCanvas(document.getElementById('gub-label-qr'), `GUBBINS|${asset.id}|${asset.name}|${asset.serial || ''}|${asset.location}`);
        },

        render() {
            const locFilter = document.getElementById('gub-filter-loc');
            const locSelect = document.getElementById('gub-loc-select');
            const loanAssetSel = document.getElementById('gub-loan-asset-select');

            if (locFilter) {
                const prev = locFilter.value;
                locFilter.innerHTML = '<option value="all">Todos os locais</option>' + this.state.locations.map(l => `<option value="${esc(l)}">${esc(l)}</option>`).join('');
                if (prev) locFilter.value = prev;
            }
            if (locSelect) {
                const prev = locSelect.value;
                locSelect.innerHTML = this.state.locations.map(l => `<option value="${esc(l)}">${esc(l)}</option>`).join('');
                if (prev && this.state.locations.includes(prev)) locSelect.value = prev;
            }
            if (loanAssetSel) {
                const avail = this.state.assets.filter(a => !this.getActiveLoan(a.id));
                loanAssetSel.innerHTML = avail.length
                    ? avail.map(a => `<option value="${esc(a.id)}">${esc(a.name)}${a.serial ? ` (${a.serial})` : ''}</option>`).join('')
                    : '<option value="">Sem ativos disponíveis</option>';
            }

            const totalVal = this.state.assets.reduce((s, a) => s + (Number(a.value) || 0) * (Number(a.qty) || 1), 0);
            const activeLoans = this.state.loans.filter(l => !l.returnedAt).length;
            const overdue = this.getOverdueCount();
            document.getElementById('gub-kpi-assets').textContent = String(this.state.assets.length);
            document.getElementById('gub-kpi-value').textContent = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(totalVal);
            document.getElementById('gub-kpi-loans').textContent = `${activeLoans}${overdue ? ` (${overdue} atraso)` : ''}`;
            document.getElementById('gub-sample-btn')?.classList.toggle('hidden', this.state.assets.length > 0);

            const q = (this.state.searchQuery || '').trim().toLowerCase();
            let list = [...this.state.assets];
            if (this.state.filterLocation !== 'all') list = list.filter(a => a.location === this.state.filterLocation);
            if (this.state.filterCondition !== 'all') list = list.filter(a => a.condition === this.state.filterCondition);
            if (q) {
                list = list.filter(a => `${a.name} ${a.serial || ''} ${a.location} ${a.notes || ''} ${a.mode}`.toLowerCase().includes(q));
            }

            const tbody = document.getElementById('gub-assets-body');
            if (tbody) {
                tbody.innerHTML = list.length ? list.map(a => {
                    const loan = this.getActiveLoan(a.id);
                    const condCls = a.condition === 'Novo'
                        ? 'bg-emerald-500/15 text-emerald-600'
                        : a.condition === 'Manutenção'
                            ? 'bg-rose-500/15 text-rose-600'
                            : a.condition === 'Atenção'
                                ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                : 'bg-sky-500/15 text-sky-600';
                    return `
                        <tr class="border-b border-slate-100 dark:border-slate-800 text-xs">
                            <td class="py-2.5 pr-2">
                                <div class="font-bold">${esc(a.name)}</div>
                                <div class="text-[10px] text-slate-400 flex flex-wrap gap-1.5 mt-0.5">
                                    <span>${esc(a.mode)} · ${a.qty}x</span>
                                    ${a.serial ? `<span class="font-mono">${esc(a.serial)}</span>` : ''}
                                    ${loan ? `<span class="px-1.5 rounded bg-violet-500/15 text-violet-600 dark:text-violet-300 font-bold">Emprestado: ${esc(loan.borrower)}</span>` : ''}
                                </div>
                            </td>
                            <td class="py-2.5 px-2 text-[11px] text-slate-500 dark:text-slate-400">${esc(a.location)}</td>
                            <td class="py-2.5 px-2"><span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${condCls}">${esc(a.condition)}</span></td>
                            <td class="py-2.5 px-2 font-mono text-[11px]">${a.warrantyUntil ? esc(a.warrantyUntil.split('-').reverse().join('/')) : '--'}</td>
                            <td class="py-2.5 pl-2 text-right whitespace-nowrap">
                                <button type="button" data-gub-qr="${esc(a.id)}" title="Etiqueta QR" class="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-[10px] font-bold mr-1"><i class="fas fa-qrcode"></i></button>
                                <button type="button" data-gub-edit="${esc(a.id)}" class="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-[10px] font-bold mr-1">Editar</button>
                                <button type="button" data-gub-del="${esc(a.id)}" class="px-2 py-1 rounded-lg bg-rose-500/12 text-rose-600 text-[10px] font-bold">Excluir</button>
                            </td>
                        </tr>
                    `;
                }).join('') : '<tr><td colspan="5" class="py-6 text-center text-xs text-slate-400">Nenhum ativo cadastrado/encontrado.</td></tr>';
            }

            const loansBox = document.getElementById('gub-loans-list');
            if (loansBox) {
                const today = new Date().toISOString().slice(0, 10);
                const openLoans = this.state.loans.filter(l => !l.returnedAt);
                loansBox.innerHTML = openLoans.length ? openLoans.map(l => {
                    const late = l.dueDate && l.dueDate < today;
                    return `
                        <div class="p-2.5 rounded-xl border text-xs flex items-center justify-between gap-2 ${late ? 'bg-rose-500/10 border-rose-500/30' : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'}">
                            <div class="min-w-0">
                                <div class="font-bold truncate">${esc(l.assetName)} → ${esc(l.borrower)}</div>
                                <div class="text-[10px] ${late ? 'text-rose-600 font-bold' : 'text-slate-400'}">Devolução: ${esc((l.dueDate || '--').split('-').reverse().join('/'))} ${late ? '(EM ATRASO)' : ''}</div>
                            </div>
                            <button type="button" data-gub-return="${esc(l.id)}" class="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[10px] font-bold shrink-0">Devolver</button>
                        </div>
                    `;
                }).join('') : '<div class="text-xs text-slate-400 text-center py-3">Nenhum empréstimo ativo.</div>';
            }
        },

        bindEvents() {
            this.load();
            document.getElementById('gub-sample-btn')?.addEventListener('click', () => this.loadSampleData());
            document.getElementById('gub-search-input')?.addEventListener('input', e => {
                this.state.searchQuery = e.target.value || '';
                this.render();
            });
            document.getElementById('gub-filter-loc')?.addEventListener('change', e => {
                this.state.filterLocation = e.target.value;
                this.render();
            });
            document.getElementById('gub-filter-cond')?.addEventListener('change', e => {
                this.state.filterCondition = e.target.value;
                this.render();
            });
            document.getElementById('gub-add-loc-form')?.addEventListener('submit', e => {
                e.preventDefault();
                const inp = document.getElementById('gub-new-loc-input');
                const v = clamp(inp?.value || '', 80);
                if (v && !this.state.locations.includes(v)) {
                    this.state.locations.push(v);
                    if (inp) inp.value = '';
                    this.save();
                    this.render();
                    toast(`Local "${v}" adicionado.`, 'success');
                }
            });
            document.getElementById('gub-asset-form')?.addEventListener('submit', e => {
                e.preventDefault();
                const name = clamp(document.getElementById('gub-name-inp')?.value || '', 90);
                if (!name) return;
                const payload = {
                    name,
                    location: document.getElementById('gub-loc-select')?.value || this.state.locations[0],
                    mode: document.getElementById('gub-mode-select')?.value || 'Serializado',
                    qty: Math.max(1, Number.parseInt(document.getElementById('gub-qty-inp')?.value || '1', 10) || 1),
                    serial: clamp(document.getElementById('gub-serial-inp')?.value || '', 40),
                    value: Math.max(0, Number.parseFloat(document.getElementById('gub-val-inp')?.value || '0') || 0),
                    warrantyUntil: document.getElementById('gub-warranty-inp')?.value || '',
                    condition: document.getElementById('gub-cond-select')?.value || 'Bom',
                    notes: clamp(document.getElementById('gub-notes-inp')?.value || '', 200)
                };
                if (this.state.editingId) {
                    const target = this.state.assets.find(a => a.id === this.state.editingId);
                    if (target) Object.assign(target, payload);
                    this.state.editingId = null;
                    document.getElementById('gub-asset-submit').textContent = '+ Salvar Ativo';
                } else {
                    this.state.assets.push({ id: uid('ast'), ...payload });
                }
                e.target.reset();
                document.getElementById('gub-qty-inp').value = '1';
                this.save();
                this.render();
                toast(`Ativo "${name}" salvo!`, 'success');
            });
            document.getElementById('gub-loan-form')?.addEventListener('submit', e => {
                e.preventDefault();
                const assetId = document.getElementById('gub-loan-asset-select')?.value;
                const borrower = clamp(document.getElementById('gub-loan-borrower')?.value || '', 60);
                const dueDate = document.getElementById('gub-loan-due')?.value || '';
                const asset = this.state.assets.find(a => a.id === assetId);
                if (!asset || !borrower) return;
                this.state.loans.push({ id: uid('ln'), assetId: asset.id, assetName: asset.name, borrower, dueDate, returnedAt: null });
                e.target.reset();
                this.save();
                this.render();
                toast(`Empréstimo de "${asset.name}" registrado!`, 'success');
            });
            document.getElementById('gub-assets-body')?.addEventListener('click', e => {
                const qr = e.target.closest('[data-gub-qr]');
                if (qr) { this.showQrLabel(qr.dataset.gubQr); return; }
                const ed = e.target.closest('[data-gub-edit]');
                if (ed) {
                    const a = this.state.assets.find(x => x.id === ed.dataset.gubEdit);
                    if (!a) return;
                    this.state.editingId = a.id;
                    document.getElementById('gub-name-inp').value = a.name;
                    document.getElementById('gub-loc-select').value = a.location;
                    document.getElementById('gub-mode-select').value = a.mode;
                    document.getElementById('gub-qty-inp').value = String(a.qty);
                    document.getElementById('gub-serial-inp').value = a.serial || '';
                    document.getElementById('gub-val-inp').value = String(a.value || 0);
                    document.getElementById('gub-warranty-inp').value = a.warrantyUntil || '';
                    document.getElementById('gub-cond-select').value = a.condition || 'Bom';
                    document.getElementById('gub-notes-inp').value = a.notes || '';
                    document.getElementById('gub-asset-submit').textContent = 'Salvar Alterações';
                    document.getElementById('gub-name-inp').focus();
                    return;
                }
                const del = e.target.closest('[data-gub-del]');
                if (del) {
                    this.state.assets = this.state.assets.filter(x => x.id !== del.dataset.gubDel);
                    this.save();
                    this.render();
                }
            });
            document.getElementById('gub-loans-list')?.addEventListener('click', e => {
                const ret = e.target.closest('[data-gub-return]');
                if (ret) {
                    const l = this.state.loans.find(x => x.id === ret.dataset.gubReturn);
                    if (l) { l.returnedAt = new Date().toISOString(); this.save(); this.render(); toast('Devolução confirmada!', 'success'); }
                }
            });
            document.getElementById('gub-label-close')?.addEventListener('click', () => {
                document.getElementById('gub-label-modal')?.classList.add('hidden');
            });
            document.getElementById('gub-export-json-btn')?.addEventListener('click', () => {
                downloadText(`societe_patrimonio_${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({
                    locations: this.state.locations,
                    assets: this.state.assets,
                    loans: this.state.loans
                }, null, 2));
            });
            this.render();
        }
    };

    // =========================================================================
    // 5. JUSTTOOLSAPP (Suíte Client-Side: Imagem, Markdown, QR, PDF & CSV/Dev - MIT)
    // =========================================================================
    const JustToolsApp = {
        state: {
            tab: 'image', // image | markdown | qr | pdf | dev
            imgSrc: null,
            imgObj: null,
            imgName: 'imagem',
            origBytes: 0,
            rotation: 0,
            flipH: false,
            pdfFiles: []
        },

        renderMarkdownSafe(md) {
            const lines = String(md || '').split('\n');
            let html = '';
            let inCode = false;
            lines.forEach(raw => {
                if (raw.trim().startsWith('```')) {
                    inCode = !inCode;
                    html += inCode ? '<pre class="p-3 rounded-xl bg-slate-900 text-slate-100 font-mono text-[11px] overflow-x-auto my-2"><code>' : '</code></pre>';
                    return;
                }
                if (inCode) {
                    html += esc(raw) + '\n';
                    return;
                }
                let line = esc(raw);
                line = line.replace(/`([^`]+)`/g, '<code class="px-1 py-0.5 rounded bg-slate-200 dark:bg-slate-800 font-mono text-[11px]">$1</code>');
                line = line.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
                line = line.replace(/\*([^*]+)\*/g, '<em>$1</em>');
                line = line.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer" class="accent-text underline">$1</a>');
                if (/^###\s+/.test(raw)) html += `<h3 class="text-sm font-extrabold mt-3 mb-1">${line.replace(/^###\s+/, '')}</h3>`;
                else if (/^##\s+/.test(raw)) html += `<h2 class="text-base font-extrabold mt-3 mb-1">${line.replace(/^##\s+/, '')}</h2>`;
                else if (/^#\s+/.test(raw)) html += `<h1 class="text-lg font-extrabold mt-2 mb-1.5">${line.replace(/^#\s+/, '')}</h1>`;
                else if (/^[-*]\s+/.test(raw)) html += `<li class="ml-4 list-disc text-xs leading-relaxed">${line.replace(/^[-*]\s+/, '')}</li>`;
                else if (/^>\s+/.test(raw)) html += `<blockquote class="border-l-2 border-emerald-500 pl-3 italic text-xs text-slate-500 my-1">${line.replace(/^&gt;\s+/, '')}</blockquote>`;
                else if (!raw.trim()) html += '<div class="h-2"></div>';
                else html += `<p class="text-xs leading-relaxed">${line}</p>`;
            });
            if (inCode) html += '</code></pre>';
            return html;
        },

        renderImageCanvas() {
            const canvas = document.getElementById('jt-img-canvas');
            const img = this.state.imgObj;
            if (!canvas || !img) return;
            const brightness = Number(document.getElementById('jt-img-bright')?.value || 100);
            const contrast = Number(document.getElementById('jt-img-contrast')?.value || 100);
            const sat = Number(document.getElementById('jt-img-sat')?.value || 100);
            const scale = Math.max(0.1, Math.min(2, Number(document.getElementById('jt-img-scale')?.value || 100) / 100));

            const w = Math.max(1, Math.round(img.width * scale));
            const h = Math.max(1, Math.round(img.height * scale));
            const rot = ((this.state.rotation % 360) + 360) % 360;
            const swap = rot === 90 || rot === 270;
            canvas.width = swap ? h : w;
            canvas.height = swap ? w : h;

            const ctx = canvas.getContext('2d');
            ctx.save();
            ctx.filter = `brightness(${brightness}%) contrast(${contrast}%) saturate(${sat}%)`;
            ctx.translate(canvas.width / 2, canvas.height / 2);
            ctx.rotate((rot * Math.PI) / 180);
            ctx.scale(this.state.flipH ? -1 : 1, 1);
            ctx.drawImage(img, -w / 2, -h / 2, w, h);
            ctx.restore();

            const fmt = document.getElementById('jt-img-format')?.value || 'image/webp';
            const qual = Number(document.getElementById('jt-img-quality')?.value || 88) / 100;
            canvas.toBlob((blob) => {
                const info = document.getElementById('jt-img-info');
                if (info && blob) {
                    info.textContent = `${canvas.width}×${canvas.height}px · Original: ${(this.state.origBytes / 1024).toFixed(1)} KB → Saída (sem EXIF): ${(blob.size / 1024).toFixed(1)} KB`;
                }
            }, fmt, qual);
        },

        async drawQrToCanvas(canvas, text) {
            if (!canvas) return;
            const val = String(text || '').trim() || 'https://societe-liart.vercel.app';
            try {
                await loadExternalScriptOnce(
                    'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.min.js',
                    () => typeof window.qrcode === 'function'
                );
                const qr = window.qrcode(0, 'M');
                qr.addData(val);
                qr.make();
                const count = qr.getModuleCount();
                const size = 220;
                const cell = Math.floor(size / (count + 4));
                const realSize = cell * (count + 4);
                canvas.width = realSize;
                canvas.height = realSize;
                const ctx = canvas.getContext('2d');
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, realSize, realSize);
                ctx.fillStyle = '#0f172a';
                for (let r = 0; r < count; r++) {
                    for (let c = 0; c < count; c++) {
                        if (qr.isDark(r, c)) {
                            ctx.fillRect((c + 2) * cell, (r + 2) * cell, cell, cell);
                        }
                    }
                }
            } catch (_) {
                const ctx = canvas.getContext('2d');
                canvas.width = 220;
                canvas.height = 60;
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, 220, 60);
                ctx.fillStyle = '#0f172a';
                ctx.font = '12px sans-serif';
                ctx.fillText('QR indisponível offline', 20, 35);
            }
        },

        async mergeOrProcessPdfs(mode = 'merge') {
            const outEl = document.getElementById('jt-pdf-status');
            if (!this.state.pdfFiles.length) {
                toast('Selecione ao menos um PDF local.', 'warning');
                return;
            }
            if (outEl) outEl.textContent = 'Carregando motor PDF local (pdf-lib)...';
            try {
                await loadExternalScriptOnce(
                    'https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js',
                    () => Boolean(window.PDFLib)
                );
                const { PDFDocument, degrees } = window.PDFLib;
                const outPdf = await PDFDocument.create();

                for (const file of this.state.pdfFiles) {
                    const bytes = await file.arrayBuffer();
                    const src = await PDFDocument.load(bytes);
                    let indices = src.getPageIndices();
                    if (mode === 'extract' && file === this.state.pdfFiles[0]) {
                        const rangeStr = (document.getElementById('jt-pdf-range')?.value || '').trim();
                        if (rangeStr) {
                            const wanted = new Set();
                            rangeStr.split(',').forEach(part => {
                                const m = part.trim().match(/^(\d+)(?:-(\d+))?$/);
                                if (m) {
                                    const a = Math.max(1, Number(m[1]));
                                    const b = Math.max(a, Number(m[2] || m[1]));
                                    for (let p = a; p <= Math.min(b, src.getPageCount()); p++) wanted.add(p - 1);
                                }
                            });
                            if (wanted.size) indices = [...wanted];
                        }
                    }
                    const copied = await outPdf.copyPages(src, indices);
                    copied.forEach(p => {
                        if (mode === 'rotate90') {
                            p.setRotation(degrees((p.getRotation().angle + 90) % 360));
                        }
                        outPdf.addPage(p);
                    });
                }

                const pdfBytes = await outPdf.save();
                const blob = new Blob([pdfBytes], { type: 'application/pdf' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `societe_${mode}_${new Date().toISOString().slice(0, 10)}.pdf`;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                URL.revokeObjectURL(url);
                if (outEl) outEl.textContent = `PDF gerado localmente (${outPdf.getPageCount()} páginas, ${(blob.size / 1024).toFixed(1)} KB) — zero upload!`;
                toast('PDF gerado com sucesso no navegador!', 'success');
            } catch (err) {
                if (outEl) outEl.textContent = `Erro ao processar PDF: ${err?.message || 'arquivo inválido ou protegido.'}`;
            }
        },

        setTab(tab) {
            this.state.tab = tab;
            document.querySelectorAll('.jt-tab-btn').forEach(b => {
                const act = b.dataset.jtTab === tab;
                b.className = `jt-tab-btn px-3 py-1.5 rounded-xl text-xs font-bold transition ${act ? 'accent-bg text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}`;
            });
            document.querySelectorAll('.jt-pane').forEach(p => {
                p.classList.toggle('hidden', p.dataset.jtPane !== tab);
            });
            if (tab === 'qr') {
                this.drawQrToCanvas(document.getElementById('jt-qr-canvas'), document.getElementById('jt-qr-text')?.value);
            }
        },

        bindEvents() {
            document.querySelectorAll('.jt-tab-btn').forEach(b => {
                b.addEventListener('click', () => this.setTab(b.dataset.jtTab));
            });

            // Tab 1: Imagem
            document.getElementById('jt-img-file')?.addEventListener('change', e => {
                const f = e.target.files?.[0];
                if (!f) return;
                this.state.origBytes = f.size;
                this.state.imgName = f.name.replace(/\.[^.]+$/, '') || 'imagem';
                this.state.rotation = 0;
                this.state.flipH = false;
                const url = URL.createObjectURL(f);
                const img = new Image();
                img.onload = () => {
                    this.state.imgObj = img;
                    URL.revokeObjectURL(url);
                    document.getElementById('jt-img-workspace')?.classList.remove('hidden');
                    this.renderImageCanvas();
                };
                img.src = url;
            });
            ['jt-img-bright', 'jt-img-contrast', 'jt-img-sat', 'jt-img-scale', 'jt-img-quality', 'jt-img-format'].forEach(id => {
                document.getElementById(id)?.addEventListener('input', () => this.renderImageCanvas());
            });
            document.getElementById('jt-img-rotate-btn')?.addEventListener('click', () => { this.state.rotation += 90; this.renderImageCanvas(); });
            document.getElementById('jt-img-flip-btn')?.addEventListener('click', () => { this.state.flipH = !this.state.flipH; this.renderImageCanvas(); });
            document.getElementById('jt-img-dl-btn')?.addEventListener('click', () => {
                const canvas = document.getElementById('jt-img-canvas');
                if (!canvas || !this.state.imgObj) return;
                const fmt = document.getElementById('jt-img-format')?.value || 'image/webp';
                const ext = fmt.split('/')[1] === 'jpeg' ? 'jpg' : fmt.split('/')[1];
                const qual = Number(document.getElementById('jt-img-quality')?.value || 88) / 100;
                canvas.toBlob(blob => {
                    if (!blob) return;
                    const u = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = u;
                    a.download = `${this.state.imgName}_societe.${ext}`;
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                    URL.revokeObjectURL(u);
                }, fmt, qual);
            });

            // Tab 2: Markdown
            const mdInp = document.getElementById('jt-md-input');
            const mdPrev = document.getElementById('jt-md-preview');
            const syncMd = () => {
                if (mdInp && mdPrev) mdPrev.innerHTML = this.renderMarkdownSafe(mdInp.value);
            };
            mdInp?.addEventListener('input', syncMd);
            syncMd();
            document.getElementById('jt-md-dl-btn')?.addEventListener('click', () => {
                downloadText('documento.md', mdInp?.value || '', 'text/markdown;charset=utf-8;');
            });
            document.getElementById('jt-md-html-btn')?.addEventListener('click', () => {
                downloadText('documento.html', `<!doctype html><meta charset="utf-8"><style>body{font-family:sans-serif;max-width:760px;margin:40px auto;line-height:1.6}</style>${mdPrev?.innerHTML || ''}`, 'text/html;charset=utf-8;');
            });

            // Tab 3: QR Code
            document.getElementById('jt-qr-text')?.addEventListener('input', e => {
                this.drawQrToCanvas(document.getElementById('jt-qr-canvas'), e.target.value);
            });
            document.getElementById('jt-qr-wifi-btn')?.addEventListener('click', () => {
                const ssid = document.getElementById('jt-qr-ssid')?.value || '';
                const pass = document.getElementById('jt-qr-pass')?.value || '';
                const payload = `WIFI:T:WPA;S:${ssid};P:${pass};;`;
                const txt = document.getElementById('jt-qr-text');
                if (txt) txt.value = payload;
                this.drawQrToCanvas(document.getElementById('jt-qr-canvas'), payload);
            });
            document.getElementById('jt-qr-dl-btn')?.addEventListener('click', () => {
                const c = document.getElementById('jt-qr-canvas');
                if (!c) return;
                const a = document.createElement('a');
                a.href = c.toDataURL('image/png');
                a.download = 'societe_qrcode.png';
                a.click();
            });

            // Tab 4: PDF
            document.getElementById('jt-pdf-files')?.addEventListener('change', e => {
                this.state.pdfFiles = [...(e.target.files || [])];
                const listEl = document.getElementById('jt-pdf-list');
                if (listEl) {
                    listEl.innerHTML = this.state.pdfFiles.map((f, idx) =>
                        `<div class="text-xs px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex justify-between"><span>${idx + 1}. ${esc(f.name)}</span><span class="font-mono text-slate-400">${(f.size / 1024).toFixed(1)} KB</span></div>`
                    ).join('') || '<div class="text-xs text-slate-400">Nenhum PDF selecionado.</div>';
                }
            });
            document.getElementById('jt-pdf-merge-btn')?.addEventListener('click', () => this.mergeOrProcessPdfs('merge'));
            document.getElementById('jt-pdf-extract-btn')?.addEventListener('click', () => this.mergeOrProcessPdfs('extract'));
            document.getElementById('jt-pdf-rotate-btn')?.addEventListener('click', () => this.mergeOrProcessPdfs('rotate90'));

            // Tab 5: CSV / Dev
            document.getElementById('jt-dev-csv2json-btn')?.addEventListener('click', () => {
                const raw = (document.getElementById('jt-dev-input')?.value || '').trim();
                const lines = raw.split(/\r?\n/).filter(Boolean);
                if (lines.length < 2) return;
                const sep = lines[0].includes(';') && !lines[0].includes(',') ? ';' : ',';
                const headers = lines[0].split(sep).map(h => h.replace(/^"|"$/g, '').trim());
                const rows = lines.slice(1).map(l => {
                    const cols = l.split(sep).map(c => c.replace(/^"|"$/g, '').trim());
                    const obj = {};
                    headers.forEach((h, i) => { obj[h] = cols[i] ?? ''; });
                    return obj;
                });
                document.getElementById('jt-dev-output').value = JSON.stringify(rows, null, 2);
            });
            document.getElementById('jt-dev-json2csv-btn')?.addEventListener('click', () => {
                try {
                    const arr = JSON.parse(document.getElementById('jt-dev-input')?.value || '[]');
                    if (!Array.isArray(arr) || !arr.length) return;
                    const headers = [...new Set(arr.flatMap(o => Object.keys(o || {})))];
                    const rows = [headers.join(',')];
                    arr.forEach(o => rows.push(headers.map(h => `"${String(o?.[h] ?? '').replace(/"/g, '""')}"`).join(',')));
                    document.getElementById('jt-dev-output').value = rows.join('\n');
                } catch (_) { toast('JSON inválido para conversão.', 'error'); }
            });
            document.getElementById('jt-dev-fmtjson-btn')?.addEventListener('click', () => {
                try {
                    document.getElementById('jt-dev-output').value = JSON.stringify(JSON.parse(document.getElementById('jt-dev-input')?.value || ''), null, 2);
                } catch (_) { toast('JSON inválido.', 'error'); }
            });
            document.getElementById('jt-dev-input')?.addEventListener('input', e => {
                const v = e.target.value || '';
                const words = (v.trim().match(/\S+/g) || []).length;
                const el = document.getElementById('jt-dev-stats');
                if (el) el.textContent = `${v.length} chars · ${words} palavras · ${v.split('\n').length} linhas`;
            });
        }
    };

    // =========================================================================
    // 6. LOCALEXPLORERAPP (Explorador Local, baseado em sudo-vaibhav/file-explorer)
    // =========================================================================
    const LocalExplorerApp = {
        state: {
            mode: 'none', // fsa | fallback | none
            rootHandle: null,
            stack: [], // [{ name, handle }] for FSA
            entries: [],
            fallbackFiles: [],
            viewMode: 'list', // list | grid
            sortBy: 'name',
            searchQuery: '',
            previewObjectUrl: null,
            confirmDeleteName: null
        },

        formatBytes(b) {
            if (b == null) return '--';
            if (b < 1024) return `${b} B`;
            if (b < 1048576) return `${(b / 1024).toFixed(1)} KB`;
            return `${(b / 1048576).toFixed(2)} MB`;
        },

        getFileIcon(name, kind) {
            if (kind === 'directory') return 'fa-folder text-amber-500';
            const ext = String(name).split('.').pop()?.toLowerCase() || '';
            if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'].includes(ext)) return 'fa-file-image text-emerald-500';
            if (['mp4', 'webm', 'mov'].includes(ext)) return 'fa-file-video text-violet-500';
            if (['mp3', 'wav', 'ogg', 'flac'].includes(ext)) return 'fa-file-audio text-pink-500';
            if (ext === 'pdf') return 'fa-file-pdf text-rose-500';
            if (['js', 'ts', 'py', 'html', 'css', 'json', 'md', 'yml', 'yaml', 'sh'].includes(ext)) return 'fa-file-code text-sky-500';
            return 'fa-file-lines text-slate-400';
        },

        clearPreviewUrl() {
            if (this.state.previewObjectUrl) {
                URL.revokeObjectURL(this.state.previewObjectUrl);
                this.state.previewObjectUrl = null;
            }
        },

        async openFolderPicker() {
            if (typeof window.showDirectoryPicker === 'function') {
                try {
                    const dirHandle = await window.showDirectoryPicker({ mode: 'readwrite' }).catch(() => window.showDirectoryPicker());
                    if (!dirHandle) return;
                    this.state.mode = 'fsa';
                    this.state.rootHandle = dirHandle;
                    this.state.stack = [{ name: dirHandle.name, handle: dirHandle }];
                    await this.readCurrentDir();
                    return;
                } catch (err) {
                    if (err?.name === 'AbortError') return;
                }
            }
            // Fallback universal para navegadores sem File System Access API
            document.getElementById('fex-fallback-input')?.click();
        },

        async readCurrentDir() {
            const cur = this.state.stack[this.state.stack.length - 1];
            if (!cur?.handle) return;
            const list = [];
            for await (const [name, handle] of cur.handle.entries()) {
                if (name === '.societe-trash') continue;
                let size = null;
                let lastModified = 0;
                if (handle.kind === 'file') {
                    try {
                        const f = await handle.getFile();
                        size = f.size;
                        lastModified = f.lastModified;
                    } catch (_) {}
                }
                list.push({ name, kind: handle.kind, handle, size, lastModified });
            }
            this.state.entries = list;
            this.render();
        },

        loadFallbackFiles(fileList) {
            this.state.mode = 'fallback';
            this.state.fallbackFiles = [...fileList];
            this.state.entries = this.state.fallbackFiles.map(f => ({
                name: f.webkitRelativePath || f.name,
                kind: 'file',
                fileObj: f,
                size: f.size,
                lastModified: f.lastModified
            }));
            this.state.stack = [{ name: (fileList[0]?.webkitRelativePath || 'Pasta').split('/')[0] || 'Pasta Local' }];
            this.render();
        },

        async previewEntry(entry) {
            this.clearPreviewUrl();
            const box = document.getElementById('fex-quicklook');
            if (!box) return;
            let file = entry.fileObj || null;
            if (!file && entry.handle?.kind === 'file') {
                file = await entry.handle.getFile();
            }
            if (!file) return;
            const ext = file.name.split('.').pop()?.toLowerCase() || '';
            const type = file.type || '';
            let bodyHtml = '';

            if (type.startsWith('image/') || ['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext)) {
                this.state.previewObjectUrl = URL.createObjectURL(file);
                bodyHtml = `<img src="${this.state.previewObjectUrl}" alt="${esc(file.name)}" class="max-h-[340px] rounded-xl mx-auto object-contain">`;
            } else if (type.startsWith('video/')) {
                this.state.previewObjectUrl = URL.createObjectURL(file);
                bodyHtml = `<video src="${this.state.previewObjectUrl}" controls class="w-full max-h-[340px] rounded-xl bg-black"></video>`;
            } else if (type.startsWith('audio/')) {
                this.state.previewObjectUrl = URL.createObjectURL(file);
                bodyHtml = `<audio src="${this.state.previewObjectUrl}" controls class="w-full"></audio>`;
            } else if (ext === 'pdf' || type === 'application/pdf') {
                this.state.previewObjectUrl = URL.createObjectURL(file);
                bodyHtml = `<iframe src="${this.state.previewObjectUrl}" class="w-full h-[360px] rounded-xl border border-slate-200 dark:border-slate-700"></iframe>`;
            } else if (file.size <= 512000 && (type.startsWith('text/') || ['js', 'ts', 'json', 'md', 'html', 'css', 'py', 'yml', 'yaml', 'txt', 'csv', 'log', 'sh'].includes(ext))) {
                const txt = await file.text();
                bodyHtml = `<pre class="p-3 rounded-xl bg-slate-900 text-slate-100 font-mono text-[11px] max-h-[320px] overflow-auto whitespace-pre-wrap">${esc(txt.slice(0, 30000))}</pre>`;
            } else {
                bodyHtml = `<div class="p-4 text-xs text-slate-400 text-center">Pré-visualização indisponível para este formato (${this.formatBytes(file.size)}). Clique em Baixar para abrir externamente.</div>`;
            }

            box.innerHTML = `
                <div class="flex items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-700">
                    <div class="min-w-0">
                        <div class="text-xs font-extrabold truncate">${esc(file.name)}</div>
                        <div class="text-[10px] text-slate-400 font-mono">${this.formatBytes(file.size)} · ${new Date(file.lastModified).toLocaleString('pt-BR')}</div>
                    </div>
                    <div class="flex items-center gap-1.5 shrink-0">
                        <button type="button" id="fex-ql-download" class="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] font-bold">Baixar</button>
                        <button type="button" id="fex-ql-close" class="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] font-bold">Fechar</button>
                    </div>
                </div>
                <div class="pt-2">${bodyHtml}</div>
            `;
            box.classList.remove('hidden');
            document.getElementById('fex-ql-close')?.addEventListener('click', () => {
                this.clearPreviewUrl();
                box.classList.add('hidden');
            });
            document.getElementById('fex-ql-download')?.addEventListener('click', () => {
                const u = URL.createObjectURL(file);
                const a = document.createElement('a');
                a.href = u;
                a.download = file.name;
                a.click();
                URL.revokeObjectURL(u);
            });
        },

        render() {
            const supportEl = document.getElementById('fex-support-note');
            if (supportEl) {
                const hasFsa = typeof window.showDirectoryPicker === 'function';
                supportEl.textContent = hasFsa
                    ? 'File System Access API pronta: navegação, edição e criação 100% locais sem envio para servidor.'
                    : 'Modo de compatibilidade ativo: selecione uma pasta para visualizar arquivos localmente no navegador.';
            }

            const crumb = document.getElementById('fex-breadcrumb');
            if (crumb) {
                crumb.innerHTML = this.state.stack.length
                    ? this.state.stack.map((s, idx) => `<button type="button" data-fex-crumb="${idx}" class="px-2 py-1 rounded-lg text-xs font-bold ${idx === this.state.stack.length - 1 ? 'accent-bg text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}">${esc(s.name)}</button>`).join('<span class="text-slate-400 text-xs">/</span>')
                    : '<span class="text-xs text-slate-400">Nenhuma pasta aberta</span>';
            }

            const fsaOnly = this.state.mode === 'fsa';
            document.getElementById('fex-new-folder-form')?.classList.toggle('hidden', !fsaOnly);
            document.getElementById('fex-up-btn')?.classList.toggle('hidden', this.state.stack.length <= 1);

            const q = (this.state.searchQuery || '').trim().toLowerCase();
            let list = [...this.state.entries];
            if (q) list = list.filter(e => e.name.toLowerCase().includes(q));
            list.sort((a, b) => {
                if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1;
                if (this.state.sortBy === 'size') return (b.size || 0) - (a.size || 0);
                return a.name.localeCompare(b.name, 'pt-BR');
            });

            const container = document.getElementById('fex-list-container');
            if (!container) return;
            if (this.state.mode === 'none') {
                container.innerHTML = '<div class="py-10 text-center text-xs text-slate-400">Clique em <strong>Abrir Pasta Local</strong> para navegar, buscar e visualizar arquivos sem sair do navegador.</div>';
                return;
            }
            if (!list.length) {
                container.innerHTML = '<div class="py-8 text-center text-xs text-slate-400">Pasta vazia ou nenhum arquivo corresponde à busca.</div>';
                return;
            }

            if (this.state.viewMode === 'grid') {
                container.innerHTML = `<div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">${list.map((e, i) => `
                    <button type="button" data-fex-open="${i}" class="p-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:border-sky-500/50 text-left space-y-1.5 transition">
                        <i class="fas ${this.getFileIcon(e.name, e.kind)} text-xl"></i>
                        <div class="text-xs font-bold truncate">${esc(e.name)}</div>
                        <div class="text-[10px] font-mono text-slate-400">${e.kind === 'directory' ? 'Pasta' : this.formatBytes(e.size)}</div>
                    </button>
                `).join('')}</div>`;
            } else {
                container.innerHTML = list.map((e, i) => `
                    <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 transition">
                        <button type="button" data-fex-open="${i}" class="flex-1 min-w-0 flex items-center gap-2.5 text-left">
                            <i class="fas ${this.getFileIcon(e.name, e.kind)} text-sm shrink-0"></i>
                            <span class="text-xs font-bold truncate">${esc(e.name)}</span>
                        </button>
                        <div class="flex items-center gap-2 shrink-0">
                            <span class="text-[10px] font-mono text-slate-400">${e.kind === 'directory' ? 'Pasta' : this.formatBytes(e.size)}</span>
                            ${fsaOnly ? `<button type="button" data-fex-del="${esc(e.name)}" class="px-2 py-0.5 rounded-lg text-[10px] font-bold ${this.state.confirmDeleteName === e.name ? 'bg-rose-600 text-white' : 'bg-rose-500/12 text-rose-600'}">${this.state.confirmDeleteName === e.name ? 'Confirmar?' : 'Excluir'}</button>` : ''}
                        </div>
                    </div>
                `).join('');
            }
            this._lastVisible = list;
        },

        bindEvents() {
            document.getElementById('fex-open-btn')?.addEventListener('click', () => this.openFolderPicker());
            document.getElementById('fex-fallback-input')?.addEventListener('change', e => {
                if (e.target.files?.length) this.loadFallbackFiles(e.target.files);
            });
            document.getElementById('fex-up-btn')?.addEventListener('click', async () => {
                if (this.state.stack.length > 1) {
                    this.state.stack.pop();
                    await this.readCurrentDir();
                }
            });
            document.getElementById('fex-breadcrumb')?.addEventListener('click', async e => {
                const b = e.target.closest('[data-fex-crumb]');
                if (b && this.state.mode === 'fsa') {
                    const idx = Number(b.dataset.fexCrumb);
                    this.state.stack = this.state.stack.slice(0, idx + 1);
                    await this.readCurrentDir();
                }
            });
            document.getElementById('fex-search-input')?.addEventListener('input', e => {
                this.state.searchQuery = e.target.value || '';
                this.render();
            });
            document.getElementById('fex-sort-select')?.addEventListener('change', e => {
                this.state.sortBy = e.target.value;
                this.render();
            });
            document.getElementById('fex-view-toggle')?.addEventListener('click', () => {
                this.state.viewMode = this.state.viewMode === 'list' ? 'grid' : 'list';
                this.render();
            });
            document.getElementById('fex-new-folder-form')?.addEventListener('submit', async e => {
                e.preventDefault();
                const inp = document.getElementById('fex-new-folder-name');
                const name = clamp(inp?.value || '', 80);
                const cur = this.state.stack[this.state.stack.length - 1];
                if (!name || !cur?.handle) return;
                try {
                    await cur.handle.getDirectoryHandle(name, { create: true });
                    if (inp) inp.value = '';
                    await this.readCurrentDir();
                    toast(`Pasta "${name}" criada!`, 'success');
                } catch (_) {
                    toast('Sem permissão de escrita nesta pasta.', 'error');
                }
            });
            document.getElementById('fex-list-container')?.addEventListener('click', async e => {
                const delBtn = e.target.closest('[data-fex-del]');
                if (delBtn) {
                    const name = delBtn.dataset.fexDel;
                    if (this.state.confirmDeleteName !== name) {
                        this.state.confirmDeleteName = name;
                        this.render();
                        return;
                    }
                    const cur = this.state.stack[this.state.stack.length - 1];
                    try {
                        await cur.handle.removeEntry(name, { recursive: true });
                        this.state.confirmDeleteName = null;
                        await this.readCurrentDir();
                        toast(`"${name}" removido.`, 'info');
                    } catch (_) {
                        toast('Não foi possível excluir o item.', 'error');
                    }
                    return;
                }
                const openBtn = e.target.closest('[data-fex-open]');
                if (openBtn) {
                    const entry = this._lastVisible?.[Number(openBtn.dataset.fexOpen)];
                    if (!entry) return;
                    if (entry.kind === 'directory') {
                        this.state.stack.push({ name: entry.name, handle: entry.handle });
                        this.state.searchQuery = '';
                        const sInp = document.getElementById('fex-search-input');
                        if (sInp) sInp.value = '';
                        await this.readCurrentDir();
                    } else {
                        await this.previewEntry(entry);
                    }
                }
            });
            this.render();
        }
    };

    window.KanbanApp = KanbanApp;
    window.LocamoNotesApp = LocamoNotesApp;
    window.ExpenseTrackerApp = ExpenseTrackerApp;
    window.GubbinsAssetsApp = GubbinsAssetsApp;
    window.JustToolsApp = JustToolsApp;
    window.LocalExplorerApp = LocalExplorerApp;

    window.addEventListener('DOMContentLoaded', () => {
        KanbanApp.bindEvents();
        LocamoNotesApp.bindEvents();
        ExpenseTrackerApp.bindEvents();
        GubbinsAssetsApp.bindEvents();
        JustToolsApp.bindEvents();
        LocalExplorerApp.bindEvents();
        syncBadges();
    });
})();
