import { hasRefreshToken } from "#lib/server/session.ts";
import { toLogin, unavailable } from "#lib/server/guards.ts";
import { redirect } from "@sveltejs/kit";
import { localizeHref } from "#paraglide/runtime.js";
import type { LayoutServerLoad } from "./$types";

/**
 * Account pages need an account session (F13). Without one the visitor signs in and comes back;
 * with one whose first run is unfinished, they go to `/welcome` (account.md, First run), which is
 * itself an account page and so is not sent to itself.
 */
export const load: LayoutServerLoad = async ({ locals, url, cookies, route }) => {
  const user = await locals.session.user();
  if (!user) {
    // A session that still holds its refresh token was not ended: the API failed to answer.
    if (hasRefreshToken(cookies)) unavailable();
    toLogin(url);
  }
  if (user.onboarding_completed_at === null && route.id !== "/(account)/welcome") {
    redirect(303, localizeHref("/welcome"));
  }
  return { user, impersonation: locals.session.impersonation() };
};
