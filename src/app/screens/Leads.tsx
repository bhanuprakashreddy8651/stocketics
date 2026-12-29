import { useState } from 'react';
import { FileUp, HandHelping, Phone, Plus } from 'lucide-react';
import { leadLanguages } from '../../utils/leadLanguages';
import { call, check, count, day, db, go, openLead, useCounts, useData, useMe, when } from '../core';
import { DataTable, Dialog, Facts, Failed, Kpis, openForm, Page, Skeleton, Status, type Query } from '../ui';
import { ImportLeads } from './Import';

export interface Lead {
  id: string; clientName: string; phone: string; email: string | null; city: string | null; state: string | null; language: string | null; source: string | null; crm_status: string; assignedToId: string | null; assignedToName: string | null; teamLeaderName: string | null; isTeamPool: boolean;
  assignedAt: string | null; lastContactDate: string | null; callbackDate: string | null; callbackTime: string | null; description: string | null; created: string;
}
export const LEAD_COLUMNS = 'id,clientName,phone,email,city,state,language,source,crm_status,assignedToId,assignedToName,teamLeaderName,isTeamPool,assignedAt,lastContactDate,callbackDate,callbackTime,description,created';
export const LEAD_STATUSES = ['New', 'Not reachable', 'Call back', 'Interested', 'Follow-up', 'Payment pending', 'Converted', 'Not interested', 'Invalid', 'Do not call'];
export const followUp = (l: Pick<Lead, 'callbackDate' | 'callbackTime'>) => l.callbackDate ? `${day(l.callbackDate)}${l.callbackTime ? `, ${l.callbackTime}` : ''}` : '';
const holder = (l: Lead) => l.isTeamPool ? `${l.teamLeaderName ?? 'Team'} (team pool)` : l.assignedToName || 'Unassigned pool';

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
  if (q.from) query = query.gte('created', `${q.from}T00:00:00+05:30`);
  if (q.to) query = query.lte('created', `${q.to}T23:59:59.999+05:30`);
  const { data, error, count: total } = await query.order(q.sort || 'created', { ascending: !q.desc }).order('id').range(q.page * q.size, (q.page + 1) * q.size - 1);
  check(error);
  return { rows: (data ?? []) as unknown as Lead[], total: total ?? 0 };
}

export function LeadDrawer({ lead, onClose }: { lead: Lead; onClose: () => void }) {
  const me = useMe(); const history = useData(() => call<{ title: string; note: string; who: string; at: string }[]>('lead_history', { p_lead: lead.id }), [lead.id]);
  const mine = lead.assignedToId === me.employeeId && !lead.isTeamPool && ['employee', 'team_lead'].includes(me.role) && !['Converted', 'Payment pending', 'Do not call'].includes(lead.crm_status);
  return <Dialog kind="drawer" title={lead.clientName || 'Unnamed lead'} lead={lead.phone} onClose={onClose}><div className="dlg-body"><div className="row"><Status value={lead.crm_status} />{mine && <button className="btn primary sm" onClick={() => { onClose(); openLead(lead.id); }}><Phone size={15} />Open in calling desk</button>}</div>
    <Facts items={[['Held by', holder(lead)], ['Given on', when(lead.assignedAt)], ['Language', lead.language], ['Next follow-up', followUp(lead)], ['Last contact', when(lead.lastContactDate)], ['Email', lead.email], ['Place', [lead.city, lead.state].filter(Boolean).join(', ')], ['Source', lead.source], ['Added', day(lead.created)]]} />
    {lead.description && <section><h3>Latest note</h3><p>{lead.description}</p></section>}
    <section><h3>History</h3>{history.error ? <Failed error={history.error} retry={history.reload} /> : history.loading ? <Skeleton /> : history.data!.length ? <ol className="timeline">{history.data!.map((h, i) => <li key={i}><strong>{h.title}</strong> <span className="muted small">{when(h.at)}{h.who && `, ${h.who}`}</span>{h.note && <p>{h.note}</p>}</li>)}</ol> : <p className="muted">Nothing has happened on this lead yet.</p>}</section></div></Dialog>;
}
function LeadTable({ own }: { own?: boolean }) {
  const [open, setOpen] = useState<Lead | null>(null);
  return <><DataTable<Lead> name={own ? 'My leads' : 'Leads'} id={l => l.id} load={load} search="Name, number, city or caller" sort={own ? 'assignedAt' : 'created'} dates={!own} onRow={setOpen} empty="No leads yet" hint={own ? 'Leads given to you appear here.' : 'Import a file or add a lead to begin.'}
    filters={[{ key: 'crm_status', label: 'Status', options: LEAD_STATUSES }, { key: 'language', label: 'Language', options: leadLanguages }, ...(own ? [] : [{ key: 'holder', label: 'Held by', options: [{ value: 'pool', label: 'Unassigned pool' }, { value: 'team', label: 'Team pools' }, { value: 'caller', label: 'Callers' }] }])]}
    columns={[{ key: 'clientName', label: 'Lead', sort: 'clientName', render: l => <strong>{l.clientName || 'Unnamed lead'}</strong> }, { key: 'phone', label: 'Phone', sort: 'phone', render: l => <span className="num">{l.phone}</span> }, { key: 'crm_status', label: 'Status', sort: 'crm_status', render: l => <Status value={l.crm_status} /> }, { key: 'language', label: 'Language', sort: 'language' },
      { key: 'callbackDate', label: 'Next follow-up', sort: 'callbackDate', value: followUp }, { key: 'holder', label: 'Held by', sort: 'assignedToName', value: holder, hidden: own }, { key: 'lastContactDate', label: 'Last contact', sort: 'lastContactDate', value: l => l.lastContactDate ? when(l.lastContactDate) : '' },
      { key: 'city', label: 'City', sort: 'city', hidden: true }, { key: 'source', label: 'Source', sort: 'source', hidden: true }, { key: 'created', label: 'Added', sort: 'created', value: l => day(l.created), hidden: own }]} />{open && <LeadDrawer lead={open} onClose={() => setOpen(null)} />}</>;
}
export const addLead = () => openForm({ title: 'Add a lead', submit: 'Add lead', done: 'Lead added to the unassigned pool.', fields: [{ name: 'name', label: 'Name', required: true }, { name: 'phone', label: 'Mobile number', type: 'tel', required: true }, { name: 'language', label: 'Language', type: 'select', options: leadLanguages, required: true, help: 'Decides which callers can receive it.' }, { name: 'city', label: 'City' }, { name: 'source', label: 'Source' }],
  save: v => call('add_lead', { p_name: v.name, p_phone: v.phone, p_language: v.language, p_city: v.city, p_source: v.source }) });
export const askForLeads = () => openForm({ title: 'Ask for more leads', lead: 'Your manager sees this straight away.', submit: 'Send request', done: 'Request sent to your manager.', fields: [{ name: 'language', label: 'Language', type: 'select', options: leadLanguages, required: true }, { name: 'n', label: 'How many leads', type: 'number', min: 1, max: 500, step: '1', required: true, value: 50 }], save: v => call('request_leads', { p_language: v.language, p_count: Number(v.n) }) });

export function Leads() {
  const me = useMe(); const c = useCounts(); const [importing, setImporting] = useState(false); const edits = ['super_admin', 'admin', 'manager'].includes(me.role);
  return <Page title="Leads" lead={me.role === 'team_lead' ? 'Every lead held by your team.' : 'Search, filter and export leads, or bring in new ones.'} actions={edits && <><button className="btn" onClick={addLead}><Plus size={16} />Add lead</button><button className="btn primary" onClick={() => setImporting(true)}><FileUp size={16} />Import file</button></>}>
    <Kpis items={[{ label: 'All leads', value: count(c?.leads.total) }, ...(edits ? [{ label: 'Unassigned pool', value: count(c?.leads.pool), onClick: () => go('allocate') }] : []), { label: 'Given but not called', value: count(c?.leads.uncalled) }, { label: 'Overdue follow-ups', value: count(c?.leads.overdue), tone: c?.leads.overdue ? 'bad' as const : undefined }]} />
    <LeadTable />{importing && <ImportLeads onClose={() => setImporting(false)} />}</Page>;
}
export function MyLeads() {
  return <Page title="My leads" lead="Every lead you hold, with its status and next follow-up." actions={<button className="btn" onClick={askForLeads}><HandHelping size={16} />Ask for leads</button>}><LeadTable own /></Page>;
}
