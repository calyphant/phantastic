<script lang="ts">
  import ColumnTypePicker from "./ColumnTypePicker.svelte";
  import { choiceColumn, choiceSql, emptyChoice } from "./choice.ts";

  let { installed = null }: { installed?: ReadonlySet<string> | null } = $props();
  let value = $state(emptyChoice());
</script>

<ColumnTypePicker id="t" bind:value {installed} extensionsHref="/extensions" />
<output data-testid="sql">{value.name ? choiceSql(value) : ""}</output>
<output data-testid="column">{value.name ? JSON.stringify(choiceColumn(value)) : ""}</output>
