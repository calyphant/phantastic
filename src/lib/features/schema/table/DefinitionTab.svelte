<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import {
    browserClient,
    exportTableDefinition,
    workspace,
    type TableDetailResponse,
  } from "#lib/api/index.ts";
  import AsyncView from "#lib/components/async-view/AsyncView.svelte";
  import CodeView from "#lib/components/code/CodeView.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { isIdentifier } from "#lib/domain/tables/identifier.ts";
  import { m } from "#paraglide/messages.js";
  import { toast } from "svelte-sonner";
  import { schemaKeys } from "../keys.ts";
  import ProjectedColumns from "./ProjectedColumns.svelte";

  // The Definition tab (Phase 5 tasks 36 and 37, D24): the server's DDL for every kind, with Copy
  // and a `.sql` download built from the string already in memory, then the columns live against
  // projected. The export and projected routes take identifier names only (D2): a view whose name
  // they refuse shows `view_definition` from the detail.

  let {
    workspaceId,
    connectionId,
    schema,
    table,
    detail,
  }: {
    workspaceId: string;
    connectionId: string;
    schema: string;
    table: string;
    detail: TableDetailResponse;
  } = $props();

  const scope = $derived(workspace(workspaceId));
  const exportable = $derived(isIdentifier(schema) && isIdentifier(table));
  const query = createQuery(() => ({
    queryKey: schemaKeys.export(scope, connectionId, schema, table),
    queryFn: ({ signal }) =>
      exportTableDefinition(browserClient(scope), connectionId, schema, table, signal),
    enabled: exportable,
  }));

  let copied = $state(false);
  let resetCopied: ReturnType<typeof setTimeout> | undefined;
  // The "Copied" mark outlives no tab: its timer goes with the component (C16).
  $effect(() => () => clearTimeout(resetCopied));
  async function copy(sql: string) {
    try {
      await navigator.clipboard.writeText(sql);
    } catch {
      // The browser refused (no permission, not focused); the SQL is still on screen to select.
      toast.error(m.table_copy_failed());
      return;
    }
    copied = true;
    clearTimeout(resetCopied);
    resetCopied = setTimeout(() => (copied = false), 2000);
  }

  function download(sql: string) {
    const url = URL.createObjectURL(new Blob([sql], { type: "application/sql" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${table}.sql`;
    link.click();
    URL.revokeObjectURL(url);
  }
</script>

{#snippet sqlView(sql: string)}
  <div class="mb-2 flex gap-2">
    <Button variant="outline" size="sm" onclick={() => void copy(sql)} data-testid="definition-copy"
      >{copied ? m.table_page_definition_copied() : m.table_page_definition_copy()}</Button
    >
    <Button variant="outline" size="sm" onclick={() => download(sql)}
      >{m.table_page_definition_download()}</Button
    >
  </div>
  <CodeView code={sql} label={m.table_page_definition_label({ table })} />
{/snippet}

{#if exportable}
  <AsyncView {query}>
    {#snippet success(data)}
      <div data-testid="definition">{@render sqlView(data.sql)}</div>
    {/snippet}
  </AsyncView>
  <ProjectedColumns {workspaceId} {connectionId} {schema} {table} />
{:else if detail.view_definition}
  <p class="mb-2 text-sm text-text-secondary">{m.table_page_definition_view_only()}</p>
  {@render sqlView(detail.view_definition)}
{:else}
  <p class="text-sm text-text-secondary" data-testid="definition-refused">
    {m.table_page_definition_refused()}
  </p>
{/if}
