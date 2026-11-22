import { redirect } from "@sveltejs/kit";
import { localizeHref } from "#paraglide/runtime.js";
import type { LayoutServerLoad } from "./$types";

/**
 * Support session pages need a live support token (F13). Without one, support goes back to its
 * requests to file one or enter a code (support.md: on `SUPPORT_SESSION_ENDED`, return to the
 * request screen). The staff guard above runs first, so a non-staff visitor still gets the 404.
 */
export const load: LayoutServerLoad = async ({ locals, parent }) => {
  await parent();
  if (!locals.session.hasSupportSession()) redirect(303, localizeHref("/admin/support/access"));
  return {};
};
