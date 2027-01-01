// Staff tools: profiles, teams, chat, advances, expenses, rules, thoughts, password requests and deleted records.
// Each function is run the way the app runs it, and refused for someone who must not use it.
// Uses a throwaway in-memory database with made-up data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { as, createDatabase, seed } from './local-database.mjs';

const db = await createDatabase();
const { people, teamId } = await seed(db);
const who = role => people[role].id;
const emp = role => people[role].employee;
const one = async (sql, params) => (await db.query(sql, params)).rows[0];
const named = args => Object.keys(args).map((key, i) => `${key} => $${i + 1}`).join(', ');
const call = async (role, name, args = {}) => (await as(db, who(role), `select public.${name}(${named(args)}) as result`, Object.values(args))).rows[0]?.result;
const list = async (role, name, args = {}) => (await as(db, who(role), `select * from public.${name}(${named(args)})`, Object.values(args))).rows;
const refused = (promise, label) => assert.rejects(promise, error => error.code === '42501', label);
const day = n => new Date(Date.now() + 19800000 + n * 86400000).toISOString().slice(0, 10); // India date
const lead = (id, phone, owner = emp('employee'), extra = {}) => db.query(
  `insert into public.leads(id, "clientName", phone, status, response, "assignedToId", "isTeamPool", "assignedAt", "callbackDate") values ($1, 'Test lead', $2, 'In Contact', $3, $4, false, $5, $6)`,
  [id, phone, extra.response ?? 'Call back', owner, new Date().toISOString(), day(1)]);

test('thoughts for the day', async () => {
  await call('manager', 'save_thought', { p_day: day(1), p_body: 'Listen before you speak.' });
  assert.equal(await call('hr', 'save_thoughts', { p_items: JSON.stringify([{ day: day(1), body: 'Kept as it was.' }, { day: day(2), body: 'Follow up on time.' }]) }), 1, 'a day already written is not replaced');
  await call('admin', 'remove_thought', { p_day: day(2) });
  assert.equal((await one('select count(*)::int as n from public.daily_thoughts')).n, 1);
  await refused(call('employee', 'save_thought', { p_day: day(3), p_body: 'Not allowed to write.' }), 'employee writes a thought');
});

test('birthdays and who is active', async () => {
  await call('employee', 'set_birthday', { p_employee: emp('employee'), p_dob: '1990-05-10' });
  await call('hr', 'set_birthday', { p_employee: emp('manager'), p_dob: '1985-01-20' });
  await refused(call('employee', 'set_birthday', { p_employee: emp('manager'), p_dob: '1990-01-01' }), 'someone else\'s birthday');
  await call('employee', 'i_am_here', { p_active: true, p_on_call: true });
  await call('employee', 'i_am_here', { p_active: false, p_on_call: false });
  assert.equal((await one('select on_call from public.staff_presence where user_id = $1', [who('employee')])).on_call, false);
});

test('staff profile, its documents and asking to change it', async () => {
  const me = emp('employee');
  const details = { father_name: '', address: 'Test street', city: 'City', state: 'State', pincode: '500001', emergency_name: 'Person', emergency_relation: 'Friend', emergency_phone: '9000000031',
    qualification: 'Degree', institute: 'College', passed_year: '2015', aadhaar_last4: '0000', pan_last4: '234F', aadhaar_path: `${me}/aadhaar.pdf`, pan_path: `${me}/pan.pdf` };
  const save = role => call(role, 'save_staff_profile', { p_employee: me, p_details: JSON.stringify(details) });
  await assert.rejects(save('employee'), /files/, 'the files must be uploaded first');
  for (const path of [details.aadhaar_path, details.pan_path]) await db.query(`insert into storage.objects(bucket_id, name) values ('staff-documents', $1)`, [path]);
  await save('employee');
  await refused(save('employee'), 'a saved profile is locked');
  await refused(save('manager'), 'a manager edits a profile');
  assert.equal(await call('employee', 'open_staff_document', { p_employee: me, p_kind: 'pan' }), details.pan_path);
  assert.equal(await call('hr', 'open_staff_document', { p_employee: me, p_kind: 'aadhaar' }), details.aadhaar_path);
  await refused(call('manager', 'open_staff_document', { p_employee: me, p_kind: 'pan' }), 'a manager opens a document');
  await call('employee', 'ask_profile_change', { p_note: 'I moved house' });
  await refused(call('employee', 'answer_profile_change', { p_employee: me, p_open: true }), 'employee opens own profile');
  await call('hr', 'answer_profile_change', { p_employee: me, p_open: true });
  await save('employee');
});

test('password requests go to an admin', async () => {
  await as(db, null, 'select public.ask_password_reset($1)', ['EMPLOYEE@example.test ']);
  await as(db, null, 'select public.ask_password_reset($1)', ['nobody@example.test']);
  const { rows } = await db.query('select id, user_id from public.password_requests');
  assert.deepEqual(rows.map(r => r.user_id), [who('employee')], 'only a real account is recorded');
  await refused(call('hr', 'decide_password_request', { p_id: rows[0].id, p_approve: true }), 'HR approves');
  await call('admin', 'decide_password_request', { p_id: rows[0].id, p_approve: false, p_reason: 'Asked by mistake' });
  assert.equal((await one('select status from public.password_requests')).status, 'Declined');
});

test('company rules are written by admin and confirmed by callers', async () => {
  await call('admin', 'save_rule', { p_id: null, p_title: 'Be polite', p_body: 'Always greet the client.', p_position: 1 });
  const { id } = await one('select id from public.company_rules');
  await call('employee', 'confirm_rules');
  assert.equal((await one('select count(*)::int as n from public.company_rule_reads where user_id = $1', [who('employee')])).n, 1);
  await refused(call('employee', 'save_rule', { p_id: id, p_title: 'Changed', p_body: 'Changed text.', p_position: 1 }), 'employee edits a rule');
  await refused(call('hr', 'confirm_rules'), 'HR confirms');
  await call('admin', 'remove_rule', { p_id: id });
  assert.ok((await one('select removed_at from public.company_rules where id = $1', [id])).removed_at);
});

test('team chat', async () => {
  await call('employee', 'send_team_message', { p_team: teamId, p_body: 'Good morning team' });
  await call('team_lead', 'read_team_chat', { p_team: teamId });
  assert.equal(await call('manager', 'announce_to_teams', { p_body: 'Meeting at five' }), 1);
  assert.equal((await one('select announcement from public.team_messages order by id desc limit 1')).announcement, true);
  await assert.rejects(call('employee', 'send_team_message', { p_team: teamId, p_body: 'Call 9876543210 today' }), /numbers cannot be shared/);
  await refused(call('finance', 'send_team_message', { p_team: teamId, p_body: 'Hello' }), 'outsider writes');
  await refused(call('employee', 'announce_to_teams', { p_body: 'Hello all' }), 'employee announces');
});

test('salary advances', async () => {
  const args = { p_employee: emp('employee'), p_amount: 5000, p_paid_on: day(0), p_monthly: 1000, p_reason: 'Family need' };
  await refused(call('employee', 'save_advance', args), 'employee records an advance');
  await call('hr', 'save_advance', args);
  const { id } = await one('select id from public.salary_advances');
  await refused(call('finance', 'remove_advance', { p_id: id, p_reason: 'Entered twice' }), 'finance removes');
  await call('hr', 'remove_advance', { p_id: id, p_reason: 'Entered twice' });
  assert.equal((await one('select count(*)::int as n from public.salary_advances')).n, 0);
});

test('expenses are added by Finance and approved by Admin', async () => {
  const args = { p_id: null, p_date: day(0), p_category: 'Travel', p_amount: 250, p_paid_to: 'Test Cabs', p_method: 'UPI', p_bill: 'B1', p_note: '' };
  await refused(call('employee', 'save_expense', args), 'employee records an expense');
  const id = await call('finance', 'save_expense', args);
  await assert.rejects(call('finance', 'save_expense', args), /already recorded/);
  await refused(call('finance', 'decide_expense', { p_id: id, p_approve: true }), 'finance approves');
  await call('admin', 'decide_expense', { p_id: id, p_approve: true });
  assert.equal((await one('select status from public.expenses where id = $1', [id])).status, 'Approved');
});

test('calling languages and employee details', async () => {
  await call('hr', 'set_staff_languages', { p_employee: emp('employee'), p_languages: ['Telugu', 'Hindi'] });
  const rows = await list('manager', 'staff_languages');
  assert.deepEqual(rows.find(r => r.employee_id === emp('employee')).languages, ['Hindi', 'Telugu']);
  assert.equal((await list('employee', 'staff_languages')).length, 0);
  await refused(call('employee', 'set_staff_languages', { p_employee: emp('employee'), p_languages: ['Hindi'] }), 'employee sets languages');
  const change = { p_id: emp('employee'), p_name: 'Renamed Person', p_email: 'employee@example.test', p_phone: '', p_role: 'employee', p_department: 'Sales', p_title: 'BDE', p_join: '2026-01-01' };
  await call('hr', 'update_employee', change);
  assert.equal((await one('select display_name from public.profiles where id = $1', [who('employee')])).display_name, 'Renamed Person');
  await refused(call('hr', 'update_employee', { ...change, p_id: emp('admin'), p_email: 'admin@example.test', p_role: 'admin' }), 'HR changes an admin');
  await refused(call('manager', 'update_employee', change), 'manager edits details');
});

test('teams are set up by HR', async () => {
  await db.query('update public.teams set leader_user_id = null where id = $1', [teamId]);
  await db.query('delete from public.team_members where team_id = $1', [teamId]);
  const args = { p_id: null, p_name: 'Second team', p_manager: emp('manager'), p_leader: emp('team_lead'), p_members: [emp('employee')] };
  await refused(call('employee', 'save_staff_team', args), 'employee creates a team');
  const id = await call('hr', 'save_staff_team', args);
  assert.equal((await one('select count(*)::int as n from public.team_members where team_id = $1', [id])).n, 2, 'leader and member');
  await refused(call('employee', 'delete_staff_team', { p_id: id }), 'employee removes a team');
  await call('hr', 'delete_staff_team', { p_id: id });
  assert.equal(await one('select 1 from public.teams where id = $1', [id]), undefined);
  await db.query('update public.teams set leader_user_id = $2 where id = $1', [teamId, who('team_lead')]);
  await db.query('insert into public.team_members(team_id, user_id) values ($1, $2), ($1, $3)', [teamId, who('employee'), who('team_lead')]);
});

test('daily report and team leads', async () => {
  await lead('lead-a', '9000000041');
  const report = await call('team_lead', 'person_report', { p_employee: emp('employee'), p_from: day(-7), p_to: day(0) });
  assert.equal(report.days.length, 8);
  await refused(call('team_lead', 'person_report', { p_employee: emp('finance'), p_from: day(-7), p_to: day(0) }), 'someone outside the team');
  assert.ok((await list('manager', 'team_leads', { p_staff: [emp('employee')] })).some(r => r.id === 'lead-a'));
  await refused(list('employee', 'team_leads', { p_staff: [emp('employee')] }), 'employee reads team leads');
});

test('follow-ups, lead details and leave to decide', async () => {
  const later = new Date(Date.now() + 3 * 86400000).toISOString();
  await call('employee', 'move_follow_up', { p_lead: 'lead-a', p_at: later });
  await refused(call('team_lead', 'move_follow_up', { p_lead: 'lead-a', p_at: later }), 'not your follow-up');
  await call('admin', 'update_lead', { p_id: 'lead-a', p_name: 'Corrected Name', p_phone: '9000000041', p_language: 'Telugu', p_city: 'City', p_email: '' });
  assert.equal((await one(`select "clientName" from public.leads where id = 'lead-a'`)).clientName, 'Corrected Name');
  await refused(call('manager', 'update_lead', { p_id: 'lead-a', p_name: 'Again', p_phone: '9000000041', p_language: 'Telugu', p_city: '', p_email: '' }), 'manager corrects a lead');
  await as(db, who('employee'), 'select public.apply_leave($1, $2, $3, $4)', ['Sick Leave', day(5), day(5), 'Not well']);
  assert.equal((await list('hr', 'leave_to_decide')).length, 1);
  assert.equal((await list('employee', 'leave_to_decide')).length, 0, 'nobody decides their own leave');
});

test('opening a client shows only what the role may see, and tells the owner', async () => {
  const full = await call('admin', 'open_client', { p_ref: 'lead:lead-a' });
  assert.equal(full.full, true);
  await refused(call('research', 'open_client', { p_ref: 'lead:lead-a' }), 'research cannot search clients');
  await lead('lead-b', '9000000042', emp('manager'));
  const other = await call('employee', 'open_client', { p_ref: 'lead:lead-b' });
  assert.equal(other.full, false);
  assert.equal(other.phone, '90XXXXXX42');
  const { rows } = await db.query('select id from public.client_alerts where owner_id = $1', [emp('manager')]);
  assert.equal(rows.length, 1);
  await call('employee', 'seen_client_alerts', { p_ids: rows.map(r => r.id) });
  assert.equal((await one('select seen_at from public.client_alerts where id = $1', [rows[0].id])).seen_at, null, 'only the owner marks it seen');
  await call('manager', 'seen_client_alerts', { p_ids: rows.map(r => r.id) });
  assert.ok((await one('select seen_at from public.client_alerts where id = $1', [rows[0].id])).seen_at);
});

test('complaints, research prices, and deleting and restoring records', async () => {
  const order = await call('employee', 'add_new_client', { p_name: 'Own Client', p_phone: '9000000043', p_email: 'client@example.test', p_city: 'City', p_note: 'Friend' });
  await call('employee', 'raise_complaint', { p_case: order, p_subject: 'Late call', p_details: 'Called a day late' });
  await refused(call('finance', 'raise_complaint', { p_case: order, p_subject: 'Late call', p_details: 'Called a day late' }), 'finance raises');

  await db.query(`insert into public.research_calls(symbol, segment, side, timeframe, entry, target, stop_loss, status, author_id, author_name) values ('TEST', 'Equity (cash)', 'Buy', 'Intraday', 10, 12, 9, 'Shared', $1, 'Test')`, [who('research')]);
  const { id: idea } = await one('select id from public.research_calls');
  await call('research', 'set_call_price', { p_id: idea, p_price: 11 });
  assert.equal(Number((await one('select last_price from public.research_calls where id = $1', [idea])).last_price), 11);
  await refused(call('employee', 'set_call_price', { p_id: idea, p_price: 11 }), 'employee sets a price');

  await lead('lead-c', '9000000044');
  await refused(call('manager', 'remove_record', { p_kind: 'Lead', p_id: 'lead-c', p_reason: 'Duplicate' }), 'manager deletes');
  await call('admin', 'remove_record', { p_kind: 'Lead', p_id: 'lead-c', p_reason: 'Duplicate' });
  assert.equal(await one(`select 1 from public.leads where id = 'lead-c'`), undefined);
  const { id: removed } = await one('select id from public.removed_records');
  await refused(call('manager', 'restore_record', { p_id: removed }), 'manager restores');
  await call('admin', 'restore_record', { p_id: removed });
  assert.ok(await one(`select 1 from public.leads where id = 'lead-c'`));
});
