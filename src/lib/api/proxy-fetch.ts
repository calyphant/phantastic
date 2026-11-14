async function codeOf(response: Response): Promise<string | null> {
  try {
    const body = (await response.clone().json()) as { code?: unknown };
    return typeof body.code === "string" ? body.code : null;
  } catch {
    return null;
  }
}

/** The code our proxy answers with once the session is over, so the browser can act on it. */
export const SESSION_ENDED = "session_ended";

/**
 * `fetch` for calls through our token-attaching proxy. The proxy refreshes tokens itself, so the
 * browser only has to notice the end: `session_ended` means the cookies are gone, and `onEnd`
 * tells the UI. There is deliberately no retry here (C14): the one documented refresh-and-retry
 * happens on the server, where the tokens are.
 */
export function createProxyFetch(onEnd: () => void) {
  return async function proxyFetch(input: Request): Promise<Response> {
    const response = await fetch(input);
    if (response.status === 401 && (await codeOf(response)) === SESSION_ENDED) onEnd();
    return response;
  };
}
