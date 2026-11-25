import {
  getDefaultSchema,
  getWorkspaceLimits,
  listConnections,
  workspace,
} from "#lib/api/index.ts";
import type { PlanLimitKey } from "#lib/domain/access/actions.ts";
import { can, type AccessContext } from "#lib/domain/access/can.ts";
import { away } from "#lib/server/guards.ts";
import { settle } from "#lib/features/workspace/settled.ts";
import type { PageServerLoad } from "./$types";

/**
 * The new-connection page (task 17). A viewer who may not add one (a guest, or a workspace at its
 * plan's connection limit) goes back to the list with a notice. The form is prefilled with the
 * workspace's default schema (D19) and told whether the plan has keep-alive (D8).
 */
export const load: PageServerLoad = async ({ locals, parent, params, cookies }) => {
  const { access, role } = await parent();
  const id = params.workspaceId;
  const list = `/w/${id}/connections`;
  const guest = access === "guest";
  if (guest || !can("connections.create", { role, guest }).allowed) {
    away(cookies, list, "connection_create_refused");
  }
  const client = locals.session.client(workspace(id));
  const [limits, first, schema] = await Promise.all([
    settle(() => getWorkspaceLimits(client, id)),
    settle(() => listConnections(client, { limit: 1, offset: 0 })),
    settle(() => getDefaultSchema(client, id)),
  ]);
  // The limit is checked against `total`, never a page's length; unknown limits do not block.
  const cap = limits.ok ? limits.data.limits.connections : null;
  const reached = new Set<PlanLimitKey>(
    cap !== null && first.ok && first.data.total >= cap ? ["connections"] : []
  );
  const ctx: AccessContext = { role, guest, limitsReached: reached };
  if (!can("connections.create", ctx).allowed) away(cookies, list, "connection_limit_reached");
  return {
    owner: can("connections.ca_bundle", ctx).allowed,
    defaultSchema: (schema.ok ? schema.data.default_schema : null) ?? "public",
    canKeepAlive: limits.ok ? limits.data.limits.can_keep_alive : null,
    tier: limits.ok ? limits.data.tier : null,
  };
};
