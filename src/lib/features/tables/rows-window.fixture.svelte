<script lang="ts">
  import { QueryClientProvider, type QueryClient } from "@tanstack/svelte-query";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import RowsWindowProbe from "./rows-window.probe.svelte";
  import type { RowsWindow, WindowInput } from "./rows-window.svelte.ts";

  let {
    input,
    onready,
  }: {
    input: () => WindowInput;
    onready: (window: RowsWindow, client: QueryClient) => void;
  } = $props();
  const client = createQueryClient();
</script>

<QueryClientProvider {client}>
  <RowsWindowProbe {input} onready={(window) => onready(window, client)} />
</QueryClientProvider>
