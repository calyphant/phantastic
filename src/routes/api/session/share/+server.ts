import { z } from "zod";
import { apiErrorResponse, badRequest, forbiddenOrigin, sameOrigin } from "#lib/server/http.ts";
import { json } from "@sveltejs/kit";
import type { RequestHandler } from "./$types";

const Body = z.object({
  token: z.string().min(1).max(512),
  idempotency_key: z.string().trim().min(1).max(160),
});

/**
 * Open a public share link for this browser. The guest session the backend returns is a bearer
 * secret, so it goes into an httpOnly cookie and only the workspace and the kind of access are
 * sent back (C8). It is a POST on purpose: redeeming can consume one of the link's uses, which a
 * link preview or prefetch must never do.
 */
export const POST: RequestHandler = async ({ request, url, locals }) => {
  if (!sameOrigin(request, url)) return forbiddenOrigin();
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return badRequest("invalid_request", "A share link token is required");
  try {
    const access = await locals.session.openShareLink(body.data.token, body.data.idempotency_key);
    return json(
      { workspace_id: access.workspaceId, access: access.access, expires_at: access.expiresAt },
      { headers: { "cache-control": "no-store" } }
    );
  } catch (error) {
    return apiErrorResponse(error);
  }
};
