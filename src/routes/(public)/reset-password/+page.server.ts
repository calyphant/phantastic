import { fail } from "@sveltejs/kit";
import { message, superValidate } from "sveltekit-superforms";
import { apiBase, createApiClient, resetPassword } from "#lib/api/index.ts";
import { isToken } from "#lib/domain/validation/identity.ts";
import { failed } from "#lib/features/auth/actions.server.ts";
import { resetSchema } from "#lib/features/auth/schemas.ts";
import type { Actions, PageServerLoad } from "./$types";

// The token is the emailed link's proof. It is read here and never calls the API on arrival, so a
// mail scanner that opens the link spends nothing (the POST below is the use).
export const load: PageServerLoad = async ({ url, setHeaders }) => {
  setHeaders({ "referrer-policy": "no-referrer" });
  const token = url.searchParams.get("token");
  return { token: isToken(token) ? token : null, form: await superValidate(resetSchema.server) };
};

export const actions: Actions = {
  default: async ({ request, fetch, locals }) => {
    const data = await request.formData();
    const token = data.get("token");
    const form = await superValidate(data, resetSchema.server);
    if (!form.valid) return fail(400, { form });
    if (!isToken(typeof token === "string" ? token : null)) {
      return message(form, { kind: "invalid-link" }, { status: 400 });
    }
    try {
      await resetPassword(
        createApiClient({ baseUrl: apiBase(), fetch }),
        token as string,
        form.data.new_password
      );
    } catch (error) {
      form.data.new_password = form.data.confirm = "";
      return failed(form, error);
    }
    // The reset bumped the auth version: this browser's tokens are dead too.
    locals.session.endLocally();
    form.data.new_password = form.data.confirm = "";
    return message(form, { kind: "done" });
  },
};
