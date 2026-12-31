import { useEffect, useState } from 'react';
import { Lock } from 'lucide-react';
import { groupByPerson, type LookupResult } from '../../api/clientLookup';
import { call, day, money, useData, when } from '../core';
import { Dialog, Empty, Facts, Failed, Note, Skeleton, Status, Phoned } from '../ui';

interface Hit { ref: string; name: string; phone: string; place: string; kind: string }
interface Order { id: string; stage: string; plan: string | null; months: number | null; amount: number | null; paid: string | null; utr: string | null; verifiedBy: string | null; from: string | null; until: string | null; invoice: string | null; owner: string; email: string; city: string; state: string; kyc: string }
type Opened = { name: string; phone: string } & ((LookupResult & { full: true; orders: Order[] }) | { full: false; handler: string | null; team: string | null; client: boolean });
const STAGE: Record<string, string> = { INTAKE_REVIEW: 'New client', PAYMENT: 'Waiting for payment', PAYMENT_REVIEW: 'Checking payment', DOCUMENTS: 'Waiting for documents', MANAGER_REVIEW: 'KYC check', CONSENT: 'Waiting for consent', ACTIVATION: 'Ready to activate', ACTIVE: 'Active', REJECTED: 'Rejected' };

/** Finds clients by name, number, email or invoice. Opening one tells whoever handles them. */
export function ClientSearch({ query, start = '', onClose }: { query: string; start?: string; onClose: () => void }) {
  const [open, setOpen] = useState(start); const hits = useData(async () => query ? call<Hit[]>('find_clients', { p_query: query }) : [], [query]); const only = hits.data?.length === 1 ? hits.data[0].ref : '';
  const ref = open || only; const [one, setOne] = useState<Opened>(); const [problem, setProblem] = useState(''); const [again, setAgain] = useState(0);
  // Asked once for each client that is opened, so the person who handles them is told once.
  useEffect(() => { if (!ref) return; let live = true; call<Opened>('open_client', { p_ref: ref }).then(r => { if (live) { setOne(r); setProblem(''); } }, e => { if (live) setProblem(e.message); }); return () => { live = false; setOne(undefined); setProblem(''); }; }, [ref, again]);
  const lead = one ? one.phone : query ? `Results for \u201C${query}\u201D` : undefined;
  return <Dialog kind="drawer" title={one?.name ?? 'Client search'} lead={lead} onClose={onClose}><div className="dlg-body">
    {ref ? <>{!only && query && <div><button className="btn sm" onClick={() => setOpen('')}>Back to results</button></div>}{problem ? <Failed error={problem} retry={() => setAgain(again + 1)} /> : !one ? <Skeleton /> : one.full ? <Record one={one} /> : <Limited one={one} />}</>
      : hits.error ? <Failed error={hits.error} retry={hits.reload} /> : hits.loading ? <Skeleton /> : !hits.data?.length ? <Empty title="No client or lead found">Check the spelling or the number and search again.</Empty>
        : <><p className="muted">{hits.data.length === 25 ? 'The 25 closest matches. Type more to narrow it down.' : `${hits.data.length} matches`}</p><div className="docs">{hits.data.map(h => <button key={h.ref} className="doc" onClick={() => setOpen(h.ref)}><span className="grow" style={{ textAlign: 'left' }}><strong>{h.name}</strong><br /><span className="muted"><Phoned value={h.phone} /></span>{h.place && <span className="muted">, {h.place}</span>}</span><span className="muted">{h.kind}</span></button>)}</div></>}</div></Dialog>;
}
function Limited({ one }: { one: Extract<Opened, { full: false }> }) {
  return <><Note><Lock size={15} aria-hidden="true" /> {one.handler ? `${one.handler} handles this client and has been told you opened it.` : 'Nobody handles this client yet.'}</Note>
    <section><h3>Who handles this client</h3><Facts items={[['Name', one.handler ?? 'Waiting in the lead pool'], ['Team', one.team], ['Type', one.client ? 'Active client' : 'Lead']]} /></section></>;
}
function Record({ one: r }: { one: Extract<Opened, { full: true }> }) {
  const one = groupByPerson(r)[0];
  return <>{r.orders.map(o => <section key={o.id}><h3>{o.stage === 'ACTIVE' ? 'Subscription' : 'Order'}</h3><Facts items={[['Status', STAGE[o.stage] ?? o.stage], ['Plan', o.plan], ['Amount', o.amount ? money(o.amount) : ''], ['Paid on', day(o.paid)], ['UTR', o.utr], ['Payment checked by', o.verifiedBy], ['From', day(o.from)], ['Until', day(o.until)], ['Invoice', o.invoice], ['KYC', o.kyc], ['Handled by', o.owner], ['Email', o.email], ['Place', [o.city, o.state].filter(Boolean).join(', ')]]} /></section>)}
    {one?.clients.map((c, i) => <section key={i}><h3>Subscription</h3><Facts items={[['Plan', c.serviceName], ['From', day(c.startDate)], ['Until', day(c.endDate)], ['Email', c.email], ['Place', [c.city, c.state].filter(Boolean).join(', ')], ['Client code', c.clientCode]]} /></section>)}
    {one?.leads.map(l => <section key={l.id}><h3>Who handles this client</h3><Facts items={[['Team member', l.owner?.name ?? 'In the unassigned pool'], ['Team leader', l.team?.teamHeadName], ['Team', l.team?.teamName], ['Language', l.language], ['Last response', l.response], ['Last contact', when(l.lastContactDate)], ['Next follow-up', l.callbackDate ? `${day(l.callbackDate)} ${l.callbackTime ?? ''}` : ''], ['Source', l.source]]} /></section>)}
    {one && one.payments.length > 0 && <section><h3>Payments</h3><div className="docs">{one.payments.map(p => <div key={p.id} className="doc"><span className="grow"><strong className="num">{money(p.amount)}</strong> <span className="muted">{p.servicePackage}</span><br /><span className="muted small">{day(p.date)}{p.utrNumber && `, UTR ${p.utrNumber}`}{p.verifiedBy && `, checked by ${p.verifiedBy}`}</span></span><Status value={p.status} /></div>)}</div></section>}
    {one && one.kyc.length > 0 && <section><h3>KYC</h3><Facts items={one.kyc.flatMap(k => [['Status', k.status], ['KRA', k.kraStatus], ['PAN', k.panMasked]] as [string, string][])} /></section>}
    <section><h3>Calls</h3>{one?.calls.length ? <ol className="timeline">{one.calls.map((c, i) => <li key={i}><strong>{c.disposition}</strong> <span className="muted small">{when(c.timestamp)}, {c.employeeName}</span>{c.notes && <p>{c.notes}</p>}</li>)}</ol> : <p className="muted">No calls recorded yet.</p>}</section></>;
}
