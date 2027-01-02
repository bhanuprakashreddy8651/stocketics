-- A client's mobile number reaches two people only: Super admin, and the caller who holds the lead, one number at a time.
begin;

-- Everyone else. The functions and table rules that already ask this now cover every other role.
create or replace function public.hides_client_numbers()
returns boolean language sql stable security definer set search_path = '' as $$ select not public.has_role(array['super_admin']::public.app_role[]); $$;
-- Mobile numbers typed into a note. Payment references and amounts are left alone.
create or replace function public.hide_numbers(words text)
returns text language sql immutable set search_path = '' as $$ select regexp_replace(words, '(?<!\d)(\+?91[\s-]?|0)?[6-9]([\s-]?\d){9}(?!\d)', '[number hidden]', 'g'); $$;
-- Enough for a caller to recognise a client, never enough to dial.
create function public.mask_number(p text)
returns text language sql immutable set search_path = '' as $$ select left(public.lead_phone_key(p), 2) || repeat(U&'\2022', 6) || right(public.lead_phone_key(p), 2); $$;

-- One client's whole record: their own number however it is spelled, then any other number in a note.
create or replace function public.hide_client_number(k text, record jsonb)
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when public.hides_client_numbers() then public.hide_numbers(regexp_replace(record::text, '(\+?91[\s-]*|\m0)?' || regexp_replace(k, '(\d)(?=\d)', '\1[\\s-]*', 'g'), 'Number hidden', 'g'))::jsonb else record end;
$$;

-- Who opened which number, and whether a result was saved after it.
create table public.number_views (
  id bigint generated always as identity primary key, employee_id text not null, employee_name text not null, lead_id text, case_id uuid,
  client_name text not null default '', opened_at timestamptz not null default now(), saved_at timestamptz, check (num_nonnulls(lead_id, case_id) = 1));
create index number_views_person on public.number_views (employee_id, opened_at desc);
alter table public.number_views enable row level security;
revoke all on public.number_views from public, anon, authenticated;
grant select on public.number_views to authenticated;
create policy number_views_super_admin on public.number_views for select to authenticated using ((select public.portal_access_active()) and (select public.has_role(array['super_admin']::public.app_role[])));

create function public.calls_clients()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.portal_access_active() and exists (select 1 from public.user_roles r where r.user_id = (select auth.uid()) and r.role in ('employee','team_lead'));
$$;
/* Gives a caller one number. Five may be open without a saved result, so a list can never be copied by clicking through it. */
create function public.call_number(p_lead text default null, p_case uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me public.employees%rowtype := public.onboarding_actor(); found_phone text; found_name text; notes text := ''; waiting integer;
begin
  if not public.calls_clients() then raise exception 'Only the caller who holds this client can open the number.' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext('number_views:' || me.id));
  if p_case is not null then
    select c.phone, c.client_name, coalesce(c.intake_note, '') into found_phone, found_name, notes from public.onboarding_cases c where c.id = p_case and c.owner_id = me.id and c.stage in ('PAYMENT','DOCUMENTS','ACTIVE'); p_lead := null;
  else
    select l.phone, l."clientName", concat_ws(' ; ', l.description, l."dispositionHistory"::text, (select string_agg(e.note, ' ; ') from public.lead_events e where e.lead_id = l.id)) into found_phone, found_name, notes
      from public.leads l where l.id = p_lead and l."assignedToId" = me.id and l."isTeamPool" is not true and l.crm_status not in ('Converted','Payment pending','Do not call');
  end if;
  if found_phone is null then raise exception 'This client is no longer yours to call. Refresh the calling desk.' using errcode = '42501'; end if;
  select count(distinct coalesce(v.lead_id, v.case_id::text)) into waiting from public.number_views v
    where v.employee_id = me.id and v.saved_at is null and v.opened_at >= date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata'
      and coalesce(v.lead_id, v.case_id::text) <> coalesce(p_lead, p_case::text)
      and (exists (select 1 from public.leads l where l.id = v.lead_id and l."assignedToId" = me.id and l."isTeamPool" is not true and l.crm_status not in ('Converted','Payment pending','Do not call'))
        or exists (select 1 from public.onboarding_cases c where c.id = v.case_id and c.owner_id = me.id and c.stage in ('PAYMENT','DOCUMENTS','ACTIVE')));
  if waiting >= 5 then raise exception 'You opened 5 numbers without saving a result. Save what happened on those calls first.'; end if;
  insert into public.number_views(employee_id, employee_name, lead_id, case_id, client_name) values (me.id, me.name, p_lead, p_case, coalesce(nullif(btrim(found_name), ''), 'Unnamed lead'));
  -- A second number the client gave is kept in a note, and notes are shown without numbers.
  return jsonb_build_object('phone', public.lead_phone_key(found_phone), 'by', me.name, 'at', now(), 'others', coalesce((select jsonb_agg(distinct k) from (select public.lead_phone_key(m[1]) as k from regexp_matches(coalesce(notes, ''), '(?<!\d)((?:\+?91[\s-]?|0)?[6-9](?:[\s-]?\d){9})(?!\d)', 'g') m) x where k <> public.lead_phone_key(found_phone)), '[]'::jsonb));
end $$;
/* The numbers a caller opened today and still owes a result for. */
create function public.calls_to_save()
returns table (lead_id text, case_id uuid, name text) language sql stable security definer set search_path = '' as $$
  select distinct on (coalesce(v.lead_id, v.case_id::text)) v.lead_id, v.case_id, v.client_name from public.number_views v
    where v.employee_id = public.current_employee_id() and public.calls_clients() and v.saved_at is null and v.opened_at >= date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata'
      and (exists (select 1 from public.leads l where l.id = v.lead_id and l."assignedToId" = v.employee_id and l."isTeamPool" is not true and l.crm_status not in ('Converted','Payment pending','Do not call'))
        or exists (select 1 from public.onboarding_cases c where c.id = v.case_id and c.owner_id = v.employee_id and c.stage in ('PAYMENT','DOCUMENTS','ACTIVE')))
    order by coalesce(v.lead_id, v.case_id::text), v.opened_at desc;
$$;

/* A caller's own clients who still have to pay, send a PAN card or renew. */
create function public.my_clients_to_call()
returns table (id uuid, name text, phone text, stage text, plan text, amount numeric, city text, note text, end_date date, last_call timestamptz, last_note text, since timestamptz)
language sql stable security definer set search_path = '' as $$
  select c.id, c.client_name, public.mask_number(c.phone), c.stage, c.service_name, c.amount, c.city, public.hide_numbers(c.return_note), c.end_date, e.created_at, public.hide_numbers(e.note), c.updated_at
    from public.onboarding_cases c left join lateral (select v.created_at, v.note from public.onboarding_events v where v.case_id = c.id and v.action like 'Client called%' order by v.created_at desc limit 1) e on true
    where c.owner_id = public.current_employee_id() and public.calls_clients() and (c.stage in ('PAYMENT','DOCUMENTS')
      or (c.stage = 'ACTIVE' and c.end_date between (now() at time zone 'Asia/Kolkata')::date - 30 and (now() at time zone 'Asia/Kolkata')::date + 30
        and not exists (select 1 from public.onboarding_cases n where n.phone_key = c.phone_key and n.created_at > c.created_at and n.stage <> 'REJECTED')))
    order by e.created_at nulls first, c.updated_at limit 200;
$$;
create function public.record_client_call(p_case uuid, p_spoke boolean, p_note text, p_seconds integer default 0)
returns void language plpgsql security definer set search_path = '' as $$
declare me public.employees%rowtype := public.onboarding_actor(); c public.onboarding_cases%rowtype;
begin
  select * into c from public.onboarding_cases where id = p_case;
  if not found or c.owner_id is distinct from me.id or not public.calls_clients() then raise exception 'This client is no longer yours to call.' using errcode = '42501'; end if;
  if p_spoke is null then raise exception 'Choose what happened.'; end if;
  if p_spoke and length(btrim(coalesce(p_note, ''))) < 3 then raise exception 'Write what the client said.'; end if;
  insert into public.onboarding_events(case_id, action, note, actor_name) values (c.id, case when p_spoke then 'Client called' else 'Client called, not reachable' end, left(btrim(coalesce(p_note, '')), 2000), me.name);
  insert into public.call_logs("employeeId","employeeName","clientName","clientPhone","clientCity","callDirection","durationSeconds",timestamp,disposition,"callNotes")
    values (me.id, me.name, c.client_name, c.phone, c.city, 'Outbound', greatest(coalesce(p_seconds, 0), 0), to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), case when p_spoke then 'Follow-up' else 'Not reachable' end, left(coalesce(p_note, ''), 2000));
  update public.number_views set saved_at = now() where case_id = c.id and employee_id = me.id and saved_at is null;
end $$;

/* Complaints, without the number. */
create function public.list_complaints()
returns setof public.complaints language sql stable security definer set search_path = '' as $$
  select (case when public.hides_client_numbers() then jsonb_populate_record(c, jsonb_build_object('phone', case when c.phone = '' then '' else 'Number hidden' end, 'subject', public.hide_numbers(c.subject), 'details', public.hide_numbers(c.details), 'history', public.hide_numbers(c.history::text)::jsonb)) else c end).*
    from public.complaints c where public.portal_access_active() and (public.acts_as('finance') or c.raised_by = (select auth.uid()) or (c.case_id is not null and public.can_view_case(c.case_id))) order by c.created_at desc;
$$;

do $$ declare c text[]; src text;
begin
  foreach c slice 1 in array array[
    -- KYC details still follow the order's own rule. Hiding the number no longer hides them too.
    ['list_orders()', $a$'return_note', public.hide_numbers(c.return_note),
      'pan', null, 'aadhaar_last4', null, 'account_last4', null, 'ifsc', null, 'bank_name', '', 'father_name', '', 'dob', null, 'address', ''))$a$, $a$'return_note', public.hide_numbers(c.return_note))
      || case when me.kyc or c.owner_id = me.id then '{}'::jsonb else '{"pan":null,"aadhaar_last4":null,"account_last4":null,"ifsc":null,"bank_name":"","father_name":"","dob":null,"address":""}'::jsonb end)$a$],
    ['my_queue()', 'select l.* from public.leads l', $a$select (jsonb_populate_record(l, jsonb_build_object('phone', public.mask_number(l.phone), 'description', public.hide_numbers(l.description), 'source_columns', null, 'dispositionHistory', null))).* from public.leads l$a$],
    ['my_follow_ups()', $a$'Unnamed lead'), l.phone, l.crm_status, coalesce(l.description, '')$a$, $a$'Unnamed lead'), public.mask_number(l.phone), l.crm_status, public.hide_numbers(coalesce(l.description, ''))$a$],
    ['open_client(text)', $a$'phone', left(k, 2) || 'XXXXXX' || right(k, 2), 'handler'$a$, $a$'phone', case when public.hides_client_numbers() then 'Number hidden' else k end, 'handler'$a$],
    ['record_call(text,text,text,timestamptz,integer)', 'insert into public.call_logs(', $a$update public.number_views set saved_at = now() where lead_id = l.id and employee_id = me.id and saved_at is null;
  insert into public.call_logs($a$],
    ['create_order(text)', 'new_id := public.start_onboarding(p_lead);', $a$new_id := public.start_onboarding(p_lead);
  update public.number_views set saved_at = now() where lead_id = p_lead and employee_id = public.current_employee_id() and saved_at is null;$a$],
    -- Admin corrects a name or language without seeing the number. An empty number keeps the saved one.
    ['update_lead(text,text,text,text,text,text)', $a$if key !~ '^[6-9][0-9]{9}$' then$a$, $a$if btrim(coalesce(p_phone, '')) = '' then select public.lead_phone_key(l.phone) into key from public.leads l where l.id = p_id;
  elsif key !~ '^[6-9][0-9]{9}$' then$a$]
  ] loop
    src := pg_get_functiondef(('public.' || c[1])::regprocedure);
    if position(c[2] in src) = 0 then raise exception 'Unexpected definition of %: %', c[1], c[2]; end if;
    execute replace(src, c[2], c[3]);
  end loop;
end $$;

/* An order's history, without numbers. */
create function public.case_events(p_case uuid)
returns setof public.onboarding_events language sql stable security definer set search_path = '' as $$
  select (case when public.hides_client_numbers() then jsonb_populate_record(e, jsonb_build_object('note', public.hide_numbers(e.note))) else e end).* from public.onboarding_events e where e.case_id = p_case and public.can_view_case(p_case) order by e.id desc;
$$;
-- Tables that keep notes and old values. The screens read them through functions.
do $$ declare t text; begin foreach t in array array['audit_logs','lead_events','onboarding_events'] loop
  execute format('create policy client_numbers_hidden on public.%I as restrictive for select to authenticated using (not (select public.hides_client_numbers()))', t); end loop; end $$;

-- A deleted lead is kept whole so it can be restored. Its contents are not readable from a login.
revoke select on public.removed_records from authenticated, anon;
grant select (id, kind, label, reason, removed_by_name, removed_at, restored_at, restored_by_name) on public.removed_records to authenticated;

revoke all on function public.mask_number(text), public.calls_clients(), public.call_number(text, uuid), public.calls_to_save(), public.my_clients_to_call(), public.record_client_call(uuid, boolean, text, integer), public.list_complaints(), public.case_events(uuid) from public, anon, authenticated;
grant execute on function public.call_number(text, uuid), public.calls_to_save(), public.my_clients_to_call(), public.record_client_call(uuid, boolean, text, integer), public.list_complaints(), public.case_events(uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
