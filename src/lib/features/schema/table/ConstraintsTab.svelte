<script lang="ts">
  import EllipsisIcon from "@lucide/svelte/icons/ellipsis";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import { createQuery } from "@tanstack/svelte-query";
  import {
    browserClient,
    listConstraints,
    workspace,
    type TableDetailResponse,
  } from "#lib/api/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.ts";
  import * as Tooltip from "#lib/components/ui/tooltip/index.ts";
  import type { PanelHost } from "#lib/features/shell/panel.svelte.ts";
  import AddConstraintPanel from "../constraints/AddConstraintPanel.svelte";
  import DropConstraintPanel from "../constraints/DropConstraintPanel.svelte";
  import type { SchemaEditing } from "../editing.svelte.ts";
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

  const scope = $derived(workspace(workspaceId));
  const query = createQuery(() => ({
    queryKey: schemaKeys.constraints(scope, connectionId, schema, table),
    queryFn: ({ signal }) =>
      listConstraints(browserClient(scope), connectionId, schema, table, signal),
  }));

  // The editors (tasks 49 and 50) open in the slide-in panel under `schema.change`, hidden on an
  // extension's table (D8). Foreign keys are added and dropped from Relationships.
  const access = $derived(editing?.access ?? null);
  const editable = $derived(
    !!host &&
      !!access &&
      !detail.owning_extension &&
      (access.allowed || access.presentation === "disabled")
  );
  const reason = $derived(access && !access.allowed ? access.blocker.label : undefined);
  type Editor = { kind: "add" } | { kind: "drop"; name: string };
  let open = $state<Editor | null>(null);
  function show(editor: Editor, title: string) {
    if (!host) return;
    open = editor;
    host.open({
      id: `constraint:${editor.kind}:${schema}.${table}.${"name" in editor ? editor.name : ""}`,
      title,
      content: panel,
      // Swapped for another of these editors, the state already names it.
      onClose: () => {
        if (host?.current?.content !== panel) open = null;
      },
    });
  }

  const TYPES = {
    primary_key: m.table_page_constraint_pk,
    unique: m.table_page_constraint_unique,
    check: m.table_page_constraint_check,
    foreign_key: m.table_page_constraint_fk,
  };
</script>

{#snippet panel()}
  {#if editing && open}
    {#key open}
      {#if open.kind === "add"}
        <AddConstraintPanel
          {editing}
          {table}
          columns={(detail.columns ?? []).map((c) => c.name)}
          hasPrimaryKey={(detail.primary_key ?? []).length > 0}
        />
      {:else}
        <DropConstraintPanel {editing} {table} name={open.name} />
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
        onclick={() => show({ kind: "add" }, m.schema_edit_add_constraint())}
        data-testid="add-constraint"
        ><PlusIcon aria-hidden="true" />{m.schema_edit_add_constraint()}</Button
      >
    </Tooltip.Hint>
  </div>
{/if}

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
            {#if editable && constraint.type !== "foreign_key"}
              <DropdownMenu.Root>
                <Tooltip.Hint text={reason} class="ml-auto">
                  <DropdownMenu.Trigger
                    class="ml-auto flex size-7 items-center justify-center rounded hover:bg-muted"
                    aria-label={m.schema_edit_actions_for({ name: constraint.name })}
                    disabled={!access?.allowed}
                    data-testid={`constraint-actions-${constraint.name}`}
                  >
                    <EllipsisIcon class="size-4" aria-hidden="true" />
                  </DropdownMenu.Trigger>
                </Tooltip.Hint>
                <DropdownMenu.Content align="end">
                  <DropdownMenu.Item
                    variant="destructive"
                    onSelect={() =>
                      show(
                        { kind: "drop", name: constraint.name },
                        m.schema_edit_drop_constraint({ name: constraint.name })
                      )}>{m.schema_edit_drop()}</DropdownMenu.Item
                  >
                </DropdownMenu.Content>
              </DropdownMenu.Root>
            {/if}
          </div>
          <CodeView code={constraint.definition_sql} label={constraint.name} />
        </li>
      {/each}
    </ul>
  {/snippet}
</AsyncView>
