import { useState } from 'react';
import { Loader2, MessageSquareText, Send } from 'lucide-react';
import { call, count, day, isoDay, list, periodRange, toast, useAction, useData, when, type Range } from '../core';
import { openForm } from '../forms';
import { Badge, Card, DataTable, Dialog, Failed, Note, Page, PeriodPicker, Skeleton } from '../ui';
import { people, type SendView } from './callUpdates';

interface Waiting { id: string; name: string; body: string }
interface Today { client_id: string; client_name: string; plan: string; end_date: string; owner_name: string; reachable: boolean; calls_today: number; last_sent: string | null; waiting: Waiting[] }
interface Message { id: string; symbol: string; kind: string; client_name: string; plan: string; body: string; status: 'Sent' | 'Failed'; error: string | null; sent_by_name: string; sent_at: string }
type Result = { sent: number; failed: number };

const said = (r: Result) => r.sent ? `Test SMS saved for ${people(r.sent)}.${r.failed ? ` ${people(r.failed)} could not get it.` : ''}` : 'No SMS saved. Check the mobile number.';
const send = (id: string, clients: string[]) => call<Result>('send_research_call', { p_id: id, p_clients: clients });
const TestNote = () => <Note tone="warn">Test mode. Messages are saved in the CRM and no real SMS goes out.</Note>;
/** The message as the client reads it, with how many SMS it takes. */
const Bubble = ({ body }: { body: string }) => <figure className="sms"><p>{body}</p><figcaption>{body.length} characters, {body.length <= 160 ? '1 SMS' : `${Math.ceil(body.length / 153)} SMS`}</figcaption></figure>;

/** Every active client on the call's plans. All who have not had it are ticked. */
export function SendDialog({ id, symbol, onClose }: { id: string; symbol: string; onClose: () => void }) {
  const view = useData(() => call<SendView>('call_send_view', { p_id: id }), [id]); const [off, setOff] = useState<string[]>([]); const [one, setOne] = useState(''); const { act, busy } = useAction();
  const all = view.data?.clients ?? []; const open = all.filter(c => c.reachable && c.status !== 'Sent'); const chosen = open.filter(c => !off.includes(c.id)); const got = all.filter(c => c.status === 'Sent').length;
  const go = (ids: string[], mark = '') => { setOne(mark); void act(async () => { toast(said(await send(id, ids))); }).finally(() => setOne('')); };
  return <Dialog title={`Send ${symbol} by SMS`} lead="Only clients whose plan is running today are listed." onClose={() => !busy && onClose()}><div className="dlg-body stack">
    {view.error ? <Failed error={view.error} retry={view.reload} /> : !view.data ? <Skeleton /> : <><TestNote /><Bubble body={view.data.body} />
      {!all.length ? <Note tone="">No active client has this plan. Clients appear here once Admin activates them.</Note> : <section className="send-list">
        <header><label className="check"><input type="checkbox" disabled={!open.length || busy} checked={open.length ? chosen.length === open.length : got > 0} onChange={e => setOff(e.target.checked ? [] : open.map(c => c.id))} /><strong>{open.length ? 'All clients' : 'Everyone has it'}</strong></label><span className="muted small">{got} of {all.length} sent</span></header>
        <ul>{all.map(c => <li key={c.id}><label className="check"><input type="checkbox" disabled={busy || !open.includes(c)} checked={c.status === 'Sent' || chosen.includes(c)} onChange={() => setOff(off.includes(c.id) ? off.filter(x => x !== c.id) : [...off, c.id])} /><span><strong>{c.name}</strong><small>{c.plan || 'No plan name'}, ends {day(c.ends)}</small></span></label>
          {c.status === 'Sent' ? <span className="sent"><Badge tone="ok">Sent</Badge><small>{when(c.sent_at)}</small></span> : !c.reachable ? <Badge tone="bad">No valid mobile number</Badge> : <button type="button" className="btn sm" disabled={busy} onClick={() => go([c.id], c.id)}>{one === c.id ? <Loader2 size={14} className="spin" /> : <Send size={14} />}{c.status === 'Failed' ? 'Try again' : 'Send SMS'}</button>}</li>)}</ul></section>}</>}</div>
    <div className="dlg-foot"><button className="btn" disabled={busy} onClick={onClose}>{got && !chosen.length ? 'Done' : 'Cancel'}</button>{open.length > 0 && <button className="btn primary" disabled={busy || !chosen.length} onClick={() => go(chosen.map(c => c.id))}>{busy && !one ? <Loader2 size={15} className="spin" /> : <Send size={15} />}Send to {people(chosen.length)}</button>}</div></Dialog>;
}

const sendOne = (c: Today) => openForm({ title: `Send a call to ${c.client_name}`, lead: 'Test mode: no real SMS goes out.', submit: 'Send SMS', done: said, fields: [{ name: 'c', label: 'Call', type: 'select', wide: true, required: true, options: c.waiting.map(w => ({ value: w.id, label: w.name })), value: c.waiting[0].id, helpFor: v => c.waiting.find(w => w.id === v.c)?.body ?? '' }], save: v => send(v.c, [c.client_id]) });
/** The researcher's list for the day: who is active, and who has had nothing yet. */
export function ClientsToday() {
  const rows = useData(() => list<Today>('clients_today', 'client_name'), [], 'clients-today');
  return <DataTable<Today> name="Active clients today" id={c => c.client_id} rows={rows.data} loading={rows.loading} error={rows.error} retry={rows.reload} sort="calls_today" desc={false} empty="No active clients yet" hint="Clients appear here once Admin activates them." filters={[{ key: 'today', label: 'Today', options: ['No call yet', 'Got a call'], match: (c, v) => (v === 'Got a call') === c.calls_today > 0 }]}
    kpis={show => [{ label: 'Active clients', value: count(rows.data?.length), onClick: () => show({}) }, { label: 'Got a call today', value: count(rows.data?.filter(c => c.calls_today).length), onClick: () => show({ today: 'Got a call' }) }, { label: 'No call yet today', value: count(rows.data?.filter(c => !c.calls_today).length), tone: rows.data?.some(c => !c.calls_today) ? 'now' : undefined, onClick: () => show({ today: 'No call yet' }) }]}
    columns={[{ key: 'client_name', label: 'Client', render: c => <strong>{c.client_name}</strong> }, { key: 'plan', label: 'Plan' }, { key: 'end_date', label: 'Plan ends', render: c => day(c.end_date) }, { key: 'calls_today', label: 'Calls today', right: true }, { key: 'last_sent', label: 'Last SMS', value: c => c.last_sent ?? '', render: c => c.last_sent ? when(c.last_sent) : 'None yet' }, { key: 'owner_name', label: 'Handled by', hidden: true }]}
    actions={c => !c.reachable ? <Badge tone="bad">No valid number</Badge> : c.waiting.length ? <button className="btn primary sm" onClick={() => sendOne(c)}><Send size={14} />Send SMS</button> : <span className="muted small">Up to date</span>} />;
}

export function MessagesSent() {
  const [range, setRange] = useState<Range>(periodRange('Today')); const all = useData(() => list<Message>('list_call_messages', 'sent_at'), [], 'call-messages'); const rows = all.data?.filter(m => { const d = isoDay(new Date(m.sent_at)); return d >= range.from && d <= range.to; }); const has = (s: string) => count(rows?.filter(m => m.status === s).length);
  return <Page title="SMS sent" lead="Every call and update sent to clients, and who got it." actions={<PeriodPicker value={range} onChange={setRange} />}><TestNote />{all.error ? <Card><Failed error={all.error} retry={all.reload} /></Card> : <DataTable<Message> name="SMS sent" id={m => m.id} rows={rows} loading={all.loading} empty="No SMS in this period" hint="Open Research calls and choose Send SMS." sort="sent_at" filters={[{ key: 'status', label: 'Status', options: ['Sent', 'Failed'] }, { key: 'kind', label: 'Message', options: ['Call', 'Target 1 reached', 'Target 2 reached', 'Stop loss reached', 'Closed'] }]}
    kpis={show => [{ label: 'Sent', value: has('Sent'), onClick: () => show({ status: 'Sent' }) }, { label: 'Failed', value: has('Failed'), onClick: () => show({ status: 'Failed' }) }, { label: 'Clients reached', value: count(new Set(rows?.filter(m => m.status === 'Sent').map(m => m.client_name)).size) }]}
    columns={[{ key: 'client_name', label: 'Client', render: m => <><strong>{m.client_name}</strong><small>{m.plan}</small></> }, { key: 'symbol', label: 'Script' }, { key: 'kind', label: 'Message', render: m => <span className="row" style={{ gap: 6 }}><MessageSquareText size={14} />{m.kind}</span> }, { key: 'status', label: 'Status', keep: true, render: m => m.status === 'Sent' ? <Badge tone="ok">Sent (test)</Badge> : <><Badge tone="bad">Failed</Badge><small>{m.error}</small></> }, { key: 'sent_at', label: 'When', render: m => when(m.sent_at) }, { key: 'body', label: 'Text', hidden: true }, { key: 'sent_by_name', label: 'Sent by', hidden: true }]} />}</Page>;
}
