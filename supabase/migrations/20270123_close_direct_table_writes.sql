-- Browsers change records only through functions. Earlier migrations left direct
-- table writes open, so a signed-in user could skip the checks in those functions,
-- including changing their own profile to undo a deactivation.
-- Reading is unchanged. Deletes no data.
begin;

do $$ declare t record; p record; begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    -- Revoking from the table also removes any column grants; the ones still needed are given back below.
    execute format('revoke insert, update, delete, truncate, references, trigger on public.%I from public, anon, authenticated', t.tablename);
  end loop;
  -- Drop the write policies that no longer have a grant behind them, so that a later
  -- grant cannot silently bring the old access back. "for all" policies also allow
  -- reading, so they stay.
  for p in select tablename, policyname from pg_policies where schemaname = 'public' and cmd in ('INSERT','UPDATE','DELETE')
      and tablename not in ('plans','client_search_events','market_symbols') and not (tablename = 'profiles' and policyname = 'profiles_update_self') loop
    execute format('drop policy %I on public.%I', p.policyname, p.tablename);
  end loop;
end $$;

-- The only direct writes that remain. Row level security still limits who and which rows.
grant insert, update on public.plans to authenticated;
grant update (display_name) on public.profiles to authenticated;
grant insert (employee_id, search_kind) on public.client_search_events to authenticated;
grant insert, delete on public.market_symbols to authenticated;
grant insert, update, delete on public.staff_notes to authenticated;

notify pgrst, 'reload schema';
commit;
