-- The new role is added on its own, because PostgreSQL cannot use a new value in the update that adds it.
begin;
alter type public.app_role add value if not exists 'senior_team_lead' after 'manager';
commit;
