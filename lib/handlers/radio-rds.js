// Serverless endpoint para leitura de metadados ICY (RDS) de streams de rádio online
import net from 'node:net';
import dns from 'node:dns/promises';

function isBlockedIp(ip) {
  let clean = (ip || '').toLowerCase().trim();
  if (!clean) return true;
  if (clean.startsWith('::ffff:')) {
    const rest = clean.slice(7);
    const hexMatch = rest.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hexMatch) {
      const hi = parseInt(hexMatch[1], 16);
      const lo = parseInt(hexMatch[2], 16);
      clean = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
    } else {
      clean = rest;
    }
  }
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
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // Multicast / reserved
    return false;
  }

  // IPv6 loopback, unspecified, ULA, link-local
  if (clean === '::' || clean === '::1') return true;
  if (clean.startsWith('fc') || clean.startsWith('fd') || clean.startsWith('fe80:') || clean.startsWith('ff')) {
    return true;
  }
  return false;
}

async function isBlockedHostOrResolvedIp(hostname) {
  const host = (hostname || '').toLowerCase().trim().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.localhost')) {
    return true;
  }
  if (net.isIP(host)) {
    return isBlockedIp(host);
  }
  try {
    const records = await dns.lookup(host, { all: true });
    if (!records || !records.length) return true;
    return records.some((rec) => isBlockedIp(rec.address));
  } catch {
    return true;
  }
}

function parseStreamTitle(rawMeta) {
  if (!rawMeta) return '';
  const match = rawMeta.match(/StreamTitle='([\s\S]*?)';/i) || rawMeta.match(/StreamTitle='([^']*)'/i);
  if (!match) return '';
  const cleaned = match[1].replace(/\0/g, '').trim();
  if (!cleaned || cleaned === '-' || cleaned === ' - ') return '';
  return cleaned;
}

function decodeMetaBuffer(buf) {
  const utf8 = new TextDecoder('utf-8', { fatal: false }).decode(buf);
  if (!utf8.includes('\uFFFD')) return utf8;
  return new TextDecoder('latin1').decode(buf);
}

async function fetchStreamFollowingSafeRedirects(startUrl, signal, maxRedirects = 4) {
  let currentUrl = startUrl;
  for (let i = 0; i <= maxRedirects; i++) {
    let parsed;
    try {
      parsed = new URL(currentUrl);
    } catch {
      throw new Error('URL inválida');
    }
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      throw new Error('Protocolo não permitido');
    }
    if (await isBlockedHostOrResolvedIp(parsed.hostname)) {
      throw new Error('Host não permitido');
    }

    const res = await fetch(parsed.toString(), {
      method: 'GET',
      redirect: 'manual',
      signal,
      headers: {
        'Icy-MetaData': '1',
        'User-Agent': 'WinampMPEG/5.55',
        Accept: '*/*'
      }
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (res.body) {
        try {
          await res.body.cancel();
        } catch {}
      }
      if (!location) throw new Error('Redirecionamento inválido');
      currentUrl = new URL(location, parsed).toString();
      continue;
    }

    return res;
  }
  throw new Error('Limite de redirecionamentos atingido');
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  if (req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  const rawUrl = typeof req.query?.url === 'string' ? req.query.url.trim() : '';
  if (!rawUrl) {
    return res.status(400).json({ ok: false, error: 'URL da estação ausente' });
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    return res.status(400).json({ ok: false, error: 'URL inválida' });
  }

  if (!['http:', 'https:'].includes(parsedUrl.protocol) || (await isBlockedHostOrResolvedIp(parsedUrl.hostname))) {
    return res.status(400).json({ ok: false, error: 'Protocolo ou host não permitido' });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4500);

  let reader = null;
  try {
    const upstream = await fetchStreamFollowingSafeRedirects(parsedUrl.toString(), controller.signal);

    const metaint = Number(upstream.headers.get('icy-metaint') || 0);
    const stationName = (upstream.headers.get('icy-name') || '').trim();
    const genre = (upstream.headers.get('icy-genre') || '').trim();
    const bitrate = (upstream.headers.get('icy-br') || '').trim();
    const contentType = (upstream.headers.get('content-type') || '').trim();

    let streamTitle = '';

    if (upstream.body && Number.isFinite(metaint) && metaint > 0 && metaint <= 262144) {
      reader = upstream.body.getReader();
      let collected = new Uint8Array(0);
      let metaLen = -1;
      const maxBytes = metaint + 1 + 4096;

      while (true) {
        const { done, value } = await reader.read();
        if (done || !value) break;

        const next = new Uint8Array(collected.length + value.length);
        next.set(collected, 0);
        next.set(value, collected.length);
        collected = next;

        if (metaLen === -1 && collected.length >= metaint + 1) {
          metaLen = collected[metaint] * 16;
          if (metaLen === 0) break;
        }

        if (metaLen > 0 && collected.length >= metaint + 1 + metaLen) {
          const metaSlice = collected.slice(metaint + 1, metaint + 1 + metaLen);
          const decoded = decodeMetaBuffer(metaSlice);
          streamTitle = parseStreamTitle(decoded);
          break;
        }

        if (collected.length > maxBytes) break;
      }

      try {
        await reader.cancel();
      } catch {}
    } else if (upstream.body) {
      try {
        await upstream.body.cancel();
      } catch {}
    }

    return res.status(200).json({
      ok: true,
      streamTitle,
      stationName,
      genre,
      bitrate,
      contentType
    });
  } catch (err) {
    if (reader) {
      try {
        await reader.cancel();
      } catch {}
    }
    return res.status(200).json({
      ok: false,
      streamTitle: '',
      error: err?.name === 'AbortError' ? 'Timeout ao consultar RDS' : 'Stream sem metadados ICY acessíveis'
    });
  } finally {
    clearTimeout(timeout);
  }
}
