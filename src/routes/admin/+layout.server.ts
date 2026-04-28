import { redirect } from "@sveltejs/kit";
import type { LayoutServerLoad } from "./$types";

export const load: LayoutServerLoad = async ({ locals }) => {
  if (!locals.accessToken) throw redirect(303, "/login");
  if (!locals.user?.is_superadmin) throw redirect(303, "/workspaces");
  return {};
};
