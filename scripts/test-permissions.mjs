// Database permission tests on a throwaway in-memory copy. All data is made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { as, createDatabase, ROLES, seed } from './local-database.mjs';

const db = await createDatabase();
const { people, teamId } = await seed(db);
const who = role => people[role].id;
const refused = (promise, label) => assert.rejects(promise, error => error.code === '42501', label);
const one = async (sql, params) => (await db.query(sql, params)).rows[0];
/** Calls a database function as the given role and returns its result. */
async function rpc(role, name, ...args) {
  const { rows } = await as(db, who(role), `select public.${name}(${args.map((_, i) => `$${i + 1}`).join(',')}) as result`, args);
  return rows[0].result;
}

// The only direct writes the API may keep. Anything else goes through a function.
const ALLOWED = {
  plans: { INSERT: true, UPDATE: true },               // Settings screen, admin only by policy
  profiles: { UPDATE: ['display_name'] },              // own name only
  client_search_events: { INSERT: ['employee_id', 'search_kind'] },
  market_symbols: { INSERT: true, DELETE: true },      // market list, research and manager by policy
  staff_notes: { INSERT: true, UPDATE: true, DELETE: true }, // notepad, own notes only by policy
};

test('no table allows a direct write beyond the listed exceptions', async () => {
  const { rows } = await db.query(`select tablename from pg_tables where schemaname = 'public' order by 1`);
  const open = [];
  for (const { tablename } of rows) {
    for (const role of ['anon', 'authenticated']) {
      for (const privilege of ['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) {
        const allowed = role === 'authenticated' ? ALLOWED[tablename]?.[privilege] : undefined;
        if (allowed === true) continue;
        if (privilege === 'INSERT' || privilege === 'UPDATE') {
          const columns = (await db.query(`select column_name from information_schema.columns where table_schema = 'public' and table_name = $1
            and has_column_privilege($2, format('public.%I', $1::text), column_name::text, $3)`, [tablename, role, privilege])).rows.map(r => r.column_name);
          const extra = columns.filter(column => !allowed?.includes(column));
          if (extra.length) open.push(`${role} ${privilege} ${tablename}`);
        } else if ((await one(`select has_table_privilege($1, format('public.%I', $2::text), $3) as yes`, [role, tablename, privilege])).yes) {
          open.push(`${role} ${privilege} ${tablename}`);
        }
      }
    }
  }
  assert.deepEqual(open, []);
});

test('a user cannot change which employee they are or reactivate themselves', async () => {
  const me = people.employee;
  try {
    await refused(as(db, me.id, `update public.profiles set employee_id = null where id = $1`, [me.id]), 'employee_id');
    await db.query('update public.profiles set access_disabled_at = now() where id = $1', [me.id]);
    await refused(as(db, me.id, `update public.profiles set access_disabled_at = null where id = $1`, [me.id]), 'reactivate');
  } finally { await db.query('update public.profiles set access_disabled_at = null, employee_id = $2 where id = $1', [me.id, me.employee]); }
});

test('every role is refused direct writes to business tables', async () => {
  const tables = ['employees', 'leaves', 'attendance', 'leads', 'call_logs', 'kyc_records', 'crm_clients', 'confirmed_payments', 'lead_requests', 'teams', 'team_members'];
  for (const role of ROLES) {
    for (const table of tables) {
      await refused(as(db, who(role), `insert into public.${table} default values`), `${role} insert ${table}`);
      await refused(as(db, who(role), `delete from public.${table}`), `${role} delete ${table}`);
    }
  }
});

test('the writes the app makes directly still work, within their limits', async () => {
  await as(db, who('employee'), `update public.profiles set display_name = 'New name' where id = $1`, [who('employee')]);
  assert.equal((await one('select display_name from public.profiles where id = $1', [who('employee')])).display_name, 'New name');
  await as(db, who('admin'), `insert into public.plans(name, months, price) values ('Test plan', 3, 100)`);
  await as(db, who('admin'), `update public.plans set price = 200 where name = 'Test plan'`);
  await refused(as(db, who('employee'), `insert into public.plans(name, months, price) values ('Own plan', 1, 1)`), 'employee plan');
});

test('screens can still read their tables', async () => {
  for (const table of ['profiles', 'user_roles', 'employees', 'attendance', 'leaves', 'payroll_items', 'exits', 'lead_upload_batches', 'plans', 'terms_versions',
    'onboarding_cases', 'onboarding_documents', 'onboarding_events', 'complaints', 'research_calls', 'market_notes', 'teams']) {
    await as(db, who('super_admin'), `select * from public.${table} limit 1`);
  }
});

test('lead, call, order and activation still work through the functions', async () => {
  await rpc('admin', 'add_lead', 'Sample Person', '9000000001', 'Telugu', 'City', 'Test');
  assert.equal(await rpc('manager', 'allocate_leads', 'Telugu', 1, teamId, people.employee.employee), 1);
  const { id: lead } = await one(`select id from public.leads where phone = '9000000001'`);
  const later = new Date(Date.now() + 86400000).toISOString();
  await rpc('employee', 'record_call', lead, 'Interested', 'note', later, 30);
  const order = await rpc('employee', 'create_order', lead);
  const attach = async kind => {
    const path = `${order}/${kind}/file.pdf`;
    await as(db, who('employee'), `insert into storage.objects(bucket_id, name) values ('client-documents', $1)`, [path]);
    await rpc('employee', 'add_onboarding_document', order, kind, path, 'file.pdf');
  };
  await attach('PAYMENT_PROOF');
  await rpc('employee', 'submit_onboarding_payment', order, 'Test service', 3, 100, 'UPI', 'TESTREF123', '2026-01-01');
  await rpc('finance', 'review_onboarding_payment', order, 'VERIFY', '');
  for (const kind of ['PAN', 'AADHAAR_FRONT', 'AADHAAR_BACK', 'BANK_PROOF']) await attach(kind);
  await rpc('employee', 'save_onboarding_details', order, JSON.stringify({ pan: 'ABCDE1234F', aadhaar_last4: '0000', dob: '1990-01-01', address: 'Test street', account_last4: '0000', ifsc: 'TEST0000000' }));
  await rpc('employee', 'submit_onboarding_case', order);
  await rpc('finance', 'review_kyc', order, true, 'Validated', 'Test KRA', '');
  await rpc('admin', 'save_terms', 'v1', 'These are made-up terms for a test.');
  await rpc('finance', 'send_terms', order);
  await rpc('finance', 'record_consent', order, 'Agreed by test message');
  await rpc('admin', 'send_invoice', order);
  await rpc('admin', 'activate_subscription', order, '2026-01-01', '2026-04-01');
  const done = await one('select stage, invoice_no, client_id from public.onboarding_cases where id = $1', [order]);
  assert.equal(done.stage, 'ACTIVE');
  const { data: client } = await one('select data from public.crm_clients where id = $1', [done.client_id]);
  assert.match(done.invoice_no, /^ST-\d{6}$/);
  assert.equal(client.invoices[0].invoiceNo, done.invoice_no);
});

test('leads come back to the calling queue after a cancelled order or an unanswered call', async () => {
  const give = async phone => {
    const lead = await rpc('admin', 'add_lead', 'Queue Person', phone, 'Tamil', 'City', 'Test');
    assert.equal(await rpc('manager', 'allocate_leads', 'Tamil', 1, teamId, people.employee.employee), 1);
    return lead;
  };
  const queued = async lead => (await as(db, who('employee'), 'select id from public.my_queue()')).rows.some(row => row.id === lead);
  const india = async days => (await one(`select to_char((now() at time zone 'Asia/Kolkata') + make_interval(days => $1), 'YYYY-MM-DD') as day`, [days])).day;

  const cancelled = await give('9000000011');
  const order = await rpc('employee', 'create_order', cancelled);
  assert.equal(await queued(cancelled), false);
  await refused(rpc('employee', 'cancel_order', order, 'Changed their mind'), 'employee cancels an order');
  await rpc('admin', 'cancel_order', order, 'Changed their mind');
  assert.equal(await queued(cancelled), true);

  const unanswered = await give('9000000012');
  await refused(rpc('team_lead', 'record_call', unanswered, 'Not reachable', '', null, 0), 'call on somebody else\'s lead');
  await rpc('employee', 'record_call', unanswered, 'Not reachable', '', null, 0);
  const saved = await one('select "callbackDate" as day, "callbackTime" as time from public.leads where id = $1', [unanswered]);
  assert.deepEqual(saved, { day: await india(1), time: '10:00' });
  assert.equal(await queued(unanswered), false);
  await db.query('update public.leads set "callbackDate" = $2 where id = $1', [unanswered, await india(0)]);
  assert.equal(await queued(unanswered), true);
});

test('the market list is changed only by research and managers', async () => {
  const add = (role, symbol) => as(db, who(role), `insert into public.market_symbols(symbol, label, kind, added_by) values ($1, 'Test share', 'stock', $2)`, [symbol, who(role)]);
  for (const role of ['research', 'manager']) await add(role, `${role.toUpperCase()}.NS`);
  await refused(add('employee', 'EMPLOYEE.NS'), 'employee adds a share');
  await as(db, who('employee'), `delete from public.market_symbols where symbol = 'RESEARCH.NS'`);
  assert.ok(await one(`select 1 from public.market_symbols where symbol = 'RESEARCH.NS'`), 'an employee cannot remove it');
  await as(db, who('research'), `delete from public.market_symbols where symbol in ('RESEARCH.NS', 'MANAGER.NS')`);
  assert.equal(await one(`select 1 from public.market_symbols where symbol in ('RESEARCH.NS', 'MANAGER.NS')`), undefined);
});

test('HR work still goes through the functions', async () => {
  await rpc('employee', 'apply_leave', 'Sick Leave', '2026-02-02', '2026-02-02', 'Not well');
  const { id: leave } = await one(`select id from public.leaves where "employeeId" = $1`, [people.employee.employee]);
  await rpc('hr', 'decide_leave', leave, true, '');
  assert.equal((await one('select status from public.leaves where id = $1', [leave])).status, 'Approved');
  await rpc('hr', 'set_attendance', people.employee.employee, '2026-01-05', 'Present');
  await rpc('hr', 'add_employee', 'New Person', 'new@example.test', '', 'employee', 'Sales', '', '2026-01-01', 1000);
  await rpc('hr', 'start_exit', people.research.employee, '2026-03-01', 'Moving on');
  const { id: exit } = await one('select id from public.exits');
  for (const step of ['handover', 'assets', 'settlement']) await rpc('hr', 'set_exit_step', exit, step, true);
  await rpc('hr', 'complete_exit', exit);
  assert.ok((await one('select access_disabled_at from public.profiles where id = $1', [who('research')])).access_disabled_at);
});

test('lead requests, uploads, teams and access changes still work', async () => {
  await rpc('employee', 'request_leads', 'Telugu', 5);
  const { id: request } = await one('select id from public.lead_requests');
  await rpc('manager', 'decide_lead_request', request, false, null, 'No leads today');
  const result = await rpc('hr', 'confirm_lead_upload', 'test.csv', 'a'.repeat(64), 'Sheet1', 2, 2, '',
    JSON.stringify([{ sourceRow: 2, sourceColumns: [], name: 'Upload Person', phone: '9000000002', language: 'Telugu' }]));
  assert.equal(result.imported, 1);
  const { updated_at: revision } = await one('select updated_at::text from public.profiles where id = $1', [who('finance')]);
  await rpc('admin', 'people_change', who('finance'), 'deactivate', null, null, revision);
  await rpc('employee', 'record_auth_login');
});

test('functions that change records do not depend on the caller having table access', async () => {
  const { rows } = await db.query(`select oid::regprocedure::text as name from pg_proc where pronamespace = 'public'::regnamespace and prokind = 'f' and not prosecdef
    and has_function_privilege('authenticated', oid, 'EXECUTE') and prorettype <> 'trigger'::regtype and prosrc ~* '(insert\\s+into|update|delete\\s+from)\\s+public\\.'`);
  assert.deepEqual(rows.map(r => r.name), []);
});

test('the notepad works and notes stay private', async () => {
  const me = who('employee'), other = who('manager');
  const { rows: [note] } = await as(db, me, `insert into public.staff_notes(title, body) values ('Call list', 'Made-up note') returning id`);
  await as(db, me, 'update public.staff_notes set done_at = now() where id = $1', [note.id]);
  assert.ok((await one('select done_at from public.staff_notes where id = $1', [note.id])).done_at);
  assert.equal((await as(db, other, 'select id from public.staff_notes where id = $1', [note.id])).rows.length, 0, 'others cannot read it');
  await as(db, other, `update public.staff_notes set body = 'changed' where id = $1`, [note.id]);
  await as(db, other, 'delete from public.staff_notes where id = $1', [note.id]);
  assert.equal((await one('select body from public.staff_notes where id = $1', [note.id])).body, 'Made-up note');
  await refused(as(db, other, `insert into public.staff_notes(user_id, title) values ($1, 'Not mine')`, [me]), 'note for someone else');
  await as(db, me, 'delete from public.staff_notes where id = $1', [note.id]);
  assert.equal(await one('select 1 from public.staff_notes where id = $1', [note.id]), undefined);
});

test('"Do not call" still closes every lead with the same number', async () => {
  const add = (id, phone) => db.query(`insert into public.leads(id, "clientName", phone, status, response, "assignedToId", "isTeamPool") values ($1, 'Test lead', $2, 'New Lead', 'Fresh', $3, false)`, [id, phone, people.employee.employee]);
  await add('dnc-1', '9000000077'); await add('dnc-2', '+91 9000000077');
  await rpc('employee', 'record_call', 'dnc-1', 'Do not call', 'Asked us to stop');
  const { rows } = await db.query(`select crm_status from public.leads where id in ('dnc-1', 'dnc-2')`);
  assert.deepEqual(rows.map(r => r.crm_status), ['Do not call', 'Do not call']);
  await refused(rpc('employee', 'allow_calls', 'dnc-1', 'Wrong click'), 'employee allows calls again');
});
