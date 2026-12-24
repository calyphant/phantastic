<script lang="ts">
  import PuzzleIcon from "@lucide/svelte/icons/puzzle";
  import { createQuery } from "@tanstack/svelte-query";
  import { page } from "$app/state";
  import {
    browserClient,
    listExtensions,
    workspace,
    type ConnectionResponse,
    type ExtensionDetail,
    type ExtensionListResponse,
  } from "#lib/api/index.ts";
  import AsyncView from "#lib/components/async-view/AsyncView.svelte";
  import EmptyState from "#lib/components/states/EmptyState.svelte";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Table from "#lib/components/ui/table/index.ts";
  import * as ToggleGroup from "#lib/components/ui/toggle-group/index.ts";
  import * as Tooltip from "#lib/components/ui/tooltip/index.ts";
  import { can, connectionAccess } from "#lib/domain/access/can.ts";
  import { seedFromLoad } from "#lib/features/query/seed.ts";
  import { schemaPageEditing } from "#lib/features/schema/page-editing.svelte.ts";
  import { extensionsKeys } from "#lib/features/schema/keys.ts";
  import { usePanelHost } from "#lib/features/shell/panel.svelte.ts";
  import { m } from "#paraglide/messages.js";
  import ExtensionPanel from "./ExtensionPanel.svelte";

  // The extensions catalogue (Phase 5 task 82, D30): the counts as returned, filtered in the page.
  // `requires_superuser` is advisory and never checked first, since managed providers let ordinary
  // roles install extensions their catalogue marks superuser-only; the connection's
  // `can_manage_extensions` is the prediction, and neither disables Enable.

  type Filter = "all" | "installed" | "not_installed";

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
    /** Where an extension installs: the workspace default schema, else `public`. */
    schema: string;
    seed: { data: ExtensionListResponse; loadedAt: number } | null;
  } = $props();

  const scope = $derived(workspace(workspaceId));
  const query = createQuery(() => ({
    queryKey: extensionsKeys.list(scope, connection.id),
    queryFn: ({ signal }) => listExtensions(browserClient(scope), connection.id, signal),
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
  const access = $derived(
    can("extensions.change", {
      role,
      guest,
      impersonating,
      connection: connectionAccess(connection),
    })
  );
  const editable = $derived(!!host && (access.allowed || access.presentation === "disabled"));
  const reason = $derived(access.allowed ? undefined : access.blocker.label);
  const prediction = $derived(connection.capabilities?.privileges?.can_manage_extensions ?? null);

  let filter = $state<Filter>("all");
  // The column type picker links here with `?extension=` to point at the one it needs.
  const highlighted = $derived(page.url.searchParams.get("extension"));

  const shown = (list: readonly ExtensionDetail[]) =>
    list.filter((e) =>
      filter === "all" ? true : filter === "installed" ? e.installed : !e.installed
    );

  let open = $state<{ extension: ExtensionDetail; mode: "enable" | "remove" } | null>(null);
  function show(extension: ExtensionDetail, mode: "enable" | "remove") {
    if (!host) return;
    open = { extension, mode };
    host.open({
      id: `extension:${mode}:${extension.name}`,
      title:
        mode === "enable"
          ? m.extensions_enable({ name: extension.display_name })
          : m.extensions_remove({ name: extension.display_name }),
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
      <ExtensionPanel {editing} extension={open.extension} mode={open.mode} {schema} />
    {/key}
  {/if}
{/snippet}

<AsyncView {query}>
  {#snippet success(data)}
    <div class="mb-3 flex flex-wrap items-center gap-3">
      <ToggleGroup.Root
        type="single"
        value={filter}
        onValueChange={(next) => next && (filter = next as Filter)}
        aria-label={m.extensions_filter()}
        variant="outline"
      >
        <ToggleGroup.Item value="all">{m.extensions_all()}</ToggleGroup.Item>
        <ToggleGroup.Item value="installed">{m.extensions_installed()}</ToggleGroup.Item>
        <ToggleGroup.Item value="not_installed">{m.extensions_not_installed()}</ToggleGroup.Item>
      </ToggleGroup.Root>
      <span class="text-sm text-text-secondary" data-testid="extension-counts"
        >{m.extensions_counts({
          installed: data.installed_count,
          total: data.total_available,
        })}</span
      >
    </div>
    {#if prediction !== true}
      <p class="mb-3 text-xs text-text-secondary" data-testid="extension-prediction">
        {prediction === false
          ? m.extensions_prediction_refused()
          : m.extensions_prediction_unknown()}
      </p>
    {/if}
    {@const rows = shown(data.extensions)}
    {#if rows.length === 0}
      <EmptyState icon={PuzzleIcon} title={m.extensions_empty()} />
    {:else}
      <Table.Root data-testid="extensions-table" aria-label={m.extensions_label()}>
        <Table.Header>
          <Table.Row>
            <Table.Head>{m.extensions_col_name()}</Table.Head>
            <Table.Head>{m.extensions_col_category()}</Table.Head>
            <Table.Head>{m.extensions_col_version()}</Table.Head>
            <Table.Head>{m.extensions_col_description()}</Table.Head>
            {#if editable}<Table.Head class="w-28"
                ><span class="sr-only">{m.extensions_enable_action()}</span></Table.Head
              >{/if}
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {#each rows as extension (extension.name)}
            <!-- The row the link points at is marked for every reader, and scrolled to. -->
            <Table.Row
              data-testid={`extension-${extension.name}`}
              aria-current={highlighted === extension.name ? "true" : undefined}
              class={highlighted === extension.name ? "bg-muted" : undefined}
              {@attach (row) => {
                if (highlighted === extension.name) row.scrollIntoView({ block: "center" });
              }}
            >
              <Table.Cell>
                <span class="grid">
                  <span class="font-medium">{extension.display_name}</span>
                  <span class="font-mono text-xs text-text-secondary">{extension.name}</span>
                  <span class="flex flex-wrap gap-1">
                    {#if extension.installed}<Badge variant="secondary"
                        >{m.extensions_installed()}</Badge
                      >{/if}
                    {#if extension.requires_superuser}<Badge variant="outline"
                        >{m.extensions_superuser()}</Badge
                      >{/if}
                    {#if extension.is_curated === false}<Badge variant="outline"
                        >{m.extensions_uncurated()}</Badge
                      >{/if}
                  </span>
                </span>
              </Table.Cell>
              <Table.Cell class="text-xs">{extension.category ?? ""}</Table.Cell>
              <Table.Cell class="font-mono text-xs">
                {extension.installed_version ?? extension.default_version ?? ""}
              </Table.Cell>
              <Table.Cell class="text-xs text-text-secondary"
                >{extension.description ?? ""}</Table.Cell
              >
              {#if editable}
                <Table.Cell>
                  <Tooltip.Hint text={reason}>
                    <Button
                      size="sm"
                      variant={extension.installed ? "outline" : "default"}
                      disabled={!access.allowed}
                      onclick={() => show(extension, extension.installed ? "remove" : "enable")}
                      data-testid={`extension-action-${extension.name}`}
                      >{extension.installed
                        ? m.extensions_remove_action()
                        : m.extensions_enable_action()}</Button
                    >
                  </Tooltip.Hint>
                </Table.Cell>
              {/if}
            </Table.Row>
          {/each}
        </Table.Body>
      </Table.Root>
    {/if}
  {/snippet}
</AsyncView>
