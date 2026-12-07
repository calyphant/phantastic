<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import { toast } from "svelte-sonner";
  import { goto } from "$app/navigation";
  import {
    browserClient,
    dropTable,
    getReferencingForeignKeys,
    workspace,
    type DropTableBody,
  } from "#lib/api/index.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import SchemaChangePanel from "#lib/features/schema-change/SchemaChangePanel.svelte";
  import { pathOf } from "#lib/features/shell/routes.ts";
  import { m } from "#paraglide/messages.js";
  import type { SchemaEditing } from "../editing.svelte.ts";
  import { schemaKeys } from "../keys.ts";
  import ReadStatus from "../ReadStatus.svelte";

  // Drop a table (Phase 5 task 68, D11, D23): the keys other tables hold on it are listed first,
  // `cascade` is off unless chosen, and every option goes in `DropTableBody`. Once applied, the
  // page goes back to the list.

  let { editing, table, onclose }: { editing: SchemaEditing; table: string; onclose: () => void } =
    $props();

  const id = $props.id();
  const scope = $derived(workspace(editing.input.workspaceId));
  const incoming = createQuery(() => ({
    queryKey: schemaKeys.incoming(scope, editing.input.connection.id, editing.input.schema, table),
    queryFn: ({ signal }) =>
      getReferencingForeignKeys(
        browserClient(scope),
        editing.input.connection.id,
        editing.input.schema,
        table,
        signal
      ),
  }));
  let cascade = $state(false);
  // One flow for the panel's life: the editing context does not change while it is open.
  // svelte-ignore state_referenced_locally
  const flow = editing.flow<DropTableBody>({
    securityChange: false,
    draft: () => ({ schema_name: editing.input.schema, cascade }),
    send: (client, body, signal) =>
      dropTable({ client, connectionId: editing.input.connection.id, signal }, table, {
        ...body,
        schema_name: editing.input.schema,
      }),
    onSettled: (state) => {
      if (state.status !== "applied") return;
      toast.success(m.schema_edit_table_dropped({ table }));
      onclose();
      const { workspaceId, connection, schema } = editing.input;
      const href = pathOf("/w/[workspaceId]/c/[connectionId]/schema/[schema]", {
        workspaceId,
        connectionId: connection.id,
        schema,
      });
      // eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localises it
      void goto(href, { replace: true });
    },
  });
</script>

<SchemaChangePanel
  {flow}
  title={m.schema_edit_drop_table({ table })}
  target={`${editing.input.schema}.${table}`}
  migrationHref={editing.migrationHref}
>
  <div class="grid gap-3">
    <!-- Until this read answers, no list does not mean no table depends on this one. -->
    <ReadStatus
      query={incoming}
      what={m.schema_read_incoming()}
      testid="drop-table-incoming-read"
    />
    {#if incoming.data && incoming.data.referencing_foreign_keys.length > 0}
      <div data-testid="drop-table-incoming">
        <p class="text-sm">{m.schema_edit_drop_table_incoming()}</p>
        <ul class="list-disc pl-5 font-mono text-xs">
          {#each incoming.data.referencing_foreign_keys as key, index (key.name ?? index)}
            <li>{key.referencing_schema}.{key.referencing_table}: {key.name ?? ""}</li>
          {/each}
        </ul>
      </div>
    {/if}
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
  </div>
</SchemaChangePanel>
