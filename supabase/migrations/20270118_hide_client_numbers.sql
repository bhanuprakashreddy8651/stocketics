-- Client mobile numbers never leave the database for a Manager or HR login.
-- Callers, team leaders, Finance, Research and Admin still work with the number.
begin;

create function public.hides_client_numbers()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.has_role(array['manager','hr']::public.app_role[]) and not public.has_role(array['admin','super_admin','finance']::public.app_role[]);
$$;
-- Numbers typed into a note.
create function public.hide_numbers(words text)
returns text language sql immutable set search_path = '' as $$ select regexp_replace(words, '(\+?\d[\s-]?){8,}', '[number hidden] ', 'g'); $$;

-- Leads: every column as it is, except the four that can hold a number.
do $$ declare cols text;
begin
  select string_agg(case attname
      when 'phone' then 'case when me.hide then ''Number hidden'' else l.phone end'
      when 'description' then 'case when me.hide then public.hide_numbers(l.description) else l.description end'
      when 'source_columns' then 'case when me.hide then null else l.source_columns end'
      when 'dispositionHistory' then 'case when me.hide then null else l."dispositionHistory" end'
      else format('l.%I', attname) end, ', ' order by attnum) into cols
    from pg_attribute where attrelid = 'public.leads'::regclass and attnum > 0 and not attisdropped;
  execute format($f$create or replace function public.list_leads() returns setof public.leads language sql stable security definer set search_path to '' as $b$
  with me as materialized (select public.acts_as('admin') as everything, public.acts_as('manager') as pool, public.hides_client_numbers() as hide, array(select employee_id from public.visible_staff()) as staff)
  select %s from public.leads l, me where l.id not like 'lead-pool-gen-%%' and public.portal_access_active() and not public.has_role(array['hr']::public.app_role[])
    and (me.everything or l."assignedToId" = any(me.staff) or (me.pool and coalesce(l."assignedToId", '') = ''));
$b$ $f$, cols);
end $$;

do $$ declare c text[]; src text;
begin
  foreach c slice 1 in array array[
    ['list_orders()', 'with me as materialized (select', 'with me as materialized (select public.hides_client_numbers() as hide,'],
    ['list_orders()', $a$select (case when me.kyc or c.owner_id = me.id then c else$a$, $a$select (case when me.hide then jsonb_populate_record(c, jsonb_build_object('phone', 'Number hidden', 'phone_key', '', 'intake_note', public.hide_numbers(c.intake_note), 'duplicate_note', public.hide_numbers(c.duplicate_note), 'return_note', public.hide_numbers(c.return_note),
      'pan', null, 'aadhaar_last4', null, 'account_last4', null, 'ifsc', null, 'bank_name', '', 'father_name', '', 'dob', null, 'address', ''))
    when me.kyc or c.owner_id = me.id then c else$a$],
    ['list_subscribers()', 'c.client_name, c.phone, c.email', $a$c.client_name, case when public.hides_client_numbers() then 'Number hidden' else c.phone end, c.email$a$],
    ['find_clients(text)', $a$  if by_number and length(digits) < 4 then$a$, $a$  -- Part of a number would let someone work out the rest.
  if by_number and public.hides_client_numbers() and length(whole) <> 10 then raise exception 'Enter the client''s name or the full 10-digit number.'; end if;
  if by_number and length(digits) < 4 then$a$],
    ['find_clients(text)', 'case when boss or', $a$case when public.hides_client_numbers() then 'Number hidden' when boss or$a$],
    ['lead_history(text)', 'select e.kind as title, e.note,', 'select e.kind as title, case when public.hides_client_numbers() then public.hide_numbers(e.note) else e.note end as note,'],
    ['lead_history(text)', $a$coalesce(d ->> 'note', '')$a$, $a$case when public.hides_client_numbers() then public.hide_numbers(coalesce(d ->> 'note', '')) else coalesce(d ->> 'note', '') end$a$]
  ] loop
    src := pg_get_functiondef(('public.' || c[1])::regprocedure);
    if position(c[2] in src) = 0 then raise exception 'Unexpected definition of %: %', c[1], c[2]; end if;
    execute replace(src, c[2], c[3]);
  end loop;
end $$;

-- Takes one client's number out of everything known about them, however it was typed.
create function public.hide_client_number(k text, record jsonb)
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when public.hides_client_numbers() then regexp_replace(record::text, '(\+?91[\s-]*|\m0)?' || regexp_replace(k, '(\d)(?=\d)', '\1[\\s-]*', 'g'), 'Number hidden', 'g')::jsonb else record end;
$$;
do $$ declare src text := pg_get_functiondef('public.open_client(text)'::regprocedure); head text := 'return public.client_record(k) || jsonb_build_object('; tail text := $a$from public.onboarding_cases c where c.phone_key = k), '[]'::jsonb));$a$;
begin
  if position(head in src) = 0 or position(tail in src) = 0 then raise exception 'Unexpected definition of open_client'; end if;
  execute replace(replace(src, head, 'return public.hide_client_number(k, public.client_record(k) || jsonb_build_object('), tail, $a$from public.onboarding_cases c where c.phone_key = k), '[]'::jsonb)));$a$);
end $$;

-- The tables themselves. The screens use the functions above, so these logins need no direct reading.
do $$ declare t text;
begin
  foreach t in array array['leads','crm_clients','call_logs','confirmed_payments','kyc_records','onboarding_cases','client_alerts','complaints'] loop
    execute format('create policy client_numbers_hidden on public.%I as restrictive for select to authenticated using (not (select public.hides_client_numbers()))', t);
  end loop;
end $$;

revoke all on function public.hides_client_numbers(), public.hide_numbers(text), public.hide_client_number(text, jsonb) from public, anon, authenticated;
grant execute on function public.hides_client_numbers() to authenticated;
notify pgrst, 'reload schema';
commit;
