-- Implements "CRM requirement document.pdf".
-- Payment: Finance. KYC and consent: Compliance. Invoice and activation: Admin.
-- A super admin can do every department's work. Browsers read what their role
-- needs and change records only through the functions below.
begin;

-- Roles and scope -------------------------------------------------------------
create function public.acts_as(variadic roles text[])
returns boolean language sql stable security definer set search_path = '' as $$
  select public.portal_access_active() and public.has_role((array['super_admin'] || roles)::public.app_role[]);
$$;
create function public.require_role(message text, variadic roles text[])
returns void language plpgsql stable security definer set search_path = '' as $$
begin if not public.acts_as(variadic roles) then raise exception '%', message using errcode = '42501'; end if; end $$;
create function public.require_reason(reason text)
returns text language plpgsql immutable set search_path = '' as $$
begin if length(btrim(coalesce(reason, ''))) < 3 then raise exception 'Enter a reason.'; end if; return left(btrim(reason), 1000); end $$;

-- People whose work the signed-in person may see.
create function public.visible_staff()
returns table (employee_id text, name text, role text, team_id uuid, team text) language sql stable security definer set search_path = '' as $$
  select e.id, e.name, coalesce(r.role, ''), t.id, coalesce(t.name, 'No team')
  from public.employees e
  left join public.profiles p on p.employee_id = e.id
  left join lateral (select u.role::text as role from public.user_roles u where u.user_id = p.id order by u.role limit 1) r on true
  left join lateral (select x.* from public.teams x where x.leader_user_id = p.id
    or exists (select 1 from public.team_members m where m.team_id = x.id and m.user_id = p.id)
    order by (x.leader_user_id = p.id) desc nulls last, x.created_at limit 1) t on true
  where public.portal_access_active() and (e.id = public.current_employee_id() or public.acts_as('admin','hr')
    or (public.acts_as('manager') and (e."managerId" = public.current_employee_id() or t.manager_user_id = auth.uid()))
    or (public.acts_as('team_lead') and t.leader_user_id = auth.uid()));
$$;

-- Leads: one status list for the whole CRM -------------------------------------
create function public.lead_crm_status(status text, response text, dnd boolean)
returns text language sql immutable set search_path = '' as $$
  select case
    when dnd is true or r in ('donotcall','dnd') then 'Do not call'
    when coalesce(status, '') = 'Converted' or r = 'converted' then 'Converted'
    when r in ('paymentpending','closedwon','closedown') then 'Payment pending'
    when r in ('callback') then 'Call back'
    when r in ('interested') then 'Interested'
    when r in ('invalid','wrongnumber','invalidnumber') then 'Invalid'
    when r in ('notinterested') or coalesce(status, '') = 'Lost' then 'Not interested'
    when r in ('notreachable','ringing','busy','switchedoff','noanswer','notanswered','nr') then 'Not reachable'
    when r in ('','fresh','new') and coalesce(status, '') in ('','New Lead') then 'New'
    else 'Follow-up' end
  from (select regexp_replace(lower(coalesce(response, '')), '[^a-z]', '', 'g') as r) x;
$$;
alter table public.leads add column crm_status text generated always as (public.lead_crm_status(status, response, "isDND")) stored;
create index leads_crm_status on public.leads (crm_status, "assignedToId");

create table public.lead_events (
  id bigint generated always as identity primary key, lead_id text not null references public.leads(id) on delete cascade,
  kind text not null, note text not null default '', actor_name text not null default '', created_at timestamptz not null default now());
create index lead_events_lead on public.lead_events (lead_id, id desc);

create function public.list_leads()
returns setof public.leads language sql stable security definer set search_path = '' as $$
  with me as materialized (select public.acts_as('admin') as everything, public.acts_as('manager') as pool, array(select employee_id from public.visible_staff()) as staff)
  select l.* from public.leads l, me where l.id not like 'lead-pool-gen-%' and public.portal_access_active() and not public.has_role(array['hr']::public.app_role[])
    and (me.everything or l."assignedToId" = any(me.staff) or (me.pool and coalesce(l."assignedToId", '') = ''));
$$;
create function public.lead_history(p_lead text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x order by x.at desc), '[]'::jsonb) from (
    select e.kind as title, e.note, e.actor_name as who, e.created_at as at from public.lead_events e where e.lead_id = p_lead
    union all select coalesce(d ->> 'response', 'Call'), coalesce(d ->> 'note', ''), coalesce(d ->> 'actorName', ''),
      case when d ->> 'timestamp' ~ '^\d{4}-\d{2}-\d{2}T' then (d ->> 'timestamp')::timestamptz else l.created end
      from public.leads l, jsonb_array_elements(case when jsonb_typeof(l."dispositionHistory") = 'array' then l."dispositionHistory" else '[]'::jsonb end) d where l.id = p_lead
  ) x where exists (select 1 from public.list_leads() v where v.id = p_lead);
$$;

-- Calling ---------------------------------------------------------------------
create function public.my_queue()
returns setof public.leads language sql stable security definer set search_path = '' as $$
  select l.* from public.leads l where l."assignedToId" = public.current_employee_id() and l."isTeamPool" is not true and public.portal_access_active()
    and (l.crm_status = 'New' or (l.crm_status in ('Call back','Interested','Follow-up','Not reachable')
      and coalesce(l."callbackDate", '') <> '' and left(l."callbackDate", 10) <= to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM-DD')))
  order by (l.crm_status = 'New'), l."callbackDate", l."callbackTime", l.created, l.id limit 50;
$$;

create function public.record_call(p_lead text, p_outcome text, p_note text, p_follow_up timestamptz default null, p_seconds integer default 0)
returns void language plpgsql security definer set search_path = '' as $$
declare l public.leads%rowtype; me public.employees%rowtype := public.onboarding_actor(); stamp text := to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
begin
  select * into l from public.leads where id = p_lead for update;
  if not found or l."assignedToId" is distinct from me.id or l."isTeamPool" is true then
    raise exception 'This lead is no longer yours. Refresh the queue.' using errcode = '42501'; end if;
  if l.crm_status = 'Do not call' then raise exception 'This lead is marked Do not call.'; end if;
  if l.crm_status in ('Converted','Payment pending') then raise exception 'This lead already has an order.'; end if;
  if p_outcome is null or p_outcome not in ('Not reachable','Call back','Interested','Follow-up','Not interested','Invalid','Do not call') then raise exception 'Choose the call outcome.'; end if;
  if p_outcome in ('Call back','Interested','Follow-up') and p_follow_up is null then raise exception 'Choose the next follow-up date.'; end if;
  if p_follow_up is not null and p_follow_up <= now() then raise exception 'The next follow-up must be in the future.'; end if;
  if p_outcome in ('Not interested','Invalid','Do not call') then p_follow_up := null; end if;
  update public.leads set response = p_outcome, "isDND" = (p_outcome = 'Do not call'),
    status = case when p_outcome in ('Not interested','Invalid','Do not call') then 'Lost' else 'In Contact' end,
    "callbackDate" = coalesce(to_char(p_follow_up at time zone 'Asia/Kolkata', 'YYYY-MM-DD'), ''), "callbackTime" = coalesce(to_char(p_follow_up at time zone 'Asia/Kolkata', 'HH24:MI'), ''),
    "lastContactDate" = stamp, description = left(coalesce(p_note, ''), 2000), updated = now(),
    "dispositionHistory" = jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'leadId', l.id, 'timestamp', stamp, 'actorId', me.id, 'actorName', me.name,
      'response', p_outcome, 'note', left(coalesce(p_note, ''), 2000), 'callbackDate', to_char(p_follow_up at time zone 'Asia/Kolkata', 'YYYY-MM-DD'), 'callbackTime', to_char(p_follow_up at time zone 'Asia/Kolkata', 'HH24:MI')))
      || case when jsonb_typeof(l."dispositionHistory") = 'array' then l."dispositionHistory" else '[]'::jsonb end
    where id = l.id;
  insert into public.call_logs("employeeId","employeeName","clientName","clientPhone","clientCity","callDirection","durationSeconds",timestamp,disposition,"callNotes")
    values (me.id, me.name, l."clientName", l.phone, l.city, 'Outbound', greatest(coalesce(p_seconds, 0), 0), stamp, p_outcome, left(coalesce(p_note, ''), 2000));
end $$;

create function public.create_order(p_lead text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare new_id uuid; l public.leads%rowtype;
begin
  select * into l from public.leads where id = p_lead for update;
  if l.crm_status = 'Do not call' then raise exception 'This lead is marked Do not call.'; end if;
  update public.leads set response = 'Closed Won' where id = p_lead and "assignedToId" = public.current_employee_id() and "isTeamPool" is not true and crm_status <> 'Converted';
  new_id := public.start_onboarding(p_lead);
  update public.leads set response = 'Payment pending', status = 'In Contact', "callbackDate" = '', "callbackTime" = '' where id = p_lead and coalesce(status, '') <> 'Converted';
  return new_id;
end $$;

create function public.add_lead(p_name text, p_phone text, p_language text, p_city text, p_source text)
returns text language plpgsql security definer set search_path = '' as $$
declare key text := public.lead_phone_key(p_phone); new_id text; who text := public.onboarding_actor_name();
begin
  perform public.require_role('Only admins and managers can add leads.', 'admin', 'manager');
  if length(btrim(coalesce(p_name, ''))) < 2 then raise exception 'Enter the lead''s name.'; end if;
  if key !~ '^[6-9][0-9]{9}$' then raise exception 'Enter a valid 10-digit mobile number.'; end if;
  perform pg_advisory_xact_lock(417043, 2);
  if exists (select 1 from public.leads where public.lead_phone_key(phone) = key and id not like 'lead-pool-gen-%') then raise exception 'This mobile number is already in the CRM.'; end if;
  insert into public.leads("clientName",phone,language,city,source,status,response,"assignedToId") values (btrim(p_name), key, coalesce(public.canonical_lead_language(p_language), ''),
    btrim(coalesce(p_city, '')), coalesce(nullif(btrim(p_source), ''), 'Added by hand'), 'New Lead', 'Fresh', '') returning id into new_id;
  insert into public.lead_events(lead_id, kind, actor_name) values (new_id, 'Added by hand', who);
  return new_id;
end $$;

-- Allocation ------------------------------------------------------------------
alter table public.auto_assign_settings add column threshold integer not null default 20 check (threshold between 0 and 500),
  add column batch integer not null default 150 check (batch between 1 and 1000);
alter table public.auto_assign_settings alter column recycle_days set default 2;
update public.auto_assign_settings set recycle_days = 2;
drop function public.save_auto_assign(boolean, integer, integer, boolean);

create or replace function public.can_manage_auto_assign()
returns boolean language sql stable security definer set search_path = '' as $$ select public.acts_as('admin','manager'); $$;

create function public.save_allocation(p_enabled boolean, p_threshold integer, p_batch integer, p_days integer, p_team_leads boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_role('Only an admin can change these settings.', 'admin');
  update public.auto_assign_settings set enabled = p_enabled, threshold = p_threshold, batch = p_batch, recycle_days = p_days, include_team_leads = p_team_leads,
    updated_by = public.current_employee_id(), updated_at = now();
  insert into public.audit_logs(actor_id, action, entity_type, after_data) values (auth.uid(), 'update', 'auto_assign_settings',
    jsonb_build_object('enabled', p_enabled, 'threshold', p_threshold, 'batch', p_batch, 'returnDays', p_days, 'teamLeads', p_team_leads));
end $$;

-- Locks the settings row, so two runs can never hand out the same lead.
create or replace function public.auto_assign_internal(only_agent text)
returns integer language plpgsql security definer set search_path = '' as $$
declare cfg public.auto_assign_settings%rowtype; a record; given integer; total integer := 0;
begin
  select * into cfg from public.auto_assign_settings for update;
  if not cfg.enabled then return 0; end if;
  with back as (
    update public.leads l set "assignedToId" = '', "assignedToName" = '', "teamId" = '', "teamLeaderId" = '', "teamLeaderName" = '', "isTeamPool" = false,
        "assignedAt" = '', "assignedById" = '', "assignedByName" = ''
      from (select id, "assignedToName" as caller from public.leads where coalesce("assignedToId", '') <> '' and "isTeamPool" is not true and crm_status = 'New' and lead_request_id is null
        and "assignedAt" ~ '^\d{4}-\d{2}-\d{2}' and "assignedAt"::timestamptz < now() - make_interval(days => cfg.recycle_days) for update) o
      where l.id = o.id returning l.id, o.caller)
  insert into public.lead_events(lead_id, kind, note, actor_name) select id, 'Returned to pool', format('Not called by %s in %s days', coalesce(caller, 'the caller'), cfg.recycle_days), 'CRM' from back;
  for a in select g.* from public.auto_assign_agents() g where not g.paused and not g.on_leave and cardinality(g.languages) > 0 and g.fresh <= cfg.threshold
      and (only_agent is null or g.employee_id = only_agent) and (cfg.include_team_leads or g.role = 'employee') order by g.fresh, g.employee_id loop
    with pick as (select l.id from public.leads l where coalesce(l."assignedToId", '') = '' and coalesce(l."teamLeaderId", '') = '' and l.lead_request_id is null
        and l.id not like 'lead-pool-gen-%' and l.crm_status = 'New' and l.language = any(a.languages) order by l.created, l.id limit cfg.batch for update skip locked),
    done as (update public.leads l set "assignedToId" = a.employee_id, "assignedToName" = a.name, "teamId" = coalesce(a.team_id::text, ''), "teamLeaderId" = coalesce(a.leader_id, ''),
        "teamLeaderName" = coalesce(a.leader_name, ''), "isTeamPool" = false, "assignedAt" = now()::text, "assignedById" = 'auto', "assignedByName" = 'Automatic allocation'
        from pick where l.id = pick.id returning l.id)
    insert into public.lead_events(lead_id, kind, note, actor_name) select id, 'Allocated', 'To ' || a.name, 'CRM' from done;
    get diagnostics given = row_count;
    total := total + given;
  end loop;
  return total;
end $$;
create or replace function public.run_auto_assign()
returns integer language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_role('Only admins and managers can run automatic allocation.', 'admin', 'manager');
  if not (select enabled from public.auto_assign_settings) then raise exception 'Turn on automatic allocation in Settings first.'; end if;
  return public.auto_assign_internal(null);
end $$;

-- Admin and Manager give pool leads to a team or caller; a Team Leader gives the team's leads to a caller.
create function public.allocate_leads(p_language text, p_count integer, p_team uuid, p_employee text default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare t public.teams%rowtype; leader public.employees%rowtype; target public.employees%rowtype; boss boolean := public.acts_as('admin','manager'); given integer; who text := public.onboarding_actor_name();
begin
  perform public.require_role('Your role cannot allocate leads.', 'admin', 'manager', 'team_lead');
  if p_count is null or p_count not between 1 and 5000 then raise exception 'Enter a number from 1 to 5,000.'; end if;
  select * into t from public.teams where id = p_team;
  if not found then raise exception 'Choose a team.'; end if;
  if not public.acts_as('admin') and auth.uid() is distinct from t.leader_user_id and auth.uid() is distinct from t.manager_user_id then
    raise exception 'Choose your own team.' using errcode = '42501'; end if;
  select e.* into leader from public.employees e join public.profiles p on p.employee_id = e.id where p.id = t.leader_user_id and p.access_disabled_at is null;
  if coalesce(p_employee, '') = '' then
    if not boss then raise exception 'Choose a caller.'; end if;
    if leader.id is null then raise exception 'This team needs an active team leader.'; end if;
    target := leader;
  else
    select e.* into target from public.employees e join public.profiles p on p.employee_id = e.id where e.id = p_employee and p.access_disabled_at is null
      and coalesce(e.status, '') <> 'Inactive' and (p.id = t.leader_user_id or exists (select 1 from public.team_members m where m.team_id = t.id and m.user_id = p.id));
    if not found then raise exception 'Choose an active caller in this team.'; end if;
  end if;
  with pick as (select l.id from public.leads l where l.crm_status = 'New' and l.lead_request_id is null and l.id not like 'lead-pool-gen-%'
      and coalesce(nullif(l.language, ''), 'Not set') = p_language
      and case when boss then coalesce(l."assignedToId", '') = '' and coalesce(l."teamLeaderId", '') = '' else l."teamLeaderId" = leader.id and l."isTeamPool" is true end
      order by l.created, l.id limit p_count for update skip locked),
  done as (update public.leads l set "assignedToId" = target.id, "assignedToName" = target.name, "teamId" = t.id::text, "teamLeaderId" = coalesce(leader.id, ''), "teamLeaderName" = coalesce(leader.name, ''),
      "isTeamPool" = (coalesce(p_employee, '') = ''), "assignedAt" = now()::text, "assignedById" = coalesce(public.current_employee_id(), ''), "assignedByName" = who from pick where l.id = pick.id returning l.id)
  insert into public.lead_events(lead_id, kind, note, actor_name) select id, 'Allocated', case when coalesce(p_employee, '') = '' then 'To team ' || t.name else 'To ' || target.name end, who from done;
  get diagnostics given = row_count;
  if given = 0 then raise exception 'No % leads are available.', p_language; end if;
  return given;
end $$;

create function public.allocation_board()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare boss boolean := public.acts_as('admin','manager'); me text := public.current_employee_id(); cfg public.auto_assign_settings%rowtype;
begin
  perform public.require_role('Your role cannot allocate leads.', 'admin', 'manager', 'team_lead');
  select * into cfg from public.auto_assign_settings;
  return jsonb_build_object('settings', to_jsonb(cfg),
    'languages', coalesce((select jsonb_agg(jsonb_build_object('language', x.lang, 'available', x.n) order by x.n desc) from (select coalesce(nullif(l.language, ''), 'Not set') lang, count(*)::int n from public.leads l
      where l.crm_status = 'New' and l.lead_request_id is null and l.id not like 'lead-pool-gen-%'
        and case when boss then coalesce(l."assignedToId", '') = '' and coalesce(l."teamLeaderId", '') = '' else l."teamLeaderId" = me and l."isTeamPool" is true end group by 1) x), '[]'::jsonb),
    'teams', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'leader', le.name,
        'pool', (select count(*) from public.leads l where l."teamLeaderId" = le.id and l."isTeamPool" is true and l.crm_status = 'New')) order by t.name)
      from public.teams t left join public.profiles lp on lp.id = t.leader_user_id left join public.employees le on le.id = lp.employee_id
      where public.acts_as('admin') or auth.uid() in (t.leader_user_id, t.manager_user_id)), '[]'::jsonb),
    'callers', coalesce((select jsonb_agg(jsonb_build_object('id', a.employee_id, 'name', a.name, 'role', a.role, 'teamId', a.team_id, 'languages', a.languages, 'paused', a.paused, 'onLeave', a.on_leave, 'uncalled', a.fresh,
        'overdue', (select count(*) from public.leads l where l."assignedToId" = a.employee_id and l."isTeamPool" is not true and l.crm_status = 'New' and l."assignedAt" ~ '^\d{4}-\d{2}-\d{2}'
          and l."assignedAt"::timestamptz < now() - make_interval(days => cfg.recycle_days))) order by a.name)
      from public.auto_assign_agents() a where a.employee_id in (select employee_id from public.visible_staff())), '[]'::jsonb),
    'history', coalesce((select jsonb_agg(h) from (select e.kind, e.note, e.actor_name as who, date_trunc('minute', e.created_at) as at, count(*)::int as leads from public.lead_events e
      where e.kind in ('Allocated','Returned to pool') and (boss or e.lead_id in (select l.id from public.leads l where l."teamLeaderId" = me)) group by 1,2,3,4 order by 4 desc limit 30) h), '[]'::jsonb));
end $$;

alter table public.lead_requests add column decision_note text;
create function public.request_leads(p_language text, p_count integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.portal_access_active() or not public.has_role(array['team_lead','employee']::public.app_role[]) then raise exception 'Only callers and team leaders can ask for leads.' using errcode = '42501'; end if;
  if public.canonical_lead_language(p_language) is null then raise exception 'Choose a language.'; end if;
  if p_count is null or p_count not between 1 and 500 then raise exception 'Ask for 1 to 500 leads.'; end if;
  if exists (select 1 from public.lead_requests where requester_id = auth.uid() and status = 'Pending') then raise exception 'You already have a request waiting.'; end if;
  insert into public.lead_requests(requester_id, employee_id, request_state, quantity, request_scope)
    values (auth.uid(), public.current_employee_id(), public.canonical_lead_language(p_language), p_count, case when public.has_role(array['team_lead']::public.app_role[]) then 'Team' else 'Individual' end);
end $$;
create function public.list_lead_requests()
returns table (id uuid, name text, language text, quantity integer, scope text, status text, created_at timestamptz, mine boolean, note text) language sql stable security definer set search_path = '' as $$
  select r.id, e.name, r.request_state, r.quantity, r.request_scope, r.status, r.created_at, r.requester_id = auth.uid(), r.decision_note from public.lead_requests r left join public.employees e on e.id = r.employee_id
  where public.portal_access_active() and (r.requester_id = auth.uid() or public.acts_as('admin') or (public.acts_as('manager') and r.employee_id in (select employee_id from public.visible_staff()))) order by r.created_at desc limit 200;
$$;
create function public.decide_lead_request(p_request uuid, p_approve boolean, p_count integer default null, p_reason text default '')
returns integer language plpgsql security definer set search_path = '' as $$
declare r public.lead_requests%rowtype; team uuid; given integer := 0;
begin
  perform public.require_role('Only a manager can decide lead requests.', 'admin', 'manager');
  select * into r from public.lead_requests where id = p_request for update;
  if not found or r.status <> 'Pending' or r.routed_at is not null then raise exception 'This request was already decided.'; end if;
  if r.requester_id = auth.uid() then raise exception 'You cannot approve your own request.' using errcode = '42501'; end if;
  if p_approve then
    select t.id into team from public.teams t where t.leader_user_id = r.requester_id or exists (select 1 from public.team_members m where m.team_id = t.id and m.user_id = r.requester_id) order by (t.leader_user_id = r.requester_id) desc nulls last limit 1;
    if team is null then raise exception 'This person is not in a team yet.'; end if;
    given := public.allocate_leads(coalesce(public.canonical_lead_language(r.request_state), r.request_state), coalesce(p_count, r.quantity), team, case when r.request_scope = 'Team' then null else r.employee_id end);
  end if;
  update public.lead_requests set status = case when p_approve then 'Approved' else 'Declined' end, fulfilled_at = case when p_approve then now() end,
    decision_note = case when p_approve then null else public.require_reason(p_reason) end where id = r.id;
  return given;
end $$;

-- Lead import is also open to admins (the rules inside are unchanged).
do $$ declare f regprocedure; src text; begin
  foreach f in array array['public.confirm_lead_upload(text,text,text,integer,integer,text,jsonb)'::regprocedure, 'public.check_lead_upload_phones(text[])'::regprocedure] loop
    src := pg_get_functiondef(f);
    if position($q$array['hr','manager']$q$ in src) = 0 then raise exception 'Unexpected definition of %', f; end if;
    execute replace(src, $q$array['hr','manager']$q$, $q$array['hr','manager','admin','super_admin']$q$);
  end loop; end $$;

-- Orders: payment, KYC, consent, invoice, activation ---------------------------
alter table public.onboarding_cases drop constraint onboarding_cases_stage_check;
alter table public.onboarding_cases add constraint onboarding_cases_stage_check
  check (stage in ('INTAKE_REVIEW','PAYMENT','PAYMENT_REVIEW','DOCUMENTS','MANAGER_REVIEW','CONSENT','ACTIVATION','ACTIVE','REJECTED'));
alter table public.onboarding_cases add column kyc_status text not null default 'Pending' check (kyc_status in ('Pending','Verified','Rejected')),
  add column consent_status text not null default 'Not sent' check (consent_status in ('Not sent','Sent','Consented')),
  add column terms_version text, add column consent_sent_at timestamptz, add column consented_at timestamptz, add column consent_evidence text, add column consent_recorded_by text,
  add column invoice_no text unique, add column invoice_sent_at timestamptz, add column activated_by text;
update public.onboarding_cases set kyc_status = 'Verified' where stage = 'ACTIVE';

create table public.terms_versions (id uuid primary key default gen_random_uuid(), version text not null unique, body text not null, created_by text not null default '', created_at timestamptz not null default now());
create table public.plans (id uuid primary key default gen_random_uuid(), name text not null unique, months integer not null check (months between 1 and 36), price numeric not null check (price > 0), active boolean not null default true);
create sequence public.invoice_number;

create or replace function public.can_view_onboarding(case_owner text)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.portal_access_active() and (case_owner = public.current_employee_id() or public.acts_as('admin','finance','compliance')
    or (public.acts_as('manager','team_lead') and case_owner in (select employee_id from public.visible_staff())));
$$;
-- Identity details and files: the agent, Compliance and super admins. Payment proof: the agent and Finance.
create function public.can_view_kyc(case_owner text)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.portal_access_active() and (case_owner = public.current_employee_id() or public.acts_as('compliance'));
$$;
create function public.can_view_document(p_case uuid, p_kind text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.onboarding_cases c where c.id = p_case and (public.can_view_kyc(c.owner_id) or (p_kind = 'PAYMENT_PROOF' and public.acts_as('finance'))));
$$;
create or replace function public.can_read_onboarding_file(object_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.onboarding_cases c where c.id::text = split_part(object_name, '/', 1) and public.can_view_document(c.id, split_part(object_name, '/', 2)));
$$;
alter policy onboarding_cases_read on public.onboarding_cases using (public.can_view_kyc(owner_id));
alter policy onboarding_documents_read on public.onboarding_documents using (public.can_view_document(case_id, kind));
create function public.can_view_case(p_case uuid)
returns boolean language sql stable security definer set search_path = '' as $$ select exists (select 1 from public.onboarding_cases c where c.id = p_case and public.can_view_onboarding(c.owner_id)); $$;
alter policy onboarding_events_read on public.onboarding_events using (public.can_view_case(case_id));

create function public.list_orders()
returns setof public.onboarding_cases language sql stable security definer set search_path = '' as $$
  with me as materialized (select public.acts_as('admin','finance','compliance') as everything, public.acts_as('compliance') as kyc, public.current_employee_id() as id, public.portal_access_active() as active,
    case when public.acts_as('manager','team_lead') then array(select employee_id from public.visible_staff()) else '{}'::text[] end as staff)
  select (case when me.kyc or c.owner_id = me.id then c else jsonb_populate_record(c, '{"pan":null,"aadhaar_last4":null,"account_last4":null,"ifsc":null,"bank_name":"","father_name":"","dob":null,"address":""}'::jsonb) end).*
  from public.onboarding_cases c, me where me.active and (me.everything or c.owner_id = me.id or c.owner_id = any(me.staff));
$$;

create or replace function public.review_onboarding_payment(p_case uuid, p_decision text, p_note text default '')
returns void language plpgsql security definer set search_path = '' as $$
declare c public.onboarding_cases%rowtype; prior public.onboarding_cases%rowtype; who text := public.onboarding_actor_name();
begin
  perform public.require_role('Only Finance can check payments.', 'finance');
  c := public.onboarding_lock(p_case, 'PAYMENT_REVIEW', false);
  if p_decision = 'RETURN' then
    update public.onboarding_cases set stage = 'PAYMENT', return_note = public.require_reason(p_note), updated_at = now() where id = c.id;
    perform public.onboarding_log(c.id, 'Payment rejected', p_note); return;
  elsif p_decision is distinct from 'VERIFY' then raise exception 'Choose verify or reject.'; end if;
  if c.source = 'RENEWAL' then select * into prior from public.onboarding_cases where id = c.renewal_of; end if;
  update public.onboarding_cases set return_note = null, payment_verified_by = who, payment_verified_at = now(), updated_at = now(),
      stage = case when c.source <> 'RENEWAL' then 'DOCUMENTS' when prior.consent_status = 'Consented' then 'ACTIVATION' else 'CONSENT' end,
      kyc_status = case when c.source = 'RENEWAL' then 'Verified' else kyc_status end, client_id = prior.client_id,
      consent_status = coalesce(prior.consent_status, 'Not sent'), terms_version = prior.terms_version, consented_at = prior.consented_at, consent_evidence = prior.consent_evidence, consent_recorded_by = prior.consent_recorded_by
    where id = c.id;
  insert into public.confirmed_payments(id, "ownerName", "clientName", mobile, amount, status, description, "clientStatus", date, "invoiceCreated", "utrNumber", "verifiedBy", "verifiedById", "verifiedDate", "servicePackage", "leadId")
    values ('onboarding-' || c.id, c.owner_name, c.client_name, c.phone, c.amount, 'Approved', coalesce(p_note, ''), case when c.source = 'RENEWAL' then 'Renewal' else 'Onboarding' end,
      c.payment_date::text, false, c.utr, who, coalesce(public.current_employee_id(), ''), now()::text, c.service_name, coalesce(c.lead_id, ''));
  perform public.onboarding_log(c.id, 'Payment verified');
end $$;

drop function public.review_onboarding_case(uuid, text, boolean, text, text, text);
create function public.review_kyc(p_case uuid, p_verify boolean, p_kra_status text default null, p_kra_reference text default null, p_note text default '')
returns void language plpgsql security definer set search_path = '' as $$
declare c public.onboarding_cases%rowtype; who text := public.onboarding_actor_name();
begin
  perform public.require_role('Only Compliance can check KYC.', 'compliance');
  c := public.onboarding_lock(p_case, 'MANAGER_REVIEW', false);
  if p_verify is distinct from true then
    update public.onboarding_cases set stage = 'DOCUMENTS', kyc_status = 'Rejected', return_note = public.require_reason(p_note), updated_at = now() where id = c.id;
    perform public.onboarding_log(c.id, 'KYC rejected', p_note); return;
  end if;
  if coalesce(p_kra_status, '') not in ('Validated','Registered') then raise exception 'KYC can be verified only when the KRA status is Validated or Registered.'; end if;
  if btrim(coalesce(p_kra_reference, '')) = '' then raise exception 'Enter the KRA name or reference you checked.'; end if;
  update public.onboarding_cases set stage = 'CONSENT', kyc_status = 'Verified', kra_status = p_kra_status, kra_reference = left(btrim(p_kra_reference), 200), reviewed_by = who, reviewed_at = now(), return_note = null, updated_at = now() where id = c.id;
  perform public.onboarding_log(c.id, 'KYC verified', 'KRA: ' || p_kra_status);
end $$;

create function public.save_terms(p_version text, p_body text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_role('Only Admin or Compliance can change the terms.', 'admin', 'compliance');
  if btrim(coalesce(p_version, '')) = '' or length(btrim(coalesce(p_body, ''))) < 20 then raise exception 'Enter a version name and the full terms.'; end if;
  if exists (select 1 from public.terms_versions where version = btrim(p_version)) then raise exception 'This version already exists. Use a new version name.'; end if;
  insert into public.terms_versions(version, body, created_by) values (btrim(p_version), btrim(p_body), public.onboarding_actor_name());
end $$;
create function public.send_terms(p_case uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.onboarding_cases%rowtype; v text;
begin
  perform public.require_role('Only Compliance can send the terms.', 'compliance');
  c := public.onboarding_lock(p_case, 'CONSENT', false);
  select version into v from public.terms_versions order by created_at desc limit 1;
  if v is null then raise exception 'Add the terms first.'; end if;
  update public.onboarding_cases set consent_status = 'Sent', terms_version = v, consent_sent_at = now(), updated_at = now() where id = c.id;
  perform public.onboarding_log(c.id, 'Terms sent', 'Version ' || v);
end $$;
create function public.record_consent(p_case uuid, p_evidence text)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.onboarding_cases%rowtype;
begin
  perform public.require_role('Only Compliance can record consent.', 'compliance');
  c := public.onboarding_lock(p_case, 'CONSENT', false);
  if c.consent_status <> 'Sent' then raise exception 'Send the terms first.'; end if;
  if length(btrim(coalesce(p_evidence, ''))) < 5 then raise exception 'Say how and when the client agreed.'; end if;
  update public.onboarding_cases set consent_status = 'Consented', consented_at = now(), consent_evidence = left(btrim(p_evidence), 1000), consent_recorded_by = public.onboarding_actor_name(), stage = 'ACTIVATION', updated_at = now() where id = c.id;
  perform public.onboarding_log(c.id, 'Consent recorded', p_evidence);
end $$;

create function public.send_invoice(p_case uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare c public.onboarding_cases%rowtype; no text;
begin
  perform public.require_role('Only Admin can send invoices.', 'admin');
  c := public.onboarding_lock(p_case, 'ACTIVATION', false);
  if c.invoice_no is not null then return c.invoice_no; end if;
  if c.payment_verified_at is null or c.kyc_status <> 'Verified' or c.consent_status <> 'Consented' then raise exception 'Payment, KYC and consent must be complete first.'; end if;
  no := 'ST-' || lpad(nextval('public.invoice_number')::text, 6, '0');
  update public.onboarding_cases set invoice_no = no, invoice_sent_at = now(), updated_at = now() where id = c.id;
  update public.confirmed_payments set "invoiceCreated" = true where id = 'onboarding-' || c.id;
  perform public.onboarding_log(c.id, 'Invoice sent', no);
  return no;
end $$;

create function public.activate_subscription(p_case uuid, p_start date, p_end date)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.onboarding_cases%rowtype; who text := public.onboarding_actor_name(); masked text;
begin
  perform public.require_role('Only Admin can activate a subscription.', 'admin');
  c := public.onboarding_lock(p_case, 'ACTIVATION', false);
  if c.payment_verified_at is null or c.kyc_status <> 'Verified' or c.consent_status <> 'Consented' then raise exception 'Payment, KYC and consent must be complete first.'; end if;
  if c.invoice_no is null then raise exception 'Send the invoice first.'; end if;
  if p_start is null or p_end is null or p_end <= p_start then raise exception 'The end date must be after the start date.'; end if;
  update public.onboarding_cases set stage = 'ACTIVE', start_date = p_start, end_date = p_end, activated_by = who, client_id = coalesce(client_id, 'portal-client-' || id), updated_at = now() where id = c.id returning * into c;
  if c.source = 'RENEWAL' then
    update public.crm_clients set data = data || jsonb_build_object('serviceName', c.service_name, 'endDate', c.end_date, 'invoices', coalesce(data -> 'invoices', '[]'::jsonb) || jsonb_build_array(public.onboarding_invoice(c))), version = version + 1, updated = now() where id = c.client_id;
  else
    masked := left(c.pan, 2) || 'XXXXX' || right(c.pan, 3);
    insert into public.kyc_records(id, "customerName", "panNumber", "aadhaarNumber", phone, email, "bankName", "accountNumber", "ifscCode", status, "submittedAt", "approvedAt", "assignedAdvisor", "verifiedBy", "kraStatus", "originalDocsVerified")
      values ('kyc-' || c.id, c.client_name, c.pan, 'XXXXXXXX' || c.aadhaar_last4, c.phone, c.email, c.bank_name, 'XXXX' || c.account_last4, c.ifsc, 'Approved', c.created_at::text, now()::text, c.owner_name, c.reviewed_by, c.kra_status, true);
    insert into public.crm_clients(id, "leadId", "ownerId", phone, "emailKey", data) values (c.client_id, coalesce(c.lead_id, ''), c.owner_id, c.phone, lower(c.email), jsonb_build_object(
      'id', c.client_id, 'clientCode', 'L-' || upper(left(c.id::text, 8)), 'ownerName', c.owner_name, 'generatorName', c.owner_name, 'clientName', c.client_name, 'mobile', c.phone, 'email', c.email, 'panNo', masked, 'dob', c.dob,
      'state', c.state, 'city', c.city, 'address', c.address, 'response', 'CLOSED WON', 'leadSource', case when c.source = 'SELF' then 'Self-sourced' else 'Lead' end, 'description', '', 'tabCategory', 'clients',
      'serviceName', c.service_name, 'startDate', c.start_date, 'endDate', c.end_date, 'notesHistory', '[]'::jsonb, 'freeTrials', '[]'::jsonb, 'invoices', jsonb_build_array(public.onboarding_invoice(c)),
      'kycData', jsonb_build_object('fullName', c.client_name, 'mobile', c.phone, 'email', c.email, 'panNo', masked, 'formType', 'Individual', 'status', 'Approved', 'originalDocsVerified', true)));
    if c.lead_id is not null then update public.leads set status = 'Converted', response = 'Converted', "kycStatus" = 'Approved' where id = c.lead_id; end if;
  end if;
  perform public.onboarding_log(c.id, 'Subscription activated', to_char(p_start, 'DD Mon YYYY') || ' to ' || to_char(p_end, 'DD Mon YYYY'));
end $$;

create function public.cancel_order(p_case uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.onboarding_cases%rowtype;
begin
  perform public.require_role('Only Admin can cancel an order.', 'admin');
  select * into c from public.onboarding_cases where id = p_case for update;
  if not found or c.stage in ('ACTIVE','REJECTED') then raise exception 'This order can no longer be cancelled.'; end if;
  if c.payment_verified_at is not null then raise exception 'The payment is already verified. Settle the refund with Finance before cancelling.'; end if;
  update public.onboarding_cases set stage = 'REJECTED', return_note = public.require_reason(p_reason), updated_at = now() where id = c.id;
  if c.lead_id is not null then update public.leads set response = 'Follow-up' where id = c.lead_id and response = 'Payment pending'; end if;
  perform public.onboarding_log(c.id, 'Order cancelled', p_reason);
end $$;
do $$ declare src text := pg_get_functiondef('public.submit_onboarding_case(uuid)'::regprocedure); begin
  src := replace(replace(src, 'Sent to the manager', 'Sent to Compliance'), $q$set stage = 'MANAGER_REVIEW',$q$, $q$set stage = 'MANAGER_REVIEW', kyc_status = 'Pending',$q$);
  if position($q$kyc_status = 'Pending'$q$ in src) = 0 then raise exception 'Unexpected definition of submit_onboarding_case'; end if;
  execute src; end $$;

-- One row per client: the latest paid period, active if any period covers today.
create function public.list_subscribers()
returns table (id uuid, client_id text, client_name text, phone text, email text, plan text, amount numeric, invoice_no text, start_date date, end_date date, status text, owner_name text, owner_id text)
language sql stable security definer set search_path = '' as $$
  with today as (select (now() at time zone 'Asia/Kolkata')::date as d)
  select distinct on (c.client_id) c.id, c.client_id, c.client_name, c.phone, c.email, c.service_name, c.amount, c.invoice_no, min(c.start_date) over (partition by c.client_id), c.end_date,
    case when bool_or(today.d between c.start_date and c.end_date) over (partition by c.client_id) then 'Active' when c.end_date < today.d then 'Expired' else 'Not active' end, c.owner_name, c.owner_id
  from public.onboarding_cases c, today where c.stage = 'ACTIVE' and public.portal_access_active() and (public.acts_as('admin','research','compliance') or public.can_view_onboarding(c.owner_id))
  order by c.client_id, c.end_date desc;
$$;

-- Research --------------------------------------------------------------------
create table public.research_calls (id uuid primary key default gen_random_uuid(), symbol text not null, side text not null check (side in ('Buy','Sell')), entry numeric not null check (entry > 0),
  target numeric not null check (target > 0), stop_loss numeric not null check (stop_loss > 0), note text not null default '', status text not null default 'Pending approval' check (status in ('Pending approval','Approved','Rejected','Closed')),
  author_id text not null, author_name text not null default '', reviewed_by text, reviewed_at timestamptz, reason text, shared_at timestamptz, shared_with integer, result text check (result in ('Target hit','Stop loss hit','Closed early')),
  exit_price numeric check (exit_price > 0), closed_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check ((side = 'Buy' and stop_loss < entry and entry < target) or (side = 'Sell' and target < entry and entry < stop_loss)));
create table public.market_notes (id uuid primary key default gen_random_uuid(), title text not null, body text not null, author_name text not null default '', created_at timestamptz not null default now());

create function public.save_research_call(p_id uuid, p_symbol text, p_side text, p_entry numeric, p_target numeric, p_stop numeric, p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare r public.research_calls%rowtype; me public.employees%rowtype := public.onboarding_actor();
begin
  perform public.require_role('Only Research can write research calls.', 'research');
  if btrim(coalesce(p_symbol, '')) = '' then raise exception 'Enter the stock or contract.'; end if;
  if p_side is null or p_side not in ('Buy','Sell') or p_entry is null or p_target is null or p_stop is null or least(p_entry, p_target, p_stop) <= 0 then raise exception 'Enter the side, entry, target and stop loss.'; end if;
  if p_side = 'Buy' and not (p_stop < p_entry and p_entry < p_target) then raise exception 'For a Buy, the stop loss must be below the entry and the target above it.'; end if;
  if p_side = 'Sell' and not (p_target < p_entry and p_entry < p_stop) then raise exception 'For a Sell, the target must be below the entry and the stop loss above it.'; end if;
  if p_id is null then
    insert into public.research_calls(symbol, side, entry, target, stop_loss, note, author_id, author_name) values (upper(btrim(p_symbol)), p_side, p_entry, p_target, p_stop, left(coalesce(p_note, ''), 2000), me.id, me.name) returning * into r;
  else
    select * into r from public.research_calls where id = p_id for update;
    if not found or r.status not in ('Pending approval','Rejected') then raise exception 'An approved call cannot be edited. Close it and write a new one.'; end if;
    update public.research_calls set symbol = upper(btrim(p_symbol)), side = p_side, entry = p_entry, target = p_target, stop_loss = p_stop, note = left(coalesce(p_note, ''), 2000), status = 'Pending approval', reason = null, updated_at = now() where id = p_id;
  end if;
  return r.id;
end $$;
create function public.review_research_call(p_id uuid, p_approve boolean, p_reason text default '')
returns void language plpgsql security definer set search_path = '' as $$
declare r public.research_calls%rowtype;
begin
  perform public.require_role('Only Compliance can approve research calls.', 'compliance');
  select * into r from public.research_calls where id = p_id for update;
  if not found or r.status <> 'Pending approval' then raise exception 'This call was already decided.'; end if;
  if r.author_id = public.current_employee_id() then raise exception 'You cannot approve your own call.' using errcode = '42501'; end if;
  update public.research_calls set status = case when p_approve is true then 'Approved' else 'Rejected' end, reason = case when p_approve is true then null else public.require_reason(p_reason) end,
    reviewed_by = public.onboarding_actor_name(), reviewed_at = now(), updated_at = now() where id = p_id;
end $$;
create function public.share_research_call(p_id uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  perform public.require_role('Only Research can share calls.', 'research');
  select count(*) into n from public.list_subscribers() where status = 'Active';
  if n = 0 then raise exception 'There are no active subscribers yet.'; end if;
  update public.research_calls set shared_at = now(), shared_with = n, updated_at = now() where id = p_id and status = 'Approved' and shared_at is null;
  if not found then raise exception 'Only an approved call can be shared, and only once.'; end if;
  return n;
end $$;
create function public.close_research_call(p_id uuid, p_result text, p_exit numeric)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_role('Only Research can close calls.', 'research');
  if p_result is null or p_result not in ('Target hit','Stop loss hit','Closed early') or p_exit is null or p_exit <= 0 then raise exception 'Choose the result and enter the exit price.'; end if;
  update public.research_calls set status = 'Closed', result = p_result, exit_price = p_exit, closed_at = now(), updated_at = now() where id = p_id and status = 'Approved';
  if not found then raise exception 'Only an approved call can be closed.'; end if;
end $$;
create function public.add_market_note(p_title text, p_body text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_role('Only Research can write market notes.', 'research');
  if btrim(coalesce(p_title, '')) = '' or btrim(coalesce(p_body, '')) = '' then raise exception 'Enter a title and the note.'; end if;
  insert into public.market_notes(title, body, author_name) values (left(btrim(p_title), 200), left(btrim(p_body), 10000), public.onboarding_actor_name());
end $$;

-- Compliance: call audit and complaints ----------------------------------------
create table public.call_audits (call_id text primary key references public.call_logs(id) on delete cascade, passed boolean not null, note text not null default '', reviewed_by text not null, created_at timestamptz not null default now());
create function public.call_audit_list(p_reviewed boolean)
returns table (id text, caller text, client text, phone text, outcome text, notes text, seconds numeric, called_at timestamptz, passed boolean, audit_note text, reviewed_by text)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_role('Only Compliance can audit calls.', 'compliance');
  return query select c.id, c."employeeName", c."clientName", c."clientPhone", c.disposition, c."callNotes", c."durationSeconds", c.created, a.passed, a.note, a.reviewed_by
    from public.call_logs c left join public.call_audits a on a.call_id = c.id where (a.call_id is not null) = p_reviewed
    -- A stable daily sample, so the list does not reshuffle while someone works through it.
    order by case when p_reviewed then null else md5(c.id || current_date::text) end, a.created_at desc limit case when p_reviewed then 200 else 20 end;
end $$;
create function public.audit_call(p_call text, p_passed boolean, p_note text default '')
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_role('Only Compliance can audit calls.', 'compliance');
  insert into public.call_audits(call_id, passed, note, reviewed_by) values (p_call, p_passed, case when p_passed then left(coalesce(p_note, ''), 1000) else public.require_reason(p_note) end, public.onboarding_actor_name());
end $$;

create table public.complaints (id uuid primary key default gen_random_uuid(), client_name text not null, phone text not null default '', subject text not null, details text not null, status text not null default 'Open' check (status in ('Open','In progress','Resolved','Closed')),
  assigned_to text not null default '', history jsonb not null default '[]', created_by text not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create function public.save_complaint(p_id uuid, p_client text, p_phone text, p_subject text, p_details text, p_assigned text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_role('Only Compliance can record complaints.', 'compliance');
  if btrim(coalesce(p_client, '')) = '' or btrim(coalesce(p_subject, '')) = '' or btrim(coalesce(p_details, '')) = '' then raise exception 'Enter the client, subject and details.'; end if;
  insert into public.complaints(client_name, phone, subject, details, assigned_to, created_by) values (btrim(p_client), btrim(coalesce(p_phone, '')), btrim(p_subject), left(p_details, 5000), btrim(coalesce(p_assigned, '')), public.onboarding_actor_name());
end $$;
create function public.update_complaint(p_id uuid, p_status text, p_assigned text, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.complaints%rowtype; note text := public.require_reason(p_note);
begin
  perform public.require_role('Only Compliance can update complaints.', 'compliance');
  select * into c from public.complaints where id = p_id for update;
  if not found or c.status = 'Closed' then raise exception 'This complaint is closed.'; end if;
  if p_status = 'Closed' and c.status <> 'Resolved' then raise exception 'Resolve the complaint before closing it.'; end if;
  update public.complaints set status = p_status, assigned_to = btrim(coalesce(p_assigned, assigned_to)), updated_at = now(),
    history = jsonb_build_array(jsonb_build_object('status', p_status, 'note', note, 'who', public.onboarding_actor_name(), 'at', now())) || history where id = p_id;
end $$;

-- HR ----------------------------------------------------------------------------
create function public.add_employee(p_name text, p_email text, p_phone text, p_role text, p_department text, p_title text, p_join date, p_salary numeric)
returns text language plpgsql security definer set search_path = '' as $$
declare new_id text;
begin
  perform public.require_role('Only HR or Admin can add employees.', 'hr', 'admin');
  if length(btrim(coalesce(p_name, ''))) < 2 then raise exception 'Enter the employee''s name.'; end if;
  if coalesce(p_email, '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid work email.'; end if;
  if p_role is null or p_role not in ('employee','team_leader','manager','hr','admin','finance','compliance','research') then raise exception 'Choose a role.'; end if;
  if p_join is null then raise exception 'Enter the joining date.'; end if;
  if coalesce(p_salary, 0) < 0 then raise exception 'Enter a valid salary.'; end if;
  if exists (select 1 from public.employees where lower(btrim(email)) = lower(btrim(p_email))) then raise exception 'An employee with this email already exists.'; end if;
  insert into public.employees(name, email, phone, role, department, title, "joinDate", status, salary) values (btrim(p_name), lower(btrim(p_email)), btrim(coalesce(p_phone, '')), p_role, btrim(coalesce(p_department, '')), btrim(coalesce(p_title, '')), p_join::text, 'Active', coalesce(p_salary, 0)) returning id into new_id;
  return new_id;
end $$;
create function public.save_team(p_id uuid, p_name text, p_manager uuid, p_leader uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_role('Only an admin can change teams.', 'admin');
  if btrim(coalesce(p_name, '')) = '' then raise exception 'Enter a team name.'; end if;
  if p_leader is not null and not exists (select 1 from public.user_roles where user_id = p_leader and role = 'team_lead') then raise exception 'Choose someone with the Team leader role.'; end if;
  if p_id is null then insert into public.teams(name, manager_user_id, leader_user_id, created_by) values (btrim(p_name), p_manager, p_leader, auth.uid());
  else update public.teams set name = btrim(p_name), manager_user_id = p_manager, leader_user_id = p_leader, updated_by = auth.uid(), updated_at = now() where id = p_id; end if;
end $$;

create unique index if not exists attendance_one_per_day on public.attendance ("employeeId", date);
create function public.set_attendance(p_employee text, p_date date, p_status text)
returns void language plpgsql security definer set search_path = '' as $$
declare e public.employees%rowtype;
begin
  perform public.require_role('Only HR can record attendance.', 'hr');
  if p_status is null or p_status not in ('Present','Absent','Half day','On leave') then raise exception 'Choose the attendance status.'; end if;
  if p_date is null or p_date > (now() at time zone 'Asia/Kolkata')::date then raise exception 'Attendance cannot be recorded for a future date.'; end if;
  select * into strict e from public.employees where id = p_employee;
  insert into public.attendance("employeeId","employeeName",department,date,status) values (e.id, e.name, e.department, p_date::text, p_status)
    on conflict ("employeeId", date) do update set status = excluded.status, updated = now();
end $$;
create function public.apply_leave(p_type text, p_start date, p_end date, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare me public.employees%rowtype := public.onboarding_actor();
begin
  if p_type is null or p_type not in ('Paid Time Off','Sick Leave','Compensatory Off','Unpaid Leave') then raise exception 'Choose the leave type.'; end if;
  if p_start is null or p_end is null then raise exception 'Choose the dates.'; end if;
  insert into public.leaves("employeeId","employeeName",department,type,"startDate","endDate","daysCount",reason,status,"appliedAt") values (me.id, me.name, me.department, p_type, p_start::text, p_end::text, p_end - p_start + 1, public.require_reason(p_reason), 'Pending', now()::text);
end $$;
create function public.decide_leave(p_id text, p_approve boolean, p_reason text default '')
returns void language plpgsql security definer set search_path = '' as $$
declare v public.leaves%rowtype;
begin
  perform public.require_role('Only HR or a manager can decide leave.', 'hr', 'manager');
  select * into v from public.leaves where id = p_id for update;
  if not found or v.status <> 'Pending' then raise exception 'This request was already decided.'; end if;
  if v."employeeId" not in (select employee_id from public.visible_staff()) then raise exception 'This person is not in your team.' using errcode = '42501'; end if;
  if v."employeeId" = public.current_employee_id() then raise exception 'You cannot decide your own leave.' using errcode = '42501'; end if;
  update public.leaves set status = case when p_approve is true then 'Approved' else 'Declined' end, "approvedBy" = public.onboarding_actor_name(),
    "managerNote" = case when p_approve is true then coalesce(p_reason, '') else public.require_reason(p_reason) end, updated = now() where id = p_id;
end $$;

create table public.payroll_items (id uuid primary key default gen_random_uuid(), month date not null check (extract(day from month) = 1), employee_id text not null references public.employees(id), employee_name text not null,
  gross numeric not null check (gross >= 0), additions numeric not null default 0 check (additions >= 0), deductions numeric not null default 0 check (deductions >= 0), net numeric generated always as (gross + additions - deductions) stored check (gross + additions - deductions >= 0),
  absent_days numeric not null default 0, note text not null default '', status text not null default 'Draft' check (status in ('Draft','With Finance','Paid')), prepared_by text not null default '', paid_by text, paid_at timestamptz, reference text, unique (month, employee_id));
create function public.prepare_payroll(p_month date)
returns integer language plpgsql security definer set search_path = '' as $$
declare m date := date_trunc('month', p_month)::date; n integer;
begin
  perform public.require_role('Only HR can prepare payroll.', 'hr');
  if m is null or m > current_date then raise exception 'Choose the current month or an earlier one.'; end if;
  insert into public.payroll_items(month, employee_id, employee_name, gross, absent_days, prepared_by)
    select m, e.id, e.name, coalesce((select p.gross from public.payroll_items p where p.employee_id = e.id and p.month < m and p.gross > 0 order by p.month desc limit 1), e.salary, 0), (select coalesce(sum(case a.status when 'Absent' then 1 when 'Half day' then 0.5 else 0 end), 0) from public.attendance a where a."employeeId" = e.id and left(a.date, 7) = to_char(m, 'YYYY-MM')), public.onboarding_actor_name()
    from public.employees e where coalesce(e.status, '') <> 'Inactive' on conflict (month, employee_id) do nothing;
  get diagnostics n = row_count; return n;
end $$;
create function public.update_payroll_item(p_id uuid, p_gross numeric, p_additions numeric, p_deductions numeric, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_role('Only HR can prepare payroll.', 'hr');
  if p_gross < 0 or p_additions < 0 or p_deductions < 0 or p_gross + p_additions - p_deductions < 0 then raise exception 'Deductions cannot be more than the salary.'; end if;
  update public.payroll_items set gross = p_gross, additions = p_additions, deductions = p_deductions, note = left(coalesce(p_note, ''), 500) where id = p_id and status = 'Draft';
  if not found then raise exception 'This salary was already sent to Finance.'; end if;
end $$;
create function public.send_payroll(p_month date)
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  perform public.require_role('Only HR can send payroll.', 'hr');
  if exists (select 1 from public.payroll_items where month = p_month and status = 'Draft' and net = 0) then raise exception 'Some employees have no salary. Enter it before sending.'; end if;
  update public.payroll_items set status = 'With Finance' where month = p_month and status = 'Draft'; get diagnostics n = row_count;
  if n = 0 then raise exception 'There is nothing to send for this month.'; end if; return n;
end $$;
create function public.mark_salary_paid(p_id uuid, p_reference text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_role('Only Finance can mark salaries as paid.', 'finance');
  if length(btrim(coalesce(p_reference, ''))) < 3 then raise exception 'Enter the payment reference.'; end if;
  update public.payroll_items set status = 'Paid', paid_by = public.onboarding_actor_name(), paid_at = now(), reference = btrim(p_reference) where id = p_id and status = 'With Finance';
  if not found then raise exception 'This salary is not waiting for payment.'; end if;
end $$;

create table public.exits (id uuid primary key default gen_random_uuid(), employee_id text not null unique references public.employees(id), employee_name text not null, last_day date not null, reason text not null,
  handover boolean not null default false, assets boolean not null default false, settlement boolean not null default false, started_by text not null, completed_by text, completed_at timestamptz, created_at timestamptz not null default now());
create function public.start_exit(p_employee text, p_last_day date, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_role('Only HR can start an exit.', 'hr');
  if p_last_day is null then raise exception 'Enter the last working day.'; end if;
  if exists (select 1 from public.exits where employee_id = p_employee) then raise exception 'An exit is already recorded for this person.'; end if;
  insert into public.exits(employee_id, employee_name, last_day, reason, started_by) select id, name, p_last_day, public.require_reason(p_reason), public.onboarding_actor_name() from public.employees where id = p_employee;
end $$;
create function public.set_exit_step(p_id uuid, p_step text, p_done boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_role('Only HR can update an exit.', 'hr');
  if p_step not in ('handover','assets','settlement') then raise exception 'Unknown step.'; end if;
  update public.exits set handover = case when p_step = 'handover' then p_done else handover end, assets = case when p_step = 'assets' then p_done else assets end, settlement = case when p_step = 'settlement' then p_done else settlement end where id = p_id and completed_at is null;
end $$;
-- Closes the login. Uncalled leads go back to the pool; called ones go to the team leader.
create function public.complete_exit(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare x public.exits%rowtype; lead_ids text[]; who text := public.onboarding_actor_name(); boss public.employees%rowtype;
begin
  perform public.require_role('Only HR can complete an exit.', 'hr');
  select * into x from public.exits where id = p_id for update;
  if not found or x.completed_at is not null then raise exception 'This exit is already complete.'; end if;
  if not (x.handover and x.assets and x.settlement) then raise exception 'Finish every exit step first.'; end if;
  perform public.deactivate_directory_employee(x.employee_id);
  select e.* into boss from public.profiles p join public.team_members m on m.user_id = p.id join public.teams t on t.id = m.team_id join public.profiles lp on lp.id = t.leader_user_id join public.employees e on e.id = lp.employee_id
    where p.employee_id = x.employee_id and e.id <> x.employee_id and lp.access_disabled_at is null limit 1;
  with moved as (update public.leads set "assignedToId" = case when crm_status = 'New' then '' else coalesce(boss.id, '') end, "assignedToName" = case when crm_status = 'New' then '' else coalesce(boss.name, '') end,
      "teamLeaderId" = case when crm_status = 'New' then '' else coalesce(boss.id, '') end, "isTeamPool" = false, "assignedAt" = now()::text, "assignedById" = '', "assignedByName" = who
    where "assignedToId" = x.employee_id and crm_status not in ('Converted','Do not call') returning id)
  insert into public.lead_events(lead_id, kind, note, actor_name) select id, 'Reassigned', x.employee_name || ' left', who from moved;
  update public.exits set completed_at = now(), completed_by = who where id = p_id;
end $$;

-- Overview, performance, activity ------------------------------------------------
create function public.desk_counts()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare wide boolean := public.acts_as('admin','finance','compliance'); staff text[] := array(select employee_id from public.visible_staff()); today date := (now() at time zone 'Asia/Kolkata')::date; o jsonb; l jsonb; s jsonb;
begin
  if not public.portal_access_active() then raise exception 'Your CRM access is not active.' using errcode = '42501'; end if;
  select jsonb_build_object('intake', count(*) filter (where stage = 'INTAKE_REVIEW'), 'payment', count(*) filter (where stage = 'PAYMENT'), 'payment_review', count(*) filter (where stage = 'PAYMENT_REVIEW'), 'documents', count(*) filter (where stage = 'DOCUMENTS'),
    'kyc', count(*) filter (where stage = 'MANAGER_REVIEW'), 'consent', count(*) filter (where stage = 'CONSENT'), 'activation', count(*) filter (where stage = 'ACTIVATION'), 'returned', count(*) filter (where return_note is not null and stage in ('PAYMENT','DOCUMENTS')),
    'sales_month', coalesce(sum(amount) filter (where payment_verified_at >= date_trunc('month', today::timestamp) at time zone 'Asia/Kolkata'), 0)) into o from public.onboarding_cases where wide or owner_id = any(staff);
  select jsonb_build_object('total', count(*), 'pool', count(*) filter (where coalesce("assignedToId", '') = ''), 'uncalled', count(*) filter (where crm_status = 'New' and coalesce("assignedToId", '') <> ''),
    'overdue', count(*) filter (where crm_status in ('Call back','Interested','Follow-up','Not reachable') and coalesce("callbackDate", '') <> '' and left("callbackDate", 10) < today::text),
    'due_today', count(*) filter (where crm_status in ('Call back','Interested','Follow-up','Not reachable') and left("callbackDate", 10) = today::text)) into l
    from public.leads where id not like 'lead-pool-gen-%' and (public.acts_as('admin') or "assignedToId" = any(staff) or (public.acts_as('manager') and coalesce("assignedToId", '') = ''));
  select jsonb_build_object('active', count(*) filter (where status = 'Active'), 'expired', count(*) filter (where status = 'Expired'), 'expiring', count(*) filter (where status = 'Active' and end_date <= today + 30)) into s from public.list_subscribers();
  return jsonb_build_object('orders', o, 'leads', l, 'subscribers', s,
    'calls_today', (select count(*) from public.call_logs where created >= today::timestamp at time zone 'Asia/Kolkata' and (wide or "employeeId" = any(staff))),
    'requests', (select count(*) from public.list_lead_requests() where status = 'Pending' and not mine),
    'leave', case when public.acts_as('hr','manager') then (select count(*) from public.leaves where status = 'Pending' and "employeeId" = any(staff)) else 0 end,
    'research', case when public.acts_as('compliance','research') then (select count(*) from public.research_calls where status = 'Pending approval') else 0 end,
    'complaints', case when public.acts_as('compliance') then (select count(*) from public.complaints where status <> 'Closed') else 0 end,
    'salaries', case when public.acts_as('finance') then (select count(*) from public.payroll_items where status = 'With Finance') else 0 end,
    'exits', case when public.acts_as('hr') then (select count(*) from public.exits where completed_at is null) else 0 end,
    'employees', case when public.acts_as('hr','admin') then (select count(*) from public.employees where coalesce(status, '') <> 'Inactive') else 0 end);
end $$;

create function public.performance(p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare a timestamptz := p_from::timestamp at time zone 'Asia/Kolkata'; b timestamptz := (p_to + 1)::timestamp at time zone 'Asia/Kolkata';
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then raise exception 'Choose a valid date range.'; end if;
  return jsonb_build_object('people', coalesce((select jsonb_agg(x order by x.sales desc, x.calls desc, x.name) from (
      select v.employee_id as id, v.name, v.role, v.team,
        (select count(*) from public.call_logs c where c."employeeId" = v.employee_id and c.created >= a and c.created < b)::int as calls,
        (select count(*) from public.call_logs c where c."employeeId" = v.employee_id and c.created >= a and c.created < b and c.disposition = 'Interested')::int as interested,
        (select count(*) from public.onboarding_cases o where o.owner_id = v.employee_id and o.created_at >= a and o.created_at < b and o.stage <> 'REJECTED')::int as orders,
        (select count(*) from public.onboarding_cases o where o.owner_id = v.employee_id and o.payment_verified_at >= a and o.payment_verified_at < b)::int as paid,
        (select coalesce(sum(o.amount), 0) from public.onboarding_cases o where o.owner_id = v.employee_id and o.payment_verified_at >= a and o.payment_verified_at < b) as sales
      from public.visible_staff() v where v.role in ('employee','team_lead')) x), '[]'::jsonb),
    'days', (select jsonb_agg(jsonb_build_object('day', d::date,
        'calls', (select count(*) from public.call_logs c where c."employeeId" in (select employee_id from public.visible_staff()) and (c.created at time zone 'Asia/Kolkata')::date = d::date),
        'sales', (select coalesce(sum(o.amount), 0) from public.onboarding_cases o where o.owner_id in (select employee_id from public.visible_staff()) and (o.payment_verified_at at time zone 'Asia/Kolkata')::date = d::date)) order by d)
      from generate_series(greatest(p_from, p_to - 30), p_to, interval '1 day') d));
end $$;

create function public.activity_log(p_search text default '', p_from date default null, p_to date default null, p_offset integer default 0)
returns table (id text, at timestamptz, who text, action text, entity text, entity_id text, changed text[]) language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_role('Only a super admin can open the activity log.', 'super_admin');
  return query select g.id::text, g.created_at, coalesce(p.display_name, 'CRM'), g.action, g.entity_type, g.entity_id,
      array(select n.key from jsonb_each(coalesce(g.after_data, '{}'::jsonb)) n where g.before_data is not null and n.value is distinct from g.before_data -> n.key and n.key not in ('updated','updated_at','version') limit 8)
    from public.audit_logs g left join public.profiles p on p.id = g.actor_id
    where (p_from is null or g.created_at >= p_from::timestamp at time zone 'Asia/Kolkata') and (p_to is null or g.created_at < (p_to + 1)::timestamp at time zone 'Asia/Kolkata')
      and (coalesce(p_search, '') = '' or p.display_name ilike '%' || p_search || '%' or g.entity_type ilike '%' || p_search || '%' or g.action ilike '%' || p_search || '%')
    order by g.created_at desc limit 51 offset greatest(p_offset, 0);
end $$;

-- Access -------------------------------------------------------------------------
do $$ declare t text; begin
  foreach t in array array['lead_events','terms_versions','plans','research_calls','market_notes','call_audits','complaints','payroll_items','exits'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    if t not in ('lead_events','call_audits') then
      execute format('grant select on public.%I to authenticated', t);
      execute format('create trigger audit_business_change after insert or update or delete on public.%I for each row execute function public.audit_business_change()', t);
    end if;
  end loop; end $$;
revoke all on sequence public.invoice_number from public, anon, authenticated;
create policy plans_read on public.plans for select to authenticated using (public.portal_access_active());
grant insert, update on public.plans to authenticated;
create policy plans_add on public.plans for insert to authenticated with check (public.acts_as('admin'));
create policy plans_change on public.plans for update to authenticated using (public.acts_as('admin')) with check (public.acts_as('admin'));
create policy terms_read on public.terms_versions for select to authenticated using (public.acts_as('admin','compliance'));
create policy research_read on public.research_calls for select to authenticated using (public.acts_as('research','compliance'));
create policy notes_read on public.market_notes for select to authenticated using (public.acts_as('research'));
create policy complaints_read on public.complaints for select to authenticated using (public.acts_as('compliance'));
create policy payroll_read on public.payroll_items for select to authenticated using (public.acts_as('hr') or (status <> 'Draft' and public.acts_as('finance')));
create policy exits_read on public.exits for select to authenticated using (public.acts_as('hr'));

do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in (
    'acts_as','require_role','require_reason','visible_staff','lead_crm_status','list_leads','lead_history','my_queue','record_call','create_order','add_lead','save_allocation','allocate_leads','allocation_board','request_leads',
    'list_lead_requests','decide_lead_request','can_view_kyc','can_view_document','can_view_case','list_orders','review_kyc','save_terms','send_terms','record_consent','send_invoice','activate_subscription','cancel_order','list_subscribers',
    'save_research_call','review_research_call','share_research_call','close_research_call','add_market_note','call_audit_list','audit_call','save_complaint','update_complaint','add_employee','save_team','set_attendance','apply_leave','decide_leave',
    'prepare_payroll','update_payroll_item','send_payroll','mark_salary_paid','start_exit','set_exit_step','complete_exit','desk_counts','performance','activity_log') loop
    execute format('revoke all on function %s from public, anon', f.sig);
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop; end $$;
notify pgrst, 'reload schema';
commit;
