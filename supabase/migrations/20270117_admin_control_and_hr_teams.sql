-- Admin can do the work of every role, except checking payments and KYC, which stays with Finance.
-- The super admin sees everything and changes nothing.
-- HR alone adds employees, invites them and builds teams.
begin;

create or replace function public.acts_as(variadic roles text[])
returns boolean language sql stable security definer set search_path = '' as $$
  select public.portal_access_active() and public.has_role((array['super_admin','admin'] || roles)::public.app_role[]);
$$;

-- One rule on every business table, so no screen or direct request can get around it.
-- Sign-in records, search alerts and the audit trail still have to be written.
-- Accounts stay open so a super admin can still restore an admin's access.
create function public.super_admin_only_views()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and public.has_role(array['super_admin']::public.app_role[]) and not public.has_role(array['admin']::public.app_role[]) then
    raise exception 'Super admin can see everything. Ask an Admin to make this change.' using errcode = '42501';
  end if;
  return null;
end $$;
revoke all on function public.super_admin_only_views() from public, anon, authenticated;
do $$ declare t text;
begin
  for t in select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','p')
    and c.relname not in ('attendance','audit_logs','client_alerts','client_search_events','profiles','user_roles') loop
    execute format('create trigger super_admin_only_views before insert or update or delete on public.%I for each statement execute function public.super_admin_only_views()', t);
  end loop;
end $$;

do $$ declare c text[]; src text;
begin
  foreach c slice 1 in array array[
    ['add_employee(text,text,text,text,text,text,date,numeric)', $a$public.require_role('Only HR or Admin can add employees.', 'hr', 'admin')$a$, $a$public.require_decider('Only HR can add employees.', 'hr')$a$],
    ['save_staff_team(uuid,text,text,text,text[])', $a$public.require_role('Only Admin, HR or a manager can set up teams.', 'admin', 'hr', 'manager')$a$, $a$public.require_decider('Only HR can set up teams.', 'hr')$a$],
    ['delete_staff_team(uuid)', $a$public.require_role('Only Admin, HR or a manager can set up teams.', 'admin', 'hr', 'manager')$a$, $a$public.require_decider('Only HR can set up teams.', 'hr')$a$],
    ['team_board()', $a$public.require_role('Only Admin, HR or a manager can set up teams.', 'admin', 'hr', 'manager')$a$, $a$public.require_role('Only HR can set up teams.', 'hr')$a$],
    ['remove_record(text,text,text)', $a$public.require_decider('Only the super admin can delete records.', 'super_admin')$a$, $a$public.require_decider('Only an admin can delete records.', 'admin')$a$],
    ['restore_record(uuid)', $a$public.require_decider('Only the super admin can restore records.', 'super_admin')$a$, $a$public.require_decider('Only an admin can restore records.', 'admin')$a$],
    ['activity_log(text,date,date,integer)', 'Only a super admin can open the activity log.', 'Only an admin can open the activity log.'],
    ['people_apply(uuid,uuid,text,public.app_role,uuid,timestamptz)', $a$elsif action = 'team' then$a$, $a$elsif action = 'team' then
    raise exception 'HR puts people in teams, on the Teams screen.' using errcode = '42501';$a$],
    ['people_invite(uuid,text,public.app_role,text,uuid)', $a$actor_is_admin := public.people_actor_can_manage(actor);$a$, $a$-- HR invites staff. An admin account can only be opened by an admin.
  actor_is_admin := public.people_actor_can_manage(actor) and requested_role in ('admin','super_admin','senior_hr');$a$],
    ['people_invite(uuid,text,public.app_role,text,uuid)', $a$requested_role in ('employee','team_lead','manager'))$a$, $a$requested_role in ('employee','team_lead','manager','hr','finance','research'))$a$]
  ] loop
    src := pg_get_functiondef(('public.' || c[1])::regprocedure);
    if position(c[2] in src) = 0 then raise exception 'Unexpected definition of %', c[1]; end if;
    execute replace(src, c[2], c[3]);
  end loop;
end $$;

-- Older ways to build a team or add staff.
drop function public.save_team(uuid, text, uuid, uuid);
do $$ declare f regprocedure;
begin
  for f in select oid::regprocedure from pg_proc where pronamespace = 'public'::regnamespace and proname in ('create_staff_team','people_create_team') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;
drop policy if exists teams_admin_manage on public.teams;
drop policy if exists team_members_admin_manage on public.team_members;
drop policy if exists employees_insert_hr on public.employees;
drop policy if exists manager_onboard_direct_report on public.employees;
create policy teams_office_read on public.teams for select to authenticated using (public.acts_as('hr'));
create policy team_members_office_read on public.team_members for select to authenticated using (public.acts_as('hr'));

do $$ declare p text;
begin
  for p in select policyname from pg_policies where schemaname = 'public' and tablename = 'removed_records' loop execute format('drop policy %I on public.removed_records', p); end loop;
end $$;
create policy removed_records_read on public.removed_records for select to authenticated using (public.acts_as('admin'));

notify pgrst, 'reload schema';
commit;
