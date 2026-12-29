import { useCallback, useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { completePasswordSetupLink, onSupabaseAuthChange, recordAuthenticatedLogin, restoreSupabaseSession, signInWithPassword, signOutFromSupabase, supabase, updateSupabasePassword } from '../api/supabase';
import { check, db, errorText, type Me, type Role } from './core';

const PRIORITY: Role[] = ['super_admin', 'admin', 'hr', 'manager', 'finance', 'compliance', 'research', 'team_lead', 'employee'];
async function identify(session: Session): Promise<Me> {
  const id = session.user.id;
  const [profile, roles] = await Promise.all([db().from('profiles').select('employee_id,display_name,access_disabled_at').eq('id', id).single(), db().from('user_roles').select('role').eq('user_id', id)]);
  check(profile.error); check(roles.error);
  if (profile.data!.access_disabled_at) throw new Error('Your access has been closed. Contact HR.');
  const mine = (roles.data ?? []).map(r => r.role === 'senior_hr' ? 'hr' : r.role as Role); const role = PRIORITY.find(r => mine.includes(r));
  if (!role) throw new Error('No role has been given to this account yet. Contact your administrator.');
  return { userId: id, employeeId: profile.data!.employee_id, name: profile.data!.display_name || session.user.email || 'CRM user', email: session.user.email ?? '', role };
}
export function useSession() {
  const [me, setMe] = useState<Me | null>(null); const [ready, setReady] = useState(!supabase); const [setup, setSetup] = useState(false); const [problem, setProblem] = useState(''); const hold = useRef(false);
  const accept = useCallback(async (session: Session | null) => {
    try { setMe(session ? await identify(session) : null); }
    catch (reason) { setMe(null); if (/closed|No role/.test(errorText(reason))) await signOutFromSupabase().catch(() => {}); setProblem(errorText(reason)); throw reason; }
    finally { setReady(true); }
  }, []);
  useEffect(() => {
    if (!supabase) return;
    let live = true; const link = completePasswordSetupLink();
    if (link) { hold.current = true; link.then(() => { if (live) { setSetup(true); setReady(true); } }, () => { if (live) { hold.current = false; setProblem('This password link has expired or was already used. Ask for a new one.'); setReady(true); } }); }
    let known = '';
    const stop = onSupabaseAuthChange((session, event) => {
      if (hold.current && event !== 'SIGNED_OUT') return;
      if (event === 'TOKEN_REFRESHED' || (session && session.user.id === known)) return;
      known = session?.user.id ?? '';
      // Supabase must finish its own callback before another request starts.
      queueMicrotask(() => { if (live) void accept(session).catch(() => { known = ''; }); });
    });
    return () => { live = false; stop(); };
  }, [accept]);
  return { me, ready, setup, problem,
    signIn: async (email: string, password: string) => { hold.current = true; setProblem(''); try { const session = await signInWithPassword(email, password); await accept(session); void recordAuthenticatedLogin().catch(() => {}); } finally { hold.current = false; } },
    savePassword: async (password: string) => { await updateSupabasePassword(password); hold.current = false; await accept(await restoreSupabaseSession()); window.history.replaceState(null, '', '/'); setSetup(false); },
    signOut: async () => { setMe(null); setProblem(''); window.location.hash = ''; await signOutFromSupabase().catch(() => {}); } };
}
