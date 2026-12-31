-- Follow-up reminders, Do not call for good, lead requests for every leader, Senior team leader, daily reports,
-- who is active, password requests, staff profiles, salary advances, team chat, notepad and company rules.
begin;

create function pg_temp.edit(fn text, variadic pairs text[]) returns void language plpgsql as $$
declare src text := pg_get_functiondef(('public.' || fn)::regprocedure); i int;
begin
  for i in 1 .. cardinality(pairs) by 2 loop
    if position(pairs[i] in src) = 0 then raise exception 'Unexpected definition of %: %', fn, pairs[i]; end if;
    src := replace(src, pairs[i], pairs[i + 1]);
  end loop;
  execute src;
end $$;

-- Senior team leader -------------------------------------------------------------------
-- Every rule open to a team leader is open to a senior team leader. visible_staff() decides whose records they see.
alter table public.teams add column senior_user_id uuid references public.profiles(id) on delete set null;
create index teams_senior on public.teams (senior_user_id);
select pg_temp.edit('has_role(public.app_role[])', $a$(r.role = 'senior_hr' and 'hr' = any(required_roles))$a$, $a$(r.role = 'senior_hr' and 'hr' = any(required_roles)) or (r.role = 'senior_team_lead' and 'team_lead' = any(required_roles))$a$);
select pg_temp.edit('visible_staff()', $a$(public.acts_as('team_lead') and t.leader_user_id = auth.uid())$a$, $a$(public.acts_as('team_lead') and auth.uid() in (t.leader_user_id, t.senior_user_id))$a$);
select pg_temp.edit('is_employee_in_my_team(text)', 't.manager_user_id = (select auth.uid())', $a$(select auth.uid()) in (t.manager_user_id, t.senior_user_id)
  ) or exists (
    select 1 from public.profiles target join public.teams t on t.leader_user_id = target.id
    where target.employee_id = target_employee_id and t.senior_user_id = (select auth.uid())$a$);
select pg_temp.edit('employee_invitation_role(text)', $a$when 'team_leader' then 'team_lead'$a$, $a$when 'team_leader' then 'team_lead' when 'senior_team_leader' then 'senior_team_lead'$a$);
select pg_temp.edit('add_employee(text,text,text,text,text,text,date,numeric)', $a$('employee','team_leader',$a$, $a$('employee','team_leader','senior_team_leader',$a$);
select pg_temp.edit('update_employee(text,text,text,text,text,text,text,date)', $a$('employee','team_leader',$a$, $a$('employee','team_leader','senior_team_leader',$a$);
select pg_temp.edit('people_invite(uuid,text,public.app_role,text,uuid)', $a$requested_role in ('employee','team_lead','manager','hr','finance','research')$a$, $a$requested_role in ('employee','team_lead','senior_team_lead','manager','hr','finance','research')$a$);
select pg_temp.edit('team_performance(date,date)', 'auth.uid() in (t.manager_user_id, t.leader_user_id)', 'auth.uid() in (t.manager_user_id, t.leader_user_id, t.senior_user_id)');
select pg_temp.edit('team_board()',
  $a$when bool_or(u.role = 'manager') then 'manager'$a$, $a$when bool_or(u.role = 'manager') then 'manager' when bool_or(u.role = 'senior_team_lead') then 'senior_team_lead'$a$,
  'lp.employee_id as leader_id from public.teams t', 'lp.employee_id as leader_id, (select sp.employee_id from public.profiles sp where sp.id = t.senior_user_id) as senior_id from public.teams t',
  $a$'leader', leader_id, 'since'$a$, $a$'leader', leader_id, 'senior', senior_id, 'since'$a$,
  $a$'managers', coalesce($a$, $a$'seniors', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by name) from staff where role = 'senior_team_lead' and open), '[]'), 'managers', coalesce($a$);
select pg_temp.edit('save_staff_team(uuid,text,text,text,text[])',
  'p_members text[])', 'p_members text[], p_senior text default null)', 'declare wide boolean', 'declare senior uuid; wide boolean',
  'if exists (select 1 from public.teams where leader_user_id = leader and', $a$if coalesce(p_senior, '') <> '' then
    select p.id into senior from public.profiles p where p.employee_id = p_senior and exists (select 1 from jsonb_array_elements(board -> 'seniors') s where s ->> 'id' = p_senior);
    if senior is null then raise exception 'Choose a senior team leader who has a login.'; end if;
  end if;
  if exists (select 1 from public.teams where leader_user_id = leader and$a$,
  'teams(name, manager_user_id, leader_user_id, created_by, updated_by) values (p_name, boss, leader, auth.uid()', 'teams(name, manager_user_id, leader_user_id, senior_user_id, created_by, updated_by) values (p_name, boss, leader, senior, auth.uid()',
  'leader_user_id = leader, updated_by', 'leader_user_id = leader, senior_user_id = senior, updated_by',
  'set "managerId" = p_manager where id = p_leader;', 'set "managerId" = p_manager where id = p_leader or id = p_senior;');
drop function public.save_staff_team(uuid, text, text, text, text[]);

-- Do not call ---------------------------------------------------------------------------
-- The lead leaves every list and every pool for good. The row stays, so a later upload cannot bring the number back.
create function public.stop_calls_to(p_phone text, p_except text)
returns void language plpgsql security definer set search_path = '' as $$
declare key text := public.lead_phone_key(p_phone);
begin
  if length(key) < 8 then return; end if;
  with same as (update public.leads set "isDND" = true, response = 'Do not call', status = 'Lost', "callbackDate" = '', "callbackTime" = '', updated = now()
    where public.lead_phone_key(phone) = key and id <> p_except and crm_status not in ('Converted','Payment pending','Do not call') returning id)
  insert into public.lead_events(lead_id, kind, note, actor_name) select id, 'Do not call', 'The client asked not to be called', public.onboarding_actor_name() from same;
end $$;
create function public.keep_do_not_call()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(current_setting('crm.allow_calls', true), '') = 'on' or public.lead_crm_status(old.status, old.response, old."isDND") <> 'Do not call' then return new; end if;
  if public.lead_crm_status(new.status, new.response, new."isDND") not in ('Do not call','Converted') or (coalesce(new."assignedToId", '') <> '' and new."assignedToId" is distinct from old."assignedToId") then
    raise exception 'This client asked not to be called.' using errcode = '42501'; end if;
  return new;
end $$;
create trigger keep_do_not_call before update on public.leads for each row execute function public.keep_do_not_call();
select pg_temp.edit('record_call(text,text,text,timestamptz,integer)', 'insert into public.call_logs(', $a$if p_outcome = 'Do not call' then perform public.stop_calls_to(l.phone, l.id); end if;
  insert into public.call_logs($a$);
select pg_temp.edit('list_leads()', $a$l.id not like 'lead-pool-gen-%'$a$, $a$l.id not like 'lead-pool-gen-%' and (me.everything or l.crm_status <> 'Do not call')$a$);
select pg_temp.edit('find_clients(text)', $a$coalesce(l."assignedToId", ''), 'Lead', 1$a$, $a$coalesce(l."assignedToId", ''), case when l.crm_status = 'Do not call' then 'Do not call' else 'Lead' end, 1$a$);
select pg_temp.edit('add_new_client(text,text,text,text,text)', $a$select 'Already a lead' ||$a$, $a$select case when l.crm_status = 'Do not call' then 'Asked not to be called. ' else '' end || 'Already a lead' ||$a$);
select pg_temp.edit('remove_record(text,text,text)', $a$if p_kind = 'Lead' then$a$, $a$if p_kind = 'Lead' then
    if doc ->> 'crm_status' = 'Do not call' then raise exception 'This client asked not to be called. The record is kept so the number can never be added again.'; end if;$a$);
-- For a wrong click only.
create function public.allow_calls(p_lead text, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare key text; why text := public.require_reason(p_reason);
begin
  perform public.require_decider('Only an admin can allow calls again.', 'admin');
  select public.lead_phone_key(phone) into key from public.leads where id = p_lead and crm_status = 'Do not call' for update;
  if key is null then raise exception 'This lead is not marked Do not call.'; end if;
  perform set_config('crm.allow_calls', 'on', true);
  with back as (update public.leads set "isDND" = false, response = 'Fresh', status = 'New Lead', "assignedToId" = '', "assignedToName" = '', "teamId" = '', "teamLeaderId" = '', "teamLeaderName" = '', "isTeamPool" = false, "assignedAt" = '', updated = now()
    where crm_status = 'Do not call' and (id = p_lead or public.lead_phone_key(phone) = key) returning id)
  insert into public.lead_events(lead_id, kind, note, actor_name) select id, 'Calls allowed again', why, public.onboarding_actor_name() from back;
  perform set_config('crm.allow_calls', 'off', true);
end $$;

-- Follow-ups at their time ----------------------------------------------------------------
create function public.follow_up_at(p_day text, p_time text)
returns timestamptz language plpgsql stable set search_path = '' as $$
begin
  if coalesce(p_day, '') !~ '^\d{4}-\d{2}-\d{2}' then return null; end if;
  return (left(p_day, 10) || ' ' || case when coalesce(p_time, '') ~ '^([01]\d|2[0-3]):[0-5]\d' then left(p_time, 5) else '10:00' end)::timestamp at time zone 'Asia/Kolkata';
exception when others then return null;
end $$;
create function public.my_follow_ups()
returns table (id text, name text, phone text, status text, note text, due_at timestamptz) language sql stable security definer set search_path = '' as $$
  select x.* from (select l.id, coalesce(nullif(btrim(l."clientName"), ''), 'Unnamed lead'), l.phone, l.crm_status, coalesce(l.description, ''), public.follow_up_at(l."callbackDate", l."callbackTime") as due_at
    from public.leads l where l."assignedToId" = public.current_employee_id() and l."isTeamPool" is not true and public.portal_access_active()
      and l.crm_status in ('Call back','Interested','Follow-up','Not reachable') and coalesce(l."callbackDate", '') <> '') x
  where x.due_at between now() - interval '24 hours' and now() + interval '36 hours' order by x.due_at limit 200;
$$;
create function public.move_follow_up(p_lead text, p_at timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_at is null or p_at <= now() or p_at > now() + interval '1 year' then raise exception 'Choose a later time.'; end if;
  update public.leads set "callbackDate" = to_char(p_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD'), "callbackTime" = to_char(p_at at time zone 'Asia/Kolkata', 'HH24:MI'), updated = now()
    where id = p_lead and "assignedToId" = public.current_employee_id() and "isTeamPool" is not true and public.portal_access_active() and crm_status in ('Call back','Interested','Follow-up','Not reachable');
  if not found then raise exception 'This follow-up is no longer yours.' using errcode = '42501'; end if;
  insert into public.lead_events(lead_id, kind, note, actor_name) values (p_lead, 'Follow-up moved', 'To ' || to_char(p_at at time zone 'Asia/Kolkata', 'DD Mon, HH24:MI'), public.onboarding_actor_name());
end $$;

-- Lead requests: a team leader, manager or HR decides, and the first decision is final ----------------------
create or replace function public.list_lead_requests()
returns table (id uuid, name text, language text, quantity integer, scope text, status text, created_at timestamptz, mine boolean, note text) language sql stable security definer set search_path = '' as $$
  select r.id, e.name, r.request_state, r.quantity, r.request_scope, r.status, r.created_at, r.requester_id = auth.uid(), r.decision_note from public.lead_requests r left join public.employees e on e.id = r.employee_id
  where public.portal_access_active() and (r.requester_id = auth.uid() or public.acts_as('admin','hr') or (public.acts_as('manager','team_lead') and r.employee_id in (select employee_id from public.visible_staff()))) order by r.created_at desc limit 200;
$$;
select pg_temp.edit('decide_lead_request(uuid,boolean,integer,text)', $a$'Only a manager can decide lead requests.', 'admin', 'manager'$a$, $a$'Only a team leader, manager or HR can decide lead requests.', 'admin', 'manager', 'hr', 'team_lead'$a$,
  'if p_approve then', $a$if not public.holds_role('admin','hr') and r.employee_id not in (select employee_id from public.visible_staff()) then raise exception 'This person is not in your team.' using errcode = '42501'; end if;
  if p_approve then$a$);
select pg_temp.edit('allocate_leads(text,integer,uuid,text)', $a$boss boolean := public.acts_as('admin','manager')$a$, $a$boss boolean := public.acts_as('admin','manager','hr')$a$, $a$'admin', 'manager', 'team_lead'$a$, $a$'admin', 'manager', 'team_lead', 'hr'$a$,
  $a$if not public.acts_as('admin') and auth.uid() is distinct from t.leader_user_id$a$, $a$if not public.acts_as('admin','hr') and auth.uid() is distinct from t.senior_user_id and auth.uid() is distinct from t.leader_user_id$a$);
select pg_temp.edit('allocation_board()', $a$boss boolean := public.acts_as('admin','manager')$a$, $a$led text[] := array(select p.employee_id from public.teams x join public.profiles p on p.id = x.leader_user_id where auth.uid() in (x.leader_user_id, x.senior_user_id)); boss boolean := public.acts_as('admin','manager','hr')$a$,
  $a$'admin', 'manager', 'team_lead'$a$, $a$'admin', 'manager', 'team_lead', 'hr'$a$, 'l."teamLeaderId" = me', 'l."teamLeaderId" = any(led)', $a$public.acts_as('admin') or auth.uid() in (t.leader_user_id, t.manager_user_id)$a$, $a$public.acts_as('admin','hr') or auth.uid() in (t.leader_user_id, t.manager_user_id, t.senior_user_id)$a$);
select pg_temp.edit('can_manage_auto_assign()', $a$'admin','manager'$a$, $a$'admin','manager','hr'$a$);
select pg_temp.edit('run_auto_assign()', $a$'admin', 'manager'$a$, $a$'admin', 'manager', 'hr'$a$);

-- Who is active: use of the CRM only, never screens or places ---------------------------------------
create table public.staff_presence (user_id uuid primary key references public.profiles(id) on delete cascade, seen_at timestamptz not null default now(), active_at timestamptz, on_call boolean not null default false);
create function public.i_am_here(p_active boolean, p_on_call boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.portal_access_active() then return; end if;
  insert into public.staff_presence as s (user_id, active_at, on_call) values (auth.uid(), case when p_active then now() end, coalesce(p_on_call, false))
    on conflict (user_id) do update set seen_at = now(), active_at = case when p_active then now() else s.active_at end, on_call = excluded.on_call;
end $$;
create function public.team_presence()
returns table (id text, name text, role text, team text, state text, seen_at timestamptz, calls integer) language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_role('Your role cannot see who is active.', 'admin', 'hr', 'manager', 'team_lead');
  return query select v.employee_id, v.name, v.role, v.team, case when s.seen_at is null or s.seen_at < now() - interval '150 seconds' then 'Offline' when s.on_call then 'On a call' when s.active_at > now() - interval '5 minutes' then 'Active' else 'Idle' end, s.seen_at,
      (select count(*)::int from public.call_logs c where c."employeeId" = v.employee_id and c.created >= date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata')
    from public.visible_staff() v join public.profiles p on p.employee_id = v.employee_id and p.access_disabled_at is null left join public.staff_presence s on s.user_id = p.id
    where v.role <> '' and p.id <> auth.uid() order by v.name;
end $$;

-- Daily report: manager, senior team leader, team leader, member, then each day and call ----------------------
create function public.calling_report(p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare a timestamptz := p_from::timestamp at time zone 'Asia/Kolkata'; b timestamptz := (p_to + 1)::timestamp at time zone 'Asia/Kolkata'; today text := to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM-DD');
begin
  perform public.require_role('Your role cannot see the daily report.', 'admin', 'hr', 'manager', 'team_lead');
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then raise exception 'Choose a valid date range.'; end if;
  return (with staff as materialized (select v.* from public.visible_staff() v where v.role in ('employee','team_lead')),
    made as (select c."employeeId" as id, count(*)::int calls, coalesce(sum(c."durationSeconds"), 0)::int seconds, count(*) filter (where c.disposition = 'Interested')::int interested, count(*) filter (where c.disposition in ('Call back','Follow-up'))::int follow,
        count(*) filter (where c.disposition = 'Not reachable')::int missed, count(*) filter (where c.disposition = 'Not interested')::int refused, count(*) filter (where c.disposition = 'Invalid')::int invalid, count(*) filter (where c.disposition = 'Do not call')::int dnd
      from public.call_logs c join staff on staff.employee_id = c."employeeId" where c.created >= a and c.created < b group by 1),
    held as (select l."assignedToId" as id, count(*) filter (where l.crm_status = 'New')::int pending, count(*) filter (where l.crm_status in ('Call back','Interested','Follow-up','Not reachable') and coalesce(l."callbackDate", '') <> '' and left(l."callbackDate", 10) < today)::int overdue
      from public.leads l join staff on staff.employee_id = l."assignedToId" where l."isTeamPool" is not true and l.id not like 'lead-pool-gen-%' group by 1),
    sold as (select o.owner_id as id, count(*)::int clients, coalesce(sum(o.amount), 0) sales from public.onboarding_cases o join staff on staff.employee_id = o.owner_id where o.payment_verified_at >= a and o.payment_verified_at < b group by 1)
    select jsonb_build_object('teams', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'manager', me.name, 'managerId', me.id, 'senior', se.name, 'seniorId', se.id, 'leader', le.name, 'leaderId', le.id) order by t.name) from public.teams t
        left join public.profiles mp on mp.id = t.manager_user_id left join public.employees me on me.id = mp.employee_id left join public.profiles sp on sp.id = t.senior_user_id left join public.employees se on se.id = sp.employee_id
        left join public.profiles lp on lp.id = t.leader_user_id left join public.employees le on le.id = lp.employee_id where public.acts_as('admin','hr') or auth.uid() in (t.manager_user_id, t.senior_user_id, t.leader_user_id)), '[]'),
      'people', coalesce((select jsonb_agg(jsonb_build_object('id', s.employee_id, 'name', s.name, 'role', s.role, 'teamId', s.team_id, 'calls', coalesce(m.calls, 0), 'seconds', coalesce(m.seconds, 0), 'interested', coalesce(m.interested, 0), 'follow', coalesce(m.follow, 0),
        'missed', coalesce(m.missed, 0), 'refused', coalesce(m.refused, 0), 'invalid', coalesce(m.invalid, 0), 'dnd', coalesce(m.dnd, 0), 'pending', coalesce(h.pending, 0), 'overdue', coalesce(h.overdue, 0), 'clients', coalesce(d.clients, 0), 'sales', coalesce(d.sales, 0)) order by s.name)
        from staff s left join made m on m.id = s.employee_id left join held h on h.id = s.employee_id left join sold d on d.id = s.employee_id), '[]')));
end $$;
create function public.person_report(p_employee text, p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare a timestamptz := p_from::timestamp at time zone 'Asia/Kolkata'; b timestamptz := (p_to + 1)::timestamp at time zone 'Asia/Kolkata'; v record;
begin
  perform public.require_role('Your role cannot see the daily report.', 'admin', 'hr', 'manager', 'team_lead');
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then raise exception 'Choose a valid date range.'; end if;
  select s.*, e.title, e.department, e."joinDate" as joined into v from public.visible_staff() s join public.employees e on e.id = s.employee_id where s.employee_id = p_employee;
  if not found then raise exception 'This person is not in your team.' using errcode = '42501'; end if;
  return jsonb_build_object('role', v.role, 'team', v.team, 'title', v.title, 'department', v.department, 'joined', v.joined,
    'days', (select jsonb_agg(jsonb_build_object('day', d::date, 'calls', (select count(*) from public.call_logs c where c."employeeId" = p_employee and c.created >= d at time zone 'Asia/Kolkata' and c.created < (d + interval '1 day') at time zone 'Asia/Kolkata')) order by d) from generate_series(greatest(p_from, p_to - 30)::timestamp, p_to::timestamp, interval '1 day') d),
    'calls', coalesce((select jsonb_agg(x) from (select c.id, c.created as at, coalesce(nullif(c."clientName", ''), 'Unnamed lead') as client, c.disposition as result, coalesce(c."durationSeconds", 0) as seconds, public.hide_numbers(coalesce(c."callNotes", '')) as note
      from public.call_logs c where c."employeeId" = p_employee and c.created >= a and c.created < b order by c.created desc limit 500) x), '[]'));
end $$;

-- Password requests: an admin checks who is asking before the link goes out ----------------------------
create table public.password_requests (id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(id) on delete cascade, email text not null, name text not null, role text not null default '',
  status text not null default 'Pending' check (status in ('Pending','Approved','Declined')), created_at timestamptz not null default now(), decided_at timestamptz, decided_by_name text, reason text);
create unique index password_requests_one_waiting on public.password_requests (user_id) where status = 'Pending';
alter table public.password_requests enable row level security;
revoke all on public.password_requests from public, anon, authenticated;
grant select on public.password_requests to authenticated;
grant select, update on public.password_requests to service_role;
create policy password_requests_read on public.password_requests for select to authenticated using ((select public.acts_as('admin')));
-- The answer is the same for every address, so it never tells anyone who has an account.
create function public.ask_password_reset(p_email text)
returns void language sql security definer set search_path = '' as $$
  insert into public.password_requests(user_id, email, name, role)
    select p.id, u.email, coalesce(e.name, nullif(p.display_name, ''), u.email), coalesce((select r.role::text from public.user_roles r where r.user_id = p.id order by r.role limit 1), '')
    from auth.users u join public.profiles p on p.id = u.id left join public.employees e on e.id = p.employee_id
    where lower(u.email) = lower(btrim(p_email)) and p.access_disabled_at is null and u.email not like '%.invalid' on conflict do nothing;
$$;
create function public.decide_password_request(p_id uuid, p_approve boolean, p_reason text default '')
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_decider('Only an admin can decide password requests.', 'admin', 'super_admin');
  update public.password_requests set status = case when p_approve is true then 'Approved' else 'Declined' end, reason = case when p_approve is true then null else public.require_reason(p_reason) end, decided_at = now(), decided_by_name = public.onboarding_actor_name()
    where id = p_id and status = 'Pending' and user_id <> auth.uid();
  if not found then raise exception 'This request was already decided, or it is your own.'; end if;
end $$;

-- Staff profile: filled in once, then changed through HR -------------------------------------------
create table public.employee_profiles (employee_id text primary key references public.employees(id) on delete cascade, father_name text not null default '', personal_email text not null default '', blood_group text not null default '', address text not null default '', city text not null default '', state text not null default '', pincode text not null default '',
  emergency_name text not null default '', emergency_relation text not null default '', emergency_phone text not null default '', qualification text not null default '', institute text not null default '', passed_year text not null default '',
  aadhaar_last4 text not null default '', pan_last4 text not null default '', aadhaar_path text not null default '', pan_path text not null default '', locked boolean not null default false, submitted_at timestamptz, change_note text, change_asked_at timestamptz, updated_by_name text not null default '', updated_at timestamptz not null default now());
alter table public.employee_profiles enable row level security;
revoke all on public.employee_profiles from public, anon, authenticated;
grant select on public.employee_profiles to authenticated;
create policy employee_profiles_read on public.employee_profiles for select to authenticated using ((select public.portal_access_active()) and (employee_id = (select public.current_employee_id()) or (select public.acts_as('hr'))));
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('staff-documents', 'staff-documents', false, 5242880, array['application/pdf','image/jpeg','image/png']) on conflict (id) do nothing;
create function public.can_read_staff_file(object_name text)
returns boolean language sql stable security definer set search_path = '' as $$ select public.portal_access_active() and (split_part(object_name, '/', 1) = public.current_employee_id() or public.acts_as('hr')); $$;
create function public.can_add_staff_file(object_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.portal_access_active() and split_part(object_name, '/', 2) in ('aadhaar','pan') and exists (select 1 from public.employees where id = split_part(object_name, '/', 1))
    and (public.holds_role('hr','admin') or (split_part(object_name, '/', 1) = public.current_employee_id() and not exists (select 1 from public.employee_profiles where employee_id = public.current_employee_id() and locked)));
$$;
create policy staff_documents_read on storage.objects for select to authenticated using (bucket_id = 'staff-documents' and public.can_read_staff_file(name));
create policy staff_documents_add on storage.objects for insert to authenticated with check (bucket_id = 'staff-documents' and public.can_add_staff_file(name));
create function public.save_staff_profile(p_employee text, p_details jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare v public.employee_profiles%rowtype; own boolean := p_employee is not distinct from public.current_employee_id(); office boolean := public.holds_role('hr','admin'); k text;
begin
  if not public.portal_access_active() or p_employee is null or not (own or office) then raise exception 'You can only change your own profile.' using errcode = '42501'; end if;
  perform 1 from public.employees where id = p_employee for update; if not found then raise exception 'This employee no longer exists.'; end if;
  select * into v from public.employee_profiles where employee_id = p_employee;
  if coalesce(v.locked, false) and not office then raise exception 'Your profile is saved. Ask HR to change it.' using errcode = '42501'; end if;
  foreach k in array array['father_name','personal_email','blood_group','address','city','state','pincode','emergency_name','emergency_relation','emergency_phone','qualification','institute','passed_year','aadhaar_last4','pan_last4','aadhaar_path','pan_path'] loop
    v := jsonb_populate_record(v, jsonb_build_object(k, left(btrim(coalesce(p_details ->> k, '')), 300)));
    if k not in ('father_name','personal_email','blood_group') and to_jsonb(v) ->> k = '' then raise exception 'Fill in every field marked with a star.'; end if;
  end loop;
  v.pan_last4 := upper(v.pan_last4); v.emergency_phone := public.lead_phone_key(v.emergency_phone);
  if v.pincode !~ '^[1-9][0-9]{5}$' then raise exception 'Enter a 6-digit PIN code.'; end if;
  if v.emergency_phone !~ '^[6-9][0-9]{9}$' then raise exception 'Enter a valid 10-digit emergency number.'; end if;
  if v.personal_email <> '' and v.personal_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid personal email.'; end if;
  if v.passed_year !~ '^(19|20)[0-9]{2}$' then raise exception 'Enter the year of passing.'; end if;
  if v.aadhaar_last4 !~ '^[0-9]{4}$' then raise exception 'Enter only the last 4 digits of the Aadhaar number.'; end if;
  if v.pan_last4 !~ '^[0-9]{3}[A-Z]$' then raise exception 'Enter only the last 4 characters of the PAN, such as 234F.'; end if;
  foreach k in array array[v.aadhaar_path, v.pan_path] loop
    if split_part(k, '/', 1) <> p_employee or not exists (select 1 from storage.objects where bucket_id = 'staff-documents' and name = k) then raise exception 'Add both the Aadhaar and PAN card files.'; end if;
  end loop;
  v.employee_id := p_employee; v.locked := true; v.submitted_at := coalesce(v.submitted_at, now()); v.change_note := null; v.change_asked_at := null; v.updated_by_name := public.onboarding_actor_name(); v.updated_at := now();
  delete from public.employee_profiles where employee_id = p_employee; insert into public.employee_profiles select v.*;
  insert into public.audit_logs(actor_id, action, entity_type, entity_id) values (auth.uid(), 'profile.saved', 'employee_profiles', p_employee);
end $$;
create function public.ask_profile_change(p_note text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.employee_profiles set change_note = public.require_reason(p_note), change_asked_at = now() where employee_id = public.current_employee_id() and locked and public.portal_access_active();
  if not found then raise exception 'Fill in your profile first.'; end if;
end $$;
-- HR either opens the profile once more or closes the request.
create function public.answer_profile_change(p_employee text, p_open boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_decider('Only HR can decide this.', 'hr', 'admin');
  update public.employee_profiles set locked = not coalesce(p_open, false), change_note = null, change_asked_at = null where employee_id = p_employee and locked;
  if not found then raise exception 'This profile is already open for changes.'; end if;
  insert into public.audit_logs(actor_id, action, entity_type, entity_id, after_data) values (auth.uid(), 'profile.change_answered', 'employee_profiles', p_employee, jsonb_build_object('opened', p_open));
end $$;
create function public.open_staff_document(p_employee text, p_kind text)
returns text language plpgsql security definer set search_path = '' as $$
declare found_path text;
begin
  if p_employee is distinct from public.current_employee_id() then perform public.require_role('Only HR can open this document.', 'hr'); end if;
  if not public.portal_access_active() then raise exception 'Your CRM access is not active.' using errcode = '42501'; end if;
  select case p_kind when 'aadhaar' then aadhaar_path when 'pan' then pan_path end into found_path from public.employee_profiles where employee_id = p_employee;
  if coalesce(found_path, '') = '' then raise exception 'No document has been added.'; end if;
  insert into public.audit_logs(actor_id, action, entity_type, entity_id, after_data) values (auth.uid(), 'document.opened', 'employee_profiles', p_employee, jsonb_build_object('kind', p_kind));
  return found_path;
end $$;

-- Salary advances ---------------------------------------------------------------------------
create table public.salary_advances (id uuid primary key default gen_random_uuid(), employee_id text not null references public.employees(id), employee_name text not null, amount numeric(12,2) not null check (amount > 0), monthly numeric(12,2) not null check (monthly > 0 and monthly <= amount), paid_on date not null, reason text not null, added_by_name text not null, created_at timestamptz not null default now());
create index salary_advances_employee on public.salary_advances (employee_id, paid_on);
alter table public.salary_advances enable row level security;
revoke all on public.salary_advances from public, anon, authenticated;
alter table public.payroll_items drop column net;
alter table public.payroll_items add column advance numeric not null default 0 check (advance >= 0);
alter table public.payroll_items add column net numeric generated always as (gross + additions - deductions - advance) stored, add constraint payroll_items_net_not_negative check (gross + additions - deductions - advance >= 0);
create function public.advance_left(p_employee text, p_except uuid default null)
returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce((select sum(amount) from public.salary_advances where employee_id = p_employee), 0) - coalesce((select sum(advance) from public.payroll_items where employee_id = p_employee and id is distinct from p_except), 0);
$$;
-- This month's recovery: the agreed amount of every advance that is not paid back yet, oldest first.
create function public.advance_due(p_employee text)
returns numeric language sql stable security definer set search_path = '' as $$
  with back as (select coalesce(sum(advance), 0) n from public.payroll_items where employee_id = p_employee),
    owed as (select a.monthly, greatest(0, least(a.amount, sum(a.amount) over (order by a.paid_on, a.created_at, a.id) - back.n)) as rest from public.salary_advances a, back where a.employee_id = p_employee)
  select coalesce(sum(least(monthly, rest)), 0) from owed;
$$;
create function public.save_advance(p_employee text, p_amount numeric, p_paid_on date, p_monthly numeric, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare n text;
begin
  perform public.require_decider('Only HR can record an advance.', 'hr', 'admin');
  select name into n from public.employees where id = p_employee and coalesce(status, '') <> 'Inactive' for update;
  if not found then raise exception 'Choose an employee.'; end if;
  if p_amount is null or p_amount <= 0 or p_amount >= 10000000 then raise exception 'Enter the advance amount.'; end if;
  if p_monthly is null or p_monthly <= 0 or p_monthly > p_amount then raise exception 'The monthly recovery must be between 1 and the advance amount.'; end if;
  if p_paid_on is null or p_paid_on > (now() at time zone 'Asia/Kolkata')::date then raise exception 'Choose the day it was paid, not later than today.'; end if;
  insert into public.salary_advances(employee_id, employee_name, amount, monthly, paid_on, reason, added_by_name) values (p_employee, n, p_amount, p_monthly, p_paid_on, public.require_reason(p_reason), public.onboarding_actor_name());
  insert into public.audit_logs(actor_id, action, entity_type, entity_id, after_data) values (auth.uid(), 'advance.recorded', 'salary_advances', p_employee, jsonb_build_object('amount', p_amount));
end $$;
create function public.remove_advance(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare a public.salary_advances%rowtype;
begin
  perform public.require_decider('Only HR can remove an advance.', 'hr', 'admin');
  select * into a from public.salary_advances where id = p_id for update;
  if not found then raise exception 'This advance was already removed.'; end if;
  if public.advance_left(a.employee_id) < a.amount then raise exception 'Part of this advance was already recovered from salary, so it is kept.'; end if;
  delete from public.salary_advances where id = p_id;
  insert into public.audit_logs(actor_id, action, entity_type, entity_id, before_data, after_data) values (auth.uid(), 'advance.removed', 'salary_advances', p_id::text, to_jsonb(a), jsonb_build_object('reason', public.require_reason(p_reason)));
end $$;
-- A manager sees advances and whether salary is pending, for their own teams and without the salary amount.
create function public.advance_board()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare office boolean := public.acts_as('hr');
begin
  perform public.require_role('Your role cannot see salary advances.', 'hr', 'manager');
  return (with staff as materialized (select * from public.visible_staff() v where office or v.employee_id is distinct from public.current_employee_id()),
    rows as (select s.employee_id as id, s.name, s.team, (select coalesce(sum(a.amount), 0) from public.salary_advances a where a.employee_id = s.employee_id) as given,
        (select coalesce(sum(p.advance), 0) from public.payroll_items p where p.employee_id = s.employee_id and p.status = 'Paid') as recovered, public.advance_left(s.employee_id) as rest, public.advance_due(s.employee_id) as monthly,
        (select coalesce(jsonb_agg(p.month order by p.month), '[]') from public.payroll_items p where p.employee_id = s.employee_id and p.status <> 'Paid') as unpaid, (select coalesce(sum(p.net), 0) from public.payroll_items p where p.employee_id = s.employee_id and p.status <> 'Paid') as salary from staff s)
    select jsonb_build_object('people', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'team', team, 'given', given, 'recovered', recovered, 'left', given - recovered, 'monthly', monthly, 'unpaid', unpaid, 'salary', case when office then salary end) order by name) from rows where given > 0 or jsonb_array_length(unpaid) > 0), '[]'),
      'advances', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'employee', a.employee_id, 'name', a.employee_name, 'amount', a.amount, 'monthly', a.monthly, 'paidOn', a.paid_on, 'reason', a.reason, 'by', a.added_by_name) order by a.paid_on desc, a.created_at desc) from public.salary_advances a where a.employee_id in (select employee_id from staff)), '[]')));
end $$;
select pg_temp.edit('prepare_payroll(date)', 'get diagnostics n = row_count; return n;', $a$get diagnostics n = row_count;
  update public.payroll_items p set advance = least(public.advance_due(p.employee_id), p.gross + p.additions - p.deductions) where p.month = m and p.status = 'Draft' and p.advance = 0 and p.prepared_by <> '' and public.advance_due(p.employee_id) > 0 and n > 0;
  return n;$a$);
drop function public.update_payroll_item(uuid, numeric, numeric, numeric, text);
create function public.update_payroll_item(p_id uuid, p_gross numeric, p_additions numeric, p_deductions numeric, p_note text, p_advance numeric default 0)
returns void language plpgsql security definer set search_path = '' as $$
declare who text;
begin
  perform public.require_role('Only HR can prepare payroll.', 'hr');
  select employee_id into who from public.payroll_items where id = p_id and status = 'Draft' for update;
  if not found then raise exception 'This salary was already sent to Finance.'; end if;
  if p_gross is null or p_additions is null or p_deductions is null or p_advance is null or least(p_gross, p_additions, p_deductions, p_advance) < 0 or p_gross + p_additions - p_deductions - p_advance < 0 then raise exception 'Deductions and advance recovery cannot be more than the salary.'; end if;
  if p_advance > public.advance_left(who, p_id) then raise exception 'Only % of the advance is left to recover.', public.advance_left(who, p_id); end if;
  update public.payroll_items set gross = p_gross, additions = p_additions, deductions = p_deductions, advance = p_advance, note = left(coalesce(p_note, ''), 500) where id = p_id;
end $$;

-- Team chat ---------------------------------------------------------------------------------
create function public.can_chat(p_team uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.portal_access_active() and exists (select 1 from public.teams t where t.id = p_team and (auth.uid() in (t.manager_user_id, t.senior_user_id, t.leader_user_id) or exists (select 1 from public.team_members m where m.team_id = t.id and m.user_id = auth.uid())));
$$;
create table public.team_messages (id bigint generated always as identity primary key, team_id uuid not null references public.teams(id) on delete cascade, user_id uuid not null references public.profiles(id) on delete cascade, name text not null, role text not null, body text not null check (length(body) between 1 and 1000), announcement boolean not null default false, created_at timestamptz not null default now());
create index team_messages_team on public.team_messages (team_id, id desc);
create table public.team_message_reads (team_id uuid not null references public.teams(id) on delete cascade, user_id uuid not null references public.profiles(id) on delete cascade, last_id bigint not null, primary key (team_id, user_id));
alter table public.team_messages enable row level security;
revoke all on public.team_messages from public, anon, authenticated;
grant select on public.team_messages to authenticated;
create policy team_messages_read on public.team_messages for select to authenticated using (public.can_chat(team_id));
alter publication supabase_realtime add table public.team_messages;
create function public.send_team_message(p_team uuid, p_body text)
returns void language plpgsql security definer set search_path = '' as $$
declare words text := btrim(coalesce(p_body, '')); new_id bigint;
begin
  if not public.can_chat(p_team) then raise exception 'You are not in this team.' using errcode = '42501'; end if;
  if length(words) not between 1 and 1000 then raise exception 'Write a message of up to 1,000 characters.'; end if;
  if words ~ '(^|[^0-9.])(\+?91[\s-]?|0)?[6-9]([\s-]?[0-9]){9}($|[^0-9])' then raise exception 'Client numbers cannot be shared in the chat.'; end if;
  insert into public.team_messages(team_id, user_id, name, role, body) values (p_team, auth.uid(), public.onboarding_actor_name(), coalesce((select r.role::text from public.user_roles r where r.user_id = auth.uid() order by r.role limit 1), ''), words) returning id into new_id;
  insert into public.team_message_reads values (p_team, auth.uid(), new_id) on conflict (team_id, user_id) do update set last_id = excluded.last_id;
end $$;
-- One message to every team the sender manages.
create function public.announce_to_teams(p_body text)
returns integer language plpgsql security definer set search_path = '' as $$
declare t uuid; n integer := 0;
begin
  for t in select x.id from public.teams x where auth.uid() in (x.manager_user_id, x.senior_user_id) loop
    perform public.send_team_message(t, p_body); n := n + 1;
    update public.team_messages set announcement = true where id = (select max(id) from public.team_messages where team_id = t and user_id = auth.uid());
  end loop;
  if n = 0 then raise exception 'You do not manage a team.' using errcode = '42501'; end if;
  return n;
end $$;
create function public.read_team_chat(p_team uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_chat(p_team) then return; end if;
  insert into public.team_message_reads select p_team, auth.uid(), coalesce(max(id), 0) from public.team_messages where team_id = p_team on conflict (team_id, user_id) do update set last_id = excluded.last_id;
end $$;
create function public.my_chats()
returns table (id uuid, name text, people integer, unread integer, last_name text, last_body text, last_at timestamptz, leads boolean, members jsonb) language sql stable security definer set search_path = '' as $$
  select t.id, t.name, (select count(distinct u)::int from (select m.user_id u from public.team_members m where m.team_id = t.id union select unnest(array[t.manager_user_id, t.senior_user_id, t.leader_user_id])) x where u is not null),
    (select count(*)::int from public.team_messages g where g.team_id = t.id and g.user_id <> auth.uid() and g.id > coalesce((select r.last_id from public.team_message_reads r where r.team_id = t.id and r.user_id = auth.uid()), 0)), l.name, l.body, l.created_at, coalesce(auth.uid() in (t.manager_user_id, t.senior_user_id), false),
    (select coalesce(jsonb_agg(jsonb_build_object('name', x.name, 'part', x.part) order by x.place, x.name), '[]') from (select distinct on (p.id) coalesce(e.name, p.display_name) as name, w.part, w.place from (
      select t.manager_user_id as id, 'Manager' as part, 1 as place union all select t.senior_user_id, 'Senior team leader', 2 union all select t.leader_user_id, 'Team leader', 3 union all select m.user_id, 'BDE / RM', 4 from public.team_members m where m.team_id = t.id) w
      join public.profiles p on p.id = w.id left join public.employees e on e.id = p.employee_id order by p.id, w.place) x)
  from public.teams t left join lateral (select * from public.team_messages g where g.team_id = t.id order by g.id desc limit 1) l on true where public.can_chat(t.id) order by l.created_at desc nulls last, t.name;
$$;

-- Notepad: nobody but the writer can open a note -----------------------------------------------------
create table public.staff_notes (id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade, title text not null default '' check (length(title) <= 120), body text not null default '' check (length(body) <= 5000), colour text not null default 'yellow' check (colour in ('yellow','blue','green','pink','grey')),
  pinned boolean not null default false, remind_at timestamptz, done_at timestamptz, updated_at timestamptz not null default now(), check (title <> '' or body <> ''));
create index staff_notes_user on public.staff_notes (user_id, updated_at desc);
alter table public.staff_notes enable row level security;
revoke all on public.staff_notes from public, anon, authenticated;
grant select, insert, update, delete on public.staff_notes to authenticated;
create policy staff_notes_own on public.staff_notes for all to authenticated using (user_id = (select auth.uid()) and (select public.portal_access_active())) with check (user_id = (select auth.uid()) and (select public.portal_access_active()));

-- Complaints: callers pass on what their client reported and follow the answer -------------------------------
alter table public.complaints add column case_id uuid references public.onboarding_cases(id) on delete set null, add column raised_by uuid references public.profiles(id) on delete set null;
create policy complaints_of_my_clients on public.complaints for select to authenticated using (public.portal_access_active() and (raised_by = (select auth.uid()) or (case_id is not null and public.can_view_case(case_id))));
create function public.raise_complaint(p_case uuid, p_subject text, p_details text)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.onboarding_cases%rowtype;
begin
  if not public.holds_role('employee', 'team_lead') or not public.can_view_case(p_case) then raise exception 'You can only raise a complaint for your own clients.' using errcode = '42501'; end if;
  if length(btrim(coalesce(p_subject, ''))) not between 3 and 150 or length(btrim(coalesce(p_details, ''))) < 5 then raise exception 'Say what it is about and what happened.'; end if;
  select * into c from public.onboarding_cases where id = p_case;
  insert into public.complaints(client_name, phone, subject, details, created_by, case_id, raised_by) values (c.client_name, c.phone, btrim(p_subject), left(btrim(p_details), 5000), public.onboarding_actor_name(), c.id, auth.uid());
end $$;

-- Rules and regulations ------------------------------------------------------------------------
create table public.company_rules (id uuid primary key default gen_random_uuid(), title text not null check (length(title) between 3 and 150), body text not null check (length(body) between 5 and 5000), position integer not null default 100, changed_at timestamptz not null default now(), changed_by_name text not null, removed_at timestamptz);
create table public.company_rule_reads (rule_id uuid not null references public.company_rules(id) on delete cascade, user_id uuid not null references public.profiles(id) on delete cascade, read_at timestamptz not null default now(), primary key (rule_id, user_id));
alter table public.company_rules enable row level security;
revoke all on public.company_rules from public, anon, authenticated;
create function public.unread_rules(p_user uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.company_rules c where c.removed_at is null and not exists (select 1 from public.company_rule_reads r where r.rule_id = c.id and r.user_id = p_user and r.read_at >= c.changed_at);
$$;
create function public.rules_board()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_role('Your role cannot open the rules.', 'admin', 'team_lead', 'employee');
  return jsonb_build_object('rules', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'title', c.title, 'body', c.body, 'position', c.position, 'changed', c.changed_at, 'by', c.changed_by_name, 'read', exists (select 1 from public.company_rule_reads r where r.rule_id = c.id and r.user_id = auth.uid() and r.read_at >= c.changed_at)) order by c.position, c.changed_at) from public.company_rules c where c.removed_at is null), '[]'),
    'readers', case when public.acts_as('admin') then coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(e.name, p.display_name), 'role', r.role, 'unread', public.unread_rules(p.id)) order by e.name) from public.profiles p join public.user_roles r on r.user_id = p.id left join public.employees e on e.id = p.employee_id where p.access_disabled_at is null and r.role in ('employee','team_lead','senior_team_lead')), '[]') end);
end $$;
create function public.save_rule(p_id uuid, p_title text, p_body text, p_position integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_decider('Only an admin can change the rules.', 'admin');
  if length(btrim(coalesce(p_title, ''))) not between 3 and 150 then raise exception 'Enter a short title.'; end if;
  if length(btrim(coalesce(p_body, ''))) not between 5 and 5000 then raise exception 'Write the rule, up to 5,000 characters.'; end if;
  if p_id is null then insert into public.company_rules(title, body, position, changed_by_name) values (btrim(p_title), btrim(p_body), coalesce(p_position, 100), public.onboarding_actor_name());
  else
    update public.company_rules set changed_at = case when title <> btrim(p_title) or body <> btrim(p_body) then now() else changed_at end, title = btrim(p_title), body = btrim(p_body), position = coalesce(p_position, 100), changed_by_name = public.onboarding_actor_name() where id = p_id and removed_at is null;
    if not found then raise exception 'This rule was already removed.'; end if;
  end if;
end $$;
create function public.remove_rule(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin perform public.require_decider('Only an admin can change the rules.', 'admin'); update public.company_rules set removed_at = now(), changed_by_name = public.onboarding_actor_name() where id = p_id; end $$;
create function public.confirm_rules()
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.holds_role('employee','team_lead') then raise exception 'Only callers and team leaders confirm the rules.' using errcode = '42501'; end if;
  insert into public.company_rule_reads(rule_id, user_id) select id, auth.uid() from public.company_rules where removed_at is null on conflict (rule_id, user_id) do update set read_at = now();
end $$;

-- Thoughts for many days at once. Days that already have one are left alone. ----------------------------
create function public.save_thoughts(p_items jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer; bad integer;
begin
  perform public.require_role('Only Admin, HR or a Manager can change the thought for the day.', 'admin', 'hr', 'manager');
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 120 then raise exception 'Add between 1 and 120 thoughts at a time.'; end if;
  select min(i) into bad from jsonb_array_elements(p_items) with ordinality x(v, i) where length(btrim(coalesce(v ->> 'body', ''))) not between 5 and 280;
  if bad is not null then raise exception 'Thought % must be between 5 and 280 characters.', bad; end if;
  if exists (select 1 from jsonb_array_elements(p_items) v where (v ->> 'day')::date is null or (v ->> 'day')::date not between (now() at time zone 'Asia/Kolkata')::date and (now() at time zone 'Asia/Kolkata')::date + 400) then raise exception 'Choose today or a later day.'; end if;
  insert into public.daily_thoughts(day, body, author, added_by) select (v ->> 'day')::date, btrim(v ->> 'body'), left(btrim(coalesce(v ->> 'author', '')), 80), public.onboarding_actor_name() from jsonb_array_elements(p_items) v on conflict (day) do nothing;
  get diagnostics n = row_count; return n;
end $$;

-- Figures on the menu ----------------------------------------------------------------------------
select pg_temp.edit('desk_counts()', $a$from public.leads where id not like 'lead-pool-gen-%' and ($a$, $a$from public.leads where id not like 'lead-pool-gen-%' and crm_status <> 'Do not call' and ($a$,
  $a$return jsonb_build_object('orders', o,$a$, $a$return jsonb_build_object('chat', (select coalesce(sum(unread), 0) from public.my_chats()), 'rules', case when public.holds_role('employee','team_lead') then public.unread_rules(auth.uid()) else 0 end,
    'passwords', case when public.acts_as('admin') then (select count(*) from public.password_requests where status = 'Pending' and user_id <> auth.uid()) else 0 end,
    'profiles', case when public.holds_role('hr','admin') then (select count(*) from public.employee_profiles where change_note is not null) else 0 end, 'orders', o,$a$);

do $$ declare t text; f record;
begin
  foreach t in array array['employee_profiles','salary_advances','team_messages','company_rules'] loop
    execute format('create trigger super_admin_only_views before insert or update or delete on public.%I for each statement execute function public.super_admin_only_views()', t);
  end loop;
  -- Reached only through the functions above.
  foreach t in array array['staff_presence','team_message_reads','company_rule_reads'] loop
    execute format('alter table public.%I enable row level security', t); execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('save_staff_team','stop_calls_to','keep_do_not_call','allow_calls','follow_up_at','my_follow_ups','move_follow_up','i_am_here','team_presence','calling_report','person_report','ask_password_reset','decide_password_request',
    'can_read_staff_file','can_add_staff_file','save_staff_profile','ask_profile_change','answer_profile_change','open_staff_document','advance_left','advance_due','save_advance','remove_advance','advance_board','update_payroll_item','can_chat','send_team_message','announce_to_teams','raise_complaint','read_team_chat','my_chats','unread_rules','rules_board','save_rule','remove_rule','confirm_rules','save_thoughts') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.proname not in ('stop_calls_to','keep_do_not_call','follow_up_at','advance_left','advance_due','unread_rules') then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;
grant execute on function public.ask_password_reset(text) to anon;
drop function pg_temp.edit(text, text[]);
notify pgrst, 'reload schema';
commit;
