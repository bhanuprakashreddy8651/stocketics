import { createServer, loadEnv } from 'vite';
import { createClient } from '@supabase/supabase-js';
import fs from 'node:fs/promises';
import ts from 'typescript';

// Read-only by default. --write creates synthetic records with unique probe IDs,
// verifies their round trip, then deletes only those exact IDs in finally blocks.
const env = loadEnv(process.env.NODE_ENV || 'development', process.cwd(), '');
const source = await fs.readFile(new URL('../src/api/databaseRecords.ts', import.meta.url), 'utf8');
const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText;
const { PORTAL_COLUMNS, encodeRecord } = await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'));
if (!env.VITE_SUPABASE_URL || !env.VITE_SUPABASE_ANON_KEY) throw new Error('Supabase URL/public key are missing.');
const testEmail = process.env.SUPABASE_TEST_EMAIL || env.SUPABASE_TEST_EMAIL;
const testPassword = process.env.SUPABASE_TEST_PASSWORD || env.SUPABASE_TEST_PASSWORD;
if (!testEmail || !testPassword) throw new Error('Set SUPABASE_TEST_EMAIL and SUPABASE_TEST_PASSWORD for a real, role-assigned non-production test account. Anonymous diagnostics are disabled.');
const testUrl = new URL(env.VITE_SUPABASE_URL);
if (process.argv.includes('--write') && (process.env.SUPABASE_ENV !== 'non-production' || testUrl.hostname.startsWith('qzfkxurgautpikzbwyvs.'))) {
  throw new Error('Synthetic database writes are permitted only against a non-production Supabase project.');
}
const client = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const { error: loginError } = await client.auth.signInWithPassword({ email: testEmail, password: testPassword });
if (loginError) throw new Error(`Test-user sign-in failed: ${loginError.message}`);
let failures = 0;
let cleanupClient = client;
if (process.argv.includes('--write')) {
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey) throw new Error('Write probes need SUPABASE_SERVICE_ROLE_KEY for exact-ID test cleanup.');
  cleanupClient = createClient(env.VITE_SUPABASE_URL, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
}
console.log('Provider:', env.VITE_DB_PROVIDER || 'auto');
for (const [table, columns] of Object.entries(PORTAL_COLUMNS)) {
  const { count, error } = await client.from(table).select('id', { count: 'exact', head: true }).abortSignal(AbortSignal.timeout(15000));
  console.log(`${table}: ${error ? 'READ FAILED: ' + error.message : 'read OK; visible records=' + count}`);
  if (error) failures++;
  const { error: schemaError } = await client.from(table).select(columns.split(' ').join(',')).limit(0).abortSignal(AbortSignal.timeout(15000));
  console.log(`  UI field compatibility: ${schemaError ? 'FAIL: ' + schemaError.message : 'OK'}`);
  if (schemaError) failures++;
}

if (process.argv.includes('--write')) {
  const server = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
  let portalClient;
  try {
    const portalModule = await server.ssrLoadModule('/src/api/supabase.ts');
    const { supabaseApi, subscribeToSupabaseChanges } = portalModule;
    portalClient = portalModule.supabase;
    const { error: portalLoginError } = await portalClient.auth.signInWithPassword({ email: testEmail, password: testPassword });
    if (portalLoginError) throw new Error(`Portal test-user sign-in failed: ${portalLoginError.message}`);
    const runId = crypto.randomUUID();
    const realtimeEvents = new Set();
    const expectedEvents = new Set();
    let stopRealtime = () => {};
    let realtimeReady = false;
    if (process.argv.includes('--realtime')) {
      const recordEvent = table => (event, row) => realtimeEvents.add(`${table}|${event}|${row.id}`);
      realtimeReady = await new Promise(resolve => {
        const timer = setTimeout(() => resolve(false), 12000);
        stopRealtime = subscribeToSupabaseChanges({
          onEmployeeChange: recordEvent('employees'), onLeaveChange: recordEvent('leaves'),
          onAttendanceChange: recordEvent('attendance'), onLeadChange: recordEvent('leads'),
          onKYCChange: recordEvent('kyc_records'), onCallLogChange: recordEvent('call_logs'),
          onPaymentChange: recordEvent('confirmed_payments'), onClientChange: recordEvent('crm_clients'),
          onReady: () => { clearTimeout(timer); resolve(true); },
          onStatus: status => {
            if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') { clearTimeout(timer); resolve(false); }
          },
        });
      });
      console.log(`Realtime subscription: ${realtimeReady ? 'READY' : 'FAILED'}`);
      if (!realtimeReady) failures++;
    }
    const waitForRealtime = async (table, event, id) => {
      if (!realtimeReady) return;
      const key = `${table}|${event}|${id}`;
      const deadline = Date.now() + 10000;
      while (!realtimeEvents.has(key) && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 100));
      if (!realtimeEvents.has(key)) throw new Error(`Realtime ${event} was not delivered for ${table}`);
    };
    const cases = [
      ['employees', 'createEmployee', 'updateEmployee', { name: 'Connection probe', title: 'Synthetic test' }, 'title'],
      ['leaves', 'createLeave', 'updateLeave', { employeeId: 'probe-only', reason: 'Synthetic test', appliedAt: new Date().toISOString() }, 'reason'],
      ['attendance', 'createAttendance', 'updateAttendance', { employeeId: 'probe-only', date: '2026-12-01', location: 'Synthetic test' }, 'location'],
      ['leads', 'createLead', 'updateLead', { clientName: 'Connection probe' }, 'clientName'],
      ['kyc_records', 'createKYCRecord', 'updateKYCRecord', { customerName: 'Connection probe', submittedDate: new Date().toISOString() }, 'customerName'],
      ['call_logs', 'createCallLog', 'updateCallLog', { clientName: 'Connection probe', recordingDuration: '0:05' }, 'clientName'],
      ['confirmed_payments', 'createConfirmedPayment', 'updateConfirmedPayment', { clientName: 'Connection probe', amount: 0, status: 'Pending', description: 'Synthetic test' }, 'description'],
    ];
    if (process.argv.includes('--full')) {
      Object.assign(cases[2][3], { workStartedAt: new Date().toISOString(), breakSeconds: 0, isOnBreak: false });
      Object.assign(cases[3][3], { teamLeaderId: 'probe-only', response: 'Fresh', dispositionHistory: [] });
      Object.assign(cases[4][3], { depository: 'CDSL', documents: {}, verifiedBy: 'Connection probe' });
      Object.assign(cases[5][3], { hasRecording: false, keyTopics: [] });
      Object.assign(cases[6][3], { utrNumber: 'PROBE-NO-TRANSACTION', verifiedBy: 'Connection probe' });
    }
    for (const [table, create, update, fixture, field] of cases) {
      const id = `connection-probe-${runId}-${table}`;
      for (const event of ['INSERT', 'UPDATE', 'DELETE']) expectedEvents.add(`${table}|${event}|${id}`);
      try {
        const inserted = await supabaseApi[create]({ id, ...fixture });
        if (inserted.id !== id) throw new Error('Create returned a different ID');
        await waitForRealtime(table, 'INSERT', id);
        const marker = 'Verified-' + runId;
        await supabaseApi[update](id, { [field]: marker });
        await waitForRealtime(table, 'UPDATE', id);
        const column = Object.keys(encodeRecord(table, { [field]: marker }))[0];
        const { data, error } = await client.from(table).select(`id,${column}`).eq('id', id).single();
        if (error || data?.[column] !== marker) throw new Error(error?.message || 'Saved value did not round-trip');
        console.log(`${table}: CREATE / UPDATE / READ OK`);
      } catch (error) { failures++; console.log(`${table}: WRITE FAILED: ${error.message}`); }
      finally {
        const { error } = await cleanupClient.from(table).delete().eq('id', id);
        const { data, error: readError } = await cleanupClient.from(table).select('id').eq('id', id);
        if (error || readError || data?.length) { failures++; console.log(`${table}: CLEANUP FAILED for ${id}`); }
        else console.log(`${table}: probe cleanup verified`);
      }
    }
    const clientId = `connection-probe-${runId}-client`;
    const storageId = `portal-client-${clientId}`;
    for (const event of ['INSERT', 'UPDATE', 'DELETE']) expectedEvents.add(`crm_clients|${event}|${clientId}`);
    try {
      const fixture = { id: clientId, clientName: 'Connection probe', mobile: '', email: '', panNo: '', description: 'Synthetic test', notesHistory: [], freeTrials: [], invoices: [], kycData: {} };
      await supabaseApi.createClient(fixture);
      await waitForRealtime('crm_clients', 'INSERT', clientId);
      await supabaseApi.updateClient(fixture, { description: 'Verified-' + runId });
      await waitForRealtime('crm_clients', 'UPDATE', clientId);
      const clients = await supabaseApi.getClients();
      if (clients.find(row => row.id === clientId)?.description !== 'Verified-' + runId) throw new Error('Client data did not round-trip');
      console.log('crm_clients: CREATE / UPDATE / READ OK');
    } catch (error) { failures++; console.log('crm_clients: WRITE FAILED: ' + error.message); }
    finally {
      const { error } = await cleanupClient.from('crm_clients').delete().eq('id', storageId);
      const { data, error: readError } = await cleanupClient.from('crm_clients').select('id').eq('id', storageId);
      if (error || readError || data?.length) { failures++; console.log('crm_clients: CLEANUP FAILED for ' + storageId); }
      else console.log('crm_clients: probe cleanup verified');
    }
    if (process.argv.includes('--realtime')) {
      if (realtimeReady) {
        const deadline = Date.now() + 10000;
        while (Date.now() < deadline && [...expectedEvents].some(event => !realtimeEvents.has(event))) {
          await new Promise(resolve => setTimeout(resolve, 200));
        }
        for (const table of [...Object.keys(PORTAL_COLUMNS), 'crm_clients']) {
          const expected = [...expectedEvents].filter(event => event.startsWith(table + '|'));
          const missing = expected.filter(event => !realtimeEvents.has(event)).map(event => event.split('|')[1]);
          console.log(`${table}: realtime ${missing.length ? 'FAILED; missing ' + missing.join(', ') : 'INSERT / UPDATE / DELETE OK'}`);
          if (missing.length) failures++;
        }
      }
      stopRealtime();
    }
  } finally {
    await portalClient?.removeAllChannels();
    await portalClient?.realtime.disconnect();
    await server.close();
  }
}
await client.removeAllChannels();
console.log(failures ? `Database check found ${failures} issue(s).` : 'All requested database checks passed.');
process.exitCode = failures ? 1 : 0;
