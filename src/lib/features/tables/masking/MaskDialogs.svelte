<script lang="ts">
  import { toast } from "svelte-sonner";
  import {
    browserClient,
    getSensitiveColumns,
    setSensitiveColumns,
    tableRefusal,
    workspace,
    type TableRef,
  } from "#lib/api/index.ts";
  import ConfirmDialog from "#lib/components/confirm/ConfirmDialog.svelte";
  import TypedConfirmDialog from "#lib/components/typed-confirm/TypedConfirmDialog.svelte";
  import { m } from "#paraglide/messages.js";
  import { refusalMessage } from "../messages.ts";

  // Mask and Unmask a column (Phase 4 tasks 54 and 55, D20 and D21), for the grid's column menu
  // and the Schema page's Security tab (Phase 5 D20). `PUT /sensitive-columns` replaces the
  // table's whole list, so each change reads the list right before sending it with one column
  // added or taken out. Masking the display column clears it, which the confirm says first;
  // masking a key column ends editing in the grid, which it says too. Unmasking shows the values
  // to every member, so it takes the typed column name. The caller refreshes what it shows.

  let {
    workspaceId,
    ref,
    displayColumn,
    keyColumns,
    onchanged,
  }: {
    workspaceId: string;
    ref: TableRef;
    /** The table's display column, when known, for the confirm's warning. */
    displayColumn: string | null;
    keyColumns: readonly string[];
    onchanged: () => Promise<unknown>;
  } = $props();

  const client = () => browserClient(workspace(workspaceId));
  const qualified = $derived(`${ref.schema}.${ref.table}`);

  let target = $state<string | null>(null);
  let maskOpen = $state(false);
  let unmaskOpen = $state(false);
  let problem = $state<string | null>(null);

  export function mask(column: string) {
    target = column;
    problem = null;
    maskOpen = true;
  }

  export function unmask(column: string) {
    target = column;
    problem = null;
    unmaskOpen = true;
  }

  /** Send the table's list as it is now, with `name` added or taken out. */
  async function change(name: string, masked: boolean) {
    problem = null;
    try {
      const current = await getSensitiveColumns(client(), ref.connectionId);
      const list = (current.sensitive_columns[qualified] ?? []).filter((c) => c !== name);
      const answer = await setSensitiveColumns(client(), ref, masked ? [...list, name] : list);
      await onchanged();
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
    if (displayColumn === target) lines.push(m.column_mask_clears_display());
    if (keyColumns.includes(target)) lines.push(m.column_mask_key_ends_editing());
    return lines.join(" ");
  });
</script>

<ConfirmDialog
  bind:open={maskOpen}
  title={m.column_mask_title()}
  target={target ?? ""}
  consequence={maskConsequence}
  confirmLabel={m.column_mask_action()}
  destructive={false}
  onConfirm={() => (target ? change(target, true) : undefined)}
>
  {#if problem}<p role="alert" class="text-sm text-destructive">{problem}</p>{/if}
</ConfirmDialog>

<TypedConfirmDialog
  bind:open={unmaskOpen}
  title={m.column_unmask_title()}
  target={target ?? ""}
  expected={target ?? ""}
  consequence={m.column_unmask_consequence()}
  confirmLabel={m.column_unmask_action()}
  onConfirm={() => (target ? change(target, false) : undefined)}
>
  {#if problem}<p role="alert" class="text-sm text-destructive">{problem}</p>{/if}
</TypedConfirmDialog>
