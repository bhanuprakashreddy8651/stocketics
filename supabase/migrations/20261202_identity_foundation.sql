-- Identity foundation for Supabase Auth. Additive, transactional, repeatable.
-- This migration intentionally does NOT enable/force RLS on business tables:
-- those policies must be deployed only with the matching authenticated app and
-- role-negative test suite. Never use supabase/schema.sql (legacy test schema).
begin;

do $$ begin
  create type public.app_role as enum
    ('super_admin','admin','hr','manager','team_lead','employee','finance','compliance','support');
exception when duplicate_object then null; end $$;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  employee_id text unique references public.employees(id) on delete set null,
  display_name text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.user_roles (
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.app_role not null,
  granted_by uuid references auth.users(id) on delete set null,
  granted_at timestamptz not null default now(),
  primary key (user_id, role)
);

create table if not exists public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  manager_user_id uuid references auth.users(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.team_members (
  team_id uuid not null references public.teams(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (team_id, user_id)
);

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id text,
  before_data jsonb,
  after_data jsonb,
  user_agent text,
  created_at timestamptz not null default now()
);

create index if not exists profiles_employee_id_idx on public.profiles(employee_id);
create index if not exists user_roles_role_user_idx on public.user_roles(role, user_id);
create index if not exists teams_manager_user_idx on public.teams(manager_user_id);
create index if not exists team_members_user_idx on public.team_members(user_id, team_id);
create index if not exists audit_logs_entity_created_idx on public.audit_logs(entity_type, entity_id, created_at desc);
create index if not exists audit_logs_actor_created_idx on public.audit_logs(actor_id, created_at desc);

alter table public.employees add column if not exists auth_user_id uuid;
do $$ begin
  alter table public.employees add constraint employees_auth_user_id_fkey
    foreign key (auth_user_id) references auth.users(id) on delete set null;
exception when duplicate_object then null; end $$;
create unique index if not exists employees_auth_user_id_unique on public.employees(auth_user_id) where auth_user_id is not null;

create or replace function public.has_role(required_roles public.app_role[])
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.user_roles ur
    where ur.user_id = (select auth.uid()) and ur.role = any(required_roles)
  );
$$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.has_role(array['super_admin','admin']::public.app_role[]);
$$;

create or replace function public.is_manager_of(target_employee_id text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.employees target
    join public.profiles manager_profile on manager_profile.employee_id = target."managerId"
    where target.id = target_employee_id and manager_profile.id = (select auth.uid())
  ) or exists (
    select 1 from public.profiles target_profile
    join public.team_members tm on tm.user_id = target_profile.id
    join public.teams t on t.id = tm.team_id
    where target_profile.employee_id = target_employee_id and t.manager_user_id = (select auth.uid())
  );
$$;

create or replace function public.team_ids_for(target_user_id uuid default auth.uid())
returns setof uuid language plpgsql stable security definer set search_path = '' as $$
begin
  if target_user_id is distinct from (select auth.uid())
     and not public.has_role(array['super_admin','admin','hr']::public.app_role[]) then
    raise exception 'Cannot inspect another user''s team memberships' using errcode = '42501';
  end if;
  return query
    select tm.team_id from public.team_members tm where tm.user_id = target_user_id
    union
    select t.id from public.teams t where t.manager_user_id = target_user_id;
end;
$$;

alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.teams enable row level security;
alter table public.team_members enable row level security;
alter table public.audit_logs enable row level security;
alter table public.profiles force row level security;
alter table public.user_roles force row level security;
alter table public.teams force row level security;
alter table public.team_members force row level security;
alter table public.audit_logs force row level security;

drop policy if exists profiles_read_scoped on public.profiles;
create policy profiles_read_scoped on public.profiles for select to authenticated
  using (id = (select auth.uid()) or public.has_role(array['super_admin','admin','hr']::public.app_role[])
    or public.is_manager_of(employee_id));
drop policy if exists profiles_update_self on public.profiles;
create policy profiles_update_self on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

drop policy if exists roles_read_scoped on public.user_roles;
create policy roles_read_scoped on public.user_roles for select to authenticated
  using (user_id = (select auth.uid()) or public.is_admin());

drop policy if exists teams_read_member on public.teams;
create policy teams_read_member on public.teams for select to authenticated
  using (id in (select public.team_ids_for()) or public.is_admin() or public.has_role(array['hr']::public.app_role[]));
drop policy if exists teams_admin_manage on public.teams;
create policy teams_admin_manage on public.teams for all to authenticated
  using (public.is_admin() or public.has_role(array['hr']::public.app_role[]))
  with check (public.is_admin() or public.has_role(array['hr']::public.app_role[]));

drop policy if exists team_members_read_scoped on public.team_members;
create policy team_members_read_scoped on public.team_members for select to authenticated
  using (user_id = (select auth.uid()) or team_id in (select public.team_ids_for())
    or public.is_admin() or public.has_role(array['hr']::public.app_role[]));
drop policy if exists team_members_admin_manage on public.team_members;
create policy team_members_admin_manage on public.team_members for all to authenticated
  using (public.is_admin() or public.has_role(array['hr']::public.app_role[]))
  with check (public.is_admin() or public.has_role(array['hr']::public.app_role[]));

drop policy if exists audit_logs_read_authorized on public.audit_logs;
create policy audit_logs_read_authorized on public.audit_logs for select to authenticated
  using (public.has_role(array['super_admin','admin','compliance']::public.app_role[]));
revoke all on public.audit_logs from anon, authenticated;
grant select on public.audit_logs to authenticated;
revoke insert, update, delete, truncate, references, trigger on public.audit_logs from anon, authenticated;

revoke all on public.profiles, public.user_roles, public.teams, public.team_members from public, anon;
grant select on public.profiles, public.user_roles, public.teams, public.team_members to authenticated;
grant update (display_name) on public.profiles to authenticated;
grant insert, update, delete on public.teams, public.team_members to authenticated;
revoke insert, update, delete on public.user_roles from anon, authenticated;

create or replace function public.grant_user_role(target_user_id uuid, target_role public.app_role)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_role(array['super_admin','admin']::public.app_role[]) then
    raise exception 'Insufficient role to grant access' using errcode = '42501';
  end if;
  if target_role = 'super_admin' and not public.has_role(array['super_admin']::public.app_role[]) then
    raise exception 'Only a super administrator can grant super administrator access' using errcode = '42501';
  end if;
  insert into public.user_roles(user_id, role, granted_by)
    values (target_user_id, target_role, (select auth.uid()))
    on conflict (user_id, role) do nothing;
  insert into public.audit_logs(actor_id, action, entity_type, entity_id, after_data)
    values ((select auth.uid()), 'role.grant', 'user_roles', target_user_id::text,
      jsonb_build_object('role', target_role));
end;
$$;
revoke all on function public.grant_user_role(uuid, public.app_role) from public, anon;
grant execute on function public.grant_user_role(uuid, public.app_role) to authenticated;

create or replace function public.record_auth_login()
returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  insert into public.audit_logs(actor_id, action, entity_type, entity_id)
    values ((select auth.uid()), 'auth.login', 'auth.users', (select auth.uid())::text);
end;
$$;
revoke all on function public.record_auth_login() from public, anon;
grant execute on function public.record_auth_login() to authenticated;

create or replace function public.redact_audit_json(value jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare result jsonb;
begin
  if jsonb_typeof(value) = 'object' then
    select coalesce(jsonb_object_agg(key,
      case when lower(key) = any(array['pan','pannumber','panno','pan_no','aadhaarnumber','aadhaar','aadhaar_no','accountnumber','ifsc','bankaccount','phone','mobile','email','password','token','otp'])
        then '"[REDACTED]"'::jsonb
        else public.redact_audit_json(val) end), '{}'::jsonb)
      into result from jsonb_each(value) as fields(key, val);
    return result;
  elsif jsonb_typeof(value) = 'array' then
    select coalesce(jsonb_agg(public.redact_audit_json(item)), '[]'::jsonb)
      into result from jsonb_array_elements(value) as items(item);
    return result;
  end if;
  return value;
end;
$$;

create or replace function public.audit_business_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare old_row jsonb; new_row jsonb; entity_key text;
begin
  if tg_op <> 'INSERT' then old_row := public.redact_audit_json(to_jsonb(old)); end if;
  if tg_op <> 'DELETE' then new_row := public.redact_audit_json(to_jsonb(new)); end if;
  entity_key := coalesce(new_row ->> 'id', old_row ->> 'id');
  insert into public.audit_logs(actor_id, action, entity_type, entity_id, before_data, after_data)
    values ((select auth.uid()), lower(tg_op), tg_table_name, entity_key, old_row, new_row);
  return coalesce(new, old);
end;
$$;

create or replace function public.reject_audit_mutation()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'Audit history is append-only' using errcode = '42501';
end;
$$;
drop trigger if exists audit_logs_append_only on public.audit_logs;
create trigger audit_logs_append_only before update or delete on public.audit_logs
  for each row execute function public.reject_audit_mutation();

do $$
declare tbl text;
begin
  foreach tbl in array array['employees','leaves','attendance','leads','confirmed_payments','kyc_records','call_logs','crm_clients'] loop
    if to_regclass(format('public.%I', tbl)) is not null then
      execute format('drop trigger if exists audit_business_change on public.%I', tbl);
      execute format('create trigger audit_business_change after insert or update or delete on public.%I for each row execute function public.audit_business_change()', tbl);
    end if;
  end loop;
end $$;

revoke all on function public.redact_audit_json(jsonb) from public, anon;
revoke all on function public.audit_business_change() from public, anon, authenticated;
revoke all on function public.reject_audit_mutation() from public, anon, authenticated;

revoke all on function public.has_role(public.app_role[]) from public, anon;
revoke all on function public.is_admin() from public, anon;
revoke all on function public.is_manager_of(text) from public, anon;
revoke all on function public.team_ids_for(uuid) from public, anon;
grant execute on function public.has_role(public.app_role[]) to authenticated;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_manager_of(text) to authenticated;
grant execute on function public.team_ids_for(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;

-- Rollback notes: this is additive. Roll back only in a reviewed maintenance
-- window after dependent application code is reverted. Do not drop user rows,
-- audit rows, employee links, or role assignments automatically.
