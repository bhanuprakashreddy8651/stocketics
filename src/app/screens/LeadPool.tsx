import { useState } from 'react';
import { FileUp, Plus } from 'lucide-react';
import { call, count, go, table, useData, when } from '../core';
import { openForm } from '../forms';
import { Ranks, type Rank } from '../Ranks';
import { groupLanguages, leadLanguages } from '../../utils/leadLanguages';
import { LeadCounts } from '../LeadCounts';
import { Card, DataTable, Failed, Note, Page, Skeleton } from '../ui';
import { ImportLeads } from './Import';
import { addLead } from './leadData';
import { usePool } from './pool';
import { ResponsePools } from './ResponsePools';

interface Upload { id: string; file_name: string; sheet_name: string; imported: number; duplicates: number; invalid: number; uploaded_by: string | null; uploaded_at: string }
const empty = { title: 'The pool is empty', note: 'Upload a file to fill it.' };
/** The pool in short, for the dashboards of the roles that fill it. */
export function PoolCard() {
  const pool = usePool(); const title = 'Leads waiting in the pool';
  return pool.error ? <Card title={title}><Failed error={pool.error} retry={pool.reload} /></Card> : !pool.data ? <Card title={title}><Skeleton /></Card> : <Ranks title={title} rows={groupLanguages(pool.data.languages, (a, b) => ({ ...a, n: a.n + b.n }))} total={pool.data.total} empty={empty} onPick={() => go('pool')} actions={<button className="btn sm" onClick={() => go('pool')}>Open Lead pool</button>} />;
}

/** Leads nobody calls, because no caller works in their language or the file named none. */
function Unsorted({ rows }: { rows: Rank[] }) {
  const stuck = rows.filter(r => r.n && !leadLanguages.includes(r.name)); const n = stuck.reduce((a, r) => a + r.n, 0); if (!n) return null; const named = (l: string) => l === 'Not set' ? 'No language' : l;
  const sort = () => openForm({ title: 'Choose a language to call in', lead: 'These leads then go out to callers who speak it, like any other lead.', submit: 'Move leads', done: (moved: number) => `${count(moved)} leads moved.`, fields: [
    { name: 'from', label: 'Leads in', type: 'select', required: true, value: stuck.length === 1 ? stuck[0].name : '', options: stuck.map(r => ({ value: r.name, label: `${named(r.name)} (${count(r.n)})` })) },
    { name: 'to', label: 'Call them in', type: 'select', required: true, options: leadLanguages },
    { name: 'n', label: 'How many', type: 'number', min: 1, max: 50000, step: '1', placeholder: 'All of them', wide: true, help: 'Leave empty to move all of them. Oldest first.' }],
    save: v => call<number>('sort_pool_leads', { p_from: v.from, p_to: v.to, p_count: Number(v.n) || 50000 }) });
  return <Note tone="warn"><strong>{count(n)} leads are not being called.</strong> They have no language, or one your callers do not use. <button className="btn sm" onClick={sort}>Choose a language</button></Note>;
}
/** For HR and the manager: fill the pool and see what is in it, without the clients' numbers. */
export function LeadPool() {
  const pool = usePool(); const uploads = useData(() => table<Upload>('lead_upload_batches', 'uploaded_at', 'id,file_name,sheet_name,imported,duplicates,invalid,uploaded_by,uploaded_at'), [], 'lead-uploads'); const [importing, setImporting] = useState(false); const p = pool.data;
  return <Page title="Lead pool" lead="Upload new leads, and see what callers turned them into." actions={<><button className="btn" onClick={addLead}><Plus size={16} />Add lead</button><button className="btn primary" onClick={() => setImporting(true)}><FileUp size={16} />Upload file</button></>}>{pool.error ? <Card><Failed error={pool.error} retry={pool.reload} /></Card> : !p ? <Card><Skeleton /></Card> : <>
    <LeadCounts label="Leads waiting in the pool" note="Upload a file to fill it" rows={p.languages} onPick={name => go('allocate/' + encodeURIComponent(name))} /><Unsorted rows={p.languages} /><ResponsePools />{p.states.some(s => s.name !== 'Not set') && <div className="wide-ranks"><Ranks title="By state" rows={p.states.slice(0, 12)} total={p.total} empty={empty} /></div>}</>}
    <h2 style={{ fontSize: 16 }}>Uploads</h2><DataTable<Upload> name="Uploads" id={u => u.id} rows={uploads.data} loading={uploads.loading} error={uploads.error} retry={uploads.reload} date={u => u.uploaded_at} empty="No uploads yet" hint="Choose Upload file to add leads from Excel or CSV." columns={[{ key: 'file_name', label: 'File', render: u => <><strong>{u.file_name}</strong><small>{u.sheet_name}</small></> }, { key: 'imported', label: 'Added', right: true }, { key: 'duplicates', label: 'Duplicates', right: true }, { key: 'invalid', label: 'Invalid', right: true }, { key: 'uploaded_by', label: 'By', hidden: true }, { key: 'uploaded_at', label: 'When', render: u => when(u.uploaded_at) }]} />
    {importing && <ImportLeads onClose={() => setImporting(false)} />}</Page>;
}
