import { useEffect, useState, type FormEvent } from 'react';
import { AlertCircle, Briefcase, CheckCircle2, Crown, Eye, EyeOff, Headset, IndianRupee, KeyRound, Lightbulb, Loader2, Target, UserCog, Users, UsersRound, type LucideIcon } from 'lucide-react';
import logo from '../assets/logo.jpg';
import { isSupabaseConfigured } from '../api/supabase';
import { askForPasswordLink } from '../api/passwordHelp';
import { loadRoleLogin, loadRoles } from '../api/roleLogin';
import { errorText, ROLE_NAMES, type Role } from './core';
import { warm } from './views';

const ICONS: Partial<Record<Role, LucideIcon>> = { super_admin: Crown, admin: UserCog, manager: Briefcase, senior_team_lead: Target, team_lead: UsersRound, employee: Headset, finance: IndianRupee, research: Lightbulb, hr: Users };

/** Who each one-click account belongs to, as saved on their profile. */
const PEOPLE: Partial<Record<Role, string>> = { super_admin: 'Arjun Mehta', admin: 'Kavya Nair', manager: 'Rohan Kapoor', senior_team_lead: 'Sanjay Pillai', team_lead: 'Ananya Rao', employee: 'Vikram Singh', finance: 'Meera Iyer', research: 'Neha Sharma', hr: 'Divya Menon' };

export function SignIn({ setup, problem, signIn, savePassword }: { setup: boolean; problem: string; signIn: (email: string, password: string) => Promise<void>; savePassword: (password: string) => Promise<void> }) {
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [again, setAgain] = useState(''); const [show, setShow] = useState(false);
  const [failed, setFailed] = useState(''); const [cleared, setCleared] = useState(''); const error = failed || (problem !== cleared ? problem : ''); const setError = (text: string) => { setFailed(text); setCleared(problem); }; const [sent, setSent] = useState(''); const [busy, setBusy] = useState(false);
  const run = async (work: () => Promise<void>) => { setBusy(true); setError(''); setSent(''); try { await work(); } catch (reason) { const text = errorText(reason); setError(/invalid login/i.test(text) ? 'The email or password is not correct.' : text); } setBusy(false); };
  // One-click accounts. The buttons show straight away and hide only if they are switched off in Supabase.
  const [roles, setRoles] = useState(Object.keys(ICONS) as Role[]); const [opening, setOpening] = useState<Role | null>(null);
  useEffect(() => { let live = true; if (!setup && isSupabaseConfigured) loadRoles().then(r => { if (live) setRoles((Object.keys(ICONS) as Role[]).filter(x => r.includes(x))); }, () => {}); return () => { live = false; }; }, [setup]);
  const enter = (role: Role) => { setOpening(role); setEmail(''); setPassword(''); setShow(false); void run(async () => { try {
    const login = await loadRoleLogin(role); setEmail(login.email); setPassword(login.password);
    // Long enough to see both boxes filled in, while the first screen is fetched.
    void warm(role); await new Promise(r => setTimeout(r, 250)); await signIn(login.email, login.password);
  } finally { setOpening(null); } }); };
  const submit = (e: FormEvent) => { e.preventDefault(); void run(async () => {
    if (!setup) return signIn(email, password);
    if (password.length < 12) throw new Error('Use at least 12 characters for your new password.');
    if (password !== again) throw new Error('The two passwords do not match.');
    await savePassword(password); }); };
  const reset = () => { if (!email.trim()) { setError('Enter your work email first.'); return; } void run(async () => { await askForPasswordLink(email); setSent('If this email has an account, Admin has your request. The link comes to this email once it is approved.'); }); };
  const eye = <button type="button" aria-label={show ? 'Hide password' : 'Show password'} onClick={() => setShow(!show)}>{show ? <EyeOff size={16} /> : <Eye size={16} />}</button>;
  return <main className="login-root"><div className="login-card"><div className="login-logo"><img src={logo} alt="Stocketics - Where Stock Meets Intelligence" /></div><h1>{setup ? 'Choose a new password' : 'Sign in to Stocketics'}</h1>
    {error && <div className="login-note" role="alert"><AlertCircle size={16} /><span>{error}</span></div>}{sent && <div className="login-note ok" role="status"><CheckCircle2 size={16} /><span>{sent}</span></div>}{!isSupabaseConfigured && <div className="login-note" role="status"><AlertCircle size={16} /><span>The CRM is not connected to its database. Contact your administrator.</span></div>}
    <form onSubmit={submit}>
      {!setup && <div className="login-field"><input type="email" aria-label="Work email" placeholder="Work email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} /></div>}
      <div className="login-field"><input data-eye type={show ? 'text' : 'password'} aria-label={setup ? 'New password' : 'Password'} placeholder={setup ? 'New password (12+ characters)' : 'Password'} autoComplete={setup ? 'new-password' : 'current-password'} required value={password} onChange={e => setPassword(e.target.value)} />{eye}</div>
      {setup && <div className="login-field"><input type={show ? 'text' : 'password'} aria-label="Confirm new password" placeholder="Confirm new password" autoComplete="new-password" required value={again} onChange={e => setAgain(e.target.value)} /></div>}
      <button className="login-go" disabled={busy || !isSupabaseConfigured}>{busy ? <><Loader2 size={16} className="spin" />Please wait{'\u2026'}</> : setup ? 'Update password' : 'Sign in'}</button>
      {!setup && <button type="button" className="login-link" disabled={busy || !isSupabaseConfigured} onClick={reset}><KeyRound size={14} />Forgot password?</button>}</form>
    {!setup && roles.length > 0 && <section className="login-roles" aria-label="Choose an account"><h2>Choose an account</h2><div>{roles.map(r => { const Icon = ICONS[r]!; return <button key={r} type="button" className={opening === r ? 'is-on' : ''} disabled={busy || !isSupabaseConfigured} onClick={() => enter(r)}>{opening === r ? <Loader2 size={18} className="spin" /> : <Icon size={18} />}<strong>{PEOPLE[r]}</strong><small>{ROLE_NAMES[r]}</small></button>; })}</div></section>}
    <p className="login-help">Access is invitation only. Ask your administrator if you need an account.</p></div><p className="login-foot">{'\u00A9'} 2026 Stocketics {'\u2022'} Where Stock Meets Intelligence</p></main>;
}
