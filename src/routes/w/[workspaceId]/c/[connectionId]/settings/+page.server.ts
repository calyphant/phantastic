import { error } from "@sveltejs/kit";
import { getSecurityPolicy, getWorkspaceLimits, workspace } from "#lib/api/index.ts";
import { notAsked, settle } from "#lib/features/workspace/settled.ts";
import type { PageServerLoad } from "./$types";

/**
 * Connection settings (task 31). Members only (a guest has nothing to change here). The plan's
 * limits say whether keep-alive is on offer (D8); the workspace security policy, which only the
 * owner may read, gives the workspace CA for the trust line (D6).
 */
export const load: PageServerLoad = async ({ locals, parent, params }) => {
  const { access, role } = await parent();
  if (access === "guest") error(404);
  const id = params.workspaceId;
  const client = locals.session.client(workspace(id));
  const [limits, policy] = await Promise.all([
    settle(() => getWorkspaceLimits(client, id)),
    role === "owner" ? settle(() => getSecurityPolicy(client, id)) : notAsked<never>(),
  ]);
  return {
    canKeepAlive: limits.ok ? limits.data.limits.can_keep_alive : null,
    tier: limits.ok ? limits.data.tier : null,
    workspaceFingerprint: policy.ok ? (policy.data.ca_bundle_fingerprint ?? null) : null,
  };
};
