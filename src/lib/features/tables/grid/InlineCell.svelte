<script lang="ts">
  import type { ColumnInfo } from "#lib/api/index.ts";
  import KindEditor from "#lib/features/values/editors/KindEditor.svelte";
  import { blankFor } from "#lib/features/values/editors/defaults.ts";
  import { fieldRefusal, isUntouched } from "#lib/features/values/field-value.ts";
  import { valueRefusalMessage } from "#lib/features/values/messages.ts";
  import { isDefaultInput, type CellInput } from "#lib/domain/values/encode.ts";
  import { m } from "#paraglide/messages.js";
  import type { EditLayer } from "../edit-layer.svelte.ts";
  import type { GridState } from "./grid-state.svelte.ts";

  // A cell edited in place (Phase 4 task 45), with the same editor and checks as the row panel.
  // Enter saves and moves down, Escape cancels, Tab saves and moves right, as in a sheet.

  let {
    grid,
    layer,
    identity,
    column,
    error = null,
    onkey,
  }: {
    grid: GridState;
    layer: EditLayer;
    identity: string;
    column: ColumnInfo;
    /** A refusal from the server for this cell. */
    error?: string | null;
    onkey: (key: "save" | "cancel" | "next") => void;
  } = $props();

  const spec = $derived(grid.specs[column.name]);
  const value = $derived(layer.draftOf(identity)?.fields[column.name]);
  const refusal = $derived(
    spec && value !== undefined
      ? fieldRefusal(spec, value, grid.sensitive.includes(column.name))
      : null
  );
  const message = $derived(error ?? (refusal ? valueRefusalMessage(refusal) : null));

  const shown = (): CellInput =>
    value === undefined || isUntouched(value) || value === null || isDefaultInput(value)
      ? blankFor(spec!.editor)
      : (value as CellInput);
  const put = (next: CellInput) => layer.set(identity, column.name, next);

  let host = $state<HTMLDivElement>();
  // Focus the editor with the caret at the end of the value, so typing adds to it.
  $effect(() => {
    const target = host?.querySelector<HTMLElement>(
      "input, button[role='combobox'], button[role='switch']"
    );
    target?.focus();
    if (target instanceof HTMLInputElement && target.type === "text") {
      const end = target.value.length;
      target.setSelectionRange(end, end);
    }
  });

  function onkeydown(event: KeyboardEvent) {
    // A select's own list handles its keys while it is open.
    if ((event.target as HTMLElement).closest("[role='listbox']")) return;
    if (event.isComposing) return;
    if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      onkey("save");
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onkey("cancel");
    } else if (event.key === "Tab" && !event.shiftKey) {
      event.preventDefault();
      event.stopPropagation();
      onkey("next");
    }
  }
</script>

{#if spec}
  <!-- svelte-ignore a11y_no_static_element_interactions (the keys belong to the editor inside) -->
  <div
    bind:this={host}
    class="flex w-full min-w-0 items-center"
    {onkeydown}
    data-testid="inline-{column.name}"
    title={message ?? m.grid_inline_hint()}
  >
    <KindEditor
      {spec}
      bind:value={shown, put}
      id="inline-{column.name}"
      label={column.name}
      invalid={message !== null}
      context={grid.fieldContext}
      {column}
      compact
    />
  </div>
  {#if message}<span class="sr-only" role="alert">{message}</span>{/if}
{/if}
