<script lang="ts">
  import type { TableDetailResponse } from "#lib/api/index.ts";
  import EmptyState from "#lib/components/states/EmptyState.svelte";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import * as Table from "#lib/components/ui/table/index.ts";
  import { m } from "#paraglide/messages.js";

  // The Indexes tab (Phase 5 task 31): an expression index shows its expression read-only (D17).

  let { detail }: { detail: TableDetailResponse } = $props();
  const indexes = $derived(detail.indexes ?? []);
</script>

{#if indexes.length === 0}
  <EmptyState title={m.table_page_no_indexes()} />
{:else}
  <Table.Root data-testid="indexes-table">
    <Table.Header>
      <Table.Row>
        <Table.Head>{m.table_page_col_name()}</Table.Head>
        <Table.Head>{m.table_page_col_columns()}</Table.Head>
        <Table.Head>{m.table_page_col_method()}</Table.Head>
      </Table.Row>
    </Table.Header>
    <Table.Body>
      {#each indexes as index (index.name)}
        <Table.Row>
          <Table.Cell>
            <span class="flex flex-wrap items-center gap-1">
              <span class="font-mono">{index.name}</span>
              {#if index.unique}<Badge variant="outline">{m.table_page_unique()}</Badge>{/if}
            </span>
          </Table.Cell>
          <Table.Cell class="font-mono text-xs">
            {#if index.is_expression && index.expression}
              {m.table_page_expression_index({ expression: index.expression })}
            {:else}
              {index.columns.join(", ")}
            {/if}
            {#if index.partial && index.predicate}
              <span class="block text-text-secondary"
                >{m.table_page_partial({ predicate: index.predicate })}</span
              >
            {/if}
          </Table.Cell>
          <Table.Cell class="font-mono text-xs">{index.method ?? ""}</Table.Cell>
        </Table.Row>
      {/each}
    </Table.Body>
  </Table.Root>
{/if}
