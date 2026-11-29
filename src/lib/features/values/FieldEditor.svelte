<script lang="ts">
  import type { ColumnInfo } from "#lib/api/index.ts";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { DEFAULT, isDefaultInput, type CellInput } from "#lib/domain/values/encode.ts";
  import { isComputed, type EditorSpec } from "#lib/domain/values/editor-kind.ts";
  import { m } from "#paraglide/messages.js";
  import type { FieldContext } from "./context.ts";
  import { blankFor } from "./editors/defaults.ts";
  import KindEditor from "./editors/KindEditor.svelte";
  import TextEditor from "./editors/TextEditor.svelte";
  import {
    fieldRefusal,
    isUntouched,
    UNTOUCHED,
    type FieldMode,
    type FieldValue,
  } from "./field-value.ts";
  import { valueRefusalMessage } from "./messages.ts";

  // The one entry point for a value field (Phase 0 task 0.13, Phase 4 task 29). It renders the
  // column's editor and the controls every field shares, and keeps four results apart: untouched
  // (left out), NULL, DEFAULT, and a value, an empty string included. A masked column on an
  // existing row is an empty "Type to replace" field: the placeholder is never its value.

  let {
    column,
    spec,
    value = $bindable(UNTOUCHED),
    mode,
    masked = false,
    id,
    label = column.name,
    error = null,
    context,
    disabled = false,
    onforeignkey,
  }: {
    column: ColumnInfo;
    spec: EditorSpec;
    value?: FieldValue;
    mode: FieldMode;
    /** The column is sensitive: its stored value was never read. */
    masked?: boolean;
    id: string;
    label?: string;
    /** A refusal from the server placed on this field. */
    error?: string | null;
    context?: FieldContext;
    disabled?: boolean;
    onforeignkey?: (values: Record<string, unknown>) => void;
  } = $props();

  const computed = $derived(isComputed(column));
  const canNull = $derived(column.nullable && mode !== "filter");
  const canDefault = $derived(
    mode !== "new" && mode !== "filter" && (column.default !== null || column.identity != null)
  );
  const refusal = $derived(fieldRefusal(spec, value, masked));
  const message = $derived(error ?? (refusal ? valueRefusalMessage(refusal) : null));
  const helpId = $derived(`${id}-help`);
  const errorId = $derived(`${id}-error`);
  const describedby = $derived(message ? `${helpId} ${errorId}` : helpId);
  const replacing = $derived(masked && mode === "existing");

  /** What the editor shows: an untouched field is blank, and typing makes it a value. */
  const shown = (): CellInput =>
    isUntouched(value) || value === null || isDefaultInput(value)
      ? blankFor(spec.editor)
      : (value as CellInput);
  const put = (next: CellInput) => (value = next);
</script>

<div class="flex flex-col gap-1.5" data-field={column.name} data-testid="field-{column.name}">
  <div class="flex flex-wrap items-center gap-2">
    <Label for={id} class="font-mono text-sm">{label}</Label>
    <span class="font-mono text-[11px] text-text-secondary">{column.data_type}</span>
    {#if !column.nullable && !computed}
      <Badge variant="outline" class="text-[10px]">NOT NULL</Badge>
    {/if}
  </div>

  {#if computed}
    <p class="text-sm text-text-secondary" id={helpId} data-testid="field-computed">
      {#if column.generation_expression}
        {m.field_generated({ expression: column.generation_expression })}
      {:else}
        {m.field_computed()}
      {/if}
    </p>
  {:else}
    {#if value === null}
      <p class="text-sm" data-testid="field-state">
        <span class="text-[11px] tracking-wide text-text-muted uppercase">{m.field_is_null()}</span>
      </p>
    {:else if isDefaultInput(value)}
      <p class="text-sm text-text-secondary" data-testid="field-state">{m.field_is_default()}</p>
    {:else if replacing}
      <TextEditor
        bind:value={
          () => (typeof value === "string" ? value : ""),
          (next) => (value = next === "" ? UNTOUCHED : next)
        }
        editor={{ kind: "text", maxLength: null }}
        {id}
        {label}
        {describedby}
        invalid={message !== null}
        placeholder={m.field_masked_replace()}
        {disabled}
      />
    {:else}
      <KindEditor
        {spec}
        bind:value={shown, put}
        {id}
        {label}
        {describedby}
        invalid={message !== null}
        {disabled}
        {context}
        {column}
        {onforeignkey}
      />
    {/if}

    <div class="flex flex-wrap items-center gap-1">
      {#if canNull && value !== null}
        <Button type="button" variant="ghost" size="sm" onclick={() => (value = null)} {disabled}>
          {m.field_set_null()}
        </Button>
      {/if}
      {#if canDefault && !isDefaultInput(value)}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onclick={() => (value = DEFAULT)}
          {disabled}
        >
          {m.field_reset_default()}
        </Button>
      {/if}
      {#if !isUntouched(value)}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onclick={() => (value = UNTOUCHED)}
          {disabled}
        >
          {m.field_clear()}
        </Button>
      {/if}
    </div>

    <p id={helpId} class="text-xs text-text-secondary" data-testid="field-help">
      {#if replacing}
        {m.field_masked_hint()}
      {:else if isUntouched(value) && mode === "new"}
        {m.field_untouched_new()}
      {:else if isUntouched(value)}
        {m.field_untouched_existing()}
      {:else if spec.editor.kind === "unchecked"}
        {m.field_unchecked()}
      {/if}
    </p>
  {/if}

  {#if message}
    <p id={errorId} role="alert" class="text-xs text-destructive" data-testid="field-error">
      {message}
    </p>
  {/if}
</div>
