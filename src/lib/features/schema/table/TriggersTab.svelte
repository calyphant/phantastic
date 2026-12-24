<script lang="ts">
  import EllipsisIcon from "@lucide/svelte/icons/ellipsis";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import type { TableDetailResponse } from "#lib/api/index.ts";
  import CodeView from "#lib/components/code/CodeView.svelte";
  import EmptyState from "#lib/components/states/EmptyState.svelte";
  import Unknown from "#lib/components/states/Unknown.svelte";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.ts";
  import * as Tooltip from "#lib/components/ui/tooltip/index.ts";
  import type { PanelHost } from "#lib/features/shell/panel.svelte.ts";
  import { m } from "#paraglide/messages.js";
  import type { SchemaEditing } from "../editing.svelte.ts";
  import AlterTriggerPanel from "../triggers/AlterTriggerPanel.svelte";
  import CreateTriggerPanel from "../triggers/CreateTriggerPanel.svelte";
  import DropTriggerPanel from "../triggers/DropTriggerPanel.svelte";

  // The Triggers tab (Phase 5 tasks 31, 61 and 62, D34). `triggers_known: false` is Unknown, never
  // "No triggers" (C43). Tables and views take trigger changes (`INSTEAD OF` lives on views); a
  // materialized view takes none, and an extension's table is locked (D8).

  type Trigger = NonNullable<TableDetailResponse["triggers"]>[number];

  let {
    detail,
    editing,
    host,
  }: { detail: TableDetailResponse; editing?: SchemaEditing; host?: PanelHost } = $props();
  const triggers = $derived(detail.triggers ?? []);
  const access = $derived(editing?.access ?? null);
  const editable = $derived(
    detail.kind !== "materialized_view" &&
      detail.triggers_known !== false &&
      !detail.owning_extension &&
      !!host &&
      !!access &&
      (access.allowed || access.presentation === "disabled")
  );
  const reason = $derived(access && !access.allowed ? access.blocker.label : undefined);

  const STATES: Record<string, () => string> = {
    origin: m.table_page_trigger_origin,
    disabled: m.table_page_trigger_disabled,
    replica: m.table_page_trigger_replica,
    always: m.table_page_trigger_always,
  };

  type Editor = { kind: "add" } | { kind: "alter" | "drop"; trigger: Trigger };
  let open = $state<Editor | null>(null);
  function show(editor: Editor, title: string) {
    if (!host) return;
    open = editor;
    host.open({
      id: `trigger:${editor.kind}:${detail.schema}.${detail.name}.${"trigger" in editor ? editor.trigger.name : ""}`,
      title,
      content: panel,
      // Swapped for another of these editors, the state already names it.
      onClose: () => {
        if (host?.current?.content !== panel) open = null;
      },
    });
  }
</script>

{#snippet panel()}
  {#if editing && open}
    {#key open}
      {#if open.kind === "add"}
        <CreateTriggerPanel {editing} {detail} />
      {:else if open.kind === "alter"}
        <AlterTriggerPanel {editing} table={detail.name} trigger={open.trigger} />
      {:else}
        <DropTriggerPanel {editing} table={detail.name} trigger={open.trigger.name} />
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
        onclick={() => show({ kind: "add" }, m.schema_edit_add_trigger())}
        data-testid="add-trigger"
        ><PlusIcon aria-hidden="true" />{m.schema_edit_add_trigger()}</Button
      >
    </Tooltip.Hint>
  </div>
{/if}

{#if detail.triggers_known === false}
  <p data-testid="triggers-unknown"><Unknown reason={m.table_page_triggers_unknown()} /></p>
{:else if triggers.length === 0}
  <EmptyState title={m.table_page_no_triggers()} />
{:else}
  <ul class="grid gap-3" data-testid="triggers-list">
    {#each triggers as trigger (trigger.name)}
      <li class="rounded-lg border border-border p-3">
        <div class="flex flex-wrap items-center gap-2">
          <span class="font-mono font-medium">{trigger.name}</span>
          <Badge variant="outline"
            >{trigger.timing ?? ""} {(trigger.events ?? []).join(" OR ")}</Badge
          >
          {#if trigger.level}<Badge variant="outline">{trigger.level}</Badge>{/if}
          {#if trigger.enable_state}
            <Badge
              variant={trigger.enable_state === "disabled" ? "secondary" : "outline"}
              data-testid="trigger-state"
              >{STATES[trigger.enable_state]?.() ?? trigger.enable_state}</Badge
            >
          {/if}
          {#if editable}
            <DropdownMenu.Root>
              <Tooltip.Hint text={reason} class="ml-auto">
                <DropdownMenu.Trigger
                  class="ml-auto flex size-7 items-center justify-center rounded hover:bg-muted"
                  aria-label={m.schema_edit_actions_for({ name: trigger.name })}
                  disabled={!access?.allowed}
                  data-testid={`trigger-actions-${trigger.name}`}
                >
                  <EllipsisIcon class="size-4" aria-hidden="true" />
                </DropdownMenu.Trigger>
              </Tooltip.Hint>
              <DropdownMenu.Content align="end">
                <DropdownMenu.Item
                  onSelect={() =>
                    show(
                      { kind: "alter", trigger },
                      m.schema_edit_edit_trigger({ name: trigger.name })
                    )}>{m.schema_edit_edit()}</DropdownMenu.Item
                >
                <DropdownMenu.Separator />
                <DropdownMenu.Item
                  variant="destructive"
                  onSelect={() =>
                    show(
                      { kind: "drop", trigger },
                      m.schema_edit_drop_trigger({ name: trigger.name })
                    )}>{m.schema_edit_drop()}</DropdownMenu.Item
                >
              </DropdownMenu.Content>
            </DropdownMenu.Root>
          {/if}
        </div>
        <dl class="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
          <dt class="text-text-secondary">{m.table_page_col_function()}</dt>
          <dd class="font-mono">{trigger.function_binding ?? ""}</dd>
          {#if trigger.update_columns?.length}
            <dt class="text-text-secondary">{m.table_page_col_columns()}</dt>
            <dd class="font-mono">
              {m.table_page_trigger_update_of({ columns: trigger.update_columns.join(", ") })}
            </dd>
          {/if}
        </dl>
        {#if trigger.when_expression}
          <p class="mt-2 text-sm text-text-secondary">{m.table_page_col_when()}</p>
          <CodeView code={trigger.when_expression} label={m.table_page_col_when()} />
        {/if}
      </li>
    {/each}
  </ul>
{/if}
