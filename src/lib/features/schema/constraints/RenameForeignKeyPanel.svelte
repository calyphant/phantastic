<script lang="ts">
  import { renameForeignKey, type RenameForeignKeyBody } from "#lib/api/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import SchemaChangePanel from "#lib/features/schema-change/SchemaChangePanel.svelte";
  import { m } from "#paraglide/messages.js";
  import type { SchemaEditing } from "../editing.svelte.ts";

  // Rename a foreign key (Phase 5 task 53, D19): the body's `old_name` is the path, so the two
  // always match.

  let { editing, table, name }: { editing: SchemaEditing; table: string; name: string } = $props();

  const id = $props.id();
  // svelte-ignore state_referenced_locally
  let next = $state(name);
  // One flow for the panel's life: the editing context does not change while it is open.
  // svelte-ignore state_referenced_locally
  const flow = editing.flow<RenameForeignKeyBody>({
    securityChange: false,
    draft: () => ({
      schema_name: editing.input.schema,
      table,
      old_name: name,
      new_name: next.trim(),
    }),
    send: (client, body, signal) =>
      renameForeignKey(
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
  title={m.schema_edit_rename_foreign_key({ name })}
  target={`${editing.input.schema}.${table}.${name}`}
  fields={["new_name"]}
  migrationHref={editing.migrationHref}
>
  <div class="grid gap-1">
    <Label for={`${id}-name`}>{m.schema_edit_new_name()}</Label>
    <Input
      id={`${id}-name`}
      maxlength={63}
      bind:value={() => next, (value) => ((next = value), flow.edit())}
    />
  </div>
</SchemaChangePanel>
