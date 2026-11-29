<script lang="ts">
  import type { TableRef } from "#lib/api/index.ts";
  import { createRowLock, type RowLock } from "./row-lock.svelte.ts";

  let {
    workspaceId,
    tableRef,
    onready,
  }: { workspaceId: string; tableRef: TableRef; onready: (lock: RowLock) => void } = $props();
  const lock = createRowLock(() => ({ workspaceId, ref: tableRef }));
  // svelte-ignore state_referenced_locally (handed over once, on mount)
  onready(lock);
</script>

<output data-testid="lock-state">{lock.state.kind}</output>
