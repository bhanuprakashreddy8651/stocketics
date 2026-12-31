import { FunctionsHttpError } from '@supabase/supabase-js';
import { useEffect, useMemo, useState } from 'react';
import { call, db, table, useData } from './core';
import { tradingHours } from './marketHours';

/* Live prices. They come from the "market" service in Supabase, which reads a free public feed. */
export type Kind = 'index' | 'stock' | 'commodity' | 'forex';
export interface Instrument { symbol: string; label: string; kind: Kind; position: number }
export type Candle = [time: number, open: number, high: number, low: number, close: number, volume: number];
export interface Quote { symbol: string; price: number; previous: number; low: number | null; high: number | null; currency: string; time: number; points: [number, number][]; candles?: Candle[] }
export interface LiveCall { id: string; symbol: string; segment: string; side: 'Buy' | 'Sell'; timeframe: string; entry: number; target: number; target2: number | null; stop_loss: number; plans: string[]; status: 'Shared' | 'Closed'; result: string | null; exit_price: number | null; author_name: string; shared_at: string | null; closed_at: string | null; last_price: number | null; last_price_at: string | null }
export const KIND_NAMES: Record<Kind, string> = { index: 'Index', stock: 'Share', commodity: 'Commodity', forex: 'Currency' };
export const TIMEFRAMES = ['1m', '5m', '15m', '1h', '1D', '1W'] as const;
export type Timeframe = typeof TIMEFRAMES[number];

interface Reply { quotes: Quote[]; unknown: string[]; failed: boolean }
export async function askMarket(symbols: string[], range: string): Promise<Reply> {
  const { data, error } = await db().functions.invoke<Reply>('market', { body: { symbols, range } });
  if (error instanceof FunctionsHttpError) { const status = (error.context as Response).status; const body = await error.context.json().catch(() => null); throw new Error(status === 404 ? 'Live prices are not switched on yet.' : body?.error || 'Prices are not available right now.'); }
  if (error || !data) throw new Error('Prices are not available right now.');
  return data;
}

const INDEXES: Record<string, string> = { NIFTY: '^NSEI', NIFTY50: '^NSEI', BANKNIFTY: '^NSEBANK', FINNIFTY: 'NIFTY_FIN_SERVICE.NS', SENSEX: '^BSESN' };
const METALS: [RegExp, string][] = [[/^GOLD/, 'GC=F'], [/^SILVER/, 'SI=F'], [/^CRUDE/, 'CL=F'], [/^NATURALGAS/, 'NG=F'], [/^COPPER/, 'HG=F']];
/** The price a call follows. For options, futures and commodities the free feed only has the underlying. */
export function follows(c: Pick<LiveCall, 'symbol' | 'segment'>): { symbol: string; exact: boolean } | null {
  const text = c.symbol.trim().toUpperCase(); const word = text.split(/\s+/)[0]; const share = (s: string) => /^[A-Z0-9][A-Z0-9&-]*$/.test(s) ? `${s}.NS` : null;
  if (c.segment === 'Commodity') { const m = METALS.find(([test]) => test.test(word)); return m ? { symbol: m[1], exact: false } : null; }
  if (c.segment === 'Currency') return /^(USD|EUR|GBP|JPY)INR$/.test(word) ? { symbol: `${word}=X`, exact: false } : null;
  if (INDEXES[word]) return { symbol: INDEXES[word], exact: false };
  const symbol = share(c.segment === 'Equity (cash)' ? text.replace(/\s+/g, '') : word); return symbol ? { symbol, exact: c.segment === 'Equity (cash)' } : null;
}
export type CallState = 'Target 2 reached' | 'Target 1 reached' | 'Stop loss reached' | 'In profit' | 'Below entry' | 'No price yet';
export function progress(c: LiveCall, price: number | null) {
  const up = c.side === 'Buy' ? 1 : -1, far = c.target2 ?? c.target;
  if (price == null) return { state: 'No price yet' as CallState, points: null, percent: null, at: 0 };
  const run = (price - c.entry) * up; const past = (level: number) => (price - level) * up >= 0;
  const state: CallState = c.target2 && past(c.target2) ? 'Target 2 reached' : past(c.target) ? 'Target 1 reached' : (price - c.stop_loss) * up <= 0 ? 'Stop loss reached' : run > 0 ? 'In profit' : 'Below entry';
  return { state, points: Math.round(run * 100) / 100, percent: Math.round(run / c.entry * 10000) / 100, at: Math.min(100, Math.max(0, (price - c.stop_loss) / (far - c.stop_loss) * 100)) };
}
export const callPrice = (c: LiveCall, quotes: Map<string, Quote>) => { if (c.status === 'Closed') return c.exit_price; const f = follows(c); return f?.exact ? quotes.get(f.symbol)?.price ?? null : c.last_price; };

export const change = (q: Quote) => q.price - q.previous; export const changePercent = (q: Quote) => q.previous ? change(q) / q.previous * 100 : 0;
export const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '\u2212' : ''}${Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const priced = (n: number, currency = 'INR') => `${currency === 'USD' ? '$' : '\u20B9'}${Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const time = (at: number) => new Date(at).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' });
export const timeFull = (at: number) => new Date(at).toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata' });
/** On a holiday no new price arrives, so an old price also means closed. */
export const isOpen = (index?: Quote, now = Date.now()) => tradingHours(now) && !!index && now / 1000 - index.time < 1800;

/** The shared list, the open calls and their prices. Prices refresh every 30 seconds while the screen is being looked at. */
export function useMarket() {
  const items = useData(() => table<Instrument>('market_symbols', 'position').then(r => r.sort((a, b) => a.position - b.position || a.label.localeCompare(b.label))), [], 'market-list');
  const calls = useData(() => call<LiveCall[]>('live_calls'), [], 'live-calls');
  const symbols = useMemo(() => items.data && calls.data ? [...new Set([...items.data.map(i => i.symbol), ...calls.data.flatMap(c => follows(c)?.symbol ?? [])])] : [], [items.data, calls.data]);
  const [state, set] = useState<{ quotes: Map<string, Quote>; error: string; at: number }>({ quotes: new Map(), error: '', at: 0 }); const [turn, setTurn] = useState(0); const [busy, setBusy] = useState(false); const key = symbols.join();
  useEffect(() => {
    if (!key) return; let live = true; const all = key.split(',');
    const load = async () => { if (document.hidden) return; setBusy(true);
      try { const parts = await Promise.all(Array.from({ length: Math.ceil(all.length / 40) }, (_, i) => askMarket(all.slice(i * 40, i * 40 + 40), 'day'))); if (live) set(old => ({ quotes: new Map([...old.quotes, ...parts.flatMap(p => p.quotes).map(q => [q.symbol, q] as const)]), error: parts.every(p => p.failed && !p.quotes.length) ? 'Prices are not available right now.' : '', at: Date.now() })); }
      catch (reason) { if (live) set(old => ({ ...old, error: reason instanceof Error ? reason.message : 'Prices are not available right now.' })); }
      if (live) setBusy(false); };
    void load(); const t = setInterval(() => void load(), 30000); const back = () => { if (!document.hidden) void load(); }; document.addEventListener('visibilitychange', back);
    return () => { live = false; clearInterval(t); document.removeEventListener('visibilitychange', back); };
  }, [key, turn]);
  return { items: items.data ?? [], calls: calls.data ?? [], quotes: state.quotes, updated: state.at, busy, loading: items.loading || calls.loading, error: items.error ?? calls.error ?? state.error, open: isOpen(state.quotes.get('^NSEI'), state.at || undefined), refresh: () => { items.reload(); calls.reload(); setTurn(t => t + 1); } };
}
