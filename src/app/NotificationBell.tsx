import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Bell, CircleCheck, X } from 'lucide-react';
import { count, go, ROLE_NAMES, type DeskCounts, type Me } from './core';
import { SCREENS, type ScreenId } from './nav';
import { keepSeen, seenWork } from './storage';
import { alsoWaiting, messagesFor, spoken, workFor, type Work } from './work';

const iconOf = (w: Work) => SCREENS[w.to.split('/')[0] as ScreenId].icon;
/** The bell, drawn like the theme switch beside it, with the count on its corner and the person's own work behind it. */
export function NotificationBell({ me, counts }: { me: Me; counts: DeskCounts | null }) {
  const [open, setOpen] = useState(false); const [, looked] = useState(0); const box = useRef<HTMLDivElement>(null); const bell = useRef<HTMLButtonElement>(null);
  const work = workFor(me.role, counts) ?? [], also = alsoWaiting(me.role, counts), messages = messagesFor(me.role, counts), all = [...work, ...also, ...messages]; const seen = seenWork(me.userId);
  const fresh = all.filter(w => w.value! > (seen[w.label] ?? 0)).map(w => w.label);
  // Seen numbers only ever follow the real ones down, so the next arrival counts as new again.
  useEffect(() => { if (counts) { const now = [...workFor(me.role, counts) ?? [], ...alsoWaiting(me.role, counts), ...messagesFor(me.role, counts)], old = seenWork(me.userId); keepSeen(me.userId, Object.fromEntries(now.filter(w => old[w.label]).map(w => [w.label, Math.min(old[w.label], w.value!)]))); } }, [counts, me.role, me.userId]);
  const latest = useRef(() => {});
  useEffect(() => { latest.current = () => { keepSeen(me.userId, Object.fromEntries(all.map(w => [w.label, w.value!]))); setOpen(false); looked(n => n + 1); }; });
  useEffect(() => {
    if (!open) return;
    const shut = () => latest.current(); const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) shut(); }; const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { shut(); bell.current?.focus(); } };
    document.addEventListener('mousedown', away); window.addEventListener('keydown', key); window.addEventListener('hashchange', shut);
    return () => { document.removeEventListener('mousedown', away); window.removeEventListener('keydown', key); window.removeEventListener('hashchange', shut); };
  }, [open]);
  const shut = () => latest.current(); const visit = (to: string) => { shut(); go(to); };
  const rows = (list: Work[], lead: boolean) => <ul>{list.map((w, i) => { const Icon = iconOf(w); return <li key={w.label}><button className={lead && !i ? 'is-first' : ''} onClick={() => visit(w.to)}><i aria-hidden="true"><Icon size={18} /></i><span><strong>{w.label}{fresh.includes(w.label) && <em>New</em>}</strong><small>{w.hint}</small></span><b className="num">{count(w.value!)}</b><ArrowRight size={16} aria-hidden="true" /></button></li>; })}</ul>;
  const n = all.length, shown = fresh.length || n; const label = counts ? `Notifications: ${spoken(me.role, work.length)}${messages.length ? ', and new messages' : ''}` : 'Notifications';
  return <div className="pop" ref={box}><button ref={bell} className={`btn icon bell ${n ? 'has-work' : ''} ${fresh.length ? 'is-new' : ''}`} aria-label={label} title={fresh.length ? `${fresh.length} new` : n ? `${n} waiting` : 'No notifications'} aria-expanded={open} onClick={() => open ? shut() : setOpen(true)}><Bell size={17} />{n > 0 && <span className="bell-count num">{shown > 9 ? '9+' : shown}</span>}</button>
    {open && <section className="pop-panel bell-panel" aria-label="Notifications"><header><div><h3>Notifications</h3><p>{ROLE_NAMES[me.role]}{counts && work.length > 0 && `, ${spoken(me.role, work.length)}`}</p></div><button className="btn ghost sm icon" aria-label="Close" onClick={shut}><X size={16} /></button></header>
      <div className="bell-list">{!counts ? <p className="muted bell-wait">Getting your work{'\u2026'}</p> : <>{work.length ? rows(work, true) : <div className="all-clear"><CircleCheck size={32} aria-hidden="true" /><strong>All caught up</strong><span>New work shows here as soon as it arrives.</span></div>}
        {also.length > 0 && <><h4>Also waiting</h4>{rows(also, false)}</>}
        {messages.length > 0 && <><h4>Messages and rules</h4>{rows(messages, false)}</>}</>}</div></section>}</div>;
}
