-- HR records expenses, Admin and Super admin see them. Sales by manager, team and person, with salary worked out as a share of net sales,
-- incentives that are checked before they join the salary, and Finance sending invoices.
begin;

-- 1. Expenses belong to HR and count as soon as they are recorded.
update public.expenses set status = 'Approved', updated_at = now() where status = 'Pending';
do $do$
declare body text; next text; pair text[];
begin
  body := pg_get_functiondef('public.save_expense(uuid,date,text,numeric,text,text,text,text)'::regprocedure); next := body;
  foreach pair slice 1 in array array[['perform public.require_role(''Only Finance can record expenses.'', ''finance'')', 'perform public.require_decider(''Only HR can record expenses.'', ''hr'')'],
      ['note, added_by, added_by_name)', 'note, status, added_by, added_by_name)'], ['500), auth.uid(), public.onboarding_actor_name()) returning', '500), ''Approved'', auth.uid(), public.onboarding_actor_name()) returning'],
      ['  if e.status = ''Approved'' then raise exception ''An approved expense cannot be changed.''; end if;', '  insert into public.audit_logs(actor_id, action, entity_type, entity_id, before_data) values (auth.uid(), ''expense.changed'', ''expenses'', p_id::text, to_jsonb(e));'],
      ['  -- Whoever last changed it counts as the person who added it, so they cannot approve it either.', ''], ['status = ''Pending'', added_by = auth.uid(), added_by_name = public.onboarding_actor_name(),', 'status = ''Approved'',']] loop
    if position(pair[1] in next) = 0 then raise exception 'save_expense has changed: %', pair[1]; end if; next := replace(next, pair[1], pair[2]); end loop;
  execute next;
  body := pg_get_functiondef('public.remove_record(text,text,text)'::regprocedure);
  next := replace(body, 'perform public.require_decider(''Only an admin can delete records.'', ''admin'');', 'if p_kind = ''Expense'' then perform public.require_decider(''Only HR can delete expenses.'', ''hr''); else perform public.require_decider(''Only an admin can delete records.'', ''admin''); end if;');
  if next = body then raise exception 'remove_record has changed'; end if; execute next;
  body := pg_get_functiondef('public.send_invoice(uuid)'::regprocedure);
  next := replace(body, 'perform public.require_role(''Only Admin can send invoices.'', ''admin'')', 'perform public.require_decider(''Only Finance or Admin can create invoices.'', ''admin'', ''finance'')');
  if next = body then raise exception 'send_invoice has changed'; end if; execute next;
end $do$;
drop function public.decide_expense(uuid, boolean, text);
drop policy expenses_read on public.expenses;
create policy expenses_read on public.expenses for select to authenticated using ((select public.acts_as('admin', 'hr')));

-- 2. Who made a sale stays with the sale, even when the client later moves to somebody else.
alter table public.onboarding_cases add column sold_by text, add column invoice_delivered_at timestamptz, add column invoice_delivered_by text;
update public.onboarding_cases set sold_by = owner_id where payment_verified_at is not null;
update public.onboarding_cases set invoice_delivered_at = invoice_sent_at, invoice_delivered_by = 'Before this was tracked' where invoice_no is not null;
create function public.keep_seller() returns trigger language plpgsql set search_path = '' as $$
begin if new.payment_verified_at is not null and new.sold_by is null then new.sold_by := new.owner_id; end if; return new; end $$;
create trigger keep_seller before insert or update of payment_verified_at on public.onboarding_cases for each row execute function public.keep_seller();
create function public.sales_made(p_from date, p_to date) returns table (employee_id text, on_day date, amount numeric) language sql stable security definer set search_path = '' as $$
  select coalesce(c.sold_by, c.owner_id), (c.payment_verified_at at time zone 'Asia/Kolkata')::date, coalesce(c.amount, 0) from public.onboarding_cases c
  where c.stage <> 'REJECTED' and c.payment_verified_at >= p_from::timestamp at time zone 'Asia/Kolkata' and c.payment_verified_at < (p_to + 1)::timestamp at time zone 'Asia/Kolkata';
$$;

-- 3. The rules Admin sets: GST, the usual share for each role, and the reward steps.
create table public.pay_rules (id boolean primary key default true check (id), gst numeric not null default 18 check (gst >= 0 and gst < 100), role_percent jsonb not null default '{"employee":40,"team_lead":45,"senior_team_lead":47,"manager":50}');
insert into public.pay_rules default values;
create table public.reward_steps (kind text not null check (kind in ('Day','Month')), sales numeric not null check (sales > 0), reward numeric not null check (reward > 0), label text not null default '', primary key (kind, sales));
insert into public.reward_steps values ('Day', 25000, 1000, 'Movie ticket'), ('Day', 50000, 2500, ''), ('Day', 75000, 3500, ''), ('Day', 100000, 5000, ''), ('Month', 200000, 4000, ''), ('Month', 300000, 7000, ''), ('Month', 400000, 10000, ''), ('Month', 500000, 15000, '');
-- A person's share from a month on. No percent means a fixed salary.
create table public.pay_rates (employee_id text not null references public.employees(id) on delete cascade, from_month date not null check (extract(day from from_month) = 1), percent numeric check (percent > 0 and percent <= 100), basis text not null default 'Own' check (basis in ('Own','Team')), set_by_name text not null, set_at timestamptz not null default now(), primary key (employee_id, from_month));
create table public.incentives (id uuid primary key default gen_random_uuid(), employee_id text not null, employee_name text not null, month date not null, kind text not null check (kind in ('Day','Month')), on_day date not null, sales numeric not null, reward numeric not null check (reward > 0), label text not null default '',
  status text not null check (status in ('Verified','Rejected')), reason text, decided_by uuid not null, decided_by_name text not null, decided_at timestamptz not null default now(), payroll_id uuid references public.payroll_items(id) on delete set null, unique (employee_id, kind, on_day));
alter table public.pay_rules enable row level security; alter table public.reward_steps enable row level security; alter table public.pay_rates enable row level security; alter table public.incentives enable row level security;
revoke all on public.pay_rules, public.reward_steps, public.pay_rates, public.incentives from public, anon, authenticated;

create function public.net_sales(p_gross numeric) returns numeric language sql stable security definer set search_path = '' as $$ select trunc(coalesce(p_gross, 0) / (1 + (select gst from public.pay_rules) / 100)); $$;
create function public.sales_role(p_employee text) returns text language sql stable security definer set search_path = '' as $$
  select r.role::text from public.profiles p join public.user_roles r on r.user_id = p.id where p.employee_id = p_employee and r.role::text in ('manager','senior_team_lead','team_lead','employee') order by array_position(array['manager','senior_team_lead','team_lead','employee'], r.role::text) limit 1;
$$;
-- Everyone whose sales count for a leader, themselves included.
create function public.staff_under(p_employee text) returns setof text language sql stable security definer set search_path = '' as $$
  select p_employee union
  select s.employee_id from public.profiles me join public.teams t on me.id in (t.manager_user_id, t.senior_user_id, t.leader_user_id)
    join public.profiles s on s.id = t.leader_user_id or (s.id = t.senior_user_id and me.id = t.manager_user_id) or exists (select 1 from public.team_members m where m.team_id = t.id and m.user_id = s.id)
    where me.employee_id = p_employee and s.employee_id is not null
  union select e.id from public.employees e where e."managerId" = p_employee and public.sales_role(p_employee) = 'manager';
$$;
create function public.sales_pay(p_employee text, p_month date) returns table (percent numeric, basis text, gross_sales numeric, net numeric, salary numeric) language sql stable security definer set search_path = '' as $$
  with r as (select x.percent, x.basis from public.pay_rates x where x.employee_id = p_employee and x.from_month <= p_month order by x.from_month desc limit 1),
    g as (select coalesce(sum(s.amount), 0) as n from r, public.sales_made(p_month, (p_month + interval '1 month')::date - 1) s where s.employee_id = p_employee or (r.basis = 'Team' and s.employee_id in (select public.staff_under(p_employee))))
  select r.percent, r.basis, g.n, public.net_sales(g.n), round(public.net_sales(g.n) * r.percent / 100) from r, g where r.percent is not null;
$$;
-- What BDE / RMs have earned in a month: the highest step of each day, and the highest step of the month.
create function public.incentives_earned(p_month date) returns table (employee_id text, kind text, on_day date, sales numeric, reward numeric, label text, ready boolean) language sql stable security definer set search_path = '' as $$
  with s as (select x.* from public.sales_made(p_month, (p_month + interval '1 month')::date - 1) x where public.sales_role(x.employee_id) = 'employee'), today as (select (now() at time zone 'Asia/Kolkata')::date as d),
    sums as (select s.employee_id, 'Day'::text as kind, s.on_day, sum(s.amount) as n from s group by 1, 3 union all select s.employee_id, 'Month', p_month, sum(s.amount) from s group by 1)
  select sums.employee_id, sums.kind, sums.on_day, sums.n, t.reward, t.label, case sums.kind when 'Day' then sums.on_day < today.d else (p_month + interval '1 month')::date <= today.d end
  from sums cross join today cross join lateral (select r.reward, r.label from public.reward_steps r where r.kind = sums.kind and r.sales <= sums.n order by r.sales desc limit 1) t;
$$;
create function public.can_verify_incentive(p_employee text) returns boolean language sql stable security definer set search_path = '' as $$
  select p_employee is distinct from public.current_employee_id() and (public.holds_role('admin') or (public.holds_role('manager') and p_employee in (select employee_id from public.visible_staff())));
$$;

-- 4. Admin's settings.
create function public.pay_settings() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('gst', p.gst, 'roles', p.role_percent, 'steps', (select jsonb_agg(to_jsonb(s) order by s.kind, s.sales) from public.reward_steps s)) from public.pay_rules p where public.portal_access_active();
$$;
create function public.save_pay_rules(p_gst numeric, p_roles jsonb, p_steps jsonb) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_decider('Only Admin can change pay rules.', 'admin');
  if p_gst is null or p_gst < 0 or p_gst >= 100 then raise exception 'Enter the GST percentage.'; end if;
  if exists (select 1 from unnest(array['employee','team_lead','senior_team_lead','manager']) k where coalesce(p_roles ->> k, '') !~ '^[0-9]{1,3}(\.[0-9]{1,2})?$' or (p_roles ->> k)::numeric not between 0.01 and 100) then raise exception 'Enter a percentage from 1 to 100 for each role.'; end if;
  if jsonb_typeof(p_steps) is distinct from 'array' or exists (select 1 from jsonb_to_recordset(p_steps) s(kind text, sales numeric, reward numeric) where s.kind is null or s.kind not in ('Day','Month') or coalesce(s.sales, 0) <= 0 or coalesce(s.reward, 0) <= 0) then raise exception 'Every step needs a sales amount and a reward.'; end if;
  if exists (select 1 from jsonb_to_recordset(p_steps) s(kind text, sales numeric) group by s.kind, s.sales having count(*) > 1) then raise exception 'Two steps have the same sales amount.'; end if;
  insert into public.audit_logs(actor_id, action, entity_type, entity_id, before_data, after_data) values (auth.uid(), 'update', 'pay_rules', 'pay_rules', public.pay_settings(), jsonb_build_object('gst', p_gst, 'roles', p_roles, 'steps', p_steps));
  update public.pay_rules set gst = p_gst, role_percent = jsonb_build_object('employee', (p_roles ->> 'employee')::numeric, 'team_lead', (p_roles ->> 'team_lead')::numeric, 'senior_team_lead', (p_roles ->> 'senior_team_lead')::numeric, 'manager', (p_roles ->> 'manager')::numeric) where id;
  delete from public.reward_steps where sales > 0;
  insert into public.reward_steps(kind, sales, reward, label) select s.kind, s.sales, s.reward, left(btrim(coalesce(s.label, '')), 60) from jsonb_to_recordset(p_steps) s(kind text, sales numeric, reward numeric, label text);
end $$;
create function public.set_pay_rate(p_employee text, p_percent numeric, p_basis text, p_month date) returns void language plpgsql security definer set search_path = '' as $$
declare m date := date_trunc('month', p_month)::date; this date := date_trunc('month', now() at time zone 'Asia/Kolkata')::date;
begin
  perform public.require_decider('Only Admin can set salary percentages.', 'admin');
  if p_employee is not distinct from public.current_employee_id() then raise exception 'You cannot set your own salary.' using errcode = '42501'; end if;
  if public.sales_role(p_employee) is null then raise exception 'Only managers, team leaders and BDE / RMs are paid on sales.'; end if;
  if p_percent is not null and (p_percent <= 0 or p_percent > 100) then raise exception 'Enter a percentage from 1 to 100.'; end if;
  if p_basis is null or p_basis not in ('Own','Team') then raise exception 'Choose whose sales count.'; end if;
  if p_basis = 'Team' and public.sales_role(p_employee) = 'employee' then raise exception 'A BDE / RM has no team, so choose their own sales.'; end if;
  if m is null or m < this - 400 or m > (this + interval '1 month')::date then raise exception 'Choose the month this starts.'; end if;
  if exists (select 1 from public.payroll_items where employee_id = p_employee and month >= m and status <> 'Draft') then raise exception 'The salary for that month was already sent to Finance. Choose a later month.'; end if;
  insert into public.pay_rates(employee_id, from_month, percent, basis, set_by_name) values (p_employee, m, p_percent, p_basis, public.onboarding_actor_name())
    on conflict (employee_id, from_month) do update set percent = excluded.percent, basis = excluded.basis, set_by_name = excluded.set_by_name, set_at = now();
  delete from public.pay_rates where employee_id = p_employee and from_month > m;
  insert into public.audit_logs(actor_id, action, entity_type, entity_id, after_data) values (auth.uid(), 'update', 'pay_rates', p_employee, jsonb_build_object('percent', p_percent, 'basis', p_basis, 'from', m));
end $$;
-- Gives everyone without a choice yet the usual share for their role. Managers count their whole team.
create function public.use_role_rates(p_month date) returns integer language plpgsql security definer set search_path = '' as $$
declare x record; n integer := 0;
begin
  perform public.require_decider('Only Admin can set salary percentages.', 'admin');
  for x in select e.id, public.sales_role(e.id) as role from public.employees e where coalesce(e.status, '') <> 'Inactive' and public.sales_role(e.id) is not null and e.id is distinct from public.current_employee_id() and not exists (select 1 from public.pay_rates r where r.employee_id = e.id)
      and not exists (select 1 from public.payroll_items i where i.employee_id = e.id and i.month >= date_trunc('month', p_month)::date and i.status <> 'Draft') loop
    perform public.set_pay_rate(x.id, (select (role_percent ->> x.role)::numeric from public.pay_rules), case when x.role = 'manager' then 'Team' else 'Own' end, p_month); n := n + 1; end loop;
  return n;
end $$;

-- 5. The report. Salary shares are shown to Admin, Super admin and HR, and to each person for themselves.
create function public.sales_report(p_month date) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare m date := date_trunc('month', p_month)::date; last date := (date_trunc('month', p_month) + interval '1 month')::date - 1; me text := public.current_employee_id(); money boolean := public.acts_as('admin','hr');
begin
  perform public.require_role('Your role cannot see the sales report.', 'admin', 'hr', 'manager', 'team_lead', 'employee');
  if m is null then raise exception 'Choose a month.'; end if;
  return (with staff as materialized (select v.employee_id as id, v.name, v.team_id, v.team, public.sales_role(v.employee_id) as role, e."managerId" as boss from public.visible_staff() v join public.employees e on e.id = v.employee_id where public.sales_role(v.employee_id) is not null),
    made as materialized (select s.* from public.sales_made(m, last) s where s.employee_id in (select id from staff)),
    known as materialized (select distinct on (x.employee_id, x.kind, x.on_day) x.* from (
      select i.employee_id, i.kind, i.on_day, i.sales, i.reward, i.label, true as ready, i.status, i.reason, i.decided_by_name as by, i.payroll_id is not null as paid, 1 as n from public.incentives i where i.month = m and i.employee_id in (select id from staff)
      union all select g.employee_id, g.kind, g.on_day, g.sales, g.reward, g.label, g.ready, case when g.ready then 'To check' else 'In progress' end, null, null, false, 2 from public.incentives_earned(m) g where g.employee_id in (select id from staff)) x order by x.employee_id, x.kind, x.on_day, x.n)
    select jsonb_build_object('month', m, 'gst', (select gst from public.pay_rules), 'sees_pay', money,
      'teams', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'managerId', mp.employee_id, 'manager', me1.name, 'seniorId', sp.employee_id, 'senior', se.name, 'leaderId', lp.employee_id, 'leader', le.name) order by t.name) from public.teams t
        left join public.profiles mp on mp.id = t.manager_user_id left join public.employees me1 on me1.id = mp.employee_id left join public.profiles sp on sp.id = t.senior_user_id left join public.employees se on se.id = sp.employee_id
        left join public.profiles lp on lp.id = t.leader_user_id left join public.employees le on le.id = lp.employee_id where money or auth.uid() in (t.manager_user_id, t.leader_user_id, t.senior_user_id) or t.id in (select team_id from staff)), '[]'::jsonb),
      'people', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'role', s.role, 'teamId', s.team_id, 'team', s.team, 'bossId', s.boss, 'orders', (select count(*) from made d where d.employee_id = s.id), 'gross', (select coalesce(sum(d.amount), 0) from made d where d.employee_id = s.id),
          'pay', case when money or s.id = me then (select to_jsonb(p) from public.sales_pay(s.id, m) p) end, 'mine', s.id = me) order by s.name) from staff s), '[]'::jsonb),
      'sales', coalesce((select jsonb_agg(jsonb_build_object('id', d.employee_id, 'day', d.on_day, 'amount', d.n)) from (select employee_id, on_day, sum(amount) n from made group by 1, 2) d), '[]'::jsonb),
      'incentives', coalesce((select jsonb_agg(jsonb_build_object('id', k.employee_id, 'name', s.name, 'team', s.team, 'kind', k.kind, 'day', k.on_day, 'sales', k.sales, 'reward', k.reward, 'label', k.label, 'status', k.status, 'reason', k.reason, 'by', k.by, 'paid', k.paid, 'decides', k.ready and not k.paid and public.can_verify_incentive(k.employee_id)) order by k.on_day desc, s.name)
        from known k join staff s on s.id = k.employee_id), '[]'::jsonb)));
end $$;
create function public.decide_incentives(p_items jsonb, p_approve boolean, p_reason text default '') returns integer language plpgsql security definer set search_path = '' as $$
declare x record; g record; n integer := 0; why text := case when p_approve is true then null else public.require_reason(p_reason) end;
begin
  perform public.require_decider('Only a manager or Admin can check incentives.', 'admin', 'manager');
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 500 then raise exception 'Choose the incentives to check.'; end if;
  for x in select distinct i.id, i.kind, i.day from jsonb_to_recordset(p_items) i(id text, kind text, day date) loop
    if not public.can_verify_incentive(x.id) then raise exception 'This incentive is checked by somebody else.' using errcode = '42501'; end if;
    if exists (select 1 from public.incentives i where i.employee_id = x.id and i.kind = x.kind and i.on_day = x.day and i.payroll_id is not null) then raise exception 'This incentive is already in the salary.'; end if;
    select * into g from public.incentives_earned(date_trunc('month', x.day)::date) e where e.employee_id = x.id and e.kind = x.kind and e.on_day = x.day;
    if not found then raise exception 'This incentive is no longer earned. Refresh the page.'; end if;
    if not g.ready then raise exception '% can be checked once the % is over.', case x.kind when 'Day' then 'A daily reward' else 'The monthly bonus' end, lower(x.kind); end if;
    insert into public.incentives(employee_id, employee_name, month, kind, on_day, sales, reward, label, status, reason, decided_by, decided_by_name) values (x.id, (select name from public.employees where id = x.id), date_trunc('month', x.day)::date, x.kind, x.day, g.sales, g.reward, g.label, case when p_approve is true then 'Verified' else 'Rejected' end, why, auth.uid(), public.onboarding_actor_name())
      on conflict (employee_id, kind, on_day) do update set sales = excluded.sales, reward = excluded.reward, label = excluded.label, status = excluded.status, reason = excluded.reason, decided_by = excluded.decided_by, decided_by_name = excluded.decided_by_name, decided_at = now();
    n := n + 1;
  end loop;
  return n;
end $$;
-- This month and last month: how many wait for this person.
create function public.incentives_to_check() returns integer language sql stable security definer set search_path = '' as $$
  select case when public.holds_role('admin') or public.holds_role('manager') then (select count(*)::int from (values (date_trunc('month', now() at time zone 'Asia/Kolkata')::date), ((date_trunc('month', now() at time zone 'Asia/Kolkata') - interval '1 month')::date)) v(m) cross join lateral public.incentives_earned(v.m) g
    where g.ready and not exists (select 1 from public.incentives i where i.employee_id = g.employee_id and i.kind = g.kind and i.on_day = g.on_day) and public.can_verify_incentive(g.employee_id)) else 0 end;
$$;

-- 6. Salaries: the share of net sales and the checked incentives arrive by themselves while a salary is a draft.
alter table public.payroll_items add column incentive numeric not null default 0 check (incentive >= 0), add column sales_percent numeric, add column sales_basis text, add column sales_net numeric;
alter table public.payroll_items drop constraint payroll_items_net_not_negative; alter table public.payroll_items drop column net;
alter table public.payroll_items add column net numeric generated always as (gross + additions + incentive - deductions - advance) stored, add constraint payroll_items_net_not_negative check (gross + additions + incentive - deductions - advance >= 0);
create function public.refresh_payroll(p_month date) returns void language plpgsql security definer set search_path = '' as $$
declare i public.payroll_items%rowtype; pay record; g numeric; extra numeric; cut numeric;
begin
  for i in select * from public.payroll_items where month = p_month and status = 'Draft' for update loop
    select * into pay from public.sales_pay(i.employee_id, p_month);
    g := case when pay.percent is not null then pay.salary when i.sales_percent is not null then coalesce((select salary from public.employees where id = i.employee_id), 0) else i.gross end;
    update public.incentives set payroll_id = i.id where employee_id = i.employee_id and status = 'Verified' and payroll_id is null and month <= p_month;
    select coalesce(sum(reward), 0) into extra from public.incentives where payroll_id = i.id;
    cut := least(i.deductions, g + i.additions + extra);
    update public.payroll_items set gross = g, sales_percent = pay.percent, sales_basis = pay.basis, sales_net = pay.net, incentive = extra, deductions = cut, advance = least(i.advance, g + i.additions + extra - cut) where id = i.id;
  end loop;
end $$;
create or replace function public.prepare_payroll(p_month date) returns integer language plpgsql security definer set search_path = '' as $$
declare m date := date_trunc('month', p_month)::date; n integer; fresh uuid[];
begin
  perform public.require_role('Only HR can prepare payroll.', 'hr');
  if m is null or m > current_date then raise exception 'Choose the current month or an earlier one.'; end if;
  with added as (insert into public.payroll_items(month, employee_id, employee_name, gross, absent_days, prepared_by)
    select m, e.id, e.name, coalesce((select p.gross from public.payroll_items p where p.employee_id = e.id and p.month < m and p.gross > 0 and p.sales_percent is null order by p.month desc limit 1), e.salary, 0), (select coalesce(sum(case a.status when 'Absent' then 1 when 'Half day' then 0.5 else 0 end), 0) from public.attendance a where a."employeeId" = e.id and left(a.date, 7) = to_char(m, 'YYYY-MM')), public.onboarding_actor_name()
    from public.employees e where coalesce(e.status, '') <> 'Inactive' on conflict (month, employee_id) do nothing returning id)
  select array_agg(id) into fresh from added; n := coalesce(cardinality(fresh), 0);
  perform public.refresh_payroll(m);
  update public.payroll_items p set advance = least(public.advance_due(p.employee_id), p.gross + p.additions + p.incentive - p.deductions) where p.id = any(fresh) and public.advance_due(p.employee_id) > 0;
  return n;
end $$;
create or replace function public.update_payroll_item(p_id uuid, p_gross numeric, p_additions numeric, p_deductions numeric, p_note text, p_advance numeric default 0) returns void language plpgsql security definer set search_path = '' as $$
declare i public.payroll_items%rowtype;
begin
  perform public.require_role('Only HR can prepare payroll.', 'hr');
  select * into i from public.payroll_items where id = p_id and status = 'Draft' for update;
  if not found then raise exception 'This salary was already sent to Finance.'; end if;
  -- A salary worked out from sales follows the sales, so nobody types it.
  if i.sales_percent is not null then p_gross := i.gross; end if;
  if p_gross is null or p_additions is null or p_deductions is null or p_advance is null or least(p_gross, p_additions, p_deductions, p_advance) < 0 or p_gross + p_additions + i.incentive - p_deductions - p_advance < 0 then raise exception 'Deductions and advance recovery cannot be more than the salary.'; end if;
  if p_advance > public.advance_left(i.employee_id, p_id) then raise exception 'Only % of the advance is left to recover.', public.advance_left(i.employee_id, p_id); end if;
  update public.payroll_items set gross = p_gross, additions = p_additions, deductions = p_deductions, advance = p_advance, note = left(coalesce(p_note, ''), 500) where id = p_id;
end $$;
-- Salaries paid on sales wait until their month is over, so no late sale is missed.
create or replace function public.send_payroll(p_month date) returns integer language plpgsql security definer set search_path = '' as $$
declare n integer; over boolean := (p_month + interval '1 month')::date <= (now() at time zone 'Asia/Kolkata')::date;
begin
  perform public.require_role('Only HR can send payroll.', 'hr');
  perform public.refresh_payroll(p_month);
  if exists (select 1 from public.payroll_items where month = p_month and status = 'Draft' and net = 0 and sales_percent is null) then raise exception 'Some employees have no salary. Enter it before sending.'; end if;
  update public.payroll_items set status = 'With Finance' where month = p_month and status = 'Draft' and (over or sales_percent is null); get diagnostics n = row_count;
  if n = 0 then raise exception '%', case when exists (select 1 from public.payroll_items where month = p_month and status = 'Draft') then 'Salaries paid on sales can be sent once the month is over.' else 'There is nothing to send for this month.' end; end if; return n;
end $$;

-- 7. Invoices reach the client through their caller, or through Finance, for example while the caller is on leave.
create function public.invoice_delivered(p_case uuid) returns void language plpgsql security definer set search_path = '' as $$
declare c public.onboarding_cases%rowtype;
begin
  select * into c from public.onboarding_cases where id = p_case for update;
  if not found or not public.portal_access_active() or not (public.holds_role('admin','finance') or c.owner_id = public.current_employee_id()) then raise exception 'Only the client''s caller, Finance or Admin can send this invoice.' using errcode = '42501'; end if;
  if c.invoice_no is null then raise exception 'Create the invoice first.'; end if;
  if c.invoice_delivered_at is not null then raise exception 'This invoice was already sent by %.', c.invoice_delivered_by; end if;
  update public.onboarding_cases set invoice_delivered_at = now(), invoice_delivered_by = public.onboarding_actor_name(), updated_at = now() where id = c.id;
  perform public.onboarding_log(c.id, 'Invoice sent to the client', c.invoice_no);
end $$;
create function public.away_today() returns setof text language sql stable security definer set search_path = '' as $$
  select distinct l."employeeId" from public.leaves l where public.acts_as('finance') and l.status = 'Approved' and to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM-DD') between left(l."startDate", 10) and left(l."endDate", 10);
$$;

revoke all on function public.keep_seller(), public.sales_made(date, date), public.net_sales(numeric), public.sales_role(text), public.staff_under(text), public.sales_pay(text, date), public.incentives_earned(date), public.can_verify_incentive(text), public.refresh_payroll(date),
  public.pay_settings(), public.save_pay_rules(numeric, jsonb, jsonb), public.set_pay_rate(text, numeric, text, date), public.use_role_rates(date), public.sales_report(date), public.decide_incentives(jsonb, boolean, text), public.incentives_to_check(), public.invoice_delivered(uuid), public.away_today() from public, anon, authenticated;
grant execute on function public.pay_settings(), public.save_pay_rules(numeric, jsonb, jsonb), public.set_pay_rate(text, numeric, text, date), public.use_role_rates(date), public.sales_report(date), public.decide_incentives(jsonb, boolean, text), public.incentives_to_check(), public.invoice_delivered(uuid), public.away_today() to authenticated;
notify pgrst, 'reload schema';
commit;
