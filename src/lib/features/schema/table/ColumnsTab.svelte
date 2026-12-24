<script lang="ts">
  import EllipsisIcon from "@lucide/svelte/icons/ellipsis";
  import KeyIcon from "@lucide/svelte/icons/key-round";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import LockIcon from "@lucide/svelte/icons/lock";
  import { untrack } from "svelte";
  import type { ColumnInfo, TableDetailResponse } from "#lib/api/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.ts";
  import * as Tooltip from "#lib/components/ui/tooltip/index.ts";
  import type { PanelHost } from "#lib/features/shell/panel.svelte.ts";
  import AddColumnPanel from "../columns/AddColumnPanel.svelte";
  import AlterColumnPanel from "../columns/AlterColumnPanel.svelte";
  import ColumnCommentPanel from "../columns/ColumnCommentPanel.svelte";
  import DropColumnPanel from "../columns/DropColumnPanel.svelte";
  import type { SchemaEditing } from "../editing.svelte.ts";
  import type { StructureRequest } from "./tabs.ts";
  import EmptyState from "#lib/components/states/EmptyState.svelte";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import * as Table from "#lib/components/ui/table/index.ts";
  import { m } from "#paraglide/messages.js";

  // The Columns tab (Phase 5 task 31): type, nullable, default, identity or generated, comment and
  // the masked marker. A view's columns come from its query and are read-only (D8). The editors
  // (tasks 40 to 44) open in the slide-in panel under `schema.change`; an extension's table
  // keeps only the comment (D8).

  let {
    detail,
    masked,
    editing,
    host,
    installed = null,
    request = null,
  }: {
    detail: TableDetailResponse;
    masked: readonly string[];
    editing?: SchemaEditing;
    host?: PanelHost;
    installed?: ReadonlySet<string> | null;
    /** Rename or Change type from the grid's column menu, in the Structure panel (task 45). */
    request?: (StructureRequest & { tab: "columns" }) | null;
  } = $props();
  const columns = $derived(detail.columns ?? []);
  const access = $derived(editing?.access ?? null);
  /** Shown at all: a table, and a role that may change schemas (a disabled reason still shows). */
  const editable = $derived(
    detail.kind === "table" &&
      !!host &&
      !!access &&
      (access.allowed || access.presentation === "disabled")
  );
  const disabledReason = $derived(access && !access.allowed ? access.blocker.label : undefined);
  const structural = $derived(editable && !detail.owning_extension);

  type Editor =
    | { kind: "add" }
    | { kind: "alter"; column: ColumnInfo; focus?: "name" | "type" }
    | { kind: "comment"; column: ColumnInfo }
    | { kind: "drop"; column: ColumnInfo };
  let open = $state<Editor | null>(null);

  function show(editor: Editor, title: string) {
    if (!host) return;
    open = editor;
    const name = editor.kind === "add" ? "" : editor.column.name;
    // The field asked for is part of the id, so Change type after Rename on one column reopens it.
    const field = editor.kind === "alter" && editor.focus ? `:${editor.focus}` : "";
    host.open({
      id: `column:${editor.kind}:${detail.schema}.${detail.name}.${name}${field}`,
      title,
      content: panel,
      dirty: () => false,
      // Swapped for another of these editors, the state already names it.
      onClose: () => {
        if (host?.current?.content !== panel) open = null;
      },
    });
  }

  // An ask from the grid's column menu is acted on once, and only where the tab's own menu would
  // offer the editor: a structural change the role may make, on a column the table has.
  let answered = 0;
  $effect(() => {
    const ask = request;
    if (!ask || ask.id === answered) return;
    answered = ask.id;
    const column = columns.find((c) => c.name === ask.column);
    if (!column || !structural || !access?.allowed) return;
    untrack(() =>
      show(
        { kind: "alter", column, focus: ask.focus },
        m.schema_edit_edit_column({ column: column.name })
      )
    );
  });
</script>

{#snippet panel()}
  {#if editing && open}
    {#key open}
      {#if open.kind === "add"}
        <AddColumnPanel {editing} table={detail.name} {installed} />
      {:else if open.kind === "alter"}
        <AlterColumnPanel {editing} table={detail.name} column={open.column} focus={open.focus} />
      {:else if open.kind === "comment"}
        <ColumnCommentPanel
          {editing}
          table={detail.name}
          column={open.column.name}
          current={open.column.comment ?? null}
        />
      {:else}
        <DropColumnPanel {editing} table={detail.name} column={open.column.name} />
      {/if}
    {/key}
  {/if}
{/snippet}

{#if structural}
  <div class="mb-2 flex justify-end">
    <Tooltip.Hint text={disabledReason}>
      <Button
        size="sm"
        disabled={!access?.allowed}
        onclick={() => show({ kind: "add" }, m.schema_edit_add_column())}
        data-testid="add-column"><PlusIcon aria-hidden="true" />{m.schema_edit_add_column()}</Button
      >
    </Tooltip.Hint>
  </div>
{/if}

{#if detail.kind !== "table"}
  <p class="mb-2 text-sm text-text-secondary">{m.table_page_view_read_only()}</p>
{/if}
{#if columns.length === 0}
  <EmptyState title={m.table_page_no_columns()} />
{:else}
  <Table.Root data-testid="columns-table">
    <Table.Header>
      <Table.Row>
        <Table.Head>{m.table_page_col_name()}</Table.Head>
        <Table.Head>{m.table_page_col_type()}</Table.Head>
        <Table.Head>{m.table_page_col_nullable()}</Table.Head>
        <Table.Head>{m.table_page_col_default()}</Table.Head>
        <Table.Head>{m.table_page_col_comment()}</Table.Head>
        {#if editable}<Table.Head class="w-10"
            ><span class="sr-only">{m.schema_edit_edit()}</span></Table.Head
          >{/if}
      </Table.Row>
    </Table.Header>
    <Table.Body>
      {#each columns as column (column.name)}
        <Table.Row>
          <Table.Cell>
            <span class="flex flex-wrap items-center gap-1">
              <span class="font-mono">{column.name}</span>
              {#if column.is_primary_key}
                <Badge variant="outline" class="gap-1"
                  ><KeyIcon class="size-3" aria-hidden="true" />{m.table_page_primary_key()}</Badge
                >
              {/if}
              {#if masked.includes(column.name)}
                <Badge variant="outline" class="gap-1" data-testid="masked"
                  ><LockIcon class="size-3" aria-hidden="true" />{m.table_page_masked()}</Badge
                >
              {/if}
            </span>
          </Table.Cell>
          <Table.Cell class="font-mono text-xs">{column.data_type}</Table.Cell>
          <Table.Cell>{column.nullable ? m.table_page_yes() : m.table_page_no()}</Table.Cell>
          <Table.Cell class="font-mono text-xs">
            {#if column.identity}
              {m.table_page_identity({ kind: column.identity })}
            {:else if column.generation_expression}
              {m.table_page_generated({ expression: column.generation_expression })}
            {:else}
              {column.default ?? ""}
            {/if}
          </Table.Cell>
          <Table.Cell class="text-text-secondary">{column.comment ?? ""}</Table.Cell>
          {#if editable}
            <Table.Cell>
              <DropdownMenu.Root>
                <Tooltip.Hint text={disabledReason}>
                  <DropdownMenu.Trigger
                    class="flex size-7 items-center justify-center rounded hover:bg-muted"
                    aria-label={m.schema_edit_actions_for({ name: column.name })}
                    disabled={!access?.allowed}
                    data-testid={`column-actions-${column.name}`}
                  >
                    <EllipsisIcon class="size-4" aria-hidden="true" />
                  </DropdownMenu.Trigger>
                </Tooltip.Hint>
                <DropdownMenu.Content align="end">
                  {#if structural}
                    <DropdownMenu.Item
                      onSelect={() =>
                        show(
                          { kind: "alter", column },
                          m.schema_edit_edit_column({ column: column.name })
                        )}>{m.schema_edit_edit()}</DropdownMenu.Item
                    >
                  {/if}
                  <DropdownMenu.Item
                    onSelect={() =>
                      show(
                        { kind: "comment", column },
                        m.schema_edit_column_comment({ column: column.name })
                      )}>{m.schema_edit_comment()}</DropdownMenu.Item
                  >
                  {#if structural}
                    <DropdownMenu.Separator />
                    <DropdownMenu.Item
                      variant="destructive"
                      onSelect={() =>
                        show(
                          { kind: "drop", column },
                          m.schema_edit_drop_column({ column: column.name })
                        )}>{m.schema_edit_drop()}</DropdownMenu.Item
                    >
                  {/if}
                </DropdownMenu.Content>
              </DropdownMenu.Root>
            </Table.Cell>
          {/if}
        </Table.Row>
      {/each}
    </Table.Body>
  </Table.Root>
{/if}
