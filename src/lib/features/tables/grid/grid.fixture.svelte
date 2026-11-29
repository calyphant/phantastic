<script lang="ts">
  import { QueryClientProvider } from "@tanstack/svelte-query";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import Probe from "./grid.probe.svelte";
  import type { GridInput, GridState } from "./grid-state.svelte.ts";

  let {
    input,
    canPing = true,
    onready,
  }: { input: () => GridInput; canPing?: boolean; onready?: (grid: GridState) => void } = $props();
  const client = createQueryClient();
</script>

<QueryClientProvider {client}>
  <Probe {input} {canPing} {onready} />
</QueryClientProvider>
