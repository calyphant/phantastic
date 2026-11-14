import { apiBase } from "./config";
import { createApiClient, type Client } from "./client";

/**
 * For routes that need no token (login, register, refresh, password reset, health). It calls the
 * backend directly and never carries a token. Pass the `fetch` from `load` or the request event so
 * SvelteKit can dedupe and serialise the request.
 */
export function publicClient(fetch?: typeof globalThis.fetch): Client {
  return createApiClient({ baseUrl: apiBase(), fetch });
}
