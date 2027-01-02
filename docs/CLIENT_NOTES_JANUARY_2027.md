# Handwritten notes, January 2027

| # | Note | What the CRM does now | Where |
|---|---|---|---|
| 1 | Hide the lead phone number in the Team leader dashboard | Only Super admin sees numbers. A caller opens one number at a time for their own lead | Every screen |
| 2 | A client name must not give results in the sidebar search | Search works by mobile number only | Sidebar |
| 3 | All follow-up leads go to a follow-up pool | New screen: overdue, due today, coming up, no date set | Follow-up pool |
| 4 | Show employee names when the manager gives leads | Choose the team, then an employee of that team by name | Allocate |
| 5 | Closed won in the lead pool, with a language dropdown | Total and this month, for all languages or one | Lead pool |
| 6 | Closed won count on the BDE dashboard | Counts a client once, when Finance verifies the first payment | BDE dashboard |
| 7 | BDE asks for leads in several languages | One form, several languages. Each language is answered separately | My leads, Calling desk |

Two gaps closed with them:

- A BDE can see whether each lead request was approved or declined, and why (My leads).
- A manager or admin can pass a follow-up to another caller, including one that nobody holds.

Database update: `supabase/migrations/20270127_follow_up_pool_and_closed_won.sql`.

## Pools filled by call responses

Nobody uploads these. They fill when a caller saves a response, and both are on the Lead pool screen with a language dropdown.

| Response saved | Where the lead goes |
|---|---|
| Interested, Call back, Follow-up, Not reachable | Follow-up leads |
| Closed won | Closed won, "Waiting for first payment". The order starts at once |
| Finance verifies the first payment | Closed won, "First payment done" |
| Not interested, Invalid | Neither pool |
| Do not call | Removed from every list |

Give again: a manager, HR or admin hands past follow-ups to a team or an employee. They arrive as leads to call, with earlier calls and notes. A lead is ready the day after its follow-up date passes, or the day after its last call when no date was set.

Database update: `supabase/migrations/20270128_pools_from_call_responses.sql`.

## The automatic lead flow

1. **Upload.** HR or a manager uploads one Excel or CSV file. Every sheet is read, up to 50,000 rows. Each row is either added or listed with its reason: wrong number, repeated in the file, already in the CRM.
2. **Language.** Taken from the language column, then the letters used, the state, the city, any other column, and last the file or sheet name. Leads without a language are kept and can be moved to one on the Lead pool screen.
3. **Sharing.** Callers who speak the language and are at or below the top-up level take turns until each has a full top-up. New uploads go first.
4. **Response.** The saved response puts the lead in Follow-up leads or Closed won.
5. **Reuse.** A new lead not called in time, or a follow-up whose date passed the number of days in Settings without a call, returns to the pool and goes to another caller first. Notes and history stay. Closed won, Not interested, Invalid and Do not call never return.

Steps 3 and 5 run only while automatic allocation is on. They run after an upload, when a caller opens the calling desk, and with Run automatic now.

Database update: `supabase/migrations/20270129_leads_flow_by_themselves.sql`.

## Native and preferred languages

- HR sets one native language and any number of preferred languages when adding or inviting a BDE / RM or team leader. "Another language" means the person only calls in the preferred ones.
- Automatic allocation gives native language leads first, then the preferred ones.
- "Ask for leads" has a number for each language. While automatic allocation is on, leads in the caller's own languages are given at once. A shortfall stays waiting and is filled by the next upload, oldest request first.
- A request in a language the caller does not have, or while automatic allocation is off, still waits for a team leader, manager or HR.

Database update: `supabase/migrations/20270130_native_and_preferred_languages.sql`.

## Daily calls by SMS (test mode)

1. Research writes a call and chooses Send SMS. Only clients whose plan is running today and matches the call are listed, all ticked.
2. Sending to the first client shares the call, so it appears in Live market for every role that has that screen.
3. Each client has their own Send SMS button, there and under "Active clients today" on the dashboard. A client cannot get the same call twice.
4. Update clients sends "target reached", "stop loss reached" or the closing result to everyone who got the call.
5. SMS sent keeps every message with its text, time, sender and result. Research never sees a mobile number.

Nothing leaves the CRM yet: the database refuses any message that is not marked as a test. Going real needs an Indian SMS provider account, DLT registration with an approved template, and a further update that connects the provider.

Database update: `supabase/migrations/20270131_daily_calls_by_sms.sql`.

## Expenses, sales report, salaries and invoices (update 20270201)

- **Expenses:** HR adds, edits and deletes them. They count at once. Admin and Super admin only view them. Finance no longer sees them.
- **Sales report:** manager, senior team leader, team leader, then team members. Net sales are gross sales divided by 1.18, without the paise.
- **Salary from sales:** Admin sets a percentage for each person. Usual shares: BDE / RM 40%, team leader 45%, senior team leader 47%, manager 50%. A manager is paid on everyone under them. Until Admin sets a percentage, the salary stays fixed.
- **Incentives (BDE / RM only):** the highest step of each day's gross sales, and the highest step of the month's gross sales. The manager or Admin verifies each one. Verified incentives join the next draft salary once.
- **Payroll:** HR prepares it, Finance pays it. Salaries based on sales can be sent only after the month is over.
- **Invoices:** Finance or Admin creates them. Finance, Admin or the client's caller marks them as sent. Finance sees when a caller is on leave.

## Call responses, rest and reuse (update 20270202)

- **Each response asks only what it needs.** Not reachable: the CRM picks the next try. Call back, Interested, Follow-up: a date. Not interested, Invalid: a reason. Do not call: nothing more. Closed won: starts the order.
- **Rest:** missed calls are tried again 1, 2 and 3 days later (never on a Sunday). After the 4th the lead rests 15 days. Not interested rests 30 days, then 60 days. The third time closes it. Admin can change these in Settings.
- **Reuse:** rested leads and old follow-ups go to another caller only when that caller's languages have no new leads left.
- **Closed won** counts clients whose first payment Finance verified. Clients who agreed but have not paid are counted apart.
- **Give again:** HR, the manager or Admin can give ended or unpaid clients to a team or caller, after 3 days without a call or change.

## Numbers, uploads and the steps to an active client (update 20270204)

- The caller sees the client's number as soon as the client is on the calling desk. Each opening is recorded. After 5 clients without a saved result, the next number stays hidden.
- Uploads take PDF, JPG, PNG, WebP and other photos. Large photos become a JPG under 2 MB. PDFs can be up to 5 MB.
- Order: caller sends payment, Finance verifies it, caller uploads the PAN card, Finance checks KYC, caller sends the terms and uploads the client's reply, Finance approves or rejects that reply, Finance or Admin creates the invoice, Admin activates.
- Only Finance can verify payment, KYC and consent.

## Consent (update 20270205)

- The caller sends the terms, uploads the client's written reply and sends it to Finance. A spoken yes is not accepted.
- Finance approves or rejects the reply. After a rejection the caller must upload a new one.
- The database refuses steps out of order: no reply before the terms are sent, no approval before the reply, no invoice before approval.
