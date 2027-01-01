// Checks that every database call in the app matches the database: the function or table
// exists, the argument names fit, the columns exist and a signed-in user may use them.
// The API matches arguments by name, so a renamed argument breaks a screen even though the
// function itself still works. Uses a throwaway in-memory database; never connects anywhere.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { appFiles, databaseCalls, parse, root } from './app-calls.mjs';
import { createDatabase } from './local-database.mjs';

const db = await createDatabase();
const rows = async (sql, params) => (await db.query(sql, params)).rows;

async function problems(calls) {
  const found = [];
  for (const c of calls) {
    const bad = text => found.push(`${c.at} ${c.name}: ${text}`);
    if (c.kind === 'function') {
      const all = await rows(`select p.oid, p.pronargs::int as total, p.pronargdefaults::int as optional, coalesce(p.proargnames, '{}') as names, p.proargmodes::text[] as modes, p.prorettype,
        has_function_privilege('authenticated', p.oid, 'EXECUTE') as usable from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = $1`, [c.name]);
      if (!all.length) { bad('no such function'); continue; }
      const fits = all.filter(f => { const inputs = f.names.slice(0, f.total); return c.keys.every(k => inputs.includes(k)) && inputs.slice(0, f.total - f.optional).every(n => c.keys.includes(n)); });
      if (fits.length !== 1) { bad(`arguments (${c.keys}) do not fit (${all.map(f => f.names.slice(0, f.total)).join(' | ')})`); continue; }
      const [f] = fits; if (!f.usable) bad('signed-in users may not call it');
      if (c.columns.length) {
        const out = f.modes ? f.names.filter((_, i) => f.modes[i] === 't') : (await rows('select a.attname from pg_type t join pg_attribute a on a.attrelid = t.typrelid where t.oid = $1 and a.attnum > 0 and not a.attisdropped', [f.prorettype])).map(r => r.attname);
        for (const column of c.columns) if (column !== '*' && !out.includes(column)) bad(`does not return column ${column}`);
      }
    } else {
      const all = await rows(`select column_name as name, has_column_privilege('authenticated', format('public.%I', $1::text), column_name::text, 'SELECT') as readable
        from information_schema.columns where table_schema = 'public' and table_name = $1`, [c.name]);
      if (!all.length) { bad('no such table'); continue; }
      for (const column of c.columns.includes('*') ? [...all.map(a => a.name), ...c.columns.filter(x => x !== '*')] : c.columns) {
        const known = all.find(a => a.name === column);
        if (!known) bad(`no column ${column}`); else if (!known.readable) bad(`signed-in users may not read ${column}`);
      }
    }
  }
  return found;
}

test('the contract check notices wrong names, arguments and columns', async () => {
  const sample = `call('no_such_function'); call('create_order', { wrong: 1 }); call('create_order'); list('list_subscribers'); table('plans', 'nope'); db().from('missing').select('id'); call('create_order', { p_lead: 1 });`;
  const { calls } = databaseCalls([parse(path.join(root, 'sample.ts'), sample)]);
  assert.equal(calls.length, 7);
  assert.equal((await problems(calls)).length, 6);
});

test('every database call in the app matches the database', async () => {
  const { calls, dynamic } = databaseCalls(appFiles());
  assert.ok(calls.length > 60, `only ${calls.length} calls found`);
  // Only the shared helpers may take a name from their caller; the callers are checked above.
  const helpers = /src[\\/](app[\\/]core\.tsx|onboarding[\\/]onboardingApi\.ts|api[\\/]supabase\.ts):/;
  assert.deepEqual(dynamic.filter(at => !helpers.test(at)), [], 'these calls cannot be checked');
  assert.deepEqual(await problems(calls), []);
});

test('the invitation service matches its database function', async () => {
  const [f] = await rows(`select proargnames as names, pronargs::int as total, has_function_privilege('service_role', oid, 'EXECUTE') as service, has_function_privilege('authenticated', oid, 'EXECUTE') as browser
    from pg_proc where pronamespace = 'public'::regnamespace and proname = 'people_invite'`);
  assert.deepEqual([...f.names.slice(0, f.total)].sort(), ['actor', 'address', 'employee', 'requested_role', 'target']);
  assert.equal(f.service, true); assert.equal(f.browser, false);
});
