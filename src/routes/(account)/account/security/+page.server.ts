import { fail, redirect } from "@sveltejs/kit";
import { message, setError, superValidate } from "sveltekit-superforms";
import {
  ACCOUNT,
  changePassword,
  isApiError,
  logoutAll,
  requestEmailChange,
} from "#lib/api/index.ts";
import { DETAIL, detailIs } from "#lib/features/account/messages.ts";
import {
  emailChangeSchema,
  logoutAllSchema,
  passwordSchema,
} from "#lib/features/account/schemas.ts";
import { failed, trimmed } from "#lib/features/auth/actions.server.ts";
import { localizeHref } from "#paraglide/runtime.js";
import type { Actions, PageServerLoad } from "./$types";

// The calls under `auth/*` that handle tokens or credentials run here, never through the proxy
// (D1). Each refuses an impersonation before it sends anything (D7, C7 stays the backend's).

export const load: PageServerLoad = async () => ({
  password: await superValidate(passwordSchema.server, { id: "password" }),
  email: await superValidate(emailChangeSchema.server, { id: "email" }),
  logoutAll: await superValidate(logoutAllSchema.server, { id: "logout-all" }),
});

/** Passwords never travel back to the page, whatever the answer. */
function scrub(data: Record<string, unknown>, ...names: string[]) {
  for (const name of names) data[name] = "";
}

export const actions: Actions = {
  password: async ({ request, locals }) => {
    const form = await superValidate(request, passwordSchema.server, { id: "password" });
    const clear = () => scrub(form.data, "old_password", "new_password", "confirm");
    if (!form.valid) {
      clear();
      return fail(400, { form });
    }
    if (locals.session.impersonation()) {
      clear();
      return message(form, { kind: "read-only" }, { status: 403 });
    }
    try {
      const tokens = await changePassword(locals.session.client(ACCOUNT), {
        old_password: form.data.old_password,
        new_password: form.data.new_password,
      });
      // Every other session ended; this tab carries on with the fresh pair (D10, D11).
      await locals.session.storeAccountTokens(tokens);
    } catch (error) {
      clear();
      if (isApiError(error)) {
        if (detailIs(error.detail, DETAIL.wrongCurrentPassword)) {
          return setError(form, "old_password", "wrong");
        }
        if (detailIs(error.detail, DETAIL.samePassword)) {
          return setError(form, "new_password", "same");
        }
        if (error.status === 401) {
          locals.session.endLocally();
          redirect(303, localizeHref("/login"));
        }
      }
      return failed(form, error);
    }
    clear();
    return message(form, { kind: "done" });
  },

  email: async ({ request, locals }) => {
    const form = await superValidate(
      trimmed(await request.formData(), "new_email"),
      emailChangeSchema.server,
      {
        id: "email",
      }
    );
    const clear = () => scrub(form.data, "current_password");
    if (!form.valid) {
      clear();
      return fail(400, { form });
    }
    if (locals.session.impersonation()) {
      clear();
      return message(form, { kind: "read-only" }, { status: 403 });
    }
    try {
      await requestEmailChange(locals.session.client(ACCOUNT), {
        current_password: form.data.current_password,
        new_email: form.data.new_email,
      });
    } catch (error) {
      clear();
      if (isApiError(error)) {
        if (detailIs(error.detail, DETAIL.wrongCurrentPassword)) {
          return setError(form, "current_password", "wrong");
        }
        if (error.status === 401) {
          locals.session.endLocally();
          redirect(303, localizeHref("/login"));
        }
      }
      return failed(form, error);
    }
    clear();
    return message(form, { kind: "sent" });
  },

  logoutAll: async ({ request, locals }) => {
    const form = await superValidate(request, logoutAllSchema.server, { id: "logout-all" });
    if (locals.session.impersonation()) {
      return message(form, { kind: "read-only" }, { status: 403 });
    }
    try {
      await logoutAll(locals.session.client(ACCOUNT));
    } catch (error) {
      // Only a 401 means this session is already over. Any other failure (a 429, no connection)
      // left every token alive, so this one stays and the page says it did not happen (C12, D2).
      if (isApiError(error) && error.status === 401) {
        locals.session.endLocally();
        redirect(303, localizeHref("/login"));
      }
      return failed(form, error);
    }
    locals.session.endLocally();
    redirect(303, localizeHref("/login"));
  },
};
