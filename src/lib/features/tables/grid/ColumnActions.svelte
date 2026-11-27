<script lang="ts">
  import { toast } from "svelte-sonner";
  import {
    browserClient,
    getSensitiveColumns,
    setDisplayColumn,
    setSensitiveColumns,
    tableRefusal,
    workspace,
    type ColumnInfo,
  } from "#lib/api/index.ts";
  import ConfirmDialog from "#lib/components/confirm/ConfirmDialog.svelte";
  import TypedConfirmDialog from "#lib/components/typed-confirm/TypedConfirmDialog.svelte";
  import { m } from "#paraglide/messages.js";
  import { refusalMessage } from "../messages.ts";
  import type { GridState } from "./grid-state.svelte.ts";

  // The column settings stored on the connection, not in the database (Phase 4 tasks 54, 55;
  // D20, D21): the display column, and masking. `PUT /sensitive-columns` replaces the table's
  // whole list, so Mask and Unmask read the list right before sending it with one column added or
  // removed. Masking the display column clears it, which the confirm says first; masking a key
  // column ends editing here, which it says too. Unmasking shows the values to every member, so
  // it takes the typed column name. One instance per grid; the menus call its functions.

  let { grid, workspaceId }: { grid: GridState; workspaceId: string } = $props();

  const client = () => browserClient(workspace(workspaceId));
  const qualified = $derived(`${grid.ref.schema}.${grid.ref.table}`);

  let target = $state<ColumnInfo | null>(null);
  let maskOpen = $state(false);
  let unmaskOpen = $state(false);
  let problem = $state<string | null>(null);

  export async function setDisplay(column: ColumnInfo) {
    try {
      await setDisplayColumn(client(), grid.ref, column.name);
      await grid.invalidateStructure();
      toast.success(m.column_display_set({ column: column.name }));
    } catch (error) {
      toast.error(refusalMessage(tableRefusal(error)));
    }
  }

  export function mask(column: ColumnInfo) {
    target = column;
    problem = null;
    maskOpen = true;
  }

  export function unmask(column: ColumnInfo) {
    target = column;
    problem = null;
    unmaskOpen = true;
  }

  /** Send the table's list as it is now, with `name` added or taken out. */
  async function change(name: string, masked: boolean) {
    problem = null;
    try {
      const current = await getSensitiveColumns(client(), grid.ref.connectionId);
      const list = (current.sensitive_columns[qualified] ?? []).filter((c) => c !== name);
      const answer = await setSensitiveColumns(client(), grid.ref, masked ? [...list, name] : list);
      await grid.invalidateStructure();
      if (!masked) toast.success(m.column_unmasked({ column: name }));
      else if (answer.display_column_cleared) {
        toast.success(m.column_masked_cleared({ column: name }));
      } else toast.success(m.column_masked({ column: name }));
    } catch (error) {
      problem = refusalMessage(tableRefusal(error));
      throw error;
    }
  }

  const maskConsequence = $derived.by(() => {
    if (!target) return "";
    const lines = [m.column_mask_consequence()];
    if (grid.displayColumn === target.name) lines.push(m.column_mask_clears_display());
    if (grid.pkColumns.includes(target.name)) lines.push(m.column_mask_key_ends_editing());
    return lines.join(" ");
  });
</script>

<ConfirmDialog
  bind:open={maskOpen}
  title={m.column_mask_title()}
  target={target?.name ?? ""}
  consequence={maskConsequence}
  confirmLabel={m.column_mask_action()}
  destructive={false}
  onConfirm={() => (target ? change(target.name, true) : undefined)}
>
  {#if problem}<p role="alert" class="text-sm text-destructive">{problem}</p>{/if}
</ConfirmDialog>

<TypedConfirmDialog
  bind:open={unmaskOpen}
  title={m.column_unmask_title()}
  target={target?.name ?? ""}
  expected={target?.name ?? ""}
  consequence={m.column_unmask_consequence()}
  confirmLabel={m.column_unmask_action()}
  onConfirm={() => (target ? change(target.name, false) : undefined)}
>
  {#if problem}<p role="alert" class="text-sm text-destructive">{problem}</p>{/if}
</TypedConfirmDialog>
