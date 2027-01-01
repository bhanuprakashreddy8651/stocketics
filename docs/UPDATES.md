# Updates

What changed, what is live and what is waiting. Newest first. Bugs are in [DEBUG_LOG.md](DEBUG_LOG.md), working rules in `.claude/skills/stocketics-backend/SKILL.md`.

**Keep the GitHub repository private before pushing this file:** it describes problems that are still open on live.

## Waiting (1 January 2027)

| # | What | Who | Status |
|---|---|---|---|
| 1 | Delete the `CRM_DEMO_LOGINS` secret, then change those accounts' passwords ([BUG-010](DEBUG_LOG.md)) | Owner, Supabase dashboard | Not done |
| 2 | Make the GitHub repository private | Owner | Not done |
| 3 | Replace the Supabase access token and the password that were shared in chat | Owner | After launch, before users are let in (owner's decision, 1 January 2027) |
| 4 | Back up the live database ([guide](BACKUP_AND_APPLY.md)) | Claude | Done 1 January 2027, after item 5. Test restore passed. Uploaded client files are not included |
| 5 | Apply `20270123` (security), then `20270124` (calling queue, invoice numbers) | Applied by someone else | Found on live 1 January 2027, both fixes confirmed |
| 6 | Set up custom SMTP: live can send only 2 emails an hour | Owner | Not done |
| 7 | Raise the minimum password length from 6 to 12 in Supabase | Owner | Not done |
| 8 | Tests for the 37 newer functions | Claude | Done 1 January 2027 on the local copy (`scripts/test-staff-tools.mjs`) |
| 9 | Decide who may read full PAN ([BUG-002](DEBUG_LOG.md)) | Client | Open |
| 10 | Get the code of the live site pushed to GitHub: live has a part (`LeadCounts`) that GitHub does not | Publisher of the live site | Waiting |
| 11 | One lead has no follow-up date and is missing from the calling queue (BUG-004, BUG-005) | Client decides | Open |

## History

### 1 January 2027 · Tests for the staff tools

Tests only. Nothing on live changed.

- New `scripts/test-staff-tools.mjs`: runs the 37 newer functions (profiles, teams, chat, advances, expenses, rules, thoughts, password requests, deleted records) and checks refusals for the main ones.
- `npm test` now has 45 tests in five files, all passing.
- Database updates: none.
- Frontend changes: none.

### 1 January 2027 · Branch `fix/secure-live-database`

Branch not pushed. Both database updates are on live (confirmed 1 January 2027).

- Brought in the five newer commits from GitHub.
- `20270123_close_direct_table_writes.sql`: signed-in users can no longer change records behind the app's back, or reactivate their own account. Notepad and the market list keep working.
- `20270124_follow_up_dates_and_invoice_numbers.sql`: cancelled orders and unanswered calls return to the calling queue; the client record shows the invoice number that was issued.
- Tests: updated for the retired Compliance role and renamed functions. New tests for Notepad, the market list and "Do not call".
- Build: `npm run build` stops if the database address or public key is missing, or if a secret key is used.
- **No frontend changes:** `src/`, `index.html` and `public/` are the same as on GitHub.

### Entry template

```text
### Date · Branch or commit
Live or not:
- What changed and why
- Database updates:
- Tests:
- Frontend changes: none, or what the user approved
```
