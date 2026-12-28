-- ============================================================================
-- Stocketics Apex CRM — Supabase Testing Schema
-- Run this in your Supabase Dashboard -> SQL Editor
-- ============================================================================

-- Enable UUID helper
create extension if not exists pgcrypto;

-- ============================================================================
-- 1. MAIN PORTAL TABLES (used by / via src/api/supabase.ts)
-- ============================================================================

create table if not exists public.employees (
  id text primary key default gen_random_uuid()::text,
  name text not null,
  email text,
  phone text,
  role text,
  department text,
  title text,
  avatar text,
  "joinDate" text,
  status text,
  salary numeric,
  "managerId" text,
  dob text,
  "leaveBalance" jsonb default '{"paid": 12, "sick": 6, "comp": 2}'::jsonb,
  created timestamptz not null default now(),
  updated timestamptz not null default now()
);

create table if not exists public.leaves (
  id text primary key default gen_random_uuid()::text,
  "employeeId" text not null,
  "employeeName" text,
  department text,
  avatar text,
  type text,
  "startDate" text,
  "endDate" text,
  "daysCount" numeric,
  reason text,
  status text default 'Pending',
  "appliedAt" text,
  "approvedBy" text,
  "managerNote" text,
  created timestamptz not null default now(),
  updated timestamptz not null default now()
);

create table if not exists public.attendance (
  id text primary key default gen_random_uuid()::text,
  "employeeId" text not null,
  "employeeName" text,
  avatar text,
  department text,
  date text,
  "punchIn" text,
  "punchOut" text,
  "totalHours" numeric default 0,
  status text,
  "ipAddress" text,
  location text,
  "isOnBreak" boolean default false,
  created timestamptz not null default now(),
  updated timestamptz not null default now()
);

create table if not exists public.leads (
  id text primary key default gen_random_uuid()::text,
  "clientName" text not null,
  phone text,
  email text,
  "serviceType" text,
  "investmentBracket" text,
  status text default 'New Lead',
  "assignedToId" text,
  "assignedToName" text,
  "lastContactDate" text,
  "expectedRevenue" numeric default 0,
  city text,
  source text,
  created timestamptz not null default now(),
  updated timestamptz not null default now()
);

create table if not exists public.confirmed_payments (
  id text primary key default gen_random_uuid()::text,
  "ownerName" text,
  "clientName" text,
  mobile text,
  bank text,
  amount numeric default 0,
  status text,
  reason text,
  description text,
  "clientStatus" text,
  date text,
  "invoiceCreated" boolean default false,
  "invoiceData" jsonb,
  created timestamptz not null default now(),
  updated timestamptz not null default now()
);

create table if not exists public.kyc_records (
  id text primary key default gen_random_uuid()::text,
  "customerName" text,
  "panNumber" text,
  "aadhaarNumber" text,
  "dematClientId" text,
  phone text,
  email text,
  "bankName" text,
  "accountNumber" text,
  "ifscCode" text,
  status text default 'Pending',
  "riskProfile" text,
  "submittedAt" text,
  "approvedAt" text,
  "rejectionReason" text,
  "annualIncome" text,
  "tradingExperience" text,
  "assignedAdvisor" text,
  created timestamptz not null default now(),
  updated timestamptz not null default now()
);

create table if not exists public.call_logs (
  id text primary key default gen_random_uuid()::text,
  "employeeId" text,
  "employeeName" text,
  "employeeAvatar" text,
  "clientName" text,
  "clientPhone" text,
  "clientCity" text,
  "callDirection" text,
  "durationSeconds" numeric default 0,
  timestamp text,
  disposition text,
  "callNotes" text,
  sentiment text,
  "recordingDuration" numeric default 0,
  "managerScore" numeric,
  "managerNote" text,
  created timestamptz not null default now(),
  updated timestamptz not null default now()
);

-- ============================================================================
-- 2. CRM WORKSPACE TABLES (used by /backend-workspace via src/crm/supabaseCrm.ts)
-- ============================================================================

create table if not exists public.crm_users (
  id text primary key default gen_random_uuid()::text,
  email text unique not null,
  password text not null,
  name text not null,
  role text not null check (role in ('admin', 'manager', 'team_leader', 'employee')),
  status text not null default 'Active' check (status in ('Active', 'Inactive', 'On Leave', 'Blocked')),
  "managerId" text default '',
  "teamLeaderId" text default '',
  branch text default '',
  created timestamptz not null default now(),
  updated timestamptz not null default now()
);

-- The old hardcoded plaintext testing admin fixture was removed. This file is
-- a retired test schema with permissive anon policies below; never apply it.

create table if not exists public.crm_leads (
  id text primary key default gen_random_uuid()::text,
  data jsonb not null default '{}'::jsonb,
  "leadId" text default '',
  "ownerId" text default '',
  "teamLeaderId" text default '',
  "managerId" text default '',
  phone text default '',
  "emailKey" text default '',
  version int not null default 1,
  created timestamptz not null default now(),
  updated timestamptz not null default now()
);

create table if not exists public.crm_clients (
  id text primary key default gen_random_uuid()::text,
  data jsonb not null default '{}'::jsonb,
  "leadId" text default '',
  "ownerId" text default '',
  "teamLeaderId" text default '',
  "managerId" text default '',
  phone text default '',
  "emailKey" text default '',
  version int not null default 1,
  created timestamptz not null default now(),
  updated timestamptz not null default now()
);

create table if not exists public.crm_activity (
  id text primary key default gen_random_uuid()::text,
  data jsonb not null default '{}'::jsonb,
  "leadId" text default '',
  "ownerId" text default '',
  "teamLeaderId" text default '',
  "managerId" text default '',
  version int not null default 1,
  created timestamptz not null default now(),
  updated timestamptz not null default now()
);

create table if not exists public.crm_followups (
  id text primary key default gen_random_uuid()::text,
  data jsonb not null default '{}'::jsonb,
  "leadId" text default '',
  "ownerId" text default '',
  "teamLeaderId" text default '',
  "managerId" text default '',
  version int not null default 1,
  created timestamptz not null default now(),
  updated timestamptz not null default now()
);

create table if not exists public.crm_requests (
  id text primary key default gen_random_uuid()::text,
  data jsonb not null default '{}'::jsonb,
  "leadId" text default '',
  "ownerId" text default '',
  "teamLeaderId" text default '',
  "managerId" text default '',
  version int not null default 1,
  created timestamptz not null default now(),
  updated timestamptz not null default now()
);

create table if not exists public.crm_assignments (
  id text primary key default gen_random_uuid()::text,
  data jsonb not null default '{}'::jsonb,
  "leadId" text default '',
  "ownerId" text default '',
  "teamLeaderId" text default '',
  "managerId" text default '',
  version int not null default 1,
  created timestamptz not null default now(),
  updated timestamptz not null default now()
);

create table if not exists public.crm_documents (
  id text primary key default gen_random_uuid()::text,
  data jsonb not null default '{}'::jsonb,
  "leadId" text default '',
  "ownerId" text default '',
  "teamLeaderId" text default '',
  "managerId" text default '',
  file text default '',
  version int not null default 1,
  created timestamptz not null default now(),
  updated timestamptz not null default now()
);

create table if not exists public.crm_notifications (
  id text primary key default gen_random_uuid()::text,
  data jsonb not null default '{}'::jsonb,
  "leadId" text default '',
  "ownerId" text default '',
  "teamLeaderId" text default '',
  "managerId" text default '',
  version int not null default 1,
  created timestamptz not null default now(),
  updated timestamptz not null default now()
);

create table if not exists public.crm_imports (
  id text primary key default gen_random_uuid()::text,
  data jsonb not null default '{}'::jsonb,
  "leadId" text default '',
  "ownerId" text default '',
  "teamLeaderId" text default '',
  "managerId" text default '',
  version int not null default 1,
  created timestamptz not null default now(),
  updated timestamptz not null default now()
);

create table if not exists public.crm_audit (
  id text primary key default gen_random_uuid()::text,
  data jsonb not null default '{}'::jsonb,
  "leadId" text default '',
  "ownerId" text default '',
  "teamLeaderId" text default '',
  "managerId" text default '',
  version int not null default 1,
  created timestamptz not null default now(),
  updated timestamptz not null default now()
);

create table if not exists public.crm_settings (
  id text primary key default gen_random_uuid()::text,
  data jsonb not null default '{}'::jsonb,
  "leadId" text default '',
  "ownerId" text default '',
  "teamLeaderId" text default '',
  "managerId" text default '',
  version int not null default 1,
  created timestamptz not null default now(),
  updated timestamptz not null default now()
);

create table if not exists public.crm_kra_profiles (
  id text primary key default gen_random_uuid()::text,
  "leadId" text unique not null,
  data jsonb not null default '{}'::jsonb,
  version int not null default 1,
  created timestamptz not null default now()
);

create table if not exists public.crm_kra_snapshots (
  id text primary key default gen_random_uuid()::text,
  "leadId" text not null,
  data jsonb not null default '{}'::jsonb,
  version int not null default 1,
  created timestamptz not null default now()
);

create table if not exists public.crm_kra_events (
  id text primary key default gen_random_uuid()::text,
  "leadId" text not null,
  data jsonb not null default '{}'::jsonb,
  version int not null default 1,
  created timestamptz not null default now()
);

-- ============================================================================
-- 3. TESTING RLS POLICIES (Open for anon testing; tighten for production!)
-- ============================================================================

do $$
declare
  tbl text;
  tables text[] := array[
    'employees', 'leaves', 'attendance', 'leads', 'confirmed_payments', 'kyc_records', 'call_logs',
    'crm_users', 'crm_leads', 'crm_clients', 'crm_activity', 'crm_followups', 'crm_requests',
    'crm_assignments', 'crm_documents', 'crm_notifications', 'crm_imports', 'crm_audit', 'crm_settings',
    'crm_kra_profiles', 'crm_kra_snapshots', 'crm_kra_events'
  ];
begin
  foreach tbl in array tables loop
    execute format('alter table public.%I enable row level security;', tbl);
    execute format('drop policy if exists "testing_allow_all" on public.%I;', tbl);
    execute format('create policy "testing_allow_all" on public.%I for all to anon, authenticated using (true) with check (true);', tbl);
  end loop;
end $$;

-- ============================================================================
-- 4. REALTIME PUBLICATION (for Main Portal live sync)
-- ============================================================================
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'leaves') then
    alter publication supabase_realtime add table public.leaves;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'leads') then
    alter publication supabase_realtime add table public.leads;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'attendance') then
    alter publication supabase_realtime add table public.attendance;
  end if;
end $$;

-- ============================================================================
-- 5. STORAGE BUCKET (for CRM KYC document uploads)
-- ============================================================================
insert into storage.buckets (id, name, public)
values ('crm-documents', 'crm-documents', false)
on conflict (id) do nothing;

drop policy if exists "testing_storage_allow_all" on storage.objects;
create policy "testing_storage_allow_all"
on storage.objects for all to anon, authenticated
using (bucket_id = 'crm-documents')
with check (bucket_id = 'crm-documents');
