<script lang="ts">
  import { QueryClientProvider } from "@tanstack/svelte-query";
  import type { ComponentProps } from "svelte";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import { PanelHost, setPanelHost } from "#lib/features/shell/panel.svelte.ts";
  import SlidePanelHost from "#lib/features/shell/SlidePanelHost.svelte";
  import TableStructure from "./TableStructure.svelte";

  // The Schema page's table structure as the route mounts it: the shell's one panel host beside
  // it, where the tabs' editors open, and a query client of its own per render.

  let { structure }: { structure: ComponentProps<typeof TableStructure> } = $props();
  const client = createQueryClient();
  const host = setPanelHost(new PanelHost());
</script>

<QueryClientProvider {client}>
  <div class="flex">
    <main class="min-w-0 flex-1"><TableStructure {...structure} /></main>
    <SlidePanelHost {host} />
  </div>
</QueryClientProvider>
