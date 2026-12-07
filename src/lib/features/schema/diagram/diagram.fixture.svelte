<script lang="ts">
  import { QueryClientProvider } from "@tanstack/svelte-query";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import SchemaDiagram from "./SchemaDiagram.svelte";

  let {
    workspaceId,
    connectionId,
    order,
    createWorker,
  }: {
    workspaceId: string;
    connectionId: string;
    order: string[];
    createWorker?: () => Worker;
  } = $props();
  const client = createQueryClient();
</script>

<QueryClientProvider {client}>
  <SchemaDiagram
    {workspaceId}
    {connectionId}
    schema="public"
    {order}
    hrefOf={(name) => `/tables/${name}`}
    {createWorker}
  />
</QueryClientProvider>
