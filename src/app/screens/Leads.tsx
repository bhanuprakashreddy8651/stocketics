import { useState } from 'react';
import { ArrowLeftRight, FileUp, HandHelping, Pencil, MessagesSquare, Phone, Plus, Trash2 } from 'lucide-react';
import { leadLanguages } from '../../utils/leadLanguages';
import { addDays, call, check, count, day, db, isoDay, leadsTeams, list, openLead, type Me, useCounts, useData, useMe, useRoute, when } from '../core';
import { Card, DataTable, Dialog, Facts, Failed, Note, Page, Skeleton, Status, type Query, Phoned } from '../ui';
import { askReason } from '../forms';
import { messageHandler, moveLead } from './teamActions';
import { ImportLeads } from './Import';
import { hidesNumbers, numberOr } from '../nav';
import { deleteRecord } from '../records';
import { addLead, askForLeads, editLead, followUp, LEAD_COLUMNS, LEAD_STATUSES, type Lead } from './leadData';

const holder = (l: Lead) => l.isTeamPool ? `${l.teamLeaderName ?? 'Team'} (team pool)` : l.assignedToName || 'Unassigned pool';

const CHASING = ['Call back', 'Interested', 'Follow-up', 'Not reachable'];
/** The follow-up pool holds every lead whose client expects another call. */
const loadPool = (q: Query) => load(q, true);
const tomorrow = () => addDays(isoDay(), 1);
async function load(q: Query, pool = false) {
  let query = db().rpc('list_leads', {}, { count: 'exact' }).select(LEAD_COLUMNS);
  // Characters that have a meaning in the filter syntax are dropped from the search words.
  const words = q.search.replace(/[^\p{L}\p{N}\s@+-]/gu, ' ').trim();
  if (words) query = query.or(`clientName.ilike.*${words}*,phone.ilike.*${words}*,city.ilike.*${words}*,assignedToName.ilike.*${words}*`);
  if (pool) query = query.in('crm_status', CHASING);
  if (q.filters.crm_status) query = query.eq('crm_status', q.filters.crm_status);
  if (q.filters.language) query = query.eq('language', q.filters.language);
  if (q.filters.holder === 'pool') query = query.or('assignedToId.is.null,assignedToId.eq.');
  if (q.filters.holder === 'team') query = query.eq('isTeamPool', true);
  if (q.filters.holder === 'caller') query = query.neq('assignedToId', '').eq('isTeamPool', false);
  if (q.filters.work === 'uncalled') query = query.eq('crm_status', 'New').neq('assignedToId', '');
  if (q.filters.work === 'overdue') query = query.in('crm_status', CHASING).neq('callbackDate', '').lt('callbackDate', isoDay());
  if (q.filters.work === 'today') query = query.in('crm_status', CHASING).like('callbackDate', `${isoDay()}*`);
  if (q.filters.work === 'later') query = query.in('crm_status', CHASING).gte('callbackDate', tomorrow());
  if (q.filters.work === 'undated') query = query.in('crm_status', CHASING).or('callbackDate.is.null,callbackDate.eq.');
  if (q.from) query = query.gte('created', `${q.from}T00:00:00+05:30`);
  if (q.to) query = query.lte('created', `${q.to}T23:59:59.999+05:30`);
  const { data, error, count: total } = await query.order(q.sort || 'created', { ascending: !q.desc, nullsFirst: false }).order('id').range(q.page * q.size, (q.page + 1) * q.size - 1);
  check(error);
  return { rows: (data ?? []) as unknown as Lead[], total: total ?? 0 };
}

/** Who may pass a lead to another caller. A lead nobody holds can be passed on once it is a follow-up; new ones go out from Allocate. */
const MOVERS = ['senior_team_lead', 'manager', 'admin'];
const canMove = (l: Lead, role: string) => MOVERS.includes(role) && (l.assignedToId ? !['Converted', 'Payment pending', 'Do not call'].includes(l.crm_status) : role !== 'senior_team_lead' && CHASING.includes(l.crm_status));
const isMine = (l: Lead, me: Me) => l.assignedToId === me.employeeId && !l.isTeamPool && ['employee', 'team_lead'].includes(me.role) && !['Converted', 'Payment pending', 'Do not call'].includes(l.crm_status);
function LeadDrawer({ lead, onClose }: { lead: Lead; onClose: () => void }) {
  const me = useMe(); const admin = me.role === 'admin'; const history = useData(() => call<{ title: string; note: string; who: string; at: string }[]>('lead_history', { p_lead: lead.id }), [lead.id]);
  const mine = isMine(lead, me);
  return <Dialog kind="drawer" title={lead.clientName || 'Unnamed lead'} lead={numberOr(lead.phone, lead.language ? `${lead.language} lead` : 'Lead')} onClose={onClose}><div className="dlg-body"><div className="row"><Status value={lead.crm_status} />{mine && <button className="btn primary sm" onClick={() => { onClose(); openLead(lead.id); }}><Phone size={15} />Open in calling desk</button>}</div>
    {MOVERS.includes(me.role) && lead.assignedToId !== me.employeeId && (canMove(lead, me.role) || me.role === 'senior_team_lead') && <div className="row">{canMove(lead, me.role) && <button className="btn sm primary" onClick={() => { onClose(); void moveLead(lead); }}><ArrowLeftRight size={14} />{lead.assignedToId ? 'Move to another caller' : 'Give to a caller'}</button>}{me.role === 'senior_team_lead' && lead.assignedToId && <button className="btn sm" onClick={() => void messageHandler(lead.assignedToId!, lead.assignedToName ?? '', `please follow up with ${lead.clientName || 'this lead'}.`)}><MessagesSquare size={14} />Message caller</button>}</div>}
    <Facts items={[['Held by', holder(lead)], ['Given on', when(lead.assignedAt)], ['Language', lead.language], ['Next follow-up', followUp(lead)], ['Last contact', when(lead.lastContactDate)], ['Email', lead.email], ['Place', [lead.city, lead.state].filter(Boolean).join(', ')], ['Source', lead.source], ['Added', day(lead.created)]]} />
    {admin && lead.crm_status === 'Do not call' && <Note tone="warn"><div className="row"><span className="grow">This client asked not to be called. Nobody else can see the lead.</span><button className="btn sm" onClick={() => { onClose(); askReason('Allow calls again?', 'Allow calls', r => call('allow_calls', { p_lead: lead.id, p_reason: r }), 'The lead is back in the pool.', 'Only for a wrong click, or if the client changed their mind.'); }}>Allow calls again</button></div></Note>}{admin && lead.crm_status !== 'Do not call' && <div className="row"><button className="btn sm" onClick={() => { onClose(); editLead(lead); }}><Pencil size={14} />Edit details</button><button className="btn sm danger" onClick={() => { onClose(); deleteRecord('Lead', lead.id, lead.clientName || 'this lead'); }}><Trash2 size={14} />Delete</button></div>}
    {lead.description && <section><h3>Latest note</h3><p>{lead.description}</p></section>}
    <section><h3>History</h3>{history.error ? <Failed error={history.error} retry={history.reload} /> : history.loading ? <Skeleton /> : history.data!.length ? <ol className="timeline">{history.data!.map((h, i) => <li key={i}><strong>{h.title}</strong> <span className="muted small">{when(h.at)}{h.who && `, ${h.who}`}</span>{h.note && <p>{h.note}</p>}</li>)}</ol> : <p className="muted">Nothing has happened on this lead yet.</p>}</section></div></Dialog>;
}
function LeadTable({ own }: { own?: boolean }) {
  const me = useMe(); const c = useCounts(); const pool = ['super_admin', 'admin', 'manager'].includes(me.role);
  const [open, setOpen] = useState<Lead | null>(null); const work = useRoute()[1] ?? '';
  return <><DataTable<Lead> key={work} start={['uncalled', 'overdue', 'today'].includes(work) ? { work } : undefined} name={own ? 'My leads' : 'Leads'} id={l => l.id} load={load} search={hidesNumbers(me.role) ? 'Name, city or caller' : 'Name, number or caller'} sort={own ? 'assignedAt' : 'created'} dates={!own} onRow={setOpen} actions={me.role === 'senior_team_lead' ? l => canMove(l, me.role) && <button className="btn sm" onClick={() => void moveLead(l)}><ArrowLeftRight size={14} />Move</button> : undefined} empty="No leads yet" hint={own ? 'Leads given to you appear here.' : 'Import a file or add a lead to begin.'}
    kpis={show => [{ label: own ? 'Leads you hold' : 'All leads', value: count(c?.leads.total), onClick: () => show({}) }, ...(pool ? [{ label: 'Unassigned pool', value: count(c?.leads.pool), onClick: () => show({ holder: 'pool' }) }] : []), { label: own ? 'Not called yet' : 'Given but not called', value: count(c?.leads.uncalled), onClick: () => show({ work: 'uncalled' }) }, { label: 'Overdue follow-ups', value: count(c?.leads.overdue), tone: c?.leads.overdue ? 'bad' : undefined, onClick: () => show({ work: 'overdue' }) }, { label: 'Due today', value: count(c?.leads.due_today), onClick: () => show({ work: 'today' }) }]}
    filters={[{ key: 'work', label: 'To do', options: [{ value: 'uncalled', label: 'Not called yet' }, { value: 'overdue', label: 'Overdue follow-ups' }, { value: 'today', label: 'Due today' }] }, { key: 'crm_status', label: 'Status', options: LEAD_STATUSES }, { key: 'language', label: 'Language', options: leadLanguages }, ...(own ? [] : [{ key: 'holder', label: 'Held by', options: [{ value: 'pool', label: 'Unassigned pool' }, { value: 'team', label: 'Team pools' }, { value: 'caller', label: 'Callers' }] }])]}
    columns={[{ key: 'clientName', label: 'Lead', sort: 'clientName', render: l => <strong>{l.clientName || 'Unnamed lead'}</strong> }, ...(hidesNumbers(me.role) ? [] : [{ key: 'phone', label: 'Phone', sort: 'phone', keep: true, render: (l: Lead) => <Phoned value={l.phone} /> }]), { key: 'crm_status', label: 'Status', sort: 'crm_status', render: l => <Status value={l.crm_status} /> }, { key: 'language', label: 'Language', sort: 'language' },
      { key: 'callbackDate', label: 'Next follow-up', keep: true, sort: 'callbackDate', value: followUp }, { key: 'holder', label: 'Held by', sort: 'assignedToName', value: holder, hidden: own }, { key: 'lastContactDate', label: 'Last contact', hidden: true, sort: 'lastContactDate', value: l => l.lastContactDate ? when(l.lastContactDate) : '' },
      { key: 'city', label: 'City', sort: 'city', hidden: true }, { key: 'source', label: 'Source', sort: 'source', hidden: true }, { key: 'created', label: 'Added', sort: 'created', value: l => day(l.created), hidden: true }]} />{open && <LeadDrawer lead={open} onClose={() => setOpen(null)} />}</>;
}
export function Leads() {
  const me = useMe(); const [importing, setImporting] = useState(false); const edits = ['admin', 'manager'].includes(me.role);
  return <Page title="Leads" lead={leadsTeams(me.role) ? me.role === 'senior_team_lead' ? 'Every lead your teams hold. Move one when its caller is away or falls behind.' : 'Every lead held by your team.' : 'Search and filter leads, or bring in new ones.'} actions={edits && <><button className="btn" onClick={addLead}><Plus size={16} />Add lead</button><button className="btn primary" onClick={() => setImporting(true)}><FileUp size={16} />Import file</button></>}>
    <LeadTable />{importing && <ImportLeads onClose={() => setImporting(false)} />}</Page>;
}
interface Counts { total: number; overdue: number; today: number; later: number; undated: number }
/** Every follow-up in one place: a caller's own, a leader's teams, or all of them for the manager and admin. */
export function FollowUps() {
  const me = useMe(); const n = useData(() => call<Counts>('follow_up_pool'), [], 'follow-ups'); const [open, setOpen] = useState<Lead | null>(null); const work = useRoute()[1] ?? ''; const own = me.role === 'employee'; const c = n.data; const caller = own || me.role === 'team_lead';
  return <Page title="Follow-up pool" lead={own ? 'Every client of yours who expects another call.' : me.role === 'super_admin' ? 'Every client who expects another call, and who holds the lead.' : me.role === 'team_lead' ? 'Every client of your team who expects another call.' : 'Every client who expects another call. Pass one on when its caller is away or falls behind.'}>
    <DataTable<Lead> key={work} start={['overdue', 'today', 'later', 'undated'].includes(work) ? { work } : undefined} name="Follow-up pool" id={l => l.id} load={loadPool} search={hidesNumbers(me.role) ? 'Name, city or caller' : 'Name, number or caller'} sort="callbackDate" desc={false} onRow={setOpen} empty="No follow-ups waiting" hint="A lead comes here when its call is saved as Call back, Interested, Follow-up or Not reachable."
      actions={l => isMine(l, me) ? <button className="btn primary sm" onClick={() => openLead(l.id)}><Phone size={14} />Call</button> : canMove(l, me.role) && <button className="btn sm" onClick={() => void moveLead(l)}><ArrowLeftRight size={14} />{l.assignedToId ? 'Move' : 'Give'}</button>}
      kpis={show => [{ label: 'In the follow-up pool', value: count(c?.total), onClick: () => show({}) }, { label: 'Overdue', value: count(c?.overdue), tone: c?.overdue ? 'bad' : undefined, onClick: () => show({ work: 'overdue' }) }, { label: 'Due today', value: count(c?.today), tone: c?.today ? 'now' : undefined, onClick: () => show({ work: 'today' }) }, { label: 'Coming up', value: count(c?.later), onClick: () => show({ work: 'later' }) }, { label: 'No date set', value: count(c?.undated), onClick: () => show({ work: 'undated' }) }]}
      filters={[{ key: 'work', label: 'When', options: [{ value: 'overdue', label: 'Overdue' }, { value: 'today', label: 'Due today' }, { value: 'later', label: 'Coming up' }, { value: 'undated', label: 'No date set' }] }, { key: 'crm_status', label: 'Status', options: CHASING }, { key: 'language', label: 'Language', options: leadLanguages }]}
      columns={[{ key: 'clientName', label: 'Lead', sort: 'clientName', render: l => <strong>{l.clientName || 'Unnamed lead'}</strong> }, { key: 'callbackDate', label: 'Next follow-up', keep: true, sort: 'callbackDate', value: l => followUp(l) || 'Not set' }, { key: 'crm_status', label: 'Status', sort: 'crm_status', render: l => <Status value={l.crm_status} /> }, { key: 'language', label: 'Language', sort: 'language' }, { key: 'holder', label: 'Held by', sort: 'assignedToName', value: holder, hidden: own },
        { key: 'description', label: 'Latest note', sort: false, hidden: true }, { key: 'lastContactDate', label: 'Last contact', hidden: true, sort: 'lastContactDate', value: l => l.lastContactDate ? when(l.lastContactDate) : '' }]} />
    {caller && c?.total === 0 && <p className="muted">Save a call with a follow-up date on the calling desk and the lead appears here.</p>}{open && <LeadDrawer lead={open} onClose={() => setOpen(null)} />}</Page>;
}
interface Asked { id: string; language: string; quantity: number; status: string; created_at: string; mine: boolean; note: string | null }
/** What came of the caller's requests for more leads. */
function MyRequests() {
  const asked = useData(() => list<Asked>('list_lead_requests', 'created_at'), [], 'lead-requests'); const mine = asked.data?.filter(a => a.mine).slice(0, 8);
  return asked.error ? <Card title="Your lead requests"><Failed error={asked.error} retry={asked.reload} /></Card> : !mine?.length ? null : <><h2 style={{ fontSize: 16 }}>Your lead requests</h2><DataTable<Asked> simple name="Your lead requests" id={a => a.id} rows={mine} empty="No requests" columns={[{ key: 'language', label: 'Language', render: a => <strong>{a.language}</strong> }, { key: 'quantity', label: 'Asked for', right: true }, { key: 'status', label: 'Status', keep: true, render: a => <Status value={a.status} /> }, { key: 'note', label: 'Note', value: a => a.note ?? (a.status === 'Pending' ? 'Comes as new leads arrive, or when a leader gives them' : '') }, { key: 'created_at', label: 'When', render: a => when(a.created_at) }]} /></>;
}
export function MyLeads() {
  return <Page title="My leads" lead="Every lead you hold, with its status and next follow-up." actions={<button className="btn" onClick={askForLeads}><HandHelping size={16} />Ask for leads</button>}><LeadTable own /><MyRequests /></Page>;
}
