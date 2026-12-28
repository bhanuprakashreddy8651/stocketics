-- Portal/database compatibility, 2026-12-01.
-- Additive and safe to run repeatedly. No row deletions, credential changes,
-- policy changes, or widened permissions. Apply in the Supabase SQL editor.
begin;

alter table public.attendance
  add column if not exists "workStartedAt" text,
  add column if not exists "breakStartedAt" text,
  add column if not exists "breakSeconds" numeric default 0;

alter table public.leads
  add column if not exists "teamId" text,
  add column if not exists "teamLeaderId" text,
  add column if not exists "teamLeaderName" text,
  add column if not exists "isTeamPool" boolean default false,
  add column if not exists "assignedById" text,
  add column if not exists "assignedByName" text,
  add column if not exists "assignedAt" text,
  add column if not exists "response" text,
  add column if not exists "callbackDate" text,
  add column if not exists "callbackTime" text,
  add column if not exists "description" text,
  add column if not exists "modifiedToday" boolean default false,
  add column if not exists "disposedToday" boolean default false,
  add column if not exists "disposedAt" text,
  add column if not exists "isDND" boolean default false,
  add column if not exists "leadCode" text,
  add column if not exists "panNumber" text,
  add column if not exists "kycStatus" text,
  add column if not exists "originalDocsVerified" boolean default false,
  add column if not exists "dispositionHistory" jsonb default '[]'::jsonb;

alter table public.confirmed_payments
  add column if not exists "screenshotUrl" text,
  add column if not exists "advisoryCallId" text,
  add column if not exists "profitAmount" numeric,
  add column if not exists "scriptName" text,
  add column if not exists "entryPrice" numeric,
  add column if not exists "exitPrice" numeric,
  add column if not exists "lots" numeric,
  add column if not exists "utrNumber" text,
  add column if not exists "verifiedBy" text,
  add column if not exists "verifiedById" text,
  add column if not exists "verifiedDate" text,
  add column if not exists "servicePackage" text,
  add column if not exists "leadId" text,
  add column if not exists "clientId" text,
  add column if not exists "splitAttribution" jsonb;

alter table public.kyc_records
  add column if not exists "depository" text,
  add column if not exists "verifiedBy" text,
  add column if not exists "documents" jsonb default '{}'::jsonb,
  add column if not exists "originalDocsVerified" boolean default false,
  add column if not exists "employeeOriginalsCheckedAt" text,
  add column if not exists "kraStatus" text,
  add column if not exists "unifiedStatus" text;

alter table public.call_logs
  add column if not exists "hasRecording" boolean default false,
  add column if not exists "keyTopics" jsonb default '[]'::jsonb;

-- Enable all seven portal streams without modifying existing publications.
do $$
declare tbl text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach tbl in array array['employees','leaves','attendance','leads','confirmed_payments','kyc_records','call_logs','crm_clients'] loop
      if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = tbl) then
        execute format('alter publication supabase_realtime add table public.%I', tbl);
      end if;
    end loop;
  end if;
end $$;

notify pgrst, 'reload schema';
commit;
