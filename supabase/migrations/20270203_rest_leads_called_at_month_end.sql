-- 20270202 skipped "Not interested" leads last called on the 29th, 30th or 31st. They rest 30 days like the others.
begin;
insert into public.lead_rest(lead_id, refusals, rest_until) select id, 1, left("lastContactDate", 10)::date + 30 from public.leads
  where crm_status = 'Not interested' and id not like 'lead-pool-gen-%' and left(coalesce("lastContactDate", ''), 10) ~ '^20\d\d-(0[13-9]|1[0-2])-(29|30|31)$'
  on conflict (lead_id) do nothing;
commit;
