import { createClient, type AuthChangeEvent, type Session, type SupabaseClient } from '@supabase/supabase-js';
import { PASSWORD_SETUP_PATH, readPasswordSetupLink } from './passwordSetup';

export const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || '').trim();
export const SUPABASE_ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

function validConfiguration(): boolean {
  try {
    const url = new URL(SUPABASE_URL);
    if (SUPABASE_ANON_KEY.startsWith('eyJ')) {
      const payload = JSON.parse(atob(SUPABASE_ANON_KEY.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
      if (payload.role === 'service_role') return false;
    }
    return ['https:', 'http:'].includes(url.protocol) && Boolean(SUPABASE_ANON_KEY) && !SUPABASE_ANON_KEY.startsWith('sb_secret_');
  } catch { return false; }
}

export const isSupabaseConfigured = validConfiguration();

const setupLink = typeof window !== 'undefined' ? readPasswordSetupLink(new URL(window.location.href)) : null;

// Bound requests so an interrupted connection cannot leave a save hanging forever.
export async function databaseFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const method = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
  const retryable = method === 'GET' || method === 'HEAD';
  for (let attempt = 0; ; attempt++) {
    const timeout = AbortSignal.timeout(15000);
    const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
    try {
      const response = await fetch(input, { ...init, signal });
      if (!retryable || attempt >= 1 || ![502, 503, 504].includes(response.status)) return response;
      await response.body?.cancel();
    } catch (error) {
      if (!retryable || attempt >= 1 || init?.signal?.aborted) throw error;
    }
    await new Promise(resolve => setTimeout(resolve, 400));
  }
}

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { fetch: databaseFetch },
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    })
  : null;

function requireClient(): SupabaseClient {
  if (!supabase) {
    throw new Error('Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.');
  }
  return supabase;
}

let setupSession: Promise<Session> | undefined;

export function completePasswordSetupLink(): Promise<Session> | undefined {
  if (!setupLink) return undefined;
  setupSession ??= (async () => {
    window.history.replaceState(null, '', PASSWORD_SETUP_PATH);
    const auth = requireClient().auth;
    const link = setupLink;
    if (link.kind === 'invalid') throw new Error('Invalid password setup link');
    const { data, error } = link.kind === 'session'
      ? await auth.setSession({ access_token: link.accessToken, refresh_token: link.refreshToken })
      : link.kind === 'otp'
        ? await auth.verifyOtp({ token_hash: link.tokenHash, type: link.type })
        : await auth.exchangeCodeForSession(link.code);
    if (error || !data.session) throw new Error('Invalid password setup link');
    return data.session;
  })();
  return setupSession;
}

export async function signInWithPassword(email: string, password: string): Promise<Session> {
  const { data, error } = await requireClient().auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw error;
  if (!data.session) throw new Error('Authentication did not return a session.');
  return data.session;
}

export async function recordAuthenticatedLogin(): Promise<void> {
  const { error } = await requireClient().rpc('record_auth_login');
  if (error) throw error;
}

export async function signOutFromSupabase(): Promise<void> {
  // This device only: signing out here must not close the same person's CRM on another device.
  const { error } = await requireClient().auth.signOut({ scope: 'local' });
  if (error) throw error;
}

export async function requestPasswordReset(email: string, redirectTo: string): Promise<void> {
  const { error } = await requireClient().auth.resetPasswordForEmail(email.trim(), { redirectTo });
  if (error) throw error;
}

export async function updateSupabasePassword(password: string): Promise<void> {
  const { error } = await requireClient().auth.updateUser({ password });
  if (error) throw error;
}

export function onSupabaseAuthChange(callback: (session: Session | null, event: AuthChangeEvent) => void): () => void {
  if (!supabase) return () => {};
  const { data } = supabase.auth.onAuthStateChange((event, session) => callback(session, event));
  return () => data.subscription.unsubscribe();
}

export function restoreSupabaseSession(): Promise<Session | null> {
  return requireClient().auth.getSession().then(({ data, error }) => {
    if (error) throw error;
    return data.session;
  });
}
