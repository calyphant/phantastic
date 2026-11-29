<script lang="ts">
  import type { ColumnInfo } from "#lib/api/index.ts";
  import type { CellInput } from "#lib/domain/values/encode.ts";
  import type { EditorSpec } from "#lib/domain/values/editor-kind.ts";
  import type { FieldContext } from "../context.ts";
  import ArrayEditor from "./ArrayEditor.svelte";
  import BooleanEditor from "./BooleanEditor.svelte";
  import ByteaEditor from "./ByteaEditor.svelte";
  import EnumEditor from "./EnumEditor.svelte";
  import ForeignKeyPicker from "./ForeignKeyPicker.svelte";
  import IntervalEditor from "./IntervalEditor.svelte";
  import JsonEditor from "./JsonEditor.svelte";
  import MultirangeEditor from "./MultirangeEditor.svelte";
  import NumberEditor from "./NumberEditor.svelte";
  import RangeEditor from "./RangeEditor.svelte";
  import TemporalEditor from "./TemporalEditor.svelte";
  import TextEditor from "./TextEditor.svelte";
  import VectorEditor from "./VectorEditor.svelte";

  // The editor of one kind for one value (D24), and the one place that maps a kind to its
  // component. Arrays and ranges render this again for their items and bounds.

  let {
    spec,
    value = $bindable(),
    id,
    label,
    describedby,
    invalid = false,
    disabled = false,
    context,
    column,
    onforeignkey,
    compact = false,
  }: {
    spec: EditorSpec;
    /** Never NULL or DEFAULT here: the field around it holds those. */
    value: CellInput;
    id: string;
    label: string;
    describedby?: string;
    invalid?: boolean;
    disabled?: boolean;
    context?: FieldContext;
    column?: ColumnInfo;
    /** A foreign key chosen: every column of the key and its wire value. */
    onforeignkey?: (values: Record<string, unknown>) => void;
    /** Sized to sit in a grid cell, for the kinds that edit inline. */
    compact?: boolean;
  } = $props();

  const editor = $derived(spec.editor);
  const common = $derived({ id, label, describedby, invalid, disabled });
  const sized = $derived({ ...common, compact });

  // Each editor binds its own shape: a string for most, a boolean, or a list. These bindings keep
  // the value in that shape whatever the field held before.
  const asText = () => (typeof value === "string" ? value : "");
  const asFlag = () => (typeof value === "boolean" ? value : false);
  const asList = (): readonly CellInput[] => (Array.isArray(value) ? value : []);
  const put = (next: CellInput) => (value = next);
</script>

{#if editor.kind === "boolean"}
  <BooleanEditor bind:value={asFlag, put} {...common} />
{:else if editor.kind === "integer" || editor.kind === "numeric" || editor.kind === "float"}
  <NumberEditor bind:value={asText, put} {editor} {...sized} />
{:else if editor.kind === "text" || editor.kind === "uuid" || editor.kind === "address" || editor.kind === "sparsevec" || editor.kind === "unchecked"}
  <TextEditor bind:value={asText, put} {editor} {...sized} />
{:else if editor.kind === "date" || editor.kind === "timestamp" || editor.kind === "time"}
  <TemporalEditor bind:value={asText, put} {editor} {...common} zone={context?.zone} />
{:else if editor.kind === "interval"}
  <IntervalEditor bind:value={asText, put} {...common} />
{:else if editor.kind === "json"}
  <JsonEditor bind:value={asText, put} binary={editor.binary} {...common} />
{:else if editor.kind === "bytea"}
  <ByteaEditor
    bind:value={asText, put}
    {...common}
    filename={column ? `${column.name}.bin` : undefined}
  />
{:else if editor.kind === "vector"}
  <VectorEditor bind:value={asText, put} dimensions={editor.dimensions} {...common} />
{:else if editor.kind === "enum"}
  <EnumEditor
    bind:value={asText, put}
    values={editor.values}
    {...common}
    onstale={context?.onstale}
  />
{:else if editor.kind === "range"}
  <RangeEditor bind:value={asText, put} {editor} {...common} {context} />
{:else if editor.kind === "multirange"}
  <MultirangeEditor bind:value={asText, put} {editor} {...common} {context} />
{:else if editor.kind === "array"}
  <ArrayEditor bind:value={asList, put} element={editor.element} {...common} {context} />
{:else if editor.kind === "foreign_key"}
  {#if context && column}
    <ForeignKeyPicker
      bind:value={asText, put}
      foreignKey={editor.foreignKey}
      {column}
      {context}
      {id}
      {label}
      {disabled}
      onpick={onforeignkey}
    />
  {:else}
    <TextEditor bind:value={asText, put} editor={{ kind: "unchecked" }} {...common} />
  {/if}
{/if}
