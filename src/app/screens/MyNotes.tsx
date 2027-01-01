import { useState, type FormEvent } from 'react';
import { Bell, Check, Loader2, Pin, Plus, StickyNote } from 'lucide-react';
import { go, table, useAction, useData, when } from '../core';
import { minutesFromNow, untilText, useNow } from '../followUps';
import { addNote, byUrgency, NOTE_COLUMNS, tickNote, writeNote, type StaffNote } from '../notes';
import { Failed, Skeleton } from '../ui';

const tomorrow = () => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(10, 0, 0, 0); return d; };
const TIMES = [{ label: 'No reminder', at: () => null }, { label: 'In 1 hour', at: () => new Date(minutesFromNow(60)) }, { label: 'In 3 hours', at: () => new Date(minutesFromNow(180)) }, { label: 'Tomorrow 10 am', at: tomorrow }];
const SHOWN = 5;

/** The notes and reminders on every dashboard. Only the writer sees them. */
export function MyNotes() {
  const notes = useData(() => table<StaffNote>('staff_notes', 'updated_at', NOTE_COLUMNS), [], 'notepad'); const { act, busy } = useAction(); const now = useNow(30000); const [text, setText] = useState(''); const [time, setTime] = useState(0);
  const open = (notes.data ?? []).filter(n => !n.done_at).sort(byUrgency); const late = open.filter(n => n.remind_at && Date.parse(n.remind_at) <= now).length;
  const add = async (e: FormEvent) => { e.preventDefault(); const words = text.trim(); if (!words) return; if (await act(() => addNote({ title: words.slice(0, 120), body: words.length > 120 ? words : '', remind_at: TIMES[time].at()?.toISOString() ?? null }), 'Note added.')) { setText(''); setTime(0); } };
  return <section className="card my-notes" aria-label="My notes and reminders"><header><i><StickyNote size={19} aria-hidden="true" /></i><div className="grow"><h2>My notes and reminders</h2><p className="muted small">{notes.data ? late ? `${late} due now` : open.length ? `${open.length} open, only you can see them` : 'Only you can see them' : 'Only you can see them'}</p></div><button className="btn sm" onClick={() => go('notepad')}>Open notepad</button></header>
    <form onSubmit={e => void add(e)}><div className="row"><input className="input grow" aria-label="New note" placeholder="Write a note or reminder" maxLength={1000} value={text} onChange={e => setText(e.target.value)} /><button className="btn primary" disabled={busy || !text.trim()}>{busy ? <Loader2 size={16} className="spin" /> : <Plus size={16} />}Add</button></div>
      <div className="chips" role="group" aria-label="Remind me">{TIMES.map((t, i) => <button type="button" key={t.label} className="chip" aria-pressed={time === i} onClick={() => setTime(i)}>{t.label}</button>)}</div></form>
    {notes.error ? <Failed error={notes.error} retry={notes.reload} /> : !notes.data ? <Skeleton lines={2} /> : open.length > 0 && <ul>{open.slice(0, SHOWN).map(n => { const due = !!n.remind_at && Date.parse(n.remind_at) <= now; return <li key={n.id} className={`is-${n.colour} ${due ? 'is-due' : ''}`}><button className="tick" aria-label={`Mark done: ${n.title || 'note'}`} title="Mark done" disabled={busy} onClick={() => void act(() => tickNote(n), 'Marked as done.')}><Check size={14} /></button>
      <button className="grow my-note" onClick={() => writeNote(n)}><strong>{n.title || n.body.slice(0, 80)}</strong>{n.title && n.body && <span>{n.body}</span>}</button>{n.remind_at ? <span className="my-note-time" title={when(n.remind_at)}><Bell size={12} aria-hidden="true" />{untilText(n.remind_at, now)}</span> : n.pinned && <Pin size={14} className="muted" aria-label="Pinned" />}</li>; })}</ul>}
    {open.length > SHOWN && <button className="btn ghost sm" onClick={() => go('notepad')}>See {open.length - SHOWN} more</button>}</section>;
}
