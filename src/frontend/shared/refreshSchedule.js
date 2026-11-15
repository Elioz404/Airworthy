// When a panel refetches on its own (docs/ARCHITECTURE.md section 7). Pure: the clock and the
// timers are injected, so node tests drive it without a browser.
//
// - issueChanged(): debounced; several Jira events inside `debounceMs` give one refetch.
// - regained(): the panel came back into view or focus; refetches at once unless the last
//   refetch was less than `minIntervalMs` ago.
// - ran(): a refetch happened by other means ("Check now", after a decision); restarts the
//   interval so a focus right after it does not refetch again, cancels a pending debounce and
//   ignores issue events for `echoMs`: the app's own writes (fix version, comment) make Jira
//   send events a few seconds later, and the view was just read after those writes.
// Never polls: nothing is scheduled except the one pending debounce timer.

export const DEFAULT_DEBOUNCE_MS = 1500;
export const DEFAULT_MIN_INTERVAL_MS = 30000;
export const DEFAULT_ECHO_MS = 8000;

/** True when an issue event names another issue (the event bus is shared by the app's views). */
export function isOtherIssue(payload, issueId) {
  if (issueId == null || payload == null || typeof payload !== "object") return false;
  const id = payload.issueId;
  return id != null && String(id) !== String(issueId);
}

export function createRefreshSchedule({
  run,
  now = () => Date.now(),
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (t) => clearTimeout(t),
  debounceMs = DEFAULT_DEBOUNCE_MS,
  minIntervalMs = DEFAULT_MIN_INTERVAL_MS,
  echoMs = DEFAULT_ECHO_MS,
} = {}) {
  let last = now();
  let quietUntil = -Infinity;
  let timer = null;
  let stopped = false;

  const fire = () => {
    timer = null;
    if (stopped) return;
    last = now();
    run();
  };
  const cancel = () => {
    if (timer !== null) clearTimer(timer);
    timer = null;
  };

  return {
    issueChanged() {
      if (stopped || now() < quietUntil) return;
      cancel();
      timer = setTimer(fire, debounceMs);
    },
    regained() {
      if (stopped || timer !== null) return; // a debounced refetch is already on its way
      if (now() - last < minIntervalMs) return;
      fire();
    },
    ran() {
      last = now();
      quietUntil = last + echoMs;
      cancel();
    },
    stop() {
      stopped = true;
      cancel();
    },
    get pending() {
      return timer !== null;
    },
  };
}
