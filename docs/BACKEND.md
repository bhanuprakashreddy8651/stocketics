# Stocketics backend

> Updated 1 January 2027: live has migrations up to `20270122`. Sections 2 to 5 were written before `20270110` to `20270122` and have not been fully revised. Known changes: the Compliance role is retired (Finance does its work), `senior_team_lead` was added, `client_360` was replaced by `find_clients` and `open_client`, and `save_team` by `save_staff_team`. Always check the latest definition in `supabase/migrations/`.

Written 29 December 2026 from the code in this repository. Nothing here was checked against the live database.

**The backend already exists.** It is Supabase: Postgres with row level security (RLS), SQL functions, private storage, Auth and one Edge Function. "Building the backend" means hardening and extending this, not writing a second server.

Related files: [DEBUG_LOG.md](DEBUG_LOG.md) (bugs and lessons) and `.claude/skills/stocketics-backend/SKILL.md` (how to make a change). Business requirements and questions for the client are in [CRM_REDESIGN_REPORT.md](CRM_REDESIGN_REPORT.md).

## 1. Architecture

```text
React app (src/app) ──► supabase-js with the public anon key
   ├─ Auth: invitation only, email and password
   ├─ rpc(...)  : SQL functions that check role, step and reason  ← all new writes go here
   ├─ from(...) : reads under RLS, plus a few direct writes
   ├─ Storage   : private bucket client-documents (PDF/JPG/PNG, 5 MB)
   └─ Edge Function people-invite (holds the service-role key)
```

| Part | Where |
|---|---|
| Database changes | `supabase/migrations/` (applied in file name order) |
| Invitations | `supabase/functions/people-invite/` |
| Frontend data helpers (`call`, `list`, `table`, `check`) | `src/app/core.tsx` |
| Sign-in and role | `src/app/session.ts` |
| Menu per role | `src/app/nav.ts` |
| Onboarding and other wrappers | `src/api/`, `src/onboarding/` |

The live database has migrations up to `20270122` (checked 1 January 2027). **`20270123_close_direct_table_writes.sql` and `20270124_follow_up_dates_and_invoice_numbers.sql` are in the repository and have not been applied to live.**

## 2. Roles

`super_admin`, `admin`, `manager`, `team_lead`, `employee` (BDE/RM), `finance`, `compliance`, `research`, `hr`. `senior_hr` counts as `hr`. `support` exists in the enum and has no screens.

| Helper | Meaning |
|---|---|
| `acts_as('x', ...)` | Caller is active and has one of these roles, **or is super_admin**. Use in new code |
| `require_role(message, 'x', ...)` | Same, raising `42501` |
| `has_role(array[...])` | Older helper. Does **not** include super_admin unless listed |
| `visible_staff()` | Employees whose work the caller may see |
| `current_employee_id()`, `portal_access_active()` | Caller's employee record; account not disabled |

## 3. Tables

| Domain | Tables |
|---|---|
| Identity | `profiles`, `user_roles`, `teams`, `team_members`, `audit_logs` (append only) |
| Leads and calls | `leads`, `lead_events`, `lead_requests`, `lead_upload_batches`, `call_logs`, `auto_assign_settings`, `agent_lead_settings` |
| Orders | `onboarding_cases`, `onboarding_documents`, `onboarding_events`, `terms_versions`, `plans`, `confirmed_payments`, `kyc_records`, `crm_clients` |
| Research and complaints | `research_calls`, `market_notes`, `complaints`, `call_audits` (switched off) |
| HR | `employees`, `attendance`, `leaves`, `payroll_items`, `exits`, `recruitment_candidates` |
| Other | `client_search_events` |

`leads.crm_status` is a generated column (from `status`, `response`, `isDND`) with the values New, Call back, Interested, Follow-up, Not reachable, Not interested, Invalid, Do not call, Payment pending and Converted. Do not write to it.

## 4. Order flow

| Stage (`onboarding_cases.stage`) | Who acts | Function | Goes to |
|---|---|---|---|
| (lead) | Lead owner | `create_order` | `PAYMENT` |
| (self-sourced client) | Caller | `add_new_client` | `INTAKE_REVIEW` |
| `INTAKE_REVIEW` | Admin | `review_new_client` | `PAYMENT` or `REJECTED` |
| `PAYMENT` | Owner | `add_onboarding_document`, `submit_onboarding_payment` | `PAYMENT_REVIEW` |
| `PAYMENT_REVIEW` | Finance | `review_onboarding_payment` | `DOCUMENTS`; back to `PAYMENT`. Renewals go to `ACTIVATION` or `CONSENT` |
| `DOCUMENTS` | Owner | `save_onboarding_details`, `submit_onboarding_case` | `MANAGER_REVIEW` |
| `MANAGER_REVIEW` | Compliance (the name is historical) | `review_kyc` | `CONSENT`; back to `DOCUMENTS` |
| `CONSENT` | Compliance | `send_terms`, `record_consent` | `ACTIVATION` |
| `ACTIVATION` | Admin | `send_invoice`, then `activate_subscription` | `ACTIVE` |
| `ACTIVE` | Owner | `start_renewal` | new case in `PAYMENT` |

`cancel_order` (Admin) moves an unpaid order to `REJECTED` and puts its lead back in the calling queue today. Activation requires verified payment, verified KYC, recorded consent and an invoice. Nobody may approve their own client (`onboarding_lock`).

## 5. Functions the app calls

"+SA" (super_admin) applies to every function that uses `acts_as` or `require_role`. "Source" is the migration holding the latest definition: M08 = `20270108_requirement_workflows`, M09 = `20270109`, M06 = `20270106`, M05 = `20270105`, M24 = `20270124` (also `cancel_order` and `onboarding_invoice`).

### Leads and calling

| Function (arguments) | Allowed | Screen | Source |
|---|---|---|---|
| `list_leads()` | By visibility; HR gets none | Leads, Calling | M08 |
| `lead_history(p_lead)` | Anyone who can see the lead | Leads, Calling | M08 |
| `my_queue()` | Own leads | Calling | M08 |
| `top_up_my_leads()` | Employee, team lead | Calling | M06 |
| `record_call(p_lead, p_outcome, p_note, p_follow_up, p_seconds)`. "Not reachable" without a date returns tomorrow at 10:00 | Lead owner | Calling | M24 |
| `create_order(p_lead)` | Lead owner | Calling | M08 |
| `add_lead(p_name, p_phone, p_language, p_city, p_source)` | Admin, manager | Leads | M08 |
| `check_lead_upload_phones(phones)`, `confirm_lead_upload(...)` | HR, manager, admin | Import | `20261228`, roles widened in M08 |
| `allocation_board()`, `allocate_leads(p_language, p_count, p_team, p_employee)` | Admin, manager, team lead | Allocate, Settings | M08 |
| `run_auto_assign()` | Admin, manager | Allocate | M08 |
| `save_agent_lead_settings(p_employee, p_languages, p_paused)` | Admin, manager | Allocate | M06 |
| `save_allocation(p_enabled, p_threshold, p_batch, p_days, p_team_leads)` | Admin | Settings | M08 |
| `request_leads(p_language, p_count)` | Employee, team lead | Leads | M08 |
| `list_lead_requests()`, `decide_lead_request(p_request, p_approve, p_count, p_reason)` | Decide: admin, manager | Allocate | M08 |

### Orders and compliance

| Function | Allowed | Screen | Source |
|---|---|---|---|
| `list_orders()` | By visibility; KYC fields blanked unless owner or compliance | Orders | M08 |
| Functions in section 4 | See section 4 | Orders | M05, M08 |
| `save_terms(p_version, p_body)` | Admin, compliance | Orders | M08 |
| `list_subscribers()` | Admin, finance, research, compliance, or own/team cases | Orders | M08 |
| `save_complaint(...)`, `update_complaint(...)` | Compliance | Quality | M08 |
| `client_360(p_query)` | Admin, manager, HR. Writes an audit row | Client search | `20270104` |

### Research, HR, admin

| Function | Allowed | Screen | Source |
|---|---|---|---|
| `save_research_call(...)`, `share_research_call(p_id)`, `close_research_call(p_id, p_result, p_exit)` | Research | Research | M09 |
| `add_market_note(p_title, p_body)` | Research | Research | M08 |
| `add_employee(...)` | HR, admin | HR | M08 |
| `set_attendance(...)` | HR | HR | M08 |
| `apply_leave(...)` | Any linked employee | HR | M08 |
| `decide_leave(p_id, p_approve, p_reason)` | HR, manager; not own | HR | M08 |
| `prepare_payroll`, `update_payroll_item`, `send_payroll` | HR | HR | M08 |
| `mark_salary_paid(p_id, p_reference)` | Finance | HR | M08 |
| `start_exit`, `set_exit_step`, `complete_exit` | HR | HR | M08 |
| `save_team(p_id, p_name, p_manager, p_leader)` | Admin | Settings | M08 |
| `people_directory()`, `people_change(...)` | Administrators | Settings | `20261204` |
| `people_invite(...)` | `service_role` only | Edge Function | `20261218` |
| `desk_counts()` | Signed in | App shell | M08, patched by M09 |
| `performance(p_from, p_to)` | Own visible staff | Performance, boards | M08 |
| `activity_log(...)` | Super admin | Activity | M08 |
| `record_auth_login()` | Signed in | Sign-in | `20261202` |

Some older functions are still defined and no current screen calls them, for example `admin_reassign_lead`, `assign_language_leads`, `assign_lead_language_batch`, `assign_lead_request`, `create_staff_team`, `hr_invite_directory` and `auto_assign_overview`. See item P1.3.

### Direct table access from the app

Reads (through `db().from()` or `table()` in `core.tsx`):

| Table | Screen |
|---|---|
| `profiles`, `user_roles` | Sign-in |
| `employees` | HR, staff lists |
| `attendance`, `leaves`, `payroll_items`, `exits` | HR |
| `lead_upload_batches` | Import |
| `plans` | Orders, Settings, Research |
| `terms_versions` | Orders |
| `onboarding_documents`, `onboarding_events` (and `onboarding_cases` in `src/onboarding`) | Orders |
| `complaints` | Quality |
| `research_calls`, `market_notes` | Research |
| `teams` | Settings |

`list()` in `core.tsx` calls a function, not a table: `list_orders`, `list_subscribers`, `list_lead_requests`.

Writes: `plans` (admin, by RLS policy) and `profiles.display_name`. Since `20270123` these are the only direct writes the API allows, apart from `staff_notes` (own notes), `market_symbols` (Research and Manager) and inserts into `client_search_events` (unused by the current app).

## 6. Edge Function `people-invite`

`POST { email, role, employeeId }` with the caller's access token. It validates through `people_invite`, sends the Auth invitation, then links the profile and role.

Secrets: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (both supplied by Supabase) and `CRM_INVITE_REDIRECT_URL` (set by you). Deploy with `supabase functions deploy people-invite --project-ref <ref>`. Never put the service-role key in a `VITE_` variable.

The invited role must match the employee record's saved role. HR can invite employee, team lead and manager (senior HR can also invite HR); finance, compliance and research need an administrator.

## 7. Work still to do

### P1: security and correctness

| # | Item | Done when |
|---|---|---|
| 1.1 | **Apply `20270123` to live** ([BUG-001 and BUG-006](DEBUG_LOG.md)). Written and tested locally | The checks below this table pass, the migration is applied and the app's main flows work |
| 1.2 | Limit who reads full PAN in `kyc_records` ([BUG-002](DEBUG_LOG.md)) | Only the roles the client approves can read it |
| 1.3 | Review the unused older functions and revoke those not needed | Each is revoked or has a written reason to stay |
| 1.4 | Extend the database tests. `scripts/test-permissions.mjs` covers direct writes and the main flows; `scripts/test-workflows.mjs` runs every function the app uses, with only some refusals checked | Allow and deny are checked per role for every function. The redesign report cites 215 checks; that suite is **not in this repository** |
| 1.5 | **Apply `20270124` to live** ([BUG-003, BUG-004 and BUG-005](DEBUG_LOG.md)). Written and tested locally | Applied, and the client has decided what to do with leads already stuck |

Step-by-step manual backup and apply guide: [BACKUP_AND_APPLY.md](BACKUP_AND_APPLY.md).

**Before applying `20270123`:**

1. Take a backup.
2. Every owner returned by this read-only query must have `rolsuper` or `rolbypassrls` true. Otherwise the write functions would be blocked, so do not apply. The local test cannot show this.

   ```sql
   select distinct r.rolname, r.rolsuper, r.rolbypassrls
   from pg_proc p join pg_roles r on r.oid = p.proowner
   where p.pronamespace = 'public'::regnamespace and p.prosecdef;
   ```
3. Confirm the live site is the redesigned app. The older front end writes tables directly and would break, so republishing it is no longer a rollback option.

**After applying:** check on live, read-only, that `anon` and `authenticated` have no write privileges beyond the exceptions in section 5 (a grant made by another role can survive a revoke). Review `profiles` for unexpected `employee_id` values and re-check deactivated accounts.

### P2: gaps from the redesign report

| # | Item | Needs client answer |
|---|---|---|
| G1 | Scheduled top-up and return of leads (for example `pg_cron` calling `auto_assign_internal(null)`), instead of waiting for someone to open the desk | No |
| G2 | Send invoices, terms and research calls, with a delivery record | Channel (question 4) and company invoice details (question 3) |
| G3 | Automatic KRA lookup | Needs a paid provider |
| G4 | Salary deductions calculated from attendance | Rules (question 6) |
| G5 | Old features left out of the new menu | Which to restore (question 8) |

Also open from the report: part payments (question 5), complaint priority and deadline (question 7).

### P3: operations (from the older plans, still not evidenced in the repo)

Backups with a tested restore, a staging Supabase project separate from live, CI running the tests, custom SMTP for invitations, and error monitoring.

## 8. Testing today

| Command | What it really checks |
|---|---|
| `npm test` | 31 tests in four files that run side by side. 8 on field mapping, password links and migration text; 13 build an in-memory Postgres (PGlite) from `schema.sql` and all migrations, then check direct writes and the main flows; 3 (`scripts/test-contract.mjs`) check that every database call in the app names a function, arguments, table and columns that exist and are allowed; 7 (`scripts/test-workflows.mjs`) run most functions the app uses (37 newer ones are still listed as `notYet`) and load each role's screens. All passed on 1 January 2027. Supabase's Auth, Storage and default grants are imitated by `scripts/local-database.mjs`, so it is not a full Supabase |
| `npm run build` | Type check, build, secret scan of `dist/`. Stops if the Supabase address or publishable key is missing |
| `npm run check:database` | Connects to the configured project and covers the older collections only. `--write` creates test rows: never use it on live. After `20270123` its writes are refused |

## 9. Stale documents

These describe PocketBase, `backend/`, `/backend-workspace` or earlier states. Read them as history only: `CRM_DEPLOYMENT.md`, `CRM_IMPLEMENTATION_REPORT.md`, `CRM_BACKEND_AUDIT.md`, `CRM_ANALYSIS_AND_IMPLEMENTATION_PLAN.md`, `CRM_QA_TEST_CASES.md` and `docs/PRODUCTION_PLAN.md`. `DEPLOYMENT.md` is current.
