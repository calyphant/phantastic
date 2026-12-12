<script lang="ts">
  import { QueryClientProvider } from "@tanstack/svelte-query";
  import type {
    GovernancePolicyResponse,
    MigrationSeriesResponse,
    MigrationSeriesTreeResponse,
    WorkspaceRole,
  } from "#lib/api/index.ts";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import BranchPanel from "./BranchPanel.svelte";

  // One branch's panel alone, with a query client.

  let {
    workspaceId,
    connectionId,
    series,
    tree,
    role,
    policy,
  }: {
    workspaceId: string;
    connectionId: string;
    series: MigrationSeriesResponse;
    tree: MigrationSeriesTreeResponse;
    role: WorkspaceRole | null;
    policy: GovernancePolicyResponse | null | undefined;
  } = $props();
  const client = createQueryClient();
</script>

<QueryClientProvider {client}>
  <BranchPanel {workspaceId} {connectionId} {series} {tree} {role} {policy} />
</QueryClientProvider>
