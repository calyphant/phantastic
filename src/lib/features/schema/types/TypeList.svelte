<script lang="ts">
  import EllipsisIcon from "@lucide/svelte/icons/ellipsis";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import ShapesIcon from "@lucide/svelte/icons/shapes";
  import { createQuery } from "@tanstack/svelte-query";
  import {
    browserClient,
    listUserTypes,
    workspace,
    type ConnectionResponse,
    type UserTypeListResponse,
  } from "#lib/api/index.ts";
  import AsyncView from "#lib/components/async-view/AsyncView.svelte";
  import CodeView from "#lib/components/code/CodeView.svelte";
  import EmptyState from "#lib/components/states/EmptyState.svelte";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.ts";
  import * as ToggleGroup from "#lib/components/ui/toggle-group/index.ts";
  import * as Tooltip from "#lib/components/ui/tooltip/index.ts";
  import { seedFromLoad } from "#lib/features/query/seed.ts";
  import { usePanelHost } from "#lib/features/shell/panel.svelte.ts";
  import { m } from "#paraglide/messages.js";
  import { schemaKeys } from "../keys.ts";
  import { schemaPageEditing } from "../page-editing.svelte.ts";
  import EnumPanel from "./EnumPanel.svelte";

  // One schema's user-defined types (Phase 5 task 72, D26), filtered in the page over the one
  // list. Enums take writes; domains and composites are read-only, and so is a type an extension
  // owns. Dropping an enum value is shown disabled with the reason and never sent.

  type Kind = UserTypeListResponse["types"][number]["kind"];
  type Filter = "all" | Kind;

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
    seed: { data: UserTypeListResponse; loadedAt: number } | null;
  } = $props();

  const scope = $derived(workspace(workspaceId));
  const query = createQuery(() => ({
    queryKey: schemaKeys.types(scope, connection.id, schema),
    queryFn: ({ signal }) => listUserTypes(browserClient(scope), connection.id, schema, signal),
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
  let filter = $state<Filter>("all");

  const KINDS: Record<Kind, () => string> = {
    enum: m.schemas_type_enum,
    domain: m.schemas_type_domain,
    composite: m.schemas_type_composite,
  };

  type Editor =
    { mode: "create" } | { mode: "add" | "rename" | "drop"; name: string; values: string[] };
  let open = $state<Editor | null>(null);
  function show(editor: Editor, title: string) {
    if (!host) return;
    open = editor;
    host.open({
      id: `enum:${editor.mode}:${schema}.${"name" in editor ? editor.name : ""}`,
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
      <EnumPanel
        {editing}
        mode={open.mode}
        name={"name" in open ? open.name : ""}
        values={"values" in open ? open.values : []}
      />
    {/key}
  {/if}
{/snippet}

<div class="mb-3 flex flex-wrap items-center gap-3">
  <ToggleGroup.Root
    type="single"
    value={filter}
    onValueChange={(next) => next && (filter = next as Filter)}
    aria-label={m.schemas_types_filter()}
    variant="outline"
  >
    <ToggleGroup.Item value="all">{m.schemas_types_all()}</ToggleGroup.Item>
    <ToggleGroup.Item value="enum">{m.schemas_types_enums()}</ToggleGroup.Item>
    <ToggleGroup.Item value="domain">{m.schemas_types_domains()}</ToggleGroup.Item>
    <ToggleGroup.Item value="composite">{m.schemas_types_composite()}</ToggleGroup.Item>
  </ToggleGroup.Root>
  {#if editable}
    <Tooltip.Hint text={reason} class="ml-auto">
      <Button
        size="sm"
        class="ml-auto"
        disabled={!access.allowed}
        onclick={() => show({ mode: "create" }, m.schemas_new_enum())}
        data-testid="new-enum"><PlusIcon aria-hidden="true" />{m.schemas_new_enum()}</Button
      >
    </Tooltip.Hint>
  {/if}
</div>

<AsyncView {query} isEmpty={(data) => data.types.length === 0}>
  {#snippet empty()}
    <EmptyState icon={ShapesIcon} title={m.schemas_types_empty({ schema })} />
  {/snippet}
  {#snippet success(data)}
    <ul class="grid gap-3" aria-label={m.schemas_types_label({ schema })} data-testid="types-list">
      {#each data.types.filter((t) => filter === "all" || t.kind === filter) as type (type.name)}
        <li class="rounded-lg border border-border p-3" data-testid={`type-${type.name}`}>
          <div class="flex flex-wrap items-center gap-2">
            <span class="font-mono font-medium">{type.name}</span>
            <Badge variant="outline">{KINDS[type.kind]()}</Badge>
            {#if type.comment}<span class="text-xs text-text-secondary">{type.comment}</span>{/if}
            {#if editable && type.kind === "enum" && !type.owning_extension}
              {@const values = type.values ?? []}
              <DropdownMenu.Root>
                <Tooltip.Hint text={reason} class="ml-auto">
                  <DropdownMenu.Trigger
                    class="ml-auto flex size-7 items-center justify-center rounded hover:bg-muted"
                    aria-label={m.schema_edit_actions_for({ name: type.name })}
                    disabled={!access.allowed}
                    data-testid={`enum-actions-${type.name}`}
                  >
                    <EllipsisIcon class="size-4" aria-hidden="true" />
                  </DropdownMenu.Trigger>
                </Tooltip.Hint>
                <DropdownMenu.Content align="end">
                  <DropdownMenu.Item
                    onSelect={() =>
                      show(
                        { mode: "add", name: type.name, values },
                        m.schemas_add_value({ name: type.name })
                      )}>{m.schemas_add_value({ name: type.name })}</DropdownMenu.Item
                  >
                  <DropdownMenu.Item
                    onSelect={() =>
                      show(
                        { mode: "rename", name: type.name, values },
                        m.schemas_rename_value({ name: type.name })
                      )}>{m.schemas_rename_value({ name: type.name })}</DropdownMenu.Item
                  >
                  <DropdownMenu.Item disabled title={m.schemas_enum_drop_value_reason()}>
                    <span class="grid">
                      <span>{m.schemas_enum_drop_value()}</span>
                      <span class="text-xs text-text-secondary"
                        >{m.schemas_enum_drop_value_reason()}</span
                      >
                    </span>
                  </DropdownMenu.Item>
                  <DropdownMenu.Separator />
                  <DropdownMenu.Item
                    variant="destructive"
                    onSelect={() =>
                      show(
                        { mode: "drop", name: type.name, values },
                        m.schemas_drop_enum({ name: type.name })
                      )}>{m.schema_edit_drop()}</DropdownMenu.Item
                  >
                </DropdownMenu.Content>
              </DropdownMenu.Root>
            {/if}
          </div>
          {#if type.owning_extension}
            <p class="mt-1 text-xs text-text-secondary">
              {m.schemas_type_extension({ name: type.owning_extension })}
            </p>
          {/if}
          {#if type.kind === "enum"}
            <ol class="mt-2 flex flex-wrap gap-1" data-testid="enum-values">
              {#each type.values ?? [] as value (value)}
                <li><Badge variant="secondary" class="font-mono">{value}</Badge></li>
              {/each}
            </ol>
          {:else if type.kind === "domain"}
            <p class="mt-2 text-sm">
              {m.schemas_type_base({ type: type.base_type ?? "" })}{type.not_null
                ? ` · ${m.schemas_type_not_null()}`
                : ""}{type.default ? ` · ${m.schemas_type_default({ value: type.default })}` : ""}
            </p>
            {#each type.checks ?? [] as check (check.name)}
              <div class="mt-2"><CodeView code={check.definition_sql} label={check.name} /></div>
            {/each}
          {:else}
            <dl class="mt-2 grid grid-cols-[auto_1fr] gap-x-3 font-mono text-xs">
              {#each type.attributes ?? [] as attribute (attribute.name)}
                <dt>{attribute.name}</dt>
                <dd class="text-text-secondary">{attribute.data_type}</dd>
              {/each}
            </dl>
          {/if}
        </li>
      {/each}
    </ul>
    <p class="mt-3 text-xs text-text-secondary">{m.schemas_type_read_only()}</p>
  {/snippet}
</AsyncView>
