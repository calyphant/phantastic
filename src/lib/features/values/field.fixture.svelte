<script lang="ts">
  import { QueryClientProvider } from "@tanstack/svelte-query";
  import type { ColumnInfo } from "#lib/api/index.ts";
  import { encodeValue, isDefaultInput } from "#lib/domain/values/encode.ts";
  import type { EditorSpec } from "#lib/domain/values/editor-kind.ts";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import type { FieldContext } from "./context.ts";
  import FieldEditor from "./FieldEditor.svelte";
  import { isUntouched, UNTOUCHED, type FieldMode, type FieldValue } from "./field-value.ts";

  let {
    column,
    spec,
    mode = "existing",
    masked = false,
    initial = UNTOUCHED,
    fieldContext,
    onforeignkey,
  }: {
    column: ColumnInfo;
    spec: EditorSpec;
    mode?: FieldMode;
    masked?: boolean;
    initial?: FieldValue;
    /** Not `context`: the test renderer reads that name as a mount option. */
    fieldContext?: FieldContext;
    onforeignkey?: (values: Record<string, unknown>) => void;
  } = $props();

  // svelte-ignore state_referenced_locally (the starting value only)
  let value = $state<FieldValue>(initial);
  const client = createQueryClient();

  const held = $derived(
    isUntouched(value)
      ? "untouched"
      : value === null
        ? "null"
        : isDefaultInput(value)
          ? "default"
          : JSON.stringify(value)
  );
  const wire = $derived.by(() => {
    if (isUntouched(value)) return "untouched";
    const encoded = encodeValue(spec.pgType, value);
    return encoded.ok ? JSON.stringify(encoded.wire) : `refused:${encoded.reason}`;
  });
</script>

<QueryClientProvider {client}>
  <FieldEditor
    {column}
    {spec}
    bind:value
    {mode}
    {masked}
    id="field"
    context={fieldContext}
    {onforeignkey}
  />
</QueryClientProvider>
<output data-testid="state">{held}</output>
<output data-testid="wire">{wire}</output>
