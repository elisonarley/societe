// Serverless proxy & parser RSS/Atom com decodificação de charset (UTF-8 / ISO-8859-1) e extração de og:image
import net from 'node:net';
import dns from 'node:dns/promises';

const FEED_CACHE_TTL_MS = 5 * 60 * 1000;      // 5 minutos por feed
const OG_CACHE_TTL_MS = 30 * 60 * 1000;       // 30 minutos por artigo og:image
const feedCache = new Map();
const ogCache = new Map();

const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”',
  hellip: '…', bull: '•', middot: '·', copy: '©', reg: '®', trade: '™',
  aacute: 'á', Aacute: 'Á', agrave: 'à', Agrave: 'À', acirc: 'â', Acirc: 'Â', atilde: 'ã', Atilde: 'Ã',
  eacute: 'é', Eacute: 'É', egrave: 'è', Egrave: 'È', ecirc: 'ê', Ecirc: 'Ê',
  iacute: 'í', Iacute: 'Í', igrave: 'ì', Igrave: 'Ì', icirc: 'î', Icirc: 'Î',
  oacute: 'ó', Oacute: 'Ó', ograve: 'ò', Ograve: 'Ò', ocirc: 'ô', Ocirc: 'Ô', otilde: 'õ', Otilde: 'Õ',
  uacute: 'ú', Uacute: 'Ú', ugrave: 'ù', Ugrave: 'Ù', ucirc: 'û', Ucirc: 'Û', uuml: 'ü', Uuml: 'Ü',
  ccedil: 'ç', Ccedil: 'Ç', ntilde: 'ñ', Ntilde: 'Ñ', ordm: 'º', ordf: 'ª'
};

function decodeEntities(str) {
  return String(str || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, '$1')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
    })
    .replace(/&([a-zA-Z]+);/g, (full, name) => (NAMED_ENTITIES[name] !== undefined ? NAMED_ENTITIES[name] : full));
}

function stripTagsAndClean(raw) {
  const decoded = decodeEntities(raw);
  return decoded
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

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

function decodeBufferWithDetectedCharset(buf, contentType = '') {
  const probe = Buffer.from(buf).subarray(0, 512).toString('latin1');
  const xmlEncMatch = probe.match(/<\?xml[^>]*encoding=["']([^"']+)["']/i);
  const ctMatch = String(contentType || '').match(/charset=([^\s;"']+)/i);
  const rawCharset = (xmlEncMatch?.[1] || ctMatch?.[1] || 'utf-8').toLowerCase().trim();

  if (rawCharset.includes('iso-8859') || rawCharset.includes('latin1') || rawCharset.includes('1252')) {
    return new TextDecoder('windows-1252').decode(buf);
  }
  const utf8Text = new TextDecoder('utf-8', { fatal: false }).decode(buf);
  // Se houver muitos caracteres de substituição U+FFFD, tenta windows-1252
  const replacementCount = (utf8Text.match(/\uFFFD/g) || []).length;
  if (replacementCount >= 3) {
    return new TextDecoder('windows-1252').decode(buf);
  }
  return utf8Text;
}

function normalizeImageUrl(rawUrl, baseUrl = '') {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  let clean = decodeEntities(rawUrl).trim();
  if (!clean || clean.startsWith('data:')) return '';
  try {
    const resolved = baseUrl ? new URL(clean, baseUrl).href : new URL(clean).href;
    if (!/^https?:\/\//i.test(resolved)) return '';
    // Ignora pixels de rastreamento, embeds e arquivos de vídeo/áudio
    if (/pixel|tracker|beacon|1x1|doubleclick|feedburner\.com\/~r\/|youtube\.com\/embed|youtube\.com\/watch|youtu\.be\/|player\.vimeo\.com|\.mp4($|\?)|\.webm($|\?)|\.mp3($|\?)|\.m3u8($|\?)/i.test(resolved)) {
      return '';
    }
    return resolved.replace(/^http:\/\//i, 'https://');
  } catch {
    return '';
  }
}

function extractTagValue(block, tagNames) {
  for (const tag of tagNames) {
    const re = new RegExp(`<${tag}(?:\\s+[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i');
    const m = block.match(re);
    if (m && m[1]) return m[1];
  }
  return '';
}

function extractImageFromItemBlock(block, baseUrl) {
  // 1) media:content, media:thumbnail, enclosure
  const attrPatterns = [
    /<media:content\b[^>]*\burl=["']([^"']+)["'][^>]*>/gi,
    /<media:thumbnail\b[^>]*\burl=["']([^"']+)["'][^>]*>/gi,
    /<enclosure\b[^>]*\burl=["']([^"']+)["'][^>]*>/gi,
    /<itunes:image\b[^>]*\bhref=["']([^"']+)["'][^>]*>/gi
  ];
  for (const re of attrPatterns) {
    let m;
    while ((m = re.exec(block)) !== null) {
      const tagStr = m[0].toLowerCase();
      if (tagStr.includes('enclosure') && tagStr.includes('type=') && !tagStr.includes('image')) continue;
      if (tagStr.includes('medium="video"') || tagStr.includes('medium="audio"')) continue;
      if (tagStr.includes('type="video/') || tagStr.includes('type="audio/')) continue;
      const url = normalizeImageUrl(m[1], baseUrl);
      if (url) return url;
    }
  }

  // 2) <image><url>...</url></image>
  const imgUrlTag = block.match(/<image\b[^>]*>[\s\S]*?<url[^>]*>([\s\S]*?)<\/url>/i);
  if (imgUrlTag?.[1]) {
    const url = normalizeImageUrl(stripTagsAndClean(imgUrlTag[1]), baseUrl);
    if (url) return url;
  }

  // 3) <img src="..."> dentro de description ou content:encoded
  const htmlMatch = block.match(/<img\b[^>]*\b(?:src|data-src|data-lazy-src)=["']([^"']+)["'][^>]*>/i);
  if (htmlMatch?.[1]) {
    const url = normalizeImageUrl(htmlMatch[1], baseUrl);
    if (url) return url;
  }

  return '';
}

async function fetchOgImage(articleUrl) {
  if (!articleUrl) return '';
  const cached = ogCache.get(articleUrl);
  if (cached && Date.now() - cached.ts < OG_CACHE_TTL_MS) {
    return cached.img;
  }

  let img = '';
  try {
    if (!(await isSafePublicUrl(articleUrl))) return '';
    const res = await fetch(articleUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; SocieteBot/1.0)',
        Accept: 'text/html,application/xhtml+xml'
      },
      signal: AbortSignal.timeout(2200)
    });
    if (res.ok) {
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('text/html') || ct.includes('xhtml') || !ct) {
        // Lê apenas os primeiros ~48 KB do <head> para ser extremamente rápido
        const reader = res.body?.getReader?.();
        let headHtml = '';
        if (reader) {
          const dec = new TextDecoder('utf-8', { fatal: false });
          while (headHtml.length < 48000) {
            const { done, value } = await reader.read();
            if (done) break;
            headHtml += dec.decode(value, { stream: true });
            if (headHtml.includes('</head>')) break;
          }
          reader.cancel().catch(() => {});
        } else {
          headHtml = (await res.text()).slice(0, 48000);
        }

        const metaPatterns = [
          /<meta\b[^>]*\bproperty=["']og:image(?::secure_url)?["'][^>]*\bcontent=["']([^"']+)["'][^>]*>/i,
          /<meta\b[^>]*\bcontent=["']([^"']+)["'][^>]*\bproperty=["']og:image(?::secure_url)?["'][^>]*>/i,
          /<meta\b[^>]*\bname=["']twitter:image(?::src)?["'][^>]*\bcontent=["']([^"']+)["'][^>]*>/i,
          /<meta\b[^>]*\bcontent=["']([^"']+)["'][^>]*\bname=["']twitter:image(?::src)?["'][^>]*>/i
        ];
        for (const pat of metaPatterns) {
          const m = headHtml.match(pat);
          if (m?.[1]) {
            img = normalizeImageUrl(m[1], res.url || articleUrl);
            if (img) break;
          }
        }
      }
    }
  } catch {
    img = '';
  }

  if (ogCache.size > 1500) {
    const firstKey = ogCache.keys().next().value;
    if (firstKey !== undefined) ogCache.delete(firstKey);
  }
  ogCache.set(articleUrl, { ts: Date.now(), img });
  return img;
}

function parseFeedXml(xmlText, feedUrl, limit = 6) {
  const items = [];
  const isAtom = /<feed[\s>]/i.test(xmlText) && !/<rss[\s>]/i.test(xmlText);
  const blockRegex = isAtom ? /<entry\b[^>]*>([\s\S]*?)<\/entry>/gi : /<item\b[^>]*>([\s\S]*?)<\/item>/gi;

  let m;
  while ((m = blockRegex.exec(xmlText)) !== null && items.length < limit) {
    const block = m[1];
    const title = stripTagsAndClean(extractTagValue(block, ['title']));
    if (!title) continue;

    let link = '';
    if (isAtom) {
      const altLink = block.match(/<link\b[^>]*\brel=["']alternate["'][^>]*\bhref=["']([^"']+)["'][^>]*>/i)
        || block.match(/<link\b[^>]*\bhref=["']([^"']+)["'][^>]*>/i);
      if (altLink?.[1]) link = decodeEntities(altLink[1]).trim();
    } else {
      link = stripTagsAndClean(extractTagValue(block, ['link']));
      if (!link) {
        const guidVal = stripTagsAndClean(extractTagValue(block, ['guid']));
        if (guidVal.startsWith('http')) link = guidVal;
      }
    }
    if (link) {
      try { link = new URL(link, feedUrl).href; } catch {}
    }

    const rawContent = extractTagValue(block, ['content:encoded', 'description', 'summary', 'content']);
    const description = stripTagsAndClean(rawContent).slice(0, 240);
    const author = stripTagsAndClean(extractTagValue(block, ['dc:creator', 'author', 'name']))
      .replace(/<[^>]*>/g, '')
      .slice(0, 60);
    const pubDate = stripTagsAndClean(extractTagValue(block, ['pubDate', 'published', 'updated', 'dc:date']));
    const guid = stripTagsAndClean(extractTagValue(block, ['guid', 'id'])) || link || title;
    const thumbnail = extractImageFromItemBlock(block, link || feedUrl);

    items.push({
      guid,
      title,
      link,
      description,
      author,
      pubDate,
      thumbnail
    });
  }

  return items;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');

  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'GET') return res.status(405).json({ ok: false, error: 'Method not allowed' });

  const feedUrl = String(req.query?.url || '').trim();
  const limit = Math.min(12, Math.max(1, Number(req.query?.limit || 5)));

  if (!feedUrl || !(await isSafePublicUrl(feedUrl))) {
    return res.status(400).json({ ok: false, error: 'URL de feed inválida' });
  }

  const cacheKey = `${limit}:${feedUrl}`;
  const cached = feedCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < FEED_CACHE_TTL_MS) {
    return res.status(200).json({ ok: true, cached: true, items: cached.items });
  }

  try {
    const response = await fetch(feedUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8'
      },
      signal: AbortSignal.timeout(9000)
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const buf = await response.arrayBuffer();
    const xmlText = decodeBufferWithDetectedCharset(buf, response.headers.get('content-type') || '');
    const items = parseFeedXml(xmlText, feedUrl, limit);

    // Enriquece imagens via og:image para matérias que vieram sem miniatura no XML
    const missingImgItems = items.filter((it) => !it.thumbnail && it.link && it.link.startsWith('http')).slice(0, 5);
    if (missingImgItems.length) {
      await Promise.allSettled(
        missingImgItems.map(async (it) => {
          const ogImg = await fetchOgImage(it.link);
          if (ogImg) it.thumbnail = ogImg;
        })
      );
    }

    if (feedCache.size > 300) {
      const firstKey = feedCache.keys().next().value;
      if (firstKey !== undefined) feedCache.delete(firstKey);
    }
    feedCache.set(cacheKey, { ts: Date.now(), items });

    return res.status(200).json({ ok: true, cached: false, items });
  } catch (err) {
    return res.status(502).json({ ok: false, error: err?.message || 'Falha ao ler RSS' });
  }
}
