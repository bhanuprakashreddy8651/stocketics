-- The caller talks to the client, so the caller sends the terms and brings back the client's own reply. Finance checks that reply.
-- Order, held by the database: terms sent, reply uploaded, sent to Finance, approved. A rejected reply has to be replaced.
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
alter table public.onboarding_cases drop constraint onboarding_cases_consent_status_check, add constraint onboarding_cases_consent_status_check check (consent_status in ('Not sent','Sent','To check','Consented')), add column consent_verified_by text;
alter table public.onboarding_documents drop constraint onboarding_documents_kind_check, add constraint onboarding_documents_kind_check check (kind in ('PAYMENT_PROOF','PAN','AADHAAR_FRONT','AADHAAR_BACK','BANK_PROOF','PHOTO','AGREEMENT','CONSENT_PROOF'));

-- The terms this client gets: the version already sent, or else the one in use now.
create function public.terms_for(p_case uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('version', t.version, 'body', t.body) from public.onboarding_cases c, public.terms_versions t
    where c.id = p_case and c.stage = 'CONSENT' and public.can_view_kyc(c.owner_id) and (c.consent_status = 'Not sent' or t.version = c.terms_version) order by t.created_at desc limit 1;
$$;
create or replace function public.send_terms(p_case uuid) returns void language plpgsql security definer set search_path = '' as $$
declare c public.onboarding_cases%rowtype; v text;
begin
  c := public.onboarding_lock(p_case, 'CONSENT', true);
  if c.consent_status <> 'Not sent' then raise exception 'The terms were already sent to this client.'; end if;
  select version into v from public.terms_versions order by created_at desc limit 1;
  if v is null then raise exception 'There are no terms yet. Ask Finance to add them.'; end if;
  update public.onboarding_cases set consent_status = 'Sent', terms_version = v, consent_sent_at = now(), updated_at = now() where id = c.id;
  perform public.onboarding_log(c.id, 'Terms sent to the client', 'Version ' || v);
end $$;
create or replace function public.record_consent(p_case uuid, p_evidence text) returns void language plpgsql security definer set search_path = '' as $$
declare c public.onboarding_cases%rowtype; said text := public.hide_numbers(left(btrim(coalesce(p_evidence, '')), 1000));
begin
  c := public.onboarding_lock(p_case, 'CONSENT', true);
  if c.consent_status = 'Not sent' then raise exception 'Send the terms to the client first.'; end if;
  if c.consent_status <> 'Sent' then raise exception 'Finance is already checking this reply.'; end if;
  if not exists (select 1 from public.onboarding_documents d where d.case_id = c.id and d.kind = 'CONSENT_PROOF' and d.current and d.created_at >= c.consent_sent_at) then raise exception 'Upload the client''s reply first.'; end if;
  if length(said) < 5 then raise exception 'Say how and when the client agreed.'; end if;
  update public.onboarding_cases set consent_status = 'To check', consent_evidence = said, consent_recorded_by = public.onboarding_actor_name(), return_note = null, updated_at = now() where id = c.id;
  perform public.onboarding_log(c.id, 'Client''s consent sent to Finance', said);
end $$;
create function public.review_consent(p_case uuid, p_approve boolean, p_note text default '') returns void language plpgsql security definer set search_path = '' as $$
declare c public.onboarding_cases%rowtype; who text := public.onboarding_actor_name();
begin
  perform public.require_decider('Only Finance can check consent.', 'finance');
  c := public.onboarding_lock(p_case, 'CONSENT', false);
  if c.consent_status <> 'To check' then raise exception 'The caller has not sent the client''s reply yet.'; end if;
  if p_approve is distinct from true then
    -- The refused file stays in the history, but a new one is needed.
    update public.onboarding_documents set current = false where case_id = c.id and kind = 'CONSENT_PROOF' and current;
    update public.onboarding_cases set consent_status = 'Sent', return_note = public.require_reason(p_note), updated_at = now() where id = c.id;
    perform public.onboarding_log(c.id, 'Consent rejected', p_note); return;
  end if;
  update public.onboarding_cases set consent_status = 'Consented', consented_at = now(), consent_verified_by = who, stage = 'ACTIVATION', return_note = null, updated_at = now() where id = c.id;
  perform public.onboarding_log(c.id, 'Consent approved');
end $$;
revoke all on function public.terms_for(uuid), public.review_consent(uuid, boolean, text) from public, anon;
grant execute on function public.terms_for(uuid), public.review_consent(uuid, boolean, text) to authenticated;

select pg_temp.edit('can_add_onboarding_file(text)', $a$or (c.stage = 'DOCUMENTS'$a$, $a$or (c.stage = 'CONSENT' and c.consent_status = 'Sent' and split_part(object_name, '/', 2) = 'CONSENT_PROOF')
        or (c.stage = 'DOCUMENTS'$a$);
select pg_temp.edit('add_onboarding_document(uuid,text,text,text)', $a$case when p_kind = 'PAYMENT_PROOF' then 'PAYMENT' else$a$, $a$case p_kind when 'PAYMENT_PROOF' then 'PAYMENT' when 'CONSENT_PROOF' then 'CONSENT' else$a$,
  $a$  if p_path is null or$a$, $a$  if p_kind = 'CONSENT_PROOF' and c.consent_status <> 'Sent' then raise exception 'Send the terms to the client first.'; end if;
  if p_path is null or$a$);
-- The caller needs the number again while the client still has to agree.
select pg_temp.edit('call_number(text,uuid)', $a$('PAYMENT','DOCUMENTS','ACTIVE')$a$, $a$('PAYMENT','DOCUMENTS','CONSENT','ACTIVE')$a$);
select pg_temp.edit('calls_to_save()', $a$('PAYMENT','DOCUMENTS','ACTIVE')$a$, $a$('PAYMENT','DOCUMENTS','CONSENT','ACTIVE')$a$);
select pg_temp.edit('my_clients_to_call()', $a$(c.stage in ('PAYMENT','DOCUMENTS')$a$, $a$(c.stage in ('PAYMENT','DOCUMENTS') or (c.stage = 'CONSENT' and c.consent_status <> 'To check')$a$);
select pg_temp.edit('desk_counts()', $a$'consent', count(*) filter (where stage = 'CONSENT')$a$, $a$'consent', count(*) filter (where stage = 'CONSENT' and consent_status = 'To check'), 'consent_ask', count(*) filter (where stage = 'CONSENT' and consent_status <> 'To check')$a$,
  $a$return_note is not null and stage in ('PAYMENT','DOCUMENTS')$a$, $a$return_note is not null and stage in ('PAYMENT','DOCUMENTS','CONSENT')$a$);
-- Call times are stored in UTC. A call made just after midnight in India was counted as the day before.
select pg_temp.edit('follow_up_stock()', $a$left(coalesce(l."lastContactDate", ''), 10) < me.today::text$a$,
  $a$(case when l."lastContactDate" ~ '^\d{4}-\d\d-\d\dT\d\d:\d\d.*Z$' then to_char(l."lastContactDate"::timestamptz at time zone 'Asia/Kolkata', 'YYYY-MM-DD') else left(coalesce(l."lastContactDate", ''), 10) end) < me.today::text$a$);
drop function pg_temp.edit(text, text[]);
commit;
