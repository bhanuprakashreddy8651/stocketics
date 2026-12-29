import { useEffect, useRef } from 'react';
import { Eye, X } from 'lucide-react';
import { go, ROLE_NAMES, useRoute, type Role } from './core';
import { NAV, type ScreenId } from './nav';

/* Lets a super admin look at every role's dashboard and walk the client journey.
   It changes only which screens are shown: the login, its permissions and the data stay the same. */
const ROLES: Role[] = ['super_admin', 'admin', 'manager', 'team_lead', 'employee', 'finance', 'compliance', 'research', 'hr'];
const STEPS: { label: string; role: Role; screen: ScreenId }[] = [
  { label: 'Allocate leads', role: 'manager', screen: 'allocate' }, { label: 'Call leads', role: 'employee', screen: 'calling' }, { label: 'Create order', role: 'employee', screen: 'my-leads' },
  { label: 'Payment and documents', role: 'employee', screen: 'my-clients' }, { label: 'Verify payment', role: 'finance', screen: 'payments' }, { label: 'KYC and consent', role: 'compliance', screen: 'kyc' },
  { label: 'Invoice and activate', role: 'admin', screen: 'onboarding' }, { label: 'Subscribers', role: 'admin', screen: 'subscribers' }, { label: 'Research call', role: 'research', screen: 'research' },
  { label: 'Ask for leave', role: 'employee', screen: 'my-leave' }, { label: 'Decide leave', role: 'hr', screen: 'leave' },
];
export interface Demo { role: Role; open: boolean; setOpen: (open: boolean) => void; show: (role: Role) => void }

export function DemoBar({ demo }: { demo: Demo }) {
  const route = useRoute()[0]; const screen = route || NAV[demo.role][0].items[0];
  const visit = (role: Role, to: ScreenId) => { demo.show(role); go(to); };
  // Keep the chosen buttons in view when the rows scroll sideways.
  const box = useRef<HTMLElement>(null);
  useEffect(() => { box.current?.querySelectorAll<HTMLElement>("[aria-pressed=true]").forEach(b => { const row = b.closest<HTMLElement>(".demo-scroll")!; row.scrollLeft = b.offsetLeft - row.offsetLeft - 40; }); }, [demo.role, demo.open, screen]);
  if (!demo.open) return <div className="demo"><button className="btn sm demo-open" onClick={() => demo.setOpen(true)}><Eye size={15} />Demo</button><span className="muted small">See every role’s dashboard and each step of the workflow</span></div>;
  return <section ref={box} className="demo is-open" aria-label="Demo">
    <div className="demo-row"><strong>Dashboard</strong><div className="demo-scroll">{ROLES.map(r => <button key={r} className="chip" aria-pressed={r === demo.role} onClick={() => visit(r, NAV[r][0].items[0])}>{ROLE_NAMES[r]}</button>)}</div>
      <button className="btn sm" onClick={() => { visit('super_admin', NAV.super_admin[0].items[0]); demo.setOpen(false); }}><X size={14} />Close demo</button></div>
    <div className="demo-row"><strong>Workflow</strong><ol className="demo-scroll">{STEPS.map((s, i) => <li key={s.label}><button className="chip" title={ROLE_NAMES[s.role]} aria-pressed={s.role === demo.role && s.screen === screen} onClick={() => visit(s.role, s.screen)}><b className="num">{i + 1}</b>{s.label}</button></li>)}</ol></div>
    <p className="muted small">You are still signed in as yourself, and anything you save is saved for real. Steps 2, 3, 4 and 10 belong to the caller, so sign in as an employee to save those.</p>
  </section>;
}
