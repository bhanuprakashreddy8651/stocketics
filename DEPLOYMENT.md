# Stocketics CRM deployment runbook

**Status as of 3 December 2026.** The hosted Stocketics project has the identity, business RLS, and People & Access migrations. The invitation function is active, the first super administrator is assigned, and anonymous requests were denied for all eight CRM tables. Supabase accepted the first invitation for the local CRM login. End-to-end sign-in and inbox delivery still need confirmation. A shared frontend URL and custom SMTP for floor staff have yet to be configured.

## Current deployment gate

The UI requires Supabase Auth and the identity tables. A schema dump and a catalog snapshot of access policies were saved locally before applying the hosted migrations. Verify the shared frontend URL, invite delivery, and authenticated role boundaries before onboarding floor staff.

## People & Access

People & Access works against the Supabase project configured for the CRM. There is no separate staging mode for the screen or invitation function.

1. Confirm the target CRM project's migration history, then apply the identity, business RLS, and People & Access migrations in sequence. Never apply the retired testing schema to a hosted project. Deploy the function with `supabase functions deploy people-invite --project-ref <crm-project-ref>`.
2. Set the Edge Function secret `CRM_INVITE_REDIRECT_URL` to the deployed CRM login URL. Add that exact URL to Supabase Auth redirect settings, configure custom SMTP, and disable public signup. The function uses the project's server-side service key supplied by Supabase.
3. If there is no active administrator, invite the first administrator in Supabase Authentication. From the project's SQL editor, link that verified Auth user ID to a profile and bootstrap its administrator role as shown below. Do this once from a project-owner session, then use People & Access for subsequent assignments.
4. Sign in and open **People & Access** in the admin sidebar. For HR, manager, team leader, or employee accounts, create their employee directory record and verify the database save before inviting or linking the account. The invite link opens the password setup form. If an existing Auth account is linked, the person can sign in or use **Forgot password**.
5. **Change role** replaces all prior roles in a single transaction. **Remove all roles** takes away CRM access. **Deactivate** blocks CRM access while preserving assignments and business records. **Move team** replaces memberships and updates the employee's reporting line. It keeps customer and workflow records with their existing owners. Reassign a managed team before moving its manager elsewhere. Access changes are recorded in `audit_logs` with the administrator's Auth ID.

First administrator bootstrap. Replace the UUID with the verified ID from Authentication → Users. Run as the project database owner.

```sql
begin;
select pg_advisory_xact_lock(417043, 1);
do $$
declare first_admin uuid := '<verified-auth-user-uuid>';
begin
  if exists (select 1 from public.profiles p join public.user_roles r on r.user_id = p.id
      where p.access_disabled_at is null and r.role in ('admin', 'super_admin')) then
    raise exception 'An active administrator already exists';
  end if;
  insert into public.profiles(id, display_name)
    values (first_admin, 'CRM Administrator')
    on conflict (id) do nothing;
  if not exists (select 1 from public.profiles where id = first_admin and access_disabled_at is null) then
    raise exception 'The administrator profile is deactivated';
  end if;
  insert into public.user_roles(user_id, role)
    values (first_admin, 'super_admin') on conflict do nothing;
  insert into public.audit_logs(action, entity_type, entity_id, after_data)
    values ('people.bootstrap_admin', 'profiles', first_admin::text,
      jsonb_build_object('role', 'super_admin', 'source', session_user));
end $$;
commit;
```

The previous provisioning script is retired. Rollback should disable the invitation function and revert the frontend entry point. Keep the access restrictions, role history and audit records in place.
## Configuration and key handling

Browser build variables:

```text
VITE_DB_PROVIDER=supabase
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<publishable-or-anon-key>
```

Server/local-only variables are listed in `.env.example` without values. Service-role credentials, R2 keys, SSH keys, database passwords, encryption keys, and Cloudflare API tokens must stay in the server/CI secret store. The build now scans `dist/` for common private-key, Supabase secret/service-role JWT, AWS key, and known demo credential patterns. Rotate any credential that was committed or disclosed; exposure status must be assessed from repository history and account logs.

## Supabase security rollout (not yet passed)

1. Take and verify a recoverable backup of a disposable staging project.
2. Inspect all deployed tables, grants, policies, storage policies, publication membership, triggers and indexes. Compare the result to `supabase/schema.sql` and `docs/PRODUCTION_PLAN.md` without assuming the old file matches the remote project.
3. Validate `20261202_identity_foundation.sql` and `20261203_business_rls.sql` on staging. Review role grants, employee mappings, `crm_clients` ownership, sensitive-column exposure, audit redaction, all unsupported tables and realtime behavior. The business RLS draft intentionally makes some workflows unavailable, including direct payment writes.
4. Implement and run authenticated tests for anon denial, own-row boundaries, manager team boundaries, payment/finance actions, role escalation, append-only audit, and unauthenticated realtime. Keep existing 16 state regression tests and all 24 realtime event checks passing with authenticated users.
5. Replace the current `scripts/check-database.mjs` collection CRUD assumptions with tests that use real role accounts and the final RPCs. The script now refuses anonymous diagnostics and limits synthetic writes to a project explicitly marked non-production; it still needs role-specific test coverage.
6. Only after every security test passes should an approved production change window be considered. Do not edit or reapply `20261201_portal_compatibility.sql` or run the retired `supabase/schema.sql`.

## VPS target (not provisioned)

Target from the request: Hostinger KVM 4, Ubuntu 24.04, `crm.stocketics.in` behind Cloudflare, Nginx, Docker, optional Redis, and hosted Supabase Cloud or a separately reviewed self-hosted Supabase stack. No host, DNS, Cloudflare zone, R2 bucket, service credential, or deployment SSH key was available in this work, so no VPS configuration has been performed.

Required deployment implementation before DNS cutover:

- Multi-stage non-root Docker build and private-network compose topology; publish only 80/443.
- Nginx TLS redirect, HTTP/2, SPA fallback, websocket upgrade, request/body limits, rate limits, real-IP handling for Cloudflare and reviewed CSP/security headers.
- Ubuntu updates, SSH keys only, UFW rules, Fail2ban, time sync, swap, log rotation, health checks and monitoring.
- Cloudflare DNS A record and Full (strict) TLS; issue and protect the origin certificate. Do not expose PocketBase/Postgres management ports publicly.
- Select hosted Supabase or self-hosted Supabase explicitly. Self-hosted mode requires fresh JWT signing material, strong DB password, private Postgres networking, reviewed migration/export/import procedure and restore verification.

## R2 documents and encrypted backups (not implemented)

Required before KYC documents or backups move to object storage:

- Create private `stocketics-kyc` and `stocketics-backups` buckets. Keep public access disabled and issue separate least-privilege API tokens.
- Build an authenticated API that verifies Supabase JWTs, checks role and ownership, sniffs content, enforces size/MIME limits, sanitizes names, generates UUID object keys and issues short-lived presigned URLs. Record metadata only in Postgres and log every access without full PAN.
- Add malware scanning/quarantine, upload retry/progress, retention and legal hold rules before storing real KYC material. Existing browser IndexedDB files are not migrated or deleted by this runbook.
- Encrypt `pg_dump` backups before upload; protect encryption keys separately. Configure 7 daily / 4 weekly / 6 monthly retention, a systemd timer, failure alerts, and a documented restore drill. No backup or restore has been tested.

## Operations, CI/CD and load testing (not implemented)

- Add `/healthz` for frontend/API, structured server logs with secrets and personal data redacted, Uptime Kuma alerts, backup-failure notifications and certificate-expiry alerts.
- GitHub Actions should install, lint, run unit and authenticated staging RLS tests, build and secret-scan `dist/`, build/push the image, deploy over SSH, verify health and roll back on failure. Never run RLS write probes against production.
- Add a k6 scenario for 100 concurrent employees covering login, dashboard reads, lead edits, attendance clock-in and realtime. Define p95/error thresholds with the business owner and capture an actual report before claiming capacity.
- Record key rotation, rollback, incident response, access review, Auth email setup, R2 lifecycle, backup restore, and data export/import procedures.

## Go-live checklist

- [ ] Approved nine-role permission matrix and employee/team ownership mapping.
- [ ] Authenticated staging negative tests pass, including anon read/write denial and RLS realtime.
- [ ] Atomic finance approve/reject, invoice, subscription, client and lead conversion RPCs are idempotent and audited.
- [ ] Sensitive PAN/bank/KYC fields are protected by database views/RPCs and real reviewer authorization.
- [ ] All local-only/simulated modules are persisted securely or disabled/labeled; dashboards use permission-aware server aggregates or explicit sample labels.
- [ ] Private R2 document service, malware scanning, retention, audit and cross-device authorization pass tests.
- [ ] Containers, TLS, firewall, monitoring, backups and restore are tested on staging.
- [ ] 100-user load test passes agreed thresholds.
- [ ] Production migration and DNS cutover approved, backed up, monitored, and rollback-ready.
- [ ] Legal/compliance review approves handling of PAN/KYC data and retention.

