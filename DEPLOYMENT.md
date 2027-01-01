# Put Stocketics CRM live

Written 29 December 2026. The app is a static site (`dist/`) that talks directly to Supabase. There is no other server to run. The earlier VPS and PocketBase plan is in Git history.

Do the steps in order. **Do not let staff in before step 2 is finished**: without it, a deactivated user can switch their own access back on ([BUG-006](docs/DEBUG_LOG.md)).

> **The CRM is already live** (checked 1 January 2027). Read [docs/UPDATES.md](docs/UPDATES.md) for what is waiting and what to do first.

## 1. Connect the app to the database

1. Supabase dashboard > Project Settings > API: copy the project address and the **publishable (anon)** key. Never use the secret or service-role key.
2. Copy `.env.example` to `.env.local` and fill in `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. Git ignores this file.
3. Run `npm run dev` and sign in at http://localhost:5173. This is the live database: whatever you save is real.

## 2. Update the database

Follow [docs/BACKUP_AND_APPLY.md](docs/BACKUP_AND_APPLY.md): back up, run its checks, then apply `20270123` and `20270124`.

## 3. Set up sign-in and invitations

In the Supabase dashboard, with `https://<site>` as the final address of the CRM:

1. Authentication > URL Configuration: set the Site URL to `https://<site>` and add `https://<site>/auth/set-password` to the redirect URLs.
2. Authentication > Sign In / Providers: turn off new user signups. Access is by invitation.
3. Authentication > Emails: set up custom SMTP. Supabase's built-in sender is only for testing and allows very few emails.
4. Edge Functions > Secrets: set `CRM_INVITE_REDIRECT_URL` to `https://<site>/auth/set-password`.
5. Deploy the invitation service: `npx supabase functions deploy people-invite --project-ref <project-ref>`.

If the project has no administrator yet, use "First administrator" below.

## 4. Publish the site

Both hosts build from Git, so commit and push first. Include the **new** files (`git add` them; `git commit -a` leaves them out and the build fails). Before pushing, make sure the GitHub repository is private, or finish step 2: `docs/DEBUG_LOG.md` describes a security hole that stays open on the live database until then.

Finish step 2 before publishing as well. Without `20270124`, a lead saved as "Not reachable" with no date drops out of the calling queue.

Choose one. Both already have their settings in this repository.

| | Vercel (`vercel.json`) | Cloudflare (`wrangler.jsonc`, `public/_headers`) |
|---|---|---|
| Build command | `npm run build` | `npm run build` |
| Output | `dist` | `dist` |
| Publish | Import the Git repository | `npx wrangler deploy`, or connect the Git repository |

Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` as **build** variables. They are built into the app, so changing them needs a new build. The build stops with a message if either is missing or if a secret key is used.

## 5. Check the live site before inviting everyone

The automated tests imitate Supabase, so these need one real pass:

- [ ] Sign in, reload the page, and sign out.
- [ ] "Forgot password" email arrives, and its link opens the new password screen.
- [ ] Invite one test employee; the email arrives and they can set a password.
- [ ] As that employee: record a call and create an order, then upload a PDF and open it again.
- [ ] As Finance, Compliance and Admin: take that order through to an active subscription.
- [ ] Deactivate the test employee and confirm they can no longer use the CRM.

Then invite the rest from **People > Without a login**.

## Going back

Republish the previous version of the site from the hosting dashboard. Do not go back to a version from before the redesign: it writes tables directly, which the database now refuses. For the database, see "If something stops working" in the backup guide.

## First administrator

Only for a project with no active administrator. Invite the person in Authentication > Users, then run this once in the SQL Editor with their user ID.

```sql
begin;
select pg_advisory_xact_lock(417043, 1);
do $$
declare first_admin uuid := '<verified-auth-user-uuid>';
begin
  if exists (select 1 from public.profiles p join public.user_roles r on r.user_id = p.id
      where p.access_disabled_at is null and r.role in ('admin', 'super_admin')) then
    raise exception 'An active administrator already exists';
  end if;
  insert into public.profiles(id, display_name)
    values (first_admin, 'CRM Administrator')
    on conflict (id) do nothing;
  if not exists (select 1 from public.profiles where id = first_admin and access_disabled_at is null) then
    raise exception 'The administrator profile is deactivated';
  end if;
  insert into public.user_roles(user_id, role)
    values (first_admin, 'super_admin') on conflict do nothing;
  insert into public.audit_logs(action, entity_type, entity_id, after_data)
    values ('people.bootstrap_admin', 'profiles', first_admin::text,
      jsonb_build_object('role', 'super_admin', 'source', session_user));
end $$;
commit;
```

## Not in place yet

Scheduled backups with a tested restore, a separate staging project, automatic test runs, error monitoring and a load test. See section 7 of [docs/BACKEND.md](docs/BACKEND.md).
