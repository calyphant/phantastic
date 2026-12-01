<script lang="ts">
  import { toast } from "svelte-sonner";
  import { goto } from "$app/navigation";
  import { renameTable, type RenameTableBody } from "#lib/api/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import SchemaChangePanel from "#lib/features/schema-change/SchemaChangePanel.svelte";
  import { pathOf } from "#lib/features/shell/routes.ts";
  import { m } from "#paraglide/messages.js";
  import type { SchemaEditing } from "../editing.svelte.ts";

  // Rename a table (Phase 5 task 68, D23): once applied, the page moves to the new name with
  // `replace`, so Back does not open a table that no longer exists. A registered (pending) rename
  // stays on this page, which still shows the live table.

  let { editing, table, onclose }: { editing: SchemaEditing; table: string; onclose: () => void } =
    $props();

  const id = $props.id();
  // svelte-ignore state_referenced_locally
  let name = $state(table);
  // One flow for the panel's life: the editing context does not change while it is open.
  // svelte-ignore state_referenced_locally
  const flow = editing.flow<RenameTableBody>({
    securityChange: false,
    draft: () => ({ schema_name: editing.input.schema, new_name: name.trim() }),
    send: (client, body, signal) =>
      renameTable({ client, connectionId: editing.input.connection.id, signal }, table, {
        ...body,
        schema_name: editing.input.schema,
      }),
    onSettled: (state) => {
      if (state.status !== "applied") return;
      const next = name.trim();
      toast.success(m.schema_edit_table_renamed({ table: next }));
      onclose();
      const { workspaceId, connection, schema } = editing.input;
      const href = pathOf("/w/[workspaceId]/c/[connectionId]/schema/[schema]/tables/[table]", {
        workspaceId,
        connectionId: connection.id,
        schema,
        table: next,
      });
      // eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localises it
      void goto(href, { replace: true });
    },
  });
</script>

<SchemaChangePanel
  {flow}
  title={m.schema_edit_rename_table({ table })}
  target={`${editing.input.schema}.${table}`}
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
