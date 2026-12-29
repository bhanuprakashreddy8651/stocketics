-- Client lookup for HR, managers and admins: one mobile number or name returns the lead,
-- its owner and team leader, client record, payments, KYC status and calls.
-- Read-only apart from one audit_logs row per lookup. PAN is masked.
begin;

create or replace function public.client_360(p_query text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  q text := btrim(coalesce(p_query, ''));
  key text := public.lead_phone_key(q);
  by_phone boolean := length(regexp_replace(q, '\D', '', 'g')) >= 10;
  lead_ids text[];
  phones text[];
  result jsonb;
begin
  if not public.portal_access_active() or not (public.is_admin() or public.has_role(array['hr','manager']::public.app_role[])) then
    raise exception 'Client lookup is available to managers and HR' using errcode = '42501';
  end if;
  if not by_phone and length(q) < 3 then
    raise exception 'Enter a 10-digit mobile number or at least 3 letters of the name';
  end if;

  select coalesce(array_agg(l.id), '{}'), coalesce(array_agg(distinct public.lead_phone_key(l.phone)), '{}') into lead_ids, phones
  from (select id, phone from public.leads
        where (by_phone and public.lead_phone_key(phone) = key) or (not by_phone and position(lower(q) in lower("clientName")) > 0)
        order by updated desc limit 25) l;
  if by_phone then phones := phones || array[key]; end if;
  phones := array(select distinct x from unnest(phones) x where length(x) = 10);

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, after_data)
    values ((select auth.uid()), 'client.lookup', 'client_360', null,
      jsonb_build_object('byPhone', by_phone, 'matches', cardinality(lead_ids)));

  select jsonb_build_object(
    'query', q,
    'leads', coalesce((select jsonb_agg(jsonb_build_object(
        'id', l.id, 'phoneKey', public.lead_phone_key(l.phone), 'clientName', l."clientName", 'phone', l.phone, 'email', l.email, 'city', l.city,
        'language', l.language, 'source', l.source, 'status', l.status, 'response', l.response,
        'serviceType', l."serviceType", 'investmentBracket', l."investmentBracket",
        'expectedRevenue', l."expectedRevenue", 'createdAt', l.created, 'updatedAt', l.updated,
        'assignedAt', l."assignedAt", 'state', l.state, 'lastContactDate', l."lastContactDate",
        'callbackDate', l."callbackDate", 'callbackTime', l."callbackTime", 'description', l.description,
        'kycStatus', l."kycStatus", 'isDND', coalesce(l."isDND", false),
        'owner', case when owner.id is null then null else jsonb_build_object('id', owner.id, 'name', owner.name,
          'title', owner.title, 'role', owner.role, 'phone', owner.phone, 'email', owner.email, 'status', owner.status) end,
        'team', team.info,
        'history', coalesce((select jsonb_agg(hh.h order by hh.h ->> 'timestamp' desc)
          from (select e.h from jsonb_array_elements(case when jsonb_typeof(l."dispositionHistory") = 'array'
                  then l."dispositionHistory" else '[]'::jsonb end) as e(h)
                order by e.h ->> 'timestamp' desc limit 30) hh), '[]'::jsonb)
      ) order by l.updated desc)
      from public.leads l
      left join public.employees owner on owner.id = nullif(l."assignedToId", '')
      left join lateral (
        select jsonb_build_object('teamName', t.name, 'teamHeadId', he.id, 'teamHeadName', he.name) as info
        from public.profiles op
        join public.team_members tm on tm.user_id = op.id
        join public.teams t on t.id = tm.team_id
        left join public.profiles hp on hp.id = coalesce(t.leader_user_id, case when exists (select 1 from public.user_roles r
          where r.user_id = t.manager_user_id and r.role = 'team_lead') then t.manager_user_id end)
        left join public.employees he on he.id = hp.employee_id
        where op.employee_id = owner.id order by t.name limit 1
      ) team on true
      where l.id = any(lead_ids)), '[]'::jsonb),
    'clients', coalesce((select jsonb_agg(jsonb_build_object(
        'phoneKey', public.lead_phone_key(c.data ->> 'mobile'), 'clientCode', c.data ->> 'clientCode', 'clientName', c.data ->> 'clientName', 'mobile', c.data ->> 'mobile',
        'email', c.data ->> 'email', 'city', c.data ->> 'city', 'state', c.data ->> 'state',
        'serviceName', c.data ->> 'serviceName', 'startDate', c.data ->> 'startDate', 'endDate', c.data ->> 'endDate',
        'ownerName', c.data ->> 'ownerName', 'generatorName', c.data ->> 'generatorName',
        'status', c.data ->> 'tabCategory', 'response', c.data ->> 'response', 'trialStatus', c.data ->> 'trialStatus',
        'kycStatus', c.data #>> '{kycData,status}',
        'invoices', coalesce(c.data -> 'invoices', '[]'::jsonb)))
      from public.crm_clients c
      where coalesce(c.data ->> 'clientName', '') <> '' and (
        public.lead_phone_key(c.data ->> 'mobile') = any(phones)
        or (not by_phone and position(lower(q) in lower(c.data ->> 'clientName')) > 0))), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(jsonb_build_object(
        'id', p.id, 'clientName', p."clientName", 'phoneKey', public.lead_phone_key(p.mobile), 'leadId', p."leadId", 'date', p.date, 'amount', p.amount, 'status', p.status, 'bank', p.bank,
        'utrNumber', p."utrNumber", 'servicePackage', p."servicePackage", 'ownerName', p."ownerName",
        'verifiedBy', p."verifiedBy", 'verifiedDate', p."verifiedDate", 'invoiceCreated', p."invoiceCreated",
        'clientStatus', p."clientStatus", 'description', p.description) order by p.created desc)
      from public.confirmed_payments p
      where public.lead_phone_key(p.mobile) = any(phones)
        or p."leadId" = any(lead_ids)
        or (not by_phone and position(lower(q) in lower(coalesce(p."clientName", ''))) > 0)), '[]'::jsonb),
    'kyc', coalesce((select jsonb_agg(jsonb_build_object(
        'phoneKey', public.lead_phone_key(k.phone), 'customerName', k."customerName", 'status', k.status, 'kraStatus', k."kraStatus",
        'panMasked', case when coalesce(k."panNumber", '') = '' then null
          else left(k."panNumber", 2) || 'XXXXX' || right(k."panNumber", 3) end,
        'submittedAt', k."submittedAt", 'approvedAt', k."approvedAt", 'verifiedBy', k."verifiedBy",
        'riskProfile', k."riskProfile", 'rejectionReason', k."rejectionReason"))
      from public.kyc_records k
      where public.lead_phone_key(k.phone) = any(phones)), '[]'::jsonb),
    'calls', coalesce((select jsonb_agg(x order by x ->> 'timestamp' desc) from (
        select jsonb_build_object('phoneKey', public.lead_phone_key(cl."clientPhone"), 'timestamp', cl.timestamp, 'employeeName', cl."employeeName",
          'direction', cl."callDirection", 'durationSeconds', cl."durationSeconds",
          'disposition', cl.disposition, 'notes', cl."callNotes") as x
        from public.call_logs cl
        where public.lead_phone_key(cl."clientPhone") = any(phones)
        order by cl.created desc limit 100) calls), '[]'::jsonb)
  ) into result;
  return result;
end $$;

revoke all on function public.client_360(text) from public, anon;
grant execute on function public.client_360(text) to authenticated;
notify pgrst, 'reload schema';
commit;
