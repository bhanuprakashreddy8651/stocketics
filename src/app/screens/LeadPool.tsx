import { useState } from 'react';
import { FileUp, Plus } from 'lucide-react';
import { count, go, table, useData, when } from '../core';
import { Ranks } from '../Ranks';
import { Card, DataTable, Failed, Kpis, Page, Skeleton } from '../ui';
import { ImportLeads } from './Import';
import { addLead } from './leadData';
import { usePool } from './pool';

interface Upload { id: string; file_name: string; sheet_name: string; imported: number; duplicates: number; invalid: number; uploaded_by: string | null; uploaded_at: string }
const empty = { title: 'The pool is empty', note: 'Upload a file to fill it.' };
/** The pool in short, for the dashboards of the roles that fill it. */
export function PoolCard() {
  const pool = usePool(); const title = 'Leads waiting in the pool';
  return pool.error ? <Card title={title}><Failed error={pool.error} retry={pool.reload} /></Card> : !pool.data ? <Card title={title}><Skeleton /></Card> : <Ranks title={title} rows={pool.data.languages.slice(0, 6)} total={pool.data.total} empty={empty} onPick={() => go('pool')} actions={<button className="btn sm" onClick={() => go('pool')}>Open Lead pool</button>} />;
}

/** For HR and the manager: fill the pool and see what is in it, without the clients' numbers. */
export function LeadPool() {
  const pool = usePool(); const uploads = useData(() => table<Upload>('lead_upload_batches', 'uploaded_at', 'id,file_name,sheet_name,imported,duplicates,invalid,uploaded_by,uploaded_at'), [], 'lead-uploads'); const [importing, setImporting] = useState(false); const p = pool.data;
  return <Page title="Lead pool" lead="Upload leads and see how many are waiting in each language." actions={<><button className="btn" onClick={addLead}><Plus size={16} />Add lead</button><button className="btn primary" onClick={() => setImporting(true)}><FileUp size={16} />Upload file</button></>}>{pool.error ? <Card><Failed error={pool.error} retry={pool.reload} /></Card> : !p ? <Card><Skeleton /></Card> : <>
    <Kpis items={[{ label: 'Waiting in the pool', value: count(p.total) }, ...p.languages.slice(0, 7).map(l => ({ label: l.name === 'Not set' ? 'No language' : l.name, value: count(l.n) }))]} /><div className="grid2"><Ranks title="By language" rows={p.languages} total={p.total} empty={empty} /><Ranks title="By state" rows={p.states.slice(0, 12)} total={p.total} empty={empty} /></div></>}
    <h2 style={{ fontSize: 16 }}>Uploads</h2><DataTable<Upload> name="Uploads" id={u => u.id} rows={uploads.data} loading={uploads.loading} error={uploads.error} retry={uploads.reload} date={u => u.uploaded_at} empty="No uploads yet" hint="Choose Upload file to add leads from Excel or CSV." columns={[{ key: 'file_name', label: 'File', render: u => <><strong>{u.file_name}</strong><small>{u.sheet_name}</small></> }, { key: 'imported', label: 'Added', right: true }, { key: 'duplicates', label: 'Duplicates', right: true }, { key: 'invalid', label: 'Invalid', right: true }, { key: 'uploaded_by', label: 'By' }, { key: 'uploaded_at', label: 'When', render: u => when(u.uploaded_at) }]} />
    {importing && <ImportLeads onClose={() => setImporting(false)} />}</Page>;
}
