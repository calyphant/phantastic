// src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/+layout.server.ts
import { error, redirect } from "@sveltejs/kit";
import { ApiClient, ConnectionApi } from "#lib/api/index.ts";
import type { LayoutServerLoad } from "./$types";

export const load: LayoutServerLoad = async ({ params, locals, fetch, depends, url }) => {
  depends("app:connection");
  if (!locals.user)
    redirect(302, `/login?redirect=${encodeURIComponent(url.pathname + url.search)}`);

  const client = new ApiClient({
    fetchImpl: fetch,
    getAccessToken: () => locals.accessToken,
  });

  const connectionApi = new ConnectionApi(client);
  const result = await connectionApi.get(params.connectionId);

  if (!result.ok) {
    if (result.meta.status === 404) {
      error(404, "Connection not found or you don't have access.");
    }
    error(500, "Failed to load connection details.");
  }

  const conn = result.data;

  return {
    connection: conn,
    connectionId: params.connectionId,
    workspaceSlug: params.workspaceSlug,
    user: locals.user,
  };
};
