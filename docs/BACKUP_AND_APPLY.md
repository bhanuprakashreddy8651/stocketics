# Back up the live database, then apply the two waiting updates

**Status: not done.** No backup has been taken. `20270123_close_direct_table_writes.sql` (security) and `20270124_follow_up_dates_and_invoice_numbers.sql` (calling queue and invoice numbers) have not been applied. Until `20270123` is, assume [BUG-006 and BUG-001](DEBUG_LOG.md) are open on live: among other things, a deactivated user with an open session can reactivate themselves.

Project: https://supabase.com/dashboard/project/qzfkxurgautpikzbwyvs

## First: what is in the database?

Run this in the SQL Editor (it only reads):

```sql
select to_regclass('public.leads') is not null as has_tables,
       to_regclass('public.onboarding_cases') is not null as has_latest_screens,
       (select count(*) from auth.users) as logins;
```

- **Both true:** the database is set up. If it holds no records worth keeping, you can skip the backup in step 1 (saving `public-schema.sql` is still useful) and go to step 2.
- **`has_tables` false:** it is a brand-new project. Stop here: the migrations cannot build it on their own ([BUG-007](DEBUG_LOG.md)), so this guide does not apply.

Do this from a network that can reach Supabase. Some office networks block database ports.

## 1. Back up

You need the database password and Docker Desktop running.

1. In the dashboard click **Connect** and copy the **Session pooler** string.
2. In the project folder, open `.env.db.local` (create it if missing) and add one line, with the real password in place of `[YOUR-PASSWORD]`:

   ```text
   SUPABASE_DB_URL=postgresql://postgres.qzfkxurgautpikzbwyvs:[YOUR-PASSWORD]@<pooler-host>:5432/postgres
   ```

   If the password contains characters such as `@ : / ? # %` or a space, percent-encode them (`@` is `%40`). Do not reset the password without checking who else uses it.
3. From the project folder run:

   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\backup-database.ps1
   ```

It writes `backup\<date-time>\`:

| File | Contents |
|---|---|
| `database.dump` | Structure and data of `public`, `auth`, `storage` and the migration history |
| `public-schema.sql` | Readable table definitions, permissions and policies. Use it to undo the fix |
| `contents.txt` | List of what the dump holds |

**The backup holds PAN, bank details and login password hashes.** `backup\` is excluded from Git. Do not email it or put it on a shared drive. Uploaded client documents (Storage files) are **not** included; this fix does not touch them.

## 2. Check before applying

Run in the dashboard **SQL Editor**. Both only read.

```sql
-- Every row must show true in at least one of the last two columns. If not, STOP:
-- the app's functions would no longer be able to save.
select distinct r.rolname, r.rolsuper, r.rolbypassrls
from pg_proc p join pg_roles r on r.oid = p.proowner
where p.pronamespace = 'public'::regnamespace and p.prosecdef;
```

```sql
select version from supabase_migrations.schema_migrations order by version desc limit 5;
-- Expect 20270122 at the top (seen on live on 1 January 2027).
```

Also confirm the live site is the redesigned app. The older one writes to tables directly and would stop saving, so republishing it is no longer a way back.

## 3. Apply

1. Paste the whole of `supabase/migrations/20270123_close_direct_table_writes.sql` into the SQL Editor and run it. It runs in one transaction and deletes no records.
2. Record it, so it is not applied twice later:

   ```sql
   insert into supabase_migrations.schema_migrations(version, name)
   values ('20270123', 'close_direct_table_writes') on conflict (version) do nothing;
   ```
3. Do the same with the whole of `supabase/migrations/20270124_follow_up_dates_and_invoice_numbers.sql`. It changes three functions and no records. Then:

   ```sql
   insert into supabase_migrations.schema_migrations(version, name)
   values ('20270124', 'follow_up_dates_and_invoice_numbers') on conflict (version) do nothing;
   ```

## 4. Check afterwards

```sql
-- Expect only, all for authenticated: plans INSERT, UPDATE; market_symbols INSERT, DELETE;
-- staff_notes INSERT, UPDATE, DELETE.
select grantee, table_name, privilege_type from information_schema.role_table_grants
where table_schema = 'public' and grantee in ('anon','authenticated','PUBLIC') and privilege_type <> 'SELECT'
order by 1, 2, 3;
```

Then sign in to the app and try: record a call, apply for leave, change your display name, add and delete a note in Notepad, and (as Research or Manager) add and remove a share in Live market.

Review these for misuse before the fix. Each should return no rows; look into any that do.

```sql
-- Profiles linked to an employee record that does not point back to them.
select p.id, p.display_name, p.employee_id from public.profiles p
left join public.employees e on e.id = p.employee_id
where p.employee_id is not null and e.auth_user_id is distinct from p.id;

-- Accounts deactivated at some point that are active now.
select distinct p.id, p.display_name from public.audit_logs a
join public.profiles p on p.id::text = a.entity_id
where a.action = 'people.deactivate' and p.access_disabled_at is null;

-- Employees marked Inactive whose login still works.
select p.id, p.display_name, e.id as employee_id from public.employees e
join public.profiles p on p.employee_id = e.id
where e.status = 'Inactive' and p.access_disabled_at is null;
```

This counts leads already stuck by BUG-004 and BUG-005. `20270124` prevents new ones but does not touch these; decide whether to give them a follow-up date.

```sql
select crm_status, count(*) from public.leads
where crm_status in ('Call back','Interested','Follow-up','Not reachable') and coalesce("callbackDate", '') = ''
  and coalesce("assignedToId", '') <> '' group by 1;
```

## If something stops working

Note the exact error. A "permission denied for table" message means the app still writes that table directly. Restore only that table's permission, using the `GRANT` and `CREATE POLICY` lines for it in `public-schema.sql`, and log it in [DEBUG_LOG.md](DEBUG_LOG.md). Do not restore the whole database for a permission problem: that would lose work saved since the backup. Never grant table-wide update on `profiles` again.

## Afterwards

Update the status line at the top of this file, BUG-001 and BUG-003 to BUG-006 in `DEBUG_LOG.md`, and the note in `BACKEND.md`.
