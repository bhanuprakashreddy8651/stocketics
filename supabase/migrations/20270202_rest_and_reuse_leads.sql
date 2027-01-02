-- Leads rest between calls, come back by themselves, and Closed won means the first payment is verified.
begin;
alter table public.auto_assign_settings add column tries integer not null default 4 check (tries between 2 and 10), add column miss_days integer not null default 15 check (miss_days between 1 and 365), add column refuse_days integer not null default 30 check (refuse_days between 7 and 365);
create table public.lead_rest (lead_id text primary key references public.leads(id) on delete cascade, misses integer not null default 0, refusals integer not null default 0, rest_until date);
create index lead_rest_until on public.lead_rest (rest_until) where rest_until is not null;
alter table public.lead_rest enable row level security; revoke all on public.lead_rest from public, anon, authenticated;
-- A lead that goes back to the pool starts its tries again. How often it refused is remembered.
create function public.end_rest() returns trigger language plpgsql security definer set search_path = '' as $$
begin update public.lead_rest set misses = 0, rest_until = null where lead_id = new.id; return null; end $$;
create trigger end_rest after update of response, status, "isDND" on public.leads for each row when (new.crm_status = 'New' and old.crm_status <> 'New') execute function public.end_rest();
-- Refusals saved before this update rest from their last call.
insert into public.lead_rest(lead_id, refusals, rest_until) select id, 1, left("lastContactDate", 10)::date + 30 from public.leads where crm_status = 'Not interested' and id not like 'lead-pool-gen-%' and left(coalesce("lastContactDate", ''), 10) ~ '^20\d\d-(0[1-9]|1[0-2])-([01]\d|2[0-8])$';

-- The next try after a missed call: further apart each time, at another hour, and never on a Sunday.
create function public.next_try(p_misses integer) returns timestamptz language sql stable set search_path = '' as $$
  select ((d + case when extract(dow from d) = 0 then 1 else 0 end) + (array[time '17:00', time '10:30', time '13:00'])[(greatest(p_misses, 1) - 1) % 3 + 1]) at time zone 'Asia/Kolkata'
  from (select (now() at time zone 'Asia/Kolkata')::date + least(greatest(p_misses, 1), 7) as d) x;
$$;
-- What saving each response will do to this lead, so the caller sees it before saving.
create function public.call_plan(p_lead text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('missed', coalesce(r.misses, 0) + 1, 'tries', s.tries, 'rests', coalesce(r.misses, 0) + 1 >= s.tries, 'next', public.next_try(coalesce(r.misses, 0) + 1), 'miss_days', s.miss_days,
      'refused', coalesce(r.refusals, 0) + 1, 'last', coalesce(r.refusals, 0) + 1 >= 3, 'refuse_days', s.refuse_days * (coalesce(r.refusals, 0) + 1), 'auto', s.enabled)
  from public.leads l cross join public.auto_assign_settings s left join public.lead_rest r on r.lead_id = l.id where l.id = p_lead and l."assignedToId" = public.current_employee_id() and public.portal_access_active();
$$;
create function public.plan_rest(p_lead text, p_outcome text, p_timed boolean) returns timestamptz language plpgsql security definer set search_path = '' as $$
declare s public.auto_assign_settings%rowtype; r public.lead_rest%rowtype; today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  select * into s from public.auto_assign_settings;
  insert into public.lead_rest(lead_id, misses, refusals) values (p_lead, (p_outcome = 'Not reachable')::int, (p_outcome = 'Not interested')::int)
    on conflict (lead_id) do update set misses = case when p_outcome = 'Not reachable' then public.lead_rest.misses + 1 else 0 end, refusals = public.lead_rest.refusals + (p_outcome = 'Not interested')::int, rest_until = null returning * into r;
  if p_outcome = 'Not interested' and r.refusals < 3 then update public.lead_rest set rest_until = today + s.refuse_days * r.refusals where lead_id = p_lead; end if;
  if p_outcome = 'Not reachable' and not p_timed then
    if r.misses < s.tries then return public.next_try(r.misses); end if;
    update public.lead_rest set rest_until = today + s.miss_days where lead_id = p_lead;
  end if;
  return null;
end $$;

create or replace function public.follow_up_stock() returns table(id text, language text, status text, holder text, ready boolean) language sql stable security definer set search_path = '' as $$
  with me as materialized (select public.holds_role('admin','hr') as everything, array(select employee_id from public.visible_staff()) as staff, (now() at time zone 'Asia/Kolkata')::date as today)
  select l.id, coalesce(nullif(btrim(l.language), ''), 'Not set'), l.crm_status, coalesce(l."assignedToId", ''),
    case when r.rest_until is not null then r.rest_until <= me.today else l.crm_status <> 'Not interested' and left(coalesce(l."callbackDate", ''), 10) < me.today::text and left(coalesce(l."lastContactDate", ''), 10) < me.today::text end
  from public.leads l cross join me left join public.lead_rest r on r.lead_id = l.id where (l.crm_status in ('Interested','Call back','Follow-up','Not reachable') or (l.crm_status = 'Not interested' and r.rest_until is not null)) and l.id not like 'lead-pool-gen-%'
    and (me.everything or coalesce(l."assignedToId", '') = '' or l."assignedToId" = any(me.staff));
$$;

-- Clients who can be given to a team again: agreed but never paid, or the subscription ended without a renewal.
create function public.won_stock() returns table(case_id uuid, lead_id text, language text, kind text, holder text, ready boolean) language sql stable security definer set search_path = '' as $$
  with me as materialized (select public.holds_role('admin','hr') as everything, array(select employee_id from public.visible_staff()) as staff, (now() at time zone 'Asia/Kolkata')::date as today)
  select c.id, c.lead_id, coalesce(nullif(btrim(l.language), ''), 'Not set'), k.kind, c.owner_id,
    k.kind in ('Unpaid','Ended') and c.updated_at < now() - interval '3 days' and not exists (select 1 from public.onboarding_events e where e.case_id = c.id and e.action like 'Client called%' and e.created_at > now() - interval '3 days')
  from public.onboarding_cases c cross join me left join public.leads l on l.id = c.lead_id
  cross join lateral (select case when c.payment_verified_at is null and c.stage = 'PAYMENT' and c.return_note is null and c.lead_id is not null and c.source <> 'RENEWAL' then 'Unpaid' when c.payment_verified_at is null then 'Checking' when c.stage = 'ACTIVE' and c.end_date < me.today then 'Ended' when c.stage = 'ACTIVE' then 'Active' else 'Starting' end as kind) k
  where c.stage <> 'REJECTED' and (me.everything or c.owner_id = any(me.staff)) and (c.source <> 'RENEWAL' or c.payment_verified_at is not null)
    and not exists (select 1 from public.onboarding_cases n where n.phone_key = c.phone_key and n.phone_key <> '' and n.created_at > c.created_at and n.stage <> 'REJECTED' and (n.payment_verified_at is not null or k.kind = 'Ended'));
$$;
create function public.give_won(p_language text, p_kind text, p_count integer, p_team uuid, p_employee text default null) returns integer language plpgsql security definer set search_path = '' as $$
declare t public.teams%rowtype; leader public.employees%rowtype; target public.employees%rowtype; team boolean := coalesce(p_employee, '') = ''; x record; given integer := 0; who text := public.onboarding_actor_name();
begin
  perform public.require_decider('Only a manager, HR or admin can give clients out again.', 'manager', 'hr', 'admin');
  if p_count is null or p_count not between 1 and 500 then raise exception 'Enter a number from 1 to 500.'; end if;
  if p_kind is null or p_kind not in ('Unpaid','Ended') then raise exception 'Choose which clients to give.'; end if;
  select * into t from public.teams where id = p_team;
  if not found then raise exception 'Choose a team.'; end if;
  if not public.holds_role('admin', 'hr') and auth.uid() is distinct from t.manager_user_id then raise exception 'Choose your own team.' using errcode = '42501'; end if;
  select e.* into leader from public.employees e join public.profiles p on p.employee_id = e.id where p.id = t.leader_user_id and p.access_disabled_at is null;
  if team then
    if leader.id is null then raise exception 'This team needs an active team leader.'; end if; target := leader;
  else
    select e.* into target from public.employees e join public.profiles p on p.employee_id = e.id where e.id = p_employee and p.access_disabled_at is null
      and coalesce(e.status, '') <> 'Inactive' and (p.id = t.leader_user_id or exists (select 1 from public.team_members m where m.team_id = t.id and m.user_id = p.id));
    if not found then raise exception 'Choose an active caller in this team.'; end if;
  end if;
  for x in select c.id, c.lead_id from public.onboarding_cases c join public.won_stock() s on s.case_id = c.id where s.ready and s.kind = p_kind and s.language = p_language and (s.holder <> target.id or (team and p_kind = 'Unpaid')) order by c.updated_at, c.id limit p_count for update of c skip locked loop
    if p_kind = 'Unpaid' then
      update public.onboarding_cases set stage = 'REJECTED', return_note = 'The client did not pay. Given out to call again.', updated_at = now() where id = x.id;
      update public.leads set response = '', status = 'New Lead', "callbackDate" = '', "callbackTime" = '', lead_request_id = null, "assignedToId" = target.id, "assignedToName" = target.name, "teamId" = t.id::text, "teamLeaderId" = coalesce(leader.id, ''), "teamLeaderName" = coalesce(leader.name, ''),
        "isTeamPool" = team, "assignedAt" = now()::text, "assignedById" = coalesce(public.current_employee_id(), ''), "assignedByName" = who where id = x.lead_id;
    else
      update public.onboarding_cases set owner_id = target.id, owner_name = coalesce(target.name, ''), updated_at = now() where id = x.id;
      update public.leads set "assignedToId" = target.id, "assignedToName" = target.name, "teamId" = t.id::text, "teamLeaderId" = coalesce(leader.id, ''), "teamLeaderName" = coalesce(leader.name, ''), "isTeamPool" = false, "assignedAt" = now()::text where id = x.lead_id;
    end if;
    perform public.onboarding_log(x.id, 'Given again', 'To ' || coalesce(target.name, ''));
    if x.lead_id is not null then insert into public.lead_events(lead_id, kind, note, actor_name) values (x.lead_id, 'Given again', 'To ' || coalesce(target.name, '') || ' from the closed won pool', who); end if;
    given := given + 1;
  end loop;
  if given = 0 then raise exception 'No clients are ready for this choice.'; end if;
  return given;
end $$;
create function public.save_rest_rules(p_tries integer, p_miss_days integer, p_refuse_days integer) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_role('Only an admin can change these settings.', 'admin');
  if p_tries is null or p_tries not between 2 and 10 or p_miss_days is null or p_miss_days not between 1 and 365 or p_refuse_days is null or p_refuse_days not between 7 and 365 then raise exception 'Check the number of tries and the rest days.'; end if;
  update public.auto_assign_settings set tries = p_tries, miss_days = p_miss_days, refuse_days = p_refuse_days, updated_by = public.current_employee_id(), updated_at = now() where id;
  insert into public.audit_logs(actor_id, action, entity_type, after_data) values (auth.uid(), 'update', 'auto_assign_settings', jsonb_build_object('tries', p_tries, 'missDays', p_miss_days, 'refuseDays', p_refuse_days));
end $$;

do $do$
declare pair text[]; body text; next text;
begin
  foreach pair slice 1 in array array[
    ['public.record_call(text,text,text,timestamptz,integer)', $a$  if p_outcome = 'Not reachable' and p_follow_up is null then
    p_follow_up := (date_trunc('day', now() at time zone 'Asia/Kolkata') + interval '1 day 10 hours') at time zone 'Asia/Kolkata'; end if;$a$, $a$  p_follow_up := coalesce(public.plan_rest(l.id, p_outcome, p_follow_up is not null), p_follow_up);$a$],
    ['public.give_follow_ups(text,text,integer,uuid,text)', $a$('', 'Interested', 'Call back', 'Follow-up', 'Not reachable')$a$, $a$('', 'Interested', 'Call back', 'Follow-up', 'Not reachable', 'Not interested')$a$],
    ['public.auto_assign_internal(text)', $a$        else format('%s, not called for %s days', l.crm_status, cfg.follow_days) end as why
      from public.leads l where l.id not like 'lead-pool-gen-%' and ($a$, $a$        when z.rest_until is not null then format('Rested after %s', l.crm_status) else format('%s, not called for %s days', l.crm_status, cfg.follow_days) end as why
      from public.leads l left join public.lead_rest z on z.lead_id = l.id where l.id not like 'lead-pool-gen-%' and coalesce(z.rest_until, today) <= today and ((z.rest_until is not null and l.crm_status in ('Not reachable','Not interested')) or $a$],
    ['public.auto_assign_internal(text)', $a$make_interval(days => cfg.follow_days)))) for update skip locked)$a$, $a$make_interval(days => cfg.follow_days)))) for update of l skip locked)$a$],
    -- Leads that were called before are used only when a caller's languages have no new ones left.
    ['public.auto_assign_internal(text)', $a$order by (r.employee_id is not distinct from a.employee_id), (l.language is distinct from a.native), r.returned_at nulls first$a$, $a$order by (r.employee_id is not distinct from a.employee_id), (r.lead_id is not null), (l.language is distinct from a.native), r.returned_at nulls first$a$],
    ['public.response_pools()', $a$'days', s.follow_days)$a$, $a$'days', s.follow_days, 'tries', s.tries, 'miss_days', s.miss_days, 'refuse_days', s.refuse_days)$a$],
    ['public.response_pools()', $a$      'follow', coalesce($a$, $a$      'clients', coalesce((select jsonb_agg(jsonb_build_object('language', k.language, 'kind', k.kind, 'n', k.n, 'ready', k.ready)) from (select s.language, s.kind, count(*)::int n, count(*) filter (where s.ready)::int ready from public.won_stock() s group by 1, 2) k), '[]'::jsonb),
      'follow', coalesce($a$]] loop
    body := replace(pg_get_functiondef(pair[1]::regprocedure), chr(13), ''); next := replace(body, replace(pair[2], chr(13), ''), pair[3]);
    if next = body then raise exception '% has changed: %', pair[1], left(pair[2], 80); end if; execute next;
  end loop;
end $do$;
revoke all on function public.end_rest(), public.next_try(integer), public.plan_rest(text, text, boolean), public.won_stock(), public.call_plan(text), public.give_won(text, text, integer, uuid, text), public.save_rest_rules(integer, integer, integer) from public, anon, authenticated;
grant execute on function public.call_plan(text), public.give_won(text, text, integer, uuid, text), public.save_rest_rules(integer, integer, integer) to authenticated;
notify pgrst, 'reload schema';
commit;
