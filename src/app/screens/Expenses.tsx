import { useState } from 'react';
import { Plus } from 'lucide-react';
import { call, count, day, go, isoDay, money, table, useData, useMe } from '../core';
import { openForm } from '../forms';
import { deleteRecord } from '../records';
import { Card, DataTable, Empty, Failed, Page, Skeleton } from '../ui';

interface Expense { id: string; spent_on: string; category: string; amount: number; paid_to: string; method: string; bill_no: string; note: string; status: 'Pending' | 'Approved' | 'Rejected'; added_by_name: string }
const CATEGORIES = ['Rent', 'Electricity and internet', 'Software and data', 'Marketing and leads', 'Office supplies', 'Travel', 'Staff welfare', 'Professional fees', 'Taxes and licences', 'Repairs', 'Other'];
const METHODS = ['Bank transfer', 'UPI', 'Card', 'Cash', 'Cheque'];
const many = (n: number) => `${count(n)} ${n === 1 ? 'expense' : 'expenses'}`;
const total = (rows: Expense[]) => rows.reduce((n, e) => n + Number(e.amount), 0);
const monthName = (m: string) => new Date(m + '-15T12:00:00Z').toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
const monthsBack = (m: string, n: number) => { const d = new Date(m + '-15T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() - n); return d.toISOString().slice(0, 7); };

const byCategory = (rows: Expense[]) => CATEGORIES.map(c => ({ id: c, name: c, value: total(rows.filter(e => e.category === c)) })).filter(c => c.value > 0).sort((a, b) => b.value - a.value);

const edit = (e?: Expense) => openForm({ title: e ? 'Correct this expense' : 'Add an expense', lead: 'It counts in the totals straight away.', submit: e ? 'Save changes' : 'Add expense', done: e ? 'Expense corrected.' : 'Expense added.', fields: [
  { name: 'c', label: 'Category', type: 'select', options: CATEGORIES, required: true, value: e?.category }, { name: 'a', label: 'Amount (\u20B9)', type: 'number', min: 0.01, step: '0.01', required: true, value: e?.amount }, { name: 'd', label: 'Paid on', type: 'date', max: isoDay(), required: true, value: e?.spent_on ?? isoDay() }, { name: 'p', label: 'Paid to', required: true, value: e?.paid_to, placeholder: 'Person or company' },
  { name: 'm', label: 'Paid by', type: 'select', options: METHODS, required: true, value: e?.method }, { name: 'b', label: 'Bill number', value: e?.bill_no, help: 'Stops the same bill being recorded twice.' }, { name: 'n', label: 'Note', type: 'textarea', value: e?.note }],
  save: v => call('save_expense', { p_id: e?.id ?? null, p_date: v.d, p_category: v.c, p_amount: Number(v.a), p_paid_to: v.p, p_method: v.m, p_bill: v.b, p_note: v.n }) });

function Ranked({ title, rows, note, onPick }: { title: string; rows: { id: string; name: string; value: number }[]; note: string; onPick?: (id: string) => void }) {
  const top = Math.max(1, ...rows.map(r => r.value));
  return <Card title={title}>{rows.some(r => r.value > 0) ? <ol className="ranked">{rows.map(r => <li key={r.id}><button disabled={!onPick} onClick={() => onPick?.(r.id)}><span>{r.name}</span><span className="meter"><i style={{ width: `${r.value / top * 100}%` }} /></span><strong className="num right">{money(r.value)}</strong></button></li>)}</ol> : <Empty title="Nothing to show yet">{note}</Empty>}</Card>;
}

/** What was spent this month, for the dashboards of Admin and Super admin. */
export function ExpenseCard() {
  const all = useData(() => table<Expense>('expenses', 'spent_on'), [], 'expenses'); const month = isoDay().slice(0, 7); const rows = all.data?.filter(e => e.status === 'Approved' && e.spent_on.startsWith(month));
  return all.error ? <Card title="Expenses this month"><Failed error={all.error} retry={all.reload} /></Card> : !rows ? <Card title="Expenses this month"><Skeleton /></Card> : <Ranked title={rows.length ? `Expenses this month: ${money(total(rows))}` : 'Expenses this month'} rows={byCategory(rows).slice(0, 6)} note="HR records what the company spends. It shows here by category." onPick={() => go('expenses')} />;
}
/** HR adds, corrects and deletes expenses. Admin and Super admin follow them. */
export function Expenses() {
  const me = useMe(); const all = useData(() => table<Expense>('expenses', 'spent_on'), [], 'expenses'); const [month, setMonth] = useState(isoDay().slice(0, 7)); const edits = me.role === 'hr';
  const every = all.data?.filter(e => e.status === 'Approved') ?? []; const rows = every.filter(e => e.spent_on.startsWith(month)); const spent = total(rows); const last = total(every.filter(e => e.spent_on.startsWith(monthsBack(month, 1)))); const today = total(every.filter(e => e.spent_on === isoDay()));
  const months = Array.from({ length: 6 }, (_, i) => monthsBack(month, i)).map(m => ({ id: m, name: monthName(m), value: total(every.filter(e => e.spent_on.startsWith(m))) })); const categories = byCategory(rows);
  return <Page title="Expenses" lead={edits ? 'Record what the company spends. Admin and Super admin see it straight away.' : 'What the company spends, recorded by HR.'} actions={<><input className="input" style={{ width: 'auto' }} type="month" aria-label="Month" max={isoDay().slice(0, 7)} value={month} onChange={e => e.target.value && setMonth(e.target.value)} />{edits && <button className="btn primary" onClick={() => edit()}><Plus size={16} />Add expense</button>}</>}>
    <DataTable<Expense> name={`Expenses ${month}`} id={e => e.id} rows={rows} loading={all.loading} error={all.error} retry={all.reload} sort="spent_on" search="Paid to, bill or category" empty={`No expenses in ${monthName(month)}`} hint={edits ? 'Choose Add expense to record the first one.' : 'Expenses appear here once HR records them.'}
      kpis={show => [{ label: 'Spent this month', value: money(spent), hint: many(rows.length), onClick: () => show({}) }, { label: 'Month before', value: money(last), hint: last && spent ? `${Math.abs(Math.round((spent - last) / last * 100))}% ${spent >= last ? 'more' : 'less'} now` : undefined, onClick: () => setMonth(monthsBack(month, 1)) }, { label: 'Spent today', value: money(today) }, { label: 'Biggest category', value: money(categories[0]?.value ?? 0), hint: categories[0]?.name ?? 'None yet', onClick: () => show(categories[0] ? { category: categories[0].id } : {}) }]}
      filters={[{ key: 'category', label: 'Category', options: CATEGORIES }]}
      columns={[{ key: 'paid_to', label: 'Paid to', render: e => <><strong>{e.paid_to}</strong>{e.note && <small>{e.note}</small>}</> }, { key: 'category', label: 'Category' }, { key: 'amount', label: 'Amount', keep: true, right: true, value: e => Number(e.amount), render: e => money(e.amount) }, { key: 'spent_on', label: 'Paid on', render: e => day(e.spent_on) }, { key: 'method', label: 'Paid by' }, { key: 'bill_no', label: 'Bill', hidden: true }, { key: 'added_by_name', label: 'Added by', hidden: edits }]}
      actions={edits ? e => <><button className="btn sm" onClick={() => edit(e)}>Edit</button><button className="btn sm danger" onClick={() => deleteRecord('Expense', e.id, `${money(e.amount)} to ${e.paid_to}`, 'It leaves every total. Admin can restore it from the Activity log.')}>Delete</button></> : undefined} />
    {!all.loading && !all.error && <div className="grid2"><Ranked title={`Where the money went in ${monthName(month)}`} rows={categories} note="Expenses appear here by category." /><Ranked title="Last six months" rows={months} note="Totals appear here for each month." onPick={setMonth} /></div>}</Page>;
}
