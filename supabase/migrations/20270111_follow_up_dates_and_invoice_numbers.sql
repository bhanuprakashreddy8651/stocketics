-- BUG-003: the client record now carries the invoice number that was issued.
-- BUG-004: cancelling an order puts its lead back in the calling queue today.
-- BUG-005: "Not reachable" without a date comes back tomorrow at 10:00 (India time).
-- Same names and arguments as before, so existing permissions stay. Changes no saved records.
begin;

create or replace function public.onboarding_invoice(c public.onboarding_cases)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', 'invoice-' || c.id, 'invoiceNo', coalesce(c.invoice_no, 'ST-' || upper(left(c.id::text, 8))), 'products', c.service_name,
    'startDate', c.start_date, 'endDate', c.end_date, 'approveDate', (c.payment_verified_at at time zone 'Asia/Kolkata')::date,
    'paidAmt', c.amount, 'status', 'Active', 'isHold', false, 'paymentMode', c.payment_mode, 'paymentDate', c.payment_date);
$$;

create or replace function public.cancel_order(p_case uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.onboarding_cases%rowtype;
begin
  perform public.require_role('Only Admin can cancel an order.', 'admin');
  select * into c from public.onboarding_cases where id = p_case for update;
  if not found or c.stage in ('ACTIVE','REJECTED') then raise exception 'This order can no longer be cancelled.'; end if;
  if c.payment_verified_at is not null then raise exception 'The payment is already verified. Settle the refund with Finance before cancelling.'; end if;
  update public.onboarding_cases set stage = 'REJECTED', return_note = public.require_reason(p_reason), updated_at = now() where id = c.id;
  if c.lead_id is not null then
    update public.leads set response = 'Follow-up', "callbackDate" = to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM-DD'), "callbackTime" = '', updated = now()
      where id = c.lead_id and response = 'Payment pending';
  end if;
  perform public.onboarding_log(c.id, 'Order cancelled', p_reason);
end $$;

create or replace function public.record_call(p_lead text, p_outcome text, p_note text, p_follow_up timestamptz default null, p_seconds integer default 0)
returns void language plpgsql security definer set search_path = '' as $$
declare l public.leads%rowtype; me public.employees%rowtype := public.onboarding_actor(); stamp text := to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
begin
  select * into l from public.leads where id = p_lead for update;
  if not found or l."assignedToId" is distinct from me.id or l."isTeamPool" is true then
    raise exception 'This lead is no longer yours. Refresh the queue.' using errcode = '42501'; end if;
  if l.crm_status = 'Do not call' then raise exception 'This lead is marked Do not call.'; end if;
  if l.crm_status in ('Converted','Payment pending') then raise exception 'This lead already has an order.'; end if;
  if p_outcome is null or p_outcome not in ('Not reachable','Call back','Interested','Follow-up','Not interested','Invalid','Do not call') then raise exception 'Choose the call outcome.'; end if;
  if p_outcome in ('Call back','Interested','Follow-up') and p_follow_up is null then raise exception 'Choose the next follow-up date.'; end if;
  if p_follow_up is not null and p_follow_up <= now() then raise exception 'The next follow-up must be in the future.'; end if;
  if p_outcome = 'Not reachable' and p_follow_up is null then
    p_follow_up := (date_trunc('day', now() at time zone 'Asia/Kolkata') + interval '1 day 10 hours') at time zone 'Asia/Kolkata'; end if;
  if p_outcome in ('Not interested','Invalid','Do not call') then p_follow_up := null; end if;
  update public.leads set response = p_outcome, "isDND" = (p_outcome = 'Do not call'),
    status = case when p_outcome in ('Not interested','Invalid','Do not call') then 'Lost' else 'In Contact' end,
    "callbackDate" = coalesce(to_char(p_follow_up at time zone 'Asia/Kolkata', 'YYYY-MM-DD'), ''), "callbackTime" = coalesce(to_char(p_follow_up at time zone 'Asia/Kolkata', 'HH24:MI'), ''),
    "lastContactDate" = stamp, description = left(coalesce(p_note, ''), 2000), updated = now(),
    "dispositionHistory" = jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'leadId', l.id, 'timestamp', stamp, 'actorId', me.id, 'actorName', me.name,
      'response', p_outcome, 'note', left(coalesce(p_note, ''), 2000), 'callbackDate', to_char(p_follow_up at time zone 'Asia/Kolkata', 'YYYY-MM-DD'), 'callbackTime', to_char(p_follow_up at time zone 'Asia/Kolkata', 'HH24:MI')))
      || case when jsonb_typeof(l."dispositionHistory") = 'array' then l."dispositionHistory" else '[]'::jsonb end
    where id = l.id;
  insert into public.call_logs("employeeId","employeeName","clientName","clientPhone","clientCity","callDirection","durationSeconds",timestamp,disposition,"callNotes")
    values (me.id, me.name, l."clientName", l.phone, l.city, 'Outbound', greatest(coalesce(p_seconds, 0), 0), stamp, p_outcome, left(coalesce(p_note, ''), 2000));
end $$;

notify pgrst, 'reload schema';
commit;
