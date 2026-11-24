import {
  getDefaultSchema,
  getWorkspaceLimits,
  resolveWorkspace,
  workspace,
} from "#lib/api/index.ts";
import { settle } from "#lib/features/workspace/settled.ts";
import type { PageServerLoad } from "./$types";

/** Name, subdomain, default schema, leave and delete (tasks 36 to 40). */
export const load: PageServerLoad = async ({ locals, params }) => {
  const id = params.workspaceId;
  const client = locals.session.client(workspace(id));
  const [resolved, defaultSchema, limits] = await Promise.all([
    settle(() => resolveWorkspace(client, id)),
    settle(() => getDefaultSchema(client, id)),
    settle(() => getWorkspaceLimits(client, id)),
  ]);
  return { resolved, defaultSchema, limits, loadedAt: Date.now() };
};
