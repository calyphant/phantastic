import { json } from "@sveltejs/kit";
import { ApiError, errorEnvelope } from "#lib/api/index.ts";

/**
 * Our own CSRF guard for JSON endpoints (SvelteKit's `csrf.checkOrigin` covers form posts only).
 * Cookies are SameSite=Lax; this also rejects a cross-site write that slips past that.
 */
export function sameOrigin(request: Request, url: URL): boolean {
  return request.headers.get("origin") === url.origin;
}

/** An error body of ours in the backend's envelope, so the browser parses both the same way. */
export const envelope = (code: string, error: string) => ({
  code,
  error,
  detail: null,
  request_id: null,
});

export const forbiddenOrigin = (): Response =>
  json(envelope("forbidden_origin", "Cross-site request"), { status: 403 });

export const badRequest = (code: string, error: string): Response =>
  json(envelope(code, error), { status: 400 });

/** Pass a backend error to the browser in the backend's own envelope, so it parses the same. */
export function apiErrorResponse(error: unknown): Response {
  if (error instanceof ApiError) {
    const headers = new Headers();
    if (error.retryAfter) headers.set("retry-after", String(error.retryAfter));
    if (error.requestId) headers.set("x-request-id", error.requestId);
    return json(errorEnvelope(error), { status: error.status || 502, headers });
  }
  return json(envelope("unknown", "Unexpected error"), { status: 500 });
}
