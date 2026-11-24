import { browser } from "$app/env";
import {
  browserClient,
  listInvites,
  listMembers,
  workspace,
  type PendingInviteItem,
  type WorkspaceMemberItem,
} from "#lib/api/index.ts";
import type { Seed } from "#lib/features/account/queries.ts";
import { seedFromLoad } from "#lib/features/query/seed.ts";
import { workspaceKeys } from "../keys.ts";

// The roster and the open invites, shared by the board's members card and the members page.
// `member_joined`, `member_left` and `member_role_changed` refresh both (invalidation map).

const seeded = <T>(seed?: Seed<T>) => (seed ? seedFromLoad(seed.data, seed.loadedAt) : {});

export const membersQuery = (id: string, seed?: Seed<WorkspaceMemberItem[]>) => ({
  queryKey: workspaceKeys.members(id),
  queryFn: ({ signal }: { signal: AbortSignal }) =>
    listMembers(browserClient(workspace(id)), id, signal),
  ...seeded(seed),
});

export const invitesQuery = (id: string, enabled: boolean, seed?: Seed<PendingInviteItem[]>) => ({
  queryKey: workspaceKeys.invites(id),
  queryFn: ({ signal }: { signal: AbortSignal }) =>
    listInvites(browserClient(workspace(id)), id, signal),
  enabled: browser && enabled,
  ...seeded(seed),
});
