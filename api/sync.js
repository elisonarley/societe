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

function mergeStates(base, incoming) {
  const deletedSet = new Set([
    ...(Array.isArray(base.deletedPostIds) ? base.deletedPostIds : []),
    ...(Array.isArray(incoming.deletedPostIds) ? incoming.deletedPostIds : [])
  ]);

  const postMap = new Map();
  [...(base.userPosts || []), ...(incoming.userPosts || [])].forEach((p) => {
    if (!p || !p.id || deletedSet.has(p.id)) return;
    const prev = postMap.get(p.id);
    if (!prev || (p.updatedAt || 0) >= (prev.updatedAt || 0)) {
      postMap.set(p.id, p);
    }
  });

  const visitorMap = new Map();
  [...(base.recentVisitors || []), ...(incoming.recentVisitors || [])].forEach((v) => {
    if (!v || !v.sub) return;
    const prev = visitorMap.get(v.sub);
    if (!prev || (v.lastLogin || 0) > (prev.lastLogin || 0)) {
      visitorMap.set(v.sub, v);
    }
  });

  const likeCountsMap = { ...(base.likeCountsMap || {}) };
  Object.entries(incoming.likeCountsMap || {}).forEach(([k, v]) => {
    likeCountsMap[k] = Math.max(Number(likeCountsMap[k] || 0), Number(v || 0));
  });

  const commentsMap = { ...(base.commentsMap || {}) };
  Object.entries(incoming.commentsMap || {}).forEach(([postId, list]) => {
    if (!Array.isArray(list)) return;
    const existing = commentsMap[postId] || [];
    const seen = new Set();
    const merged = [];
    [...existing, ...list].forEach((c) => {
      const key = c.id || `${c.author}|${c.time}|${c.text}`;
      if (!seen.has(key)) {
        seen.add(key);
        merged.push(c);
      }
    });
    merged.sort((a, b) => (a.time || 0) - (b.time || 0));
    commentsMap[postId] = merged;
  });

  const chatHistoryMap = { ...(base.chatHistoryMap || {}) };
  Object.entries(incoming.chatHistoryMap || {}).forEach(([room, msgs]) => {
    if (!Array.isArray(msgs)) return;
    const existing = chatHistoryMap[room] || [];
    const seen = new Set();
    const merged = [];
    [...existing, ...msgs].forEach((m) => {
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
  [...(base.customServices || []), ...(incoming.customServices || [])].forEach((s) => {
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

async function readCloudState() {
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!token) {
    return memoryStore;
  }
  try {
    const { blobs } = await list({ prefix: BLOB_PATH, token });
    const latest = blobs.sort((a, b) => new Date(b.uploadedAt) - new Date(a.uploadedAt))[0];
    if (!latest) return memoryStore;
    const res = await fetch(latest.url, {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${token}` }
    });
    if (!res.ok) return memoryStore;
    const data = await res.json();
    memoryStore = mergeStates(memoryStore, data);
    return memoryStore;
  } catch {
    return memoryStore;
  }
}

async function writeCloudState(nextState) {
  memoryStore = nextState;
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!token) {
    return;
  }
  try {
    await put(BLOB_PATH, JSON.stringify(nextState), {
      access: 'private',
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: 'application/json',
      token
    });
  } catch {
    await put(BLOB_PATH, JSON.stringify(nextState), {
      access: 'public',
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: 'application/json',
      token
    });
  }
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'GET') {
    const data = await readCloudState();
    return res.status(200).json({ ok: true, data });
  }

  if (req.method === 'POST') {
    try {
      const incoming = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
      const current = await readCloudState();
      const merged = mergeStates(current, incoming);
      await writeCloudState(merged);
      return res.status(200).json({ ok: true, data: merged });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err.message || 'Erro ao sincronizar' });
    }
  }

  return res.status(405).json({ ok: false, error: 'Method not allowed' });
}
