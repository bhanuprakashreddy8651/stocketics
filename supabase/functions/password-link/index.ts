// Emails a new password link once an administrator approves the request.
import { createClient } from 'npm:@supabase/supabase-js@2.109.0';

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
};
const reply = (body: object, status = 200) => Response.json(body, { status, headers });

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (request.method !== 'POST') return reply({ error: 'Method not allowed.' }, 405);
  const authorization = request.headers.get('Authorization') ?? '';
  const url = Deno.env.get('SUPABASE_URL'), key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'), open = Deno.env.get('SUPABASE_ANON_KEY'), redirectTo = Deno.env.get('CRM_INVITE_REDIRECT_URL');
  if (!url || !key || !open || !redirectTo) return reply({ error: 'Password links are not configured.' }, 503);
  const id = (await request.json().catch(() => null))?.request;
  if (typeof id !== 'string') return reply({ error: 'Choose a request.' }, 400);

  // The database checks, as the signed-in person, that they may approve this request.
  const options = { auth: { autoRefreshToken: false, persistSession: false } };
  const caller = createClient(url, open, { ...options, global: { headers: { Authorization: authorization } } });
  const { error: refused } = await caller.rpc('decide_password_request', { p_id: id, p_approve: true, p_reason: '' });
  if (refused) return reply({ error: refused.message }, refused.code === '42501' ? 403 : 409);

  const admin = createClient(url, key, options);
  const waiting = () => admin.from('password_requests').update({ status: 'Pending', decided_at: null, decided_by_name: null }).eq('id', id);
  const { data } = await admin.from('password_requests').select('user_id').eq('id', id).single();
  // The address is read again from the account, so the link can only reach its owner.
  const { data: account } = data ? await admin.auth.admin.getUserById(data.user_id) : { data: null };
  if (!account?.user?.email) { await waiting(); return reply({ error: 'This account no longer has an email.' }, 409); }
  const { error } = await admin.auth.resetPasswordForEmail(account.user.email, { redirectTo });
  if (error) { await waiting(); return reply({ error: 'The email could not be sent. The request is still waiting, so try again in a few minutes.' }, 502); }
  return reply({ sent: true });
});
