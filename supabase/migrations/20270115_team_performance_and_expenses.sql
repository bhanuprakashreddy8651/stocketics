-- HR uploads leads to the pool, Finance records expenses for Admin to approve,
-- and leaders see what became of the leads given to each member of their teams.
begin;

-- Lead pool --------------------------------------------------------------------
do $$ declare src text := pg_get_functiondef('public.add_lead(text,text,text,text,text)'::regprocedure);
  old_rule text := $q$'Only admins and managers can add leads.', 'admin', 'manager')$q$;
begin
  if position(old_rule in src) = 0 then raise exception 'Unexpected definition of add_lead'; end if;
  execute replace(src, old_rule, $q$'Only admins, managers and HR can add leads.', 'admin', 'manager', 'hr')$q$);
end $$;

-- How many leads are waiting, by language and state. It never returns a client.
create function public.lead_pool()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_role('Your role cannot see the lead pool.', 'admin', 'manager', 'hr');
  return (with waiting as materialized (select coalesce(nullif(btrim(language), ''), 'Not set') as language, coalesce(nullif(btrim(state), ''), 'Not set') as state
      from public.leads where crm_status = 'New' and lead_request_id is null and id not like 'lead-pool-gen-%' and coalesce("assignedToId", '') = '' and coalesce("teamLeaderId", '') = '')
    select jsonb_build_object('total', (select count(*) from waiting),
      'languages', coalesce((select jsonb_agg(jsonb_build_object('name', x.language, 'n', x.n) order by x.n desc, x.language) from (select language, count(*)::int n from waiting group by 1) x), '[]'::jsonb),
      'states', coalesce((select jsonb_agg(jsonb_build_object('name', x.state, 'n', x.n) order by x.n desc, x.state) from (select state, count(*)::int n from waiting group by 1) x), '[]'::jsonb)));
end $$;

-- Team performance -------------------------------------------------------------
create function public.lead_given_on(value text)
returns date language sql stable set search_path = '' as $$
  select case when value ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}' then (value::timestamptz at time zone 'Asia/Kolkata')::date when value ~ '^\d{4}-\d{2}-\d{2}' then left(value, 10)::date end;
$$;
-- Leads given in the period and what became of them, for each caller this person may see.
-- Without dates it covers every lead the caller holds.
create function public.team_performance(p_from date default null, p_to date default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare a timestamptz := p_from::timestamp at time zone 'Asia/Kolkata'; b timestamptz := (p_to + 1)::timestamp at time zone 'Asia/Kolkata';
begin
  perform public.require_role('Your role cannot see team performance.', 'admin', 'hr', 'manager', 'team_lead');
  if (p_from is null) <> (p_to is null) or p_to < p_from then raise exception 'Choose a valid date range.'; end if;
  return (with staff as materialized (select v.* from public.visible_staff() v where v.role in ('employee','team_lead')),
    held as (select l."assignedToId" as id, l.crm_status as s, l."callbackDate" as due from public.leads l join staff on staff.employee_id = l."assignedToId"
      where l."isTeamPool" is not true and l.id not like 'lead-pool-gen-%' and (p_from is null or public.lead_given_on(l."assignedAt") between p_from and p_to)),
    sums as (select id, count(*)::int as given, count(*) filter (where s = 'New')::int as pending, count(*) filter (where s = 'Interested')::int as interested,
        count(*) filter (where s in ('Call back','Follow-up'))::int as follow, count(*) filter (where s = 'Not reachable')::int as missed, count(*) filter (where s = 'Not interested')::int as refused,
        count(*) filter (where s = 'Invalid')::int as invalid, count(*) filter (where s = 'Do not call')::int as dnd, count(*) filter (where s in ('Payment pending','Converted'))::int as won,
        count(*) filter (where s in ('Call back','Interested','Follow-up','Not reachable') and coalesce(due, '') <> '' and left(due, 10) < to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM-DD'))::int as overdue
      from held group by id),
    logged as (select c."employeeId" as id, count(*)::int as calls, max(c.created) as latest from public.call_logs c join staff on staff.employee_id = c."employeeId"
      where p_from is null or (c.created >= a and c.created < b) group by 1)
    select jsonb_build_object(
      'teams', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'manager', me.name, 'leader', le.name) order by t.name) from public.teams t
        left join public.profiles mp on mp.id = t.manager_user_id left join public.employees me on me.id = mp.employee_id
        left join public.profiles lp on lp.id = t.leader_user_id left join public.employees le on le.id = lp.employee_id
        where public.acts_as('admin', 'hr') or auth.uid() in (t.manager_user_id, t.leader_user_id)), '[]'::jsonb),
      'people', coalesce((select jsonb_agg(jsonb_build_object('id', s.employee_id, 'name', s.name, 'role', s.role, 'teamId', s.team_id, 'team', s.team, 'given', coalesce(x.given, 0), 'pending', coalesce(x.pending, 0),
          'interested', coalesce(x.interested, 0), 'follow', coalesce(x.follow, 0), 'missed', coalesce(x.missed, 0), 'refused', coalesce(x.refused, 0), 'invalid', coalesce(x.invalid, 0), 'dnd', coalesce(x.dnd, 0),
          'won', coalesce(x.won, 0), 'overdue', coalesce(x.overdue, 0), 'calls', coalesce(g.calls, 0), 'latest', g.latest) order by s.name)
        from staff s left join sums x on x.id = s.employee_id left join logged g on g.id = s.employee_id), '[]'::jsonb)));
end $$;
-- The leads behind a figure. The client's number is never part of this list.
create function public.team_leads(p_staff text[], p_from date default null, p_to date default null)
returns table (id text, name text, status text, language text, city text, caller text, given_on date, last_contact text, follow_up text, note text)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_role('Your role cannot see team performance.', 'admin', 'hr', 'manager', 'team_lead');
  return query with staff as materialized (select v.employee_id, v.name from public.visible_staff() v where v.role in ('employee','team_lead') and v.employee_id = any(p_staff))
    select l.id, coalesce(nullif(btrim(l."clientName"), ''), 'Unnamed lead'), l.crm_status, l.language, l.city, staff.name, public.lead_given_on(l."assignedAt"), l."lastContactDate",
      nullif(concat_ws(' ', nullif(left(l."callbackDate", 10), ''), nullif(l."callbackTime", '')), ''), regexp_replace(coalesce(l.description, ''), '(\+?\d[\s-]?){8,}', '[number hidden] ', 'g')
    from public.leads l join staff on staff.employee_id = l."assignedToId"
    where l."isTeamPool" is not true and l.id not like 'lead-pool-gen-%' and (p_from is null or public.lead_given_on(l."assignedAt") between p_from and p_to);
end $$;

-- Expenses ----------------------------------------------------------------------
create table public.expenses (id uuid primary key default gen_random_uuid(), spent_on date not null, category text not null, amount numeric(12,2) not null check (amount > 0), paid_to text not null, method text not null,
  bill_no text not null default '', note text not null default '', status text not null default 'Pending' check (status in ('Pending','Approved','Rejected')),
  added_by uuid not null references auth.users(id), added_by_name text not null, decided_by uuid references auth.users(id), decided_by_name text, decided_at timestamptz, reason text, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create index expenses_by_day on public.expenses (spent_on desc);
alter table public.expenses enable row level security;
revoke all on public.expenses from public, anon, authenticated;
grant select on public.expenses to authenticated;
create policy expenses_read on public.expenses for select to authenticated using ((select public.acts_as('admin', 'finance')));

create function public.save_expense(p_id uuid, p_date date, p_category text, p_amount numeric, p_paid_to text, p_method text, p_bill text, p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare e public.expenses%rowtype; new_id uuid; today date := (now() at time zone 'Asia/Kolkata')::date; bill text := left(btrim(coalesce(p_bill, '')), 60);
begin
  perform public.require_role('Only Finance can record expenses.', 'finance');
  if p_date is null or p_date > today or p_date < today - 400 then raise exception 'Choose the day it was paid, not later than today.'; end if;
  if p_category is null or p_category not in ('Rent','Electricity and internet','Software and data','Marketing and leads','Office supplies','Travel','Staff welfare','Professional fees','Taxes and licences','Repairs','Other') then raise exception 'Choose a category.'; end if;
  if p_amount is null or p_amount <= 0 or p_amount >= 100000000 then raise exception 'Enter the amount paid.'; end if;
  if length(btrim(coalesce(p_paid_to, ''))) < 2 then raise exception 'Enter who was paid.'; end if;
  if p_method is null or p_method not in ('Bank transfer','UPI','Card','Cash','Cheque') then raise exception 'Choose how it was paid.'; end if;
  if p_category = 'Other' and length(btrim(coalesce(p_note, ''))) < 3 then raise exception 'Describe this expense in the note.'; end if;
  perform pg_advisory_xact_lock(417043, 5);
  if bill <> '' and exists (select 1 from public.expenses x where lower(x.bill_no) = lower(bill) and lower(x.paid_to) = lower(btrim(p_paid_to)) and x.status <> 'Rejected' and x.id is distinct from p_id) then
    raise exception 'This bill from % is already recorded.', btrim(p_paid_to); end if;
  if p_id is null then
    insert into public.expenses(spent_on, category, amount, paid_to, method, bill_no, note, added_by, added_by_name)
      values (p_date, p_category, round(p_amount, 2), left(btrim(p_paid_to), 120), p_method, bill, left(btrim(coalesce(p_note, '')), 500), auth.uid(), public.onboarding_actor_name()) returning id into new_id;
    return new_id;
  end if;
  select * into e from public.expenses where id = p_id for update;
  if not found then raise exception 'This expense no longer exists.'; end if;
  if e.status = 'Approved' then raise exception 'An approved expense cannot be changed.'; end if;
  -- Whoever last changed it counts as the person who added it, so they cannot approve it either.
  update public.expenses set spent_on = p_date, category = p_category, amount = round(p_amount, 2), paid_to = left(btrim(p_paid_to), 120), method = p_method, bill_no = bill, note = left(btrim(coalesce(p_note, '')), 500),
    status = 'Pending', added_by = auth.uid(), added_by_name = public.onboarding_actor_name(), decided_by = null, decided_by_name = null, decided_at = null, reason = null, updated_at = now() where id = p_id;
  return p_id;
end $$;
create function public.decide_expense(p_id uuid, p_approve boolean, p_reason text default '')
returns void language plpgsql security definer set search_path = '' as $$
declare e public.expenses%rowtype;
begin
  perform public.require_role('Only Admin can approve expenses.', 'admin');
  select * into e from public.expenses where id = p_id for update;
  if not found or e.status <> 'Pending' then raise exception 'This expense was already decided.'; end if;
  if e.added_by = auth.uid() then raise exception 'You cannot approve an expense you added.' using errcode = '42501'; end if;
  update public.expenses set status = case when p_approve is true then 'Approved' else 'Rejected' end, reason = case when p_approve is true then null else public.require_reason(p_reason) end,
    decided_by = auth.uid(), decided_by_name = public.onboarding_actor_name(), decided_at = now(), updated_at = now() where id = p_id;
  insert into public.audit_logs(actor_id, action, entity_type, entity_id, after_data) values (auth.uid(), case when p_approve is true then 'expense.approved' else 'expense.rejected' end, 'expenses', p_id::text, jsonb_build_object('amount', e.amount, 'category', e.category, 'paidTo', e.paid_to));
end $$;

-- The menu shows Admin what waits for approval, and Finance what came back.
do $$ declare src text := pg_get_functiondef('public.desk_counts()'::regprocedure); mark text := $q$'complaints', case when$q$;
begin
  if position(mark in src) = 0 then raise exception 'Unexpected definition of desk_counts'; end if;
  execute replace(src, mark, $q$'expenses', case when public.acts_as('admin') then (select count(*) from public.expenses where status = 'Pending') when public.acts_as('finance') then (select count(*) from public.expenses where status = 'Rejected') else 0 end,
    'complaints', case when$q$);
end $$;

revoke all on function public.lead_pool(), public.lead_given_on(text), public.team_performance(date, date), public.team_leads(text[], date, date), public.save_expense(uuid, date, text, numeric, text, text, text, text), public.decide_expense(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.lead_pool(), public.team_performance(date, date), public.team_leads(text[], date, date), public.save_expense(uuid, date, text, numeric, text, text, text, text), public.decide_expense(uuid, boolean, text) to authenticated;
notify pgrst, 'reload schema';
commit;
