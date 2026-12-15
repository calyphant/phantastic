<script lang="ts">
  import type { BranchGraph } from "#lib/domain/migrations/branches.ts";
  import BranchCanvas from "./BranchCanvas.svelte";

  // The canvas alone, with a graph the spec builds, recording the selected branch.

  let { graph }: { graph: BranchGraph } = $props();
  let selected = $state<string | null>(null);
</script>

<BranchCanvas {graph} onSelect={(id) => (selected = id)} />
<p data-testid="canvas-selected">{selected ?? "none"}</p>
