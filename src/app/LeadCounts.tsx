import { ArrowRight, Database } from 'lucide-react';
import { groupLanguages } from '../utils/leadLanguages';
import { count } from './core';
import type { Rank } from './Ranks';

const share = (n: number, total: number) => { const p = total ? n / total * 100 : 0; return p > 0 && p < 1 ? 'under 1%' : `${Math.round(p)}%`; };
/** How many leads wait: the total, then every language with its share. A language opens the form that gives its leads out. */
export function LeadCounts({ label, note, rows: all, onPick }: { label: string; note: string; rows: Rank[]; onPick?: (language: string) => void }) {
  const rows = groupLanguages(all, (a, b) => ({ ...a, n: a.n + b.n })); const other = rows.find(r => r.name === 'Other languages')?.n ?? 0;
  const total = rows.reduce((n, r) => n + r.n, 0); const known = rows.filter(r => !['Not set', 'Other languages'].includes(r.name)).sort((a, b) => b.n - a.n); const unset = rows.find(r => r.name === 'Not set')?.n ?? 0;
  return <section className="lead-counts" aria-label={label}>
    <div className="lead-total"><i aria-hidden="true"><Database size={20} /></i><strong className="num">{count(total)}</strong><span>{label}</span><small>{total ? `${known.length} ${known.length === 1 ? 'language' : 'languages'}` : note}</small></div>
    {total > 0 && <ul>{known.map(r => <li key={r.name}><button disabled={!onPick} onClick={() => onPick?.(r.name)} title={onPick ? `Give ${r.name} leads` : undefined}><span>{r.name}</span><strong className="num">{count(r.n)}</strong><span className="meter" aria-hidden="true"><i style={{ width: `${Math.max(1.5, r.n / total * 100)}%` }} /></span><small>{share(r.n, total)}{onPick && <em>Give leads<ArrowRight size={13} aria-hidden="true" /></em>}</small></button></li>)}
      {other > 0 && <li><button className="is-unset" disabled><span>Other languages</span><strong className="num">{count(other)}</strong><span className="meter" aria-hidden="true"><i style={{ width: `${Math.max(1.5, other / total * 100)}%` }} /></span><small>{share(other, total)}</small></button></li>}
      {unset > 0 && <li><button className="is-unset" disabled><span>No language</span><strong className="num">{count(unset)}</strong><span className="meter" aria-hidden="true"><i style={{ width: `${Math.max(1.5, unset / total * 100)}%` }} /></span><small>{share(unset, total)}</small></button></li>}</ul>}</section>;
}
