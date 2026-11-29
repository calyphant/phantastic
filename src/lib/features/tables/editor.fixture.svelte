<script lang="ts">
  import { QueryClientProvider } from "@tanstack/svelte-query";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import Probe from "./editor.probe.svelte";
  import type { GridInput, GridState } from "./grid/grid-state.svelte.ts";

  let { input, onready }: { input: () => GridInput; onready?: (grid: GridState) => void } =
    $props();
  const client = createQueryClient();
</script>

<QueryClientProvider {client}>
  <Probe {input} {onready} />
</QueryClientProvider>
