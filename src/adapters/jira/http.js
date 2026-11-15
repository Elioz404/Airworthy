// requestJira wrapper: route-tagged paths only, JSON in/out, 429/503 backoff honouring
// Retry-After (max 2 retries), a time budget per invocation, HTTP status -> AppError code.
import { AppError, ERROR_CODES } from "../../domain/errors.js";
import { LIMITS } from "../../domain/constants.js";

/** Forge asks the person to grant the app access by throwing this error from asUser calls. */
export const CONSENT_ERROR = "NEEDS_AUTHENTICATION_ERR";
export const isConsentError = (e) => e?.name === CONSENT_ERROR || e?.code === CONSENT_ERROR;
const TIME_BUDGET = "time-budget";
const isTimeBudget = (e) => e?.code === ERROR_CODES.UPSTREAM_UNAVAILABLE && e?.details?.reason === TIME_BUDGET;
/**
 * Errors a reader never turns into "unreadable": the consent prompt must reach Forge untouched,
 * and a spent time budget must reach the job so it can pause and resume.
 */
export const mustPropagate = (e) => isConsentError(e) || isTimeBudget(e);

const RETRYABLE = new Set([429, 503]);
const MAX_RETRIES = 2;
const DEFAULT_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 5000;

export function statusToCode(status) {
  if (status === 400) return ERROR_CODES.INVALID_INPUT;
  if (status === 401 || status === 403) return ERROR_CODES.FORBIDDEN;
  if (status === 404) return ERROR_CODES.NOT_FOUND;
  if (status === 409) return ERROR_CODES.CONFLICT;
  if (status === 429) return ERROR_CODES.RATE_LIMITED;
  return ERROR_CODES.UPSTREAM_UNAVAILABLE;
}

const retryAfterMs = (res) => {
  const s = Number(res.headers?.get?.("Retry-After"));
  return Number.isFinite(s) && s >= 0 ? Math.min(s * 1000, MAX_BACKOFF_MS) : DEFAULT_BACKOFF_MS;
};

/**
 * @param {{requestJira: (route, init) => Promise<Response>, nowMs?: () => number,
 *          sleep?: (ms:number) => Promise<void>, budgetMs?: number}} deps
 *   `requestJira` is already bound to asUser() or asApp() by the composition root.
 */
export function makeHttp({
  requestJira,
  nowMs = () => Date.now(),
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  budgetMs = LIMITS.TIME_BUDGET_MS,
}) {
  const deadline = nowMs() + budgetMs;
  const remaining = () => deadline - nowMs();

  async function send(path, { method = "GET", body } = {}) {
    if (!path || typeof path.value !== "string") throw new TypeError("http: path must be built with route``");
    const init = { method, headers: { Accept: "application/json" } };
    if (body !== undefined) {
      init.headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(body);
    }
    for (let attempt = 0; ; attempt++) {
      if (remaining() <= 0) throw new AppError(ERROR_CODES.UPSTREAM_UNAVAILABLE, { reason: TIME_BUDGET });
      let res;
      try {
        res = await requestJira(path, init);
      } catch (err) {
        // Consent prompts must reach the Forge platform untouched so Jira can show "Allow access".
        if (isConsentError(err)) throw err;
        // Forge throws (instead of returning a status) for missing scopes, consent and transport
        // errors; keep only the error class so logs stay free of request data.
        const kind = typeof err?.name === "string" ? err.name.slice(0, 60) : "Error";
        throw new AppError(ERROR_CODES.UPSTREAM_UNAVAILABLE, { reason: `network:${kind}` });
      }
      if (res.ok) return res;
      const wait = retryAfterMs(res);
      if (RETRYABLE.has(res.status) && attempt < MAX_RETRIES && wait < remaining()) {
        await sleep(wait);
        continue;
      }
      throw new AppError(statusToCode(res.status), { status: res.status });
    }
  }

  async function json(path, options) {
    const res = await send(path, options);
    if (res.status === 204) return null;
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  }

  return { send, json, remaining };
}
