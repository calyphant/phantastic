import { fail, redirect } from "@sveltejs/kit";
import type { Actions } from "./$types";
import { apiRequest } from "$lib/utils/api";
import type { TokenPair } from "$lib/types/auth";

export const actions: Actions = {
  default: async ({ request, cookies, fetch }) => {
    const formData = await request.formData();
    const email = String(formData.get("email") ?? "");
    const password = String(formData.get("password") ?? "");

    try {
      const { data } = await apiRequest<TokenPair>("/auth/login", {
        method: "POST",
        fetchImpl: fetch,
        body: { email, password },
      });
      cookies.set("caly_access", data.access_token, { path: "/" });
      cookies.set("caly_refresh", data.refresh_token, { path: "/" });
    } catch {
      return fail(401, { invalid: true });
    }

    throw redirect(303, "/workspaces");
  },
};
