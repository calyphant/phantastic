import { z } from "zod";
import { verifySupportCode } from "#lib/api/index.ts";
import { apiErrorResponse, badRequest, forbiddenOrigin, sameOrigin } from "#lib/server/http.ts";
import { json } from "@sveltejs/kit";
import type { RequestHandler } from "./$types";

const Body = z.object({
  grant_id: z.uuid(),
  // support.md: exactly 8 digits. Checked here too so a typo never spends one of the five attempts.
  code: z.string().regex(/^\d{8}$/),
});

/**
 * Open a support session with the code the workspace's owner shared. The verify call goes out with
 * the staff member's own token; the support token it returns goes into an httpOnly cookie and is
 * never sent back (support.md: keep it in memory only; here the server is that memory, C10). The
 * grant's other fields come back for the countdown.
 */
export const POST: RequestHandler = async ({ request, url, locals }) => {
  if (!sameOrigin(request, url)) return forbiddenOrigin();
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success)
    return badRequest("invalid_request", "A request id and an 8-digit code are required");
  try {
    const opened = await verifySupportCode(
      locals.session.staffClient(),
      body.data.grant_id,
      body.data.code
    );
    const { access_token, token_type: _type, ...grant } = opened;
    locals.session.storeSupport(access_token, grant.expires_at);
    return json(grant, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    // A wrong code, an expired one or too many attempts: the backend's envelope passes through.
    return apiErrorResponse(error);
  }
};

/**
 * End the support session on the backend and forget its token. Idempotent: ending a session this
 * browser no longer holds is still a 204, and the cookie goes even when the backend call fails.
 */
export const DELETE: RequestHandler = async ({ request, url, locals }) => {
  if (!sameOrigin(request, url)) return forbiddenOrigin();
  await locals.session.endSupport();
  return new Response(null, { status: 204 });
};
