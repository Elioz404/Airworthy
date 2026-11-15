// Structured, levelled logger (JSON lines). Only allow-listed fields are written: ids, counts,
// durations, error codes and HTTP status. Never accountIds, summaries, notes or comment text.
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const ALLOWED = new Set(["cardId", "cardIds", "count", "durationMs", "code", "status", "reason", "projectId", "eventId", "state", "pruned"]);

export function makeLogger({ level = "info", sink = (line) => console.log(line) } = {}) {
  const min = LEVELS[level] ?? LEVELS.info;
  const write = (lvl) => (event, fields = {}) => {
    if (LEVELS[lvl] < min) return;
    const safe = Object.fromEntries(Object.entries(fields).filter(([k]) => ALLOWED.has(k)));
    sink(JSON.stringify({ level: lvl, event, ...safe }));
  };
  return { debug: write("debug"), info: write("info"), warn: write("warn"), error: write("error") };
}
