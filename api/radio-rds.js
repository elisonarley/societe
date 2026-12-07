// Serverless endpoint para leitura de metadados ICY (RDS) de streams de rádio online
import net from 'node:net';

function isBlockedHostname(hostname) {
  const host = (hostname || '').toLowerCase().trim();
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return true;

  if (net.isIP(host)) {
    // Bloqueia faixas privadas/loopback/link-local (SSRF)
    if (
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('169.254.') ||
      host.startsWith('0.') ||
      host === '::1' ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('fe80:')
    ) {
      return true;
    }
    const m172 = host.match(/^172\.(\d+)\./);
    if (m172 && Number(m172[1]) >= 16 && Number(m172[1]) <= 31) return true;
    if (host.startsWith('192.168.')) return true;
  }
  return false;
}

function parseStreamTitle(rawMeta) {
  if (!rawMeta) return '';
  const match = rawMeta.match(/StreamTitle='([\s\S]*?)';/i) || rawMeta.match(/StreamTitle='([^']*)'/i);
  if (!match) return '';
  const cleaned = match[1].replace(/\0/g, '').trim();
  // Ignora placeholders comuns vazios ou genéricos
  if (!cleaned || cleaned === '-' || cleaned === ' - ') return '';
  return cleaned;
}

function decodeMetaBuffer(buf) {
  const utf8 = new TextDecoder('utf-8', { fatal: false }).decode(buf);
  if (!utf8.includes('\uFFFD')) return utf8;
  return new TextDecoder('latin1').decode(buf);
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

  if (!['http:', 'https:'].includes(parsedUrl.protocol) || isBlockedHostname(parsedUrl.hostname)) {
    return res.status(400).json({ ok: false, error: 'Protocolo ou host não permitido' });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4500);

  let reader = null;
  try {
    const upstream = await fetch(parsedUrl.toString(), {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'Icy-MetaData': '1',
        'User-Agent': 'WinampMPEG/5.55',
        Accept: '*/*'
      }
    });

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
