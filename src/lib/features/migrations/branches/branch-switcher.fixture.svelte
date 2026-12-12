<script lang="ts">
  import { QueryClientProvider } from "@tanstack/svelte-query";
  import type { GovernancePolicyResponse, WorkspaceRole } from "#lib/api/index.ts";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import BranchSwitcher from "./BranchSwitcher.svelte";

  // The switcher alone, as the migrations layout and the Schema header hold it, with a query
  // client. `count: 2` mounts it twice, as the two headers do, to prove one tree read serves both.

  let {
    workspaceId,
    connectionId,
    role,
    policy,
    count = 1,
  }: {
    workspaceId: string;
    connectionId: string;
    role: WorkspaceRole;
    policy: GovernancePolicyResponse | null | undefined;
    count?: 1 | 2;
  } = $props();
  const client = createQueryClient();
</script>

<QueryClientProvider {client}>
  <BranchSwitcher {workspaceId} {connectionId} {role} {policy} />
  {#if count === 2}
    <BranchSwitcher {workspaceId} {connectionId} {role} {policy} />
  {/if}
</QueryClientProvider>
