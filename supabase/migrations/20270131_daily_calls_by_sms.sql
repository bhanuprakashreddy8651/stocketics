-- Daily calls for active clients. Research sends a call to the clients whose plan is running, and every message is kept.
-- TEST MODE: messages are recorded and never leave the CRM. `test` can only become false in a later update, once an SMS provider is connected.
begin;

-- No foreign key: the record of what a client was sent outlives the call.
create table public.call_messages (
  id uuid primary key default gen_random_uuid(), call_id uuid not null, symbol text not null,
  kind text not null check (kind in ('Call','Target 1 reached','Target 2 reached','Stop loss reached','Closed')),
  client_id text not null, client_name text not null, plan text not null default '', phone text not null default '', body text not null,
  status text not null check (status in ('Sent','Failed')), error text, test boolean not null default true check (test),
  sent_by uuid not null, sent_by_name text not null, sent_at timestamptz not null default now(), unique (call_id, client_id, kind));
create index call_messages_sent_at on public.call_messages (sent_at desc);
alter table public.call_messages enable row level security;
revoke all on public.call_messages from public, anon, authenticated;

-- Clients with a plan running today, one row each. Holds numbers, so it is never open to a signed-in person.
create function public.clients_for_calls(p_plans text[]) returns table (client_id text, client_name text, plan text, end_date date, owner_name text, phone text) language sql stable security definer set search_path = '' as $$
  select distinct on (c.client_id) c.client_id, c.client_name, coalesce(c.service_name, ''), c.end_date, c.owner_name,
    case when right(regexp_replace(coalesce(nullif(k.phone, ''), c.phone, ''), '\D', '', 'g'), 10) ~ '^[6-9][0-9]{9}$' then right(regexp_replace(coalesce(nullif(k.phone, ''), c.phone, ''), '\D', '', 'g'), 10) else '' end
  from public.onboarding_cases c left join public.crm_clients k on k.id = c.client_id
  where c.stage = 'ACTIVE' and c.client_id is not null and (now() at time zone 'Asia/Kolkata')::date between c.start_date and c.end_date and (cardinality(p_plans) = 0 or c.service_name = any(p_plans))
  order by c.client_id, c.end_date desc;
$$;

-- The words of each message, in one place. Plain letters only: a rupee sign would more than halve what fits in one SMS.
create function public.call_sms(c public.research_calls, p_kind text) returns text language sql immutable set search_path = '' as $$
  select case p_kind
    when 'Call' then upper(c.side) || ' ' || c.symbol || ' (' || split_part(c.timeframe, ' (', 1) || '). Entry ' || trim_scale(c.entry) || ', Target' || case when c.target2 is null then ' ' || trim_scale(c.target) else ' 1 ' || trim_scale(c.target) || ', Target 2 ' || trim_scale(c.target2) end || ', Stop loss ' || trim_scale(c.stop_loss) || '. - Stocketics'
    when 'Target 1 reached' then c.symbol || ': target' || case when c.target2 is null then '' else ' 1' end || ' reached at ' || trim_scale(c.target) || '. ' || upper(c.side) || ' call from ' || trim_scale(c.entry) || '. - Stocketics'
    when 'Target 2 reached' then c.symbol || ': target 2 reached at ' || trim_scale(c.target2) || '. ' || upper(c.side) || ' call from ' || trim_scale(c.entry) || '. - Stocketics'
    when 'Stop loss reached' then c.symbol || ': stop loss reached at ' || trim_scale(c.stop_loss) || '. ' || upper(c.side) || ' call from ' || trim_scale(c.entry) || '. - Stocketics'
    when 'Closed' then c.symbol || ': ' || upper(c.side) || ' call closed. ' || c.result || ', exit ' || trim_scale(c.exit_price) || '. - Stocketics' end;
$$;

-- What the send window shows: the message and every client it can go to, without numbers.
create function public.call_send_view(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare c public.research_calls%rowtype;
begin
  perform public.require_decider('Only Research can send calls.', 'admin', 'research');
  select * into c from public.research_calls where id = p_id; if not found then raise exception 'This call no longer exists.'; end if;
  return jsonb_build_object('body', public.call_sms(c, 'Call'), 'clients', coalesce((select jsonb_agg(jsonb_build_object('id', a.client_id, 'name', a.client_name, 'plan', a.plan, 'ends', a.end_date, 'owner', a.owner_name, 'reachable', a.phone <> '',
      'status', m.status, 'error', m.error, 'sent_at', m.sent_at) order by a.client_name) from public.clients_for_calls(c.plans) a left join public.call_messages m on m.call_id = c.id and m.client_id = a.client_id and m.kind = 'Call'), '[]'::jsonb),
    'updates', (select jsonb_agg(jsonb_build_object('kind', k, 'body', public.call_sms(c, k), 'left', (select count(*) from public.call_messages m where m.call_id = c.id and m.kind = 'Call' and m.status = 'Sent'
        and not exists (select 1 from public.call_messages u where u.call_id = c.id and u.client_id = m.client_id and u.kind = k and u.status = 'Sent'))))
      from unnest(array['Target 1 reached','Target 2 reached','Stop loss reached','Closed']) k where case when c.status = 'Shared' then k <> 'Closed' and (k <> 'Target 2 reached' or c.target2 is not null) else c.status = 'Closed' and k = 'Closed' end));
end $$;

-- Sends a call. The first message also shares it, so it appears in everybody's Live market. A client can never get the same message twice.
create function public.send_research_call(p_id uuid, p_clients text[]) returns jsonb language plpgsql security definer set search_path = '' as $$
declare c public.research_calls%rowtype; ok integer; failed integer;
begin
  perform public.require_decider('Only Research can send calls.', 'admin', 'research');
  select * into c from public.research_calls where id = p_id for update; if not found then raise exception 'This call no longer exists.'; end if;
  if c.status = 'Closed' then raise exception 'This call is closed, so it can no longer be sent.'; end if;
  if coalesce(cardinality(p_clients), 0) = 0 then raise exception 'Choose at least one client.'; end if;
  with done as (insert into public.call_messages as m (call_id, symbol, kind, client_id, client_name, plan, phone, body, status, error, sent_by, sent_by_name)
      select c.id, c.symbol, 'Call', a.client_id, a.client_name, a.plan, a.phone, public.call_sms(c, 'Call'), case when a.phone = '' then 'Failed' else 'Sent' end, case when a.phone = '' then 'No valid mobile number' end, auth.uid(), public.onboarding_actor_name()
      from public.clients_for_calls(c.plans) a where a.client_id = any(p_clients)
    on conflict (call_id, client_id, kind) do update set phone = excluded.phone, body = excluded.body, status = excluded.status, error = excluded.error, sent_by = excluded.sent_by, sent_by_name = excluded.sent_by_name, sent_at = now() where m.status = 'Failed' returning m.status)
  select count(*) filter (where done.status = 'Sent'), count(*) filter (where done.status = 'Failed') into ok, failed from done;
  if ok + failed = 0 then raise exception 'These clients already have this call, or their plan is no longer active.'; end if;
  if ok > 0 then update public.research_calls set status = 'Shared', shared_at = coalesce(shared_at, now()), updated_at = now(),
    shared_with = (select count(*) from public.call_messages m where m.call_id = c.id and m.kind = 'Call' and m.status = 'Sent') where id = c.id; end if;
  return jsonb_build_object('sent', ok, 'failed', failed);
end $$;

-- An update goes to everyone who got the call, even if their plan ended since: they may still hold the position.
create function public.send_call_update(p_id uuid, p_kind text) returns integer language plpgsql security definer set search_path = '' as $$
declare c public.research_calls%rowtype; n integer;
begin
  perform public.require_decider('Only Research can send calls.', 'admin', 'research');
  select * into c from public.research_calls where id = p_id for update; if not found then raise exception 'This call no longer exists.'; end if;
  if p_kind is null or p_kind not in ('Target 1 reached','Target 2 reached','Stop loss reached','Closed') or (p_kind = 'Target 2 reached' and c.target2 is null) then raise exception 'Choose an update to send.'; end if;
  if c.status <> (case when p_kind = 'Closed' then 'Closed' else 'Shared' end) then raise exception 'This update does not fit the call any more.'; end if;
  insert into public.call_messages(call_id, symbol, kind, client_id, client_name, plan, phone, body, status, sent_by, sent_by_name)
    select c.id, c.symbol, p_kind, m.client_id, m.client_name, m.plan, m.phone, public.call_sms(c, p_kind), 'Sent', auth.uid(), public.onboarding_actor_name() from public.call_messages m where m.call_id = c.id and m.kind = 'Call' and m.status = 'Sent'
    on conflict (call_id, client_id, kind) do nothing;
  get diagnostics n = row_count; if n = 0 then raise exception 'Nobody is waiting for this update.'; end if;
  return n;
end $$;

-- The delivery list and today's view of each active client. Numbers are never returned.
create function public.list_call_messages() returns table (id uuid, call_id uuid, symbol text, kind text, client_id text, client_name text, plan text, body text, status text, error text, test boolean, sent_by_name text, sent_at timestamptz) language sql stable security definer set search_path = '' as $$
  select m.id, m.call_id, m.symbol, m.kind, m.client_id, m.client_name, m.plan, m.body, m.status, m.error, m.test, m.sent_by_name, m.sent_at from public.call_messages m where public.acts_as('research') order by m.sent_at desc, m.id;
$$;
create function public.clients_today() returns table (client_id text, client_name text, plan text, end_date date, owner_name text, reachable boolean, calls_today integer, last_sent timestamptz, waiting jsonb) language sql stable security definer set search_path = '' as $$
  select a.client_id, a.client_name, a.plan, a.end_date, a.owner_name, a.phone <> '',
    (select count(*)::int from public.call_messages m where m.client_id = a.client_id and m.kind = 'Call' and m.status = 'Sent' and (m.sent_at at time zone 'Asia/Kolkata')::date = (now() at time zone 'Asia/Kolkata')::date),
    (select max(m.sent_at) from public.call_messages m where m.client_id = a.client_id and m.status = 'Sent'),
    coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.side || ' ' || c.symbol, 'body', public.call_sms(c, 'Call')) order by c.created_at desc) from public.research_calls c where c.status in ('Ready','Shared') and (cardinality(c.plans) = 0 or a.plan = any(c.plans))
      and not exists (select 1 from public.call_messages m where m.call_id = c.id and m.client_id = a.client_id and m.kind = 'Call' and m.status = 'Sent')), '[]'::jsonb)
  from public.clients_for_calls('{}') a where public.acts_as('research') order by a.client_name;
$$;

-- Sending is now the only way to share a call.
drop function public.share_research_call(uuid);
revoke all on function public.clients_for_calls(text[]), public.call_sms(public.research_calls, text), public.call_send_view(uuid), public.send_research_call(uuid, text[]), public.send_call_update(uuid, text), public.list_call_messages(), public.clients_today() from public, anon, authenticated;
grant execute on function public.call_send_view(uuid), public.send_research_call(uuid, text[]), public.send_call_update(uuid, text), public.list_call_messages(), public.clients_today() to authenticated;
notify pgrst, 'reload schema';
commit;
