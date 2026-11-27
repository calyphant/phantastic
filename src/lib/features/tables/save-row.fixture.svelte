<script lang="ts">
  import { QueryClientProvider } from "@tanstack/svelte-query";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import Probe from "./save-row.probe.svelte";
  import type { SaveContext, SaveRow } from "./save-row.svelte.ts";

  let { saveContext, onready }: { saveContext: SaveContext; onready: (saver: SaveRow) => void } =
    $props();
  const client = createQueryClient();
</script>

<QueryClientProvider {client}>
  <Probe {saveContext} {onready} />
</QueryClientProvider>
