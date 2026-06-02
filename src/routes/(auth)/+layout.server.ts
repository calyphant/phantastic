// src/routes/(auth)/+layout.server.ts
import { redirect } from "@sveltejs/kit";
import type { LayoutServerLoad } from "./$types";

export const load: LayoutServerLoad = async ({ locals }) => {
  // If user already has a valid session, send them to the app
  if (locals.user) {
    redirect(302, "/workspaces");
  }
};
