// src/routes/(app)/w/[workspaceSlug]/+layout.server.ts
import { redirect, error } from "@sveltejs/kit";
import { ApiClient, TeamsApi } from "#lib/api/index.ts";
import type { LayoutServerLoad } from "./$types";

export const load: LayoutServerLoad = async ({ params, locals, fetch, url }) => {
  // Send expired sessions back to login with a way home — the login page
  // honors ?redirect= and returns the user to this workspace after sign-in.
  const loginHref = `/login?redirect=${encodeURIComponent(url.pathname + url.search)}`;
  if (!locals.user) redirect(302, loginHref);
  if (!locals.accountAccessToken) redirect(302, "/workspaces");

  const client = new ApiClient({
    fetchImpl: fetch,
    getAccessToken: () => locals.accountAccessToken,
  });
  const teamsApi = new TeamsApi(client);
  const result = await teamsApi.listWorkspaces();

  if (!result.ok) {
    // Only auth/scope failures kick back to the picker. Backend 5xx, rate
    // limits, and network failures stay in place as retryable errors —
    // otherwise every transient 500 forces a full workspace re-entry.
    const status = result.meta.status ?? result.error.status ?? 500;
    if (status === 401) redirect(302, loginHref);
    if (status === 403) redirect(302, "/workspaces");
    if (status === 429 || status >= 500) {
      error(503, "Workspace service is temporarily unavailable. Please try again.");
    }
    error(status, result.error.error ?? "Couldn't load workspace.");
  }
  const workspace = (result.data.workspaces ?? []).find(
    (w: { slug: string }) => w.slug === params.workspaceSlug
  );

  if (!workspace) {
    error(404, "Workspace not found or you don't have access.");
  }

  return {
    workspace,
    user: locals.user,
  };
};
