import { useEffect, useMemo, useState } from 'react';
import { HandHelping, IndianRupee, Loader2, Phone, UserPlus } from 'lucide-react';
import { call, check, count, day, db, go, isoDay, takeOpenLead, toast, useAction, useCounts, useData, useMe, when } from '../core';
import { openForm } from '../forms';
import { Card, Empty, Facts, Failed, Kpis, Note, Page, Skeleton, Status } from '../ui';
import { addClient } from './clientForms';
import { askForLeads, followUp, LEAD_COLUMNS, type Lead } from './leadData';

const OUTCOMES = ['Not reachable', 'Call back', 'Interested', 'Follow-up', 'Not interested', 'Invalid', 'Do not call'];
const NEEDS_DATE = ['Call back', 'Interested', 'Follow-up'];
const local = (d: Date) => new Date(+d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
const quick = (days: number, hour: number) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(hour, 0, 0, 0); return local(d); };
const clock = (n: number) => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;

function CallCard({ lead, next }: { lead: Lead; next: () => void }) {
  const [outcome, setOutcome] = useState(''); const [note, setNote] = useState(''); const [at, setAt] = useState(''); const [started, setStarted] = useState<number | null>(null); const [seconds, setSeconds] = useState(0); const { act, busy } = useAction();
  const history = useData(() => call<{ title: string; note: string; who: string; at: string }[]>('lead_history', { p_lead: lead.id }), [lead.id]);
  useEffect(() => { if (started == null) return; const t = setInterval(() => setSeconds(Math.round((Date.now() - started) / 1000)), 1000); return () => clearInterval(t); }, [started]);
  const save = async () => { if (await act(() => call('record_call', { p_lead: lead.id, p_outcome: outcome, p_note: note, p_follow_up: at && !['Not interested', 'Invalid', 'Do not call'].includes(outcome) ? new Date(at).toISOString() : null, p_seconds: seconds }), 'Call saved. Next lead is ready.')) next(); };
  const order = () => openForm({ title: 'Create order', lead: `${lead.clientName} has paid, or is about to.`, submit: 'Create order', fields: [], done: 'Order created. Add the payment details next.', save: () => call('create_order', { p_lead: lead.id }), after: () => go('my-clients') });
  const canSave = outcome && (!NEEDS_DATE.includes(outcome) || at);
  return <Card flush><div className="call-card"><div className="row" style={{ alignItems: 'flex-start' }}><div className="grow"><h2 className="call-name">{lead.clientName || 'Unnamed lead'}</h2><p className="call-phone num">{lead.phone}</p></div><Status value={lead.crm_status} /></div>
    <div className="row"><a className="btn primary" href={`tel:${lead.phone}`} onClick={() => { setStarted(Date.now()); setSeconds(0); }}><Phone size={16} />Call</a>{started != null && <><span className="badge info num">{clock(seconds)}</span><button className="btn sm" onClick={() => setStarted(null)}>Stop timer</button></>}<button className="btn" onClick={order}><IndianRupee size={16} />Client is paying</button></div>
    <Facts items={[['Language', lead.language], ['Given on', day(lead.assignedAt)], ['Next follow-up', followUp(lead)], ['Last contact', when(lead.lastContactDate)], ['City', lead.city], ['Source', lead.source]]} />
    <fieldset className="field"><span>What happened?</span><div className="outcomes">{OUTCOMES.map(o => <button type="button" key={o} className="chip" aria-pressed={outcome === o} onClick={() => setOutcome(o)}>{o}</button>)}</div></fieldset>
    {outcome === 'Do not call' && <Note tone="warn">This lead leaves the calling queue for good.</Note>}
    {[...NEEDS_DATE, 'Not reachable'].includes(outcome) && <div className="field"><span>Next follow-up{NEEDS_DATE.includes(outcome) && <em> *</em>}</span><div className="row"><input className="input" style={{ width: 'auto' }} type="datetime-local" aria-label="Next follow-up" min={local(new Date())} value={at} onChange={e => setAt(e.target.value)} />{([['Tomorrow 10 am', quick(1, 10)], ['Tomorrow 4 pm', quick(1, 16)], ['In 3 days', quick(3, 11)], ['Next week', quick(7, 11)]] as const).map(([l, v]) => <button type="button" key={l} className="chip" aria-pressed={at === v} onClick={() => setAt(v)}>{l}</button>)}</div></div>}
    <label className="field"><span>Notes</span><textarea className="input" value={note} onChange={e => setNote(e.target.value)} placeholder="What the client said" /></label>
    <div className="row"><button className="btn primary" disabled={!canSave || busy} onClick={() => void save()}>{busy && <Loader2 size={15} className="spin" />}Save and next</button><button className="btn ghost" disabled={busy} onClick={next}>Skip for now</button></div>
    <section><h3 style={{ marginBottom: 10 }}>Earlier calls and notes</h3>{history.loading ? <Skeleton lines={2} /> : history.data?.length ? <ol className="timeline">{history.data.slice(0, 8).map((h, i) => <li key={i}><strong>{h.title}</strong> <span className="muted small">{when(h.at)}{h.who && `, ${h.who}`}</span>{h.note && <p>{h.note}</p>}</li>)}</ol> : <p className="muted">This is the first call.</p>}</section></div></Card>;
}
export function CallingDesk() {
  const c = useCounts(); const [skipped, setSkipped] = useState<string[]>([]); const [chosen, setChosen] = useState(''); const [wanted] = useState(takeOpenLead);
  // Asks for new leads first: this does nothing unless automatic allocation is on and the caller is running low.
  const queue = useData(async () => { await call('top_up_my_leads').catch(() => {}); return await call<Lead[]>('my_queue'); }, []);
  const extra = useData(async () => { if (!wanted) return null; const { data, error } = await db().rpc('list_leads').select(LEAD_COLUMNS).eq('id', wanted).maybeSingle(); check(error); return data as unknown as Lead | null; }, [wanted]);
  const all = useMemo(() => { const q = queue.data ?? []; const rows = extra.data && !q.some(l => l.id === extra.data!.id) ? [extra.data, ...q] : q; return [...rows.filter(l => !skipped.includes(l.id)), ...q.filter(l => skipped.includes(l.id))]; }, [queue.data, extra.data, skipped]);
  const asked = extra.data && !skipped.includes(extra.data.id) ? extra.data.id : ''; const lead = all.find(l => l.id === (chosen || asked)) ?? all[0]; const today = isoDay(); const me = useMe(); const mine = me.role === 'team_lead' ? 'leads' : 'my-leads';
  const jump = (fits: (l: Lead) => boolean) => { const l = all.find(fits); if (l) setChosen(l.id); else toast('Nothing in this group right now.'); }; const due = (l: Lead) => (l.callbackDate ?? '').slice(0, 10);
  return <Page title="Calling desk" lead="Follow-ups that are due come first, then new leads." actions={<><button className="btn" onClick={askForLeads}><HandHelping size={16} />Ask for leads</button><button className="btn" onClick={addClient}><UserPlus size={16} />Add client</button></>}>
    <Kpis items={[{ label: 'Overdue follow-ups', value: count(c?.leads.overdue), tone: c?.leads.overdue ? 'bad' : undefined, onClick: () => jump(l => !!due(l) && due(l) < today) }, { label: 'Due today', value: count(c?.leads.due_today), onClick: () => jump(l => due(l) === today) }, { label: 'New leads to call', value: count(c?.leads.uncalled), onClick: () => jump(l => l.crm_status === 'New') }, { label: 'Calls today', value: count(c?.calls_today), hint: 'See your leads', onClick: () => go(mine) }]} />
    {queue.error ? <Card><Failed error={queue.error} retry={queue.reload} /></Card> : queue.loading || extra.loading ? <Card><Skeleton lines={6} /></Card> : !lead ? <Card><Empty title="No calls waiting">You have finished your queue. Ask for more leads, or check back when a follow-up is due.</Empty></Card> :
      <div className="desk"><CallCard key={lead.id} lead={lead} next={() => { setSkipped(s => [...s.filter(x => x !== lead.id), lead.id]); setChosen(''); }} /><Card flush title={`Up next (${all.length})`}><ol className="queue">{all.map(l => <li key={l.id}><button aria-current={l.id === lead.id || undefined} onClick={() => setChosen(l.id)}><strong>{l.clientName || 'Unnamed lead'}</strong><br /><span className="muted small">{l.crm_status === 'New' ? `New, ${l.language || 'no language'}` : `${l.crm_status}, ${(l.callbackDate ?? '') < today ? 'overdue since' : 'due'} ${followUp(l)}`}</span></button></li>)}</ol></Card></div>}</Page>;
}
