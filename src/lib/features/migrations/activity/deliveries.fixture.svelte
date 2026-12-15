<script lang="ts">
  import { QueryClientProvider } from "@tanstack/svelte-query";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import Deliveries from "./Deliveries.svelte";

  // The outbox alone, with a query client. The spec's handlers answer
  // `GET .../notifications` and the retry, cancel and dead-letter routes.

  let { workspaceId, connectionId }: { workspaceId: string; connectionId: string } = $props();
  const client = createQueryClient();
</script>

<QueryClientProvider {client}>
  <Deliveries {workspaceId} {connectionId} />
</QueryClientProvider>
