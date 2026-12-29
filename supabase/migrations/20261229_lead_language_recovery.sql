begin;

create function public.canonical_lead_language(value text)
returns text language sql immutable set search_path = '' as $$
  with input as (select regexp_replace(lower(btrim(coalesce(value,''))), '\s+(only|speaking|language)$', '') as name)
  select case input.name
    when 'as' then 'Assamese' when 'bn' then 'Bengali' when 'bangla' then 'Bengali'
    when 'en' then 'English' when 'eng' then 'English' when 'gu' then 'Gujarati'
    when 'hi' then 'Hindi' when 'hin' then 'Hindi' when 'हिंदी' then 'Hindi' when 'हिन्दी' then 'Hindi'
    when 'kn' then 'Kannada' when 'kan' then 'Kannada' when 'ಕನ್ನಡ' then 'Kannada'
    when 'ml' then 'Malayalam' when 'mal' then 'Malayalam' when 'മലയാളം' then 'Malayalam'
    when 'mr' then 'Marathi' when 'or' then 'Odia' when 'oriya' then 'Odia' when 'pa' then 'Punjabi'
    when 'ta' then 'Tamil' when 'tam' then 'Tamil' when 'தமிழ்' then 'Tamil'
    when 'te' then 'Telugu' when 'tel' then 'Telugu' when 'తెలుగు' then 'Telugu' when 'ur' then 'Urdu'
    else (select lang from unnest(array['Assamese','Bengali','Bodo','Dogri','English','Gujarati','Hindi',
      'Kannada','Kashmiri','Konkani','Maithili','Malayalam','Manipuri','Marathi','Nepali','Odia',
      'Punjabi','Sanskrit','Santali','Sindhi','Tamil','Telugu','Urdu']) as names(lang) where lower(lang) = input.name)
  end from input;
$$;

with recognized as (
  select l.id, min(c.language) as language
  from public.leads l
  cross join lateral jsonb_array_elements(case when jsonb_typeof(l.source_columns) = 'array' then l.source_columns else '[]'::jsonb end) entry
  cross join lateral (select public.canonical_lead_language(entry->>'value') as language) c
  where nullif(btrim(l.language),'') is null and l.id not like 'lead-pool-gen-%' and c.language is not null
    and regexp_replace(lower(coalesce(entry->>'label','')), '[^a-z0-9]', '', 'g') ~ '(language|^(lang|preferredlang|leadspeech|vernacular|dialect)$)'
  group by l.id having count(distinct c.language) = 1
)
update public.leads l set language = r.language from recognized r where l.id = r.id;

create function public.classify_unassigned_leads(lead_ids text[], selected_language text)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  language_name text := public.canonical_lead_language(selected_language);
  changed integer;
begin
  if not public.portal_access_active() or not public.has_role(array['hr','manager']::public.app_role[]) then
    raise exception 'Only HR and managers can classify unassigned leads.' using errcode = '42501';
  end if;
  if coalesce(cardinality(lead_ids),0) not between 1 and 100 or language_name is null then
    raise exception 'Select a language and up to 100 leads.';
  end if;
  update public.leads l set language = language_name
  where l.id = any(lead_ids) and l.id not like 'lead-pool-gen-%'
    and coalesce(l."assignedToId", '') = '' and coalesce(l."teamLeaderId", '') = ''
    and coalesce(l.status, '') not in ('Lost','Converted') and nullif(btrim(l.language), '') is null;
  get diagnostics changed = row_count;
  if changed <> cardinality(lead_ids) then
    raise exception 'Some leads are already classified or assigned. Refresh the pipeline and select them again.';
  end if;
  insert into public.audit_logs(actor_id, action, entity_type, after_data)
    values (auth.uid(), 'leads.language_classified', 'leads', jsonb_build_object('leadIds', lead_ids, 'language', language_name));
  return changed;
end;
$$;

revoke all on function public.classify_unassigned_leads(text[],text) from public, anon;
grant execute on function public.classify_unassigned_leads(text[],text) to authenticated;
notify pgrst, 'reload schema';
commit;
