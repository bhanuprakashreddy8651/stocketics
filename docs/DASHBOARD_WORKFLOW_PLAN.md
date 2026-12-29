# Stocketics real-data dashboard plan

## What changed

- HR, manager, and employee sales cards use approved payment records and India business dates. Employee totals use payment ownership by name because the payment record currently lacks a dedicated owner ID. Current-day lead cards and the pipeline drill-down use the same follow-up and disposition rules.
- Hosted dashboards omit known fixture IDs from the browser-loaded workflow collections. HR payroll and expenses start with empty draft lists and distinguish drafts from approved or disbursed records. The HR advisory archive reads the advisory call collection used by the advisory board, with search and open/closed views. Delivery history requires provider receipts.
- The client record opens the existing payment and KYC workspaces. Removed the sample payment and KYC modals, an unreachable sample call-log modal, and the client alert action that opened a missing messenger route. The call-note dialog opens the device dialer for eligible numbers and requires a recorded outcome and note before saving. It no longer claims a call connected.
- The KYC review shows an unavailable attachment explicitly, leaves the verification checks unchecked, and removes simulated scans. KYC uploads require private shared storage.
- The HR greeting preview counts eligible clients from the client directory and shows delivery availability explicitly.
- HR and manager reports now read role-scoped payments, leads, attendance, call logs and KYC records. Report views support search, date filters, pagination and printing the current page.
- The second cleanup removes sample ticket, target, asset, mail, SMS receipt and prospect rows from the active screens. Client lookup uses the loaded directory, market depth displays only the available quote fields, and the company modal uses published company documents.
- Shared styles distinguish each role and give leads, people, finance, communications and advisory pages their own visual accents. Navigation and forms use the existing workspace structure.

## Verification completed

- Read-only production counts showed 10,000 uploaded leads, 300 assigned uploaded leads, 1 team, 2 memberships, and 2 lead requests. No leads used the legacy generated-pool ID prefix. No employees used the old three-digit fixture ID pattern. The audit found zero call logs and zero approved payments. These counts do not establish whether individual roles can perform each operation.
- Chromium rendered all five dashboards with empty test records and mocked responses. A separate login and password-recovery smoke check reported no console errors or uncaught exceptions.
- The application test suites and error-level lint passed. Repository-wide lint warnings remain. Real role-based workflow tests require non-production test accounts. No production records were changed.

## Workflow acceptance matrix

| Path | Release check |
| --- | --- |
| Admin → HR → staff | Invite a test HR account, create a test employee in the directory, link the invitation, verify the assigned landing page, then change role and deactivate. Confirm each change in a fresh session and verify restricted roles cannot repeat administrative actions. |
| HR or manager → team leader → employee | Use the already verified team creation and allocation flow as a release baseline. Confirm both teams list the same leader/member IDs, allocate multiple languages, verify the leader's remaining pool, assign to an employee, and verify the employee receives the full lead record. Test that another team cannot see or change it. |
| Workbook → language pipeline → assignment | Import a small test workbook with multiple sheets, repeated phones, and unknown states. Test interruption after the first sheet, retry the same file, then compare history and pool counts. Verify assignment reduces the available count by the number allocated. |
| Employee or lead → request reviewers | Submit a language request, verify the relevant dashboards receive it, allocate inventory, and verify the requester sees the final status. Test simultaneous assignment attempts, insufficient inventory, decline, and requests outside the reviewer’s scope. |
| Employee → manager and HR call review | Record a test disposition and note. Check the original lead, performance bar, and manager’s call detail view agree after reconnect. Verify team and employee scopes, date boundaries in India, and visibility of notes. |
| Employee → leave reviewer | Check employee submission, the reviewer’s popup, approve and decline paths, and the final status in another session. Test double clicks and already-reviewed requests. |
| Client KYC → authorized reviewer | After private storage is available, verify upload, fetch, re-upload, review and rejection with synthetic documents. Check that files cannot be opened by an unrelated employee and that missing files cannot be approved. |
| Payment → approved sale | After the posting workflow is connected, submit a test payment, reconcile a reference, approve once, and compare employee, HR and manager totals to the approved ledger. Repeat the request and verify the reference is not credited twice. |
| HR → payroll, expenses, and delivery | After shared services are connected, verify drafts and approvals survive sign-out and appear to the correct role. Confirm employee payslips derive from approved payroll, expense approvals are audited, and sent status only appears with a provider receipt. |

## Remaining implementation order

1. **Inventory and cleanup.** Use a read-only hosted inventory keyed by seed provenance, upload batch IDs and explicit fixture IDs. Review each identified record’s links to payments, assignments, calls, and audit events before approving any database cleanup. Store fixture-only data in test environments.
2. **Finish shared workflows.** Add durable payroll, employee tasks, expenses, and advisory archive records where browser state is still used. Give each record a stable owner or employee ID. Add explicit role policies, single-operation transitions, retry protection, and a record of who changed what. Move payment intake to the authorized backend and link sale attribution by ID.
3. **Connect integrations.** Add private KYC storage with short-lived access and document review audit events. Connect provider receipts before showing delivery confirmations. Use the existing real records and retain current access boundaries.
4. **Verify five roles in isolated test accounts.** Automate the matrix with separate sessions for admin, HR, manager, team leader, and employee. Capture uncaught browser exceptions, failed requests, and console errors. Test empty records, disabled actions, missing integrations, duplicate submissions, responsive layout, and reconnect recovery.
5. **Track lint and release.** Run the TypeScript build, database and KRA tests, and error-level lint before publishing. Fix the remaining warnings across smaller passes starting with hook dependencies and stale memoization. Keep lint enabled. Smoke-test the published build with test accounts before asking floor staff to use the changed workflows.
