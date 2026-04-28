import type { PageLoad } from "./$types";
import { apiRequest } from "$lib/utils/api";
import type { WorkspaceSummary } from "$lib/types/auth";

export const load: PageLoad = async ({ fetch, parent }) => {
  const parentData = await parent();
  const token = parentData.session.accessToken;
  const { data } = await apiRequest<{ workspaces: WorkspaceSummary[] }>(
    "/teams/workspaces",
    {
      fetchImpl: fetch,
      token,
    },
  );

  return {
    workspaces: data.workspaces,
  };
};
