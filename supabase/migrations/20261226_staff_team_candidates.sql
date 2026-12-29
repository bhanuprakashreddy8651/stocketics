begin;

create function public.staff_team_candidates(selected_leader text default null)
returns table (employee_id text, employee_name text, department text, staff_role text)
language sql stable security definer set search_path = '' as $$
  with actor as (
    select public.current_employee_id() as employee_id,
      public.has_role(array['hr']::public.app_role[]) as is_hr
    where public.portal_access_active() and public.has_role(array['hr','manager']::public.app_role[])
  ), linked as (
    select e.id, p.id as account_id, e."managerId" as reports_to,
      coalesce(nullif(btrim(e.name),''), 'Employee') as display_name, e.department,
      case
        when bool_or(r.role in ('super_admin','admin','hr','senior_hr')) then null
        when bool_or(r.role = 'manager') then 'manager'
        when bool_or(r.role = 'team_lead') then 'team_lead'
        when bool_or(r.role = 'employee') then 'employee'
      end as app_role,
      exists (select 1 from public.team_members tm where tm.user_id = p.id) as has_membership
    from public.employees e
    join public.profiles p on p.employee_id = e.id and p.access_disabled_at is null
    join public.user_roles r on r.user_id = p.id
    where coalesce(e.status, '') <> 'Inactive'
    group by e.id, p.id
  ), leaders as (
    select l.* from linked l cross join actor a
    where l.app_role = 'team_lead'
      and (a.is_hr or public.is_manager_of(l.id) or
        (nullif(btrim(l.reports_to), '') is null and not l.has_membership))
      and not exists (select 1 from public.teams t where t.leader_user_id = l.account_id or t.manager_user_id = l.account_id)
  )
  select l.id, l.display_name, l.department, l.app_role
  from linked l cross join actor a
  where (l.app_role = 'manager' and (a.is_hr or l.id = a.employee_id))
    or (l.app_role = 'team_lead' and exists (select 1 from leaders eligible where eligible.id = l.id))
    or (l.app_role = 'employee' and not l.has_membership
      and (a.is_hr or public.is_manager_of(l.id) or nullif(btrim(l.reports_to), '') is null
        or (l.reports_to = selected_leader and exists (select 1 from leaders eligible where eligible.id = selected_leader))))
  order by l.display_name, l.id;
$$;
revoke all on function public.staff_team_candidates(text) from public, anon;
grant execute on function public.staff_team_candidates(text) to authenticated;

create or replace function public.create_staff_team(team_name text, leader_employee_id text, member_employee_ids text[], manager_employee_id text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  actor_employee text := public.current_employee_id();
  actor_is_hr boolean := public.has_role(array['hr']::public.app_role[]);
  manager_account uuid;
  leader_account uuid;
  new_team uuid;
begin
  if not public.portal_access_active() or not (actor_is_hr or public.has_role(array['manager']::public.app_role[])) then
    raise exception 'Only active HR and manager accounts can create teams.' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(team_name, ''))) not between 1 and 80
     or coalesce(cardinality(member_employee_ids), 0) not between 1 and 50
     or leader_employee_id is null or leader_employee_id = any(member_employee_ids)
     or (select count(distinct id) from unnest(member_employee_ids) as members(id)) <> cardinality(member_employee_ids) then
    raise exception 'Enter a team name, a team leader and 1–50 distinct employees.';
  end if;

  perform pg_advisory_xact_lock(417043, 1);
  if not actor_is_hr then manager_employee_id := actor_employee; end if;
  select p.id into manager_account
    from public.profiles p join public.employees e on e.id = p.employee_id
    where e.id = manager_employee_id and p.access_disabled_at is null
    and coalesce(e.status, '') <> 'Inactive'
    and exists (select 1 from public.user_roles r where r.user_id = p.id and r.role = 'manager');
  if manager_account is null then raise exception 'Select an active manager with a linked CRM account.'; end if;

  select p.id into leader_account
    from public.profiles p join public.employees e on e.id = p.employee_id
    where e.id = leader_employee_id and p.access_disabled_at is null
    and coalesce(e.status, '') <> 'Inactive'
    and exists (select 1 from public.staff_team_candidates(null) c where c.employee_id = e.id and c.staff_role = 'team_lead')
    and exists (select 1 from public.user_roles r where r.user_id = p.id and r.role = 'team_lead')
    and not exists (select 1 from public.user_roles r where r.user_id = p.id and r.role in ('super_admin','admin','hr','manager'));
  if leader_account is null then raise exception 'Select an active team leader in your scope with a linked CRM account.'; end if;

  perform e.id from public.employees e
    where e.id = leader_employee_id or e.id = any(member_employee_ids) order by e.id for update;
  if exists (select 1 from public.teams t where lower(t.name) = lower(btrim(team_name))) then
    raise exception 'A team with that name already exists.';
  end if;
  if exists (select 1 from public.teams t where t.leader_user_id = leader_account or t.manager_user_id = leader_account) then
    raise exception 'This team leader already leads a shared team.';
  end if;
  if (select count(*) from public.employees e join public.profiles p on p.employee_id = e.id
      where e.id = any(member_employee_ids) and p.access_disabled_at is null and coalesce(e.status, '') <> 'Inactive'
        and exists (select 1 from public.staff_team_candidates(leader_employee_id) c where c.employee_id = e.id and c.staff_role = 'employee')
        and exists (select 1 from public.user_roles r where r.user_id = p.id and r.role = 'employee')
        and not exists (select 1 from public.user_roles r where r.user_id = p.id and r.role <> 'employee')
        and not exists (select 1 from public.team_members tm where tm.user_id = p.id)) <> cardinality(member_employee_ids) then
    raise exception 'Each employee must be active, in scope, linked to an Employee account, and available to join a team.';
  end if;

  insert into public.teams(name, manager_user_id, leader_user_id, created_by, updated_by)
    values (btrim(team_name), manager_account, leader_account, actor, actor) returning id into new_team;
  insert into public.team_members(team_id, user_id, created_by)
    select new_team, p.id, actor from public.profiles p
    where p.employee_id = any(member_employee_ids) or p.id = leader_account;
  update public.employees set "managerId" = manager_employee_id where id = leader_employee_id;
  update public.employees set "managerId" = leader_employee_id where id = any(member_employee_ids);
  insert into public.audit_logs(actor_id, action, entity_type, entity_id, after_data)
    values (actor, 'people.staff_team_created', 'teams', new_team::text,
      jsonb_build_object('name', btrim(team_name), 'managerEmployeeId', manager_employee_id,
        'leaderEmployeeId', leader_employee_id, 'memberEmployeeIds', member_employee_ids));
  return new_team;
end;
$$;

notify pgrst, 'reload schema';
commit;
