<script lang="ts">
  import type { SQLNamespace } from "@codemirror/lang-sql";
  import SqlEditor from "./SqlEditor.svelte";

  let {
    initial = "",
    schema,
    disabled = false,
    onChange,
    onSubmit,
  }: {
    initial?: string;
    schema?: SQLNamespace;
    disabled?: boolean;
    onChange?: (value: string) => void;
    onSubmit?: (sql: string) => void;
  } = $props();

  // svelte-ignore state_referenced_locally
  let value = $state(initial);
  $effect(() => onChange?.(value));
</script>

<SqlEditor bind:value label="Query" {schema} {disabled} {onSubmit} />
<button type="button" onclick={() => (value = "SELECT 2")}>Replace</button>
<output>{value}</output>
