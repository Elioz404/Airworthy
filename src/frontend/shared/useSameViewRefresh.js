// Refreshes an issue view panel when the issue changes in the same view (a transition, a fix
// version edit, a comment), so nobody has to press "Check now" (docs/ARCHITECTURE.md section 7).
//
// Documented mechanism: Jira issue view modules receive the frontend event JIRA_ISSUE_CHANGED
// through `events.on` from @forge/bridge (payload {issueId, projectId, changes}); Jira may send
// it a few seconds after the change. Several events are folded into one refetch (debounce).
// Fallback: when the panel becomes visible or regains focus, it refetches, at most once per
// minimum interval. No polling. If the bridge refuses the subscription, only the fallback runs.
import { useCallback, useEffect, useRef } from "react";
import { events } from "@forge/bridge";
import { createRefreshSchedule, isOtherIssue } from "./refreshSchedule.js";

export const ISSUE_CHANGED_EVENT = "JIRA_ISSUE_CHANGED";

/**
 * @param {() => unknown} refresh  the quiet refetch (useResolver().refresh)
 * @param {{issueId?: string|number}} [opts]  events for other issues are ignored
 * @returns {() => void} call it when the view refetched by other means ("Check now")
 */
export function useSameViewRefresh(refresh, { issueId } = {}) {
  const latest = useRef(refresh);
  latest.current = refresh;
  const schedule = useRef(null);

  useEffect(() => {
    const s = createRefreshSchedule({ run: () => latest.current() });
    schedule.current = s;
    let subscription = null;
    let gone = false;

    Promise.resolve()
      .then(() => events.on(ISSUE_CHANGED_EVENT, (payload) => {
        if (!isOtherIssue(payload, issueId)) s.issueChanged();
      }))
      .then((sub) => {
        if (gone) sub?.unsubscribe?.();
        else subscription = sub;
      })
      .catch(() => {}); // not offered here: the focus fallback still works

    const hasWindow = typeof window !== "undefined" && typeof window.addEventListener === "function";
    const hasDocument = typeof document !== "undefined" && typeof document.addEventListener === "function";
    const onVisibility = () => {
      if (document.visibilityState !== "hidden") s.regained();
    };
    const onFocus = () => s.regained();
    if (hasDocument) document.addEventListener("visibilitychange", onVisibility);
    if (hasWindow) window.addEventListener("focus", onFocus);

    return () => {
      gone = true;
      s.stop();
      if (schedule.current === s) schedule.current = null;
      try {
        subscription?.unsubscribe?.();
      } catch {
        // already gone with the view
      }
      if (hasDocument) document.removeEventListener("visibilitychange", onVisibility);
      if (hasWindow) window.removeEventListener("focus", onFocus);
    };
  }, [issueId]);

  return useCallback(() => schedule.current?.ran(), []);
}
