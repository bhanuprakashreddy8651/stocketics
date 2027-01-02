import { useEffect, useState } from 'react';
import { ArrowRight, Loader2 } from 'lucide-react';
import { call, day, go, setOnCall, useAction, useMe, when } from '../core';
import { Badge, Card, Empty, Facts, Note } from '../ui';
import { CallNumber } from './CallNumber';
import { clientStep, planOf, type ClientCall } from './clientCallData';

function ClientCard({ c, next, onAsked }: { c: ClientCall; next: () => void; onAsked: () => void }) {
  const me = useMe(); const [spoke, setSpoke] = useState<boolean>(); const [note, setNote] = useState(''); const [started, setStarted] = useState(0); const { act, busy } = useAction();
  useEffect(() => { setOnCall(started > 0); return () => setOnCall(false); }, [started]);
  const save = async () => { if (await act(() => call('record_client_call', { p_case: c.id, p_spoke: spoke, p_note: note, p_seconds: started ? Math.round((Date.now() - started) / 1000) : 0 }), 'Call saved.')) next(); };
  return <Card flush><div className="call-card"><div className="row"><h2 className="call-name grow">{c.name}</h2><Badge tone={c.stage === 'ACTIVE' ? 'info' : 'warn'}>{clientStep(c)}</Badge></div>
    <CallNumber onAsked={onAsked} order={c.id} masked={c.phone} onCall={() => setStarted(Date.now())} />{c.note && <Note tone="bad"><strong>Sent back:</strong> {c.note}</Note>}
    <Facts items={[['Plan', planOf(c)], ['City', c.city], ...(c.stage === 'ACTIVE' ? [['Ends on', day(c.end_date)] as [string, string]] : []), ['Last call', c.last_call ? when(c.last_call) : 'Not called yet'], ['They said', c.last_note]]} />
    <fieldset className="field"><span>What happened?</span><div className="outcomes"><button type="button" className="chip" aria-pressed={spoke === true} onClick={() => setSpoke(true)}>Spoke to the client</button><button type="button" className="chip" aria-pressed={spoke === false} onClick={() => setSpoke(false)}>Not reachable</button></div></fieldset>
    <label className="field"><span>Notes{spoke && <em> *</em>}</span><textarea className="input" value={note} onChange={e => setNote(e.target.value)} placeholder="When they will pay, or what they asked" /></label>
    <div className="row"><button className="btn primary" disabled={busy || spoke === undefined || (spoke && note.trim().length < 3)} onClick={() => void save()}>{busy && <Loader2 size={15} className="spin" />}Save and next</button><button className="btn" onClick={() => go(`${me.role === 'team_lead' ? 'clients' : 'my-clients'}/${c.id}`)}>{c.stage === 'PAYMENT' ? 'Add payment details' : c.stage === 'DOCUMENTS' ? 'Upload PAN card' : c.stage === 'CONSENT' ? 'Add consent' : c.stage === 'ACTIVATION' ? 'Send invoice' : 'Start renewal'}<ArrowRight size={15} /></button></div></div></Card>;
}
/** The caller's own clients who still have to pay, send a PAN card or renew. */
export function ClientCalls({ rows, start, onAsked }: { rows: ClientCall[]; start?: string; onAsked: () => void }) {
  const [chosen, setChosen] = useState(start ?? ''); const c = rows.find(r => r.id === chosen) ?? rows[0];
  if (!c) return <Card><Empty title="No payments to follow up">When a client is ready to pay, save Closed won on their lead. They stay here until the invoice is sent.</Empty></Card>;
  return <div className="desk"><ClientCard key={c.id} c={c} onAsked={onAsked} next={() => setChosen(rows[rows.indexOf(c) + 1]?.id ?? '')} /><Card flush title={`Payments and renewals (${rows.length})`}><ol className="queue">{rows.map(r => <li key={r.id}><button aria-current={r.id === c.id || undefined} onClick={() => setChosen(r.id)}><strong>{r.name}</strong><br /><span className="muted small">{clientStep(r)}{r.last_call ? `, called ${when(r.last_call)}` : ''}</span></button></li>)}</ol></Card></div>;
}
