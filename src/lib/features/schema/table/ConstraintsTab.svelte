<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import { browserClient, listConstraints, workspace } from "#lib/api/index.ts";
  import AsyncView from "#lib/components/async-view/AsyncView.svelte";
  import CodeView from "#lib/components/code/CodeView.svelte";
  import EmptyState from "#lib/components/states/EmptyState.svelte";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { m } from "#paraglide/messages.js";
  import { schemaKeys } from "../keys.ts";

  // The Constraints tab (Phase 5 task 31, D7): read when the tab opens, for the primary key's
  // name, each constraint's SQL and deferrability, which the table detail does not carry.

  let {
    workspaceId,
    connectionId,
    schema,
    table,
  }: {
    workspaceId: string;
    connectionId: string;
    schema: string;
    table: string;
  } = $props();

  const scope = $derived(workspace(workspaceId));
  const query = createQuery(() => ({
    queryKey: schemaKeys.constraints(scope, connectionId, schema, table),
    queryFn: ({ signal }) =>
      listConstraints(browserClient(scope), connectionId, schema, table, signal),
  }));

  const TYPES = {
    primary_key: m.table_page_constraint_pk,
    unique: m.table_page_constraint_unique,
    check: m.table_page_constraint_check,
    foreign_key: m.table_page_constraint_fk,
  };
</script>

<AsyncView {query} isEmpty={(data) => data.constraints.length === 0}>
  {#snippet empty()}
    <EmptyState title={m.table_page_no_constraints()} />
  {/snippet}
  {#snippet success(data)}
    <ul class="grid gap-3" data-testid="constraints-list">
      {#each data.constraints as constraint (constraint.name)}
        <li class="rounded-lg border border-border p-3">
          <div class="mb-2 flex flex-wrap items-center gap-2">
            <span class="font-mono font-medium">{constraint.name}</span>
            <Badge variant="outline">{TYPES[constraint.type]()}</Badge>
            {#if constraint.deferrable}<Badge variant="secondary">{m.table_page_deferrable()}</Badge
              >{/if}
          </div>
          <CodeView code={constraint.definition_sql} label={constraint.name} />
        </li>
      {/each}
    </ul>
  {/snippet}
</AsyncView>
