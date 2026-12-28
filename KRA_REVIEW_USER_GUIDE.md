# Employee-to-manager KRA review

## Implemented increment

This increment adds PAN-first mock lookup and independent review inside the existing server-backed CRM, under Lead Management → open a lead → Documents / KYC. It does not yet replace the original browser-local dashboard KYC stores. No real provider API, fresh-KYC submission, modification service, polling or production eligibility is implemented in this increment.

The three additive collections are crm_kra_profiles, crm_kra_snapshots and crm_kra_events. Profiles are versioned; snapshots/events are append-only through backend lifecycle hooks. Existing lead assignment scopes and authenticated staff identities apply. Only synthetic PAN fixtures are accepted. Plain PAN input is not persisted; fixture IDs and masked PAN are retained.

## Employee steps

1. Sign into the server-backed workspace using an Employee account.
2. Open an assigned lead from Lead Management.
3. Select Documents / KYC. Find Existing KRA record.
4. In enabled mock mode, enter ABCDE1234F and click Check existing KYC.
5. Inspect the fetched synthetic identity, document availability, reference and sync time. No duplicate upload is required by this mock review path.
6. Check the confirmation box, then Send to manager for review.

## Manager steps

1. Sign in using a separate Manager account with scope over the employee's lead.
2. Open the same lead → Documents / KYC → Existing KRA record.
3. Click Refresh if the employee has just submitted confirmation.
4. Inspect the reference, record and review history.
5. Choose Approve internal review, or Request employee confirmation again.
6. Approval displays SIMULATED ELIGIBLE. It does not activate paid services or certify real KRA verification.

## Other fixtures

ABCDE1234G: Registered, with an additional synthetic address confirmation. ABCDE1234H: On Hold. ABCDE1234J: Not Found. ABCDE1234K: Under Process. ABCDE1234L: Rejected. These are synthetic test identifiers, not real client identities. Nonacceptable statuses cannot be confirmed. Not Found points staff to the existing collection form, but provider submission is not yet implemented.

## Enable and test

Normal backend mode is disabled unless the server environment explicitly sets CRM_KRA_MODE=mock. Do not put provider credentials or mock-enable secrets in VITE variables. There is no real-provider mode in this increment.

Run `node scripts/test-kra-review.mjs` to create a disposable database under ignored `.crm-test`, exercise the backend and stop it. It uses port 18092; that port must be free. Add `--serve` to keep a test backend and frontend running for a manual walkthrough at http://127.0.0.1:5182/backend-workspace. Test accounts are employee@example.test and manager@example.test; their generated password is kept in `.crm-test/recording-login.json`, never this document. Stop the test process with Ctrl+C. The production database is not used by this script.

Mock cache freshness is 15 minutes for demonstration, not a verified regulatory policy. Confirmation and manager review fail when the snapshot is stale. Refresh retrieves current state; Check existing KYC fetches again after cache expiry. Reviewer identity must differ from the initiating employee. Changes require the current revision.

## Recording status

API walkthrough tests passed. Browser access to the local recording URL was declined by the browser tool, so no actual screen-recording video has been produced. A video must be recorded after browser access is granted; this document is not a substitute claimed as a recording.

## Remaining work

Unify the original role dashboards with server identities/data; production encryption/PII storage and access audit controls; verified policy registry; real adapter contracts; fresh submission and remediation; modification diffs; asynchronous jobs and callbacks; service activation enforcement. Do not treat this first increment as the completed compliance platform.
