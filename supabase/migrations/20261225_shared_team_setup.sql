begin;

alter table public.teams add column leader_user_id uuid references auth.users(id) on delete set null;
create unique index teams_one_shared_team_per_leader on public.teams(leader_user_id) where leader_user_id is not null;

create function public.create_staff_team(team_name text, leader_employee_id text, member_employee_ids text[], manager_employee_id text default null)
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
    and (actor_is_hr or public.is_manager_of(e.id))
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
        and (actor_is_hr or public.is_manager_of(e.id) or e."managerId" = leader_employee_id)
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

create function public.staff_team_directory()
returns table (id uuid, name text, leader_id text, manager_id text, department text, created_at timestamptz, members jsonb)
language sql stable security definer set search_path = '' as $$
  select t.id, t.name, leader.employee_id, manager.employee_id, coalesce(e.department, 'Advisory Sales'), t.created_at,
    coalesce((select jsonb_agg(jsonb_build_object('employeeId', p.employee_id, 'joinedAt', tm.created_at) order by p.employee_id)
      from public.team_members tm join public.profiles p on p.id = tm.user_id
      where tm.team_id = t.id and p.employee_id is not null and p.id is distinct from leader.id), '[]'::jsonb)
  from public.teams t
  left join public.profiles manager on manager.id = t.manager_user_id
  left join public.profiles leader on leader.id = coalesce(t.leader_user_id, case when exists
    (select 1 from public.user_roles r where r.user_id = t.manager_user_id and r.role = 'team_lead') then t.manager_user_id end)
  left join public.employees e on e.id = leader.employee_id
  where public.portal_access_active() and
    (public.is_admin() or public.has_role(array['hr']::public.app_role[]) or t.id in (select public.team_ids_for()))
  order by t.created_at desc;
$$;

revoke all on function public.create_staff_team(text, text, text[], text), public.staff_team_directory() from public, anon;
grant execute on function public.create_staff_team(text, text, text[], text), public.staff_team_directory() to authenticated;
notify pgrst, 'reload schema';
commit;
