import { error } from "@sveltejs/kit";
import {
  getMonitoringHealthReport,
  getMonitoringHistory,
  getMonitoringOverview,
  workspace,
} from "#lib/api/index.ts";
import { can } from "#lib/domain/access/can.ts";
import { settle } from "#lib/features/workspace/settled.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals, params, parent }) => {
  const { role, access, tier } = await parent();
  if (!can("monitoring.read", { role, guest: access === "guest" }).allowed) {
    error(403);
  }
  const client = locals.session.client(workspace(params.workspaceId));

  // Avoid pre-calling Business-gated health routes when workspace tier is below business.
  const canReadBusiness = tier === "business" || tier === "enterprise" || tier === null;
  const [overview, health, history] = await Promise.all([
    settle(() => getMonitoringOverview(client, params.connectionId)),
    canReadBusiness
      ? settle(() => getMonitoringHealthReport(client, params.connectionId))
      : Promise.resolve({ ok: false as const, status: 403 }),
    canReadBusiness
      ? settle(() => getMonitoringHistory(client, params.connectionId, { hours: 24 }))
      : Promise.resolve({ ok: false as const, status: 403 }),
  ]);

  return {
    overview,
    health,
    history,
    loadedAt: Date.now(),
  };
};
