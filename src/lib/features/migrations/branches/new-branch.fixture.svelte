<script lang="ts">
  import { QueryClientProvider } from "@tanstack/svelte-query";
  import type { GovernancePolicyResponse, MigrationSeriesTreeResponse } from "#lib/api/index.ts";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import NewBranchDialog from "./NewBranchDialog.svelte";

  // The new-branch dialog alone, with a query client, recording the branch it creates.

  let {
    workspaceId,
    connectionId,
    tree,
    role,
    policy,
  }: {
    workspaceId: string;
    connectionId: string;
    tree: MigrationSeriesTreeResponse;
    role: "owner" | "admin" | "editor" | "viewer";
    policy: GovernancePolicyResponse;
  } = $props();
  let created = $state<string | null>(null);
  const client = createQueryClient();
</script>

<QueryClientProvider {client}>
  <NewBranchDialog
    {workspaceId}
    {connectionId}
    {tree}
    {role}
    {policy}
    onCreated={(branch) => (created = branch.id)}
  />
</QueryClientProvider>
<p data-testid="new-branch-created">{created ?? "none"}</p>
