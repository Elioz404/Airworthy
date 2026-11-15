// "Ship as a known issue" (SPEC 8.5): an explicit card on an open bug, owned by the person who
// ships it. Policy, permission and terms are checked here, not only in the UI.
import { ORIGINS } from "../domain/index.js";
import { AppError, ERROR_CODES } from "./errors.js";
import { viewDefectCard } from "./getCardForIssue.js";
import { removeCards } from "./graphSync.js";
import { readDefect, requireEditable, requireKnownReleases, requirePolicyAllows, requireValidTerms } from "./guards.js";

export const explicitCardId = (defectKey) => `c-${defectKey}`;

export function makeShipAsKnownIssue(ports) {
  return async function shipAsKnownIssue(input, ctx) {
    const key = ctx.issueKey;
    const now = ports.clock.now();
    const { issue } = await readDefect(ports, key);
    if (!issue.isBug || issue.done) throw new AppError(ERROR_CODES.CONFLICT, { reason: "not-an-open-bug" });
    await requirePolicyAllows(ports, issue);
    await requireEditable(ports, key);
    const existing = await ports.repo.getCardByDefect(key);
    if (existing && !existing.withdrawn) throw new AppError(ERROR_CODES.CONFLICT, { reason: "already-a-known-issue" });

    const versions = await ports.userReader.listProjectVersions(issue.projectId);
    requireValidTerms(key, input.restsOn, versions);
    requireKnownReleases(input.releases, versions);

    const card = {
      id: explicitCardId(key),
      defect: key,
      projectId: issue.projectId,
      owner: ctx.accountId,
      ownerLabel: null,
      origin: ORIGINS.EXPLICIT,
      withdrawn: false,
      releases: input.releases,
      alsoIn: [],
      restsOn: input.restsOn,
      customerNote: input.customerNote ?? "",
      createdAt: now,
    };
    if (existing && existing.id !== card.id) {
      await ports.repo.deleteCard(existing);
      await removeCards(ports, [existing.id]);
    }
    await ports.repo.saveCard(card, existing && existing.id === card.id ? existing : null);
    ports.logger.info("card.shipped", { cardId: card.id });
    return viewDefectCard(ports, card);
  };
}
