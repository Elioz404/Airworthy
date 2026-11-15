// "Holding up N known issues" on the issue the cards rest on (SPEC 2.2).
import { viewSupport } from "./getCardForIssue.js";
import { VIEW_KINDS } from "./viewModels.js";

export function makeGetHoldingUp(ports) {
  return async function getHoldingUp(_input, ctx) {
    const now = ports.clock.now();
    return (await viewSupport(ports, ctx.issueKey, now)) ?? { kind: VIEW_KINDS.NONE, evaluatedAt: now };
  };
}
