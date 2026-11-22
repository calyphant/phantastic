import { redirect } from "@sveltejs/kit";
import { safeNext } from "#lib/features/auth/next.ts";
import { resendAction } from "#lib/features/auth/actions.server.ts";
import { localizeHref } from "#paraglide/runtime.js";
import type { Actions, PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals, url }) => {
  const next = safeNext(url.searchParams.get("next"));
  // Someone already signed in has nothing to do here.
  if (await locals.session.user()) redirect(303, next ?? localizeHref("/workspaces"));
  return { next };
};

export const actions: Actions = { resend: resendAction };
