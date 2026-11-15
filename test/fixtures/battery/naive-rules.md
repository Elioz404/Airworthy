# The naive rule chain (comparison baseline)

The battery compares Airworthy with a plain chain of five event-driven rules, the kind a team
would set up by hand in a no-code automation tool to keep a "known issue" label honest. This
file describes those five rules in plain terms so the baseline can be rebuilt and run by
the eval. It makes no claim about any product's limits: it is one reasonable, simple setup,
written down so the comparison is repeatable.

`npm run eval` is planned: the script lands together with the engine.

## What the chain stores

- One issue property per shipped bug, `knownIssueState`, with the values `holding`,
  `needs-decision` and `fixed`. It holds one value and nothing else: no list of reasons, no
  hash, no time of computation.
- The card's due instant (date and time, UTC) is copied into a date-time custom field,
  `Known issue due`, when the bug ships. Jira's built-in Due date field holds a day with no
  time; a rule on it would flip a card before the due instant (by up to a day, depending on
  the site time zone), and B-7 step 1, one second before the due instant, would then differ.
- A bug "rests on" a task when the two are linked (any link type). The chain has no other
  notion of what a known issue rests on.
- R3 writes one audit line (a comment or a log row) for every fix-version move it sees. These
  lines are what `auditEntries` counts for the chain.

## The five rules

| # | Trigger | Scope | Action |
|---|---|---|---|
| R1 | Issue transitioned from Done to any other status | Branch over the issues linked to the trigger issue, of type Bug, whose `knownIssueState` is set | Set `knownIssueState = needs-decision` |
| R2 | Issue transitioned to Done | Branch over the issues linked to the trigger issue, of type Bug, whose `knownIssueState` is set | Set `knownIssueState = holding` |
| R3 | Fix version field changed (a value removed) | The trigger issue | Write an audit line; if its `knownIssueState` is set, set it to `needs-decision` |
| R4 | Version released | Every issue whose Fix version is the released version and whose `knownIssueState` is set | If the issue is Done, set `fixed`; otherwise set `needs-decision` |
| R5 | Scheduled (every hour) | JQL `knownIssueState = holding AND "Known issue due" <= now()` | Set `knownIssueState = needs-decision` |

## How the eval runs the chain

- Start: each card's `knownIssueState` is its state as evaluated (SPEC 5) on the initial
  world, at the time of the first step (`at`, or `to` for `clockAdvance`): HOLDING →
  `holding`, NEEDS_DECISION → `needs-decision`, FIXED → `fixed`; any other state leaves it
  unset. A card is compared through this value: unset matches no expected state.
- Events are fed in arrival order, one rule run per event per issue (a bulk move of 30 issues
  is 30 runs of R3).
- A run sees the event payload and the current issue fields; it keeps no memory between runs.
- There is no event id check: a repeated delivery runs the rule again.
- A REST write to an issue property fires none of the five triggers. `propertyTamper` with
  property `knownIssue` overwrites the chain's `knownIssueState` on that issue with
  `value.state`; with property `holdingUp` it overwrites the chain's `holdingUp` on that
  issue with `value.holdingUpCount`.
- `clockAdvance` runs R5 once at the new time (the eval does not model the hour of delay a
  real schedule adds).
- No rule writes anything on the task a bug rests on, so `holdingUp` reads 0 for the chain.
- No rule reacts to a newly created bug, so `incoming` matches read `null` for the chain.
- For each step, the chain's `knownIssueState` values are compared with the step's `expect`
  (cards, `jqlNeedsDecisionCount`, `holdingUp`, `incoming`, `auditEntries`). A case counts for
  the chain only if every step matches. Reasons are not compared for the chain, since it does
  not store any; only states and counts are.

## Where the chain goes wrong, case by case

| Case | Outcome for the chain | First step that differs |
|---|---|---|
| B-1 | wrong | Step 3: R2 resets the card to holding while the fix still sits in 4.4 |
| B-2 | wrong | Step 1: `holdingUp` on PLN-7 is 0, not 3, and no owners are shown (the JQL count of 3 at step 2 is right: R1 leaves PLN-230 alone because it has no `knownIssueState`) |
| B-3 | wrong | Step 1: `holdingUp` on PLN-7 is 0, not 1; step 2: no match for the 4.3 bug; step 4: R1 reopens PLN-118 and PLN-212, count 3 not 1 |
| B-4 | wrong | Step 2: 30 audit lines instead of 1; no cards for bugs moved without one (step 3 adds a 31st line) |
| B-5 | wrong | Step 3: the repeated delivery re-runs R1, both bugs read needs-decision while PLN-7 is Done; step 6: the repeated Done delivery re-runs R2 and clears PLN-215's flag, count 0 not 1 |
| B-6 | wrong | Step 2: the edited property stays; the JQL count reads 2 instead of 1 (and step 4: `holdingUp` reads 0, not 2) |
| B-7 | right | R5 flips the card once the schedule runs, at the due instant because the full instant is copied (in a real site, up to one interval late) |

These are the expected outcomes when the chain is run as described above. The published line
"Automation: [N]/7 · Airworthy: 7/7" will come from the measured eval output, not from
this table.
