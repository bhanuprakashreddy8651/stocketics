---
name: stocketics-backend
description: Rules for working on the Stocketics backend (Supabase). Use for any change to supabase/migrations, SQL functions, RLS policies, roles or permissions, the people-invite Edge Function, src/api, src/onboarding, or when fixing a data, permission or workflow bug in this project.
---

# Stocketics backend work

The backend is Supabase. Do not add a separate server unless the user asks for one.

## Before changing anything

1. Read `docs/DEBUG_LOG.md`: the "Never repeat" list and any related entry.
2. Read the relevant section of `docs/BACKEND.md`.
3. Find the latest definition of what you are changing: search all of `supabase/migrations/` for its name. Later files redefine or patch earlier ones.

## Making a database change

1. Add a new file in `supabase/migrations/`. Its number must sort after the newest file (`20270112_...` or later). Do not trust `supabase migration new`: today's date can sort before applied files.
2. Wrap it in `begin; ... commit;` and end with `notify pgrst, 'reload schema';` before `commit`.
3. New write logic goes in a `security definer` function with `set search_path = ''`, a role check (`require_role`), a row lock (`for update`) and a check of the current step.
4. `revoke all ... from public, anon` then `grant execute ... to authenticated`. Changing arguments means `drop function` first, then grant again.
5. New tables: enable RLS, revoke all, grant only what is read, add the `audit_business_change` trigger (see the end of `20270108`).
6. Update the screen in `src/app/screens/` in the same change. Call functions with `call()` from `src/app/core.tsx`.

## Safety

- `.env.local` may point at the **live** database. Do not run `npm run check:database -- --write`, `supabase db push` or a function deploy unless the user asks in this conversation.
- Never run `supabase/schema.sql` on a real database. Never edit an applied migration.
- Never print keys, or PAN, Aadhaar or bank values.
- Test with made-up data only.

## Verify

1. `npm test`. It applies every migration to an in-memory database and runs the permission tests. Add a test for your change to `scripts/test-permissions.mjs`, including who must be refused.
2. `npm run build`.
3. The in-memory copy imitates Supabase. Say what was only tested there, and never call a change live until it has been applied.

## After the change

- Bug fixed or found: update `docs/DEBUG_LOG.md` using its template. A fix is "Fixed" only when tested; otherwise keep it Open and note the change.
- Function, table, role or flow changed: update `docs/BACKEND.md`.
- New mistake worth avoiding: add one line to "Never repeat".
