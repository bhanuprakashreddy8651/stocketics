# Existing CRM: KRA gap analysis and implementation plan

Date: 7 October 2026. Status: proposal awaiting implementation approval.

## Scope and conclusion

The repository contains several partial KYC workflows. Reuse their forms, role dashboards and PocketBase infrastructure; do not build another disconnected staging application. No real KRA adapter, provider status mapping, provider submission queue or signed callback receiver was found in the searched application/backend sources. The earlier staging implementation has been removed and is not part of this proposal.

This review combines repository-wide keyword/file discovery with targeted inspection of the authentication, state, KYC, storage, backend and configuration paths below. It is not a claim that every line of every dashboard has been security-audited. No production environment, real provider or cloud configuration was accessed. No secrets were inspected. Regulatory assumptions in the supplied prompt remain unverified policy inputs, not legal conclusions.

## 1. Current architecture

- React 19, TypeScript 6, Vite 8 and npm; custom CSS, Lucide icons and React context. No need for a new frontend framework or form library.
- Main role dashboards use `src/state/store.tsx`; multiple KYC datasets persist in localStorage. Local document bytes use IndexedDB.
- `/backend-workspace` uses `src/crm/*`, separate PocketBase authentication and protected custom backend routes.
- PocketBase migrations and JavaScript hooks are the existing database/service pattern. Reuse these; do not introduce an ORM, PostgreSQL or external queue in this change.
- Protected routes wrap mutations in transactions, scope records by assignment and use record versions. These are useful existing foundations.
- Vercel's rewrite configuration serves the frontend. It does not establish where PocketBase runs or whether production credentials/storage are secure.
- `VITE_POCKETBASE_URL` is a public frontend endpoint. Provider credentials and encryption keys must never use VITE-prefixed variables.
- Only the seed script was found in `scripts`; no test command or `.github` workflow was found. Earlier staging tests were removed as requested. Use built-in Node assertions/test runner and disposable test data when implementing, rather than claim an existing full test framework.

## 2. Existing-flow inventory

Line references describe this checkout and may shift after edits. Secondary matches are listed in the companion search inventory.

| Path / lines | Current behavior and classification | Recommended action |
|---|---|---|
| `src/state/store.tsx:507–527` | Browser login compares client-side credential data and stores authentication flags; unsuitable as a trusted compliance identity | Refactor KYC access to server identity; preserve other screens while migrating |
| `src/state/store.tsx:787–828` | KYC dossiers in localStorage; approve sets Approved and verified metadata without provider evidence | Extend UI, replace authoritative approval mutation with server decision |
| `src/state/store.tsx:2263–2335` | Separate browser document review dataset | Consolidate onto protected document IDs; no new PII in browser storage |
| `src/state/store.tsx:2760–2910` and following review functions | Case creation, uploads, submission, browser audit entries and in-app notifications; mandatory PAN/Aadhaar assumptions | Reuse lifecycle concepts, move checks/events to backend and make requirements policy-driven |
| `src/types/index.ts:219–250, 683–710, 911–980` | KYCRecord, KYCDocumentItem, KYCCase and multiple status vocabularies | Extend shared types; explicit compatibility mapping; do not reinterpret old Approved as KRA Validated |
| `src/components/common/LeadKYCOnboardingModal.tsx:1–197, 642` | Uses actual browser file helper, requests documents, submits case; hard-coded portal URL in outgoing request | Reuse modal structure; add PAN-first lookup and authenticated configurable request link; verify portal exists before enabling |
| `src/components/employee/EmployeeKYCView.tsx:60–91, 197–256` | Dual-document form, format checks and metadata creation; fallback filenames/sizes can represent documents without real file persistence | Refactor upload to authoritative stored-document receipts; stop success until server confirms bytes |
| `src/components/manager/KYCManagementView.tsx:23–90, 150–193` | Dossiers, upload queue, review actions and KPIs; claims compliance/live trading from internal status | Reuse compact queue; replace unsupported labels with Internal review, KRA status and Service eligibility |
| `src/components/teamlead/TeamKYCReviewView.tsx:1–150, 317–346` | Team-scoped browser case review and permission-gated UI | Reuse presentation; enforce same scope/reviewer rules server-side |
| `src/components/common/KYCStepper.tsx:15–44` | Internal-case progress and terminal states | Extend for separate KRA timeline, preserve existing internal progress |
| `src/utils/kycFiles.ts:1–57` | Browser IndexedDB stores original files; 10 MB extension/MIME validation and download | Replace authoritative storage path with protected backend; keep only explicitly synthetic demo behavior |
| `src/crm/LeadDetail.tsx:15–76` | Persistent client conversion, KYC profile, 5 MB document upload, review and version downloads | Reuse API/UI helpers; add lookup/review/remediation panels |
| `src/crm/Workspace.tsx:13–80` | Server-backed client/lead filters, role navigation, KYC status filtering | Extend shared records and status filters; avoid separate KRA dashboard application |
| `src/crm/api.ts:1–30` | Memory auth, commands, protected downloads, user errors | Extend with typed KRA methods and sanitized correlation errors |
| `backend/pb_hooks/crm.js:14–78` | Active-user check, assignment scope, versions, notifications, ordinary audit records | Reuse scope/transactions; add independent reviewer grants, read auditing and append-only events |
| `backend/pb_hooks/crm.js:263–270` | PAN/profile in plain JSON; before/after profile in activity records | Refactor sensitive persistence/encryption and API masking; do not copy raw PII into general audit |
| `backend/pb_hooks/crm.js:302–332` | Conversion creates Active client; manager/admin review sets KYC Verified without KRA | Separate conversion, internal review and authoritative eligibility |
| `backend/pb_hooks/crm.js:336–353` | Protected versioned files; PAN stored as number metadata; Aadhaar text masked but original file retained | Extend checksum, signature checks, scan state, random filenames and permitted identity handling |
| `backend/pb_hooks/crm.pb.js:1–35` | Authenticated state/action/upload/download endpoints; 5-minute follow-up cron | Reuse routing/transaction/cron pattern; extend for jobs and audited reads |
| `backend/pb_migrations/1790630000_crm_workflows.js:1–49` | Auth roles, protected collections, JSON payloads, version fields, phone/email uniqueness | Add typed indexed KRA collections through additive migrations |
| `backend/pb_migrations/1788849797_created_kyc_records.js` | Legacy KYC schema, later locked by workflow migration | Preserve legacy data; migrate only through reviewed mapping |
| `src/api/pocketbase.ts:14–49` | Legacy client and health fallback; HTTPS deployment skips insecure/unconfigured backend | Reuse connection configuration but fail visibly for sensitive operations; never silently fall back to local verified state |
| `src/data/credentials.ts`, `initialData.ts`, `workflowInitialData.ts`, `clientDatabase.ts` | Demo identity/record fixtures | Keep away from real compliance decisions; do not migrate as verified identities |
| `scripts/seed-pocketbase.mjs` | Legacy seed path | Do not run on production to initialize new KRA collections; use reviewed migrations |
| `vite.config.ts`, `vercel.json`, `.env.example` | Development broker proxy and frontend deployment settings | Preserve unrelated broker work; define separate server-side KRA configuration |

No evidence found of operational DigiLocker/CERSAI integration, real OTP verification, KRA document fetch, KRA modification, provider webhooks or automated KRA reconciliation. A screen label or a matched keyword is not proof of integration. Existing trading/payment UI requires a separate activation-path inventory before claiming comprehensive payment enforcement.

## 3. Priority gaps

1. Two identity/persistence models can disagree on whether KYC is approved.
2. Existing-KRA fetch is absent: users are directed to upload PAN/Aadhaar regardless of reusable provider evidence.
3. Client-side approval and plain browser PII storage cannot support trusted eligibility.
4. Internal review is conflated with external verification and activation.
5. No verified provider contract; user previously confirmed sandbox access is unavailable.
6. Format checks are not PAN authority verification. Do not invent a PAN checksum algorithm.
7. No verified freshness, Registered-eligibility, document, retention or override policy.
8. File bytes can contain full identifiers despite masked metadata. MIME strings alone do not prove safe content.
9. Current audit records are ordinary mutable records; before/after profile storage can duplicate PII. Downloads are scoped but not audited.
10. No KRA idempotency, signed callback deduplication, job leases, dead-letter handling or metrics.

## 4. Proposed architecture and schema

Use React screens → typed `src/crm` API → authenticated PocketBase route → KRA service → repositories/provider adapter. Jobs use PocketBase records plus cron and bounded batches. Provider requests execute outside database transactions; commit intent/outbox first, then persist response/events transactionally. A timeout after acceptance must reconcile by idempotency/reference rather than blindly duplicate a submission.

Proposed additive collections (not created):

| Collection | Fields beyond standard IDs/timestamps and scoped ownership |
|---|---|
| `crm_kyc_profiles` | lead/client reference, revision, encrypted PAN envelope, key version, keyed PAN index, masked PAN, internal state, provider state, risk, eligibility, latest snapshot, consent reference, maker/checker |
| `crm_kra_records` | profile/client, provider, external record ID, encrypted raw/normalized payload, source, fetched/effective times, expiry, correlation ID, schema version |
| `crm_kra_submissions` | profile/client, type NEW_KYC/MODIFICATION/DOCUMENT_UPLOAD/RESUBMISSION, unique idempotency key, immutable encrypted request, payload digest, acknowledgement, state, attempt count, next attempt, sanitized error, actor, correlation, revision |
| `crm_kra_status_events` | submission/profile, prior/new status, raw provider code, evidence reference, source, actor, correlation, timestamp; append-only |
| `crm_kra_document_records` | profile, existing protected document/version reference, kind, random filename, MIME, size, checksum, scan state, availability/expiry, provider evidence reference |
| `crm_kra_audit_logs` | actor/action/entity, redacted field changes, encrypted detail reference where necessary, purpose, correlation, sequence/hash; no raw PII in general logs |
| `crm_kra_jobs` | submission, kind, due time, attempt, lease owner/expiry, state, last error, unique deduplication key |
| `crm_kra_modifications` | base snapshot/revision, allowed field diff in encrypted payload, evidence, reviewer, submission reference, separate status |
| `crm_kra_webhook_receipts` | provider/event uniqueness, verified payload hash, receipt time, processing outcome; only enabled with verified signature contract |
| `crm_kyc_policy_versions` | rule ID/version, applicability, source, effective dates, owner, verification/approval state, parameters and tests |

Indexes: client/profile references, PAN keyed index, status, provider/reference, correlation ID, created time and job due time. Unique profile identity within the agreed tenant scope; provider+record ID; idempotency key; provider+event ID. Use typed fields for indexes rather than querying secrets in JSON. Immutable provider snapshots may need a separate external-record identity table or uniqueness on provider+record+snapshot digest to retain history; do not prevent multiple snapshots of one external record.

No full Aadhaar column. Encryption/KMS and approved storage are unresolved infrastructure decisions; a missing key/scan capability must block real-data collection. Do not choose keys, residency or retention silently. Raw requests/responses mean protected evidence records, never ordinary logs.

## 5. Proposed API and adapter contracts

These are our internal endpoints, not invented provider URLs:

| Method/path | Purpose |
|---|---|
| POST `/api/crm/kyc/{leadId}/lookup` | PAN validation, authorized local-cache lookup, provider search/fetch job |
| GET `/api/crm/kyc/{leadId}` | Masked profile, evidence provenance, allowed actions and remediation |
| POST `/api/crm/kyc/{leadId}/confirm` | Confirm exact snapshot/revision and required acknowledgements |
| POST `/api/crm/kyc/{leadId}/submit` | Validate authoritative evidence; create idempotent submission |
| POST `/api/crm/kyc/{leadId}/refresh` | Rate-limited manual status job |
| POST `/api/crm/kyc/{leadId}/modifications` | Allowed-field diff against immutable base snapshot |
| POST `/api/crm/kyc/modifications/{id}/review` | Independent review and submission authorization |
| GET `/api/crm/kyc/{leadId}/history` | Paginated status/audit history with scope and masking |
| GET `/api/crm/kyc/operations` | Permission-scoped stuck jobs, exceptions and health |
| POST `/api/crm/kra/callback/{provider}` | Disabled until provider-specific signature/replay specification exists |

Commands require revision and idempotency/correlation IDs where applicable. PAN is never in URLs. Error shape: safe code, message, field errors and correlation ID; no raw provider body.

Adapter interface: searchByPan, fetchKycRecord, createKycRecord, uploadKycDocuments, modifyKycRecord, getSubmissionStatus, parseWebhookCallback, mapProviderStatus. Domain inputs carry protected identifiers/evidence references; results separate data, status, provenance and retryability. No configured provider currently exists. Implement a fixture-only adapter first behind an explicit disabled-by-default development flag; no new staging environment. Real mode must fail closed until the contract/configuration are supplied.

## 6. Status model and transitions

Provider status enum: UNKNOWN, NOT_FOUND, REGISTERED, VALIDATED, UNDER_PROCESS, ON_HOLD, REJECTED, MODIFICATION_PENDING, STALE. Transport errors are separate states/errors, not NOT_FOUND.

Internal case enum: IDENTIFICATION, LOOKUP_PENDING, RECORD_REVIEW, COLLECTION_REQUIRED, REMEDIATION_REQUIRED, INTERNAL_REVIEW, SUBMISSION_PENDING, AWAITING_KRA, VERIFIED_FOR_CRM, MODIFICATION_REVIEW.

Eligibility: BLOCKED, PENDING, ELIGIBLE; fixture decisions are SIMULATED_ELIGIBLE and never activate production services.

- Fresh acceptable cached snapshot → record review; stale/missing → lookup. Freshness comes from a versioned policy.
- Registered/Validated → review fetched fields/documents → mandatory/risk/consistency checks + confirmation + required reviewer → eligible only under verified policy.
- Not Found → collect only missing required evidence → independent review → durable submission → Under Process → terminal observation/review.
- Hold/Rejected/inconsistent data → actionable remediation and corrected evidence → resubmission/review.
- Modification creates a separate proposed diff; existing verified data is unchanged until accepted. Critical changes suspend eligibility according to verified policy.
- Older/replayed callbacks never regress newer evidence. Unresolvable conflicts go to manual intervention.
- No generic manual override of an unknown/blocked KRA status. Any proposed exception requires a specific verified policy and separate permission; reason text alone is insufficient.

## 7. UI plan: integrate into existing dashboards

Use the current sidebar, breadcrumbs, typography and compact tables. No separate application or oversized card list.

1. Onboard action opens the existing modal with PAN identification first.
2. Compact status strip: Internal review, KRA status, Last synced, Next action. Colours: blue for processing, amber for action needed, green only for the relevant verified state, red for blocked/rejected; always include text/icon.
3. Existing-record review shows masked prefilled values labelled “From KRA” or “Entered in CRM”; confirms the exact snapshot. Missing/expired items appear as a short checklist. Valid available evidence is reused.
4. New collection uses progressive sections, field-level validation, real upload progress, retry and server receipts. Never show successful upload for a fabricated filename.
5. One compact review queue shared by manager/team lead/employee with server-filtered actions. Keep primary action in one row; secondary actions in an accessible menu; use expandable details at narrow widths.
6. Modification view shows changed fields only with before/after provenance; do not overwrite fetched values silently.
7. Timeline distinguishes internal review, provider observations, submissions and staff corrections. Pending/error/retry states are actionable and keyboard accessible.
8. Remove unsupported claims of regulatory certification/live-trading authorization. Preserve demo behavior only with explicit demo labels and no production authority.

## 8. Security and testing plan

Reuse PocketBase auth and assignment checks; server grants compliance roles explicitly rather than inferring authority from a frontend role selector. Add maker/checker identity checks, read/download auditing, controlled unmask reasons and protected audit endpoints. MFA remains dependent on identity-provider setup. Authenticate callbacks independently of staff sessions; validate signatures before persistence/processing. For bearer-token routes enforce CORS/origin policy and request limits; if cookies are introduced, add CSRF tokens and SameSite policy. Rate limiting and request-size settings need explicit backend verification.

Tests: PAN normalization and invalid input (no invented authority check); cache freshness; all statuses; provider errors; idempotent retries; accepted-but-timed-out submission; partial uploads; callback signature/replay (mock contract only until provider specified); version conflicts; diff allowlist; scope and maker/checker; masking; worker lease/restart/backoff/jitter; stuck-job queue; audit coverage; no simulated eligibility enabling real service.

Manual QA: reuse existing valid KRA evidence without reupload; missing-only collection; return/correct/resubmit; modified record remains separate until accepted; inspect all four role dashboards at laptop/mobile widths; keyboard/focus/errors; server refusal on direct unauthorized requests. Run TypeScript, build and appropriate lint/tests after implementation. No new tests were executed for this document-only review.

## 9. Sequence, configuration and rollout

1. Approve this design, identity bridge and additive migration scope.
2. Add typed domain/policies, encryption boundary and protected collections; preserve existing records and label historical approvals as internal only.
3. Build fixture adapter and highest-priority lookup/fetch/review path inside existing onboarding UI.
4. Add new submission, protected evidence, durable jobs, history and remediation.
5. Add modification diff/review, callback contract, reconciliation and operations queue.
6. Unify legacy UI calls with server authorization, test all entry points, then connect a verified provider sandbox when available.

Proposed server settings: KRA_ENABLED (default false), KRA_MODE (disabled/mock/provider), KRA_PROVIDER, provider-specific credential references and endpoint allowlist, encryption/index key references, policy version, job limits. Only VITE_POCKETBASE_URL is public. No real provider URL/credential is supplied by this plan.

Before rollout, take and restore-test the existing database/files, review migration mappings and use additive changes. Do not bulk-upload browser fixtures or retroactively classify old approvals as KRA verified. Feature flags keep new writes off until authorization/storage controls pass. Rollback disables new requests/jobs and restores the prior UI without deleting submissions/audit evidence; uncertain in-flight provider submissions require reconciliation before resuming. A backup restore cannot undo a provider-side submission.

## Approval requested

Approve implementation of the additive PocketBase schema and integrated existing-KYC lookup/review workflow with a disabled-by-default mock adapter. Real-provider integration remains blocked on specifications/access. No staging environment will be recreated, no production deployment will occur, and no legacy data will be destroyed as part of that first increment.

The supplied prompt explicitly requires presenting the analysis/plan before implementation and obtaining approval before database migrations, external-provider integration or destructive refactors. This review is that deliverable; application code is unchanged.
