-- Leads flow on their own: shared out after an upload, answered by callers, and brought back once they are old.
begin;

-- 1. A follow-up nobody called for this many days goes back to the pool for another caller.
alter table public.auto_assign_settings add column follow_days integer not null default 7 check (follow_days between 1 and 365);
drop function public.save_allocation(boolean, integer, integer, integer, boolean);
create function public.save_allocation(p_enabled boolean, p_threshold integer, p_batch integer, p_days integer, p_team_leads boolean, p_follow_days integer) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_role('Only an admin can change these settings.', 'admin');
  update public.auto_assign_settings set enabled = p_enabled, threshold = p_threshold, batch = p_batch, recycle_days = p_days, include_team_leads = p_team_leads, follow_days = p_follow_days,
    updated_by = public.current_employee_id(), updated_at = now() where id;
  insert into public.audit_logs(actor_id, action, entity_type, after_data) values (auth.uid(), 'update', 'auto_assign_settings',
    jsonb_build_object('enabled', p_enabled, 'threshold', p_threshold, 'batch', p_batch, 'returnDays', p_days, 'teamLeads', p_team_leads, 'followDays', p_follow_days));
end $$;

-- 2. Who last had a returned lead, so that it reaches somebody else first.
create table public.lead_returns (lead_id text primary key references public.leads(id) on delete cascade, employee_id text not null default '', returned_at timestamptz not null default now());
alter table public.lead_returns enable row level security;
revoke all on public.lead_returns from public, anon, authenticated;

create or replace function public.auto_assign_internal(only_agent text) returns integer language plpgsql security definer set search_path = '' as $$
declare cfg public.auto_assign_settings%rowtype; a record; given integer; total integer := 0; round_total integer; part integer; callers jsonb; today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  select * into cfg from public.auto_assign_settings for update;
  if not cfg.enabled then return 0; end if;
  with old as (select l.id, coalesce(l."assignedToId", '') as holder, case when l.crm_status = 'New' then format('Not called by %s in %s days', coalesce(nullif(l."assignedToName", ''), 'the caller'), cfg.recycle_days)
        else format('%s, not called for %s days', l.crm_status, cfg.follow_days) end as why
      from public.leads l where l.id not like 'lead-pool-gen-%' and ((l.crm_status = 'New' and coalesce(l."assignedToId", '') <> '' and l."isTeamPool" is not true and l.lead_request_id is null
          and l."assignedAt" ~ '^\d{4}-\d{2}-\d{2}' and l."assignedAt"::timestamptz < now() - make_interval(days => cfg.recycle_days))
        or (l.crm_status in ('Interested','Call back','Follow-up','Not reachable') and left(coalesce(l."callbackDate", ''), 10) < to_char(today - cfg.follow_days, 'YYYY-MM-DD') and left(coalesce(l."lastContactDate", ''), 10) < to_char(today - cfg.follow_days, 'YYYY-MM-DD')
          and (coalesce(l."assignedAt", '') !~ '^\d{4}-\d{2}-\d{2}' or l."assignedAt"::timestamptz < now() - make_interval(days => cfg.follow_days)))) for update skip locked),
  back as (update public.leads l set "assignedToId" = '', "assignedToName" = '', "teamId" = '', "teamLeaderId" = '', "teamLeaderName" = '', "isTeamPool" = false, "assignedAt" = '', "assignedById" = '', "assignedByName" = '',
      response = '', status = 'New Lead', "callbackDate" = '', "callbackTime" = '', lead_request_id = null from old where l.id = old.id returning l.id, old.holder, old.why),
  kept as (insert into public.lead_returns as r (lead_id, employee_id) select id, holder from back on conflict (lead_id) do update set employee_id = excluded.employee_id, returned_at = now() returning 1)
  insert into public.lead_events(lead_id, kind, note, actor_name) select id, 'Returned to pool', why, 'CRM' from back;
  select coalesce(jsonb_agg(to_jsonb(g) order by g.fresh, g.employee_id), '[]'::jsonb) into callers from public.auto_assign_agents() g where not g.paused and not g.on_leave and cardinality(g.languages) > 0 and g.fresh <= cfg.threshold
      and (only_agent is null or g.employee_id = only_agent) and (cfg.include_team_leads or g.role = 'employee');
  -- Callers take turns, a tenth of a top-up at a time, so a small upload is shared and not taken by the first caller.
  part := greatest(1, ceil(cfg.batch / 10.0)::integer);
  for turn in 0..9 loop round_total := 0; exit when cfg.batch <= part * turn;
  for a in select * from jsonb_to_recordset(callers) as x(employee_id text, name text, languages text[], fresh integer, team_id uuid, leader_id text, leader_name text) order by x.fresh, x.employee_id loop
    -- New uploads first, then returned leads, and a caller's own returned leads last.
    with pick as (select l.id from public.leads l left join public.lead_returns r on r.lead_id = l.id where coalesce(l."assignedToId", '') = '' and coalesce(l."teamLeaderId", '') = '' and l.lead_request_id is null
        and l.id not like 'lead-pool-gen-%' and l.crm_status = 'New' and l.language = any(a.languages) order by (r.employee_id is not distinct from a.employee_id), r.returned_at nulls first, l.created, l.id limit least(part, cfg.batch - part * turn) for update of l skip locked),
    done as (update public.leads l set "assignedToId" = a.employee_id, "assignedToName" = a.name, "teamId" = coalesce(a.team_id::text, ''), "teamLeaderId" = coalesce(a.leader_id, ''),
        "teamLeaderName" = coalesce(a.leader_name, ''), "isTeamPool" = false, "assignedAt" = now()::text, "assignedById" = 'auto', "assignedByName" = 'Automatic allocation' from pick where l.id = pick.id returning l.id)
    insert into public.lead_events(lead_id, kind, note, actor_name) select id, 'Allocated', 'To ' || a.name, 'CRM' from done;
    get diagnostics given = row_count; total := total + given; round_total := round_total + given;
  end loop;
  exit when round_total = 0;
  end loop;
  return total;
end $$;

-- 3. Called after an upload. Does nothing while automatic allocation is off.
create function public.share_new_leads() returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_role('Only HR, managers and admins can share leads.', 'admin', 'manager', 'hr');
  return jsonb_build_object('enabled', (select enabled from public.auto_assign_settings), 'given', public.auto_assign_internal(null));
end $$;

-- 4. Waiting leads in a language nobody calls in, or in none, can be moved to one that callers speak.
create function public.sort_pool_leads(p_from text, p_to text, p_count integer) returns integer language plpgsql security definer set search_path = '' as $$
declare moved integer; who text := public.onboarding_actor_name();
begin
  perform public.require_decider('Only HR, managers and admins can sort the lead pool.', 'admin', 'manager', 'hr');
  if p_count is null or p_count not between 1 and 50000 then raise exception 'Enter a number from 1 to 50,000.'; end if;
  if public.canonical_lead_language(p_to) is null or public.canonical_lead_language(p_to) = p_from then raise exception 'Choose the language to call in.'; end if;
  with pick as (select id from public.leads where crm_status = 'New' and coalesce("assignedToId", '') = '' and coalesce("teamLeaderId", '') = '' and id not like 'lead-pool-gen-%' and coalesce(nullif(btrim(language), ''), 'Not set') = p_from order by created, id limit p_count for update skip locked),
  done as (update public.leads l set language = public.canonical_lead_language(p_to), updated = now() from pick where l.id = pick.id returning l.id)
  insert into public.lead_events(lead_id, kind, note, actor_name) select id, 'Language changed', format('%s to %s', case p_from when 'Not set' then 'No language' else p_from end, public.canonical_lead_language(p_to)), who from done;
  get diagnostics moved = row_count;
  if moved = 0 then raise exception 'No leads are waiting in this language.'; end if;
  return moved;
end $$;

do $do$
declare body text; next text;
begin
  -- 5. The upload accepts exactly the numbers the screen accepts, so nothing is saved that it called wrong.
  body := pg_get_functiondef('public.confirm_lead_upload(text,text,text,integer,integer,text,jsonb)'::regprocedure); next := replace(body, $a$public.lead_phone_key(entry->>'phone') ~ '^[0-9]{8,15}$'$a$, $b$public.lead_phone_key(entry->>'phone') ~ '^[6-9][0-9]{9}$'$b$);
  if next = body then raise exception 'confirm_lead_upload has changed'; end if; execute next;
  -- 6. A client whose plan ended stays on the caller's desk until it is renewed, however long ago that was.
  body := pg_get_functiondef('public.my_clients_to_call()'::regprocedure); next := regexp_replace(body, 'c\.end_date between .*? and \(now\(\)', 'c.end_date <= (now()');
  if next = body then raise exception 'my_clients_to_call has changed'; end if; execute next;
  body := pg_get_functiondef('public.response_pools()'::regprocedure); next := replace(body, $a$select jsonb_build_object($a$, $b$select jsonb_build_object('auto', (select jsonb_build_object('enabled', s.enabled, 'days', s.follow_days) from public.auto_assign_settings s),
      'renew', coalesce((select jsonb_agg(jsonb_build_object('name', x.language, 'n', x.n)) from (select coalesce(nullif(btrim(l.language), ''), 'Not set') as language, count(*)::int n from public.onboarding_cases c left join public.leads l on l.id = c.lead_id
        where c.stage = 'ACTIVE' and c.end_date <= (now() at time zone 'Asia/Kolkata')::date + 30 and (wide or c.owner_id = any(staff))
          and not exists (select 1 from public.onboarding_cases n where n.phone_key = c.phone_key and n.created_at > c.created_at and n.stage <> 'REJECTED') group by 1) x), '[]'::jsonb),$b$);
  if next = body then raise exception 'response_pools has changed'; end if; execute next;
  -- 7. When somebody leaves, their clients go to the team leader together with their leads.
  body := pg_get_functiondef('public.complete_exit(uuid)'::regprocedure); next := replace(body, $a$update public.exits set completed_at$a$, $b$if boss.id is not null then
    with cases as (update public.onboarding_cases set owner_id = boss.id, owner_name = coalesce(boss.name, ''), updated_at = now() where owner_id = x.employee_id and stage <> 'REJECTED' returning id)
    insert into public.onboarding_events(case_id, action, note, actor_name) select id, 'Handed over', x.employee_name || ' left. Now with ' || coalesce(boss.name, ''), who from cases;
  end if;
  update public.exits set completed_at$b$);
  if next = body then raise exception 'complete_exit has changed'; end if; execute next;
end $do$;

revoke all on function public.save_allocation(boolean, integer, integer, integer, boolean, integer), public.share_new_leads(), public.sort_pool_leads(text, text, integer) from public, anon, authenticated;
grant execute on function public.save_allocation(boolean, integer, integer, integer, boolean, integer), public.share_new_leads(), public.sort_pool_leads(text, text, integer) to authenticated;
notify pgrst, 'reload schema';
commit;
