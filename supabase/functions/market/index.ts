// Live prices for the Market screen. Only signed-in people whose role may see the market get an answer.
import { createClient } from 'npm:@supabase/supabase-js@2.109.0';
import { isRange, known, quotes } from './feed.ts';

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
  const authorization = request.headers.get('Authorization');
  if (!authorization) return reply({ error: 'Sign in first.' }, 401);
  const url = Deno.env.get('SUPABASE_URL'); const key = Deno.env.get('SUPABASE_ANON_KEY');
  if (!url || !key) return reply({ error: 'The market service is not set up.' }, 503);
  const db = createClient(url, key, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false, autoRefreshToken: false } });
  const { data: may, error } = await db.rpc('can_see_market');
  if (error || may !== true) return reply({ error: 'Your role cannot see the market.' }, 403);
  const body = await request.json().catch(() => null);
  const symbols: string[] = [...new Set<string>(Array.isArray(body?.symbols) ? body.symbols.filter(known) : [])].slice(0, 40);
  if (!symbols.length || !isRange(body?.range)) return reply({ error: 'Choose a share or index.' }, 400);
  return reply(await quotes(symbols, body.range));
});
