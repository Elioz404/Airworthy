#!/usr/bin/env node
// Impact research: how often are bugs pushed to a later release without a word?
//
// Reads the public Apache Jira (https://issues.apache.org/jira, REST API v2, no login) and
// measures, per project, how often an open Bug loses a Fix Version (moved to a later version,
// or simply removed) with no comment by anyone on that issue within 24 hours either side. The
// headline is the one-by-one figure: bulk release moves are counted apart, and relabels of
// placeholder buckets (5.x, Future) are not deferrals at all.
//
// Usage:
//   node scripts/impact/apacheSilentDeferrals.mjs            # uses the cache when present
//   node scripts/impact/apacheSilentDeferrals.mjs --refresh  # ignore the cache, fetch again
//   node scripts/impact/apacheSilentDeferrals.mjs --projects SPARK,FLINK --cap 500
//   node scripts/impact/apacheSilentDeferrals.mjs --as-of 2026-11-15T06:00:00Z  # fixed window end
//
// Raw responses are cached under private/apache-cache/ (gitignored). Results are written to
// docs/IMPACT.json and docs/IMPACT.md. Only aggregate numbers and issue keys are written out,
// never people's names.

import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const CACHE = join(ROOT, "private", "apache-cache");
const BASE = "https://issues.apache.org/jira/rest/api/2";
const UA = "airworthy-research-script";
const MIN_GAP_MS = 600; // at most ~1.7 requests per second
const PAGE = 100;

const args = process.argv.slice(2);
const argVal = (name, dflt) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : dflt;
};
const REFRESH = args.includes("--refresh");
const PROJECTS = argVal("--projects", "SPARK,CASSANDRA,FLINK,HBASE,KAFKA").split(",").map((s) => s.trim()).filter(Boolean);
const CAP = Number(argVal("--cap", "2000"));
const AS_OF = argVal("--as-of", null);
if (AS_OF !== null && Number.isNaN(Date.parse(AS_OF))) throw new Error(`--as-of: not a date: ${AS_OF}`);
const WINDOW_DAYS = 730;
const COMMENT_WINDOW_MS = 24 * 3600e3;
const PAIR_WINDOW_MS = 3600e3; // a removal and an addition up to 1 h apart are one move
const CORRECTION_MS = 3600e3; // removing a version added less than 1 h earlier is a typo fix
const RESTORE_MS = 3 * 86400e3; // a removed version put back within 3 days was not deferred
const BULK_MIN = 10; // same person removing the same version from >= 10 issues within 24 h
const MIN_SAMPLE = 500;

const jql = (p) => `project = ${p} AND issuetype = Bug AND updated >= -${WINDOW_DAYS}d ORDER BY updated DESC`;

// ---------- polite HTTP with cache ----------

let lastAt = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let requests = 0;
let cacheHits = 0;
let oldestFetch = null; // ISO time of the oldest response used
const noteFetch = (t) => {
  if (!oldestFetch || t < oldestFetch) oldestFetch = t;
};

async function getJson(url, cacheName) {
  const file = join(CACHE, cacheName);
  if (!REFRESH && existsSync(file)) {
    const cached = JSON.parse(readFileSync(file, "utf8"));
    cacheHits++;
    noteFetch(cached.fetchedAt);
    return cached.body;
  }
  for (let attempt = 0; attempt < 6; attempt++) {
    const wait = lastAt + MIN_GAP_MS - Date.now();
    if (wait > 0) await sleep(wait);
    lastAt = Date.now();
    requests++;
    let res;
    try {
      res = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" } });
    } catch (e) {
      await sleep(2000 * 2 ** attempt);
      continue;
    }
    if (res.status === 429 || res.status >= 500) {
      const ra = Number(res.headers.get("retry-after"));
      await sleep(Number.isFinite(ra) && ra > 0 ? ra * 1000 : 2000 * 2 ** attempt);
      continue;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    const body = await res.json();
    const fetchedAt = new Date().toISOString();
    noteFetch(fetchedAt);
    writeFileSync(file, JSON.stringify({ url, fetchedAt, body }));
    return body;
  }
  throw new Error(`Gave up after retries: ${url}`);
}

async function fetchProject(p) {
  const versions = await getJson(`${BASE}/project/${p}/versions`, `${p}-versions.json`);
  const issues = [];
  let total = null;
  for (let startAt = 0; startAt < CAP; startAt += PAGE) {
    const q = new URLSearchParams({
      jql: jql(p),
      startAt: String(startAt),
      maxResults: String(Math.min(PAGE, CAP - startAt)),
      expand: "changelog",
      fields: "comment,fixVersions,resolution,status,created,issuetype",
    });
    const page = await getJson(`${BASE}/search?${q}`, `${p}-search-${startAt}.json`);
    total = page.total;
    issues.push(...page.issues);
    process.stderr.write(`${p}: ${issues.length}/${Math.min(total, CAP)}\n`);
    if (page.issues.length === 0 || issues.length >= total) break;
  }
  return { versions, issues, total };
}

// ---------- version ordering ----------

const PRE = { alpha: 1, beta: 2, rc: 3 };
const LATER_WORDS = /^(future|backlog|later|someday|next|tbd)$/i;

/** {prefix, nums, pre} or null when the name has no comparable shape. */
export function parseVersion(name) {
  const s = String(name).trim();
  if (LATER_WORDS.test(s)) return { prefix: "*", nums: [Infinity], pre: 9 };
  // the pre-release tag may carry its own separator: 3.0.0-beta2, 3.0.0-beta-2, 3.0.0.rc.1
  const m = s.match(/^(.*?)(\d+(?:\.(?:\d+|x))*)\.?(?:[-.]?(alpha|beta|rc)[-.]?(\d*))?$/i);
  if (!m) return null;
  const prefix = m[1].replace(/[-_ ]+$/, "").toLowerCase();
  const nums = m[2].split(".").map((t) => (t.toLowerCase() === "x" ? Infinity : Number(t)));
  const pre = m[3] ? PRE[m[3].toLowerCase()] + (m[4] ? Number(m[4]) / 1000 : 0) : 9;
  return { prefix, nums, pre };
}

/** -1, 0, 1, or null when the two names cannot be ordered. */
export function compareNames(a, b, seqIndex = new Map()) {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (pa && pb && (pa.prefix === pb.prefix || pa.prefix === "*" || pb.prefix === "*")) {
    const n = Math.max(pa.nums.length, pb.nums.length);
    for (let i = 0; i < n; i++) {
      const x = pa.nums[i] ?? 0;
      const y = pb.nums[i] ?? 0;
      if (x !== y) return x < y ? -1 : 1;
    }
    if (pa.pre !== pb.pre) return pa.pre < pb.pre ? -1 : 1;
    return 0;
  }
  const ia = seqIndex.get(a);
  const ib = seqIndex.get(b);
  if (ia != null && ib != null && ia !== ib) return ia < ib ? -1 : 1;
  return null;
}

/**
 * A placeholder bucket, not a release: a word such as Future or Backlog, or a major-line bucket
 * N.x (5.x), never released. Taking a bug out of one is a relabel. A maintenance line such as
 * 4.0.x names the next patch release of 4.0, so it counts as a target.
 */
export const isPlaceholder = (name, released) => !released && (LATER_WORDS.test(String(name).trim()) || /^\d+\.x$/i.test(String(name).trim()));

// ---------- analysis ----------

// Automated accounts: a whole word "bot" (ASF GitHub Bot, Flink Jira Bot), or one of these names.
export const BOT_RE = /(\bbot\b|github|hudson|jenkins|\bqa\b|subversion|git services|flinkbot|buildbot)/i;
export const isBot = (a) => !!a && BOT_RE.test(`${a.name ?? ""} ${a.displayName ?? ""}`);
const ts = (s) => Date.parse(s);
const DAY = 86400e3;
// Own string property of a changelog item (Jira sends null for the empty side).
const text = (item, name) => (Object.prototype.hasOwnProperty.call(item, name) && typeof item[name] === "string" ? item[name] : null);
const isFix = (it) => it.field === "Fix Version";
const MOVE_WORDS = /\b(mov|defer|target|push|postpon|slip|bump|punt|later release|next release)/i;

function analyzeProject(p, { versions, issues }, asOfMs) {
  const seqIndex = new Map(versions.map((v, i) => [v.name, i]));
  const releaseDate = new Map(versions.filter((v) => v.releaseDate).map((v) => [v.name, ts(v.releaseDate)]));
  const released = new Set(versions.filter((v) => v.released).map((v) => v.name));
  const sinceMs = asOfMs - WINDOW_DAYS * DAY;
  const events = [];
  const stats = {
    issues: issues.length,
    bugsWithFixVersionChange: 0,
    fixVersionChanges: 0,
    targetVersionChanges: 0,
    removalsWhileOpen: 0,
    removalsSkippedAsCorrection: 0,
    removalsPutBack: 0,
    removalsOutsideWindow: 0,
    relabels: 0,
    droppedBranch: 0,
    movesEarlierOrMixed: 0,
    movesUnordered: 0,
  };

  for (const issue of issues) {
    const hist = [...(issue.changelog?.histories ?? [])].sort((a, b) => ts(a.created) - ts(b.created));
    for (const h of hist)
      for (const it of h.items) {
        if (isFix(it)) stats.fixVersionChanges++;
        if (/^Target Version/i.test(it.field ?? "")) stats.targetVersionChanges++;
      }
    if (hist.some((h) => h.items.some(isFix))) stats.bugsWithFixVersionChange++;
    const comments = (issue.fields.comment?.comments ?? []).map((c) => ({
      at: ts(c.created),
      bot: isBot(c.author),
      author: c.author?.name ?? null,
      body: String(c.body ?? ""),
    }));
    // Fix versions right after each change, rebuilt backwards from the current field.
    const after = new Map();
    let current = new Set((issue.fields.fixVersions ?? []).map((v) => v.name));
    for (let i = hist.length - 1; i >= 0; i--) {
      after.set(hist[i], new Set(current));
      for (const it of hist[i].items.filter(isFix)) {
        if (text(it, "toString")) current.delete(text(it, "toString"));
        if (text(it, "fromString")) current.add(text(it, "fromString"));
      }
    }
    // Resolution state through time. Before the first resolution change the issue had that
    // change's "from" value; with no change at all it has had its current resolution since creation.
    const firstRes = hist.flatMap((h) => h.items).find((it) => it.field === "resolution");
    let resolved = firstRes ? firstRes.from != null || firstRes.fromString != null : issue.fields.resolution != null;
    const additions = []; // {at, name}
    for (const h of hist) for (const it of h.items) if (isFix(it) && text(it, "toString")) additions.push({ at: ts(h.created), name: text(it, "toString") });

    for (const h of hist) {
      const at = ts(h.created);
      const resBefore = resolved;
      const resItem = h.items.find((it) => it.field === "resolution");
      if (resItem) resolved = resItem.to != null || resItem.toString != null;
      const resAfter = resolved;
      const removed = h.items.filter((it) => isFix(it) && text(it, "fromString") && !text(it, "toString")).map((it) => text(it, "fromString"));
      if (removed.length === 0) continue;
      if (resBefore || resAfter) continue; // only bugs open before and after the change
      if (at < sinceMs) {
        stats.removalsOutsideWindow++;
        continue;
      }
      // Drop removals that undo an addition made less than an hour earlier (typo fixes).
      let real = removed.filter((v) => !additions.some((a) => a.name === v && a.at <= at && at - a.at < CORRECTION_MS));
      stats.removalsSkippedAsCorrection += removed.length - real.length;
      if (real.length === 0) continue;
      // Drop removals undone within RESTORE_MS: the same version put back on the issue.
      const kept = real.filter((v) => !additions.some((a) => a.name === v && a.at > at && a.at - at <= RESTORE_MS));
      if (kept.length === 0) {
        stats.removalsPutBack++;
        continue;
      }
      real = kept;
      stats.removalsWhileOpen++;
      // Taking a bug out of a placeholder bucket (5.x, Future) relabels a backlog, it defers nothing.
      if (real.every((v) => isPlaceholder(v, released.has(v)))) {
        stats.relabels++;
        continue;
      }
      const added = additions.filter((a) => Math.abs(a.at - at) <= PAIR_WINDOW_MS && !real.includes(a.name)).map((a) => a.name);
      const addedHere = added.filter((n) => !removed.includes(n));
      let kind;
      if (addedHere.length === 0) {
        // Nothing added: a deferral only if no Fix Version is left, or every one left is later.
        const left = [...(after.get(h) ?? [])];
        if (left.length === 0) kind = "removed";
        else if (left.every((l) => real.every((r) => compareNames(l, r, seqIndex) === 1))) kind = "moved";
        else {
          stats.droppedBranch++; // a branch dropped, the bug still targets an earlier or same release
          continue;
        }
      } else {
        // later only if every added version is later than every removed one
        let ordered = true;
        let later = true;
        for (const r of real)
          for (const a of addedHere) {
            const c = compareNames(a, r, seqIndex);
            if (c == null) ordered = false;
            else if (c <= 0) later = false;
          }
        if (!later) {
          stats.movesEarlierOrMixed++;
          continue;
        }
        if (!ordered) {
          stats.movesUnordered++;
          continue;
        }
        kind = "moved";
      }
      const within = (days) => comments.filter((c) => Math.abs(c.at - at) <= days * DAY);
      const near = within(1);
      const mover = h.author?.name ?? null;
      const byMover = near.filter((c) => mover && c.author === mover);
      const mentions = (c) => MOVE_WORDS.test(c.body) || [...real, ...addedHere].some((v) => c.body.includes(v));
      const rd = real.map((v) => releaseDate.get(v)).filter((d) => d !== undefined);
      events.push({
        project: p,
        key: issue.key,
        at,
        author: mover ?? "?", // used only for grouping and the mover check, never written out
        removed: real,
        added: addedHere,
        kind,
        silent: near.length === 0,
        silent3d: within(3).length === 0,
        silent7d: within(7).length === 0,
        silentIgnoringBots: near.every((c) => c.bot),
        moverCommented: byMover.length > 0,
        moverCommentMentions: byMover.some(mentions),
        // releaseDate is a date with no time, read as UTC midnight: "release day" is the day
        // before to the day after, to cover any site time zone.
        releaseDay: rd.some((d) => at >= d - DAY && at < d + 2 * DAY),
        removedAfterRelease: rd.some((d) => at >= d + 2 * DAY),
      });
    }
  }

  // Bulk moves: same author removing the same version from >= BULK_MIN issues within 24 h, or a
  // removal on the removed version's release day (a release sweep, however small).
  const byKey = new Map();
  for (const e of events)
    for (const v of e.removed) {
      const k = `${e.author}\u0000${v}`;
      if (!byKey.has(k)) byKey.set(k, []);
      byKey.get(k).push(e);
    }
  for (const e of events) e.cluster = 1;
  for (const list of byKey.values())
    for (const e of list) {
      const n = list.filter((x) => Math.abs(x.at - e.at) <= DAY && x.key !== e.key).length + 1;
      e.cluster = Math.max(e.cluster, n);
    }
  for (const e of events) {
    e.bulkCluster = e.cluster >= BULK_MIN;
    e.bulk = e.bulkCluster || e.releaseDay;
    e.isolated = !e.bulk && e.cluster === 1;
  }
  return { events, stats };
}

const pct = (a, b) => (b ? Math.round((1000 * a) / b) / 10 : null);

function repeatedOf(events) {
  const perIssue = new Map();
  for (const e of events) perIssue.set(e.key, (perIssue.get(e.key) ?? 0) + 1);
  const repeated = [...perIssue.values()].filter((c) => c >= 2).length;
  return { bugs: perIssue.size, repeated, pct: pct(repeated, perIssue.size) };
}

export function summarize(events) {
  const n = events.length;
  const count = (list, f) => list.filter(f).length;
  const bulk = events.filter((e) => e.bulk);
  const one = events.filter((e) => !e.bulk);
  const isolated = one.filter((e) => e.isolated);
  const all = repeatedOf(events);
  const oneRep = repeatedOf(one);
  const oneNotSilent = one.filter((e) => !e.silent);
  return {
    deferrals: n,
    movedLater: count(events, (e) => e.kind === "moved"),
    removedOnly: count(events, (e) => e.kind === "removed"),
    silent: count(events, (e) => e.silent),
    silentPct: pct(count(events, (e) => e.silent), n),
    silentIgnoringBots: count(events, (e) => e.silentIgnoringBots),
    silentIgnoringBotsPct: pct(count(events, (e) => e.silentIgnoringBots), n),
    deferredBugs: all.bugs,
    repeatedBugs: all.repeated,
    repeatedPct: all.pct,
    bulkDeferrals: bulk.length,
    bulkByCluster: count(bulk, (e) => e.bulkCluster),
    bulkByReleaseDayOnly: count(bulk, (e) => !e.bulkCluster),
    bulkSilentPct: pct(count(bulk, (e) => e.silent), bulk.length),
    nonBulkDeferrals: one.length,
    nonBulkSilent: count(one, (e) => e.silent),
    nonBulkSilentPct: pct(count(one, (e) => e.silent), one.length),
    nonBulkSilent3dPct: pct(count(one, (e) => e.silent3d), one.length),
    nonBulkSilent7dPct: pct(count(one, (e) => e.silent7d), one.length),
    nonBulkDeferredBugs: oneRep.bugs,
    nonBulkRepeatedBugs: oneRep.repeated,
    nonBulkRepeatedPct: oneRep.pct,
    nonBulkNotSilent: oneNotSilent.length,
    nonBulkNotSilentMoverCommented: count(oneNotSilent, (e) => e.moverCommented),
    nonBulkNotSilentMoverMentions: count(oneNotSilent, (e) => e.moverCommentMentions),
    nonBulkInSmallClusters: one.length - isolated.length,
    nonBulkInSmallClustersSilentPct: pct(count(one, (e) => !e.isolated && e.silent), one.length - isolated.length),
    isolatedDeferrals: isolated.length,
    isolatedSilent: count(isolated, (e) => e.silent),
    isolatedSilentPct: pct(count(isolated, (e) => e.silent), isolated.length),
    removedAfterRelease: count(events, (e) => e.removedAfterRelease),
    removedAfterReleaseBulk: count(bulk, (e) => e.removedAfterRelease),
    removedAfterReleaseNonBulk: count(one, (e) => e.removedAfterRelease),
  };
}

// ---------- report ----------

const sum = (list, f) => list.reduce((a, x) => a + f(x), 0);

function markdown(result) {
  const o = result.overall;
  const ex = result.excluded;
  const rows = result.projects
    .map((p) => {
      const s = p.summary;
      return `| ${p.project} | ${p.totalMatching} | ${p.sampled} | ${s.nonBulkSilent} of ${s.nonBulkDeferrals} (${s.nonBulkSilentPct ?? "n/a"}%) | ${s.isolatedSilent} of ${s.isolatedDeferrals} (${s.isolatedSilentPct ?? "n/a"}%) | ${s.nonBulkRepeatedBugs} of ${s.nonBulkDeferredBugs} | ${s.deferrals} | ${s.movedLater} / ${s.removedOnly} | ${s.bulkDeferrals} | ${s.silent} (${s.silentPct ?? "n/a"}%) | ${s.silentIgnoringBotsPct ?? "n/a"}% |`;
    })
    .join("\n");
  const enough = o.nonBulkDeferrals >= 50;
  const indicative = o.nonBulkDeferrals < MIN_SAMPLE;
  const headline = enough
    ? `**${o.nonBulkSilentPct}% of one-by-one deferrals of open bugs (${o.nonBulkSilent} of ${o.nonBulkDeferrals}) had no comment from anyone on the issue within 24 hours.**${indicative ? ` The sample is below the ${MIN_SAMPLE} this script asks for before stating a figure, so read it as indicative only.` : ""}`
    : `Inconclusive: only ${o.nonBulkDeferrals} one-by-one deferrals were found.`;
  const spark = result.projects.find((p) => p.project === "SPARK");
  return `# Impact: silent deferrals in public Apache Jira

Generated by \`node scripts/impact/apacheSilentDeferrals.mjs\` on ${result.runAt.slice(0, 10)} (UTC), as of ${result.asOf.slice(0, 10)}. Every number below comes from that run; nothing was typed by hand.

## Headline

${headline}

How the figure moves with the choices behind it (same run):

- Comment window: ${o.nonBulkSilentPct}% silent within 24 hours either side, ${o.nonBulkSilent3dPct}% within 3 days, ${o.nonBulkSilent7dPct}% within 7 days.
- Isolated deferrals only (no other removal of the same version by the same person within 24 hours): ${o.isolatedSilentPct}% silent (${o.isolatedSilent} of ${o.isolatedDeferrals}). The other ${o.nonBulkInSmallClusters} one-by-one deferrals sit in small groups of 2 to ${BULK_MIN - 1} by one person, which may be release sweeps too; ${o.nonBulkInSmallClustersSilentPct}% of those are silent.
- Of the ${o.nonBulkNotSilent} one-by-one deferrals that did have a comment, ${o.nonBulkNotSilentMoverCommented} had one by the person who moved the version, and ${o.nonBulkNotSilentMoverMentions} of those mention a version involved or words such as move, defer or target. "Not silent" is therefore an upper bound on "explained".
- ${o.nonBulkRepeatedBugs} of the ${o.nonBulkDeferredBugs} bugs with a one-by-one deferral (${o.nonBulkRepeatedPct}%) had two or more.

Context, not the headline: counting bulk release moves as well, ${o.silentPct}% of ${o.deferrals} deferrals were silent, and ${o.repeatedPct}% of ${o.deferredBugs} deferred bugs were deferred two or more times. Those totals mostly measure release housekeeping: ${o.bulkDeferrals} of the ${o.deferrals} (${pct(o.bulkDeferrals, o.deferrals)}%) were bulk moves, ${o.bulkSilentPct}% of them silent, and a bug left open across several releases is swept at each one.

## Question

When a bug's target release (Fix Version) is moved to a later release, or dropped, while the bug is still open, does anyone say so on the issue?

## Method

- Source: public Apache Jira, REST API v2, no login. Data fetched on or after ${result.oldestFetch.slice(0, 10)} (UTC); ${result.requests} HTTP requests on this run, ${result.cacheHits} responses read from the local cache (raw responses cached under \`private/apache-cache/\`, not published). The ${WINDOW_DAYS}-day window ends at ${result.asOf} (${result.asOfSource}), so a rerun from the cache on a later day gives the same numbers.
- Projects: ${result.projects.map((p) => p.project).join(", ")}. Chosen as the five largest of the candidates checked (HADOOP, HIVE, SPARK, FLINK, CASSANDRA, KAFKA, HBASE) by number of Bugs updated in the last 24 months; each had issues updated in the week of the run.
- Query per project, newest first, capped at ${CAP} issues:

  \`\`\`
  ${jql("<PROJECT>")}
  \`\`\`

  with \`expand=changelog\` and the \`comment\` field. ${result.truncated === 0 ? "Every sampled issue's change history and comment list came back complete." : `${result.truncated} issues came back with a truncated change history or comment list.`}
- A **deferral** is one change on an open bug (no resolution before or after the change, made in the ${WINDOW_DAYS} days before ${result.asOf.slice(0, 10)}) that removes a Fix Version and then either adds only later versions within 1 hour (**moved later**), or adds nothing and leaves only later versions set (also **moved later**), or adds nothing and leaves no Fix Version at all (**removed only**). Not deferrals, and left out:
  - removing a version added less than 1 hour earlier (a typo fix): ${ex.removalsSkippedAsCorrection};
  - removing a version that is put back on the issue within ${RESTORE_MS / DAY} days: ${ex.removalsPutBack};
  - taking a bug out of a placeholder bucket that was never released (a major-line bucket such as \`5.x\`, or Future, Backlog and similar; a maintenance line such as \`4.0.x\` counts as a target), into anything or nothing: a relabel, ${ex.relabels};
  - removing one of several Fix Versions while an earlier or the same release stays set (a branch dropped, the bug still targeted): ${ex.droppedBranch};
  - moving to an earlier or mixed set of versions: ${ex.movesEarlierOrMixed}; versions that could not be ordered: ${ex.movesUnordered}.
- Version order: numeric comparison of the version name (\`5.0.x\` counts as later than any \`5.0.N\`, and \`Future\` as later than any number; \`-alpha\`, \`-beta\`, \`-rc\`, with or without a number such as \`-beta-2\`, count as earlier than the plain number); when names cannot be compared, the project's own version order in Jira is used; if neither works the change is left out.
- **Silent**: no comment by anyone on that issue from 24 hours before to 24 hours after the change. A column ignores comments by automated accounts (the whole word "bot", GitHub, Hudson, Jenkins, QA, subversion).
- **Bulk move** (left out of the headline): the same person removed the same version from ${BULK_MIN} or more sampled issues within 24 hours (${o.bulkByCluster}), or the removal was made on the removed version's release day, from the day before to the day after its release date (${o.bulkByReleaseDayOnly} more). Both usually mean a release manager moving what was left over when a release was cut. **One-by-one** is every other deferral.
- **Repeated**: a bug with two or more deferrals in the window.

## Results

| Project | Bugs matching query | Sampled | One-by-one: silent | Isolated: silent | One-by-one: bugs deferred 2+ times | All deferrals | Moved later / removed only | Bulk | All: silent | All: silent, bots ignored |
|---|---|---|---|---|---|---|---|---|---|---|
${rows}
| **All** | ${sum(result.projects, (p) => p.totalMatching)} | ${sum(result.projects, (p) => p.sampled)} | ${o.nonBulkSilent} of ${o.nonBulkDeferrals} (${o.nonBulkSilentPct}%) | ${o.isolatedSilent} of ${o.isolatedDeferrals} (${o.isolatedSilentPct}%) | ${o.nonBulkRepeatedBugs} of ${o.nonBulkDeferredBugs} | ${o.deferrals} | ${o.movedLater} / ${o.removedOnly} | ${o.bulkDeferrals} | ${o.silent} (${o.silentPct}%) | ${o.silentIgnoringBotsPct}% |

Other counts from the same run:

- Deferrals made after the day following the removed version's release date (the bug still named a version that had already shipped, and was then taken off it):${o.removedAfterRelease}, of which ${o.removedAfterReleaseNonBulk} one-by-one and ${o.removedAfterReleaseBulk} bulk. Removals on release day itself are counted as bulk moves, not here.
- Fix Version changes read in the sampled change histories: ${result.fixVersionChanges}; Target Version/s changes: ${result.targetVersionChanges}${spark ? ` (SPARK: ${spark.stats.targetVersionChanges} Target Version/s against ${spark.stats.fixVersionChanges} Fix Version changes)` : ""}. Only Fix Version is measured.

## Limitations

- **Small sample.** The headline rests on ${o.nonBulkDeferrals} one-by-one deferrals, below the ${MIN_SAMPLE} the script asks for. Treat it as a rough size of the problem, not a rate.
- **Bulk detection.** A sweep of fewer than ${BULK_MIN} sampled Bugs on a day other than the release day counts as one-by-one; the isolated row shows how much that matters.
- **Version naming.** Order is inferred from names. Unusual names fall back to Jira's own version order, which projects do not always keep tidy. What counts as a placeholder bucket (\`N.x\`, Future) is a choice; on CASSANDRA it decides most of the volume.
- **Pairing.** A removal and an addition more than 1 hour apart are not paired: if nothing later is set at the removal, it counts as removed only.
- **A comment is not a decision.** A comment within 24 hours may be unrelated (a CI bot, a patch review), so "not silent" overstates how often the move was explained. In the other direction, a reason given on a mailing list, Slack or GitHub pull request is invisible here, so "silent" means silent *on the issue*, not silent everywhere.
- **Other fields.** Some projects plan releases in a field other than Fix Version (SPARK has Target Version/s); deferrals recorded only there are not counted.
- **Sample.** The newest ${CAP} matching Bugs per project, not all of them; large projects are truncated to their most recently updated issues.
- **Culture.** Apache projects handle Fix Version differently (some only set it on resolve). Five open-source projects do not stand for company teams.
`;
}

// ---------- main ----------

async function main() {
  mkdirSync(CACHE, { recursive: true });
  const runAt = new Date().toISOString();
  const fetched = [];
  for (const p of PROJECTS) fetched.push([p, await fetchProject(p)]);
  // The window ends at --as-of, or else at the oldest response used: the JQL's -730d was relative
  // to the fetch, and a rerun from the cache must not move it.
  const asOf = AS_OF ?? oldestFetch ?? runAt;
  const asOfSource = AS_OF ? "--as-of" : oldestFetch ? "the oldest response used" : "the time of the run";
  const asOfMs = ts(asOf);
  const projects = [];
  const all = [];
  const EXCLUDED = ["movesEarlierOrMixed", "movesUnordered", "removalsSkippedAsCorrection", "removalsPutBack", "relabels", "droppedBranch"];
  const excluded = Object.fromEntries(EXCLUDED.map((k) => [k, 0]));
  let truncated = 0;
  let fixVersionChanges = 0;
  let targetVersionChanges = 0;
  for (const [p, data] of fetched) {
    for (const i of data.issues) {
      if ((i.changelog?.total ?? 0) > (i.changelog?.histories?.length ?? 0)) truncated++;
      const c = i.fields.comment;
      if (c && c.total > c.comments.length) truncated++;
    }
    const { events, stats } = analyzeProject(p, data, asOfMs);
    for (const k of EXCLUDED) excluded[k] += stats[k];
    fixVersionChanges += stats.fixVersionChanges;
    targetVersionChanges += stats.targetVersionChanges;
    all.push(...events);
    projects.push({
      project: p,
      totalMatching: data.total,
      sampled: data.issues.length,
      stats,
      summary: summarize(events),
      exampleSilentKeys: events.filter((e) => e.silent && !e.bulk).slice(0, 5).map((e) => e.key),
    });
  }
  const result = {
    runAt,
    asOf,
    asOfSource,
    source: "https://issues.apache.org/jira/rest/api/2",
    query: jql("<PROJECT>"),
    capPerProject: CAP,
    requests,
    cacheHits,
    oldestFetch,
    truncated,
    excluded,
    fixVersionChanges,
    targetVersionChanges,
    projects,
    overall: summarize(all),
  };
  writeFileSync(join(ROOT, "docs", "IMPACT.json"), JSON.stringify(result, null, 2) + "\n");
  writeFileSync(join(ROOT, "docs", "IMPACT.md"), markdown(result));
  console.log(JSON.stringify({ asOf, excluded, overall: result.overall, perProject: projects.map((p) => ({ p: p.project, ...p.summary })) }, null, 2));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
