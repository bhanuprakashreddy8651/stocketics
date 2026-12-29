import { useState } from 'react';
import { groupByPerson, lookupClient } from '../../api/clientLookup';
import { day, money, useData, when } from '../core';
import { Dialog, Empty, Facts, Failed, Skeleton, Status } from '../ui';

/** Everything the CRM knows about one client, found from the top bar. */
export function ClientSearch({ query, onClose }: { query: string; onClose: () => void }) {
  const { data, error, loading, reload } = useData(async () => groupByPerson(await lookupClient(query)), [query]); const [open, setOpen] = useState(''); const one = data?.length === 1 ? data[0] : data?.find(p => p.key === open);
  return <Dialog kind="drawer" title={one?.name ?? 'Client search'} lead={one ? one.phone : `Results for \u201C${query}\u201D`} onClose={onClose}><div className="dlg-body">
    {error ? <Failed error={error} retry={reload} /> : loading ? <Skeleton /> : !data?.length ? <Empty title="No client or lead found">Check the number, or try the name.</Empty> : !one ? <div className="docs">{data.map(p => <button key={p.key} className="doc" onClick={() => setOpen(p.key)}><span className="grow" style={{ textAlign: 'left' }}><strong>{p.name}</strong><br /><span className="muted num">{p.phone}</span></span><span className="muted">{p.clients.length ? 'Client' : 'Lead'}</span></button>)}</div> : <>
      {data.length > 1 && <div><button className="btn sm" onClick={() => setOpen('')}>Back to results</button></div>}
      {one.clients.map((c, i) => <section key={i}><h3>Subscription</h3><Facts items={[['Plan', c.serviceName], ['From', day(c.startDate)], ['Until', day(c.endDate)], ['Email', c.email], ['Place', [c.city, c.state].filter(Boolean).join(', ')], ['Client code', c.clientCode]]} /></section>)}
      {one.leads.map(l => <section key={l.id}><h3>Who handles this client</h3><Facts items={[['Team member', l.owner?.name ?? 'In the unassigned pool'], ['Team leader', l.team?.teamHeadName], ['Team', l.team?.teamName], ['Language', l.language], ['Last response', l.response], ['Last contact', when(l.lastContactDate)], ['Next follow-up', l.callbackDate ? `${day(l.callbackDate)} ${l.callbackTime ?? ''}` : ''], ['Source', l.source]]} /></section>)}
      <section><h3>Payments</h3>{one.payments.length ? <div className="docs">{one.payments.map(p => <div key={p.id} className="doc"><span className="grow"><strong className="num">{money(p.amount)}</strong> <span className="muted">{p.servicePackage}</span><br /><span className="muted small">{day(p.date)}{p.utrNumber && `, UTR ${p.utrNumber}`}{p.verifiedBy && `, checked by ${p.verifiedBy}`}</span></span><Status value={p.status} /></div>)}</div> : <p className="muted">No payments yet.</p>}</section>
      {one.kyc.length > 0 && <section><h3>KYC</h3><Facts items={one.kyc.flatMap(k => [['Status', k.status], ['KRA', k.kraStatus], ['PAN', k.panMasked]] as [string, string][])} /></section>}
      <section><h3>Calls</h3>{one.calls.length ? <ol className="timeline">{one.calls.map((c, i) => <li key={i}><strong>{c.disposition}</strong> <span className="muted small">{when(c.timestamp)}, {c.employeeName}</span>{c.notes && <p>{c.notes}</p>}</li>)}</ol> : <p className="muted">No calls recorded yet.</p>}</section></>}</div></Dialog>;
}
