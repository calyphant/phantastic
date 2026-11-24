import { browser } from "$app/env";
import {
  browserClient,
  getDefaultSchema,
  getSecurityPolicy,
  listMyApiKeys,
  listSupportAccess,
  resolveWorkspace,
  workspace,
  type ApiKeyItem,
  type SupportGrant,
  type WorkspaceDefaultSchemaResponse,
  type WorkspaceResolveResponse,
  type WorkspaceSecurityPolicy,
} from "#lib/api/index.ts";
import type { Seed } from "#lib/features/account/queries.ts";
import { seedFromLoad } from "#lib/features/query/seed.ts";
import { workspaceKeys } from "../keys.ts";

// The settings pages' reads, each on the workspace's own client and key (F3), seeded from load.

type Signal = { signal: AbortSignal };
const seeded = <T>(seed?: Seed<T>) => (seed ? seedFromLoad(seed.data, seed.loadedAt) : {});
const client = (id: string) => browserClient(workspace(id));

export const resolveQuery = (id: string, seed?: Seed<WorkspaceResolveResponse>) => ({
  queryKey: workspaceKeys.resolve(id),
  queryFn: ({ signal }: Signal) => resolveWorkspace(client(id), id, signal),
  ...seeded(seed),
});

export const defaultSchemaQuery = (id: string, seed?: Seed<WorkspaceDefaultSchemaResponse>) => ({
  queryKey: workspaceKeys.defaultSchema(id),
  queryFn: ({ signal }: Signal) => getDefaultSchema(client(id), id, signal),
  ...seeded(seed),
});

export const securityPolicyQuery = (id: string, seed?: Seed<WorkspaceSecurityPolicy>) => ({
  queryKey: workspaceKeys.securityPolicy(id),
  queryFn: ({ signal }: Signal) => getSecurityPolicy(client(id), id, signal),
  ...seeded(seed),
});

/** With a workspace token the list holds this workspace's keys only (users.md). */
export const workspaceApiKeysQuery = (id: string, seed?: Seed<ApiKeyItem[]>) => ({
  queryKey: workspaceKeys.apiKeys(id),
  queryFn: ({ signal }: Signal) => listMyApiKeys(client(id), signal),
  ...seeded(seed),
});

export const supportAccessQuery = (id: string, enabled: boolean, seed?: Seed<SupportGrant[]>) => ({
  queryKey: workspaceKeys.supportAccess(id),
  queryFn: ({ signal }: Signal) => listSupportAccess(client(id), id, signal),
  enabled: browser && enabled,
  ...seeded(seed),
});
