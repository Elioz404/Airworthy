// Resolver glue only: read the Forge context -> validate the payload -> call one use case ->
// return {ok:true, data} | {ok:false, error:{code}}. Stack traces stay in the logs.
import ResolverPkg from "@forge/resolver";
import { AppError, ERROR_CODES, isAppError } from "../domain/errors.js";
import { SCHEMAS } from "./validation/schemas.js";
import { isAccountId, isIssueKey, isProjectId } from "./validation/patterns.js";

// The Forge bundler resolves the default export to the class; plain Node ESM gets the CommonJS
// exports object instead, so accept both.
const Resolver = ResolverPkg.default ?? ResolverPkg;

const ISSUE = "issue";
const PROJECT = "project";

// name -> {schema, needs, useCase}
export const DEFINITIONS = Object.freeze({
  confirmIncoming: { schema: "incoming", needs: ISSUE, useCase: "confirmIncoming" },
  getCard: { schema: "empty", needs: ISSUE, useCase: "getCardForIssue" },
  getHoldingUp: { schema: "empty", needs: ISSUE, useCase: "getHoldingUp" },
  getProposedTerms: { schema: "empty", needs: ISSUE, useCase: "proposeTerms" },
  shipAsKnownIssue: { schema: "ship", needs: ISSUE, useCase: "shipAsKnownIssue" },
  ownIt: { schema: "own", needs: ISSUE, useCase: "ownIt" },
  decide: { schema: "decide", needs: ISSUE, useCase: "decide" },
  getReleaseList: { schema: "empty", needs: PROJECT, useCase: "listByRelease" },
  getSetup: { schema: "empty", needs: PROJECT, useCase: "getSetup" },
  setUpExampleProject: { schema: "confirm", needs: PROJECT, useCase: "setUpExampleProject" },
  cleanUpExample: { schema: "empty", needs: PROJECT, useCase: "cleanUpExample" },
  savePolicy: { schema: "policy", needs: PROJECT, useCase: "savePolicy" },
  saveGraphPublishing: { schema: "graphPublishing", needs: PROJECT, useCase: "saveGraphPublishing" },
  advanceClock: { schema: "clock", needs: PROJECT, useCase: "advanceClock" },
});

/** Forge context -> use case ctx. Values the module does not provide are rejected. */
export function toContext(context, needs) {
  const issueKey = context?.extension?.issue?.key;
  const projectId = context?.extension?.project?.id != null ? String(context.extension.project.id) : undefined;
  const accountId = context?.accountId;
  if (!isAccountId(accountId)) throw new AppError(ERROR_CODES.FORBIDDEN);
  if (needs === ISSUE && !isIssueKey(issueKey)) throw new AppError(ERROR_CODES.INVALID_INPUT, { reason: "context" });
  if (needs === PROJECT && !isProjectId(projectId)) throw new AppError(ERROR_CODES.INVALID_INPUT, { reason: "context" });
  const timezone = typeof context?.timezone === "string" ? context.timezone : "UTC";
  return { accountId, issueKey: needs === ISSUE ? issueKey : undefined, projectId, timezone };
}

export function toErrorEnvelope(e, logger, name = "unknown") {
  // Let Forge turn a consent error into its native "Allow access" prompt.
  if (e?.name === "NEEDS_AUTHENTICATION_ERR" || e?.code === "NEEDS_AUTHENTICATION_ERR") throw e;
  if (isAppError(e)) {
    logger.warn(`resolver.failed.${name}`, { code: e.code, reason: e.details?.reason ?? null, status: e.details?.status ?? null });
    return { ok: false, error: { code: e.code, reason: e.details?.reason ?? null } };
  }
  logger.error(`resolver.unexpected.${name}`, { code: ERROR_CODES.INTERNAL, reason: e?.name ?? null });
  return { ok: false, error: { code: ERROR_CODES.INTERNAL, reason: null } };
}

/**
 * @param {() => object} buildUseCases called once per invocation
 * @param {{error: Function}} logger
 * @returns {Object<string, (req) => Promise<object>>} name -> Forge resolver function
 */
export function makeResolverFunctions(buildUseCases, logger) {
  return Object.fromEntries(
    Object.entries(DEFINITIONS).map(([name, def]) => [
      name,
      async (req) => {
        try {
          const ctx = toContext(req?.context, def.needs);
          const input = SCHEMAS[def.schema](req?.payload);
          return { ok: true, data: await buildUseCases()[def.useCase](input, ctx) };
        } catch (e) {
          return toErrorEnvelope(e, logger, name);
        }
      },
    ]),
  );
}

export function makeResolverHandler(buildUseCases, logger) {
  const resolver = new Resolver();
  for (const [name, fn] of Object.entries(makeResolverFunctions(buildUseCases, logger))) resolver.define(name, fn);
  return resolver.getDefinitions();
}
