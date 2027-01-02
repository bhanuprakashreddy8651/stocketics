import { useEffect, useState } from 'react';
import { ArrowRight, CalendarClock, HandCoins, Trophy, UsersRound } from 'lucide-react';
import { groupLanguages, leadLanguages } from '../../utils/leadLanguages';
import { count, go, useMe } from '../core';
import { allowed } from '../nav';
import { Card, Failed, Skeleton } from '../ui';
import { FOLLOW, giveAgain, giveWon } from './giveLeads';
import { useResponsePools, type Follow, type WonStock } from './pool';

const named = (name: string) => name === 'Not set' ? 'No language' : name;
interface Row { label: string; n: number; note?: string; tone: string; run?: () => void }
function Pool({ kind, icon, title, from, rows, language, setLanguage, choices, action }: { kind: string; icon: React.ReactNode; title: string; from: string; rows: Row[]; language: string; setLanguage: (l: string) => void; choices: { name: string; n: number }[]; action: React.ReactNode }) {
  const total = rows.reduce((n, r) => n + r.n, 0); const inside = (r: Row) => <><span>{r.label}</span><strong className="num">{count(r.n)}</strong><span className="meter" aria-hidden="true"><i className={r.tone} style={{ width: `${total ? r.n / total * 100 : 0}%` }} /></span>{r.note && <small>{r.note}</small>}</>;
  return <section className={`resp ${kind}`} aria-label={title}>
    <header><i aria-hidden="true">{icon}</i><div className="grow"><h2>{title}</h2><p>{from}</p></div><strong className="num resp-total">{count(total)}</strong></header>
    <label className="field"><span>Language</span><select className="input" value={language} onChange={e => setLanguage(e.target.value)}><option value="">All languages ({count(choices.reduce((n, c) => n + c.n, 0))})</option>{choices.map(c => <option key={c.name} value={c.name}>{named(c.name)} ({count(c.n)})</option>)}</select></label>
    <ul>{rows.map(r => <li key={r.label}>{r.run ? <button onClick={r.run} disabled={!r.n}>{inside(r)}</button> : <div>{inside(r)}</div>}</li>)}</ul>
    <footer>{action}</footer></section>;
}
/** The pools callers fill by saving a response. Nobody uploads them. */
export function ResponsePools() {
  const me = useMe(); const pools = useResponsePools(); const [wonIn, setWonIn] = useState(''); const [owedIn, setOwedIn] = useState(''); const [followIn, setFollowIn] = useState(''); const { reload } = pools;
  // Callers save responses all day, so the figures keep up while the screen is open.
  useEffect(() => { const t = setInterval(() => { if (!document.hidden) reload(); }, 20000); return () => clearInterval(t); }, [reload]);
  if (pools.error) return <Card title="Closed won and follow-ups"><Failed error={pools.error} retry={pools.reload} /></Card>;
  if (!pools.data) return <Card title="Closed won and follow-ups"><Skeleton lines={4} /></Card>;
  const five = <T extends { name: string; n: number }>(rows: T[], none: (name: string) => T, join: (a: T, b: T) => T) => groupLanguages([...leadLanguages.map(l => rows.find(r => r.name === l) ?? none(l)), ...rows.filter(r => !leadLanguages.includes(r.name))], join);
  const clients: WonStock[] = pools.data.clients.map(c => c.language === 'Not set' || leadLanguages.includes(c.language) ? c : { ...c, language: 'Other languages' }); const { auto } = pools.data;
  const has = (kinds: string[], language: string, key: 'n' | 'ready' = 'n') => clients.filter(c => kinds.includes(c.kind) && (!language || c.language === language)).reduce((n, c) => n + c[key], 0);
  const PAID = ['Active', 'Starting', 'Ended'], OWED = ['Unpaid', 'Checking']; const spoken = (kinds: string[]) => five([...new Set(clients.filter(c => kinds.includes(c.kind)).map(c => c.language))].map(name => ({ name, n: has(kinds, name) })), name => ({ name, n: 0 }), x => x);
  const month = pools.data.won.filter(w => !wonIn || w.name === wonIn || (wonIn === 'Other languages' && w.name !== 'Not set' && !leadLanguages.includes(w.name))).reduce((n, w) => n + w.month, 0); const endedReady = has(['Ended'], wonIn, 'ready'), owedReady = has(['Unpaid'], owedIn, 'ready');
  const giveClients = (kind: string, language: string) => void giveWon(pools.data!.clients, { kind, language: language || undefined });
  const stock: Follow[] = pools.data.follow.map(f => f.language === 'Not set' || leadLanguages.includes(f.language) ? f : { ...f, language: 'Other languages' });
  const languages = five([...new Set(stock.map(f => f.language))].map(name => ({ name, n: stock.filter(f => f.language === name).reduce((n, f) => n + f.n, 0) })), name => ({ name, n: 0 }), a => a);
  const shown = stock.filter(f => !followIn || f.language === followIn); const ready = shown.filter(f => f.language !== 'Other languages').reduce((n, f) => n + f.ready, 0); const screens = allowed(me.role);
  const give = (status?: string) => void giveAgain(stock, { status, language: followIn || undefined });
  return <div className="resp-grid">
    <Pool kind="won" icon={<Trophy size={20} />} title="Closed won" from="Clients whose first payment Finance verified" language={wonIn} setLanguage={setWonIn} choices={spoken(PAID)}
      rows={[{ label: 'Active clients', n: has(['Active', 'Starting'], wonIn), note: `${count(month)} joined this month`, tone: 'ok' }, { label: 'Subscription ended', n: has(['Ended'], wonIn), note: endedReady ? `${count(endedReady)} ready to give again` : 'None ready yet', tone: 'warn', run: endedReady ? () => giveClients('Ended', wonIn) : undefined }]}
      action={<><button className="btn primary" disabled={!endedReady} onClick={() => giveClients('Ended', wonIn)}><UsersRound size={15} />Give again{endedReady > 0 && ` (${count(endedReady)} ready)`}</button>{screens.includes('clients') && <button className="btn" onClick={() => go('clients')}>Open clients<ArrowRight size={15} /></button>}</>} />
    <Pool kind="won owed" icon={<HandCoins size={20} />} title="Waiting for first payment" from="Agreed to pay. They move to Closed won once it is verified" language={owedIn} setLanguage={setOwedIn} choices={spoken(OWED)}
      rows={[{ label: 'Not paid yet', n: has(['Unpaid'], owedIn), note: owedReady ? `${count(owedReady)} had no payment or call for 3 days` : 'The caller follows the payment', tone: 'warn', run: owedReady ? () => giveClients('Unpaid', owedIn) : undefined }, { label: 'Payment being checked', n: has(['Checking'], owedIn), note: 'With Finance, or sent back to the caller', tone: 'info' }]}
      action={<button className="btn primary" disabled={!owedReady} onClick={() => giveClients('Unpaid', owedIn)}><UsersRound size={15} />Give again{owedReady > 0 && ` (${count(owedReady)} ready)`}</button>} />
    <Pool kind="follow" icon={<CalendarClock size={20} />} title="Follow-up leads" from={auto.enabled ? 'They rest, then go to another caller when new leads run out' : 'Added when a caller saves one of these responses'} language={followIn} setLanguage={setFollowIn} choices={languages}
      rows={FOLLOW.map(s => { const of = shown.filter(f => f.status === s); const r = of.filter(f => f.language !== 'Other languages').reduce((n, f) => n + f.ready, 0); return { label: s, n: of.reduce((n, f) => n + f.n, 0), note: r ? `${count(r)} ready to give again` : s === 'Not interested' ? `Resting for at least ${auto.refuse_days} days` : 'None ready yet', tone: 'info', run: r ? () => give(s) : undefined }; })}
      action={<><button className="btn primary" disabled={!ready} onClick={() => give()}><UsersRound size={15} />Give again{ready > 0 && ` (${count(ready)} ready)`}</button>{!ready && <span className="muted small grow">A lead is ready the day after its follow-up date passes without a call.</span>}{screens.includes('follow-ups') && <button className="btn" onClick={() => go('follow-ups')}>Open list<ArrowRight size={15} /></button>}</>} /></div>;
}
