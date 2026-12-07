import { listSequences, workspace } from "#lib/api/index.ts";
import { settle } from "#lib/features/workspace/settled.ts";
import type { PageServerLoad } from "./$types";

/** One schema's sequences (Phase 5 task 69), settled so an asleep database renders its state. */
export const load: PageServerLoad = async ({ locals, params }) => {
  const client = locals.session.client(workspace(params.workspaceId));
  const sequences = await settle(() => listSequences(client, params.connectionId, params.schema));
  return { sequences, loadedAt: Date.now() };
};
