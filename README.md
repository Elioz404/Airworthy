# Airworthy

[Install on Jira Cloud](#install-judges) · [Five-minute walkthrough](JUDGES.md) · [Production checks](#live-site-log)

**Production 4.7.0** · If two open defects fit the same customer report, Airworthy shows the
possible matches and waits for support to choose. A single explicit link takes priority.

**Ship with known issues. Never with unmanaged ones.**

A Forge app for Jira Cloud (Codegeist 2026, Apps for Software Teams). Confidence isn't zero known
issues. It's zero unmanaged ones.

## The problem

Teams that ship weekly ship with known defects all the time. The release lead agrees that a bug
can go out because a workaround task is in place, the fix is scheduled for the next version and
there is a date. That agreement lives in a meeting or a comment. Then it quietly gives way:
someone reopens the workaround task, the fix version slides from 4.3 to 4.4 during triage, the
date goes by, or 4.3 ships without the fix. Nobody is told. Support keeps telling customers the
old answer, and new bug reports about the same defect arrive as if nobody had ever seen it.
The defect was never the real risk; the agreement breaking silently is.

In public Apache Jira, 54.5% of one-by-one deferrals of open bugs (116 of 213, a sample too
small to be more than indicative) had no comment from anyone on the issue within 24 hours.
Bulk release moves are counted apart. Method, sensitivity and limits: [docs/IMPACT.md](docs/IMPACT.md).

## What Airworthy does

You ship a bug as a **known issue** with explicit terms: who owns it and what it rests on (an
issue that must stay Done, a fix version, a due date). Airworthy then watches those terms in
Jira itself and shows one card in three places:

| Where | What it says (exact strings) |
|---|---|
| **On the defect** | "Known issue in 4.2 · Holding", "Owner: Ana R.", "Rests on: PLN-1 stays in Done · fix ships in 4.3 · due Dec 4", "Seen in 1 incoming bug", "as of 14:00" |
| **On the work it rests on** | "Holding up 3 known issues in 4.1 and 4.2", links to each visible known issue ("PLN-4 · Needs a decision"), owners, "Moving this out of Done asks them to decide." |
| **On every incoming matching bug** | "Known issue in 4.2 · Google sync duplicates events after token refresh", "Workaround in place (PLN-1) · Fix in 4.3, due Dec 4 · Owner: Ana R." |
| **Project page "Known issues by release"** | "4.1 · 1 known issue · holding", "4.3 · upcoming · 1 with no owner yet", "as of HH:MM · computed when you open it" |

When a term gives way, the card turns amber, reads "Needs a decision" and gives one line per
reason, for example "Fix moved 4.3 → 4.4 by Sam at 14:02 · nobody decided". Anyone with Edit
issues permission on the defect can choose "Bring the fix forward", "Keep, with new terms" (keeping
or unticking proposed terms and taking ownership) or "Withdraw it"; each shows the exact preview
("Will change: PLN-4 Fix version 4.4 → 4.3") before anything is written.

Airworthy watches the agreement, not whether the workaround works. It never blocks a
transition and never calls a release "fine".

| State | Look |
|---|---|
| No owner yet | dashed border, "Own it" button |
| Holding | neutral |
| Needs a decision | amber (never red) |
| Fixed in &lt;V&gt; / Withdrawn | grey, closed |
| Can't check &lt;key&gt; | red is kept for this kind of error only |

## Try it in about 5 minutes

Full walkthrough with every expected string and what you need before you start (a Jira admin,
the "Allow access" popup, a company-managed project to start from): [JUDGES.md](JUDGES.md).
Jira assigns the example's keys in order: PLN-1 is the workaround task, PLN-2 to PLN-5 are the
bugs. After a change in the same issue view, if the card has not changed, wait a few seconds and
press "Check now". Short version:

| # | Do this | You should see |
|---|---|---|
| 1 | A company-managed project → **Apps** → **Known issues by release** → tab **Setup** → **"Set up example project"** → Confirm | Preview "Will create: 1 project, 4 versions, 5 issues", then "Created Planner Web (PLN). Open it: Apps > Known issues by release". In **Planner Web**: "4.1 · 1 known issue · holding", "4.2 · 2 known issues · holding", "4.3 · upcoming · 1 with no owner yet" |
| 2 | In PLN, create a bug in the full Create dialog with Component **Google sync** and Affects version **4.2** | On the new bug: "Known issue in 4.2 · Google sync duplicates events after token refresh". PLN-3 shows "Seen in 1 incoming bug" |
| 3 | On **PLN-4**, change Fix version 4.3 → 4.4 | "Needs a decision" and "Fix moved 4.3 → 4.4 by &lt;you&gt; at HH:MM · nobody decided" |
| 4 | Open **PLN-1**, move it out of Done, then back to Done | Before: "2 holding · 1 needs a decision". Out of Done: "3 known issues need a decision"; the bug from step 2: "Workaround not holding since HH:MM · escalate to Ana R.". Back in Done: "2 holding · 1 needs a decision" |
| 5 | **Release 4.3**, then on PLN-4 press **"Keep, with new terms"** | PLN-2, PLN-3 and the step-2 bug: "Fixed in 4.3". PLN-4: "Known issue in 4.2 and 4.3 · Needs a decision · also in 4.3", then "Known issue in 4.2 and 4.3 · Holding" with you as owner |

Optional, best before step 5 (cards still on the example's original due date):

| Do this | You should see |
|---|---|
| Open **PLN** → **Known issues by release** → **Setup** → **Advance clock** (the clock is kept per project) → press **+14 days** twice (the example's due date is 21 days after setup) | Every card and the release list of that project show the **SIMULATED +28 days** badge; PLN-4 shows "Needs a decision" with "Past due · &lt;date&gt;", with nobody touching an issue. Its `knownIssue` property carries `simulated: true`. **Reset** goes back to the real clock |

Setup → **"Clean up example"** → **"Delete permanently"** deletes the PLN project for good, with
everything in it (issues you added included), and what the app keeps for it: "Nothing left
behind". Uninstalling the app before that leaves PLN behind.

## How it uses connected context

Everything Airworthy decides comes from data a team already keeps in Jira. Nothing is typed in
twice and no keyword guessing creates a match.

| Jira context | How Airworthy uses it |
|---|---|
| Issue status + changelog | "PLN-1 left Done · by &lt;actor&gt; at HH:MM": who moved it and when, read from the changelog |
| Fix versions + changelog | Detects a fix version move, by whom, and groups bulk moves ("30 moved out of 4.3 by Sam at 14:02 · no owner yet") |
| Project versions and release dates | Release state, "released without the fix", partial closure and "also in &lt;V&gt;" on release, proposed due date |
| Issue links | Proposed terms (linked Done non-bug issues), explicit match of an incoming bug, a "relates to" link back to the defect |
| Components + Affects versions | Structured match of an incoming bug (component AND affected version) |
| Entity properties + JQL aliases | `knownIssueState`, `knownIssueRelease`, `holdingUpCount`, so `knownIssueState = "needs-decision"` works in any filter, board or dashboard |
| Jira events + scheduled job | `created:issue`, `updated:issue`, `released:version` and a five-minute reconcile keep the JQL cache current, including a due date passing with nobody touching anything |

## Rovo agent

On sites where Rovo is on, the **Airworthy** agent (Chat → Browse agents) answers questions
such as "Can I close PLN-1?", "Which known issues are in 4.2?" or "Why does PLN-4 need a
decision?". It is layer 2: nothing else in the app calls it or waits for it, and without Rovo
the app works the same.

| Action | Input | Answer |
|---|---|---|
| `get_known_issues` | an issue key, or a version name + project key, or a component name + project key | Up to 20 known issues, attention first: key, summary, state ("Holding", "Needs a decision", "No owner yet", "Fixed in 4.3"...), owner, releases, what it rests on, reasons, due date, fix version, what to tell customers, evaluated at |
| `before_you_touch` | an issue key | "Holding up 3 known issues in 4.1 and 4.2; owners Ana R. and Luis P.; moving it out of Done asks them to decide." or "Nothing rests on PLN-5." |

- Both actions are `GET` and read only: they run the same use cases as the card (one asUser
  read, `evaluate` per card) and write nothing, not even the JQL cache.
- The agent prompt ([resources/agent/prompt.txt](resources/agent/prompt.txt)) tells it to call an
  action before every answer, never invent keys or dates, quote states as returned, and name the
  owner when something needs a decision.
- Owners show by their example label, as "you", or as "the owner shown on PLN-4": the app has no
  user-read scope, so it never looks up names.
- Times in agent answers are UTC.
- The actions return finished sentences; Rovo words its reply itself from them, so a reply reads
  like the lines above rather than matching them letter for letter.

## Teamwork Graph

Also layer 2 and off the judge path. When an organization admin connects it and a project admin
turns it on for the project in Setup, every card of that project is written to the Teamwork Graph
as one `atlassian:document`, so a known issue can be found in Search and Rovo next to the Jira
issues it is about. Without both nothing is written and the app works exactly the same; Setup
shows "Teamwork Graph: not connected" with the step below.

- **Connect:** Atlassian Administration → Apps → the site → Connected apps → Airworthy →
  Connections → Connect. There is no form: the source is the same Jira site. Removing the
  connection removes its documents (Atlassian does this).
- **One document per card:** title "Known issue in 4.2: PLN-4 · Holding", the version names as
  labels (releases, "also in", the fix version), a link back to the defect, and text with the
  state, whether it has an owner, what it rests on, the fix version, the reasons and how many
  incoming bugs match. It is associated with the defect and the issues it rests on (at most 500,
  the documented limit). Incoming bugs are counted, not associated: their security level is not
  read on these passes.
- **Written with the JQL cache:** triggers, releases, "Advance clock" and the five-minute
  reconcile write the document, and only when the card's hash changed since the last write to
  that connection. Opening a card sends no write (only a delete, for a card just withdrawn). A
  withdrawn card's document is deleted, and so are the documents of the cards "Clean up example"
  removes; a failed delete is kept and sent again by the reconcile.
- **Never in the way:** a failed graph write is logged with a code only and never fails or delays
  the card; the next reconcile sends it again. When every write fails with the same code on five
  passes in a row, writes pause for that connection and are tried once an hour (a new or changed
  connection starts again). Values computed with "Advance clock" are never published.
- **Who can see it:** with `replicatesPermissions: false` the doc says every ingested object is
  visible to every user in the workspace, and the connector can only name users and groups by its
  own ids, not Jira's. So a document can't follow the project's permissions, and the app limits
  what is written instead: off per project until a project admin turns it on (turning it off
  deletes the project's documents); never for a card whose defect or a support has an issue
  security level, or whose defect has a ship-policy label or component ("security", "data-loss"
  by default), and such a card's document is deleted once that is seen; and only issue keys,
  versions, dates and states, never a summary, owner name or customer note. On an asApp update, a
  card whose defect the app can no longer read has its document deleted.
- **Status:** connected and written on a live site (2026-11-15): the graph took all 4
  documents of the example project, with the `associations` and `type.category` shapes of the
  SDK types. Production 4.6.0 also showed all four documents in Rovo Search. How fast
  documents appear in Search and Rovo depends on Atlassian indexing. Notes:
  [docs/ROVO-AND-GRAPH-NOTES.md](docs/ROVO-AND-GRAPH-NOTES.md).

## Architecture

Clean architecture with the dependency rule enforced by a script (`npm run check:layers`).
Details, data shapes and the call budget: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
Behaviour is pinned by the frozen fixtures in [test/fixtures/](test/fixtures/).

```
src/frontend      UI Kit views (card, ship modal, release list + Setup). Wording applied here.
src/handlers      Thin Forge glue: context -> validate payload -> one use case -> envelope
                  (resolver, triggers, Rovo actions)
src/application   Use cases (ship, decide, own it, list, triggers, reconcile, example setup)
src/domain        Pure functions: evaluate, detector, grouping, matching, text rules. No I/O.
src/ports         JSDoc contracts: JiraReader, JiraWriter, CardRepository, Clock, Permissions,
                  GraphPublisher
src/adapters      Jira REST (asUser / asApp), Forge KVS, Teamwork Graph, clock, logger
src/composition.js  The only place adapters are wired to use cases
```

| Module | Purpose |
|---|---|
| `jira:issueContext` | The card on the defect, the issue it rests on, or an incoming bug |
| `jira:issueAction` | "Ship as a known issue" with proposed terms |
| `jira:projectPage` | "Known issues by release" and the Setup tab |
| `jira:entityProperty` | JQL aliases over the cached properties |
| `trigger` (`ignoreSelf: true`) | Issue created / updated, version released |
| `scheduledTrigger` (five minutes) | Reconcile caches, past-due states, index repair |
| `rovo:agent` + two `action` (GET) | The Airworthy agent: `get_known_issues`, `before_you_touch` (read only, asUser) |
| `graph:connector` | Each card as a Teamwork Graph document (inert until an admin connects it) |

## Why it's deterministic

- **One pure function.** Every state comes from `evaluate(card, world, now)`: no network, no
  clock, no randomness. Same inputs, same output byte for byte, including a SHA-256 hash of
  everything it read.
- **Computed when you open it.** Each card is evaluated on open from a fresh read of Jira, in
  one world read per card. Stored values are only a cache for JQL; they are never fed back into
  `evaluate`. If a stored value disagrees, it is rewritten and the card says
  "Recomputed: the stored state didn't match".
- **Every state shows its time.** "as of HH:MM" on every computed view.
- **Events only keep the cache current.** What a person sees never depends on event latency;
  repeated event ids are ignored and app-originated changes are filtered out.
- **No guessing.** An incoming bug matches only by explicit link, or by component plus affected
  version. A single explicit link takes priority. When several defects match at the same priority, the Known issue panel asks for confirmation before linking.
- **Never blocks.** No validators, no workflow rules.

## How it's tested

`npm test` (`node --test`) on Node 24: **362 tests, 0 failing** (357 test cases across 26 test
files, plus the 5 test-support modules under `test/support/`, which `node --test` also loads and
counts as one passing entry each):

| Suite | Count | What it covers |
|---|---|---|
| Frozen scenarios (`test/fixtures/scenarios/`) | 37 | 36 hand-written JSON cases covering every state and every reason line, plus a non-empty check |
| Held-out scenarios (`test/fixtures/held-out/`) | 11 | 10 edge cases written separately from the engine, plus a non-empty check |
| Property tests (fast-check) | 14 | Determinism, purity, state precedence, reason order, hashing; 500 runs each, 2000 for the oracle |
| Engine hardening | 15 | Golden hashes, canonical JSON, malformed instants, host time zone independence, unknown supports read as unreadable |
| Domain rules | 7 | Proposed due date, "Keep" prefill, policy, ambiguous matches, grouping, at most two Jira writes per decision, text rules |
| Application use cases (fakes, 13 files) | 157 | Card views, decisions, Own it, ship + per-project policy, incoming match (on create and on a later edit), hidden-defect filtering across all views, silent moves and grouping, release closure, reconcile, example setup in phases and clean up, "Advance clock", Rovo actions, Teamwork Graph sync, payload validation, permission denial, failed writes, call budget, bounded work on large projects |
| Adapters (captured REST payloads, 4 files) | 41 | Bulkfetch chunking, changelog paging, 403 → unreadable, retries with Retry-After, path-safe routes, identity per write, storage keys |
| Frontend refresh schedule | 9 | Debounce, minimum interval and echo window of the same-view refresh |
| Fixture structure | 56 | Every scenario and battery file is well formed |
| Battery eval (`test/eval.test.mjs`) | 6 | Both scores of `npm run eval`, the label of each miss, and the two variants below |
| Impact script (`test/impact.test.mjs`) | 4 | Version order (`3.0.0-beta-2` before `3.0.0`), placeholder buckets, the bot check |
| **Total** | **357** | |

Fixtures under `test/fixtures/` are frozen with SHA-256 before the engine is written and are
never edited to fit the code (`npm run verify:frozen`, 57 files). "SPEC" in the fixture notes refers to
the design notes the fixtures were written from; the fixtures themselves are the published
contract.

### Battery: Airworthy against a naive rule chain

`npm run eval` replays the 7 system cases (`test/fixtures/battery/`) against Airworthy and
against a **pre-registered, deliberately simple chain of five event-driven rules**, written down
in [naive-rules.md](test/fixtures/battery/naive-rules.md) and frozen before the engine existed.
It is one plain setup a team could build by hand, not the best one; the scores say how that
chain does and nothing about what a stronger hand-built setup could do. Measured output:

```
Naive rule chain: 1/7 · Airworthy: 7/7
States only (card states and JQL count): naive rule chain 2/7 · Airworthy 7/7
```

- **Full** compares every field a step expects. **States only** (`node scripts/eval.mjs
  --state-only`) compares card states and the JQL count alone, because part of the chain's
  misses are on things naive-rules.md defines it never to have: no rule writes "Holding up",
  lists owners, matches an incoming bug, groups the move log or creates a card.
- Per case, at the first step that differs: B-2 and B-4 are a **missing feature** (B-2 passes on
  states only; B-4 differs only on cards the chain never creates and on 30 move lines instead of
  1). B-3 starts as a missing feature at step 1 and is **wrong** at step 4 (R1 reopens two fixed
  bugs). B-1, B-5 and B-6 are wrong at their first differing step. B-7 matches.
- B-5 fails for the chain because a rule that **does not de-duplicate events** runs again on a
  repeated event id. Redelivery is a webhook and trigger failure mode; this repo has no source
  showing how often Jira Automation itself runs a rule twice for one event, and claims nothing
  about it.
- The chain reads "whose knownIssueState is set" as including fixed bugs, as the frozen B-3 row of
  naive-rules.md describes. The other reading (`--fixed-out-of-scope`) makes B-3 match on states
  only: **3/7** states only, full score still 1/7.
- Airworthy's side runs the application use cases on in-memory fakes, entered through the real
  trigger handlers and event mappers with Jira-shaped payloads the harness builds; the shape of
  real Jira events is covered separately by the mapper tests, not by the eval. The eval runs the
  scheduled reconcile after every step. In production it runs every five minutes, so
  B-6 (a property edited by REST) is repaired within that interval, not at once: with
  `--reconcile clock` Airworthy misses B-6 at step 2 and scores 6/7.
- Scope of the result: the score measures this pre-registered five-rule chain only and makes no
  claim about stronger custom rule sets.

```
npm run check   # verify:frozen + lint:vocab + check:layers + npm test (also runs in CI)
```

## Security and permissions

| Scope | Used by |
|---|---|
| `read:jira-work` | Every card open, "Check now", the release list, the three event triggers, the five-minute reconcile and both Rovo agent actions (issues, changelogs, versions, links, projects, `mypermissions`) |
| `write:jira-work` | JQL cache properties; the "relates to" link on an incoming bug; "Bring the fix forward" (fix version edit); "Keep, with new terms" and "Withdraw it" (one comment each); "Set up example project" / "Clean up example" (example issues) |
| `storage:app` | Forge KVS: cards, decisions, matches, move log, ship policy, example manifest |
| `manage:jira-project` | "Set up example project" and "Clean up example" only: the example project's versions and components |
| `read:object:jira`, `write:object:jira`, `delete:object:jira` | Teamwork Graph connector only: write and delete the card documents (the module doc lists all three). Unused until an organization admin connects it |
| `write:project:jira`, `read:project:jira`, `delete:project:jira` | "Set up example project" and "Clean up example" only: create the example project (Jira requires the first two together) and delete it with everything in it (the third). Granular scope chosen instead of the broader `manage:jira-configuration`; Jira also requires the person to be a Jira admin |

Not requested: `manage:jira-configuration`, `read:jira-user`, any Confluence scope, any
external egress. The app talks to Jira only.

- **Least identity.** Anything a person could do themselves runs `asUser`, so Jira enforces
  their own rights (Edit issues, Add comments, Administer project). Only cache writes, automatic
  links and trigger reads run `asApp`. Manually confirmed links run `asUser`.
- **Server-side checks.** Decisions need Edit issues on the defect; Setup, Clean up and the
  policy need Administer project. The ship policy (default labels `security`, `data-loss`) is
  stored per project, so an admin of one project can never loosen another's, and it is
  enforced in the use case, not only by a disabled button: "Can't be shipped as a known issue
  under your policy."
- **Rovo actions read as the person asking.** The agent's actions read Jira `asUser`, so Jira
  applies that person's own permissions. Identity is the `accountId` of the Forge context; the
  inputs the model fills in are checked against the issue key, project key and version patterns
  and only say what to look up. A key or project the person cannot see answers "Not found", and
  a known issue whose defect they cannot read is left out of every list and count. No new scope:
  the actions use `read:jira-work` only, and they never write.
- **Teamwork Graph documents are workspace-wide, so they are opt-in and minimal.** The connector
  cannot limit a document to the people who can see the defect in Jira (see Teamwork Graph
  above), so nothing is written until a project admin turns it on, an issue under a security
  level or with a ship-policy label is never written, and a document carries keys, versions,
  dates and states only. Graph writes run as the app and are logged by code only.
- **No metadata leaks across views.** Automatic matching runs asApp, and support and release
  views read stored card lists, but every viewer path filters cards through an `asUser` read: a
  known issue whose defect the viewer cannot read is omitted from incoming bug cards, support
  cards, release rows and Rovo answers.
- **Validated input.** Every resolver has a schema; identity comes from the Forge context,
  never the payload. REST paths are built with `route` and refuse path manipulation; storage
  keys must match an allow-list pattern.
- **Unreadable is never Holding.** When a card rests on an issue or version the viewer cannot
  read, the card shows "Can't check &lt;key&gt;", never "Holding", and exposes no summary, status
  or fields of that item.
- **No leaks.** Errors return a code only; stack traces stay in the logs. Other 4xx are never retried;
  429 and 503 are retried up to twice, honouring Retry-After within the time budget. A failed Jira
  write leaves the card unchanged (`PENDING_WRITE`).
- **Known `npm audit` advisories.** `npm audit --omit=dev` reports advisories in transitive
  packages of the Forge SDK (`cheerio`/`parse5`/`css-what`, `glob` and `minimatch` under
  `@forge/manifest`, and `prosemirror-view` under the `@atlaskit` ADF packages pulled by
  `@forge/react`). The app does not exercise those code paths (local manifest HTML/glob parsing or
  rich-text editor paste handling), and `npm audit fix --force` downgrades `@forge/react` across
  major versions, so the lockfile keeps a single deduplicated React 18 tree on the current Forge
  SDK packages.

## Install (judges)

**[Install Airworthy on your Jira Cloud site](https://developer.atlassian.com/console/install/181ef1e9-eb91-4c4c-8b78-0dbf19b05f4f?signature=AYABeDgV6N0DWuPwG20juD0WgWQAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB%2FZVorxxH0LE02sdGPRHPkwAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDKM%2BsqIVWhiM3KIIGgIBEIA7luX9sTaqw6Uug4npqTIawO9vNFRYkLMG2CsqYl93%2BRpYsM9jQuDoPMINmNEXPOchOiYIih8vffUiQpwAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgHYzrD%2B0LhMKt3sFE7FuvpzAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMFqQHFF3QvCVGdVRiAgEQgDvKPU3xSX64wZ3YsJ%2FEW2TmK%2FPOh7hyw%2Fg%2Bu0nWinKlvlbQIcm9rs53dlD981gd169V7IAZR6CcNNHd7QAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAfWQ230B3UdKdnsQ7qzYzlMAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAyzSuUxpz%2BhRQ2J2jQCARCAO1Ajg%2Bp6xU50V32eWpyIWbtiv%2BA2H8a3pPtK6a4qFWYVbjhYpOC2%2B%2F8jki1Htnfq0XyjKCY7HY0BNbHBAgAAAAAMAAAQAAAAAAAAAAAAAAAAALmhQfuXs8dN2NAu5a4roBr%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADLDcg3DJoxLyLK1U5t9IkWWE2%2BBcKPZrSAjbfsIXU5sOR18DYlx2ykCeLUnGRfEt9rV84B4A3NZc%2Fnh8PL40GzJ%2F8c%3D&product=jira)** (production build).

1. Open the install link, pick your Jira Cloud site and allow access. Installing needs a site or
   organization admin, or a Jira admin on a site that lets product admins install apps; the
   example setup needs a Jira admin, because it creates a project as you.
2. Open a company-managed project (create one if the site has none) → **Apps** →
   **Known issues by release** → **Setup**.
3. Follow [JUDGES.md](JUDGES.md).

Version numbers: Forge numbers each deployment of the app itself (the console and the "Manage
apps" page show that number, currently `4.7.0` in production, eligible for the *Runs on Atlassian*
program). The `0.1.0` in `package.json` is only the npm package's field and is not used. The 4.1 to
4.4 versions are releases of the fictional Planner Web project that setup creates.

## Local development

Requires Node 24 and the Forge CLI.

```
npm ci
npm run check        # frozen fixtures, vocabulary lint, layer check, all tests
npm test             # node --test
forge lint
forge deploy         # to your own development environment
forge install        # on your own development site
```

Contribution notes: [CONTRIBUTING.md](CONTRIBUTING.md).

## Status and roadmap

| Item | Status |
|---|---|
| Engine, detector, grouping, closure, incoming match, decisions, Own it, ship policy | Built, tested |
| Card, ship modal, release list, Setup tab (UI Kit) | Built |
| Triggers, five-minute reconcile, JQL aliases | Built; run on Production 4.0.0 (2026-12-21) |
| Same-view refresh after a transition | Partial. The panel listens for `JIRA_ISSUE_CHANGED` as the Forge docs describe, but on live Jira Cloud sites Jira does not deliver that event to this UI Kit panel. The card is always current when the issue is opened; after a change in the same view, press "Check now" |
| Example project setup and clean up | Built; four-part setup (~22 s) and permanent clean up ("Nothing left behind", 0 issues remaining) run on Production 4.0.0 via the distribution link (2026-12-21). Needs a Jira admin |
| Battery replay against naive rules (`npm run eval`) | Built: naive rule chain 1/7 (2/7 states only) · Airworthy 7/7 |
| "Advance clock" for the past-due demo (per project, Administer project only, SIMULATED badge, `simulated: true` on properties) | Built; run on Production 4.0.0 (2026-12-21) |
| Rovo agent (`get_known_issues`, `before_you_touch`) | Run on Production 4.0.0 (2026-12-21): "Can I close PLN-1?" answered from live data with exact state breakdown and owners |
| Teamwork Graph connector (one document per card, deleted on withdraw and clean up) | Tested on Production 4.6.0 (2026-12-22). Rovo Search returned all four example documents. How fast they appear in Search and Rovo depends on Atlassian indexing |
| Historical changelog scan on install (last 30 days) | Future work |

## Live-site log

### December 22, 2026

- **4.7.0 — incoming reports.** On the Planner Web example, two new bugs with both sync
  components and affected version 4.2 each offered PLN-3 and PLN-4. Canceling left the
  choice open. After confirmation and a Jira reload, PLN-7 linked only to PLN-4 and PLN-8
  linked only to PLN-3. Each report showed guidance for the selected defect.
- **4.6.0 — Teamwork Graph.** The Airworthy filter in Rovo Search returned four documents
  with the new icon. A result opened the Jira defect. Publishing was disabled and the example
  connector disconnected after the demo.
- **Release recovery.** Returning PLN-1 to Done reduced the Jira query from three pending
  decisions to one. PLN-4 still needed its fix version restored from 4.4 to 4.3.

### December 21, 2026 — distribution-link walkthrough

Run end to end on **Production `4.0.0`** installed via the public distribution link on a Jira Cloud
site with English UI (2026-12-21), after an earlier Spanish-UI run (2026-11-15, "Error" /
"Finalizada") that also checked localization by status and issue-type id and Teamwork Graph
ingestion:

| Step | Result |
|---|---|
| 1. Set up example project | Installed `4.0.0` via distribution link (~30 s). Four-part setup completed in ~22 s ("Created Planner Web (PLN). Open it: Apps > Known issues by release"); release list showed `4.1 · 1 known issue · holding`, `4.2 · 2 known issues · holding`, `4.3 · upcoming · 1 with no owner yet` and `1 moved out of 4.3 by example setup` |
| 2. Create a bug in Google sync, affects 4.2 | `PLN-6` linked to `PLN-3`; its card showed `"Known issue in 4.2 · Google sync duplicates events after token refresh"` and `"Workaround in place (PLN-1) · Fix in 4.3, due ... · Owner: Ana R."`; `PLN-3` showed `"Seen in 1 incoming bug"` |
| 3. Move Fix version 4.3 → 4.4 + Advance clock | `PLN-4` turned amber (`"Known issue in 4.2 · Needs a decision"`, `"Fix moved 4.3 → 4.4 by ... · nobody decided"`). `Advance clock` (+14 days twice) showed `"SIMULATED +28 days"` and `"This project (PLN) is evaluated 28 days ahead of the real clock."`; `Reset` restored the real clock |
| 4. Take PLN-1 out of Done, then back | Before move: `"2 holding · 1 needs a decision"` with direct links `PLN-4 · Needs a decision`, `PLN-2 · Holding`, `PLN-3 · Holding`. Out of Done: `"3 known issues need a decision"`; `PLN-6` showed `"Workaround not holding since HH:MM · escalate to Ana R."`; JQL `knownIssueState = "needs-decision"` returned all 3 (`PLN-2`, `PLN-3`, `PLN-4`). Back in Done: 2 held again on their own, `PLN-4` still needed a decision |
| 5. Release 4.3, decide, clean up | `PLN-2`, `PLN-3` (`"Fixed in 4.3 · seen in 1 incoming bug while it was live · decided by Ana R."`) and `PLN-6` closed as `"Fixed in 4.3"`. `PLN-4` showed `"Known issue in 4.2 and 4.3 · Needs a decision · also in 4.3"`. `"Keep, with new terms"` showed the 3 pre-ticked terms and `"Will change: PLN-4 terms → ..."`, updated `PLN-4` to `"Known issue in 4.2 and 4.3 · Holding"` with the acting user as owner, and posted the decision comment on `PLN-4`. `"Clean up example"` → `"Delete permanently"` showed `"Nothing left behind"` and `labels = airworthy-example` returned 0 issues |
| Same issue view | Jira did not deliver `JIRA_ISSUE_CHANGED` to the UI Kit `jira:issueContext` panel; pressing `"Check now"` or reopening the issue immediately showed the fresh state |
| Rovo agent | `"Can I close PLN-1?"` answered from live data on Production `4.0.0`: `"Holding up 3 known issues in 4.1 and 4.2 (2 holding · 1 needs a decision); owners Ana R. and Luis P.; moving it out of Done asks them to decide."` listing `PLN-4`, `PLN-2` and `PLN-3` |
| Teamwork Graph | Connector connected (2026-11-15); the graph took all 4 documents of the example project |

What the live run changed in the code: one React copy only, the native "Allow access" prompt is no
longer hidden, project creation uses the granular `write:project:jira` + `read:project:jira`
scopes, and bugs and done statuses are recognised by id so the app works in any site language.

## License

[MIT](LICENSE)
