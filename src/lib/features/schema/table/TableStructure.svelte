<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import { SvelteSet } from "svelte/reactivity";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import {
    browserClient,
    getSensitiveColumns,
    getTableDetail,
    workspace,
    type ConnectionResponse,
    type SensitiveColumnsMap,
    type TableDetailResponse,
  } from "#lib/api/index.ts";
  import AsyncView from "#lib/components/async-view/AsyncView.svelte";
  import * as Tabs from "#lib/components/ui/tabs/index.ts";
  import { seedFromLoad } from "#lib/features/query/seed.ts";
  import { usePanelHost } from "#lib/features/shell/panel.svelte.ts";
  import { tablesKeys } from "#lib/features/tables/keys.ts";
  import { SchemaEditing } from "../editing.svelte.ts";
  import { installedExtensions } from "../installed.svelte.ts";
  import { m } from "#paraglide/messages.js";
  import PendingBanner from "../PendingBanner.svelte";
  import ColumnsTab from "./ColumnsTab.svelte";
  import ConstraintsTab from "./ConstraintsTab.svelte";
  import DefinitionTab from "./DefinitionTab.svelte";
  import ExtensionOwned from "./ExtensionOwned.svelte";
  import IndexesTab from "./IndexesTab.svelte";
  import RelationshipsTab from "./RelationshipsTab.svelte";
  import SecurityTab from "./SecurityTab.svelte";
  import TableHeader from "./TableHeader.svelte";
  import TriggersTab from "./TriggersTab.svelte";
  import { chooseTab, TABS, tabsFor, type StructureRequest, type TableTab } from "./tabs.ts";

  // One table's structure (Phase 5 task 28). Every tab reads the one detail query, which the
  // table editor's grid shares (D7). On the page the open tab lives in `?tab=`; in the grid's
  // Structure panel (task 35) the panel holds it, so the grid's URL is left alone and the page's
  // header (rename, drop, Browse data) stays on the page. The kind decides which tabs there are
  // (D8).

  let {
    workspaceId,
    connection,
    role,
    guest,
    impersonating,
    schema,
    table,
    seed,
    sensitiveSeed,
    panel,
  }: {
    workspaceId: string;
    connection: ConnectionResponse;
    role: string | null | undefined;
    guest: boolean;
    impersonating: boolean;
    schema: string;
    table: string;
    seed: { data: TableDetailResponse; loadedAt: number } | null;
    sensitiveSeed: { data: SensitiveColumnsMap; loadedAt: number } | null;
    /**
     * Set in the Structure panel: the tab it holds, how to choose another, and an editor the
     * grid's column menu asked for.
     */
    panel?: {
      tab: string | null;
      choose: (tab: TableTab) => void;
      request?: StructureRequest | null;
    };
  } = $props();

  const connectionId = $derived(connection.id);
  const scope = $derived(workspace(workspaceId));
  const detail = createQuery(() => ({
    queryKey: tablesKeys.detail(scope, connectionId, schema, table),
    queryFn: ({ signal }) =>
      getTableDetail(browserClient(scope), connectionId, schema, table, signal),
    ...(seed ? seedFromLoad(seed.data, seed.loadedAt) : {}),
  }));
  const sensitive = createQuery(() => ({
    queryKey: tablesKeys.sensitive(scope, connectionId),
    queryFn: ({ signal }) => getSensitiveColumns(browserClient(scope), connectionId, signal),
    ...(sensitiveSeed ? seedFromLoad(sensitiveSeed.data, sensitiveSeed.loadedAt) : {}),
  }));
  const host = usePanelHost();
  // The editors' shared context (D9, D12, D36): the table's own epoch, from the one detail read.
  const editing = new SchemaEditing(() => ({
    workspaceId,
    connection,
    role,
    guest,
    impersonating,
    schema,
    table,
    epoch: () => detail.data?.schema_epoch ?? null,
    epochRead: { failed: () => detail.isError, retry: () => void detail.refetch() },
  }));
  const installed = installedExtensions(
    () => workspaceId,
    () => connection.id
  );
  const masked = $derived(sensitive.data?.sensitive_columns[`${schema}.${table}`] ?? []);

  const LABELS: Record<TableTab, () => string> = {
    columns: m.table_page_tab_columns,
    triggers: m.table_page_tab_triggers,
    indexes: m.table_page_tab_indexes,
    constraints: m.table_page_tab_constraints,
    relationships: m.table_page_tab_relationships,
    security: m.table_page_tab_security,
    definition: m.table_page_tab_definition,
  };

  const current = $derived(
    chooseTab(panel ? panel.tab : page.url.searchParams.get("tab"), detail.data?.kind ?? "table")
  );
  // A tab mounts the first time it opens and then stays, so its own reads (constraints, the keys
  // pointing in, the DDL) start when someone looks, and its scroll and open editor survive
  // switching away and back.
  const opened = new SvelteSet<TableTab>();
  $effect.pre(() => {
    opened.add(current);
  });

  function open(tab: string) {
    if (panel) {
      const next = TABS.find((known) => known === tab);
      if (next) panel.choose(next);
      return;
    }
    const url = new URL(page.url.href);
    if (tab === "columns") url.searchParams.delete("tab");
    else url.searchParams.set("tab", tab);
    // eslint-disable-next-line svelte/no-navigation-without-resolve -- the current page, query only
    void goto(`${url.pathname}${url.search}`, { replace: true, reset: false });
  }
</script>

<AsyncView query={detail}>
  {#snippet success(data)}
    {#if !panel}
      <TableHeader {workspaceId} {connectionId} {schema} detail={data} {editing} {host} />
    {/if}
    <PendingBanner banner={data.projection_banner} {workspaceId} {connectionId} />
    {#if data.owning_extension}
      <ExtensionOwned {workspaceId} {connectionId} name={data.owning_extension} />
    {/if}
    <Tabs.Root value={current} onValueChange={open}>
      <!-- Seven tabs wrap on a phone and in the panel: the list grows with them instead of keeping
           the one-row height, which let the second row spill over what follows. -->
      <Tabs.List
        aria-label={m.table_page_tabs_label({ table })}
        class="mb-3 flex-wrap justify-start group-data-horizontal/tabs:h-auto"
      >
        {#each tabsFor(data.kind) as tab (tab)}
          <Tabs.Trigger value={tab} data-testid={`tab-${tab}`}>{LABELS[tab]()}</Tabs.Trigger>
        {/each}
      </Tabs.List>
      <Tabs.Content value="columns">
        {#if opened.has("columns")}<ColumnsTab
            detail={data}
            {masked}
            {editing}
            {host}
            installed={installed.current}
            request={panel?.request?.tab === "columns" ? panel.request : null}
          />{/if}
      </Tabs.Content>
      <Tabs.Content value="triggers"
        >{#if opened.has("triggers")}<TriggersTab
            detail={data}
            {editing}
            {host}
          />{/if}</Tabs.Content
      >
      {#if data.kind === "table"}
        <Tabs.Content value="indexes"
          >{#if opened.has("indexes")}<IndexesTab
              detail={data}
              {editing}
              {host}
              installed={installed.current}
              request={panel?.request?.tab === "indexes" ? panel.request : null}
            />{/if}</Tabs.Content
        >
        <Tabs.Content value="constraints">
          {#if opened.has("constraints")}<ConstraintsTab
              {workspaceId}
              {connectionId}
              {schema}
              {table}
              detail={data}
              {editing}
              {host}
            />{/if}
        </Tabs.Content>
        <Tabs.Content value="relationships">
          {#if opened.has("relationships")}<RelationshipsTab
              {workspaceId}
              {connectionId}
              {schema}
              {table}
              detail={data}
              {editing}
              {host}
            />{/if}
        </Tabs.Content>
        <Tabs.Content value="security"
          >{#if opened.has("security")}<SecurityTab
              detail={data}
              {masked}
              {editing}
              {host}
            />{/if}</Tabs.Content
        >
      {/if}
      <Tabs.Content value="definition">
        {#if opened.has("definition")}<DefinitionTab
            {workspaceId}
            {connectionId}
            {schema}
            {table}
            detail={data}
          />{/if}
      </Tabs.Content>
    </Tabs.Root>
  {/snippet}
</AsyncView>
