import { z } from "zod";
import { isWorkspaceId } from "#lib/api/index.ts";
import { badRequest, forbiddenOrigin, sameOrigin } from "#lib/server/http.ts";
import { json } from "@sveltejs/kit";
import type { RequestHandler } from "./$types";

const Body = z.object({ workspace_id: z.string().refine(isWorkspaceId) });

/** Swap in a workspace-scoped token for the chosen workspace (account tokens cannot call workspace routes). */
export const POST: RequestHandler = async ({ request, url, locals }) => {
  if (!sameOrigin(request, url)) return forbiddenOrigin();
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return badRequest("invalid_request", "A workspace id is required");
  if (await locals.session.enterWorkspace(body.data.workspace_id)) {
    return new Response(null, { status: 204 });
  }
  return json(
    {
      code: "workspace_unavailable",
      error: "Could not enter the workspace",
      detail: null,
      request_id: null,
    },
    { status: 403 }
  );
};
