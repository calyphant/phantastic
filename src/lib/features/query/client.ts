import { QueryClient } from "@tanstack/svelte-query";
import { browser } from "$app/env";
import { isApiError } from "#lib/api/index.ts";

/** Reads are retried this many times after the first try, and only on a 5xx or a lost request. */
const READ_RETRIES = 2;

/**
 * Whether a failed read is worth another try. A 4xx is the server's answer (not found, forbidden,
 * invalid, rate limited) and asking again gets the same one; a 5xx or a network error may pass.
 */
export function retryRead(failureCount: number, error: unknown): boolean {
  if (failureCount >= READ_RETRIES) return false;
  return !isApiError(error) || error.status >= 500;
}

/**
 * The one query client for a page load. Make it in the root layout's script, never at module scope:
 * on the server a module is shared by every request, so a module-level cache would hand one
 * person's data to the next (C19).
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        // The server renders from `load` data; queries only fetch in the browser.
        enabled: browser,
        retry: retryRead,
        // Data seeded from `load` is fresh on arrival; a focus within this window does not refetch.
        staleTime: 30_000,
      },
      // A mutation is never retried blindly (C14). An idempotent one is retried by the person,
      // once, through `createIntentMutation`.
      mutations: { retry: 0 },
    },
  });
}
