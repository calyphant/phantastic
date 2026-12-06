<script lang="ts">
  import { toast } from "svelte-sonner";
  import {
    browserClient,
    setDisplayColumn,
    tableRefusal,
    workspace,
    type ColumnInfo,
  } from "#lib/api/index.ts";
  import { m } from "#paraglide/messages.js";
  import MaskDialogs from "../masking/MaskDialogs.svelte";
  import { refusalMessage } from "../messages.ts";
  import type { GridState } from "./grid-state.svelte.ts";

  // The column settings stored on the connection, not in the database (Phase 4 tasks 54, 55;
  // D20, D21): the display column, and masking, whose dialogs the Schema page's Security tab
  // shares. One instance per grid; the menus call its functions.

  let { grid, workspaceId }: { grid: GridState; workspaceId: string } = $props();

  let dialogs = $state<MaskDialogs | null>(null);

  export async function setDisplay(column: ColumnInfo) {
    try {
      await setDisplayColumn(browserClient(workspace(workspaceId)), grid.ref, column.name);
      await grid.invalidateStructure();
      toast.success(m.column_display_set({ column: column.name }));
    } catch (error) {
      toast.error(refusalMessage(tableRefusal(error)));
    }
  }

  export function mask(column: ColumnInfo) {
    dialogs?.mask(column.name);
  }

  export function unmask(column: ColumnInfo) {
    dialogs?.unmask(column.name);
  }
</script>

<MaskDialogs
  bind:this={dialogs}
  {workspaceId}
  ref={grid.ref}
  displayColumn={grid.displayColumn}
  keyColumns={grid.pkColumns}
  onchanged={() => grid.invalidateStructure()}
/>
