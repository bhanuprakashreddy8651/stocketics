import { useState } from 'react';
import { Bell, Check, Pencil, Pin, PinOff, Plus, Search, Trash2, Undo2 } from 'lucide-react';
import { table, useAction, useData, when } from '../core';
import { byUrgency, changeNote, deleteNote, NOTE_COLUMNS, tickNote, writeNote, type StaffNote } from '../notes';
import { Badge, Card, Empty, Failed, Page, Skeleton, Tabs } from '../ui';

type Tab = 'open' | 'remind' | 'done';
const HAS: Record<Tab, (n: StaffNote) => boolean> = { open: n => !n.done_at, remind: n => !n.done_at && !!n.remind_at, done: n => !!n.done_at };
export function Notepad() {
  const notes = useData(() => table<StaffNote>('staff_notes', 'updated_at', NOTE_COLUMNS), [], 'notepad'); const [text, setText] = useState(''); const [tab, setTab] = useState<Tab>('open'); const { act, busy } = useAction();
  const find = text.trim().toLowerCase(); const shown = (notes.data ?? []).filter(n => HAS[tab](n) && `${n.title} ${n.body}`.toLowerCase().includes(find)).sort(tab === 'remind' ? byUrgency : (a, b) => Number(b.pinned) - Number(a.pinned)); const has = (t: Tab) => notes.data?.filter(HAS[t]).length;
  return <Page title="Notepad" lead="Your private notes and reminders. They also show on your dashboard." actions={<button className="btn primary" onClick={() => writeNote()}><Plus size={16} />New note</button>}>
    <Tabs<Tab> value={tab} onChange={setTab} items={[{ id: 'open', label: 'Open', count: has('open') }, { id: 'remind', label: 'Reminders', count: has('remind') }, { id: 'done', label: 'Done', count: has('done') }]} />
    {!!notes.data?.length && <label className="find"><Search size={16} /><span className="sr">Search notes</span><input className="input" type="search" placeholder="Search your notes" value={text} onChange={e => setText(e.target.value)} /></label>}
    {notes.error ? <Card><Failed error={notes.error} retry={notes.reload} /></Card> : !notes.data ? <Card><Skeleton /></Card> : !shown.length ? <Card><Empty title={find ? 'No note matches' : tab === 'done' ? 'Nothing marked done' : tab === 'remind' ? 'No reminders set' : 'No notes yet'}>{find ? 'Try another word.' : tab === 'done' ? 'Tick a note when it is finished.' : 'Keep reminders, client points or your plan for the day here.'}</Empty></Card>
      : <div className="notes">{shown.map(n => <article key={n.id} className={`sticky is-${n.colour}`}><header><h2 className="grow">{n.title || 'Note'}</h2>{!n.done_at && <button className="btn ghost icon sm" aria-label={n.pinned ? 'Unpin' : 'Pin to the top'} title={n.pinned ? 'Unpin' : 'Pin to the top'} disabled={busy} onClick={() => void act(() => changeNote(n.id, { pinned: !n.pinned }))}>{n.pinned ? <PinOff size={15} /> : <Pin size={15} />}</button>}</header><p className="pre">{n.body}</p>
        <footer><small className="grow">{when(n.done_at ?? n.updated_at)}</small>{n.remind_at && !n.done_at && <Badge tone="info"><Bell size={11} aria-hidden="true" /> {when(n.remind_at)}</Badge>}<button className="btn ghost icon sm" aria-label={n.done_at ? 'Open again' : 'Mark done'} title={n.done_at ? 'Open again' : 'Mark done'} disabled={busy} onClick={() => void act(() => tickNote(n))}>{n.done_at ? <Undo2 size={14} /> : <Check size={15} />}</button><button className="btn ghost icon sm" aria-label="Edit note" onClick={() => writeNote(n)}><Pencil size={14} /></button><button className="btn ghost icon sm" aria-label="Delete note" onClick={() => deleteNote(n)}><Trash2 size={14} /></button></footer></article>)}</div>}</Page>;
}
