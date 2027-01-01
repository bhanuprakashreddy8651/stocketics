import type { ReactNode } from 'react';
import { count } from './core';
import { Card, Empty } from './ui';

export interface Rank { name: string; n: number }
/** Named amounts as bars, the longest first. */
export const Ranks = ({ title, rows, total, format = count, actions, empty, onPick }: { title: string; rows: Rank[]; total?: number; format?: (n: number) => string; actions?: ReactNode; empty: { title: string; note: string }; onPick?: (name: string) => void }) => <Card title={title} actions={actions}>{rows.length ? <ol className="ranked">{rows.map(r => <li key={r.name}><button disabled={!onPick} onClick={() => onPick?.(r.name)}><span>{r.name}</span><span className="meter"><i style={{ width: `${r.n / Math.max(1, ...rows.map(x => x.n)) * 100}%` }} /></span><strong className="num right">{format(r.n)}{total ? <small className="muted"> {Math.round(r.n / total * 100)}%</small> : null}</strong></button></li>)}</ol> : <Empty title={empty.title}>{empty.note}</Empty>}</Card>;
