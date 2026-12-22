# Airworthy for judges

[Install Airworthy](README.md#install-judges) · Production 4.7.0 · [Verification history](README.md#live-site-log)

Five steps, Jira only, one site, **about five minutes** once the app is installed. Everything
happens in a fictional company-managed project, **Planner Web** (key `PLN`), about calendar sync.

The quoted strings are the exact text the app shows. Times show as `HH:MM` in your time zone.
Dates such as "Dec 4" depend on the day you run setup (setup day + 21 days, in UTC). Production
`4.0.0` (installed via the link below on an English Jira Cloud site) was run across all five
steps end to end, including the Rovo agent, "Advance clock" and "Clean up example"; see the
[Live-site log](README.md#live-site-log).

## Before you start

- **Install** Airworthy on your Jira Cloud site with the [install link](https://developer.atlassian.com/console/install/181ef1e9-eb91-4c4c-8b78-0dbf19b05f4f?signature=AYABeDgV6N0DWuPwG20juD0WgWQAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB%2FZVorxxH0LE02sdGPRHPkwAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDKM%2BsqIVWhiM3KIIGgIBEIA7luX9sTaqw6Uug4npqTIawO9vNFRYkLMG2CsqYl93%2BRpYsM9jQuDoPMINmNEXPOchOiYIih8vffUiQpwAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgHYzrD%2B0LhMKt3sFE7FuvpzAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMFqQHFF3QvCVGdVRiAgEQgDvKPU3xSX64wZ3YsJ%2FEW2TmK%2FPOh7hyw%2Fg%2Bu0nWinKlvlbQIcm9rs53dlD981gd169V7IAZR6CcNNHd7QAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAfWQ230B3UdKdnsQ7qzYzlMAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAyzSuUxpz%2BhRQ2J2jQCARCAO1Ajg%2Bp6xU50V32eWpyIWbtiv%2BA2H8a3pPtK6a4qFWYVbjhYpOC2%2B%2F8jki1Htnfq0XyjKCY7HY0BNbHBAgAAAAAMAAAQAAAAAAAAAAAAAAAAALmhQfuXs8dN2NAu5a4roBr%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADLDcg3DJoxLyLK1U5t9IkWWE2%2BBcKPZrSAjbfsIXU5sOR18DYlx2ykCeLUnGRfEt9rV84B4A3NZc%2Fnh8PL40GzJ%2F8c%3D&product=jira) (also in
  [README.md](README.md#install-judges)).
  Installing an app needs a site or organization admin, or a Jira admin on a site that lets
  product admins install apps.
- **Be a Jira admin.** The setup creates a project as you, so Jira checks your own rights
  (the "Administer Jira" global permission). Setup checks this before it writes anything and
  says so if you are not. An organization admin is needed only to connect the Teamwork Graph,
  which is optional and not part of the five steps.
- **Allow the consent popup.** The first time a panel reads Jira for you, it shows
  **"Allow access"**, which opens an Atlassian consent window. If your browser blocks that popup,
  allow popups for your Atlassian site or use another browser (some built-in app browsers block it).
- **Have one company-managed project to start from.** The Setup tab is on a project page, so you
  open it from an existing project. If the site has no company-managed project, create any one
  first.
- **Key `PLN`.** The example is created with key `PLN`. If that key is already held on the site
  (by a project, a project in the trash, or a renamed project), Setup takes the next free key from
  `PLN2` to `PLN9` and names it in its "Created ..." line; read `PLN2-1` for `PLN-1` and so on
  below. Only if all of them are held does Setup stop and create nothing.
- **Where things are.**
  - Project page: in the project sidebar, **Apps** (on some sites under **More**) →
    **Known issues by release**. It has two tabs: **Known issues by release** and **Setup**.
  - The card: the **Known issue** panel in the issue view's sidebar. It starts collapsed; expand it.
  - "Ship as a known issue": the issue's **•••** menu.
- **Any Jira language.** Jira's own UI can be in any language (the live run used a Spanish UI):
  the app finds bug types and done statuses by id. The app's own text is in English.
- **Same-view changes.** Jira does not tell the card panel about a change you make in the same
  view. **If the card has not changed, wait a few seconds and press "Check now"**: every card is
  computed again from Jira when it opens and when you press it. JQL results are written by the
  app's triggers, which run a few seconds after each change, so a JQL count can lag by seconds.
- **Rovo** is needed only for the optional agent questions.

## The example issues

Jira assigns the keys in a new project in creation order, so on a fresh `PLN` project they are:

| Key | Type | Summary | After setup |
|---|---|---|---|
| PLN-1 | Task, Done | "Sync retry job deduplicates and re-sends failed deliveries" | The workaround three known issues rest on |
| PLN-2 | Bug, Recurring events, Done | "Recurring meeting exceptions lost after re-sync" | Known issue in 4.1, owner Luis P., Holding |
| PLN-3 | Bug, Google sync, Done | "Google sync duplicates events after token refresh" | Known issue in 4.2, owner Ana R., Holding |
| PLN-4 | Bug, Outlook sync, open (not Done) | "Outlook invites re-sent after sync retry" | Known issue in 4.2, owner Ana R., Holding |
| PLN-5 | Bug, Notifications, open (not Done) | "Reminder sent twice for all-day events" | Fix moved 4.3 → 4.4 by the setup itself: No owner yet |

PLN-2, PLN-3 and PLN-4 rest on: PLN-1 stays in Done · fix ships in 4.3 · due &lt;setup day + 21&gt;.
PLN-4 and PLN-5 stay in the project's first status. Ana R. and Luis P. are display labels on the
example cards, not Atlassian accounts; you become an owner through your own decisions. Every
example issue carries the label `airworthy-example`.

## The five steps

### 1. Set up the example (about 1 min)

Open any company-managed project → **Apps** → **Known issues by release** → tab **Setup** and
press **"Set up example project"**. Before anything is written you see:

> "Will create: 1 project, 4 versions, 5 issues"

Press **Confirm**. The setup runs in four short parts and shows each one, for example
"Setting up the example, step 1 of 4: the project, versions and components". When it is done:

> "Created Planner Web (PLN). Open it: Apps > Known issues by release"

Press **"Open PLN"**, then **Apps** → **Known issues by release**:

> "4.1 · 1 known issue · holding"
> "4.2 · 2 known issues · holding"
> "4.3 · upcoming · 1 with no owner yet"
> "as of HH:MM · computed when you open it"

Under "Fix version moves" the setup's own move of PLN-5 is listed:
"1 moved out of 4.3 by example setup at HH:MM · no owner yet".

If a part fails (for example a slow site), Setup reads "The example setup stopped before it
finished. Continue it, or clean up what it created so far." Press **"Continue setup"**, or
**"Clean up example"** and then set up again.

### 2. Create a matching bug (45 s)

If the card has not changed, wait a few seconds and press **"Check now"**.

In PLN, open the full **Create** dialog (the **+ Create** button, not the quick create on the
board) and create a **Bug** with **Component** "Google sync" and **Affects version** "4.2" set in
that dialog. If that dialog has no **Affects versions** field, create the Bug, then set Component
and Affects version on the bug itself: it is matched on that edit.
Open the new bug and expand **Known issue**:

> "Known issue in 4.2 · Google sync duplicates events after token refresh"
> "Workaround in place (PLN-1) · Fix in 4.3, due Dec 4 · Owner: Ana R."

Airworthy adds a "relates to" link from the new bug to PLN-3. PLN-3 now shows
"Seen in 1 incoming bug".

**Optional review test (4.7.0).** Create a separate Bug titled "Duplicate events after Google
token refresh". Before clicking Create, select both **Google sync** and **Outlook sync** in
Components and set **Affects versions** to **4.2**. Use Full view if needed. Open the new
report and expand **Known issue**. You should see two candidates and no automatic link.
Choose **Review PLN-4**, then **Cancel**. Choose **Review PLN-3** and **Confirm PLN-3**.
Reload Jira. Only PLN-3 should appear under Linked work items, and the card should show
Google sync guidance. This adds a second incoming report to PLN-3.

### 3. Let the fix slip (30 s)

If the card has not changed, wait a few seconds and press **"Check now"**.

On **PLN-4**, change Fix version from 4.3 to 4.4. Its card reads
"Known issue in 4.2 · Needs a decision" and:

> "Fix moved 4.3 → 4.4 by &lt;you&gt; at HH:MM · nobody decided"

with the buttons "Bring the fix forward", "Keep, with new terms" and "Withdraw it".

### 4. Touch the workaround (90 s)

If the card has not changed, wait a few seconds and press **"Check now"**.

Open **PLN-1**. After step 3 its card reads:

> "2 holding · 1 needs a decision"
> "Owners: Ana R., Luis P."
> "Moving this out of Done asks them to decide."

with links to each visible known issue resting on it (`PLN-4 · Needs a decision`, `PLN-2 · Holding`,
`PLN-3 · Holding`). (PLN-2 and PLN-3 hold; PLN-4 needs a decision since step 3. Without step 3 the
header would read "Holding up 3 known issues in 4.1 and 4.2".)

If your site has Rovo, ask the **Airworthy** agent "Can I close PLN-1?" now. Rovo puts the action's
answer in its own words, so expect an answer like: "Holding up 3 known issues in 4.1 and 4.2
(2 holding · 1 needs a decision); owners Ana R. and Luis P.; moving it out of Done asks them to
decide."

Move PLN-1 out of Done. It now reads:

> "3 known issues need a decision"

Open the bug from step 2:

> "Workaround not holding since HH:MM · escalate to Ana R."

Run this JQL a few seconds after the move; it returns 3 issues (PLN-2, PLN-3, PLN-4):

```
knownIssueState = "needs-decision"
```

Move PLN-1 back to Done. It reads again:

> "2 holding · 1 needs a decision"

PLN-2 and PLN-3 hold again because their terms hold again. PLN-4 still needs a decision: its fix
is still in 4.4, and only a decision changes that.

### 5. Release, decide, clean up (75 s)

If the card has not changed, wait a few seconds and press **"Check now"**.

In the project's **Releases**, release **4.3**. PLN-2, PLN-3 and the bug from step 2 show
"Fixed in 4.3". PLN-4 (still open) shows
"Known issue in 4.2 and 4.3 · Needs a decision · also in 4.3".

On PLN-4 press **"Keep, with new terms"**. The proposed terms appear pre-ticked
("PLN-1 stays in Done", "fix ships in 4.4", "due &lt;date&gt;", where the due date moves 42 days
later, e.g. "Jan 15" for "Dec 4"; you can untick any term that no longer applies), with the preview
"Will change: PLN-4 terms → PLN-1 stays in Done · fix ships in 4.4 · due &lt;date&gt; · owner &lt;you&gt;".
Confirm. PLN-4 shows "Known issue in 4.2 and 4.3 · Holding" with you as owner, and gets one comment
"Known issue terms changed by &lt;you&gt;: PLN-1 stays in Done · fix ships in 4.4 · due &lt;date&gt;"
(the date in the comment is in UTC).

Then, in **Known issues by release** → **Setup**, press **"Clean up example"**. Before anything is
deleted you see:

> "This permanently deletes the PLN project and everything in it, including issues you added, and removes what Airworthy keeps for it: its known issues with their Teamwork Graph documents, decisions, policy and clock. It can't be undone."

Press **"Delete permanently"**:

> "Nothing left behind"

The project is deleted for good (it does not go to the trash), with every issue in it, the bug you
created in step 2 included. A JQL on the label returns 0 issues:

```
labels = airworthy-example
```

## Uninstall

Run **"Clean up example"** first, then remove the app in Jira: **Settings** (gear) → **Apps** →
**Manage apps** → **Airworthy** → **Uninstall**. Uninstalling first leaves the PLN project and its
issues behind, because nothing is left to delete them; then delete the project yourself (project
settings → move to trash, then delete it permanently from the trash).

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
  from the issue's **•••** menu: "Can't be shipped as a known issue under your policy." The policy
  (labels and components) is editable in Setup and applies to that project only.
- **Ship your own.** On any other open bug in PLN, use **"Ship as a known issue"**: the terms
  are proposed from its links and versions, you tick and confirm.
- **Advance clock.** The clock is kept per project, so do this from PLN itself: open PLN →
  **Known issues by release** → **Setup** → **Advance clock** and press **+14 days** twice (the
  example's due date is 21 days after setup; best before step 5, while PLN-4 keeps its original
  terms). The section reads "This project (PLN) is evaluated 28 days ahead of the real clock."
  PLN-4 reads "Known issue in 4.2 · Needs a decision" and "Past due · &lt;date&gt;", and every
  card and the release list of PLN show "SIMULATED +28 days". Only PLN's evaluation moves; times
  written to Jira stay real. The `knownIssue` property carries `simulated: true`, so a JQL user
  can tell, and a decision taken meanwhile is stored as made on a simulated state. Needs
  Administer project on PLN. **Reset** goes back to the real clock. A real due date passing is
  picked up by the five-minute reconcile with nobody touching anything ("Past due · &lt;date&gt;").
- **Rovo agent.** If your site has Rovo: open Rovo Chat → Browse agents → **Airworthy**. Besides
  "Can I close PLN-1?" (step 4), try "Which known issues are in 4.2?" and, after step 3, "Why does
  PLN-4 need a decision?". Rovo words the answers itself from what the actions return, so they
  read like the card lines rather than match them letter for letter. The agent only reads, as
  you: an issue you cannot see answers "Not found".
- **Optional Teamwork Graph test.** Use only fictional data. Indexed documents may be visible
  across the workspace. In Atlassian Administration, an organization admin opens Apps →
  the site → Connected apps → Airworthy → Connections and connects Airworthy known issues.
  In the example project, a project admin selects Known issues by release → Setup →
  Write this project. Allow a five-minute sync and time for indexing. Search for
  "Known issue in 4.2" in Rovo Search and filter by Airworthy known issues. Stop writing
  the project and disconnect the temporary connector after testing.
- **Battery eval (local, no site needed).** `npm ci && npm run eval` prints
  "Naive rule chain: 1/7 · Airworthy: 7/7" and "States only (card states and JQL count): naive
  rule chain 2/7 · Airworthy 7/7". The baseline is the deliberately simple chain of
  [naive-rules.md](test/fixtures/battery/naive-rules.md), not the best a team could build. Read
  as "whose state is set" excluding fixed bugs (`--fixed-out-of-scope`), B-3 also passes on states
  only (3/7). The eval runs the reconcile after every step; on a site it runs every five minutes,
  so a property edited by REST is repaired within that interval (`--reconcile clock`: 6/7).
  More in [README.md](README.md#battery-airworthy-against-a-naive-rule-chain).

## Scopes and why

| Scope | Used by |
|---|---|
| `read:jira-work` | Every card open, "Check now", the release list, the three event triggers, the five-minute reconcile and the Rovo agent's read-only actions: issues, changelogs, versions, links, projects, your permissions |
| `write:jira-work` | JQL cache properties; the "relates to" link on a matching bug; "Bring the fix forward" (fix version edit); "Keep, with new terms" and "Withdraw it" (one comment each); "Set up example project" / "Clean up example" (example issues) |
| `storage:app` | Forge KVS: cards, decisions, matches, fix version moves, policy, simulated clock days, the list of example items |
| `manage:jira-project` | "Set up example project" and "Clean up example" only: the example project's versions and components |
| `write:project:jira`, `read:project:jira`, `delete:project:jira` | "Set up example project" and "Clean up example" only: create the example project (Jira requires the first two together) and delete it permanently with everything in it (the third). Granular scopes chosen instead of `manage:jira-configuration`; Jira also requires a Jira admin |
| `read:object:jira`, `write:object:jira`, `delete:object:jira` | Teamwork Graph connector only (layer 2, off the judge path): write and delete one document per known issue. Nothing is written unless an organization admin connects it and a project admin turns it on for the project |

No `manage:jira-configuration`, no user-read scope, no external egress.
