<script lang="ts">
  import { QueryClientProvider } from "@tanstack/svelte-query";
  import type { ComponentProps } from "svelte";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import { PanelHost, setPanelHost } from "#lib/features/shell/panel.svelte.ts";
  import SlidePanelHost from "#lib/features/shell/SlidePanelHost.svelte";
  import StructurePanel from "./StructurePanel.svelte";

  // The Structure panel in the shell's one panel host, mounted as the table route mounts it, with
  // controls for what the page does around it: open another panel, and leave.

  let { structure }: { structure: ComponentProps<typeof StructurePanel>["structure"] } = $props();
  const client = createQueryClient();
  const host = setPanelHost(new PanelHost());
  let panel = $state<StructurePanel | null>(null);
  let mounted = $state(true);
</script>

{#snippet other()}
  <p>Another panel's body</p>
{/snippet}

<QueryClientProvider {client}>
  <button onclick={() => panel?.open()}>Open structure</button>
  <button onclick={() => panel?.open("indexes")}>Open on indexes</button>
  <button onclick={() => host.open({ id: "other", title: "Another panel", content: other })}
    >Open another</button
  >
  <button onclick={() => panel?.edit("email", "type")}>Change email's type</button>
  <button onclick={() => panel?.edit("email", "index")}>Index email</button>
  <button onclick={() => panel?.edit("missing", "rename")}>Rename a missing column</button>
  <button onclick={() => (mounted = false)}>Leave page</button>
  <output data-testid="showing">{String(panel?.showing() ?? false)}</output>
  {#if mounted}
    <StructurePanel bind:this={panel} {structure} />
  {/if}
  <div class="flex"><SlidePanelHost {host} /></div>
</QueryClientProvider>
