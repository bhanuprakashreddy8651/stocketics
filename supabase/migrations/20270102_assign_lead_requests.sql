begin;

alter table public.lead_requests
  add column routed_team_id uuid references public.teams(id) on delete set null,
  add column routed_at timestamptz,
  add column fulfilled_at timestamptz;

alter table public.leads add column lead_request_id uuid references public.lead_requests(id) on delete set null;
create index leads_reserved_request on public.leads(lead_request_id) where lead_request_id is not null;

create function public.protect_lead_request_reservation()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' then
    if tg_op = 'INSERT' and new.lead_request_id is not null then
      raise exception 'Use Assign Leads to reserve leads for a request.' using errcode = '42501';
    elsif tg_op = 'UPDATE' and (
      new.lead_request_id is distinct from old.lead_request_id
      or (old.lead_request_id is not null and
        (new."assignedToId", new."teamId", new."teamLeaderId", new."isTeamPool", new.language, new.status)
          is distinct from
        (old."assignedToId", old."teamId", old."teamLeaderId", old."isTeamPool", old.language, old.status))
    ) then
      raise exception 'Use the lead request workflow to move reserved leads.' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.protect_lead_request_reservation() from public, anon, authenticated;
create trigger protect_lead_request_reservation before insert or update on public.leads
for each row execute function public.protect_lead_request_reservation();

create function public.assign_language_pipeline_internal(team uuid, recipient_employee_id text, preferred_language text, quantity integer, preferred_state text, source_request uuid)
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
      and l.lead_request_id is not distinct from (case when acting_hr or acting_manager then null::uuid else source_request end)
      and (case when acting_hr or acting_manager then coalesce(l."assignedToId", '') = '' and coalesce(l."teamLeaderId", '') = ''
        else l."teamId" = team::text and l."teamLeaderId" = leader_id and l."assignedToId" = actor_id and l."isTeamPool" is true end)
    order by l.created, l.id limit quantity for update) into lead_ids;
  if cardinality(lead_ids) <> quantity then
    raise exception 'Only % leads are available for this language. Refresh and try a smaller quantity.', cardinality(lead_ids);
  end if;
  update public.leads
    set lead_request_id = case when acting_hr or acting_manager then source_request else null end,
      "assignedToId" = recipient_employee_id, "assignedToName" = recipient_name,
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


create or replace function public.assign_language_leads(team uuid, recipient_employee_id text, preferred_language text, quantity integer, preferred_state text default null)
returns integer language sql security definer set search_path = '' as $$
  select public.assign_language_pipeline_internal(team, recipient_employee_id, preferred_language, quantity, preferred_state, null);
$$;

revoke all on function public.assign_language_pipeline_internal(uuid,text,text,integer,text,uuid) from public, anon, authenticated;

drop policy lead_requests_review on public.lead_requests;
create policy lead_requests_review on public.lead_requests for update to authenticated
  using (public.portal_access_active() and status = 'Pending' and routed_at is null and public.has_role(array['hr','manager']::public.app_role[]))
  with check (public.portal_access_active() and status = 'Declined' and public.has_role(array['hr','manager']::public.app_role[]));

create function public.assign_lead_request(request_id uuid, destination_team uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  request public.lead_requests%rowtype;
  team public.teams%rowtype;
  leader_account uuid;
  leader_employee text;
  actor_id uuid := auth.uid();
  reviewer boolean := public.has_role(array['hr','manager']::public.app_role[]);
  requested_language text;
  assigned integer;
  completed boolean;
begin
  if not public.portal_access_active() or not public.has_role(array['hr','manager','team_lead']::public.app_role[]) then
    raise exception 'Your role cannot assign lead requests.' using errcode = '42501';
  end if;
  select * into request from public.lead_requests r where r.id = request_id for update;
  if not found or request.status <> 'Pending' or request.requester_id = actor_id then
    raise exception 'This request is no longer available for assignment.';
  end if;
  select * into team from public.teams t where t.id = destination_team for share;
  if not found then raise exception 'Choose a shared team.'; end if;
  leader_account := coalesce(team.leader_user_id, team.manager_user_id);
  select p.employee_id into leader_employee from public.profiles p where p.id = leader_account;
  if leader_employee is null then raise exception 'This team has no team leader.'; end if;
  if request.request_scope = 'Team' then
    if not reviewer or leader_account is distinct from request.requester_id then
      raise exception 'Select the team led by the requester.' using errcode = '42501';
    end if;
  elsif not exists (select 1 from public.team_members m where m.team_id = destination_team and m.user_id = request.requester_id) then
    raise exception 'Select the team that includes the requesting employee.' using errcode = '42501';
  end if;
  if request.routed_team_id is not null and request.routed_team_id is distinct from destination_team then
    raise exception 'This request was sent to a different team.';
  end if;
  if reviewer and request.routed_at is not null then
    raise exception 'This request was already sent to the team leader.';
  end if;
  requested_language := public.canonical_lead_language(request.request_state);
  if requested_language is null then
    raise exception 'This older request has no recognized language. Ask the requester to submit a language-based request.';
  end if;
  assigned := public.assign_language_pipeline_internal(destination_team,
    case when reviewer then leader_employee else request.employee_id end, requested_language, request.quantity, null,
    case when request.request_scope = 'Individual' and (reviewer or request.routed_at is not null) then request.id end);
  completed := not reviewer or request.request_scope = 'Team';
  update public.lead_requests r set
    status = case when completed then 'Approved' else 'Pending' end,
    routed_team_id = destination_team,
    routed_at = case when reviewer then now() else r.routed_at end,
    fulfilled_at = case when completed then now() else null end
    where r.id = request.id;
  return jsonb_build_object('assigned', assigned, 'language', requested_language, 'fulfilled', completed);
end;
$$;
revoke all on function public.assign_lead_request(uuid,uuid) from public, anon;
grant execute on function public.assign_lead_request(uuid,uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
