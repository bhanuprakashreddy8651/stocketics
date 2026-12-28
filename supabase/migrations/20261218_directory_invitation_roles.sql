begin;

create or replace function public.employee_invitation_role(value text)
returns text language sql immutable set search_path = '' as $$
  select case regexp_replace(lower(btrim(value)), '[ -]+', '_', 'g')
    when 'team_leader' then 'team_lead'
    when 'human_resources' then 'hr'
    when 'administrator' then 'admin'
    else regexp_replace(lower(btrim(value)), '[ -]+', '_', 'g')
  end;
$$;

create or replace function public.has_role(required_roles public.app_role[])
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.user_roles r join public.profiles p on p.id = r.user_id
    where r.user_id = (select auth.uid()) and p.access_disabled_at is null
      and (r.role = any(required_roles) or (r.role = 'senior_hr' and 'hr' = any(required_roles)))
  );
$$;

create or replace function public.hr_invite_directory()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_role(array['hr','senior_hr']::public.app_role[]) then
    raise exception 'Staff invitations require an active HR account' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'actorId', auth.uid(), 'superAdmin', false, 'seniorHr', public.has_role(array['senior_hr']::public.app_role[]), 'people', '[]'::jsonb, 'teams', '[]'::jsonb,
    'employees', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'name', e.name, 'role', e.role, 'email', e.email) order by e.name, e.id)
      from public.employees e where e.auth_user_id is null
      and not exists (select 1 from public.profiles p where p.employee_id = e.id)), '[]'::jsonb));
end $$;
revoke all on function public.hr_invite_directory() from public, anon;
grant execute on function public.hr_invite_directory() to authenticated;

create or replace function public.people_invite(actor uuid, address text, requested_role public.app_role,
  employee text, target uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare existing uuid; actor_is_admin boolean; saved_role text;
begin
  perform pg_advisory_xact_lock(417043, 1);
  actor_is_admin := public.people_actor_can_manage(actor);
  if requested_role is null or (not actor_is_admin and not exists (
    select 1 from public.profiles p join public.user_roles r on r.user_id = p.id
    where p.id = actor and p.access_disabled_at is null
      and (
        (r.role in ('hr','senior_hr') and requested_role in ('employee','team_lead','manager'))
        or (r.role = 'senior_hr' and requested_role = 'hr')
      )
  )) then
    raise exception 'Your role cannot grant the requested CRM access' using errcode = '42501';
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
  if (requested_role in ('employee','team_lead','manager') or not actor_is_admin) and employee is null then
    raise exception 'Select the existing employee record for this role';
  end if;
  if employee is not null then
    select public.employee_invitation_role(e.role) into saved_role from public.employees e where e.id = employee and e.auth_user_id is null and lower(btrim(e.email)) = lower(btrim(address))
      and not exists (select 1 from public.profiles p where p.employee_id = employee) for update;
    if not found then raise exception 'Select an unlinked employee record with the same work email'; end if;
    if saved_role is distinct from requested_role::text then raise exception 'The invitation role must match the saved employee role'; end if;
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


