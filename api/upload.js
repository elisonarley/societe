import { put, get } from '@vercel/blob';

const UPLOAD_PREFIX = 'societe/uploads/';
let preferredBlobAccess = 'private';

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

function clampStr(val, maxLen = 200) {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function sanitizeFilename(name) {
  const base = clampStr(name || 'arquivo', 120).replace(/[^a-zA-Z0-9._-]+/g, '_');
  return base.replace(/^_+|_+$/g, '') || 'arquivo';
}

function sanitizeMime(mime, filename) {
  const m = clampStr(mime || '', 120).toLowerCase();
  // Never serve active HTML/SVG/JS inline to prevent stored XSS
  if (!m || m.includes('html') || m.includes('svg') || m.includes('javascript') || m.includes('xml')) {
    const ext = filename.split('.').pop()?.toLowerCase() || '';
    if (ext === 'png') return 'image/png';
    if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
    if (ext === 'webp') return 'image/webp';
    if (ext === 'gif') return 'image/gif';
    if (ext === 'pdf') return 'application/pdf';
    if (ext === 'txt') return 'text/plain; charset=utf-8';
    return 'application/octet-stream';
  }
  return m;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  const blobCtx = getBlobAuthContext(req);
  if (!blobCtx.enabled) {
    return res.status(503).json({
      ok: false,
      error: 'Armazenamento Vercel Blob (OIDC ou BLOB_READ_WRITE_TOKEN) não configurado neste servidor.'
    });
  }

  if (req.method === 'GET') {
    const rawPath = clampStr(String(req.query?.path || ''), 300);
    if (!rawPath.startsWith(UPLOAD_PREFIX) || rawPath.includes('..')) {
      return res.status(400).json({ ok: false, error: 'Caminho de arquivo inválido.' });
    }
    try {
      const primary = preferredBlobAccess;
      const fallback = primary === 'private' ? 'public' : 'private';
      const isNotFoundErr = (err) => Boolean(err && (err.name === 'BlobNotFoundError' || err.status === 404 || /not found/i.test(String(err.message || ''))));
      let blobRes = null;
      let lastErr = null;
      try {
        blobRes = await get(rawPath, { ...blobCtx.authOpts, access: primary });
      } catch (err) {
        lastErr = err;
        if (!isNotFoundErr(err)) {
          try {
            blobRes = await get(rawPath, { ...blobCtx.authOpts, access: fallback });
            preferredBlobAccess = fallback;
            lastErr = null;
          } catch (err2) {
            lastErr = err2;
          }
        }
      }

      if (!blobRes) {
        const notFound = !lastErr || isNotFoundErr(lastErr);
        return res.status(notFound ? 404 : 502).json({
          ok: false,
          error: notFound ? 'Arquivo não encontrado.' : 'Não foi possível ler o arquivo armazenado.'
        });
      }
      if (blobRes.statusCode !== 200 || !blobRes.stream) {
        return res.status(404).json({ ok: false, error: 'Arquivo não encontrado.' });
      }

      const filename = sanitizeFilename(rawPath.split('/').pop() || 'arquivo');
      const mime = sanitizeMime(blobRes.blob?.contentType || '', filename);
      const isSafeInline = mime.startsWith('image/') || mime === 'application/pdf' || mime.startsWith('video/') || mime.startsWith('audio/');
      const buf = Buffer.from(await new Response(blobRes.stream).arrayBuffer());

      res.setHeader('Content-Type', mime);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.setHeader('Content-Disposition', `${isSafeInline ? 'inline' : 'attachment'}; filename="${filename}"`);
      return res.status(200).send(buf);
    } catch (err) {
      return res.status(500).json({ ok: false, error: err?.message || 'Erro ao carregar arquivo.' });
    }
  }

  if (req.method === 'POST') {
    let payload;
    try {
      payload = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    } catch {
      return res.status(400).json({ ok: false, error: 'JSON inválido.' });
    }

    const base64 = typeof payload?.base64 === 'string' ? payload.base64.trim() : '';
    if (!base64 || base64.length > 4_400_000) {
      return res.status(400).json({
        ok: false,
        error: 'Arquivo vazio ou acima do limite suportado (máx. ~3 MB para envio direto).'
      });
    }

    const filename = sanitizeFilename(payload?.filename || 'arquivo');
    const mimeType = sanitizeMime(payload?.contentType || '', filename);
    const buffer = Buffer.from(base64, 'base64');
    if (!buffer.length || buffer.length > 3_200_000) {
      return res.status(400).json({ ok: false, error: 'Tamanho de arquivo inválido (máx. 3 MB).' });
    }

    const blobPath = `${UPLOAD_PREFIX}${Date.now()}_${Math.random().toString(36).slice(2, 7)}_${filename}`;
    const commonOpts = {
      addRandomSuffix: false,
      contentType: mimeType,
      cacheControlMaxAge: 31536000,
      ...blobCtx.authOpts
    };
    const primary = preferredBlobAccess;
    const fallback = primary === 'private' ? 'public' : 'private';

    try {
      let result;
      try {
        result = await put(blobPath, buffer, { ...commonOpts, access: primary });
      } catch {
        result = await put(blobPath, buffer, { ...commonOpts, access: fallback });
        preferredBlobAccess = fallback;
      }

      const proto = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim() || 'https';
      const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
      const proxyPath = `/api/upload?path=${encodeURIComponent(result.pathname || blobPath)}`;
      const fullUrl = host ? `${proto}://${host}${proxyPath}` : proxyPath;

      return res.status(200).json({
        ok: true,
        provider: 'societe-cloud',
        id: result.pathname || blobPath,
        name: filename,
        mimeType,
        size: buffer.length,
        webViewLink: fullUrl,
        imageUrl: mimeType.startsWith('image/') ? fullUrl : ''
      });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err?.message || 'Erro ao salvar arquivo na nuvem.' });
    }
  }

  return res.status(405).json({ ok: false, error: 'Método não permitido.' });
}
