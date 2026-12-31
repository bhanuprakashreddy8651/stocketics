import { useCallback, useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { completePasswordSetupLink, onSupabaseAuthChange, recordAuthenticatedLogin, restoreSupabaseSession, signInWithPassword, signOutFromSupabase, supabase, updateSupabasePassword } from '../api/supabase';
import { readPasswordSetupLink } from '../api/passwordSetup';
import { check, db, errorText, forgetData, type Me, type Role, personName } from './core';
import { forgetPerson, forgetSignIn, rememberedPerson, rememberPerson } from './storage';

const PRIORITY: Role[] = ['super_admin', 'admin', 'hr', 'manager', 'finance', 'research', 'senior_team_lead', 'team_lead', 'employee'];
const NO_ACCESS = /access has been closed|No role has been given/;
const SLOW = 'The connection is slow, so the CRM could not finish signing you in.';
const within = <T,>(work: Promise<T>, ms: number) => new Promise<T>((done, fail) => { const t = setTimeout(() => fail(new Error(SLOW)), ms); work.then(v => { clearTimeout(t); done(v); }, e => { clearTimeout(t); fail(e); }); });

async function ask(session: Session): Promise<Me> {
  const id = session.user.id;
  const [profile, roles] = await Promise.all([db().from('profiles').select('employee_id,display_name,access_disabled_at').eq('id', id).single(), db().from('user_roles').select('role').eq('user_id', id)]);
  check(profile.error); check(roles.error);
  if (profile.data!.access_disabled_at) throw new Error('Your access has been closed. Contact HR.');
  const mine = (roles.data ?? []).map(r => r.role === 'senior_hr' ? 'hr' : r.role as Role); const role = PRIORITY.find(r => mine.includes(r));
  if (!role) throw new Error('No role has been given to this account yet. Contact your administrator.');
  return { userId: id, employeeId: profile.data!.employee_id, name: personName(profile.data!.display_name, session.user.email), email: session.user.email ?? '', role };
}
/** Asks who is signed in. One slow or dropped reply is tried again before giving up. */
async function identify(session: Session): Promise<Me> {
  try { return await within(ask(session), 8000); }
  catch (reason) { if (NO_ACCESS.test(errorText(reason))) throw reason; return within(ask(session), 10000); }
}

export function useSession() {
  // Someone who was here before goes straight to their dashboard. Their role is checked again in the background, and the database checks it on every request.
  const [me, setMe] = useState<Me | null>(() => readPasswordSetupLink(new URL(window.location.href)) ? null : rememberedPerson()); const [ready, setReady] = useState(!supabase || !!me); const [setup, setSetup] = useState(false); const [problem, setProblem] = useState(''); const [stuck, setStuck] = useState('');
  const hold = useRef(false); const known = useRef('');
  const leave = useCallback(() => { known.current = ''; forgetPerson(); forgetData(); setMe(null); }, []);
  const accept = useCallback(async (session: Session | null) => {
    if (!session) { leave(); setReady(true); return; }
    known.current = session.user.id;
    try { const next = await identify(session); if (known.current !== next.userId) return; rememberPerson(next); setStuck(''); setMe(next); }
    catch (reason) {
      known.current = '';
      if (NO_ACCESS.test(errorText(reason))) { leave(); await signOutFromSupabase().catch(() => {}); setProblem(errorText(reason)); }
      throw reason;
    } finally { setReady(true); }
  }, [leave]);
  useEffect(() => {
    if (!supabase) return;
    let live = true; const link = completePasswordSetupLink();
    if (link) { hold.current = true; link.then(() => { if (live) { setSetup(true); setReady(true); } }, () => { if (live) { hold.current = false; setProblem('This password link has expired or was already used. Ask for a new one.'); setReady(true); } }); }
    let heard = false;
    const stop = onSupabaseAuthChange((session, event) => {
      heard = true;
      if (hold.current && event !== 'SIGNED_OUT') return;
      if (event === 'TOKEN_REFRESHED' || (session && session.user.id === known.current)) return;
      // Supabase must finish its own callback before another request starts.
      queueMicrotask(() => { if (live) accept(session).catch(reason => { if (live && !NO_ACCESS.test(errorText(reason))) setStuck(errorText(reason)); }); });
    });
    // Nothing back yet: say so instead of showing a spinner for ever.
    const slow = setTimeout(() => { if (live && !heard && !link) setStuck(SLOW); }, 10000);
    return () => { live = false; clearTimeout(slow); stop(); };
  }, [accept]);
  return { me, ready, setup, problem, stuck: me ? '' : stuck,
    signIn: async (email: string, password: string) => { hold.current = true; setProblem(''); setStuck(''); try { await accept(await signInWithPassword(email, password)); void recordAuthenticatedLogin().catch(() => {}); } finally { hold.current = false; } },
    savePassword: async (password: string) => { await updateSupabasePassword(password); hold.current = false; await accept(await restoreSupabaseSession()); window.history.replaceState(null, '', '/'); setSetup(false); },
    signOut: async () => { leave(); setProblem(''); window.location.hash = ''; await signOutFromSupabase().catch(() => {}); },
    /** Works even when the server cannot be reached. */
    startAgain: () => { forgetSignIn(); window.location.replace('/'); } };
}
