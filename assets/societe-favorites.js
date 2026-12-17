/* Société — Termômetro (🔥/❄️), Favoritos globais, busca de músicas/rádios e "Meus Favoritos". */
(function () {
    'use strict';
    const K_FAV = 'societe_favorites_v1';
    const K_VOTES = 'societe_temp_votes_v1';
    const K_META = 'societe_temp_meta_v1';
    const KINDS = ['people', 'posts', 'tracks', 'radios'];
    const COLD_LIMIT = -10;
    const BOOST_CAP = 50;

    const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const jparse = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k) || ''); return v && typeof v === 'object' ? v : d; } catch (_) { return d; } };
    const toast = (m, t) => { try { window.showToast ? window.showToast(m, t) : showToast(m, t); } catch (_) {} };
    const uid = () => (window.GoogleAuth && window.GoogleAuth.user && window.GoogleAuth.user.sub) || '';

    const S = {
        votes: jparse(K_VOTES, {}),   // { postId: { userId: {v,t} } }
        meta: jparse(K_META, {}),     // { postId: {a,c,s,k[]} } features of posts the user voted on
        fav: normalizeFav(jparse(K_FAV, {})),
        interestDirty: true,
        interest: null,
        mediaCache: {},
        mediaTimer: null,
        mediaSeq: 0,
        favTab: 'people'
    };

    function normalizeFav(f) {
        const o = {};
        KINDS.forEach((k) => { o[k] = f && typeof f[k] === 'object' && f[k] ? f[k] : {}; });
        return o;
    }

    /* ---------- persistência ---------- */
    let pushTimer = null;
    function saveVotes() {
        try { localStorage.setItem(K_VOTES, JSON.stringify(S.votes)); localStorage.setItem(K_META, JSON.stringify(S.meta)); } catch (_) {}
        S.interestDirty = true;
    }
    function saveFav(push = true) {
        try { localStorage.setItem(K_FAV, JSON.stringify(S.fav)); } catch (_) {}
        S.interestDirty = true;
        window.dispatchEvent(new CustomEvent('societe:favorites-changed'));
        if (push) schedulePush();
    }
    function authHeaders() {
        const h = { 'Content-Type': 'application/json' };
        if (window.GoogleAuth && window.GoogleAuth.credential) h.Authorization = 'Bearer ' + window.GoogleAuth.credential;
        return h;
    }
    function schedulePush() {
        clearTimeout(pushTimer);
        pushTimer = setTimeout(pushToProfile, 1800);
    }
    async function pushToProfile() {
        const sub = uid();
        if (!sub || !(window.GoogleAuth && window.GoogleAuth.credential)) return;
        try {
            await fetch('/api/user/preferences', { method: 'POST', headers: authHeaders(), body: JSON.stringify({ sub, preferences: { favorites: S.fav } }), keepalive: true });
        } catch (_) {}
    }
    async function pullFromProfile() {
        const sub = uid();
        if (!sub) return;
        try {
            const res = await fetch('/api/user/preferences?sub=' + encodeURIComponent(sub) + '&_=' + Date.now(), { headers: authHeaders(), cache: 'no-store' });
            if (!res.ok) return;
            const json = await res.json();
            const remote = json && json.preferences && json.preferences.favorites;
            if (remote && mergeFav(remote)) { saveFav(false); afterFavChange(); }
        } catch (_) {}
    }

    /* ---------- merge aditivo com tombstones (maior t vence) ---------- */
    function mergeFav(remote) {
        let changed = false;
        KINDS.forEach((kind) => {
            const rb = remote && remote[kind];
            if (!rb || typeof rb !== 'object') return;
            Object.entries(rb).forEach(([id, item]) => {
                if (!item || typeof item !== 'object') return;
                const cur = S.fav[kind][id];
                if (!cur || (Number(item.t) || 0) > (Number(cur.t) || 0)) { S.fav[kind][id] = item; changed = true; }
            });
        });
        if (changed) syncSavedMapFromFav();
        return changed;
    }
    function mergeVotesObj(remote) {
        let changed = false;
        Object.entries(remote || {}).forEach(([pid, users]) => {
            if (!users || typeof users !== 'object') return;
            Object.entries(users).forEach(([u, vote]) => {
                if (!vote) return;
                const cur = S.votes[pid] && S.votes[pid][u];
                if (!cur || (Number(vote.t) || 0) > (Number(cur.t) || 0)) {
                    (S.votes[pid] = S.votes[pid] || {})[u] = { v: Number(vote.v) > 0 ? 1 : Number(vote.v) < 0 ? -1 : 0, t: Number(vote.t) || 0 };
                    changed = true;
                }
            });
        });
        if (changed) saveVotes();
        return changed;
    }
    function mergeRaw(key, existingRaw, incomingRaw) {
        try {
            const ex = existingRaw ? JSON.parse(existingRaw) : {};
            const inc = incomingRaw ? JSON.parse(incomingRaw) : {};
            let hadExtra = false;
            const out = JSON.parse(JSON.stringify(inc || {}));
            if (key === K_FAV) {
                KINDS.forEach((kind) => {
                    out[kind] = out[kind] || {};
                    Object.entries((ex && ex[kind]) || {}).forEach(([id, item]) => {
                        const c = out[kind][id];
                        if (!c || (Number(item.t) || 0) > (Number(c.t) || 0)) { out[kind][id] = item; hadExtra = true; }
                    });
                });
            } else if (key === K_VOTES) {
                Object.entries(ex || {}).forEach(([pid, users]) => {
                    out[pid] = out[pid] || {};
                    Object.entries(users || {}).forEach(([u, vote]) => {
                        const c = out[pid][u];
                        if (!c || (Number(vote.t) || 0) > (Number(c.t) || 0)) { out[pid][u] = vote; hadExtra = true; }
                    });
                });
            }
            return { raw: JSON.stringify(out), hadExtra };
        } catch (_) { return { raw: incomingRaw, hadExtra: false }; }
    }
    function reloadFromStorage() {
        S.votes = jparse(K_VOTES, {});
        S.meta = jparse(K_META, {});
        S.fav = normalizeFav(jparse(K_FAV, {}));
        S.interestDirty = true;
        syncSavedMapFromFav();
        afterFavChange();
        rerenderFeed();
    }

    /* ---------- termômetro ---------- */
    function legacyBase(post) {
        if (!post) return 0;
        const A = window.AppState;
        const liked = A && A.likedIds && A.likedIds.has(post.id) ? 1 : 0;
        return Math.max(Number((A && A.likeCountsMap && A.likeCountsMap[post.id]) || 0), liked, Number(post.likes || 0));
    }
    function votesSum(postId) {
        const b = S.votes[postId];
        if (!b) return 0;
        let s = 0;
        for (const u in b) s += b[u].v || 0;
        return s;
    }
    function temperature(post) { return post ? legacyBase(post) + votesSum(post.id) : 0; }
    function myVote(postId) {
        const u = uid();
        return (u && S.votes[postId] && S.votes[postId][u] && S.votes[postId][u].v) || 0;
    }
    function tempClass(t) {
        if (t >= 50) return 'temp-hot2';
        if (t > 0) return 'temp-hot';
        if (t <= COLD_LIMIT) return 'temp-cold2';
        if (t < 0) return 'temp-cold';
        return 'temp-zero';
    }
    function features(post) {
        if (!post) return { a: '', c: '', s: '', k: [] };
        const words = String((post.title || '') + ' ' + (post.body || '')).toLowerCase()
            .replace(/[^a-zà-ú0-9\s]/gi, ' ').split(/\s+/).filter((w) => w.length > 4 && !STOP.has(w));
        const freq = {};
        words.forEach((w) => { freq[w] = (freq[w] || 0) + 1; });
        const k = Object.keys(freq).sort((a, b) => freq[b] - freq[a]).slice(0, 6);
        return { a: post.authorSub || post.author || '', c: post.category || '', s: post.source || '', k };
    }
    const STOP = new Set(['sobre', 'depois', 'contra', 'entre', 'ainda', 'mesmo', 'quando', 'havia', 'ficou', 'outros', 'outras', 'segundo', 'primeiro', 'partir', 'durante', 'também', 'porque', 'esta', 'esse', 'essa', 'desse', 'dessa']);

    function tempPillHtml(post) {
        const t = temperature(post);
        const mv = myVote(post.id);
        const id = esc(post.id);
        const label = (t > 0 ? '+' : '') + t + '°';
        const cold = t <= COLD_LIMIT ? '<span class="temp-note">🧊 Esfriado pela comunidade</span>' : '';
        return '<div class="temp-wrap flex items-center gap-1.5 min-w-0">' +
            '<div class="temp-pill ' + tempClass(t) + '" data-temp-pill="' + id + '">' +
            '<button type="button" class="temp-btn ' + (mv < 0 ? 'on' : '') + '" data-dir="down" data-id="' + id + '" title="Esfriar (menos alcance)" aria-label="Esfriar">❄️</button>' +
            '<span class="temp-val" data-temp-val>' + label + '</span>' +
            '<button type="button" class="temp-btn ' + (mv > 0 ? 'on' : '') + '" data-dir="up" data-id="' + id + '" title="Esquentar (mais alcance)" aria-label="Esquentar">🔥</button>' +
            '</div>' + cold + '</div>';
    }
    function findPost(id) {
        try {
            return (window.getCurrentFeedItems && window.getCurrentFeedItems().find((p) => p.id === id)) ||
                (window.AppState.userPosts || []).find((p) => p.id === id) ||
                (window.AppState.savedMap && window.AppState.savedMap.get(id)) || null;
        } catch (_) { return null; }
    }
    function vote(postId, dir) {
        const A = window.AppState;
        if (!window.GoogleAuth.requireAuth('Faça login com sua conta Google para votar na temperatura das publicações.')) return;
        const u = uid();
        const cur = myVote(postId);
        const next = cur === dir ? 0 : dir;
        (S.votes[postId] = S.votes[postId] || {})[u] = { v: next, t: Date.now() };
        const post = findPost(postId);
        if (next !== 0 && post) S.meta[postId] = features(post);
        else if (next === 0) delete S.meta[postId];
        const keys = Object.keys(S.meta);
        if (keys.length > 300) keys.slice(0, keys.length - 300).forEach((k) => delete S.meta[k]);
        saveVotes();
        if (next !== 0) { try { window.UserProfileManager.playInteractionSound(); } catch (_) {} }
        try { window.persistState(true); } catch (_) {}
        try { window.SharedRealtimeStore && window.SharedRealtimeStore.publishTemperatureVote && window.SharedRealtimeStore.publishTemperatureVote(postId, u, S.votes[postId][u]); } catch (_) {}
        rerenderFeed();
        if (A.activeTab === 'profile') { try { window.UserProfileManager.renderProfileView(); } catch (_) {} }
    }

    /* ---------- interesses & recomendação ---------- */
    function buildInterest() {
        const W = { a: {}, c: {}, s: {}, k: {} };
        const add = (type, key, w) => { if (!key) return; W[type][key] = (W[type][key] || 0) + w; };
        const addF = (f, w) => { add('a', f.a, w); add('c', f.c, w * 0.6); add('s', f.s, w * 0.5); (f.k || []).forEach((k) => add('k', k, w * 0.35)); };
        activeList('posts').forEach((p) => addF({ a: p.sub || p.author || '', c: p.category, s: p.source, k: features({ title: p.title, body: p.body }).k }, 3));
        activeList('people').forEach((p) => add('a', p.sub || p.id, 4));
        const u = uid();
        Object.keys(S.meta).forEach((pid) => {
            const v = u && S.votes[pid] && S.votes[pid][u] ? S.votes[pid][u].v : 0;
            if (v) addF(S.meta[pid], v > 0 ? 1.5 : -1.5);
        });
        return W;
    }
    function interestBoost(post) {
        if (!post) return 0;
        if (S.interestDirty || !S.interest) { S.interest = buildInterest(); S.interestDirty = false; }
        const W = S.interest;
        const f = features(post);
        let s = (W.a[f.a] || 0) * 6 + (W.c[f.c] || 0) * 2 + (W.s[f.s] || 0) * 2;
        f.k.forEach((k) => { s += (W.k[k] || 0) * 1.5; });
        if (post.authorSub && S.fav.people[post.authorSub] && !S.fav.people[post.authorSub].del) s += 20;
        return Math.max(-30, Math.min(BOOST_CAP, s));
    }
    // 🔥/❄️: curva logarítmica (simétrica) para alcance no feed
    function temperatureBoost(post) {
        const t = temperature(post);
        return Math.sign(t) * Math.log2(1 + Math.abs(t)) * 22;
    }

    /* ---------- favoritos ---------- */
    function activeList(kind) {
        return Object.values(S.fav[kind] || {}).filter((x) => x && !x.del).sort((a, b) => (b.t || 0) - (a.t || 0));
    }
    function isFav(kind, id) { const x = S.fav[kind] && S.fav[kind][id]; return !!(x && !x.del); }
    function setFav(kind, id, item, on) {
        if (!id) return;
        if (on) S.fav[kind][id] = Object.assign({}, item, { id, t: Date.now() });
        else S.fav[kind][id] = { id, t: Date.now(), del: true };
        saveFav(true);
    }
    function toggle(kind, id, item) {
        if (!window.GoogleAuth.requireAuth('Faça login com sua conta Google para salvar favoritos no seu perfil.')) return false;
        const on = !isFav(kind, id);
        setFav(kind, id, item, on);
        if (kind === 'posts') {
            const A = window.AppState;
            if (on) { const p = findPost(id); if (p) A.savedMap.set(id, p); } else A.savedMap.delete(id);
            try { window.persistState(); } catch (_) {}
        }
        toast(on ? '★ Adicionado aos favoritos' : 'Removido dos favoritos', on ? 'success' : 'info');
        afterFavChange();
        rerenderFeed();
        return on;
    }
    function postSnapshot(p) {
        return { title: p.title || '', body: String(p.body || '').slice(0, 600), source: p.source || '', category: p.category || '', author: p.author || '', sub: p.authorSub || '', link: /^https?:/.test(p.link || p.url || '') ? (p.link || p.url) : '' };
    }
    function setPostFav(id, post, on) { // chamado pelo handler .save-btn
        if (!id) return;
        if (on && post) S.fav.posts[id] = Object.assign({ id, t: Date.now() }, postSnapshot(post));
        else S.fav.posts[id] = { id, t: Date.now(), del: true };
        saveFav(true);
        afterFavChange();
    }
    function syncSavedMapFromFav() {
        const A = window.AppState;
        if (!A || !A.savedMap) return;
        Object.values(S.fav.posts).forEach((f) => {
            if (f.del) A.savedMap.delete(f.id);
            else if (!A.savedMap.has(f.id)) A.savedMap.set(f.id, { id: f.id, title: f.title, body: f.body, source: f.source || 'Favorito', category: f.category || 'general', author: f.author || '', authorSub: f.sub || '', link: f.link || '', url: f.link || '', time: 'Favorito', badgeClass: 'bg-amber-100 text-amber-700' });
        });
        // migração: itens salvos antes dos favoritos
        A.savedMap.forEach((p, id) => { if (!S.fav.posts[id]) S.fav.posts[id] = Object.assign({ id, t: Date.now() }, postSnapshot(p)); });
        try { window.persistState(); } catch (_) {}
    }
    function afterFavChange() {
        try { window.updateProfileStats && window.updateProfileStats(); } catch (_) {}
        if (window.AppState && window.AppState.activeTab === 'profile') renderFavPanel();
        document.querySelectorAll('[data-fav-star]').forEach(refreshStar);
        refreshDeckNowBtn();
        renderSidebarMediaFavs();
    }
    function refreshDeckNowBtn() {
        const b = document.getElementById('deck-now-fav-btn');
        if (!b) return;
        const tr = window.AppState && window.AppState.currentAudioTrack;
        if (!tr) { b.classList.remove('fav-on'); b.innerHTML = '<i class="far fa-star text-[11px]"></i>'; return; }
        const kind = tr.isLive === false ? 'tracks' : 'radios';
        const key = String(tr.id || tr.url || '');
        const on = key && isFav(kind, key);
        b.classList.toggle('fav-on', on);
        b.classList.toggle('text-amber-400', on);
        b.innerHTML = '<i class="' + (on ? 'fas' : 'far') + ' fa-star text-[11px]"></i>';
    }
    function renderSidebarMediaFavs() {
        const box = document.getElementById('societe-sidebar-media-favs');
        if (!box) return;
        const tracks = activeList('tracks');
        const radios = activeList('radios');
        if (!tracks.length && !radios.length) { box.classList.add('hidden'); box.innerHTML = ''; return; }
        box.classList.remove('hidden');
        if (!S.sbMediaTab) S.sbMediaTab = tracks.length ? 'tracks' : 'radios';
        if (S.sbMediaTab === 'tracks' && !tracks.length) S.sbMediaTab = 'radios';
        if (S.sbMediaTab === 'radios' && !radios.length) S.sbMediaTab = 'tracks';
        const items = (S.sbMediaTab === 'tracks' ? tracks : radios).slice(0, 5);
        const mini = (kind, it) => '<div class="flex items-center gap-2.5 p-1.5 rounded-xl hover:bg-slate-100/80 dark:hover:bg-slate-800/70 transition">' +
            '<button type="button" data-fav-play-saved="' + kind + '" data-key="' + esc(it.id) + '" class="w-8 h-8 rounded-xl accent-bg text-white flex items-center justify-center shrink-0 shadow-sm hover:brightness-110 transition" title="Reproduzir"><i class="fas fa-play text-[10px]"></i></button>' +
            '<div class="min-w-0 flex-1"><div class="text-xs font-bold truncate">' + esc(it.title || 'Sem título') + '</div><div class="text-[10px] text-slate-400 truncate">' + esc(it.artist || (kind === 'radios' ? 'Rádio ao vivo' : 'Música')) + '</div></div>' +
            '<button type="button" data-fav-remove data-kind="' + kind + '" data-key="' + esc(it.id) + '" class="w-6 h-6 rounded-lg text-amber-500 hover:text-rose-500 flex items-center justify-center text-[10px] shrink-0" title="Remover"><i class="fas fa-star"></i></button></div>';
        box.innerHTML = '<div class="flex items-center justify-between gap-2 mb-2"><span class="text-xs font-extrabold flex items-center gap-1.5"><i class="fas fa-star text-amber-500"></i> Mídia Favorita</span>' +
            '<button type="button" data-fav-open-profile class="text-[10px] font-bold accent-text hover:underline">Ver todos</button></div>' +
            '<div class="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 mb-2">' +
            '<button type="button" data-fav-sb-tab="tracks" class="py-1 rounded-lg text-[11px] font-bold transition ' + (S.sbMediaTab === 'tracks' ? 'bg-white dark:bg-slate-900 shadow-sm' : 'text-slate-500') + '">🎵 Músicas (' + tracks.length + ')</button>' +
            '<button type="button" data-fav-sb-tab="radios" class="py-1 rounded-lg text-[11px] font-bold transition ' + (S.sbMediaTab === 'radios' ? 'bg-white dark:bg-slate-900 shadow-sm' : 'text-slate-500') + '">📻 Rádios (' + radios.length + ')</button></div>' +
            '<div class="space-y-0.5">' + items.map((it) => mini(S.sbMediaTab, it)).join('') + '</div>';
    }
    function refreshStar(btn) {
        const on = isFav(btn.dataset.kind, btn.dataset.key);
        btn.classList.toggle('fav-on', on);
        const i = btn.querySelector('i');
        if (i) i.className = (on ? 'fas' : 'far') + ' fa-star';
    }
    function rerenderFeed() { try { window.renderFeed && window.renderFeed(); } catch (_) {} }

    function personBtnHtml(sub, name, picture) {
        if (!sub) return '';
        const on = isFav('people', sub);
        return '<button type="button" data-fav-star data-kind="people" data-key="' + esc(sub) + '" data-name="' + esc(name) + '" data-picture="' + esc(picture || '') + '" class="fav-star ' + (on ? 'fav-on' : '') + '" title="Favoritar pessoa" aria-label="Favoritar pessoa"><i class="' + (on ? 'fas' : 'far') + ' fa-star"></i></button>';
    }
    function starBtnHtml(kind, key, payload) {
        const on = isFav(kind, key);
        return '<button type="button" data-fav-star data-kind="' + kind + '" data-key="' + esc(key) + '" data-payload="' + esc(JSON.stringify(payload)) + '" class="fav-star ' + (on ? 'fav-on' : '') + '" title="Favoritar" aria-label="Favoritar"><i class="' + (on ? 'fas' : 'far') + ' fa-star"></i></button>';
    }

    /* ---------- reprodução ---------- */
    function playTrack(t) { try { window.MediaDeck.playMusicTrack(t); } catch (e) { toast('Não foi possível reproduzir agora.', 'error'); } }
    function playRadio(r) { try { window.MediaDeck.playRadio(r); } catch (e) { toast('Não foi possível reproduzir agora.', 'error'); } }

    /* ---------- busca global de músicas e rádios ---------- */
    async function searchMedia(q) {
        const key = q.toLowerCase();
        const c = S.mediaCache[key] = S.mediaCache[key] || { tracks: [], radios: [], loading: true, done: false };
        c.loading = true;
        const tracksP = (async () => {
            try {
                const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 8000);
                const r = await fetch('/api/music?action=search&q=' + encodeURIComponent(q) + '&source=all', { signal: ctl.signal });
                clearTimeout(to);
                const d = await r.json();
                if (d && d.ok && Array.isArray(d.tracks) && d.tracks.length) return d.tracks;
            } catch (_) {}
            try {
                const r = await fetch('https://itunes.apple.com/search?term=' + encodeURIComponent(q) + '&media=music&limit=10');
                const d = await r.json();
                return (d.results || []).filter((t) => t.previewUrl).map((t) => ({ id: 'itunes_' + t.trackId, title: t.trackName, artist: t.artistName, album: t.collectionName || '', cover: (t.artworkUrl100 || '').replace('100x100', '300x300'), url: t.previewUrl, source: 'itunes', sourceLabel: 'iTunes', playableType: 'audio', isLive: false }));
            } catch (_) { return []; }
        })();
        const radiosP = (async () => {
            try {
                const ep = '/json/stations/search?name=' + encodeURIComponent(q) + '&limit=8&hidebroken=true&order=clickcount&reverse=true';
                const cp = window.ContentProviders;
                let list = [];
                if (cp && cp.fetchRadioBrowserJson) list = await cp.fetchRadioBrowserJson(ep, 7000);
                else { const r = await fetch('/api/radio-browser?endpoint=' + encodeURIComponent(ep)); list = await r.json(); }
                return (Array.isArray(list) ? list : []).filter((s) => s && s.url_resolved && s.lastcheckok !== 0).slice(0, 6).map((s) => ({ url: s.url_resolved, title: String(s.name || '').trim(), artist: s.state || s.country || 'Radio Browser', cover: s.favicon || '', isLive: true, bitrate: s.bitrate || 128, codec: (s.codec || 'MP3').toUpperCase(), tags: String(s.tags || '').split(',').slice(0, 3).join(', ') }));
            } catch (_) { return []; }
        })();
        const [tracks, radios] = await Promise.all([tracksP, radiosP]);
        c.tracks = (tracks || []).slice(0, 8); c.radios = radios; c.loading = false; c.done = true;
        return c;
    }
    function mediaSectionHtml(q) {
        q = String(q || '').trim();
        if (q.length < 2) return '';
        const c = S.mediaCache[q.toLowerCase()];
        const head = (t) => '<div class="px-3 pt-2 pb-1 text-[10px] font-extrabold uppercase tracking-wide text-slate-400">' + t + '</div>';
        if (!c || c.loading) return '<div class="border-t border-slate-100 dark:border-slate-800">' + head('🎵 Músicas & 📻 Rádios') + '<div class="px-3 pb-3 text-[11px] text-slate-400"><i class="fas fa-circle-notch fa-spin mr-1"></i>Buscando músicas e estações...</div></div>';
        const artists = [...new Set(c.tracks.map((t) => t.artist).filter(Boolean))].slice(0, 4);
        const albums = [...new Set(c.tracks.map((t) => t.album).filter(Boolean))].slice(0, 3);
        const chips = (arr, ic) => arr.map((x) => '<button type="button" data-fav-search="' + esc(x) + '" class="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-[10px] font-semibold text-slate-600 dark:text-slate-300 hover:accent-text">' + ic + ' ' + esc(x) + '</button>').join('');
        const trackRow = (t, i) => '<div class="flex items-center gap-2 px-2 py-1.5 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/60">' +
            '<img src="' + esc(t.cover || '') + '" alt="" onerror="this.style.visibility=\'hidden\'" class="w-9 h-9 rounded-lg object-cover bg-slate-200 dark:bg-slate-700 shrink-0">' +
            '<div class="min-w-0 flex-1"><div class="text-xs font-bold truncate">' + esc(t.title) + '</div><div class="text-[10px] text-slate-400 truncate">' + esc(t.artist) + (t.album ? ' · ' + esc(t.album) : '') + ' · ' + esc(t.sourceLabel || t.source || '') + '</div></div>' +
            starBtnHtml('tracks', String(t.id || t.url), t) +
            '<button type="button" data-fav-play-track="' + i + '" class="w-8 h-8 rounded-xl accent-bg text-white flex items-center justify-center shrink-0" title="Reproduzir"><i class="fas fa-play text-[10px]"></i></button></div>';
        const radioRow = (r, i) => '<div class="flex items-center gap-2 px-2 py-1.5 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/60">' +
            '<img src="' + esc(r.cover || '') + '" alt="" onerror="this.style.visibility=\'hidden\'" class="w-9 h-9 rounded-lg object-cover bg-slate-200 dark:bg-slate-700 shrink-0">' +
            '<div class="min-w-0 flex-1"><div class="text-xs font-bold truncate">' + esc(r.title) + '</div><div class="text-[10px] text-slate-400 truncate">' + esc(r.artist) + (r.tags ? ' · ' + esc(r.tags) : '') + (r.bitrate ? ' · ' + r.bitrate + 'k' : '') + '</div></div>' +
            starBtnHtml('radios', r.url, r) +
            '<button type="button" data-fav-play-radio="' + i + '" class="w-8 h-8 rounded-xl accent-bg text-white flex items-center justify-center shrink-0" title="Ouvir"><i class="fas fa-play text-[10px]"></i></button></div>';
        let html = '<div class="border-t border-slate-100 dark:border-slate-800 p-1" data-media-section="' + esc(q) + '">';
        if (artists.length || albums.length) html += head('🎤 Artistas & 💿 Álbuns') + '<div class="px-3 pb-1.5 flex flex-wrap gap-1">' + chips(artists, '🎤') + chips(albums, '💿') + '</div>';
        if (c.tracks.length) html += head('🎵 Músicas') + c.tracks.map(trackRow).join('');
        if (c.radios.length) html += head('📻 Estações de rádio') + c.radios.map(radioRow).join('');
        if (!c.tracks.length && !c.radios.length) html += head('🎵 Músicas & 📻 Rádios') + '<div class="px-3 pb-3 text-[11px] text-slate-400">Nada encontrado para "' + esc(q) + '".</div>';
        return html + '</div>';
    }
    function currentMediaResults() {
        const q = (document.getElementById('global-search-input') || {}).value || '';
        return S.mediaCache[q.trim().toLowerCase()] || { tracks: [], radios: [] };
    }

    /* ---------- Meus Favoritos (perfil) ---------- */
    function thumbHtml(img, fallbackIcon, grad, round = false) {
        const shape = round ? 'rounded-full' : 'rounded-xl';
        if (img) {
            return '<div class="relative w-11 h-11 ' + shape + ' overflow-hidden shrink-0 flex items-center justify-center text-white shadow-sm" style="background:' + grad + '">' +
                '<i class="fas ' + fallbackIcon + ' text-sm opacity-90"></i>' +
                '<img src="' + esc(img) + '" alt="" referrerpolicy="no-referrer" onerror="this.remove()" class="absolute inset-0 w-full h-full object-cover">' +
                '</div>';
        }
        return '<div class="w-11 h-11 ' + shape + ' shrink-0 flex items-center justify-center text-white shadow-sm" style="background:' + grad + '"><i class="fas ' + fallbackIcon + ' text-sm"></i></div>';
    }

    function favRowHtml(kind, it) {
        const rm = '<button type="button" data-fav-remove data-kind="' + kind + '" data-key="' + esc(it.id) + '" class="w-8 h-8 rounded-xl bg-amber-500/12 hover:bg-rose-500/15 text-amber-500 hover:text-rose-500 flex items-center justify-center shrink-0 transition" title="Remover dos favoritos"><i class="fas fa-star text-xs"></i></button>';
        if (kind === 'people') {
            return '<div class="profile-trigger cursor-pointer group flex items-center gap-3 p-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:border-emerald-500/45 shadow-sm transition" data-profile-sub="' + esc(it.id) + '" data-profile-name="' + esc(it.name || 'Usuário') + '" data-profile-picture="' + esc(it.picture || '') + '">' +
                thumbHtml(it.picture, 'fa-user', 'linear-gradient(135deg,#10b981,#0ea5e9)', true) +
                '<div class="min-w-0 flex-1"><div class="text-sm font-extrabold truncate group-hover:accent-text transition">' + esc(it.name || 'Usuário') + '</div><div class="text-[11px] text-slate-400 flex items-center gap-1"><i class="fas fa-sparkles text-[9px] text-emerald-500"></i><span>Priorizado no seu feed</span></div></div>' +
                '<span class="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-[10px] font-bold text-slate-500 dark:text-slate-300 shrink-0">Ver perfil</span>' + rm + '</div>';
        }
        if (kind === 'posts') {
            const excerpt = it.body ? '<p class="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 mt-1">' + esc(it.body) + '</p>' : '';
            const openBtn = it.link ? '<a href="' + esc(it.link) + '" target="_blank" rel="noopener noreferrer" class="px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:accent-bg hover:text-white text-[11px] font-bold flex items-center gap-1 shrink-0 transition"><i class="fas fa-arrow-up-right-from-square text-[10px]"></i><span>Abrir</span></a>' : '';
            return '<div class="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:border-amber-500/40 shadow-sm transition flex items-start gap-3">' +
                thumbHtml(it.cover, 'fa-newspaper', 'linear-gradient(135deg,#f59e0b,#ef4444)', false) +
                '<div class="min-w-0 flex-1">' +
                '<div class="flex items-center gap-1.5 flex-wrap mb-0.5"><span class="px-2 py-0.5 rounded-full bg-amber-500/12 text-amber-600 dark:text-amber-400 text-[10px] font-bold">' + esc(it.source || 'Publicação') + '</span>' + (it.author ? '<span class="text-[10px] text-slate-400 truncate">por ' + esc(it.author) + '</span>' : '') + '</div>' +
                '<div class="text-sm font-extrabold leading-snug line-clamp-2">' + esc(it.title || 'Publicação favorita') + '</div>' + excerpt + '</div>' +
                '<div class="flex items-center gap-1.5 shrink-0">' + openBtn + rm + '</div></div>';
        }
        if (kind === 'tracks') {
            return '<div class="flex items-center gap-3 p-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:border-violet-500/45 shadow-sm transition">' +
                thumbHtml(it.cover, 'fa-music', 'linear-gradient(135deg,#8b5cf6,#ec4899)', false) +
                '<div class="min-w-0 flex-1"><div class="text-sm font-extrabold truncate">' + esc(it.title || 'Faixa') + '</div><div class="text-[11px] text-slate-400 truncate">' + esc([it.artist, it.album].filter(Boolean).join(' · ') || 'Música favorita') + '</div></div>' +
                '<button type="button" data-fav-play-saved="tracks" data-key="' + esc(it.id) + '" class="px-3 h-9 rounded-xl accent-bg text-white text-xs font-bold flex items-center gap-1.5 shrink-0 hover:brightness-110 shadow-sm transition" title="Reproduzir"><i class="fas fa-play text-[10px]"></i><span class="hidden sm:inline">Ouvir</span></button>' + rm + '</div>';
        }
        return '<div class="flex items-center gap-3 p-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:border-rose-500/45 shadow-sm transition">' +
            thumbHtml(it.cover, 'fa-broadcast-tower', 'linear-gradient(135deg,#ec4899,#f97316)', false) +
            '<div class="min-w-0 flex-1"><div class="text-sm font-extrabold truncate">' + esc(it.title || 'Rádio') + '</div><div class="text-[11px] text-slate-400 truncate">' + esc([it.artist, it.tags].filter(Boolean).join(' · ') || 'Rádio ao vivo') + '</div></div>' +
            '<button type="button" data-fav-play-saved="radios" data-key="' + esc(it.id) + '" class="px-3 h-9 rounded-xl accent-bg text-white text-xs font-bold flex items-center gap-1.5 shrink-0 hover:brightness-110 shadow-sm transition" title="Sintonizar"><i class="fas fa-play text-[10px]"></i><span class="hidden sm:inline">Ao Vivo</span></button>' + rm + '</div>';
    }

    function renderFavPanel() {
        const panel = document.getElementById('profile-favs-panel');
        if (!panel) return;
        const meta = {
            people: { ic: 'fa-user-heart', fallback: 'fa-users', label: 'Pessoas', grad: 'from-emerald-500/15 to-teal-500/10 text-emerald-600 dark:text-emerald-400', hint: 'Favorite perfis nos posts da comunidade para priorizá-los no seu feed.' },
            posts: { ic: 'fa-bookmark', fallback: 'fa-newspaper', label: 'Publicações', grad: 'from-amber-500/15 to-orange-500/10 text-amber-600 dark:text-amber-400', hint: 'Toque em ★ Favoritar em qualquer post do feed para guardar aqui e calibrar suas recomendações.' },
            tracks: { ic: 'fa-music', fallback: 'fa-music', label: 'Músicas', grad: 'from-violet-500/15 to-pink-500/10 text-violet-600 dark:text-violet-400', hint: 'Pesquise músicas na barra global ou no Player e toque na ★ para ouvir com 1 toque.' },
            radios: { ic: 'fa-broadcast-tower', fallback: 'fa-broadcast-tower', label: 'Rádios', grad: 'from-rose-500/15 to-amber-500/10 text-rose-600 dark:text-rose-400', hint: 'Favorite suas estações de rádio na busca global ou no player para sintonizar direto daqui.' }
        };
        const tabs = KINDS.map((k) => {
            const m = meta[k];
            const active = S.favTab === k;
            const cnt = activeList(k).length;
            return '<button type="button" data-fav-tab="' + k + '" class="p-3 rounded-2xl border text-left transition flex items-center justify-between gap-2 ' +
                (active ? 'accent-bg text-white border-transparent shadow-md' : 'bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700') + '">' +
                '<div class="flex items-center gap-2 min-w-0"><i class="fas ' + m.fallback + ' text-xs"></i><span class="text-xs font-extrabold truncate">' + m.label + '</span></div>' +
                '<span class="px-2 py-0.5 rounded-full text-[11px] font-black ' + (active ? 'bg-white/20 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300') + '">' + cnt + '</span></button>';
        }).join('');

        const q = (S.favQuery || '').trim().toLowerCase();
        const all = activeList(S.favTab);
        const list = q ? all.filter((it) => (String(it.title || it.name || '') + ' ' + String(it.artist || it.source || it.author || '')).toLowerCase().includes(q)) : all;
        const mCur = meta[S.favTab];
        const empty = '<div class="col-span-full py-10 px-4 rounded-3xl bg-white dark:bg-slate-900 border border-dashed border-slate-200 dark:border-slate-800 text-center space-y-2">' +
            '<div class="w-12 h-12 mx-auto rounded-2xl bg-amber-500/12 text-amber-500 flex items-center justify-center text-lg"><i class="fas ' + mCur.fallback + '"></i></div>' +
            '<div class="text-sm font-extrabold">Nenhum item em ' + mCur.label + '</div>' +
            '<p class="text-xs text-slate-400 max-w-sm mx-auto">' + mCur.hint + '</p></div>';

        panel.innerHTML = '<div class="space-y-4">' +
            '<div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5">' + tabs + '</div>' +
            '<div class="flex items-center justify-between gap-2 flex-wrap">' +
            '<div class="relative flex-1 min-w-[200px]"><i class="fas fa-search absolute left-3.5 top-1/2 -translate-y-1/2 text-xs text-slate-400"></i>' +
            '<input id="fav-panel-search" type="search" value="' + esc(S.favQuery || '') + '" placeholder="Filtrar em ' + mCur.label + '..." class="w-full pl-9 pr-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-xs font-medium focus:outline-none accent-ring"></div>' +
            '<span class="text-[11px] font-semibold text-slate-400">' + list.length + ' de ' + all.length + '</span></div>' +
            '<div class="grid gap-2.5 ' + (S.favTab === 'posts' ? '' : 'sm:grid-cols-2') + '">' + (list.length ? list.map((it) => favRowHtml(S.favTab, it)).join('') : empty) + '</div></div>';

        const inp = document.getElementById('fav-panel-search');
        if (inp) {
            inp.addEventListener('input', (e) => {
                S.favQuery = e.target.value;
                renderFavPanel();
                const ni = document.getElementById('fav-panel-search');
                if (ni) { ni.focus(); ni.setSelectionRange(ni.value.length, ni.value.length); }
            });
        }
    }

    /* ---------- eventos globais ---------- */
    document.addEventListener('click', (e) => {
        const tb = e.target.closest('.temp-btn');
        if (tb) { e.preventDefault(); e.stopPropagation(); vote(tb.dataset.id, tb.dataset.dir === 'up' ? 1 : -1); return; }
        const st = e.target.closest('[data-fav-star]');
        if (st) {
            e.preventDefault(); e.stopPropagation();
            const kind = st.dataset.kind, key = st.dataset.key;
            let item = {};
            if (kind === 'people') item = { sub: key, name: st.dataset.name || 'Usuário', picture: st.dataset.picture || '' };
            else { try { item = JSON.parse(st.dataset.payload || '{}'); } catch (_) {} }
            if (kind === 'people' && key === uid()) { toast('Você não pode favoritar a si mesmo.'); return; }
            toggle(kind, key, item);
            refreshStar(st);
            return;
        }
        const rm = e.target.closest('[data-fav-remove]');
        if (rm) {
            e.preventDefault(); e.stopPropagation();
            const kind = rm.dataset.kind, key = rm.dataset.key;
            setFav(kind, key, null, false);
            if (kind === 'posts') { window.AppState.savedMap.delete(key); try { window.persistState(); } catch (_) {} }
            afterFavChange(); rerenderFeed();
            return;
        }
        const tab = e.target.closest('[data-fav-tab]');
        if (tab) { S.favTab = tab.dataset.favTab; S.favQuery = ''; renderFavPanel(); return; }
        const sbTab = e.target.closest('[data-fav-sb-tab]');
        if (sbTab) { S.sbMediaTab = sbTab.dataset.favSbTab; renderSidebarMediaFavs(); return; }
        const pt = e.target.closest('[data-fav-play-track]');
        if (pt) { e.preventDefault(); e.stopPropagation(); const t = currentMediaResults().tracks[Number(pt.dataset.favPlayTrack)]; if (t) playTrack(t); return; }
        const pr = e.target.closest('[data-fav-play-radio]');
        if (pr) { e.preventDefault(); e.stopPropagation(); const r = currentMediaResults().radios[Number(pr.dataset.favPlayRadio)]; if (r) playRadio(r); return; }
        const ps = e.target.closest('[data-fav-play-saved]');
        if (ps) {
            e.preventDefault(); e.stopPropagation();
            const kind = ps.dataset.favPlaySaved; const it = S.fav[kind][ps.dataset.key];
            if (!it) return;
            kind === 'tracks' ? playTrack(it) : playRadio(it);
            return;
        }
        const nowBtn = e.target.closest('#deck-now-fav-btn');
        if (nowBtn) {
            e.preventDefault(); e.stopPropagation();
            const tr = window.AppState && window.AppState.currentAudioTrack;
            if (!tr) { toast('Nenhuma música ou rádio tocando agora.'); return; }
            const kind = tr.isLive === false ? 'tracks' : 'radios';
            toggle(kind, String(tr.id || tr.url), tr);
            refreshDeckNowBtn();
            return;
        }
        const openProf = e.target.closest('[data-fav-open-profile]');
        if (openProf) {
            e.preventDefault();
            if (window.switchTab) window.switchTab('profile');
            if (window.UserProfileManager?.setSubTab) window.UserProfileManager.setSubTab('favorites');
            return;
        }
        const sq = e.target.closest('[data-fav-search]');
        if (sq) {
            e.preventDefault(); e.stopPropagation();
            const inp = document.getElementById('global-search-input');
            if (inp) { inp.value = sq.dataset.favSearch; inp.dispatchEvent(new Event('input', { bubbles: true })); inp.focus(); }
        }
    }, true);

    function bindSearch() {
        const inp = document.getElementById('global-search-input');
        if (!inp || inp.dataset.favBound) return;
        inp.dataset.favBound = '1';
        const run = () => {
            const q = inp.value.trim();
            clearTimeout(S.mediaTimer);
            if (q.length < 2) return;
            const c = S.mediaCache[q.toLowerCase()];
            if (c && c.done) { try { window.SmartSearchHub.renderDropdown(); } catch (_) {} return; }
            S.mediaTimer = setTimeout(async () => {
                await searchMedia(q);
                if (inp.value.trim() === q) { try { window.SmartSearchHub.renderDropdown(); } catch (_) {} }
            }, 400);
        };
        inp.addEventListener('input', run);
        inp.addEventListener('focus', run);
    }

    function injectUi() {
        if (!document.getElementById('societe-fav-style')) {
            const st = document.createElement('style');
            st.id = 'societe-fav-style';
            st.textContent = '.temp-pill{display:inline-flex;align-items:center;gap:2px;border-radius:999px;padding:2px 4px;border:1px solid rgba(148,163,184,.35);background:rgba(148,163,184,.08);transition:all .2s}' +
                '.temp-btn{width:30px;height:28px;border-radius:999px;font-size:15px;line-height:1;filter:grayscale(.85) opacity(.7);transition:transform .15s,filter .15s}' +
                '.temp-btn:hover{filter:none;transform:scale(1.15)}.temp-btn.on{filter:none;background:rgba(251,146,60,.18);transform:scale(1.1)}' +
                '.temp-btn[data-dir=down].on{background:rgba(56,189,248,.22)}' +
                '.temp-val{min-width:44px;text-align:center;font-weight:800;font-size:13px;font-variant-numeric:tabular-nums}' +
                '.temp-zero .temp-val{color:#64748b}.temp-hot{border-color:rgba(249,115,22,.45);background:rgba(249,115,22,.08)}.temp-hot .temp-val{color:#f97316}' +
                '.temp-hot2{border-color:rgba(239,68,68,.6);background:rgba(239,68,68,.12)}.temp-hot2 .temp-val{color:#ef4444}' +
                '.temp-cold{border-color:rgba(56,189,248,.45);background:rgba(56,189,248,.08)}.temp-cold .temp-val{color:#0ea5e9}' +
                '.temp-cold2{border-color:rgba(14,165,233,.6);background:rgba(14,165,233,.14)}.temp-cold2 .temp-val{color:#0369a1}' +
                '.temp-note{font-size:10px;font-weight:700;color:#0ea5e9;white-space:nowrap}' +
                '.fav-star{width:30px;height:30px;border-radius:999px;color:#94a3b8;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;transition:all .15s}' +
                '.fav-star:hover{color:#f59e0b;transform:scale(1.12)}.fav-star.fav-on{color:#f59e0b}';
            document.head.appendChild(st);
        }
        const bar = document.querySelector('[data-profile-subtab="posts"]');
        if (bar && !document.getElementById('profile-favs-subtab-btn')) {
            const b = document.createElement('button');
            b.id = 'profile-favs-subtab-btn'; b.type = 'button'; b.dataset.profileSubtab = 'favorites';
            b.className = 'profile-subtab-btn px-3.5 py-2 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center gap-1.5 transition';
            b.innerHTML = '<i class="fas fa-star text-[11px]"></i><span>Meus Favoritos</span>';
            bar.parentNode.insertBefore(b, bar.nextSibling);
        }
        const posts = document.getElementById('profile-posts-panel');
        if (posts && !document.getElementById('profile-favs-panel')) {
            const d = document.createElement('div');
            d.id = 'profile-favs-panel'; d.className = 'hidden space-y-4';
            posts.parentNode.insertBefore(d, posts.nextSibling);
        }
        const anchor = document.getElementById('sidebar-media-anchor');
        if (anchor && !document.getElementById('societe-sidebar-media-favs')) {
            const box = document.createElement('div');
            box.id = 'societe-sidebar-media-favs';
            box.className = 'hidden bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-3xl p-4 shadow-sm space-y-1';
            anchor.parentNode.insertBefore(box, anchor);
            renderSidebarMediaFavs();
        }
        bindSearch();
    }

    window.SocieteFav = {
        init() { injectUi(); syncSavedMapFromFav(); afterFavChange(); pullFromProfile(); },
        // termômetro
        temperature, myVote, tempPillHtml, temperatureBoost, interestBoost, mergeVotes: mergeVotesObj,
        votesPayload: () => S.votes,
        // favoritos
        isFav, toggle, setPostFav, personBtnHtml, starBtnHtml, list: activeList,
        renderFavPanel, mediaSectionHtml, mergeRaw, reloadFromStorage, pullFromProfile,
        _state: S
    };
    window.addEventListener('societe:auth-changed', () => pullFromProfile());
    const boot = () => { injectUi(); setTimeout(() => window.SocieteFav.init(), 600); setTimeout(injectUi, 2500); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
