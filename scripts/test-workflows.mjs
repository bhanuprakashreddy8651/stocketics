// Runs every database function the app uses, the way the app calls it: signed in as the right
// role, with arguments by name. A mistake inside a function only shows when it runs.
// Uses a throwaway in-memory database with made-up data.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { appFiles, databaseCalls } from './app-calls.mjs';
import { as, createDatabase, ROLES, seed } from './local-database.mjs';

const db = await createDatabase();
const { people, teamId } = await seed(db);
const who = role => people[role].id;
const one = async (sql, params) => (await db.query(sql, params)).rows[0];
const named = args => Object.keys(args).map((key, i) => `${key} => $${i + 1}`).join(', ');
const call = async (role, name, args = {}) => (await as(db, who(role), `select public.${name}(${named(args)}) as result`, Object.values(args))).rows[0]?.result;
const list = async (role, name, args = {}) => (await as(db, who(role), `select * from public.${name}(${named(args)})`, Object.values(args))).rows;
const refused = (promise, label) => assert.rejects(promise, error => error.code === '42501', label);
const day = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const month = `${day(0).slice(0, 7)}-01`;

async function attach(order, kind) {
  const path = `${order}/${kind}/file.pdf`;
  await as(db, who('employee'), `insert into storage.objects(bucket_id, name) values ('client-documents', $1)`, [path]);
  await call('employee', 'add_onboarding_document', { p_case: order, p_kind: kind, p_path: path, p_file_name: 'file.pdf' });
}
async function pay(order, utr) {
  await attach(order, 'PAYMENT_PROOF');
  await call('employee', 'submit_onboarding_payment', { p_case: order, p_service: 'Gold', p_months: 3, p_amount: 900, p_mode: 'UPI', p_utr: utr, p_date: day(0) });
  await call('finance', 'review_onboarding_payment', { p_case: order, p_decision: 'VERIFY' });
}
const stage = async order => (await one('select stage from public.onboarding_cases where id = $1', [order])).stage;
let order;

test('a self-sourced client goes from intake to an active subscription, then renews', async () => {
  order = await call('employee', 'add_new_client', { p_name: 'Own Client', p_phone: '9000000021', p_email: 'client@example.test', p_city: 'City', p_note: 'Friend' });
  await call('admin', 'review_new_client', { p_case: order, p_approve: true, p_note: '' });
  await pay(order, 'WORKFLOW0001');
  for (const kind of ['PAN', 'AADHAAR_FRONT', 'AADHAAR_BACK', 'BANK_PROOF']) await attach(order, kind);
  await call('employee', 'save_onboarding_details', { p_case: order, p_details: JSON.stringify({ client_name: 'Own Client', father_name: '', pan: 'ABCDE1234F', aadhaar_last4: '0000', dob: '1990-01-01', email: '', address: 'Test street', bank_name: 'Bank', account_last4: '0000', ifsc: 'TEST0000000' }) });
  await call('employee', 'submit_onboarding_case', { p_case: order });
  await call('finance', 'review_kyc', { p_case: order, p_verify: false, p_note: 'Blurred PAN' });
  assert.equal(await stage(order), 'DOCUMENTS');
  await call('employee', 'submit_onboarding_case', { p_case: order });
  await call('finance', 'review_kyc', { p_case: order, p_verify: true, p_kra_status: 'Validated', p_kra_reference: 'Test KRA' });
  await call('finance', 'save_terms', { p_version: 'v1', p_body: 'These are made-up terms for a test.' });
  await call('finance', 'send_terms', { p_case: order });
  await call('finance', 'record_consent', { p_case: order, p_evidence: 'Agreed by test message' });
  await call('admin', 'send_invoice', { p_case: order });
  await call('admin', 'activate_subscription', { p_case: order, p_start: day(-80), p_end: day(10) });

  const renewal = await call('employee', 'start_renewal', { p_case: order });
  await pay(renewal, 'WORKFLOW0002');
  if (await stage(renewal) === 'CONSENT') {
    await call('finance', 'send_terms', { p_case: renewal });
    await call('finance', 'record_consent', { p_case: renewal, p_evidence: 'Agreed by test message' });
  }
  await call('admin', 'send_invoice', { p_case: renewal });
  await call('admin', 'activate_subscription', { p_case: renewal, p_start: day(10), p_end: day(100) });
  const issued = (await db.query('select invoice_no from public.onboarding_cases where id = any($1) order by created_at', [[order, renewal]])).rows.map(r => r.invoice_no);
  const { data } = await one('select c.data from public.crm_clients c join public.onboarding_cases o on o.client_id = c.id where o.id = $1', [renewal]);
  assert.equal(new Set(issued).size, 2); assert.deepEqual(data.invoices.map(i => i.invoiceNo), issued);
  const [row] = await list('admin', 'list_subscribers'); assert.equal(row.status, 'Active');
});

test('lead allocation settings and automatic allocation', async () => {
  for (const n of [31, 32, 33]) await call('admin', 'add_lead', { p_name: `Lead ${n}`, p_phone: `90000000${n}`, p_language: 'Telugu', p_city: '', p_source: '' });
  await call('manager', 'save_agent_lead_settings', { p_employee: people.employee.employee, p_languages: ['Telugu'], p_paused: false });
  await refused(call('manager', 'save_allocation', { p_enabled: true, p_threshold: 5, p_batch: 2, p_days: 2, p_team_leads: false }), 'manager changes allocation');
  await call('admin', 'save_allocation', { p_enabled: true, p_threshold: 5, p_batch: 2, p_days: 2, p_team_leads: false });
  assert.equal(await call('manager', 'run_auto_assign'), 2);
  await call('employee', 'top_up_my_leads');
  assert.equal((await list('employee', 'my_queue')).length, 3);
  assert.deepEqual(await list('hr', 'check_lead_upload_phones', { phones: ['9000000031', '9111111111'] }), [{ phone_key: '9000000031' }]);
});

test('research calls and market notes', async () => {
  await as(db, who('admin'), `insert into public.plans(name, months, price) values ('Gold', 3, 900)`);
  const draft = { p_id: null, p_segment: 'Equity (cash)', p_symbol: 'TEST', p_side: 'Buy', p_timeframe: 'Positional', p_entry: 100, p_target: 110, p_target2: 120, p_stop: 95, p_plans: [], p_note: '' };
  await refused(call('employee', 'save_research_call', draft), 'employee writes a research call');
  const id = await call('research', 'save_research_call', draft);
  await call('research', 'save_research_call', { ...draft, p_id: id, p_target2: null, p_plans: ['Gold'] });
  assert.equal(await call('research', 'share_research_call', { p_id: id }), 1);
  await call('research', 'close_research_call', { p_id: id, p_result: 'Target hit', p_exit: 110 });
  await call('research', 'add_market_note', { p_title: 'Note', p_body: 'Made-up note' });
});

test('complaints', async () => {
  await call('finance', 'save_complaint', { p_id: null, p_client: 'Own Client', p_phone: '9000000021', p_subject: 'Late call', p_details: 'Details', p_assigned: '' });
  const { id } = await one('select id from public.complaints');
  await call('finance', 'update_complaint', { p_id: id, p_status: 'Resolved', p_assigned: 'Someone', p_note: 'Called back' });
  await refused(call('employee', 'update_complaint', { p_id: id, p_status: 'Closed', p_assigned: '', p_note: 'Not needed any more' }), 'employee closes a complaint');
});

test('payroll from preparation to payment', async () => {
  assert.equal(await call('hr', 'prepare_payroll', { p_month: month }), ROLES.length);
  const { id } = await one('select id from public.payroll_items where employee_id = $1', [people.employee.employee]);
  await call('hr', 'update_payroll_item', { p_id: id, p_gross: 1000, p_additions: 100, p_deductions: 50, p_note: 'Bonus' });
  await call('hr', 'send_payroll', { p_month: month });
  await refused(call('hr', 'mark_salary_paid', { p_id: id, p_reference: 'REF1' }), 'HR pays a salary');
  await call('finance', 'mark_salary_paid', { p_id: id, p_reference: 'REF1' });
  const row = await one('select net::int as net, status from public.payroll_items where id = $1', [id]); assert.deepEqual(row, { net: 1050, status: 'Paid' });
});

test('every role can load what its screens load', async () => {
  const lead = (await one('select id from public.leads limit 1')).id;
  const everyone = [r => list(r, 'list_leads'), r => call(r, 'lead_history', { p_lead: lead }), r => list(r, 'list_orders'), r => list(r, 'list_subscribers'), r => list(r, 'list_lead_requests')];
  const tables = { profiles: ROLES, user_roles: ROLES, employees: ROLES, leaves: ROLES, onboarding_documents: ROLES, onboarding_events: ROLES, plans: ROLES, terms_versions: ['finance'], attendance: ['hr'], payroll_items: ['hr', 'finance'],
    exits: ['hr'], complaints: ['finance'], research_calls: ['research'], market_notes: ['research'], teams: ['admin'], lead_upload_batches: ['admin', 'manager'] };
  const screens = { my_queue: ['employee', 'team_lead'], allocation_board: ['admin', 'manager', 'team_lead'], people_directory: ['admin'], activity_log: [], performance: ['manager', 'team_lead'], team_board: ['hr'], calling_report: ['manager', 'team_lead'], team_presence: ['manager', 'team_lead'], team_performance: ['manager', 'team_lead'], find_clients: ['admin', 'manager', 'hr', 'employee'],
    lead_pool: ['hr'], advance_board: ['hr'], team_today: ROLES, rules_board: ['admin', 'team_lead', 'employee'], my_chats: ['employee', 'team_lead'], my_follow_ups: ['employee', 'team_lead'], live_calls: ['research', 'manager', 'employee'] };
  const args = { performance: { p_from: day(-30), p_to: day(0) }, activity_log: { p_search: '', p_from: null, p_to: null, p_offset: 0 }, find_clients: { p_query: '9000000021' }, calling_report: { p_from: day(-30), p_to: day(0) }, team_performance: { p_from: day(-30), p_to: day(0) } };
  for (const role of ROLES) {
    const counts = await call(role, 'desk_counts');
    for (const key of ['orders', 'leads', 'subscribers']) assert.ok(counts?.[key], `${role} desk_counts.${key}`);
    for (const load of everyone) await load(role);
    for (const [name, roles] of Object.entries(screens)) if (role === 'super_admin' || roles.includes(role)) await call(role, name, args[name]);
    for (const [name, roles] of Object.entries(tables)) if (role === 'super_admin' || roles.includes(role)) await as(db, who(role), `select * from public.${name} limit 5`);
  }
  assert.equal((await list('employee', 'list_orders')).length, 2);
  assert.ok((await as(db, who('employee'), 'select * from public.onboarding_documents')).rows.length > 0, 'the agent sees the files on their order');
  await refused(call('employee', 'activity_log', args.activity_log), 'employee reads the activity log');
});

test('no database function used by the app is left without a test that runs it', async () => {
  const tests = (await Promise.all(['test-permissions.mjs', 'test-workflows.mjs'].map(f => fs.readFile(new URL(f, import.meta.url), 'utf8')))).join('\n');
  // Declared in the source, but no screen uses them.
  const unused = ['staff_team_directory', 'staff_team_candidates', 'create_staff_team', 'people_create_team', 'hr_invite_directory', 'start_onboarding'];
  // Added from GitHub without a test that runs them. Remove a name when its test is written; never add one.
  const notYet = ['i_am_here', 'save_thought', 'set_birthday', 'open_staff_document', 'save_staff_profile', 'answer_profile_change', 'ask_profile_change', 'ask_password_reset', 'decide_password_request', 'remove_thought', 'save_thoughts', 'save_rule', 'confirm_rules', 'remove_rule', 'read_team_chat', 'send_team_message', 'announce_to_teams', 'remove_advance', 'save_advance', 'staff_languages', 'set_staff_languages', 'update_employee', 'person_report', 'set_call_price', 'delete_staff_team', 'save_staff_team', 'update_lead', 'save_expense', 'decide_expense', 'remove_record', 'team_leads', 'raise_complaint', 'restore_record', 'leave_to_decide', 'open_client', 'move_follow_up', 'seen_client_alerts'];
  const names = [...new Set(databaseCalls(appFiles()).calls.filter(c => c.kind === 'function').map(c => c.name))];
  assert.deepEqual(names.filter(name => !unused.includes(name) && !notYet.includes(name) && !tests.includes(`'${name}'`) && !tests.includes(`public.${name}(`) && !tests.includes(` ${name}: [`) && !tests.includes(` ${name}: ROLES`)), []);
});
