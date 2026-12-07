<script lang="ts">
  import { dropConstraint, type DropConstraintBody } from "#lib/api/index.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import SchemaChangePanel from "#lib/features/schema-change/SchemaChangePanel.svelte";
  import { m } from "#paraglide/messages.js";
  import type { SchemaEditing } from "../editing.svelte.ts";

  // Drop a constraint or a foreign key (Phase 5 tasks 50 and 53): `cascade` stays off unless the
  // person opts in. The primary key's name comes from the constraints list (D7).

  let { editing, table, name }: { editing: SchemaEditing; table: string; name: string } = $props();

  const id = $props.id();
  let cascade = $state(false);
  // One flow for the panel's life: the editing context does not change while it is open.
  // svelte-ignore state_referenced_locally
  const flow = editing.flow<DropConstraintBody>({
    securityChange: false,
    draft: () => ({ schema_name: editing.input.schema, table, cascade }),
    send: (client, body, signal) =>
      dropConstraint({ client, connectionId: editing.input.connection.id, signal }, name, {
        ...body,
        schema_name: editing.input.schema,
      }),
  });
</script>

<SchemaChangePanel
  {flow}
  title={m.schema_edit_drop_constraint({ name })}
  target={`${editing.input.schema}.${table}.${name}`}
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
