<script lang="ts">
  import { createSaveRow, type SaveContext, type SaveRow } from "./save-row.svelte.ts";

  let { saveContext, onready }: { saveContext: SaveContext; onready: (saver: SaveRow) => void } =
    $props();
  const saver = createSaveRow(() => saveContext);
  // svelte-ignore state_referenced_locally (handed over once, on mount)
  onready(saver);
</script>
