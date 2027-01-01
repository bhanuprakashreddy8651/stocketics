# Stocketics CRM

A role-based sales and client onboarding CRM, built with React, TypeScript and Vite on a Supabase database.

## Run it

```powershell
npm install
copy .env.example .env.local   # then fill in the two VITE_ values
npm run dev
```

Then open http://localhost:5173. The database address comes from `.env.local`, so changes made here are changes to that database.

| Command | What it does |
|---|---|
| `npm run build` | Type check, build and scan the build for secrets |
| `npm test` | Automated tests |

## Where things are

| Part | Where |
|---|---|
| Screens, menus and theme | `src/app/` |
| Order data and document reading | `src/onboarding/` |
| Database access | `src/api/` |
| Database rules | `supabase/migrations/` |
| Staff invitations | `supabase/functions/people-invite/` |
| Password links after approval | `supabase/functions/password-link/` |

`docs/CRM_REDESIGN_REPORT.md` covers the workflows, roles and permissions. `DEPLOYMENT.md` explains how to put it live.
`docs/CLIENT_DEMO_READINESS_PLAN.md` covers speed, screen sizes, birthday wishes and the thought for the day.

Never run `supabase/schema.sql` on a live database. It is kept only for the automated tests.
