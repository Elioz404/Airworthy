# Airworthy for judges

> **Alpha, run end to end on a live site on 2026-11-15.** The strings below are the exact text the app shows. Times show as `HH:MM` in
> your time zone. Dates such as "Dec 4" depend on the day you run setup (setup day + 21 days).

Five steps, Jira only, one site, about four and a half minutes. Everything happens in a
fictional company-managed project, **Planner Web** (key `PLN`), about calendar sync.

## Before you start

- Install Airworthy on your Jira Cloud site with the [install link](https://developer.atlassian.com/console/install/181ef1e9-eb91-4c4c-8b78-0dbf19b05f4f?signature=AYABeDgV6N0DWuPwG20juD0WgWQAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB%2FZVorxxH0LE02sdGPRHPkwAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDKM%2BsqIVWhiM3KIIGgIBEIA7luX9sTaqw6Uug4npqTIawO9vNFRYkLMG2CsqYl93%2BRpYsM9jQuDoPMINmNEXPOchOiYIih8vffUiQpwAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgHYzrD%2B0LhMKt3sFE7FuvpzAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMFqQHFF3QvCVGdVRiAgEQgDvKPU3xSX64wZ3YsJ%2FEW2TmK%2FPOh7hyw%2Fg%2Bu0nWinKlvlbQIcm9rs53dlD981gd169V7IAZR6CcNNHd7QAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAfWQ230B3UdKdnsQ7qzYzlMAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAyzSuUxpz%2BhRQ2J2jQCARCAO1Ajg%2Bp6xU50V32eWpyIWbtiv%2BA2H8a3pPtK6a4qFWYVbjhYpOC2%2B%2F8jki1Htnfq0XyjKCY7HY0BNbHBAgAAAAAMAAAQAAAAAAAAAAAAAAAAALmhQfuXs8dN2NAu5a4roBr%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADLDcg3DJoxLyLK1U5t9IkWWE2%2BBcKPZrSAjbfsIXU5sOR18DYlx2ykCeLUnGRfEt9rV84B4A3NZc%2Fnh8PL40GzJ%2F8c%3D&product=jira) (also in [README.md](README.md#install-judges)).
  You need to be a site admin: the setup creates a project, and Jira checks your own rights.
- The site must not already have a project with key `PLN`. If it does, Setup says so and
  creates nothing.
- Open any project → **Apps** → **Known issues by release**, tab **Setup**.

## The example issues

Jira assigns the keys in a new project in creation order, so on a fresh `PLN` project they are:

| Key | Type | Summary | After setup |
|---|---|---|---|
| PLN-1 | Task, Done | "Sync retry job deduplicates and re-sends failed deliveries" | The workaround three known issues rest on |
| PLN-2 | Bug, Recurring events, Done | "Recurring meeting exceptions lost after re-sync" | Known issue in 4.1, owner Luis P., Holding |
| PLN-3 | Bug, Google sync, Done | "Google sync duplicates events after token refresh" | Known issue in 4.2, owner Ana R., Holding |
| PLN-4 | Bug, Outlook sync, In Progress | "Outlook invites re-sent after sync retry" | Known issue in 4.2, owner Ana R., Holding |
| PLN-5 | Bug, Notifications, In Progress | "Reminder sent twice for all-day events" | Fix moved 4.3 → 4.4 by the setup itself: No owner yet |

PLN-2, PLN-3 and PLN-4 rest on: PLN-1 stays in Done · fix ships in 4.3 · due &lt;setup day + 21&gt;.
Ana R. and Luis P. are display labels on the example cards, not Atlassian accounts; you become
an owner through your own decisions. Every example issue carries the label `airworthy-example`.

## The five steps

### 1. Set up the example (≤ 45 s)

Press **"Set up example project"**. Before anything is written you see:

> "Will create: 1 project, 4 versions, 5 issues"

Confirm. Open the new project **Planner Web** → **Apps** → **Known issues by release**:

> "4.1 · 1 known issue · holding"
> "4.2 · 2 known issues · holding"
> "4.3 · upcoming · 1 with no owner yet"
> "as of HH:MM · computed when you open it"

Under "Fix version moves" the setup's own move of PLN-5 is listed, attributed to "example setup".

### 2. Create a matching bug (30 s)

In PLN, create a **Bug** with component **Google sync** and Affects version **4.2**. Open it:

> "Known issue in 4.2 · Google sync duplicates events after token refresh"
> "Workaround in place (PLN-1) · Fix in 4.3, due Dec 4 · Owner: Ana R."

Airworthy adds a "relates to" link from the new bug to PLN-3. PLN-3 now shows
"Seen in 1 incoming bug".

### 3. Let the fix slip (30 s)

On **PLN-4**, change Fix version from 4.3 to 4.4. Its card shows "Needs a decision" and:

> "Fix moved 4.3 → 4.4 by &lt;you&gt; at HH:MM · nobody decided"

with the buttons "Bring the fix forward", "Keep, with new terms" and "Withdraw it".

### 4. Touch the workaround (90 s)

Open **PLN-1** and read it:

> "Holding up 3 known issues in 4.1 and 4.2"
> "Moving this out of Done asks them to decide."

Move PLN-1 out of Done. It now reads:

> "3 known issues need a decision"

Open the bug from step 2:

> "Workaround not holding since HH:MM · escalate to Ana R."

Run this JQL; it returns 3 issues (PLN-2, PLN-3, PLN-4):

```
knownIssueState = "needs-decision"
```

Move PLN-1 back to Done. It reads:

> "2 holding · 1 needs a decision"

(PLN-4 still has its fix moved; nothing closes or returns to Holding by itself without a decision.)

If a card was open while you made a change, press **"Check now"** on it: every card is
recomputed from Jira when it opens or when you press it.

### 5. Release, decide, clean up (60 s)

In **Releases**, release **4.3**. PLN-2, PLN-3 and the bug from step 2 show "Fixed in 4.3".
PLN-4 (still in progress) shows "Needs a decision · also in 4.3".

On PLN-4 press **"Keep, with new terms"**. The terms are prefilled as
"PLN-1 stays in Done · fix ships in 4.4 · due &lt;date&gt;" (the due date moves 42 days later,
e.g. "Jan 15"), with the preview "Will change: PLN-4 terms → ... · owner &lt;you&gt;". Confirm.
PLN-4 shows "Holding" with you as owner, and gets one comment
"Known issue terms changed by &lt;you&gt;: ...".

Back in any project's **Known issues by release** → **Setup**, press **"Clean up example"**:

> "Nothing left behind"

The example issues and the project are deleted. A JQL on the label returns 0 issues:

```
labels = airworthy-example
```

## Optional

- **Own it.** On **PLN-5** (No owner yet), press **"Own it"**, tick the proposed terms and
  confirm: "Will change: PLN-5 owner → &lt;you&gt; · rests on ...".
- **Bring the fix forward.** Instead of "Keep, with new terms" in step 5, press
  "Bring the fix forward" on PLN-4 before releasing 4.3: "Will change: PLN-4 Fix version 4.4 → 4.3".
  After 4.3 is released the button is disabled with "4.3 is already released".
- **Edited cache.** Change the `knownIssue` entity property on PLN-3 through the REST API, then
  reopen the issue: the card shows "Recomputed: the stored state didn't match" and the property
  is rewritten.
- **Policy.** Add the label `security` to a new open bug and try **"Ship as a known issue"**
  from the issue "..." menu: "Can't be shipped as a known issue under your policy." The policy
  (labels and components) is editable in Setup and applies to that project only.
- **Ship your own.** On any other open bug in PLN, use **"Ship as a known issue"**: the terms
  are proposed from its links and versions, you tick and confirm.

- **Advance clock.** The clock is kept per project, so do this from PLN itself: open PLN →
  **Known issues by release** → **Setup** → **Advance clock** and press **+14 days** twice (the
  example's due date is 21 days after setup; best before step 5, while PLN-4 keeps its original
  terms). The section reads "This project (PLN) is evaluated 28 days ahead of the real clock".
  PLN-4 reads "Known issue in 4.2 · Needs a decision" and "Past due · &lt;date&gt;", and every
  card and the release list of PLN show "SIMULATED +28 days". Only PLN's evaluation moves; times
  written to Jira stay real. The `knownIssue` property carries `simulated: true`, so a JQL user
  can tell, and a decision taken meanwhile is stored as made on a simulated state. Needs
  Administer project on PLN. **Reset** goes back to the real clock.

- **Battery eval (local, no site needed).** `npm ci && npm run eval` prints
  "Naive rule chain: 1/7 · Airworthy: 7/7" and "States only (card states and JQL count): naive
  rule chain 2/7 · Airworthy 7/7". The baseline is the deliberately simple chain of
  [naive-rules.md](test/fixtures/battery/naive-rules.md), not the best a team could build. Read
  as "whose state is set" excluding fixed bugs (`--fixed-out-of-scope`), B-3 also passes on states
  only (3/7). The eval runs the reconcile after every step; on a site it runs every five minutes,
  so a property edited by REST is repaired within that interval (`--reconcile clock`: 6/7).
  More in [README.md](README.md#battery-airworthy-against-a-naive-rule-chain).

- **Rovo agent.** If your site has Rovo: open Rovo Chat → Browse agents → **Airworthy** and ask
  "Can I close PLN-1?". It answers from the same evaluation as the card: "Holding up 3 known
  issues in 4.1 and 4.2; owners Ana R. and Luis P.; moving it out of Done asks them to decide."
  Also try "Which known issues are in 4.2?" and, after step 3, "Why does PLN-4 need a decision?".
  The agent only reads, as you: an issue you cannot see answers "Not found".

A real due date
passing is picked up by the five-minute reconcile with nobody touching anything ("Past due ·
&lt;date&gt;").

## Scopes and why

| Scope | Used by |
|---|---|
| `read:jira-work` | Every card open, "Check now", the release list, the three event triggers, the five-minute reconcile and the Rovo agent's read-only actions: issues, changelogs, versions, links, projects, your permissions |
| `write:jira-work` | JQL cache properties; the "relates to" link on a matching bug; "Bring the fix forward" (fix version edit); "Keep, with new terms" and "Withdraw it" (one comment each); "Set up example project" / "Clean up example" (example issues) |
| `storage:app` | Forge KVS: cards, decisions, matches, fix version moves, policy, simulated clock days, the list of example items |
| `manage:jira-project` | "Set up example project" and "Clean up example" only: the example project, its versions and components |
| `write:project:jira`, `read:project:jira` | "Set up example project" and "Clean up example" only: create and delete the example project (Jira also requires a Jira admin) |
| `read:object:jira`, `write:object:jira`, `delete:object:jira` | Teamwork Graph connector only (layer 2, off the judge path): write and delete one document per known issue. Nothing is written unless an organization admin connects it |

No `manage:jira-configuration`, no user-read scope, no external egress.
