// Rovo action glue only: identity from the Forge context -> validate the model's inputs -> call
// one read-only use case -> return its JSON. Rovo is never on a critical path: these functions
// serve the agent alone, and nothing else in the app calls them or waits for them.
//
// Handler shape `(payload, context)`, inputs on `payload`, the person's `accountId` on
// `context`; a string or JSON object is returned to the agent
// (https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-action/).
// Reads run asUser, which "can only read issues that user is already allowed to see"
// (https://developer.atlassian.com/platform/forge/read-jira-issues-with-a-rovo-mcp-tool/).
import { AppError, ERROR_CODES, isAppError } from "../domain/errors.js";
import {
  INVALID_ISSUE_KEY_TEXT,
  INVALID_KNOWN_ISSUES_TEXT,
  UNAVAILABLE_TEXT,
  notFoundText,
} from "../domain/text/agentLines.js";
import { isAccountId } from "./validation/patterns.js";
import { beforeYouTouchInput, knownIssuesInput } from "./validation/agentInputs.js";

const isConsentError = (e) => e?.name === "NEEDS_AUTHENTICATION_ERR" || e?.code === "NEEDS_AUTHENTICATION_ERR";
const HIDDEN = new Set([ERROR_CODES.NOT_FOUND, ERROR_CODES.FORBIDDEN]);

const targetOf = (input) => input?.issueKey ?? (input?.projectKey ? `${input.version ?? input.component} in ${input.projectKey}` : null);

export const ACTIONS = Object.freeze({
  getKnownIssues: { name: "get_known_issues", parse: knownIssuesInput, useCase: "getKnownIssues", invalid: INVALID_KNOWN_ISSUES_TEXT },
  beforeYouTouch: { name: "before_you_touch", parse: beforeYouTouchInput, useCase: "beforeYouTouch", invalid: INVALID_ISSUE_KEY_TEXT },
});

/** Errors -> an answer the agent can relay. Something the person cannot see reads "not found". */
export function toAgentAnswer(e, def, input, logger) {
  // Let Forge turn a consent error into its "Allow access" prompt.
  if (isConsentError(e)) throw e;
  const code = isAppError(e) ? e.code : ERROR_CODES.INTERNAL;
  logger[isAppError(e) ? "warn" : "error"](`rovo.failed.${def.name}`, { code, reason: e?.details?.reason ?? null });
  if (code === ERROR_CODES.INVALID_INPUT) return { found: false, error: "invalid-input", message: def.invalid };
  if (HIDDEN.has(code)) return { found: false, error: "not-found", message: notFoundText(targetOf(input)) };
  return { found: false, error: "unavailable", message: UNAVAILABLE_TEXT };
}

/**
 * @param {() => object} buildUseCases called once per invocation (asUser readers)
 * @param {{warn: Function, error: Function}} logger
 * @returns {{getKnownIssues: Function, beforeYouTouch: Function}} Forge function handlers
 */
export function makeRovoActions(buildUseCases, logger) {
  return Object.fromEntries(
    Object.entries(ACTIONS).map(([key, def]) => [
      key,
      async (payload, context) => {
        let input = null;
        try {
          const accountId = context?.accountId ?? payload?.context?.accountId;
          if (!isAccountId(accountId)) {
            // Shape check only: field names, never values.
            logger.warn(`rovo.context.${def.name}`, { reason: `ctx:${Object.keys(context ?? {}).join("|")};payload:${Object.keys(payload ?? {}).join("|")}`.slice(0, 200) });
            throw new AppError(ERROR_CODES.FORBIDDEN, { reason: "no-account-id" });
          }
          input = def.parse(payload);
          return await buildUseCases()[def.useCase](input, { accountId });
        } catch (e) {
          return toAgentAnswer(e, def, input, logger);
        }
      },
    ]),
  );
}
