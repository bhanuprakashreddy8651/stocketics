# Workflows to check, one by one

Use the role buttons on the sign-in page to switch roles. Use one test client from start to finish. The checks marked "new" need the version that is not live yet.

## A. The sale, from lead to active client

| No. | Role | Open | Do this | You should see |
|---|---|---|---|---|
| 1 | HR | Lead pool | **Upload file**, or **Add lead** | The lead waits in the pool |
| 2 | Manager | Allocate, Give leads | Choose the team leader, language and number, then **Give leads** | The leads move to the team's pool |
| 3 | Team leader | Allocate, Give leads | Choose the BDE, then **Give leads** | The leads appear for that BDE |
| 4 | BDE / RM | Calling desk | Call and save the result as **Call back**, then **In 1 hour** or an exact time | A popup opens at that time with **Call now** |
| 5 | BDE / RM | Calling desk | Save another lead as **Do not call** | It leaves every list. Only Admin can allow calls again |
| 6 | BDE / RM | Calling desk | **Client is paying**, then **Create order** | The order appears in My clients |
| 7 | BDE / RM | My clients, Needs you | Open the client, add plan, amount, reference and receipt, then **Send to Finance** | Status: waiting for Finance |
| 8 | Finance | Payment verification | Open it, then **Verify payment** | The order goes back to the BDE for the PAN card |
| 9 | BDE / RM | My clients, Needs you | Upload the PAN card, check the details, then **Send to Finance** | Status: waiting for the KYC check |
| 10 | Finance | KYC and consent, Check KYC | Add the KRA status and reference, then **Verify KYC** | The client goes back to the BDE for consent |
| 11a | BDE / RM | My clients, Needs you | **Copy message**, send the terms, **I have sent it**, upload the client's reply, then **Send to Finance** | Status: waiting for Finance to check consent |
| 11b | Finance | KYC and consent, Check consent | Open the reply, then **Approve consent** | The CRM makes the invoice and the client goes back to the BDE |
| 11c | BDE / RM | My clients, Needs you | **Open and save as PDF**, send it to the client, choose how, then **I have sent the invoice** | Status: waiting for Admin to activate |
| 12 | Admin | Onboarding desk, Ready to activate | **Activate** | Status: Active |
| 13 | Research | Subscribers | Look for the client | The client is listed as Active |
| 14 | Manager and Super admin | Dashboard, Daily report, Team performance | Choose the team, then the BDE | The call and the sale are counted |

Before step 11, add the client terms once: Finance, KYC and consent, **Terms**, **New version**.

## B. When something goes wrong in a sale

| No. | Role | Do this | You should see |
|---|---|---|---|
| 15 | Finance | **Reject** a payment or a KYC with a reason | It returns to the BDE under Needs you, with the reason |
| 16 | BDE / RM | Correct it and send it again | It returns to Finance |
| 17 | Admin | Before the payment is verified, open the order and **Cancel order** | It moves to Cancelled |

## C. A client the BDE found without a lead

| No. | Role | Do this | You should see |
|---|---|---|---|
| 18 | BDE / RM | Calling desk or My clients, **Add client** | Waiting for Admin to verify the client |
| 19 | Admin | Onboarding desk, Verify client, **Verify client** | The BDE can add the payment. Continue from step 7 |

## D. After the sale

| No. | Role | Do this | You should see |
|---|---|---|---|
| 20 | Research | Research calls, **New call**, **Share**, later **Close** | Sales roles see the shared call under Market |
| 21 | BDE / RM | My clients, **To renew**, **Renew** (new tab) | A new order starts. KYC is not asked again |
| 22 | BDE / RM or Team leader | Open a client, **Raise a complaint** (new) | It appears under Complaints |
| 23 | Finance | Complaints, **Update**, Resolved, then Closed | The BDE sees the answer under Complaints |

## E. Building the team

| No. | Role | Do this | You should see |
|---|---|---|---|
| 24 | HR | Employees, **Add employee** | The person is in the directory without a login |
| 25 | HR | Employees, **Invite**, choose the role and languages | An invitation email is sent |
| 26 | HR | Teams, **Create team**, choose managers, team leader and members | The team and its chat are ready |

## F. Every day

| No. | Role | Do this | You should see |
|---|---|---|---|
| 27 | Everyone | Dashboard, My notes and reminders: write a note, choose **In 1 hour**, **Add** (new) | The note stays on the dashboard, and a popup opens at the time |
| 28 | Everyone | Tick the note | It moves to Notepad, Done |
| 29 | BDE, Team leader, Senior team leader, Manager | Team chat: send a message (new) | The whole team sees it. A phone number is refused |
| 30 | Manager with two or more teams | Team chat, **Message all my teams** (new) | Every team gets it, marked "To all teams" |
| 31 | BDE / RM | Calling desk, **Ask for leads** | The team leader, Manager, HR or Admin can approve it under Allocate, Requests |
| 32 | BDE / RM | My leave, **Request leave** | Manager or HR approves it. The first decision is final |
| 33 | Admin, then BDE | Admin adds a rule under Rules, the BDE confirms it (new) | Admin sees who has read it |

## G. Money and access

| No. | Role | Do this | You should see |
|---|---|---|---|
| 34 | Finance, then Admin | Expenses, **Add expense**, then **Approve** | It is counted under approved this month |
| 35 | HR, then Finance | Payroll, **Prepare month**, **Send to Finance**, then **Mark as paid** | The salary shows as Paid |
| 36 | HR | Advances: record an advance (new) | It is recovered from the next salary |
| 37 | Any role, then Admin | Sign-in page, forgot password, then Password requests, **Approve** (new) | The reset email is sent |
