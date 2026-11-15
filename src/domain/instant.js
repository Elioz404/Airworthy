// Instants (SPEC conventions: times are ISO-8601 UTC in data).
// Only strict ISO-8601 date-times with an explicit zone ("Z" or "+HH:MM" / "-HH:MM") are
// instants. A zoneless or non-ISO string is never read in local time and never goes through
// Date.parse's heuristic fallback. Fractional seconds keep their full precision.
import { DAY_MS, LIMITS } from "./constants.js";

const ISO_RE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?(?:(Z)|([+-])(\d{2}):(\d{2}))$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

// -> {ms, frac} | null. `ms` = epoch milliseconds (UTC); `frac` = the digits beyond the
// milliseconds with trailing zeros removed (so "...00.0009Z" is after "...00.000Z").
export function parseInstant(s) {
  if (typeof s !== "string") return null;
  const m = ISO_RE.exec(s);
  if (!m) return null;
  const [, Y, Mo, D, h, mi, sec = "00", fracAll = "", z, sign, oh, om] = m;
  const y = +Y;
  const mo = +Mo;
  const d = +D;
  const H = +h;
  const M = +mi;
  const S = +sec;
  if (mo < 1 || mo > 12 || d < 1 || H > 23 || M > 59 || S > 59) return null;
  const dt = new Date(0);
  dt.setUTCFullYear(y, mo - 1, d);
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  let offsetMin = 0;
  if (!z) {
    const OH = +oh;
    const OM = +om;
    if (OH > 23 || OM > 59) return null;
    offsetMin = (sign === "-" ? -1 : 1) * (OH * 60 + OM);
  }
  const msPart = +fracAll.slice(0, 3).padEnd(3, "0");
  const ms = dt.getTime() + ((H * 60 + M - offsetMin) * 60 + S) * 1000 + msPart;
  return { ms, frac: fracAll.slice(3).replace(/0+$/, "") };
}

// Total order on parsed instants; `null` (not an instant) sorts before every instant.
export function compareInstants(a, b) {
  if (a === null || b === null) return a === b ? 0 : a === null ? -1 : 1;
  if (a.ms !== b.ms) return a.ms < b.ms ? -1 : 1;
  const len = Math.max(a.frac.length, b.frac.length);
  const fa = a.frac.padEnd(len, "0");
  const fb = b.frac.padEnd(len, "0");
  return fa === fb ? 0 : fa < fb ? -1 : 1;
}

// Epoch ms of an instant string, or null.
export const toMs = (s) => parseInstant(s)?.ms ?? null;

// Milliseconds from instant a to instant b (b - a), or null when either is not an instant.
export function msBetween(a, b) {
  const ta = toMs(a);
  const tb = toMs(b);
  return ta === null || tb === null ? null : tb - ta;
}

const isoAt = (ms) => new Date(ms).toISOString().replace(".000Z", "Z");

// The due instant for a calendar day: 17:00 UTC (SPEC 8.5). Accepts "YYYY-MM-DD".
export function dueOnDate(day) {
  const m = DATE_RE.exec(typeof day === "string" ? day : "");
  if (!m) return null;
  return isoAt(Date.UTC(+m[1], +m[2] - 1, +m[3], LIMITS.DUE_HOUR_UTC));
}

// The due instant `days` calendar days after the UTC day of `now`, at 17:00 UTC.
export function dueAfterDays(now, days) {
  const ms = toMs(now);
  if (ms === null) return null;
  const d = new Date(ms);
  return isoAt(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), LIMITS.DUE_HOUR_UTC) + days * DAY_MS);
}

// An instant shifted by whole days (keeps the time of day).
export function shiftDays(at, days) {
  const ms = toMs(at);
  return ms === null ? at : isoAt(ms + days * DAY_MS);
}
