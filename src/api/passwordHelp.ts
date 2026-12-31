import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from './supabase';

function client() { if (!supabase) throw new Error('The CRM is not connected to its database.'); return supabase; }

/** Asks an administrator for a new password link. The answer never says whether the email has an account. */
export async function askForPasswordLink(email: string) {
  const { error } = await client().rpc('ask_password_reset', { p_email: email.trim() });
  if (error) throw new Error('Your request could not be sent. Try again in a minute.');
}
export async function answerPasswordRequest(id: string, approve: boolean, reason = '') {
  if (!approve) { const { error } = await client().rpc('decide_password_request', { p_id: id, p_approve: false, p_reason: reason }); if (error) throw new Error(error.message); return; }
  const { error } = await client().functions.invoke('password-link', { body: { request: id } });
  if (error instanceof FunctionsHttpError) { const body = await error.context.json().catch(() => null); throw new Error(body?.error || 'The link could not be sent.'); }
  if (error) throw new Error('The password service is unavailable. Try again in a minute.');
}
