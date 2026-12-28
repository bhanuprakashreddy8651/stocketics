-- Replace the legacy testing_allow_all policies with authenticated row access.
-- Apply only after 20261202_identity_foundation.sql and after staging review.
-- Additive in schema/data terms: existing rows are untouched; unlinked rows are
-- intentionally hidden until reviewed identity/ownership links are established.
begin;

create or replace function public.current_employee_id()
returns text language sql stable security definer set search_path = '' as $$
  select p.employee_id from public.profiles p where p.id = (select auth.uid());
$$;

create or replace function public.is_employee_in_my_team(target_employee_id text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles target
    join public.team_members target_member on target_member.user_id = target.id
    join public.team_members my_member on my_member.team_id = target_member.team_id
    where target.employee_id = target_employee_id and my_member.user_id = (select auth.uid())
  ) or exists (
    select 1 from public.profiles target
    join public.team_members target_member on target_member.user_id = target.id
    join public.teams t on t.id = target_member.team_id
    where target.employee_id = target_employee_id and t.manager_user_id = (select auth.uid())
  );
$$;

create or replace function public.protect_employee_sensitive_fields()
returns trigger language plpgsql set search_path = '' as $$
begin
  if auth.uid() is not null and not public.has_role(array['super_admin','admin','hr']::public.app_role[]) then
    if (new.salary, new.role, new.department, new."managerId", new.status, new.auth_user_id)
       is distinct from
       (old.salary, old.role, old.department, old."managerId", old.status, old.auth_user_id) then
      raise exception 'Sensitive employee fields require HR authorization' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_employee_sensitive_fields on public.employees;
create trigger protect_employee_sensitive_fields before update on public.employees
  for each row execute function public.protect_employee_sensitive_fields();

do $$
declare tbl text; policy_name text;
begin
  foreach tbl in array array['employees','leaves','attendance','leads','confirmed_payments','kyc_records','call_logs','crm_clients'] loop
    execute format('alter table public.%I enable row level security', tbl);
    execute format('alter table public.%I force row level security', tbl);
    execute format('revoke all on public.%I from public, anon', tbl);
    execute format('grant select, insert, update, delete on public.%I to authenticated', tbl);
    for policy_name in select policyname from pg_policies where schemaname = 'public' and tablename = tbl loop
      execute format('drop policy %I on public.%I', policy_name, tbl);
    end loop;
  end loop;
end $$;

-- The retired backend workspace has no Supabase Auth identity bridge. Block its
-- old crm_* tables by default, and remove any permissive policies or anon grants
-- from every public application table. It remains unmounted in src/App.tsx.
do $$
declare tbl text; policy_name text;
begin
  for tbl in select tablename from pg_tables where schemaname = 'public' loop
    execute format('revoke all on public.%I from public, anon', tbl);
    for policy_name in
      select policyname from pg_policies
      where schemaname = 'public' and tablename = tbl
        and (roles && array['anon','public']::name[])
    loop
      execute format('drop policy %I on public.%I', policy_name, tbl);
    end loop;
    if tbl not in ('employees','leaves','attendance','leads','confirmed_payments','kyc_records','call_logs',
      'crm_clients','profiles','user_roles','teams','team_members','audit_logs') then
      execute format('alter table public.%I enable row level security', tbl);
      execute format('alter table public.%I force row level security', tbl);
      for policy_name in
        select policyname from pg_policies where schemaname = 'public' and tablename = tbl
      loop
        execute format('drop policy %I on public.%I', policy_name, tbl);
      end loop;
    end if;
  end loop;
end $$;

create policy employees_select_scoped on public.employees for select to authenticated
  using (auth_user_id = (select auth.uid())
    or public.has_role(array['super_admin','admin','hr']::public.app_role[])
    or (public.has_role(array['manager','team_lead']::public.app_role[])
      and (public.is_manager_of(id) or public.is_employee_in_my_team(id))));
create policy employees_insert_hr on public.employees for insert to authenticated
  with check (public.has_role(array['super_admin','admin','hr']::public.app_role[]));
create policy employees_update_hr on public.employees for update to authenticated
  using (public.has_role(array['super_admin','admin','hr']::public.app_role[]))
  with check (public.has_role(array['super_admin','admin','hr']::public.app_role[]));

create policy leaves_select_scoped on public.leaves for select to authenticated
  using ("employeeId" = public.current_employee_id()
    or public.has_role(array['super_admin','admin','hr']::public.app_role[])
    or (public.has_role(array['manager','team_lead']::public.app_role[])
      and (public.is_manager_of("employeeId") or public.is_employee_in_my_team("employeeId"))));
create policy leaves_insert_own on public.leaves for insert to authenticated
  with check ("employeeId" = public.current_employee_id() and status = 'Pending');
create policy leaves_update_own_pending on public.leaves for update to authenticated
  using ("employeeId" = public.current_employee_id() and status = 'Pending')
  with check ("employeeId" = public.current_employee_id() and status = 'Pending');
create policy leaves_update_approver on public.leaves for update to authenticated
  using (public.has_role(array['super_admin','admin','hr']::public.app_role[])
    or (public.has_role(array['manager','team_lead']::public.app_role[])
      and (public.is_manager_of("employeeId") or public.is_employee_in_my_team("employeeId"))))
  with check (public.has_role(array['super_admin','admin','hr']::public.app_role[])
    or (public.has_role(array['manager','team_lead']::public.app_role[])
      and (public.is_manager_of("employeeId") or public.is_employee_in_my_team("employeeId"))));

create policy attendance_select_scoped on public.attendance for select to authenticated
  using ("employeeId" = public.current_employee_id()
    or public.has_role(array['super_admin','admin','hr']::public.app_role[])
    or (public.has_role(array['manager','team_lead']::public.app_role[])
      and (public.is_manager_of("employeeId") or public.is_employee_in_my_team("employeeId"))));
create policy attendance_insert_own on public.attendance for insert to authenticated
  with check ("employeeId" = public.current_employee_id());
create policy attendance_update_hr on public.attendance for update to authenticated
  using (public.has_role(array['super_admin','admin','hr']::public.app_role[]))
  with check (public.has_role(array['super_admin','admin','hr']::public.app_role[]));

create policy leads_select_scoped on public.leads for select to authenticated
  using ("assignedToId" = public.current_employee_id()
    or public.has_role(array['super_admin','admin','hr']::public.app_role[])
    or (public.has_role(array['manager','team_lead']::public.app_role[])
      and (public.is_manager_of("assignedToId") or public.is_employee_in_my_team("assignedToId"))));
create policy leads_insert_assigned on public.leads for insert to authenticated
  with check ("assignedToId" = public.current_employee_id()
    or public.is_admin()
    or (public.has_role(array['manager','team_lead']::public.app_role[])
      and (public.is_manager_of("assignedToId") or public.is_employee_in_my_team("assignedToId"))));
create policy leads_update_scoped on public.leads for update to authenticated
  using ("assignedToId" = public.current_employee_id()
    or public.has_role(array['super_admin','admin','manager','team_lead']::public.app_role[])
    and (public.is_admin() or public.is_manager_of("assignedToId") or public.is_employee_in_my_team("assignedToId")))
  with check ("assignedToId" = public.current_employee_id()
    or public.has_role(array['super_admin','admin','manager','team_lead']::public.app_role[])
    and (public.is_admin() or public.is_manager_of("assignedToId") or public.is_employee_in_my_team("assignedToId")));

create policy payments_select_finance on public.confirmed_payments for select to authenticated
  using (public.has_role(array['super_admin','admin','finance','compliance']::public.app_role[]));
-- Payment writes are intentionally absent. Approval/rejection and linked invoice,
-- subscription, client and lead changes must be exposed only through atomic RPCs.

create policy kyc_select_authorized on public.kyc_records for select to authenticated
  using (public.has_role(array['super_admin','admin','compliance']::public.app_role[]));
create policy kyc_insert_authorized on public.kyc_records for insert to authenticated
  with check (public.has_role(array['super_admin','admin','compliance']::public.app_role[]));
create policy kyc_update_reviewers on public.kyc_records for update to authenticated
  using (public.has_role(array['super_admin','admin','compliance']::public.app_role[]))
  with check (public.has_role(array['super_admin','admin','compliance']::public.app_role[]));

create policy call_logs_select_scoped on public.call_logs for select to authenticated
  using ("employeeId" = public.current_employee_id()
    or public.has_role(array['super_admin','admin','manager','team_lead','hr']::public.app_role[])
      and (public.is_admin() or public.is_manager_of("employeeId") or public.is_employee_in_my_team("employeeId")
        or public.has_role(array['hr']::public.app_role[])));
create policy call_logs_insert_own on public.call_logs for insert to authenticated
  with check ("employeeId" = public.current_employee_id());
create policy call_logs_update_manager on public.call_logs for update to authenticated
  using (public.has_role(array['super_admin','admin','manager','team_lead']::public.app_role[])
    and (public.is_admin() or public.is_manager_of("employeeId") or public.is_employee_in_my_team("employeeId")))
  with check (public.has_role(array['super_admin','admin','manager','team_lead']::public.app_role[])
    and (public.is_admin() or public.is_manager_of("employeeId") or public.is_employee_in_my_team("employeeId")));

create policy portal_clients_select_managers on public.crm_clients for select to authenticated
  using (id like 'portal-client-%'
    and (public.has_role(array['super_admin','admin','manager','compliance']::public.app_role[])
      or "ownerId" = public.current_employee_id()));
create policy portal_clients_insert_manager on public.crm_clients for insert to authenticated
  with check (id like 'portal-client-%' and public.has_role(array['super_admin','admin','manager']::public.app_role[]));
create policy portal_clients_update_manager on public.crm_clients for update to authenticated
  using (id like 'portal-client-%' and public.has_role(array['super_admin','admin','manager']::public.app_role[]))
  with check (id like 'portal-client-%' and public.has_role(array['super_admin','admin','manager']::public.app_role[]));

revoke all on function public.current_employee_id() from public, anon;
revoke all on function public.is_employee_in_my_team(text) from public, anon;
revoke all on function public.protect_employee_sensitive_fields() from public, anon, authenticated;
grant execute on function public.current_employee_id() to authenticated;
grant execute on function public.is_employee_in_my_team(text) to authenticated;

-- Remove the known legacy public object policy and block direct anonymous object access.
drop policy if exists testing_storage_allow_all on storage.objects;
revoke all on storage.objects from anon;

notify pgrst, 'reload schema';
commit;

-- Rollback is deliberately not automatic: reverting these policies would restore
-- unsafe public access. Use a reviewed forward-fix, never reapply schema.sql.
