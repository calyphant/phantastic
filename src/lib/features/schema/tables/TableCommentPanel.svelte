<script lang="ts">
  import { setTableComment, type SetCommentBody } from "#lib/api/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { Textarea } from "#lib/components/ui/textarea/index.ts";
  import SchemaChangePanel from "#lib/features/schema-change/SchemaChangePanel.svelte";
  import { m } from "#paraglide/messages.js";
  import type { SchemaEditing } from "../editing.svelte.ts";

  // A table's comment (Phase 5 task 68): empty clears it. It stays editable on an extension's
  // table (D8).

  let {
    editing,
    table,
    current,
  }: { editing: SchemaEditing; table: string; current: string | null } = $props();

  const id = $props.id();
  // svelte-ignore state_referenced_locally
  let comment = $state(current ?? "");
  // One flow for the panel's life: the editing context does not change while it is open.
  // svelte-ignore state_referenced_locally
  const flow = editing.flow<SetCommentBody>({
    securityChange: false,
    draft: () => ({ schema_name: editing.input.schema, comment: comment.trim() || null }),
    send: (client, body, signal) =>
      setTableComment({ client, connectionId: editing.input.connection.id, signal }, table, {
        ...body,
        schema_name: editing.input.schema,
      }),
  });
</script>

<SchemaChangePanel
  {flow}
  title={m.schema_edit_table_comment({ table })}
  target={`${editing.input.schema}.${table}`}
  fields={["comment"]}
  migrationHref={editing.migrationHref}
>
  <div class="grid gap-1">
    <Label for={`${id}-comment`}>{m.schema_edit_comment()}</Label>
    <Textarea
      id={`${id}-comment`}
      bind:value={() => comment, (next) => ((comment = next), flow.edit())}
    />
    <span class="text-xs text-text-secondary">{m.schema_edit_comment_hint()}</span>
  </div>
</SchemaChangePanel>
