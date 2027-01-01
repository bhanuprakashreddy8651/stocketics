import { ArrowRight, CircleCheck } from 'lucide-react';
import { count, go, useCounts, useMe } from './core';
import { allowed } from './nav';
import { Ranks } from './Ranks';
import { Card, Skeleton } from './ui';

/** One thing for this person to do: how many are waiting, and in a few words what to do about them. */
export interface Work { label: string; hint: string; value?: number; to: string }

/** Only the signed-in person's own work, the most urgent first. A finished queue leaves the list. */
export function WorkCard({ title, work, add }: { title: string; work: Work[]; add?: { label: string; to: string } }) {
  const left = work.filter(w => w.value);
  return <Card title={title} actions={add && <button className="btn sm" onClick={() => go(add.to)}>{add.label}</button>}>{work.some(w => w.value == null) ? <Skeleton /> : left.length ? <ol className="todo">{left.map((w, i) => <li key={w.label}><button className={i ? '' : 'is-next'} onClick={() => go(w.to)}><b className="num">{count(w.value!)}</b><span><strong>{w.label}</strong><small>{w.hint}</small></span><ArrowRight size={18} aria-hidden="true" /></button></li>)}</ol>
    : <div className="all-clear"><CircleCheck size={34} aria-hidden="true" /><strong>All caught up</strong><span>New work shows here as soon as it arrives.</span></div>}</Card>;
}

/** Where clients are held up on the way to being active, for the roles that follow everyone's clients. */
export function ClientSteps() {
  const o = useCounts()?.orders; const { role } = useMe(); const title = 'Clients on the way'; if (!o) return <Card title={title}><Skeleton /></Card>;
  const rows = [{ name: 'Payment details', n: o.payment }, { name: 'Payment check', n: o.payment_review }, { name: 'PAN card', n: o.documents }, { name: 'KYC check', n: o.kyc }, { name: 'Consent', n: o.consent }, { name: 'Activation', n: o.activation }].filter(r => r.n);
  return <Ranks title={title} rows={rows} onPick={allowed(role).includes('clients') ? () => go('clients') : undefined} empty={{ title: 'No clients on the way', note: 'A client shows here from payment until activation.' }} />;
}
