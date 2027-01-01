-- Client search for callers as well as managers, and a popup for whoever handles the client that was opened.
begin;

create table public.client_alerts (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null references public.employees(id) on delete cascade,
  searcher_user uuid not null,
  searcher_name text not null,
  searcher_role text not null,
  client_ref text not null,
  client_name text not null,
  client_phone text not null,
  created_at timestamptz not null default now(),
  seen_at timestamptz
);
create index client_alerts_waiting on public.client_alerts (owner_id, created_at) where seen_at is null;
create index client_alerts_recent on public.client_alerts (searcher_user, client_phone, created_at);
alter table public.client_alerts enable row level security;
revoke all on public.client_alerts from public, anon, authenticated;
grant select on public.client_alerts to authenticated;
create policy client_alerts_own on public.client_alerts for select to authenticated
  using ((select public.portal_access_active()) and owner_id = (select public.current_employee_id()));
alter publication supabase_realtime add table public.client_alerts;

create function public.seen_client_alerts(p_ids uuid[])
returns void language sql security definer set search_path = '' as $$
  update public.client_alerts set seen_at = now() where id = any(p_ids) and seen_at is null and owner_id = public.current_employee_id() and public.portal_access_active();
$$;

-- The full record keeps its content but can no longer be read directly: open_client decides who sees it.
do $$ declare src text := pg_get_functiondef('public.client_360(text)'::regprocedure); guard text := $q$  if not public.portal_access_active() or not (public.is_admin() or public.has_role(array['hr','manager']::public.app_role[])) then
    raise exception 'Client lookup is available to managers and HR' using errcode = '42501';
  end if;
$q$; begin
  if position(guard in src) = 0 or position('public.client_360(' in src) = 0 then raise exception 'Unexpected definition of client_360'; end if;
  execute replace(replace(src, guard, ''), 'public.client_360(', 'public.client_record(');
end $$;
revoke all on function public.client_record(text) from public, anon, authenticated;
drop function public.client_360(text);

create function public.find_clients(p_query text)
returns table(ref text, name text, phone text, place text, kind text) language plpgsql stable security definer set search_path = '' as $$
declare q text := lower(btrim(coalesce(p_query, ''))); digits text := regexp_replace(q, '\D', '', 'g'); by_number boolean := q ~ '^[+0-9 ()-]+$';
  whole text := public.lead_phone_key(q); boss boolean := public.acts_as('admin','manager','hr'); staff text[];
begin
  perform public.require_role('Your role cannot search clients.', 'admin', 'manager', 'hr', 'team_lead', 'employee');
  if by_number and length(digits) < 4 then raise exception 'Enter at least 4 digits of the number.'; end if;
  if not by_number and length(q) < 3 then raise exception 'Enter at least 3 letters.'; end if;
  if by_number and length(whole) = 10 then digits := whole; end if;
  staff := array(select v.employee_id from public.visible_staff() v);
  return query
  with hits as (
    select 'order:' || c.id as r, c.client_name as n, c.phone_key as k, concat_ws(', ', nullif(c.city, ''), nullif(c.state, '')) as p, c.owner_id as o, case when c.stage = 'ACTIVE' then 'Client' else 'Order' end as t, 0 as rank, c.created_at as at
      from public.onboarding_cases c where case when by_number then position(digits in c.phone_key) > 0
        else position(q in lower(c.client_name)) > 0 or position(q in lower(c.email)) > 0 or lower(c.invoice_no) = q end
    union all
    select 'lead:' || l.id, coalesce(l."clientName", ''), public.lead_phone_key(l.phone), concat_ws(', ', nullif(l.city, ''), nullif(l.state, '')), coalesce(l."assignedToId", ''), 'Lead', 1, l.created
      from public.leads l where l.id not like 'lead-pool-gen-%' and case when by_number then position(digits in public.lead_phone_key(l.phone)) > 0
        else position(q in lower(l."clientName")) > 0 or position(q in lower(l.email)) > 0 end),
  people as (select distinct on (h.k) h.* from hits h order by h.k, h.rank, h.at desc)
  select x.r, coalesce(nullif(x.n, ''), 'Unnamed client'), case when boss or x.o = any(staff) or (by_number and x.k = whole) then x.k else left(x.k, 2) || 'XXXXXX' || right(x.k, 2) end, x.p, x.t
    from people x order by (lower(x.n) = q) desc, (position(q in lower(x.n)) = 1) desc, x.rank, x.n, x.k limit 25;
end $$;

create function public.open_client(p_ref text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare k text; found_name text; owners text[]; full_view boolean; me text := coalesce(public.current_employee_id(), ''); handler text; handler_team text;
begin
  perform public.require_role('Your role cannot search clients.', 'admin', 'manager', 'hr', 'team_lead', 'employee');
  if p_ref like 'order:%' then select c.phone_key, c.client_name into k, found_name from public.onboarding_cases c where c.id::text = substr(p_ref, 7);
  elsif p_ref like 'lead:%' then select public.lead_phone_key(l.phone), l."clientName" into k, found_name from public.leads l where l.id = substr(p_ref, 6); end if;
  if k is null then raise exception 'This client no longer exists. Search again.'; end if;
  if k !~ '^[0-9]{10}$' then raise exception 'This client has no valid mobile number saved.'; end if;
  found_name := coalesce(nullif(found_name, ''), 'Unnamed client');
  owners := array(select l."assignedToId" from public.leads l where public.lead_phone_key(l.phone) = k and coalesce(l."assignedToId", '') <> '' and l."isTeamPool" is not true
    union select c.owner_id from public.onboarding_cases c where c.phone_key = k and c.stage <> 'REJECTED');
  full_view := public.acts_as('admin','manager','hr') or (cardinality(owners) > 0 and owners <@ array(select v.employee_id from public.visible_staff() v));

  -- One popup for each person who opens the client, not one for every click.
  insert into public.client_alerts(owner_id, searcher_user, searcher_name, searcher_role, client_ref, client_name, client_phone)
    select e.id, auth.uid(), public.onboarding_actor_name(), (select u.role::text from public.user_roles u where u.user_id = auth.uid() order by u.role limit 1), p_ref, found_name, k
      from public.employees e where e.id = any(owners) and e.id <> me
        and not exists (select 1 from public.client_alerts a where a.owner_id = e.id and a.searcher_user = auth.uid() and a.client_phone = k and a.created_at > now() - interval '10 minutes');

  if full_view then
    return public.client_record(k) || jsonb_build_object('full', true, 'name', found_name, 'phone', k, 'orders', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'stage', c.stage, 'plan', c.service_name,
      'months', c.tenure_months, 'amount', c.amount, 'paid', c.payment_date, 'utr', c.utr, 'verifiedBy', c.payment_verified_by, 'from', c.start_date, 'until', c.end_date, 'invoice', c.invoice_no, 'owner', c.owner_name,
      'email', c.email, 'city', c.city, 'state', c.state, 'kyc', c.kyc_status) order by c.created_at desc) from public.onboarding_cases c where c.phone_key = k), '[]'::jsonb));
  end if;
  insert into public.audit_logs(actor_id, action, entity_type, after_data) values (auth.uid(), 'client.lookup', 'client_record', jsonb_build_object('limited', true));
  select e.name, (select t.name from public.teams t join public.profiles p on p.employee_id = e.id where t.leader_user_id = p.id or exists (select 1 from public.team_members m where m.team_id = t.id and m.user_id = p.id) order by t.created_at limit 1)
    into handler, handler_team from public.employees e where e.id = any(owners) order by (not e.id = any(array(select v.employee_id from public.visible_staff() v))) desc, e.name limit 1;
  return jsonb_build_object('full', false, 'name', found_name, 'phone', left(k, 2) || 'XXXXXX' || right(k, 2), 'handler', handler, 'team', handler_team,
    'client', exists (select 1 from public.onboarding_cases c where c.phone_key = k and c.stage = 'ACTIVE'));
end $$;

revoke all on function public.seen_client_alerts(uuid[]), public.find_clients(text), public.open_client(text) from public, anon;
grant execute on function public.seen_client_alerts(uuid[]), public.find_clients(text), public.open_client(text) to authenticated;
notify pgrst, 'reload schema';
commit;
