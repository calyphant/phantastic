import { redirect } from "@sveltejs/kit";
import { superValidate } from "sveltekit-superforms";
import { apiBase, createApiClient, register } from "#lib/api/index.ts";
import { failed, resendAction, trimmed } from "#lib/features/auth/actions.server.ts";
import { registerSchema } from "#lib/features/auth/schemas.ts";
import { message } from "sveltekit-superforms";
import { fail } from "@sveltejs/kit";
import { localizeHref } from "#paraglide/runtime.js";
import type { Actions, PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals }) => {
  if (await locals.session.user()) redirect(303, localizeHref("/workspaces"));
  return { form: await superValidate(registerSchema.server) };
};

export const actions: Actions = {
  // The API answers the same 202 whatever the account state, so the page shows one screen too.
  register: async ({ request, fetch }) => {
    const form = await superValidate(
      trimmed(await request.formData(), "email", "full_name"),
      registerSchema.server
    );
    if (!form.valid) return fail(400, { form });
    try {
      await register(createApiClient({ baseUrl: apiBase(), fetch }), form.data);
    } catch (error) {
      // Never echo the password back to the page.
      form.data.password = "";
      return failed(form, error);
    }
    form.data.password = "";
    return message(form, { kind: "sent" });
  },
  resend: resendAction,
};
