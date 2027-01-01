---
name: stocketics-backend
description: Rules for working on the Stocketics backend (Supabase). Use for any change to supabase/migrations, SQL functions, RLS policies, roles or permissions, the people-invite Edge Function, src/api, src/onboarding, or when fixing a data, permission or workflow bug in this project.
---

# Stocketics backend work

The backend is Supabase. Do not add a separate server unless the user asks for one.

## Before changing anything

0. Run `git fetch` and compare with `origin/main`. If it is ahead, bring it in first: live is published from there.
1. Read `docs/UPDATES.md` for the current state, then `docs/DEBUG_LOG.md`: the "Never repeat" list and any related entry.
2. Read the relevant section of `docs/BACKEND.md`.
3. Find the latest definition of what you are changing: search all of `supabase/migrations/` for its name. Later files redefine or patch earlier ones.

## Making a database change

1. Add a new file in `supabase/migrations/`. Its number must sort after the newest file on `origin/main` **and** on live (`20270125_...` or later). Do not trust `supabase migration new`: today's date can sort before applied files.
2. Wrap it in `begin; ... commit;` and end with `notify pgrst, 'reload schema';` before `commit`.
3. New write logic goes in a `security definer` function with `set search_path = ''`, a role check (`require_role`), a row lock (`for update`) and a check of the current step.
4. `revoke all ... from public, anon` then `grant execute ... to authenticated`. Changing arguments means `drop function` first, then grant again.
5. New tables: enable RLS, revoke all, grant only what is read, add the `audit_business_change` trigger (see the end of `20270108`).
6. **Do not change the frontend** (`src/`, `index.html`, `public/`) unless the user asks for it. Keep function names, arguments and results the same so the current screens keep working. If a screen must change, say so and ask.
7. To change one line of an existing function, patch its current definition and raise an error if the line is not found (see `20270124`). Do not paste an older copy over it.
8. Before revoking a table permission, search `src/` for direct writes and keep the ones the app uses.

## Safety

- `.env.local` may point at the **live** database. Do not run `npm run check:database -- --write`, `supabase db push` or a function deploy unless the user asks in this conversation.
- Never run `supabase/schema.sql` on a real database. Never edit an applied migration.
- Never save passwords, tokens or keys in any file. If the user pastes one, tell them to replace it.
- Never print keys, or PAN, Aadhaar or bank values.
- Test with made-up data only.

## Verify

1. `npm test`. It applies every migration to an in-memory database and runs the permission tests. Add a test for your change to `scripts/test-permissions.mjs`, including who must be refused.
2. `npm run build`.
3. The in-memory copy imitates Supabase. Say what was only tested there, and never call a change live until it has been applied.

## After the change

- Bug fixed or found: update `docs/DEBUG_LOG.md` using its template. A fix is "Fixed" only when tested; otherwise keep it Open and note the change.
- Function, table, role or flow changed: update `docs/BACKEND.md`.
- Every change: add an entry at the top of the history in `docs/UPDATES.md` and correct its "Waiting" list.
- New mistake worth avoiding: add one line to "Never repeat".
