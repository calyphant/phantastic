// src/routes/(auth)/+layout.server.ts
import { redirect } from "@sveltejs/kit";
import type { LayoutServerLoad } from "./$types";

export const load: LayoutServerLoad = async ({ locals, url }) => {
  // Email-change confirmations are public token links; old sessions are invalidated after success.
  if (url.pathname === "/change-email/confirm") return;

  // If user already has a valid session, send them to the app
  if (locals.user) {
    redirect(302, "/workspaces");
  }
};
