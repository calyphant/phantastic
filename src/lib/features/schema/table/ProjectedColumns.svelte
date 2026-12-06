<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import { browserClient, getProjectedTable, workspace } from "#lib/api/index.ts";
  import AsyncView from "#lib/components/async-view/AsyncView.svelte";
  import { TONE_CLASS } from "#lib/components/badges/tone.ts";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { m } from "#paraglide/messages.js";
  import { schemaKeys } from "../keys.ts";
  import { projectedView, type ColumnLine } from "./projected.ts";

  // Live against projected (Phase 5 task 37, D24): the table's columns now, and as the pending
  // migrations would leave them, side by side. A projected column is marked by its `sources`
  // (projected.ts). The key sits under the schema's, so an applied change refreshes it.

  let {
    workspaceId,
    connectionId,
    schema,
    table,
  }: { workspaceId: string; connectionId: string; schema: string; table: string } = $props();

  const scope = $derived(workspace(workspaceId));
  const query = createQuery(() => ({
    queryKey: schemaKeys.projectedTable(scope, connectionId, schema, table),
    queryFn: ({ signal }) =>
      getProjectedTable(browserClient(scope), connectionId, schema, table, signal),
  }));
  const id = $props.id();
</script>

{#snippet columnList(label: string, lines: ColumnLine[], testid: string)}
  <div class="min-w-0">
    <h4 class="mb-1 text-sm font-medium" id="{id}-{testid}">{label}</h4>
    <ul
      class="divide-y rounded-md border text-sm"
      aria-labelledby="{id}-{testid}"
      data-testid={testid}
    >
      {#each lines as line (line.name)}
        <li class="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-1.5">
          <span class="font-mono">{line.name}</span>
          <span class="font-mono text-xs text-text-secondary">{line.type}</span>
          {#if line.nullable}
            <span class="text-xs text-text-secondary">{m.table_page_projected_nullable()}</span>
          {/if}
          {#if line.changedBy.length > 0}
            <Badge
              variant="outline"
              class={TONE_CLASS.warning}
              title={line.changedBy.join(", ")}
              data-testid="projected-changed">{m.schemas_changed_by_pending()}</Badge
            >
            <span class="sr-only">{line.changedBy.join(", ")}</span>
          {/if}
        </li>
      {:else}
        <li class="px-3 py-1.5 text-text-secondary">{m.table_page_projected_no_columns()}</li>
      {/each}
    </ul>
  </div>
{/snippet}

<section class="mt-6" aria-labelledby="{id}-title" data-testid="projected-columns">
  <h3 id="{id}-title" class="mb-2 font-medium">{m.table_page_projected_title()}</h3>
  <AsyncView {query}>
    {#snippet success(data)}
      {@const view = projectedView(data, schema, table)}
      {#if view.kind === "nothing"}
        <p class="text-sm text-text-secondary" data-testid="projected-nothing">
          {m.table_page_projected_nothing()}
        </p>
      {:else if view.kind === "absent"}
        <p class="text-sm text-text-secondary" data-testid="projected-absent">
          {m.table_page_projected_absent({ table })}
        </p>
      {:else}
        <div class="grid gap-4 md:grid-cols-2">
          {@render columnList(m.table_page_projected_live(), view.live, "projected-live")}
          {@render columnList(m.table_page_projected_after(), view.projected, "projected-after")}
        </div>
      {/if}
    {/snippet}
  </AsyncView>
</section>
