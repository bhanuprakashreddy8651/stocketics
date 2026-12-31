-- Tables left by an earlier CRM. No screen, function or other table uses them.
begin;
do $$ declare t text; n bigint; begin
  foreach t in array string_to_array('crm_activity crm_assignments crm_audit crm_documents crm_followups crm_imports crm_kra_events crm_kra_profiles crm_kra_snapshots crm_leads crm_notifications crm_requests crm_settings crm_users recruitment_candidates', ' ') loop
    continue when to_regclass('public.' || t) is null or t = 'crm_users';
    execute format('select count(*) from public.%I', t) into n;
    if n > 0 then raise exception '% has % rows. Nothing was deleted.', t, n; end if;
  end loop;
end $$;
drop table if exists public.crm_activity;
drop table if exists public.crm_assignments;
drop table if exists public.crm_audit;
drop table if exists public.crm_documents;
drop table if exists public.crm_followups;
drop table if exists public.crm_imports;
drop table if exists public.crm_kra_events;
drop table if exists public.crm_kra_profiles;
drop table if exists public.crm_kra_snapshots;
drop table if exists public.crm_leads;
drop table if exists public.crm_notifications;
drop table if exists public.crm_requests;
drop table if exists public.crm_settings;
drop table if exists public.crm_users;
drop table if exists public.recruitment_candidates;
notify pgrst, 'reload schema';
commit;
