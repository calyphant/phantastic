import { browser } from "$app/env";
import {
  browserClient,
  getAiCredits,
  getStorageSummary,
  getWorkspaceLimits,
  getWorkspaceSummary,
  listAudit,
  listConnections,
  workspace,
  type AiCreditBalanceResponse,
  type AuditPage,
  type ConnectionPage,
  type LimitsResponse,
  type StorageSummaryResponse,
  type WorkspaceSummaryResponse,
} from "#lib/api/index.ts";
import type { Seed } from "#lib/features/account/queries.ts";
import { seedFromLoad } from "#lib/features/query/seed.ts";
import { workspaceKeys } from "../keys.ts";

// The board's reads (task 17): each under its own key so a card loads, fails and retries alone,
// seeded from the page `load` when the server read it (C3), on the workspace's own client (F3).

type Signal = { signal: AbortSignal };
const seeded = <T>(seed?: Seed<T>) => (seed ? seedFromLoad(seed.data, seed.loadedAt) : {});
const client = (id: string) => browserClient(workspace(id));

/** How many connections the board reads to name summary items and count against the plan. */
export const BOARD_CONNECTIONS = 100;
/** How many audit rows the activity card shows. */
export const BOARD_ACTIVITY = 5;

export const summaryQuery = (
  id: string,
  enabled: boolean,
  seed?: Seed<WorkspaceSummaryResponse>
) => ({
  queryKey: workspaceKeys.board(id, "summary"),
  queryFn: ({ signal }: Signal) => getWorkspaceSummary(client(id), signal),
  enabled: browser && enabled,
  ...seeded(seed),
});

export const boardConnectionsQuery = (
  id: string,
  enabled: boolean,
  seed?: Seed<ConnectionPage>
) => ({
  queryKey: workspaceKeys.board(id, "connections"),
  queryFn: ({ signal }: Signal) =>
    listConnections(client(id), { limit: BOARD_CONNECTIONS }, signal),
  enabled: browser && enabled,
  ...seeded(seed),
});

export const activityQuery = (id: string, enabled: boolean, seed?: Seed<AuditPage>) => ({
  queryKey: workspaceKeys.board(id, "activity"),
  queryFn: ({ signal }: Signal) => listAudit(client(id), { limit: BOARD_ACTIVITY }, signal),
  enabled: browser && enabled,
  ...seeded(seed),
});

export const limitsQuery = (id: string, enabled: boolean, seed?: Seed<LimitsResponse>) => ({
  queryKey: workspaceKeys.limits(id),
  queryFn: ({ signal }: Signal) => getWorkspaceLimits(client(id), id, signal),
  enabled: browser && enabled,
  ...seeded(seed),
});

export const aiCreditsQuery = (
  id: string,
  enabled: boolean,
  seed?: Seed<AiCreditBalanceResponse>
) => ({
  queryKey: workspaceKeys.aiCredits(id),
  queryFn: ({ signal }: Signal) => getAiCredits(client(id), id, signal),
  enabled: browser && enabled,
  // A refusal is an answer about the role, not a fault: asking again changes nothing (D13).
  retry: false,
  ...seeded(seed),
});

export const storageQuery = (
  id: string,
  enabled: boolean,
  seed?: Seed<StorageSummaryResponse>
) => ({
  queryKey: workspaceKeys.storage(id),
  queryFn: ({ signal }: Signal) => getStorageSummary(client(id), signal),
  enabled: browser && enabled,
  retry: false,
  ...seeded(seed),
});
