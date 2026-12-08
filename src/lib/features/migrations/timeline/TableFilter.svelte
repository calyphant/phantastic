<script lang="ts">
  import XIcon from "@lucide/svelte/icons/x";
  import { createQuery } from "@tanstack/svelte-query";
  import { browserClient, listSchemas, listTables, workspace } from "#lib/api/index.ts";
  import Combobox, { type ComboboxItem } from "#lib/components/combobox/Combobox.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { tablesKeys } from "#lib/features/tables/keys.ts";
  import { m } from "#paraglide/messages.js";

  // "Affects table" (Phase 6 task 24, D4): a schema, then one of its tables. The table's name goes
  // to the server as `table_name`, which pages over the filtered set, so the timeline switches to
  // that list's own key and paging. The schema only narrows the picker: the server matches the
  // bare table name.

  let {
    workspaceId,
    connectionId,
    value,
    onchange,
  }: {
    workspaceId: string;
    connectionId: string;
    value: string | null;
    onchange: (table: string | null) => void;
  } = $props();

  const scope = $derived(workspace(workspaceId));
  let schema = $state("public");

  const schemas = createQuery(() => ({
    queryKey: tablesKeys.schemas(scope, connectionId),
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      listSchemas(browserClient(scope), connectionId, signal),
  }));
  const tables = createQuery(() => ({
    queryKey: tablesKeys.list(scope, connectionId, schema),
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      listTables(browserClient(scope), connectionId, schema, signal),
  }));

  const schemaItems = $derived<ComboboxItem[]>(
    (schemas.data?.schemas ?? []).map((name) => ({ value: name, label: name }))
  );
  const tableItems = $derived<ComboboxItem[]>(
    (tables.data?.tables ?? []).map((table) => ({
      value: table.table_name,
      label: table.table_name,
    }))
  );
</script>

<div class="flex flex-wrap items-center gap-2" data-testid="table-filter">
  <Combobox
    items={schemaItems}
    value={schema}
    label={m.migrations_table_schema()}
    placeholder={m.migrations_table_schema()}
    disabled={schemas.status === "error"}
    onValueChange={(next) => (schema = next)}
    class="w-40"
  />
  <Combobox
    items={tableItems}
    value={value ?? undefined}
    label={m.migrations_table_label()}
    placeholder={tables.status === "error" ? m.migrations_table_failed() : m.migrations_table_any()}
    disabled={tables.status === "error"}
    onValueChange={(next) => onchange(next)}
    class="w-52"
  />
  {#if value}
    <Button
      variant="ghost"
      size="sm"
      onclick={() => onchange(null)}
      aria-label={m.migrations_table_clear({ table: value })}
      data-testid="table-filter-clear"
    >
      <XIcon aria-hidden="true" />{value}
    </Button>
  {/if}
</div>
