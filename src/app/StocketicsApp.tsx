import { Component, lazy, Suspense, useCallback, useEffect, useRef, useState, type ComponentType, type FormEvent, type LazyExoticComponent, type ReactNode } from 'react';
import { Bell, Home, Loader2, LogOut, Menu, Moon, PanelLeft, Search, Sun } from 'lucide-react';
import logo from '../assets/logo.jpg';
import { call, CountsContext, go, initials, MeContext, ROLE_NAMES, toast, useChanged, useRoute, type DeskCounts, type Me } from './core';
import { allowed, CAN_SEARCH, NAV, SCREENS, type ScreenId } from './nav';
import { useSession } from './session';
import { SignIn } from './SignIn';
import { Empty, Host, openForm, Skeleton } from './ui';
import { Calendar, MonthEnd } from './TopBar';
import { setTheme, useTheme } from './theme';
import { ClientSearch } from './screens/ClientSearch';

type Screen = LazyExoticComponent<ComponentType>;
// After a new version is published, an open tab can ask for a screen file that no longer exists. Reload once to get the new version.
const RELOADED = 'crm:reloaded-at';
async function newest<M>(load: () => Promise<M>): Promise<M> {
  try { return await load(); } catch (reason) {
    await new Promise(r => setTimeout(r, 1500));
    let last = Date.now(); try { last = Number(sessionStorage.getItem(RELOADED)) || 0; } catch { /* without storage a reload could repeat forever */ }
    if (Date.now() - last < 30000) throw reason;
    sessionStorage.setItem(RELOADED, String(Date.now())); window.location.reload(); return new Promise<M>(() => {});
  }
}
const from = <M,>(load: () => Promise<M>, name: keyof M): Screen => lazy(async () => ({ default: (await newest(load))[name] as ComponentType }));
class ScreenGuard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <div className="card" role="alert" style={{ padding: 28, textAlign: 'center' }}><h2>This screen did not open</h2><p style={{ margin: '8px 0 16px' }}>Check your internet, then reload the page.</p><button className="btn primary" onClick={() => window.location.reload()}>Reload</button></div> : this.props.children; }
}
const boards = () => import('./screens/Boards'), leads = () => import('./screens/Leads'), orders = () => import('./screens/Orders'), research = () => import('./screens/Research'), quality = () => import('./screens/Quality'), hr = () => import('./screens/Hr'), setup = () => import('./screens/Setup');
const VIEWS: Record<ScreenId, Screen> = {
  overview: from(boards, 'Overview'), performance: from(boards, 'Performance'), floor: from(boards, 'FloorBoard'), team: from(boards, 'TeamBoard'), activity: from(setup, 'ActivityLog'), people: from(setup, 'People'), settings: from(setup, 'Settings'),
  leads: from(leads, 'Leads'), 'my-leads': from(leads, 'MyLeads'), calling: from(() => import('./screens/Calling'), 'CallingDesk'), allocate: from(() => import('./screens/Allocate'), 'Allocate'),
  onboarding: from(orders, 'OnboardingDesk'), subscribers: from(orders, 'Subscribers'), invoices: from(orders, 'Invoices'), clients: from(orders, 'Clients'), 'my-clients': from(orders, 'MyClients'), payments: from(orders, 'Payments'), kyc: from(orders, 'Kyc'),
  research: from(research, 'ResearchCalls'), 'research-performance': from(research, 'ResearchPerformance'), notes: from(research, 'MarketNotes'), complaints: from(quality, 'Complaints'),
  employees: from(hr, 'Employees'), attendance: from(hr, 'Attendance'), leave: from(hr, 'LeaveRequests'), 'my-leave': from(hr, 'MyLeave'), payroll: from(hr, 'Payroll'), exits: from(hr, 'Exits'),
};
const narrowKey = 'crm:narrow-menu';
const remembered = () => { try { return localStorage.getItem(narrowKey) === '1'; } catch { return false; } };

function useDeskCounts(me: Me) {
  const [counts, set] = useState<DeskCounts | null>(null); const before = useRef<Record<string, number> | null>(null); const own = useRef(0);
  const load = useCallback(() => { if (document.hidden) return; void call<DeskCounts>('desk_counts').then(next => {
    set(next);
    // A popup when new work arrives on one of this person's screens.
    const waiting = Object.fromEntries(allowed(me.role).filter(id => SCREENS[id].badge).map(id => [id, SCREENS[id].badge!(next)]));
    if (before.current && Date.now() - own.current > 5000) for (const id of Object.keys(waiting) as ScreenId[]) if (id !== 'calling' && waiting[id] > (before.current[id] ?? 0)) toast(`New in ${SCREENS[id].label}`, { action: { label: 'Open', run: () => go(id) } });
    before.current = waiting;
  }, () => {}); }, [me.role]);
  useEffect(() => { load(); const t = setInterval(load, 45000); window.addEventListener('focus', load); return () => { clearInterval(t); window.removeEventListener('focus', load); }; }, [load]);
  // Someone saving their own work does not need a popup about it.
  useChanged(useCallback(() => { own.current = Date.now(); load(); }, [load]));
  return counts;
}

export function Shell({ me, signOut }: { me: Me; signOut: () => void }) {
  const items = allowed(me.role); const asked = useRoute()[0] as ScreenId; const id = items.includes(asked) ? asked : items[0]; const View = VIEWS[id];
  const [narrow, setNarrow] = useState(remembered); const [open, setOpen] = useState(false); const [bell, setBell] = useState(false); const [term, setTerm] = useState(''); const [query, setQuery] = useState(''); const counts = useDeskCounts(me); const theme = useTheme();
  const group = NAV[me.role].find(g => g.items.includes(id))!; const waiting = counts ? items.filter(i => SCREENS[i].badge && SCREENS[i].badge!(counts) > 0) : [];
  useEffect(() => { setOpen(false); setBell(false); window.scrollTo(0, 0); document.title = `${SCREENS[id].label} | Stocketics CRM`; }, [id]);
  useEffect(() => { const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); setBell(false); } }; window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key); }, []);
  const search = (e: FormEvent) => { e.preventDefault(); if (term.trim().length >= 3) setQuery(term.trim()); else toast('Type at least 3 letters or digits.'); };
  return <MeContext.Provider value={me}><CountsContext.Provider value={counts}><div className={`shell ${narrow ? 'is-narrow' : ''} ${open ? 'is-open' : ''}`}>
    <aside className="side" id="menu"><a className="brand" href={`#/${items[0]}`}><img src={logo} alt="Stocketics" /></a>
      {CAN_SEARCH.includes(me.role) && <form className="side-search" role="search" onSubmit={search}><Search size={15} /><input className="input" type="search" aria-label="Find a client" placeholder="Search phone or client" value={term} onChange={e => setTerm(e.target.value)} /></form>}
      <nav aria-label="Main">{NAV[me.role].map(g => <div key={g.title}><h2>{g.title}</h2>{g.items.map(i => { const { label, icon: Icon, badge } = SCREENS[i]; const n = counts && badge ? badge(counts) : 0; return <a key={i} className="nav-item" href={`#/${i}`} title={narrow ? label : undefined} aria-label={label} aria-current={i === id ? 'page' : undefined} onClick={() => setOpen(false)}><Icon size={18} /><span>{label}</span>{n > 0 && <b className="num">{n > 99 ? '99+' : n}</b>}</a>; })}</div>)}</nav>
      <div className="side-foot"><div className="who" title={me.name}><div className="avatar online">{initials(me.name)}</div><div className="grow"><strong>{me.name}</strong>{me.name !== ROLE_NAMES[me.role] && <span>{ROLE_NAMES[me.role]}</span>}</div></div><button className="signout" title="Logout" onClick={() => openForm({ title: 'Logout Session', subtitle: 'Stocketics Secure CRM Logout', icon: <LogOut size={18} />, submit: 'Logout', cancel: 'Stay Logged In', danger: true,
        lead: 'Are you sure you want to log out of the CRM? Everything you have saved is kept.', fields: [], save: async () => signOut() })}><LogOut size={16} /><span>Logout</span></button></div></aside>
    <div className="scrim" onClick={() => setOpen(false)} />
    <div style={{ minWidth: 0 }}><header className="top"><button className="btn icon menu-btn" aria-label="Open menu" aria-expanded={open} aria-controls="menu" onClick={() => setOpen(true)}><Menu size={20} /></button><button className="btn icon collapse-btn" aria-label={narrow ? 'Widen menu' : 'Narrow menu'} onClick={() => { setNarrow(!narrow); try { localStorage.setItem(narrowKey, narrow ? '0' : '1'); } catch { /* storage is optional */ } }}><PanelLeft size={18} /></button>
      <div className="welcome"><span>WELCOME</span><button title="Go to your first screen" onClick={() => go(items[0])}>{me.name}</button></div><Calendar />
      <div className="top-end"><MonthEnd sales={counts?.orders.sales_month} /><button className="btn icon" aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'} onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}>{theme === 'light' ? <Moon size={16} /> : <Sun size={16} />}</button>
      <div className="pop"><button className="btn icon" aria-label={`Waiting for you: ${waiting.length}`} aria-expanded={bell} onClick={() => setBell(!bell)}><Bell size={17} />{waiting.length > 0 && <span className="dot">{waiting.length}</span>}</button>
        {bell && <div className="pop-panel"><h3>Waiting for you</h3>{waiting.length ? waiting.map(i => { const { label, icon: Icon, badge } = SCREENS[i]; return <button key={i} className="line" onClick={() => { setBell(false); go(i); }}><Icon size={17} />{label}<strong style={{ marginLeft: 'auto' }} className="num">{badge!(counts!)}</strong></button>; }) : <Empty title="You are up to date" />}</div>}</div></div></header>
      <main className="main"><nav className="crumbs" aria-label="You are here"><a href={`#/${items[0]}`}><Home size={16} /><span>/ Home</span></a><span>/ {group.title}</span><span>/ {SCREENS[id].label}</span></nav><ScreenGuard key={id}><Suspense key={id} fallback={<Skeleton lines={6} />}><View /></Suspense></ScreenGuard></main></div>
  </div>{query && <ClientSearch query={query} onClose={() => setQuery('')} />}</CountsContext.Provider></MeContext.Provider>;
}
export default function StocketicsApp() {
  const session = useSession();
  return <>{!session.ready ? <div className="center"><Loader2 className="spin" aria-label="Loading" /></div> : session.me && !session.setup ? <Shell key={session.me.userId} me={session.me} signOut={() => void session.signOut()} /> : <SignIn key={String(session.setup)} setup={session.setup} problem={session.problem} signIn={session.signIn} savePassword={session.savePassword} />}<Host /></>;
}
