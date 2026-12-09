// Serverless proxy de cotações para ações B3, FIIs, ETFs, índices, moedas e cripto
import suggestHandler from '../lib/handlers/suggest.js';
const QUOTE_CACHE_TTL_MS = 60 * 1000; // 60 segundos
const quoteCache = new Map();

const SYMBOL_ALIASES = {
  IBOV: '^BVSP',
  IBOVESPA: '^BVSP',
  IFIX: 'IFIX.SA',
  SP500: '^GSPC',
  NASDAQ: '^IXIC',
  DOLAR: 'USDBRL=X',
  USD: 'USDBRL=X',
  EURO: 'EURBRL=X',
  EUR: 'EURBRL=X',
  LIBRA: 'GBPBRL=X',
  GBP: 'GBPBRL=X',
  BTC: 'BTC-USD',
  BITCOIN: 'BTC-USD',
  ETH: 'ETH-USD',
  ETHEREUM: 'ETH-USD',
  SOL: 'SOL-USD',
  SOLANA: 'SOL-USD'
};

function resolveYahooSymbol(rawInput) {
  const clean = String(rawInput || '').trim().toUpperCase().replace(/[^A-Z0-9.=^-]/g, '');
  if (!clean) return '';
  if (SYMBOL_ALIASES[clean]) return SYMBOL_ALIASES[clean];
  // Padrão de ticker B3 (Ações 3/4/5/6, Units 11, FIIs 11, ETFs 11, BDRs 34/35/39)
  if (/^[A-Z]{4}\d{1,2}$/.test(clean) && !clean.includes('.')) {
    return `${clean}.SA`;
  }
  return clean;
}

async function fetchSingleQuote(rawInput) {
  const inputSymbol = String(rawInput || '').trim().toUpperCase().slice(0, 24);
  const yahooSymbol = resolveYahooSymbol(inputSymbol);
  if (!yahooSymbol) return { symbol: inputSymbol, ok: false, error: 'Ticker inválido' };

  const cached = quoteCache.get(yahooSymbol);
  if (cached && Date.now() - cached.ts < QUOTE_CACHE_TTL_MS) {
    return { ...cached.data, symbol: inputSymbol, cached: true };
  }

  // 1) Yahoo Finance v8 chart (suporta B3 .SA, FIIs, ETFs, Índices, EUA, Moedas e Cripto)
  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol)}?interval=1d&range=2d`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0.0.0 Safari/537.36' },
      signal: AbortSignal.timeout(5500)
    });
    if (res.ok) {
      const json = await res.json();
      const meta = json?.chart?.result?.[0]?.meta;
      const price = Number(meta?.regularMarketPrice);
      const prev = Number(meta?.chartPreviousClose ?? meta?.previousClose ?? price);
      if (Number.isFinite(price) && price > 0) {
        const changePct = prev > 0 ? ((price - prev) / prev) * 100 : 0;
        const data = {
          symbol: inputSymbol,
          yahooSymbol,
          name: meta?.shortName || meta?.longName || inputSymbol,
          price,
          currency: meta?.currency || (yahooSymbol.endsWith('.SA') || yahooSymbol.includes('BRL') ? 'BRL' : 'USD'),
          changePct: Number.isFinite(changePct) ? changePct : 0,
          source: 'Yahoo Finance',
          ok: true
        };
        quoteCache.set(yahooSymbol, { ts: Date.now(), data });
        return data;
      }
    }
  } catch {}

  // 2) Fallback Brapi para tickers B3 sem sufixo
  const b3Clean = yahooSymbol.replace(/\.SA$/, '');
  if (/^[A-Z]{4}\d{1,2}$/.test(b3Clean)) {
    try {
      const r = await fetch(`https://brapi.dev/api/quote/${encodeURIComponent(b3Clean)}`, {
        signal: AbortSignal.timeout(5000)
      });
      if (r.ok) {
        const j = await r.json();
        const item = j?.results?.[0];
        const price = Number(item?.regularMarketPrice);
        if (Number.isFinite(price) && price > 0) {
          const data = {
            symbol: inputSymbol,
            yahooSymbol,
            name: item?.shortName || item?.longName || b3Clean,
            price,
            currency: item?.currency || 'BRL',
            changePct: Number(item?.regularMarketChangePercent || 0),
            source: 'Brapi B3',
            ok: true
          };
          quoteCache.set(yahooSymbol, { ts: Date.now(), data });
          return data;
        }
      }
    } catch {}
  }

  return { symbol: inputSymbol, yahooSymbol, ok: false, error: 'Cotação não encontrada' };
}

export default async function handler(req, res) {
  if (req.query?.mode === 'suggest' || String(req.url || '').includes('/suggest')) {
    return suggestHandler(req, res);
  }
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=180');

  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'GET') return res.status(405).json({ ok: false, error: 'Method not allowed' });

  const raw = String(req.query?.symbols || req.query?.symbol || '').trim();
  if (!raw) {
    return res.status(400).json({ ok: false, error: 'Informe ao menos um código em ?symbols=' });
  }

  const symbols = [...new Set(raw.split(',').map((s) => s.trim()).filter(Boolean))].slice(0, 15);
  const quotes = await Promise.all(symbols.map((sym) => fetchSingleQuote(sym)));
  return res.status(200).json({ ok: true, quotes });
}
