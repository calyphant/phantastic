<script lang="ts">
  import CircleAlertIcon from "@lucide/svelte/icons/circle-alert";
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import XIcon from "@lucide/svelte/icons/x";
  import {
    browserClient,
    bulkUpdate,
    tableRefusal,
    workspace,
    type BulkUpdateBody,
    type BulkUpdatePreviewItem,
    type BulkUpdateSummary,
    type ColumnInfo,
    type WireRow,
  } from "#lib/api/index.ts";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import { checkField } from "#lib/domain/values/check.ts";
  import type { JsonValue } from "#lib/domain/values/encode.ts";
  import { writable } from "#lib/domain/values/editor-kind.ts";
  import FieldEditor from "#lib/features/values/FieldEditor.svelte";
  import {
    fieldRefusal,
    isUntouched,
    UNTOUCHED,
    type FieldValue,
  } from "#lib/features/values/field-value.ts";
  import { valueRefusalMessage } from "#lib/features/values/messages.ts";
  import { m } from "#paraglide/messages.js";
  import { getLocale } from "#paraglide/runtime.js";
  import type { GridState } from "../grid/grid-state.svelte.ts";
  import { placeErrors } from "../place-errors.ts";
  import type { SaveRow } from "../save-row.svelte.ts";
  import type { SelectedRow } from "../selection.svelte.ts";
  import { BULK_UPDATE_CAP, bulkLimit, bulkUpdateBody } from "./bulk-body.ts";
  import { bulkLimitMessage } from "./messages.ts";

  // Setting columns on the selected rows (Phase 4 task 52, D17). Each chosen column gets its
  // field editor in bulk mode and one value for every row. The server previews each row (would
  // update, not found, locked by someone, or changed since it was read) and the run is one
  // transaction that any lock or stale row rolls back, so Confirm waits until neither is left;
  // "Leave out these rows" drops them and previews again. The confirm resends the previewed body
  // with its token, unchanged. A change to a value after the preview asks for a new one.

  let {
    grid,
    workspaceId,
    rows,
    saver,
    onclose,
    ondone,
  }: {
    grid: GridState;
    workspaceId: string;
    /** The selected rows as read. */
    rows: readonly SelectedRow[];
    saver: SaveRow;
    onclose: () => void;
    /** The run finished: the rows it reached, by identity, and those it did not find. */
    ondone: (updated: string[]) => void;
  } = $props();

  const locale = $derived(getLocale());
  const numbers = $derived(new Intl.NumberFormat(locale));
  const client = () => browserClient(workspace(workspaceId));

  /** Columns that can be set on existing rows: not the key, not computed. */
  const settable = $derived(
    grid.columns.filter((c) => writable(c, "existing") && !grid.pkColumns.includes(c.name))
  );
  let chosen = $state<string[]>([]);
  let values = $state<Record<string, FieldValue>>({});
  let left = $state<ReadonlySet<string>>(new Set());

  type Step =
    | { kind: "editing" }
    | { kind: "previewing" }
    | {
        kind: "preview";
        body: BulkUpdateBody;
        token: string | null;
        items: BulkUpdatePreviewItem[];
        summary: BulkUpdateSummary;
      }
    | { kind: "running"; body: BulkUpdateBody }
    | { kind: "done"; updated: number; notFound: unknown[] };

  let step = $state<Step>({ kind: "editing" });
  let problems = $state<string[]>([]);
  let fieldErrors = $state<Record<string, string>>({});

  const included = $derived(rows.filter((r) => !left.has(r.identity)));
  const columnOf = (name: string): ColumnInfo | undefined =>
    grid.columns.find((c) => c.name === name);

  /** The values to write, encoded, or the fields that cannot be. */
  const encoded = $derived.by(() => {
    const out: WireRow = {};
    const errors: Record<string, string> = {};
    for (const name of chosen) {
      const value = values[name];
      const spec = grid.specs[name];
      if (value === undefined || isUntouched(value) || !spec) continue;
      // The mask is never a value to write (`MASKED_VALUE_WRITE`), whatever the editor holds.
      const refusal = fieldRefusal(spec, value, grid.sensitive.includes(name));
      if (refusal) {
        errors[name] = valueRefusalMessage(refusal);
        continue;
      }
      const checked = checkField(spec, value);
      if (checked.ok) out[name] = checked.wire as JsonValue;
      else errors[name] = valueRefusalMessage(checked.reason);
    }
    return { values: out, errors };
  });

  const body = $derived(
    bulkUpdateBody(
      grid.pkColumns,
      included.map((r) => r.row),
      encoded.values,
      grid.sensitive
    )
  );
  const limit = $derived(bulkLimit(body, BULK_UPDATE_CAP, grid.epochs ?? {}));
  const ready = $derived(
    Object.keys(encoded.values).length > 0 &&
      Object.keys(encoded.errors).length === 0 &&
      included.length > 0 &&
      !limit &&
      grid.blocker === null &&
      !grid.structureChanged &&
      grid.epochs !== null
  );

  /** A key as the server echoes it (as sent), to find the selected row it names. */
  const keyText = (key: unknown) => JSON.stringify(key);
  const identityByKey = $derived(
    new Map(
      included.map((r) => [
        keyText(
          grid.pkColumns.length === 1
            ? (r.row[grid.pkColumns[0]] ?? null)
            : Object.fromEntries(grid.pkColumns.map((c) => [c, r.row[c] ?? null]))
        ),
        r.identity,
      ])
    )
  );
  const shownKey = (key: unknown) =>
    key !== null && typeof key === "object" ? Object.values(key).join(", ") : String(key);

  function edited() {
    // Any change after a preview is not what the token was given for.
    if (step.kind === "preview") step = { kind: "editing" };
  }

  function add(name: string) {
    if (busy) return;
    if (!chosen.includes(name)) chosen = [...chosen, name];
    values = { ...values, [name]: UNTOUCHED };
    edited();
  }
  function drop(name: string) {
    if (busy) return;
    chosen = chosen.filter((c) => c !== name);
    const { [name]: _gone, ...rest } = values;
    void _gone;
    values = rest;
    edited();
  }

  function refused(error: unknown) {
    const refusal = tableRefusal(error);
    const placed = placeErrors(refusal, grid.shape);
    saver.act(placed);
    fieldErrors = placed.fields;
    problems = [...placed.panel, ...Object.values(placed.rules)];
    if (refusal.kind === "constraint" && refusal.detail.pk != null) {
      problems = [...problems, m.bulk_failed_row({ key: shownKey(refusal.detail.pk) })];
    }
    step = { kind: "editing" };
  }

  async function preview() {
    const epochs = grid.epochs;
    if (!ready || !epochs) return;
    problems = [];
    fieldErrors = {};
    const sent = body;
    step = { kind: "previewing" };
    try {
      const answer = await bulkUpdate(client(), grid.ref, sent, epochs);
      step = {
        kind: "preview",
        body: sent,
        token: answer.confirm_token ?? null,
        items: answer.preview ?? [],
        summary: answer.summary ?? { would_update: 0, not_found: 0, locked: 0, stale: 0 },
      };
    } catch (error) {
      refused(error);
    }
  }

  /** Drop the rows that would roll the run back, and ask again. */
  async function leaveOut() {
    if (step.kind !== "preview") return;
    const out = step.items
      .filter((item) => item.status === "locked" || item.status === "stale")
      .flatMap((item) => identityByKey.get(keyText(item.pk)) ?? []);
    left = new Set([...left, ...out]);
    await preview();
  }

  /** The grid names a blocker or its structure changed: the previewed body is not sent. */
  const held = $derived(grid.blocker !== null || grid.structureChanged);
  /** A preview or the run is in flight: the body it was given must not change under it. */
  const busy = $derived(step.kind === "previewing" || step.kind === "running");

  async function confirm() {
    const epochs = grid.epochs;
    if (step.kind !== "preview" || !step.token || !epochs || held) return;
    const sent = step.body;
    const token = step.token;
    step = { kind: "running", body: sent };
    try {
      const answer = await bulkUpdate(
        client(),
        grid.ref,
        { ...sent, confirmed: true, confirm_token: token },
        epochs
      );
      const results = answer.results ?? [];
      const reached = results
        .filter((r) => r.status === "updated")
        .flatMap((r) => identityByKey.get(keyText(r.pk)) ?? []);
      step = {
        kind: "done",
        updated: answer.updated ?? reached.length,
        notFound: results.filter((r) => r.status === "not_found").map((r) => r.pk),
      };
      ondone(reached);
    } catch (error) {
      refused(error);
    }
  }

  const blocking = $derived(step.kind === "preview" ? step.summary.locked + step.summary.stale : 0);
  const STATUS = {
    would_update: () => m.bulk_status_would_update(),
    not_found: () => m.bulk_status_not_found(),
    locked: () => m.bulk_status_locked(),
    stale: () => m.bulk_status_stale(),
  } satisfies Record<BulkUpdatePreviewItem["status"], () => string>;
  const changeText = (item: BulkUpdatePreviewItem) => Object.keys(item.changes).join(", ");
</script>

<div class="flex flex-col gap-4" data-testid="bulk-edit">
  <p class="text-sm">
    {m.bulk_edit_lead({ count: numbers.format(included.length) })}
    {#if left.size > 0}
      <span class="text-text-secondary"
        >{m.bulk_edit_left_out({ count: numbers.format(left.size) })}</span
      >
    {/if}
  </p>

  {#if limit}
    <p role="alert" class="text-sm text-destructive" data-testid="bulk-limit">
      {bulkLimitMessage(limit, "update", included.length)}
    </p>
  {/if}

  {#if problems.length > 0}
    <Alert.Root variant="destructive" data-testid="bulk-errors">
      <CircleAlertIcon aria-hidden="true" />
      <Alert.Description>
        <ul class="flex flex-col gap-1">
          {#each problems as line, index (index)}<li>{line}</li>{/each}
        </ul>
      </Alert.Description>
    </Alert.Root>
  {/if}

  {#if step.kind === "done"}
    <div role="status" class="flex flex-col gap-2 text-sm" data-testid="bulk-result">
      <p class="font-medium">{m.bulk_edit_done({ count: numbers.format(step.updated) })}</p>
      {#if step.notFound.length > 0}
        <p class="text-text-secondary">
          {m.bulk_edit_not_found({ keys: step.notFound.map(shownKey).join(" · ") })}
        </p>
      {/if}
      <Button class="self-start" onclick={onclose}>{m.bulk_close()}</Button>
    </div>
  {:else}
    {#each chosen as name (name)}
      {@const column = columnOf(name)}
      {@const spec = grid.specs[name]}
      {#if column && spec}
        <div class="flex items-start gap-2">
          <div class="min-w-0 flex-1">
            <FieldEditor
              {column}
              {spec}
              bind:value={
                () => values[name], (next) => ((values = { ...values, [name]: next }), edited())
              }
              mode="bulk"
              masked={grid.sensitive.includes(name)}
              id="bulk-field-{name}"
              error={fieldErrors[name] ?? encoded.errors[name] ?? null}
              context={grid.fieldContext}
              disabled={step.kind === "previewing" || step.kind === "running"}
            />
          </div>
          <Button
            variant="ghost"
            size="icon"
            aria-label={m.bulk_edit_remove_column({ column: name })}
            disabled={busy}
            onclick={() => drop(name)}><XIcon aria-hidden="true" /></Button
          >
        </div>
      {/if}
    {/each}

    {@const remaining = settable.filter((c) => !chosen.includes(c.name))}
    {#if remaining.length > 0}
      <div class="flex flex-col gap-1">
        <Label for="bulk-add-column">{m.bulk_edit_add_column()}</Label>
        <Select.Root
          type="single"
          value=""
          disabled={busy}
          onValueChange={(name) => name && add(name)}
        >
          <Select.Trigger id="bulk-add-column" class="w-full sm:w-64" data-testid="bulk-add-column">
            {m.bulk_edit_choose_column()}
          </Select.Trigger>
          <Select.Content>
            {#each remaining as column (column.name)}
              <Select.Item value={column.name} label={column.name}
                ><span class="font-mono">{column.name}</span>
                <span class="text-xs text-text-secondary">{column.data_type}</span></Select.Item
              >
            {/each}
          </Select.Content>
        </Select.Root>
      </div>
    {/if}

    {#if step.kind === "preview"}
      <section
        aria-labelledby="bulk-preview-title"
        class="flex flex-col gap-2"
        data-testid="bulk-preview"
      >
        <h3 id="bulk-preview-title" class="text-sm font-medium">{m.bulk_preview_title()}</h3>
        <p class="text-xs text-text-secondary" data-testid="bulk-summary">
          {m.bulk_summary({
            update: numbers.format(step.summary.would_update),
            missing: numbers.format(step.summary.not_found),
            locked: numbers.format(step.summary.locked),
            stale: numbers.format(step.summary.stale),
          })}
        </p>
        <div class="max-h-72 overflow-auto rounded-md border">
          <table class="w-full text-left text-xs">
            <thead class="sticky top-0 bg-surface-subtle">
              <tr>
                <th scope="col" class="px-2 py-1 font-medium">{m.bulk_col_key()}</th>
                <th scope="col" class="px-2 py-1 font-medium">{m.bulk_col_status()}</th>
                <th scope="col" class="px-2 py-1 font-medium">{m.bulk_col_detail()}</th>
              </tr>
            </thead>
            <tbody>
              {#each step.items as item, index (index)}
                <tr class="border-t" data-testid="bulk-item" data-status={item.status}>
                  <th scope="row" class="px-2 py-1 font-mono font-normal">{shownKey(item.pk)}</th>
                  <td class="px-2 py-1">
                    <Badge
                      variant={item.status === "would_update" ? "secondary" : "outline"}
                      class={item.status === "locked" || item.status === "stale"
                        ? "border-warning text-warning"
                        : undefined}>{STATUS[item.status]()}</Badge
                    >
                  </td>
                  <td class="px-2 py-1 text-text-secondary">
                    {#if item.status === "locked"}
                      {item.lock_holder?.user_email
                        ? m.bulk_locked_by({ email: item.lock_holder.user_email })
                        : m.bulk_locked_anonymous()}
                    {:else if item.status === "stale"}
                      {m.bulk_stale_columns({
                        columns: item.stale_conflicts.map((c) => c.column).join(", "),
                      })}
                    {:else if item.status === "would_update"}
                      {changeText(item)}
                    {/if}
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
        {#if blocking > 0}
          <p role="status" class="text-xs text-warning" data-testid="bulk-blocking">
            {m.bulk_blocking({ count: numbers.format(blocking) })}
          </p>
        {/if}
      </section>
    {/if}

    <!-- Stuck past the panel body's bottom padding (-bottom-4, filled by pb-4), so no field shows
         beneath the actions as the body scrolls. -->
    <div class="sticky -bottom-4 flex flex-wrap items-center gap-2 border-t bg-surface pt-3 pb-4">
      {#if step.kind === "preview" && blocking > 0}
        <Button onclick={() => void leaveOut()} data-testid="bulk-leave-out">
          {m.bulk_leave_out({ count: numbers.format(blocking) })}
        </Button>
      {:else if step.kind === "preview" || step.kind === "running"}
        <Button
          onclick={() => void confirm()}
          disabled={step.kind === "running" ||
            held ||
            !(step.kind === "preview" && step.token && step.summary.would_update > 0)}
          aria-busy={step.kind === "running"}
          data-testid="bulk-confirm"
        >
          {#if step.kind === "running"}
            <LoaderCircleIcon class="animate-spin motion-reduce:animate-none" aria-hidden="true" />
          {/if}
          {m.bulk_confirm({
            count: numbers.format(step.kind === "preview" ? step.summary.would_update : 0),
          })}
        </Button>
      {:else}
        <Button
          onclick={() => void preview()}
          disabled={!ready || step.kind === "previewing"}
          aria-busy={step.kind === "previewing"}
          data-testid="bulk-preview-button"
        >
          {#if step.kind === "previewing"}
            <LoaderCircleIcon class="animate-spin motion-reduce:animate-none" aria-hidden="true" />
          {/if}
          {m.bulk_preview_action()}
        </Button>
      {/if}
      <Button variant="ghost" onclick={onclose} disabled={step.kind === "running"}
        >{m.row_panel_cancel()}</Button
      >
    </div>
  {/if}
</div>
