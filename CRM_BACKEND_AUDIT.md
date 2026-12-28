# Backend and database audit — 1 December 2026

## Current result

The approved UI was preserved. All 124 existing component, stylesheet, App, and index-CSS fingerprints match their values at the start of this audit.

The active provider is Supabase. The main portal is connected to the seven portal tables and now also saves client master records in `crm_clients`, using a `portal-client-` storage-ID prefix to avoid mixing records with the separate backend workspace.

**The schema/connectivity work is complete; production readiness still has the integration gaps listed below.** Supabase CLI authentication succeeded and linked the intended `stocketics` project. After a dry run, migration `20261201_portal_compatibility.sql` was applied to the linked production database. CLI migration history confirms local and remote versions match. Existing data-access policies were not widened or changed.

## Live database verification

Using the same configured public key as the browser, synthetic records passed create, update, read-back, and exact-ID cleanup checks in:

| Collection | Live CRUD result | Full portal schema |
| --- | --- | --- |
| Employees | Passed | Compatible |
| Leave requests | Passed | Compatible |
| Attendance | Passed, including timing fields | Compatible |
| Leads | Passed, including workflow fields | Compatible |
| Payments | Passed, including verification fields | Compatible |
| KYC records | Passed, including metadata fields | Compatible |
| Call logs | Passed, including recording metadata | Compatible |
| Client master | Passed, including version-checked update | Uses existing JSON data and version columns |

All test rows used generated `connection-probe-…` IDs. Every cleanup was verified with a separate read. No existing customer rows were edited, removed, or seeded. Initial portal reads returned zero visible rows for the configured public key.

The final full diagnostic passed all schema, extended-field write, read-back, cleanup, and realtime checks. All 24 expected INSERT/UPDATE/DELETE events across the eight collections were received through the application subscription helper. The initial realtime test exposed a readiness race and deletion-before-delivery timing in the test. The helper now exposes the database listener readiness signal, the test waits for each event before the next mutation, and the app reconciles data when the listener becomes ready or reconnects. See [Supabase realtime troubleshooting](https://supabase.com/kb/troubleshooting/realtime-postgres-changes-troubleshooting) for the listener-readiness distinction.

## Changes implemented

- Routed intentional changes to employees, leave, attendance, leads, KYC, call logs, payments, and clients through shared collection persistence. Previously, many setters changed browser state without a database write.
- Separated database hydration/realtime updates from user mutations, preventing feedback loops and automatic upload of bundled demonstration records.
- Serialized collection writes, preserved edits made while a request is in flight, and sent field patches for updates instead of replacing unrelated server fields.
- Rebased unsaved fields on refreshed server rows. A pending update to a remotely deleted record does not become an accidental insert.
- Retained failed mutations in memory for retry on reconnection or window focus. A browser departure warning protects pending saves. Pending changes are not a durable offline queue; discarding the page can discard them.
- Added database-confirmed save notifications and actionable failures using the existing toast UI.
- Added UUID-based employee, leave, call-log, and payment IDs, replacing short timestamp or collection-length IDs.
- Mapped portal KYC field names to the existing database column names and supplied safe document/array defaults for rendering.
- Converted call recording duration strings to database seconds and back.
- Rejected unsupported payload fields explicitly instead of silently losing them.
- Bounded HTTP requests and retried transient read failures once. Writes are not blindly retried after an ambiguous network failure; creation uses stable IDs for safe explicit retries.
- Validated Supabase configuration and rejected server-secret/service-role keys in the browser client configuration.
- Added startup schema checks and subscription-status handling. Supabase subscriptions now cover all eight persisted collections; publication changes are in the migration.
- Removed a cache/database hydration race and protected common cache reads from malformed JSON and cache writes from storage failures.
- Connected clock-in/out and breaks to attendance records, with IST dates and persisted work/break timestamps. Worked time excludes completed and current breaks.
- Prevented repeated payment approvals from adding duplicate invoices/subscriptions. Approval now requires a real transaction reference, valid amount/phone, and recorded email/PAN; the code no longer fabricates transaction references or PAN/contact details in that path.

## Applied database migration and repeatable checks

The migration was applied using `supabase db push --remote --skip-vault --yes` after confirming the dry run contained only the intended migration. It is transactional and repeatable, adds missing columns, and extends the existing realtime publication. It does not delete rows or widen access policies. Do not rerun the older testing schema as a production security fix. CLI cache files are excluded from Git.

Final verification commands:

```powershell
npm run test:database
npm run check:database -- --write --full --realtime
npm run build
```

The read-only diagnostic is `npm run check:database`. `--write` tests synthetic records with verified cleanup; `--full` includes fields supplied by the migration. Node 20 requires the WebSocket flag included in the npm diagnostic script.

The migration follows Supabase's requirement to publish tables used by Postgres Changes. See [Supabase Postgres Changes documentation](https://supabase.com/docs/guides/realtime/postgres-changes).

## Remaining integration gaps

These were found in the code and are not resolved by a database connectivity check:

1. **Authentication and authorization:** login still uses the portal's local/demo role credentials. A role chosen in the browser is not server authentication. The legacy SQL includes permissive testing policies; the configured anonymous key successfully modified synthetic records without a user session. Supabase Auth and server-enforced role policies must be configured before real employee, payment, or KYC data is used. Real user/role provisioning is required; demo credentials were not turned into real accounts.
2. **Local-only domains:** master configuration, teams/membership, coaching, standups, targets, tasks, announcements, cashback, extended HR attendance, KYC cases/document-review metadata, reminders, and several communications workflows still use local state/storage. Their existing UI messages do not prove a server transaction or delivery.
3. **KYC document bytes:** `src/utils/kycFiles.ts` still saves documents in browser IndexedDB. Cloud KYC records do not make those files available to another device or reviewer. Storage upload/download and authorization need a separate complete integration.
4. **Finance consistency:** payment approval, client updates, and lead conversion are independent writes. The collection queue does not make them one atomic transaction. A server-side authenticated transaction is needed before relying on this as a financial system of record. No live payment approval or regulated transaction was performed during this audit.
5. **Realtime delivery:** INSERT/UPDATE/DELETE delivery has now passed live tests for all eight collections. Listener readiness and reconnect reconciliation are implemented; outages still require reconnecting and reloading authoritative state.
6. **External services:** SMS/email/WhatsApp, market-provider credentials, KRA, biometric sources, and payroll integrations were not certified as working services. Several paths simulate results locally.
7. **Dashboard figures:** the restored UI contains historical/sample KPI and chart values. Those figures are not evidence of database contents. They were preserved in accordance with the instruction to keep the UI unchanged.

## Automated validation

Sixteen regression tests pass, covering hydration without unintended writes, changed-field persistence, creation, concurrent edits, failed-save retry, preserving pending edits through refresh, avoiding unintended deletions, clearing optional values, KYC mapping/masking, duration conversion, unsupported fields, malformed caches, remote-field rebasing, remote deletion conflicts, IST attendance/break calculations, and migration field coverage.

Targeted lint for the new API, persistence, and utility modules passes without warnings. The production build passes; existing bundle-size/dynamic-import warnings remain. The restored portal login/dashboard smoke test passed after the migration, with no captured browser console errors or warnings. The UI fingerprints remain unchanged.
