import { fail, redirect } from "@sveltejs/kit";
import { apiBase, createApiClient, verifyEmail } from "#lib/api/index.ts";
import { isToken } from "#lib/domain/validation/identity.ts";
import { resendAction } from "#lib/features/auth/actions.server.ts";
import { outcomeOf } from "#lib/features/auth/outcome.ts";
import { localizeHref } from "#paraglide/runtime.js";
import type { Actions, PageServerLoad } from "./$types";

// Arriving with a token calls nothing: a mail scanner that opens the link would otherwise spend
// the single-use token. The person presses the button, and that POST is the use.
export const load: PageServerLoad = async ({ url, setHeaders }) => {
  setHeaders({ "referrer-policy": "no-referrer" });
  const token = url.searchParams.get("token");
  return { token: isToken(token) ? token : null, malformed: token !== null && !isToken(token) };
};

export const actions: Actions = {
  verify: async ({ request, fetch, locals }) => {
    const token = (await request.formData()).get("token");
    if (typeof token !== "string" || !isToken(token)) {
      return fail(400, { outcome: { kind: "invalid-link" } as const });
    }
    let tokens;
    try {
      tokens = await verifyEmail(createApiClient({ baseUrl: apiBase(), fetch }), token);
    } catch (error) {
      const outcome = outcomeOf(error);
      return fail(outcome.kind === "rate-limited" ? 429 : 400, { outcome });
    }
    // The pair is scoped to the new default workspace; the session needs an account token.
    if (!(await locals.session.storeAccountTokens(tokens))) {
      return fail(400, { outcome: { kind: "failed" } as const });
    }
    // The first-run guard sends a new account on to `/welcome`.
    redirect(303, localizeHref("/workspaces"));
  },
  resend: resendAction,
};
