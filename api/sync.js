import { put, get } from '@vercel/blob';

// Caminho do arquivo JSON salvo dentro do seu Vercel Blob Privado (societe-blob)
const BLOB_PATHNAME = 'societe/data.json';

/**
 * Lê o JSON atual salvo no Vercel Blob Privado.
 * Retorna uma estrutura vazia caso o arquivo ainda não tenha sido criado.
 */
async function readCloudState() {
    try {
        const result = await get(BLOB_PATHNAME, { access: 'private' });
        if (!result || result.statusCode !== 200 || !result.stream) {
            return { userPosts: [], commentsMap: {}, customServices: [], updatedAt: null };
        }
        const data = await new Response(result.stream).json();
        return {
            userPosts: Array.isArray(data?.userPosts) ? data.userPosts : [],
            commentsMap: data?.commentsMap && typeof data.commentsMap === 'object' ? data.commentsMap : {},
            customServices: Array.isArray(data?.customServices) ? data.customServices : [],
            updatedAt: data?.updatedAt || null
        };
    } catch (_) {
        // Primeiro acesso (blob ainda não existe)
        return { userPosts: [], commentsMap: {}, customServices: [], updatedAt: null };
    }
}

/**
 * Faz o merge seguro entre os dados já salvos na nuvem e os dados enviados pelo cliente,
 * evitando que um visitante sobrescreva publicações ou comentários de outro.
 */
function mergeStates(existing, incoming) {
    // 1. Publicações da comunidade (deduplicadas por id)
    const postsMap = new Map();
    const inPosts = Array.isArray(incoming?.userPosts) ? incoming.userPosts : [];
    const exPosts = Array.isArray(existing?.userPosts) ? existing.userPosts : [];
    [...inPosts, ...exPosts].forEach(post => {
        if (post && post.id && !postsMap.has(post.id)) {
            postsMap.set(post.id, post);
        }
    });

    // 2. Comentários por post
    const commentsMap = { ...(existing?.commentsMap || {}) };
    const inComments = incoming?.commentsMap && typeof incoming.commentsMap === 'object' ? incoming.commentsMap : {};
    Object.entries(inComments).forEach(([postId, list]) => {
        if (!Array.isArray(list)) return;
        const current = Array.isArray(commentsMap[postId]) ? commentsMap[postId] : [];
        const seen = new Set();
        const merged = [];
        [...current, ...list].forEach(c => {
            if (!c || !c.text) return;
            const key = `${c.author || ''}|${c.time || ''}|${c.text}`;
            if (!seen.has(key)) {
                seen.add(key);
                merged.push(c);
            }
        });
        merged.sort((a, b) => (a.time || 0) - (b.time || 0));
        commentsMap[postId] = merged.slice(-100);
    });

    // 3. Serviços personalizados monitorados (substitui pela lista atualizada ou mescla por id)
    const servicesMap = new Map();
    const inServices = Array.isArray(incoming?.customServices) ? incoming.customServices : [];
    const exServices = Array.isArray(existing?.customServices) ? existing.customServices : [];
    [...inServices, ...exServices].forEach(srv => {
        if (srv && srv.id && !servicesMap.has(srv.id)) {
            servicesMap.set(srv.id, srv);
        }
    });

    return {
        userPosts: [...postsMap.values()].slice(0, 200),
        commentsMap,
        customServices: [...servicesMap.values()].slice(0, 100),
        updatedAt: new Date().toISOString()
    };
}

export default async function handler(req, res) {
    // Cabeçalhos básicos de resposta e cache
    res.setHeader('Cache-Control', 'no-store, max-age=0');

    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    // Verifica se o Vercel Blob está vinculado ao projeto (gera BLOB_READ_WRITE_TOKEN automaticamente)
    if (!process.env.BLOB_READ_WRITE_TOKEN) {
        return res.status(503).json({
            ok: false,
            error: 'BLOB_READ_WRITE_TOKEN não encontrado. Vincule o banco societe-blob ao projeto na Vercel.'
        });
    }

    try {
        if (req.method === 'GET') {
            const data = await readCloudState();
            return res.status(200).json({ ok: true, data });
        }

        if (req.method === 'POST') {
            const incoming = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
            const existing = await readCloudState();
            const merged = mergeStates(existing, incoming);

            await put(BLOB_PATHNAME, JSON.stringify(merged), {
                access: 'private',
                addRandomSuffix: false,
                allowOverwrite: true,
                contentType: 'application/json'
            });

            return res.status(200).json({ ok: true, data: merged });
        }

        return res.status(405).json({ ok: false, error: 'Método não permitido.' });
    } catch (err) {
        console.error('Erro no /api/sync:', err);
        return res.status(500).json({ ok: false, error: err?.message || 'Erro interno ao sincronizar.' });
    }
}
