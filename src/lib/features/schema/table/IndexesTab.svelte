<script lang="ts">
  import EllipsisIcon from "@lucide/svelte/icons/ellipsis";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import { untrack } from "svelte";
  import type { TableDetailResponse } from "#lib/api/index.ts";
  import EmptyState from "#lib/components/states/EmptyState.svelte";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.ts";
  import * as Table from "#lib/components/ui/table/index.ts";
  import * as Tooltip from "#lib/components/ui/tooltip/index.ts";
  import type { PanelHost } from "#lib/features/shell/panel.svelte.ts";
  import { m } from "#paraglide/messages.js";
  import type { SchemaEditing } from "../editing.svelte.ts";
  import AddIndexPanel from "../indexes/AddIndexPanel.svelte";
  import DropIndexPanel from "../indexes/DropIndexPanel.svelte";
  import RenameIndexPanel from "../indexes/RenameIndexPanel.svelte";
  import type { StructureRequest } from "./tabs.ts";

  // The Indexes tab (Phase 5 tasks 31, 46 and 47, D17): an expression index shows its expression
  // read-only. Add, rename and drop open in the slide-in panel under `schema.change`, and are
  // hidden on an extension's table (D8).

  let {
    detail,
    editing,
    host,
    installed = null,
    request = null,
  }: {
    detail: TableDetailResponse;
    editing?: SchemaEditing;
    host?: PanelHost;
    installed?: ReadonlySet<string> | null;
    /** Add index from the grid's column menu, in the Structure panel (task 45). */
    request?: (StructureRequest & { tab: "indexes" }) | null;
  } = $props();
  const indexes = $derived(detail.indexes ?? []);
  const access = $derived(editing?.access ?? null);
  const editable = $derived(
    !!host &&
      !!access &&
      !detail.owning_extension &&
      (access.allowed || access.presentation === "disabled")
  );
  const reason = $derived(access && !access.allowed ? access.blocker.label : undefined);

  type Editor = { kind: "add"; column?: string } | { kind: "rename" | "drop"; index: string };
  let open = $state<Editor | null>(null);

  function show(editor: Editor, title: string) {
    if (!host) return;
    open = editor;
    host.open({
      id: `index:${editor.kind}:${detail.schema}.${detail.name}.${"index" in editor ? editor.index : (editor.column ?? "")}`,
      title,
      content: panel,
      // Swapped for another of these editors, the state already names it.
      onClose: () => {
        if (host?.current?.content !== panel) open = null;
      },
    });
  }

  // Add index on one column, asked for by the grid's column menu: acted on once, and only where
  // this tab's own Add index shows and is allowed.
  let answered = 0;
  $effect(() => {
    const ask = request;
    if (!ask || ask.id === answered) return;
    answered = ask.id;
    const known = (detail.columns ?? []).some((c) => c.name === ask.column);
    if (!known || !editable || !access?.allowed) return;
    untrack(() => show({ kind: "add", column: ask.column }, m.schema_edit_add_index()));
  });
</script>

{#snippet panel()}
  {#if editing && open}
    {#key open}
      {#if open.kind === "add"}
        <AddIndexPanel
          {editing}
          table={detail.name}
          columns={(detail.columns ?? []).map((c) => c.name)}
          initial={open.column ? [open.column] : []}
          {installed}
        />
      {:else if open.kind === "rename"}
        <RenameIndexPanel {editing} table={detail.name} index={open.index} />
      {:else}
        <DropIndexPanel {editing} table={detail.name} index={open.index} />
      {/if}
    {/key}
  {/if}
{/snippet}

{#if editable}
  <div class="mb-2 flex justify-end">
    <Tooltip.Hint text={reason}>
      <Button
        size="sm"
        disabled={!access?.allowed}
        onclick={() => show({ kind: "add" }, m.schema_edit_add_index())}
        data-testid="add-index"><PlusIcon aria-hidden="true" />{m.schema_edit_add_index()}</Button
      >
    </Tooltip.Hint>
  </div>
{/if}

{#if indexes.length === 0}
  <EmptyState title={m.table_page_no_indexes()} />
{:else}
  <Table.Root data-testid="indexes-table">
    <Table.Header>
      <Table.Row>
        <Table.Head>{m.table_page_col_name()}</Table.Head>
        <Table.Head>{m.table_page_col_columns()}</Table.Head>
        <Table.Head>{m.table_page_col_method()}</Table.Head>
        {#if editable}<Table.Head class="w-10"
            ><span class="sr-only">{m.schema_edit_edit()}</span></Table.Head
          >{/if}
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
          {#if editable}
            <Table.Cell>
              <DropdownMenu.Root>
                <Tooltip.Hint text={reason}>
                  <DropdownMenu.Trigger
                    class="flex size-7 items-center justify-center rounded hover:bg-muted"
                    aria-label={m.schema_edit_actions_for({ name: index.name })}
                    disabled={!access?.allowed}
                    data-testid={`index-actions-${index.name}`}
                  >
                    <EllipsisIcon class="size-4" aria-hidden="true" />
                  </DropdownMenu.Trigger>
                </Tooltip.Hint>
                <DropdownMenu.Content align="end">
                  <DropdownMenu.Item
                    onSelect={() =>
                      show(
                        { kind: "rename", index: index.name },
                        m.schema_edit_rename_index({ index: index.name })
                      )}>{m.schema_edit_rename()}</DropdownMenu.Item
                  >
                  <DropdownMenu.Separator />
                  <DropdownMenu.Item
                    variant="destructive"
                    onSelect={() =>
                      show(
                        { kind: "drop", index: index.name },
                        m.schema_edit_drop_index({ index: index.name })
                      )}>{m.schema_edit_drop()}</DropdownMenu.Item
                  >
                </DropdownMenu.Content>
              </DropdownMenu.Root>
            </Table.Cell>
          {/if}
        </Table.Row>
      {/each}
    </Table.Body>
  </Table.Root>
{/if}
