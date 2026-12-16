import { put, get } from '@vercel/blob';

const BLOB_PATH = 'societe/universal-state.json';
const CLOUD_READ_TTL_MS = 12000;

let memoryStore = {
  userPosts: [],
  deletedPostIds: [],
  commentsMap: {},
  customServices: [],
  likeCountsMap: {},
  temperatureVotesMap: {},
  recentVisitors: [],
  chatHistoryMap: {}
};
let lastCloudReadAt = 0;

// Lembra qual modo de acesso funcionou no Vercel Blob ('private' vs 'public') para evitar falhas repetidas
let preferredBlobAccess = 'private';

function clampStr(val, maxLen = 500) {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function safeHttpUrl(val, fallback = '#') {
  const s = clampStr(val, 1000);
  if (!s || s === '#') return fallback;
  try {
    const parsed = new URL(s);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {}
  return fallback;
}

// Faz merge seguro entre o estado salvo e os novos dados recebidos
function mergeStates(base, incoming) {
  const safeBase = base && typeof base === 'object' ? base : {};
  const safeIncoming = incoming && typeof incoming === 'object' ? incoming : {};

  const deletedSet = new Set(
    [
      ...(Array.isArray(safeBase.deletedPostIds) ? safeBase.deletedPostIds : []),
      ...(Array.isArray(safeIncoming.deletedPostIds) ? safeIncoming.deletedPostIds : [])
    ]
      .filter((id) => typeof id === 'string' && id.length > 0 && id.length <= 120)
      .slice(-1000)
  );

  const postMap = new Map();
  [
    ...(Array.isArray(safeBase.userPosts) ? safeBase.userPosts : []),
    ...(Array.isArray(safeIncoming.userPosts) ? safeIncoming.userPosts : [])
  ].forEach((p) => {
    if (!p || typeof p !== 'object' || typeof p.id !== 'string' || !p.id || deletedSet.has(p.id)) return;
    const sanitized = {
      id: clampStr(p.id, 120),
      category: 'community',
      source: clampStr(p.source || 'Comunidade', 40) || 'Comunidade',
      badgeClass: clampStr(p.badgeClass || 'bg-sky-500/15 text-sky-600 dark:text-sky-400', 120),
      author: clampStr(p.author || 'Usuário', 80) || 'Usuário',
      authorSub: clampStr(p.authorSub || '', 120),
      authorEmail: clampStr(p.authorEmail || '', 160),
      avatar: safeHttpUrl(p.avatar, ''),
      createdAt: Number(p.createdAt) || Date.now(),
      updatedAt: Number(p.updatedAt) || Number(p.createdAt) || Date.now(),
      time: clampStr(p.time || 'Agora', 32) || 'Agora',
      title: clampStr(p.title || '', 140),
      body: clampStr(p.body || '', 4000),
      mediaType: p.mediaType === 'image' && safeHttpUrl(p.mediaUrl, '') ? 'image' : 'none',
      mediaUrl: safeHttpUrl(p.mediaUrl, ''),
      attachment: p.attachment && typeof p.attachment === 'object' && typeof p.attachment.id === 'string' && p.attachment.id
        ? {
            provider: clampStr(p.attachment.provider || 'google-drive', 40) || 'google-drive',
            id: clampStr(p.attachment.id, 300),
            name: clampStr(p.attachment.name || 'Arquivo', 160) || 'Arquivo',
            mimeType: clampStr(p.attachment.mimeType || 'application/octet-stream', 120),
            size: Math.max(0, Math.floor(Number(p.attachment.size) || 0)),
            webViewLink: safeHttpUrl(p.attachment.webViewLink, '#'),
            imageUrl: safeHttpUrl(p.attachment.imageUrl, ''),
            uploadedToAppFolder: Boolean(p.attachment.uploadedToAppFolder)
          }
        : null,
      link: safeHttpUrl(p.link, '#'),
      edited: Boolean(p.edited),
      likes: 0
    };
    if (!sanitized.body) return;
    const prev = postMap.get(sanitized.id);
    if (!prev || sanitized.updatedAt >= (prev.updatedAt || 0)) {
      postMap.set(sanitized.id, sanitized);
    }
  });

  const visitorMap = new Map();
  [
    ...(Array.isArray(safeBase.recentVisitors) ? safeBase.recentVisitors : []),
    ...(Array.isArray(safeIncoming.recentVisitors) ? safeIncoming.recentVisitors : [])
  ].forEach((v) => {
    if (!v || typeof v !== 'object' || typeof v.sub !== 'string' || !v.sub) return;
    const sanitized = {
      sub: clampStr(v.sub, 120),
      name: clampStr(v.name || 'Usuário', 80) || 'Usuário',
      picture: safeHttpUrl(v.picture, ''),
      locale: clampStr(v.locale || 'pt-BR', 24) || 'pt-BR',
      lastLogin: Number(v.lastLogin) || Date.now()
    };
    const prev = visitorMap.get(sanitized.sub);
    if (!prev || sanitized.lastLogin > (prev.lastLogin || 0)) {
      visitorMap.set(sanitized.sub, sanitized);
    }
  });

  const likeCountsMap = { ...(safeBase.likeCountsMap && typeof safeBase.likeCountsMap === 'object' ? safeBase.likeCountsMap : {}) };
  if (safeIncoming.likeCountsMap && typeof safeIncoming.likeCountsMap === 'object') {
    Object.entries(safeIncoming.likeCountsMap).forEach(([k, v]) => {
      if (typeof k !== 'string' || !k || k.length > 120) return;
      const nextVal = Math.max(0, Math.min(1000000, Math.floor(Number(v) || 0)));
      const prevVal = Math.max(0, Math.floor(Number(likeCountsMap[k]) || 0));
      likeCountsMap[k] = Math.max(prevVal, nextVal);
    });
  }

  const temperatureVotesMap = {};
  const mergeVotes = (src) => {
    if (!src || typeof src !== 'object') return;
    Object.entries(src).forEach(([pid, users]) => {
      if (typeof pid !== 'string' || !pid || pid.length > 120 || !users || typeof users !== 'object') return;
      if (!temperatureVotesMap[pid] && Object.keys(temperatureVotesMap).length >= 3000) return;
      const bucket = temperatureVotesMap[pid] || (temperatureVotesMap[pid] = {});
      Object.entries(users).forEach(([uid, vote]) => {
        if (typeof uid !== 'string' || !uid || uid.length > 80 || !vote || typeof vote !== 'object') return;
        const v = Number(vote.v) > 0 ? 1 : Number(vote.v) < 0 ? -1 : 0;
        const t = Math.max(0, Math.floor(Number(vote.t) || 0));
        const prev = bucket[uid];
        if (!prev) {
          if (Object.keys(bucket).length >= 2000) return;
          bucket[uid] = { v, t };
        } else if (t > prev.t) bucket[uid] = { v, t };
      });
    });
  };
  mergeVotes(safeBase.temperatureVotesMap);
  mergeVotes(safeIncoming.temperatureVotesMap);

  const commentsMap = { ...(safeBase.commentsMap && typeof safeBase.commentsMap === 'object' ? safeBase.commentsMap : {}) };
  if (safeIncoming.commentsMap && typeof safeIncoming.commentsMap === 'object') {
    Object.entries(safeIncoming.commentsMap).forEach(([postId, listItems]) => {
      if (typeof postId !== 'string' || !postId || postId.length > 120 || !Array.isArray(listItems)) return;
      const existing = Array.isArray(commentsMap[postId]) ? commentsMap[postId] : [];
      const seen = new Set();
      const merged = [];
      [...existing, ...listItems].forEach((c) => {
        if (!c || typeof c !== 'object' || typeof c.text !== 'string') return;
        const text = clampStr(c.text, 500);
        if (!text) return;
        const author = clampStr(c.author || 'Usuário', 80) || 'Usuário';
        const time = Number(c.time) || Date.now();
        const id = clampStr(c.id || `${postId}_${time}`, 140);
        const key = id || `${author}|${time}|${text}`;
        if (!seen.has(key)) {
          seen.add(key);
          merged.push({ id, author, text, time });
        }
      });
      merged.sort((a, b) => (a.time || 0) - (b.time || 0));
      commentsMap[postId] = merged.slice(-100);
    });
  }

  const chatHistoryMap = { ...(safeBase.chatHistoryMap && typeof safeBase.chatHistoryMap === 'object' ? safeBase.chatHistoryMap : {}) };
  if (safeIncoming.chatHistoryMap && typeof safeIncoming.chatHistoryMap === 'object') {
    Object.entries(safeIncoming.chatHistoryMap).forEach(([room, msgs]) => {
      if (typeof room !== 'string' || !room || room.length > 40 || !Array.isArray(msgs)) return;
      const existing = Array.isArray(chatHistoryMap[room]) ? chatHistoryMap[room] : [];
      const seen = new Set();
      const merged = [];
      [...existing, ...msgs].forEach((m) => {
        if (!m || typeof m !== 'object' || typeof m.text !== 'string') return;
        const text = clampStr(m.text, 400);
        if (!text) return;
        const author = clampStr(m.author || 'Usuário', 80) || 'Usuário';
        const time = Number(m.time) || Date.now();
        const id = clampStr(m.id || `msg_${time}`, 140);
        const avatar = safeHttpUrl(m.avatar, '');
        const key = id || `${author}|${time}|${text}`;
        if (!seen.has(key)) {
          seen.add(key);
          merged.push({ id, author, avatar, text, time });
        }
      });
      merged.sort((a, b) => (a.time || 0) - (b.time || 0));
      chatHistoryMap[room] = merged.slice(-200);
    });
  }

  const srvMap = new Map();
  [
    ...(Array.isArray(safeBase.customServices) ? safeBase.customServices : []),
    ...(Array.isArray(safeIncoming.customServices) ? safeIncoming.customServices : [])
  ].forEach((s) => {
    if (!s || typeof s !== 'object' || typeof s.id !== 'string' || !s.id) return;
    const url = safeHttpUrl(s.url, '');
    if (!url || srvMap.has(s.id)) return;
    srvMap.set(s.id, {
      id: clampStr(s.id, 100),
      name: clampStr(s.name || 'Serviço', 60) || 'Serviço',
      desc: clampStr(s.desc || '', 80),
      category: clampStr(s.category || 'outros', 24) || 'outros',
      url,
      icon: clampStr(s.icon || 'fa-globe', 40) || 'fa-globe',
      color: clampStr(s.color || '#007AFF', 20) || '#007AFF'
    });
  });

  return {
    userPosts: [...postMap.values()].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 300),
    deletedPostIds: [...deletedSet],
    commentsMap,
    customServices: [...srvMap.values()].slice(0, 100),
    likeCountsMap,
    temperatureVotesMap,
    recentVisitors: [...visitorMap.values()]
      .sort((a, b) => (b.lastLogin || 0) - (a.lastLogin || 0))
      .slice(0, 12),
    chatHistoryMap
  };
}

function resolveStaticBlobToken() {
  if (process.env.BLOB_READ_WRITE_TOKEN) return process.env.BLOB_READ_WRITE_TOKEN.trim();
  if (process.env.BLOB_TOKEN) return process.env.BLOB_TOKEN.trim();
  for (const [k, v] of Object.entries(process.env)) {
    if (k.endsWith('_READ_WRITE_TOKEN') && typeof v === 'string' && v.trim()) {
      return v.trim();
    }
  }
  return '';
}

function getBlobAuthContext(req) {
  const staticToken = resolveStaticBlobToken();
  const oidcHeader = String(req?.headers?.['x-vercel-oidc-token'] || '').trim();
  const storeId = String(process.env.BLOB_STORE_ID || '').trim();
  const hasOidc = Boolean(storeId && (process.env.VERCEL_OIDC_TOKEN || oidcHeader || process.env.VERCEL));
  const authOpts = {};
  if (hasOidc) {
    if (!process.env.VERCEL_OIDC_TOKEN && oidcHeader) {
      authOpts.oidcToken = oidcHeader;
      authOpts.storeId = storeId;
    }
  } else if (staticToken) {
    authOpts.token = staticToken;
  }
  return { enabled: hasOidc || Boolean(staticToken), authOpts };
}

// Lê estado diretamente do Vercel Blob via get() (Simple Operation, sem usar list() Advanced Operation)
async function readCloudState(req, { force = false } = {}) {
  const blobCtx = getBlobAuthContext(req);
  if (!blobCtx.enabled) {
    return { data: memoryStore, storage: 'memory' };
  }
  if (!force && lastCloudReadAt > 0 && (Date.now() - lastCloudReadAt) < CLOUD_READ_TTL_MS) {
    return { data: memoryStore, storage: 'vercel-blob' };
  }
  try {
    const primary = preferredBlobAccess;
    const fallback = primary === 'private' ? 'public' : 'private';
    let blobRes = null;
    try {
      blobRes = await get(BLOB_PATH, { ...blobCtx.authOpts, access: primary, useCache: false });
    } catch {
      try {
        blobRes = await get(BLOB_PATH, { ...blobCtx.authOpts, access: fallback, useCache: false });
        preferredBlobAccess = fallback;
      } catch {}
    }

    if (!blobRes || blobRes.statusCode !== 200 || !blobRes.stream) {
      return { data: memoryStore, storage: 'memory' };
    }

    const rawText = await new Response(blobRes.stream).text();
    const data = JSON.parse(rawText);
    memoryStore = mergeStates(memoryStore, data);
    lastCloudReadAt = Date.now();
    return { data: memoryStore, storage: 'vercel-blob' };
  } catch {
    return { data: memoryStore, storage: 'memory' };
  }
}

// Persiste estado no Vercel Blob com cacheControlMaxAge: 0 para leitura imediata por outros usuários
async function writeCloudState(nextState, req) {
  memoryStore = nextState;
  lastCloudReadAt = Date.now();
  const blobCtx = getBlobAuthContext(req);
  if (!blobCtx.enabled) {
    return 'memory';
  }
  const commonOpts = {
    addRandomSuffix: false,
    allowOverwrite: true,
    cacheControlMaxAge: 0,
    contentType: 'application/json',
    ...blobCtx.authOpts
  };
  const primary = preferredBlobAccess;
  const fallback = primary === 'private' ? 'public' : 'private';

  try {
    await put(BLOB_PATH, JSON.stringify(nextState), { ...commonOpts, access: primary });
    return 'vercel-blob';
  } catch {
    try {
      await put(BLOB_PATH, JSON.stringify(nextState), { ...commonOpts, access: fallback });
      preferredBlobAccess = fallback;
      return 'vercel-blob';
    } catch {
      return 'memory';
    }
  }
}

// =====================================================================
// SALAS PRIVADAS E2EE (PC <-> SMARTPHONE EM TEMPO REAL VIA QR CODE)
// =====================================================================
const roomMemoryStore = new Map(); // roomId -> { data, readAt }
const ROOM_TTL_MS = 250;

function sanitizeRoomId(raw) {
  const s = String(raw || '').trim();
  return /^[a-zA-Z0-9_-]{6,40}$/.test(s) ? s : '';
}

function mergeRoomStates(base, incoming, roomId) {
  const safeBase = base && typeof base === 'object' ? base : {};
  const safeIn = incoming && typeof incoming === 'object' ? incoming : {};
  const now = Date.now();

  const devices = {};
  const cutoffDev = now - 15 * 60 * 1000;
  [safeBase.devices, safeIn.devices].forEach((map) => {
    if (!map || typeof map !== 'object') return;
    Object.entries(map).forEach(([id, info]) => {
      const cleanId = clampStr(id, 48);
      if (!cleanId || !info || typeof info !== 'object') return;
      const lastSeen = Number(info.lastSeen) || now;
      if (lastSeen < cutoffDev) return;
      const prev = devices[cleanId];
      if (!prev || lastSeen >= prev.lastSeen) {
        devices[cleanId] = {
          id: cleanId,
          name: clampStr(info.name || 'Dispositivo', 48) || 'Dispositivo',
          lastSeen,
          ...(typeof info.status === 'string' && info.status ? { status: clampStr(info.status, 16) } : (prev?.status ? { status: prev.status } : {})),
          ...(typeof info.subnick === 'string' ? { subnick: clampStr(info.subnick, 80) } : (prev?.subnick ? { subnick: prev.subnick } : {})),
          ...(typeof info.avatar === 'string' && /^https?:\/\//i.test(info.avatar) ? { avatar: clampStr(info.avatar, 260) } : (prev?.avatar ? { avatar: prev.avatar } : {}))
        };
      }
    });
  });

  const folders = { ...(safeBase.folders && typeof safeBase.folders === 'object' ? safeBase.folders : {}) };
  if (safeIn.folders && typeof safeIn.folders === 'object') {
    Object.entries(safeIn.folders).forEach(([fid, fObj]) => {
      const cleanFid = clampStr(fid, 40);
      if (!cleanFid || !fObj || typeof fObj !== 'object' || typeof fObj.cipher !== 'string') return;
      if (fObj.cipher.length > 600000) return;
      const incUpdated = Number(fObj.updatedAt) || now;
      const incRev = Math.max(1, Math.floor(Number(fObj.rev) || 1));
      const incHash = clampStr(fObj.hash || '', 80);
      const cur = folders[cleanFid];
      const curPrev = Array.isArray(cur?.prevHashes) ? cur.prevHashes.map(h => clampStr(h, 80)).filter(Boolean) : [];
      const inPrev = Array.isArray(fObj.prevHashes) ? fObj.prevHashes.map(h => clampStr(h, 80)).filter(Boolean) : [];

      if (cur && incHash && incHash !== cur.hash && curPrev.includes(incHash)) {
        return;
      }

      const shouldReplace = !cur
        || (incHash && incHash !== cur.hash && (incRev > (cur.rev || 0) || (incRev === (cur.rev || 0) && incUpdated > (cur.updatedAt || 0))));
      if (shouldReplace) {
        const mergedPrev = [...curPrev, ...inPrev, ...(cur?.hash ? [cur.hash] : [])]
          .filter((h, idx, arr) => h && h !== incHash && arr.indexOf(h) === idx)
          .slice(-15);
        folders[cleanFid] = {
          rev: incRev,
          hash: incHash,
          prevHashes: mergedPrev,
          updatedAt: Math.max(incUpdated, cur?.updatedAt ? cur.updatedAt + 1 : 0),
          updatedBy: clampStr(fObj.updatedBy || 'Dispositivo', 48) || 'Dispositivo',
          cipher: fObj.cipher
        };
      }
    });
  }

  const sigCutoff = now - 90 * 1000;
  const sigMap = new Map();
  [
    ...(Array.isArray(safeBase.signals) ? safeBase.signals : []),
    ...(Array.isArray(safeIn.signals) ? safeIn.signals : [])
  ].forEach((s) => {
    if (!s || typeof s !== 'object' || typeof s.id !== 'string' || !s.id) return;
    const ts = Number(s.ts) || now;
    if (ts < sigCutoff) return;
    if (typeof s.payload !== 'string' || s.payload.length > 16000) return;
    sigMap.set(clampStr(s.id, 64), {
      id: clampStr(s.id, 64),
      from: clampStr(s.from || '', 80),
      to: clampStr(s.to || 'all', 80) || 'all',
      type: clampStr(s.type || 'offer', 20),
      payload: s.payload,
      ts
    });
  });

  let maxFolderAt = 0;
  Object.values(folders).forEach((f) => {
    if ((f.updatedAt || 0) > maxFolderAt) maxFolderAt = f.updatedAt || 0;
  });

  return {
    roomId,
    updatedAt: Math.max(Number(safeBase.updatedAt) || 0, Number(safeIn.updatedAt) || 0, maxFolderAt, now),
    devices,
    folders,
    signals: [...sigMap.values()].slice(-64)
  };
}

async function readRoomState(roomId, req, { force = false } = {}) {
  const cached = roomMemoryStore.get(roomId);
  const blobCtx = getBlobAuthContext(req);
  if (!blobCtx.enabled) {
    return { data: cached?.data || mergeRoomStates(null, null, roomId), storage: 'memory' };
  }
  if (!force && cached && (Date.now() - cached.readAt) < ROOM_TTL_MS) {
    return { data: cached.data, storage: 'vercel-blob' };
  }
  const path = `societe/sync-rooms/${roomId}.json`;
  try {
    const primary = preferredBlobAccess;
    const fallback = primary === 'private' ? 'public' : 'private';
    let blobRes = null;
    try {
      blobRes = await get(path, { ...blobCtx.authOpts, access: primary, useCache: false });
    } catch {
      try {
        blobRes = await get(path, { ...blobCtx.authOpts, access: fallback, useCache: false });
        preferredBlobAccess = fallback;
      } catch {}
    }
    if (!blobRes || blobRes.statusCode !== 200 || !blobRes.stream) {
      const empty = cached?.data || mergeRoomStates(null, null, roomId);
      return { data: empty, storage: 'memory' };
    }
    const rawText = await new Response(blobRes.stream).text();
    const parsed = mergeRoomStates(cached?.data, JSON.parse(rawText), roomId);
    if (roomMemoryStore.size > 60) {
      const firstKey = roomMemoryStore.keys().next().value;
      roomMemoryStore.delete(firstKey);
    }
    roomMemoryStore.set(roomId, { data: parsed, readAt: Date.now() });
    return { data: parsed, storage: 'vercel-blob' };
  } catch {
    return { data: cached?.data || mergeRoomStates(null, null, roomId), storage: 'memory' };
  }
}

async function writeRoomState(roomId, nextState, req) {
  if (roomMemoryStore.size > 60) {
    const firstKey = roomMemoryStore.keys().next().value;
    roomMemoryStore.delete(firstKey);
  }
  roomMemoryStore.set(roomId, { data: nextState, readAt: Date.now() });
  const blobCtx = getBlobAuthContext(req);
  if (!blobCtx.enabled) return 'memory';

  const path = `societe/sync-rooms/${roomId}.json`;
  const commonOpts = {
    addRandomSuffix: false,
    allowOverwrite: true,
    cacheControlMaxAge: 0,
    contentType: 'application/json',
    ...blobCtx.authOpts
  };
  const primary = preferredBlobAccess;
  const fallback = primary === 'private' ? 'public' : 'private';
  try {
    await put(path, JSON.stringify(nextState), { ...commonOpts, access: primary });
    return 'vercel-blob';
  } catch {
    try {
      await put(path, JSON.stringify(nextState), { ...commonOpts, access: fallback });
      preferredBlobAccess = fallback;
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

  const roomId = sanitizeRoomId(req.query?.room);
  if (roomId) {
    if (req.method === 'GET') {
      const { data, storage } = await readRoomState(roomId, req, { force: req.query?.force === '1' });
      return res.status(200).json({ ok: true, storage, room: data });
    }
    if (req.method === 'POST') {
      let incoming;
      try {
        incoming = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
        if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
          return res.status(400).json({ ok: false, error: 'Payload inválido' });
        }
      } catch {
        return res.status(400).json({ ok: false, error: 'JSON inválido' });
      }
      try {
        const { data: current } = await readRoomState(roomId, req, { force: true });
        const merged = mergeRoomStates(current, incoming, roomId);
        const storage = await writeRoomState(roomId, merged, req);
        return res.status(200).json({ ok: true, storage, room: merged });
      } catch (err) {
        return res.status(500).json({ ok: false, error: err.message || 'Erro ao sincronizar sala' });
      }
    }
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  if (req.method === 'GET') {
    const { data, storage } = await readCloudState(req);
    return res.status(200).json({ ok: true, storage, data });
  }

  if (req.method === 'POST') {
    let incoming;
    try {
      incoming = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
      if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
        return res.status(400).json({ ok: false, error: 'Payload inválido' });
      }
    } catch {
      return res.status(400).json({ ok: false, error: 'JSON inválido' });
    }

    try {
      const { data: current } = await readCloudState(req, { force: true });
      const merged = mergeStates(current, incoming);
      const storage = await writeCloudState(merged, req);
      return res.status(200).json({ ok: true, storage, data: merged });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err.message || 'Erro ao sincronizar' });
    }
  }

  return res.status(405).json({ ok: false, error: 'Method not allowed' });
}
