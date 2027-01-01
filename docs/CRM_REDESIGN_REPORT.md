# CRM redesign report

29 December 2026. The six-page client requirement document is the specification.

**Status:** built and tested against a local copy of the database rules with made-up data. Live since 29 Dec 2026, with database updates up to `20270109`.

## 1. Audit: what was there

| Area | Finding |
|---|---|
| Structure | React, TypeScript, Vite and Supabase. Sound, so kept |
| Screens | Four very large dashboards with their own colours, tables and forms. The same job looked different for each role |
| Roles | Finance, Compliance and Research had no screens. Research did not exist as a role |
| Payment and KYC | Admin checked payments and the manager checked KYC, against the specification |
| Missing entirely | Consent, invoices, research calls, call audit, complaints, payroll hand-over, exits, activity log |
| Lead rules | Automatic allocation existed without the 20 / 150 / 2-day rules |

## 2. Requirement mapping

"Done" means built and passing the tests in section 7.

| ID | Requirement | Role | Screen | Before | Now |
|---|---|---|---|---|---|
| R1 | Import Excel or CSV with preview, column mapping, checks and summary | Manager, Admin | Leads | Partial | Done |
| R2 | Give leads to a team or caller, or leave in the pool | Manager, Admin, Team Leader | Allocate | Partial | Done |
| R3 | Top up at 20 or fewer uncalled, up to 150, by language, oldest first | System | Allocate, Settings | Not implemented | Done, see gap G1 |
| R4 | Return uncalled leads after 2 days, manual and automatic; called leads stay | System | Leads | Not implemented | Done, see gap G1 |
| R5 | Admin switches allocation on or off and changes the three limits | Admin | Settings | Conflicting | Done |
| R6 | Calling desk: next lead, outcome, notes, follow-up | BDE/RM, Team Leader | Calling desk | Partial | Done |
| R7 | Do not call leaves the queue | System | Calling desk | Partial | Done |
| R8 | Create an order when the client pays | BDE/RM | Calling desk, My clients | Partial | Done |
| R9 | Payment verified or rejected with a reason | Finance | Payment verification | Conflicting | Done |
| R10 | KYC verified or rejected with a reason | Finance | KYC and consent | Conflicting | Done, KRA lookup is manual |
| R11 | Terms sent and consent recorded | Finance | KYC and consent | Not implemented | Done, sending is manual |
| R12 | Invoice, then activate | Admin | Onboarding desk, Invoices | Not implemented | Done, sending is manual |
| R13 | Subscription only after payment, KYC and consent | System | - | Not implemented | Done, enforced in the database |
| R14 | Research call written, shared, closed | Research | Research calls | Not implemented | Done. Approval removed at the client's request, 29 Dec 2026. Sending is manual |
| R15 | Call audit and complaints | Finance | Complaints | Not implemented | Complaints done. Call audit removed at the client's request, 29 Dec 2026 |
| R16 | Lead requests approved or declined | Manager | Allocate | Partial | Done |
| R17 | Employees, attendance, leave, exits | HR | Same names | Partial | Done |
| R18 | Payroll prepared by HR, paid by Finance | HR, Finance | Payroll | Not implemented | Done, amounts are entered by hand |
| R19 | Dashboard (one shared layout for all eight roles), performance, activity log | Super Admin | Same names | Partial | Done |
| R20 | Each role sees only its own work | All | - | Partial | Done, enforced in the database |
| R21 | Lists searchable, filterable and exportable | All | Every table | Partial | Done |
| R22 | Works on computer and phone | All | Every screen | Partial | Done |

## 3. Gaps that remain

- **G1. Timing.** Automatic top-ups and returns run when a caller opens the calling desk or a manager or admin presses "Run automatic now". There is no overnight timer yet.
- **G2. Sending.** The CRM does not email invoices, terms or research calls. It prepares them and records that a person sent them.
- **G3. KRA.** Finance checks a KRA website and records the result. An automatic lookup needs a paid provider.
- **G4. Payroll.** Days absent are shown, but deductions are not calculated.
- **G5. Old features outside the specification** (market charts, tickets, SMS and mail, recruitment, targets, assets) are not in the new menu. Their code and data are kept.
- **G6. Lint** could not run on this computer because Windows blocks the tool.

## 4. Design system

All styling is in `src/app/app.css`. It uses the original Stocketics theme: the original sign-in card, white sidebar with the full logo, blue top line, solid coloured number tiles, sales bar charts, and Plus Jakarta Sans. Light is the default and dark is optional (`src/app/theme.ts`). Charts show recorded sales and calls only. Shared parts in `src/app/ui.tsx`: page, card, number tiles, status badge, tabs, forms, dialogs, side drawer, bar chart and one table. The table has search, sorting, filters, date range, column choice, paging and Excel export, and becomes cards on a phone.

## 5. Architecture

| Part | Where |
|---|---|
| Sign-in and role | `src/app/session.ts` |
| Menu for each role | `src/app/nav.ts` |
| Data access and refresh | `src/app/core.tsx` |
| Screens | `src/app/screens/` |
| Business rules | Database functions in `supabase/migrations/20270108_requirement_workflows.sql` |

Screens never decide who may do something. The database functions check the role, the current step and the reason, and record who did it.

## 6. Roles and permissions

| Role | Main permissions |
|---|---|
| Super Admin | Sees staff performance, sales, clients, expenses and the market. Changes nothing |
| Admin | Adds, edits, deletes and restores records in every department. Payment and KYC checks stay with Finance |
| Manager | Own teams' leads and clients, allocation, lead requests, leave, market |
| Team Leader | Own team's leads and clients, allocation within the team, own calling |
| BDE/RM | Own leads and clients only |
| Finance | Payments, KYC, consent, terms, complaints, expenses, and salaries HR has sent |
| Research | Research calls, own notes, subscriber list |
| HR | Adds employees, invites them, builds teams. Attendance, leave, payroll preparation, exits, lead upload |

PAN and other KYC details are visible only to the client's agent, Finance, Admin and Super Admin in the order screens. Nobody can approve their own leave. Research calls need no approval.

## 7. Test results

| Check | Result |
|---|---|
| Type check and production build | Pass |
| Unit tests | Pass |
| Database workflow and permission checks, 10 test logins | 215 of 215 pass |
| Client search tests | Pass |
| Every menu screen, nine roles, phone width | Load without errors or sideways scrolling |
| Every menu screen at desktop width | Super Admin, Manager and Team Leader checked in full. The run for the other six did not finish, but their main screens were used in the journeys below |
| Clicked through in the browser | Give leads, call, order, rejected and corrected payment, documents, KYC, consent, invoice, activation, research call, lead request, leave, import, attendance, complaint, audit, exit |

Not tested: real logins, the live database, reading details from real ID photos, sending an invitation to a new role. Payroll was clicked as far as preparing it; sending and paying were tested in the database only.

## 8. Database updates

| File | What it does |
|---|---|
| `20270107_research_role.sql` | Adds the Research role. Must run first, on its own |
| `20270108_requirement_workflows.sql` | Adds the new tables, columns and rules. Deletes no records |
| `20270109_research_without_approval.sql` | Research calls without approval, with script type, timeframe, target 2 and plans. Switches call audit off. Live since 29 Dec 2026 |

They replace three existing functions' behaviour: Admin no longer verifies payments, managers no longer verify KYC, and only Admin changes allocation settings. The old screens' onboarding page will not work after the update.

**Rollback:** take a backup first. Publishing the previous front end and re-running `20270105` and `20270106` function definitions restores the old steps. Leave the new tables in place so nothing recorded is lost. Postgres cannot remove the Research role value, and leaving it there is harmless.

## 9. Questions for the client

1. Who will use the Finance and Research logins?
2. What is the extra step in client verification mentioned earlier?
3. What company name, address, GST number and tax should invoices show?
4. How do research calls reach subscribers: WhatsApp, SMS or email?
5. Can a client pay in parts?
6. How are salary deductions worked out?
7. Do complaints need a priority and a deadline?
8. Which old features in G5 should return?
