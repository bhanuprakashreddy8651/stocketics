-- CRM rebuild, Phase 1: lead pool, automatic assignment, lead requests and the
-- client 360 lookup. See docs/CRM_REDESIGN_PLAN.md (W1). Additive and repeatable.
--
-- * Manager/HR upload leads into an UNASSIGNED pool (import_lead_batch).
-- * assign_pool_leads() tops every eligible employee/team leader up to the fresh-lead
--   target, matching lead language to the agent's languages. It runs after uploads,
--   on demand and (when pg_cron is available) every working morning.
-- * recycle_pool_leads() returns untouched leads to the pool.
-- * Employees/team leaders request extra leads by language and quantity; Manager/HR
--   fulfil or reject them (realtime popups read public.lead_requests).
-- * Assignment columns can only change through these functions (guard trigger).
-- * client_360() gives Manager/HR the full picture of a client by phone or name.
begin;

-- ---------------------------------------------------------------------------
-- 1. Columns on existing tables
-- ---------------------------------------------------------------------------
alter table public.leads
  add column if not exists "poolStatus" text,
  add column if not exists "batchId" uuid,
  add column if not exists language text,
  add column if not exists "phoneKey" text,
  add column if not exists "poolAssignedAt" timestamptz,
  add column if not exists "lastActivityAt" timestamptz;

alter table public.employees
  add column if not exists languages text[] not null default '{}';

-- Backfill existing leads (assigned leads keep their owner).
update public.leads set
  "phoneKey" = right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 10),
  language = nullif(initcap(btrim(coalesce(language, ''))), ''),
  "poolStatus" = case when coalesce("assignedToId", '') = '' then 'UNASSIGNED' else 'ASSIGNED' end
where "poolStatus" is null or "phoneKey" is null;

alter table public.leads alter column "poolStatus" set default 'UNASSIGNED';
alter table public.leads alter column "poolStatus" set not null;
do $$ begin
  alter table public.leads add constraint leads_pool_status_check
    check ("poolStatus" in ('UNASSIGNED', 'ASSIGNED'));
exception when duplicate_object then null; end $$;

create index if not exists leads_phone_key_idx on public.leads ("phoneKey");
create index if not exists leads_pool_idx on public.leads ("poolStatus", language, created);
create index if not exists leads_assigned_fresh_idx on public.leads ("assignedToId", "poolStatus", status);
create index if not exists crm_clients_mobile_key_idx on public.crm_clients
  ((right(regexp_replace(coalesce(data ->> 'mobile', ''), '\D', '', 'g'), 10)));

-- ---------------------------------------------------------------------------
-- 2. New tables
-- ---------------------------------------------------------------------------
create table if not exists public.assignment_settings (
  id int primary key default 1 check (id = 1),
  fresh_target int not null default 50 check (fresh_target between 1 and 1000),
  recycle_days int not null default 3 check (recycle_days between 1 and 60),
  auto_enabled boolean not null default true,
  include_team_leads boolean not null default true,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.assignment_settings (id) values (1) on conflict (id) do nothing;

create table if not exists public.agent_assignment_state (
  employee_id text primary key references public.employees(id) on delete cascade,
  paused boolean not null default false,
  target_override int check (target_override is null or target_override between 0 and 1000),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table if not exists public.lead_batches (
  id uuid primary key default gen_random_uuid(),
  file_name text not null default '',
  source text not null default 'Bulk upload',
  default_language text,
  uploaded_by uuid references auth.users(id) on delete set null,
  uploaded_by_name text not null default '',
  total_rows int not null default 0,
  imported int not null default 0,
  skipped int not null default 0,
  skip_report jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.lead_assignments (
  id uuid primary key default gen_random_uuid(),
  lead_id text not null,
  from_employee text,
  to_employee text,
  reason text not null check (reason in ('auto', 'request', 'recycle', 'deactivated')),
  request_id uuid,
  actor uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists lead_assignments_lead_idx on public.lead_assignments (lead_id, created_at desc);
create index if not exists lead_assignments_to_idx on public.lead_assignments (to_employee, created_at desc);

create table if not exists public.lead_requests (
  id uuid primary key default gen_random_uuid(),
  requester_user uuid not null references auth.users(id) on delete cascade,
  requester_employee text not null references public.employees(id) on delete cascade,
  requester_name text not null default '',
  requester_role text not null default 'employee',
  language text,
  quantity int not null check (quantity between 1 and 500),
  note text not null default '',
  status text not null default 'PENDING'
    check (status in ('PENDING', 'FULFILLED', 'PARTIAL', 'REJECTED', 'CANCELLED')),
  fulfilled_count int not null default 0,
  decided_by uuid references auth.users(id) on delete set null,
  decided_by_name text,
  decision_note text,
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create index if not exists lead_requests_status_idx on public.lead_requests (status, created_at desc);
create index if not exists lead_requests_requester_idx on public.lead_requests (requester_employee, created_at desc);
create unique index if not exists lead_requests_one_pending on public.lead_requests (requester_employee)
  where status = 'PENDING';

-- ---------------------------------------------------------------------------
-- 3. Row-level security: reads only. All writes go through the functions below.
-- ---------------------------------------------------------------------------
create or replace function public.pool_actor_can_manage()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.has_role(array['super_admin', 'admin', 'hr', 'manager']::public.app_role[]);
$$;

do $$
declare tbl text; policy_name text;
begin
  foreach tbl in array array['assignment_settings', 'agent_assignment_state', 'lead_batches',
    'lead_assignments', 'lead_requests'] loop
    execute format('alter table public.%I enable row level security', tbl);
    execute format('alter table public.%I force row level security', tbl);
    execute format('revoke all on public.%I from public, anon, authenticated', tbl);
    execute format('grant select on public.%I to authenticated', tbl);
    for policy_name in select policyname from pg_policies where schemaname = 'public' and tablename = tbl loop
      execute format('drop policy %I on public.%I', policy_name, tbl);
    end loop;
  end loop;
end $$;

create policy assignment_settings_read on public.assignment_settings for select to authenticated using (true);
create policy agent_assignment_state_read on public.agent_assignment_state for select to authenticated
  using (public.pool_actor_can_manage() or employee_id = public.current_employee_id());
create policy lead_batches_read on public.lead_batches for select to authenticated
  using (public.pool_actor_can_manage());
create policy lead_assignments_read on public.lead_assignments for select to authenticated
  using (public.pool_actor_can_manage() or to_employee = public.current_employee_id()
    or from_employee = public.current_employee_id());
create policy lead_requests_read on public.lead_requests for select to authenticated
  using (public.pool_actor_can_manage() or requester_user = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- 4. Guard: assignment columns change only through pool functions.
-- ---------------------------------------------------------------------------
create or replace function public.guard_lead_pool_fields()
returns trigger language plpgsql set search_path = '' as $$
declare trusted boolean := coalesce(current_setting('stocketics.pool_write', true), '') = 'on'
  or (select auth.uid()) is null or public.is_admin();
begin
  new."phoneKey" := right(regexp_replace(coalesce(new.phone, ''), '\D', '', 'g'), 10);
  new.language := nullif(initcap(btrim(coalesce(new.language, ''))), '');
  if tg_op = 'INSERT' then
    if not trusted then
      new."poolStatus" := case when coalesce(new."assignedToId", '') = '' then 'UNASSIGNED' else 'ASSIGNED' end;
      new."batchId" := null;
      new."poolAssignedAt" := null;
    end if;
    new."poolStatus" := coalesce(new."poolStatus",
      case when coalesce(new."assignedToId", '') = '' then 'UNASSIGNED' else 'ASSIGNED' end);
    return new;
  end if;
  if not trusted and (new."assignedToId", new."poolStatus", new."batchId", new."poolAssignedAt")
      is distinct from (old."assignedToId", old."poolStatus", old."batchId", old."poolAssignedAt") then
    raise exception 'Leads are assigned automatically. Use a lead request to get more leads.'
      using errcode = '42501';
  end if;
  if coalesce(current_setting('stocketics.pool_write', true), '') <> 'on'
     and (new.response, new.status, new."dispositionHistory", new."callbackDate", new.description)
       is distinct from (old.response, old.status, old."dispositionHistory", old."callbackDate", old.description) then
    new."lastActivityAt" := now();
  end if;
  return new;
end $$;
drop trigger if exists guard_lead_pool_fields on public.leads;
create trigger guard_lead_pool_fields before insert or update on public.leads
  for each row execute function public.guard_lead_pool_fields();

-- ---------------------------------------------------------------------------
-- 5. Agent roster: who can receive leads, and how many they hold.
-- ---------------------------------------------------------------------------
create or replace function public.pool_agent_roster()
returns table (
  employee_id text, name text, agent_role text, languages text[], status text,
  paused boolean, target int, open_fresh int, on_leave boolean, access_disabled boolean,
  eligible boolean, ineligible_reason text, team_name text, team_head_id text, team_head_name text,
  assigned_today int
) language sql stable security definer set search_path = '' as $$
  with settings as (select * from public.assignment_settings where id = 1),
  agents as (
    select e.id, e.name, coalesce(nullif(e.status, ''), 'Active') as status,
      coalesce(e.languages, '{}') as languages, p.id as user_id,
      p.access_disabled_at is not null as access_disabled,
      case when exists (select 1 from public.user_roles r where r.user_id = p.id and r.role = 'team_lead')
        then 'team_lead' else 'employee' end as agent_role
    from public.employees e
    join public.profiles p on p.employee_id = e.id
    where exists (select 1 from public.user_roles r where r.user_id = p.id and r.role in ('employee', 'team_lead'))
  ),
  facts as (
    select a.*,
      coalesce(st.paused, false) as paused,
      coalesce(st.target_override, s.fresh_target) as target,
      (select count(*)::int from public.leads l where l."assignedToId" = a.id and l."poolStatus" = 'ASSIGNED'
         and l.status = 'New Lead' and coalesce(nullif(l.response, ''), 'Fresh') = 'Fresh') as open_fresh,
      exists (select 1 from public.leaves lv where lv."employeeId" = a.id and lv.status = 'Approved'
         and lv."startDate" ~ '^\d{4}-\d{2}-\d{2}$' and lv."endDate" ~ '^\d{4}-\d{2}-\d{2}$'
         and (now() at time zone 'Asia/Kolkata')::date between lv."startDate"::date and lv."endDate"::date) as on_leave,
      (select count(*)::int from public.lead_assignments la where la.to_employee = a.id
         and la.created_at >= date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata') as assigned_today,
      s.include_team_leads,
      team.team_name, team.head_id, team.head_name
    from agents a
    cross join settings s
    left join public.agent_assignment_state st on st.employee_id = a.id
    left join lateral (
      select t.name as team_name, hp.employee_id as head_id, he.name as head_name
      from public.team_members tm
      join public.teams t on t.id = tm.team_id
      left join public.profiles hp on hp.id = t.manager_user_id
      left join public.employees he on he.id = hp.employee_id
      where tm.user_id = a.user_id
      order by t.name limit 1
    ) team on true
  )
  select f.id, f.name, f.agent_role, f.languages, f.status, f.paused, f.target, f.open_fresh,
    f.on_leave, f.access_disabled,
    (not f.access_disabled and f.status not in ('Inactive', 'On Leave') and not f.on_leave and not f.paused
      and (f.agent_role = 'employee' or f.include_team_leads)) as eligible,
    case
      when f.access_disabled then 'Deactivated'
      when f.status in ('Inactive', 'On Leave') then f.status
      when f.on_leave then 'On approved leave'
      when f.paused then 'Paused by manager'
      when f.agent_role = 'team_lead' and not f.include_team_leads then 'Team leaders excluded'
      else null end as ineligible_reason,
    f.team_name, f.head_id, f.head_name, f.assigned_today
  from facts f;
$$;

-- ---------------------------------------------------------------------------
-- 6. Assignment, recycling and import
-- ---------------------------------------------------------------------------
create or replace function public.pool_assign_lead(p_lead_id text, p_agent_id text, p_reason text,
  p_request_id uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare agent_name text; head_id text; head_name text; actor_name text;
begin
  select e.name into agent_name from public.employees e where e.id = p_agent_id;
  select hp.employee_id, he.name into head_id, head_name
    from public.profiles ap
    join public.team_members tm on tm.user_id = ap.id
    join public.teams t on t.id = tm.team_id
    left join public.profiles hp on hp.id = t.manager_user_id
    left join public.employees he on he.id = hp.employee_id
    where ap.employee_id = p_agent_id order by t.name limit 1;
  select coalesce(nullif(p.display_name, ''), 'Manager') into actor_name
    from public.profiles p where p.id = (select auth.uid());
  perform set_config('stocketics.pool_write', 'on', true);
  update public.leads set
    "assignedToId" = p_agent_id,
    "assignedToName" = coalesce(agent_name, ''),
    "teamLeaderId" = head_id,
    "teamLeaderName" = head_name,
    "isTeamPool" = false,
    "poolStatus" = 'ASSIGNED',
    "poolAssignedAt" = now(),
    "assignedAt" = to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    "assignedById" = coalesce(public.current_employee_id(), 'system'),
    "assignedByName" = case when p_reason = 'auto' then 'Auto-assignment' else coalesce(actor_name, 'Manager') end,
    updated = now()
  where id = p_lead_id;
  insert into public.lead_assignments (lead_id, from_employee, to_employee, reason, request_id, actor)
    values (p_lead_id, null, p_agent_id, p_reason, p_request_id, (select auth.uid()));
end $$;

create or replace function public.assign_pool_leads()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  agent record;
  picked text;
  assigned int := 0;
  round_assigned int;
  per_agent jsonb := '{}'::jsonb;
  exhausted text[] := '{}';
begin
  if (select auth.uid()) is not null and not public.pool_actor_can_manage() then
    raise exception 'Only managers and HR can run lead assignment' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(417043, 7);
  loop
    round_assigned := 0;
    for agent in
      select * from public.pool_agent_roster() r
      where r.eligible and r.open_fresh < r.target and not (r.employee_id = any(exhausted))
      order by r.open_fresh, r.employee_id
    loop
      -- Agents with languages get leads in those languages first, then leads with
      -- no language. Agents with no languages set can take any lead.
      picked := null;
      if cardinality(agent.languages) > 0 then
        select l.id into picked from public.leads l
          where l."poolStatus" = 'UNASSIGNED' and l.status = 'New Lead' and coalesce(l."isDND", false) = false
            and l.language = any(agent.languages)
          order by l.created, l.id limit 1 for update skip locked;
        if picked is null then
          select l.id into picked from public.leads l
            where l."poolStatus" = 'UNASSIGNED' and l.status = 'New Lead' and coalesce(l."isDND", false) = false
              and l.language is null
            order by l.created, l.id limit 1 for update skip locked;
        end if;
      else
        select l.id into picked from public.leads l
          where l."poolStatus" = 'UNASSIGNED' and l.status = 'New Lead' and coalesce(l."isDND", false) = false
          order by l.created, l.id limit 1 for update skip locked;
      end if;
      if picked is null then
        exhausted := exhausted || agent.employee_id;
        continue;
      end if;
      perform public.pool_assign_lead(picked, agent.employee_id, 'auto');
      per_agent := per_agent || jsonb_build_object(agent.employee_id,
        coalesce((per_agent ->> agent.employee_id)::int, 0) + 1);
      assigned := assigned + 1;
      round_assigned := round_assigned + 1;
    end loop;
    exit when round_assigned = 0 or assigned >= 20000;
  end loop;
  return jsonb_build_object('assigned', assigned, 'byAgent', per_agent,
    'unassignedRemaining', (select count(*) from public.leads where "poolStatus" = 'UNASSIGNED'));
end $$;

create or replace function public.recycle_pool_leads()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare moved int;
begin
  if (select auth.uid()) is not null and not public.pool_actor_can_manage() then
    raise exception 'Only managers and HR can recycle leads' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(417043, 7);
  perform set_config('stocketics.pool_write', 'on', true);
  with settings as (select recycle_days from public.assignment_settings where id = 1),
  candidates as (
    select l.id, l."assignedToId" as prev,
      case when exists (
        select 1 from public.employees e left join public.profiles p on p.employee_id = e.id
        where e.id = l."assignedToId" and (e.status = 'Inactive' or p.access_disabled_at is not null)
      ) then 'deactivated' else 'recycle' end as reason
    from public.leads l cross join settings s
    where l."poolStatus" = 'ASSIGNED' and l.status = 'New Lead'
      and coalesce(nullif(l.response, ''), 'Fresh') = 'Fresh' and l."lastActivityAt" is null
      and (
        (l."poolAssignedAt" is not null and l."poolAssignedAt" < now() - make_interval(days => s.recycle_days))
        or exists (
          select 1 from public.employees e left join public.profiles p on p.employee_id = e.id
          where e.id = l."assignedToId" and (e.status = 'Inactive' or p.access_disabled_at is not null))
      )
    for update of l skip locked
  ),
  updated as (
    update public.leads l set "poolStatus" = 'UNASSIGNED', "assignedToId" = '', "assignedToName" = '',
      "teamLeaderId" = null, "teamLeaderName" = null, "poolAssignedAt" = null, updated = now()
    from candidates c where l.id = c.id
    returning l.id, c.prev, c.reason
  ),
  logged as (
    insert into public.lead_assignments (lead_id, from_employee, to_employee, reason, actor)
    select u.id, u.prev, null, u.reason, (select auth.uid()) from updated u
    returning 1
  )
  select count(*) into moved from logged;
  return jsonb_build_object('recycled', moved);
end $$;

create or replace function public.import_lead_batch(p_file_name text, p_source text, p_language text,
  p_rows jsonb, p_batch_id uuid default null, p_row_offset int default 0, p_finalize boolean default true)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  batch_id uuid := p_batch_id;
  item record;
  phone_key text;
  row_name text;
  n_imported int := 0;
  n_skipped int := 0;
  report jsonb := '[]'::jsonb;
  seen text[] := '{}';
  reason text;
  assignment jsonb := null;
  uploader text;
begin
  if not public.pool_actor_can_manage() then
    raise exception 'Only managers and HR can upload leads' using errcode = '42501';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 2000 then
    raise exception 'Send between 1 and 2000 rows per request';
  end if;
  select coalesce(nullif(display_name, ''), 'Manager') into uploader from public.profiles where id = (select auth.uid());
  if batch_id is null then
    insert into public.lead_batches (file_name, source, default_language, uploaded_by, uploaded_by_name)
      values (left(coalesce(p_file_name, ''), 200), coalesce(nullif(btrim(p_source), ''), 'Bulk upload'),
        nullif(initcap(btrim(coalesce(p_language, ''))), ''), (select auth.uid()), coalesce(uploader, ''))
      returning id into batch_id;
  elsif not exists (select 1 from public.lead_batches where id = batch_id and uploaded_by = (select auth.uid())) then
    raise exception 'This upload batch belongs to another user';
  end if;

  perform set_config('stocketics.pool_write', 'on', true);
  for item in select value, ordinality from jsonb_array_elements(p_rows) with ordinality loop
    phone_key := right(regexp_replace(coalesce(item.value ->> 'phone', ''), '\D', '', 'g'), 10);
    row_name := nullif(btrim(coalesce(item.value ->> 'clientName', '')), '');
    reason := case
      when length(phone_key) <> 10 then 'Invalid phone number'
      when phone_key = any(seen) then 'Duplicate inside this file'
      when exists (select 1 from public.leads l where l."phoneKey" = phone_key) then 'Already a lead in the CRM'
      when exists (select 1 from public.crm_clients c
        where right(regexp_replace(coalesce(c.data ->> 'mobile', ''), '\D', '', 'g'), 10) = phone_key) then 'Already a client'
      else null end;
    if reason is not null then
      n_skipped := n_skipped + 1;
      if jsonb_array_length(report) < 2000 then
        report := report || jsonb_build_array(jsonb_build_object('row', p_row_offset + item.ordinality,
          'phone', left(coalesce(item.value ->> 'phone', ''), 30), 'name', coalesce(row_name, ''), 'reason', reason));
      end if;
      continue;
    end if;
    seen := seen || phone_key;
    insert into public.leads (id, "clientName", phone, email, city, language, source, "serviceType",
      "investmentBracket", description, status, response, "assignedToId", "assignedToName", "isTeamPool",
      "poolStatus", "batchId", "expectedRevenue", "dispositionHistory")
    values ('lead-' || gen_random_uuid()::text, coalesce(row_name, 'Unnamed lead'), phone_key,
      lower(btrim(coalesce(item.value ->> 'email', ''))), btrim(coalesce(item.value ->> 'city', '')),
      coalesce(nullif(btrim(coalesce(item.value ->> 'language', '')), ''), p_language),
      coalesce(nullif(btrim(coalesce(item.value ->> 'source', '')), ''), nullif(btrim(p_source), ''), 'Bulk upload'),
      btrim(coalesce(item.value ->> 'serviceType', '')), btrim(coalesce(item.value ->> 'investmentBracket', '')),
      btrim(coalesce(item.value ->> 'description', '')), 'New Lead', 'Fresh', '', '', false,
      'UNASSIGNED', batch_id, 0, '[]'::jsonb);
    n_imported := n_imported + 1;
  end loop;

  update public.lead_batches set
    total_rows = total_rows + jsonb_array_length(p_rows),
    imported = lead_batches.imported + n_imported,
    skipped = lead_batches.skipped + n_skipped,
    skip_report = case when jsonb_array_length(lead_batches.skip_report) < 5000
      then lead_batches.skip_report || report else lead_batches.skip_report end,
    updated_at = now()
  where id = batch_id;

  if p_finalize and (select auto_enabled from public.assignment_settings where id = 1) then
    assignment := public.assign_pool_leads();
  end if;
  return jsonb_build_object('batchId', batch_id, 'imported', n_imported, 'skipped', n_skipped,
    'skipReport', report, 'assignment', assignment);
end $$;

-- ---------------------------------------------------------------------------
-- 7. Lead requests
-- ---------------------------------------------------------------------------
create or replace function public.request_leads(p_quantity int, p_language text, p_note text)
returns public.lead_requests language plpgsql security definer set search_path = '' as $$
declare me text := public.current_employee_id(); agent record; created public.lead_requests;
begin
  if me is null or not public.has_role(array['employee', 'team_lead']::public.app_role[]) then
    raise exception 'Only employees and team leaders can request leads' using errcode = '42501';
  end if;
  if p_quantity is null or p_quantity not between 1 and 500 then
    raise exception 'Request between 1 and 500 leads';
  end if;
  if exists (select 1 from public.lead_requests where requester_employee = me and status = 'PENDING') then
    raise exception 'You already have a pending lead request. Wait for it or cancel it first.';
  end if;
  select * into agent from public.pool_agent_roster() r where r.employee_id = me;
  insert into public.lead_requests (requester_user, requester_employee, requester_name, requester_role,
    language, quantity, note)
  values ((select auth.uid()), me, coalesce(agent.name, ''), coalesce(agent.agent_role, 'employee'),
    nullif(initcap(btrim(coalesce(p_language, ''))), ''), p_quantity, left(coalesce(p_note, ''), 500))
  returning * into created;
  return created;
end $$;

create or replace function public.cancel_lead_request(p_request_id uuid)
returns public.lead_requests language plpgsql security definer set search_path = '' as $$
declare changed public.lead_requests;
begin
  update public.lead_requests set status = 'CANCELLED', decided_at = now(), decided_by = (select auth.uid()),
    decided_by_name = requester_name
  where id = p_request_id and requester_user = (select auth.uid()) and status = 'PENDING'
  returning * into changed;
  if changed.id is null then raise exception 'This request is no longer pending'; end if;
  return changed;
end $$;

create or replace function public.decide_lead_request(p_request_id uuid, p_action text, p_quantity int default null,
  p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  req public.lead_requests;
  agent record;
  wanted int;
  given int := 0;
  lead_row record;
  decider text;
begin
  if not public.pool_actor_can_manage() then
    raise exception 'Only managers and HR can decide lead requests' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(417043, 7);
  select * into req from public.lead_requests where id = p_request_id for update;
  if req.id is null then raise exception 'Lead request not found'; end if;
  if req.status <> 'PENDING' then raise exception 'This request was already %', lower(req.status); end if;
  select coalesce(nullif(display_name, ''), 'Manager') into decider from public.profiles where id = (select auth.uid());

  if p_action = 'reject' then
    if nullif(btrim(coalesce(p_note, '')), '') is null then raise exception 'Give a reason for rejecting'; end if;
    update public.lead_requests set status = 'REJECTED', decided_by = (select auth.uid()), decided_by_name = decider,
      decision_note = left(p_note, 500), decided_at = now() where id = req.id;
    return jsonb_build_object('status', 'REJECTED', 'assigned', 0);
  elsif p_action <> 'fulfill' then
    raise exception 'Unknown action';
  end if;

  select * into agent from public.pool_agent_roster() r where r.employee_id = req.requester_employee;
  if agent.employee_id is null or agent.access_disabled or agent.status = 'Inactive' then
    raise exception 'The requester is no longer active';
  end if;
  wanted := least(coalesce(p_quantity, req.quantity), 500);
  if wanted < 1 then raise exception 'Assign at least one lead'; end if;
  for lead_row in
    select l.id from public.leads l
    where l."poolStatus" = 'UNASSIGNED' and l.status = 'New Lead' and coalesce(l."isDND", false) = false
      and (req.language is null or l.language = req.language)
    order by l.created, l.id
    limit wanted for update skip locked
  loop
    perform public.pool_assign_lead(lead_row.id, req.requester_employee, 'request', req.id);
    given := given + 1;
  end loop;
  if given = 0 then
    raise exception 'No unassigned % leads are in the pool. Upload more leads or reject the request.',
      coalesce(req.language, '');
  end if;
  update public.lead_requests set status = case when given >= req.quantity then 'FULFILLED' else 'PARTIAL' end,
    fulfilled_count = given, decided_by = (select auth.uid()), decided_by_name = decider,
    decision_note = nullif(left(coalesce(p_note, ''), 500), ''), decided_at = now()
  where id = req.id;
  return jsonb_build_object('status', case when given >= req.quantity then 'FULFILLED' else 'PARTIAL' end,
    'assigned', given);
end $$;

-- ---------------------------------------------------------------------------
-- 8. Settings
-- ---------------------------------------------------------------------------
create or replace function public.update_assignment_settings(p_fresh_target int, p_recycle_days int,
  p_auto_enabled boolean, p_include_team_leads boolean)
returns public.assignment_settings language plpgsql security definer set search_path = '' as $$
declare saved public.assignment_settings;
begin
  if not public.pool_actor_can_manage() then
    raise exception 'Only managers and HR can change assignment settings' using errcode = '42501';
  end if;
  update public.assignment_settings set fresh_target = p_fresh_target, recycle_days = p_recycle_days,
    auto_enabled = p_auto_enabled, include_team_leads = p_include_team_leads,
    updated_by = (select auth.uid()), updated_at = now()
  where id = 1 returning * into saved;
  return saved;
end $$;

create or replace function public.set_agent_assignment(p_employee_id text, p_paused boolean, p_target_override int)
returns public.agent_assignment_state language plpgsql security definer set search_path = '' as $$
declare saved public.agent_assignment_state;
begin
  if not public.pool_actor_can_manage() then
    raise exception 'Only managers and HR can change agent assignment' using errcode = '42501';
  end if;
  insert into public.agent_assignment_state (employee_id, paused, target_override, updated_by, updated_at)
    values (p_employee_id, coalesce(p_paused, false), p_target_override, (select auth.uid()), now())
  on conflict (employee_id) do update set paused = excluded.paused, target_override = excluded.target_override,
    updated_by = excluded.updated_by, updated_at = now()
  returning * into saved;
  return saved;
end $$;

create or replace function public.set_employee_languages(p_employee_id text, p_languages text[])
returns text[] language plpgsql security definer set search_path = '' as $$
declare cleaned text[];
begin
  if not public.pool_actor_can_manage() then
    raise exception 'Only managers and HR can set languages' using errcode = '42501';
  end if;
  select coalesce(array_agg(distinct initcap(btrim(x))) filter (where btrim(x) <> ''), '{}')
    into cleaned from unnest(coalesce(p_languages, '{}')) as x;
  update public.employees set languages = cleaned, updated = now() where id = p_employee_id;
  if not found then raise exception 'Employee not found'; end if;
  return cleaned;
end $$;

-- ---------------------------------------------------------------------------
-- 9. Read models
-- ---------------------------------------------------------------------------
create or replace function public.pool_language_options()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('language', language, 'available', n) order by n desc), '[]'::jsonb)
  from (select language, count(*) as n from public.leads
        where "poolStatus" = 'UNASSIGNED' and status = 'New Lead' and language is not null
        group by language) x;
$$;

create or replace function public.lead_pool_summary()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare today_start timestamptz := date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata';
begin
  if not public.pool_actor_can_manage() then
    raise exception 'The lead pool is available to managers and HR' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'totals', jsonb_build_object(
      'unassigned', (select count(*) from public.leads where "poolStatus" = 'UNASSIGNED' and status = 'New Lead'),
      'assignedFresh', (select count(*) from public.leads where "poolStatus" = 'ASSIGNED' and status = 'New Lead'
        and coalesce(nullif(response, ''), 'Fresh') = 'Fresh'),
      'assignedToday', (select count(*) from public.lead_assignments where to_employee is not null and created_at >= today_start),
      'recycledToday', (select count(*) from public.lead_assignments where to_employee is null and created_at >= today_start),
      'pendingRequests', (select count(*) from public.lead_requests where status = 'PENDING'),
      'totalLeads', (select count(*) from public.leads)),
    'byLanguage', (select coalesce(jsonb_agg(jsonb_build_object('language', lang, 'unassigned', un, 'assignedFresh', af)
        order by un desc, lang), '[]'::jsonb) from (
      select coalesce(language, 'Not set') as lang,
        count(*) filter (where "poolStatus" = 'UNASSIGNED') as un,
        count(*) filter (where "poolStatus" = 'ASSIGNED' and coalesce(nullif(response, ''), 'Fresh') = 'Fresh') as af
      from public.leads where status = 'New Lead' group by 1) x),
    'bySource', (select coalesce(jsonb_agg(jsonb_build_object('label', src, 'unassigned', n) order by n desc), '[]'::jsonb)
      from (select coalesce(nullif(source, ''), 'Unknown') as src, count(*) as n from public.leads
        where "poolStatus" = 'UNASSIGNED' and status = 'New Lead' group by 1 order by 2 desc limit 12) x),
    'byBracket', (select coalesce(jsonb_agg(jsonb_build_object('label', b, 'unassigned', n) order by n desc), '[]'::jsonb)
      from (select coalesce(nullif("investmentBracket", ''), 'Not set') as b, count(*) as n from public.leads
        where "poolStatus" = 'UNASSIGNED' and status = 'New Lead' group by 1) x),
    'byAge', (select jsonb_build_array(
        jsonb_build_object('label', 'Today', 'unassigned', count(*) filter (where created >= today_start)),
        jsonb_build_object('label', '1–7 days', 'unassigned', count(*) filter (where created < today_start and created >= today_start - interval '7 days')),
        jsonb_build_object('label', '8–30 days', 'unassigned', count(*) filter (where created < today_start - interval '7 days' and created >= today_start - interval '30 days')),
        jsonb_build_object('label', 'Over 30 days', 'unassigned', count(*) filter (where created < today_start - interval '30 days')))
      from public.leads where "poolStatus" = 'UNASSIGNED' and status = 'New Lead'),
    'agents', (select coalesce(jsonb_agg(jsonb_build_object('employeeId', r.employee_id, 'name', r.name, 'role', r.agent_role,
        'languages', to_jsonb(r.languages), 'status', r.status, 'paused', r.paused, 'target', r.target,
        'openFresh', r.open_fresh, 'assignedToday', r.assigned_today, 'eligible', r.eligible,
        'ineligibleReason', r.ineligible_reason, 'teamName', r.team_name, 'teamHeadName', r.team_head_name)
        order by r.name), '[]'::jsonb) from public.pool_agent_roster() r),
    'settings', (select to_jsonb(s) - 'updated_by' from public.assignment_settings s where s.id = 1),
    'recentBatches', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'fileName', b.file_name, 'source', b.source,
        'uploadedBy', b.uploaded_by_name, 'totalRows', b.total_rows, 'imported', b.imported, 'skipped', b.skipped,
        'createdAt', b.created_at) order by b.created_at desc), '[]'::jsonb)
      from (select * from public.lead_batches order by created_at desc limit 10) b)
  );
end $$;

create or replace function public.lead_batch_report(p_batch_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.pool_actor_can_manage() then raise exception 'Not permitted' using errcode = '42501'; end if;
  return (select skip_report from public.lead_batches where id = p_batch_id);
end $$;

-- Full client picture for Manager/HR: leads, owner, team leader, team, client
-- records, payments, KYC status, calls and assignment history. Lookups are audited.
create or replace function public.client_360(p_query text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  q text := btrim(coalesce(p_query, ''));
  key text := right(regexp_replace(q, '\D', '', 'g'), 10);
  by_phone boolean := length(regexp_replace(q, '\D', '', 'g')) >= 10;
  lead_ids text[];
  phones text[];
  result jsonb;
begin
  if not public.pool_actor_can_manage() then
    raise exception 'Client lookup is available to managers and HR' using errcode = '42501';
  end if;
  if not by_phone and length(q) < 3 then
    raise exception 'Enter a 10-digit mobile number or at least 3 letters of the name';
  end if;

  select coalesce(array_agg(l.id), '{}'), coalesce(array_agg(distinct l."phoneKey"), '{}') into lead_ids, phones
  from (select id, "phoneKey" from public.leads
        where (by_phone and "phoneKey" = key) or (not by_phone and "clientName" ilike '%' || q || '%')
        order by updated desc limit 25) l;
  if by_phone then phones := phones || array[key]; end if;
  phones := array(select distinct x from unnest(phones) x where length(x) = 10);

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, after_data)
    values ((select auth.uid()), 'client.lookup', 'client_360', null,
      jsonb_build_object('byPhone', by_phone, 'matches', cardinality(lead_ids)));

  select jsonb_build_object(
    'query', q,
    'leads', coalesce((select jsonb_agg(jsonb_build_object(
        'id', l.id, 'clientName', l."clientName", 'phone', l.phone, 'email', l.email, 'city', l.city,
        'language', l.language, 'source', l.source, 'status', l.status, 'response', l.response,
        'serviceType', l."serviceType", 'investmentBracket', l."investmentBracket",
        'expectedRevenue', l."expectedRevenue", 'createdAt', l.created, 'updatedAt', l.updated,
        'assignedAt', l."assignedAt", 'lastActivityAt', l."lastActivityAt", 'poolStatus', l."poolStatus",
        'callbackDate', l."callbackDate", 'callbackTime', l."callbackTime", 'description', l.description,
        'kycStatus', l."kycStatus", 'isDND', coalesce(l."isDND", false),
        'owner', case when owner.id is null then null else jsonb_build_object('id', owner.id, 'name', owner.name,
          'title', owner.title, 'role', owner.role, 'phone', owner.phone, 'email', owner.email, 'status', owner.status) end,
        'team', team.info,
        'history', coalesce((select jsonb_agg(hh.h order by hh.h ->> 'timestamp' desc)
          from (select e.h from jsonb_array_elements(case when jsonb_typeof(l."dispositionHistory") = 'array'
                  then l."dispositionHistory" else '[]'::jsonb end) as e(h)
                order by e.h ->> 'timestamp' desc limit 30) hh), '[]'::jsonb),
        'assignments', coalesce((select jsonb_agg(jsonb_build_object('reason', la.reason, 'from', fe.name,
            'to', te.name, 'at', la.created_at) order by la.created_at desc)
          from public.lead_assignments la
          left join public.employees fe on fe.id = la.from_employee
          left join public.employees te on te.id = la.to_employee
          where la.lead_id = l.id), '[]'::jsonb)
      ) order by l.updated desc)
      from public.leads l
      left join public.employees owner on owner.id = nullif(l."assignedToId", '')
      left join lateral (
        select jsonb_build_object('teamName', t.name, 'teamHeadId', he.id, 'teamHeadName', he.name) as info
        from public.profiles op
        join public.team_members tm on tm.user_id = op.id
        join public.teams t on t.id = tm.team_id
        left join public.profiles hp on hp.id = t.manager_user_id
        left join public.employees he on he.id = hp.employee_id
        where op.employee_id = owner.id order by t.name limit 1
      ) team on true
      where l.id = any(lead_ids)), '[]'::jsonb),
    'clients', coalesce((select jsonb_agg(jsonb_build_object(
        'clientCode', c.data ->> 'clientCode', 'clientName', c.data ->> 'clientName', 'mobile', c.data ->> 'mobile',
        'email', c.data ->> 'email', 'city', c.data ->> 'city', 'state', c.data ->> 'state',
        'serviceName', c.data ->> 'serviceName', 'startDate', c.data ->> 'startDate', 'endDate', c.data ->> 'endDate',
        'ownerName', c.data ->> 'ownerName', 'generatorName', c.data ->> 'generatorName',
        'status', c.data ->> 'tabCategory', 'response', c.data ->> 'response', 'trialStatus', c.data ->> 'trialStatus',
        'kycStatus', c.data #>> '{kycData,status}',
        'invoices', coalesce(c.data -> 'invoices', '[]'::jsonb)))
      from public.crm_clients c
      where c.id like 'portal-client-%' and (
        right(regexp_replace(coalesce(c.data ->> 'mobile', ''), '\D', '', 'g'), 10) = any(phones)
        or (not by_phone and (c.data ->> 'clientName') ilike '%' || q || '%'))), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(jsonb_build_object(
        'id', p.id, 'date', p.date, 'amount', p.amount, 'status', p.status, 'bank', p.bank,
        'utrNumber', p."utrNumber", 'servicePackage', p."servicePackage", 'ownerName', p."ownerName",
        'verifiedBy', p."verifiedBy", 'verifiedDate', p."verifiedDate", 'invoiceCreated', p."invoiceCreated",
        'clientStatus', p."clientStatus", 'description', p.description) order by p.created desc)
      from public.confirmed_payments p
      where right(regexp_replace(coalesce(p.mobile, ''), '\D', '', 'g'), 10) = any(phones)
        or p."leadId" = any(lead_ids)
        or (not by_phone and p."clientName" ilike '%' || q || '%')), '[]'::jsonb),
    'kyc', coalesce((select jsonb_agg(jsonb_build_object(
        'customerName', k."customerName", 'status', k.status, 'kraStatus', k."kraStatus",
        'panMasked', case when coalesce(k."panNumber", '') = '' then null
          else left(k."panNumber", 2) || 'XXXXX' || right(k."panNumber", 3) end,
        'submittedAt', k."submittedAt", 'approvedAt', k."approvedAt", 'verifiedBy', k."verifiedBy",
        'riskProfile', k."riskProfile", 'rejectionReason', k."rejectionReason"))
      from public.kyc_records k
      where right(regexp_replace(coalesce(k.phone, ''), '\D', '', 'g'), 10) = any(phones)), '[]'::jsonb),
    'calls', coalesce((select jsonb_agg(x order by x ->> 'timestamp' desc) from (
        select jsonb_build_object('timestamp', cl.timestamp, 'employeeName', cl."employeeName",
          'direction', cl."callDirection", 'durationSeconds', cl."durationSeconds",
          'disposition', cl.disposition, 'notes', cl."callNotes") as x
        from public.call_logs cl
        where right(regexp_replace(coalesce(cl."clientPhone", ''), '\D', '', 'g'), 10) = any(phones)
        order by cl.created desc limit 25) calls), '[]'::jsonb)
  ) into result;
  return result;
end $$;

-- ---------------------------------------------------------------------------
-- 10. Function privileges
-- ---------------------------------------------------------------------------
revoke all on function public.pool_actor_can_manage() from public, anon;
revoke all on function public.guard_lead_pool_fields() from public, anon, authenticated;
revoke all on function public.pool_agent_roster() from public, anon, authenticated;
revoke all on function public.pool_assign_lead(text, text, text, uuid) from public, anon, authenticated;
revoke all on function public.assign_pool_leads() from public, anon;
revoke all on function public.recycle_pool_leads() from public, anon;
revoke all on function public.import_lead_batch(text, text, text, jsonb, uuid, int, boolean) from public, anon;
revoke all on function public.request_leads(int, text, text) from public, anon;
revoke all on function public.cancel_lead_request(uuid) from public, anon;
revoke all on function public.decide_lead_request(uuid, text, int, text) from public, anon;
revoke all on function public.update_assignment_settings(int, int, boolean, boolean) from public, anon;
revoke all on function public.set_agent_assignment(text, boolean, int) from public, anon;
revoke all on function public.set_employee_languages(text, text[]) from public, anon;
revoke all on function public.pool_language_options() from public, anon;
revoke all on function public.lead_pool_summary() from public, anon;
revoke all on function public.lead_batch_report(uuid) from public, anon;
revoke all on function public.client_360(text) from public, anon;

grant execute on function public.pool_actor_can_manage() to authenticated;
grant execute on function public.assign_pool_leads() to authenticated;
grant execute on function public.recycle_pool_leads() to authenticated;
grant execute on function public.import_lead_batch(text, text, text, jsonb, uuid, int, boolean) to authenticated;
grant execute on function public.request_leads(int, text, text) to authenticated;
grant execute on function public.cancel_lead_request(uuid) to authenticated;
grant execute on function public.decide_lead_request(uuid, text, int, text) to authenticated;
grant execute on function public.update_assignment_settings(int, int, boolean, boolean) to authenticated;
grant execute on function public.set_agent_assignment(text, boolean, int) to authenticated;
grant execute on function public.set_employee_languages(text, text[]) to authenticated;
grant execute on function public.pool_language_options() to authenticated;
grant execute on function public.lead_pool_summary() to authenticated;
grant execute on function public.lead_batch_report(uuid) to authenticated;
grant execute on function public.client_360(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 11. Realtime (lead request popups) and the morning schedule
-- ---------------------------------------------------------------------------
do $$ begin
  alter publication supabase_realtime add table public.lead_requests;
exception when duplicate_object or undefined_object then null; end $$;

-- 09:00 IST (03:30 UTC), Monday to Saturday: recycle untouched leads, then top up.
-- Skipped silently when the pg_cron extension is not enabled on this project.
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'stocketics-morning-assignment';
    perform cron.schedule('stocketics-morning-assignment', '30 3 * * 1-6',
      'select public.recycle_pool_leads(); select public.assign_pool_leads();');
  end if;
end $$;

notify pgrst, 'reload schema';
commit;
