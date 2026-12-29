begin;

create table public.lead_upload_batches (
  id uuid primary key default gen_random_uuid(),
  file_name text not null,
  file_key text not null,
  sheet_name text not null,
  first_row integer not null,
  last_row integer not null,
  language_filter text not null default '',
  imported integer not null default 0,
  duplicates integer not null default 0,
  invalid integer not null default 0,
  languages jsonb not null default '{}'::jsonb,
  uploaded_by text,
  uploaded_at timestamptz not null default now(),
  unique (file_key, sheet_name, first_row, last_row, language_filter)
);
alter table public.lead_upload_batches enable row level security;
grant select on public.lead_upload_batches to authenticated;
create policy lead_upload_history_read on public.lead_upload_batches for select to authenticated
  using (public.portal_access_active() and public.has_role(array['hr','manager','admin','super_admin']::public.app_role[]));

alter table public.leads
  add column upload_batch_id uuid references public.lead_upload_batches(id) on delete set null,
  add column upload_row integer,
  add column source_columns jsonb;

create function public.check_lead_upload_phones(phones text[])
returns table (phone_key text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.portal_access_active() or not public.has_role(array['hr','manager']::public.app_role[]) then
    raise exception 'Only HR and managers can check lead uploads.' using errcode = '42501';
  end if;
  if coalesce(cardinality(phones), 0) > 5000 then raise exception 'Check up to 5,000 rows at a time.'; end if;
  return query
    select distinct candidate.phone
    from unnest(phones) as candidate(phone)
    where candidate.phone ~ '^[0-9]{8,15}$' and exists (
      select 1 from public.leads l
      where public.lead_phone_key(l.phone) = candidate.phone and l.id not like 'lead-pool-gen-%'
    );
end;
$$;

create function public.confirm_lead_upload(
  upload_name text, upload_key text, worksheet text, range_start integer, range_end integer,
  language_selection text, upload_rows jsonb
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  batch public.lead_upload_batches%rowtype;
  row_total integer;
  rows_valid integer;
  accepted integer;
  language_counts jsonb;
begin
  if not public.portal_access_active() or not public.has_role(array['hr','manager']::public.app_role[]) then
    raise exception 'Only HR and managers can upload leads.' using errcode = '42501';
  end if;
  if coalesce(upload_key, '') !~ '^[a-f0-9]{64}$' or nullif(btrim(upload_name), '') is null
    or nullif(btrim(worksheet), '') is null or range_start is null or range_end is null
    or range_start < 2 or range_end < range_start or range_end > 1048576
    or jsonb_typeof(upload_rows) is distinct from 'array' or length(upload_rows::text) > 12000000 then
    raise exception 'The upload or worksheet range is invalid.';
  end if;
  row_total := jsonb_array_length(upload_rows);
  if row_total not between 1 and 5000 or exists (
    select 1 from jsonb_to_recordset(upload_rows) as row_data("sourceRow" integer, "sourceColumns" jsonb, language text)
    where row_data."sourceRow" is null or row_data."sourceRow" not between range_start and range_end
      or jsonb_typeof(row_data."sourceColumns") is distinct from 'array'
      or (coalesce(language_selection, '') <> '' and coalesce(row_data.language, '') <> language_selection)
  ) then raise exception 'The selected rows do not match the upload range or language.'; end if;
  if (select count(distinct (entry->>'sourceRow')::integer) from jsonb_array_elements(upload_rows) as item(entry)) <> row_total
    then raise exception 'A source row appears more than once.'; end if;

  perform pg_advisory_xact_lock(417043, 2);
  select * into batch from public.lead_upload_batches b where b.file_key = upload_key and b.sheet_name = worksheet
    and b.first_row = range_start and b.last_row = range_end and b.language_filter = coalesce(language_selection, '');
  if found then
    return jsonb_build_object('repeated', true, 'imported', 0, 'duplicates', batch.duplicates, 'invalid', batch.invalid);
  end if;

  insert into public.lead_upload_batches(file_name,file_key,sheet_name,first_row,last_row,language_filter,uploaded_by)
    values (left(btrim(upload_name),255),upload_key,left(worksheet,100),range_start,range_end,coalesce(language_selection,''),
      (select e.name from public.employees e where e.id = public.current_employee_id()))
    returning * into batch;

  with valid as materialized (
    select entry, public.lead_phone_key(entry->>'phone') as phone_key
    from jsonb_array_elements(upload_rows) as item(entry)
    where length(btrim(entry->>'name')) between 1 and 200 and public.lead_phone_key(entry->>'phone') ~ '^[0-9]{8,15}$'
  ), distinct_rows as (
    select distinct on (v.phone_key) v.entry, v.phone_key from valid v
    order by v.phone_key, (v.entry->>'sourceRow')::integer
  ), saved as (
    insert into public.leads ("clientName", phone, email, city, source, description, language, "assignedToId", response,
      "serviceType", "investmentBracket", "leadCode", upload_batch_id, upload_row, source_columns)
    select btrim(r.entry->>'name'), r.phone_key, nullif(btrim(r.entry->>'email'), ''), nullif(btrim(r.entry->>'city'), ''),
      nullif(btrim(r.entry->>'source'), ''), nullif(btrim(r.entry->>'description'), ''), nullif(btrim(r.entry->>'language'), ''), '', 'Fresh',
      nullif(btrim(r.entry->>'service'), ''), nullif(btrim(r.entry->>'investment'), ''), nullif(btrim(r.entry->>'leadCode'), ''),
      batch.id, (r.entry->>'sourceRow')::integer, r.entry->'sourceColumns'
    from distinct_rows r where not exists (select 1 from public.leads l where public.lead_phone_key(l.phone) = r.phone_key
      and l.id not like 'lead-pool-gen-%')
    returning language
  ), grouped as (
    select coalesce(language, 'Needs language review') as name, count(*) as total from saved group by language
  )
  select (select count(*) from valid), coalesce(sum(grouped.total),0),
    coalesce(jsonb_object_agg(grouped.name, grouped.total), '{}'::jsonb)
    into rows_valid, accepted, language_counts from grouped;

  update public.lead_upload_batches b set imported = accepted, invalid = row_total - rows_valid,
    duplicates = rows_valid - accepted, languages = language_counts where b.id = batch.id;
  insert into public.audit_logs(actor_id, action, entity_type, entity_id, after_data)
    values (auth.uid(), 'leads.upload_confirmed', 'lead_upload_batches', batch.id::text,
      jsonb_build_object('imported', accepted, 'duplicates', rows_valid - accepted, 'invalid', row_total - rows_valid));
  return jsonb_build_object('repeated', false, 'imported', accepted, 'duplicates', rows_valid - accepted, 'invalid', row_total - rows_valid);
end;
$$;

revoke execute on function public.import_language_leads(jsonb) from authenticated;
revoke all on function public.check_lead_upload_phones(text[]), public.confirm_lead_upload(text,text,text,integer,integer,text,jsonb) from public, anon;
grant execute on function public.check_lead_upload_phones(text[]), public.confirm_lead_upload(text,text,text,integer,integer,text,jsonb) to authenticated;

notify pgrst, 'reload schema';
commit;
