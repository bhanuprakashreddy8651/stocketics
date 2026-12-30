-- A birthday popup for staff and a thought for the day.
-- Everyone signed in sees who has a birthday today, by name only. Dates of birth stay with HR, Admin and Managers.
begin;
create table public.daily_thoughts (
  id uuid primary key default gen_random_uuid(), day date not null unique,
  body text not null check (length(body) between 5 and 280), author text not null default '' check (length(author) <= 80),
  added_by text not null default '', updated_at timestamptz not null default now());
alter table public.daily_thoughts enable row level security;
revoke all on public.daily_thoughts from public, anon, authenticated;
grant select on public.daily_thoughts to authenticated;
create policy daily_thoughts_read on public.daily_thoughts for select to authenticated using ((select public.portal_access_active()));
create trigger audit_business_change after insert or update or delete on public.daily_thoughts for each row execute function public.audit_business_change();

-- The date a birthday falls on in one year. 29 February moves to the 28th in other years. Anything unreadable gives nothing.
create function public.birthday_in(p_dob text, p_year int)
returns date language plpgsql immutable set search_path = '' as $$
declare md text := right(btrim(coalesce(p_dob, '')), 5);
begin
  if btrim(coalesce(p_dob, '')) !~ '^([0-9]{4}-)?[0-9]{2}-[0-9]{2}$' then return null; end if;
  if md = '02-29' and not (p_year % 4 = 0 and (p_year % 100 <> 0 or p_year % 400 = 0)) then md := '02-28'; end if;
  return make_date(p_year, left(md, 2)::int, right(md, 2)::int);
exception when others then return null;
end $$;

create function public.team_today()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare today date := (now() at time zone 'Asia/Kolkata')::date; me text := public.current_employee_id();
begin
  if not public.portal_access_active() then raise exception 'Your CRM access is not active.' using errcode = '42501'; end if;
  return jsonb_build_object('day', today,
    'thought', (select jsonb_build_object('body', t.body, 'author', t.author) from public.daily_thoughts t where t.day = today),
    'birthdays', coalesce((select jsonb_agg(jsonb_build_object('name', e.name, 'department', coalesce(e.department, ''), 'mine', coalesce(e.id = me, false)) order by e.name)
      from public.employees e where coalesce(e.status, '') <> 'Inactive' and public.birthday_in(e.dob, extract(year from today)::int) = today), '[]'::jsonb));
end $$;

create function public.upcoming_birthdays()
returns table (id text, name text, department text, next_on date) language plpgsql stable security definer set search_path = '' as $$
declare today date := (now() at time zone 'Asia/Kolkata')::date; y int := extract(year from today)::int;
begin
  perform public.require_role('Only Admin, HR or a Manager can see upcoming birthdays.', 'admin', 'hr', 'manager');
  return query select e.id, e.name, coalesce(e.department, ''), n.d from public.employees e
    cross join lateral (select case when public.birthday_in(e.dob, y) >= today then public.birthday_in(e.dob, y) else public.birthday_in(e.dob, y + 1) end as d) n
    where coalesce(e.status, '') <> 'Inactive' and n.d between today and today + 60 order by n.d, e.name;
end $$;

create function public.save_thought(p_day date, p_body text, p_author text default '')
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_role('Only Admin, HR or a Manager can change the thought for the day.', 'admin', 'hr', 'manager');
  if p_day is null or p_day < (now() at time zone 'Asia/Kolkata')::date then raise exception 'Choose today or a later day.'; end if;
  if length(btrim(coalesce(p_body, ''))) not between 5 and 280 then raise exception 'Write between 5 and 280 characters.'; end if;
  insert into public.daily_thoughts(day, body, author, added_by) values (p_day, btrim(p_body), left(btrim(coalesce(p_author, '')), 80), public.onboarding_actor_name())
    on conflict (day) do update set body = excluded.body, author = excluded.author, added_by = excluded.added_by, updated_at = now();
end $$;
create function public.remove_thought(p_day date)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_role('Only Admin, HR or a Manager can change the thought for the day.', 'admin', 'hr', 'manager');
  delete from public.daily_thoughts where day = p_day;
end $$;

-- HR and Admin can set anyone's birthday. Everyone else can set their own.
create function public.set_birthday(p_employee text, p_dob date)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.portal_access_active() or (p_employee is distinct from public.current_employee_id() and not public.acts_as('hr', 'admin')) then
    raise exception 'Only HR or Admin can change someone else''s birthday.' using errcode = '42501'; end if;
  if p_dob is not null and (p_dob < date '1930-01-01' or p_dob > (now() at time zone 'Asia/Kolkata')::date - interval '15 years') then raise exception 'Check the year. Enter the full date of birth.'; end if;
  update public.employees set dob = p_dob::text where id = p_employee;
  if not found then raise exception 'This employee no longer exists.'; end if;
end $$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('birthday_in','team_today','upcoming_birthdays','save_thought','remove_thought','set_birthday') loop
    execute format('revoke all on function %s from public, anon', f.sig);
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop; end $$;
notify pgrst, 'reload schema';
commit;
