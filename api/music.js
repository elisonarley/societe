// Serverless API de Música Unificada (YouTube InnerTube + Audius Full Streams + iTunes + LRCLIB + Piped/Invidious resolver)
import net from 'node:net';
import dns from 'node:dns/promises';

let cachedYt = null;
let cachedYtAt = 0;
const CACHE_YT_TTL = 15 * 60 * 1000;
const searchCache = new Map();
const lyricsCache = new Map();
const upNextCache = new Map();
const CACHE_TTL = 5 * 60 * 1000;

let cachedAudiusHost = '';
let cachedAudiusHostAt = 0;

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

async function isBlockedHostOrResolvedIp(hostname) {
  const host = (hostname || '').toLowerCase().trim().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.localhost')) {
    return true;
  }
  if (net.isIP(host)) return isBlockedIp(host);
  try {
    const records = await dns.lookup(host, { all: true });
    if (!records || !records.length) return true;
    return records.some((rec) => isBlockedIp(rec.address));
  } catch {
    return true;
  }
}

async function getInnertube() {
  if (cachedYt && Date.now() - cachedYtAt < CACHE_YT_TTL) return cachedYt;
  const { Innertube } = await import('youtubei.js');
  cachedYt = await Innertube.create({ lang: 'pt', location: 'BR', retrieve_player: false });
  cachedYtAt = Date.now();
  return cachedYt;
}

function cleanTrackMeta(rawTitle, rawChannel) {
  const titleStr = String(rawTitle || '').trim();
  const channelStr = String(rawChannel || '').trim().replace(/\s*-\s*Topic$/i, '');
  const parts = titleStr.split(/\s+[-–—]\s+/);
  let artist = channelStr || 'Artista';
  let title = titleStr;
  if (parts.length >= 2) {
    artist = parts[0].trim();
    title = parts.slice(1).join(' - ').trim();
  }
  title = title
    .replace(/\((?:Official\s*(?:Music\s*)?Video|Audio|Lyric\s*Video|Lyrics?|Clipe\s*Oficial|Ao\s*Vivo|HD|4K|COM\s*LETRA[^)]*)\)/gi, '')
    .replace(/\[(?:Official\s*(?:Music\s*)?Video|Audio|Lyrics?|HD|4K|Legendas?)\]/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return { title: title || titleStr, artist: artist || channelStr || 'YouTube' };
}

function formatDuration(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  if (!s) return '--:--';
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

async function searchYoutubeTracks(q, limit = 12) {
  const yt = await getInnertube();
  const res = await yt.search(q, { type: 'video' });
  const rawVideos = Array.isArray(res?.videos) ? res.videos : (Array.isArray(res?.results) ? res.results : []);
  const tracks = [];
  for (const v of rawVideos) {
    const videoId = String(v?.id || '').trim();
    if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) continue;
    const rawTitle = String(v?.title?.text || v?.title || '').trim();
    const rawAuthor = String(v?.author?.name || '').trim();
    const durSec = Number(v?.duration?.seconds || 0);
    // Evitar livestreams infinitas ou vídeos ultra-longos quando buscando música, mas permitir shows/sets curtos
    if (!rawTitle) continue;
    const { title, artist } = cleanTrackMeta(rawTitle, rawAuthor);
    const thumb = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
    tracks.push({
      id: `yt_${videoId}`,
      videoId,
      title,
      rawTitle,
      artist,
      album: rawAuthor || 'YouTube',
      durationSec: durSec,
      durationText: v?.duration?.text || formatDuration(durSec),
      cover: thumb,
      source: 'youtube',
      sourceLabel: 'YouTube',
      playableType: 'youtube',
      isLive: durSec === 0,
      bitrate: 128,
      codec: 'OPUS/AAC'
    });
    if (tracks.length >= limit) break;
  }
  return tracks;
}

async function getAudiusHost() {
  if (cachedAudiusHost && Date.now() - cachedAudiusHostAt < 10 * 60 * 1000) {
    return cachedAudiusHost;
  }
  const res = await fetch('https://api.audius.co', { signal: AbortSignal.timeout(3500) });
  if (!res.ok) throw new Error(`Audius discovery HTTP ${res.status}`);
  const data = await res.json();
  const hosts = Array.isArray(data?.data) ? data.data : [];
  const valid = hosts.find((h) => typeof h === 'string' && h.startsWith('https://'));
  if (!valid) throw new Error('Nenhum nó Audius disponível');
  cachedAudiusHost = valid.replace(/\/$/, '');
  cachedAudiusHostAt = Date.now();
  return cachedAudiusHost;
}

async function searchAudiusTracks(q, limit = 8) {
  const host = await getAudiusHost();
  const res = await fetch(`${host}/v1/tracks/search?query=${encodeURIComponent(q)}&limit=${limit}&app_name=SocieteUniversal`, {
    signal: AbortSignal.timeout(5500)
  });
  if (!res.ok) throw new Error(`Audius search HTTP ${res.status}`);
  const json = await res.json();
  const list = Array.isArray(json?.data) ? json.data : [];
  return list
    .filter((t) => t?.id && t?.is_streamable !== false)
    .slice(0, limit)
    .map((t) => ({
      id: `audius_${t.id}`,
      trackId: String(t.id),
      title: String(t.title || 'Faixa Audius').trim(),
      artist: String(t.user?.name || t.user?.handle || 'Audius').trim(),
      album: String(t.genre || 'Audius Independente'),
      durationSec: Number(t.duration || 0),
      durationText: formatDuration(t.duration),
      cover: t.artwork?.['480x480'] || t.artwork?.['150x150'] || '',
      url: `${host}/v1/tracks/${encodeURIComponent(t.id)}/stream?app_name=SocieteUniversal`,
      source: 'audius',
      sourceLabel: 'Audius Full',
      playableType: 'audio',
      isLive: false,
      bitrate: 320,
      codec: 'MP3'
    }));
}

async function searchItunesTracks(q, limit = 8) {
  const res = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(q)}&media=music&limit=${limit}`, {
    signal: AbortSignal.timeout(5500)
  });
  if (!res.ok) throw new Error(`iTunes HTTP ${res.status}`);
  const data = await res.json();
  return (Array.isArray(data?.results) ? data.results : [])
    .filter((t) => t?.previewUrl)
    .map((t) => ({
      id: `itunes_${t.trackId}`,
      title: String(t.trackName || 'Faixa').trim(),
      artist: String(t.artistName || 'Artista').trim(),
      album: String(t.collectionName || 'Single'),
      genre: String(t.primaryGenreName || 'Música'),
      durationSec: Math.round((Number(t.trackTimeMillis) || 30000) / 1000),
      durationText: '0:30 (Prévia)',
      cover: String(t.artworkUrl100 || '').replace('100x100', '600x600'),
      url: t.previewUrl,
      source: 'itunes',
      sourceLabel: 'iTunes Prévia',
      playableType: 'audio',
      isLive: false,
      bitrate: 256,
      codec: 'AAC'
    }));
}

function parseLrcLines(lrcText) {
  const lines = [];
  const regex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]\s*(.*)/;
  for (const rawLine of String(lrcText || '').split('\n')) {
    const m = rawLine.match(regex);
    if (!m) continue;
    const min = Number(m[1] || 0);
    const sec = Number(m[2] || 0);
    const msStr = (m[3] || '0').padEnd(3, '0').slice(0, 3);
    const time = min * 60 + sec + Number(msStr) / 1000;
    const text = String(m[4] || '').trim();
    if (text) lines.push({ time, text });
  }
  lines.sort((a, b) => a.time - b.time);
  return lines;
}

async function fetchLyrics(title, artist, durationSec = 0) {
  const cleanTitle = String(title || '').trim();
  const cleanArtist = String(artist || '').trim();
  if (!cleanTitle) return { ok: false, synced: [], plain: '' };

  const key = `${cleanArtist.toLowerCase()}|${cleanTitle.toLowerCase()}`;
  const cached = lyricsCache.get(key);
  if (cached && Date.now() - cached.ts < CACHE_TTL * 4) {
    return cached.payload;
  }

  let best = null;
  if (cleanArtist && cleanArtist !== 'YouTube' && cleanArtist !== 'Artista') {
    try {
      const qs = new URLSearchParams({ track_name: cleanTitle, artist_name: cleanArtist });
      if (durationSec > 10) qs.set('duration', String(Math.round(durationSec)));
      const res = await fetch(`https://lrclib.net/api/get?${qs.toString()}`, {
        headers: { 'User-Agent': 'SocieteUniversal/2.0 (https://github.com/elisonarley/societe)' },
        signal: AbortSignal.timeout(5000)
      });
      if (res.ok) best = await res.json();
    } catch {}
  }

  if (!best || !best.syncedLyrics) {
    try {
      const query = cleanArtist && cleanArtist !== 'YouTube' ? `${cleanArtist} ${cleanTitle}` : cleanTitle;
      const res = await fetch(`https://lrclib.net/api/search?q=${encodeURIComponent(query)}`, {
        headers: { 'User-Agent': 'SocieteUniversal/2.0 (https://github.com/elisonarley/societe)' },
        signal: AbortSignal.timeout(5500)
      });
      if (res.ok) {
        const arr = await res.json();
        if (Array.isArray(arr) && arr.length) {
          const syncedMatch = arr.find((r) => r.syncedLyrics);
          if (syncedMatch) best = syncedMatch;
          else if (!best) best = arr[0];
        }
      }
    } catch {}
  }

  const synced = best?.syncedLyrics ? parseLrcLines(best.syncedLyrics) : [];
  const plain = String(best?.plainLyrics || '').trim();
  const payload = {
    ok: Boolean(synced.length || plain),
    trackName: best?.trackName || cleanTitle,
    artistName: best?.artistName || cleanArtist,
    albumName: best?.albumName || '',
    synced,
    plain,
    provider: 'LRCLIB'
  };
  lyricsCache.set(key, { ts: Date.now(), payload });
  return payload;
}

async function resolvePipedOrInvidiousAudio(videoId, customBase = '') {
  const candidates = [];
  const trimmedCustom = String(customBase || '').trim().replace(/\/$/, '');
  if (trimmedCustom) {
    try {
      const parsed = new URL(trimmedCustom);
      if (parsed.protocol === 'https:' && !(await isBlockedHostOrResolvedIp(parsed.hostname))) {
        candidates.push(trimmedCustom);
      }
    } catch {}
  }
  if (!candidates.length) return null;

  for (const base of candidates) {
    // Tenta formato Piped (/streams/:id) e formato Invidious (/api/v1/videos/:id)
    try {
      const pipedRes = await fetch(`${base}/streams/${encodeURIComponent(videoId)}`, { signal: AbortSignal.timeout(5000) });
      if (pipedRes.ok) {
        const data = await pipedRes.json();
        const audioStreams = Array.isArray(data?.audioStreams) ? data.audioStreams : [];
        const sorted = audioStreams
          .filter((s) => s?.url && String(s.url).startsWith('https://'))
          .sort((a, b) => Number(b.bitrate || 0) - Number(a.bitrate || 0));
        if (sorted[0]) {
          return {
            directAudioUrl: sorted[0].url,
            codec: sorted[0].codec || sorted[0].mimeType || 'M4A/OPUS',
            bitrate: Math.round(Number(sorted[0].bitrate || 128000) / 1000) || 128,
            provider: 'Piped'
          };
        }
      }
    } catch {}

    try {
      const invRes = await fetch(`${base}/api/v1/videos/${encodeURIComponent(videoId)}`, { signal: AbortSignal.timeout(5000) });
      if (invRes.ok) {
        const data = await invRes.json();
        const adaptive = Array.isArray(data?.adaptiveFormats) ? data.adaptiveFormats : [];
        const audioOnly = adaptive
          .filter((f) => String(f?.type || '').startsWith('audio/') && f?.url && String(f.url).startsWith('https://'))
          .sort((a, b) => Number(b.bitrate || 0) - Number(a.bitrate || 0));
        if (audioOnly[0]) {
          return {
            directAudioUrl: audioOnly[0].url,
            codec: String(audioOnly[0].encoding || audioOnly[0].type || 'AAC').toUpperCase(),
            bitrate: Math.round(Number(audioOnly[0].bitrate || 128000) / 1000) || 128,
            provider: 'Invidious'
          };
        }
      }
    } catch {}
  }
  return null;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Range');

  if (req.method === 'OPTIONS') return res.status(204).end();

  const action = String(req.query?.action || 'search').trim();

  try {
    if (action === 'search') {
      const q = String(req.query?.q || '').trim().slice(0, 120);
      const source = String(req.query?.source || 'all').trim();
      if (!q) return res.status(200).json({ ok: true, tracks: [] });

      const cKey = `${source}|${q.toLowerCase()}`;
      const cached = searchCache.get(cKey);
      if (cached && Date.now() - cached.ts < CACHE_TTL) {
        res.setHeader('Cache-Control', 'public, max-age=120, s-maxage=300');
        return res.status(200).json({ ok: true, query: q, tracks: cached.tracks, cached: true });
      }

      const wantYt = source === 'all' || source === 'youtube';
      const wantAudius = source === 'all' || source === 'audius';
      const wantItunes = source === 'all' || source === 'itunes';

      const [ytRes, audiusRes, itunesRes] = await Promise.allSettled([
        wantYt ? searchYoutubeTracks(q, source === 'youtube' ? 28 : 20) : Promise.resolve([]),
        wantAudius ? searchAudiusTracks(q, source === 'audius' ? 24 : 12) : Promise.resolve([]),
        wantItunes ? searchItunesTracks(q, source === 'itunes' ? 24 : 12) : Promise.resolve([])
      ]);

      const ytTracks = ytRes.status === 'fulfilled' ? ytRes.value : [];
      const audiusTracks = audiusRes.status === 'fulfilled' ? audiusRes.value : [];
      const itunesTracks = itunesRes.status === 'fulfilled' ? itunesRes.value : [];

      const merged = [];
      const maxLen = Math.max(ytTracks.length, audiusTracks.length, itunesTracks.length);
      for (let i = 0; i < maxLen; i++) {
        if (ytTracks[i]) merged.push(ytTracks[i]);
        if (audiusTracks[i]) merged.push(audiusTracks[i]);
        if (itunesTracks[i]) merged.push(itunesTracks[i]);
      }

      searchCache.set(cKey, { ts: Date.now(), tracks: merged });
      res.setHeader('Cache-Control', 'public, max-age=120, s-maxage=300');
      return res.status(200).json({ ok: true, query: q, tracks: merged, cached: false });
    }

    if (action === 'upnext') {
      const videoId = String(req.query?.videoId || '').trim();
      if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
        return res.status(400).json({ ok: false, error: 'videoId inválido' });
      }
      const cached = upNextCache.get(videoId);
      if (cached && Date.now() - cached.ts < CACHE_TTL * 2) {
        return res.status(200).json({ ok: true, tracks: cached.tracks, cached: true });
      }
      const yt = await getInnertube();
      const info = await yt.getInfo(videoId);
      const feed = Array.isArray(info?.watch_next_feed) ? info.watch_next_feed : [];
      const tracks = [];
      for (const item of feed) {
        const id = String(item?.id || item?.video_id || item?.content_id || '').trim();
        if (!/^[a-zA-Z0-9_-]{11}$/.test(id) || id === videoId) continue;
        const rawTitle = String(item?.title?.text || item?.title || item?.metadata?.title?.text || '').trim();
        if (!rawTitle) continue;
        const lockupAuthor = item?.metadata?.metadata?.metadata_rows?.[0]?.metadata_parts?.[0]?.text?.text;
        const rawAuthor = String(item?.author?.name || lockupAuthor || '').trim();
        const durSec = Number(item?.duration?.seconds || 0);
        const { title, artist } = cleanTrackMeta(rawTitle, rawAuthor);
        tracks.push({
          id: `yt_${id}`,
          videoId: id,
          title,
          rawTitle,
          artist,
          album: rawAuthor || 'YouTube',
          durationSec: durSec,
          durationText: item?.duration?.text || formatDuration(durSec),
          cover: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
          source: 'youtube',
          sourceLabel: 'YouTube',
          playableType: 'youtube',
          isLive: false,
          bitrate: 128,
          codec: 'OPUS/AAC'
        });
        if (tracks.length >= 12) break;
      }
      upNextCache.set(videoId, { ts: Date.now(), tracks });
      return res.status(200).json({ ok: true, tracks, cached: false });
    }

    if (action === 'lyrics') {
      const title = String(req.query?.title || '').trim().slice(0, 140);
      const artist = String(req.query?.artist || '').trim().slice(0, 120);
      const duration = Number(req.query?.duration || 0);
      const payload = await fetchLyrics(title, artist, duration);
      res.setHeader('Cache-Control', 'public, max-age=600, s-maxage=1800');
      return res.status(200).json(payload);
    }

    if (action === 'resolve') {
      const videoId = String(req.query?.videoId || '').trim();
      const pipedBase = String(req.query?.pipedBase || '').trim();
      if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
        return res.status(400).json({ ok: false, error: 'videoId inválido' });
      }
      const pipedAudio = pipedBase ? await resolvePipedOrInvidiousAudio(videoId, pipedBase) : null;
      return res.status(200).json({
        ok: true,
        videoId,
        directAudioUrl: pipedAudio?.directAudioUrl || '',
        codec: pipedAudio?.codec || 'OPUS/AAC',
        bitrate: pipedAudio?.bitrate || 128,
        provider: pipedAudio?.provider || 'YouTube IFrame API',
        fallbackIframe: true
      });
    }

    return res.status(400).json({ ok: false, error: 'Ação inválida' });
  } catch (err) {
    return res.status(200).json({ ok: false, error: err?.message || 'Erro interno no serviço de música', tracks: [] });
  }
}
