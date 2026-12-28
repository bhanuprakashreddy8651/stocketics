-- Lets HR deactivate or reactivate an employee from the HR Employee Directory.
-- Deactivation blocks CRM sign-in (profiles.access_disabled_at) and marks the
-- employee record Inactive. HR may manage employees, team leaders and managers;
-- senior HR may also manage HR accounts; administrators keep People & Access.
begin;

create or replace function public.hr_set_employee_access(employee text, active boolean)
returns text language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  actor_is_admin boolean;
  actor_is_senior_hr boolean;
  target uuid;
  target_roles public.app_role[];
  before_disabled timestamptz;
  next_status text := case when active then 'Active' else 'Inactive' end;
begin
  perform pg_advisory_xact_lock(417043, 1);
  actor_is_admin := public.people_actor_can_manage(actor);
  if not actor_is_admin and not public.has_role(array['hr']::public.app_role[]) then
    raise exception 'Deactivating employees requires an active HR account' using errcode = '42501';
  end if;
  actor_is_senior_hr := public.has_role(array['senior_hr']::public.app_role[]);

  if not exists (select 1 from public.employees e where e.id = employee for update) then
    raise exception 'This employee record no longer exists';
  end if;
  select p.id, p.access_disabled_at into target, before_disabled from public.profiles p
    where p.employee_id = employee for update;

  if target is not null then
    if target = actor then raise exception 'You cannot change your own CRM access'; end if;
    select array(select r.role from public.user_roles r where r.user_id = target order by r.role) into target_roles;
    if 'super_admin' = any(target_roles) or (not actor_is_admin and (
        'admin' = any(target_roles)
        or ('senior_hr' = any(target_roles))
        or ('hr' = any(target_roles) and not actor_is_senior_hr))) then
      raise exception 'Your role cannot change this account''s access' using errcode = '42501';
    end if;
    update public.profiles set access_disabled_at = case when active then null
      else coalesce(access_disabled_at, clock_timestamp()) end, updated_at = clock_timestamp()
      where id = target;
  end if;

  update public.employees set status = next_status, updated = now() where id = employee;
  insert into public.audit_logs(actor_id, action, entity_type, entity_id, before_data, after_data)
    values (actor, case when active then 'hr.employee_reactivated' else 'hr.employee_deactivated' end,
      'employees', employee,
      jsonb_build_object('disabledAt', before_disabled, 'profileId', target),
      jsonb_build_object('status', next_status, 'loginBlocked', target is not null and not active));
  return next_status;
end $$;
revoke all on function public.hr_set_employee_access(text, boolean) from public, anon;
grant execute on function public.hr_set_employee_access(text, boolean) to authenticated;

notify pgrst, 'reload schema';
commit;
