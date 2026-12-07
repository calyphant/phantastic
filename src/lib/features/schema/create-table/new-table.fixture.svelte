<script lang="ts">
  import { QueryClientProvider } from "@tanstack/svelte-query";
  import type { ComponentProps } from "svelte";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import { PanelHost, setPanelHost } from "#lib/features/shell/panel.svelte.ts";
  import SlidePanelHost from "#lib/features/shell/SlidePanelHost.svelte";
  import NewTableButton from "./NewTableButton.svelte";

  // "New table" as the Schema list mounts it, with the shell's panel host beside it.

  let { button }: { button: ComponentProps<typeof NewTableButton> } = $props();
  const client = createQueryClient();
  const host = setPanelHost(new PanelHost());
</script>

<QueryClientProvider {client}>
  <div class="flex">
    <main class="min-w-0 flex-1"><NewTableButton {...button} /></main>
    <SlidePanelHost {host} />
  </div>
</QueryClientProvider>
