// Use cases bound to a set of ports. Each is `async (input, ctx) => result`, where ctx comes
// from the Forge context (never from the payload).
import { makeGetCardForIssue } from "./getCardForIssue.js";
import { makeGetHoldingUp } from "./getHoldingUp.js";
import { makeListByRelease } from "./listByRelease.js";
import { makeProposeTerms } from "./proposeTerms.js";
import { makeShipAsKnownIssue } from "./shipAsKnownIssue.js";
import { makeDecide, makeOwnIt } from "./decide.js";
import { makeConfirmIncoming, makeOnIssueCreated } from "./onIssueCreated.js";
import { makeOnIssueUpdated } from "./onIssueUpdated.js";
import { makeOnVersionReleased } from "./onVersionReleased.js";
import { makeReconcile } from "./reconcile.js";
import { makeSetUpExampleProject } from "./setUpExampleProject.js";
import { makeCleanUpExample } from "./cleanUpExample.js";
import { makeGetSetup, makeSaveGraphPublishing, makeSavePolicy } from "./managePolicy.js";
import { makeAdvanceClock } from "./simulatedClock.js";
import { makeBeforeYouTouch, makeGetKnownIssues } from "./agentAnswers.js";
import { makeOnGraphConnectionChange } from "./graphSync.js";

export function makeUseCases(ports) {
  return {
    confirmIncoming: makeConfirmIncoming(ports),
    getCardForIssue: makeGetCardForIssue(ports),
    getHoldingUp: makeGetHoldingUp(ports),
    listByRelease: makeListByRelease(ports),
    proposeTerms: makeProposeTerms(ports),
    shipAsKnownIssue: makeShipAsKnownIssue(ports),
    ownIt: makeOwnIt(ports),
    decide: makeDecide(ports),
    onIssueCreated: makeOnIssueCreated(ports),
    onIssueUpdated: makeOnIssueUpdated(ports),
    onVersionReleased: makeOnVersionReleased(ports),
    reconcile: makeReconcile(ports),
    setUpExampleProject: makeSetUpExampleProject(ports),
    cleanUpExample: makeCleanUpExample(ports),
    getSetup: makeGetSetup(ports),
    savePolicy: makeSavePolicy(ports),
    saveGraphPublishing: makeSaveGraphPublishing(ports),
    advanceClock: makeAdvanceClock(ports),
    getKnownIssues: makeGetKnownIssues(ports),
    beforeYouTouch: makeBeforeYouTouch(ports),
    onGraphConnectionChange: makeOnGraphConnectionChange(ports),
  };
}
