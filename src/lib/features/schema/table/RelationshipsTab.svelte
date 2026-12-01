<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import {
    browserClient,
    getReferencingForeignKeys,
    workspace,
    type TableDetailResponse,
  } from "#lib/api/index.ts";
  import AsyncView from "#lib/components/async-view/AsyncView.svelte";
  import * as Table from "#lib/components/ui/table/index.ts";
  import { pathOf, type RouteId } from "#lib/features/shell/routes.ts";
  import { m } from "#paraglide/messages.js";
  import { schemaKeys } from "../keys.ts";

  // The Relationships tab (Phase 5 task 31, D7, D19): the keys this table holds, from the detail,
  // and the keys others hold on it, read when the tab opens. Each other table is a link.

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

  const TABLE_PAGE: RouteId = "/w/[workspaceId]/c/[connectionId]/schema/[schema]/tables/[table]";
  const scope = $derived(workspace(workspaceId));
  const incoming = createQuery(() => ({
    queryKey: schemaKeys.incoming(scope, connectionId, schema, table),
    queryFn: ({ signal }) =>
      getReferencingForeignKeys(browserClient(scope), connectionId, schema, table, signal),
  }));
  const outgoing = $derived(detail.foreign_keys ?? []);
  const hrefOf = (refSchema: string, refTable: string) =>
    pathOf(TABLE_PAGE, { workspaceId, connectionId, schema: refSchema, table: refTable });
</script>

{#snippet link(refSchema: string, refTable: string)}
  <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localises it -->
  <a
    href={hrefOf(refSchema, refTable)}
    class="font-mono text-primary underline-offset-2 hover:underline"
    >{refSchema === schema ? refTable : `${refSchema}.${refTable}`}</a
  >
{/snippet}

<section class="mb-6" aria-labelledby="rel-out">
  <h3 id="rel-out" class="mb-2 text-sm font-medium">{m.table_page_outgoing()}</h3>
  {#if outgoing.length === 0}
    <p class="text-sm text-text-secondary">{m.table_page_no_outgoing()}</p>
  {:else}
    <Table.Root data-testid="outgoing-keys">
      <Table.Header>
        <Table.Row>
          <Table.Head>{m.table_page_col_name()}</Table.Head>
          <Table.Head>{m.table_page_col_columns()}</Table.Head>
          <Table.Head>{m.table_page_col_references()}</Table.Head>
          <Table.Head>{m.table_page_col_on_delete()}</Table.Head>
          <Table.Head>{m.table_page_col_on_update()}</Table.Head>
        </Table.Row>
      </Table.Header>
      <Table.Body>
        {#each outgoing as key, index (key.name ?? index)}
          <Table.Row>
            <Table.Cell class="font-mono">
              {#if key.name}{key.name}{:else}<span class="text-text-secondary"
                  >{m.table_page_unnamed_key()}</span
                >{/if}
            </Table.Cell>
            <Table.Cell class="font-mono text-xs">{key.columns.join(", ")}</Table.Cell>
            <Table.Cell>
              {@render link(key.ref_schema ?? schema, key.ref_table)}
              <span class="font-mono text-xs text-text-secondary"
                >({key.ref_columns.join(", ")})</span
              >
            </Table.Cell>
            <Table.Cell class="font-mono text-xs">{key.on_delete ?? "NO ACTION"}</Table.Cell>
            <Table.Cell class="font-mono text-xs">{key.on_update ?? "NO ACTION"}</Table.Cell>
          </Table.Row>
        {/each}
      </Table.Body>
    </Table.Root>
  {/if}
</section>

<section aria-labelledby="rel-in">
  <h3 id="rel-in" class="mb-2 text-sm font-medium">{m.table_page_incoming()}</h3>
  <AsyncView query={incoming} isEmpty={(data) => data.referencing_foreign_keys.length === 0}>
    {#snippet empty()}
      <p class="text-sm text-text-secondary">{m.table_page_no_incoming()}</p>
    {/snippet}
    {#snippet success(data)}
      <Table.Root data-testid="incoming-keys">
        <Table.Header>
          <Table.Row>
            <Table.Head>{m.table_page_col_from()}</Table.Head>
            <Table.Head>{m.table_page_col_columns()}</Table.Head>
            <Table.Head>{m.table_page_col_name()}</Table.Head>
            <Table.Head>{m.table_page_col_on_delete()}</Table.Head>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {#each data.referencing_foreign_keys as key, index (key.name ?? index)}
            <Table.Row>
              <Table.Cell>{@render link(key.referencing_schema, key.referencing_table)}</Table.Cell>
              <Table.Cell class="font-mono text-xs"
                >{key.referencing_columns.join(", ")} → {key.referred_columns.join(
                  ", "
                )}</Table.Cell
              >
              <Table.Cell class="font-mono text-xs">{key.name ?? ""}</Table.Cell>
              <Table.Cell class="font-mono text-xs">{key.on_delete ?? "NO ACTION"}</Table.Cell>
            </Table.Row>
          {/each}
        </Table.Body>
      </Table.Root>
    {/snippet}
  </AsyncView>
</section>
