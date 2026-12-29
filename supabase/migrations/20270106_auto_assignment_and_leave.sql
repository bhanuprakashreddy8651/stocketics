-- Automatic lead assignment (OFF until HR or a manager turns it on) and leave balances.
begin;

create table public.auto_assign_settings (
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  fresh_target integer not null default 50 check (fresh_target between 1 and 500),
  recycle_days integer not null default 3 check (recycle_days between 1 and 60),
  include_team_leads boolean not null default true,
  updated_by text, updated_at timestamptz not null default now()
);
insert into public.auto_assign_settings default values;
create table public.agent_lead_settings (
  employee_id text primary key references public.employees(id) on delete cascade,
  languages text[] not null default '{}',
  paused boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table public.auto_assign_settings enable row level security;
alter table public.agent_lead_settings enable row level security;
revoke all on public.auto_assign_settings, public.agent_lead_settings from public, anon, authenticated;

create function public.can_manage_auto_assign()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.portal_access_active() and (public.is_admin() or public.has_role(array['hr','manager']::public.app_role[]));
$$;

-- A lead is "fresh" until someone records a response on it.
create function public.auto_assign_agents()
returns table (employee_id text, name text, role text, languages text[], paused boolean, on_leave boolean, fresh integer,
  team_id uuid, leader_id text, leader_name text)
language sql stable security definer set search_path = '' as $$
  select e.id, e.name, case when r.is_lead then 'team_lead' else 'employee' end, coalesce(s.languages, '{}'), coalesce(s.paused, false),
    exists (select 1 from public.leaves v where v."employeeId" = e.id and v.status = 'Approved'
      and to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM-DD') between left(v."startDate", 10) and left(v."endDate", 10)),
    (select count(*)::int from public.leads l where l."assignedToId" = e.id and l."isTeamPool" is not true
      and coalesce(l.status, '') in ('', 'New Lead') and lower(coalesce(l.response, '')) in ('', 'fresh')),
    t.id, le.id, le.name
  from public.profiles p
  join public.employees e on e.id = p.employee_id
  join lateral (select bool_or(u.role = 'team_lead') as is_lead, bool_and(u.role in ('employee','team_lead')) as agent_only
    from public.user_roles u where u.user_id = p.id) r on r.agent_only
  left join public.agent_lead_settings s on s.employee_id = e.id
  left join lateral (select x.* from public.teams x where x.leader_user_id = p.id
      or exists (select 1 from public.team_members m where m.team_id = x.id and m.user_id = p.id) order by (x.leader_user_id = p.id) desc nulls last, x.created_at limit 1) t on true
  left join public.profiles lp on lp.id = t.leader_user_id
  left join public.employees le on le.id = lp.employee_id
  where p.access_disabled_at is null and coalesce(e.status, '') in ('Active', 'Remote');
$$;

create function public.auto_assign_internal(only_agent text)
returns integer language plpgsql security definer set search_path = '' as $$
declare cfg public.auto_assign_settings%rowtype; a record; given integer; total integer := 0; round_total integer; need jsonb := '{}'::jsonb;
begin
  select * into cfg from public.auto_assign_settings for update;
  if not cfg.enabled then return 0; end if;
  -- Return untouched leads that this function handed out. Leads assigned by people are left alone.
  update public.leads set "assignedToId" = '', "assignedToName" = '', "teamId" = '', "teamLeaderId" = '', "teamLeaderName" = '',
      "isTeamPool" = false, "assignedAt" = '', "assignedById" = '', "assignedByName" = ''
    where "assignedById" = 'auto' and coalesce(status, '') in ('', 'New Lead') and lower(coalesce(response, '')) in ('', 'fresh')
      and "assignedAt"::timestamptz < now() - make_interval(days => cfg.recycle_days);
  loop
    round_total := 0;
    for a in select g.* from public.auto_assign_agents() g
        where not g.paused and not g.on_leave and g.fresh < cfg.fresh_target and (only_agent is null or g.employee_id = only_agent)
          and (cfg.include_team_leads or g.role = 'employee')
        order by g.fresh, g.employee_id loop
      with pick as (select l.id from public.leads l
          where coalesce(l."assignedToId", '') = '' and coalesce(l."teamLeaderId", '') = '' and l.lead_request_id is null
            and l.id not like 'lead-pool-gen-%' and coalesce(l.status, '') in ('', 'New Lead') and l."isDND" is not true
            and (cardinality(a.languages) = 0 or l.language = any(a.languages))
          order by l.created, l.id limit least(10, cfg.fresh_target - a.fresh) for update skip locked)
      update public.leads l set "assignedToId" = a.employee_id, "assignedToName" = a.name, "teamId" = coalesce(a.team_id::text, ''),
          "teamLeaderId" = coalesce(a.leader_id, ''), "teamLeaderName" = coalesce(a.leader_name, ''), "isTeamPool" = false,
          "assignedAt" = now()::text, "assignedById" = 'auto', "assignedByName" = 'Automatic assignment'
        from pick where l.id = pick.id;
      get diagnostics given = row_count;
      if given > 0 then need := jsonb_set(need, array[a.employee_id], to_jsonb(coalesce((need ->> a.employee_id)::int, 0) + given)); end if;
      round_total := round_total + given;
    end loop;
    total := total + round_total;
    exit when round_total = 0;
  end loop;
  if total > 0 then
    insert into public.audit_logs(actor_id, action, entity_type, entity_id, after_data)
      values ((select auth.uid()), 'leads.auto_assignment', 'leads', null, jsonb_build_object('assigned', total, 'byAgent', need));
  end if;
  return total;
end $$;

-- HR / manager: top up everyone now.
create function public.run_auto_assign()
returns integer language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_manage_auto_assign() then raise exception 'Only HR and managers can run automatic assignment.' using errcode = '42501'; end if;
  if not (select enabled from public.auto_assign_settings) then raise exception 'Turn on automatic assignment first.'; end if;
  return public.auto_assign_internal(null);
end $$;

-- Agent: called when their dashboard opens. Does nothing while the feature is off.
create function public.top_up_my_leads()
returns integer language plpgsql security definer set search_path = '' as $$
begin
  if not public.portal_access_active() or not public.has_role(array['employee','team_lead']::public.app_role[]) then return 0; end if;
  return public.auto_assign_internal(public.current_employee_id());
end $$;

create function public.auto_assign_overview()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.can_manage_auto_assign() then raise exception 'Only HR and managers can see automatic assignment.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'settings', (select to_jsonb(s) from public.auto_assign_settings s),
    'agents', coalesce((select jsonb_agg(to_jsonb(g) order by g.name) from public.auto_assign_agents() g), '[]'::jsonb),
    'languages', coalesce((select jsonb_agg(jsonb_build_object('language', x.language, 'available', x.n) order by x.n desc) from (
      select coalesce(nullif(l.language, ''), 'Not set') as language, count(*)::int n from public.leads l
      where coalesce(l."assignedToId", '') = '' and coalesce(l."teamLeaderId", '') = '' and l.lead_request_id is null
        and l.id not like 'lead-pool-gen-%' and coalesce(l.status, '') in ('', 'New Lead') and l."isDND" is not true group by 1) x), '[]'::jsonb));
end $$;

create function public.save_auto_assign(p_enabled boolean, p_target integer, p_days integer, p_team_leads boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_manage_auto_assign() then raise exception 'Only HR and managers can change automatic assignment.' using errcode = '42501'; end if;
  update public.auto_assign_settings set enabled = p_enabled, fresh_target = p_target, recycle_days = p_days, include_team_leads = p_team_leads,
    updated_by = public.current_employee_id(), updated_at = now();
  insert into public.audit_logs(actor_id, action, entity_type, entity_id, after_data)
    values ((select auth.uid()), 'leads.auto_assignment_settings', 'auto_assign_settings', null,
      jsonb_build_object('enabled', p_enabled, 'freshTarget', p_target, 'recycleDays', p_days, 'teamLeads', p_team_leads));
end $$;

create function public.save_agent_lead_settings(p_employee text, p_languages text[], p_paused boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_manage_auto_assign() then raise exception 'Only HR and managers can change an agent''s languages.' using errcode = '42501'; end if;
  insert into public.agent_lead_settings(employee_id, languages, paused)
    values (p_employee, array(select distinct coalesce(public.canonical_lead_language(x), btrim(x)) from unnest(coalesce(p_languages, '{}')) x where btrim(x) <> ''), coalesce(p_paused, false))
    on conflict (employee_id) do update set languages = excluded.languages, paused = excluded.paused, updated_at = now();
end $$;

-- Leave: no overlapping requests, and approved leave comes off the balance. --
create function public.apply_leave_rules()
returns trigger language plpgsql security definer set search_path = '' as $$
declare bucket text; days numeric; bal jsonb;
begin
  if tg_op = 'INSERT' then
    if new."endDate" < new."startDate" then raise exception 'The last day of leave is before the first day.'; end if;
    if exists (select 1 from public.leaves v where v."employeeId" = new."employeeId" and v.id <> new.id and v.status in ('Pending','Approved')
        and left(v."startDate", 10) <= left(new."endDate", 10) and left(v."endDate", 10) >= left(new."startDate", 10)) then
      raise exception 'You already have a leave request for these dates.'; end if;
    return new;
  end if;
  if new.status is not distinct from old.status then return new; end if;
  if new.status = 'Approved' and new."employeeId" = public.current_employee_id() then
    raise exception 'You cannot approve your own leave.' using errcode = '42501'; end if;
  bucket := case when new.type in ('Paid Time Off','PL','CL') then 'paid' when new.type in ('Sick Leave','Sick') then 'sick'
    when new.type = 'Compensatory Off' then 'comp' end;
  if bucket is null then return new; end if;
  days := case when new.status = 'Approved' then coalesce(new."daysCount", 0) when old.status = 'Approved' then -coalesce(old."daysCount", 0) else 0 end;
  if days = 0 then return new; end if;
  select coalesce("leaveBalance", '{}'::jsonb) into bal from public.employees where id = new."employeeId" for update;
  if days > 0 and coalesce((bal ->> bucket)::numeric, 0) < days then
    raise exception 'Only % days of this leave type are left. Ask for a different type, or decline.', coalesce(bal ->> bucket, '0'); end if;
  update public.employees set "leaveBalance" = jsonb_set(bal, array[bucket], to_jsonb(coalesce((bal ->> bucket)::numeric, 0) - days)) where id = new."employeeId";
  return new;
end $$;
create trigger apply_leave_rules before insert or update on public.leaves for each row execute function public.apply_leave_rules();

revoke all on function public.can_manage_auto_assign(), public.auto_assign_agents(), public.auto_assign_internal(text), public.run_auto_assign(),
  public.top_up_my_leads(), public.auto_assign_overview(), public.save_auto_assign(boolean, integer, integer, boolean),
  public.save_agent_lead_settings(text, text[], boolean), public.apply_leave_rules() from public, anon, authenticated;
grant execute on function public.run_auto_assign(), public.top_up_my_leads(), public.auto_assign_overview(),
  public.save_auto_assign(boolean, integer, integer, boolean), public.save_agent_lead_settings(text, text[], boolean) to authenticated;
notify pgrst, 'reload schema';
commit;
