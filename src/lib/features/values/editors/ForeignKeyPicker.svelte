<script lang="ts">
  import { untrack } from "svelte";
  import {
    browserClient,
    isApiError,
    queryRows,
    workspace,
    type ColumnInfo,
    type ForeignKeyInfo,
    type WireRow,
  } from "#lib/api/index.ts";
  import Combobox, { type ComboboxItem } from "#lib/components/combobox/Combobox.svelte";
  import { likeContains } from "#lib/domain/tables/grid.ts";
  import { createWait } from "#lib/features/workspace/retry-after.svelte.ts";
  import { m } from "#paraglide/messages.js";
  import type { FieldContext } from "../context.ts";

  // A foreign key (task 37): a searchable dropdown over the referenced table. It searches with
  // `ilike` on the referenced table's display column, or on the key when none is set (`ilike`
  // casts any type to text), 20 rows, sorted. Typing waits 300 ms between requests, since
  // `rows/query` allows 300 a minute, and a `429` pauses the search for `Retry-After`. A key of
  // several columns is one choice that fills every column of the key.

  /** How long typing must pause before the referenced table is searched. */
  const DEBOUNCE_MS = 300;
  const LIMIT = 20;

  let {
    value = $bindable(""),
    foreignKey,
    column,
    context,
    id,
    label,
    disabled = false,
    onpick,
  }: {
    value?: string;
    foreignKey: ForeignKeyInfo;
    column: ColumnInfo;
    context: FieldContext;
    id: string;
    label: string;
    disabled?: boolean;
    /** Every column of the key and the wire value chosen for it. */
    onpick?: (values: Record<string, unknown>) => void;
  } = $props();

  const refSchema = $derived(foreignKey.ref_schema ?? context.schema);
  const ref = $derived({
    connectionId: context.connectionId,
    schema: refSchema,
    table: foreignKey.ref_table,
  });
  const display = $derived(context.displayColumns[`${refSchema}.${foreignKey.ref_table}`] ?? null);
  /** The referenced column this field's column points at. */
  const refColumn = $derived(
    foreignKey.ref_columns[foreignKey.columns.indexOf(column.name)] ?? foreignKey.ref_columns[0]
  );
  const searchColumn = $derived(display ?? refColumn);

  let rows = $state<WireRow[]>([]);
  let failed = $state(false);
  const wait = createWait();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let controller: AbortController | null = null;

  const keyText = (row: WireRow) =>
    foreignKey.ref_columns.map((c) => String(row[c] ?? "")).join(", ");
  const idOf = (row: WireRow) => JSON.stringify(foreignKey.ref_columns.map((c) => row[c] ?? null));

  async function search(text: string) {
    if (wait.waiting) return;
    controller?.abort();
    const mine = new AbortController();
    controller = mine;
    try {
      const page = await queryRows(
        browserClient(workspace(context.workspaceId)),
        ref,
        {
          filters: text
            ? [{ column: searchColumn, operator: "ilike", value: likeContains(text) }]
            : [],
          sort: [{ column: searchColumn, direction: "asc" }],
          limit: LIMIT,
          offset: 0,
        },
        { lockKeys: false, signal: mine.signal }
      );
      if (controller !== mine) return;
      rows = page.rows;
      failed = false;
    } catch (error) {
      if (mine.signal.aborted) return;
      if (isApiError(error) && error.status === 429) wait.start(error.retryAfter);
      else failed = true;
    }
  }

  function onSearch(text: string) {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void search(text.trim());
    }, DEBOUNCE_MS);
  }

  // The first page of choices, once on mount. `search` reads the wait, so it runs untracked:
  // otherwise starting a wait re-ran this effect, whose teardown cleared the wait's own timer and
  // left the picker disabled for good.
  $effect(() => {
    untrack(() => void search(""));
    return () => {
      if (timer) clearTimeout(timer);
      controller?.abort();
      wait.dispose();
    };
  });

  /** The listed row this field's value points at, if the search listed it. */
  const current = $derived(rows.find((row) => String(row[refColumn] ?? "") === value));
  const HELD = "held";

  const items = $derived.by((): ComboboxItem[] => {
    const listed = rows.map((row) => ({
      value: idOf(row),
      label: display
        ? m.field_fk_option({ label: String(row[display] ?? ""), key: keyText(row) })
        : keyText(row),
    }));
    // The value held stays shown when the search does not list it.
    return value !== "" && !current ? [{ value: HELD, label: value }, ...listed] : listed;
  });
  const selected = $derived(current ? idOf(current) : value !== "" ? HELD : undefined);

  function choose(chosen: string) {
    const row = rows.find((r) => idOf(r) === chosen);
    if (!row) return;
    const values = Object.fromEntries(
      foreignKey.columns.map((c, i) => [c, row[foreignKey.ref_columns[i]]])
    );
    const own = values[column.name];
    value = typeof own === "number" ? String(own) : String(own ?? "");
    onpick?.(values);
  }
</script>

<div class="flex flex-col gap-1">
  <Combobox
    {id}
    {items}
    value={selected}
    {label}
    placeholder={m.field_fk_placeholder()}
    {onSearch}
    onValueChange={choose}
    disabled={disabled || wait.waiting}
  />
  {#if wait.waiting}
    <p role="status" class="text-xs text-text-secondary">
      {m.field_fk_paused({ seconds: wait.seconds })}
    </p>
  {:else if failed}
    <p role="alert" class="text-xs text-destructive">{m.field_fk_failed()}</p>
  {/if}
  {#if !display && context.canSetDisplay && context.tableHref}
    <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the caller localises it -->
    <a
      href={context.tableHref(refSchema, foreignKey.ref_table)}
      class="self-start text-xs text-brand underline-offset-2 hover:underline"
      data-testid="set-display-column">{m.field_fk_set_display()}</a
    >
  {/if}
</div>
