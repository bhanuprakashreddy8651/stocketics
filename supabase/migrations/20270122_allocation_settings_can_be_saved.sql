-- Supabase refuses an update that does not say which rows it changes, so these settings could not be saved.
begin;
do $$ declare src text := pg_get_functiondef('public.save_allocation(boolean,integer,integer,integer,boolean)'::regprocedure); fixed text;
begin
  fixed := regexp_replace(src, '(update public\.auto_assign_settings set [^;]*);', '\1 where id;');
  if fixed = src then raise exception 'Unexpected definition of save_allocation'; end if;
  execute fixed;
end $$;
notify pgrst, 'reload schema';
commit;
