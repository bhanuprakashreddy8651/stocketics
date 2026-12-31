import { check, db } from './core';
import { openForm } from './forms';
import { localTime } from './followUps';

export interface StaffNote { id: string; title: string; body: string; colour: string; pinned: boolean; remind_at: string | null; done_at: string | null; updated_at: string }
export const NOTE_COLUMNS = 'id,title,body,colour,pinned,remind_at,done_at,updated_at';
const COLOURS = [{ value: 'yellow', label: 'Yellow' }, { value: 'blue', label: 'Blue' }, { value: 'green', label: 'Green' }, { value: 'pink', label: 'Pink' }, { value: 'grey', label: 'Grey' }];
export const addNote = async (row: Partial<StaffNote>) => { const { error } = await db().from('staff_notes').insert(row); check(error); };
export const changeNote = async (id: string, v: Partial<StaffNote>) => { const { error } = await db().from('staff_notes').update({ ...v, updated_at: new Date().toISOString() }).eq('id', id); check(error); };
export const tickNote = (n: StaffNote) => changeNote(n.id, { done_at: n.done_at ? null : new Date().toISOString() });
export const deleteNote = (n: StaffNote) => openForm({ title: 'Delete this note?', submit: 'Delete', danger: true, done: 'Note deleted.', fields: [], save: async () => { const { error } = await db().from('staff_notes').delete().eq('id', n.id); check(error); } });
export const writeNote = (n?: StaffNote) => openForm({ title: n ? 'Edit note' : 'New note', submit: 'Save note', done: 'Note saved.', fields: [{ name: 'title', label: 'Title', value: n?.title, wide: true }, { name: 'body', label: 'Note', type: 'textarea', value: n?.body }, { name: 'colour', label: 'Colour', type: 'select', options: COLOURS, required: true, value: n?.colour ?? 'yellow' }, { name: 'at', label: 'Remind me', type: 'datetime-local', value: n?.remind_at ? localTime(new Date(n.remind_at)) : '', help: 'Optional. A popup opens at this time.' }],
  save: async v => { const row = { title: v.title.trim().slice(0, 120), body: v.body.trim(), colour: v.colour, remind_at: v.at ? new Date(v.at).toISOString() : null }; if (!row.title && !row.body) throw new Error('Write a title or a note.'); if (row.body.length > 5000) throw new Error('A note can be up to 5,000 characters.'); return n ? changeNote(n.id, row) : addNote(row); } });
/** Reminders first, the earliest on top, then pinned notes, then the newest. */
export const byUrgency = (a: StaffNote, b: StaffNote) => (a.remind_at ? Date.parse(a.remind_at) : Infinity) - (b.remind_at ? Date.parse(b.remind_at) : Infinity) || Number(b.pinned) - Number(a.pinned) || Date.parse(b.updated_at) - Date.parse(a.updated_at);
