import { fail } from "@sveltejs/kit";
import { message, superValidate, type SuperValidated } from "sveltekit-superforms";
import { apiBase, createApiClient, resendVerification } from "#lib/api/index.ts";
import { emailOnlySchema } from "./schemas.ts";
import { outcomeOf, type FormMessage } from "./outcome.ts";

/** Trim the fields that must never carry stray whitespace, before they are validated. */
export function trimmed(data: FormData, ...names: string[]): FormData {
  for (const name of names) {
    const value = data.get(name);
    if (typeof value === "string") data.set(name, value.trim());
  }
  return data;
}

/** A failed API call as the form's message, with the status the outcome calls for. */
export function failed<T extends Record<string, unknown>>(
  form: SuperValidated<T, FormMessage>,
  error: unknown
) {
  const outcome = outcomeOf(error);
  const status = outcome.kind === "rate-limited" ? 429 : outcome.kind === "unavailable" ? 503 : 400;
  return message(form, outcome, { status });
}

/**
 * `POST /auth/resend-verification` for a form that holds only an address. It answers `{ ok }` or
 * a failure carrying the outcome, because it is posted by `ResendButton` and not by a superform.
 */
export async function resendAction({
  request,
  fetch,
}: {
  request: Request;
  fetch: typeof globalThis.fetch;
}) {
  const form = await superValidate(
    trimmed(await request.formData(), "email"),
    emailOnlySchema.server
  );
  if (!form.valid) return fail(400, { outcome: { kind: "fields" } satisfies FormMessage });
  try {
    await resendVerification(createApiClient({ baseUrl: apiBase(), fetch }), form.data.email);
    return { ok: true as const };
  } catch (error) {
    const outcome = outcomeOf(error);
    return fail(outcome.kind === "rate-limited" ? 429 : 400, { outcome });
  }
}
