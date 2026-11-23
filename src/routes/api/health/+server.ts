import type { RequestHandler } from "./$types";

// The browser's connectivity probe (`#lib/features/connectivity`). Any answer at all means this
// site is reachable again, so it answers at once and touches neither the session nor the API:
// a probe must not refresh a token, spend a rate limit or wake the backend.
export const GET: RequestHandler = () =>
  new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
