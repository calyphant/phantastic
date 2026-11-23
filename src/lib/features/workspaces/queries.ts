import {
  ACCOUNT,
  browserClient,
  getWorkspaceSlots,
  listWorkspaces,
  type WorkspaceSummary,
} from "#lib/api/index.ts";
import type { Seed } from "#lib/features/account/queries.ts";
import { seedFromLoad } from "#lib/features/query/seed.ts";
import { workspacesKeys } from "./keys.ts";

export const workspacesQuery = (seed?: Seed<WorkspaceSummary[]>) => ({
  queryKey: workspacesKeys.list(),
  queryFn: ({ signal }: { signal: AbortSignal }) => listWorkspaces(browserClient(ACCOUNT), signal),
  ...(seed ? seedFromLoad(seed.data, seed.loadedAt) : {}),
});

/** Read when the new-workspace dialog opens, and never cached as fresh: another tab may spend one. */
export const slotsQuery = (enabled: boolean) => ({
  queryKey: workspacesKeys.slots(),
  queryFn: ({ signal }: { signal: AbortSignal }) =>
    getWorkspaceSlots(browserClient(ACCOUNT), signal),
  enabled,
  staleTime: 0,
});
