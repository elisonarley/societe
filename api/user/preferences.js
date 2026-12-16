import { put, get } from '@vercel/blob';

const PROFILE_PREFIX = 'societe/user-profiles/';
const PROFILE_READ_TTL_MS = 20000;
const memoryProfiles = new Map();
const memoryProfileFetchedAt = new Map();
let preferredBlobAccess = 'private';

const DEFAULT_FEED_CATEGORIES = [
  { key: 'news', enabled: true },
  { key: 'security', enabled: true },
  { key: 'tech', enabled: true },
  { key: 'entertainment', enabled: true },
  { key: 'football', enabled: true },
  { key: 'fashion', enabled: true },
  { key: 'finance', enabled: true },
  { key: 'videos', enabled: true },
  { key: 'community', enabled: true }
];

const VALID_THEMES = new Set([
  'light', 'dark', 'auto', 'ubuntu', 'nord', 'dracula', 'amoled', 'sepia',
  'material-light', 'material-dark', 'adwaita-dark', 'tokyo-night',
  'catppuccin', 'gruvbox', 'everforest', 'solarized-light'
]);
const VALID_WALLPAPERS = new Set(['none', 'bing', 'nasa', 'art', 'custom']);
const VALID_CATEGORY_KEYS = new Set(DEFAULT_FEED_CATEGORIES.map((c) => c.key));

export const DEFAULT_PREFERENCES = {
  theme: 'light',
  accentColor: '#00A86B',
  wallpaperSource: 'none',
  wallpaperCustomUrl: '',
  wallpaperOpacity: 0.45,
  overlayOpacity: 0.45,
  wallpaperBlur: 14,
  glassBlur: 14,
  translucentHeader: true,
  headerOpacity: 0.68,
  feedCategories: DEFAULT_FEED_CATEGORIES,
  enabledFeedCategories: DEFAULT_FEED_CATEGORIES.map((c) => c.key),
  feedCategoryOrder: DEFAULT_FEED_CATEGORIES.map((c) => c.key),
  defaultFeedCategory: 'all',
  preferredLanguage: 'pt-BR',
  language: 'pt-BR',
  autoTranslate: true,
  autoRefreshFeed: true,
  autoRefreshInterval: 10,
  notifyInteractions: true,
  customMarketAssets: [],
  updatedAt: 0
};

function clampStr(val, max = 300) {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, max);
}

function safeSubKey(sub) {
  return String(sub || '')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 100);
}

function safeHttpUrl(val, fallback = '') {
  const s = clampStr(val, 1000);
  if (!s) return fallback;
  try {
    const parsed = new URL(s);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {}
  return fallback;
}

function sanitizeHexColor(hex, fallback = '#00A86B') {
  if (typeof hex !== 'string') return fallback;
  const clean = hex.trim();
  return /^#[0-9a-fA-F]{6}$/.test(clean) ? clean.toUpperCase() : fallback;
}

function sanitizeFeedCategories(src) {
  const seen = new Set();
  const out = [];
  const hasEnabledList = Array.isArray(src.enabledFeedCategories);
  const enabledSet = hasEnabledList
    ? new Set(src.enabledFeedCategories.filter((k) => VALID_CATEGORY_KEYS.has(k)))
    : null;

  if (Array.isArray(src.feedCategoryOrder) && src.feedCategoryOrder.length) {
    src.feedCategoryOrder.forEach((key) => {
      if (typeof key !== 'string' || !VALID_CATEGORY_KEYS.has(key) || seen.has(key)) return;
      seen.add(key);
      out.push({ key, enabled: enabledSet ? enabledSet.has(key) : true });
    });
  } else if (Array.isArray(src.feedCategories)) {
    src.feedCategories.forEach((item) => {
      const key = typeof item === 'string' ? item : item?.key;
      if (typeof key !== 'string' || !VALID_CATEGORY_KEYS.has(key) || seen.has(key)) return;
      seen.add(key);
      out.push({
        key,
        enabled: typeof item === 'object' ? item.enabled !== false : true
      });
    });
  } else if (enabledSet) {
    DEFAULT_FEED_CATEGORIES.forEach((def) => {
      seen.add(def.key);
      out.push({ key: def.key, enabled: enabledSet.has(def.key) });
    });
  }

  DEFAULT_FEED_CATEGORIES.forEach((def) => {
    if (!seen.has(def.key)) {
      out.push({ key: def.key, enabled: enabledSet ? enabledSet.has(def.key) : def.enabled });
    }
  });

  if (!out.some((c) => c.enabled)) {
    out[0].enabled = true;
  }
  return out;
}

function sanitizeCustomMarketAssets(rawList) {
  if (!Array.isArray(rawList)) return [];
  const validKinds = new Set(['stock', 'fii', 'fund', 'etf', 'crypto', 'other']);
  return rawList
    .filter((item) => item && typeof item === 'object')
    .slice(0, 30)
    .map((item) => {
      const symbol = clampStr(item.symbol || item.name || '', 32).toUpperCase();
      const label = clampStr(item.label || item.name || symbol, 48) || symbol;
      const kind = validKinds.has(item.kind) ? item.kind : 'other';
      const mode = item.mode === 'manual' ? 'manual' : 'auto';
      const manualPrice = clampStr(item.manualPrice || '', 28);
      const changeNum = Number(item.manualChangePct);
      const manualChangePct = Number.isFinite(changeNum) ? Math.max(-1000, Math.min(10000, changeNum)) : null;
      return {
        id: clampStr(item.id || `${kind}_${symbol}`, 64),
        symbol,
        label,
        kind,
        mode,
        manualPrice,
        manualChangePct
      };
    })
    .filter((a) => a.label);
}

function sanitizeFavorites(raw) {
  const out = { people: {}, posts: {}, tracks: {}, radios: {} };
  const caps = { people: 300, posts: 200, tracks: 300, radios: 200 };
  const src = raw && typeof raw === 'object' ? raw : {};
  Object.keys(out).forEach((kind) => {
    const bucket = src[kind] && typeof src[kind] === 'object' ? src[kind] : {};
    const entries = Object.entries(bucket)
      .filter(([k, v]) => typeof k === 'string' && k && k.length <= 300 && v && typeof v === 'object')
      .map(([k, v]) => {
        const item = {
          id: clampStr(v.id || k, 300),
          t: Math.max(0, Math.floor(Number(v.t) || 0))
        };
        if (v.del) item.del = true;
        if (!item.del) {
          ['title', 'name', 'artist', 'album', 'source', 'sourceLabel', 'author', 'category', 'tags', 'codec'].forEach((f) => {
            if (v[f] != null) item[f] = clampStr(String(v[f]), 200);
          });
          ['url', 'cover', 'picture', 'link'].forEach((f) => {
            const u = safeHttpUrl(v[f], '');
            if (u) item[f] = u;
          });
          if (v.sub) item.sub = clampStr(v.sub, 80);
          if (v.body) item.body = clampStr(String(v.body), 600);
          if (v.isLive != null) item.isLive = !!v.isLive;
          if (Number(v.bitrate)) item.bitrate = Math.min(2000, Math.floor(Number(v.bitrate)));
          if (Number(v.durationSec)) item.durationSec = Math.min(86400, Math.floor(Number(v.durationSec)));
        }
        return [k, item];
      })
      .sort((a, b) => b[1].t - a[1].t)
      .slice(0, caps[kind]);
    entries.forEach(([k, item]) => { out[kind][k] = item; });
  });
  return out;
}

function sanitizePreferences(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const feedCategories = sanitizeFeedCategories(src);
  const feedCategoryOrder = feedCategories.map((c) => c.key);
  const enabledFeedCategories = feedCategories.filter((c) => c.enabled).map((c) => c.key);
  const enabledKeys = new Set(enabledFeedCategories);
  const rawDefaultCat = clampStr(src.defaultFeedCategory || 'all', 30);
  const defaultFeedCategory = rawDefaultCat === 'all' || enabledKeys.has(rawDefaultCat) ? rawDefaultCat : 'all';

  const opacityNum = Number(src.wallpaperOpacity ?? src.overlayOpacity);
  const blurNum = Number(src.wallpaperBlur ?? src.glassBlur);
  const headerOpacityNum = Number(src.headerOpacity);
  const intervalNum = Number(src.autoRefreshInterval);
  const wallpaperOpacity = Number.isFinite(opacityNum)
    ? Math.min(0.95, Math.max(0, opacityNum))
    : DEFAULT_PREFERENCES.wallpaperOpacity;
  const wallpaperBlur = Number.isFinite(blurNum)
    ? Math.min(32, Math.max(0, Math.round(blurNum)))
    : DEFAULT_PREFERENCES.wallpaperBlur;
  const headerOpacity = Number.isFinite(headerOpacityNum)
    ? Math.min(0.98, Math.max(0.2, headerOpacityNum))
    : DEFAULT_PREFERENCES.headerOpacity;
  const preferredLanguage = clampStr(src.preferredLanguage || src.language || DEFAULT_PREFERENCES.preferredLanguage, 16) || DEFAULT_PREFERENCES.preferredLanguage;

  return {
    theme: VALID_THEMES.has(src.theme) ? src.theme : DEFAULT_PREFERENCES.theme,
    accentColor: sanitizeHexColor(src.accentColor, DEFAULT_PREFERENCES.accentColor),
    wallpaperSource: VALID_WALLPAPERS.has(src.wallpaperSource) ? src.wallpaperSource : 'none',
    wallpaperCustomUrl: safeHttpUrl(src.wallpaperCustomUrl, ''),
    wallpaperOpacity,
    overlayOpacity: wallpaperOpacity,
    wallpaperBlur,
    glassBlur: wallpaperBlur,
    translucentHeader: src.translucentHeader !== false,
    headerOpacity,
    feedCategories,
    enabledFeedCategories,
    feedCategoryOrder,
    defaultFeedCategory,
    preferredLanguage,
    language: preferredLanguage,
    autoTranslate: src.autoTranslate !== false,
    autoRefreshFeed: src.autoRefreshFeed !== false,
    autoRefreshInterval: [10, 30].includes(intervalNum) ? intervalNum : 10,
    notifyInteractions: src.notifyInteractions !== false,
    customMarketAssets: sanitizeCustomMarketAssets(src.customMarketAssets),
    favorites: sanitizeFavorites(src.favorites),
    updatedAt: Math.max(0, Math.floor(Number(src.updatedAt) || 0))
  };
}

function decodeJwtPayloadUnsafe(token) {
  try {
    const parts = String(token || '').split('.');
    if (parts.length !== 3) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = Buffer.from(base64, 'base64').toString('utf8');
    return JSON.parse(json);
  } catch {
    return null;
  }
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

async function readUserRecord(subKey, req, { force = false } = {}) {
  const cached = memoryProfiles.get(subKey);
  const blobCtx = getBlobAuthContext(req);
  if (!blobCtx.enabled) {
    return { record: cached || null, storage: 'memory' };
  }

  const lastFetched = memoryProfileFetchedAt.get(subKey) || 0;
  if (!force && cached && (Date.now() - lastFetched) < PROFILE_READ_TTL_MS) {
    return { record: cached, storage: 'vercel-blob' };
  }

  const blobPath = `${PROFILE_PREFIX}${subKey}.json`;
  try {
    const primary = preferredBlobAccess;
    const fallback = primary === 'private' ? 'public' : 'private';
    let blobRes = null;
    try {
      blobRes = await get(blobPath, { ...blobCtx.authOpts, access: primary, useCache: false });
    } catch {
      try {
        blobRes = await get(blobPath, { ...blobCtx.authOpts, access: fallback, useCache: false });
        preferredBlobAccess = fallback;
      } catch {}
    }

    if (!blobRes || blobRes.statusCode !== 200 || !blobRes.stream) {
      return { record: cached || null, storage: 'memory' };
    }

    const rawText = await new Response(blobRes.stream).text();
    const data = JSON.parse(rawText);
    if (data && typeof data === 'object') {
      memoryProfiles.set(subKey, data);
      memoryProfileFetchedAt.set(subKey, Date.now());
      return { record: data, storage: 'vercel-blob' };
    }
    return { record: cached || null, storage: 'vercel-blob' };
  } catch {
    return { record: cached || null, storage: 'memory' };
  }
}

async function writeUserRecord(subKey, record, req) {
  memoryProfiles.set(subKey, record);
  memoryProfileFetchedAt.set(subKey, Date.now());
  const blobCtx = getBlobAuthContext(req);
  if (!blobCtx.enabled) return 'memory';

  const blobPath = `${PROFILE_PREFIX}${subKey}.json`;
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
    await put(blobPath, JSON.stringify(record), { ...commonOpts, access: primary });
    return 'vercel-blob';
  } catch {
    try {
      await put(blobPath, JSON.stringify(record), { ...commonOpts, access: fallback });
      preferredBlobAccess = fallback;
      return 'vercel-blob';
    } catch {
      return 'memory';
    }
  }
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  const authHeader = req.headers?.authorization || '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const tokenPayload = bearerToken ? decodeJwtPayloadUnsafe(bearerToken) : null;

  if (req.method === 'GET') {
    const rawSub = typeof req.query?.sub === 'string' ? req.query.sub : tokenPayload?.sub || '';
    const subKey = safeSubKey(rawSub);
    if (!subKey) {
      return res.status(400).json({ ok: false, error: 'Identificador de usuário (sub) ausente' });
    }

    const { record, storage } = await readUserRecord(subKey, req);
    if (!record) {
      return res.status(200).json({
        ok: true,
        hasRecord: false,
        storage,
        profile: {
          sub: subKey,
          name: '',
          picture: '',
          bio: '',
          joinedAt: null,
          verified: false,
          updatedAt: null
        },
        preferences: null
      });
    }

    const isOwner = Boolean(tokenPayload?.sub && safeSubKey(tokenPayload.sub) === subKey);
    const sanitizedPrefs = sanitizePreferences(record.preferences);
    if (record.updatedAt && !sanitizedPrefs.updatedAt) {
      sanitizedPrefs.updatedAt = Number(record.updatedAt) || 0;
    }
    return res.status(200).json({
      ok: true,
      hasRecord: true,
      storage,
      profile: {
        sub: record.sub,
        name: record.name || '',
        picture: record.picture || '',
        bio: record.bio || '',
        joinedAt: record.joinedAt || null,
        verified: Boolean(record.verified),
        updatedAt: record.updatedAt || null
      },
      preferences: isOwner || !bearerToken ? sanitizedPrefs : undefined
    });
  }

  if (req.method === 'POST') {
    let body;
    try {
      body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return res.status(400).json({ ok: false, error: 'Payload inválido' });
      }
    } catch {
      return res.status(400).json({ ok: false, error: 'JSON inválido' });
    }

    const bodySub = safeSubKey(body.sub || body.profile?.sub || '');
    const tokenSub = tokenPayload?.sub ? safeSubKey(tokenPayload.sub) : '';
    if (tokenSub && bodySub && tokenSub !== bodySub) {
      return res.status(403).json({ ok: false, error: 'Token não corresponde ao usuário informado' });
    }
    const subKey = tokenSub || bodySub;
    if (!subKey) {
      return res.status(401).json({ ok: false, error: 'Autenticação Google necessária para salvar preferências' });
    }

    const { record: existing } = await readUserRecord(subKey, req, { force: true });
    const now = Date.now();
    const incomingProfile = body.profile && typeof body.profile === 'object' ? body.profile : {};
    const nextPrefs = body.preferences
      ? sanitizePreferences({ ...(existing?.preferences || DEFAULT_PREFERENCES), ...body.preferences, updatedAt: now })
      : sanitizePreferences({ ...(existing?.preferences || DEFAULT_PREFERENCES), updatedAt: now });

    const nextRecord = {
      sub: subKey,
      name: clampStr(incomingProfile.name || tokenPayload?.name || existing?.name || 'Usuário Google', 80),
      email: clampStr(incomingProfile.email || tokenPayload?.email || existing?.email || '', 160),
      picture: safeHttpUrl(incomingProfile.picture || tokenPayload?.picture || existing?.picture || '', ''),
      bio: typeof incomingProfile.bio === 'string'
        ? clampStr(incomingProfile.bio, 220)
        : (existing?.bio || ''),
      joinedAt: Number(existing?.joinedAt) || Number(incomingProfile.joinedAt) || now,
      verified: Boolean(tokenPayload?.email_verified ?? existing?.verified ?? true),
      updatedAt: now,
      preferences: nextPrefs
    };

    const storage = await writeUserRecord(subKey, nextRecord, req);
    return res.status(200).json({
      ok: true,
      hasRecord: true,
      storage,
      profile: {
        sub: nextRecord.sub,
        name: nextRecord.name,
        picture: nextRecord.picture,
        bio: nextRecord.bio,
        joinedAt: nextRecord.joinedAt,
        verified: nextRecord.verified,
        updatedAt: nextRecord.updatedAt
      },
      preferences: nextRecord.preferences
    });
  }

  return res.status(405).json({ ok: false, error: 'Method not allowed' });
}
