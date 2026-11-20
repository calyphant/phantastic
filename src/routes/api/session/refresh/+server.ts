import { z } from "zod";
import { ACCOUNT, SESSION_ENDED, isWorkspaceId, workspace } from "#lib/api/index.ts";
import { badRequest, envelope, forbiddenOrigin, sameOrigin } from "#lib/server/http.ts";
import { json } from "@sveltejs/kit";
import type { RequestHandler } from "./$types";

const Body = z.object({ workspace_id: z.string().refine(isWorkspaceId).optional() });

/**
 * The browser's one way to renew a token: the account token, or a workspace-scoped one for the
 * workspace it names (which is also how a workspace is entered, since account tokens cannot call
 * workspace routes). The browser calls this under a lock shared by its tabs, because the refresh
 * token is single-use. Nothing is spent when the stored token is still good.
 */
export const POST: RequestHandler = async ({ request, url, locals }) => {
  if (!sameOrigin(request, url)) return forbiddenOrigin();
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return badRequest("invalid_request", "Invalid workspace id");

  const scope = body.data.workspace_id ? workspace(body.data.workspace_id) : ACCOUNT;
  switch (await locals.session.ensure(scope)) {
    case "ok":
      return new Response(null, { status: 204 });
    case "ended":
      return json(envelope(SESSION_ENDED, "Session ended"), { status: 401 });
    case "forbidden":
      return json(envelope("workspace_unavailable", "Could not enter the workspace"), {
        status: 403,
      });
    case "unavailable":
      return json(envelope("network_error", "API unreachable"), { status: 502 });
  }
};
