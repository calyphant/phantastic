<script lang="ts">
  import { QueryClientProvider } from "@tanstack/svelte-query";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import Probe from "./policy.probe.svelte";

  let { workspaceId, connectionId }: { workspaceId: string; connectionId: string } = $props();
  const client = createQueryClient();
</script>

<QueryClientProvider {client}>
  <Probe {workspaceId} {connectionId} />
</QueryClientProvider>
