<script lang="ts">
  import { QueryClientProvider } from "@tanstack/svelte-query";
  import type { TableListResponse } from "#lib/api/index.ts";
  import * as Tooltip from "#lib/components/ui/tooltip/index.ts";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import type { RouteId } from "#lib/features/shell/routes.ts";
  import SchemaList from "./SchemaList.svelte";

  let {
    workspaceId,
    connectionId,
    schema,
    seed = null,
    pages,
  }: {
    workspaceId: string;
    connectionId: string;
    schema: string;
    seed?: { data: TableListResponse; loadedAt: number } | null;
    pages?: ReadonlySet<RouteId>;
  } = $props();
  const client = createQueryClient();
</script>

<Tooltip.Provider delayDuration={0}>
  <QueryClientProvider {client}>
    <SchemaList {workspaceId} {connectionId} {schema} {seed} {pages} />
  </QueryClientProvider>
</Tooltip.Provider>
