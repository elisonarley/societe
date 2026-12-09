const ALLOWED_HOSTS = new Set([
  'internetdb.shodan.io',
  'stat.ripe.net',
  'web.archive.org',
  'api.greynoise.io',
  'api.certspotter.com',
  'urlscan.io',
  'api.first.org',
  'api.osv.dev',
  'threatfox-api.abuse.ch',
  'feodotracker.abuse.ch',
  'urlhaus-api.abuse.ch',
  'observatory-api.mdn.mozilla.net',
  'lolbas-project.github.io',
  'raw.githubusercontent.com',
  'api.github.com',
  'crt.sh'
]);

const POST_ALLOWED_HOSTS = new Set([
  'api.osv.dev',
  'threatfox-api.abuse.ch',
  'urlhaus-api.abuse.ch',
  'observatory-api.mdn.mozilla.net'
]);

const memoryCache = new Map();
const CACHE_TTL_MS = 180000;

function validateTargetUrl(rawUrl, method = 'GET') {
  try {
    const u = new URL(String(rawUrl || '').trim());
    if (u.protocol !== 'https:') return null;
    if (u.username || u.password) return null;
    if (u.port && u.port !== '443') return null;
    const host = u.hostname.toLowerCase();
    if (!ALLOWED_HOSTS.has(host)) return null;
    if (method === 'POST' && !POST_ALLOWED_HOSTS.has(host)) return null;
    return u.toString();
  } catch {
    return null;
  }
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  const targetUrl = validateTargetUrl(req.query?.target || req.query?.url || '', req.method);
  if (!targetUrl) {
    return res.status(403).json({ ok: false, error: 'Destino fora da allowlist segura de Threat Intel.' });
  }

  if (req.method === 'GET') {
    const cached = memoryCache.get(targetUrl);
    if (cached && (Date.now() - cached.ts) < CACHE_TTL_MS) {
      res.setHeader('X-Cache', 'HIT');
      return res.status(cached.status).json({ ok: cached.ok, status: cached.status, data: cached.data });
    }
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const fetchOpts = {
      method: req.method,
      signal: ctrl.signal,
      headers: {
        'User-Agent': 'Societe-ThreatIntel-Gateway/1.0',
        Accept: 'application/json, text/plain, */*'
      }
    };
    if (req.method === 'POST') {
      const payload = typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {});
      fetchOpts.headers['Content-Type'] = 'application/json';
      fetchOpts.body = payload;
    }

    const upstream = await fetch(targetUrl, fetchOpts);
    const contentType = upstream.headers.get('content-type') || '';
    const text = await upstream.text();
    let data = text;
    if (contentType.includes('application/json') || /^[\s]*[\[{]/.test(text)) {
      try { data = JSON.parse(text); } catch {}
    }

    if (req.method === 'GET' && upstream.ok) {
      if (memoryCache.size > 150) {
        const firstKey = memoryCache.keys().next().value;
        if (firstKey) memoryCache.delete(firstKey);
      }
      memoryCache.set(targetUrl, { ts: Date.now(), status: upstream.status, ok: true, data });
    }

    return res.status(upstream.ok ? 200 : upstream.status).json({
      ok: upstream.ok,
      status: upstream.status,
      data
    });
  } catch (err) {
    return res.status(502).json({ ok: false, error: err?.message || 'Upstream timeout' });
  } finally {
    clearTimeout(timer);
  }
}
