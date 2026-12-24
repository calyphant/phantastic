import { getGovernancePolicy, workspace } from "#lib/api/index.ts";
import { settle } from "#lib/features/workspace/settled.ts";
import type { PageServerLoad } from "./$types";

// The connection overview's drift read (Phase 6 task 53, D22): the governance policy, with its
// drift block, for the banner above the cards. A failure settles instead of blanking the page;
// the banner shows nothing without a drift block.
export const load: PageServerLoad = async ({ locals, params }) => {
  const client = locals.session.client(workspace(params.workspaceId));
  const policy = await settle(() => getGovernancePolicy(client, params.connectionId));
  return { policy, policyLoadedAt: Date.now() };
};
