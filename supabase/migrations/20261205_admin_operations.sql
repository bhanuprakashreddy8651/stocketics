-- Administrator repair for a single lead's assignment. Leaves the lead's
-- workflow state and customer data intact and uses the existing audit history.
begin;

create or replace function public.admin_reassign_lead(
  lead_id text, expected_owner text, employee_id text, reason text
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  actor_name text;
  lead public.leads%rowtype;
  recipient public.employees%rowtype;
  destination_team uuid;
  leader_id text;
  leader_name text;
  memberships integer;
begin
  perform pg_advisory_xact_lock(417043, 1);
  if not public.is_admin() then
    raise exception 'Lead repair requires an active administrator' using errcode = '42501';
  end if;
  if reason is null or reason not in ('unassigned','incorrect_owner','staff_unavailable') then
    raise exception 'Select a valid reassignment reason';
  end if;
  select display_name into actor_name from public.profiles where id = actor;
  select * into lead from public.leads where id = lead_id for update;
  if not found then raise exception 'The lead no longer exists'; end if;
  if nullif(lead."assignedToId", '') is distinct from nullif(expected_owner, '') then
    raise exception 'The lead owner changed. Refresh records before retrying.' using errcode = '40001';
  end if;
  if lead.status in ('Converted','Lost') then
    raise exception 'Closed leads cannot be reassigned from Operations';
  end if;
  if lead."assignedToId" = employee_id and not coalesce(lead."isTeamPool", false) then
    raise exception 'This employee already owns the lead';
  end if;
  select e.* into recipient from public.employees e join public.profiles p
    on p.id = e.auth_user_id and p.employee_id = e.id
    where e.id = admin_reassign_lead.employee_id and e.status in ('Active','Remote')
      and p.access_disabled_at is null
      and exists (select 1 from public.user_roles r where r.user_id = p.id
        and r.role in ('employee','team_lead','manager'))
    for share of e, p;
  if not found then raise exception 'Select an available employee with an active CRM account'; end if;
  select count(*) into memberships from public.team_members m where m.user_id = recipient.auth_user_id;
  if memberships > 1 then raise exception 'Resolve the employee''s team memberships in People & Access first'; end if;
  select t.id, p.employee_id, e.name into destination_team, leader_id, leader_name
    from public.team_members m join public.teams t on t.id = m.team_id
    left join public.profiles p on p.id = t.manager_user_id
    left join public.employees e on e.id = p.employee_id
    where m.user_id = recipient.auth_user_id;
  update public.leads set
    "assignedToId" = recipient.id, "assignedToName" = recipient.name,
    "teamId" = coalesce(destination_team::text, ''),
    "teamLeaderId" = coalesce(leader_id, ''), "teamLeaderName" = coalesce(leader_name, ''),
    "assignedById" = actor::text, "assignedByName" = coalesce(actor_name, 'Administrator'),
    "assignedAt" = to_char(clock_timestamp() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    "isTeamPool" = false
  where id = lead.id;
  insert into public.audit_logs(actor_id, action, entity_type, entity_id, before_data, after_data)
    values (actor, 'admin.lead_reassign', 'leads', lead.id,
      jsonb_build_object('employeeId', lead."assignedToId", 'teamId', lead."teamId"),
      jsonb_build_object('employeeId', recipient.id, 'teamId', destination_team, 'reason', reason));
end;
$$;
revoke all on function public.admin_reassign_lead(text, text, text, text) from public, anon;
grant execute on function public.admin_reassign_lead(text, text, text, text) to authenticated;
notify pgrst, 'reload schema';
commit;
