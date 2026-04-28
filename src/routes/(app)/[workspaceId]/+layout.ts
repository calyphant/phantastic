import { apiRequest } from "$lib/utils/api";
import type { LayoutLoad } from "./$types";
import type { WorkspaceSummary } from "$lib/types/auth";
import type { ConnectionsListResponse } from "$lib/types/connections";

export const load: LayoutLoad = async ({ params, fetch, parent }) => {
  const parentData = await parent();
  const token = parentData.session.accessToken;
  const { data } = await apiRequest<{ workspaces: WorkspaceSummary[] }>(
    "/teams/workspaces",
    {
      fetchImpl: fetch,
      token,
    },
  );
  const { data: connectionsData } = await apiRequest<ConnectionsListResponse>(
    "/connections",
    {
      fetchImpl: fetch,
      token,
    },
  );

  const current =
    data.workspaces.find((w) => w.id === params.workspaceId) ?? null;

  return {
    currentWorkspace: current,
    connections: connectionsData.items,
    accessToken: token,
  };
};
