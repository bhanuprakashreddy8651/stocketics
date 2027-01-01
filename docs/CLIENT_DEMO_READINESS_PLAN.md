# Client demo readiness plan

Goal: the CRM opens quickly, works on any screen size, has no dead controls and gives staff a reason to smile when they sign in.

## 1. Opening after sign-in

| Cause of waiting | What was done |
| --- | --- |
| A blank spinner with no time limit while the sign-in was checked | The check is limited to about 20 seconds and retried once. After that the person gets **Try again** and **Sign in again**. |
| The role was looked up before anything could be shown, on every visit | Someone who was signed in on this device goes straight to their dashboard. The role is checked again in the background, and the database checks it on every request. |
| Losing the connection for a moment could send a signed-in person back to the login page | They stay where they are and the check is repeated later. |
| Each screen's code was fetched only when opened | The first screen is fetched during sign-in, the others shortly after. |
| Going back to a screen loaded everything again | The main lists are kept while the person is signed in, shown at once and then updated. They are cleared at sign-out. |
| Dashboards asked for the same report several times | Matching requests share one answer. |
| The font came from another website before the page could be drawn | The font is part of the CRM. |
| Old CRM data was left in the browser | Removed once at start. |
| On the development computer, cache files were stored on Google Drive | They are kept on the computer's own disk. |

## 2. Screen sizes

- 320 and 375 px (phones), 768 px (tablet upright), 1024 px (tablet on its side), 1366 px (laptop) and 1920 px (desktop).
- Tables become cards at 860 px and below. The menu becomes a drawer. Buttons are at least 38 px high for fingers.

## 3. Working controls

- Figures on dashboards open the list they count, already filtered. Figures that open something carry a small arrow.
- New screens: **My profile** for everyone, **Thoughts** for Super admin, Admin, HR and Manager.
- **Go to a screen** in the top bar (or Ctrl K) opens any screen by typing part of its name.
- The person’s name appears in the sidebar only, no longer in the top bar or the greeting.
- Removed: a leftover "Research calls to approve" figure from the approval step that no longer exists.

## 4. Birthday wishes

1. HR or Admin adds a date of birth in **Employees > Date of birth**, or while adding an employee. Staff can add their own in **My profile**.
2. The CRM finds the birthdays by itself from those dates. On the day (India time) every role except Admin and Super admin sees the popup once after signing in. It is the original CRM’s popup, with balloons and paper cannons. A cake button in the top bar opens it again.
3. Colleagues see names and departments, never the date of birth. People who have left are not included. 29 February is celebrated on the 28th in other years.

## 5. Thought for the day

1. Super admin, Admin, HR and Managers write it from the banner on their first screen, or plan days ahead in **Thoughts**, which lists the thought for each of the next 14 days.
2. Everyone sees it in the slim greeting strip on their first screen.
3. On days without one, a ready-made thought is shown, a different one each day.

## 6. Database change

`supabase/migrations/20270112_birthdays_and_daily_thought.sql` adds one table (`daily_thoughts`) and functions. It changes no existing record.
To undo it: drop the functions `team_today`, `upcoming_birthdays`, `save_thought`, `remove_thought`, `set_birthday`, `birthday_in`, then the table `daily_thoughts`.

## 7. Order of release

1. Apply the database change. 2. Publish the site. 3. Sign in as all nine roles on the live site. 4. Push the same version to GitHub.

## 8. Before the demo

- Add at least one birthday with today's day and month if the popup should be shown.
- Write today's thought.
- Add the plans in **Settings** and give the BDE / RM some leads.
- Switch the demo logins off after the client's review.
