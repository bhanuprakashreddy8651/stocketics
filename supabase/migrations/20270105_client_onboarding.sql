-- Client onboarding: one case per client, moved only by the functions below.
--   INTAKE_REVIEW  (self-sourced only) an admin checks the new client
--   PAYMENT        the agent records the payment and its proof
--   PAYMENT_REVIEW accounts (finance or admin) verifies the payment
--   DOCUMENTS      the agent uploads documents and confirms the details
--   MANAGER_REVIEW a manager checks KYC and KRA
--   ACTIVE / REJECTED
-- Browsers can read cases they are allowed to see, but cannot write to them.
begin;

create table public.onboarding_cases (
  id uuid primary key default gen_random_uuid(),
  source text not null check (source in ('LEAD','SELF','RENEWAL')),
  stage text not null check (stage in ('INTAKE_REVIEW','PAYMENT','PAYMENT_REVIEW','DOCUMENTS','MANAGER_REVIEW','ACTIVE','REJECTED')),
  lead_id text references public.leads(id) on delete set null,
  renewal_of uuid references public.onboarding_cases(id),
  owner_id text not null references public.employees(id),
  owner_name text not null default '',
  client_name text not null,
  phone text not null,
  phone_key text not null check (phone_key ~ '^[6-9][0-9]{9}$'),
  email text not null default '',
  city text not null default '',
  state text not null default '',
  intake_note text not null default '',
  duplicate_note text not null default '',
  service_name text,
  tenure_months integer check (tenure_months between 1 and 36),
  amount numeric check (amount > 0),
  payment_mode text,
  utr text,
  payment_date date,
  payment_verified_by text,
  payment_verified_at timestamptz,
  father_name text not null default '',
  dob date,
  address text not null default '',
  pan text,
  aadhaar_last4 text,
  bank_name text not null default '',
  account_last4 text,
  ifsc text,
  kra_status text,
  kra_reference text,
  reviewed_by text,
  reviewed_at timestamptz,
  return_note text,
  start_date date,
  end_date date,
  client_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index onboarding_one_open_case on public.onboarding_cases (phone_key) where stage not in ('ACTIVE','REJECTED');
create unique index onboarding_unique_utr on public.onboarding_cases (upper(utr)) where utr is not null and stage <> 'REJECTED';
create index onboarding_owner on public.onboarding_cases (owner_id, stage);

create table public.onboarding_documents (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.onboarding_cases(id),
  kind text not null check (kind in ('PAYMENT_PROOF','PAN','AADHAAR_FRONT','AADHAAR_BACK','BANK_PROOF','PHOTO','AGREEMENT')),
  path text not null unique,
  file_name text not null,
  uploaded_by text not null,
  current boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index onboarding_current_document on public.onboarding_documents (case_id, kind) where current;

create table public.onboarding_events (
  id bigint generated always as identity primary key,
  case_id uuid not null references public.onboarding_cases(id),
  actor_name text not null default '',
  action text not null,
  note text not null default '',
  created_at timestamptz not null default now()
);
create index onboarding_events_case on public.onboarding_events (case_id, id desc);

-- Who can see a case: its owner, the owner's team leader, managers, accounts, admins.
create function public.can_view_onboarding(case_owner text)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.portal_access_active() and (
    case_owner = public.current_employee_id()
    or public.has_role(array['super_admin','admin','manager','finance','compliance']::public.app_role[])
    or (public.has_role(array['team_lead']::public.app_role[]) and exists (
      select 1 from public.profiles p join public.team_members tm on tm.user_id = p.id
      join public.teams t on t.id = tm.team_id
      where p.employee_id = case_owner and (select auth.uid()) in (t.leader_user_id, t.manager_user_id))));
$$;

create function public.can_read_onboarding_file(object_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.onboarding_cases c
    where c.id::text = split_part(object_name, '/', 1) and public.can_view_onboarding(c.owner_id));
$$;

create function public.can_add_onboarding_file(object_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.portal_access_active() and exists (select 1 from public.onboarding_cases c
    where c.id::text = split_part(object_name, '/', 1) and c.owner_id = public.current_employee_id()
      and ((c.stage = 'PAYMENT' and split_part(object_name, '/', 2) = 'PAYMENT_PROOF')
        or (c.stage = 'DOCUMENTS' and split_part(object_name, '/', 2) in ('PAN','AADHAAR_FRONT','AADHAAR_BACK','BANK_PROOF','PHOTO','AGREEMENT'))));
$$;

alter table public.onboarding_cases enable row level security;
alter table public.onboarding_documents enable row level security;
alter table public.onboarding_events enable row level security;
revoke all on public.onboarding_cases, public.onboarding_documents, public.onboarding_events from public, anon, authenticated;
grant select on public.onboarding_cases, public.onboarding_documents, public.onboarding_events to authenticated;
create policy onboarding_cases_read on public.onboarding_cases for select to authenticated using (public.can_view_onboarding(owner_id));
create policy onboarding_documents_read on public.onboarding_documents for select to authenticated
  using (exists (select 1 from public.onboarding_cases c where c.id = case_id));
create policy onboarding_events_read on public.onboarding_events for select to authenticated
  using (exists (select 1 from public.onboarding_cases c where c.id = case_id));

-- Private storage. Files are readable only by people who can see the case, and
-- cannot be changed or deleted from the browser.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('client-documents', 'client-documents', false, 5242880, array['application/pdf','image/jpeg','image/png'])
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
create policy client_documents_read on storage.objects for select to authenticated
  using (bucket_id = 'client-documents' and public.can_read_onboarding_file(name));
create policy client_documents_add on storage.objects for insert to authenticated
  with check (bucket_id = 'client-documents' and public.can_add_onboarding_file(name));

-- Internal helpers -----------------------------------------------------------
create function public.onboarding_actor()
returns public.employees language plpgsql stable security definer set search_path = '' as $$
declare actor public.employees%rowtype;
begin
  if not public.portal_access_active() then raise exception 'Your CRM access is not active.' using errcode = '42501'; end if;
  select * into actor from public.employees where id = public.current_employee_id();
  if not found then raise exception 'Your login is not linked to an employee record.' using errcode = '42501'; end if;
  return actor;
end $$;

create function public.onboarding_actor_name()
returns text language sql stable security definer set search_path = '' as $$
  select coalesce((select e.name from public.employees e where e.id = public.current_employee_id()),
    (select nullif(p.display_name, '') from public.profiles p where p.id = (select auth.uid())), 'Administrator');
$$;

create function public.onboarding_log(p_case uuid, p_action text, p_note text default '')
returns void language sql security definer set search_path = '' as $$
  insert into public.onboarding_events(case_id, actor_name, action, note)
    values (p_case, public.onboarding_actor_name(), p_action, coalesce(p_note, ''));
$$;

-- Locks a case and checks its stage. p_mine: only the owner may act.
create function public.onboarding_lock(p_case uuid, p_stage text, p_mine boolean)
returns public.onboarding_cases language plpgsql security definer set search_path = '' as $$
declare c public.onboarding_cases%rowtype;
begin
  if not public.portal_access_active() then raise exception 'Your CRM access is not active.' using errcode = '42501'; end if;
  select * into c from public.onboarding_cases where id = p_case for update;
  if not found or not public.can_view_onboarding(c.owner_id) then raise exception 'This onboarding case was not found.' using errcode = '42501'; end if;
  if p_mine and c.owner_id is distinct from public.current_employee_id() then
    raise exception 'Only % can do this step.', c.owner_name using errcode = '42501'; end if;
  if not p_mine and c.owner_id = public.current_employee_id() then
    raise exception 'You cannot approve your own client. Ask another reviewer.' using errcode = '42501'; end if;
  if c.stage <> p_stage then raise exception 'This client has already moved to another step. Refresh the page.'; end if;
  return c;
end $$;

-- 1. Agent: start from a closed lead -----------------------------------------
create function public.start_onboarding(p_lead_id text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare actor public.employees%rowtype := public.onboarding_actor(); l public.leads%rowtype; new_id uuid; key text;
begin
  select * into l from public.leads where id = p_lead_id for update;
  if not found or l."assignedToId" is distinct from actor.id or l."isTeamPool" is true then
    raise exception 'Only the person who owns this lead can start onboarding.' using errcode = '42501'; end if;
  if coalesce(l.status, '') <> 'Converted' and regexp_replace(lower(coalesce(l.response, '')), '[\s_-]', '', 'g') not in ('closedwon','closedown','converted') then
    raise exception 'Mark this lead as Closed Won first.'; end if;
  key := public.lead_phone_key(l.phone);
  if key !~ '^[6-9][0-9]{9}$' then raise exception 'This lead needs a valid 10-digit mobile number.'; end if;
  select id into new_id from public.onboarding_cases where phone_key = key and stage <> 'REJECTED' order by created_at desc limit 1;
  if new_id is not null then
    if exists (select 1 from public.onboarding_cases where id = new_id and owner_id = actor.id) then return new_id; end if;
    raise exception 'This mobile number is already being onboarded by someone else.';
  end if;
  insert into public.onboarding_cases(source, stage, lead_id, owner_id, owner_name, client_name, phone, phone_key, email, city, state)
    values ('LEAD', 'PAYMENT', l.id, actor.id, coalesce(actor.name, ''), coalesce(nullif(btrim(l."clientName"), ''), 'Client'), key, key,
      coalesce(l.email, ''), coalesce(l.city, ''), coalesce(l.state, '')) returning id into new_id;
  perform public.onboarding_log(new_id, 'Onboarding started');
  return new_id;
end $$;

-- 2. Agent: add a self-sourced client ----------------------------------------
create function public.add_new_client(p_name text, p_phone text, p_email text, p_city text, p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare actor public.employees%rowtype := public.onboarding_actor(); key text := public.lead_phone_key(p_phone); new_id uuid; dup text := '';
begin
  if not public.has_role(array['employee','team_lead']::public.app_role[]) then
    raise exception 'Only employees and team leaders can add a client.' using errcode = '42501'; end if;
  if length(btrim(coalesce(p_name, ''))) < 2 then raise exception 'Enter the client''s name.'; end if;
  if key !~ '^[6-9][0-9]{9}$' then raise exception 'Enter a valid 10-digit mobile number.'; end if;
  if coalesce(btrim(p_email), '') <> '' and p_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email address.'; end if;
  if exists (select 1 from public.onboarding_cases where phone_key = key and stage <> 'REJECTED') then
    raise exception 'This mobile number is already a client or is being onboarded.'; end if;
  select 'Already a lead' || case when coalesce(l."assignedToName", '') = '' then ' in the unassigned pool' else ' of ' || l."assignedToName" end into dup
    from public.leads l where public.lead_phone_key(l.phone) = key order by (coalesce(l."assignedToId", '') = '') limit 1;
  insert into public.onboarding_cases(source, stage, owner_id, owner_name, client_name, phone, phone_key, email, city, intake_note, duplicate_note)
    values ('SELF', 'INTAKE_REVIEW', actor.id, coalesce(actor.name, ''), btrim(p_name), key, key, btrim(coalesce(p_email, '')),
      btrim(coalesce(p_city, '')), left(btrim(coalesce(p_note, '')), 1000), coalesce(dup, '')) returning id into new_id;
  perform public.onboarding_log(new_id, 'New client added', dup);
  return new_id;
end $$;

-- 3. Admin: check a self-sourced client --------------------------------------
create function public.review_new_client(p_case uuid, p_approve boolean, p_note text default '')
returns void language plpgsql security definer set search_path = '' as $$
declare c public.onboarding_cases%rowtype;
begin
  if not public.is_admin() then raise exception 'Only an administrator can check new clients.' using errcode = '42501'; end if;
  c := public.onboarding_lock(p_case, 'INTAKE_REVIEW', false);
  if p_approve is null then raise exception 'Choose approve or reject.'; end if;
  if not p_approve and btrim(coalesce(p_note, '')) = '' then raise exception 'Give a reason for rejecting.'; end if;
  update public.onboarding_cases set stage = case when p_approve then 'PAYMENT' else 'REJECTED' end,
    return_note = nullif(btrim(p_note), ''), updated_at = now() where id = c.id;
  perform public.onboarding_log(c.id, case when p_approve then 'New client approved' else 'New client rejected' end, p_note);
end $$;

-- 4. Agent: attach an uploaded file ------------------------------------------
create function public.add_onboarding_document(p_case uuid, p_kind text, p_path text, p_file_name text)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.onboarding_cases%rowtype;
begin
  c := public.onboarding_lock(p_case, case when p_kind = 'PAYMENT_PROOF' then 'PAYMENT' else 'DOCUMENTS' end, true);
  if p_path is null or p_path not like c.id::text || '/' || p_kind || '/%' then raise exception 'The file does not belong to this step.'; end if;
  if not exists (select 1 from storage.objects where bucket_id = 'client-documents' and name = p_path) then
    raise exception 'The file did not finish uploading. Try again.'; end if;
  update public.onboarding_documents set current = false where case_id = c.id and kind = p_kind and current;
  insert into public.onboarding_documents(case_id, kind, path, file_name, uploaded_by)
    values (c.id, p_kind, p_path, left(coalesce(p_file_name, 'document'), 200), c.owner_id);
  update public.onboarding_cases set updated_at = now() where id = c.id;
  perform public.onboarding_log(c.id, 'File uploaded', replace(initcap(replace(p_kind, '_', ' ')), 'Pan', 'PAN'));
end $$;

-- 5. Agent: send the payment to accounts -------------------------------------
create function public.submit_onboarding_payment(p_case uuid, p_service text, p_months integer, p_amount numeric, p_mode text, p_utr text, p_date date)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.onboarding_cases%rowtype; ref text := upper(regexp_replace(coalesce(p_utr, ''), '\s', '', 'g'));
begin
  c := public.onboarding_lock(p_case, 'PAYMENT', true);
  if btrim(coalesce(p_service, '')) = '' then raise exception 'Choose the service.'; end if;
  if p_months is null or p_months not between 1 and 36 then raise exception 'Choose a tenure from 1 to 36 months.'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Enter the amount paid.'; end if;
  if btrim(coalesce(p_mode, '')) = '' then raise exception 'Choose how the client paid.'; end if;
  if ref !~ '^[A-Z0-9/-]{6,40}$' then raise exception 'Enter the UTR or payment reference number.'; end if;
  if p_date is null or p_date > (now() at time zone 'Asia/Kolkata')::date then raise exception 'Enter a payment date that is not in the future.'; end if;
  if not exists (select 1 from public.onboarding_documents where case_id = c.id and kind = 'PAYMENT_PROOF' and current) then
    raise exception 'Upload the payment screenshot or receipt.'; end if;
  if exists (select 1 from public.onboarding_cases where upper(utr) = ref and id <> c.id and stage <> 'REJECTED')
    or exists (select 1 from public.confirmed_payments where upper("utrNumber") = ref) then
    raise exception 'This UTR has already been used for another payment.'; end if;
  update public.onboarding_cases set stage = 'PAYMENT_REVIEW', service_name = btrim(p_service), tenure_months = p_months, amount = p_amount,
    payment_mode = btrim(p_mode), utr = ref, payment_date = p_date, return_note = null, updated_at = now() where id = c.id;
  perform public.onboarding_log(c.id, 'Payment sent to accounts');
end $$;

create function public.onboarding_invoice(c public.onboarding_cases)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', 'invoice-' || c.id, 'invoiceNo', 'ST-' || upper(left(c.id::text, 8)), 'products', c.service_name,
    'startDate', c.start_date, 'endDate', c.end_date, 'approveDate', (c.payment_verified_at at time zone 'Asia/Kolkata')::date,
    'paidAmt', c.amount, 'status', 'Active', 'isHold', false, 'paymentMode', c.payment_mode, 'paymentDate', c.payment_date);
$$;

-- 6. Accounts: check the payment ---------------------------------------------
create function public.review_onboarding_payment(p_case uuid, p_decision text, p_note text default '')
returns void language plpgsql security definer set search_path = '' as $$
declare c public.onboarding_cases%rowtype; prior public.onboarding_cases%rowtype; who text := public.onboarding_actor_name(); begins date;
begin
  if not public.has_role(array['super_admin','admin','finance']::public.app_role[]) then
    raise exception 'Only accounts can check payments.' using errcode = '42501'; end if;
  c := public.onboarding_lock(p_case, 'PAYMENT_REVIEW', false);
  if p_decision is null or p_decision not in ('VERIFY','RETURN','REJECT') then raise exception 'Choose verify, send back or reject.'; end if;
  if p_decision <> 'VERIFY' then
    if btrim(coalesce(p_note, '')) = '' then raise exception 'Tell the agent what is wrong with the payment.'; end if;
    update public.onboarding_cases set stage = case p_decision when 'RETURN' then 'PAYMENT' else 'REJECTED' end,
      return_note = btrim(p_note), updated_at = now() where id = c.id;
    perform public.onboarding_log(c.id, case p_decision when 'RETURN' then 'Payment sent back' else 'Payment rejected' end, p_note);
    return;
  end if;

  update public.onboarding_cases set stage = 'DOCUMENTS', return_note = null, payment_verified_by = who, payment_verified_at = now(), updated_at = now()
    where id = c.id returning * into c;
  insert into public.confirmed_payments(id, "ownerName", "clientName", mobile, amount, status, description, "clientStatus", date, "invoiceCreated",
      "utrNumber", "verifiedBy", "verifiedById", "verifiedDate", "servicePackage", "leadId")
    values ('onboarding-' || c.id, c.owner_name, c.client_name, c.phone, c.amount, 'Approved', coalesce(p_note, ''), case when c.source = 'RENEWAL' then 'Renewal' else 'Onboarding' end,
      c.payment_date::text, true, c.utr, who, coalesce(public.current_employee_id(), ''), now()::text, c.service_name, coalesce(c.lead_id, ''));
  perform public.onboarding_log(c.id, 'Payment verified');

  if c.source = 'RENEWAL' then
    select * into prior from public.onboarding_cases where id = c.renewal_of for update;
    begins := greatest(coalesce(prior.end_date, current_date), (now() at time zone 'Asia/Kolkata')::date);
    update public.onboarding_cases set stage = 'ACTIVE', client_id = prior.client_id, start_date = begins,
      end_date = (begins + make_interval(months => c.tenure_months))::date, updated_at = now() where id = c.id returning * into c;
    update public.crm_clients set data = data || jsonb_build_object('serviceName', c.service_name, 'endDate', c.end_date,
        'invoices', coalesce(data -> 'invoices', '[]'::jsonb) || jsonb_build_array(public.onboarding_invoice(c))), version = version + 1, updated = now()
      where id = c.client_id;
    if not found then raise exception 'The client record for this renewal was not found.'; end if;
    perform public.onboarding_log(c.id, 'Subscription renewed', 'Until ' || to_char(c.end_date, 'DD Mon YYYY'));
  end if;
end $$;

-- 7. Agent: save the details read from the documents -------------------------
create function public.save_onboarding_details(p_case uuid, p_details jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.onboarding_cases%rowtype; n public.onboarding_cases%rowtype; d jsonb := coalesce(p_details, '{}'::jsonb); changed text := '';
  g text; birth date;
begin
  c := public.onboarding_lock(p_case, 'DOCUMENTS', true);
  n := c;
  foreach g in array array['client_name','father_name','address','bank_name','email','city','state','pan','aadhaar_last4','account_last4','ifsc'] loop
    if d ? g and length(d ->> g) > 500 then raise exception 'One of the details is too long.'; end if;
  end loop;
  n.client_name := coalesce(nullif(btrim(d ->> 'client_name'), ''), c.client_name);
  n.father_name := btrim(coalesce(d ->> 'father_name', c.father_name));
  n.address := btrim(coalesce(d ->> 'address', c.address));
  n.bank_name := btrim(coalesce(d ->> 'bank_name', c.bank_name));
  n.email := btrim(coalesce(d ->> 'email', c.email));
  n.city := btrim(coalesce(d ->> 'city', c.city));
  n.state := btrim(coalesce(d ->> 'state', c.state));
  n.pan := nullif(upper(regexp_replace(coalesce(d ->> 'pan', c.pan, ''), '\s', '', 'g')), '');
  n.aadhaar_last4 := nullif(btrim(coalesce(d ->> 'aadhaar_last4', c.aadhaar_last4, '')), '');
  n.account_last4 := nullif(btrim(coalesce(d ->> 'account_last4', c.account_last4, '')), '');
  n.ifsc := nullif(upper(btrim(coalesce(d ->> 'ifsc', c.ifsc, ''))), '');
  if d ? 'dob' then
    begin birth := nullif(d ->> 'dob', '')::date; exception when others then raise exception 'Enter a valid date of birth.'; end;
    n.dob := birth;
  end if;
  if n.pan is not null and n.pan !~ '^[A-Z]{5}[0-9]{4}[A-Z]$' then raise exception 'The PAN should look like ABCDE1234F.'; end if;
  if n.aadhaar_last4 is not null and n.aadhaar_last4 !~ '^[0-9]{4}$' then raise exception 'Enter only the last 4 digits of the Aadhaar number.'; end if;
  if n.account_last4 is not null and n.account_last4 !~ '^[0-9]{4}$' then raise exception 'Enter only the last 4 digits of the bank account.'; end if;
  if n.ifsc is not null and n.ifsc !~ '^[A-Z]{4}0[A-Z0-9]{6}$' then raise exception 'The IFSC should look like HDFC0001234.'; end if;
  if n.client_name is distinct from c.client_name then changed := format('Name changed from %s to %s', c.client_name, n.client_name); end if;
  update public.onboarding_cases set client_name = n.client_name, father_name = n.father_name, address = n.address, bank_name = n.bank_name,
    email = n.email, city = n.city, state = n.state, pan = n.pan, aadhaar_last4 = n.aadhaar_last4, account_last4 = n.account_last4,
    ifsc = n.ifsc, dob = n.dob, updated_at = now() where id = c.id;
  perform public.onboarding_log(c.id, 'Details saved', changed);
end $$;

-- 8. Agent: send to the manager ----------------------------------------------
create function public.submit_onboarding_case(p_case uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.onboarding_cases%rowtype; missing text[];
begin
  c := public.onboarding_lock(p_case, 'DOCUMENTS', true);
  select array_agg(label) into missing from (values ('PAN','PAN card'),('AADHAAR_FRONT','Aadhaar front'),('AADHAAR_BACK','Aadhaar back'),('BANK_PROOF','Bank proof')) need(kind, label)
    where not exists (select 1 from public.onboarding_documents x where x.case_id = c.id and x.kind = need.kind and x.current);
  if missing is not null then raise exception 'Still to upload: %.', array_to_string(missing, ', '); end if;
  missing := array_remove(array[case when c.pan is null then 'PAN' end, case when c.aadhaar_last4 is null then 'Aadhaar last 4 digits' end,
    case when c.dob is null then 'date of birth' end, case when c.address = '' then 'address' end,
    case when c.account_last4 is null then 'bank account last 4 digits' end, case when c.ifsc is null then 'IFSC' end], null);
  if cardinality(missing) > 0 then raise exception 'Still to fill in: %.', array_to_string(missing, ', '); end if;
  if c.dob > (current_date - interval '18 years') then raise exception 'The client must be at least 18 years old.'; end if;
  if exists (select 1 from public.onboarding_cases o where o.pan = c.pan and o.phone_key <> c.phone_key and o.stage <> 'REJECTED') then
    raise exception 'This PAN is already used by another client.'; end if;
  update public.onboarding_cases set stage = 'MANAGER_REVIEW', return_note = null, updated_at = now() where id = c.id;
  perform public.onboarding_log(c.id, 'Sent to the manager');
end $$;

-- 9. Manager: check KYC and KRA, then activate -------------------------------
create function public.review_onboarding_case(p_case uuid, p_decision text, p_kyc_ok boolean, p_kra_status text, p_kra_reference text, p_note text default '')
returns void language plpgsql security definer set search_path = '' as $$
declare c public.onboarding_cases%rowtype; who text := public.onboarding_actor_name(); today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if not public.has_role(array['super_admin','admin','manager']::public.app_role[]) then
    raise exception 'Only a manager can check KYC.' using errcode = '42501'; end if;
  c := public.onboarding_lock(p_case, 'MANAGER_REVIEW', false);
  if p_decision is null or p_decision not in ('APPROVE','RETURN','REJECT') then raise exception 'Choose approve, send back or reject.'; end if;
  if p_decision <> 'APPROVE' then
    if btrim(coalesce(p_note, '')) = '' then raise exception 'Tell the agent what needs to change.'; end if;
    update public.onboarding_cases set stage = case p_decision when 'RETURN' then 'DOCUMENTS' else 'REJECTED' end,
      return_note = btrim(p_note), updated_at = now() where id = c.id;
    perform public.onboarding_log(c.id, case p_decision when 'RETURN' then 'Sent back by the manager' else 'Rejected by the manager' end, p_note);
    return;
  end if;
  if p_kyc_ok is distinct from true then raise exception 'Confirm that the documents match the client''s details.'; end if;
  if coalesce(p_kra_status, '') not in ('Validated','Registered') then
    raise exception 'The client can be activated only when the KRA status is Validated or Registered.'; end if;
  if btrim(coalesce(p_kra_reference, '')) = '' then raise exception 'Enter the KRA name or reference you checked.'; end if;

  update public.onboarding_cases set stage = 'ACTIVE', kra_status = p_kra_status, kra_reference = left(btrim(p_kra_reference), 200), reviewed_by = who,
    reviewed_at = now(), return_note = null, start_date = today, end_date = (today + make_interval(months => c.tenure_months))::date,
    client_id = 'portal-client-' || c.id, updated_at = now() where id = c.id returning * into c;
  insert into public.kyc_records(id, "customerName", "panNumber", "aadhaarNumber", phone, email, "bankName", "accountNumber", "ifscCode", status,
      "submittedAt", "approvedAt", "assignedAdvisor", "verifiedBy", "kraStatus", "originalDocsVerified")
    values ('kyc-' || c.id, c.client_name, c.pan, 'XXXXXXXX' || c.aadhaar_last4, c.phone, c.email, c.bank_name, 'XXXX' || c.account_last4, c.ifsc, 'Approved',
      c.created_at::text, now()::text, c.owner_name, who, c.kra_status, true);
  insert into public.crm_clients(id, "leadId", "ownerId", phone, "emailKey", data)
    values (c.client_id, coalesce(c.lead_id, ''), c.owner_id, c.phone, lower(c.email), jsonb_build_object(
      'id', c.client_id, 'clientCode', 'L-' || upper(left(c.id::text, 8)), 'ownerName', c.owner_name, 'generatorName', c.owner_name,
      'clientName', c.client_name, 'mobile', c.phone, 'email', c.email, 'panNo', left(c.pan, 2) || 'XXXXX' || right(c.pan, 3), 'dob', c.dob,
      'state', c.state, 'city', c.city, 'address', c.address, 'response', 'CLOSED WON',
      'leadSource', case when c.source = 'SELF' then 'Self-sourced' else 'Lead' end, 'description', '', 'tabCategory', 'clients',
      'serviceName', c.service_name, 'startDate', c.start_date, 'endDate', c.end_date, 'notesHistory', '[]'::jsonb, 'freeTrials', '[]'::jsonb,
      'invoices', jsonb_build_array(public.onboarding_invoice(c)),
      'kycData', jsonb_build_object('fullName', c.client_name, 'mobile', c.phone, 'email', c.email, 'panNo', left(c.pan, 2) || 'XXXXX' || right(c.pan, 3),
        'formType', 'Individual', 'status', 'Approved', 'originalDocsVerified', true)));
  if c.lead_id is not null then update public.leads set status = 'Converted', "kycStatus" = 'Approved' where id = c.lead_id; end if;
  perform public.onboarding_log(c.id, 'Client activated', 'KRA: ' || c.kra_status);
end $$;

-- 10. Agent: renew an active client ------------------------------------------
create function public.start_renewal(p_case uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare c public.onboarding_cases%rowtype; last public.onboarding_cases%rowtype; new_id uuid;
begin
  c := public.onboarding_lock(p_case, 'ACTIVE', true);
  if exists (select 1 from public.onboarding_cases where phone_key = c.phone_key and stage not in ('ACTIVE','REJECTED')) then
    raise exception 'A renewal is already in progress for this client.'; end if;
  select * into last from public.onboarding_cases where client_id = c.client_id and stage = 'ACTIVE' order by end_date desc limit 1;
  insert into public.onboarding_cases(source, stage, lead_id, renewal_of, owner_id, owner_name, client_name, phone, phone_key, email, city, state, service_name)
    values ('RENEWAL', 'PAYMENT', c.lead_id, last.id, c.owner_id, c.owner_name, c.client_name, c.phone, c.phone_key, c.email, c.city, c.state, last.service_name)
    returning id into new_id;
  perform public.onboarding_log(new_id, 'Renewal started');
  return new_id;
end $$;

do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in
    ('can_view_onboarding','can_read_onboarding_file','can_add_onboarding_file','onboarding_actor','onboarding_actor_name','onboarding_log','onboarding_lock',
     'onboarding_invoice','start_onboarding','add_new_client','review_new_client','add_onboarding_document','submit_onboarding_payment','review_onboarding_payment',
     'save_onboarding_details','submit_onboarding_case','review_onboarding_case','start_renewal') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in
    ('can_view_onboarding','can_read_onboarding_file','can_add_onboarding_file','start_onboarding','add_new_client','review_new_client','add_onboarding_document',
     'submit_onboarding_payment','review_onboarding_payment','save_onboarding_details','submit_onboarding_case','review_onboarding_case','start_renewal') loop
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
notify pgrst, 'reload schema';
commit;
