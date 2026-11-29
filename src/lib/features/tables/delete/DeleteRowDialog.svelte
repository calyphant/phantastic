<script lang="ts">
  import { untrack } from "svelte";
  import RefreshCwIcon from "@lucide/svelte/icons/refresh-cw";
  import {
    browserClient,
    deleteRow,
    tableRefusal,
    workspace,
    type TableRefusal,
    type WireRow,
  } from "#lib/api/index.ts";
  import ConfirmDialog from "#lib/components/confirm/ConfirmDialog.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { rowAddress } from "#lib/domain/tables/address.ts";
  import { m } from "#paraglide/messages.js";
  import { getLocale } from "#paraglide/runtime.js";
  import { formatCell } from "../cell-format.ts";
  import Cell from "../grid/Cell.svelte";
  import type { GridState } from "../grid/grid-state.svelte.ts";
  import { refusalMessage } from "../messages.ts";

  // Deleting one row (Phase 4 task 50, D16). The server previews the row (masked as on every read)
  // and hands back a token bound to the key and `cascade`; the confirm sends that token. Turning
  // "Also delete rows that reference it" on or off asks for a new preview, since the old token no
  // longer matches. Any confirm spends the token, so a refused one offers "Preview again", never a
  // resend. Nothing is deleted until the person confirms a preview they have seen.

  let {
    open = $bindable(false),
    grid,
    workspaceId,
    row,
    label,
    ondeleted,
  }: {
    open?: boolean;
    grid: GridState;
    workspaceId: string;
    /** The row as read. */
    row: WireRow | null;
    /** How the row is named in the dialog: its display value or its key. */
    label: string;
    ondeleted: () => void;
  } = $props();

  type Step =
    | { kind: "previewing" }
    | { kind: "ready"; row: WireRow; token: string }
    | { kind: "gone" }
    | { kind: "refused"; refusal: TableRefusal };

  let step = $state<Step>({ kind: "previewing" });
  let cascade = $state(false);
  const locale = $derived(getLocale());
  const client = () => browserClient(workspace(workspaceId));

  /** Ask the server what would be deleted, for the key and `cascade` chosen now. */
  /**
   * Bumped on every preview and every close, so only the latest preview's answer lands: one asked
   * for another row, another cascade choice or an earlier opening is not the one on screen.
   */
  let serial = 0;

  async function preview() {
    const epochs = grid.epochs;
    if (!row || !epochs) return;
    const address = rowAddress(grid.pkColumns, row, grid.sensitive);
    if (address.kind === "none") return;
    step = { kind: "previewing" };
    const mine = ++serial;
    const asked = cascade;
    try {
      const answer = await deleteRow(
        client(),
        grid.ref,
        address,
        { confirmed: false, cascade: asked },
        epochs
      );
      if (mine !== serial) return;
      step =
        answer.confirm_token && answer.row
          ? { kind: "ready", row: answer.row, token: answer.confirm_token }
          : { kind: "gone" };
    } catch (error) {
      if (mine !== serial) return;
      const refusal = tableRefusal(error);
      step = refusal.kind === "not_found" ? { kind: "gone" } : { kind: "refused", refusal };
    }
  }

  // Each opening previews afresh: a token from an earlier opening may be spent or stale.
  // Only opening starts a preview: what the preview reads (the cascade choice, the rows) must
  // not re-run this, or turning cascade on would turn it straight back off.
  $effect(() => {
    // Closing drops the token: it is never kept for another opening (C17).
    if (!open) {
      untrack(() => {
        serial += 1;
        step = { kind: "previewing" };
      });
      return;
    }
    untrack(() => {
      cascade = false;
      void preview();
    });
  });

  async function confirm() {
    const epochs = grid.epochs;
    if (step.kind !== "ready" || !row || !epochs) throw new Error("not ready");
    const address = rowAddress(grid.pkColumns, row, grid.sensitive);
    if (address.kind === "none") throw new Error("no address");
    try {
      await deleteRow(
        client(),
        grid.ref,
        address,
        { confirmed: true, cascade, confirm_token: step.token },
        epochs
      );
    } catch (error) {
      const refusal = tableRefusal(error);
      if (refusal.kind === "pk_mismatch" || refusal.kind === "no_primary_key") {
        void grid.invalidateStructure();
      } else if (refusal.kind === "stale_schema") {
        grid.markStale();
      }
      step = { kind: "refused", refusal };
      throw error;
    }
    ondeleted();
  }

  const refusedText = $derived.by(() => {
    if (step.kind !== "refused") return null;
    const { refusal } = step;
    if (refusal.kind === "foreign_key" && refusal.code === "FK_VIOLATION" && !cascade) {
      return m.delete_row_fk_turn_on_cascade({ constraint: refusal.constraint });
    }
    return refusalMessage(refusal);
  });
</script>

<ConfirmDialog
  bind:open
  title={m.delete_row_title()}
  target={label}
  consequence={cascade ? m.delete_row_consequence_cascade() : m.delete_row_consequence()}
  confirmLabel={m.delete_row_action()}
  confirmDisabled={step.kind !== "ready" || grid.blocker !== null || grid.structureChanged}
  cancellable={false}
  onConfirm={confirm}
>
  <div class="flex flex-col gap-3 text-sm" data-testid="delete-row">
    {#if step.kind === "previewing"}
      <p role="status" class="text-text-secondary">{m.delete_row_previewing()}</p>
    {:else if step.kind === "gone"}
      <p role="alert" data-testid="delete-row-gone">{m.delete_row_gone()}</p>
    {:else if step.kind === "ready"}
      <dl
        class="grid max-h-56 grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-3 gap-y-1 overflow-auto rounded-md border bg-surface-subtle p-2 text-xs"
        aria-label={m.delete_row_preview_label()}
        data-testid="delete-row-preview"
      >
        {#each grid.columns as column (column.name)}
          {#if column.name in step.row}
            <dt class="truncate font-mono text-text-secondary">{column.name}</dt>
            <dd class="min-w-0 truncate">
              <Cell
                display={formatCell(column, step.row[column.name], {
                  sensitive: grid.sensitive.includes(column.name),
                  locale,
                  zone: undefined,
                })}
              />
            </dd>
          {/if}
        {/each}
      </dl>
    {/if}

    <div class="flex items-start gap-2">
      <Checkbox
        id="delete-row-cascade"
        bind:checked={() => cascade, (next) => ((cascade = next), void preview())}
        disabled={step.kind === "previewing"}
      />
      <div class="flex flex-col gap-0.5">
        <Label for="delete-row-cascade">{m.delete_row_cascade()}</Label>
        <span class="text-xs text-text-secondary">{m.delete_row_cascade_hint()}</span>
      </div>
    </div>

    {#if refusedText}
      <div
        role="alert"
        class="flex flex-col gap-2 text-destructive"
        data-testid="delete-row-refused"
      >
        <p>{refusedText}</p>
        <!-- A refused confirm spent its token: only a new preview can lead to a delete. -->
        <Button
          variant="outline"
          size="sm"
          class="self-start"
          onclick={() => void preview()}
          data-testid="delete-row-preview-again"
        >
          <RefreshCwIcon aria-hidden="true" />{m.delete_row_preview_again()}
        </Button>
      </div>
    {/if}
  </div>
</ConfirmDialog>
