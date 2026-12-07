import { put, list } from '@vercel/blob';

const BLOB_PATH = 'societe/universal-state.json';

let memoryStore = {
  userPosts: [],
  deletedPostIds: [],
  commentsMap: {},
  customServices: [],
  likeCountsMap: {},
  recentVisitors: [],
  chatHistoryMap: {}
};

// Faz merge seguro entre o estado salvo e os novos dados recebidos
function mergeStates(base, incoming) {
  const safeBase = base && typeof base === 'object' ? base : {};
  const safeIncoming = incoming && typeof incoming === 'object' ? incoming : {};

  const deletedSet = new Set([
    ...(Array.isArray(safeBase.deletedPostIds) ? safeBase.deletedPostIds : []),
    ...(Array.isArray(safeIncoming.deletedPostIds) ? safeIncoming.deletedPostIds : [])
  ]);

  const postMap = new Map();
  [
    ...(Array.isArray(safeBase.userPosts) ? safeBase.userPosts : []),
    ...(Array.isArray(safeIncoming.userPosts) ? safeIncoming.userPosts : [])
  ].forEach((p) => {
    if (!p || !p.id || deletedSet.has(p.id)) return;
    const prev = postMap.get(p.id);
    if (!prev || (p.updatedAt || 0) >= (prev.updatedAt || 0)) {
      postMap.set(p.id, p);
    }
  });

  const visitorMap = new Map();
  [
    ...(Array.isArray(safeBase.recentVisitors) ? safeBase.recentVisitors : []),
    ...(Array.isArray(safeIncoming.recentVisitors) ? safeIncoming.recentVisitors : [])
  ].forEach((v) => {
    if (!v || !v.sub) return;
    const prev = visitorMap.get(v.sub);
    if (!prev || (v.lastLogin || 0) > (prev.lastLogin || 0)) {
      visitorMap.set(v.sub, v);
    }
  });

  const likeCountsMap = { ...(safeBase.likeCountsMap || {}) };
  Object.entries(safeIncoming.likeCountsMap || {}).forEach(([k, v]) => {
    const nextVal = Math.max(0, Number(v) || 0);
    const prevVal = Math.max(0, Number(likeCountsMap[k]) || 0);
    likeCountsMap[k] = Math.max(prevVal, nextVal);
  });

  const commentsMap = { ...(safeBase.commentsMap || {}) };
  Object.entries(safeIncoming.commentsMap || {}).forEach(([postId, listItems]) => {
    if (!Array.isArray(listItems)) return;
    const existing = Array.isArray(commentsMap[postId]) ? commentsMap[postId] : [];
    const seen = new Set();
    const merged = [];
    [...existing, ...listItems].forEach((c) => {
      if (!c || !c.text) return;
      const key = c.id || `${c.author}|${c.time}|${c.text}`;
      if (!seen.has(key)) {
        seen.add(key);
        merged.push(c);
      }
    });
    merged.sort((a, b) => (a.time || 0) - (b.time || 0));
    commentsMap[postId] = merged;
  });

  const chatHistoryMap = { ...(safeBase.chatHistoryMap || {}) };
  Object.entries(safeIncoming.chatHistoryMap || {}).forEach(([room, msgs]) => {
    if (!Array.isArray(msgs)) return;
    const existing = Array.isArray(chatHistoryMap[room]) ? chatHistoryMap[room] : [];
    const seen = new Set();
    const merged = [];
    [...existing, ...msgs].forEach((m) => {
      if (!m || !m.text) return;
      const key = m.id || `${m.author}|${m.time}|${m.text}`;
      if (!seen.has(key)) {
        seen.add(key);
        merged.push(m);
      }
    });
    merged.sort((a, b) => (a.time || 0) - (b.time || 0));
    chatHistoryMap[room] = merged.slice(-200);
  });

  const srvMap = new Map();
  [
    ...(Array.isArray(safeBase.customServices) ? safeBase.customServices : []),
    ...(Array.isArray(safeIncoming.customServices) ? safeIncoming.customServices : [])
  ].forEach((s) => {
    if (s && s.id && !srvMap.has(s.id)) srvMap.set(s.id, s);
  });

  return {
    userPosts: [...postMap.values()].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)),
    deletedPostIds: [...deletedSet],
    commentsMap,
    customServices: [...srvMap.values()],
    likeCountsMap,
    recentVisitors: [...visitorMap.values()]
      .sort((a, b) => (b.lastLogin || 0) - (a.lastLogin || 0))
      .slice(0, 12),
    chatHistoryMap
  };
}

// Lê estado do Vercel Blob sem cache de CDN (suporta store privada ou pública)
async function readCloudState() {
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!token) {
    return { data: memoryStore, storage: 'memory' };
  }
  try {
    const { blobs } = await list({ prefix: BLOB_PATH, token });
    const latest = blobs.sort((a, b) => new Date(b.uploadedAt) - new Date(a.uploadedAt))[0];
    if (!latest) return { data: memoryStore, storage: 'vercel-blob' };

    const sep = latest.url.includes('?') ? '&' : '?';
    const freshUrl = `${latest.url}${sep}t=${Date.now()}`;

    let res = await fetch(freshUrl, {
      cache: 'no-store',
      headers: {
        Authorization: `Bearer ${token}`,
        'Cache-Control': 'no-cache, no-store'
      }
    });
    if (!res.ok) {
      res = await fetch(freshUrl, {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache, no-store' }
      });
    }
    if (!res.ok) return { data: memoryStore, storage: 'memory' };

    const data = await res.json();
    memoryStore = mergeStates(memoryStore, data);
    return { data: memoryStore, storage: 'vercel-blob' };
  } catch {
    return { data: memoryStore, storage: 'memory' };
  }
}

// Persiste estado no Vercel Blob com cacheControlMaxAge: 0 para leitura imediata por outros usuários
async function writeCloudState(nextState) {
  memoryStore = nextState;
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!token) {
    return 'memory';
  }
  const commonOpts = {
    addRandomSuffix: false,
    allowOverwrite: true,
    cacheControlMaxAge: 0,
    contentType: 'application/json',
    token
  };
  try {
    await put(BLOB_PATH, JSON.stringify(nextState), { ...commonOpts, access: 'private' });
    return 'vercel-blob';
  } catch {
    try {
      await put(BLOB_PATH, JSON.stringify(nextState), { ...commonOpts, access: 'public' });
      return 'vercel-blob';
    } catch {
      return 'memory';
    }
  }
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  if (req.method === 'GET') {
    const { data, storage } = await readCloudState();
    return res.status(200).json({ ok: true, storage, data });
  }

  if (req.method === 'POST') {
    try {
      const incoming = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
      const { data: current } = await readCloudState();
      const merged = mergeStates(current, incoming);
      const storage = await writeCloudState(merged);
      return res.status(200).json({ ok: true, storage, data: merged });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err.message || 'Erro ao sincronizar' });
    }
  }

  return res.status(405).json({ ok: false, error: 'Method not allowed' });
}
