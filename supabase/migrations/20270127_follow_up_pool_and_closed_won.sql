-- Search by number only, requests in several languages, the follow-up pool and closed won counts.
begin;

-- 1. A client is found by mobile number. A name gives no results.
create or replace function public.find_clients(p_query text)
returns table(ref text, name text, phone text, place text, kind text) language plpgsql stable security definer set search_path = '' as $$
declare q text := btrim(coalesce(p_query, '')); digits text := regexp_replace(q, '\D', '', 'g'); whole text := public.lead_phone_key(q);
begin
  perform public.require_role('Your role cannot search clients.', 'admin', 'manager', 'hr', 'team_lead', 'employee');
  if q !~ '^[+0-9 ()-]+$' then raise exception 'Search by mobile number. Names do not give results.'; end if;
  -- Part of a number would let someone work out the rest.
  if public.hides_client_numbers() and length(whole) <> 10 then raise exception 'Enter the full 10-digit number.'; end if;
  if length(digits) < 4 then raise exception 'Enter at least 4 digits of the number.'; end if;
  if length(whole) = 10 then digits := whole; end if;
  return query
  with hits as (
    select 'order:' || c.id as r, c.client_name as n, c.phone_key as k, concat_ws(', ', nullif(c.city, ''), nullif(c.state, '')) as p, case when c.stage = 'ACTIVE' then 'Client' else 'Order' end as t, 0 as rank, c.created_at as at
      from public.onboarding_cases c where position(digits in c.phone_key) > 0
    union all
    select 'lead:' || l.id, coalesce(l."clientName", ''), public.lead_phone_key(l.phone), concat_ws(', ', nullif(l.city, ''), nullif(l.state, '')), case when l.crm_status = 'Do not call' then 'Do not call' else 'Lead' end, 1, l.created
      from public.leads l where l.id not like 'lead-pool-gen-%' and position(digits in public.lead_phone_key(l.phone)) > 0),
  people as (select distinct on (h.k) h.* from hits h order by h.k, h.rank, h.at desc)
  select x.r, coalesce(nullif(x.n, ''), 'Unnamed client'), case when public.hides_client_numbers() then 'Number hidden' else x.k end, x.p, x.t from people x order by x.rank, x.n, x.k limit 25;
end $$;

-- 2. One request may name several languages. Each is answered on its own, because each has its own stock of leads.
drop function public.request_leads(text, integer);
create function public.request_leads(p_languages text[], p_count integer) returns integer language plpgsql security definer set search_path = '' as $$
declare wanted text[]; waiting text; asked integer;
begin
  if not public.portal_access_active() or not public.has_role(array['team_lead','employee']::public.app_role[]) or public.holds_role('senior_team_lead') then raise exception 'Only callers and team leaders can ask for leads.' using errcode = '42501'; end if;
  if coalesce(cardinality(p_languages), 0) = 0 or exists (select 1 from unnest(p_languages) x where public.canonical_lead_language(x) is null) then raise exception 'Choose at least one language.'; end if;
  if p_count is null or p_count not between 1 and 500 then raise exception 'Ask for 1 to 500 leads in each language.'; end if;
  wanted := array(select distinct public.canonical_lead_language(x) from unnest(p_languages) x);
  perform pg_advisory_xact_lock(hashtext('request_leads:' || auth.uid()::text));
  select string_agg(r.request_state, ', ' order by r.request_state) into waiting from public.lead_requests r where r.requester_id = auth.uid() and r.status = 'Pending' and r.request_state = any(wanted);
  if waiting is not null then raise exception 'You already have a request waiting for %.', waiting; end if;
  insert into public.lead_requests(requester_id, employee_id, request_state, quantity, request_scope)
    select auth.uid(), public.current_employee_id(), x, p_count, case when public.has_role(array['team_lead']::public.app_role[]) then 'Team' else 'Individual' end from unnest(wanted) x;
  get diagnostics asked = row_count; return asked;
end $$;

-- 3. Closed won: a client whose first payment Finance has verified. Renewals are not counted again.
create function public.closed_won() returns table(owner_id text, language text, won_at timestamptz) language sql stable security definer set search_path = '' as $$
  select distinct on (coalesce(nullif(c.phone_key, ''), c.id::text)) c.owner_id, coalesce(nullif(btrim(l.language), ''), 'Not set'), c.payment_verified_at
  from public.onboarding_cases c left join public.leads l on l.id = c.lead_id
  where c.payment_verified_at is not null and c.source <> 'RENEWAL' and c.stage <> 'REJECTED' order by coalesce(nullif(c.phone_key, ''), c.id::text), c.payment_verified_at;
$$;
create or replace function public.lead_pool() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_role('Your role cannot see the lead pool.', 'admin', 'manager', 'hr');
  return (with waiting as materialized (select coalesce(nullif(btrim(language), ''), 'Not set') as language, coalesce(nullif(btrim(state), ''), 'Not set') as state
      from public.leads where crm_status = 'New' and lead_request_id is null and id not like 'lead-pool-gen-%' and coalesce("assignedToId", '') = '' and coalesce("teamLeaderId", '') = ''),
    won as materialized (select w.language, count(*)::int n, count(*) filter (where w.won_at >= date_trunc('month', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata')::int as month from public.closed_won() w group by 1)
    select jsonb_build_object('total', (select count(*) from waiting),
      'languages', coalesce((select jsonb_agg(jsonb_build_object('name', x.language, 'n', x.n) order by x.n desc, x.language) from (select language, count(*)::int n from waiting group by 1) x), '[]'::jsonb),
      'states', coalesce((select jsonb_agg(jsonb_build_object('name', x.state, 'n', x.n) order by x.n desc, x.state) from (select state, count(*)::int n from waiting group by 1) x), '[]'::jsonb),
      'won', coalesce((select jsonb_agg(jsonb_build_object('name', w.language, 'n', w.n, 'month', w.month) order by w.n desc, w.language) from won w), '[]'::jsonb)));
end $$;
do $do$
declare was text := $a$'sales_month', coalesce(sum(amount)$a$; body text := pg_get_functiondef('public.desk_counts()'::regprocedure);
begin
  if position(was in body) = 0 then raise exception 'desk_counts has changed'; end if;
  execute replace(body, was, $b$'won', (select count(*) from public.closed_won() w where wide or w.owner_id = any(staff)), $b$ || was);
end $do$;

-- 4. The follow-up pool: every lead a client expects another call about, within what each role may see.
create function public.follow_up_pool() returns jsonb language sql stable security definer set search_path = '' as $$
  with today as (select to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM-DD') as d),
    pool as (select left(coalesce(l."callbackDate", ''), 10) as due from public.list_leads() l where l.crm_status in ('Call back','Interested','Follow-up','Not reachable'))
  select jsonb_build_object('total', count(*), 'overdue', count(*) filter (where due <> '' and due < d), 'today', count(*) filter (where due = d), 'later', count(*) filter (where due > d), 'undated', count(*) filter (where due = '')) from pool, today;
$$;
-- A follow-up without a date comes after those with one.
do $do$
declare was text := 'l."callbackDate", l."callbackTime"'; body text := pg_get_functiondef('public.list_leads()'::regprocedure);
begin
  if position(was in body) = 0 then raise exception 'list_leads has changed'; end if;
  execute replace(body, was, 'nullif(l."callbackDate", ''''), l."callbackTime"');
end $do$;
-- A follow-up can be given to another caller, also when nobody holds it.
create or replace function public.move_lead(p_lead text, p_to text, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
declare l public.leads%rowtype; target record; who text := public.onboarding_actor_name();
begin
  perform public.require_decider('Only a senior team leader, manager or admin can move a lead between callers.', 'senior_team_lead', 'manager', 'admin');
  p_reason := public.require_reason(p_reason);
  select * into l from public.leads where id = p_lead for update;
  if not found then raise exception 'This lead is not in your teams.' using errcode = '42501'; end if;
  if coalesce(l."assignedToId", '') = '' then
    if not public.holds_role('manager', 'admin') then raise exception 'This lead is not in your teams.' using errcode = '42501'; end if;
    if l.crm_status = 'New' then raise exception 'Give new leads out from Allocate.'; end if;
  elsif l."assignedToId" not in (select employee_id from public.visible_staff()) then raise exception 'This lead is not in your teams.' using errcode = '42501'; end if;
  if l.crm_status in ('Converted','Payment pending','Do not call') then raise exception 'This lead cannot be moved now.'; end if;
  select v.employee_id, v.name, v.team_id, le.id as leader_id, le.name as leader into target from public.visible_staff() v join public.profiles p on p.employee_id = v.employee_id and p.access_disabled_at is null
    join public.employees e on e.id = v.employee_id and coalesce(e.status, '') <> 'Inactive' left join public.teams t on t.id = v.team_id left join public.profiles lp on lp.id = t.leader_user_id left join public.employees le on le.id = lp.employee_id
    where v.employee_id = p_to and v.role in ('employee','team_lead');
  if not found then raise exception 'Choose an active caller in your teams.'; end if;
  if l."assignedToId" = p_to and l."isTeamPool" is not true then raise exception '% already holds this lead.', target.name; end if;
  update public.leads set "assignedToId" = target.employee_id, "assignedToName" = target.name, "teamId" = coalesce(target.team_id::text, ''), "teamLeaderId" = coalesce(target.leader_id, ''), "teamLeaderName" = coalesce(target.leader, ''),
    "isTeamPool" = false, "assignedAt" = now()::text, "assignedById" = coalesce(public.current_employee_id(), ''), "assignedByName" = who where id = p_lead;
  insert into public.lead_events(lead_id, kind, note, actor_name) values (p_lead, 'Reassigned', 'From ' || coalesce(nullif(l."assignedToName", ''), 'the pool') || ' to ' || target.name || ': ' || p_reason, who);
end $$;

revoke all on function public.closed_won(), public.request_leads(text[], integer), public.follow_up_pool() from public, anon, authenticated;
grant execute on function public.request_leads(text[], integer), public.follow_up_pool() to authenticated;
notify pgrst, 'reload schema';
commit;
