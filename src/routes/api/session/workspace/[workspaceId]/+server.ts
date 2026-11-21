import { isWorkspaceId } from "#lib/api/index.ts";
import { NOTICES, type NoticeCode } from "#lib/notices.ts";
import { badRequest, forbiddenOrigin, sameOrigin } from "#lib/server/http.ts";
import { setNotice } from "#lib/server/notice.ts";
import type { RequestHandler } from "./$types";

/**
 * Forget this browser's access to one workspace (its token, guest session and share mapping).
 * The workspace socket calls it after a kill event, with `?notice=` naming why, and the next page
 * shows that notice once (task 63). It is idempotent: leaving a workspace this browser holds
 * nothing for is still a 204.
 */
export const DELETE: RequestHandler = ({ request, url, params, cookies, locals }) => {
  if (!sameOrigin(request, url)) return forbiddenOrigin();
  if (!isWorkspaceId(params.workspaceId)) {
    return badRequest("invalid_workspace", "Invalid workspace id");
  }
  const notice = url.searchParams.get("notice");
  if (notice !== null && !Object.hasOwn(NOTICES, notice)) {
    return badRequest("invalid_notice", "Unknown notice");
  }
  locals.session.leaveWorkspace(params.workspaceId);
  if (notice !== null) setNotice(cookies, notice as NoticeCode);
  return new Response(null, { status: 204 });
};
