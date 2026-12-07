import { listUserTypes, workspace } from "#lib/api/index.ts";
import { settle } from "#lib/features/workspace/settled.ts";
import type { PageServerLoad } from "./$types";

/** One schema's user-defined types (Phase 5 task 72), settled so an asleep database renders its state. */
export const load: PageServerLoad = async ({ locals, params }) => {
  const client = locals.session.client(workspace(params.workspaceId));
  const types = await settle(() => listUserTypes(client, params.connectionId, params.schema));
  return { types, loadedAt: Date.now() };
};
