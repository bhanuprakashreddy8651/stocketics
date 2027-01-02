import { isoDay, count, table, useData, when } from '../core';
import { Badge, DataTable, Page } from '../ui';

interface View { id: number; employee_name: string; client_name: string; lead_id: string | null; opened_at: string; saved_at: string | null }
/** Super admin only: every client number a caller opened. */
export function NumberViews() {
  const rows = useData(() => table<View>('number_views', 'opened_at', 'id,employee_name,client_name,lead_id,opened_at,saved_at'), []); const today = (v: View) => isoDay(new Date(v.opened_at)) === isoDay();
  return <Page title="Numbers opened" lead="Each time a caller opens a client's number on the calling desk."><DataTable<View> name="Numbers opened" id={v => String(v.id)} rows={rows.data} loading={rows.loading} error={rows.error} retry={rows.reload} date={v => v.opened_at} empty="No number has been opened yet" hint="A line appears here whenever a caller opens a number."
    kpis={show => [{ label: 'Opened today', value: count(rows.data?.filter(today).length), onClick: () => show({ day: 'today' }) }, { label: 'Callers today', value: count(rows.data && new Set(rows.data.filter(today).map(v => v.employee_name)).size) }, { label: 'No result saved', value: count(rows.data?.filter(v => !v.saved_at).length), onClick: () => show({ result: 'no' }) }]}
    filters={[{ key: 'day', label: 'Day', options: [{ value: 'today', label: 'Today' }], match: today }, { key: 'result', label: 'Result', options: [{ value: 'yes', label: 'Saved' }, { value: 'no', label: 'Not saved' }], match: (v, x) => (x === 'yes') === !!v.saved_at }, { key: 'employee_name', label: 'Caller', options: [...new Set(rows.data?.map(v => v.employee_name))].sort() }]}
    columns={[{ key: 'employee_name', label: 'Caller', render: v => <strong>{v.employee_name}</strong> }, { key: 'client_name', label: 'Client' }, { key: 'lead_id', label: 'Type', value: v => v.lead_id ? 'Lead' : 'Client' }, { key: 'opened_at', label: 'Opened', render: v => when(v.opened_at) }, { key: 'saved_at', label: 'Call result', value: v => v.saved_at ? 'Saved' : 'Not saved', render: v => <Badge tone={v.saved_at ? 'ok' : 'warn'}>{v.saved_at ? 'Saved' : 'Not saved'}</Badge> }]} /></Page>;
}
