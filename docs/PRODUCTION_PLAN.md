# Stocketics CRM Production Plan

**Status: analysis complete; implementation assumptions are explicitly marked.** This is a map of the current repository, not a claim that the current application is production-ready. The original portal is a client-side demo in several areas. The new `/backend-workspace` modules are present in the working tree but the active `src/App.tsx` deliberately does not mount them.

## Repository and route map

| Entry/route | Components and state | Current status |
| --- | --- | --- |
| `/` and `/login` | `src/main.tsx` → `src/App.tsx` → `AppProvider` (`src/state/store.tsx`) → `ConfigProvider` → role dashboard; unauthenticated path renders `LoginPortal` | Login and role selection are local/demo; authenticated state is browser storage. |
| Dashboard tabs | `Sidebar`, `Header`, `HRDashboard`, `ManagerDashboard`, `TeamLeaderDashboard`, `EmployeeDashboard`, `AdminDashboard`; role components select views from local `activeTab` | Many views read shared store; numerous modules own fixture/local component state. |
| `/backend-workspace` | Old `src/crm/*` modules were removed from the current tree; route is not mounted | No active route. Related PocketBase hooks/migrations remain. |
| API | `src/api/pocketbase.ts` selects provider; `src/api/supabase.ts` uses `@supabase/supabase-js`; `databaseRecords.ts` maps fields; `useDatabaseCollection.ts` and `collectionWriter.ts` handle hydration, patches and retry | Browser client uses public anon key. Prior live test proved the legacy permissive policy allowed writes without login. |
| Server/dev | `backend/pb_hooks/*`, `backend/pb_migrations/*`, PocketBase binary/runtime data | Separate backend path; production security and equivalence with portal workflows are not established. |

## Data-flow map

```text
LoginPortal → store.login(role,email,password) → local credential fixture → browser auth flag
Dashboard components → AppContext setters →
  8 collections (employees, leaves, attendance, leads, KYC records, call logs,
  payments, client master) → useDatabaseCollection/CollectionWriter → selected API provider
  other domains → React state and/or localStorage/sessionStorage/IndexedDB
Supabase browser client (URL + anon key) → PostgREST + Realtime → current broad legacy policies
KYC file bytes → browser IndexedDB (stocketics-kyc-files), not cloud object storage
Market and communications components → vendor integration where configured, else mock/sample/local behavior
```

## Authentication, storage, mock and configuration findings

- `src/components/auth/LoginPortal.tsx`, `src/state/store.tsx`, and `src/data/credentials.ts`: role tabs, direct-login buttons, editable credentials and autofill; five hardcoded demo accounts/passwords; role is supplied by the browser; authentication is a session/local-storage boolean. This is not authentication.
- `src/state/store.tsx`: persisted portal business collections, role, authentication, UI preferences, data fixtures, local workflow state, local save/error handling; IndexedDB `ApexCRM` caches leads. Audit found more than eight data groups are local-only. See inventory below.
- `src/state/configContext.tsx`: all master configuration uses `apex_config_*` localStorage keys.
- `src/utils/kycFiles.ts`: KYC document bytes are saved and read from browser IndexedDB; extension/MIME checks are not content sniffing and there is no cross-device authorization.
- `src/components/common/KraDemoPanel.tsx`, `src/utils/sampleKycDocs.ts`, KRA docs and `backend/pb_hooks/kra-*`: mock/demo KRA flow and fictional identities; must never be treated as a real verification.
- `src/services/marketData.ts`, market components: live provider support is conditional; simulated/delayed fallback exists and must be explicitly labeled.
- Communication, payroll, biometric and SMS/email/WhatsApp components include fixture data or simulation. No provider credentials/contracts have been supplied or verified.
- `src/api/supabase.ts` consumes only `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`; the code rejects service-role/secret keys. These public values are necessarily visible in the browser and must not grant business access.
- `.env`, `.env.local`, and `supabase-credentials.txt` exist locally and are ignored/excluded. Never print or copy their values. Their presence warrants key rotation if any credential was committed, shared, or exposed; exposure status is not inferred here.
- `dist/` is generated and ignored. A build-time scan is required for credential patterns and configured server-only values.

## Module inventory

| Module/data domain | Status | Evidence / work needed |
| --- | --- | --- |
| Login, session, role selection | Security risk | Browser credentials and role selection; replace with Supabase Auth and server profile/role lookup. |
| Employees | DB-backed, unsafe authorization | Supabase/PocketBase read/write adapters exist; ownership and role RLS absent. |
| Leave requests | DB-backed, unsafe authorization | CRUD and realtime exist; enforce applicant/approver policy in database. |
| Attendance | DB-backed, unsafe authorization | CRUD and realtime exist; historical rows can currently be changed by browser logic. |
| Leads and assignment | DB-backed, unsafe authorization | CRUD/realtime exists; team/owner scoping not server-enforced. |
| KYC records metadata | DB-backed, unsafe authorization | CRUD/realtime exists; sensitive columns need restricted views/RPCs and policy. |
| KYC case/review lifecycle | Partial/local-only | Separate case state and approvals in store/local fixtures. |
| KYC document bytes | Local-only/security risk | Browser IndexedDB. Needs private R2 API, JWT and ownership checks, audit events, scanning. |
| Call logs | DB-backed, unsafe authorization | CRUD/realtime exists; call recording playback is simulated/local. |
| Payments | DB-backed, security risk | CRUD/realtime exists; decisions/client/lead conversion are not atomic; no trusted finance RPC. |
| Client master | DB-backed, unsafe authorization | `crm_clients` with `portal-client-` prefix and version check; keep prefix, add scoped server authorization. |
| Teams/membership/coaching/standups/targets/tasks | Local-only | Fixtures and store state; normalized tables and RLS needed. |
| Master configuration/products/banks/templates | Local-only | `configContext` localStorage. |
| Announcements/reminders/notifications | Local-only/partial | Store/local component persistence; no shared server authority. |
| Cashback/extended attendance/payroll | Local-only/sample | UI fixtures and local computations; no certified payroll integration. |
| Communications | Simulated/local-only | Message previews/progress and sample reports; no verified delivery adapter. |
| Market data | Partial/simulated | Provider branch with delayed/simulated fallback; must label fallback and proxy provider secrets server-side. |
| KRA verification | Simulated | Demo panel and mock adapter only; no vendor credentials or real verification. |
| Biometric | Simulated/not configured | No verified device/API integration found. |
| Dashboard KPIs/charts | Sample metric | Historical/demo fixtures and static values; replace with scoped aggregates or label sample. |
| PocketBase backend workspace | Partial/separate | Hooks/migrations exist but active portal route is disabled; separate identity/data model. |
| Supabase schema and policies | Security risk | `supabase/schema.sql` is a testing schema granting all to anon/authenticated; do not apply it. |

## Current RLS policies and legacy SQL

Repository SQL search found policy creation only in `supabase/schema.sql`:

- Dynamic `testing_allow_all` on 7 portal tables plus CRM workspace tables: `FOR ALL TO anon, authenticated USING (true) WITH CHECK (true)`.
- `testing_storage_allow_all` on `storage.objects`: `FOR ALL TO anon, authenticated`, scoped only by bucket ID (still permits anonymous access to every object in that bucket).
- The same file creates/seeds `crm_users` with a plaintext testing admin password. This is unsafe legacy testing SQL and must never be rerun.
- No explicit `GRANT ... TO anon` statement was found in repository SQL. Supabase default grants may still exist; inspect actual remote ACLs and `pg_policies` before cutover. The prior audit's live anon-key write test confirms effective anonymous write access on the tested deployment.
- Applied migration `supabase/migrations/20261201_portal_compatibility.sql` is additive schema/realtime compatibility work and does not change policies. Do not edit or reapply old migrations as security fixes.
- Policies were not queried live during this repository analysis. Exact deployed policy inventory remains a required pre-migration step.

## Proposed role/permission matrix (assumption for review)

This is a conservative proposal, not a statement of business approval. Database policies/RPCs will enforce it; hiding UI menus is not authorization.

| Role | Scope and proposed permissions |
| --- | --- |
| `super_admin` | Organization-wide administration, role grants via audited RPC, configuration and security operations; no silent audit mutation. |
| `admin` | Organization operations and employee/lead administration; cannot grant/revoke super_admin. Sensitive financial/KYC actions only if separately assigned `finance`/`compliance`. |
| `hr` | Employee directory and HR records; own/team leave workflows and approvals per policy; no payment or KYC PAN/bank access by default. |
| `manager` | Assigned team leads, work queues, leave decisions within reporting tree; limited client view; no full KYC/bank data by default. |
| `team_lead` | Explicit team membership scope; assigned lead and attendance/call quality views; cannot approve own requests or expand membership. |
| `employee` | Own profile (safe columns), own attendance, own leave requests and assigned leads; no approvals, payments or raw KYC fields. |
| `finance` | Payment review and financial aggregates; minimal identity fields and no KYC document bytes absent separate compliance grant. |
| `compliance` | KYC review and auditable document access; masked PAN/bank display by default; no payment approval unless separately granted. |
| `support` | Operational metadata and troubleshooting only; no customer PAN/bank/documents, payment mutation, or role grants. |

Assumptions: one organization/tenant initially; `employee.auth_user_id` is the trusted identity link; manager/team relations are maintained by authorized HR/admin users. Confirm the proposed matrix before production policy cutover. Until then it is documentation only.

## Implementation sequence and stop conditions

1. Establish non-production Supabase project and disposable role identities. Inventory actual remote grants, policies, table columns, storage buckets, publication and backups read-only.
2. Additive identity/RLS/audit schema; seed no customer data. Remove anon access and force RLS only with matching authenticated policy suite prepared. Run against staging first.
3. Auth UI/service/session guard, invite-only admin provisioning, server role lookup, authenticated collection access, storage/API services and atomic finance RPCs.
4. Negative tests per role plus anon and unauthenticated realtime tests; preserve collection-writer regressions and authenticated realtime CRUD tests. Secret-scan generated bundle.
5. Only after Part 1 suite passes: implement R2 API, containers, host hardening, backup/restore, monitoring, CI/CD and load testing on a separate VPS/staging environment.
6. Production policy application, data migration, DNS cutover and self-hosted Supabase migration remain separate approval gates. No customer rows are changed by this plan.

## External prerequisites and assumptions

- A dedicated non-production Supabase project with Auth enabled, test users, and ability to apply/revert additive migrations.
- Approved role matrix and team/manager ownership semantics.
- Hostinger VPS access, Cloudflare zone/API token with least privilege, DNS/certificate plan, R2 account/buckets/scoped keys, SMTP/Auth email configuration, alert destinations, and approved backup retention/encryption key custody.
- Vendor credentials/API contracts for communications, market data, KRA, biometrics and payroll; otherwise those features remain disabled or clearly simulated.
- Legal/compliance review for PAN/KYC retention, access, data residency, subject requests and incident response.
- No production migration, service provisioning, key rotation, or deploy is authorized by this analysis request.

## Implementation progress — 3 December 2026

- Replaced the browser role/password fixture login with Supabase email/password sign-in, restored sessions, server role lookup, sign-out, password reset/update, and a 30-minute inactivity sign-out. The login is invitation-only; no client signup path exists.
- Removed browser-selected roles and removed the packaged demo credential module. The active login accepts only `super_admin`, `admin`, `hr`, `manager`, `team_lead`, and `employee`; `finance`, `compliance`, and `support` still need first-class UI role handling. `super_admin` currently renders the legacy admin UI.
- Main UI waits for role resolution and database load; offline initial loads show a blocking error. The eight shared collections no longer initialize from local cache/demo fixtures. Failed reads clear those collections. Pending collection writes are reset when the authenticated identity changes.
- Payment decisions/booking, KYC decisions/uploads, and SMS actions are disabled with explicit “Not configured” feedback until atomic finance, KYC review, R2 storage and communication services exist. The old CRM seed script now requires explicit credentials and refuses remote seeding without a non-production marker. The hardcoded testing-admin SQL seed was removed from the retired test schema; its permissive policies remain and that file must never be applied.
- `scripts/check-dist-secrets.mjs` runs after production bundle creation. Build and the 16 existing collection regression tests passed after the auth/cache changes. Targeted lint passed with existing warnings; full lint remains warning-heavy.
- Added `20261202_identity_foundation.sql` and `20261203_business_rls.sql` as unapplied drafts. The second migration denies anonymous access, replaces known broad policies, scopes the eight portal tables, locks unsupported `crm_*` tables, denies direct payment writes, and removes the known public Supabase Storage policy. It has **not** been applied or validated against PostgreSQL. Several controls still require design and negative tests (column-safe employee/KYC/client views, atomic financial RPCs, complete role-specific workflows, login audit source, and all local modules).
- No RLS/authenticated database tests, SQL lint, realtime-under-RLS checks, VPS setup, R2 service, Docker deployment, backup/restore exercise, CI/CD, or 100-user load test has passed. Do not treat the code as production-ready or apply the pending migrations to the linked production database yet.
