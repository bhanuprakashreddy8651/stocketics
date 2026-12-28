-- Requires the identity and business RLS migrations. No existing roles are rewritten.
begin;

alter table public.profiles add column if not exists access_disabled_at timestamptz;

create or replace function public.portal_access_active()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p join public.user_roles r on r.user_id = p.id
    where p.id = (select auth.uid()) and p.access_disabled_at is null
  );
$$;
revoke all on function public.portal_access_active() from public, anon;
grant execute on function public.portal_access_active() to authenticated;

-- Restrictive policies also apply to existing access tokens and owner-based policies.
do $$
declare tbl text;
begin
  foreach tbl in array array['employees','leaves','attendance','leads','confirmed_payments',
      'kyc_records','call_logs','crm_clients','teams','team_members','audit_logs'] loop
    execute format('drop policy if exists portal_access_required on public.%I', tbl);
    execute format('create policy portal_access_required on public.%I as restrictive for all to authenticated using ((select public.portal_access_active())) with check ((select public.portal_access_active()))', tbl);
  end loop;
end $$;

create or replace function public.has_role(required_roles public.app_role[])
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.user_roles r join public.profiles p on p.id = r.user_id
    where r.user_id = (select auth.uid()) and p.access_disabled_at is null and r.role = any(required_roles)
  );
$$;

-- Replace the old additive grant path with the audited replacement operation.
revoke execute on function public.grant_user_role(uuid, public.app_role) from public, anon, authenticated;

create or replace function public.people_actor_can_manage(actor uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p join public.user_roles r on r.user_id = p.id
    where p.id = actor and p.access_disabled_at is null and r.role in ('admin','super_admin')
  );
$$;
revoke all on function public.people_actor_can_manage(uuid) from public, anon, authenticated;

create or replace function public.people_directory()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare actor uuid := auth.uid();
begin
  if not public.people_actor_can_manage(actor) then
    raise exception 'People & Access requires an active administrator' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'actorId', actor,
    'superAdmin', public.has_role(array['super_admin']::public.app_role[]),
    'people', coalesce((select jsonb_agg(jsonb_build_object(
      'id', u.id, 'email', u.email, 'name', p.display_name, 'employeeId', p.employee_id,
      'revision', p.updated_at, 'disabled', p.access_disabled_at is not null,
      'roles', array(select r.role from public.user_roles r where r.user_id = u.id order by r.role),
      'teamIds', array(select m.team_id from public.team_members m where m.user_id = u.id order by m.team_id),
      'managedTeamIds', array(select t.id from public.teams t where t.manager_user_id = u.id order by t.id)
    ) order by u.email, u.id)
    from auth.users u join public.profiles p on p.id = u.id), '[]'::jsonb),
    'teams', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name) order by t.name)
      from public.teams t), '[]'::jsonb),
    'employees', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'name', e.name) order by e.name, e.id)
      from public.employees e where e.auth_user_id is null
      and not exists (select 1 from public.profiles p where p.employee_id = e.id)), '[]'::jsonb)
  );
end $$;
revoke all on function public.people_directory() from public, anon;
grant execute on function public.people_directory() to authenticated;

create or replace function public.people_create_team(team_name text, manager uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid(); new_id uuid;
begin
  perform pg_advisory_xact_lock(417043, 1);
  if not public.people_actor_can_manage(actor) then
    raise exception 'People & Access requires an active administrator' using errcode = '42501';
  end if;
  if team_name is null or char_length(btrim(team_name)) not between 1 and 80 then
    raise exception 'Enter a team name between 1 and 80 characters';
  end if;
  if manager is not null and not exists (
    select 1 from public.profiles p join public.user_roles r on p.id = r.user_id
    where p.id = manager and p.access_disabled_at is null and p.employee_id is not null
      and r.role in ('manager','team_lead')
  ) then
    raise exception 'Select an active manager or team leader linked to an employee';
  end if;
  insert into public.teams(name, manager_user_id, created_by, updated_by)
    values (btrim(team_name), manager, actor, actor) returning id into new_id;
  insert into public.audit_logs(actor_id, action, entity_type, entity_id, after_data)
    values (actor, 'people.team_created', 'teams', new_id::text,
      jsonb_build_object('name', btrim(team_name), 'managerId', manager));
end $$;
revoke all on function public.people_create_team(text, uuid) from public, anon;
grant execute on function public.people_create_team(text, uuid) to authenticated;

create or replace function public.people_apply(actor uuid, target uuid, action text,
  new_role public.app_role, new_team uuid, revision timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
declare
  target_profile public.profiles%rowtype;
  before_roles public.app_role[];
  after_roles public.app_role[];
  before_teams uuid[];
  after_teams uuid[];
  manager_employee text;
  disabled_at timestamptz;
  before_manager text;
begin
  -- Serialize access edits with provisioning so role checks and audits see one state.
  perform pg_advisory_xact_lock(417043, 1);
  if not public.people_actor_can_manage(actor) or actor = target then
    raise exception 'An active administrator must manage another account' using errcode = '42501';
  end if;
  select * into strict target_profile from public.profiles where id = target for update;
  if target_profile.updated_at is distinct from revision then
    raise exception 'This account changed. Refresh People & Access and try again.' using errcode = '40001';
  end if;
  select array(select role from public.user_roles where user_id = target order by role) into before_roles;
  select array(select team_id from public.team_members where user_id = target order by team_id) into before_teams;
  if ('super_admin' = any(before_roles) or new_role = 'super_admin') and not exists (
    select 1 from public.user_roles where user_id = actor and role = 'super_admin'
  ) then
    raise exception 'Only a super administrator can manage super administrator access' using errcode = '42501';
  end if;
  disabled_at := target_profile.access_disabled_at;
  if action = 'role' then
    if disabled_at is not null then raise exception 'Reactivate the account before changing its role'; end if;
    delete from public.user_roles where user_id = target;
    if new_role is not null then
      insert into public.user_roles(user_id, role, granted_by) values (target, new_role, actor);
    end if;
  elsif action = 'deactivate' then
    disabled_at := coalesce(disabled_at, clock_timestamp());
  elsif action = 'team' then
    if target_profile.employee_id is null then raise exception 'Link an employee before moving teams'; end if;
    if exists (select 1 from public.teams where manager_user_id = target and id is distinct from new_team) then
      raise exception 'Reassign the teams this person manages before moving them';
    end if;
    if new_team is not null then
      select p.employee_id into manager_employee from public.teams t
        left join public.profiles p on p.id = t.manager_user_id
        where t.id = new_team for share of t;
      if not found then raise exception 'The destination team no longer exists'; end if;
    end if;
    select "managerId" into before_manager from public.employees where id = target_profile.employee_id;
    delete from public.team_members where user_id = target;
    if new_team is not null then
      insert into public.team_members(team_id, user_id, created_by) values (new_team, target, actor);
    end if;
    update public.employees set "managerId" = case when manager_employee = target_profile.employee_id
      then null else manager_employee end where id = target_profile.employee_id;
  else
    raise exception 'Unsupported People & Access action';
  end if;
  update public.profiles set access_disabled_at = disabled_at, updated_at = clock_timestamp() where id = target;
  select array(select role from public.user_roles where user_id = target order by role) into after_roles;
  select array(select team_id from public.team_members where user_id = target order by team_id) into after_teams;
  insert into public.audit_logs(actor_id, action, entity_type, entity_id, before_data, after_data)
  values (actor, 'people.' || action, 'profiles', target::text,
    jsonb_build_object('roles', before_roles, 'teams', before_teams,
      'disabledAt', target_profile.access_disabled_at, 'previousManagerId', before_manager),
    jsonb_build_object('roles', after_roles, 'teams', after_teams, 'disabledAt', disabled_at));
end $$;
revoke all on function public.people_apply(uuid, uuid, text, public.app_role, uuid, timestamptz)
  from public, anon, authenticated;

create or replace function public.people_change(target uuid, action text, new_role public.app_role,
  new_team uuid, revision timestamptz)
returns void language sql security definer set search_path = '' as $$
  select public.people_apply(auth.uid(), target, action, new_role, new_team, revision);
$$;
revoke all on function public.people_change(uuid, text, public.app_role, uuid, timestamptz) from public, anon;
grant execute on function public.people_change(uuid, text, public.app_role, uuid, timestamptz) to authenticated;

-- Called by the Edge Function with an actor ID verified against Supabase Auth.
-- The preflight checks configuration before email is sent. Finalization repeats the
-- checks and writes the employee link, role and audit record in one transaction.
create or replace function public.people_invite(actor uuid, address text, requested_role public.app_role,
  employee text, target uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare existing uuid;
begin
  perform pg_advisory_xact_lock(417043, 1);
  if not public.people_actor_can_manage(actor) or requested_role is null then
    raise exception 'People & Access requires an active administrator and a role' using errcode = '42501';
  end if;
  if requested_role = 'super_admin' and not exists (
    select 1 from public.user_roles where user_id = actor and role = 'super_admin'
  ) then
    raise exception 'Only a super administrator can assign that role' using errcode = '42501';
  end if;
  select u.id into existing from auth.users u where lower(u.email) = lower(address)
    and u.is_sso_user is false;
  if existing = actor or exists (select 1 from public.profiles where id = existing)
    or exists (select 1 from public.user_roles where user_id = existing) then
    raise exception 'This account is already managed. Open its profile to change access.';
  end if;
  if requested_role in ('employee','team_lead','manager','hr') and employee is null then
    raise exception 'Select the existing employee record for this role';
  end if;
  if employee is not null then
    perform 1 from public.employees e where e.id = employee and e.auth_user_id is null
      and not exists (select 1 from public.profiles p where p.employee_id = employee) for update;
    if not found then raise exception 'The employee record is missing or already linked'; end if;
  end if;
  if target is null then
    return existing;
  end if;
  if target is distinct from existing then raise exception 'Auth account does not match the invitation'; end if;
  insert into public.profiles(id, employee_id, display_name)
    values (target, employee, coalesce((select name from public.employees where id = employee), address));
  insert into public.user_roles(user_id, role, granted_by) values (target, requested_role, actor);
  if employee is not null then update public.employees set auth_user_id = target where id = employee; end if;
  insert into public.audit_logs(actor_id, action, entity_type, entity_id, after_data)
    values (actor, 'people.provision', 'profiles', target::text,
      jsonb_build_object('role', requested_role, 'employeeId', employee));
  return target;
end $$;
revoke all on function public.people_invite(uuid, text, public.app_role, text, uuid) from public, anon, authenticated;
grant execute on function public.people_invite(uuid, text, public.app_role, text, uuid) to service_role;

notify pgrst, 'reload schema';
commit;
