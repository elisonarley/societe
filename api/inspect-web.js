import dns from 'node:dns';
import net from 'node:net';
import tls from 'node:tls';
import https from 'node:https';
import proxyIntelHandler from '../lib/handlers/proxy-intel.js';

const IPV4_REGEX = /^(\d{1,3}\.){3}\d{1,3}$/;

function isPrivateOrReservedIPv4(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // link-local / AWS IMDS
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT RFC 6598
  if (a === 192 && b === 0) return true;
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmark
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function isBlockedIp(ip) {
  const raw = String(ip || '').trim().toLowerCase();
  if (!raw) return true;
  if (IPV4_REGEX.test(raw)) return isPrivateOrReservedIPv4(raw);
  if (raw.startsWith('::ffff:')) {
    const mapped = raw.slice(7);
    if (IPV4_REGEX.test(mapped)) return isPrivateOrReservedIPv4(mapped);
  }
  if (raw === '::' || raw === '::1') return true;
  if (raw.startsWith('fe80:') || raw.startsWith('fc') || raw.startsWith('fd') || raw.startsWith('ff')) return true;
  if (net.isIPv6(raw)) return false;
  return true;
}

function parseSafeHostname(input) {
  let raw = String(input || '').trim();
  if (!raw || raw.length > 260) return '';
  if (!/^https?:\/\//i.test(raw)) raw = `https://${raw}`;
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    const host = (u.hostname || '').toLowerCase().replace(/\.$/, '');
    if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return '';
    if (!/^[a-z0-9.-]+$/.test(host) || !host.includes('.')) return '';
    return host;
  } catch {
    return '';
  }
}

async function resolvePublicIp(hostname) {
  if (net.isIP(hostname)) {
    if (isBlockedIp(hostname)) throw new Error('IP privado ou reservado bloqueado.');
    return hostname;
  }
  const records = await dns.promises.lookup(hostname, { all: true });
  if (!records || !records.length) throw new Error('Domínio não resolveu para nenhum IP.');
  for (const r of records) {
    if (isBlockedIp(r.address)) {
      throw new Error('Domínio resolveu para endereço IP privado/reservado (bloqueio SSRF).');
    }
  }
  const v4 = records.find((r) => net.isIPv4(r.address));
  return (v4 || records[0]).address;
}

function inspectTlsCertificate(ip, hostname) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (val) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };
    try {
      const socket = tls.connect(
        {
          host: ip,
          servername: hostname,
          port: 443,
          rejectUnauthorized: false,
          timeout: 5500
        },
        () => {
          try {
            const cert = socket.getPeerCertificate(true) || {};
            const cipher = socket.getCipher?.() || {};
            const protocol = socket.getProtocol?.() || '';
            const validToTs = cert.valid_to ? Date.parse(cert.valid_to) : 0;
            const daysRemaining = validToTs ? Math.round((validToTs - Date.now()) / 86400000) : null;
            const sans = String(cert.subjectaltname || '')
              .split(',')
              .map((s) => s.trim().replace(/^DNS:/i, ''))
              .filter(Boolean)
              .slice(0, 15);
            done({
              ok: true,
              authorized: Boolean(socket.authorized),
              authorizationError: socket.authorizationError || '',
              protocol,
              cipher: cipher.name || '',
              subject: cert.subject?.CN || hostname,
              issuer: cert.issuer?.O || cert.issuer?.CN || 'Desconhecido',
              validFrom: cert.valid_from || '',
              validTo: cert.valid_to || '',
              daysRemaining,
              sans,
              fingerprint256: cert.fingerprint256 || ''
            });
          } catch (e) {
            done({ ok: false, error: e.message });
          } finally {
            socket.end();
          }
        }
      );
      socket.on('timeout', () => {
        socket.destroy();
        done({ ok: false, error: 'TLS timeout' });
      });
      socket.on('error', (err) => {
        done({ ok: false, error: err.message });
      });
    } catch (e) {
      done({ ok: false, error: e.message });
    }
  });
}

function fetchHttpsFromSafeIp(ip, hostname, reqPath = '/', maxBytes = 8192) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (val) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };
    const req = https.request(
      {
        host: ip,
        servername: hostname,
        port: 443,
        path: reqPath,
        method: 'GET',
        rejectUnauthorized: false,
        timeout: 5500,
        headers: {
          Host: hostname,
          'User-Agent': 'Societe-Security-Inspector/1.0',
          Accept: 'text/html,text/plain,*/*;q=0.8'
        }
      },
      (res) => {
        let size = 0;
        const chunks = [];
        res.on('data', (chunk) => {
          if (size < maxBytes) {
            chunks.push(chunk.subarray(0, maxBytes - size));
            size += chunk.length;
          }
        });
        res.on('end', () => {
          done({
            ok: true,
            statusCode: res.statusCode || 0,
            headers: res.headers || {},
            bodyPreview: Buffer.concat(chunks).toString('utf8')
          });
        });
      }
    );
    req.on('timeout', () => {
      req.destroy();
      done({ ok: false, error: 'HTTP timeout' });
    });
    req.on('error', (err) => done({ ok: false, error: err.message }));
    req.end();
  });
}

function detectWafCdn(headers = {}) {
  const h = {};
  for (const [k, v] of Object.entries(headers)) h[k.toLowerCase()] = String(v || '');
  const detected = [];
  if (h['cf-ray'] || h['server']?.toLowerCase().includes('cloudflare')) detected.push('Cloudflare CDN/WAF');
  if (h['x-amz-cf-id'] || h['x-amz-cf-pop'] || h['via']?.toLowerCase().includes('cloudfront')) detected.push('AWS CloudFront');
  if (h['x-vercel-id']) detected.push('Vercel Edge Network');
  if (h['x-served-by']?.toLowerCase().includes('cache') || h['fastly-debug-digest']) detected.push('Fastly CDN');
  if (h['x-akamai-transformed'] || h['akamai-grn'] || h['server']?.toLowerCase().includes('akamaighost')) detected.push('Akamai');
  if (h['x-sucuri-id'] || h['x-sucuri-cache']) detected.push('Sucuri WAF');
  if (h['x-iinfo'] || h['set-cookie']?.includes('incap_ses')) detected.push('Imperva / Incapsula');
  if (h['server']?.toLowerCase().includes('nginx')) detected.push('Nginx');
  if (h['server']?.toLowerCase().includes('apache')) detected.push('Apache');
  return [...new Set(detected)];
}

function auditSecurityHeaders(headers = {}) {
  const checks = [
    { key: 'strict-transport-security', label: 'HSTS (Strict-Transport-Security)', pts: 20 },
    { key: 'content-security-policy', label: 'CSP (Content-Security-Policy)', pts: 25 },
    { key: 'x-content-type-options', label: 'X-Content-Type-Options', pts: 15 },
    { key: 'x-frame-options', label: 'X-Frame-Options', pts: 15 },
    { key: 'referrer-policy', label: 'Referrer-Policy', pts: 15 },
    { key: 'permissions-policy', label: 'Permissions-Policy', pts: 10 }
  ];
  let score = 0;
  const results = checks.map((c) => {
    const val = headers[c.key] ? String(headers[c.key]) : '';
    const present = Boolean(val.trim());
    if (present) score += c.pts;
    return { header: c.key, label: c.label, present, value: val.slice(0, 400) };
  });
  let grade = 'F';
  if (score >= 95) grade = 'A+';
  else if (score >= 85) grade = 'A';
  else if (score >= 70) grade = 'B';
  else if (score >= 55) grade = 'C';
  else if (score >= 35) grade = 'D';
  return { score, grade, results };
}

export default async function handler(req, res) {
  if (req.query?.mode === 'proxy' || String(req.url || '').includes('/proxy-intel')) {
    return proxyIntelHandler(req, res);
  }
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'GET') return res.status(405).json({ ok: false, error: 'Method not allowed' });

  const hostname = parseSafeHostname(req.query?.target || req.query?.host || '');
  if (!hostname) {
    return res.status(400).json({ ok: false, error: 'Domínio ou URL inválida.' });
  }

  try {
    const safeIp = await resolvePublicIp(hostname);
    const [tlsInfo, rootHttp, secTxtHttp] = await Promise.all([
      inspectTlsCertificate(safeIp, hostname),
      fetchHttpsFromSafeIp(safeIp, hostname, '/', 2048),
      fetchHttpsFromSafeIp(safeIp, hostname, '/.well-known/security.txt', 2048)
    ]);

    const rawHeaders = rootHttp?.headers || {};
    const audit = auditSecurityHeaders(rawHeaders);
    const wafCdn = detectWafCdn(rawHeaders);
    const secTxtFound = Boolean(
      secTxtHttp?.ok &&
      secTxtHttp.statusCode === 200 &&
      /contact:/i.test(secTxtHttp.bodyPreview || '')
    );

    return res.status(200).json({
      ok: true,
      hostname,
      resolvedIp: safeIp,
      tls: tlsInfo,
      http: {
        ok: Boolean(rootHttp?.ok),
        statusCode: rootHttp?.statusCode || 0,
        server: rawHeaders.server || '',
        score: audit.score,
        grade: audit.grade,
        checks: audit.results,
        cspRaw: rawHeaders['content-security-policy'] ? String(rawHeaders['content-security-policy']) : '',
        wafCdn
      },
      securityTxt: {
        found: secTxtFound,
        preview: secTxtFound ? secTxtHttp.bodyPreview.trim().slice(0, 600) : ''
      }
    });
  } catch (err) {
    return res.status(400).json({ ok: false, error: err?.message || 'Falha ao inspecionar destino.' });
  }
}
