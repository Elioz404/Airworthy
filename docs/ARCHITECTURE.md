# Airworthy - Architecture

Architecture of the layer-1 core (Jira only). The frozen fixtures under `test/fixtures/` pin
behaviour, strings and data shapes; this file defines where each piece
of code lives, which way dependencies point, and which Forge permission each flow uses.

Status: implemented for layer 1 (Jira only). Items marked **VERIFY** depend on a platform
behaviour that must be checked on a live site before they are relied on; each has a fallback.

---

## 1. Layers

```
 Jira UI (issue context, issue action, project page)
        |  invoke(name, payload)                      Jira events / schedule
        v                                                     |
 +-------------------------------+        +-------------------v-----------+
 | src/frontend   (UI Kit)       |        | src/handlers/triggers.js      |
 | views + shared card, format   |        | src/handlers/scheduled.js     |
 +---------------+---------------+        +-------------------+-----------+
                 |                                            |
 +---------------v--------------------------------------------v-----------+
 | src/handlers/resolver.js   thin Forge glue: context -> validate -> call |
 +---------------------------------+---------------------------------------+
                                   |  (composition root wires adapters)
 +---------------------------------v---------------------------------------+
 | src/application   use cases: orchestrate ports, no Forge imports        |
 +-------+-------------------------+-------------------------------+-------+
         |                         |                               |
 +-------v--------+   +------------v-------------+   +-------------v-------+
 | src/domain     |   | src/ports  (JSDoc types) |<--| src/adapters        |
 | pure functions |   | JiraReader, JiraWriter,  |   | jira/ (asUser|asApp)|
 | evaluate, ...  |   | CardRepository, Clock,   |   | kvs/, clock, logger |
 +----------------+   | Logger, Permissions      |   +---------------------+
                      +--------------------------+
```

Dependency rule (enforced by `scripts/check-layers.mjs`, run from `npm run check`):

| Layer | May import | Must not import |
|---|---|---|
| `src/domain/` | `node:crypto` only | `@forge/*`, any other `src/` layer |
| `src/application/` | `src/domain/`, `src/ports/` (types) | `@forge/*`, `src/adapters/`, `src/handlers/`, `src/frontend/` |
| `src/adapters/` | `@forge/api`, `@forge/kvs`, `src/domain/` (types, mappers' constants), `src/ports/` | `src/application/`, `src/handlers/`, `src/frontend/` |
| `src/handlers/` | `@forge/resolver`, `src/composition.js`, `src/application/`, `src/handlers/validation/` | `src/adapters/` directly (only through composition) |
| `src/frontend/` | `@forge/react`, `@forge/bridge`, `src/domain/constants.js` | everything else in `src/` |

`src/composition.js` is the single place that builds the adapters and hands them to the use
cases. Tests build the same use cases with in-memory fakes from `test/support/fakes/`.

---

## 2. Folder layout

```
src/
  index.js                     Forge function exports only (handler, triggers, scheduled)
  composition.js               builds adapters, returns use cases bound to them
  domain/
    index.js                   re-exports (keeps old test imports working)
    constants.js               frozen STATES, JQL_STATE, REASON_CODES, SUPPORT_KINDS, ACTIONS
    canonicalJson.js           SPEC 5 canonical form
    instant.js                 parseInstant, compareInstants
    hash.js                    sha256Hex (node:crypto)
    worldReader.js             readability rules, changelog index (memoised per changelog)
    supports.js                one reason handler per kind {done, fixIn, due}
    evaluate.js                precedence + hash assembly only (SPEC 3, 5)
    terms.js                   proposeTerms(defect, links, versions, today)      (SPEC 8.5)
    policy.js                  isBlockedByPolicy(issue, policy)                  (SPEC 8.5)
    incomingMatch.js           matchIncoming(bug, openCards, defects)            (SPEC 8.4)
    silentMove.js              detectSilentMove(change, card?, versionState)     (SPEC 8.1)
    moveLog.js                 groupMove(log, move, releases) -> new log         (SPEC 8.2)
    decisions.js               decide(action, card, result, actor, now) -> Effects (SPEC 9)
    cache.js                   toKnownIssueProperty, toHoldingUpProperty, needsRewrite
    text/graphLines.js         knownIssueDocument, graphAssociations (layer 2, 4.5)
  application/
    getCardForIssue.js  getHoldingUp.js  listByRelease.js
    proposeTerms.js     shipAsKnownIssue.js  ownIt.js  decide.js
    onIssueCreated.js   onIssueUpdated.js    onVersionReleased.js  reconcile.js
    setUpExampleProject.js  cleanUpExample.js
    graphSync.js               Teamwork Graph: publish / remove card documents (layer 2, 4.5)
    viewModels.js              domain result -> structured view model (no strings)
    errors.js                  AppError + codes
    example/seed.js            example-project definition (data only, SPEC 11.1)
  ports/
    index.js                   JSDoc @typedef for every port below
  adapters/
    jira/
      http.js                  requestJira wrapper: route tags, 429 backoff, time budget
      reader.js                JiraReader (asUser or asApp factory)
      writer.js                JiraWriter
      permissions.js           Permissions (mypermissions asUser)
      mappers.js               REST payload -> world shape; changelog merge (SPEC 4)
      eventMapper.js           Forge event -> domain event {eventId, key, changes, actor, at}
      siteInfo.js              site base URL (serverInfo), for links from Teamwork Graph documents
    graph/
      publisher.js             GraphPublisher on an injected @forge/teamwork-graph client
    kvs/
      cardRepository.js        CardRepository on @forge/kvs
      settings.js              policy, example manifest
    clock.js                   systemClock
    logger.js                  structured, levelled, no personal data
  handlers/
    resolver.js                resolver definitions (one per use case)
    triggers.js                onIssueCreated / onIssueUpdated / onVersionReleased
    graph.js                   graph:connector onConnectionChange
    scheduled.js               reconcile entry point
    validation/
      schemas.js               payload schemas per resolver
      patterns.js              ISSUE_KEY, VERSION_NAME, ISO_INSTANT
  frontend/
    card/index.jsx             issueContext entry (defect, support, incoming variants)
    ship/index.jsx             issueAction entry
    releases/index.jsx         projectPage entry (Releases tab, Setup tab)
    shared/
      KnownIssueCard.jsx       the one card component (SPEC 2)
      CardHeader.jsx OwnerRow.jsx RestsOnRow.jsx ReasonList.jsx DecisionBar.jsx
      ConfirmStep.jsx          "Will change: ..." / "Will create: ..." preview
      ErrorState.jsx           "Can't check right now" + retry
      useResolver.js           {data, error, loading, reload, refresh}; drops stale responses
      useSameViewRefresh.js    card refetch on JIRA_ISSUE_CHANGED + focus fallback
      refreshSchedule.js       debounce and minimum-interval rule; pure, node-testable
      format.js                HH:MM, MMM D (Intl.DateTimeFormat, viewer zone), fragments,
                               reason lines (SPEC 2.5, 2.6); pure, node-testable
      mount.jsx                ForgeReconciler.render boilerplate
```

The skeleton's canned sample resolver is gone. No runtime path returns canned data. The only fixed data
in `src/` is `src/application/example/seed.js`, and it is only read by `setUpExampleProject`.

---

## 3. Domain (`src/domain/`)

Pure functions, no I/O, no clock, no randomness, no mutation of inputs. Everything that the
SPEC defines as a rule lives here and is tested under `node --test` with fast-check.

| Module | Input -> output |
|---|---|
| `evaluate(card, world, now)` | SPEC 5 result. Split into `collectReadValues`, `reasonsFor` (handler map per kind, explicit fallback for unknown kinds = malformed, never "due"), `resolveState`, `computeHash`. Behaviour and hash bytes unchanged; the existing 133 tests keep running. |
| `proposeTerms(defect, links, versions, today)` | `{restsOn, releases, due}` per SPEC 8.5. `today` is an argument. |
| `isBlockedByPolicy(issue, policy)` | `{blocked, by: "label"|"component", value}` |
| `matchIncoming(bug, openCards, defects)` | `{cardId, matchedBy} | null` (link wins, then lowest defect number) |
| `detectSilentMove(change, openCard, versionState, now)` | `{createCard: Card|null, logMove: Move|null}` |
| `groupMove(moveLog, move, releases)` | new move log (120 s same-actor window, release window) |
| `decide(action, card, result, ctx)` | `Effects`: an ordered list of intended writes, e.g. `[{type:"setFixVersions", key, remove, add}, {type:"addComment", key, body}, {type:"saveCard", card}, {type:"logDecision", row}]`. At most two Jira writes per SPEC 9. Also returns the exact preview line data. |
| `cache.*` | entity property values `{state, release, evaluatedAt, hash}` and `{holdingUpCount, cards}`; `needsRewrite(stored, fresh)` compares hashes |

Because decisions are "input -> list of intended writes", the same function produces the
confirm preview and the writes that follow it; the application layer only executes the list.

---

## 4. Ports and adapters

Ports are JSDoc typedefs in `src/ports/index.js`; adapters implement them; fakes in
`test/support/fakes/` implement the same contract and run the same contract test suite.

### 4.1 JiraReader

```
readWorld(keys: string[], opts) -> { issues, versions, unreadable, projectIds }
readIssueContext(key)           -> { key, type, labels, components, affectsVersions,
                                     fixVersions, links, projectId, done }
listProjectVersions(projectId)  -> [{ name, released, releaseDate, order }]
```

- Two factories: `jiraReader.asUser()` for every resolver (viewer paths), `jiraReader.asApp()`
  for triggers and the scheduled reconcile only. Jira enforces Browse permission on asUser
  reads; a 403/404 or a key missing from the response maps to `world.unreadable`, which the
  engine turns into CHECKING ("Can't check <K>"). Nothing read asApp is returned to a browser.
  Two errors are never mapped to `unreadable`: Forge's `NEEDS_AUTHENTICATION_ERR` (from any
  read, including the issue type and status lookups) propagates untouched so Jira shows its
  "Allow access" prompt, and a spent time budget propagates so a job pauses and resumes.
- Batching (SPEC 10.1, at most 3 calls for one card):
  1. `POST /rest/api/3/issue/bulkfetch` with `issueIdsOrKeys` (defect + every `done` key),
     `fields=status,fixVersions,issuetype,labels,components,versions,issuelinks,project`.
     No JQL is built from stored data, so no injection surface. Chunks of 100 keys.
  2. `POST /rest/api/3/changelog/bulkfetch` with `fieldIds=["status","fixVersions"]`, only for
     keys whose cheap state shows a reason needing actor/at (left Done, fix version removed).
     Paginated by `nextPageToken`, page cap per call.
  3. `GET /rest/api/3/project/{projectId}/version` (paginated) only when a `fixIn` version is
     not already present on the defect's `fixVersions` payload.
- `mappers.js` merges one history's remove/add items into one fixVersion entry (SPEC 4), maps
  status items by `fieldId`, never by localized display names, and drops every other item.
- `http.js`: route-tagged `requestJira`, retries 429/503 with `Retry-After` (max 2), and a
  20 s time budget per invocation. Keys not read when the budget runs out become unreadable:
  the card shows CHECKING, never a timeout.
- The release list reads all cards of the project in one repository query, takes the union of
  keys, and fetches them in chunks with at most 4 requests in flight; one versions read per
  project.
- One reader per invocation, shared by every use case step of that invocation. It keeps what
  it fetched (issues, changelogs, project versions, the issue type and status lookups), so the
  chunks of a release or of the scheduled job fetch a shared support once. The lookups are
  sent beside the first issue read. Every write goes through the writer, which tells the
  readers: a fix version or link write drops the issue (the next read fetches it again), a
  cache write updates the kept property. Cache writes run at most 4 at a time.
- `test/application/callBudget.test.mjs` counts Jira calls, sequential round trips and storage
  calls per use case through the real reader and writer; a change that adds calls fails it.

### 4.2 JiraWriter

```
setIssueProperty(key, propertyKey, value)   asApp   (cache: knownIssue, holdingUp, knownIssueRef)
setFixVersions(key, { remove, add })        asUser  ("Bring the fix forward")
addComment(key, body)                       asUser  (decision comments)
addLink(fromKey, toKey, "Relates")          asApp   (incoming match, trigger path)
createExampleItems(seed) / deleteById(ids)  asUser  (Setup / Clean up)
```

Writes a user could make themselves run asUser, so Jira checks Edit issues / Add comments.
Cache writes run asApp so the cache never depends on who opened the issue.

### 4.3 CardRepository (`@forge/kvs`)

Forge KVS through `@forge/kvs` (the current package; the older `storage` export of
`@forge/api` is not used). VERIFY at install: latest `@forge/kvs` version and `kvs.transact`
availability. Behind the port so Forge SQL (SPEC 10.4 tables) can replace it without touching
use cases.

| Key | Value |
|---|---|
| `card:<cardId>` | Card (SPEC 6 shape + `id`, `projectId`, `releases`, `customerNote`, `ownerLabel` for example cards only) |
| `by-defect:<defectKey>` | `cardId` |
| `rests-on:<issueKey>` | `[cardId]` reverse index (defect and every `done` key) |
| `by-project:<projectId>` | `[cardId]` |
| `decision:<cardId>:<at>` | SPEC 9 decision row |
| `match:<incomingKey>` | `{cardId, matchedBy, at}` |
| `matches:<cardId>` | `[incomingKey]` incoming bugs matched to a card (count on the card, associations in the graph) |
| `move:<projectId>:<ms>:<issueKey>:<n>` | one row per fix version move; grouped into SPEC 8.2 entries when read, so concurrent events never overwrite each other; pruned daily to the newest 200 |
| `releases-pending` | `[{projectId, version, at, offset}]` releases whose "also in V" update did not finish inside its trigger; the scheduled job resumes them |
| `event:<eventId>:<cardId>` | idempotency marker; pruned by the scheduled job after 30 days |
| `intent:<defectKey>` | pending app-assisted write `{field, target, at}`, 120 s |
| `settings:policy:<projectId>` | `{labels: [...], components: [...]}` per project, default `security`, `data-loss`; changed only with Administer project on that project |
| `settings:clock:<projectId>` | `{days}` simulated days ("Advance clock"), 1 to 60; absent = real clock; changed only with Administer project on that project |
| `reconcile:cursor`, `reconcile:pruned-at` | scheduled job position `{project, card}` and last daily prune |
| `example:<projectId>` | ids of every item Setup created |
| `graph:connection` | `{connectionId, at}` Teamwork Graph connection (layer 2); absent = not connected |
| `graph:site` | `{url}` site base URL for document links, read once from `serverInfo` |
| `graph:object:<cardId>` | `{hash, connectionId, at}` last document written for a card; deleted with the document |
| `graph:pending-delete` | `{ids}` card ids whose document delete failed; sent again by the reconcile (at most 1,000) |
| `graph:pause` | `{connectionId, code, count, triedAt}` passes in a row in which every write failed with one code |
| `settings:graph:<projectId>` | `{publish: true, by, at}` the project writes to the Teamwork Graph; absent = off (the default) |

Reads of many keys use `kvs.batchGet` in chunks of 20; prunes use `kvs.batchDelete`.
Multi-key updates (card + indexes) use `kvs.transact` when available; otherwise the card is
written first and `reconcile` repairs indexes from cards. Only accountIds are stored for real
people; display names are rendered by UI Kit `User` at view time.

### 4.4 Clock, Logger, Permissions

- `Clock.now() -> ISO string`. Use cases never call `Date`. Tests and the battery runner use a
  manual clock.
- `Clock.forProject(projectId, at?) -> {now, simulatedDays}`: the instant evaluation uses for one
  project, `at` moved forward by that project's simulated days ("Advance clock", steps of 1, 7 or
  14 days, at most 60). It is the only way an offset reaches `evaluate`, which still receives a
  plain `now`; viewers, triggers and the reconcile all evaluate a card at its own project's
  instant. The simulated instant only decides what is past due: `evaluatedAt` on results,
  view models and properties, and timestamps (decision rows, matches, budgets) keep `now()`.
  View models carry `simulatedDays` so every card and the release list show "SIMULATED +N
  days"; property values computed while simulated carry `simulated: true`, and a decision
  row written meanwhile carries `simulated: true` and `simulatedDays`. `forProject` is a
  required member; the settings adapter (one per invocation) reads a project's days once.
- `Logger.{debug,info,warn,error}(event, fields)`: JSON lines, level from a Forge variable
  (default `info`). Allowed fields: card ids, counts, durations, error codes, HTTP status.
  Never accountIds, summaries, customer notes or comment bodies.
- `Permissions.can(issueKey, ["EDIT_ISSUES"])`: asUser `GET /rest/api/3/mypermissions`.
  Checked before any asApp-backed write a viewer triggers (card writes in KVS).

### 4.5 GraphPublisher (layer 2, `@forge/teamwork-graph`)

Optional port (`ports.graph`). The adapter (`src/adapters/graph/publisher.js`) takes the SDK
client from the composition root, so tests run the real adapter on a fake client.

- **Connection.** `graph:connector` calls `onConnectionChange` with `CREATED`, `UPDATED` or
  `DELETED` and a `connectionId` (top level in the doc's table, under `body` in its example;
  both read). The id is kept in `graph:connection`; `DELETED` clears it. No connection: every
  graph call is skipped, and the only cost is one KVS read per invocation that evaluates cards.
- **Where it is written.** `syncKnownIssue` (the same step that rewrites `knownIssue`) hands
  every card it keeps current to `publishCards`: triggers, release, "Advance clock" and the
  five-minute reconcile write. A card open (viewer read) sends deletes only, so a page view never
  waits on graph writes. Values computed with a simulated clock are not published.
- **What may be published.** `mayPublish`: the project turned it on in Setup
  (`settings:graph:<projectId>`, Administer project, off by default); neither the defect nor a
  `done` support has an issue security level (`security` field, kept as `secured` only); the
  defect has no label or component of the project's ship policy. Every other card, a withdrawn
  card and, on asApp passes, a card whose defect is gone, has its document deleted. Turning a
  project off deletes its documents at once.
- **Idempotency.** `knownIssueDocument` hashes the card's evaluation hash, state, releases,
  "also in", whether it has an owner, the incoming count, the title, the labels and the
  association list. `publish` writes only documents
  whose hash, or connection, differs from `graph:object:<cardId>`, and stores the hash only after
  the SDK reports the object was taken. So nothing is written twice, a failed or rejected write is
  sent again by the next run (reconcile at the latest, even when `knownIssue` is already
  current), and a new connection gets every card again. A rejection whose `entityId` names no
  id of the batch (the field name is not documented) counts the whole batch as failed. `updateSequenceNumber` is the write
  instant in epoch ms.
- **Delete.** A withdrawn card, a card replaced by "Ship as a known issue" and the cards
  "Clean up example" removes are deleted with `deleteObjectsByExternalId`, only where a document
  was written. A failed delete goes to `graph:pending-delete`, which the reconcile sends again.
  A deleted connection takes its documents with it (Atlassian does this).
- **Pause.** When every write of a run fails with one code on five passes in a row, writes pause
  for that connection (`graph:pause`): one try an hour; a success or a connection change clears it.
- **Limits.** At most 100 objects per `setObjects` call and 100 ids per delete call; at most 500
  associations per object (defect, then `done` supports; incoming bugs are only counted). Ingest is
  rate-limited to 1,500 objects a minute per app and site; only changed cards are sent, and a
  burst over the limit is a failed write that the next reconcile sends again.
- **Failure isolation.** `publishCards` and `removeCards` catch everything and log
  `graph.sync.skipped` / `graph.write.skipped` / `graph.delete.skipped` with a code and count
  only. A card write, a decision or a page view never fails because of the graph.
- **Visibility.** Teamwork Graph access lists name users and groups by the connector's own ids,
  `CONTAINER` is only described for Confluence spaces, and nothing documents inheriting a Jira
  issue's permissions through associations. The only option that fits is `ATLASSIAN_WORKSPACE`
  (anyone in the workspace, Confluence-only users included), so publishing is opt-in per project
  and filtered (above), and documents are minimal: keys, versions, dates, states, reasons with
  people as "someone". No summary, owner, customer note or account id. Revisit if per-issue
  visibility is documented.
- **VERIFY on a live site.** Connector use in an app installed by link; `associations.set` as a
  list (SDK types) vs one object (relationships guide); `type.category` upper case (SDK types)
  vs lower case (document page); icon resource paths in the module (the doc shows https URLs
  only); the `security` field id; the field name inside a rejection's `entityId`.

Docs: module https://developer.atlassian.com/platform/forge/manifest-reference/modules/teamwork-graph-connector/,
`setObjects` https://developer.atlassian.com/platform/teamwork-graph/connector-reference/object-operations/set-objects/,
`deleteObjectsByExternalId` https://developer.atlassian.com/platform/teamwork-graph/connector-reference/object-operations/delete-objects-by-external-id/,
document https://developer.atlassian.com/platform/teamwork-graph/connector-reference/object-types-connectors/document/,
access lists https://developer.atlassian.com/platform/teamwork-graph/permissions-and-access-control-lists/,
associations https://developer.atlassian.com/platform/teamwork-graph/create-relationships/,
rate limits https://developer.atlassian.com/platform/teamwork-graph/rate-limits/.

---

## 5. Application (`src/application/`)

Every use case is `makeX(ports) -> async (input, ctx) -> result`, where `ctx = {accountId,
issueKey?, projectId?, timezone}` comes from the Forge context, never from the payload.

| Use case | Flow |
|---|---|
| `getCardForIssue` | Repository: is the issue a defect, a support (`rests-on`), or an incoming bug (`match`)? Defect: read world asUser, `evaluate`, view model; if the hash differs from the stored property and the snapshot had no unreadable keys, rewrite the cache and flag "Recomputed: the stored state didn't match". None of the three: `{kind:"none"}` empty state. |
| `getHoldingUp` | Support variant (SPEC 2.2): evaluate every open card in `rests-on:<K>` against one shared world. |
| `listByRelease` | One project query, one batched world, `evaluate` per card, rows `{version, released, open, needsDecision, noOwner, fixed}`; the UI writes the line. |
| `proposeTerms` | Read defect context asUser + versions, `isBlockedByPolicy`, `domain.proposeTerms`. |
| `shipAsKnownIssue` | Validate terms, policy check server side, `Permissions.can(EDIT_ISSUES)`, save card + indexes, write cache. |
| `ownIt` | NO_OWNER only. Owner := `ctx.accountId`, `restsOn` := ticked proposed terms. |
| `decide(action)` | `bring-forward` / `keep` / `withdraw`: evaluate, `domain.decide` -> effects; with `confirm:false` return the preview, with `confirm:true` store `intent`, execute effects in order, log the decision. A failed Jira write leaves the card unchanged and returns `PENDING_WRITE`; it is never retried blindly. |
| `onIssueCreated` | Bug only: `matchIncoming`; on a match store it, add the link and `knownIssueRef`. |
| `onIssueUpdated` | Map event; skip if `event:` marker exists; skip changes matching an `intent`; fixVersion change -> `detectSilentMove` + `groupMove`; status/fixVersion on an indexed key -> re-evaluate affected cards (asApp), write cache only when the hash changes. |
| `onVersionReleased` | Re-evaluate the version's cards: partial closure, "also in V", release window for grouping. |
| `reconcile` (scheduled) | Resumes pending releases first, then a `{project, card}` cursor over `by-project` lists in chunks of 50: batched index check and repair, one asApp world per chunk, rewrite stale or edited caches, past-due states. The time budget is checked before every chunk (20 s minus a 3 s margin) and the cursor is saved before stopping. Old `event:` markers and move rows are pruned at most once a day. |
| `setUpExampleProject` | `confirm:false` returns "Will create: 1 project, 4 versions, 5 issues" from `seed.js`; `confirm:true` creates items asUser, stores every created id in `example:<projectId>`, creates the example cards. |
| `cleanUpExample` | Deletes exactly the ids in `example:<projectId>` (never a label search), then the cards; returns the count left (0 -> "Nothing left behind"). |
| `getKnownIssues` (Rovo action) | Read only. `{issueKey}`: the issue's own card, its match and the cards resting on it; `{projectKey, version|component}`: `findProject` asUser, then that project's cards (newest 200). One asUser world, `evaluate` per card, cards whose defect the person cannot read are dropped; a hidden key or project is `NOT_FOUND`. Text from `domain/text/agentLines.js` (UTC), at most 20 items and 16 KB. No cache write. |
| `beforeYouTouch` (Rovo action) | Read only. Cards with a `done` support on the key, evaluated asUser and passed to `supportView`; the sentence "Holding up N known issues in ...; owners ...; moving it out of Done asks them to decide." or "Nothing rests on K." |

Errors: `AppError{code, status}` with codes `INVALID_INPUT`, `FORBIDDEN`, `NOT_FOUND`,
`POLICY_BLOCKED`, `CONFLICT`, `PENDING_WRITE`, `RATE_LIMITED`, `UPSTREAM_UNAVAILABLE`,
`STORAGE_NOT_READY`. Resolvers return `{ok:true, data}` or `{ok:false, error:{code}}`; the
frontend maps codes to SPEC strings. Rovo actions (`src/handlers/rovo.js`) return the use case JSON, or `{found:false, error, message}` with "not-found", "invalid-input" or "unavailable"; the consent error is rethrown. Stack traces stay in logs.

---

## 6. Handlers (`src/handlers/`)

Only wiring and validation. A resolver definition is: read `context` -> validate payload
against its schema -> call the use case -> return the envelope.

- Issue key: always `context.extension.issue.key`; project: `context.extension.project.id`;
  actor: `context.accountId`. Payload fields with the same meaning are rejected.
- `patterns.js`: `ISSUE_KEY = /^[A-Z][A-Z0-9_]{1,254}-[1-9][0-9]{0,9}$/`; version name: string,
  1-255 chars, no control characters; instant: SPEC 5 ISO UTC via `parseInstant`.
- `schemas.js` (no dependency, small hand-written validators, unit-tested):
  - `restsOn`: array of 1-10 supports, `kind` in `done|fixIn|due`, `done.key` matches
    `ISSUE_KEY`, `fixIn.version` matches the version rule, `due.at` parses.
  - `customerNote`: trimmed string, at most 500 chars.
  - `decide`: `action` in `bring-forward|keep|withdraw`, `confirm` boolean, `restsOn` for keep.
  - Unknown fields are rejected.
- Triggers validate `event.issue.key` against `ISSUE_KEY` before any lookup, and treat the
  event only as "something changed on K": the use case re-reads the issue.

---

## 7. Frontend (`src/frontend/`)

- One entry per module (`card`, `ship`, `releases`), each a small container that calls
  `useResolver` and renders shared components. No rules: no state precedence, no matching,
  no term proposals in the UI.
- `useResolver(name, payload)` catches every rejection and envelope error and renders
  `ErrorState`; `reload()` is disabled while a request is in flight; stale responses are
  ignored by a request counter. No endless spinner. `refresh()` is the quiet variant: when
  it fails and data is on screen, the data stays.
- **Same-view refresh.** The card (all three variants) calls `useSameViewRefresh(refresh,
  {issueId})`. It subscribes with `events.on("JIRA_ISSUE_CHANGED")` from `@forge/bridge`, the
  frontend event Jira documents for issue view modules (payload `{issueId, projectId,
  changes}`, sent up to a few seconds after the change); events for another issue are
  ignored and a burst becomes one refetch after a 1.5 s debounce. Fallback, for a host that
  does not deliver the event to a UI Kit panel: on `visibilitychange` (visible) or window
  `focus` the card refetches, at most once every 30 s ("Check now" restarts that interval).
  After the card refetched by other means ("Check now", a decision, "Own it") a pending
  debounce is cancelled and issue events are ignored for 8 s, the echo of the app's own writes.
  No polling. The timing rule lives in `refreshSchedule.js` and is unit-tested.
- `KnownIssueCard` renders the three variants (defect, support, incoming) from the view model.
- `format.js` renders SPEC 2.5/2.6 strings from structured data with `Intl.DateTimeFormat` in
  the viewer's time zone (from the product context; UTC in tests) and guards invalid dates.
- Owners render with UI Kit `User` from accountIds (no user-read scope needed); example
  cards show their stored `ownerLabel`.
- `jira:issueContext` shows only on relevant issues: `displayConditions` on the `knownIssue`,
  `holdingUp` or `knownIssueRef` properties (VERIFY spike S2). Fallback: always shown, with a
  one-line empty state and no fake data.

---

## 8. Manifest modules (layer 1)

| Module | Function |
|---|---|
| `jira:issueContext` known-issue-context | `resolver` |
| `jira:issueAction` ship-as-known-issue | `resolver` |
| `jira:projectPage` known-issues-by-release (Releases + Setup tabs) | `resolver` |
| `jira:entityProperty` knownIssue, holdingUp | JQL aliases (cache only) |
| `trigger` `avi:jira:created:issue`, `avi:jira:updated:issue`, `avi:jira:released:version` (`ignoreSelf: true`) | `triggers` |
| `scheduledTrigger` reconcile, `interval: fiveMinute` | `scheduled` |

Layer 2: `rovo:agent` with two GET `action` modules (`agent-known-issues-fn`,
`agent-before-touch-fn`), and `graph:connector` known-issues-connector (`graph-connection-fn`,
`atlassian:document`, `syncFidelity: mirror`, no form). Nothing in layer 1 depends on them.

A queue consumer (`@forge/events`) is added only if a single trigger invocation cannot finish
the affected cards inside the time budget; until then `onIssueUpdated` processes cards in
bounded batches and leaves the rest to `reconcile`.

---

## 9. Scopes (least privilege)

| Scope | Use cases that need it | Why |
|---|---|---|
| `read:jira-work` | all read paths, every trigger, `reconcile`, `Permissions.can` | issue bulkfetch, changelog bulkfetch, project versions, `mypermissions`; required by the issue and version events |
| `write:jira-work` | `getCardForIssue` and triggers (cache), `onIssueCreated` (link, `knownIssueRef`), `decide` (comment, fix version), `setUpExampleProject` / `cleanUpExample` (create and delete example issues) | entity properties, issue links, comments, fix version edits |
| `storage:app` | every use case that touches cards, policy, intents, markers | Forge KVS |
| `manage:jira-project` | `setUpExampleProject`, `cleanUpExample` only | create and delete the example project's versions and components |
| `write:project:jira` (granular) | `setUpExampleProject`, `cleanUpExample` only | create and delete the example project. Checked on a live site: project creation needs this (or the broader `manage:jira-configuration`) plus the Jira admin global permission |

| `read:object:jira`, `write:object:jira`, `delete:object:jira` | `publishCards`, `removeCards` (layer 2) | Teamwork Graph connector: write and delete card documents; all three are listed by the module doc. Adding them made the deploy a major version that an admin must agree to |

Not requested: `read:jira-user` (owners render through UI Kit `User`), `manage:jira-configuration`,
any Confluence or user-write scope. Every scope in `JUDGES.md` must match `manifest.yml`
exactly, each justified by the button that uses it.

Write rules on top of scopes:
- viewer-triggered card changes need `EDIT_ISSUES` on the defect (`Permissions.can`, asUser);
- Setup and Clean up need project admin rights; Jira enforces them because both run asUser;
- the policy check runs in `shipAsKnownIssue` and `ownIt`, not only as a disabled button;
- entity properties are a search cache: they are written, never read back as input to
  `evaluate` or to a decision (an edited property is rewritten on the next read or reconcile).

---

## 10. Testing and checks

| Command | Covers |
|---|---|
| `npm test` | domain unit, scenario, held-out and property tests; validators; mappers with captured REST payloads; `format.js`; application use cases with fakes, including one support in a project the viewer cannot read (must be CHECKING, no key leaked) and a call-budget assertion (at most 3 Jira calls for one card) |
| `npm run eval` | `scripts/eval.mjs`: replays `test/fixtures/battery/B1-B7` through the application use cases wired to fakes (entered through the real trigger handlers and event mappers) and through the naive rule chain, prints "Naive rule chain: N/7 · Airworthy: M/7" and the states-only line; `--state-only`, `--reconcile clock`, `--fixed-out-of-scope` |
| `npm run check` | `verify:frozen`, `lint:vocab`, `check:layers`, `npm test` (which runs the eval through `test/eval.test.mjs`) |
| CI | the above plus `forge lint` and `npm audit --omit=dev --audit-level=high`; `permissions: contents: read`, actions pinned by commit SHA, `npm ci` only |

`test/fixtures/**` stays frozen; the engine tests import `src/domain/evaluate.js`.

---

## 11. Implementation notes (layer 1, as built)

Where the code differs from the target above, and why:

- **Frontend imports.** `src/frontend/` may import `src/domain/constants.js` and `src/domain/text/`
  (pure string rules: SPEC 2.5/2.6 lines, previews, release rows). The server returns structured
  view models only; wording and the viewer's time zone are applied in the browser. Text that names
  a person is returned as parts (`string | {user: accountId}`); the UI renders users with UI Kit
  `User` and decision comments render them as ADF mentions, so no user-read scope is needed.
- **Errors.** `AppError` and the codes live in `src/domain/errors.js` so adapters can raise them
  without importing the application layer; `src/application/errors.js` re-exports them.
- **Handlers get adapters only through `src/composition.js`.** The logger and the event mappers
  are injected by `src/index.js`; `scripts/check-layers.mjs` enforces the table in section 1.
- **`ownIt`** lives in `src/application/decide.js` next to `decide`: both run the same
  load -> plan -> preview/execute flow over `domain/decisions.planDecision`.
- **Cache comparison** reads the stored `knownIssue` / `holdingUp` values from the same issue
  bulkfetch (`properties` field), so the hash check costs no extra call. The stored value is
  compared, never used as input to `evaluate`.
- **ExampleGateway port** (asUser) creates and deletes the example project, versions, components
  and issues; its single asApp call is the setup's own fix move (logged as "example setup").
  Jira assigns the example's issue keys, so they are `PLN-1` ... `PLN-5`, not the SPEC 11.1 numbers.
- **Release window.** `onVersionReleased` stores `{version, at}` per project
  (`releases-recent:<projectId>`); the detector and the grouping rule read it.
- **Scheduled reconcile** runs every five minutes (`fiveMinute` is in the manifest schema).

Still to check on a live site (each has a fallback in SPEC):
- the `updated:issue` changelog item names (`fieldId: "fixVersions"` / `"status"`; the mapper also
  accepts `field`), the `released:version` payload field names, and `ignoreSelf`;
- the company-managed project template key used by "Set up example project", and whether
  project creation needs a scope beyond `manage:jira-project`;
- `knownIssueState` / `holdingUpCount` JQL aliases end to end;
- same-view refresh of the issue context after a transition: whether `JIRA_ISSUE_CHANGED`
  reaches the UI Kit `jira:issueContext` panel for a transition and a fix version edit, and
  whether the focus fallback fires inside the panel frame ("Check now" stays as the manual path).
