-- The dashboard counts checked the person's role again for every lead, which took up to 8 seconds
-- with 10,000 leads. Checking once gives the same numbers.
begin;
do $$ declare src text := pg_get_functiondef('public.desk_counts()'::regprocedure);
  old_rule text := $q$(public.acts_as('admin') or "assignedToId" = any(staff) or (public.acts_as('manager') and coalesce("assignedToId", '') = ''))$q$;
begin
  if position(old_rule in src) = 0 then raise exception 'Unexpected definition of desk_counts'; end if;
  execute replace(src, old_rule, $q$((select public.acts_as('admin')) or "assignedToId" = any(staff) or ((select public.acts_as('manager')) and coalesce("assignedToId", '') = ''))$q$);
end $$;
commit;
