# Rovo agent and Teamwork Graph notes

Research notes for layer 2 (`rovo:agent` with the `get_known_issues` and
`before_you_touch` actions; Teamwork Graph connector writing each card as a document).
Read from developer.atlassian.com on 2026-11-15. Where the docs were silent or disagreed, the
notes below say what a live development site showed on 2026-11-15, or that it is still open.

## Live-site results (2026-11-15)

- **Rovo agent.** Runs on a live site with Rovo; both actions read Jira `asUser`. Rovo sent
  the person's `accountId` in `payload.context`, not in the handler's second argument as the doc
  says; the handler reads both. No Rovo-specific scope was needed:
  `forge lint` and the deploy took the actions with `read:jira-work` only. Rovo puts the
  action's answer in its own words.
- **Teamwork Graph.** The connector was connected and the graph took all 4 documents of the
  example project, sent with the SDK types' shapes (`associations.set` as a list,
  `type.category` upper case). The connection change payload is read both top level and under
  `body`.
- **Still open.** A connector in an app installed by the distribution link (the live run was a
  development install); prompt, starter and action limits (none documented); whether a
  non-admin account sees the same `asUser` behaviour in an agent action as an admin.

## 1. `rovo:agent` module

Doc: https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-agent/

| Key | Type | Required | Notes |
|---|---|---|---|
| `key` | string | yes | `^[a-zA-Z0-9_-]+$`, unique in the manifest |
| `name` | string | yes | at most 30 characters |
| `description` | string | no | what the agent does, shown to people |
| `icon` | string | no | `resource:<key>;<path>` or absolute URL; generic avatar if missing |
| `prompt` | string | yes | inline text, or a resource path such as `resource:agent-resource;prompts/agent-prompt.txt` (Forge CLI 10.6.0+) |
| `conversationStarters` | string[] | no | suggestions shown when someone opens the agent |
| `actions` | string[] | no | keys of `action` modules the agent may call |
| `skills` | string[] | no | keys of `rovo:skill` modules (Preview, not needed here) |
| `followUpPrompt` | string | no | used to suggest follow-up questions |

- Prompt: keep it in a resource file (`resources:` entry with a folder path); long inline
  prompts bloat the manifest.
- No documented limit on prompt length, number of starters or number of actions (still open).
- Requirements (tutorial https://developer.atlassian.com/platform/forge/build-a-jira-issue-analyst-rovo-agent/):
  Rovo must be active for the organization; the agent appears in Chat > agent selector >
  Browse agents. The tutorial notes an agent used from an issue page gets issue context;
  other Jira views give less context.
- Atlassian may screen agents under the Acceptable Use Policy (same tutorial).

## 2. `action` module (called by `rovo:agent`)

Doc: https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-action/

| Key | Required | Notes |
|---|---|---|
| `key` | yes | `^[a-zA-Z0-9_-]+$` (underscores allowed, so `get_known_issues` is valid) |
| `name` | yes | display name |
| `function` | yes (hosted) | key of a `function` module; `endpoint` instead for Forge Remote |
| `actionVerb` | yes | `GET`, `CREATE`, `UPDATE`, `DELETE`, `TRIGGER`. Agents run from automation rules only call `GET` actions |
| `description` | yes | tells the agent when to call the action |
| `inputs` | yes | map of `inputName` to `{ title, type, required, description }` |

- Input `type`: `string`, `integer`, `number`, `boolean`. `required` is a boolean.
  `description` is listed as optional in the structure and required in the table: always set it.
- Both our actions are `actionVerb: GET` (read only).

Handler: `export async function handler(payload, context)`.

- `payload.<inputName>`: the values the agent filled in. They come from the model and can be
  wrong or invented: never use them to decide who may see what.
- `payload.context` (only in some locations): `cloudId`, `moduleKey`; on a Jira issue also a
  `jira` object with `issueKey`, `issueId`, `issueType`, `issueTypeId`, `projectKey`,
  `projectId`, `url`, `resourceType` (so `payload.context.jira.issueKey`; the example shows
  `issueKey` as a number, with the key in `url`). The app reads `context.jira` first, then the
  key in `url`, then a flat `context.issueKey` as a fallback, and only to fill a missing input.
- `context.accountId`: the person chatting, per the doc. On the live site Rovo sent it as
  `payload.context.accountId` instead; the app reads `context.accountId` first, then that.
- Return a string or a JSON object; the agent turns it into the reply. Keep it small and
  factual (the "Holding up N known issues in ..." sentence plus structured fields).

Limits:

- Data: 5 MB per action (rovo-action doc).
- Time: action modules have a 55 second runtime limit
  (https://developer.atlassian.com/platform/forge/limits-invocation/).

Identity and the user's permissions:

- The action doc does not say whether an action runs as the user or the app. The function
  can call either `api.asUser()` or `api.asApp()`.
- `asUser()` from a Rovo tool "respects the invoking user's own Jira permissions"
  (https://developer.atlassian.com/platform/forge/read-jira-issues-with-a-rovo-mcp-tool/).
  That page covers `rovo:mcp` tools built on `action`; for `rovo:agent` actions the live site
  showed the same (see the live-site results above).
- As built: read the issue with `asUser()` first; a 403/404 means "not found" (the agent
  answers "Not found" when the person cannot see it). Only then read our KVS cards (app storage) and filter every
  linked issue (holding up, owners) through an `asUser()` bulk read so nothing the person
  cannot see is named. Keep NEEDS_AUTHENTICATION_ERR propagating (live-site lesson).
- A community report says `asUser()` returned nothing for non-admin users in `rovo:mcp`
  (https://community.developer.atlassian.com/t/rovo-mcp-api-asuser-returns-undefined-useraccess-enabled-false-despite-hasaccess-true/102510).
  Unofficial; not yet tried with a non-admin account (still open).

First sketch (the shipped modules are in `manifest.yml`, with different keys and names):

```yaml
rovo:agent:
  - key: known-issues-agent
    name: Known issues
    description: Tells you which known issues an issue, component or version is holding up.
    prompt: resource:agent-prompt;prompt.txt
    conversationStarters:
      - What is this issue holding up?
    actions:
      - get_known_issues
      - before_you_touch
action:
  - key: before_you_touch
    name: Before you touch
    function: before-you-touch-fn
    actionVerb: GET
    description: Lists the known issues that rest on a Jira issue and who owns them.
    inputs:
      issueKey:
        title: Issue key
        type: string
        required: true
        description: The Jira issue key, for example ABC-123.
```

## 3. Teamwork Graph connector (`graph:connector`, `@forge/teamwork-graph`)

Module doc: https://developer.atlassian.com/platform/forge/manifest-reference/modules/teamwork-graph-connector/
Tutorial: https://developer.atlassian.com/platform/forge/build-a-teamwork-graph-connector/

Maturity (as documented on 2026-11-15):

- The module page shows no EAP/Preview/GA label (updated 2026-04-14). The tutorial says
  connectors are "under active development".
- The Teamwork Graph API is labelled Preview, with "1 month notice" before design changes
  (https://developer.atlassian.com/platform/teamwork-graph/limitations-and-considerations/,
  https://developer.atlassian.com/platform/teamwork-graph/scopes/).
- Search summaries mention a Forge connector EAP enrolment; no official page fetched today
  says so. Treat as possibly gated until a deploy on our site shows otherwise.

Manifest shape (`modules.graph:connector[]`):

- `key` (required), `name` (required, shown to customers)
- `icons` (required): `light`, `dark`
- `objectTypes` (required): e.g. `[atlassian:document]`
- `capabilities` (optional): `replicatesPermissions` (bool), `syncFidelity`
  (`append` | `upsert` | `mirror`), `supportsIncrementalSync` (bool)
- `auth.provider` (optional, only for an external OAuth service; not needed: our source is Jira)
- `datasource` (required):
  - `onConnectionChange.function` (required): called with action `CREATED`, `UPDATED`,
    `DELETED`, the connection name, `connectionId` and config properties. The schema lists them
    top level while the example nests them under `body`; the app reads both.
  - `formConfiguration` (optional): `instructions[]`, `form[]` sections with `properties`
    (`key`, `label`, `type` string|number|boolean, `isRequired`, `isSensitive`,
    `hideInEditView`), `validateConnection.function` (throw `Error("reason")` to reject).

Object types: 26 listed
(https://developer.atlassian.com/platform/teamwork-graph/connector-reference/object-types-connectors/overview/),
including document, message, work item, project, space, comment. We use `atlassian:document`
(https://developer.atlassian.com/platform/teamwork-graph/connector-reference/object-types-connectors/document/).

Document object, required fields: `schemaVersion` ("2.0"), `id` (our external id, e.g.
card id), `updateSequenceNumber` (increase on every write), `displayName`, `url`, `createdAt`,
`lastUpdatedAt` (ISO 8601), `permissions`, and the `atlassian:document` block with
`type` (`category`: `document` | `page` | `web_page` | ...) and `content` (`mimeType`
required, `text` optional). Optional: `description`, `createdBy`, `lastUpdatedBy`, `owners`,
`parentKey`, `containerKey`, `labels`, `associations`.

Permissions (https://developer.atlassian.com/platform/teamwork-graph/permissions-and-access-control-lists/):
`permissions: [{ accessControls: [{ principals: [{ type }] }] }]`. Types: `USER` and `GROUP`
(external `id`), `ATLASSIAN_WORKSPACE` (everyone in the workspace), `CONTAINER`. Principals in
one access control are OR, access controls are AND. Note: `ATLASSIAN_WORKSPACE` would show a
card to people who cannot see the defect in Jira, and nothing documents Jira issue permissions
carrying over through associations.
Chosen: `ATLASSIAN_WORKSPACE` (group ids are the connector's own, not Jira's), so publishing is
off per project until a project admin turns it on in Setup, and a card whose defect or support
has an issue security level, or whose defect has a ship-policy label or component, is never
written (its document is deleted). `labels` sit inside the `atlassian:document` block (document
page); the app puts the version names there.

Associations to Jira issues (https://developer.atlassian.com/platform/teamwork-graph/create-relationships/):

```js
associations: { set: { associationType: "issueIdOrKeys", values: ["ABC-123", "10001"] } }
```

`issueIdOrKeys` is the only documented value for Jira issues; at most 500 per object;
document supports it. The document page shows `associations` as a list of
`{ associationType, values }` while the guide shows `{ set: {...} }`. The app follows the SDK
types (`set` holding a list), and the live site took the documents in that shape. `setRelationships` exists for links without re-sending objects.

SDK (`import { graph } from '@forge/teamwork-graph'`):

- `graph.setObjects({ objects, connectionId, properties? })`: 1 to 100 objects per call,
  up to 5 string `properties` tags. Result: `{ success, results?, error?, originalError? }`;
  `results` holds three lists keyed by entity (the taken list, `rejected`, `validObjects`;
  exact names in the doc). Each rejected item carries `errors[]`
  (https://developer.atlassian.com/platform/teamwork-graph/connector-reference/object-operations/set-objects/).
- `graph.deleteObjectsByExternalId({ objectType, externalIds, connectionId })`: 1 to 100 ids,
  result `{ success, error?, originalError? }`
  (https://developer.atlassian.com/platform/teamwork-graph/connector-reference/object-operations/delete-objects-by-external-id/).
- `graph.deleteObjectsByProperties` also exists
  (https://developer.atlassian.com/platform/teamwork-graph/connector-reference/object-operations/delete-objects-by-properties/).
- There is no plain `deleteObjects`.
- Rate limits per app and site (https://developer.atlassian.com/platform/teamwork-graph/rate-limits/):
  1,500 objects/minute ingest (50,000 with `operationType=BACKFILL`); delete by external id
  500 ids/minute; delete by properties 1,500 calls/minute. Push writes through the existing
  queue with batching.
- `connectionId` comes from `onConnectionChange` (store it in KVS); with no connection,
  skip writes.

Scopes (module doc example and tutorial): `read:object:jira`, `write:object:jira`,
`delete:object:jira`.

Connection and install:

- Admin path: Atlassian Administration > Apps > Site > Connected apps > the app >
  Connections > Connect (nickname, "Before you begin" instructions, form fields). The same
  dialog shows in Rovo.
- Deleting a connection removes its data from the graph automatically.
- Installing an app with Teamwork Graph scopes needs an organization admin. Connectors only
  work in apps installed into Jira. Forge only, not Connect.
- Distribution link install: not documented. A development install worked on the live site;
  an install by the distribution link on a clean site is still open.
- Where data shows: "Search, Rovo Chat, Rovo Agents, and Atlassian Analytics"; the connector
  shows as a Search filter
  (https://developer.atlassian.com/platform/teamwork-graph/connector-reference/overview/).
- Data rules: no email, calendar, HR, regulated finance/health or special-category data.
  Documents hold issue keys, version names, dates and states only: no summary, owner or
  customer note.

## 4. Scope changes

Scopes before layer 2: `read:jira-work`, `write:jira-work`, `storage:app`, `manage:jira-project`,
`write:project:jira`, `read:project:jira`.

| Feature | New scopes | Note |
|---|---|---|
| `rovo:agent` + `action` (read only, `asUser`) | none: `read:jira-work` covers issue reads and bulkfetch | no Rovo-specific scope in the module docs; `forge lint` and the deploy agreed |
| `graph:connector` | `read:object:jira`, `write:object:jira`, `delete:object:jira` | org admin needed to install; new consent |

Any added scope makes the next deploy a major version; existing installs keep the old
version until an admin agrees to the new scopes. The connector scopes shipped in one change, so
there was only one new consent screen, and layer 1 runs the same without a connection.
