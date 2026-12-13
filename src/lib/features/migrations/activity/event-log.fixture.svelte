<script lang="ts">
  import { QueryClientProvider } from "@tanstack/svelte-query";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import EventLog from "./EventLog.svelte";

  // The event log alone, with a query client. The spec's handlers answer `GET .../events`.

  let { workspaceId, connectionId }: { workspaceId: string; connectionId: string } = $props();
  const client = createQueryClient();
</script>

<QueryClientProvider {client}>
  <EventLog {workspaceId} {connectionId} />
</QueryClientProvider>
