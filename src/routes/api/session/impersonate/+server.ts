import { z } from "zod";
import { impersonateUser } from "#lib/api/index.ts";
import { apiErrorResponse, badRequest, forbiddenOrigin, sameOrigin } from "#lib/server/http.ts";
import { json } from "@sveltejs/kit";
import type { RequestHandler } from "./$types";

const Body = z.object({ user_id: z.uuid() });

/**
 * Start viewing the console as another user. The impersonate call goes out with the staff
 * member's own token, even when a view is already open, and the token it returns goes into its own
 * httpOnly cookie. The staff session's cookies are not touched, so stopping needs no restore. Only
 * who is viewed and until when come back (admin.md: inform the support user of the end).
 */
export const POST: RequestHandler = async ({ request, url, locals }) => {
  if (!sameOrigin(request, url)) return forbiddenOrigin();
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return badRequest("invalid_request", "A user id is required");
  try {
    const { token, user_id, expires_at } = await impersonateUser(
      locals.session.staffClient(),
      body.data.user_id
    );
    locals.session.startImpersonation(token, expires_at);
    return json({ user_id, expires_at }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return apiErrorResponse(error);
  }
};

/**
 * Stop viewing as another user. The backend has no stop call (the token simply runs out), so this
 * only drops the impersonation cookie, which returns the console to the staff session. Idempotent.
 */
export const DELETE: RequestHandler = ({ request, url, locals }) => {
  if (!sameOrigin(request, url)) return forbiddenOrigin();
  locals.session.stopImpersonation();
  return new Response(null, { status: 204 });
};
