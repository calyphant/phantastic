import { apiBase, isWorkspaceId, ACCOUNT, WORKSPACE_HEADER, workspace } from "#lib/api/index.ts";
import { badRequest, forbiddenOrigin, sameOrigin } from "#lib/server/http.ts";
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
 * browser named, and lets the session attach the token and refresh it. A response body passes
 * through as a stream, so downloads and server-sent events are not buffered.
 */
const handle: RequestHandler = async ({ request, url, params, locals }) => {
  if (request.method !== "GET" && !sameOrigin(request, url)) return forbiddenOrigin();

  const workspaceId = request.headers.get(WORKSPACE_HEADER);
  if (workspaceId !== null && !isWorkspaceId(workspaceId)) {
    return badRequest("invalid_workspace", "Invalid workspace id");
  }
  const scope = workspaceId ? workspace(workspaceId) : ACCOUNT;
  if (!isAllowed(params.path, scope)) {
    return json(
      { code: "not_found", error: "Not found", detail: null, request_id: null },
      { status: 404 }
    );
  }

  const headers = new Headers();
  for (const name of FORWARD_REQUEST) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  const upstream = await locals.session
    .fetchFor(scope)(`${apiBase()}/api/v1/${params.path}${url.search}`, {
      method: request.method,
      headers,
      body: hasBody ? request.body : undefined,
      // @ts-expect-error `duplex` is required to stream a request body and is missing from the DOM type.
      duplex: hasBody ? "half" : undefined,
      signal: request.signal,
    })
    .catch(() => null);

  if (!upstream) {
    return json(
      { code: "network_error", error: "API unreachable", detail: null, request_id: null },
      { status: 502 }
    );
  }
  const out = new Headers();
  for (const name of FORWARD_RESPONSE) {
    const value = upstream.headers.get(name);
    if (value) out.set(name, value);
  }
  return new Response(upstream.body, { status: upstream.status, headers: out });
};

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
