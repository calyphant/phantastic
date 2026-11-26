<script lang="ts">
  import { QueryClientProvider } from "@tanstack/svelte-query";
  import type { DataTableListResponse } from "#lib/api/index.ts";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import TableList from "./TableList.svelte";

  let {
    workspaceId,
    connectionId,
    schema,
    seed = null,
  }: {
    workspaceId: string;
    connectionId: string;
    schema: string;
    seed?: { data: DataTableListResponse; loadedAt: number } | null;
  } = $props();
  const client = createQueryClient();
</script>

<QueryClientProvider {client}>
  <TableList {workspaceId} {connectionId} {schema} {seed} />
</QueryClientProvider>
