import { useEffect, useMemo, useState } from 'react';
import { HandHelping, Loader2, UserPlus } from 'lucide-react';
import { call, check, count, day, db, go, isoDay, OPEN_LEAD, setOnCall, takeOpenLead, useAction, useCounts, useData, useMe, useRoute, when } from '../core';
import { Card, Empty, Facts, Failed, Kpis, Note, Page, Skeleton, Status } from '../ui';
import { localTime as local } from '../followUps';
import { complete, RESULTS, sends, type Answer, type Plan } from './callAnswers';
import { CallResult } from './CallResult';
import { addClient } from './clientForms';
import { CallNumber, OwedCalls, type Owed } from './CallNumber';
import type { ClientCall } from './clientCallData';
import { ClientCalls } from './ClientCalls';
import { askForLeads, followUp, LEAD_COLUMNS, type Lead } from './leadData';

const NOTHING_YET: Answer = { outcome: '', at: '', picked: '', reason: '' };
const clock = (n: number) => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;

function CallCard({ lead, next, onAsked }: { lead: Lead; next: () => void; onAsked: () => void }) {
  const me = useMe(); const [answer, setAnswer] = useState(NOTHING_YET); const { outcome } = answer; const [note, setNote] = useState(''); const [started, setStarted] = useState<number | null>(null); const [seconds, setSeconds] = useState(0); const { act, busy } = useAction();
  const history = useData(() => call<{ title: string; note: string; who: string; at: string }[]>('lead_history', { p_lead: lead.id }), [lead.id]);
  useEffect(() => { if (started == null) return; const t = setInterval(() => setSeconds(Math.round((Date.now() - started) / 1000)), 1000); return () => clearInterval(t); }, [started]);
  useEffect(() => { setOnCall(started != null); return () => setOnCall(false); }, [started]);
  const plan = useData(() => call<Plan | null>('call_plan', { p_lead: lead.id }).catch(() => null), [lead.id]);
  const save = async () => { if (await act(() => call('record_call', { p_lead: lead.id, p_outcome: outcome, p_note: [answer.reason, note.trim()].filter(Boolean).join('. '), p_follow_up: sends(answer), p_seconds: seconds }), outcome === 'Closed won' ? 'Order started. Add the payment details next.' : 'Call saved. Next lead is ready.')) { if (outcome !== 'Closed won') return next(); const order = await db().rpc('list_orders').select('id,created_at').eq('lead_id', lead.id).order('created_at', { ascending: false }).limit(1); go([me.role === 'team_lead' ? 'clients' : 'my-clients', (order.data as { id: string }[] | null)?.[0]?.id].filter(Boolean).join('/')); } };
  const canSave = complete(answer);
  return <Card flush><div className="call-card"><div className="row"><h2 className="call-name grow">{lead.clientName || 'Unnamed lead'}</h2><Status value={lead.crm_status} /></div>
    <CallNumber onAsked={onAsked} lead={lead.id} masked={lead.phone} onCall={() => { setStarted(Date.now()); setSeconds(0); }} />
    <div className="row">{started != null && <><span className="badge info num">{clock(seconds)}</span><button className="btn sm" onClick={() => setStarted(null)}>Stop timer</button></>}</div>
    <Facts items={[['Language', lead.language], ['Given on', day(lead.assignedAt)], ['Next follow-up', followUp(lead)], ['Last contact', when(lead.lastContactDate)], ['City', lead.city], ['Source', lead.source]]} />
    <CallResult value={answer} onChange={setAnswer} plan={plan.data} />
    <label className="field"><span>Notes</span><textarea className="input" value={note} onChange={e => setNote(e.target.value)} placeholder={RESULTS[outcome]?.note ?? 'What the client said'} /></label>
    <div className="row"><button className="btn primary" disabled={!canSave || busy} onClick={() => void save()}>{busy && <Loader2 size={15} className="spin" />}{outcome === 'Closed won' ? 'Save and start order' : 'Save and next'}</button><button className="btn ghost" disabled={busy} onClick={next}>Skip for now</button></div>
    <section><h3 style={{ marginBottom: 10 }}>Earlier calls and notes</h3>{history.loading ? <Skeleton lines={2} /> : history.data?.length ? <ol className="timeline">{history.data.slice(0, 8).map((h, i) => <li key={i}><strong>{h.title}</strong> <span className="muted small">{when(h.at)}{h.who && `, ${h.who}`}</span>{h.note && <p>{h.note}</p>}</li>)}</ol> : <p className="muted">This is the first call.</p>}</section></div></Card>;
}
type Group = '' | 'overdue' | 'today' | 'new' | 'payments';
const NOTHING: Record<Exclude<Group, ''>, { name: string; title: string; text: string }> = { overdue: { name: 'Overdue', title: 'You have no overdue follow-ups', text: 'A follow-up moves here when its day passes without a call.' }, payments: { name: 'Payments', title: '', text: '' }, today: { name: 'Due today', title: 'You have no follow-ups due today', text: 'When a client asks you to call back today, the call appears here and a popup reminds you at the time.' }, new: { name: 'New leads', title: 'You have no new leads to call', text: 'Use Ask for leads, or wait for leads to be given to you.' } };
const isGroup = (v: string): v is Exclude<Group, ''> => v in NOTHING;
export function CallingDesk() {
  const c = useCounts(); const [skipped, setSkipped] = useState<string[]>([]); const [chosen, setChosen] = useState(''); const [wanted, setWanted] = useState(takeOpenLead); const [, at = '', wantedClient = ''] = useRoute(); const [group, setGroup] = useState<Group>(!wanted && isGroup(at) ? at : '');
  // A popup can ask for another lead while this screen is already open.
  useEffect(() => { const open = () => { const id = takeOpenLead(); if (!id) setGroup('payments'); else { setGroup(''); setWanted(id); setChosen(id); setSkipped(s => s.filter(x => x !== id)); } }; window.addEventListener(OPEN_LEAD, open); return () => window.removeEventListener(OPEN_LEAD, open); }, []);
  // Asks for new leads first: this does nothing unless automatic allocation is on and the caller is running low.
  const queue = useData(async () => { await call('top_up_my_leads').catch(() => {}); return await call<Lead[]>('my_queue'); }, []);
  const owed = useData(() => call<Owed[]>('calls_to_save'), []); const clients = useData(() => call<ClientCall[]>('my_clients_to_call'), []);
  const extra = useData(async () => { if (!wanted) return null; const { data, error } = await db().rpc('list_leads').select(LEAD_COLUMNS).eq('id', wanted).maybeSingle(); check(error); return data as unknown as Lead | null; }, [wanted]);
  const all = useMemo(() => { const minute = local(new Date()); const at = (l: Lead) => l.callbackDate ? `${l.callbackDate.slice(0, 10)}T${l.callbackTime || '00:00'}` : ''; const place = (l: Lead) => l.crm_status === 'New' || !at(l) ? 1 : at(l) <= minute ? 0 : 2;
    // Calls whose time has come first, then new leads, then the ones promised for later.
    const q = [...queue.data ?? []].sort((a, b) => place(a) - place(b) || (place(a) === 1 ? 0 : at(a).localeCompare(at(b)))); const rows = extra.data && !q.some(l => l.id === extra.data!.id) ? [extra.data, ...q] : q; return [...rows.filter(l => !skipped.includes(l.id)), ...q.filter(l => skipped.includes(l.id))]; }, [queue.data, extra.data, skipped]);
  const today = isoDay(); const me = useMe(); const leads = me.role === 'team_lead'; const mine = leads ? 'leads' : 'my-leads'; const due = (l: Lead) => (l.callbackDate ?? '').slice(0, 10); const chasing = (l: Lead) => l.crm_status !== 'New' && !!due(l);
  const inGroup = (g: Group) => g === 'overdue' ? all.filter(l => chasing(l) && due(l) < today) : g === 'today' ? all.filter(l => chasing(l) && due(l) === today) : g === 'new' ? all.filter(l => l.crm_status === 'New') : all;
  const asked = extra.data && !skipped.includes(extra.data.id) ? extra.data.id : ''; const shown = inGroup(group); const lead = shown.find(l => l.id === (chosen || asked)) ?? shown[0]; const choose = (g: Group) => { setGroup(group === g ? '' : g); setChosen(''); };
  // The figures count this person's own calls. A leader's team is counted apart, because its calls are not in this queue.
  const fresh = useData(async () => { const { error, count: n } = await db().rpc('list_leads', {}, { count: 'exact' }).select('id').eq('assignedToId', me.employeeId ?? '').eq('crm_status', 'New').limit(1); check(error); return n ?? 0; }, [me.employeeId]);
  const card = (g: Exclude<Group, ''>, label: string, value: number | undefined, bad?: boolean) => ({ label, value: count(value), on: group === g, tone: bad && value ? 'bad' as const : undefined, onClick: () => choose(g) }); const ready = queue.data ? (g: Group) => inGroup(g).length : () => undefined; const team = c?.leads;
  return <Page title="Calling desk" lead="Call the client on screen, save what they said, and the next one opens." actions={<><button className="btn" onClick={askForLeads}><HandHelping size={16} />Ask for leads</button><button className="btn" onClick={addClient}><UserPlus size={16} />Add client</button></>}>
    <Kpis items={[card('overdue', 'Your overdue follow-ups', ready('overdue'), true), card('today', 'Yours due today', ready('today')), card('new', 'New leads to call', fresh.data), card('payments', 'Payments to follow up', clients.data?.length), { label: leads ? 'Team calls today' : 'Calls today', value: count(c?.calls_today), hint: 'See the leads', onClick: () => go(mine) }]} />
    <OwedCalls owed={(owed.data ?? []).filter(o => group === 'payments' ? !o.case_id : o.lead_id !== lead?.id)} />
    {leads && team && team.overdue + team.due_today > 0 && <Note tone="warn"><div className="row"><span className="grow">Follow-ups across your whole team: <strong>{count(team.overdue)}</strong> overdue, <strong>{count(team.due_today)}</strong> due today. Each caller sees their own on their desk.</span>{team.overdue > 0 && <button className="btn sm" onClick={() => go('leads/overdue')}>See overdue</button>}{team.due_today > 0 && <button className="btn sm" onClick={() => go('leads/today')}>See due today</button>}</div></Note>}
    {group === 'payments' ? clients.error ? <Card><Failed error={clients.error} retry={clients.reload} /></Card> : clients.loading ? <Card><Skeleton lines={6} /></Card> : <ClientCalls key={wantedClient} onAsked={owed.reload} rows={clients.data!} start={wantedClient} /> : queue.error ? <Card><Failed error={queue.error} retry={queue.reload} /></Card> : queue.loading || extra.loading ? <Card><Skeleton lines={6} /></Card> : !lead && group ? <Card><Empty title={NOTHING[group].title}>{NOTHING[group].text}<br /><button className="btn sm" style={{ marginTop: 12 }} onClick={() => choose('')}>{all.length ? `Show all ${count(all.length)} calls` : 'Back to all calls'}</button></Empty></Card> : !lead ? <Card><Empty title="No calls waiting">You have finished your queue. Ask for more leads, or check back when a follow-up is due.</Empty></Card> :
      <div className="desk"><CallCard key={lead.id} lead={lead} onAsked={owed.reload} next={() => { setSkipped(s => [...s.filter(x => x !== lead.id), lead.id]); setChosen(''); }} /><Card flush title={`${group ? NOTHING[group].name : 'Up next'} (${shown.length})`} actions={group && <button className="btn sm" onClick={() => choose('')}>Show all</button>}><ol className="queue">{shown.map(l => <li key={l.id}><button aria-current={l.id === lead.id || undefined} onClick={() => setChosen(l.id)}><strong>{l.clientName || 'Unnamed lead'}</strong><br /><span className="muted small">{l.crm_status === 'New' ? `New, ${l.language || 'no language'}` : `${l.crm_status}, ${(l.callbackDate ?? '') < today ? 'overdue since' : 'due'} ${followUp(l)}`}</span></button></li>)}</ol></Card></div>}</Page>;
}
