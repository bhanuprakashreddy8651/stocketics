begin;

create or replace function public.assign_lead_language_batch(team uuid, recipient_employee_id text, allocations jsonb, preferred_state text default null)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  allocation record;
  assigned jsonb := '{}'::jsonb;
begin
  if not public.portal_access_active() or not public.has_role(array['hr','manager','team_lead']::public.app_role[]) then
    raise exception 'Your role cannot assign leads.' using errcode = '42501';
  end if;
  if jsonb_typeof(allocations) is distinct from 'array' or jsonb_array_length(allocations) not between 1 and 50 then
    raise exception 'Choose between 1 and 50 languages.';
  end if;
  if exists (select 1 from jsonb_to_recordset(allocations) as r(language text, quantity integer)
      where nullif(btrim(r.language), '') is null or r.quantity is null or r.quantity not between 1 and 5000)
    or (select count(distinct btrim(r.language)) from jsonb_to_recordset(allocations) as r(language text))
      <> jsonb_array_length(allocations) then
    raise exception 'Enter one valid quantity per language.';
  end if;
  -- The existing allocator checks the actor’s team, recipient, and pool for each language.
  for allocation in select btrim(r.language) as language, r.quantity
      from jsonb_to_recordset(allocations) as r(language text, quantity integer) order by btrim(r.language) loop
    assigned := assigned || jsonb_build_object(allocation.language,
      public.assign_language_leads(team, recipient_employee_id, allocation.language, allocation.quantity, preferred_state));
  end loop;
  return assigned;
end;
$$;

revoke all on function public.assign_lead_language_batch(uuid,text,jsonb,text) from public, anon;
grant execute on function public.assign_lead_language_batch(uuid,text,jsonb,text) to authenticated;
notify pgrst, 'reload schema';
commit;
