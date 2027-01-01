import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { AlarmClock, ChevronLeft, ChevronRight, Clock, Phone, StickyNote, X } from 'lucide-react';
import { call, check, db, go, isOnCall, openLead, refresh, toast, useAction, when, type Me } from './core';
import { chime } from './chime';
import { minutesFromNow, untilText, useFollowUps, useNow, useWaiting, type FollowUp } from './followUps';
import { Avatar, Dialog } from './ui';

const later = (minutes: number) => new Date(minutesFromNow(minutes)).toISOString();
/** The same layout as the logout popup. */
const Popup = ({ icon, title, text, onClose, children }: { icon: ReactNode; title: string; text: string; onClose: () => void; children: ReactNode }) => <Dialog kind="confirm" firm title={title} onClose={onClose}>
  <div className="confirm-head"><div className="confirm-icon">{icon}</div><div className="grow"><h2>{title}</h2><p>{text}</p></div><button type="button" className="btn sm" aria-label="Close" onClick={onClose}><X size={15} /></button></div><div className="confirm-body">{children}</div></Dialog>;

/** Opens at the minute a client asked to be called back, on whatever screen the caller is. Closing it only puts it off for five minutes. */
export function FollowUpAlert({ hold }: { hold: boolean }) {
  const { data, reload } = useFollowUps(); const now = useNow(); const { act, busy } = useAction(); const [quiet, setQuiet] = useState<Record<string, number>>({}); const [at, setAt] = useState(0);
  useEffect(() => { const t = setInterval(reload, 60000); return () => clearInterval(t); }, [reload]);
  const key = (f: FollowUp) => f.id + f.due_at; const due = (data ?? []).filter(f => Date.parse(f.due_at) <= now && (quiet[key(f)] ?? 0) <= now); const waiting = due.length > 0 && !hold && !isOnCall();
  const open = useWaiting(waiting, () => { setAt(0); chime(); });
  const f = due[Math.min(at, due.length - 1)]; if (!open || !f) return null;
  const hush = (list: FollowUp[], minutes: number) => { const until = minutesFromNow(minutes); setQuiet(q => ({ ...q, ...Object.fromEntries(list.map(x => [key(x), until])) })); setAt(0); };
  const move = (to: string, text: string) => void act(() => call('move_follow_up', { p_lead: f.id, p_at: to }), text).then(ok => { if (ok) { setAt(0); reload(); } });
  return <Popup icon={<AlarmClock size={18} />} title="Time to call back" text={due.length > 1 ? `${due.length} clients are waiting for your call` : 'Your client asked for a call now'} onClose={() => hush(due, 5)}>
    {due.length > 1 && <div className="spotted-pager"><span className="grow">{Math.min(at, due.length - 1) + 1} of {due.length}</span><button aria-label="Previous" disabled={at === 0} onClick={() => setAt(at - 1)}><ChevronLeft size={16} /></button><button aria-label="Next" disabled={at >= due.length - 1} onClick={() => setAt(at + 1)}><ChevronRight size={16} /></button></div>}
    <div className="call-back"><Avatar name={f.name} size={46} /><div><strong>{f.name}</strong><span className="num">{f.phone}</span><small>Promised for {when(f.due_at)}{now - Date.parse(f.due_at) >= 60000 && `, ${untilText(f.due_at, now)}`}</small></div></div>{f.note && <p className="muted">{f.note.slice(0, 200)}</p>}
    <div className="confirm-foot is-call"><button className="btn sm" disabled={busy} onClick={() => move(later(10), 'You will be reminded in 10 minutes.')}><Clock size={14} />In 10 minutes</button><button className="btn sm primary" autoFocus onClick={() => { hush([f], 15); openLead(f.id); }}><Phone size={14} />Call now</button></div></Popup>;
}

interface Due { id: string; title: string; body: string; remind_at: string }
/** Reminders set in the notepad. */
export function NoteReminder({ me, hold }: { me: Me; hold: boolean }) {
  const [notes, setNotes] = useState<Due[]>([]);
  const load = useCallback(() => { void db().from('staff_notes').select('id,title,body,remind_at').is('done_at', null).lte('remind_at', new Date().toISOString()).order('remind_at').limit(20).then(({ data }) => { if (data) setNotes(data as Due[]); }); }, []);
  useEffect(() => { load(); const t = setInterval(load, 30000); return () => clearInterval(t); }, [load, me.userId]);
  const n = notes[0]; const open = useWaiting(!!n && !hold, chime); if (!n || !open) return null;
  const set = (v: { remind_at?: string | null; done_at?: string }) => { setNotes(notes.slice(1)); void db().from('staff_notes').update(v).eq('id', n.id).then(({ error }) => { try { check(error); refresh(); } catch (e) { toast((e as Error).message, { bad: true }); } }); };
  return <Popup icon={<StickyNote size={18} />} title="Reminder" text="From your notepad" onClose={() => set({ remind_at: later(10) })}><div className="call-back"><div><strong>{n.title || 'Note'}</strong><small>{when(n.remind_at)}</small></div></div>{n.body && <p className="pre">{n.body.slice(0, 300)}</p>}
    <div className="confirm-foot is-call"><button className="btn sm" onClick={() => set({ remind_at: later(10) })}><Clock size={15} />In 10 minutes</button><button className="btn sm" onClick={() => { set({ remind_at: null }); go('notepad'); }}>Open notepad</button><button className="btn sm primary" autoFocus onClick={() => set({ done_at: new Date().toISOString() })}>Done</button></div></Popup>;
}
