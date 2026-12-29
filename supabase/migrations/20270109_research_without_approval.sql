-- Research calls no longer need approval, and carry the script type, timeframe, a second target
-- and the plans that receive them. Call audit is switched off; its table is kept.
begin;
alter table public.research_calls
  add column segment text not null default 'Equity (cash)' check (segment in ('Equity (cash)','Futures','Options','Commodity','Currency')),
  add column timeframe text not null default 'Swing (up to 2 weeks)' check (timeframe in ('Intraday','Swing (up to 2 weeks)','Positional','Long term')),
  add column target2 numeric,
  -- Plan names, as subscriptions store them. Empty means every plan.
  add column plans text[] not null default '{}',
  add constraint research_calls_target2_check check (target2 is null or (side = 'Buy' and target2 > target) or (side = 'Sell' and target2 > 0 and target2 < target));

alter table public.research_calls drop constraint research_calls_status_check;
alter table public.research_calls alter column status set default 'Ready';
update public.research_calls set status = case when shared_at is null then 'Ready' else 'Shared' end where status <> 'Closed';
alter table public.research_calls add constraint research_calls_status_check check (status in ('Ready','Shared','Closed'));

drop function public.review_research_call(uuid, boolean, text);
drop function public.save_research_call(uuid, text, text, numeric, numeric, numeric, text);
create function public.save_research_call(p_id uuid, p_segment text, p_symbol text, p_side text, p_timeframe text, p_entry numeric, p_target numeric, p_target2 numeric, p_stop numeric, p_plans text[], p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare r public.research_calls%rowtype; wanted text[] := coalesce(p_plans, '{}');
begin
  perform public.require_role('Only Research can write research calls.', 'research');
  if p_segment is null or p_segment not in ('Equity (cash)','Futures','Options','Commodity','Currency') then raise exception 'Choose the script type.'; end if;
  if btrim(coalesce(p_symbol, '')) = '' then raise exception 'Enter the script.'; end if;
  if length(btrim(p_symbol)) > 100 then raise exception 'The script name is too long.'; end if;
  if p_timeframe is null or p_timeframe not in ('Intraday','Swing (up to 2 weeks)','Positional','Long term') then raise exception 'Choose the timeframe.'; end if;
  if p_side is null or p_side not in ('Buy','Sell') or p_entry is null or p_target is null or p_stop is null or least(p_entry, p_target, p_stop) <= 0 then raise exception 'Enter Buy or Sell, the entry, target and stop loss.'; end if;
  if p_side = 'Buy' and not (p_stop < p_entry and p_entry < p_target) then raise exception 'For a Buy, the stop loss must be below the entry and the target above it.'; end if;
  if p_side = 'Sell' and not (p_target < p_entry and p_entry < p_stop) then raise exception 'For a Sell, the target must be below the entry and the stop loss above it.'; end if;
  if p_target2 is not null and (p_target2 <= 0 or (p_side = 'Buy' and p_target2 <= p_target) or (p_side = 'Sell' and p_target2 >= p_target)) then raise exception 'Target 2 must be further from the entry than target 1.'; end if;
  if exists (select 1 from unnest(wanted) w where not exists (select 1 from public.plans p where p.name = w)) then raise exception 'One of the chosen plans no longer exists. Choose the plans again.'; end if;
  if p_id is null then
    insert into public.research_calls(segment, symbol, side, timeframe, entry, target, target2, stop_loss, plans, note, author_id, author_name)
      values (p_segment, upper(btrim(p_symbol)), p_side, p_timeframe, p_entry, p_target, p_target2, p_stop, wanted, left(coalesce(p_note, ''), 2000), coalesce(public.current_employee_id(), ''), public.onboarding_actor_name()) returning * into r;
  else
    select * into r from public.research_calls where id = p_id for update;
    if not found or r.status <> 'Ready' then raise exception 'A shared call cannot be edited. Close it and write a new one.'; end if;
    update public.research_calls set segment = p_segment, symbol = upper(btrim(p_symbol)), side = p_side, timeframe = p_timeframe, entry = p_entry, target = p_target, target2 = p_target2,
      stop_loss = p_stop, plans = wanted, note = left(coalesce(p_note, ''), 2000), updated_at = now() where id = p_id;
  end if;
  return r.id;
end $$;

create or replace function public.share_research_call(p_id uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare r public.research_calls%rowtype; n integer;
begin
  perform public.require_role('Only Research can share calls.', 'research');
  select * into r from public.research_calls where id = p_id for update;
  if not found or r.status <> 'Ready' then raise exception 'This call was already shared.'; end if;
  select count(*) into n from public.list_subscribers() s where s.status = 'Active' and (cardinality(r.plans) = 0 or s.plan = any(r.plans));
  if n = 0 then raise exception 'No active subscribers would receive this call yet.'; end if;
  update public.research_calls set status = 'Shared', shared_at = now(), shared_with = n, updated_at = now() where id = p_id;
  return n;
end $$;

create or replace function public.close_research_call(p_id uuid, p_result text, p_exit numeric)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_role('Only Research can close calls.', 'research');
  if p_result is null or p_result not in ('Target hit','Stop loss hit','Closed early') or p_exit is null or p_exit <= 0 then raise exception 'Choose the result and enter the exit price.'; end if;
  update public.research_calls set status = 'Closed', result = p_result, exit_price = p_exit, closed_at = now(), updated_at = now() where id = p_id and status = 'Shared';
  if not found then raise exception 'Only a shared call can be closed.'; end if;
end $$;

-- The menu number now shows Research how many calls are ready to share.
do $$ declare src text := pg_get_functiondef('public.desk_counts()'::regprocedure); begin
  if position($q$public.acts_as('compliance','research') then (select count(*) from public.research_calls where status = 'Pending approval')$q$ in src) = 0 then raise exception 'Unexpected definition of desk_counts'; end if;
  execute replace(src, $q$public.acts_as('compliance','research') then (select count(*) from public.research_calls where status = 'Pending approval')$q$, $q$public.acts_as('research') then (select count(*) from public.research_calls where status = 'Ready')$q$);
end $$;

drop policy research_read on public.research_calls;
create policy research_read on public.research_calls for select to authenticated using (public.acts_as('research'));
revoke all on function public.save_research_call(uuid, text, text, text, text, numeric, numeric, numeric, numeric, text[], text) from public, anon;
grant execute on function public.save_research_call(uuid, text, text, text, text, numeric, numeric, numeric, numeric, text[], text) to authenticated;
revoke all on function public.call_audit_list(boolean) from public, anon, authenticated;
revoke all on function public.audit_call(text, boolean, text) from public, anon, authenticated;
notify pgrst, 'reload schema';
commit;
