import { fail, redirect } from "@sveltejs/kit";
import { superValidate } from "sveltekit-superforms";
import { apiBase, createApiClient, login } from "#lib/api/index.ts";
import { resendAction, trimmed } from "#lib/features/auth/actions.server.ts";
import { safeNext } from "#lib/features/auth/next.ts";
import { outcomeOf } from "#lib/features/auth/outcome.ts";
import { loginSchema } from "#lib/features/auth/schemas.ts";
import { localizeHref } from "#paraglide/runtime.js";
import type { Actions, PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals, url }) => {
  const next = safeNext(url.searchParams.get("next"));
  // Someone already signed in has nothing to do here.
  if (await locals.session.user()) redirect(303, next ?? localizeHref("/workspaces"));
  return { next };
};

export const actions: Actions = {
  /**
   * The same sign-in the page does in the browser, for a form sent before the page's script has
   * loaded (a slow connection, or none). Once the script runs, the form signs in through
   * `/api/session/login` and this action is not used.
   */
  login: async ({ request, url, fetch, locals }) => {
    const form = await superValidate(
      trimmed(await request.formData(), "email"),
      loginSchema.server
    );
    // The address stays in the form; the password never travels back (C11).
    const email = form.data.email;
    if (!form.valid) return fail(400, { email, outcome: { kind: "fields" as const } });
    try {
      locals.session.storeLogin(
        await login(createApiClient({ baseUrl: apiBase(), fetch }), form.data)
      );
    } catch (error) {
      const outcome = outcomeOf(error);
      return fail(outcome.kind === "rate-limited" ? 429 : 400, { email, outcome });
    }
    redirect(303, safeNext(url.searchParams.get("next")) ?? localizeHref("/workspaces"));
  },
  resend: resendAction,
};
