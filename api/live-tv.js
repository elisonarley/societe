// Serverless proxy & validador de canais de TV ao vivo (HLS + YouTube Live resolver + IPTV-org curado)
import net from 'node:net';
import dns from 'node:dns/promises';

const CACHE_TTL_YT_MS = 3 * 60 * 1000;      // 3 min para YouTube Live videoId ativo
const CACHE_TTL_PLAYLIST_MS = 10 * 60 * 1000; // 10 min para playlists IPTV validadas
const CACHE_TTL_CHECK_MS = 5 * 60 * 1000;    // 5 min para status individual de streams

const ytCache = new Map();
const playlistCache = new Map();
const streamStatusCache = new Map();

const PLAYLIST_SOURCES = {
  br: [
    'https://iptv-org.github.io/iptv/countries/br.m3u'
  ],
  news: [
    'https://iptv-org.github.io/iptv/categories/news.m3u'
  ],
  sports: [
    'https://iptv-org.github.io/iptv/categories/sports.m3u'
  ],
  science: [
    'https://iptv-org.github.io/iptv/categories/science.m3u',
    'https://iptv-org.github.io/iptv/categories/documentary.m3u'
  ],
  music: [
    'https://iptv-org.github.io/iptv/categories/music.m3u'
  ]
};

// Sinais prioritários (curados) exibidos primeiro ao carregar listas temáticas
const PRIORITY_KEYWORDS = [
  'cnn brasil', 'cnn international', 'sbt news', 'sbt nacional', 'cultura', 'record news',
  'times brasil', 'tv camara', 'tv senado', 'canal gov', 'jovem pan', 'red bull', 'fifa+',
  'trace brazuca', 'al jazeera', 'france 24', 'dw ', 'euronews', 'bloomberg', 'reuters',
  'abc news', 'nbc news', 'cbs news', 'sky news', 'cnbc', 'nhk world', 'vevo', 'nasa'
];

function isBlockedIp(ip) {
  let clean = (ip || '').toLowerCase().trim();
  if (!clean) return true;
  if (clean.startsWith('::ffff:')) clean = clean.slice(7);
  const ipType = net.isIP(clean);
  if (!ipType) return true;
  if (ipType === 4) {
    const parts = clean.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (clean === '::' || clean === '::1') return true;
  if (clean.startsWith('fc') || clean.startsWith('fd') || clean.startsWith('fe80:') || clean.startsWith('ff')) return true;
  return false;
}

async function isSafePublicUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
  const host = (parsed.hostname || '').toLowerCase().trim().replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return false;
  if (net.isIP(host)) return !isBlockedIp(host);
  try {
    const records = await dns.lookup(host, { all: true });
    if (!records || !records.length) return false;
    return !records.some((r) => isBlockedIp(r.address));
  } catch {
    return false;
  }
}

async function checkHlsStream(url, origin = 'https://societe.vercel.app') {
  const cached = streamStatusCache.get(url);
  if (cached && Date.now() - cached.ts < CACHE_TTL_CHECK_MS) {
    return cached.result;
  }

  let result = { url, ok: false, corsOk: false, status: 0, reason: 'offline' };
  try {
    if (!(await isSafePublicUrl(url))) {
      result.reason = 'blocked_host';
      streamStatusCache.set(url, { ts: Date.now(), result });
      return result;
    }

    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Origin: origin,
        'User-Agent': 'Mozilla/5.0 (compatible; SocieteTVValidator/1.0)'
      },
      signal: AbortSignal.timeout(4800)
    });

    const acao = res.headers.get('access-control-allow-origin') || '';
    const corsOk = acao === '*' || acao.startsWith('http');
    const body = res.ok ? await res.text() : '';
    const isPlaylist = res.ok && body.includes('#EXTM3U');

    if (isPlaylist && corsOk) {
      result = { url, ok: true, corsOk: true, status: res.status, reason: 'online' };
    } else if (isPlaylist && !corsOk) {
      result = { url, ok: false, corsOk: false, status: res.status, reason: 'cors_blocked' };
    } else {
      result = { url, ok: false, corsOk, status: res.status, reason: `http_${res.status || 'err'}` };
    }
  } catch (err) {
    result = { url, ok: false, corsOk: false, status: 0, reason: err?.name === 'TimeoutError' ? 'timeout' : 'network_error' };
  }

  streamStatusCache.set(url, { ts: Date.now(), result });
  return result;
}

async function resolveYoutubeLive({ handle = '', channelId = '' }) {
  const cleanHandle = String(handle || '').trim().replace(/^@/, '');
  const cleanChannelId = String(channelId || '').trim();
  const cacheKey = cleanChannelId || `@${cleanHandle}`;
  if (!cacheKey || cacheKey === '@') {
    throw new Error('Identificador de canal ausente');
  }

  const cached = ytCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_YT_MS) {
    return { ...cached.payload, cached: true };
  }

  const targetUrl = cleanHandle
    ? `https://www.youtube.com/@${encodeURIComponent(cleanHandle)}/live`
    : `https://www.youtube.com/channel/${encodeURIComponent(cleanChannelId)}/live`;

  const res = await fetch(targetUrl, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8'
    },
    signal: AbortSignal.timeout(6000)
  });

  if (!res.ok) throw new Error(`YouTube HTTP ${res.status}`);
  const html = await res.text();
  const videoIdMatch = html.match(/"videoId":"([a-zA-Z0-9_-]{11})"/);
  const videoId = videoIdMatch ? videoIdMatch[1] : '';
  const isLive = html.includes('"isLive":true') || html.includes('"isLiveContent":true');
  const playableInEmbed = !html.includes('"playableInEmbed":false');

  const embedUrl = videoId && playableInEmbed
    ? `https://www.youtube.com/embed/${videoId}?autoplay=1&mute=1&rel=0&playsinline=1&enablejsapi=1`
    : cleanChannelId
      ? `https://www.youtube.com/embed/live_stream?channel=${encodeURIComponent(cleanChannelId)}&autoplay=1&mute=1&rel=0&playsinline=1`
      : '';

  const payload = {
    channelId: cleanChannelId,
    handle: cleanHandle ? `@${cleanHandle}` : '',
    videoId,
    isLive,
    playableInEmbed,
    embedUrl
  };

  ytCache.set(cacheKey, { ts: Date.now(), payload });
  return { ...payload, cached: false };
}

function parseM3uEntries(rawText, categoryLabel) {
  const lines = String(rawText || '').split('\n');
  const entries = [];
  const seenUrls = new Set();

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line.startsWith('#EXTINF')) continue;
    const rawName = (line.split(',').pop() || 'Canal').trim();
    const cleanName = rawName.replace(/\s*\[Not 24\/7\]/i, '').replace(/\s*\[Geo-blocked\]/i, '').trim();
    const isGeoBlocked = /\[Geo-blocked\]/i.test(rawName);
    const url = (lines[i + 1] || '').trim();

    if (!url.startsWith('https://') || !url.includes('.m3u8') || seenUrls.has(url) || isGeoBlocked) {
      continue;
    }
    seenUrls.add(url);

    const lower = cleanName.toLowerCase();
    const priorityScore = PRIORITY_KEYWORDS.findIndex((kw) => lower.includes(kw));
    entries.push({
      name: cleanName,
      category: `${categoryLabel} · HLS Verificado`,
      type: 'hls',
      url,
      priority: priorityScore === -1 ? 999 : priorityScore
    });
  }

  entries.sort((a, b) => (a.priority - b.priority) || a.name.localeCompare(b.name));
  return entries;
}

async function getValidatedPlaylist(listKey, origin) {
  const cached = playlistCache.get(listKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_PLAYLIST_MS) {
    return { channels: cached.channels, cached: true };
  }

  const urls = PLAYLIST_SOURCES[listKey];
  if (!urls) throw new Error('Categoria de lista inválida');

  const labelMap = {
    br: 'BRASIL',
    news: 'NOTÍCIAS',
    sports: 'ESPORTES',
    science: 'CIÊNCIA & DOCS',
    music: 'MÚSICA'
  };

  const rawLists = await Promise.allSettled(
    urls.map(async (u) => {
      const r = await fetch(u, { signal: AbortSignal.timeout(7000) });
      if (!r.ok) return '';
      return await r.text();
    })
  );

  const combined = [];
  const seen = new Set();
  for (const res of rawLists) {
    if (res.status !== 'fulfilled' || !res.value) continue;
    const parsed = parseM3uEntries(res.value, labelMap[listKey] || listKey.toUpperCase());
    for (const item of parsed) {
      if (!seen.has(item.url)) {
        seen.add(item.url);
        combined.push(item);
      }
    }
  }

  combined.sort((a, b) => (a.priority - b.priority) || a.name.localeCompare(b.name));

  // Seleciona até 65 candidatos priorizados + diversidade alfabética e valida até obter 32 canais vivos com CORS ok
  const prioritized = combined.filter((c) => c.priority < 999);
  const rest = combined.filter((c) => c.priority >= 999);
  const sampledRest = [];
  const step = Math.max(1, Math.floor(rest.length / 40));
  for (let i = 0; i < rest.length && sampledRest.length < 40; i += step) {
    sampledRest.push(rest[i]);
  }
  const candidates = [...prioritized, ...sampledRest].slice(0, 68);

  const verified = [];
  const chunkSize = 18;
  for (let i = 0; i < candidates.length && verified.length < 36; i += chunkSize) {
    const chunk = candidates.slice(i, i + chunkSize);
    const checks = await Promise.all(chunk.map((ch) => checkHlsStream(ch.url, origin)));
    checks.forEach((chk, idx) => {
      if (chk.ok) {
        const ch = chunk[idx];
        verified.push({
          name: ch.name,
          category: ch.category,
          type: 'hls',
          url: ch.url,
          status: 'online'
        });
      }
    });
  }

  playlistCache.set(listKey, { ts: Date.now(), channels: verified });
  return { channels: verified, cached: false };
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  const origin = req.headers.origin || 'https://societe.vercel.app';
  const action = String(req.query?.action || (req.method === 'POST' ? 'check' : 'playlist')).toLowerCase().trim();

  try {
    if (action === 'resolve-yt') {
      res.setHeader('Cache-Control', 'public, s-maxage=180, stale-while-revalidate=600');
      const handle = String(req.query?.handle || '').trim();
      const channelId = String(req.query?.channelId || '').trim();
      const resolved = await resolveYoutubeLive({ handle, channelId });
      return res.status(200).json({ ok: true, ...resolved });
    }

    if (action === 'playlist') {
      res.setHeader('Cache-Control', 'public, s-maxage=600, stale-while-revalidate=1800');
      const listKey = String(req.query?.list || 'br').toLowerCase().trim();
      if (!PLAYLIST_SOURCES[listKey]) {
        return res.status(400).json({ ok: false, error: 'Lista inválida' });
      }
      const data = await getValidatedPlaylist(listKey, origin);
      return res.status(200).json({ ok: true, list: listKey, ...data });
    }

    if (action === 'check') {
      res.setHeader('Cache-Control', 'no-store');
      let urls = [];
      if (req.method === 'POST') {
        const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
        if (Array.isArray(body.urls)) urls = body.urls;
      } else if (req.query?.url) {
        urls = [String(req.query.url)];
      }
      const cleanUrls = urls
        .filter((u) => typeof u === 'string' && u.startsWith('http'))
        .slice(0, 40);

      const results = await Promise.all(cleanUrls.map((u) => checkHlsStream(u, origin)));
      return res.status(200).json({ ok: true, results });
    }

    return res.status(400).json({ ok: false, error: 'Ação inválida' });
  } catch (err) {
    return res.status(502).json({ ok: false, error: err?.message || 'Erro no serviço de TV ao vivo' });
  }
}
