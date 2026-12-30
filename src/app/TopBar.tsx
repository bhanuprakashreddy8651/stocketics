import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Briefcase, Calendar as CalendarIcon, ChevronLeft, ChevronRight, Crown, FileCheck, LineChart, ShieldCheck, Target, User, UserCog, Wallet, type LucideIcon } from 'lucide-react';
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
export function MonthEnd({ sales }: { sales?: number }) {
  const now = new Date(); const days = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate(); const left = days - now.getDate(); const done = Math.round(now.getDate() / days * 100);
  return <Pop className="sprint" label={`${left} days left this month`} face={<><i />{left ? <>{left} {left === 1 ? 'DAY' : 'DAYS'} LEFT HURRY UP.</> : 'LAST DAY HURRY UP.'}<em>WELCOME TO Stocketics</em></>}><div className="pop-panel" role="dialog" aria-label="Month end" style={{ padding: 16 }}><strong>{month(now)}</strong><p className="muted small" style={{ margin: '2px 0 10px' }}>{done}% of the month is over</p><div className="meter"><i style={{ width: `${done}%` }} /></div><p style={{ marginTop: 12 }}>Verified sales so far: <strong>{money(sales)}</strong></p></div></Pop>;
}
const ROLE_LOOK: Record<string, [LucideIcon, string]> = { super_admin: [Crown, 'amber'], admin: [UserCog, 'blue'], manager: [Briefcase, 'blue'], team_lead: [Target, 'violet'], employee: [User, 'green'], finance: [Wallet, 'green'], compliance: [FileCheck, 'violet'], research: [LineChart, 'amber'], hr: [ShieldCheck, 'blue'] };
/** The signed-in person's role, with its own icon and colour. */
export function RolePill({ role }: { role: Role }) {
  const [Icon, tone] = ROLE_LOOK[role] ?? [User, 'blue'];
  return <span className={`role-pill is-${tone}`} title={`Signed in as ${ROLE_NAMES[role]}`}><Icon size={13} aria-hidden="true" /><span>{ROLE_NAMES[role]}</span></span>;
}
