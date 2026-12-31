-- Teams built from the employee directory, Compliance work done by Finance, approvals kept with the
-- responsible roles, full editing for the super admin, and shared research calls beside the market.
begin;

-- Compliance becomes part of Finance ---------------------------------------------
do $$ declare f record; src text;
begin
  for f in select p.oid from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and p.prosrc ilike '%compliance%' loop
    src := pg_get_functiondef(f.oid);
    src := regexp_replace(src, $q$'finance',\s*'compliance'$q$, $q$'finance'$q$, 'g');
    src := replace(replace(src, $q$'compliance'$q$, $q$'finance'$q$), 'Compliance', 'Finance');
    execute src;
  end loop;
  if exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and p.prosrc ilike '%compliance%') then
    raise exception 'A function still names Compliance'; end if;
end $$;
do $$ declare p record; swap text;
begin
  for p in select tablename, policyname, cmd, qual, with_check from pg_policies where schemaname = 'public' and coalesce(qual, '') || coalesce(with_check, '') ilike '%compliance%' loop
    -- The audit log stays with administrators. Everything else Compliance could open is now open to Finance.
    swap := case when p.tablename = 'audit_logs' or p.qual ilike '%finance%' then '' else 'finance' end;
    p.qual := case when swap = '' then regexp_replace(p.qual, $q$,\s*'compliance'::(public\.)?app_role$q$, '', 'g') else replace(p.qual, 'compliance', swap) end;
    p.with_check := replace(p.with_check, 'compliance', 'finance');
    execute format('alter policy %I on public.%I', p.policyname, p.tablename) || coalesce(' using (' || p.qual || ')', '') || coalesce(' with check (' || p.with_check || ')', '');
  end loop;
end $$;
insert into public.user_roles(user_id, role, granted_by) select user_id, 'finance', granted_by from public.user_roles where role = 'compliance' on conflict do nothing;
delete from public.user_roles where role = 'compliance';
update public.employees set role = 'finance' where lower(btrim(role)) = 'compliance';
alter table public.user_roles add constraint compliance_role_retired check (role <> 'compliance');

-- Approvals ------------------------------------------------------------------------
-- acts_as() always lets the super admin in. This one does not, so approvals stay with the responsible role.
create function public.holds_role(variadic roles text[])
returns boolean language sql stable security definer set search_path = '' as $$
  select public.portal_access_active() and public.has_role(roles::public.app_role[]);
$$;
create function public.require_decider(message text, variadic roles text[])
returns void language plpgsql stable security definer set search_path = '' as $$
begin if not public.holds_role(variadic roles) then raise exception '%', message using errcode = '42501'; end if; end $$;
do $$ declare name text; src text;
begin
  foreach name in array array['review_onboarding_payment(uuid,text,text)','review_kyc(uuid,boolean,text,text,text)','decide_expense(uuid,boolean,text)','decide_lead_request(uuid,boolean,integer,text)'] loop
    src := pg_get_functiondef(('public.' || name)::regprocedure);
    if position('public.require_role(' in src) = 0 then raise exception 'Unexpected definition of %', name; end if;
    execute replace(src, 'public.require_role(', 'public.require_decider(');
  end loop;
  src := pg_get_functiondef('public.review_new_client(uuid,boolean,text)'::regprocedure);
  if position('not public.is_admin()' in src) = 0 then raise exception 'Unexpected definition of review_new_client'; end if;
  execute replace(src, 'not public.is_admin()', $q$not public.holds_role('admin')$q$);
end $$;

-- Leave: a manager or HR decides for staff, Admin for managers and HR, and HR for Admin.
create function public.can_decide_leave(p_employee text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare held text[] := array(select r.role::text from public.user_roles r join public.profiles p on p.id = r.user_id where p.employee_id = p_employee);
begin
  if p_employee is null or p_employee is not distinct from public.current_employee_id() then return false; end if;
  if held && array['admin','super_admin'] then return public.holds_role('hr'); end if;
  if held && array['hr','senior_hr','manager'] then return public.holds_role('admin'); end if;
  return public.holds_role('hr') or (public.holds_role('manager') and p_employee in (select employee_id from public.visible_staff()));
end $$;
create function public.leave_to_decide()
returns setof text language sql stable security definer set search_path = '' as $$
  select id from public.leaves where status = 'Pending' and public.can_decide_leave("employeeId");
$$;
create or replace function public.decide_leave(p_id text, p_approve boolean, p_reason text default '')
returns void language plpgsql security definer set search_path = '' as $$
declare v public.leaves%rowtype;
begin
  select * into v from public.leaves where id = p_id for update;
  if not found or not public.can_decide_leave(v."employeeId") then raise exception 'You cannot decide this leave request.' using errcode = '42501'; end if;
  if v.status <> 'Pending' then raise exception 'This request was already decided.'; end if;
  update public.leaves set status = case when p_approve is true then 'Approved' else 'Declined' end, "approvedBy" = public.onboarding_actor_name(),
    "managerNote" = case when p_approve is true then coalesce(p_reason, '') else public.require_reason(p_reason) end, updated = now() where id = p_id;
end $$;
drop policy if exists leaves_update_approver on public.leaves;
do $$ declare src text := pg_get_functiondef('public.desk_counts()'::regprocedure);
  mark text := $q$'leave', case when public.acts_as('hr','manager') then (select count(*) from public.leaves where status = 'Pending' and "employeeId" = any(staff)) else 0 end$q$;
begin
  if position(mark in src) = 0 then raise exception 'Unexpected definition of desk_counts'; end if;
  execute replace(src, mark, $q$'leave', case when public.holds_role('super_admin') then (select count(*) from public.leaves where status = 'Pending') when public.holds_role('hr','manager','admin') then (select count(*) from public.leave_to_decide()) else 0 end$q$);
end $$;

-- Teams ------------------------------------------------------------------------------
create function public.team_board()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare wide boolean := public.acts_as('admin','hr'); me text := public.current_employee_id();
begin
  perform public.require_role('Only Admin, HR or a manager can set up teams.', 'admin', 'hr', 'manager');
  return (with staff as materialized (
      select e.id, coalesce(nullif(btrim(e.name), ''), e.email, 'Employee') as name, e.email, e.department, e."managerId" as reports_to, p.id as account, p.access_disabled_at is null as open, r.role,
        coalesce(r.role, public.employee_invitation_role(e.role)) as kind, coalesce(s.languages, '{}') as languages, m.team_id
      from public.employees e left join public.profiles p on p.employee_id = e.id left join public.agent_lead_settings s on s.employee_id = e.id
      left join lateral (select case when bool_or(u.role in ('super_admin','admin','hr','senior_hr','finance','research')) then 'office' when bool_or(u.role = 'manager') then 'manager' when bool_or(u.role = 'team_lead') then 'team_lead' when bool_or(u.role = 'employee') then 'employee' end as role from public.user_roles u where u.user_id = p.id) r on true
      left join lateral (select coalesce((select t.id from public.teams t where t.leader_user_id = p.id limit 1), (select x.team_id from public.team_members x where x.user_id = p.id order by x.created_at limit 1)) as team_id) m on true
      where coalesce(e.status, '') <> 'Inactive'),
    seen as (select t.*, mp.employee_id as manager_id, lp.employee_id as leader_id from public.teams t left join public.profiles mp on mp.id = t.manager_user_id left join public.profiles lp on lp.id = t.leader_user_id where wide or t.manager_user_id = auth.uid()),
    held as (select "assignedToId" as id, count(*) as n from public.leads where crm_status = 'New' and coalesce("assignedToId", '') <> '' and "isTeamPool" is not true group by 1)
    select jsonb_build_object('me', me, 'wide', wide,
      'teams', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'manager', manager_id, 'leader', leader_id, 'since', created_at) order by lower(name)) from seen), '[]'),
      'managers', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by name) from staff where role = 'manager' and open and (wide or id = me)), '[]'),
      'people', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'kind', s.kind, 'department', s.department, 'languages', s.languages, 'login', s.account is not null, 'team', s.team_id, 'uncalled', coalesce(h.n, 0)) order by s.name)
        from staff s left join held h on h.id = s.id where s.kind in ('employee','team_lead') and (s.account is null or s.open)
          and (wide or s.team_id in (select id from seen) or (s.team_id is null and (coalesce(s.reports_to, '') in ('', me) or s.reports_to in (select leader_id from seen))))), '[]')));
end $$;

-- Creates a team, or changes one. The members given are the whole team, so leaving someone out frees them.
create function public.save_staff_team(p_id uuid, p_name text, p_manager text, p_leader text, p_members text[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare wide boolean := public.acts_as('admin','hr'); me text := public.current_employee_id(); board jsonb; old public.teams%rowtype; boss uuid; leader uuid; leader_name text; old_leader text; new_id uuid; members text[]; was text[]; wrong text;
begin
  perform public.require_role('Only Admin, HR or a manager can set up teams.', 'admin', 'hr', 'manager');
  perform pg_advisory_xact_lock(417043, 1);
  p_name := btrim(coalesce(p_name, '')); members := array(select distinct x from unnest(coalesce(p_members, '{}')) x where x is not null and x is distinct from p_leader);
  if length(p_name) not between 2 and 80 then raise exception 'Enter a team name.'; end if;
  if cardinality(members) > 50 then raise exception 'A team can have up to 50 members.'; end if;
  if exists (select 1 from public.teams where lower(btrim(name)) = lower(p_name) and id is distinct from p_id) then raise exception 'A team with this name already exists.'; end if;
  if p_id is not null then
    select * into old from public.teams where id = p_id for update;
    if not found or not (wide or old.manager_user_id = auth.uid()) then raise exception 'Choose one of your own teams.' using errcode = '42501'; end if;
  end if;
  if not wide then p_manager := me; end if;
  board := public.team_board();
  select p.id into boss from public.profiles p where p.employee_id = p_manager and exists (select 1 from jsonb_array_elements(board -> 'managers') m where m ->> 'id' = p_manager);
  if boss is null then raise exception 'Choose the manager of this team.'; end if;
  select p.id, x ->> 'name' into leader, leader_name from jsonb_array_elements(board -> 'people') x join public.profiles p on p.employee_id = x ->> 'id' where x ->> 'id' = p_leader and x ->> 'kind' = 'team_lead';
  if leader is null then raise exception 'Choose a team leader who has a login.'; end if;
  if exists (select 1 from public.teams where leader_user_id = leader and id is distinct from p_id) then raise exception '% already leads another team.', leader_name; end if;
  select string_agg(w, ', ') into wrong from unnest(members) w where not exists (select 1 from jsonb_array_elements(board -> 'people') x where x ->> 'id' = w and x ->> 'kind' = 'employee' and (x ->> 'login')::boolean);
  if wrong is not null then raise exception 'Every member must be a BDE / RM with a login.'; end if;
  if p_id is null then insert into public.teams(name, manager_user_id, leader_user_id, created_by, updated_by) values (p_name, boss, leader, auth.uid(), auth.uid()) returning id into new_id;
  else
    new_id := p_id; was := array(select p.employee_id from public.team_members m join public.profiles p on p.id = m.user_id where m.team_id = p_id and p.employee_id is not null);
    select employee_id into old_leader from public.profiles where id = old.leader_user_id;
    update public.teams set name = p_name, manager_user_id = boss, leader_user_id = leader, updated_by = auth.uid(), updated_at = now() where id = p_id;
    delete from public.team_members where team_id = p_id;
    update public.employees set "managerId" = null where id = any(was || old_leader) and id <> all(members || p_leader);
    -- Leads still waiting in the team pool follow the team to its new leader.
    if old_leader is distinct from p_leader then update public.leads set "teamLeaderId" = p_leader, "teamLeaderName" = leader_name, "assignedToId" = p_leader, "assignedToName" = leader_name where "isTeamPool" is true and "teamLeaderId" = old_leader and crm_status = 'New'; end if;
  end if;
  delete from public.team_members m using public.profiles p where p.id = m.user_id and p.employee_id = any(members || p_leader);
  insert into public.team_members(team_id, user_id, created_by) select new_id, p.id, auth.uid() from public.profiles p where p.employee_id = any(members || p_leader);
  update public.employees set "managerId" = p_manager where id = p_leader;
  update public.employees set "managerId" = p_leader where id = any(members);
  insert into public.audit_logs(actor_id, action, entity_type, entity_id, before_data, after_data) values (auth.uid(), case when p_id is null then 'team.created' else 'team.changed' end, 'teams', new_id::text,
    case when p_id is not null then jsonb_build_object('name', old.name, 'leader', old_leader, 'members', was) end, jsonb_build_object('name', p_name, 'manager', p_manager, 'leader', p_leader, 'members', members));
  return new_id;
end $$;

create function public.delete_staff_team(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare t public.teams%rowtype; was text[];
begin
  perform public.require_role('Only Admin, HR or a manager can set up teams.', 'admin', 'hr', 'manager');
  perform pg_advisory_xact_lock(417043, 1);
  select * into t from public.teams where id = p_id for update;
  if not found or not (public.acts_as('admin','hr') or t.manager_user_id = auth.uid()) then raise exception 'Choose one of your own teams.' using errcode = '42501'; end if;
  if exists (select 1 from public.leads l join public.profiles p on p.employee_id = l."teamLeaderId" where p.id = t.leader_user_id and l."isTeamPool" is true and l.crm_status = 'New') then
    raise exception 'This team still has leads in its team pool. Give them out first.'; end if;
  was := array(select p.employee_id from public.profiles p where p.employee_id is not null and (p.id = t.leader_user_id or p.id in (select user_id from public.team_members where team_id = p_id)));
  update public.employees set "managerId" = null where id = any(was);
  delete from public.teams where id = p_id;
  insert into public.audit_logs(actor_id, action, entity_type, entity_id, before_data) values (auth.uid(), 'team.removed', 'teams', p_id::text, jsonb_build_object('name', t.name, 'members', was));
end $$;

-- Editing ------------------------------------------------------------------------------
create function public.update_lead(p_id text, p_name text, p_phone text, p_language text, p_city text, p_email text)
returns void language plpgsql security definer set search_path = '' as $$
declare key text := public.lead_phone_key(p_phone);
begin
  perform public.require_role('Only an admin can correct lead details.', 'admin');
  if length(btrim(coalesce(p_name, ''))) < 2 then raise exception 'Enter the lead''s name.'; end if;
  if key !~ '^[6-9][0-9]{9}$' then raise exception 'Enter a valid 10-digit mobile number.'; end if;
  if exists (select 1 from public.leads where public.lead_phone_key(phone) = key and id <> p_id and id not like 'lead-pool-gen-%') then raise exception 'This mobile number is already in the CRM.'; end if;
  update public.leads set "clientName" = btrim(p_name), phone = case when public.lead_phone_key(phone) = key then phone else key end, language = coalesce(public.canonical_lead_language(p_language), ''), city = btrim(coalesce(p_city, '')), email = btrim(coalesce(p_email, '')), updated = now() where id = p_id;
  if not found then raise exception 'This lead no longer exists.'; end if;
  insert into public.lead_events(lead_id, kind, actor_name) values (p_id, 'Details corrected', public.onboarding_actor_name());
end $$;

create function public.update_employee(p_id text, p_name text, p_email text, p_phone text, p_role text, p_department text, p_title text, p_join date)
returns void language plpgsql security definer set search_path = '' as $$
declare e public.employees%rowtype;
begin
  perform public.require_role('Only HR or Admin can change employee details.', 'hr', 'admin');
  select * into e from public.employees where id = p_id for update;
  if not found then raise exception 'This employee no longer exists.'; end if;
  if not public.acts_as('admin') and exists (select 1 from public.user_roles r join public.profiles p on p.id = r.user_id where p.employee_id = p_id and r.role in ('admin','super_admin')) then raise exception 'Only an admin can change this person.' using errcode = '42501'; end if;
  if length(btrim(coalesce(p_name, ''))) < 2 then raise exception 'Enter the employee''s name.'; end if;
  if p_join is null then raise exception 'Enter the joining date.'; end if;
  if exists (select 1 from public.profiles where employee_id = p_id) then
    if lower(btrim(coalesce(p_email, ''))) is distinct from lower(btrim(coalesce(e.email, ''))) then raise exception 'The email is used to sign in, so it cannot be changed here.'; end if;
    if public.employee_invitation_role(p_role) is distinct from public.employee_invitation_role(e.role) then raise exception 'Change the role of someone with a login in People.'; end if;
  else
    if coalesce(p_email, '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid work email.'; end if;
    if p_role is null or p_role not in ('employee','team_leader','manager','hr','admin','finance','research') then raise exception 'Choose a role.'; end if;
    if exists (select 1 from public.employees where lower(btrim(email)) = lower(btrim(p_email)) and id <> p_id) then raise exception 'An employee with this email already exists.'; end if;
    e.email := lower(btrim(p_email)); e.role := p_role;
  end if;
  update public.employees set name = btrim(p_name), email = e.email, role = e.role, phone = btrim(coalesce(p_phone, '')), department = btrim(coalesce(p_department, '')), title = btrim(coalesce(p_title, '')), "joinDate" = p_join::text, updated = now() where id = p_id;
  update public.profiles set display_name = btrim(p_name) where employee_id = p_id;
end $$;

-- The super admin can delete records from any department. Each one is kept whole, so it can be put back.
create table public.removed_records (id uuid primary key default gen_random_uuid(), kind text not null, label text not null, data jsonb not null, related jsonb not null default '[]', reason text not null,
  removed_by uuid not null default auth.uid(), removed_by_name text not null, removed_at timestamptz not null default now(), restored_at timestamptz, restored_by_name text);
alter table public.removed_records enable row level security;
revoke all on public.removed_records from public, anon, authenticated;
grant select on public.removed_records to authenticated;
create policy removed_read on public.removed_records for select to authenticated using (public.holds_role('super_admin'));

create function public.remove_record(p_kind text, p_id text, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare rel text; doc jsonb; kids jsonb := '[]'; label text;
begin
  perform public.require_decider('Only the super admin can delete records.', 'super_admin');
  perform public.require_reason(p_reason);
  rel := case p_kind when 'Lead' then 'leads' when 'Expense' then 'expenses' when 'Research call' then 'research_calls' when 'Market note' then 'market_notes' when 'Complaint' then 'complaints' when 'Plan' then 'plans' when 'Leave' then 'leaves' when 'Employee' then 'employees' end;
  if rel is null then raise exception 'This record cannot be deleted.'; end if;
  execute format('select to_jsonb(x) from public.%I x where id::text = $1 for update', rel) into doc using p_id;
  if doc is null then raise exception 'This record no longer exists.'; end if;
  if p_kind = 'Lead' then
    if exists (select 1 from public.onboarding_cases where lead_id = p_id) then raise exception 'This lead has an order, so it is kept with the client. Cancel the order instead.'; end if;
    select coalesce(jsonb_agg(to_jsonb(v)), '[]') into kids from public.lead_events v where v.lead_id = p_id;
  elsif p_kind = 'Leave' and doc ->> 'status' = 'Approved' then raise exception 'Approved leave was taken off the balance, so it cannot be deleted.';
  elsif p_kind = 'Employee' then
    if exists (select 1 from public.profiles where employee_id = p_id) then raise exception 'This person has a login. Use Start exit, which also passes on their work.'; end if;
    if exists (select 1 from public.leads where "assignedToId" = p_id or "teamLeaderId" = p_id) or exists (select 1 from public.onboarding_cases where owner_id = p_id) or exists (select 1 from public.payroll_items where employee_id = p_id) or exists (select 1 from public.exits where employee_id = p_id)
      then raise exception 'This person has leads, clients or payroll records. Use Start exit instead.'; end if;
    select coalesce(jsonb_agg(to_jsonb(v)), '[]') into kids from public.agent_lead_settings v where v.employee_id = p_id;
  end if;
  label := left(coalesce(doc ->> 'clientName', doc ->> 'client_name', doc ->> 'symbol', doc ->> 'title', doc ->> 'paid_to', doc ->> 'employeeName', doc ->> 'name', p_kind), 200);
  insert into public.removed_records(kind, label, data, related, reason, removed_by_name) values (p_kind, coalesce(nullif(label, ''), p_kind), doc, kids, btrim(p_reason), public.onboarding_actor_name());
  execute format('delete from public.%I where id::text = $1', rel) using p_id;
end $$;

create function public.put_back_rows(p_table text, p_rows jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare cols text;
begin
  select string_agg(quote_ident(attname), ',') into cols from pg_attribute where attrelid = ('public.' || quote_ident(p_table))::regclass and attnum > 0 and not attisdropped and attgenerated = '';
  execute format('insert into public.%1$I(%2$s) overriding system value select %2$s from jsonb_populate_recordset(null::public.%1$I, $1)', p_table, cols) using p_rows;
end $$;
create function public.restore_record(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.removed_records%rowtype;
begin
  perform public.require_decider('Only the super admin can restore records.', 'super_admin');
  select * into r from public.removed_records where id = p_id for update;
  if not found or r.restored_at is not null then raise exception 'This record was already restored.'; end if;
  if r.kind = 'Lead' and exists (select 1 from public.leads where public.lead_phone_key(phone) = public.lead_phone_key(r.data ->> 'phone') and id not like 'lead-pool-gen-%') then raise exception 'A lead with this mobile number was added since.'; end if;
  if r.kind = 'Employee' and exists (select 1 from public.employees where lower(btrim(email)) = lower(btrim(r.data ->> 'email'))) then raise exception 'An employee with this email was added since.'; end if;
  perform public.put_back_rows(case r.kind when 'Lead' then 'leads' when 'Expense' then 'expenses' when 'Research call' then 'research_calls' when 'Market note' then 'market_notes' when 'Complaint' then 'complaints' when 'Plan' then 'plans' when 'Leave' then 'leaves' when 'Employee' then 'employees' end, jsonb_build_array(r.data));
  if jsonb_array_length(r.related) > 0 then perform public.put_back_rows(case r.kind when 'Lead' then 'lead_events' else 'agent_lead_settings' end, r.related); end if;
  update public.removed_records set restored_at = now(), restored_by_name = public.onboarding_actor_name() where id = p_id;
end $$;

-- Live market ----------------------------------------------------------------------------
alter table public.research_calls add column last_price numeric check (last_price > 0), add column last_price_at timestamptz;
create function public.can_see_market()
returns boolean language sql stable security definer set search_path = '' as $$ select public.acts_as('research','manager','team_lead','employee'); $$;
-- Shared calls for the people who speak to clients. The private reasoning stays with Research.
create function public.live_calls()
returns table (id uuid, symbol text, segment text, side text, timeframe text, entry numeric, target numeric, target2 numeric, stop_loss numeric, plans text[], status text, result text, exit_price numeric, author_name text, shared_at timestamptz, closed_at timestamptz, last_price numeric, last_price_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select c.id, c.symbol, c.segment, c.side, c.timeframe, c.entry, c.target, c.target2, c.stop_loss, c.plans, c.status, c.result, c.exit_price, c.author_name, c.shared_at, c.closed_at, c.last_price, c.last_price_at
  from public.research_calls c where public.can_see_market() and (c.status = 'Shared' or (c.status = 'Closed' and c.closed_at > now() - interval '7 days'));
$$;
create function public.set_call_price(p_id uuid, p_price numeric)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_role('Only Research can update the price of a call.', 'research');
  if p_price is null or p_price <= 0 then raise exception 'Enter the latest price.'; end if;
  update public.research_calls set last_price = p_price, last_price_at = now() where id = p_id and status = 'Shared';
  if not found then raise exception 'This call is not open.'; end if;
end $$;

-- The market list everyone watches. Research and managers choose what is on it.
create table public.market_symbols (symbol text primary key check (length(symbol) between 2 and 30), label text not null check (length(btrim(label)) between 1 and 40), kind text not null check (kind in ('index','stock','commodity','forex')), position integer not null default 100, added_by uuid default auth.uid(), created_at timestamptz not null default now());
insert into public.market_symbols(symbol, label, kind, position, added_by) values ('^NSEI','NIFTY 50','index',1,null),('^BSESN','SENSEX','index',2,null),('^NSEBANK','BANK NIFTY','index',3,null),('NIFTY_FIN_SERVICE.NS','FIN NIFTY','index',4,null),
  ('RELIANCE.NS','RELIANCE','stock',10,null),('HDFCBANK.NS','HDFCBANK','stock',11,null),('TCS.NS','TCS','stock',12,null),('INFY.NS','INFY','stock',13,null),('ICICIBANK.NS','ICICIBANK','stock',14,null),('SBIN.NS','SBIN','stock',15,null),
  ('GC=F','GOLD','commodity',30,null),('SI=F','SILVER','commodity',31,null),('CL=F','CRUDE OIL','commodity',32,null),('USDINR=X','USD / INR','forex',40,null);
alter table public.market_symbols enable row level security;
revoke all on public.market_symbols from public, anon, authenticated;
grant select, insert, delete on public.market_symbols to authenticated;
create policy market_read on public.market_symbols for select to authenticated using (public.can_see_market());
create policy market_add on public.market_symbols for insert to authenticated with check (public.acts_as('research','manager') and added_by = auth.uid());
create policy market_remove on public.market_symbols for delete to authenticated using (public.acts_as('research','manager') and symbol not in ('^NSEI','^BSESN','^NSEBANK'));

revoke all on function public.holds_role(text[]), public.require_decider(text, text[]), public.can_decide_leave(text), public.leave_to_decide(), public.team_board(), public.save_staff_team(uuid, text, text, text, text[]), public.delete_staff_team(uuid),
  public.update_lead(text, text, text, text, text, text), public.update_employee(text, text, text, text, text, text, text, date), public.remove_record(text, text, text), public.put_back_rows(text, jsonb), public.restore_record(uuid), public.can_see_market(), public.live_calls(), public.set_call_price(uuid, numeric) from public, anon, authenticated;
grant execute on function public.holds_role(text[]), public.leave_to_decide(), public.team_board(), public.save_staff_team(uuid, text, text, text, text[]), public.delete_staff_team(uuid),
  public.update_lead(text, text, text, text, text, text), public.update_employee(text, text, text, text, text, text, text, date), public.remove_record(text, text, text), public.restore_record(uuid), public.can_see_market(), public.live_calls(), public.set_call_price(uuid, numeric) to authenticated;
notify pgrst, 'reload schema';
commit;
