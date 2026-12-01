<script lang="ts">
  import { dropColumn, type DropColumnBody } from "#lib/api/index.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import SchemaChangePanel from "#lib/features/schema-change/SchemaChangePanel.svelte";
  import { m } from "#paraglide/messages.js";
  import type { SchemaEditing } from "../editing.svelte.ts";

  // Drop a column (Phase 5 task 42, D14): `cascade` stays off unless the person opts in. The
  // server rates the risk and asks for the typed confirmation.

  let { editing, table, column }: { editing: SchemaEditing; table: string; column: string } =
    $props();

  const id = $props.id();
  let cascade = $state(false);
  // One flow for the panel's life: the editing context does not change while it is open.
  // svelte-ignore state_referenced_locally
  const flow = editing.flow<DropColumnBody>({
    securityChange: false,
    draft: () => ({
      schema_name: editing.input.schema,
      table_name: table,
      column_name: column,
      cascade,
    }),
    send: (client, body, signal) =>
      dropColumn(
        { client, connectionId: editing.input.connection.id, signal },
        {
          ...body,
          schema_name: editing.input.schema,
        }
      ),
  });
</script>

<SchemaChangePanel
  {flow}
  title={m.schema_edit_drop_column({ column })}
  target={`${editing.input.schema}.${table}.${column}`}
  migrationHref={editing.migrationHref}
>
  <div class="flex items-start gap-2">
    <Checkbox
      id={`${id}-cascade`}
      bind:checked={() => cascade, (next) => ((cascade = next), flow.edit())}
    />
    <div class="grid gap-0.5">
      <Label for={`${id}-cascade`}>{m.schema_edit_cascade()}</Label>
      <span class="text-xs text-text-secondary">{m.schema_edit_cascade_hint()}</span>
    </div>
  </div>
</SchemaChangePanel>
