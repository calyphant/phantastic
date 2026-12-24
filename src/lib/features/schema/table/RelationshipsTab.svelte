<script lang="ts">
  import EllipsisIcon from "@lucide/svelte/icons/ellipsis";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import { createQuery } from "@tanstack/svelte-query";
  import {
    browserClient,
    getReferencingForeignKeys,
    workspace,
    type ForeignKeyInfo,
    type TableDetailResponse,
  } from "#lib/api/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.ts";
  import * as Tooltip from "#lib/components/ui/tooltip/index.ts";
  import type { PanelHost } from "#lib/features/shell/panel.svelte.ts";
  import DropConstraintPanel from "../constraints/DropConstraintPanel.svelte";
  import ForeignKeyPanel from "../constraints/ForeignKeyPanel.svelte";
  import RenameForeignKeyPanel from "../constraints/RenameForeignKeyPanel.svelte";
  import type { SchemaEditing } from "../editing.svelte.ts";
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
    editing,
    host,
  }: {
    workspaceId: string;
    connectionId: string;
    schema: string;
    table: string;
    detail: TableDetailResponse;
    editing?: SchemaEditing;
    host?: PanelHost;
  } = $props();

  // The foreign key editors (tasks 52 and 53) under `schema.change`, hidden on an extension's
  // table (D8). A key with no name cannot be changed, renamed or dropped, and says so (D19).
  const access = $derived(editing?.access ?? null);
  const editable = $derived(
    !!host &&
      !!access &&
      !detail.owning_extension &&
      (access.allowed || access.presentation === "disabled")
  );
  const reason = $derived(access && !access.allowed ? access.blocker.label : undefined);
  type Named = ForeignKeyInfo & { name: string };
  type Editor = { kind: "add" } | { kind: "change" | "rename" | "drop"; key: Named };
  let open = $state<Editor | null>(null);
  function show(editor: Editor, title: string) {
    if (!host) return;
    open = editor;
    host.open({
      id: `fk:${editor.kind}:${schema}.${table}.${"key" in editor ? editor.key.name : ""}`,
      title,
      content: panel,
      // Swapped for another of these editors, the state already names it.
      onClose: () => {
        if (host?.current?.content !== panel) open = null;
      },
    });
  }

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

{#snippet panel()}
  {#if editing && open}
    {#key open}
      {#if open.kind === "add"}
        <ForeignKeyPanel {editing} {table} columns={(detail.columns ?? []).map((c) => c.name)} />
      {:else if open.kind === "change"}
        <ForeignKeyPanel
          {editing}
          {table}
          columns={(detail.columns ?? []).map((c) => c.name)}
          existing={open.key}
        />
      {:else if open.kind === "rename"}
        <RenameForeignKeyPanel {editing} {table} name={open.key.name} />
      {:else}
        <DropConstraintPanel {editing} {table} name={open.key.name} />
      {/if}
    {/key}
  {/if}
{/snippet}

<section class="mb-6" aria-labelledby="rel-out">
  <div class="mb-2 flex items-center justify-between">
    <h3 id="rel-out" class="text-sm font-medium">{m.table_page_outgoing()}</h3>
    {#if editable}
      <Tooltip.Hint text={reason}>
        <Button
          size="sm"
          disabled={!access?.allowed}
          onclick={() => show({ kind: "add" }, m.schema_edit_add_foreign_key())}
          data-testid="add-foreign-key"
          ><PlusIcon aria-hidden="true" />{m.schema_edit_add_foreign_key()}</Button
        >
      </Tooltip.Hint>
    {/if}
  </div>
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
          {#if editable}<Table.Head class="w-10"
              ><span class="sr-only">{m.schema_edit_edit()}</span></Table.Head
            >{/if}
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
            {#if editable}
              <Table.Cell>
                {#if key.name}
                  {@const named = { ...key, name: key.name }}
                  <DropdownMenu.Root>
                    <Tooltip.Hint text={reason}>
                      <DropdownMenu.Trigger
                        class="flex size-7 items-center justify-center rounded hover:bg-muted"
                        aria-label={m.schema_edit_actions_for({ name: key.name })}
                        disabled={!access?.allowed}
                        data-testid={`fk-actions-${key.name}`}
                      >
                        <EllipsisIcon class="size-4" aria-hidden="true" />
                      </DropdownMenu.Trigger>
                    </Tooltip.Hint>
                    <DropdownMenu.Content align="end">
                      <DropdownMenu.Item
                        onSelect={() =>
                          show(
                            { kind: "change", key: named },
                            m.schema_edit_change_foreign_key({ name: named.name })
                          )}>{m.schema_edit_edit()}</DropdownMenu.Item
                      >
                      <DropdownMenu.Item
                        onSelect={() =>
                          show(
                            { kind: "rename", key: named },
                            m.schema_edit_rename_foreign_key({ name: named.name })
                          )}>{m.schema_edit_rename()}</DropdownMenu.Item
                      >
                      <DropdownMenu.Separator />
                      <DropdownMenu.Item
                        variant="destructive"
                        onSelect={() =>
                          show(
                            { kind: "drop", key: named },
                            m.schema_edit_drop_constraint({ name: named.name })
                          )}>{m.schema_edit_drop()}</DropdownMenu.Item
                      >
                    </DropdownMenu.Content>
                  </DropdownMenu.Root>
                {/if}
              </Table.Cell>
            {/if}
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
