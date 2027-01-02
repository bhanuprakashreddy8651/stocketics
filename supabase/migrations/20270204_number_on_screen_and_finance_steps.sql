-- The caller's number shows as soon as the client is on screen, KYC and consent belong to Finance alone, and a PAN used twice says where.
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
-- Opening the same client again before saving a result is one opening, not several.
select pg_temp.edit('call_number(text,uuid)', $a$values (me.id, me.name, p_lead, p_case, coalesce(nullif(btrim(found_name), ''), 'Unnamed lead'));$a$,
  $a$select me.id, me.name, p_lead, p_case, coalesce(nullif(btrim(found_name), ''), 'Unnamed lead')
    where not exists (select 1 from public.number_views v where v.employee_id = me.id and v.saved_at is null and coalesce(v.lead_id, v.case_id::text) = coalesce(p_lead, p_case::text)
      and v.opened_at >= date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata');$a$,
  'You opened 5 numbers without saving a result. Save what happened on those calls first.', 'You have 5 clients open without a result. Save what happened on one of them to see the next number.');
select pg_temp.edit('send_terms(uuid)', $a$public.require_role('Only Finance$a$, $a$public.require_decider('Only Finance$a$);
select pg_temp.edit('record_consent(uuid,text)', $a$public.require_role('Only Finance$a$, $a$public.require_decider('Only Finance$a$);
select pg_temp.edit('submit_onboarding_case(uuid)', $a$raise exception 'This PAN is already used by another client.';$a$,
  $a$raise exception 'This PAN already belongs to another client, handled by %. Check the PAN number on the card.', (select o.owner_name from public.onboarding_cases o where o.pan = c.pan and o.phone_key <> c.phone_key and o.stage <> 'REJECTED' order by o.created_at limit 1);$a$);
drop function pg_temp.edit(text, text[]);
commit;
