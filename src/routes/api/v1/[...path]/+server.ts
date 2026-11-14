import { apiBase, isWorkspaceId, ACCOUNT, WORKSPACE_HEADER, workspace } from "#lib/api/index.ts";
import { badRequest, envelope, forbiddenOrigin, sameOrigin } from "#lib/server/http.ts";
import { isAllowed } from "#lib/server/proxy-allowlist.ts";
import { json } from "@sveltejs/kit";
import type { RequestHandler } from "./$types";

const FORWARD_REQUEST = ["accept", "content-type", "idempotency-key", "if-match"];
const FORWARD_RESPONSE = [
  "content-type",
  "content-disposition",
  "etag",
  "retry-after",
  "x-request-id",
  "cache-control",
];

/**
 * The browser's only door to the signed-in API. It checks origin and allowlist, picks the scope the
 * browser named, and lets the session attach the token. It never refreshes one (`defer`): parallel
 * proxy requests cannot see each other and the refresh token is single-use, so the browser renews
 * through `/api/session/refresh` under a lock and sends the call again. A response body passes
 * through as a stream, so downloads and server-sent events are not buffered. Nothing here logs a
 * request or response body (C8, C9): card fields and customer data pass through unread.
 */
const handle: RequestHandler = async ({ request, url, params, locals }) => {
  if (request.method !== "GET" && !sameOrigin(request, url)) return forbiddenOrigin();

  const workspaceId = request.headers.get(WORKSPACE_HEADER);
  if (workspaceId !== null && !isWorkspaceId(workspaceId)) {
    return badRequest("invalid_workspace", "Invalid workspace id");
  }
  const scope = workspaceId ? workspace(workspaceId) : ACCOUNT;
  if (!isAllowed(params.path, scope)) {
    return json(envelope("not_found", "Not found"), { status: 404 });
  }

  const headers = new Headers();
  for (const name of FORWARD_REQUEST) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  const upstream = await locals.session
    .fetchFor(scope, "defer")(`${apiBase()}/api/v1/${params.path}${url.search}`, {
      method: request.method,
      headers,
      body: hasBody ? request.body : undefined,
      // @ts-expect-error `duplex` is required to stream a request body and is missing from the DOM type.
      duplex: hasBody ? "half" : undefined,
      signal: request.signal,
    })
    .catch(() => null);

  if (!upstream) {
    return json(envelope("network_error", "API unreachable"), { status: 502 });
  }
  const out = new Headers();
  for (const name of FORWARD_RESPONSE) {
    const value = upstream.headers.get(name);
    if (value) out.set(name, value);
  }
  // Signed-in answers are personal: unless the backend says otherwise, nothing may store them.
  if (!out.has("cache-control")) out.set("cache-control", "no-store");
  return new Response(upstream.body, { status: upstream.status, headers: out });
};

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
