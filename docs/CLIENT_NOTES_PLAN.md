# Client notes: implementation plan

> Current status and the plan for what is left: [REMAINING_NOTES_PLAN.md](REMAINING_NOTES_PLAN.md)

Written 30 December 2026 from the four handwritten pages, checked against the current CRM, the live database structure and the old CRM on GitHub.

The pages hold 23 notes. One is a repeat (Admin approves Manager and HR leave) and one is crossed out (Do Not Disturb list and quarantine in the menu), which leaves 21 to deliver. Three more points were added afterwards (22 to 24), so the plan covers 24.

## 1. What each note needs

| # | Note | Today | Change |
|---|---|---|---|
| 1 | Manager, HR and Admin create teams from the employee directory | Only Admin has a team form. The database already has create-team rules for HR and Manager, but no screen uses them | New **Teams** screen |
| 2 | Client numbers hidden from Manager and HR | Both can see full numbers | Hidden in the database, not only on screen |
| 3 | Add 90 days of thoughts at once | One day at a time | Paste or upload up to 90; one shows each day |
| 4 | Manager and HR approve leave; Admin approves Manager and HR leave | HR can decide a manager's leave; Admin cannot decide any | New approval rules |
| 5 | Report of calls made and calls pending | Performance shows calls and sales, not pending calls or responses | New **Calling report** with bar graphs |
| 6 | Salary advances and pending salary | Not in the CRM | New **Salary advances** screen |
| 7 | Full BDE profile with education, Aadhaar and PAN; one change only | Profile holds basic details and birthday | Larger profile, locked after one save |
| 8 | Team group chat | Not in the CRM | New **Team chat** |
| 9 | Notepad for staff | Only research market notes | Private **Notepad** for everyone |
| 10 | Do Not Disturb warning when the lead reaches another caller | The lead leaves the queue for good; no warning | Three-month rest and a warning popup |
| 11 | Popup at the follow-up time | Follow-ups are listed; nothing pops up | Reminder popup at the exact time |
| 12 | Lead requests go to HR, Manager and Team leader | Only Manager and Admin can decide | All three can decide |
| 13 | Password reset goes to Admin first | The link is emailed straight away | Request, Admin check, then the link |
| 14 | Super admin sees manager, team leader and member as a daily report | Flat list of people | **Organisation report** that opens level by level |
| 15 | Market display beside research calls | Not in the CRM | Market panel on the research calls screen |
| 16 | Rules and regulations for BDE and Team leader | Not in the CRM | **Rules** screen, updated by Admin |
| 17 | Password reset for Super admin | Demo account cannot reset | Own secure reset for real Super admin accounts |
| 18 | Manager sees who in the team is active | Not in the CRM | Online, on a call, idle and offline status |
| 19 | Role and sub-role details with day-to-day calling reports | Partly in Performance | Part of notes 5 and 14 |
| 20 | Merge Compliance into Finance | Two roles | Finance does payment, KYC, consent and complaints |
| 21 | Senior team leader replaces Compliance | Not in the CRM | New role above several team leaders |
| 22 | HR can upload leads to the pool | The upload rules allow HR, but HR has no screen for it | New **Lead pool** screen for HR |
| 23 | Record company expenses | Not in the CRM | New **Expenses** screen: Finance records, Admin approves |
| 24 | Choose a team and see each member's lead results | Performance shows calls and sales only | New **Team performance** screen with a team dropdown |

## 2. New role structure

    Super admin
      Admin
        Manager
          Senior team leader      (new)
            Team leader
              BDE / RM
      HR, Finance (with KYC and complaints), Research

- A senior team leader does everything a team leader does, for every team placed under them.
- Compliance is gone. Its logins became Finance logins, and Finance does its work. The Senior team leader role is not built yet.
- A team has one manager, an optional senior team leader, one team leader and its members.

## 3. How the main workflows will run

### Create a team
1. HR, Manager or Admin opens **Teams** and chooses **Create team**.
2. They enter a name and choose the manager, senior team leader and team leader.
3. They tick members in the employee directory, filtered by name, department or language. Anyone already in a team is shown as taken.
4. The team appears at once in allocation, reports and chat. Members can be moved or removed later, and every change is recorded.

The old screen's three tabs are kept: All teams, Create team and Assign members. Its invented labels, such as "NISM certified" and monthly volumes, are left out because they were not real data.

### Hidden client numbers
- Manager and HR see name, city, language, status, caller, plan, payments and history, with the number shown as `Number hidden`.
- The database stops sending the number to these roles, so it cannot be read from the browser either.
- They can still search by a full number they already have. The result confirms the client without printing the number.
- Call records, orders, complaints and search alerts follow the same rule.
- BDE, Team leader, Senior team leader, Admin and Finance keep the number, because they call or bill the client.

### Leave
| Who asks | Who decides |
|---|---|
| BDE, Team leader, Senior team leader, Finance, Research | Manager or HR; the first decision is final |
| Manager, HR | Admin |
| Admin | HR |

Nobody can decide their own leave. The request card follows the old design: person, reason, dates, days, then Approve or Decline. Team leaders can currently change a leave record directly in the database, and that gap is closed.

### Calling report
For Team leader, Senior team leader, Manager, HR, Admin and Super admin, each limited to their own people.
- **Top cards:** calls made, leads never called, follow-ups due, follow-ups missed.
- **Bar graph 1:** calls made and calls pending for every BDE.
- **Bar graph 2:** responses for every BDE: interested, call back, follow-up, not reachable, not interested, do not call.
- **Bar graph 3:** calls for each day in the chosen period.
- **Table:** the same figures, with search and sorting. Selecting a person opens their day-by-day report.

This is built as the **Team performance** screen (note 24):
1. Choose a team in the dropdown, then a team member, or leave both on "all".
2. A manager sees only the teams under them. A team leader sees their own team. HR, Admin and Super admin see every team.
3. For the leads given out in the chosen period, it shows how many are pending, interested, on follow-up, not attended, not interested, invalid, Do not disturb and turned into clients. These always add up to the number given.
4. Selecting any figure lists exactly those leads. The client's number is never sent to this screen.
5. Calls made are counted separately, because one lead can be called many times.

### Lead upload by HR
- HR uploads an Excel or CSV file, or adds one lead by hand. Duplicates and invalid numbers are skipped, as they are for Manager and Admin.
- HR sees the pool as cards by language and state, not as a list of clients with numbers. This keeps note 2.
- Uploaded leads are unassigned. Handing them out follows the allocation rules.

### Expenses
**Finance records expenses and Admin approves them.** Finance already verifies payments, pays salaries and holds the bills, so all money stays in one place. Someone else must approve, so no one person can both enter and accept a cost. HR and managers are not given this work because they would be approving spending by their own teams.
1. Finance enters the date, category, amount, who was paid, how, and the bill number.
2. It waits for Admin, who approves or rejects it with a reason. Nobody can approve an expense they added.
3. Finance can correct a rejected expense and send it again. An approved expense is locked.
4. Only approved expenses count in the totals. Super admin sees everything.

### Lead requests
1. A BDE asks for a language and a number of leads. Team leader, Manager and HR all see it.
2. The first to act decides it, and it closes for the others, so leads are never given twice.
3. A team leader has no access to the company pool. They can give leads from their own team's pool. If it is short, they send the rest to the Manager and HR with one button.
4. The approver sees available leads by language and how many uncalled leads the BDE already has.

### Do Not Disturb
1. A lead asks not to be called. The CRM records the date and who took the call.
2. The number leaves every queue and cannot be allocated.
3. Changed on 30 December 2026: the lead never comes back. It leaves every list and pool, and the number cannot be uploaded again.

### Password reset
1. Staff choose **Forgot password**. The page gives the same answer whether or not the email exists.
2. Admin sees the request with name, role and time, checks with the person, then approves or refuses.
3. On approval, the reset link goes to that person's own work email. Admin never sees a password.
4. Super admin has a direct reset by email, so the company can never be locked out.

### Salary advances
- HR records each advance: employee, amount, date, reason and monthly recovery.
- Manager, HR and Admin see: total advance, recovered, still to recover, and salary pending this month.
- Payroll suggests the recovery automatically and HR confirms it. Managers see only their own team, and advances only, not full salaries.
- The CRM records payments. It does not send money.

### Employee profile
- Personal, contact, education, emergency contact and bank-free identity details, plus Aadhaar and PAN uploads.
- The employee saves once after checking a summary. The profile then locks, and changes go to HR as a request.
- Files are private. Only the employee and HR can open them, and each opening is recorded.

### Team chat
- One group per team, for its members, team leader, senior team leader and manager.
- Messages arrive live, with unread counts in the menu. Phone numbers are blocked in messages so note 2 cannot be bypassed.

## 4. Build stages

| Stage | Notes | Why in this order |
|---|---|---|
| First, separate from the roles | 22, 23, 24 | None of them depends on the role changes |
| 1. Roles and teams | 1, 20, 21 | Every report, approval and chat depends on who leads whom |
| 2. Privacy and approvals | 2, 4, 12, 13, 17 | Closes access gaps before more staff use the CRM |
| 3. Calling | 5, 10, 11, 14, 18, 19 | The client's main point |
| 4. Staff tools | 3, 6, 7, 8, 9, 16 | Independent of each other |
| 5. Market display | 15 | Uses free embedded charts; coverage is checked first |

Each stage: database update, tests for every role on a local sample copy, screens, then checks on computer, tablet and phone in light and dark mode. Each goes live only after approval, with a backup first.

### Built on 30 December 2026, waiting to go live

- HR lead upload, expenses and team performance.
- Teams: HR adds an employee, sends the invitation for their role, then puts them in a team. Admin can look at teams but not change them.
- Admin can add, edit, delete and restore records in every department. Super admin only looks.
- Live market for Super admin, Admin, Research, Manager, Team leader and BDE / RM, with real prices beside each research call.
- Exports: removed from every table for every role, along with the code that made the files. Only importing leads is left.
- Client numbers: the database leaves them out for Manager and HR in every list, search and record, and those logins can no longer read the client tables directly. They can still see a number while typing it in or uploading a file.

## 5. Safety

- No lead, order, employee or payment is deleted. Database changes add to or tighten what is there.
- Role changes need care, because approvals already in progress must move from Compliance to Finance.
- **Before real Aadhaar, PAN or salary details are entered, the public demo buttons must be switched off or limited.** At present anyone who opens the login page can enter as HR and would be able to see them.

## 6. Decisions and assumptions

Decided on 30 December 2026: either Manager or HR approves leave; Do Not Disturb leads never return (changed later the same day); the market display uses free charts, which may be delayed and may not include option prices.


- The crossed-out note about Do Not Disturb and quarantine in the menu is left out.
- "Change only once" means one save by the employee, then HR.
- Numbers stay visible to Admin, Finance and the people who make calls.
- "Active status" means signed in and using the CRM. It does not track screens or location.
