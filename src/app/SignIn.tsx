import { useEffect, useState, type FormEvent } from 'react';
import { AlertCircle, CheckCircle2, Eye, EyeOff, KeyRound, Loader2 } from 'lucide-react';
import logo from '../assets/logo.jpg';
import { isSupabaseConfigured, requestPasswordReset } from '../api/supabase';
import { PASSWORD_SETUP_PATH } from '../api/passwordSetup';
import { errorText } from './core';

export function SignIn({ setup, problem, signIn, savePassword }: { setup: boolean; problem: string; signIn: (email: string, password: string) => Promise<void>; savePassword: (password: string) => Promise<void> }) {
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [again, setAgain] = useState(''); const [show, setShow] = useState(false);
  const [error, setError] = useState(problem); useEffect(() => { if (problem) setError(problem); }, [problem]); const [sent, setSent] = useState(''); const [busy, setBusy] = useState(false);
  const run = async (work: () => Promise<void>) => { setBusy(true); setError(''); setSent(''); try { await work(); } catch (reason) { const text = errorText(reason); setError(/invalid login/i.test(text) ? 'The email or password is not correct.' : text); } setBusy(false); };
  const submit = (e: FormEvent) => { e.preventDefault(); void run(async () => {
    if (!setup) return signIn(email, password);
    if (password.length < 12) throw new Error('Use at least 12 characters for your new password.');
    if (password !== again) throw new Error('The two passwords do not match.');
    await savePassword(password); }); };
  const reset = () => { if (!email.trim()) { setError('Enter your work email first.'); return; } void run(async () => { await requestPasswordReset(email, `${window.location.origin}${import.meta.env.DEV ? '/login' : PASSWORD_SETUP_PATH}`); setSent('If this email has an account, a reset link is on its way.'); }); };
  const eye = <button type="button" aria-label={show ? 'Hide password' : 'Show password'} onClick={() => setShow(!show)}>{show ? <EyeOff size={16} /> : <Eye size={16} />}</button>;
  return <main className="login-root"><div className="login-card"><div className="login-logo"><img src={logo} alt="Stocketics - Where Stock Meets Intelligence" /></div><h1>{setup ? 'Choose a new password' : 'Sign in to Stocketics'}</h1>
    {error && <div className="login-note" role="alert"><AlertCircle size={16} /><span>{error}</span></div>}{sent && <div className="login-note ok" role="status"><CheckCircle2 size={16} /><span>{sent}</span></div>}{!isSupabaseConfigured && <div className="login-note" role="status"><AlertCircle size={16} /><span>The CRM is not connected to its database. Contact your administrator.</span></div>}
    <form onSubmit={submit}>
      {!setup && <div className="login-field"><input type="email" aria-label="Work email" placeholder="Work email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} /></div>}
      <div className="login-field"><input data-eye type={show ? 'text' : 'password'} aria-label={setup ? 'New password' : 'Password'} placeholder={setup ? 'New password (12+ characters)' : 'Password'} autoComplete={setup ? 'new-password' : 'current-password'} required value={password} onChange={e => setPassword(e.target.value)} />{eye}</div>
      {setup && <div className="login-field"><input type={show ? 'text' : 'password'} aria-label="Confirm new password" placeholder="Confirm new password" autoComplete="new-password" required value={again} onChange={e => setAgain(e.target.value)} /></div>}
      <button className="login-go" disabled={busy || !isSupabaseConfigured}>{busy ? <><Loader2 size={16} className="spin" />Please wait{'\u2026'}</> : setup ? 'Update password' : 'Sign in'}</button>
      {!setup && <button type="button" className="login-link" disabled={busy || !isSupabaseConfigured} onClick={reset}><KeyRound size={14} />Forgot password?</button>}</form>
    <p className="login-help">Access is invitation only. Ask your administrator if you need an account.</p></div><p className="login-foot">{'\u00A9'} 2026 Stocketics {'\u2022'} Where Stock Meets Intelligence</p></main>;
}
