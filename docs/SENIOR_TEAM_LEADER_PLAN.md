# Senior team leader: implementation plan

1 January 2027. **Agreed on 1 January 2027: leave is view only for this role; the other choices are as recommended.**

## 1. What we found

The role still exists in the CRM, but nobody can use it.

| Already there | Missing |
|---|---|
| The role, its menu and a dashboard | Nobody holds the role, on the live CRM or on the sign-in page |
| A "Senior team leader" choice when HR builds a team | Both live teams have it empty |
| They can see every team placed under them | The dashboard is a copy of the Team leader's; it does not compare teams |
| They can give leads, decide lead requests, search clients, raise complaints, read the daily report and use team chat | They cannot see leave requests, check new clients or move a lead between callers |

Problems found by reading the live rules:

1. **Asking for leads leads nowhere.** A senior team leader can ask for leads, but approving it fails, because they belong to no single team.
2. **The role can be left behind.** When a senior team leader leaves the company, their teams still point to them.
3. **No limit or warning.** One person could be given any number of teams, under different managers.
4. **The charts skip this level.** "Who is performing" goes from Manager straight to teams.
5. **No safe way to promote.** A Team leader who becomes senior would still be leading their old team.

## 2. The structure

```
Manager
 ├─ Senior team leader  (usually one, more if needed)
 │    ├─ Team leader 1 ─ BDE / RM members
 │    ├─ Team leader 2 ─ BDE / RM members
 │    ├─ Team leader 3 ─ BDE / RM members
 │    └─ Team leader 4 ─ BDE / RM members
 └─ Team leader ─ BDE / RM members      (small setup, no senior team leader)
```

- One senior team leader looks after up to **4** teams, all under the same manager.
- A manager can have one or more senior team leaders, or none.
- A team without one works exactly as today: the Team leader reports to the Manager.
- If a senior team leader leaves, their teams move straight under the manager at once, and HR can choose a new one in Teams.

## 3. Who does what

| Work | BDE / RM | Team leader | Senior team leader | Manager |
|---|---|---|---|---|
| Call leads | Yes | Yes | No, they lead the teams | No |
| See leads, clients and calls | Own | Own team | All their teams | All their teams |
| See client phone numbers | Yes | Yes | Yes | No |
| Give leads | No | In own team | In all their teams | In all their teams |
| Decide lead requests | No | Own team | **Team leaders and members** | Yes |
| Move a lead to another caller | No | No | **New: inside their teams** | No |
| Check a new client | No | No | **New: for their teams; Admin still can** | No |
| See leave requests | Own | Own | **New: their teams, view only** | Yes |
| Approve leave | No | No | No | Yes, Manager or HR |
| Follow up orders sent back | Own | Own team | **New: message the caller from the order** | View |
| Raise a complaint | Own clients | Team's clients | All their teams' clients | No |
| Message all teams at once | No | No | Yes | Yes |
| Verify payments and KYC | No | No | No, Finance only | No |
| Create teams and employees | No | No | No, HR only | No |

Payments and KYC stay with Finance, so nobody in sales approves their own team's money.

## 4. How the work flows

**Leads:** the pool gives leads to a team. A caller who runs low asks for more. The Team leader, Senior team leader, Manager or HR decides, and the first decision closes the request.

**Missed follow-ups:** a missed call shows to the caller, then the Team leader, and in the Senior team leader's list grouped by team. They can move the lead to another caller with a reason.

**New client:** a BDE adds a client. The Senior team leader or Admin checks it. Then payment, KYC, consent and activation continue as now.

**Leave:** a caller or Team leader asks. The Manager or HR decides, and the first decision is final. The Senior team leader sees the request and the answer, so they can plan the calls, but cannot approve or decline it.

Every move and decision is saved with the name, time and reason.

## 5. Screens

**Dashboard**, in the same style as the others:

1. Greeting and the thought for the day
2. Five figures: verified sales, calls today, interested this month, new clients to check, overdue follow-ups
3. **Your work now**, and the same list behind the bell: missed follow-ups, clients to check, lead requests, orders sent back, uncalled leads
4. **My teams** (new): one card for each Team leader with members, who is active now, calls today, interested, sales and missed follow-ups. The team that needs help comes first. A card opens that team
5. **Who is performing:** teams, then members
6. Clients on the way, and my notes

**Menu:** Dashboard, Daily report, Live market, Team performance | Allocate, Leads, Clients (with a **To check** tab), Complaints | Team chat, Leave requests, Notepad, Rules, My leave, My profile

**Changes for other roles**

- **HR, Teams:** teams are grouped as Manager, Senior team leader, Team leader. Choosing a senior team leader shows "3 of 4 teams". A "Make senior team leader" action first asks who takes over their team.
- **Manager, Admin, HR, Super admin:** "Who is performing" gains a Senior team leaders step. It stays hidden where there are none.
- **Team leader and BDE:** they can see who their senior team leader is.
- **Sign-in page:** one more button, for the Senior team leader.

## 6. Steps

| Step | What is built | Done when |
|---|---|---|
| 1. Rules | One database update for the limits, the new permissions, exits, promotion and the lead request fix | Each permission is tested as allowed for their own teams and refused for others |
| 2. Teams | HR grouping, "3 of 4 teams" and promotion | HR can set up 1 manager, 1 senior, 4 leaders and their members |
| 3. Dashboard | My teams cards, work list, bell and menu | The bell and the dashboard show the same numbers |
| 4. Work screens | Move a lead, clients to check, leave, performance step | Each job can be finished without leaving the screen |
| 5. Full test | The whole structure in the sample CRM, and again with no senior team leader | The whole path from lead to active client passes, on phone and computer, light and dark |
| 6. Go live | Backup, database update, new login, publish, check | Done only after you say yes |

Existing leads, clients, teams and logins are not changed. Teams without a senior team leader keep working as they do now.

## 7. Choices agreed

| Question | Decision |
|---|---|
| Can they approve leave? | No. They only see it; the Manager or HR decides |
| Can they check new clients? | Yes, for their own teams, as well as Admin |
| More than 4 teams? | Not allowed |

Step 6 needs one new shared login. Like the other role buttons it is public, so these buttons must be limited or switched off before real PAN and salary details are stored.
