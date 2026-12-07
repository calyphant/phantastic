<script lang="ts">
  import { dropIndex, type DropIndexBody } from "#lib/api/index.ts";
  import SchemaChangePanel from "#lib/features/schema-change/SchemaChangePanel.svelte";
  import { m } from "#paraglide/messages.js";
  import type { SchemaEditing } from "../editing.svelte.ts";

  // Drop an index (Phase 5 task 47, D11): every option in the body, none in the query. The server
  // rates the risk from the index's use.

  let { editing, table, index }: { editing: SchemaEditing; table: string; index: string } =
    $props();

  // One flow for the panel's life: the editing context does not change while it is open.
  // svelte-ignore state_referenced_locally
  const flow = editing.flow<DropIndexBody>({
    securityChange: false,
    draft: () => ({ schema_name: editing.input.schema }),
    send: (client, body, signal) =>
      dropIndex({ client, connectionId: editing.input.connection.id, signal }, index, {
        ...body,
        schema_name: editing.input.schema,
      }),
  });
</script>

<SchemaChangePanel
  {flow}
  title={m.schema_edit_drop_index({ index })}
  target={`${editing.input.schema}.${table}.${index}`}
  migrationHref={editing.migrationHref}
/>
