# Stocketics CRM: current UI inventory

Recorded on 28 December 2026, before the workflow rebuild. It lists the current look, layout and screens, so the rebuild can keep the same visual design while the workflows change. The user keeps a separate backup of the full codebase.

## 1. Visual system (keep)

Source: `src/styles/tokens.css`, `src/styles/components.css`, `src/styles/shell.css`, `src/styles/portal-redesign.css`, `src/styles/workspaces.css`.

| Area | Current tokens / rules |
|---|---|
| Brand | Navy `--stocketics-navy-950…700` (`#0a1128` to `#263574`), action blue `--stocketics-blue-600 #0073b7`, logo cyan `--stocketics-blue-400 #00b4d8` |
| Status colours | `--success #10B981`, `--warning #F59E0B`, `--danger #EF4444`, `--info #0073b7`, each with a `-bg` and `-text` pair |
| Surfaces | `--bg-canvas #f8fafc`, `--bg-surface #fff`, `--bg-surface-alt #f1f5f9`, borders `--border-subtle #e2e8f0` / `--border-strong #cbd5e1`, focus `--border-focus #0088ea` |
| Text | `--text-primary #0f172a`, `--text-secondary #475569`, `--text-muted #64748b` |
| KPI card colours | Follow-up `#0492F6`, Prospect `#E39016`, Available `#16A086`, Modified `#8A2BE1`, Dispose `#F31500`, Today's sale `#15A1FF`, Monthly sale `#2C4C87`, Payment `#D25400` (classes `kpi-c-*`) |
| Department colours | HR tan, IT olive, Research plum, Sales blue, Finance emerald, Ops indigo (`--dept-*`, `dept-pill dept-*`) |
| Type | `Plus Jakarta Sans` (UI), `JetBrains Mono` (numbers, `mono-cell`) |
| Radius | 4 / 6 / 10 / 14 / 20 px (`--radius-xs…xl`) |
| Shadows | `--shadow-xs…xl`, `--shadow-glow` |
| Themes | Light default plus `[data-theme='dark']` overrides |

## 2. App shell (keep)

- **Shell:** `app-container` with `Sidebar` (left, collapsible, mobile drawer) and `main-wrapper`, which holds the `Header` top bar and `page-content-wrapper`. Admins get `AdminHeader`.
- **Sidebar** (`src/components/common/Sidebar.tsx`):
  - Brand card, then a search box that doubles as a client phone lookup.
  - Menu items `nav-item` with an icon, label, optional `nav-badge` and a chevron that opens `nav-subitem` lists.
  - Profile card and Sign out at the bottom.
- **Header** (`Header.tsx`): welcome pill, tickets and mail chips, date and calendar popover, theme toggle, notifications bell (`notif-*` popover), urgency marquee and profile menu.
- **Overlays:**
  - Command palette (Ctrl+K) and toast stack.
  - Client search alert popup, birthday popup and lead callback reminder.
  - Scheduled call reminders and the announcement banner.
- **Page pattern:**
  - `subpage-header-strip` breadcrumb ("/ Home").
  - `page-title-ref` heading, then a KPI grid (`RefKPIGrid`: 6 cards in row 1, 3 in row 2).
  - `card` blocks (`card-header`, `card-title`, `card-subtitle`).
  - `data-table` tables, and the `charts-split-grid` two-chart row.

## 3. Reusable components (keep, restyle only if needed)

| Component | Use |
|---|---|
| Buttons | `btn` with `btn-primary`, `btn-secondary`, `btn-outline`, `btn-danger`, `btn-success`, `btn-navy`, `btn-sm`, `btn-lg` |
| Badges | `badge` with `badge-active`, `badge-leave`, `badge-remote`, `badge-inactive`, `badge-danger`, plus `badge-dot`; `delta-badge` |
| Forms | `form-group`, `form-label`, `form-input`, `form-select` |
| Modals | `tips-modal-backdrop` / `tips-modal-card` / `tips-modal-header` / `tips-modal-body`; generic `modal-overlay` / `modal-backdrop` with `modal-content` / `modal-container` (styles added 24 Dec); native `<dialog>` (`EmployeeDetailsDialog`) |
| Drawers | `drawer-*` (onboarding drawer in Employee Directory) |
| KPI | `RefKPIGrid`, `LegacyKPIGrid`, `kpi-card-ref`, `kpi-grid-6`, `kpi-row-2-ref`, `kpi-grid-3`, `stat-card` |
| Charts | `ChartWidgets.tsx` (`SalesExecutiveChart`, `ManagersChart`) on Chart.js; `CandlestickMarketChart` on lightweight-charts |
| Tables | `DataTable.tsx`, `data-table`, `user-cell`, `mono-cell`, `table-wrapper responsive-table-wrap` |
| Steppers | `KYCStepper.tsx` (good base for the onboarding progress tracker) |
| Toasts / alerts | `ToastContainer`, `showToast(message, type)` |

## 4. Current screens by role (to be retired or rebuilt)

Navigation is a string `activeTab`, not a URL router. Each role dashboard switches on it.

**Employee sidebar (before 28 Dec):**
- Dashboard, Market, Live Advisory Calls and KYC Verification.
- **Leads:** Lead Pool, New Leads, View All Leads, Closed Won, Confirmed Payment, Today's Follow-up, Active Prospect, Unknown Calls.
- **Client:** Register, Active, Expire, Expired, Hold, Hold & Expire, Payment Reminder.
- IT Problem, Mail, SMS and SMS Delivery Report.
- **Leave:** New Entry, List.

**Team leader sidebar:**
- Dashboard, Market and Live Advisory Calls.
- **Leads:** Lead Pool, Allot Team Leads, New, All, Closed Won, Confirmed Payment, Follow-up, Prospect, Unknown Calls.
- Team KYC Review, KYC Verification, Client, Lead Reassignment, Team Leaderboard, Coaching Hub, Daily Standup, Team Targets, Call Logs, Team SMS, IT Problem and Leave.

**Manager sidebar:**
- Dashboard, Market, Live Advisory Calls and Subscription Expiry SMS.
- **Leads:** Lead Pool, Allot Leads, Upload Leads File, New, All, Closed Won, Confirmed Payment, Follow-up, Prospect, Call Logs, Unknown Calls.
- Lead Reassignment, KYC Details, Approve, Client, IT Problem, Ticket, Configuration, Report, Mail, SMS, Leave and Target.

**HR sidebar:**
- Dashboard, Staff Invitations, Market, Live Advisory Calls and Teams.
- **Leads:** Upload, Add, New, All, Follow-up, Prospect, Call Logs, Unknown Calls.
- IT Problem, Configuration, Report, Mail, SMS, Messenger and Greeting.
- Tip Archive, Pre Tip Archive, Greeting Tip Archive, Open Call and Closed Call.
- Recruitment, Leave, Assets, Allowance, Deduction, Salary, Attendance and Expenses.

**Admin sidebar:** System Control, People & Access, Employee Directory, Operations & Recovery.

**Main screen components:**
- **Leads:** `AdvisoryPipeline` (lead tabs plus the response form), `LeadPoolView`, `AllotLeadsView`, `LeadReassignmentView`, `BulkLeadUploadModal`.
- **Clients:** `ClientManagementView`, `ClientDirectory`.
- **KYC:** `EmployeeKYCView`, `KYCManagementView`, `KYCDocumentReview`, `TeamKYCReviewView`, `LeadKYCOnboardingModal`.
- **Payments and expiry:** `AllConfirmedPaymentsView`, `ExpirySMSManagementView`.
- **Leave:** `LeavePortal`, `LeaveManagementView`, `LeaveApprovalsHR`.
- **Advisory:** `RACallsDashboardView`, `LiveMarketAdvisoryBoard`.

## 5. Design debts seen in the current screens

- Many screens use long inline `style={{…}}` blocks with hard-coded hex colours instead of tokens, so dark mode and consistency suffer. New screens should use classes and tokens.
- Dashboard KPI numbers use hard-coded dates (`'22-Sep'`, `'2026-09'`) and invented fallbacks (`|| 35000`, `+ 25000`, `|| 120000`).
- The HR "Available Leads" card adds up `leadSourcePools`, which is browser-stored demo data (10 seed pools totalling 37,226). It isn't real leads.
- Several buttons only show a toast and do nothing, for example "Call" ("Dialing … via PBX Cloud…").
- Sidebar lists are long (up to 26 items for HR), with many overlapping lead and client sub-views.
