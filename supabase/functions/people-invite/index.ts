import { createClient } from 'npm:@supabase/supabase-js@2.109.0';

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
};

function reply(body: object, status = 200) {
  return Response.json(body, { status, headers });
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (request.method !== 'POST') return reply({ error: 'Method not allowed.' }, 405);

  const token = request.headers.get('Authorization')?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return reply({ error: 'Sign in as an administrator first.' }, 401);

  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const redirectTo = Deno.env.get('CRM_INVITE_REDIRECT_URL');
  if (!url || !key || !redirectTo) return reply({ error: 'CRM invitations are not configured.' }, 503);

  const admin = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: { user }, error: authError } = await admin.auth.getUser(token);
  if (authError || !user) return reply({ error: 'Your administrator session is invalid or expired.' }, 401);

  const body = await request.json().catch(() => null);
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  const role = body?.role;
  const employee = typeof body?.employeeId === 'string' ? body.employeeId.trim() : null;
  const roles = ['super_admin', 'admin', 'senior_hr', 'hr', 'manager', 'senior_team_lead', 'team_lead', 'employee', 'finance', 'research'];
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !roles.includes(role)) {
    return reply({ error: 'Enter a valid email and select a supported CRM role.' }, 400);
  }

  const args = { actor: user.id, address: email, requested_role: role, employee: employee || null };
  const { data: existing, error: preflightError } = await admin.rpc('people_invite', args);
  if (preflightError) {
    if (preflightError.code === '42501') return reply({ error: preflightError.message }, 403);
    if (preflightError.code === 'P0001') return reply({ error: preflightError.message }, 409);
    return reply({ error: 'Account validation failed. Check the People & Access database setup.' }, 500);
  }

  let target = existing;
  if (!target) {
    const { data, error } = await admin.auth.admin.inviteUserByEmail(email, { redirectTo });
    if (error || !data.user) return reply({
      error: 'The invitation did not complete. Check Auth email delivery, then retry.',
    }, 502);
    target = data.user.id;
  }

  const { error } = await admin.rpc('people_invite', { ...args, target });
  if (error) {
    return reply({ error: 'The Auth account exists, but CRM access was not set up. Refresh the directory before retrying.' }, 409);
  }
  return reply({ invited: !existing });
});
