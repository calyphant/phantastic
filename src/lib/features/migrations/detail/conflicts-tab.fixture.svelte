<script lang="ts">
  import { QueryClientProvider } from "@tanstack/svelte-query";
  import type { MigrationResponse } from "#lib/api/index.ts";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import ConflictsTab from "./ConflictsTab.svelte";

  // The Conflicts tab alone, as the detail page holds it.

  let {
    workspaceId,
    connectionId,
    row,
  }: { workspaceId: string; connectionId: string; row: MigrationResponse } = $props();
  const client = createQueryClient();
</script>

<QueryClientProvider {client}>
  <ConflictsTab {workspaceId} {connectionId} {row} />
</QueryClientProvider>
