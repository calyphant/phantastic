<script lang="ts">
  import { QueryClientProvider } from "@tanstack/svelte-query";
  import type { Component } from "svelte";
  import type { Mounted } from "#lib/testing/schema-structure.ts";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import { PanelHost, setPanelHost } from "#lib/features/shell/panel.svelte.ts";
  import SlidePanelHost from "#lib/features/shell/SlidePanelHost.svelte";

  // One Schema page view (sequences, types, extensions) as its route mounts it, with the shell's
  // panel host beside it for the view's editors. Specs build the props with `viewOf`, which checks
  // `input` against the view's own props.

  let { view: View, input }: { view: Component<Mounted>; input: Mounted } = $props();
  const client = createQueryClient();
  const host = setPanelHost(new PanelHost());
</script>

<QueryClientProvider {client}>
  <div class="flex">
    <main class="min-w-0 flex-1"><View {...input} /></main>
    <SlidePanelHost {host} />
  </div>
</QueryClientProvider>
