// Prices from Yahoo Finance's public chart feed. It is free and unofficial: NSE and BSE prices can be delayed,
// and it has no option or futures contracts for India.
export interface Quote { symbol: string; price: number; previous: number; low: number | null; high: number | null; currency: string; time: number; points: [number, number][]; candles?: Candle[] }
/** Time, open, high, low, close, volume. */
export type Candle = [number, number, number, number, number, number];
const RANGES: Record<string, [string, string]> = { day: ['1d', '5m'], '1m': ['1d', '1m'], '5m': ['5d', '5m'], '15m': ['1mo', '15m'], '1h': ['3mo', '60m'], '1D': ['1y', '1d'], '1W': ['5y', '1wk'] };
const INDEX = new Set(['^NSEI', '^BSESN', '^NSEBANK', 'NIFTY_FIN_SERVICE.NS', 'USDINR=X', 'EURINR=X', 'GBPINR=X', 'JPYINR=X', 'GC=F', 'SI=F', 'CL=F', 'NG=F', 'HG=F']);
export const known = (s: unknown): s is string => typeof s === 'string' && (INDEX.has(s) || /^[A-Z0-9][A-Z0-9&-]{0,24}\.(NS|BO)$/.test(s));
export const isRange = (r: unknown): r is string => typeof r === 'string' && Object.hasOwn(RANGES, r);

const kept = new Map<string, { at: number; quote: Promise<Quote | null> }>();
async function fetchQuote(symbol: string, range: string): Promise<Quote | null> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${RANGES[range][0]}&interval=${RANGES[range][1]}`;
  const response = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(8000) });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Price feed answered ${response.status}`);
  const result = (await response.json())?.chart?.result?.[0]; const meta = result?.meta;
  if (!meta || !(meta.regularMarketPrice > 0)) return null;
  const bars = result.indicators?.quote?.[0] ?? {}; const closes: (number | null)[] = bars.close ?? [];
  const points = (result.timestamp ?? []).map((t: number, i: number) => [t, closes[i]]).filter((p: [number, number | null]) => p[1] != null) as [number, number][];
  const candles = range === 'day' ? undefined : (result.timestamp ?? []).flatMap((t: number, i: number) => [bars.open?.[i], bars.high?.[i], bars.low?.[i], bars.close?.[i]].some(v => v == null) ? [] : [[t, bars.open[i], bars.high[i], bars.low[i], bars.close[i], bars.volume?.[i] ?? 0] as Candle]);
  return { symbol, price: meta.regularMarketPrice, previous: meta.chartPreviousClose ?? meta.previousClose ?? meta.regularMarketPrice, low: meta.regularMarketDayLow ?? null, high: meta.regularMarketDayHigh ?? null, currency: meta.currency ?? 'INR', time: meta.regularMarketTime, points: candles ? [] : points, candles };
}
/** Everyone looking at the same price within 15 seconds shares one request. */
export async function quotes(symbols: string[], range: string) {
  const now = Date.now(); if (kept.size > 400) kept.clear();
  const results = await Promise.allSettled(symbols.map(symbol => {
    const key = `${symbol}|${range}`; const old = kept.get(key); if (old && now - old.at < (range === 'day' || range === '1m' ? 15000 : 120000)) return old.quote;
    const quote = fetchQuote(symbol, range); kept.set(key, { at: now, quote }); quote.catch(() => { if (kept.get(key)?.quote === quote) kept.delete(key); }); return quote;
  }));
  const found = results.flatMap(r => r.status === 'fulfilled' && r.value ? [r.value] : []);
  return { quotes: found, unknown: symbols.filter((_, i) => { const r = results[i]; return r.status === 'fulfilled' && !r.value; }), failed: results.some(r => r.status === 'rejected') };
}
