import { error } from "@sveltejs/kit";
import { getStorageConfig, getStorageSummary, workspace } from "#lib/api/index.ts";
import { can } from "#lib/domain/access/can.ts";
import { settle } from "#lib/features/workspace/settled.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals, params, parent }) => {
  const { role, access } = await parent();
  if (!can("backups.admin", { role, guest: access === "guest" }).allowed) {
    error(403);
  }
  const client = locals.session.client(workspace(params.workspaceId));
  const [storage, summary] = await Promise.all([
    settle(() => getStorageConfig(client)),
    settle(() => getStorageSummary(client)),
  ]);
  return {
    storage,
    summary,
    loadedAt: Date.now(),
  };
};
