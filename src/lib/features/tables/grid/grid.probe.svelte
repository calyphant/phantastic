<script lang="ts">
  import Grid from "./Grid.svelte";
  import { createGridState, type GridInput, type GridState } from "./grid-state.svelte.ts";

  let {
    input,
    canPing = true,
    onready,
  }: { input: () => GridInput; canPing?: boolean; onready?: (grid: GridState) => void } = $props();
  // svelte-ignore state_referenced_locally (the accessor is read reactively by the state)
  const grid = createGridState(input);
  // svelte-ignore state_referenced_locally (handed over once, on mount)
  onready?.(grid);
</script>

<Grid {grid} workspaceId={input().workspaceId} {canPing} height="24rem" />
