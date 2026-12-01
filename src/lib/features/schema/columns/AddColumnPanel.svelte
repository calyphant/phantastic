<script lang="ts">
  import { addColumn, type AddColumnBody } from "#lib/api/index.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import SchemaChangePanel from "#lib/features/schema-change/SchemaChangePanel.svelte";
  import { typeByName } from "#lib/domain/schema/column-types.ts";
  import { m } from "#paraglide/messages.js";
  import type { SchemaEditing } from "../editing.svelte.ts";
  import ColumnTypePicker from "./ColumnTypePicker.svelte";
  import { choiceColumn, emptyChoice } from "./choice.ts";

  // Add a column (Phase 5 task 40): one `POST /columns` through the schema-change flow. The
  // server's 422 problems land on `column.name` and `column.data_type`.

  let {
    editing,
    table,
    installed = null,
  }: { editing: SchemaEditing; table: string; installed?: ReadonlySet<string> | null } = $props();

  const id = $props.id();
  let name = $state("");
  let type = $state(emptyChoice("text"));
  let nullable = $state(true);
  let unique = $state(false);
  let defaultValue = $state("");
  let comment = $state("");

  // One flow for the panel's life: the editing context does not change while it is open.
  // svelte-ignore state_referenced_locally
  const flow = editing.flow<AddColumnBody>({
    securityChange: false,
    draft: () => ({
      schema_name: editing.input.schema,
      table_name: table,
      column: {
        name: name.trim(),
        ...choiceColumn(type),
        nullable,
        unique,
        default: defaultValue.trim() || null,
        comment: comment.trim() || null,
      },
    }),
    send: (client, body, signal) =>
      addColumn(
        { client, connectionId: editing.input.connection.id, signal },
        {
          ...body,
          schema_name: editing.input.schema,
        }
      ),
  });
  // The catalogue's quick picks for the type, sent as the default's value (D15).
  const smart = $derived(typeByName(type.name)?.smart_defaults ?? []);
</script>

<SchemaChangePanel
  {flow}
  title={m.schema_edit_add_column()}
  target={`${editing.input.schema}.${table}`}
  fields={["column.name", "column.data_type", "column.default"]}
  migrationHref={editing.migrationHref}
  extensionsHref={editing.extensionsHref}
>
  <div class="grid gap-3" data-testid="add-column-form">
    <div class="grid gap-1">
      <Label for={`${id}-name`}>{m.schema_edit_column_name()}</Label>
      <Input
        id={`${id}-name`}
        bind:value={() => name, (next) => ((name = next), flow.edit())}
        maxlength={63}
        autocomplete="off"
      />
    </div>
    <ColumnTypePicker
      id={`${id}-type`}
      bind:value={type}
      {installed}
      extensionsHref={editing.extensionsHref}
      onchange={() => flow.edit()}
    />
    <div class="flex items-center gap-2">
      <Checkbox
        id={`${id}-nullable`}
        bind:checked={() => nullable, (next) => ((nullable = next), flow.edit())}
      />
      <Label for={`${id}-nullable`}>{m.schema_edit_nullable()}</Label>
    </div>
    <div class="flex items-center gap-2">
      <Checkbox
        id={`${id}-unique`}
        bind:checked={() => unique, (next) => ((unique = next), flow.edit())}
      />
      <Label for={`${id}-unique`}>{m.schema_edit_unique()}</Label>
    </div>
    <div class="grid gap-1">
      <Label for={`${id}-default`}>{m.schema_edit_default()}</Label>
      <Input
        id={`${id}-default`}
        class="font-mono"
        bind:value={() => defaultValue, (next) => ((defaultValue = next), flow.edit())}
        aria-describedby={`${id}-default-hint`}
      />
      <span id={`${id}-default-hint`} class="text-xs text-text-secondary"
        >{m.schema_edit_default_hint()}</span
      >
      {#if smart.length > 0}
        <div class="flex flex-wrap items-center gap-1">
          <span class="text-xs text-text-secondary">{m.schema_edit_smart_default()}:</span>
          {#each smart as pick (pick.value)}
            <button
              type="button"
              class="rounded border border-border px-1.5 text-xs hover:bg-muted"
              onclick={() => ((defaultValue = pick.value), flow.edit())}>{pick.label}</button
            >
          {/each}
        </div>
      {/if}
    </div>
    <div class="grid gap-1">
      <Label for={`${id}-comment`}>{m.schema_edit_comment()}</Label>
      <Input
        id={`${id}-comment`}
        bind:value={() => comment, (next) => ((comment = next), flow.edit())}
      />
    </div>
  </div>
</SchemaChangePanel>
