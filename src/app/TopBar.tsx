import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Briefcase, Calendar as CalendarIcon, ChevronLeft, ChevronRight, Crown, Flame, LineChart, ShieldCheck, Target, User, UserCog, Wallet, type LucideIcon } from 'lucide-react';
import { money, ROLE_NAMES, type Role } from './core';

/** A button with a panel under it. Closes on Escape or a click elsewhere. */
function Pop({ className, label, face, children }: { className: string; label: string; face: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false); const box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!open) return; const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); }; const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); }; document.addEventListener('mousedown', away); document.addEventListener('keydown', key); return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', key); }; }, [open]);
  return <div className="pop" ref={box}><button className={className} aria-label={label} aria-expanded={open} onClick={() => setOpen(!open)}>{face}</button>{open && children}</div>;
}
const month = (d: Date) => d.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
export function Calendar() {
  const now = new Date(); const [at, setAt] = useState(() => new Date(now.getFullYear(), now.getMonth(), 1)); const move = (n: number) => setAt(new Date(at.getFullYear(), at.getMonth() + n, 1));
  const lead = (at.getDay() + 6) % 7; const days = new Date(at.getFullYear(), at.getMonth() + 1, 0).getDate(); const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return <Pop className="date-badge" label="Calendar" face={<>{now.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).replace(/ /g, '-')} , {now.toLocaleDateString('en-GB', { weekday: 'short' })}<CalendarIcon size={13} /></>}><div className="pop-panel left" role="dialog" aria-label="Calendar">
    <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}><button className="btn ghost sm" aria-label="Previous month" onClick={() => move(-1)}><ChevronLeft size={16} /></button><strong>{month(at)}</strong><button className="btn ghost sm" aria-label="Next month" onClick={() => move(1)}><ChevronRight size={16} /></button></div>
    <div className="cal">{['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map(d => <span key={d}>{d}</span>)}{Array.from({ length: lead }, (_, i) => <i key={`e${i}`} />)}{Array.from({ length: days }, (_, i) => { const t = new Date(at.getFullYear(), at.getMonth(), i + 1).getTime(); return <i key={i} className={t === today ? 'today' : t < today ? 'past' : ''} aria-current={t === today ? 'date' : undefined}>{i + 1}</i>; })}</div></div></Pop>;
}
/** Counts down to the end of the month. It only runs while the panel is open. */
function Countdown() {
  const [now, setNow] = useState(() => new Date()); useEffect(() => { const t = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(t); }, []);
  const s = Math.max(0, Math.floor((new Date(now.getFullYear(), now.getMonth() + 1, 1).getTime() - now.getTime()) / 1000));
  return <div className="countdown" role="timer" aria-label="Time left this month">{([[Math.floor(s / 86400), 'Days'], [Math.floor(s / 3600) % 24, 'Hours'], [Math.floor(s / 60) % 60, 'Mins'], [s % 60, 'Secs']] as const).map(([n, unit], i) => <span key={unit}><b className="num">{i ? String(n).padStart(2, '0') : n}</b>{unit}</span>)}</div>;
}
export function MonthEnd({ sales }: { sales?: number }) {
  const now = new Date(); const days = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate(); const left = days - now.getDate(); const done = Math.round(now.getDate() / days * 100); const text = `${left} ${left === 1 ? 'DAY' : 'DAYS'} LEFT`;
  return <Pop className="sprint" label={`${text} this month. Open the countdown`} face={<><i /><b>{text} HURRY UP.</b><em>WELCOME TO Stocketics</em></>}><div className="pop-panel sprint-panel" role="dialog" aria-label="Month end">
    <header><i aria-hidden="true"><Flame size={18} /></i><div><strong>{now.toLocaleDateString('en-IN', { month: 'long' })} Month-End Sprint</strong><small>Stocketics, {left} {left === 1 ? 'day' : 'days'} left to closing</small></div></header><Countdown />
    <p className="sprint-line"><span>Verified sales this month</span><strong className="num">{money(sales)}</strong></p><div className="meter"><i style={{ width: `${done}%` }} /></div><p className="sprint-line small"><span>{done}% of the month is over</span><b>{left} {left === 1 ? 'day' : 'days'} remaining</b></p></div></Pop>;
}
const ROLE_LOOK: Record<string, [LucideIcon, string]> = { super_admin: [Crown, 'amber'], admin: [UserCog, 'blue'], manager: [Briefcase, 'blue'], senior_team_lead: [Target, 'blue'], team_lead: [Target, 'violet'], employee: [User, 'green'], finance: [Wallet, 'green'], research: [LineChart, 'amber'], hr: [ShieldCheck, 'blue'] };
/** The role as a small line under a name. */
export function RoleLine({ role }: { role: Role }) {
  const [Icon, tone] = ROLE_LOOK[role] ?? [User, 'blue'];
  return <span className={`role-line is-${tone}`}><Icon size={12} aria-hidden="true" />{ROLE_NAMES[role]}</span>;
}
/** The signed-in person's role, with its own icon and colour. */
export function RolePill({ role }: { role: Role }) {
  const [Icon, tone] = ROLE_LOOK[role] ?? [User, 'blue'];
  return <span className={`role-pill is-${tone}`} title={`Signed in as ${ROLE_NAMES[role]}`}><Icon size={13} aria-hidden="true" /><span>{ROLE_NAMES[role]}</span></span>;
}
