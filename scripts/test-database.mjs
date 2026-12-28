import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import ts from 'typescript';

async function load(relative) {
  const source = await fs.readFile(new URL(relative, import.meta.url), 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText;
  return import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'));
}
const { CollectionWriter, changedFields } = await load('../src/state/collectionWriter.ts');
const { encodeRecord, decodeRecord, databaseError } = await load('../src/api/databaseRecords.ts');
const { parseStoredJSON } = await load('../src/utils/storage.ts');
const { workedSeconds, attendanceDate } = await load('../src/utils/attendanceClock.ts');
const { readPasswordSetupLink } = await load('../src/api/passwordSetup.ts');

test('password setup recognizes valid callback shapes and reports expired links', () => {
  const read = path => readPasswordSetupLink(new URL(path, 'https://crm.example.com'));
  assert.equal(read('/login'), null);
  assert.deepEqual(read('/login#type=invite&access_token=a&refresh_token=b'), {
    kind: 'session', accessToken: 'a', refreshToken: 'b',
  });
  assert.deepEqual(read('/auth/set-password#access_token=a&refresh_token=b'), {
    kind: 'session', accessToken: 'a', refreshToken: 'b',
  });
  assert.deepEqual(read('/auth/set-password?token_hash=proof&type=recovery'), {
    kind: 'otp', tokenHash: 'proof', type: 'recovery',
  });
  assert.deepEqual(read('/auth/set-password?code=proof'), { kind: 'code', code: 'proof' });
  assert.deepEqual(read('/auth/set-password#error_code=otp_expired'), { kind: 'invalid' });
  assert.deepEqual(read('/login#error_code=otp_expired'), { kind: 'invalid' });
  assert.deepEqual(read('/auth/set-password'), { kind: 'invalid' });
});

test('hydrating remote data never saves demo or cached rows', async () => {
  const writes = [];
  const writer = new CollectionWriter(async row => { writes.push(row); return row; }, assert.fail);
  writer.hydrate([{ id: 'remote', name: 'Database' }]);
  await writer.flush();
  assert.equal(writes.length, 0);
});
test('a lead response edit saves only changed fields', async () => {
  const writes = [];
  const before = [{ id: 'lead-1', response: 'Fresh', assignedToId: 'owner-1' }];
  const writer = new CollectionWriter(async (row, patch, exists) => { writes.push({ patch, exists }); return row; }, assert.fail);
  writer.hydrate(before);
  writer.track(before, [{ ...before[0], response: 'Interested' }]);
  await writer.flush();
  assert.deepEqual(writes, [{ patch: { response: 'Interested' }, exists: true }]);
});
test('new records use creation and cannot accidentally overwrite a cached ID', async () => {
  let created = false;
  const writer = new CollectionWriter(async (row, patch, exists) => { created = !exists; return row; }, assert.fail);
  writer.hydrate([]); writer.track([], [{ id: 'new', name: 'New' }]);
  await writer.flush(); assert.equal(created, true); assert.equal(writer.pendingCount, 0);
});
test('a newer edit made during a save is not lost', async () => {
  let release;
  const writes = [];
  const writer = new CollectionWriter(async (row, patch) => {
    writes.push(patch);
    if (writes.length === 1) await new Promise(resolve => { release = resolve; });
    return row;
  }, assert.fail);
  const a = [{ id: 'a', value: 0 }]; const b = [{ id: 'a', value: 1 }]; const c = [{ id: 'a', value: 2 }];
  writer.hydrate(a); writer.track(a, b); writer.track(b, c); release(); await writer.flush();
  assert.deepEqual(writes, [{ value: 1 }, { value: 2 }]); assert.equal(writer.pendingCount, 0);
});
test('failed saves remain pending and can be retried', async () => {
  let offline = true; let failures = 0;
  const writer = new CollectionWriter(async row => { if (offline) throw new Error('offline'); return row; }, () => failures++);
  writer.hydrate([]); writer.track([], [{ id: 'a' }]); await writer.flush();
  assert.equal(failures, 1); assert.equal(writer.pendingCount, 1);
  offline = false; await writer.flush(); assert.equal(writer.pendingCount, 0);
});
test('a refresh preserves unsaved local edits', async () => {
  const writer = new CollectionWriter(async () => { throw new Error('offline'); }, () => {});
  const a = [{ id: 'a', value: 0 }]; writer.hydrate(a); writer.track(a, [{ id: 'a', value: 1 }]);
  await writer.flush(); assert.deepEqual(writer.hydrate(a), [{ id: 'a', value: 1 }]);
});
test('local filtering does not delete database rows', async () => {
  let writes = 0; const writer = new CollectionWriter(async row => { writes++; return row; }, assert.fail);
  const rows = [{ id: 'a', name: 'Kept remotely' }]; writer.hydrate(rows); writer.track(rows, []); await writer.flush(); assert.equal(writes, 0);
});
test('clearing an optional field sends null, not an omitted update', () => {
  assert.deepEqual(changedFields({ id: 'a', callbackDate: '2026-12-02' }, { id: 'a' }), { callbackDate: null });
});
test('KYC portal fields map to the existing database columns', () => {
  assert.deepEqual(encodeRecord('kyc_records', { id: 'k', submittedDate: '2026-12-01', assignedAdvisorName: 'Advisor', verifiedDate: undefined }), { id: 'k', submittedAt: '2026-12-01', assignedAdvisor: 'Advisor', approvedAt: null });
  const decoded = decodeRecord('kyc_records', { id: 'k', aadhaarNumber: '123456789012', accountNumber: '12345678', status: 'Pending', submittedAt: '2026-12-01' });
  assert.equal(decoded.aadhaarMasked, '••••••••9012'); assert.equal(decoded.bankAccountMasked, '••••5678');
  assert.equal(decoded.submittedDate, '2026-12-01'); assert.deepEqual(decoded.documents, {}); assert.equal(decoded.status, 'Pending Approval');
});
test('recording durations round-trip between UI time strings and database seconds', () => {
  assert.equal(encodeRecord('call_logs', { recordingDuration: '03:45' }).recordingDuration, 225);
  assert.equal(decodeRecord('call_logs', { recordingDuration: 225 }).recordingDuration, '3:45');
});
test('unknown fields fail explicitly instead of silently losing information', () => {
  assert.throws(() => encodeRecord('leads', { futureField: 'important' }), /Unsupported/);
  assert.match(databaseError('leads', { code: 'PGRST204' }).message, /migration/);
});
test('broken cache and wrong cache shapes fall back safely', () => {
  assert.deepEqual(parseStoredJSON('{broken', []), []);
  assert.deepEqual(parseStoredJSON('{"wrong":"shape"}', []), []);
  assert.deepEqual(parseStoredJSON('null', []), []);
  assert.deepEqual(parseStoredJSON('[{"id":"a"}]', []), [{ id: 'a' }]);
});

test('refresh rebases unsaved fields without overwriting another user’s changes', async () => {
  let offline = true; const patches = [];
  const writer = new CollectionWriter(async (row, patch) => { if (offline) throw new Error('offline'); patches.push(patch); return row; }, () => {});
  const before = [{ id: 'a', response: 'Fresh', owner: 'Old' }];
  writer.hydrate(before); writer.track(before, [{ ...before[0], response: 'Interested' }]); await writer.flush();
  const merged = writer.hydrate([{ id: 'a', response: 'Fresh', owner: 'New' }]);
  assert.equal(merged[0].owner, 'New'); offline = false; await writer.flush();
  assert.deepEqual(patches, [{ response: 'Interested' }]);
});

test('deleted remote rows are not silently recreated by pending updates', async () => {
  const operations = [];
  const writer = new CollectionWriter(async (row, patch, exists) => { operations.push(exists); throw new Error('missing'); }, () => {});
  const before = [{ id: 'a', value: 0 }]; writer.hydrate(before); writer.track(before, [{ id: 'a', value: 1 }]); await writer.flush();
  writer.hydrate([]); await writer.flush(); assert.deepEqual(operations, [true, true]);
});

test('attendance totals exclude both completed and active breaks', () => {
  const record = { id: 'a', date: '2026-12-01', punchIn: '09:00:00', workStartedAt: '2026-12-01T03:30:00Z', breakSeconds: 600 };
  const atTen = Date.parse('2026-12-01T04:30:00Z');
  assert.equal(workedSeconds(record, atTen), 3000);
  assert.equal(workedSeconds({ ...record, isOnBreak: true, breakStartedAt: '2026-12-01T04:20:00Z' }, atTen), 2400);
  assert.equal(workedSeconds({ ...record, punchOut: '10:00:00', totalHours: 0.5 }, atTen), 1800);
  assert.equal(attendanceDate(new Date('2026-11-30T20:00:00Z')), '2026-12-01');
});

test('additive migration covers every supported database field', async () => {
  const { PORTAL_COLUMNS } = await load('../src/api/databaseRecords.ts');
  const schema = await fs.readFile(new URL('../supabase/schema.sql', import.meta.url), 'utf8');
  const migration = await fs.readFile(new URL('../supabase/migrations/20261201_portal_compatibility.sql', import.meta.url), 'utf8');
  for (const [table, fields] of Object.entries(PORTAL_COLUMNS)) {
    const initial = schema.match(new RegExp('create table if not exists public\\.' + table + ' \\(([\\s\\S]*?)\\n\\);'))?.[1] || '';
    const added = migration.match(new RegExp('alter table public\\.' + table + '\\s+([\\s\\S]*?);'))?.[1] || '';
    const columns = new Set([...initial.matchAll(/^\s*(?:"([^"]+)"|(\w+))\s+/gm)].map(m => m[1] || m[2]));
    for (const match of added.matchAll(/add column if not exists "([^"]+)"/g)) columns.add(match[1]);
    for (const field of fields.split(' ')) assert.ok(columns.has(field), `${table}.${field} missing in migration`);
  }
});

test('identity and business migrations replace public test access without touching applied migrations', async () => {
  const identity = await fs.readFile(new URL('../supabase/migrations/20261202_identity_foundation.sql', import.meta.url), 'utf8');
  const rls = await fs.readFile(new URL('../supabase/migrations/20261203_business_rls.sql', import.meta.url), 'utf8');
  assert.match(identity, /create table if not exists public\.user_roles/i);
  assert.match(identity, /grant_user_role/i);
  assert.match(identity, /audit_logs_append_only/i);
  assert.match(identity, /Cannot inspect another user''s team memberships/i);
  assert.match(identity, /target_user_id is distinct from \(select auth\.uid\(\)\)/i);
  assert.match(rls, /revoke all on public\.%I from public, anon/i);
  assert.match(rls, /force row level security/i);
  assert.match(rls, /payments_select_finance/i);
  assert.doesNotMatch(rls, /using\s*\(\s*true\s*\)|with\s+check\s*\(\s*true\s*\)/i);
  const oldSchema = await fs.readFile(new URL('../supabase/schema.sql', import.meta.url), 'utf8');
  assert.match(oldSchema, /testing_allow_all/i, 'legacy testing schema must remain identified as unsafe');
});

test('browser authentication has no demo credential fixture or client role setter', async () => {
  const login = await fs.readFile(new URL('../src/components/auth/LoginPortal.tsx', import.meta.url), 'utf8');
  const store = await fs.readFile(new URL('../src/state/store.tsx', import.meta.url), 'utf8');
  assert.match(login, /login\(email, password\)/);
  assert.match(login, /Access is invitation only/);
  assert.doesNotMatch(login, /roleCredentials|1-Click|Edit Creds|admin123|manager123|employee123/i);
  assert.doesNotMatch(store, /setRole\s*:\s*\(role: UserRole\)/);
});
