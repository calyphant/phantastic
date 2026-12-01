import { getDefaultSchema, listExtensions, workspace } from "#lib/api/index.ts";
import { settle } from "#lib/features/workspace/settled.ts";
import type { PageServerLoad } from "./$types";

/**
 * The connection's extensions (Phase 5 task 81, D1, D30), beside Schema since they are
 * database-wide. An extension installs into the workspace's default schema, else `public`.
 */
export const load: PageServerLoad = async ({ locals, params }) => {
  const client = locals.session.client(workspace(params.workspaceId));
  const [extensions, defaults] = await Promise.all([
    settle(() => listExtensions(client, params.connectionId)),
    settle(() => getDefaultSchema(client, params.workspaceId)),
  ]);
  return {
    extensions,
    installSchema: (defaults.ok ? defaults.data.default_schema : null) ?? "public",
    loadedAt: Date.now(),
  };
};
