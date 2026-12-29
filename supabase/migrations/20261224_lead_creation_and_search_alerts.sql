begin;

create policy leads_insert_hr_manager_only on public.leads as restrictive
  for insert to authenticated
  with check (
    public.portal_access_active()
    and public.has_role(array['hr','manager']::public.app_role[])
  );

create table public.client_search_events (
  id uuid primary key default gen_random_uuid(),
  employee_id text not null references public.employees(id) on delete cascade,
  search_kind text not null check (search_kind in ('name', 'phone')),
  created_at timestamptz not null default now()
);

create index client_search_events_recent_idx on public.client_search_events (created_at);
alter table public.client_search_events enable row level security;
revoke all on public.client_search_events from anon, authenticated;
grant insert (employee_id, search_kind), select on public.client_search_events to authenticated;

create policy client_search_events_submit on public.client_search_events for insert to authenticated
  with check (
    public.portal_access_active()
    and public.has_role(array['employee']::public.app_role[])
    and employee_id = public.current_employee_id()
  );

create policy client_search_events_manager_read on public.client_search_events for select to authenticated
  using (
    public.portal_access_active()
    and public.has_role(array['manager']::public.app_role[])
    and public.is_manager_of(employee_id)
  );

notify pgrst, 'reload schema';
commit;
