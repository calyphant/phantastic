import { error } from "@sveltejs/kit";
import {
  getBackup,
  getGovernancePolicy,
  getRestoreProposal,
  getRestoreSession,
  getSchemaEpochs,
  isApiError,
  workspace,
} from "#lib/api/index.ts";
import { can, connectionAccess } from "#lib/domain/access/can.ts";
import { settle } from "#lib/features/workspace/settled.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals, params, url, parent }) => {
  const { role, access, connection } = await parent();
  if (
    !can("restore.read", {
      role,
      guest: access === "guest",
      connection: connectionAccess(connection),
    }).allowed
  ) {
    error(403);
  }
  const client = locals.session.client(workspace(params.workspaceId));

  let backup;
  try {
    backup = await getBackup(client, params.connectionId, params.backupId);
  } catch (failure) {
    if (isApiError(failure) && failure.status === 404) error(404);
    throw failure;
  }

  const sessionId = url.searchParams.get("session");
  const [proposal, session, policy, epochs] = await Promise.all([
    settle(() => getRestoreProposal(client, params.connectionId, params.backupId)),
    sessionId ? settle(() => getRestoreSession(client, sessionId)) : Promise.resolve(null),
    settle(() => getGovernancePolicy(client, params.connectionId)),
    settle(() => getSchemaEpochs(client, params.connectionId, "public")),
  ]);

  if (
    session?.ok &&
    (session.data.connection_id !== params.connectionId ||
      session.data.source_backup_id !== params.backupId)
  ) {
    error(404);
  }

  return {
    backup,
    proposal,
    session,
    policy,
    schemaEpoch: epochs.ok ? (epochs.data.schema_epoch ?? null) : null,
  };
};
