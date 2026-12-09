// Serverless proxy & fallback catalog (Radio Browser DNS SRV + AlonDrilich/radio-playlists M3U via CDN)
import dns from 'node:dns/promises';
import radioRdsHandler from '../lib/handlers/radio-rds.js';

const CACHE_TTL_MS = 5 * 60 * 1000;
const responseCache = new Map();

const STATIC_MIRRORS = [
  'de1.api.radio-browser.info',
  'de2.api.radio-browser.info',
  'all.api.radio-browser.info',
  'fi1.api.radio-browser.info'
];

const GENRE_M3U_MAP = {
  lofi: 'genres/chill.m3u',
  'lo-fi': 'genres/chillout.m3u',
  chill: 'genres/chill.m3u',
  chillout: 'genres/chillout.m3u',
  gospel: 'genres/gospel.m3u',
  christian: 'genres/christian.m3u',
  mpb: 'countries/br.m3u',
  rock: 'genres/rock.m3u',
  jazz: 'genres/jazz.m3u',
  news: 'genres/news.m3u',
  electronic: 'genres/electronic.m3u'
};

async function discoverMirrors() {
  const hosts = new Set(STATIC_MIRRORS);
  try {
    const srv = await dns.resolveSrv('_api._tcp.radio-browser.info');
    for (const rec of srv || []) {
      if (rec?.name) hosts.add(rec.name.replace(/\.$/, ''));
    }
  } catch {}
  return [...hosts].slice(0, 6);
}

function parseM3uToStations(m3uText, fallbackTag = '') {
  const lines = String(m3uText || '').split(/\r?\n/);
  const out = [];
  let pending = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('#EXTINF:')) {
      const commaIdx = line.lastIndexOf(',');
      const title = commaIdx !== -1 ? line.slice(commaIdx + 1).trim() : 'Rádio';
      const logoMatch = line.match(/tvg-logo="([^"]*)"/i);
      const groupMatch = line.match(/group-title="([^"]*)"/i);
      pending = {
        name: title || 'Rádio ao Vivo',
        favicon: logoMatch ? logoMatch[1] : '',
        country: groupMatch ? groupMatch[1] : 'Global',
        countrycode: groupMatch && groupMatch[1].toLowerCase() === 'brazil' ? 'BR' : '',
        state: '',
        tags: fallbackTag,
        bitrate: 128,
        codec: 'MP3',
        lastcheckok: 1
      };
    } else if (!line.startsWith('#') && /^https?:\/\//i.test(line)) {
      if (line.startsWith('https://') && !/\.(pls|m3u)(\?|$)/i.test(line)) {
        out.push({
          ...(pending || { name: 'Rádio ao Vivo', favicon: '', country: 'Global', countrycode: '', state: '', tags: fallbackTag, bitrate: 128, codec: 'MP3', lastcheckok: 1 }),
          stationuuid: `m3u_${out.length}`,
          url_resolved: line,
          hls: /\.m3u8(\?|$)/i.test(line) ? 1 : 0
        });
      }
      pending = null;
    }
  }
  return out;
}

async function fetchJsonMirror(host, endpoint) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5000);
  try {
    const res = await fetch(`https://${host}${endpoint}`, {
      headers: {
        'User-Agent': 'SocieteWeb/1.0 (https://github.com/elisonarley/societe)',
        Accept: 'application/json'
      },
      signal: ctrl.signal
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!Array.isArray(data)) throw new Error('Invalid JSON array');
    return data;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchGithubPlaylistFallback(endpoint) {
  const qIndex = endpoint.indexOf('?');
  const pathPart = qIndex === -1 ? endpoint : endpoint.slice(0, qIndex);
  const params = new URLSearchParams(qIndex === -1 ? '' : endpoint.slice(qIndex + 1));

  let cc = (params.get('countrycode') || '').toLowerCase();
  if (!cc && pathPart.includes('/bycountrycodeexact/')) {
    cc = pathPart.split('/bycountrycodeexact/')[1].split('/')[0].toLowerCase();
  }
  const tag = (params.get('tag') || '').toLowerCase();
  const nameQ = (params.get('name') || '').toLowerCase();
  const stateQ = (params.get('state') || '').toLowerCase();

  let relPath = 'top/top-500.m3u';
  if (tag && GENRE_M3U_MAP[tag]) {
    relPath = GENRE_M3U_MAP[tag];
  } else if (cc && cc !== 'world') {
    relPath = `countries/${cc}.m3u`;
  }

  const cdnUrl = `https://cdn.jsdelivr.net/gh/AlonDrilich/radio-playlists@main/${relPath}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6000);
  try {
    const res = await fetch(cdnUrl, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`CDN HTTP ${res.status}`);
    const text = await res.text();
    let stations = parseM3uToStations(text, tag || cc);

    if (nameQ || stateQ) {
      const needle = nameQ || stateQ;
      const filtered = stations.filter((s) => `${s.name} ${s.country} ${s.tags}`.toLowerCase().includes(needle));
      if (filtered.length) stations = filtered;
    }
    return stations.slice(0, 30);
  } finally {
    clearTimeout(timer);
  }
}

export default async function handler(req, res) {
  if (req.query?.mode === 'rds' || String(req.url || '').includes('/radio-rds')) {
    return radioRdsHandler(req, res);
  }
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

  const endpoint = String(req.query?.endpoint || '').trim();
  if (!endpoint.startsWith('/json/stations/')) {
    return res.status(400).json({ error: 'Invalid Radio Browser endpoint path' });
  }

  const cached = responseCache.get(endpoint);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return res.status(200).json(cached.data);
  }

  try {
    const mirrors = await discoverMirrors();
    const data = await Promise.any(mirrors.map((h) => fetchJsonMirror(h, endpoint)));
    responseCache.set(endpoint, { ts: Date.now(), data });
    if (responseCache.size > 100) responseCache.delete(responseCache.keys().next().value);
    return res.status(200).json(data);
  } catch {
    try {
      const fallback = await fetchGithubPlaylistFallback(endpoint);
      if (fallback.length) {
        responseCache.set(endpoint, { ts: Date.now(), data: fallback });
      }
      return res.status(200).json(fallback);
    } catch {
      return res.status(502).json({ error: 'Radio Browser & CDN fallback unavailable' });
    }
  }
}
