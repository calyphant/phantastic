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
  return { staff, impersonation: locals.session.impersonation() };
};
