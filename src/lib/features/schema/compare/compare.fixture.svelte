<script lang="ts">
  import { QueryClientProvider } from "@tanstack/svelte-query";
  import type { ConnectionResponse } from "#lib/api/index.ts";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import Compare from "./Compare.svelte";

  let {
    workspaceId,
    connection,
    role,
  }: { workspaceId: string; connection: ConnectionResponse; role: string } = $props();
  const client = createQueryClient();
</script>

<QueryClientProvider {client}>
  <Compare {workspaceId} {connection} {role} guest={false} impersonating={false} schema="public" />
</QueryClientProvider>
