<script lang="ts">
  import { createRowsWindow, type RowsWindow, type WindowInput } from "./rows-window.svelte.ts";

  let { input, onready }: { input: () => WindowInput; onready: (window: RowsWindow) => void } =
    $props();
  // svelte-ignore state_referenced_locally (the accessor is read reactively by the window itself)
  const window = createRowsWindow(input);
  // svelte-ignore state_referenced_locally (handed over once, on mount)
  onready(window);
</script>

<output data-testid="total">{window.total ?? "none"}</output>
<output data-testid="first">{window.rowAt(0)?.row.id ?? "none"}</output>
