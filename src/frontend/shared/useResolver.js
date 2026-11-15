// Calls a resolver and keeps {data, error, loading}. Envelope errors and rejections both end in
// `error` (never an endless spinner); a request counter drops stale responses. A quiet reload
// (the panel refreshing on its own) keeps the data on screen when the refetch fails.
import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@forge/bridge";

const OFFLINE = "UPSTREAM_UNAVAILABLE";

/** One call: resolves to {ok, data} | {ok:false, error:{code}}, never rejects. */
export async function call(name, payload) {
  try {
    const res = await invoke(name, payload);
    return res && typeof res.ok === "boolean" ? res : { ok: false, error: { code: OFFLINE } };
  } catch {
    return { ok: false, error: { code: OFFLINE } };
  }
}

export function useResolver(name, payload) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const counter = useRef(0);
  const payloadKey = JSON.stringify(payload ?? {});
  const fetchNow = useCallback(
    async (quiet) => {
      const id = ++counter.current;
      setState((s) => ({ ...s, loading: true }));
      const res = await call(name, JSON.parse(payloadKey));
      if (id !== counter.current) return;
      setState((s) => {
        if (res.ok) return { data: res.data, error: null, loading: false };
        if (quiet && s.data) return { ...s, loading: false };
        return { data: null, error: res.error.code, loading: false };
      });
    },
    [name, payloadKey],
  );
  const reload = useCallback(() => fetchNow(false), [fetchNow]);
  const refresh = useCallback(() => fetchNow(true), [fetchNow]);
  useEffect(() => {
    reload();
  }, [reload]);
  return { ...state, reload, refresh };
}
