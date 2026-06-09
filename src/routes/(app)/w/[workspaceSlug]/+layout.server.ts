// src/routes/(app)/w/[workspaceSlug]/+layout.server.ts
import { redirect, error } from "@sveltejs/kit";
import { ApiClient, TeamsApi } from "$lib/api";
import type { LayoutServerLoad } from "./$types";

export const load: LayoutServerLoad = async ({ params, locals, fetch }) => {
  if (!locals.user) redirect(302, "/login");

  const client = new ApiClient({
    baseUrl: "/api/v1",
    fetchImpl: fetch,
    getAccessToken: () => locals.accountAccessToken,
  });
  const teamsApi = new TeamsApi(client);
  const result = await teamsApi.listWorkspaces(locals.accountAccessToken);

  if (!result.ok) redirect(302, "/workspaces");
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
