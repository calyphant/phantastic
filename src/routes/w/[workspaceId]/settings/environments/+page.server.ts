import { listConnections, listEnvironments, workspace } from "#lib/api/index.ts";
import { settle } from "#lib/features/workspace/settled.ts";
import type { PageServerLoad } from "./$types";

/** The environments list and the connections a new one can name (task 64, D28). */
export const load: PageServerLoad = async ({ locals, params }) => {
  const id = params.workspaceId;
  const client = locals.session.client(workspace(id));
  const [environments, connections] = await Promise.all([
    settle(() => listEnvironments(client)),
    settle(() => listConnections(client, { limit: 100 })),
  ]);
  return { environments, connections, loadedAt: Date.now() };
};
