-- Already in the live database. Rebuilt here from its current state, because the original file is not in this project.
-- Records change only through the database functions, which check the role first.
begin;
drop policy if exists attendance_insert_own on public.attendance;
drop policy if exists attendance_update_hr on public.attendance;
drop policy if exists call_logs_insert_own on public.call_logs;
drop policy if exists call_logs_update_manager on public.call_logs;
drop policy if exists client_pool_hr_create on public.crm_clients;
drop policy if exists client_pool_role_required on public.crm_clients;
drop policy if exists portal_clients_insert_manager on public.crm_clients;
drop policy if exists portal_clients_update_manager on public.crm_clients;
drop policy if exists employees_update_hr on public.employees;
drop policy if exists kyc_insert_authorized on public.kyc_records;
drop policy if exists kyc_update_reviewers on public.kyc_records;
drop policy if exists lead_requests_create on public.lead_requests;
drop policy if exists lead_requests_review on public.lead_requests;
drop policy if exists lead_pool_create on public.leads;
drop policy if exists leads_insert_assigned on public.leads;
drop policy if exists leads_insert_hr_manager_only on public.leads;
drop policy if exists leads_update_scoped on public.leads;
drop policy if exists leaves_insert_own on public.leaves;
drop policy if exists leaves_update_own_pending on public.leaves;
commit;
