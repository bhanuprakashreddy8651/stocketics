import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import ts from 'typescript';

async function load(relative, replacements = {}) {
  const source = await fs.readFile(new URL(relative, import.meta.url), 'utf8');
  let js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText;
  for (const [specifier, replacement] of Object.entries(replacements)) js = js.replaceAll(`'${specifier}'`, `'${replacement}'`);
  return import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'));
}
const { encodeRecord, decodeRecord, databaseError } = await load('./databaseRecords.ts');
const { readPasswordSetupLink } = await load('../src/api/passwordSetup.ts');

test('lead languages put the preferred choices first and sort the rest alphabetically', async () => {
  const { compareLeadLanguages, groupLanguages, leadLanguages, normalizeLeadLanguage } = await load('../src/utils/leadLanguages.ts');
  assert.deepEqual(leadLanguages, ['Telugu', 'Tamil', 'Hindi', 'Kannada', 'Malayalam']);
  assert.equal(normalizeLeadLanguage('marathi'), 'Marathi');
  assert.deepEqual(groupLanguages([{ name: 'Marathi', n: 3 }, { name: 'Hindi', n: 2 }, { name: 'Odia', n: 1 }], (x, y) => ({ ...x, n: x.n + y.n })), [{ name: 'Hindi', n: 2 }, { name: 'Other languages', n: 4 }]);
  assert.deepEqual(['Marathi', 'hindi', 'Bengali', 'Telugu', 'Urdu'].sort(compareLeadLanguages),
    ['Telugu', 'hindi', 'Bengali', 'Marathi', 'Urdu']);
});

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

test('additive migration covers every supported database field', async () => {
  const { PORTAL_COLUMNS } = await load('./databaseRecords.ts');
  const schema = await fs.readFile(new URL('../supabase/schema.sql', import.meta.url), 'utf8');
  const migrationDir = new URL('../supabase/migrations/', import.meta.url);
  const migrationFiles = (await fs.readdir(migrationDir)).filter(file => file.endsWith('.sql'));
  const migration = (await Promise.all(migrationFiles.map(file => fs.readFile(new URL(file, migrationDir), 'utf8')))).join('\n');
  for (const [table, fields] of Object.entries(PORTAL_COLUMNS)) {
    const initial = schema.match(new RegExp('create table if not exists public\\.' + table + ' \\(([\\s\\S]*?)\\n\\);'))?.[1] || '';
    const alterations = migration.matchAll(new RegExp('alter table public\\.' + table + '\\s+([\\s\\S]*?);', 'gi'));
    const columns = new Set([...initial.matchAll(/^\s*(?:"([^"]+)"|(\w+))\s+/gm)].map(m => m[1] || m[2]));
    for (const [, alteration] of alterations) {
      for (const match of alteration.matchAll(/add column (?:if not exists )?(?:"([^"]+)"|(\w+))/gi)) {
        columns.add(match[1] || match[2]);
      }
    }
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
  assert.doesNotMatch(oldSchema, /Stocketics@2026/);
});

test('sign-in has no demo credentials and is invitation only', async () => {
  const login = await fs.readFile(new URL('../src/app/SignIn.tsx', import.meta.url), 'utf8');
  const session = await fs.readFile(new URL('../src/app/session.ts', import.meta.url), 'utf8');
  assert.match(login, /Access is invitation only/);
  for (const source of [login, session]) assert.doesNotMatch(source, /roleCredentials|1-Click|Edit Creds|admin123|manager123|employee123/i);
  assert.doesNotMatch(session, /setRole\s*:\s*\(role/);
});
