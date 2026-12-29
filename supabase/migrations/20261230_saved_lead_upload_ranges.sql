begin;

alter table public.lead_upload_batches add column saved_ranges jsonb not null default '{}'::jsonb;
create index leads_upload_batch_lookup on public.leads(upload_batch_id) where upload_batch_id is not null;

create function public.capture_saved_lead_upload_ranges()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  with rows_by_language as (
    select coalesce(nullif(btrim(l.language), ''), 'Needs language review') as language, l.upload_row
    from public.leads l where l.upload_batch_id = new.id and l.upload_row is not null
  ), runs as (
    select language, upload_row, upload_row - row_number() over(partition by language order by upload_row) as run_id
    from rows_by_language
  ), ranges as (
    select language, min(upload_row) as start_row, max(upload_row) as end_row from runs group by language, run_id
  ), groups as (
    select language, jsonb_agg(jsonb_build_array(start_row,end_row) order by start_row) as spans from ranges group by language
  )
  select coalesce(jsonb_object_agg(language, spans),'{}'::jsonb) into new.saved_ranges from groups;
  return new;
end;
$$;

revoke all on function public.capture_saved_lead_upload_ranges() from public, anon, authenticated;
create trigger capture_saved_lead_upload_ranges
before update of imported on public.lead_upload_batches
for each row execute function public.capture_saved_lead_upload_ranges();

notify pgrst, 'reload schema';
commit;
