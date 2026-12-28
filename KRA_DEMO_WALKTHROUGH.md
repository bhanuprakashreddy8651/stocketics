# KRA client demonstration

## Scope
This demonstration uses the existing backend workspace. It does not call a KRA, verify a real person, or activate paid services. Use fictional clients only. The legacy manager KYC page links to the workspace; its application/document records remain separate.

## Start an isolated demo
Run `node scripts/test-kra-review.mjs --serve` from E:\Apex. This creates a disposable database, tests the flow, and starts the frontend at http://127.0.0.1:5182/backend-workspace. The port must be free. It does not modify the production database.

The demo employee is employee@example.test and manager is manager@example.test. The generated password is stored locally in .crm-test/recording-login.json. Do not share that file in a client presentation. Stop the process with Ctrl+C when finished.

## Present the successful journey
1. Sign in as the demo employee. Open Synthetic Client - Video Walkthrough.
2. Select Documents / KYC. In KRA verification journey, select Ready for review.
3. Explain that the identity and evidence summaries are generated fixtures, not real KRA data or actual document scans.
4. Check the confirmation box and select Send to manager.
5. Sign out and sign in as the demo manager. Open the same client and Documents / KYC.
6. Inspect the mock result and choose Approve demo review. The case shows Demo complete and SIMULATED_ELIGIBLE; real services remain blocked.
7. Expand Review history to show the recorded actions.

## Other scenarios
- Missing confirmation: employee must also confirm the synthetic address.
- Return to employee: manager returns the case, then employee confirms and resubmits.
- On hold / Processing / Rejected: approval is blocked.
- No record: document collection is required; provider submission is not connected.

Selecting a different scenario starts another review on the same case. Previous snapshots remain in history. Fetching the same fixture within 15 minutes reuses its existing snapshot. Evidence expires after 15 minutes; fetch again when prompted.

## Production boundary
Production needs contracted provider access, an implemented provider adapter, approved eligibility rules, protected shared file storage, and integration of legacy application records. Never describe this demo as real KRA verification.
