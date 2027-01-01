# Debug log

Read this before changing the backend. Add an entry for every bug found, and update it when fixed. Never delete entries.

## Never repeat

1. A new table gets RLS, `revoke all`, and only the grants it needs. Writes go through a function, not a table grant.
2. A new `security definer` function sets `search_path = ''`, checks the role itself, and has `revoke all ... from public, anon` before `grant execute ... to authenticated`.
3. Use `acts_as` / `require_role`. `has_role` does not include super_admin.
4. Never edit an applied migration. Never run `supabase/schema.sql` on a real database.
5. Name new migrations after the newest file, even if today's date is earlier.
6. A new enum value goes in its own migration.
7. Before changing a function, find its **latest** definition. Some migrations patch functions with `pg_get_functiondef` and `replace`, so the text in an older file may not be what runs.
8. Never replace an unknown field or failed save silently. Raise an error.
9. Supabase grants every new public table to `anon` and `authenticated` by default. A policy or column grant does not remove that: revoke first, then grant. `scripts/test-permissions.mjs` fails if a table is left open.
10. Every open follow-up status needs a follow-up date, or the lead disappears from the calling queue.
11. The API matches function arguments by name. Renaming or removing one breaks the screens that send it: `scripts/test-contract.mjs` must pass.
12. A mistake inside a database function shows only when it runs. Every function the app calls needs a test that runs it (`scripts/test-workflows.mjs`).
13. Run `git fetch` and compare with `origin/main` before starting work and before numbering a migration. Others publish to live from there.
14. Before removing a table permission, list every direct write in the **newest** app code (`.insert(`, `.update(`, `.delete(`) and keep those.
15. Do not replace a whole function from an old copy. Compare with the newest definition, or patch the one line and stop if it is not found.
16. Check what is live before describing it. The documents said `20270109`; live was already at `20270122`.
17. Never put working logins behind a public, unauthenticated address, even for a demo.
18. Backend work must not change the screens (`src/`, `index.html`, `public/`) unless the user asks for it.
19. Never write passwords, access tokens or keys in files, documents or commits.

## Entry template

```text
### BUG-000 · Short title
Status: Open | Fixed | Won't fix        Severity: High | Medium | Low
Found: YYYY-MM-DD, how                  Fixed: YYYY-MM-DD, migration or commit
Symptom:
Root cause (file:line):
Fix:
Prevention rule:
Regression test:
```

## Fixed in the repository, not yet on the live database

BUG-001 and BUG-003 to BUG-006 were reproduced and then fixed on a local in-memory copy on 29 December 2026. **They stay open on live until `20270123` (BUG-001, BUG-006) and `20270124` (BUG-003 to BUG-005) are applied.** BUG-008 is a build check. BUG-009 was fixed separately on GitHub. On 1 January 2027 a read-only check confirmed that live still has the permissions behind BUG-001 and BUG-006.

### BUG-006 · A user could edit their own profile, including reactivating themselves
Status: Fixed in repo, not on live. Severity: Critical.
Found: 2026-12-29, local test while working on BUG-001. Fixed: 2026-12-29, migration `20270123`.
Symptom: a signed-in user could change `employee_id` on their own profile (the local test cleared it; the policy would also accept another unlinked employee record), and a deactivated user could clear `access_disabled_at` with a session still open.
Root cause: `20261202_identity_foundation.sql:160` revoked `profiles` from `public, anon` only. The column grant on `display_name` did not remove Supabase's default table-wide update, and `profiles_update_self` checks only the row ID.
Fix: revoke all table writes, grant back `update (display_name)` only.
Prevention rule: "Never repeat" 9.
Regression test: `a user cannot change which employee they are or reactivate themselves`.
Check after applying: review `profiles` on live for unexpected `employee_id` values, and re-check deactivated accounts.

### BUG-001 · Signed-in users could write tables directly and skip the function checks
Status: Fixed in repo, not on live. Severity: High.
Found: 2026-12-29, reading the code; reproduced locally. Fixed: 2026-12-29, migration `20270123`.
Symptom: through the API, without the app, a caller could change their own lead's status or Do not call, insert call logs that count in performance, or mark their own attendance Present. A team lead could approve leave. Admin, compliance or manager could edit KYC or client records. Lead requests, employees and teams could also be written directly.
Root cause: `20261203_business_rls.sql:52` and Supabase's default grants gave `authenticated` insert, update and delete; no later migration removed them.
Fix: revoke table writes on every public table and drop the unused write policies. Only `plans` (admin), `profiles.display_name` and `client_search_events` inserts remain direct.
Prevention rule: "Never repeat" 1 and 9.
Regression test: `scripts/test-permissions.mjs`.
Side effect: `npm run check:database -- --write` now fails on these tables, by design. Anything outside this repo that writes tables directly would stop working too.

### BUG-003 · Client record shows a different invoice number from the one issued
Status: Fixed in repo, not on live. Severity: Medium.
Found: 2026-12-29, reading the code; reproduced locally. Fixed: 2026-12-29, migration `20270124`.
Symptom: the order has `ST-000001` style numbers; the invoice list on the client record (shown in client search data) had `ST-` plus the first 8 characters of the case ID.
Root cause: `onboarding_invoice` (`20270105_client_onboarding.sql:263`) built its own number and was not updated when `send_invoice` added `invoice_no`.
Fix: use `c.invoice_no`. Client records activated earlier keep the old number; correcting them is not decided.
Prevention rule: one source for each business number.
Regression test: `lead, call, order and activation still work through the functions`.

### BUG-004 · A cancelled order's lead drops out of the calling queue
Status: Fixed in repo, not on live. Severity: Medium.
Found: 2026-12-29, reading the code; reproduced locally. Fixed: 2026-12-29, migration `20270124`.
Symptom: after `cancel_order`, the lead was "Follow-up" but never appeared in the calling desk queue.
Root cause: `create_order` clears `callbackDate` (`20270108_requirement_workflows.sql:116`); `cancel_order` (line 453) did not set one; `my_queue` (line 79) requires a date for follow-ups.
Fix: `cancel_order` sets the follow-up to today. Leads already stuck are not changed; `BACKUP_AND_APPLY.md` has a query that counts them.
Prevention rule: "Never repeat" 10.
Regression test: `leads come back to the calling queue after a cancelled order or an unanswered call`.

### BUG-005 · "Not reachable" without a date leaves the lead stuck
Status: Fixed in repo, not on live. Severity: Medium.
Found: 2026-12-29, reading the code; reproduced locally. Fixed: 2026-12-29, migration `20270124`.
Symptom: a caller saved "Not reachable" without a next follow-up. The lead never returned to the queue and was not returned to the pool.
Root cause: the date is optional for this outcome (`src/app/screens/Calling.tsx:26`, `record_call` at `20270108_requirement_workflows.sql:93`); `my_queue` needs a date for it (line 79); automatic return only takes `New` leads (line 165).
Fix: `record_call` defaults it to tomorrow at 10:00 India time, and the calling desk says so. The time is our choice; the client has not confirmed a retry rule.
Prevention rule: "Never repeat" 10.
Regression test: same as BUG-004.

### BUG-008 · A build without database settings looked successful
Status: Fixed. Severity: High.
Found: 2026-12-29, no `.env.local` in the project. Fixed: 2026-12-29, `vite.config.ts`.
Symptom: `npm run build` passed, but the site could only say it was not connected to its database.
Root cause: nothing checked `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` at build time.
Fix: the build stops when either is missing, or when a secret key is used.
Prevention rule: a build that cannot work must fail.
Regression test: run `npm run build` without the two values; it must stop.

### BUG-009 · A screen that failed to load left a blank page
Status: Fixed. Severity: Medium.
Found: 2026-12-29, reading the code. Fixed: on GitHub, `src/app/newest.ts` and `ScreenGuard` in `src/app/StocketicsApp.tsx`. Our own duplicate fix was removed.
Symptom: after a new version is published, a tab left open asks for screen files that no longer exist, and the whole app goes blank.
Root cause: screens load on demand and nothing caught a failed load.
Fix: reload once to get the new version; otherwise show a message with a Reload button.
Prevention rule: on-demand code needs a visible failure state.
Regression test: none automated.

### BUG-011 · Two different updates had the same number
Status: Fixed in repo. Severity: High.
Found: 2027-01-01, comparing with GitHub. Fixed: 2027-01-01, renumbered.
Symptom: our `20270110` and `20270111` had the same numbers as two other updates already on live. The migration history would have treated ours as applied, and the security fix could have been skipped.
Root cause: the numbers were chosen from a local copy that was five commits behind GitHub.
Fix: renamed to `20270123` and `20270124`.
Prevention rule: "Never repeat" 13.
Regression test: none automated.

### BUG-012 · The first version of the fixes would have broken newer features
Status: Fixed in repo, never applied to live. Severity: High.
Found: 2027-01-01, before release. Fixed: 2027-01-01, `20270123` and `20270124`.
Symptom: Notepad could not save, the market list could not be changed, and "Do not call" would no longer close other leads with the same number.
Root cause: the fix removed write permissions that newer screens use, and replaced `record_call` with a copy older than `20270120`.
Fix: keep the permissions for `staff_notes` and `market_symbols`, which their policies already limit. Patch `record_call` instead of replacing it.
Prevention rule: "Never repeat" 14 and 15.
Regression test: the notepad, market list and "Do not call" tests in `scripts/test-permissions.mjs`.

## Open

### BUG-010 · Public demo logins on the live site
Status: Open on live. Severity: Critical.
Found: 2027-01-01, reading the code; the setting `CRM_DEMO_LOGINS` exists on live. Which roles it holds was not checked.
Symptom: the `role-login` service gives a working email and password to anyone who asks, without signing in.
Root cause: `supabase/functions/role-login/index.ts` is public by design, for a client demo.
Fix: delete the `CRM_DEMO_LOGINS` secret in Supabase, then change the passwords of those accounts or deactivate them. No code change is needed: the buttons hide themselves.
Prevention rule: "Never repeat" 17.
Regression test: none.

BUG-002 was found by reading the code and has not been reproduced. Confirm it with a test before fixing.

### BUG-002 · Administrators can read full PAN from `kyc_records`
Status: Open. Severity: High.
Symptom: the redesign report says PAN is visible only to the agent, Compliance and Super Admin in the order screens. `admin` can still select `kyc_records.panNumber` through the API.
Root cause: policy `kyc_select_authorized` (`20261203_business_rls.sql:150`) includes `admin`; activation stores the full PAN (`20270108_requirement_workflows.sql:432`).
Fix: confirm the intended roles with the client, then narrow the policy.
Prevention rule: when a new screen restricts a field, check every table that holds a copy of it.
Regression test: `admin` select on `kyc_records` returns no PAN.

### BUG-007 · The migrations cannot build a new database
Status: Open. Severity: Medium.
Found: 2026-12-29, reproduced locally.
Symptom: applying `supabase/migrations/` to an empty database stops at `20261201` with `relation "public.attendance" does not exist`.
Root cause: the base tables are created only in `supabase/schema.sql`, which also opens every table to anonymous users and must not be run on a real database.
Fix: add a safe baseline (tables only, no policies) that runs before `20261201` on new projects.
Prevention rule: a new database must be buildable from the migrations alone.
Regression test: build the local test copy without `schema.sql`.

## Fixed earlier

Taken from the project's own documents; not re-verified.

| ID | Problem | Lesson | Source |
|---|---|---|---|
| H-01 | Anonymous users could write to the database | No `using (true)` policies, no anon grants | `docs/PRODUCTION_PLAN.md`; fixed in `20261203` |
| H-02 | Screens changed browser state without saving | A change is saved only when the database confirms it | `CRM_BACKEND_AUDIT.md` |
| H-03 | Repeated payment approval created duplicate invoices and subscriptions | Lock the row and check the current step before acting | `CRM_BACKEND_AUDIT.md` |
| H-04 | Short timestamp or length-based record IDs | Use UUIDs | `CRM_BACKEND_AUDIT.md` |
| H-05 | Realtime events missed before the listener was ready | Wait for readiness and reload after reconnect | `CRM_BACKEND_AUDIT.md` |
| H-06 | Demo credentials and browser-chosen roles | Roles come from the database only | `docs/PRODUCTION_PLAN.md` |
