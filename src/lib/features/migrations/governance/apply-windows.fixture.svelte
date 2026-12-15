<script lang="ts">
  import { QueryClientProvider } from "@tanstack/svelte-query";
  import type { WorkspaceRole } from "#lib/api/index.ts";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import ApplyWindows from "./ApplyWindows.svelte";

  // Apply windows alone, as the Governance page holds them, with a query client.

  let {
    workspaceId,
    connectionId,
    role,
  }: {
    workspaceId: string;
    connectionId: string;
    role: WorkspaceRole;
  } = $props();
  const client = createQueryClient();
</script>

<QueryClientProvider {client}>
  <ApplyWindows {workspaceId} {connectionId} {role} />
</QueryClientProvider>
