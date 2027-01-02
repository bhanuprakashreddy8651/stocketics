import { useState } from 'react';
import { ListPlus, Plus } from 'lucide-react';
import { call, count, day, isoDay, table, useData } from '../core';
import { openForm } from '../forms';
import { editThought, spareThought } from '../thoughts';
import { Badge, DataTable, Page } from '../ui';
import { ThoughtList } from './ThoughtList';

interface Thought { day: string; body: string; author: string; added_by: string; written: boolean }
const AHEAD = 90;
const later = (from: string, days: number) => new Date(Date.parse(from + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10);

/** The thought staff read each day. The CRM has one ready for every day, and Admin, HR and managers can write their own instead. */
export function Thoughts() {
  const [adding, setAdding] = useState(false); const today = isoDay(); const saved = useData(() => table<Omit<Thought, 'written'>>('daily_thoughts', 'day'), [], 'thoughts');
  const written = saved.data?.map(t => ({ ...t, written: true })); const taken = new Set(written?.map(t => t.day));
  const ready = Array.from({ length: AHEAD }, (_, i) => later(today, i)).filter(d => !taken.has(d)).map(d => ({ day: d, body: spareThought(d), author: '', added_by: 'Chosen by the CRM', written: false }));
  // Today and the days ahead first, then earlier ones with the latest on top.
  const rows = written && [...[...written.filter(t => t.day >= today), ...ready].sort((a, b) => a.day.localeCompare(b.day)), ...written.filter(t => t.day < today).sort((a, b) => b.day.localeCompare(a.day))];
  const now = written?.find(t => t.day === today); const edit = (t: Thought) => editThought(t.day, t.written ? t : null);
  return <Page title="Thoughts" lead="Staff see a new thought every day. Write your own for any day, or the CRM picks one." actions={<><button className="btn" onClick={() => setAdding(true)}><ListPlus size={16} />Add many</button><button className="btn primary" onClick={() => editThought()}><Plus size={16} />Add a thought</button></>}>
    {adding && <ThoughtList taken={taken} onClose={() => setAdding(false)} />}
    <DataTable<Thought> name="Thoughts" id={t => t.day} rows={rows} loading={saved.loading} error={saved.error} retry={saved.reload} empty="No thoughts yet" filters={[{ key: 'when', label: 'When', options: ['Today', 'Coming up', 'Earlier'], match: (t, v) => (t.day === today ? 'Today' : t.day > today ? 'Coming up' : 'Earlier') === v }, { key: 'by', label: 'Written by', options: ['Your team', 'The CRM'], match: (t, v) => (t.written ? 'Your team' : 'The CRM') === v }]}
      kpis={show => [{ label: 'Today\u2019s thought', value: written ? now ? 'Your team\u2019s' : 'Ready-made' : '\u2026', hint: now ? 'Change it' : 'Write your own', onClick: () => editThought(today, now) }, { label: 'Written for coming days', value: count(written?.filter(t => t.day > today).length), onClick: () => show({ when: 'Coming up', by: 'Your team' }) }, { label: 'Earlier thoughts', value: count(written?.filter(t => t.day < today).length), onClick: () => show({ when: 'Earlier' }) }]}
      columns={[{ key: 'day', label: 'Day', render: t => <><strong>{day(t.day)}</strong> {t.day === today && <Badge tone="ok">Today</Badge>}</> }, { key: 'body', label: 'Thought' }, { key: 'author', label: 'Who said it' }, { key: 'added_by', label: 'Added by', hidden: true }]}
      actions={t => t.day >= today && <><button className="btn sm" onClick={() => edit(t)}>{t.written ? 'Edit' : 'Write your own'}</button>{t.written && <button className="btn danger sm" onClick={() => openForm({ title: 'Remove this thought', lead: `Staff see a ready-made thought on ${day(t.day)} instead: \u201C${spareThought(t.day)}\u201D`, submit: 'Remove', danger: true, done: 'Thought removed.', fields: [], save: () => call('remove_thought', { p_day: t.day }) })}>Remove</button>}</>} /></Page>;
}
