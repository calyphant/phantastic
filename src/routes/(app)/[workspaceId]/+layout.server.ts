import type { ServerLoadEvent } from '@sveltejs/kit';
import { redirect } from '@sveltejs/kit';
import * as teams from '$lib/api/teams';
import * as connections from '$lib/api/connections';
import type { WorkspaceSummary } from '$lib/api/types';

/**
 * Workspace layout guard:
 * 1. Validates the user is a member of this workspace.
 * 2. Fetches the workspace's connections list.
 * 3. Passes workspace context + connections down to all child routes.
 */
export const load = async ({ params, parent, fetch }: ServerLoadEvent) => {
  const { user, accessToken, workspaces } = await parent();
  const workspaceId = params.workspaceId as string;

  // ── 1. Resolve workspace membership ────────────────────────────────────
  // workspaces comes from the parent layout — could be WorkspacesResponse or raw array
  const workspaceList: WorkspaceSummary[] =
    Array.isArray(workspaces) ? workspaces :
    ('workspaces' in workspaces ? workspaces.workspaces : []);

  const workspace = workspaceList.find((w) => w.id === workspaceId);

  if (!workspace) {
    redirect(303, '/workspaces');
  }

  // ── 2. Fetch connections ──────────────────────────────────────────────
  const connectionsResult = await connections.listConnections(
    { token: accessToken, fetchImpl: fetch },
  );

  // ── 3. Fetch members (for overview + members page) ────────────────────
  const membersResult = await teams.listMembers(workspaceId, {
    token: accessToken,
    fetchImpl: fetch,
  });

  return {
    user,
    workspace,
    connections: connectionsResult.ok ? connectionsResult.data.items : [],
    connectionsTotal: connectionsResult.ok ? connectionsResult.data.total : 0,
    members: membersResult.ok ? membersResult.data.members : [],
  };
};
