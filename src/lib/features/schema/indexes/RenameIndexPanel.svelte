<script lang="ts">
  import { renameIndex, type RenameIndexBody } from "#lib/api/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import SchemaChangePanel from "#lib/features/schema-change/SchemaChangePanel.svelte";
  import { m } from "#paraglide/messages.js";
  import type { SchemaEditing } from "../editing.svelte.ts";

  // Rename an index (Phase 5 task 47): `PATCH .../indexes/{i}/rename`.

  let { editing, table, index }: { editing: SchemaEditing; table: string; index: string } =
    $props();

  const id = $props.id();
  // svelte-ignore state_referenced_locally
  let name = $state(index);
  // One flow for the panel's life: the editing context does not change while it is open.
  // svelte-ignore state_referenced_locally
  const flow = editing.flow<RenameIndexBody>({
    securityChange: false,
    draft: () => ({ schema_name: editing.input.schema, new_name: name.trim() }),
    send: (client, body, signal) =>
      renameIndex({ client, connectionId: editing.input.connection.id, signal }, index, {
        ...body,
        schema_name: editing.input.schema,
      }),
  });
</script>

<SchemaChangePanel
  {flow}
  title={m.schema_edit_rename_index({ index })}
  target={`${editing.input.schema}.${table}.${index}`}
  fields={["new_name"]}
  migrationHref={editing.migrationHref}
>
  <div class="grid gap-1">
    <Label for={`${id}-name`}>{m.schema_edit_new_name()}</Label>
    <Input
      id={`${id}-name`}
      maxlength={63}
      bind:value={() => name, (next) => ((name = next), flow.edit())}
    />
  </div>
</SchemaChangePanel>
