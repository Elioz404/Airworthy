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
 * @property {boolean} [secured]  an issue security level is set (never published to the graph)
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
 *   at most 3 Jira calls per chunk; unreadable keys are listed, never thrown (only the consent
 *   error and a spent time budget are thrown, so Forge can ask for access and a job can pause);
 *   `withChangelog: false` skips the changelog read (detection paths need no actor/at)
 * @property {(projectId:string) => Promise<(Version & {order:number})[]>} listProjectVersions
 * @property {(versionId:string) => Promise<Version|null>} getVersion  null when it cannot be read
 * @property {(projectKey:string) => Promise<{id:string, key:string}|null>} findProject  null when the
 *   project does not exist or this identity cannot see it
 *   One reader serves one invocation and fetches each issue, changelog and version list once.
 * @property {(keys:string[]) => void} forget  drop what was read for these issues (after a write)
 * @property {(key:string, propertyKey:string, value:object) => void} noteProperty  a property written
 */

/**
 * @typedef {object} JiraWriter
 * @property {(key:string, propertyKey:string, value:object) => Promise<void>} setIssueProperty  asApp
 * @property {(key:string, change:{remove:string[], add:string[]}) => Promise<void>} setFixVersions  asUser
 * @property {(key:string, parts:(string|{user:string})[]) => Promise<void>} addComment  asUser
 * @property {(fromKey:string, toKey:string, options?:{asUser:boolean}) => Promise<void>} addLink  asUser for confirmations, "Relates"
 */

/**
 * @typedef {object} Permissions  asUser
 * @property {(issueKey:string) => Promise<boolean>} canEditIssue
 * @property {(projectId:string) => Promise<boolean>} canAdministerProject
 * @property {() => Promise<boolean>} isJiraAdmin  the "Administer Jira" global permission
 */

/**
 * @typedef {{actor:string|null, version:string, at:string, key:string}} Move  one fix version move
 * @typedef {{projectId:string, version:string, at:string, offset?:number}} PendingRelease
 *
 * @typedef {object} CardRepository  cards, their indexes and the per-card / per-project records
 * @property {(id:string) => Promise<Card|null>} getCard
 * @property {(defectKey:string) => Promise<Card|null>} getCardByDefect
 * @property {(card:Card, previous?:Card|null) => Promise<void>} saveCard  card + indexes, one transaction
 * @property {(entries:{card:Card, previous:Card|null}[]) => Promise<void>} saveCards  many cards, one
 *   index read; each card's writes stay in one transaction
 * @property {(card:Card) => Promise<void>} deleteCard
 * @property {(issueKey:string) => Promise<Card[]>} listCardsRestingOn  defect or `done` key
 * @property {(issueKeys:string[], known?:Map<string,Card>) => Promise<Card[]>} listCardsRestingOnAny
 *   union, each card once; cards in `known` are returned as given, not read again
 * @property {(projectId:string) => Promise<Card[]>} listProjectCards
 * @property {() => Promise<string[]>} listProjectIds
 * @property {(cards:Card[]) => Promise<number>} repairIndexes  re-saves cards whose indexes are missing
 * @property {(incomingKey:string) => Promise<object|null>} getMatch
 * @property {(match:{cardId, incomingKey, matchedBy, at}) => Promise<void>} saveMatch
 * @property {(cardId:string) => Promise<number>} countMatches
 * @property {(cardIds:string[]) => Promise<Map<string,string[]>>} listMatchesFor  cardId -> incoming keys
 * @property {(row:object) => Promise<void>} logDecision
 * @property {(cardId:string) => Promise<object|null>} lastDecision
 * @property {(projectId:string, moves:Move[]) => Promise<void>} appendMoves  one row per move
 * @property {(projectId:string) => Promise<Move[]>} listMoves  oldest first; grouped on read
 * @property {(projectId:string, keep:number) => Promise<number>} pruneMoves  keeps the newest `keep`
 * @property {(projectId:string) => Promise<number>} clearMoves
 * @property {(projectId:string, cards:Card[]) => Promise<number>} purgeProject  deletes every key kept for
 *   the project and these cards (event markers are left to the daily prune)
 * @property {(projectId:string) => Promise<{version, at}[]>} getRecentReleases
 * @property {(projectId:string, list:{version, at}[]) => Promise<void>} saveRecentReleases
 * @property {() => Promise<PendingRelease[]>} listPendingReleases
 * @property {(entry:PendingRelease) => Promise<void>} savePendingRelease  one per project + version
 * @property {(entry:PendingRelease) => Promise<void>} clearPendingRelease
 * @property {(eventId:string, cardId:string, at:string) => Promise<boolean>} markEvent  false if seen
 * @property {(eventId:string, cardIds:string[], at:string) => Promise<string[]>} markEvents  ids not seen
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
 * @property {(projectId:string) => Promise<number>} getClockOffset  simulated days, 0 = real clock
 * @property {(projectId:string, days:number) => Promise<void>} saveClockOffset  0 deletes
 * @property {(projectId:string) => Promise<boolean>} getGraphPublishing  Teamwork Graph on for the project (default off)
 * @property {(projectId:string, publish:boolean, by:string, at:string) => Promise<void>} saveGraphPublishing  false deletes
 * @property {(projectKey:string) => Promise<object|null>} getExample  example-project manifest
 * @property {(projectKey:string, manifest:object|null) => Promise<void>} saveExample  null deletes
 * @property {(projectId:string) => Promise<void>} clearProject  deletes the project's policy, clock and graph choice
 * @property {() => Promise<{project:number, card:number}|null>} getCursor  reconcile position
 * @property {(cursor:{project:number, card:number}|null) => Promise<void>} saveCursor
 * @property {() => Promise<string|null>} getLastPrune  instant of the last daily prune
 * @property {(at:string) => Promise<void>} saveLastPrune
 */

/**
 * @typedef {object} ExampleGateway  asUser unless noted; Jira enforces admin rights
 * @property {(key:string) => Promise<boolean>} isProjectKeyTaken  asApp: true when Jira would refuse the key
 *   for a new project (hidden, trashed and renamed projects count)
 * @property {(key:string) => Promise<{id, key, name, leadAccountId}|null>} findProject  asApp
 * @property {(p:{key, name, leadAccountId}) => Promise<{id:string, key:string}>} createProject
 * @property {(projectKey:string) => Promise<{id:string, name:string}[]>} listComponents  asApp
 * @property {(projectId:string) => Promise<{id:string, name:string}[]>} listVersions  asApp
 * @property {(projectId:string, label:string) => Promise<{id:string, key:string, summary:string}[]>} findLabelledIssues
 *   asApp, JQL search: the project's issues with that label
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
 * @typedef {{id:string, defect:string, title:string, header:string, text:string,
 *   labels:string[], associations:string[], createdAt:string, hash:string}} GraphDocument  one card (domain/text/graphLines.js)
 *
 * @typedef {object} GraphPublisher  Teamwork Graph connector, asApp (layer 2; optional port)
 * @property {() => Promise<{connectionId:string}|null>} connection  null until an admin connects
 * @property {() => Promise<{connected:boolean}>} status
 * @property {(change:{action:"CREATED"|"UPDATED"|"DELETED", connectionId:string, at:string}) => Promise<boolean>} saveConnection
 * @property {(docs:GraphDocument[]) => Promise<{written:number, failed:number}>} publish
 *   writes only documents whose hash changed since the last write to this connection; never
 *   throws for a graph failure, a failed document is written on a later pass
 * @property {(cardIds:string[]) => Promise<{removed:number, failed:number}>} remove
 *   deletes the documents written for these cards; a failed delete is kept for a retry
 * @property {() => Promise<string[]>} pendingRemovals  card ids whose delete is still to be sent
 */

/**
 * @typedef {object} Clock
 * @property {() => string} now  the real clock: timestamps, time budgets
 * @property {(projectId:string, at?:string) => Promise<{now:string, simulatedDays:number}>} forProject
 *   the instant evaluation uses for one project: `at` (default now()) moved forward by that
 *   project's simulated days (one settings read per project per call).
 * @typedef {{debug:Function, info:Function, warn:Function, error:Function}} Logger
 *   (event:string, fields:object) - ids, counts, codes only; never names, notes or comment text
 */

export {};
