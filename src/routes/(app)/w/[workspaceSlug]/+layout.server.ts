// src/routes/(app)/w/[workspaceSlug]/+layout.server.ts
import { redirect, error } from "@sveltejs/kit";
import { ApiClient, TeamsApi } from "$lib/api";
import type { LayoutServerLoad } from "./$types";

export const load: LayoutServerLoad = async ({ params, locals, fetch }) => {
  if (!locals.user) redirect(302, "/login");
  if (!locals.accountAccessToken) redirect(302, "/workspaces");

  const client = new ApiClient({
    fetchImpl: fetch,
    getAccessToken: () => locals.accountAccessToken,
  });
  const teamsApi = new TeamsApi(client);
  const result = await teamsApi.listWorkspaces();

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
