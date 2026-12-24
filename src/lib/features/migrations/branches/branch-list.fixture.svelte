<script lang="ts">
  import type { MigrationSeriesTreeResponse } from "#lib/api/index.ts";
  import BranchList from "./BranchList.svelte";

  // The list alone, recording the selected branch.

  let { tree }: { tree: MigrationSeriesTreeResponse } = $props();
  let selected = $state<string | null>(null);
</script>

<BranchList {tree} selectedId={selected} onSelect={(id) => (selected = id)} />
<p data-testid="list-selected">{selected ?? "none"}</p>
