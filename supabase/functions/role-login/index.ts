// Demo logins for the role buttons on the public login page.
// CRM_DEMO_LOGINS: JSON of role to { email, password }. Anyone can read these, so list only accounts made for demos.
// Remove the setting to hide the buttons.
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
  let logins: Record<string, { email: string; password: string }>;
  try { logins = JSON.parse(Deno.env.get('CRM_DEMO_LOGINS') || '{}'); } catch { return reply({ error: 'The demo logins are not set up correctly.' }, 503); }
  const body = await request.json().catch(() => null);
  if (body?.role === undefined) return reply({ roles: Object.keys(logins) });
  if (typeof body.role !== 'string' || !Object.hasOwn(logins, body.role)) return reply({ error: 'This role has no demo login.' }, 404);
  const { email, password } = logins[body.role];
  return reply({ email, password });
});
