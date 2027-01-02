-- Leads follow each caller's native language first and their preferred languages next, and requests for leads are filled without anyone approving them.
begin;

-- 1. The native language. `languages` holds every language the person calls in, the native one included. 'Other' is a native language leads are not called in.
alter table public.agent_lead_settings add column native text not null default '';
drop function public.staff_languages();
create function public.staff_languages() returns table (employee_id text, languages text[], native text) language sql stable security definer set search_path = '' as $$
  select s.employee_id, s.languages, s.native from public.agent_lead_settings s where public.acts_as('hr', 'admin', 'manager');
$$;
drop function public.set_staff_languages(text, text[]);
create function public.set_staff_languages(p_employee text, p_languages text[], p_native text default null) returns void language plpgsql security definer set search_path = '' as $$
declare chosen text[]; mother text; before jsonb;
begin
  perform public.require_role('Only HR, Admin or a manager can set calling languages.', 'hr', 'admin', 'manager');
  if exists (select 1 from unnest(p_languages) x where public.canonical_lead_language(x) is null) then raise exception 'Choose languages from the list.'; end if;
  if coalesce(p_native, '') not in ('', 'Other') and public.canonical_lead_language(p_native) is null then raise exception 'Choose the native language from the list.'; end if;
  if not exists (select 1 from public.employees e where e.id = p_employee and public.employee_invitation_role(e.role) in ('employee','team_lead')) then
    raise exception 'Only a BDE / RM or team leader has calling languages.'; end if;
  select to_jsonb(s) into before from public.agent_lead_settings s where s.employee_id = p_employee;
  mother := case when p_native is null then coalesce(before ->> 'native', '') when p_native = 'Other' then 'Other' else coalesce(public.canonical_lead_language(p_native), '') end;
  chosen := array(select distinct x from (select public.canonical_lead_language(y) as x from unnest(coalesce(p_languages, '{}')) y union select public.canonical_lead_language(mother)) z where x is not null order by 1);
  if cardinality(chosen) = 0 then raise exception 'Choose at least one calling language.'; end if;
  insert into public.agent_lead_settings(employee_id, languages, native) values (p_employee, chosen, mother)
    on conflict (employee_id) do update set languages = excluded.languages, native = excluded.native, updated_at = now();
  insert into public.audit_logs(actor_id, action, entity_type, entity_id, before_data, after_data)
    values (auth.uid(), 'update', 'agent_lead_settings', p_employee, jsonb_build_object('languages', before -> 'languages', 'native', before -> 'native'), jsonb_build_object('languages', chosen, 'native', mother));
  -- Anything this person was already waiting for can come now.
  perform public.fill_lead_requests(p.id) from public.profiles p where p.employee_id = p_employee;
end $$;

do $do$
declare body text; next text; pair text[];
begin
  body := pg_get_functiondef('public.auto_assign_agents()'::regprocedure);
  next := replace(replace(body, 'leader_name text)', 'leader_name text, native text)'), E't.id, le.id, le.name\n', E't.id, le.id, le.name, coalesce(s.native, '''')\n');
  if position('native text)' in next) = 0 or position('s.native' in next) = 0 then raise exception 'auto_assign_agents has changed'; end if;
  drop function public.auto_assign_agents(); execute next;
  revoke all on function public.auto_assign_agents() from public, anon, authenticated;
  -- The native language first, then the preferred ones. Waiting requests are filled before anybody is topped up.
  body := pg_get_functiondef('public.auto_assign_internal(text)'::regprocedure); next := body;
  foreach pair slice 1 in array array[['order by (r.employee_id is not distinct from a.employee_id), ', 'order by (r.employee_id is not distinct from a.employee_id), (l.language is distinct from a.native), '],
      ['leader_id text, leader_name text) order by', 'leader_id text, leader_name text, native text) order by'], ['  select coalesce(jsonb_agg(to_jsonb(g)', E'  perform public.fill_lead_requests(null);\n  select coalesce(jsonb_agg(to_jsonb(g)']] loop
    if position(pair[1] in next) = 0 then raise exception 'auto_assign_internal has changed: %', pair[1]; end if; next := replace(next, pair[1], pair[2]); end loop;
  execute next;
  body := pg_get_functiondef('public.allocation_board()'::regprocedure); next := replace(body, $a$'languages', a.languages, 'paused'$a$, $b$'languages', a.languages, 'native', a.native, 'paused'$b$);
  if next = body then raise exception 'allocation_board has changed'; end if; execute next;
end $do$;

-- 2. Fills waiting requests from the pool, oldest request first. What the pool cannot cover stays waiting for the next upload, or for a leader to answer.
create function public.fill_lead_requests(p_requester uuid) returns integer language plpgsql security definer set search_path = '' as $$
declare cfg public.auto_assign_settings%rowtype; r record; given integer; total integer := 0;
begin
  select * into cfg from public.auto_assign_settings for update;
  if not cfg.enabled then return 0; end if;
  for r in select q.id, q.requester_id, q.quantity, q.created_at, q.request_state, (q.request_scope = 'Team') as for_team, public.canonical_lead_language(q.request_state) as language, a.*, t.name as team_name
      from public.lead_requests q join public.auto_assign_agents() a on a.employee_id = q.employee_id left join public.teams t on t.id = a.team_id
      where q.status = 'Pending' and q.routed_at is null and (p_requester is null or q.requester_id = p_requester) and not a.paused and not a.on_leave
        and (public.canonical_lead_language(q.request_state) = any(a.languages)
          or (q.request_scope = 'Team' and exists (select 1 from public.auto_assign_agents() m where m.team_id = a.team_id and public.canonical_lead_language(q.request_state) = any(m.languages))))
        and (q.request_scope <> 'Team' or a.leader_id = a.employee_id)
      order by q.created_at, q.id for update of q skip locked loop
    with pick as (select l.id from public.leads l left join public.lead_returns b on b.lead_id = l.id where l.crm_status = 'New' and coalesce(l."assignedToId", '') = '' and coalesce(l."teamLeaderId", '') = '' and l.lead_request_id is null
        and l.id not like 'lead-pool-gen-%' and l.language = r.language order by (b.employee_id is not distinct from r.employee_id), b.returned_at nulls first, l.created, l.id limit r.quantity for update of l skip locked),
    done as (update public.leads l set "assignedToId" = r.employee_id, "assignedToName" = r.name, "teamId" = coalesce(r.team_id::text, ''), "teamLeaderId" = coalesce(r.leader_id, ''), "teamLeaderName" = coalesce(r.leader_name, ''),
        "isTeamPool" = r.for_team, "assignedAt" = now()::text, "assignedById" = 'auto', "assignedByName" = 'Automatic allocation' from pick where l.id = pick.id returning l.id)
    insert into public.lead_events(lead_id, kind, note, actor_name) select id, 'Allocated', case when r.for_team then 'To team ' || coalesce(r.team_name, '') else 'To ' || r.name end || ', as asked', 'CRM' from done;
    get diagnostics given = row_count; continue when given = 0; total := total + given;
    if given = r.quantity then update public.lead_requests set status = 'Approved', fulfilled_at = now(), decision_note = 'Given automatically' where id = r.id;
    else
      update public.lead_requests set quantity = r.quantity - given where id = r.id;
      insert into public.lead_requests(requester_id, employee_id, request_state, quantity, request_scope, status, created_at, fulfilled_at, decision_note)
        values (r.requester_id, r.employee_id, r.request_state, given, case when r.for_team then 'Team' else 'Individual' end, 'Approved', r.created_at, now(), 'Given automatically');
    end if;
  end loop;
  return total;
end $$;

-- 3. A number for each language.
drop function public.request_leads(text[], integer);
create function public.request_leads(p_wanted jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare waiting text; given integer; asked integer;
begin
  if not public.portal_access_active() or not public.has_role(array['team_lead','employee']::public.app_role[]) or public.holds_role('senior_team_lead') then raise exception 'Only callers and team leaders can ask for leads.' using errcode = '42501'; end if;
  if jsonb_typeof(p_wanted) is distinct from 'object' or p_wanted = '{}'::jsonb or exists (select 1 from jsonb_object_keys(p_wanted) k where public.canonical_lead_language(k) is distinct from k) then raise exception 'Choose at least one language.'; end if;
  if exists (select 1 from jsonb_each_text(p_wanted) w where coalesce(w.value, '') !~ '^[0-9]{1,3}$' or w.value::integer not between 1 and 500) then raise exception 'Ask for 1 to 500 leads in each language.'; end if;
  perform pg_advisory_xact_lock(hashtext('request_leads:' || auth.uid()::text));
  perform public.fill_lead_requests(auth.uid());
  select string_agg(r.request_state, ', ' order by r.request_state) into waiting from public.lead_requests r where r.requester_id = auth.uid() and r.status = 'Pending' and p_wanted ? r.request_state;
  if waiting is not null then raise exception 'You already have a request waiting for %.', waiting; end if;
  select sum(w.value::integer) into asked from jsonb_each_text(p_wanted) w;
  insert into public.lead_requests(requester_id, employee_id, request_state, quantity, request_scope)
    select auth.uid(), public.current_employee_id(), w.key, w.value::integer, case when public.has_role(array['team_lead']::public.app_role[]) then 'Team' else 'Individual' end from jsonb_each_text(p_wanted) w;
  given := public.fill_lead_requests(auth.uid());
  return jsonb_build_object('asked', asked, 'given', given);
end $$;
create function public.my_lead_languages() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('auto', (select enabled from public.auto_assign_settings) and not coalesce(s.paused, false), 'native', coalesce(s.native, ''), 'languages', coalesce(s.languages, '{}'),
    'ready', coalesce((select jsonb_object_agg(x.language, x.n) from (select l.language, count(*)::int n from public.leads l where l.crm_status = 'New' and coalesce(l."assignedToId", '') = '' and coalesce(l."teamLeaderId", '') = ''
      and l.lead_request_id is null and l.id not like 'lead-pool-gen-%' and coalesce(l.language, '') <> '' group by 1) x), '{}'::jsonb))
  from (select public.current_employee_id() as id) me left join public.agent_lead_settings s on s.employee_id = me.id where public.portal_access_active() and public.has_role(array['team_lead','employee']::public.app_role[]);
$$;

revoke all on function public.fill_lead_requests(uuid), public.staff_languages(), public.set_staff_languages(text, text[], text), public.request_leads(jsonb), public.my_lead_languages() from public, anon, authenticated;
grant execute on function public.staff_languages(), public.set_staff_languages(text, text[], text), public.request_leads(jsonb), public.my_lead_languages() to authenticated;
notify pgrst, 'reload schema';
commit;
