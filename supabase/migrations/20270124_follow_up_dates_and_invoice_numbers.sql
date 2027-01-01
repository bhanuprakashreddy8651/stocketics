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

-- Patched, not replaced: 20270120 added the "Do not call" steps to this function.
do $$ declare src text := pg_get_functiondef('public.record_call(text,text,text,timestamptz,integer)'::regprocedure);
  mark text := $q$if p_outcome in ('Not interested','Invalid','Do not call') then p_follow_up := null; end if;$q$;
begin
  if position(mark in src) = 0 then raise exception 'Unexpected definition of record_call'; end if;
  execute replace(src, mark, $q$if p_outcome = 'Not reachable' and p_follow_up is null then
    p_follow_up := (date_trunc('day', now() at time zone 'Asia/Kolkata') + interval '1 day 10 hours') at time zone 'Asia/Kolkata'; end if;
  $q$ || mark);
end $$;

notify pgrst, 'reload schema';
commit;
