// Endpoint de sugestões de pesquisa em tempo real (Google, Bing, DuckDuckGo, YouTube e Wikipédia)
function clampQuery(val) {
  return String(val || '').trim().slice(0, 140);
}

async function fetchJson(url, timeoutMs = 2400) {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; SocieteUniversal/2.0)',
      'Accept': 'application/json, text/javascript, */*'
    }
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.json();
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'public, max-age=120, s-maxage=300');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  const q = clampQuery(req.query?.q || '');
  const lang = clampQuery(req.query?.lang || 'pt-BR') || 'pt-BR';
  const wikiLang = lang.toLowerCase().startsWith('en') ? 'en' : lang.toLowerCase().startsWith('es') ? 'es' : 'pt';

  if (!q || q.length < 2) {
    return res.status(200).json({ ok: true, query: q, suggestions: [], bySource: {} });
  }

  const encQ = encodeURIComponent(q);
  const hl = encodeURIComponent(lang);

  const [googleRes, bingRes, ddgRes, ytRes, wikiRes] = await Promise.allSettled([
    fetchJson(`https://suggestqueries.google.com/complete/search?client=firefox&hl=${hl}&q=${encQ}`),
    fetchJson(`https://api.bing.com/qsonhs.aspx?q=${encQ}`),
    fetchJson(`https://duckduckgo.com/ac/?q=${encQ}&type=list`),
    fetchJson(`https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&hl=${hl}&q=${encQ}`),
    fetchJson(`https://${wikiLang}.wikipedia.org/w/api.php?action=opensearch&search=${encQ}&limit=5&namespace=0&format=json`)
  ]);

  const google = googleRes.status === 'fulfilled' && Array.isArray(googleRes.value?.[1])
    ? googleRes.value[1].map(s => String(s || '').trim()).filter(Boolean).slice(0, 8)
    : [];

  const bing = [];
  if (bingRes.status === 'fulfilled' && Array.isArray(bingRes.value?.AS?.Results)) {
    for (const grp of bingRes.value.AS.Results) {
      for (const item of (grp?.Suggests || [])) {
        const txt = String(item?.Txt || '').trim();
        if (txt && !bing.includes(txt)) bing.push(txt);
        if (bing.length >= 8) break;
      }
      if (bing.length >= 8) break;
    }
  }

  const duckduckgo = ddgRes.status === 'fulfilled' && Array.isArray(ddgRes.value?.[1])
    ? ddgRes.value[1].map(s => String(s || '').trim()).filter(Boolean).slice(0, 8)
    : [];

  const youtube = ytRes.status === 'fulfilled' && Array.isArray(ytRes.value?.[1])
    ? ytRes.value[1].map(s => String(s || '').trim()).filter(Boolean).slice(0, 6)
    : [];

  const wikipedia = [];
  if (wikiRes.status === 'fulfilled' && Array.isArray(wikiRes.value?.[1])) {
    const titles = wikiRes.value[1] || [];
    const urls = wikiRes.value[3] || [];
    titles.forEach((t, idx) => {
      const text = String(t || '').trim();
      const url = String(urls[idx] || '').trim();
      if (text) wikipedia.push({ text, url });
    });
  }

  // Merge deduplicated list preserving source provenance
  const mergedMap = new Map();
  const addEntry = (text, source, url = '') => {
    const clean = String(text || '').trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (!mergedMap.has(key)) {
      mergedMap.set(key, { text: clean, sources: [source], url: url || '' });
    } else {
      const existing = mergedMap.get(key);
      if (!existing.sources.includes(source)) existing.sources.push(source);
      if (url && !existing.url) existing.url = url;
    }
  };

  const maxLen = Math.max(google.length, bing.length, duckduckgo.length, youtube.length, wikipedia.length);
  for (let i = 0; i < maxLen; i++) {
    if (google[i]) addEntry(google[i], 'Google');
    if (bing[i]) addEntry(bing[i], 'Bing');
    if (duckduckgo[i]) addEntry(duckduckgo[i], 'DuckDuckGo');
    if (wikipedia[i]) addEntry(wikipedia[i].text, 'Wikipédia', wikipedia[i].url);
    if (youtube[i]) addEntry(youtube[i], 'YouTube');
  }

  return res.status(200).json({
    ok: true,
    query: q,
    suggestions: [...mergedMap.values()].slice(0, 14),
    bySource: { google, bing, duckduckgo, youtube, wikipedia }
  });
}
