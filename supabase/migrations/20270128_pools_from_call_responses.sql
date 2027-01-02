-- The closed won and follow-up pools fill from the response a caller saves. Past follow-ups can be given out again.
begin;

-- 1. "Closed won" is a response like any other: it logs the call and starts the order.
do $do$
declare body text := pg_get_functiondef('public.record_call(text,text,text,timestamptz,integer)'::regprocedure); next text;
begin
  next := replace(body, $a$'Invalid','Do not call') then raise exception 'Choose the call outcome.'$a$, $b$'Invalid','Do not call','Closed won') then raise exception 'Choose the call outcome.'$b$);
  if next = body then raise exception 'record_call has changed'; end if; body := next;
  next := replace(body, $a$'Invalid','Do not call') then p_follow_up := null$a$, $b$'Invalid','Do not call','Closed won') then p_follow_up := null$b$);
  if next = body then raise exception 'record_call has changed'; end if; body := next;
  next := regexp_replace(body, 'end;?\s*\$function\$\s*$', E'if p_outcome = ''Closed won'' then perform public.create_order(p_lead); end if;\nend $function$');
  if next = body then raise exception 'record_call has changed'; end if;
  execute next;
  body := pg_get_functiondef('public.allocation_board()'::regprocedure); next := replace(body, $a$('Allocated','Returned to pool')$a$, $b$('Allocated','Given again','Returned to pool')$b$);
  if next = body then raise exception 'allocation_board has changed'; end if;
  execute next;
end $do$;

-- 2. Follow-ups this person may give out. One is ready when its date has passed or was never set and nobody called it today, so a promised call stays with its caller.
create function public.follow_up_stock() returns table(id text, language text, status text, holder text, ready boolean) language sql stable security definer set search_path = '' as $$
  with me as materialized (select public.holds_role('admin','hr') as everything, array(select employee_id from public.visible_staff()) as staff, to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM-DD') as today)
  select l.id, coalesce(nullif(btrim(l.language), ''), 'Not set'), l.crm_status, coalesce(l."assignedToId", ''),
    left(coalesce(l."callbackDate", ''), 10) < me.today and left(coalesce(l."lastContactDate", ''), 10) < me.today
  from public.leads l, me where l.crm_status in ('Interested','Call back','Follow-up','Not reachable') and l.id not like 'lead-pool-gen-%'
    and (me.everything or coalesce(l."assignedToId", '') = '' or l."assignedToId" = any(me.staff));
$$;

-- 3. Both pools, by language, beside the leads still waiting.
create function public.response_pools() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare wide boolean := public.holds_role('admin','hr'); staff text[];
begin
  perform public.require_role('Your role cannot see the lead pool.', 'admin', 'manager', 'hr');
  staff := array(select employee_id from public.visible_staff());
  return (with paid as (select w.language, count(*)::int n, count(*) filter (where w.won_at >= date_trunc('month', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata')::int as month from public.closed_won() w where wide or w.owner_id = any(staff) group by 1),
    agreed as (select coalesce(nullif(btrim(l.language), ''), 'Not set') as language, count(distinct coalesce(nullif(c.phone_key, ''), c.id::text))::int n from public.onboarding_cases c left join public.leads l on l.id = c.lead_id
      where c.payment_verified_at is null and c.source <> 'RENEWAL' and c.stage <> 'REJECTED' and (wide or c.owner_id = any(staff)) group by 1)
    select jsonb_build_object(
      'won', coalesce((select jsonb_agg(jsonb_build_object('name', coalesce(p.language, a.language), 'n', coalesce(p.n, 0), 'month', coalesce(p.month, 0), 'waiting', coalesce(a.n, 0))) from paid p full join agreed a on a.language = p.language), '[]'::jsonb),
      'follow', coalesce((select jsonb_agg(jsonb_build_object('language', f.language, 'status', f.status, 'n', f.n, 'ready', f.ready)) from (select s.language, s.status, count(*)::int n, count(*) filter (where s.ready)::int ready from public.follow_up_stock() s group by 1, 2) f), '[]'::jsonb)));
end $$;
do $do$
declare body text := pg_get_functiondef('public.lead_pool()'::regprocedure); next text;
begin
  next := regexp_replace(body, ',\s*won as materialized \(.*?group by 1\)\s*select', E'\n    select');
  next := regexp_replace(next, ',\s*''won'', coalesce\(.*?''\[\]''::jsonb\)', '');
  if next ~ 'won' then raise exception 'lead_pool has changed'; end if;
  execute next;
end $do$;

-- 4. Gives past follow-ups out again, longest untouched first. Each comes back as a lead to call, with its earlier calls and notes.
create function public.give_follow_ups(p_language text, p_status text, p_count integer, p_team uuid, p_employee text default null) returns integer language plpgsql security definer set search_path = '' as $$
declare t public.teams%rowtype; leader public.employees%rowtype; target public.employees%rowtype; team boolean := coalesce(p_employee, '') = ''; given integer; who text := public.onboarding_actor_name();
begin
  perform public.require_decider('Only a manager, HR or admin can give follow-ups out again.', 'manager', 'hr', 'admin');
  if p_count is null or p_count not between 1 and 5000 then raise exception 'Enter a number from 1 to 5,000.'; end if;
  if coalesce(p_status, '') not in ('', 'Interested', 'Call back', 'Follow-up', 'Not reachable') then raise exception 'Choose a response.'; end if;
  select * into t from public.teams where id = p_team;
  if not found then raise exception 'Choose a team.'; end if;
  if not public.holds_role('admin', 'hr') and auth.uid() is distinct from t.manager_user_id then raise exception 'Choose your own team.' using errcode = '42501'; end if;
  select e.* into leader from public.employees e join public.profiles p on p.employee_id = e.id where p.id = t.leader_user_id and p.access_disabled_at is null;
  if team then
    if leader.id is null then raise exception 'This team needs an active team leader.'; end if;
    target := leader;
  else
    select e.* into target from public.employees e join public.profiles p on p.employee_id = e.id where e.id = p_employee and p.access_disabled_at is null
      and coalesce(e.status, '') <> 'Inactive' and (p.id = t.leader_user_id or exists (select 1 from public.team_members m where m.team_id = t.id and m.user_id = p.id));
    if not found then raise exception 'Choose an active caller in this team.'; end if;
  end if;
  with pick as (select l.id from public.leads l join public.follow_up_stock() s on s.id = l.id where s.ready and s.language = p_language and (coalesce(p_status, '') = '' or s.status = p_status)
      and (team or s.holder <> target.id) order by l."lastContactDate" nulls first, l.id limit p_count for update of l skip locked),
  done as (update public.leads l set response = '', status = 'New Lead', "callbackDate" = '', "callbackTime" = '', lead_request_id = null, "assignedToId" = target.id, "assignedToName" = target.name, "teamId" = t.id::text, "teamLeaderId" = coalesce(leader.id, ''),
      "teamLeaderName" = coalesce(leader.name, ''), "isTeamPool" = team, "assignedAt" = now()::text, "assignedById" = coalesce(public.current_employee_id(), ''), "assignedByName" = who from pick where l.id = pick.id returning l.id)
  insert into public.lead_events(lead_id, kind, note, actor_name) select id, 'Given again', case when team then 'To team ' || t.name else 'To ' || target.name end || ' from the follow-up pool', who from done;
  get diagnostics given = row_count;
  if given = 0 then raise exception 'No follow-ups are ready for this choice.'; end if;
  return given;
end $$;

revoke all on function public.follow_up_stock(), public.response_pools(), public.give_follow_ups(text, text, integer, uuid, text) from public, anon, authenticated;
grant execute on function public.response_pools(), public.give_follow_ups(text, text, integer, uuid, text) to authenticated;
notify pgrst, 'reload schema';
commit;
