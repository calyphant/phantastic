<script lang="ts">
  import { QueryClientProvider } from "@tanstack/svelte-query";
  import { Toaster } from "#lib/components/ui/sonner/index.ts";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import Diagnostics from "./Diagnostics.svelte";
  import ForceLog from "./ForceLog.svelte";

  // The force-apply log above the diagnostics, as the Governance page holds them, with a query
  // client and the toaster.

  let {
    workspaceId,
    connectionId,
  }: {
    workspaceId: string;
    connectionId: string;
  } = $props();
  const client = createQueryClient();
</script>

<QueryClientProvider {client}>
  <ForceLog {workspaceId} {connectionId} />
  <Diagnostics {workspaceId} {connectionId} />
  <Toaster />
</QueryClientProvider>
