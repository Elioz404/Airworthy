// Proposed terms for "Ship as a known issue" and "Own it" (SPEC 8.5), and the "Keep, with
// new terms" prefill (SPEC 9). Deterministic: `now` is an argument.
import { dueAfterDays, dueOnDate, shiftDays } from "./instant.js";
import { LIMITS, SUPPORT_KINDS } from "./constants.js";

// Project versions sorted by their Jira order; unknown names are ignored.
const byOrder = (versions) => [...versions].sort((a, b) => a.order - b.order);

export function earliestUnreleased(names, versions) {
  const wanted = new Set(names);
  return byOrder(versions).find((v) => wanted.has(v.name) && v.released !== true) ?? null;
}

function latestReleased(names, versions) {
  const wanted = new Set(names);
  const released = byOrder(versions).filter((v) => wanted.has(v.name) && v.released === true);
  return released.length ? released[released.length - 1] : null;
}

/**
 * @param {{links: {key:string, isBug:boolean, done:boolean}[], fixVersions: string[],
 *          affectsVersions: string[]}} defect
 * @param {{name:string, released:boolean, releaseDate:string|null, order:number}[]} versions
 * @param {string} now ISO instant
 */
export function proposeTerms(defect, versions, now) {
  const restsOn = [];
  const seen = new Set();
  for (const link of defect.links ?? []) {
    if (link.isBug || !link.done || seen.has(link.key)) continue;
    seen.add(link.key);
    restsOn.push({ kind: SUPPORT_KINDS.DONE, key: link.key });
  }
  const fix = earliestUnreleased(defect.fixVersions ?? [], versions);
  if (fix) restsOn.push({ kind: SUPPORT_KINDS.FIX_IN, version: fix.name });
  const due = (fix && dueOnDate(fix.releaseDate)) || dueAfterDays(now, LIMITS.DEFAULT_DUE_DAYS);
  restsOn.push({ kind: SUPPORT_KINDS.DUE, at: due });

  const affected = latestReleased(defect.affectsVersions ?? [], versions);
  const firstUpcoming = byOrder(versions).find((v) => v.released !== true) ?? null;
  const release = affected ?? firstUpcoming;
  return { restsOn: restsOn.slice(0, LIMITS.MAX_SUPPORTS), releases: release ? [release.name] : [] };
}

// SPEC 9 prefill: each fixIn -> the defect's current earliest unreleased fix version (kept when
// there is none), each due moved +42 days, done supports kept.
export function prefillKeepTerms(restsOn, defectFixVersions, versions) {
  const fix = earliestUnreleased(defectFixVersions, versions);
  return restsOn.map((s) => {
    if (s.kind === SUPPORT_KINDS.FIX_IN) return fix ? { kind: s.kind, version: fix.name } : { ...s };
    if (s.kind === SUPPORT_KINDS.DUE) return { kind: s.kind, at: shiftDays(s.at, LIMITS.KEEP_DUE_SHIFT_DAYS) };
    return { ...s };
  });
}
