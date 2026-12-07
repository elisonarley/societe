// Serverless proxy de papéis de parede dinâmicos (Bing, NASA APOD, Art Institute / Wikimedia) com cache
const CACHE_TTL_MS = 3600 * 1000; // 1 hora
const wallpaperCache = new Map();

async function fetchJson(url, timeoutMs = 6000) {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: { 'User-Agent': 'SocieteUniversal/2.0' }
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.json();
}

async function getBingWallpaper() {
  const data = await fetchJson('https://www.bing.com/HPImageArchive.aspx?format=js&idx=0&n=1&mkt=pt-BR', 6000);
  const img = data?.images?.[0];
  if (!img?.url) throw new Error('Bing sem imagem');
  const fullUrl = img.url.startsWith('http') ? img.url : `https://www.bing.com${img.url}`;
  return {
    source: 'bing',
    url: fullUrl,
    title: img.title || 'Bing Imagem do Dia',
    credit: img.copyright || 'Microsoft Bing',
    link: img.copyrightlink && img.copyrightlink.startsWith('http') ? img.copyrightlink : 'https://www.bing.com/'
  };
}

async function getNasaWallpaper() {
  const apiKey = (process.env.NASA_API_KEY || 'DEMO_KEY').trim();
  try {
    const data = await fetchJson(`https://api.nasa.gov/planetary/apod?api_key=${encodeURIComponent(apiKey)}`, 5500);
    if (data?.media_type === 'image' && (data.hdurl || data.url)) {
      return {
        source: 'nasa',
        url: String(data.hdurl || data.url).replace(/^http:\/\//i, 'https://'),
        title: data.title || 'NASA Astronomy Picture of the Day',
        credit: data.copyright ? `NASA APOD · ${String(data.copyright).trim()}` : 'NASA APOD',
        link: 'https://apod.nasa.gov/apod/'
      };
    }
  } catch {}

  // Fallback confiável com imagens astronômicas públicas da NASA Media API
  const daySeed = new Date().getDate() % 5;
  const queries = ['nebula hubble', 'deep space galaxy', 'james webb telescope', 'earth from iss', 'aurora borealis space'];
  const q = queries[daySeed];
  const media = await fetchJson(`https://images-api.nasa.gov/search?q=${encodeURIComponent(q)}&media_type=image&page=1`, 7000);
  const items = (media?.collection?.items || []).filter((it) => it?.links?.[0]?.href);
  if (!items.length) throw new Error('NASA sem imagem');
  const pick = items[new Date().getHours() % Math.min(items.length, 8)];
  const info = pick.data?.[0] || {};
  return {
    source: 'nasa',
    url: String(pick.links[0].href).replace(/^http:\/\//i, 'https://'),
    title: info.title || 'NASA Deep Space',
    credit: info.center ? `NASA Media · ${info.center}` : 'NASA Media Library',
    link: info.nasa_id ? `https://images.nasa.gov/details/${encodeURIComponent(info.nasa_id)}` : 'https://images.nasa.gov/'
  };
}

async function getArtWallpaper() {
  try {
    const page = (new Date().getDate() % 12) + 1;
    const data = await fetchJson(
      `https://api.artic.edu/api/v1/artworks/search?q=landscape+painting&query[term][is_public_domain]=true&fields=id,title,artist_display,image_id&page=${page}&limit=10`,
      6500
    );
    const items = (data?.data || []).filter((a) => a && a.image_id);
    if (items.length) {
      const art = items[new Date().getHours() % items.length];
      return {
        source: 'art',
        url: `https://www.artic.edu/iiif/2/${encodeURIComponent(art.image_id)}/full/1686,/0/default.jpg`,
        title: art.title || 'Obra em Domínio Público',
        credit: `Art Institute of Chicago · ${(art.artist_display || 'Acervo Público').split('\n')[0]}`,
        link: `https://www.artic.edu/artworks/${art.id}`
      };
    }
  } catch {}

  // Fallback: Wikimedia Commons Picture of the Day
  const now = new Date();
  const iso = now.toISOString().slice(0, 10);
  const wiki = await fetchJson(
    `https://commons.wikimedia.org/w/api.php?action=query&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=1920&generator=images&titles=Template:Potd/${iso}&format=json&origin=*`,
    6500
  );
  const pages = Object.values(wiki?.query?.pages || {});
  const imgInfo = pages[0]?.imageinfo?.[0];
  if (!imgInfo?.thumburl && !imgInfo?.url) throw new Error('Arte indisponível');
  return {
    source: 'art',
    url: imgInfo.thumburl || imgInfo.url,
    title: 'Imagem em Destaque · Wikimedia Commons',
    credit: 'Wikimedia Commons · Domínio Público',
    link: imgInfo.descriptionurl || 'https://commons.wikimedia.org/'
  };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  if (req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  const source = String(req.query?.source || 'bing').toLowerCase().trim();
  if (!['bing', 'nasa', 'art'].includes(source)) {
    return res.status(400).json({ ok: false, error: 'Fonte inválida (use bing, nasa ou art)' });
  }

  const cached = wallpaperCache.get(source);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return res.status(200).json({ ok: true, cached: true, ...cached.payload });
  }

  try {
    let payload;
    if (source === 'bing') payload = await getBingWallpaper();
    else if (source === 'nasa') payload = await getNasaWallpaper();
    else payload = await getArtWallpaper();

    wallpaperCache.set(source, { ts: Date.now(), payload });
    return res.status(200).json({ ok: true, cached: false, ...payload });
  } catch (err) {
    return res.status(502).json({ ok: false, error: err?.message || 'Não foi possível obter o papel de parede' });
  }
}
