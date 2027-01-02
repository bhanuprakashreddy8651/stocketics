-- The caller is the only person who talks to the client, so the caller sends the invoice. The CRM makes and numbers it by itself,
-- and Admin can activate only after the caller has sent it.
begin;
create or replace function pg_temp.edit(fn text, variadic pairs text[]) returns void language plpgsql as $$
declare src text := replace(pg_get_functiondef(('public.' || fn)::regprocedure), chr(13), ''); i integer;
begin
  for i in 1 .. array_length(pairs, 1) by 2 loop
    if position(pairs[i] in src) = 0 then raise exception 'Unexpected definition of %: %', fn, pairs[i]; end if;
    src := replace(src, pairs[i], pairs[i + 1]);
  end loop;
  execute src;
end $$;
alter table public.onboarding_cases add column invoice_delivered_how text;
-- A client reaches this step when Finance approves the consent, or when a renewal payment is verified.
create function public.make_invoice() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.invoice_no := 'ST-' || lpad(nextval('public.invoice_number')::text, 6, '0'); new.invoice_sent_at := now();
  insert into public.onboarding_events(case_id, action, note, actor_name) values (new.id, 'Invoice made', new.invoice_no, 'CRM');
  return new;
end $$;
revoke all on function public.make_invoice() from public, anon, authenticated;
create trigger make_invoice before update on public.onboarding_cases for each row when (new.stage = 'ACTIVATION' and new.invoice_no is null) execute function public.make_invoice();
update public.onboarding_cases set updated_at = now() where stage = 'ACTIVATION' and invoice_no is null;
drop function public.send_invoice(uuid);

drop function public.invoice_delivered(uuid);
create function public.invoice_delivered(p_case uuid, p_how text) returns void language plpgsql security definer set search_path = '' as $$
declare c public.onboarding_cases%rowtype;
begin
  if not public.portal_access_active() then raise exception 'Your CRM access is not active.' using errcode = '42501'; end if;
  select * into c from public.onboarding_cases where id = p_case for update;
  if not found or not public.can_view_onboarding(c.owner_id) then raise exception 'This client was not found.' using errcode = '42501'; end if;
  if c.owner_id is distinct from public.current_employee_id() then raise exception 'Only % can send this invoice, because they speak to the client.', c.owner_name using errcode = '42501'; end if;
  if c.stage not in ('ACTIVATION','ACTIVE') or c.invoice_no is null then raise exception 'The invoice is ready after Finance approves the consent.'; end if;
  if c.invoice_delivered_at is not null then raise exception 'This invoice was already sent by %.', c.invoice_delivered_by; end if;
  if p_how is null or p_how not in ('WhatsApp','Email','SMS','Printed copy') then raise exception 'Choose how you sent the invoice.'; end if;
  update public.onboarding_cases set invoice_delivered_at = now(), invoice_delivered_by = public.onboarding_actor_name(), invoice_delivered_how = p_how, updated_at = now() where id = c.id;
  update public.confirmed_payments set "invoiceCreated" = true where id = 'onboarding-' || c.id;
  perform public.onboarding_log(c.id, 'Invoice sent to the client', c.invoice_no || ', ' || p_how);
end $$;
revoke all on function public.invoice_delivered(uuid, text) from public, anon;
grant execute on function public.invoice_delivered(uuid, text) to authenticated;

select pg_temp.edit('activate_subscription(uuid,date,date)', $a$if c.invoice_no is null then raise exception 'Send the invoice first.'; end if;$a$,
  $a$if c.invoice_delivered_at is null then raise exception '% has to send the invoice to the client first.', c.owner_name; end if;$a$);
-- The caller needs the number until the invoice is sent.
select pg_temp.edit('call_number(text,uuid)', $a$c.stage in ('PAYMENT','DOCUMENTS','CONSENT','ACTIVE')$a$, $a$(c.stage in ('PAYMENT','DOCUMENTS','CONSENT','ACTIVE') or (c.stage = 'ACTIVATION' and c.invoice_delivered_at is null))$a$);
select pg_temp.edit('calls_to_save()', $a$c.stage in ('PAYMENT','DOCUMENTS','CONSENT','ACTIVE')$a$, $a$(c.stage in ('PAYMENT','DOCUMENTS','CONSENT','ACTIVE') or (c.stage = 'ACTIVATION' and c.invoice_delivered_at is null))$a$);
select pg_temp.edit('my_clients_to_call()', $a$(c.stage in ('PAYMENT','DOCUMENTS') or$a$, $a$(c.stage in ('PAYMENT','DOCUMENTS') or (c.stage = 'ACTIVATION' and c.invoice_delivered_at is null) or$a$);
select pg_temp.edit('desk_counts()', $a$'activation', count(*) filter (where stage = 'ACTIVATION')$a$,
  $a$'activation', count(*) filter (where stage = 'ACTIVATION' and invoice_delivered_at is not null), 'invoice_send', count(*) filter (where stage = 'ACTIVATION' and invoice_delivered_at is null)$a$);
drop function pg_temp.edit(text, text[]);
commit;
