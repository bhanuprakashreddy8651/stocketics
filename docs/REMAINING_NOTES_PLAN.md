# Client notes: status

30 December 2026. **All 24 points are built in this folder. Points 1 to 24 below are not live until the steps in section 3 are done.**

## 1. Where to find each note

| # | Note | Where it is |
|---|---|---|
| 1 | Teams from the employee directory | HR: Teams |
| 2 | Client numbers hidden from Manager and HR | Every screen; the database leaves the number out |
| 3 | 90 days of thoughts at once | Thoughts, **Add many**: paste a list or use a file |
| 4 | Leave approval | Leave requests |
| 5 | Calls made and pending | Team performance, Daily report |
| 6 | Salary advances and pending salary | Advances. Payroll fills in the monthly recovery |
| 7 | Full staff profile, Aadhaar and PAN | My profile. HR: Employees, **Profile** |
| 8 | Team chat | Team chat: members, leaders and manager |
| 9 | Notepad | Notepad, in every role |
| 10 | Do not call | Calling desk. The lead leaves for good |
| 11 | Popup at the follow-up time | Opens on any screen. Dashboard and calling desk count down to the next call |
| 12 | Lead requests | Allocate, **Requests**: Team leader, Manager and HR |
| 13, 17 | Password reset through Admin | Password requests, for Admin and Super admin |
| 14, 19 | Manager, senior leader, leader, member, day by day | Daily report. Open a name for each day and call |
| 15 | Market beside research calls | Live market |
| 16 | Rules and regulations | Rules. Admin writes, callers and leaders confirm |
| 18 | Who is active | Daily report, **Who is active** |
| 20 | Compliance merged into Finance | Finance: KYC and consent |
| 21 | Senior team leader | New role. HR invites them and chooses them in Teams |
| 22 | HR uploads leads | Lead pool |
| 23 | Expenses | Expenses |
| 24 | Choose a team and see each member | Team performance |

## 2. Rules decided

- **Do not call:** the lead leaves the caller, the team and the pool, and so does any other lead with the same number. The record is kept hidden, so a later upload cannot bring the number back. Only Admin can see it, and can undo a wrong click.
- **Follow-up popup:** closing it puts it off for 5 minutes. It waits while a call timer runs or a form is open. Calls missed in the last 24 hours are shown together; older ones are in Overdue follow-ups.
- **Lead requests:** the first person to decide closes the request. A Team leader gives from their own team pool, the others from the main pool.
- **Staff profile:** saved once, then locked. HR can change it or open it for one more change. Only the last 4 characters of Aadhaar and PAN are stored as text. Files are open to the person and to HR, Admin and Super admin.
- **Advances:** a Manager sees their own teams, without the salary amount.
- **Who is active:** shows use of the CRM only. Idle means nothing touched for 5 minutes.

## 3. Before going live

1. Back up the live database, then apply updates `20270115` to `20270120` in order. `20270119` must be saved on its own first.
2. Publish the functions `people-invite`, `password-link` and `market`.
3. Publish the site, then push the same version to the new GitHub.
4. **Limit or switch off the public demo buttons before real Aadhaar, PAN or salary details are added.** Anyone can use them to enter as HR or Admin.

## 4. Known limits

- The popup needs the CRM open in a browser. It cannot appear when the browser is closed.
- Someone technical could still ask Supabase for a reset email to their own address without approval. The link only ever goes to that account's own email. Closing this needs an email check switched on in Supabase.
- Option prices come from Research until a paid data account such as Kite is connected.

## Added on 30 December 2026 (local, not live)

- Notes and reminders on every dashboard, with tick to finish. Notepad has Open, Reminders and Done.
- Team chat: member list, dates between days, and one message to all teams for managers and senior team leaders.
- Complaints screen for BDEs and team leaders. Finance answers, the caller follows.
- "To renew" tab in My clients.
- Step-by-step checks: WORKFLOWS.md.
