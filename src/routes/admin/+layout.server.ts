// src/routes/admin/+layout.server.ts
import { error, redirect } from "@sveltejs/kit";
import type { LayoutServerLoad } from "./$types";

export const load: LayoutServerLoad = async ({ locals }) => {
  if (!locals.user) {
    redirect(302, "/login");
  }

  if (!locals.user.is_superadmin) {
    error(403, "You need superadmin privileges to access this area.");
  }

  return {
    user: locals.user,
  };
};