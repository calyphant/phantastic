import { apiBase, isWorkspaceId, ACCOUNT, WORKSPACE_HEADER, workspace } from "#lib/api/index.ts";
import { badRequest, envelope, forbiddenOrigin, sameOrigin } from "#lib/server/http.ts";
import { isAllowed, staffOnly, supportOnly, upstreamPath } from "#lib/server/proxy-allowlist.ts";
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
  // Notification paging (notifications.md); the browser cannot page the inbox without them.
  "x-total-count",
  "x-has-more",
];

/**
 * The browser's only door to the signed-in API. It checks origin and allowlist, picks the scope the
 * browser named, and lets the session attach the token. It never refreshes one (`defer`): parallel
 * proxy requests cannot see each other and the refresh token is single-use, so the browser renews
 * through `/api/session/refresh` under a lock and sends the call again. A response body passes
 * through as a stream, so downloads and server-sent events are not buffered. Nothing here logs a
 * request or response body (C8, C9): card fields and customer data pass through unread.
 *
 * Three tokens can be held at once, and the path alone decides which one goes (F12):
 * - `support/session*` carries the support session token and nothing else, and is refused without
 *   one. The support token goes nowhere else;
 * - `admin/*` and the rest of `support/*` carry the staff member's own account token, since both
 *   refuse impersonation tokens;
 * - everything else carries the viewer's token for the scope: the impersonation token for account
 *   calls while viewing as another user, and never for a workspace call.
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

  const staffPath = staffOnly(params.path);
  const supportPath = supportOnly(params.path);
  // Staff and support routes are account-level; a workspace header there is a mistake, not a scope.
  if ((staffPath || supportPath) && scope.kind === "workspace") {
    return json(envelope("not_found", "Not found"), { status: 404 });
  }
  const send = supportPath
    ? locals.session.supportFetch()
    : staffPath
      ? locals.session.staffFetch("defer")
      : locals.session.fetchFor(scope, "defer");

  const headers = new Headers();
  for (const name of FORWARD_REQUEST) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  const upstream = await send(`${apiBase()}/api/v1/${upstreamPath(params.path)}${url.search}`, {
    method: request.method,
    headers,
    body: hasBody ? request.body : undefined,
    // @ts-expect-error `duplex` is required to stream a request body and is missing from the DOM type.
    duplex: hasBody ? "half" : undefined,
    signal: request.signal,
  }).catch(() => null);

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
