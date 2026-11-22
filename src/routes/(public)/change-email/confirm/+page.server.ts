import { fail } from "@sveltejs/kit";
import { apiBase, confirmEmailChange, createApiClient } from "#lib/api/index.ts";
import { isToken } from "#lib/domain/validation/identity.ts";
import { outcomeOf } from "#lib/features/auth/outcome.ts";
import type { Actions, PageServerLoad } from "./$types";

// Opening the link calls nothing (a mail scanner would spend the token); the button is the use.
export const load: PageServerLoad = async ({ url, setHeaders }) => {
  setHeaders({ "referrer-policy": "no-referrer" });
  const token = url.searchParams.get("token");
  return { token: isToken(token) ? token : null };
};

export const actions: Actions = {
  confirm: async ({ request, fetch, locals }) => {
    const token = (await request.formData()).get("token");
    if (typeof token !== "string" || !isToken(token)) {
      return fail(400, { outcome: { kind: "invalid-link" } as const });
    }
    try {
      await confirmEmailChange(createApiClient({ baseUrl: apiBase(), fetch }), token);
    } catch (error) {
      const outcome = outcomeOf(error);
      return fail(outcome.kind === "rate-limited" ? 429 : 400, { outcome });
    }
    // The change bumped the auth version: this browser's tokens are dead, so sign-in is next.
    locals.session.endLocally();
    return { done: true as const };
  },
};
