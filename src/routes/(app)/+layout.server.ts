import { redirect } from "@sveltejs/kit";
import type { LayoutServerLoad } from "./$types";

export const load: LayoutServerLoad = async ({ locals, fetch }) => {
  if (!locals.accessToken) {
    throw redirect(303, "/login");
  }

  let user = locals.user;
  if (!user) {
    const response = await fetch("/api/v1/users/me", {
      headers: { authorization: `Bearer ${locals.accessToken}` },
    });
    if (response.ok) {
      user = await response.json();
    }
  }

  return {
    session: {
      accessToken: locals.accessToken,
      user,
    },
  };
};
