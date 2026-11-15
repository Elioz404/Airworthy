// Port contracts (JSDoc only). Adapters in src/adapters implement them; test fakes in
// test/support/fakes implement the same shapes. Use cases depend on nothing else.

/**
 * @typedef {{kind:"done", key:string} | {kind:"fixIn", version:string} | {kind:"due", at:string}} Support
 *
 * @typedef {object} Card
 * @property {string} id
 * @property {string} defect
 * @property {string} projectId
 * @property {string|null} owner        accountId, or null (NO_OWNER)
 * @property {string|null} [ownerLabel] display label, example cards only
 * @property {"explicit"|"silent-move"} origin
 * @property {boolean} withdrawn
 * @property {string[]} releases
 * @property {string[]} alsoIn          versions added by a release event
 * @property {Support[]} restsOn
 * @property {string} customerNote
 * @property {string} createdAt
 *
 * @typedef {object} WorldIssue
 * @property {boolean} done
 * @property {string[]} fixVersions
 * @property {{field:"status"|"fixVersion", from, to, actor, at}[]} changelog
 * @property {boolean} isBug
 * @property {string} summary
 * @property {string[]} labels
 * @property {string[]} components
 * @property {string[]} affectsVersions
 * @property {{key:string, isBug:boolean, done:boolean}[]} links
 * @property {string} projectId
 * @property {{knownIssue?:object, holdingUp?:object}} properties  cached values (comparison only)
 *
 * @typedef {{issues: Object<string, WorldIssue>, versions: Object<string, {released:boolean,
 *   releaseDate:string|null}>, unreadable: string[]}} World
 */

/**
 * @typedef {{id:string, name:string, released:boolean, releaseDate:string|null}} Version
 *
 * @typedef {object} JiraReader  asUser for viewers, asApp for triggers and the scheduled job
 * @property {(req: {issueKeys:string[], defectKeys?:string[], versionNames?:string[],
 *   withChangelog?:boolean}) => Promise<World>} readWorld
 *   at most 3 Jira calls per chunk; unreadable keys are listed, never thrown;
 *   `withChangelog: false` skips the changelog read (detection paths need no actor/at)
 * @property {(projectId:string) => Promise<(Version & {order:number})[]>} listProjectVersions
 * @property {(versionId:string) => Promise<Version|null>} getVersion  null when it cannot be read
 */

/**
 * @typedef {object} JiraWriter
 * @property {(key:string, propertyKey:string, value:object) => Promise<void>} setIssueProperty  asApp
 * @property {(key:string, change:{remove:string[], add:string[]}) => Promise<void>} setFixVersions  asUser
 * @property {(key:string, parts:(string|{user:string})[]) => Promise<void>} addComment  asUser
 * @property {(fromKey:string, toKey:string) => Promise<void>} addLink  asApp, "Relates"
 */

/**
 * @typedef {object} Permissions  asUser
 * @property {(issueKey:string) => Promise<boolean>} canEditIssue
 * @property {(projectId:string) => Promise<boolean>} canAdministerProject
 */

/**
 * @typedef {{actor:string|null, version:string, at:string, key:string}} Move  one fix version move
 * @typedef {{projectId:string, version:string, at:string, offset?:number}} PendingRelease
 *
 * @typedef {object} CardRepository  cards, their indexes and the per-card / per-project records
 * @property {(id:string) => Promise<Card|null>} getCard
 * @property {(defectKey:string) => Promise<Card|null>} getCardByDefect
 * @property {(card:Card, previous?:Card|null) => Promise<void>} saveCard  card + indexes, one transaction
 * @property {(card:Card) => Promise<void>} deleteCard
 * @property {(issueKey:string) => Promise<Card[]>} listCardsRestingOn  defect or `done` key
 * @property {(issueKeys:string[]) => Promise<Card[]>} listCardsRestingOnAny  union, each card once
 * @property {(projectId:string) => Promise<Card[]>} listProjectCards
 * @property {() => Promise<string[]>} listProjectIds
 * @property {(cards:Card[]) => Promise<number>} repairIndexes  re-saves cards whose indexes are missing
 * @property {(incomingKey:string) => Promise<object|null>} getMatch
 * @property {(match:{cardId, incomingKey, matchedBy, at}) => Promise<void>} saveMatch
 * @property {(cardId:string) => Promise<number>} countMatches
 * @property {(row:object) => Promise<void>} logDecision
 * @property {(cardId:string) => Promise<object|null>} lastDecision
 * @property {(projectId:string, moves:Move[]) => Promise<void>} appendMoves  one row per move
 * @property {(projectId:string) => Promise<Move[]>} listMoves  oldest first; grouped on read
 * @property {(projectId:string, keep:number) => Promise<number>} pruneMoves  keeps the newest `keep`
 * @property {(projectId:string) => Promise<number>} clearMoves
 * @property {(projectId:string) => Promise<{version, at}[]>} getRecentReleases
 * @property {(projectId:string, list:{version, at}[]) => Promise<void>} saveRecentReleases
 * @property {() => Promise<PendingRelease[]>} listPendingReleases
 * @property {(entry:PendingRelease) => Promise<void>} savePendingRelease  one per project + version
 * @property {(entry:PendingRelease) => Promise<void>} clearPendingRelease
 * @property {(eventId:string, cardId:string, at:string) => Promise<boolean>} markEvent  false if seen
 * @property {(olderThan:string) => Promise<number>} pruneEventMarkers
 * @property {(defectKey:string) => Promise<object|null>} getIntent
 * @property {(defectKey:string, intent:object) => Promise<void>} setIntent
 * @property {(defectKey:string) => Promise<void>} clearIntent
 */

/**
 * @typedef {object} Settings
 * @property {(projectId:string) => Promise<{labels:string[], components:string[]}>} getPolicy
 *   the project's ship policy, or the default one
 * @property {(projectId:string, policy:{labels:string[], components:string[]}) => Promise<void>} savePolicy
 * @property {(projectKey:string) => Promise<object|null>} getExample  example-project manifest
 * @property {(projectKey:string, manifest:object|null) => Promise<void>} saveExample  null deletes
 * @property {() => Promise<{project:number, card:number}|null>} getCursor  reconcile position
 * @property {(cursor:{project:number, card:number}|null) => Promise<void>} saveCursor
 * @property {() => Promise<string|null>} getLastPrune  instant of the last daily prune
 * @property {(at:string) => Promise<void>} saveLastPrune
 */

/**
 * @typedef {object} ExampleGateway  asUser unless noted; Jira enforces admin rights
 * @property {(key:string) => Promise<boolean>} isProjectKeyTaken  asApp, so hidden projects count
 * @property {(p:{key, name, leadAccountId}) => Promise<{id:string, key:string}>} createProject
 * @property {(projectId, name) => Promise<{id:string}>} createVersion
 * @property {(versionId, releaseDate) => Promise<void>} releaseVersion
 * @property {(projectKey, name) => Promise<{id:string}>} createComponent
 * @property {(fields:object) => Promise<{id:string, key:string}>} createIssue
 * @property {(key:string) => Promise<boolean>} transitionToDone  false when no Done transition exists
 * @property {(fromKey, toKey) => Promise<void>} linkRelates
 * @property {(key:string, change:{remove:string[], add:string[]}) => Promise<void>} moveFixVersionAsApp
 *   asApp: the setup's own fix move, attributed to "example setup", not to the person
 * @property {(issueId:string) => Promise<boolean>} deleteIssue   false when already gone
 * @property {(projectId:string) => Promise<boolean>} deleteProject
 */

/**
 * @typedef {{now: () => string}} Clock
 * @typedef {{debug:Function, info:Function, warn:Function, error:Function}} Logger
 *   (event:string, fields:object) - ids, counts, codes only; never names, notes or comment text
 */

export {};
