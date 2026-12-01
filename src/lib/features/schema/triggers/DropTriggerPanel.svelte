<script lang="ts">
  import { dropTrigger, type DropTriggerBody } from "#lib/api/index.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import SchemaChangePanel from "#lib/features/schema-change/SchemaChangePanel.svelte";
  import { m } from "#paraglide/messages.js";
  import type { SchemaEditing } from "../editing.svelte.ts";

  // Drop a trigger (Phase 5 task 62, D34): destructive, so the server asks for the typed
  // confirmation; `cascade` stays off unless chosen.

  let { editing, table, trigger }: { editing: SchemaEditing; table: string; trigger: string } =
    $props();

  const id = $props.id();
  let cascade = $state(false);
  // One flow for the panel's life: the editing context does not change while it is open.
  // svelte-ignore state_referenced_locally
  const flow = editing.flow<DropTriggerBody>({
    securityChange: false,
    draft: () => ({ schema_name: editing.input.schema, cascade }),
    send: (client, body, signal) =>
      dropTrigger({ client, connectionId: editing.input.connection.id, signal }, table, trigger, {
        ...body,
        schema_name: editing.input.schema,
      }),
  });
</script>

<SchemaChangePanel
  {flow}
  title={m.schema_edit_drop_trigger({ name: trigger })}
  target={`${editing.input.schema}.${table}.${trigger}`}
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
