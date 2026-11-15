// A mocked requestJira: routes are matched on method + path prefix; every call is recorded.
export function response(status, body, headers = {}) {
  const text = body === undefined ? "" : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => headers[name] ?? null },
    text: async () => text,
    json: async () => JSON.parse(text),
  };
}

/** @param {(call: {method, path, body}) => object} handle returns a response() */
export function mockRequestJira(handle) {
  const calls = [];
  const requestJira = async (route, init = {}) => {
    const call = { method: init.method ?? "GET", path: route.value, body: init.body ? JSON.parse(init.body) : undefined };
    calls.push(call);
    return handle(call, calls.length);
  };
  return { requestJira, calls };
}

export const noSleep = async () => {};
