<script lang="ts">
  import EllipsisIcon from "@lucide/svelte/icons/ellipsis";
  import ListOrderedIcon from "@lucide/svelte/icons/list-ordered";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import { createQuery } from "@tanstack/svelte-query";
  import {
    browserClient,
    listSequences,
    workspace,
    type ConnectionResponse,
    type SequenceListResponse,
  } from "#lib/api/index.ts";
  import AsyncView from "#lib/components/async-view/AsyncView.svelte";
  import EmptyState from "#lib/components/states/EmptyState.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.ts";
  import * as Table from "#lib/components/ui/table/index.ts";
  import * as Tooltip from "#lib/components/ui/tooltip/index.ts";
  import { formatInt8 } from "#lib/domain/schema/int8.ts";
  import { seedFromLoad } from "#lib/features/query/seed.ts";
  import { usePanelHost } from "#lib/features/shell/panel.svelte.ts";
  import { m } from "#paraglide/messages.js";
  import { getLocale } from "#paraglide/runtime.js";
  import { schemaKeys } from "../keys.ts";
  import { schemaPageEditing } from "../page-editing.svelte.ts";
  import SequencePanel from "./SequencePanel.svelte";

  // One schema's sequences (Phase 5 task 69, D25): every number is shown from its digit string,
  // exact at any size, never through a JS number.

  type Sequence = SequenceListResponse["sequences"][number];

  let {
    workspaceId,
    connection,
    role,
    guest,
    impersonating,
    schema,
    seed,
  }: {
    workspaceId: string;
    connection: ConnectionResponse;
    role: string | null | undefined;
    guest: boolean;
    impersonating: boolean;
    schema: string;
    seed: { data: SequenceListResponse; loadedAt: number } | null;
  } = $props();

  const scope = $derived(workspace(workspaceId));
  const query = createQuery(() => ({
    queryKey: schemaKeys.sequences(scope, connection.id, schema),
    queryFn: ({ signal }) => listSequences(browserClient(scope), connection.id, schema, signal),
    ...(seed ? seedFromLoad(seed.data, seed.loadedAt) : {}),
  }));
  const host = usePanelHost();
  const editing = schemaPageEditing(() => ({
    workspaceId,
    connection,
    role,
    guest,
    impersonating,
    schema,
  }));
  const access = $derived(editing.access);
  const editable = $derived(!!host && (access.allowed || access.presentation === "disabled"));
  const reason = $derived(access.allowed ? undefined : access.blocker.label);
  const locale = $derived(getLocale());

  type Editor = { mode: "create" } | { mode: "alter" | "drop"; sequence: Sequence };
  let open = $state<Editor | null>(null);
  function show(editor: Editor, title: string) {
    if (!host) return;
    open = editor;
    host.open({
      id: `sequence:${editor.mode}:${schema}.${"sequence" in editor ? editor.sequence.name : ""}`,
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
  {#if open}
    {#key open}
      <SequencePanel
        {editing}
        mode={open.mode}
        sequence={"sequence" in open ? open.sequence : null}
      />
    {/key}
  {/if}
{/snippet}

{#if editable}
  <div class="mb-2 flex justify-end">
    <Tooltip.Hint text={reason}>
      <Button
        size="sm"
        disabled={!access.allowed}
        onclick={() => show({ mode: "create" }, m.schemas_new_sequence())}
        data-testid="new-sequence"><PlusIcon aria-hidden="true" />{m.schemas_new_sequence()}</Button
      >
    </Tooltip.Hint>
  </div>
{/if}

<AsyncView {query} isEmpty={(data) => data.sequences.length === 0}>
  {#snippet empty()}
    <EmptyState icon={ListOrderedIcon} title={m.schemas_sequences_empty({ schema })} />
  {/snippet}
  {#snippet success(data)}
    <Table.Root data-testid="sequences-table" aria-label={m.schemas_sequences_label({ schema })}>
      <Table.Header>
        <Table.Row>
          <Table.Head>{m.schemas_col_name()}</Table.Head>
          <Table.Head>{m.schemas_col_type()}</Table.Head>
          <Table.Head class="text-right">{m.schemas_col_start()}</Table.Head>
          <Table.Head class="text-right">{m.schemas_col_increment()}</Table.Head>
          <Table.Head class="text-right">{m.schemas_col_min()}</Table.Head>
          <Table.Head class="text-right">{m.schemas_col_max()}</Table.Head>
          <Table.Head>{m.schemas_col_cycle()}</Table.Head>
          {#if editable}<Table.Head class="w-10"
              ><span class="sr-only">{m.schema_edit_edit()}</span></Table.Head
            >{/if}
        </Table.Row>
      </Table.Header>
      <Table.Body>
        {#each data.sequences as sequence (sequence.name)}
          <Table.Row>
            <Table.Cell class="font-mono">{sequence.name}</Table.Cell>
            <Table.Cell class="font-mono text-xs">{sequence.data_type}</Table.Cell>
            <Table.Cell class="text-right font-mono text-xs tabular-nums"
              >{formatInt8(sequence.start, locale)}</Table.Cell
            >
            <Table.Cell class="text-right font-mono text-xs tabular-nums"
              >{formatInt8(sequence.increment, locale)}</Table.Cell
            >
            <Table.Cell class="text-right font-mono text-xs tabular-nums"
              >{formatInt8(sequence.min_value, locale)}</Table.Cell
            >
            <Table.Cell class="text-right font-mono text-xs tabular-nums" data-testid="sequence-max"
              >{formatInt8(sequence.max_value, locale)}</Table.Cell
            >
            <Table.Cell>{sequence.cycle ? m.table_page_yes() : m.table_page_no()}</Table.Cell>
            {#if editable}
              <Table.Cell>
                <DropdownMenu.Root>
                  <Tooltip.Hint text={reason}>
                    <DropdownMenu.Trigger
                      class="flex size-7 items-center justify-center rounded hover:bg-muted"
                      aria-label={m.schema_edit_actions_for({ name: sequence.name })}
                      disabled={!access.allowed}
                      data-testid={`sequence-actions-${sequence.name}`}
                    >
                      <EllipsisIcon class="size-4" aria-hidden="true" />
                    </DropdownMenu.Trigger>
                  </Tooltip.Hint>
                  <DropdownMenu.Content align="end">
                    <DropdownMenu.Item
                      onSelect={() =>
                        show(
                          { mode: "alter", sequence },
                          m.schemas_edit_sequence({ name: sequence.name })
                        )}>{m.schema_edit_edit()}</DropdownMenu.Item
                    >
                    <DropdownMenu.Separator />
                    <DropdownMenu.Item
                      variant="destructive"
                      onSelect={() =>
                        show(
                          { mode: "drop", sequence },
                          m.schemas_drop_sequence({ name: sequence.name })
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
  {/snippet}
</AsyncView>
