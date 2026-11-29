<script lang="ts">
  import { untrack } from "svelte";
  import RefreshCwIcon from "@lucide/svelte/icons/refresh-cw";
  import {
    browserClient,
    bulkDelete,
    tableRefusal,
    workspace,
    type BulkDeleteBody,
    type TableRefusal,
    type WireRow,
  } from "#lib/api/index.ts";
  import ConfirmDialog from "#lib/components/confirm/ConfirmDialog.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { m } from "#paraglide/messages.js";
  import { getLocale } from "#paraglide/runtime.js";
  import type { GridState } from "../grid/grid-state.svelte.ts";
  import { refusalMessage } from "../messages.ts";
  import { BULK_DELETE_CAP, bulkDeleteBody, bulkLimit } from "./bulk-body.ts";
  import { bulkLimitMessage } from "./messages.ts";

  // Deleting the selected rows (Phase 4 task 51, D16): the same preview, token and cascade rules
  // as one row, over at most 1000 keys. The preview says how many of the chosen rows still exist
  // and shows the first keys as the server read them. The confirm resends the very body the
  // preview was given, since the token is bound to that exact set of keys and `cascade`.

  let {
    open = $bindable(false),
    grid,
    workspaceId,
    rows,
    ondeleted,
    onkeychanged,
  }: {
    open?: boolean;
    grid: GridState;
    workspaceId: string;
    /** The selected rows as read. */
    rows: readonly WireRow[];
    ondeleted: (count: number) => void;
    /** The table's key changed (D18): the selection no longer names rows. */
    onkeychanged: () => void;
  } = $props();

  type Step =
    | { kind: "previewing" }
    | { kind: "ready"; body: BulkDeleteBody; count: number; sample: unknown[]; token: string }
    | { kind: "none" }
    | { kind: "refused"; refusal: TableRefusal };

  let step = $state<Step>({ kind: "previewing" });
  let cascade = $state(false);
  const numbers = $derived(new Intl.NumberFormat(getLocale()));
  const client = () => browserClient(workspace(workspaceId));

  const body = $derived(bulkDeleteBody(grid.pkColumns, rows));
  const limit = $derived(bulkLimit(body, BULK_DELETE_CAP, grid.epochs ?? {}));

  function onRefused(refusal: TableRefusal) {
    if (refusal.kind === "pk_mismatch" || refusal.kind === "no_primary_key") {
      void grid.invalidateStructure();
      onkeychanged();
    } else if (refusal.kind === "stale_schema") {
      grid.markStale();
    }
    step = { kind: "refused", refusal };
  }

  /**
   * Bumped on every preview and every close, so only the latest preview's answer lands: one asked
   * for another row, another cascade choice or an earlier opening is not the one on screen.
   */
  let serial = 0;

  async function preview() {
    const epochs = grid.epochs;
    if (rows.length === 0 || !epochs || limit) return;
    step = { kind: "previewing" };
    const mine = ++serial;
    const asked = cascade;
    const sent = body;
    try {
      const answer = await bulkDelete(client(), grid.ref, { ...sent, cascade: asked }, epochs);
      if (mine !== serial) return;
      step =
        answer.confirm_token && (answer.would_delete ?? 0) > 0
          ? {
              kind: "ready",
              body: sent,
              count: answer.would_delete ?? 0,
              sample: answer.sample_pks ?? [],
              token: answer.confirm_token,
            }
          : { kind: "none" };
    } catch (error) {
      if (mine !== serial) return;
      onRefused(tableRefusal(error));
    }
  }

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
    if (step.kind !== "ready" || !epochs) throw new Error("not ready");
    try {
      const answer = await bulkDelete(
        client(),
        grid.ref,
        { ...step.body, cascade, confirmed: true, confirm_token: step.token },
        epochs
      );
      ondeleted(answer.deleted ?? 0);
    } catch (error) {
      onRefused(tableRefusal(error));
      throw error;
    }
  }

  const keyText = (key: unknown) =>
    key !== null && typeof key === "object" ? Object.values(key).join(", ") : String(key);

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
  title={m.bulk_delete_title()}
  target={m.bulk_selected({ count: numbers.format(rows.length) })}
  consequence={cascade ? m.delete_row_consequence_cascade() : m.bulk_delete_consequence()}
  confirmLabel={m.bulk_delete_action()}
  confirmDisabled={step.kind !== "ready" || grid.blocker !== null || grid.structureChanged}
  cancellable={false}
  onConfirm={confirm}
>
  <div class="flex flex-col gap-3 text-sm" data-testid="bulk-delete">
    {#if limit}
      <p role="alert" class="text-destructive" data-testid="bulk-limit">
        {bulkLimitMessage(limit, "delete", rows.length)}
      </p>
    {:else if step.kind === "previewing"}
      <p role="status" class="text-text-secondary">{m.bulk_previewing()}</p>
    {:else if step.kind === "none"}
      <p role="alert" data-testid="bulk-delete-none">{m.bulk_delete_none()}</p>
    {:else if step.kind === "ready"}
      <p data-testid="bulk-delete-count">
        {m.bulk_delete_would({
          count: numbers.format(step.count),
          selected: numbers.format(rows.length),
        })}
      </p>
      {#if step.sample.length > 0}
        <p class="text-xs text-text-secondary">
          {m.bulk_delete_sample()}
          <span class="font-mono" data-testid="bulk-delete-sample"
            >{step.sample.map(keyText).join(" · ")}</span
          >
        </p>
      {/if}
    {/if}

    {#if !limit}
      <div class="flex items-start gap-2">
        <Checkbox
          id="bulk-delete-cascade"
          bind:checked={() => cascade, (next) => ((cascade = next), void preview())}
          disabled={step.kind === "previewing"}
        />
        <div class="flex flex-col gap-0.5">
          <Label for="bulk-delete-cascade">{m.delete_row_cascade()}</Label>
          <span class="text-xs text-text-secondary">{m.delete_row_cascade_hint()}</span>
        </div>
      </div>
    {/if}

    {#if refusedText}
      <div role="alert" class="flex flex-col gap-2 text-destructive" data-testid="bulk-refused">
        <p>{refusedText}</p>
        <Button variant="outline" size="sm" class="self-start" onclick={() => void preview()}>
          <RefreshCwIcon aria-hidden="true" />{m.delete_row_preview_again()}
        </Button>
      </div>
    {/if}
  </div>
</ConfirmDialog>
