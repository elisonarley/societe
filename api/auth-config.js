const FALLBACK_GOOGLE_CLIENT_ID = '774876495788-4r7mm098s5nt9j5jagenmpg65kj6e5nv.apps.googleusercontent.com';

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

function resolveBlobStatus(req) {
  const storeId = String(process.env.BLOB_STORE_ID || '').trim();
  const oidcHeader = String(req?.headers?.['x-vercel-oidc-token'] || '').trim();
  const hasOidc = Boolean(storeId && (process.env.VERCEL_OIDC_TOKEN || oidcHeader || process.env.VERCEL));
  const hasStatic = Boolean(resolveStaticBlobToken());
  return {
    blobConfigured: hasOidc || hasStatic,
    blobAuthMode: hasOidc ? 'oidc' : (hasStatic ? 'token' : 'none')
  };
}

export default function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  if (req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Método não permitido.' });
  }

  // Lê o Client ID configurado nas Environment Variables da Vercel (ou usa o público padrão do projeto)
  const envClientId = (
    process.env.GOOGLE_CLIENT_ID ||
    process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ||
    process.env.VITE_GOOGLE_CLIENT_ID ||
    ''
  ).trim();
  const googleClientId = envClientId || FALLBACK_GOOGLE_CLIENT_ID;
  const { blobConfigured, blobAuthMode } = resolveBlobStatus(req);

  return res.status(200).json({
    ok: true,
    googleClientId,
    source: envClientId ? 'env' : 'fallback',
    blobConfigured,
    blobAuthMode
  });
}
