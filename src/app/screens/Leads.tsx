import { useState } from 'react';
import { FileUp, HandHelping, Pencil, Phone, Plus, Trash2 } from 'lucide-react';
import { leadLanguages } from '../../utils/leadLanguages';
import { call, check, count, day, db, isoDay, leadsTeams, openLead, useCounts, useData, useMe, useRoute, when } from '../core';
import { DataTable, Dialog, Facts, Failed, Note, Page, Skeleton, Status, type Query, Phoned } from '../ui';
import { askReason } from '../forms';
import { ImportLeads } from './Import';
import { hidesNumbers } from '../nav';
import { deleteRecord } from '../records';
import { addLead, askForLeads, editLead, followUp, LEAD_COLUMNS, LEAD_STATUSES, type Lead } from './leadData';

const holder = (l: Lead) => l.isTeamPool ? `${l.teamLeaderName ?? 'Team'} (team pool)` : l.assignedToName || 'Unassigned pool';

const CHASING = ['Call back', 'Interested', 'Follow-up', 'Not reachable'];
async function load(q: Query) {
  let query = db().rpc('list_leads', {}, { count: 'exact' }).select(LEAD_COLUMNS);
  // Characters that have a meaning in the filter syntax are dropped from the search words.
  const words = q.search.replace(/[^\p{L}\p{N}\s@+-]/gu, ' ').trim();
  if (words) query = query.or(`clientName.ilike.*${words}*,phone.ilike.*${words}*,city.ilike.*${words}*,assignedToName.ilike.*${words}*`);
  if (q.filters.crm_status) query = query.eq('crm_status', q.filters.crm_status);
  if (q.filters.language) query = query.eq('language', q.filters.language);
  if (q.filters.holder === 'pool') query = query.or('assignedToId.is.null,assignedToId.eq.');
  if (q.filters.holder === 'team') query = query.eq('isTeamPool', true);
  if (q.filters.holder === 'caller') query = query.neq('assignedToId', '').eq('isTeamPool', false);
  if (q.filters.work === 'uncalled') query = query.eq('crm_status', 'New').neq('assignedToId', '');
  if (q.filters.work === 'overdue') query = query.in('crm_status', CHASING).neq('callbackDate', '').lt('callbackDate', isoDay());
  if (q.filters.work === 'today') query = query.in('crm_status', CHASING).like('callbackDate', `${isoDay()}*`);
  if (q.from) query = query.gte('created', `${q.from}T00:00:00+05:30`);
  if (q.to) query = query.lte('created', `${q.to}T23:59:59.999+05:30`);
  const { data, error, count: total } = await query.order(q.sort || 'created', { ascending: !q.desc }).order('id').range(q.page * q.size, (q.page + 1) * q.size - 1);
  check(error);
  return { rows: (data ?? []) as unknown as Lead[], total: total ?? 0 };
}

export function LeadDrawer({ lead, onClose }: { lead: Lead; onClose: () => void }) {
  const me = useMe(); const admin = me.role === 'admin'; const history = useData(() => call<{ title: string; note: string; who: string; at: string }[]>('lead_history', { p_lead: lead.id }), [lead.id]);
  const mine = lead.assignedToId === me.employeeId && !lead.isTeamPool && ['employee', 'team_lead'].includes(me.role) && !['Converted', 'Payment pending', 'Do not call'].includes(lead.crm_status);
  return <Dialog kind="drawer" title={lead.clientName || 'Unnamed lead'} lead={lead.phone} onClose={onClose}><div className="dlg-body"><div className="row"><Status value={lead.crm_status} />{mine && <button className="btn primary sm" onClick={() => { onClose(); openLead(lead.id); }}><Phone size={15} />Open in calling desk</button>}</div>
    <Facts items={[['Held by', holder(lead)], ['Given on', when(lead.assignedAt)], ['Language', lead.language], ['Next follow-up', followUp(lead)], ['Last contact', when(lead.lastContactDate)], ['Email', lead.email], ['Place', [lead.city, lead.state].filter(Boolean).join(', ')], ['Source', lead.source], ['Added', day(lead.created)]]} />
    {admin && lead.crm_status === 'Do not call' && <Note tone="warn"><div className="row"><span className="grow">This client asked not to be called. Nobody else can see the lead.</span><button className="btn sm" onClick={() => { onClose(); askReason('Allow calls again?', 'Allow calls', r => call('allow_calls', { p_lead: lead.id, p_reason: r }), 'The lead is back in the pool.', 'Only for a wrong click, or if the client changed their mind.'); }}>Allow calls again</button></div></Note>}{admin && lead.crm_status !== 'Do not call' && <div className="row"><button className="btn sm" onClick={() => { onClose(); editLead(lead); }}><Pencil size={14} />Edit details</button><button className="btn sm danger" onClick={() => { onClose(); deleteRecord('Lead', lead.id, lead.clientName || 'this lead'); }}><Trash2 size={14} />Delete</button></div>}
    {lead.description && <section><h3>Latest note</h3><p>{lead.description}</p></section>}
    <section><h3>History</h3>{history.error ? <Failed error={history.error} retry={history.reload} /> : history.loading ? <Skeleton /> : history.data!.length ? <ol className="timeline">{history.data!.map((h, i) => <li key={i}><strong>{h.title}</strong> <span className="muted small">{when(h.at)}{h.who && `, ${h.who}`}</span>{h.note && <p>{h.note}</p>}</li>)}</ol> : <p className="muted">Nothing has happened on this lead yet.</p>}</section></div></Dialog>;
}
function LeadTable({ own }: { own?: boolean }) {
  const me = useMe(); const c = useCounts(); const pool = ['super_admin', 'admin', 'manager'].includes(me.role);
  const [open, setOpen] = useState<Lead | null>(null); const work = useRoute()[1] ?? '';
  return <><DataTable<Lead> key={work} start={['uncalled', 'overdue', 'today'].includes(work) ? { work } : undefined} name={own ? 'My leads' : 'Leads'} id={l => l.id} load={load} search={hidesNumbers(me.role) ? 'Name, city or caller' : 'Name, number, city or caller'} sort={own ? 'assignedAt' : 'created'} dates={!own} onRow={setOpen} empty="No leads yet" hint={own ? 'Leads given to you appear here.' : 'Import a file or add a lead to begin.'}
    kpis={show => [{ label: own ? 'Leads you hold' : 'All leads', value: count(c?.leads.total), onClick: () => show({}) }, ...(pool ? [{ label: 'Unassigned pool', value: count(c?.leads.pool), onClick: () => show({ holder: 'pool' }) }] : []), { label: own ? 'Not called yet' : 'Given but not called', value: count(c?.leads.uncalled), onClick: () => show({ work: 'uncalled' }) }, { label: 'Overdue follow-ups', value: count(c?.leads.overdue), tone: c?.leads.overdue ? 'bad' : undefined, onClick: () => show({ work: 'overdue' }) }, { label: 'Due today', value: count(c?.leads.due_today), onClick: () => show({ work: 'today' }) }]}
    filters={[{ key: 'work', label: 'To do', options: [{ value: 'uncalled', label: 'Not called yet' }, { value: 'overdue', label: 'Overdue follow-ups' }, { value: 'today', label: 'Due today' }] }, { key: 'crm_status', label: 'Status', options: LEAD_STATUSES }, { key: 'language', label: 'Language', options: leadLanguages }, ...(own ? [] : [{ key: 'holder', label: 'Held by', options: [{ value: 'pool', label: 'Unassigned pool' }, { value: 'team', label: 'Team pools' }, { value: 'caller', label: 'Callers' }] }])]}
    columns={[{ key: 'clientName', label: 'Lead', sort: 'clientName', render: l => <strong>{l.clientName || 'Unnamed lead'}</strong> }, { key: 'phone', label: 'Phone', sort: 'phone', render: l => <Phoned value={l.phone} /> }, { key: 'crm_status', label: 'Status', sort: 'crm_status', render: l => <Status value={l.crm_status} /> }, { key: 'language', label: 'Language', sort: 'language' },
      { key: 'callbackDate', label: 'Next follow-up', sort: 'callbackDate', value: followUp }, { key: 'holder', label: 'Held by', sort: 'assignedToName', value: holder, hidden: own }, { key: 'lastContactDate', label: 'Last contact', sort: 'lastContactDate', value: l => l.lastContactDate ? when(l.lastContactDate) : '' },
      { key: 'city', label: 'City', sort: 'city', hidden: true }, { key: 'source', label: 'Source', sort: 'source', hidden: true }, { key: 'created', label: 'Added', sort: 'created', value: l => day(l.created), hidden: own }]} />{open && <LeadDrawer lead={open} onClose={() => setOpen(null)} />}</>;
}
export function Leads() {
  const me = useMe(); const [importing, setImporting] = useState(false); const edits = ['admin', 'manager'].includes(me.role);
  return <Page title="Leads" lead={leadsTeams(me.role) ? 'Every lead held by your team.' : 'Search and filter leads, or bring in new ones.'} actions={edits && <><button className="btn" onClick={addLead}><Plus size={16} />Add lead</button><button className="btn primary" onClick={() => setImporting(true)}><FileUp size={16} />Import file</button></>}>
    <LeadTable />{importing && <ImportLeads onClose={() => setImporting(false)} />}</Page>;
}
export function MyLeads() {
  return <Page title="My leads" lead="Every lead you hold, with its status and next follow-up." actions={<button className="btn" onClick={askForLeads}><HandHelping size={16} />Ask for leads</button>}><LeadTable own /></Page>;
}
