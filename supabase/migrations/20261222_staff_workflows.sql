begin;

create table public.lead_requests (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null default auth.uid(),
  employee_id text not null default public.current_employee_id(),
  request_state text not null check (length(trim(request_state)) between 1 and 100),
  quantity integer not null check (quantity between 1 and 500),
  request_scope text not null default (case when public.has_role(array['team_lead']::public.app_role[]) then 'Team' else 'Individual' end),
  status text not null default 'Pending' check (status in ('Pending','Approved','Declined')),
  created_at timestamptz not null default now()
);
alter table public.lead_requests enable row level security;
grant select on public.lead_requests to authenticated;
grant insert (request_state, quantity) on public.lead_requests to authenticated;
grant update (status) on public.lead_requests to authenticated;
create policy lead_requests_read on public.lead_requests for select to authenticated using (
  public.portal_access_active() and (requester_id = auth.uid() or public.is_admin() or public.has_role(array['hr','manager']::public.app_role[])
    or (public.has_role(array['team_lead']::public.app_role[]) and (public.is_manager_of(employee_id) or public.is_employee_in_my_team(employee_id))))
);
create policy lead_requests_create on public.lead_requests for insert to authenticated with check (
  public.portal_access_active() and requester_id = auth.uid() and employee_id = public.current_employee_id()
  and status = 'Pending' and public.has_role(array['employee','team_lead']::public.app_role[])
);
create policy lead_requests_review on public.lead_requests for update to authenticated
  using (public.portal_access_active() and status = 'Pending' and public.has_role(array['hr','manager']::public.app_role[]))
  with check (public.portal_access_active() and status in ('Approved','Declined') and public.has_role(array['hr','manager']::public.app_role[]));

create table public.recruitment_candidates (id text primary key, data jsonb not null);
alter table public.recruitment_candidates enable row level security;
grant select, insert, update on public.recruitment_candidates to authenticated;
create policy recruitment_hr on public.recruitment_candidates for all to authenticated
  using (public.portal_access_active() and public.has_role(array['hr']::public.app_role[]))
  with check (public.portal_access_active() and public.has_role(array['hr']::public.app_role[]));

create policy lead_pool_create on public.leads for insert to authenticated with check (
  public.has_role(array['hr','manager']::public.app_role[]) and coalesce("assignedToId",'') = ''
);
create policy lead_pool_manager_read on public.leads for select to authenticated using (
  public.has_role(array['manager']::public.app_role[]) and coalesce("assignedToId",'') = ''
);
create policy client_pool_hr_create on public.crm_clients for insert to authenticated with check (
  public.has_role(array['hr']::public.app_role[]) and id like 'portal-client-%' and data->>'tabCategory' = 'unallotted'
);
create policy client_pool_hr_read on public.crm_clients for select to authenticated using (
  public.has_role(array['hr']::public.app_role[]) and id like 'portal-client-%' and data->>'tabCategory' = 'unallotted'
);
create policy client_pool_role_required on public.crm_clients as restrictive for insert to authenticated with check (
  data->>'tabCategory' is distinct from 'unallotted' or public.has_role(array['hr','manager']::public.app_role[])
);
create policy manager_onboard_direct_report on public.employees for insert to authenticated with check (
  public.has_role(array['manager']::public.app_role[]) and "managerId" = public.current_employee_id()
  and role in ('employee','team_leader','team_lead') and auth_user_id is null
);

create or replace function public.protect_employee_sensitive_fields()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' and auth.uid() is not null and not public.has_role(array['super_admin','admin','hr']::public.app_role[]) then
    if (new.salary, new.role, new.department, new."managerId", new.status, new.auth_user_id)
       is distinct from
       (old.salary, old.role, old.department, old."managerId", old.status, old.auth_user_id) then
      raise exception 'Sensitive employee fields require HR authorization' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.deactivate_directory_employee(employee_id text)
returns void language plpgsql security definer set search_path = '' as $$
declare staff public.employees%rowtype;
begin
  perform pg_advisory_xact_lock(417043, 1);
  if not public.portal_access_active() or not public.has_role(array['admin','super_admin','hr','manager']::public.app_role[]) then
    raise exception 'You cannot deactivate staff' using errcode = '42501';
  end if;
  select * into strict staff from public.employees where id = employee_id for update;
  if staff.auth_user_id = auth.uid() or employee_id = public.current_employee_id()
    or (not public.is_admin() and exists (
      select 1 from public.user_roles r join public.profiles p on p.id = r.user_id
      where (p.id = staff.auth_user_id or p.employee_id = staff.id)
        and r.role in ('admin','super_admin','senior_hr','hr','manager')
    ))
    or (not public.is_admin() and not public.has_role(array['hr']::public.app_role[])
      and staff."managerId" is distinct from public.current_employee_id())
    or (public.has_role(array['manager']::public.app_role[]) and not public.is_admin()
      and not public.has_role(array['hr']::public.app_role[]) and public.current_employee_id() is null)
  then raise exception 'This employee is outside your deactivation scope' using errcode = '42501'; end if;
  update public.profiles set access_disabled_at = coalesce(access_disabled_at, now()), updated_at = now()
    where id = staff.auth_user_id or profiles.employee_id = staff.id;
  update public.employees set status = 'Inactive' where id = staff.id;
end $$;
revoke all on function public.deactivate_directory_employee(text) from public, anon;
grant execute on function public.deactivate_directory_employee(text) to authenticated;
notify pgrst, 'reload schema';
commit;

