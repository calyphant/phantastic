import { error } from "@sveltejs/kit";
import { listMyApiKeys, workspace } from "#lib/api/index.ts";
import { can } from "#lib/domain/access/can.ts";
import { settle } from "#lib/features/workspace/settled.ts";
import type { PageServerLoad } from "./$types";

/** This workspace's keys of the signed-in person (task 43): the workspace token scopes the list. */
export const load: PageServerLoad = async ({ locals, params, parent }) => {
  const { role, impersonating } = await parent();
  if (!can("workspace.api_keys", { role }).allowed) error(404);
  const keys = await settle(() =>
    listMyApiKeys(locals.session.client(workspace(params.workspaceId)))
  );
  return { keys, impersonating, loadedAt: Date.now() };
};
