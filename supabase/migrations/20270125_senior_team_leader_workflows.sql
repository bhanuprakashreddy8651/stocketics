-- Senior team leader: team limits, promotion, moving leads, checking new clients and leaving the company.
-- Leave stays with the Manager and HR. A senior team leader only sees it, through the existing read rules.
begin;

create function pg_temp.edit(fn text, variadic pairs text[]) returns void language plpgsql as $$
declare src text := pg_get_functiondef(('public.' || fn)::regprocedure); i int;
begin
  for i in 1 .. cardinality(pairs) by 2 loop
    if position(pairs[i] in src) = 0 then raise exception 'Unexpected definition of %: %', fn, pairs[i]; end if;
    src := replace(src, pairs[i], pairs[i + 1]);
  end loop;
  execute src;
end $$;

-- Teams -----------------------------------------------------------------------------------
-- One senior team leader looks after up to four teams, all under one manager.
create function public.check_senior(p_senior uuid, p_manager uuid, p_team uuid)
returns void language plpgsql stable security definer set search_path = '' as $$
declare who text := (select coalesce(e.name, p.display_name) from public.profiles p left join public.employees e on e.id = p.employee_id where p.id = p_senior);
begin
  if p_senior is null then return; end if;
  if (select count(*) from public.teams where senior_user_id = p_senior and id is distinct from p_team) >= 4 then raise exception '% already looks after 4 teams.', who; end if;
  if exists (select 1 from public.teams where senior_user_id = p_senior and id is distinct from p_team and manager_user_id is distinct from p_manager) then
    raise exception '% works under another manager. A senior team leader''s teams share one manager.', who; end if;
end $$;
select pg_temp.edit('save_staff_team(uuid,text,text,text,text[],text)',
  'if exists (select 1 from public.teams where leader_user_id = leader and', $a$perform public.check_senior(senior, boss, p_id);
  if exists (select 1 from public.teams where leader_user_id = leader and$a$);

-- Chooses, in one step, every team a senior team leader looks after.
create function public.set_senior_teams(p_senior text, p_teams uuid[])
returns void language plpgsql security definer set search_path = '' as $$
declare senior uuid; chosen uuid[] := array(select distinct x from unnest(coalesce(p_teams, '{}')) x where x is not null); was uuid[]; bosses uuid[];
begin
  perform public.require_decider('Only HR can set up teams.', 'hr');
  perform pg_advisory_xact_lock(417043, 1);
  select p.id into senior from public.profiles p where p.employee_id = p_senior and p.access_disabled_at is null and exists (select 1 from public.user_roles r where r.user_id = p.id and r.role = 'senior_team_lead');
  if senior is null then raise exception 'Choose a senior team leader who has a login.'; end if;
  if cardinality(chosen) > 4 then raise exception 'A senior team leader can look after up to 4 teams.'; end if;
  if (select count(*) from public.teams where id = any(chosen)) <> cardinality(chosen) then raise exception 'One of these teams no longer exists. Refresh the page.'; end if;
  bosses := array(select distinct manager_user_id from public.teams where id = any(chosen));
  if cardinality(bosses) > 1 then raise exception 'Choose teams that work under the same manager.'; end if;
  if cardinality(chosen) > 0 and bosses[1] is null then raise exception 'Choose a manager for the team first.'; end if;
  was := array(select id from public.teams where senior_user_id = senior);
  update public.teams set senior_user_id = case when id = any(chosen) then senior end, updated_by = auth.uid(), updated_at = now() where senior_user_id = senior or id = any(chosen);
  update public.employees set "managerId" = (select p.employee_id from public.profiles p where p.id = bosses[1]) where id = p_senior and cardinality(chosen) > 0;
  insert into public.audit_logs(actor_id, action, entity_type, entity_id, before_data, after_data) values (auth.uid(), 'team.senior', 'employees', p_senior, jsonb_build_object('teams', was), jsonb_build_object('teams', chosen));
end $$;

-- A team leader becomes a senior team leader. Someone takes over their team and their leads in the same step.
create function public.promote_to_senior(p_employee text, p_leader text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare person uuid; next uuid; next_name text; t public.teams%rowtype; members text[]; who text := public.onboarding_actor_name(); person_name text;
begin
  perform public.require_decider('Only HR can promote a team leader.', 'hr');
  perform pg_advisory_xact_lock(417043, 1);
  select p.id, e.name into person, person_name from public.profiles p join public.employees e on e.id = p.employee_id where e.id = p_employee and p.access_disabled_at is null and p.id <> auth.uid();
  if person is null or array(select r.role::text from public.user_roles r where r.user_id = person) <> array['team_lead'] then raise exception 'Choose a team leader who has a login.'; end if;
  select * into t from public.teams where leader_user_id = person for update;
  if t.id is not null then
    select p.id, e.name into next, next_name from public.profiles p join public.employees e on e.id = p.employee_id where e.id = p_leader and p.access_disabled_at is null and p.id <> person and coalesce(e.status, '') <> 'Inactive';
    if next is null then raise exception 'Choose who leads % next.', t.name; end if;
    if array(select r.role::text from public.user_roles r where r.user_id = next) = array['employee'] then
      if not exists (select 1 from public.team_members where team_id = t.id and user_id = next) then raise exception 'Choose a member of %, or a free team leader.', t.name; end if;
      delete from public.user_roles where user_id = next; insert into public.user_roles(user_id, role, granted_by) values (next, 'team_lead', auth.uid());
      update public.employees set role = 'team_leader' where id = p_leader;
    elsif array(select r.role::text from public.user_roles r where r.user_id = next) <> array['team_lead'] then raise exception 'Choose a member of %, or a free team leader.', t.name;
    end if;
  elsif exists (select 1 from public.leads where "assignedToId" = p_employee and crm_status not in ('Converted','Do not call')) then
    raise exception '% still holds leads. Put them in a team first, so the next leader can take them over.', person_name;
  end if;
  delete from public.user_roles where user_id = person; insert into public.user_roles(user_id, role, granted_by) values (person, 'senior_team_lead', auth.uid());
  update public.employees set role = 'senior_team_leader' where id = p_employee;
  update public.lead_requests set status = 'Declined', decision_note = 'Now a senior team leader' where requester_id = person and status = 'Pending';
  if t.id is not null then
    members := array(select p.employee_id from public.team_members m join public.profiles p on p.id = m.user_id where m.team_id = t.id and p.employee_id not in (p_employee, p_leader));
    -- A team already under another senior team leader stays there.
    perform public.save_staff_team(t.id, t.name, (select employee_id from public.profiles where id = t.manager_user_id), p_leader, members, (select employee_id from public.profiles where id = coalesce(t.senior_user_id, person)));
    with moved as (update public.leads set "assignedToId" = p_leader, "assignedToName" = next_name, "teamLeaderId" = p_leader, "teamLeaderName" = next_name, "assignedAt" = now()::text, "assignedByName" = who
      where "assignedToId" = p_employee and crm_status not in ('Converted','Do not call') returning id)
    insert into public.lead_events(lead_id, kind, note, actor_name) select id, 'Reassigned', person_name || ' became a senior team leader', who from moved;
  end if;
  insert into public.audit_logs(actor_id, action, entity_type, entity_id, before_data, after_data) values (auth.uid(), 'employee.promoted', 'employees', p_employee, jsonb_build_object('role', 'team_lead'), jsonb_build_object('role', 'senior_team_lead', 'nextLeader', p_leader));
end $$;

-- Losing the role or the login frees their teams, which then work straight under the manager.
create function public.free_senior_teams() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'user_roles' then update public.teams set senior_user_id = null, updated_at = now() where senior_user_id = old.user_id and not exists (select 1 from public.user_roles r where r.user_id = old.user_id and r.role = 'senior_team_lead');
  else update public.teams set senior_user_id = null, updated_at = now() where senior_user_id = new.id; end if;
  return null;
end $$;
create trigger senior_role_removed after update or delete on public.user_roles for each row when (old.role = 'senior_team_lead') execute function public.free_senior_teams();
create trigger senior_login_closed after update of access_disabled_at on public.profiles for each row when (new.access_disabled_at is not null and old.access_disabled_at is null) execute function public.free_senior_teams();

-- A role change on the People screen never leaves a team with a leader who cannot lead it.
select pg_temp.edit('people_apply(uuid,uuid,text,public.app_role,uuid,timestamptz)', $a$    delete from public.user_roles where user_id = target;$a$, $a$    if new_role is distinct from 'team_lead' and exists (select 1 from public.teams where leader_user_id = target) then
      raise exception 'This person leads a team. HR hands the team to another leader first, on the Teams screen.';
    end if;
    if new_role = 'senior_team_lead' then delete from public.team_members where user_id = target; end if;
    delete from public.user_roles where user_id = target;$a$);

-- Leads -----------------------------------------------------------------------------------
-- They share leads out; they do not ask for their own.
select pg_temp.edit('request_leads(text,integer)', $a$not public.has_role(array['team_lead','employee']::public.app_role[])$a$, $a$not public.has_role(array['team_lead','employee']::public.app_role[]) or public.holds_role('senior_team_lead')$a$);
-- Approving a team leader's request fills that team from the main pool, as a manager's approval does.
select pg_temp.edit('allocate_leads(text,integer,uuid,text)', $a$  select e.* into leader from$a$, $a$  if t.senior_user_id = auth.uid() and coalesce(p_employee, '') = '' and public.holds_role('senior_team_lead') then boss := true; end if;
  select e.* into leader from$a$);
-- Moves one lead to another caller, with its history and its next call kept.
create function public.move_lead(p_lead text, p_to text, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare l public.leads%rowtype; target record; who text := public.onboarding_actor_name();
begin
  perform public.require_decider('Only a senior team leader can move a lead between callers.', 'senior_team_lead');
  p_reason := public.require_reason(p_reason);
  select * into l from public.leads where id = p_lead for update;
  if not found or coalesce(l."assignedToId", '') = '' or l."assignedToId" not in (select employee_id from public.visible_staff()) then raise exception 'This lead is not in your teams.' using errcode = '42501'; end if;
  if l.crm_status in ('Converted','Payment pending','Do not call') then raise exception 'This lead cannot be moved now.'; end if;
  select v.employee_id, v.name, v.team_id, le.id as leader_id, le.name as leader into target from public.visible_staff() v join public.profiles p on p.employee_id = v.employee_id and p.access_disabled_at is null
    join public.employees e on e.id = v.employee_id and coalesce(e.status, '') <> 'Inactive' left join public.teams t on t.id = v.team_id left join public.profiles lp on lp.id = t.leader_user_id left join public.employees le on le.id = lp.employee_id
    where v.employee_id = p_to and v.role in ('employee','team_lead');
  if not found then raise exception 'Choose an active caller in your teams.'; end if;
  if l."assignedToId" = p_to and l."isTeamPool" is not true then raise exception '% already holds this lead.', target.name; end if;
  update public.leads set "assignedToId" = target.employee_id, "assignedToName" = target.name, "teamId" = coalesce(target.team_id::text, ''), "teamLeaderId" = coalesce(target.leader_id, ''), "teamLeaderName" = coalesce(target.leader, ''),
    "isTeamPool" = false, "assignedAt" = now()::text, "assignedById" = coalesce(public.current_employee_id(), ''), "assignedByName" = who where id = p_lead;
  insert into public.lead_events(lead_id, kind, note, actor_name) values (p_lead, 'Reassigned', 'From ' || coalesce(nullif(l."assignedToName", ''), 'the team') || ' to ' || target.name || ': ' || p_reason, who);
end $$;

-- New clients ------------------------------------------------------------------------------
-- onboarding_lock() already limits them to their own teams' clients and refuses their own client.
select pg_temp.edit('review_new_client(uuid,boolean,text)', $a$not public.holds_role('admin')$a$, $a$not public.holds_role('admin', 'senior_team_lead')$a$, 'Only an administrator can check new clients.', 'Only an admin or a senior team leader can check new clients.');
select pg_temp.edit('people_invite(uuid,text,public.app_role,text,uuid)', $a$requested_role in ('employee','team_lead','manager') or not actor_is_admin$a$, $a$requested_role in ('employee','team_lead','senior_team_lead','manager') or not actor_is_admin$a$);

revoke all on function public.check_senior(uuid, uuid, uuid), public.free_senior_teams(), public.set_senior_teams(text, uuid[]), public.promote_to_senior(text, text), public.move_lead(text, text, text) from public, anon, authenticated;
grant execute on function public.set_senior_teams(text, uuid[]), public.promote_to_senior(text, text), public.move_lead(text, text, text) to authenticated;
drop function pg_temp.edit(text, text[]);
notify pgrst, 'reload schema';
commit;
