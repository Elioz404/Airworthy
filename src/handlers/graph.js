// graph:connector glue: onConnectionChange stores or clears the Teamwork Graph connection.
// The doc lists `action`, `name`, `connectionId` and `configProperties` and its example nests
// them under `body`; both shapes are read. Only the action and the connection id are kept.
// https://developer.atlassian.com/platform/forge/manifest-reference/modules/teamwork-graph-connector/
export function makeGraphHandlers(buildUseCases, logger) {
  return {
    async onConnectionChange(request) {
      const change = request?.body && typeof request.body === "object" ? request.body : request;
      try {
        return await buildUseCases().onGraphConnectionChange({ action: change?.action, connectionId: change?.connectionId });
      } catch (e) {
        // Thrown on, so the connection screen shows the failure instead of a silent "connected".
        logger.error("graph-connection.unprocessed", { code: e?.code ?? "INTERNAL" });
        throw e;
      }
    },
  };
}
