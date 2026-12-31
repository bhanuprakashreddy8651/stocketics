import { Component, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Bell, LogOut, Menu, Moon, PanelLeft, Search, Sun, ChevronRight } from 'lucide-react';
import logo from '../assets/logo.jpg';
import logoDark from '../assets/logo-dark.webp';
import logoLight from '../assets/logo-light.webp';
import { call, CountsContext, go, isoDay, isOnCall, MeContext, toast, useChanged, useData, useRoute, type DeskCounts, type Me } from './core';
import { allowed, CAN_SEARCH, NAV, SCREENS, ScreenContext, type ScreenId, hidesNumbers } from './nav';
import { useSession } from './session';
import { SignIn } from './SignIn';
import { openForm } from './forms';
import { Empty, Host, Skeleton, Avatar } from './ui';
import { Calendar, MonthEnd, RolePill, RoleLine } from './TopBar';
import { setTheme, useTheme } from './theme';
import { FindScreen } from './FindScreen';
import { ClientAlerts } from './ClientAlerts';
import { FollowUpAlert, NoteReminder } from './FollowUpAlert';
import { ClientSearch } from './screens/ClientSearch';
import { alreadyWished, rememberWish } from './storage';
import { NO_WISHES, TodayContext, type TeamToday } from './thoughts';
import { newest } from './newest';
import { Optional } from './Optional';
import { VIEWS, warm } from './views';

const BirthdayWish = lazy(() => newest(() => import('./BirthdayWish')));

class ScreenGuard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <div className="card" role="alert" style={{ padding: 28, textAlign: 'center' }}><h2>This screen did not open</h2><p style={{ margin: '8px 0 16px' }}>Check your internet, then reload the page.</p><button className="btn primary" onClick={() => window.location.reload()}>Reload</button></div> : this.props.children; }
}
const narrowKey = 'crm:narrow-menu';
const remembered = () => { try { return localStorage.getItem(narrowKey) === '1'; } catch { return false; } };

/** Today's thought and birthdays. The popup opens by itself once for each sign-in, for everyone except administrators. */
function useTeamToday(me: Me) {
  const { data, reload } = useData(() => call<TeamToday>('team_today'), [isoDay(), me.userId], 'team-today'); const [closed, setClosed] = useState('');
  // A birthday saved during the day also reaches people who are already signed in.
  useEffect(() => { let last = Date.now(); const again = () => { if (!document.hidden && Date.now() - last > 60000) { last = Date.now(); reload(); } }; const t = setInterval(again, 300000); window.addEventListener('focus', again); return () => { clearInterval(t); window.removeEventListener('focus', again); }; }, [reload]);
  const born = NO_WISHES.includes(me.role) ? [] : data?.birthdays ?? []; const key = born.length ? `${data!.day}:${born.map(b => b.name).join()}` : ''; const open = !!key && closed !== key && !alreadyWished(me.userId, key);
  const close = () => { rememberWish(me.userId, key); setClosed(key); };
  return { data, born, open, close };
}
function useDeskCounts(me: Me) {
  const [counts, set] = useState<DeskCounts | null>(null); const before = useRef<Record<string, number> | null>(null); const own = useRef(0);
  const load = useCallback(() => { if (document.hidden) return; void Promise.all([call<DeskCounts>('desk_counts'), me.role === 'team_lead' ? call<{ crm_status: string }[]>('my_queue').catch(() => []) : null]).then(([totals, queue]) => {
    // A leader's totals cover the whole team, so the calling desk badge counts only the leader's own calls.
    const next = queue ? { ...totals, own_due: queue.filter(l => l.crm_status !== 'New').length } : totals;
    set(next);
    // A popup when new work arrives on one of this person's screens.
    const waiting = Object.fromEntries(allowed(me.role).filter(id => SCREENS[id].badge).map(id => [id, SCREENS[id].badge!(next)]));
    if (before.current && Date.now() - own.current > 5000) for (const id of Object.keys(waiting) as ScreenId[]) if (id !== 'calling' && !window.location.hash.startsWith(`#/${id}`) && waiting[id] > (before.current[id] ?? 0)) toast(`New in ${SCREENS[id].label}`, { action: { label: 'Open', run: () => go(id) } });
    before.current = waiting;
  }, () => {}); }, [me.role]);
  useEffect(() => { load(); const t = setInterval(load, 45000); window.addEventListener('focus', load); return () => { clearInterval(t); window.removeEventListener('focus', load); }; }, [load]);
  // Someone saving their own work does not need a popup about it.
  useChanged(useCallback(() => { own.current = Date.now(); load(); }, [load]));
  return counts;
}

/** Tells the team's leaders who is working in the CRM. Only the time of the last use is sent, never what was opened. */
function useHeartbeat() {
  useEffect(() => {
    let used = Date.now(); const touch = () => { used = Date.now(); }; const events = ['pointerdown', 'pointermove', 'keydown', 'scroll'] as const;
    const beat = () => void call('i_am_here', { p_active: Date.now() - used < 60000, p_on_call: isOnCall() }).catch(() => {});
    events.forEach(e => window.addEventListener(e, touch, { passive: true, capture: true })); beat(); const t = setInterval(beat, 60000);
    return () => { clearInterval(t); events.forEach(e => window.removeEventListener(e, touch, { capture: true })); };
  }, []);
}
export function Shell({ me, signOut }: { me: Me; signOut: () => void }) {
  useHeartbeat(); const items = allowed(me.role); const asked = useRoute()[0] as ScreenId; const id = items.includes(asked) ? asked : items[0]; const View = VIEWS[id];
  const [narrow, setNarrow] = useState(remembered); const [open, setOpen] = useState(false); const [bell, setBell] = useState(false); const [term, setTerm] = useState(''); const [query, setQuery] = useState(''); const [viewing, setViewing] = useState(''); const searchBox = useRef<HTMLInputElement>(null); const counts = useDeskCounts(me); const theme = useTheme(); const { data: today, born, open: wishing, close: wished } = useTeamToday(me); const team = useMemo(() => ({ data: today }), [today]);
  const waiting = counts ? items.filter(i => SCREENS[i].badge && SCREENS[i].badge!(counts) > 0) : [];
  useEffect(() => { window.scrollTo(0, 0); document.title = `${SCREENS[id].label} | Stocketics CRM`; }, [id]);
  // Moving to another screen closes the menu and the list of waiting work, including with the Back button.
  useEffect(() => { const moved = () => { setOpen(false); setBell(false); }; window.addEventListener('hashchange', moved); return () => window.removeEventListener('hashchange', moved); }, []);
  // The other screens are fetched while the first one is being read, so they open at once later.
  useEffect(() => { const t = setTimeout(() => void warm(me.role, true), 2500); return () => clearTimeout(t); }, [me.role]);
  const [finding, setFinding] = useState(false);
  useEffect(() => { const key = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); if (!document.querySelector('dialog[open]')) setFinding(true); } }; window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key); }, []);
  const bellBox = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!bell) return; const away = (e: MouseEvent) => { if (!bellBox.current?.contains(e.target as Node)) setBell(false); }; document.addEventListener('mousedown', away); return () => document.removeEventListener('mousedown', away); }, [bell]);
  useEffect(() => { const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); setBell(false); } }; window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key); }, []);
  const search = (e: FormEvent) => { e.preventDefault(); if (term.trim().length >= 3) { setQuery(term.trim()); setOpen(false); } else toast('Type at least 3 letters of the name, or 4 digits of the number.'); };
  return <MeContext.Provider value={me}><CountsContext.Provider value={counts}><TodayContext.Provider value={team}><div className={`shell ${narrow ? 'is-narrow' : ''} ${open ? 'is-open' : ''}`}>
    <aside className="side" id="menu"><a className="brand" href={`#/${items[0]}`}><span className="brand-mark"><img className="on-light" src={logoLight} width={520} height={334} alt="Stocketics" /><img className="on-dark" src={logoDark} width={520} height={334} alt="" /></span></a>
      {CAN_SEARCH.includes(me.role) && <form className="side-search" role="search" onSubmit={search}><Search size={15} /><button type="button" className="btn icon side-find" aria-label="Search clients" title="Search clients" onClick={() => { setNarrow(false); setTimeout(() => searchBox.current?.focus()); }}><Search size={16} /></button><input ref={searchBox} className="input" type="search" enterKeyHint="search" aria-label="Search clients" title="Search by client name, mobile number, email or invoice number" placeholder={hidesNumbers(me.role) ? 'Client name or full number' : 'Client name or number'} value={term} onChange={e => setTerm(e.target.value)} /></form>}
      <nav aria-label="Main">{NAV[me.role].map(g => <div key={g.title}><h2>{g.title}</h2>{g.items.map(i => { const { label, icon: Icon, badge } = SCREENS[i]; const n = counts && badge ? badge(counts) : 0; return <a key={i} className="nav-item" href={`#/${i}`} title={narrow ? label : undefined} aria-label={label} aria-current={i === id ? 'page' : undefined} onClick={() => setOpen(false)}><Icon size={18} /><span>{label}</span>{n > 0 && <b className="num">{n > 99 ? '99+' : n}</b>}</a>; })}</div>)}</nav>
      <div className="side-foot"><a className="who" href="#/profile" title={`${me.name}: open my profile`} aria-current={id === 'profile' ? 'page' : undefined}><Avatar name={me.name} size={42} online /><div className="grow"><strong>{me.name}</strong><RoleLine role={me.role} /></div><ChevronRight className="who-go" size={16} aria-hidden="true" /></a><button className="signout" title="Logout" onClick={() => openForm({ title: 'Logout Session', subtitle: 'Stocketics Secure CRM Logout', icon: <LogOut size={18} />, submit: 'Logout', cancel: 'Stay Logged In', danger: true,
        lead: 'Are you sure you want to log out of the CRM? Everything you have saved is kept.', fields: [], save: async () => signOut() })}><LogOut size={16} /><span>Logout</span></button></div></aside>
    <div className="scrim" onClick={() => setOpen(false)} />
    <div style={{ minWidth: 0 }}><header className="top"><button className="btn icon menu-btn" aria-label="Open menu" aria-expanded={open} aria-controls="menu" onClick={() => setOpen(true)}><Menu size={20} /></button><button className="btn icon collapse-btn" aria-label={narrow ? 'Widen menu' : 'Narrow menu'} onClick={() => { setNarrow(!narrow); try { localStorage.setItem(narrowKey, narrow ? '0' : '1'); } catch { /* storage is optional */ } }}><PanelLeft size={18} /></button>
      <div className="welcome"><span>Welcome</span><button title="Go to your dashboard" onClick={() => go(items[0])}>{me.name}</button></div><Calendar />
      <div className="top-mid"><MonthEnd sales={counts?.orders.sales_month} /></div>
      <div className="top-end"><RolePill role={me.role} /><button className="btn icon theme-btn" aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'} onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}>{theme === 'light' ? <Moon size={16} /> : <Sun size={16} />}</button>
      <div className="pop" ref={bellBox}><button className="btn icon" aria-label={`Waiting for you: ${waiting.length}`} aria-expanded={bell} onClick={() => setBell(!bell)}><Bell size={17} />{waiting.length > 0 && <span className="dot">{waiting.length}</span>}</button>
        {bell && <div className="pop-panel"><h3>Waiting for you</h3>{waiting.length ? waiting.map(i => { const { label, icon: Icon, badge } = SCREENS[i]; return <button key={i} className="line" onClick={() => { setBell(false); go(i); }}><Icon size={17} />{label}<strong style={{ marginLeft: 'auto' }} className="num">{badge!(counts!)}</strong></button>; }) : <Empty title="You are up to date" />}</div>}</div></div></header>
      <main className="main"><ScreenGuard key={id}><ScreenContext.Provider value={id}><Suspense key={id} fallback={<Skeleton lines={6} />}><View /></Suspense></ScreenContext.Provider></ScreenGuard></main></div>
  </div>{(query || viewing) && <ClientSearch key={query + viewing} query={query} start={viewing} onClose={() => { setQuery(''); setViewing(''); }} />}<ClientAlerts me={me} hold={wishing || !!query || !!viewing} onView={setViewing} />{items.includes('calling') && !!me.employeeId && <FollowUpAlert hold={wishing || !!query || !!viewing} />}<NoteReminder me={me} hold={wishing || !!query || !!viewing} />{finding && <FindScreen onClose={() => setFinding(false)} />}{wishing && <Optional><Suspense fallback={null}><BirthdayWish people={born} onClose={wished} /></Suspense></Optional>}</TodayContext.Provider></CountsContext.Provider></MeContext.Provider>;
}
/** Shown while the sign-in is checked. It always leads somewhere: after a delay it offers a way on. */
function Splash({ problem, again }: { problem?: string; again?: () => void }) {
  return <main className="splash"><img src={logo} alt="Stocketics" />{problem ? <><p role="alert">{problem}</p><div className="row" style={{ justifyContent: 'center' }}><button className="btn primary" onClick={() => window.location.reload()}>Try again</button><button className="btn" onClick={again}>Sign in again</button></div></> : <><div className="splash-bar" role="progressbar" aria-label="Opening your CRM" /><p>Opening your CRM{'\u2026'}</p></>}</main>;
}
export default function StocketicsApp() {
  const session = useSession();
  return <>{session.stuck ? <Splash problem={session.stuck} again={session.startAgain} /> : !session.ready ? <Splash /> : session.me && !session.setup ? <Shell key={session.me.userId} me={session.me} signOut={() => void session.signOut()} /> : <SignIn key={String(session.setup)} setup={session.setup} problem={session.problem} signIn={session.signIn} savePassword={session.savePassword} />}<Host /></>;
}
