import { getSupportSession } from "#lib/api/index.ts";
import { error } from "@sveltejs/kit";
import type { LayoutServerLoad } from "./$types";

/**
 * The staff console answers 404 to anyone who is not a superadmin, so its existence is not revealed
 * (F13). It reads the signed-in person themselves, so a staff member viewing as another user still
 * reaches it.
 */
export const load: LayoutServerLoad = async ({ locals }) => {
  const staff = await locals.session.staffUser();
  if (!staff?.is_superadmin) error(404);
  const impersonation = locals.session.impersonation();
  const [viewing, support] = await Promise.all([
    // Who is being viewed, for the "Viewing as" banner; `user()` is that person while it lasts.
    impersonation ? locals.session.user() : null,
    // The open support session, for its banner. A refused token has already been dropped.
    locals.session.hasSupportSession()
      ? getSupportSession(locals.session.supportClient()).catch(() => null)
      : null,
  ]);
  return {
    staff,
    impersonation:
      impersonation && viewing
        ? { ...impersonation, name: viewing.full_name || viewing.email }
        : null,
    supportSession: support
      ? { ticket: support.ticket, secondsRemaining: support.seconds_remaining }
      : null,
  };
};
