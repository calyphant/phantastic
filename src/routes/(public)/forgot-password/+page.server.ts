import { fail } from "@sveltejs/kit";
import { message, superValidate } from "sveltekit-superforms";
import { apiBase, createApiClient, forgotPassword } from "#lib/api/index.ts";
import { failed, trimmed } from "#lib/features/auth/actions.server.ts";
import { outcomeOf } from "#lib/features/auth/outcome.ts";
import { forgotSchema } from "#lib/features/auth/schemas.ts";
import type { Actions, PageServerLoad } from "./$types";

export const load: PageServerLoad = async () => ({
  form: await superValidate(forgotSchema.server),
});

const request = async (data: FormData, fetch: typeof globalThis.fetch) => {
  const form = await superValidate(trimmed(data, "email"), forgotSchema.server);
  if (!form.valid) return { form, error: null as unknown };
  try {
    await forgotPassword(createApiClient({ baseUrl: apiBase(), fetch }), form.data.email);
    return { form, error: null as unknown };
  } catch (error) {
    return { form, error };
  }
};

export const actions: Actions = {
  // 204 for every address: the page says the same thing whether or not an account exists.
  send: async ({ request: req, fetch }) => {
    const { form, error } = await request(await req.formData(), fetch);
    if (!form.valid) return fail(400, { form });
    return error ? failed(form, error) : message(form, { kind: "sent" });
  },
  // Posted by `ResendButton`, which wants `{ ok }` or the outcome.
  request: async ({ request: req, fetch }) => {
    const { form, error } = await request(await req.formData(), fetch);
    if (!form.valid) return fail(400, { outcome: { kind: "fields" } as const });
    if (error) {
      const outcome = outcomeOf(error);
      return fail(outcome.kind === "rate-limited" ? 429 : 400, { outcome });
    }
    return { ok: true as const };
  },
};
