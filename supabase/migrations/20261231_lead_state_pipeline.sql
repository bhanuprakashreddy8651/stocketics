begin;

alter table public.leads add column state text;
alter table public.lead_upload_batches add column saved_state_ranges jsonb not null default '{}'::jsonb;

create function public.state_from_lead_columns(columns jsonb)
returns text language sql immutable set search_path = '' as $$
  with recognized as (
    select distinct names.state
    from jsonb_array_elements(case when jsonb_typeof(columns) = 'array' then columns else '[]'::jsonb end) item
    join (values
      ('andamanandnicobarislands','Andaman and Nicobar Islands'),
      ('andhrapradesh','Andhra Pradesh'),
      ('arunachalpradesh','Arunachal Pradesh'),
      ('assam','Assam'),
      ('bihar','Bihar'),
      ('chandigarh','Chandigarh'),
      ('chhattisgarh','Chhattisgarh'),
      ('dadraandnagarhavelianddamananddiu','Dadra and Nagar Haveli and Daman and Diu'),
      ('delhi','Delhi'),
      ('goa','Goa'),
      ('gujarat','Gujarat'),
      ('haryana','Haryana'),
      ('himachalpradesh','Himachal Pradesh'),
      ('jammuandkashmir','Jammu and Kashmir'),
      ('jharkhand','Jharkhand'),
      ('karnataka','Karnataka'),
      ('kerala','Kerala'),
      ('ladakh','Ladakh'),
      ('lakshadweep','Lakshadweep'),
      ('madhyapradesh','Madhya Pradesh'),
      ('maharashtra','Maharashtra'),
      ('manipur','Manipur'),
      ('meghalaya','Meghalaya'),
      ('mizoram','Mizoram'),
      ('nagaland','Nagaland'),
      ('odisha','Odisha'),
      ('puducherry','Puducherry'),
      ('punjab','Punjab'),
      ('rajasthan','Rajasthan'),
      ('sikkim','Sikkim'),
      ('tamilnadu','Tamil Nadu'),
      ('telangana','Telangana'),
      ('tripura','Tripura'),
      ('uttarpradesh','Uttar Pradesh'),
      ('uttarakhand','Uttarakhand'),
      ('westbengal','West Bengal'),
      ('ap','Andhra Pradesh'),
      ('andhra','Andhra Pradesh'),
      ('tn','Tamil Nadu'),
      ('ka','Karnataka'),
      ('kl','Kerala'),
      ('tg','Telangana'),
      ('ts','Telangana'),
      ('mh','Maharashtra'),
      ('up','Uttar Pradesh'),
      ('wb','West Bengal'),
      ('mp','Madhya Pradesh'),
      ('gj','Gujarat'),
      ('gujrat','Gujarat'),
      ('orissa','Odisha'),
      ('pondicherry','Puducherry'),
      ('uttaranchal','Uttarakhand'),
      ('newdelhi','Delhi'),
      ('nctofdelhi','Delhi')
    ) as names(key,state)
      on names.key = regexp_replace(lower(coalesce(item->>'value','')), '[^a-z0-9]', '', 'g')
    where regexp_replace(lower(coalesce(item->>'label','')), '[^a-z0-9]', '', 'g')
      in ('state','statename','ut','stateut','stateunionterritory','leadstate','customerstate','clientstate','residentialstate','stateprovince')
  )
  select min(state) from recognized having count(*) = 1;
$$;

create function public.default_lead_language_for_state(value text)
returns text language sql immutable set search_path = '' as $$
  select case
    when value in ('Andhra Pradesh', 'Telangana') then 'Telugu'
    when value = 'Tamil Nadu' then 'Tamil'
    when value in ('Gujarat', 'Delhi', 'Haryana', 'Madhya Pradesh', 'Rajasthan', 'Uttar Pradesh', 'Uttarakhand') then 'Hindi'
    when value = 'Karnataka' then 'Kannada'
    when value = 'Kerala' then 'Malayalam'
    when value = 'Maharashtra' then 'Marathi'
    when value = 'Odisha' then 'Odia'
    when value = 'West Bengal' then 'Bengali'
    when value = 'Punjab' then 'Punjabi'
    when value = 'Assam' then 'Assamese'
  end;
$$;

create function public.lead_columns_have_language(columns jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select exists (
    select 1 from jsonb_array_elements(case when jsonb_typeof(columns) = 'array' then columns else '[]'::jsonb end) item
    where nullif(btrim(item->>'value'), '') is not null
      and regexp_replace(lower(coalesce(item->>'label','')), '[^a-z0-9]', '', 'g')
        ~ '(language|^(lang|preferredlang|leadspeech|vernacular|dialect)$)'
  );
$$;

create function public.populate_imported_lead_state()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.source_columns is not null then new.state := public.state_from_lead_columns(new.source_columns); end if;
  if nullif(btrim(new.language), '') is null and not public.lead_columns_have_language(new.source_columns) then
    new.language := public.default_lead_language_for_state(new.state);
  end if;
  return new;
end;
$$;

create trigger populate_imported_lead_state before insert or update of source_columns on public.leads
for each row execute function public.populate_imported_lead_state();

update public.leads l set state = public.state_from_lead_columns(l.source_columns)
  where l.source_columns is not null and public.state_from_lead_columns(l.source_columns) is not null;

update public.leads l set language = public.default_lead_language_for_state(l.state)
  where nullif(btrim(l.language), '') is null and public.default_lead_language_for_state(l.state) is not null
    and not public.lead_columns_have_language(l.source_columns);

create function public.capture_saved_lead_state_ranges()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  with rows_by_state as (
    select coalesce(l.state, 'State not recognized') as state, l.upload_row
    from public.leads l where l.upload_batch_id = new.id and l.upload_row is not null
  ), runs as (
    select state, upload_row, upload_row - row_number() over (partition by state order by upload_row) as run_id
    from rows_by_state
  ), ranges as (
    select state, min(upload_row) as start_row, max(upload_row) as end_row from runs group by state, run_id
  ), grouped as (
    select state, jsonb_agg(jsonb_build_array(start_row,end_row) order by start_row) as spans from ranges group by state
  )
  select coalesce(jsonb_object_agg(state, spans),'{}'::jsonb) into new.saved_state_ranges from grouped;
  return new;
end;
$$;

revoke all on function public.capture_saved_lead_state_ranges() from public, anon, authenticated;
create trigger capture_saved_lead_state_ranges before update of imported, saved_state_ranges on public.lead_upload_batches
for each row execute function public.capture_saved_lead_state_ranges();

-- Use the saved source columns to populate existing batches as well.
update public.lead_upload_batches set saved_state_ranges = saved_state_ranges where imported > 0;

drop function public.assign_language_leads(uuid,text,text,integer);
create function public.assign_language_leads(team uuid, recipient_employee_id text, preferred_language text, quantity integer, preferred_state text default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  actor_id text := public.current_employee_id();
  acting_hr boolean := public.has_role(array['hr']::public.app_role[]);
  acting_manager boolean := public.has_role(array['manager']::public.app_role[]);
  team_row public.teams%rowtype;
  leader_account uuid;
  leader_id text;
  leader_name text;
  recipient_name text;
  lead_ids text[];
begin
  if not public.portal_access_active() or not public.has_role(array['hr','manager','team_lead']::public.app_role[]) then
    raise exception 'Your role cannot assign leads.' using errcode = '42501';
  end if;
  if quantity is null or quantity not between 1 and 5000 or nullif(btrim(preferred_language), '') is null then
    raise exception 'Select a language and enter a quantity from 1 to 5,000.';
  end if;

  select * into team_row from public.teams t where t.id = team for share;
  if not found then raise exception 'The selected team no longer exists.'; end if;
  leader_account := coalesce(team_row.leader_user_id, team_row.manager_user_id);
  select e.id, e.name into leader_id, leader_name
    from public.profiles p join public.employees e on e.id = p.employee_id
    where p.id = leader_account and p.access_disabled_at is null and coalesce(e.status,'') <> 'Inactive'
      and exists (select 1 from public.user_roles r where r.user_id = p.id and r.role = 'team_lead');
  if leader_id is null then raise exception 'This team needs an active team leader.'; end if;

  if acting_hr or acting_manager then
    if (not acting_hr and team_row.manager_user_id is distinct from actor) or recipient_employee_id is distinct from leader_id then
      raise exception 'Choose a team you manage and its team leader.' using errcode = '42501';
    end if;
    recipient_name := leader_name;
  else
    if leader_account is distinct from actor then raise exception 'Choose your own team.' using errcode = '42501'; end if;
    select e.name into recipient_name
      from public.team_members tm join public.profiles p on p.id = tm.user_id
      join public.employees e on e.id = p.employee_id
      where tm.team_id = team and e.id = recipient_employee_id and p.access_disabled_at is null
        and coalesce(e.status,'') <> 'Inactive'
        and exists (select 1 from public.user_roles r where r.user_id = p.id and r.role = 'employee')
        and not exists (select 1 from public.user_roles r where r.user_id = p.id and r.role <> 'employee');
    if recipient_name is null then raise exception 'Select an active employee in your own team.' using errcode = '42501'; end if;
  end if;

  select array(select l.id from public.leads l
    where l.language = btrim(preferred_language)
      and (preferred_state is null or coalesce(l.state, '') = preferred_state) and coalesce(l.status, '') not in ('Converted','Lost')
      and l.id not like 'lead-pool-gen-%'
      and (case when acting_hr or acting_manager then coalesce(l."assignedToId", '') = '' and coalesce(l."teamLeaderId", '') = ''
        else l."teamId" = team::text and l."teamLeaderId" = leader_id and l."assignedToId" = actor_id and l."isTeamPool" is true end)
    order by l.created, l.id limit quantity for update) into lead_ids;
  if cardinality(lead_ids) <> quantity then
    raise exception 'Only % leads are available for this language. Refresh and try a smaller quantity.', cardinality(lead_ids);
  end if;
  update public.leads
    set "assignedToId" = recipient_employee_id, "assignedToName" = recipient_name,
      "teamId" = team::text, "teamLeaderId" = leader_id, "teamLeaderName" = leader_name,
      "isTeamPool" = acting_hr or acting_manager, "assignedAt" = now()::text,
      "assignedById" = actor_id, "assignedByName" = (select name from public.employees where id = actor_id)
    where id = any(lead_ids);
  insert into public.audit_logs(actor_id, action, entity_type, entity_id, after_data)
    values (actor, 'leads.language_assignment', 'teams', team::text,
      jsonb_build_object('recipientEmployeeId', recipient_employee_id, 'language', preferred_language, 'state', preferred_state,
        'leadIds', lead_ids, 'teamPool', acting_hr or acting_manager));
  return cardinality(lead_ids);
end;
$$;


revoke all on function public.assign_language_leads(uuid,text,text,integer,text) from public, anon;
grant execute on function public.assign_language_leads(uuid,text,text,integer,text) to authenticated;

notify pgrst, 'reload schema';
commit;
