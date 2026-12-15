import { error } from "@sveltejs/kit";
import { getGovernancePolicy, workspace } from "#lib/api/index.ts";
import { settle } from "#lib/features/workspace/settled.ts";
import type { LayoutServerLoad } from "./$types";

// The Migrations section's guard and its one shared read (Phase 6 tasks 3 and 20, D1, D2).
// Viewers and share-link guests of this workspace read every viewer page; the editor page
// `/migrations/new` answers 404 to a guest, as the editor pages of earlier phases do. An id that
// cannot be a migration or a promotion run answers 404, so the fixed segments (`new`, `revert`,
// `branches`, ...) can never be read as one. The policy, with its effective rules and drift block,
// is read once here for the whole section.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EDITOR_PAGES = new Set(["/w/[workspaceId]/c/[connectionId]/migrations/new"]);

export const load: LayoutServerLoad = async ({ locals, params, parent, route }) => {
  const { access } = await parent();
  if (access === "guest" && route.id !== null && EDITOR_PAGES.has(route.id)) error(404);
  const ids = params as Partial<Record<"migrationId" | "runId", string>>;
  for (const id of [ids.migrationId, ids.runId]) {
    if (id !== undefined && !UUID.test(id)) error(404);
  }
  const client = locals.session.client(workspace(params.workspaceId));
  const policy = await settle(() => getGovernancePolicy(client, params.connectionId));
  return { policy, policyLoadedAt: Date.now() };
};
