# Stocketics CRM rebuild: workflow architecture and implementation plan

Version 1, 28 December 2026. This plan follows the brief given in chat. It keeps the current visual design (see `docs/CRM_UI_INVENTORY.md`) and rebuilds the workflows from scratch. Items marked **Decision** need the business owner's answer before the phase that depends on them is built. Each one has a safe default that the plan uses until then.

---

## 1. Goals

1. **No training needed.** Each role lands on one dashboard that shows only that role's work, as queues with counts and a clear next action. The sidebar stays minimal.
2. **One path per record.** Every lead, client, payment, document set and leave request moves through one defined status flow. Steps can't be skipped, because status changes happen only on the server (database functions). The browser can't set a status directly.
3. **No manual lead distribution.** Uploaded leads go into a pool and are assigned automatically to employees and team leaders.
4. **Nothing pretends.** No demo numbers, no toast-only buttons, no browser-only records for business data. If something isn't connected yet, it says so.
5. **Everything is traceable.** Every step records who did it and when. Notifications are stored in the database and reach the right person live.

## 2. What the analysis found in the current CRM

| Area | Finding | Effect |
|---|---|---|
| Structure | One context file (`src/state/store.tsx`, about 4,000 lines) holds almost all logic. Navigation is an `activeTab` string. | Hard to change safely, and changes ripple. |
| Data | Real tables: `employees`, `leads`, `leaves`, `attendance`, `confirmed_payments`, `kyc_records`, `call_logs`, `crm_clients`, plus identity tables (`profiles`, `user_roles`, `teams`, `team_members`, `audit_logs`). Many other datasets live only in the browser (`localStorage`/IndexedDB): lead source pools, KYC documents, notifications, tasks, payslips, search alerts, recruitment. | Different users see different "truth", and data disappears with the browser. |
| Lead pool | The pool counts come from browser seed data (37,226 demo leads). Database rules hide unassigned leads from managers and team leaders, so a real pool isn't visible to them. | The pool and allotment screens don't reflect the database. |
| Assignment | Allotment is done in the browser (Manager → TL → Employee) and isn't enforced by the database. | Being removed entirely in this rebuild. |
| Lead history | Call outcomes are appended to a JSON array inside the lead row. | Can be overwritten, and is hard to report on. |
| Closed won → client | Changing a status can mark a lead Converted without a linked client record. | Leads with no client, and duplicate clients. |
| Payments | `confirmed_payments` has UTR and verified-by fields, but no accounts-team queue. The `finance` role exists in the database and has no screen. | Payment verification isn't controlled. |
| KYC documents | Files are stored in the browser (IndexedDB), and there's no Supabase Storage bucket. Several KYC models overlap. | Managers can't see agents' documents. |
| KRA | No real KRA connection. "Approved" is an internal flag. | KRA must be built as a proper integration. |
| Leave | Saved to the database and approved by manager or HR. Leave balances aren't deducted, and alerts were browser-only (fixed on 24 Dec to use the live feed). | Balances drift from reality. |
| Dashboards | KPIs use hard-coded dates and made-up fallback amounts. | The numbers can't be trusted. |
| Security base | Supabase Auth, roles (`super_admin, admin, hr, manager, team_lead, employee, finance, compliance, support`), row-level security, audit triggers and the People & Access functions are all in place. | **Good foundation to reuse.** |

## 3. Target architecture

```
Browser (React, same UI system)
  └─ Role dashboard (work queues)  →  src/workflows/<domain>/api.ts  (typed calls)
                                         │  supabase.rpc('<command>') / select views
Supabase
  ├─ Postgres
  │   ├─ Tables (normalised, typed, indexed)
  │   ├─ Command functions (SECURITY DEFINER): the ONLY way to change status
  │   ├─ Row-level security: who can read what
  │   ├─ Views for queues and dashboards (role-scoped)
  │   ├─ Triggers: audit_logs (existing), notifications, auto-assignment
  │   └─ pg_cron: scheduled assignment, recycling, expiry, reminders
  ├─ Storage: private bucket `client-documents` (policy-scoped by case)
  ├─ Edge Functions (server secrets): document OCR, KRA adapter, SMS/WhatsApp/email
  └─ Realtime: notifications, queues refresh live
```

**Frontend layout (new code):**
```
src/app/routes.ts              tab id → component, allowed roles, sidebar entry
src/workflows/leads/           pool, assignment status, calling queue, dispositions
src/workflows/intake/          "Add client" requests and admin verification
src/workflows/payments/        payment proof submission and accounts verification
src/workflows/onboarding/      document upload, extraction, corrections, submission
src/workflows/verification/    manager KYC, KRA and step 3 checks, activation
src/workflows/clients/         active clients, tenure, expiry, renewal, advisory delivery
src/workflows/leave/           apply, approve, balances
src/workflows/notifications/   inbox, popups, realtime
src/dashboards/<role>/         each role's landing page built from queue cards
```

Rules for new code:
- `store.tsx` is retired domain by domain, not edited further.
- Every command returns the updated row or a clear error.
- No success toast appears until the server confirms the change.

## 4. Roles and their landing pages

The sidebar holds **Dashboard** plus at most a few work areas per role. Everything else opens from the dashboard cards.

| Role | Lands on | Sees and does |
|---|---|---|
| **Employee** | My workday | Calling queue (next lead and disposition), follow-ups due, **Add client**, my Closed Won tracker (awaiting payment proof, with accounts, collect documents, with manager, active), items returned to me, my daily call charts, leave |
| **Team leader** | My workday plus My team | Everything an employee sees (TLs call leads too), plus a read-only team panel: calls today per member, conversions, stuck items. **No assigning.** |
| **Manager** | Approvals | Client verification queue (KYC, KRA, step 3, activate), lead uploads and pool health, assignment settings (pause an agent, daily quota), leave approvals, team performance, subscription expiries |
| **HR** | People | Lead uploads, leave approvals, employees (onboard, deactivate), recruitment, payroll screens (unchanged for now) |
| **Accounts (`finance`)** | Payments | Payment verification queue: verify, reject or ask for information, plus history |
| **Admin** | Control | Self-sourced client verification queue, People & Access, system and assignment settings |

## 5. Workflows

### W1. Lead upload, pool and automatic assignment

```
Manager/HR upload file ─► lead_batches(row report) ─► leads (poolStatus = UNASSIGNED)
        ▼ (trigger + every morning + "Run now")
assign_pool_leads()  ─► leads.assignedToId = agent, poolStatus = ASSIGNED, lead_assignments row
        ▼ (rules)
RECYCLE: untouched N days / agent deactivated / agent on leave ─► back to UNASSIGNED
```

- **Upload (Manager or HR only):**
  - Accepts XLSX or CSV and checks the columns.
  - Normalises phone numbers to 10 digits.
  - Skips duplicates (an existing lead or client with that phone, or a number on the DND list), giving a reason.
  - Saves a batch report showing rows imported, skipped and why.
  - Leads enter the pool unassigned.
- **Who can receive leads:** active accounts with the employee or team leader role, employee status Active, not on approved leave today, and not paused by the manager.
- **How they're shared (default):** each eligible agent is topped up to a daily quota of fresh leads (default 50). The agent with the fewest open fresh leads goes first, and agents take turns. Older leads in the pool are given out first.
- **When it runs:**
  - Straight after each upload.
  - Every working day at shift start (pg_cron).
  - When a Manager clicks "Run assignment now".
- **Recycling (defaults):**
  - A fresh lead not called in 3 days returns to the pool.
  - A deactivated agent's leads return to the pool at once.
  - An agent on leave keeps leads that already have follow-ups. Their untouched fresh leads return to the pool.
- **Removed:** Allot Leads, Allot Team Leads, Lead Reassignment, Lead Pool (agent view) and the manual distribution in Bulk Upload.
- **Language matching (built 28 Dec):** each lead has a `language` (from the file, or a default chosen at upload). HR or the manager sets each agent's languages on the pool's Agents tab. Agents get leads in their languages first, then leads with no language. An agent with no languages set can get any lead.
- **Lead requests (built 28 Dec):**
  - An employee or team leader asks for N leads of a language (or any language) from the "Request leads" card on their dashboard. One pending request at a time; they can cancel it.
  - The request appears as a popup for every signed-in manager and HR user, and in the pool's Lead Requests queue with the pool count for that language next to it.
  - The manager or HR assigns all or part of it from the pool, or rejects it with a reason. The requester gets a live notice either way.
  - Table `lead_requests`; functions `request_leads`, `cancel_lead_request`, `decide_lead_request`.
- **Pool KPI cards (built 28 Dec):** unassigned, fresh with agents, assigned today, returned today and pending requests; a card per language (unassigned, fresh with agents, how many active agents speak it; marked Low under 50 and Empty at 0); bars by source, investment range and age.
- **Client 360 (built 28 Dec):** a manager or HR types a 10-digit mobile (or presses Enter on a name) in the sidebar search and gets one panel with the lead and client details, the owner (team member), team and team leader, every payment with UTR and who verified it, subscription and KYC/KRA status (PAN masked), recent calls, call outcomes and the assignment history. Each lookup is written to `audit_logs`. Function `client_360`.
- **Database:** `supabase/migrations/20261228_lead_pool_assignment.sql`. A trigger blocks any change to a lead's owner except through these functions. Tested on a local Postgres with all migrations, including the "can't" cases.
- **Decision D1:** quota per agent per day, recycle days, whether TLs get the same quota as employees, and the order (fewest-open-first round robin, or equal split).

### W2. Calling and disposition (employee and TL, same screen)

- **Queue order:** overdue follow-ups, then today's follow-ups, then fresh leads (oldest assignment first), then other open leads.
- **Lead card:** name, phone (click to dial), source, history timeline and the disposition form.
- **Dispositions:** come from Configuration (responses).
  - Call Back needs a date and time.
  - Not Interested and DND close the lead (DND adds the number to the DND list).
  - **Closed Won** opens the payment proof form (W4).
- Saved with `record_disposition()` into **`lead_activities`**, an append-only table that replaces the JSON history.
- Follow-up reminders reuse the existing reminder popup, fed from database follow-up times.

### W3. Add client (self-sourced) → admin verification

```
Employee/TL "Add client" ─► client_intake_requests (PENDING_ADMIN) ─► popup + queue for Admin
Admin: Approve ─► lead created for the requester, status CLOSED_WON, source SELF_SOURCED ─► W4
       Reject (reason) ─► requester notified
```

- **Form:** name, mobile, email, city, the plan and tenure discussed, and a note.
- Duplicates are checked against existing leads and clients by phone. The admin sees any match, for example "already a lead of X since 10 Dec", before deciding.
- **Decision D2:**
  - After admin approval, does a self-sourced client also go through accounts payment verification (default: **yes**, same path as everyone)?
  - Is "admin" the Admin role, or can Managers also approve (default: **Admin**)?

### W4. Closed Won → payment → accounts verification

```
Agent submits payment proof ─► payments (SUBMITTED) ─► Accounts queue
Accounts: VERIFIED ─► onboarding_cases created (DOCUMENTS_PENDING) ─► agent notified
          NEED_INFO (question) ─► back to agent ─► resubmit
          REJECTED (reason) ─► lead back to IN_PROGRESS
```

- **Proof fields:** amount, payment mode, UTR or reference (unique, so it can't be reused), payment date, screenshot (private storage), plan or option chosen, tenure, GST/invoice details.
- **Accounts screen:** proof image next to the details, plus verify, reject or ask buttons. Each decision records who verified it and when.
- **Decision D3:** who the accounts team members are (give them the `finance` role), and whether partial payments or instalments are allowed (default: one full payment per activation).

### W5. Onboarding: documents, automatic extraction, corrections

```
DOCUMENTS_PENDING ─► agent follows up and uploads ─► DOCUMENTS_UPLOADED
   ─► extract-document (OCR) ─► EXTRACTED: fields auto-filled
   ─► agent reviews mismatches (document wins, each change logged) ─► DETAILS_CONFIRMED
   ─► submit ─► SUBMITTED_TO_MANAGER (W6)
```

- **Documents (default list, configurable per plan):** PAN; Aadhaar front and back (number masked to the last 4 digits); bank proof or cancelled cheque; photo; signature; signed KYC/agreement form.
- **Storage:** private bucket `client-documents/{case_id}/{type}/{uuid}`, readable only by the case owner, their TL, managers and verifiers. Files never stay in the browser.
- **Extraction:**
  - The Edge Function `extract-document` sends the file to an OCR/KYC provider and stores the fields with confidence scores: name, father's name, date of birth, PAN number, Aadhaar last 4, address and bank account/IFSC from the cheque.
  - Fields auto-fill the client details.
  - Where details the client gave differ from the document, the screen shows both side by side. The document value is applied, and the agent confirms each change.
- **Submission checks:** every mandatory document is present, extraction is finished, no mismatch is left unresolved, and the plan and tenure match the verified payment.
- **Decision D4 (provider):** OCR and KYC data need a paid provider account with an API key. Examples are document OCR services and Indian KYC API vendors that cover PAN/Aadhaar OCR and KRA lookup. Until one is chosen, extraction runs in **manual mode**: the agent types the fields and the same mismatch screen is used.

### W6. Manager verification → client activation

```
SUBMITTED_TO_MANAGER ─► checks:
   1. KYC check      (documents and details verified by the manager)
   2. KRA check      (fetch from the in-built adapter or a third-party provider; compare with the case)
   3. Step 3         (placeholder, to be defined: e.g. risk profiling / e-sign agreement)
All passed ─► activate_client() ─► clients (ACTIVE, plan, tenure, start/end dates) ─► W7
Return (reasons) ─► back to agent at W5        Reject ─► closed, agent notified
```

- **Manager queue card:** client summary, document viewer, extracted vs entered details, payment summary, and each check with its result, evidence, who and when.
- **KRA adapter:**
  - Server-side only, with the provider key stored as a server secret.
  - Statuses: Not found, Registered, Validated, On hold, Rejected, Under process.
  - Runs in **fixture mode** for testing until a provider contract exists. Fixture results are labelled and can never activate a real client.
- **Decision D5:** the KRA source (which agency or intermediary), the content of step 3, and whether a client "Not found" in KRA can still be activated after a new KYC is submitted.

### W7. Active client service

- `clients` holds the plan or option, tenure, start and end dates, the owning agent and status (Active, Hold, Expired).
- **Daily delivery:**
  - Calls and options from the Live Advisory board are sent to active clients whose plan covers that segment.
  - Channels are configurable (SMS, WhatsApp, email).
  - Every message is logged per client.
- **Expiry and renewal:**
  - Reminders go out before the end date; the per-employee expiry view built on 24 Dec is reused.
  - A renewal is a new payment (W4) that extends the tenure. It skips documents if the KYC is still valid.
- **Decision D6:** delivery channels and provider; which plan sees which calls.

### W8. Leave request

```
Employee/TL apply ─► leaves (PENDING) ─► Manager + HR queue (popup)
Approve ─► balance deducted, attendance marked, agent excluded from assignment for those days
Decline (reason) ─► applicant notified
```

- **Checks on applying:** dates aren't in the past (except sick leave, up to 2 days back), no overlap with another request, enough balance for the leave type, and half-day support.
- **Decision D7:** can either Manager or HR approve (default), or must the Manager approve first and then HR?

### Cross-cutting

- **Notifications:**
  - A `notifications` table (recipient, type, entity link, read time) feeds the bell, popups and live updates.
  - Each queue item notifies its owner, for example "Payment verified, collect documents".
- **Audit:** the existing `audit_logs` triggers on every business table, plus a command name on every change.
- **Permissions:**
  - Read access through row-level security.
  - Changes only through command functions that check role, ownership and the current status.
  - Direct updates of status columns are revoked.
- **Settings:** an `app_settings` table for assignment quotas and recycle rules, required documents per plan, dispositions and leave policy. Managers and Admin edit it.

## 6. Database changes (new migrations, additive)

| Object | Purpose |
|---|---|
| `leads` + columns `"poolStatus"`, `"batchId"`, `"assignedAt"` (existing), `"lastActivityAt"`, `"closedWonAt"` | Pool and assignment state on the existing lead table (keeps current data and live updates) |
| `lead_batches` | Upload batch, uploader, file name, counts, row-level skip report |
| `lead_assignments` | Assignment history: lead, from, to, reason (auto, recycle, deactivated, leave), time |
| `lead_activities` | Append-only call outcomes, notes, follow-up times |
| `assignment_settings` / `agent_assignment_state` | Quotas, recycle days, paused agents |
| `client_intake_requests` | Self-sourced clients and the admin decision |
| `payments` | Payment proof, unique reference, accounts decision (legacy `confirmed_payments` kept read-only and mapped) |
| `onboarding_cases` | One per verified payment: status, plan, tenure, details, mismatch decisions |
| `case_documents`, `document_extractions` | File metadata (Storage path, type, checksum), extracted fields and confidence |
| `verification_checks` | KYC, KRA and step 3 results, evidence, verifier |
| `kra_lookups` | Adapter requests and responses (protected) |
| `clients` | Active client records (replaces the JSON `crm_clients` portal records after migration) |
| `advisory_deliveries` | Per-client delivery log |
| `notifications` | Stored, realtime notifications |
| `leaves` + columns `"halfDay"`, `"decidedAt"`, `"decidedBy"`; `leave_balances` | Proper balances |
| Functions | `assign_pool_leads`, `recycle_leads`, `import_lead_batch`, `record_disposition`, `submit_intake`, `decide_intake`, `submit_payment`, `decide_payment`, `upload_case_document`, `confirm_case_details`, `submit_case`, `record_check`, `activate_client`, `return_case`, `apply_leave`, `decide_leave`, `set_agent_assignment` |
| Storage | Bucket `client-documents` (private) and policies |
| Edge Functions | `extract-document`, `kra-lookup`, `send-advisory` (secrets on the server, never `VITE_`) |

Legacy tables aren't deleted. Real legacy records are migrated with a reviewed script; demo records aren't.

## 7. Delivery phases

Each phase ships working, testable software. Every database change is a migration file that the user applies to Supabase. Every phase ends with a type-check, database command tests (including tests that a role *can't* do something) and a browser check as each role.

| Phase | Scope | Done when |
|---|---|---|
| **0. Clean slate** (started 28 Dec) | Reduce the sidebars role by role (employee first: Dashboard only); route registry; remove demo KPIs and toast-only buttons from dashboards | Each role sees only Dashboard plus agreed items; no fake numbers |
| **1. Pool and auto-assignment** | W1 tables and functions, upload screen for Manager/HR with a batch report, pool health and assignment settings for Manager, manual allotment screens removed | Uploading a file assigns leads to eligible agents with no manual step; recycling works; the manager sees the real pool |
| **2. Calling workspace** | W2 calling queue on the Employee and TL dashboards, `lead_activities`, follow-up reminders, daily call charts | An agent can work the day from the dashboard alone |
| **3. Add client** | W3 form, admin queue and popup, duplicate check | A self-sourced client reaches the admin and, once approved, the agent's Closed Won list |
| **4. Payments** | W4 proof form, Storage for screenshots, accounts dashboard | A verified payment automatically opens an onboarding case |
| **5. Onboarding documents** | W5 uploads to Storage, extraction (manual mode first, then provider), mismatch review, submit | The manager receives a complete, consistent case |
| **6. Manager verification** | W6 checks, KRA adapter (fixture mode, then provider), step 3 placeholder, `activate_client` | A client becomes Active only after all checks pass |
| **7. Client service** | W7 delivery, expiry and renewal | Active clients receive daily calls and renewals extend the tenure |
| **8. Leave** | W8 rebuild with balances and assignment exclusion | Leave affects balances, attendance and lead assignment |
| **9. Hardening and migration** | Notifications everywhere, reports, legacy data migration, delete retired screens and `store.tsx` domains | Old and new paths no longer run side by side |

## 8. Decisions needed (defaults used until answered)

| # | Question | Default |
|---|---|---|
| D1 | Assignment quota, recycle days, TL share, ordering | 50 fresh per agent per day; recycle after 3 days untouched; TLs get the same quota; fewest-open-first round robin |
| D2 | Self-sourced client: goes through payment verification? Who approves? | Yes; Admin role |
| D3 | Accounts team members; part payments | Give them the `finance` role; one full payment per activation |
| D4 | OCR/KYC provider | Manual entry with the mismatch screen until a provider account exists |
| D5 | KRA source; definition of step 3; "Not found" handling | Fixture adapter; step 3 disabled; "Not found" blocks activation |
| D6 | Advisory delivery channels and provider; plan-to-segment mapping | Log only (no sending) until a provider is chosen |
| D7 | Leave approval: Manager or HR, or both in sequence | Either Manager or HR can approve |
| D8 | Existing leads: keep current owners or return them to the pool at go-live | Keep leads that have activity; return untouched ones to the pool |

## 9. Change log

- 24 Dec 2026:
  - Fixed Add New Lead saving and the recruitment and other modal styles.
  - Removed salary from onboarding.
  - Added HR Deactivate/Reactivate; this needs migration `20261224_hr_employee_deactivation.sql` applied in Supabase.
  - Added the expiry by-employee view and sidebar count, and live leave alerts.
- 28 Dec 2026: this plan; Phase 0 started (employee sidebar reduced to Dashboard).
- 28 Dec 2026: Phase 1 built: pool, language-based auto-assignment, recycling, lead requests with manager/HR popups, pool KPI cards, client 360 search. Manual allot and reassign screens removed from the Manager, HR and TL menus (old links open the pool or the request page). Needs migration `20261228_lead_pool_assignment.sql`.
