import { error } from "@sveltejs/kit";
import {
  getBackupSchedule,
  getStorageConfig,
  listBackups,
  listRestoreSessions,
  workspace,
} from "#lib/api/index.ts";
import { can, connectionAccess } from "#lib/domain/access/can.ts";
import { notAsked, settle } from "#lib/features/workspace/settled.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals, params, parent }) => {
  const { role, access, tier, connection } = await parent();
  const ctx = { role, guest: access === "guest" };
  if (!can("backups.read", ctx).allowed) {
    error(403);
  }

  const client = locals.session.client(workspace(params.workspaceId));
  const isAdmin = can("backups.admin", ctx).allowed;
  const canReadRestore = can("restore.read", {
    role,
    guest: access === "guest",
    connection: connectionAccess(connection),
  }).allowed;

  const [backups, sessions, schedule, storage] = await Promise.all([
    settle(() => listBackups(client, params.connectionId, { limit: 50, offset: 0 })),
    canReadRestore
      ? settle(() => listRestoreSessions(client, params.connectionId))
      : Promise.resolve(notAsked<Awaited<ReturnType<typeof listRestoreSessions>>>()),
    tier && tier !== "explorer"
      ? settle(() => getBackupSchedule(client, params.connectionId))
      : Promise.resolve(notAsked<Awaited<ReturnType<typeof getBackupSchedule>>>()),
    isAdmin
      ? settle(() => getStorageConfig(client))
      : Promise.resolve(notAsked<Awaited<ReturnType<typeof getStorageConfig>>>()),
  ]);

  return {
    backups,
    sessions,
    schedule,
    storage,
    loadedAt: Date.now(),
  };
};
