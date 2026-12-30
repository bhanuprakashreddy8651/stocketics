-- Calling languages are chosen when a BDE / RM or team leader is invited, and automatic allocation uses them.
begin;

create function public.staff_languages()
returns table(employee_id text, languages text[]) language sql stable security definer set search_path = '' as $$
  select s.employee_id, s.languages from public.agent_lead_settings s where public.acts_as('hr', 'admin', 'manager');
$$;

create function public.set_staff_languages(p_employee text, p_languages text[])
returns void language plpgsql security definer set search_path = '' as $$
declare chosen text[]; before text[];
begin
  perform public.require_role('Only HR, Admin or a manager can set calling languages.', 'hr', 'admin', 'manager');
  if exists (select 1 from unnest(p_languages) x where public.canonical_lead_language(x) is null) then raise exception 'Choose languages from the list.'; end if;
  chosen := array(select distinct public.canonical_lead_language(x) from unnest(coalesce(p_languages, '{}')) x order by 1);
  if cardinality(chosen) = 0 then raise exception 'Choose at least one calling language.'; end if;
  if not exists (select 1 from public.employees e where e.id = p_employee and public.employee_invitation_role(e.role) in ('employee','team_lead')) then
    raise exception 'Only a BDE / RM or team leader has calling languages.'; end if;
  select s.languages into before from public.agent_lead_settings s where s.employee_id = p_employee;
  insert into public.agent_lead_settings(employee_id, languages) values (p_employee, chosen)
    on conflict (employee_id) do update set languages = excluded.languages, updated_at = now();
  insert into public.audit_logs(actor_id, action, entity_type, entity_id, before_data, after_data)
    values (auth.uid(), 'update', 'agent_lead_settings', p_employee, jsonb_build_object('languages', before), jsonb_build_object('languages', chosen));
end $$;

-- The same invitation rule as before, plus: nobody is invited to make calls without a language.
CREATE OR REPLACE FUNCTION public.people_invite(actor uuid, address text, requested_role app_role, employee text, target uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  if requested_role in ('employee','team_lead') and not exists (select 1 from public.agent_lead_settings s where s.employee_id = employee and cardinality(s.languages) > 0) then
    raise exception 'Choose at least one calling language before inviting this person.';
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
end $function$;

revoke all on function public.staff_languages(), public.set_staff_languages(text, text[]) from public, anon;
grant execute on function public.staff_languages(), public.set_staff_languages(text, text[]) to authenticated;
notify pgrst, 'reload schema';
commit;
