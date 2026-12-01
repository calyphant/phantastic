<script lang="ts">
  import { setColumnComment, type SetCommentBody } from "#lib/api/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { Textarea } from "#lib/components/ui/textarea/index.ts";
  import SchemaChangePanel from "#lib/features/schema-change/SchemaChangePanel.svelte";
  import { m } from "#paraglide/messages.js";
  import type { SchemaEditing } from "../editing.svelte.ts";

  // A column's comment (Phase 5 task 42): an empty comment clears it (D14). Comments stay
  // editable on an extension's table (D8).

  let {
    editing,
    table,
    column,
    current,
  }: { editing: SchemaEditing; table: string; column: string; current: string | null } = $props();

  const id = $props.id();
  // svelte-ignore state_referenced_locally
  let comment = $state(current ?? "");
  // One flow for the panel's life: the editing context does not change while it is open.
  // svelte-ignore state_referenced_locally
  const flow = editing.flow<SetCommentBody>({
    securityChange: false,
    draft: () => ({ schema_name: editing.input.schema, comment: comment.trim() || null }),
    send: (client, body, signal) =>
      setColumnComment(
        { client, connectionId: editing.input.connection.id, signal },
        table,
        column,
        {
          ...body,
          schema_name: editing.input.schema,
        }
      ),
  });
</script>

<SchemaChangePanel
  {flow}
  title={m.schema_edit_column_comment({ column })}
  target={`${editing.input.schema}.${table}.${column}`}
  fields={["comment"]}
  migrationHref={editing.migrationHref}
>
  <div class="grid gap-1">
    <Label for={`${id}-comment`}>{m.schema_edit_comment()}</Label>
    <Textarea
      id={`${id}-comment`}
      bind:value={() => comment, (next) => ((comment = next), flow.edit())}
      aria-describedby={`${id}-hint`}
    />
    <span id={`${id}-hint`} class="text-xs text-text-secondary">{m.schema_edit_comment_hint()}</span
    >
  </div>
</SchemaChangePanel>
