<script lang="ts">
  import type { Attachment } from "svelte/attachments";
  import { alterColumn, type AlterColumnBody, type ColumnInfo } from "#lib/api/index.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import SchemaChangePanel from "#lib/features/schema-change/SchemaChangePanel.svelte";
  import { m } from "#paraglide/messages.js";
  import type { SchemaEditing } from "../editing.svelte.ts";
  import ColumnTypePicker from "./ColumnTypePicker.svelte";
  import { choiceSql, emptyChoice } from "./choice.ts";

  // Change a column (Phase 5 task 41, D14): rename, type, nullable and default on the one atomic
  // `PUT`, sending only what changed. The path names come from the body, so they always match.

  let {
    editing,
    table,
    column,
    focus = "name",
  }: {
    editing: SchemaEditing;
    table: string;
    column: ColumnInfo;
    /** The field to focus on open: Rename and Change type in the grid's column menu (D16). */
    focus?: "name" | "type";
  } = $props();

  const id = $props.id();
  // svelte-ignore state_referenced_locally
  let newName = $state(column.name);
  // svelte-ignore state_referenced_locally
  let changeType = $state(focus === "type");
  let type = $state(emptyChoice());
  // svelte-ignore state_referenced_locally
  let nullable = $state(column.nullable);
  // svelte-ignore state_referenced_locally
  let defaultValue = $state(column.default ?? "");
  let dropDefault = $state(false);

  /** Only the fields that differ from the column as read (D14). */
  function changes(): Partial<AlterColumnBody> {
    const out: Partial<AlterColumnBody> = {};
    const renamed = newName.trim();
    if (renamed && renamed !== column.name) out.new_name = renamed;
    if (changeType && type.name) out.new_type = choiceSql(type);
    if (nullable !== column.nullable) out.set_nullable = nullable;
    if (dropDefault) out.drop_default = true;
    else if (defaultValue.trim() && defaultValue.trim() !== (column.default ?? "")) {
      out.set_default = defaultValue.trim();
    }
    return out;
  }

  // One flow for the panel's life: the editing context does not change while it is open.
  // svelte-ignore state_referenced_locally
  const flow = editing.flow<AlterColumnBody>({
    securityChange: false,
    draft: () => ({
      schema_name: editing.input.schema,
      table_name: table,
      column_name: column.name,
      ...changes(),
    }),
    send: (client, body, signal) =>
      alterColumn(
        { client, connectionId: editing.input.connection.id, signal },
        {
          ...body,
          schema_name: editing.input.schema,
        }
      ),
  });

  const unchanged = $derived(Object.keys(changes()).length === 0);

  function edit() {
    flow.edit();
  }
  // The asked-for field takes focus a frame after it mounts: the panel moves focus to its own
  // heading or way back when it opens, and a node still parked off screen cannot take it yet.
  const focusOn =
    (on: boolean): Attachment<HTMLElement> =>
    (node) => {
      if (!on) return;
      const frame = requestAnimationFrame(() => {
        const target = node.matches("input, button")
          ? node
          : node.querySelector<HTMLElement>("input, button");
        target?.focus();
      });
      return () => cancelAnimationFrame(frame);
    };
</script>

<SchemaChangePanel
  {flow}
  title={m.schema_edit_edit_column({ column: column.name })}
  target={`${editing.input.schema}.${table}.${column.name}`}
  fields={["new_name", "new_type", "set_default"]}
  migrationHref={editing.migrationHref}
  extensionsHref={editing.extensionsHref}
>
  <div class="grid gap-3" data-testid="alter-column-form">
    <div class="grid gap-1">
      <Label for={`${id}-name`}>{m.schema_edit_new_name()}</Label>
      <input
        id={`${id}-name`}
        class="h-9 rounded-md border border-input bg-transparent px-3 text-sm"
        maxlength={63}
        value={newName}
        oninput={(e) => ((newName = e.currentTarget.value), edit())}
        {@attach focusOn(focus === "name")}
      />
    </div>
    <div class="flex items-center gap-2">
      <Checkbox
        id={`${id}-change-type`}
        bind:checked={() => changeType, (next) => ((changeType = next), edit())}
      />
      <Label for={`${id}-change-type`}>{m.schema_edit_change_type()}</Label>
      <span class="font-mono text-xs text-text-secondary">{column.data_type}</span>
    </div>
    {#if changeType}
      <div {@attach focusOn(focus === "type")}>
        <ColumnTypePicker id={`${id}-type`} bind:value={type} onchange={edit} />
      </div>
    {/if}
    <div class="flex items-center gap-2">
      <Checkbox
        id={`${id}-nullable`}
        bind:checked={() => nullable, (next) => ((nullable = next), edit())}
      />
      <Label for={`${id}-nullable`}>{m.schema_edit_nullable()}</Label>
    </div>
    <div class="grid gap-1">
      <Label for={`${id}-default`}>{m.schema_edit_default()}</Label>
      <Input
        id={`${id}-default`}
        class="font-mono"
        disabled={dropDefault}
        bind:value={() => defaultValue, (next) => ((defaultValue = next), edit())}
      />
      {#if column.default}
        <div class="flex items-center gap-2">
          <Checkbox
            id={`${id}-drop-default`}
            bind:checked={() => dropDefault, (next) => ((dropDefault = next), edit())}
          />
          <Label for={`${id}-drop-default`}>{m.schema_edit_drop_default()}</Label>
        </div>
      {/if}
    </div>
    {#if unchanged}
      <p class="text-xs text-text-secondary" data-testid="nothing-changed">
        {m.schema_edit_nothing_changed()}
      </p>
    {/if}
  </div>
</SchemaChangePanel>
