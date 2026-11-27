<script lang="ts">
  import { Toaster } from "#lib/components/ui/sonner/index.ts";
  import { setPanelHost } from "#lib/features/shell/panel.svelte.ts";
  import SlidePanelHost from "#lib/features/shell/SlidePanelHost.svelte";
  import { createGridState, type GridInput, type GridState } from "./grid/grid-state.svelte.ts";
  import TableEditor from "./TableEditor.svelte";

  // The table page without its route: the editor, the docked panel and the toasts.

  let { input, onready }: { input: () => GridInput; onready?: (grid: GridState) => void } =
    $props();
  const host = setPanelHost();
  // svelte-ignore state_referenced_locally (the accessor is read reactively by the state)
  const grid = createGridState(input);
  // svelte-ignore state_referenced_locally (handed over once, on mount)
  onready?.(grid);
</script>

<div class="flex h-[640px] gap-2">
  <div class="min-w-0 flex-1">
    <TableEditor {grid} workspaceId={input().workspaceId} canPing />
  </div>
  <SlidePanelHost {host} />
</div>
<Toaster />
