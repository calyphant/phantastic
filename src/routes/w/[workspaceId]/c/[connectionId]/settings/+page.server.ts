import { error } from "@sveltejs/kit";
import { getSecurityPolicy, workspace } from "#lib/api/index.ts";
import { can } from "#lib/domain/access/can.ts";
import { notAsked, settle } from "#lib/features/workspace/settled.ts";
import type { PageServerLoad } from "./$types";

/**
 * Connection settings (task 31). Members only (a guest has nothing to change here). The plan's
 * limits come from the connection layout; the workspace security policy, which only the owner may
 * read, gives the workspace CA for the trust line (D6).
 */
export const load: PageServerLoad = async ({ locals, parent, params }) => {
  const { access, role } = await parent();
  if (access === "guest") error(404);
  const id = params.workspaceId;
  const client = locals.session.client(workspace(id));
  const policy = can("connections.ca_bundle", { role }).allowed
    ? await settle(() => getSecurityPolicy(client, id))
    : notAsked<never>();
  return {
    workspaceFingerprint: policy.ok ? (policy.data.ca_bundle_fingerprint ?? null) : null,
  };
};
