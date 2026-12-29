begin;

alter table public.leads add column language text;

create function public.lead_phone_key(value text)
returns text language sql immutable set search_path = '' as $$
  select regexp_replace(regexp_replace(coalesce(value, ''), '[^0-9]', '', 'g'), '^(91|0)([6-9][0-9]{9})$', '\2');
$$;

create index leads_upload_phone_lookup on public.leads (public.lead_phone_key(phone));

create function public.import_language_leads(import_rows jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  imported integer;
  valid_count integer;
begin
  if not public.portal_access_active() or not public.has_role(array['hr','manager']::public.app_role[]) then
    raise exception 'Only HR and managers can upload leads.' using errcode = '42501';
  end if;
  if jsonb_typeof(import_rows) is distinct from 'array' or jsonb_array_length(import_rows) not between 1 and 5000 then
    raise exception 'Upload between 1 and 5,000 rows per file.';
  end if;
  if exists (select 1 from jsonb_array_elements(import_rows) row where
    nullif(btrim(row->>'name'), '') is null or length(row->>'name') > 200
    or public.lead_phone_key(row->>'phone') !~ '^[0-9]{8,15}$'
    or length(coalesce(row->>'language','')) > 50) then
    raise exception 'All uploaded rows must have a name and a valid phone number.';
  end if;
  valid_count := jsonb_array_length(import_rows);
  perform pg_advisory_xact_lock(417043, 2);
  with normalized as (
    select distinct on (public.lead_phone_key(row->>'phone'))
      row, public.lead_phone_key(row->>'phone') as phone_key
    from jsonb_array_elements(import_rows) with ordinality as entry(row, n)
    order by public.lead_phone_key(row->>'phone'), n
  )
  insert into public.leads ("clientName", phone, email, city, source, description, language, "assignedToId", response)
  select btrim(n.row->>'name'), n.phone_key, nullif(btrim(n.row->>'email'), ''), nullif(btrim(n.row->>'city'), ''),
    nullif(btrim(n.row->>'source'), ''), nullif(btrim(n.row->>'description'), ''), nullif(btrim(n.row->>'language'), ''), '', 'Fresh'
  from normalized n
  where not exists (select 1 from public.leads l where public.lead_phone_key(l.phone) = n.phone_key);
  get diagnostics imported = row_count;
  insert into public.audit_logs(actor_id, action, entity_type, after_data)
    values (auth.uid(), 'leads.language_import', 'leads', jsonb_build_object('imported', imported, 'duplicates', valid_count - imported));
  return jsonb_build_object('imported', imported, 'duplicates', valid_count - imported);
end;
$$;

create function public.assign_language_leads(team uuid, recipient_employee_id text, preferred_language text, quantity integer)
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
    where l.language = btrim(preferred_language) and coalesce(l.status, '') not in ('Converted','Lost')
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
      jsonb_build_object('recipientEmployeeId', recipient_employee_id, 'language', preferred_language,
        'leadIds', lead_ids, 'teamPool', acting_hr or acting_manager));
  return cardinality(lead_ids);
end;
$$;

create function public.set_unassigned_lead_language(lead_id text, preferred_language text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.portal_access_active() or not public.has_role(array['hr','manager']::public.app_role[]) then
    raise exception 'Only HR and managers can classify unassigned leads.' using errcode = '42501';
  end if;
  if nullif(btrim(preferred_language), '') is null or length(preferred_language) > 50 then
    raise exception 'Select a language.';
  end if;
  update public.leads set language = btrim(preferred_language)
    where id = lead_id and coalesce("assignedToId", '') = '' and coalesce("teamLeaderId", '') = '';
  if not found then raise exception 'This lead is no longer available for classification.'; end if;
end;
$$;

revoke all on function public.import_language_leads(jsonb), public.assign_language_leads(uuid,text,text,integer), public.set_unassigned_lead_language(text,text) from public, anon;
grant execute on function public.import_language_leads(jsonb), public.assign_language_leads(uuid,text,text,integer), public.set_unassigned_lead_language(text,text) to authenticated;

notify pgrst, 'reload schema';
commit;
