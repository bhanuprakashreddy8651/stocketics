# Stocketics CRM

Stocketics CRM is a role-based financial advisory and sales CRM portal built with **React 19**, **TypeScript**, and **Vite**, backed primarily by **Supabase** (Auth, Postgres, Realtime, and Edge Functions) with an optional **PocketBase** fallback for local/legacy workflows.

---

## 1. Tech Stack

- **Frontend:** React 19, TypeScript (~6.0), Vite 8, custom CSS (`src/styles/`)
- **UI & Data Visualization:** `lucide-react`, `chart.js` / `react-chartjs-2`, `lightweight-charts`, `canvas-confetti`, `xlsx` (SheetJS)
- **Primary Backend:** Supabase (`@supabase/supabase-js` — Auth, Postgres with RLS, Realtime Postgres Changes, Deno Edge Functions)
- **Fallback / Legacy Backend:** PocketBase (`pocketbase` JS SDK + embedded `backend/pocketbase.exe` SQLite server)
- **Tooling & Testing:** `oxlint`, Node built-in test runner (`node --test`), custom database & build-secret checks

---

## 2. End-to-End Architecture (Start to Finish)

Here is how the application boots, authenticates a user, loads data, and persists changes:

```mermaid
flowchart TD
    A["Browser loads index.html -> src/main.tsx"] --> B["src/App.tsx wraps AppProvider & ConfigProvider"]
    B --> C{"Supabase Auth Session?"}
    C -- "No / Password Recovery" --> D["LoginPortal (Email/Password & Reset)"]
    C -- "Yes" --> E["Resolve Server Role & Load 8 Core Collections"]
    E --> F{"Role Dashboard"}
    F --> F1["admin / super_admin -> AdminDashboard / PeopleAccess"]
    F --> F2["hr -> HRDashboard / PeopleAccess (staffOnly)"]
    F --> F3["manager -> ManagerDashboard"]
    F --> F4["team_leader -> TeamLeaderDashboard"]
    F --> F5["employee -> EmployeeDashboard"]
    F1 & F2 & F3 & F4 & F5 --> G["State Mutations via AppContext (src/state/store.tsx)"]
    G --> H["collectionWriter.ts (Serialized queue, field patches, retry)"]
    H --> I{"DB_PROVIDER (src/api/pocketbase.ts)"}
    I -- "supabase (default)" --> J["src/api/supabase.ts -> Postgres + Realtime"]
    I -- "pocketbase" --> K["PocketBase SDK -> backend/pocketbase.exe (SQLite)"]
```

### Step-by-Step Flow

1. **Application Boot (`src/main.tsx` → `src/App.tsx`)**
   - Mounts `App` inside `AppProvider` (`src/state/store.tsx`) and `ConfigProvider` (`src/state/configContext.tsx`).
2. **Authentication (`src/components/auth/LoginPortal.tsx` & `src/api/supabase.ts`)**
   - Uses **Supabase Auth** (invitation-only email/password sign-in, session restoration, password setup/recovery, and a 30-minute inactivity auto-signout).
   - While `authReady` is `false`, the app shows a session-restoration screen. Unauthenticated users or users in password-recovery mode see `LoginPortal`.
3. **Role Resolution & Initial Hydration**
   - Once signed in, the app resolves the user's server-side role and hydrates the 8 database-backed collections via `useDatabaseCollection` (`src/hooks/useDatabaseCollection.ts`).
   - If the database is unreachable (`databaseStatus === 'offline'`), non-admin users see a blocking retry/sign-out screen instead of stale demo data.
4. **Role-Based UI Routing (`src/App.tsx`)**
   - Navigation is driven by `activeTab` in `AppContext` (no external URL router).
   - `Sidebar` and `Header` / `AdminHeader` frame the active role dashboard:
     - `admin` (and `super_admin`) → `AdminDashboard` or `PeopleAccess` (`people-access` tab)
     - `hr` → `HRDashboard` or `PeopleAccess` (`staff-invitations` tab)
     - `manager` → `ManagerDashboard`
     - `team_leader` → `TeamLeaderDashboard`
     - `employee` → `EmployeeDashboard`
   - Global overlays (`CommandPalette`, `ToastContainer`, `ClientSearchAlertPopup`, `BirthdayCelebrationPopup`, `LeadCallbackReminder`) are mounted alongside the main view.
5. **Data Writes & Realtime Sync (`src/state/collectionWriter.ts` & `src/api/databaseRecords.ts`)**
   - User actions update React state and enqueue serialized writes through `collectionWriter.ts`, which sends field-level patches, handles optimistic version checks, rebases remote updates, and retries transient failures.
   - `src/api/pocketbase.ts` routes calls to `supabaseApi` (`src/api/supabase.ts`) when `VITE_DB_PROVIDER=supabase` (or Supabase env vars are set), or to `pocketbaseApi` when `VITE_DB_PROVIDER=pocketbase`.
   - Supabase Realtime subscriptions keep the 8 core collections synchronized across open sessions.

---

## 3. Project Structure

```text
Stocketics/
├── src/
│   ├── main.tsx                    # React entry point
│   ├── App.tsx                     # Root layout, auth gate, role dashboard router
│   ├── api/
│   │   ├── pocketbase.ts           # DB provider router (supabase vs pocketbase) + PB client
│   │   ├── supabase.ts             # Supabase client, Auth, Realtime, CRUD for 8 collections
│   │   ├── databaseRecords.ts      # Field mapping & normalization between UI and DB
│   │   ├── peopleAccess.ts         # User invitation, role, and team management API
│   │   ├── adminOperations.ts      # Admin-level backend operations
│   │   └── passwordSetup.ts        # Password setup & recovery helpers
│   ├── components/
│   │   ├── admin/                  # AdminDashboard, PeopleAccess
│   │   ├── auth/                   # LoginPortal
│   │   ├── common/                 # Sidebar, Header, CommandPalette, Modals, KYC helpers
│   │   ├── employee/               # EmployeeDashboard, leads, KYC, attendance views
│   │   ├── hr/                     # HRDashboard, payroll/leave/employee views
│   │   ├── manager/                # ManagerDashboard, allocation, advisory pipeline, KYC review
│   │   ├── teamlead/               # TeamLeaderDashboard, team KYC review
│   │   └── market/                 # Market tickers & chart widgets
│   ├── state/
│   │   ├── store.tsx               # AppProvider: auth state, collections, activeTab, overlays
│   │   ├── collectionWriter.ts     # Serialized write queue, patching, conflict rebasing
│   │   └── configContext.tsx       # Master configuration (stored in localStorage)
│   ├── hooks/
│   │   ├── useDatabaseCollection.ts# Collection hydration & Realtime reconciliation
│   │   ├── useMarketData.ts        # Live/fallback market quotes
│   │   └── useMarketCandles.ts     # Chart candle data
│   ├── services/marketData.ts      # Market data provider & simulated fallback
│   ├── crm/                        # Legacy/shared CRM workflow helpers & clock hook
│   ├── utils/                      # attendanceClock, kycFiles (IndexedDB), storage, sampleKycDocs
│   ├── types/                      # TypeScript domain & config types
│   ├── data/                       # Initial/reference data fixtures
│   └── styles/                     # Design tokens, shell, components, workspaces CSS
├── supabase/
│   ├── migrations/                 # Sequential SQL migrations (identity, RLS, People & Access, HR)
│   ├── functions/people-invite/    # Edge Function for staff invitations & role assignment
│   └── schema.sql                  # RETIRED testing schema (do not apply to production)
├── backend/                        # Optional/legacy PocketBase server, SQLite data, hooks & migrations
├── scripts/
│   ├── test-database.mjs           # Automated persistence/conflict/IST-clock unit tests
│   ├── check-database.mjs          # Live database & Realtime diagnostic script
│   ├── check-dist-secrets.mjs      # Scans dist/ after build for leaked secret patterns
│   ├── test-kra-review.mjs         # KRA review workflow tests
│   ├── seed-pocketbase.mjs         # PocketBase seeding script
│   └── provision-supabase-user.mjs # Legacy provisioning script (retired; use People & Access)
├── docs/                           # Production planning & architecture notes
├── .env.example                    # Environment variable template
└── package.json                    # Scripts and dependencies
```

---

## 4. Data Persistence: Cloud vs. Local

Understanding what is stored in the database versus the browser is essential:

| Domain | Storage Location | Notes |
| --- | --- | --- |
| **Employees, Leaves, Attendance, Leads, KYC Records, Call Logs, Payments** | Supabase Postgres (or PocketBase) | Hydrated on login, mutated via `collectionWriter.ts`, synced via Realtime. |
| **Client Master (`crm_clients`)** | Supabase Postgres (or PocketBase) | Uses `portal-client-` ID prefix and version checks. |
| **Master Configuration** (products, banks, templates, widget settings) | Browser `localStorage` (`apex_config_*`) | Managed by `ConfigProvider` (`src/state/configContext.tsx`). |
| **KYC Document Bytes** | Browser `IndexedDB` (`stocketics-kyc-files`) | Managed by `src/utils/kycFiles.ts`; not yet backed by cloud object storage (R2/S3). |
| **Market Data & KRA Verification** | External / Simulated | `marketData.ts` falls back to simulated data if no live provider is configured; KRA panels are demo/mock flows. |

---

## 5. Getting Started

### Prerequisites

- **Node.js** (v20+ recommended; required for `--experimental-websocket` in database checks)
- **npm**
- A **Supabase** project (recommended) or local **PocketBase** binary (`backend/pocketbase.exe` on Windows)

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Environment Variables

Copy `.env.example` to `.env.local` and fill in your values:

```env
# Database Provider: 'supabase' or 'pocketbase'
VITE_DB_PROVIDER=supabase

# Supabase (Dashboard -> Project Settings -> API)
VITE_SUPABASE_URL=https://YOUR_PROJECT_ID.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY

# PocketBase fallback (used only if VITE_DB_PROVIDER=pocketbase)
VITE_POCKETBASE_URL=http://127.0.0.1:8090
```

> **Security Note:** Never prefix `SUPABASE_SERVICE_ROLE_KEY` or other secrets with `VITE_`. Only `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` belong in the browser bundle.

### 3. Run the Application

```bash
# Start the Vite frontend dev server
npm run dev
```

If running with the local PocketBase backend instead of Supabase:

```bash
# Terminal 1: Start PocketBase on port 8090
npm run backend

# Terminal 2: Start Vite frontend
npm run dev
```

---

## 6. Available Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Starts the Vite development server. |
| `npm run build` | Runs `tsc -b`, builds production assets with Vite, and runs `scripts/check-dist-secrets.mjs` to ensure no secrets leaked into `dist/`. |
| `npm run preview` | Previews the production build locally. |
| `npm run lint` | Runs `oxlint` across the codebase. |
| `npm test` / `npm run test:database` | Runs automated database persistence and utility tests (`scripts/test-database.mjs`). |
| `npm run check:database` | Runs live database & schema diagnostics (`scripts/check-database.mjs`). Add `-- --write --full --realtime` on non-production projects to test CRUD + Realtime. |
| `npm run backend` | Starts the local PocketBase server (`backend\pocketbase.exe serve --http=0.0.0.0:8090`). |
| `npm run seed` | Seeds PocketBase using `scripts/seed-pocketbase.mjs`. |

---

## 7. Deployment & Security Overview

- **Supabase Migrations:** Apply migrations in `supabase/migrations/` in chronological order (`20261201_portal_compatibility.sql` through `20261218_directory_invitation_roles.sql`). **Never** apply `supabase/schema.sql` to a hosted/production project (it contains permissive testing policies).
- **Edge Functions:** Deploy `supabase/functions/people-invite` and set `CRM_INVITE_REDIRECT_URL` to your deployed login URL so **People & Access** invitations work.
- **First Admin Setup:** Invite the initial administrator in Supabase Auth and link their UUID to `public.profiles` and `public.user_roles` (`super_admin`) using the bootstrap SQL in `DEPLOYMENT.md`.
- **Build Secret Scan:** `npm run build` automatically scans `dist/` for private keys, service-role JWTs, and demo credentials via `scripts/check-dist-secrets.mjs`.

---

## 8. Documentation Index

For deep dives into specific areas, see the other guides in this repository:

- **Deployment & Operations**
  - [DEPLOYMENT.md](DEPLOYMENT.md) — Current Supabase deployment runbook, first-admin bootstrap SQL, VPS & R2 roadmap, and go-live checklist.
  - [docs/PRODUCTION_PLAN.md](docs/PRODUCTION_PLAN.md) — Full repository audit, module inventory, and proposed 9-role permission matrix.
  - [backend/DEPLOYMENT_GUIDE.md](backend/DEPLOYMENT_GUIDE.md) — Hosting PocketBase on LAN or a Linux VPS.
- **CRM Architecture & Audits**
  - [CRM_BACKEND_AUDIT.md](CRM_BACKEND_AUDIT.md) — Backend & database audit, collection persistence details, and remaining integration gaps.
  - [CRM_ANALYSIS_AND_IMPLEMENTATION_PLAN.md](CRM_ANALYSIS_AND_IMPLEMENTATION_PLAN.md) — Detailed CRM workflow & gap analysis.
  - [CRM_IMPLEMENTATION_REPORT.md](CRM_IMPLEMENTATION_REPORT.md) — Summary of implemented CRM workflows and known limitations.
  - [CRM_DEPLOYMENT.md](CRM_DEPLOYMENT.md) — Isolated PocketBase workspace testing & migration sequence.
  - [CRM_QA_TEST_CASES.md](CRM_QA_TEST_CASES.md) — Manual and integration QA test cases.
- **KRA (KYC Registration Agency) Guides**
  - [KRA_IMPLEMENTATION_REVIEW.md](KRA_IMPLEMENTATION_REVIEW.md) — KRA gap analysis and implementation plan.
  - [KRA_DEMO_WALKTHROUGH.md](KRA_DEMO_WALKTHROUGH.md) — End-to-end KRA demo walkthrough.
  - [KRA_FRONTEND_DEMO_GUIDE.md](KRA_FRONTEND_DEMO_GUIDE.md) — Frontend KRA demo guide.
  - [KRA_REVIEW_USER_GUIDE.md](KRA_REVIEW_USER_GUIDE.md) — KRA review user guide.
