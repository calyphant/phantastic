import {
  REFRESH_REQUIRED,
  SESSION_ENDED,
  apiBase,
  isWorkspaceId,
  workspace,
} from "#lib/api/index.ts";
import { badRequest, envelope, forbiddenOrigin, sameOrigin } from "#lib/server/http.ts";
import { hasRefreshToken } from "#lib/server/session.ts";
import { json } from "@sveltejs/kit";
import type { RequestHandler } from "./$types";

/**
 * The workspace event socket, with the token attached here.
 *
 * The backend takes the token as a `?token=` query parameter, and the browser never holds a token
 * (C10), so the browser connects to this route and the upgrade is forwarded from the server. The
 * upstream socket is handed straight back, so frames and close codes (4003, 4009, 1008) reach the
 * browser untouched. The URL that carries the token is never logged or put in an error (C8).
 *
 * A WebSocket handshake cannot show the browser a status or a body, so the browser must call
 * `/api/session/refresh` for the workspace before it connects and after a handshake that fails.
 * This route never refreshes: it is browser-facing, like the proxy.
 */
export const GET: RequestHandler = async ({ request, url, params, cookies, locals }) => {
  if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
    return json(envelope("upgrade_required", "WebSocket upgrade required"), {
      status: 426,
      headers: { upgrade: "websocket" },
    });
  }
  // Browsers do not apply the same-origin policy to WebSockets, so the origin is checked here.
  if (!sameOrigin(request, url)) return forbiddenOrigin();
  if (!isWorkspaceId(params.workspaceId)) {
    return badRequest("invalid_workspace", "Invalid workspace id");
  }

  const token = locals.session.currentToken(workspace(params.workspaceId));
  if (!token) {
    return hasRefreshToken(cookies)
      ? json(envelope(REFRESH_REQUIRED, "Token refresh required"), { status: 401 })
      : json(envelope(SESSION_ENDED, "Session ended"), { status: 401 });
  }

  const target = new URL(`${apiBase()}/api/v1/teams/workspaces/${params.workspaceId}/ws`);
  target.searchParams.set("token", token);
  // The platform's own fetch: SvelteKit's `event.fetch` does not carry a WebSocket upgrade.
  const upstream = await fetch(target, { headers: { upgrade: "websocket" } }).catch(() => null);
  if (!upstream?.webSocket) {
    // The backend refuses a bad token before accepting, which shows up as a failed handshake.
    return json(envelope("socket_unavailable", "Could not open the workspace socket"), {
      status: upstream?.status === 401 || upstream?.status === 403 ? 403 : 502,
    });
  }
  return new Response(null, { status: 101, webSocket: upstream.webSocket });
};
