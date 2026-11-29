<script lang="ts">
  import { QueryClientProvider, type QueryClient } from "@tanstack/svelte-query";
  import type { TableRef } from "#lib/api/index.ts";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import Probe from "./presence.probe.svelte";

  let {
    workspaceId,
    ref,
    userId,
    keys,
    onclient,
  }: {
    workspaceId: string;
    ref: TableRef;
    userId: string | null;
    keys: (string | null)[];
    onclient: (client: QueryClient) => void;
  } = $props();
  const client = createQueryClient();
  // svelte-ignore state_referenced_locally (handed over once)
  onclient(client);
</script>

<QueryClientProvider {client}>
  <Probe {workspaceId} {ref} {userId} {keys} />
</QueryClientProvider>
