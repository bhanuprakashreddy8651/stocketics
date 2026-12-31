import { useEffect, useRef, useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, Target } from 'lucide-react';
import { go } from './core';
import { callPrice, change, changePercent, priced, progress, signed, time, useMarket } from './market';
import { Spark } from './Spark';

const MAIN = ['^NSEI', '^BSESN', '^NSEBANK'];
/** Shown only while the market is open. The market at a glance, on the first screen of everyone who follows it: the main indices, then the open calls, then the rest of the list. */
export default function MarketStrip() {
  const m = useMarket(); const row = useRef<HTMLDivElement>(null); const [edge, setEdge] = useState({ left: false, right: false });
  const listed = m.items.flatMap(i => { const q = m.quotes.get(i.symbol); return q ? [{ ...i, q }] : []; }); const open = m.calls.filter(c => c.status === 'Shared').map(c => { const price = callPrice(c, m.quotes); return { c, price, p: progress(c, price) }; }); const winning = open.filter(x => (x.p.points ?? 0) > 0).length;
  const look = () => { const e = row.current; if (e) setEdge({ left: e.scrollLeft > 4, right: e.scrollLeft + e.clientWidth < e.scrollWidth - 4 }); };
  useEffect(() => { look(); window.addEventListener('resize', look); return () => window.removeEventListener('resize', look); }, [listed.length, open.length, m.open]);
  const move = (way: number) => row.current?.scrollBy({ left: way * row.current.clientWidth * .8, behavior: 'smooth' });
  const price = ({ symbol, label, q }: typeof listed[number]) => { const up = change(q) >= 0; return <button key={symbol} className={`pulse-item ${up ? 'is-up' : 'is-down'}`} onClick={() => go(`market/${encodeURIComponent(symbol)}`)} title={`Open the ${label} chart`}><span><b>{label}</b><strong className="num">{priced(q.price, q.currency)}</strong></span><span><Spark quote={q} width={52} /><em className="num">{signed(changePercent(q))}%</em></span></button>; };
  if (!m.open) return null;
  return <section className="pulse" aria-label="Live market"><button className="pulse-state" onClick={() => go('market')} title="Open the live market"><span><i className="live" /><b>Market open</b></span><small>Updated {time(m.updated)}</small></button>
    <div className="pulse-window">{(edge.left || edge.right) && <button className="pulse-move" aria-label="Earlier prices" disabled={!edge.left} onClick={() => move(-1)}><ChevronLeft size={16} /></button>}
      <div className="pulse-row" ref={row} onScroll={look}>{listed.length || (m.error && open.length) ? <>{listed.filter(i => MAIN.includes(i.symbol)).map(price)}
        {open.map(({ c, price: at, p }) => <button key={c.id} className={`pulse-item is-call ${p.points == null ? '' : p.points >= 0 ? 'is-up' : 'is-down'}`} onClick={() => go(`market/${c.id}`)} title={`Follow ${c.symbol}`}><span><b><u className={c.side === 'Buy' ? 'buy' : 'sell'}>{c.side}</u>{c.symbol}</b><strong className="num">{at == null ? 'No price yet' : priced(at)}</strong></span><span><span className="pulse-bar" aria-hidden="true"><i style={{ width: `${p.at}%` }} /></span><em className="num">{p.points == null ? 'Waiting' : `${signed(p.percent!)}%`}</em></span></button>)}
        {listed.filter(i => !MAIN.includes(i.symbol)).map(price)}</> : <p className="muted small">{m.error || 'Getting prices\u2026'}</p>}</div>
      {(edge.left || edge.right) && <button className="pulse-move" aria-label="More prices" disabled={!edge.right} onClick={() => move(1)}><ChevronRight size={16} /></button>}</div>
    <button className="pulse-calls" onClick={() => go('market/calls')}><Target size={18} /><span><b>{open.length} open {open.length === 1 ? 'call' : 'calls'}</b><small>{open.length ? `${winning} in profit` : 'Research calls'}</small></span><ArrowRight size={15} /></button></section>;
}
