<script lang="ts">
  import DatabaseIcon from "@lucide/svelte/icons/database";
  import PlusIcon from "@lucide/svelte/icons/plus";
  import { createInfiniteQuery, createQuery } from "@tanstack/svelte-query";
  import { onDestroy } from "svelte";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import type { ConnectionPage, LimitsResponse, WorkspaceSummaryResponse } from "#lib/api/index.ts";
  import AsyncView from "#lib/components/async-view/AsyncView.svelte";
  import PageHeader from "#lib/components/page/PageHeader.svelte";
  import EmptyState from "#lib/components/states/EmptyState.svelte";
  import { Button, buttonVariants } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { Switch } from "#lib/components/ui/switch/index.ts";
  import { can, type AccessContext } from "#lib/domain/access/can.ts";
  import PlanLimitPrompt from "#lib/features/billing/limit/PlanLimitPrompt.svelte";
  import ConnectionCard from "#lib/features/connections/ConnectionCard.svelte";
  import { connectionsListQuery, flatten } from "#lib/features/connections/list/queries.ts";
  import { connectionMessages } from "#lib/features/connections/messages.ts";
  import { pageExists, pathOf } from "#lib/features/shell/routes.ts";
  import { limitsQuery, summaryQuery } from "#lib/features/workspace/board/queries.ts";
  import { seedOf, type Settled } from "#lib/features/workspace/settled.ts";
  import { m } from "#paraglide/messages.js";
  import type { PageProps } from "./$types";

  // The connections list (task 13): cards newest first, a name filter over what is loaded, the
  // backend's own "Needs attention" set (D12), and "Load more" while `total` says there is more
  // (D13). Adding is offered where `can()` allows it, and at the plan limit it says so instead.

  let { data }: PageProps = $props();

  const guest = $derived(data.access === "guest");
  const ctx = $derived<AccessContext>({ role: data.role, guest });

  const list = createInfiniteQuery(() =>
    connectionsListQuery(
      data.workspaceId,
      seedOf(data.first as Settled<ConnectionPage>, data.loadedAt)
    )
  );
  const summary = createQuery(() =>
    summaryQuery(
      data.workspaceId,
      !guest,
      seedOf(data.summary as Settled<WorkspaceSummaryResponse>, data.loadedAt)
    )
  );
  const createAccess = $derived(can("connections.create", ctx));
  const limits = createQuery(() =>
    limitsQuery(
      data.workspaceId,
      createAccess.allowed,
      seedOf(data.limits as Settled<LimitsResponse>, data.loadedAt)
    )
  );

  const total = $derived(list.data?.pages.at(-1)?.total ?? null);
  const cap = $derived(limits.data?.limits.connections ?? null);
  const atLimit = $derived(total !== null && cap !== null && total >= cap);
  const canAdd = $derived(createAccess.allowed && pageExists("/w/[workspaceId]/connections/new"));
  const newHref = $derived(
    canAdd ? pathOf("/w/[workspaceId]/connections/new", { workspaceId: data.workspaceId }) : null
  );
  const canWake = $derived(can("connections.ping", ctx).allowed);

  // Keep a local draft so rapid typing and whitespace are never overwritten by async goto().
  const urlQuery = $derived(page.url.searchParams.get("q") ?? "");
  let filter = $state(page.url.searchParams.get("q") ?? "");
  let lastWrittenQuery = page.url.searchParams.get("q") ?? "";
  let queryTimer: ReturnType<typeof setTimeout> | undefined;
  const attentionOnly = $derived(page.url.searchParams.get("attention") === "1");
  let showLimit = $state(false);

  $effect(() => {
    if (urlQuery !== lastWrittenQuery) {
      lastWrittenQuery = urlQuery;
      filter = urlQuery;
    }
  });

  onDestroy(() => {
    clearTimeout(queryTimer);
  });

  function setParams(next: { q?: string; attention?: boolean }) {
    const url = new URL(page.url.href);
    if (next.q !== undefined) {
      const normalized = next.q.trim();
      lastWrittenQuery = normalized;
      if (normalized) url.searchParams.set("q", normalized);
      else url.searchParams.delete("q");
    }
    if (next.attention !== undefined) {
      if (next.attention) url.searchParams.set("attention", "1");
      else url.searchParams.delete("attention");
    }
    // eslint-disable-next-line svelte/no-navigation-without-resolve -- same pathname with updated query
    void goto(`${url.pathname}${url.search}`, { replace: true, reset: false });
  }

  function onFilterInput(value: string) {
    filter = value;
    clearTimeout(queryTimer);
    queryTimer = setTimeout(() => setParams({ q: value }), 150);
  }

  const attention = $derived(summary.data?.connections_needing_attention ?? null);
  const attentionIds = $derived(new Set(attention?.items.map((item) => item.id) ?? []));
  const hiddenAttention = $derived(
    attention ? Math.max(0, attention.count - attention.items.length) : 0
  );
  // With the summary gone the filter is off and hidden, never shown empty (D12).
  const filtering = $derived(attentionOnly && attention !== null);

  const visible = (pages: ConnectionPage[]) => {
    const needle = filter.trim().toLowerCase();
    return flatten(pages).filter(
      (c) =>
        (!needle || c.name.toLowerCase().includes(needle)) && (!filtering || attentionIds.has(c.id))
    );
  };
</script>

<PageHeader title={m.conn_list_title()} lead={m.conn_list_lead()}>
  {#snippet actions()}
    {#if newHref && !atLimit}
      <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- built by pathOf -->
      <a href={newHref} class={buttonVariants()} data-testid="add-connection">
        <PlusIcon aria-hidden="true" />{m.conn_list_add()}
      </a>
    {:else if canAdd && atLimit}
      <Button
        variant="outline"
        aria-disabled="true"
        data-testid="add-connection"
        onclick={() => (showLimit = true)}
      >
        <PlusIcon aria-hidden="true" />{m.conn_list_add()}
      </Button>
    {/if}
  {/snippet}
</PageHeader>

{#if showLimit || (canAdd && atLimit)}
  <div class="mb-4">
    <PlanLimitPrompt
      limit="connections"
      limits={limits.data?.limits}
      used={total}
      workspaceId={data.workspaceId}
      canChangePlan={can("billing.manage", ctx).allowed}
    />
  </div>
{/if}

<AsyncView
  query={{ status: list.status, data: list.data?.pages, error: list.error, refetch: list.refetch }}
  messages={connectionMessages}
  isEmpty={(pages) => flatten(pages).length === 0}
>
  {#snippet empty()}
    <EmptyState
      icon={DatabaseIcon}
      title={m.conn_list_empty()}
      description={m.conn_list_empty_lead()}
    >
      {#snippet action()}
        {#if newHref && !atLimit}
          <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- built by pathOf -->
          <a href={newHref} class={buttonVariants()}>{m.conn_list_add()}</a>
        {/if}
      {/snippet}
    </EmptyState>
  {/snippet}
  {#snippet success(pages)}
    {@const shown = visible(pages)}
    {@const loaded = flatten(pages).length}
    <div class="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div class="flex flex-col gap-1.5 sm:w-72">
        <Label for="connection-filter">{m.conn_list_filter()}</Label>
        <Input
          id="connection-filter"
          type="search"
          value={filter}
          oninput={(event) => onFilterInput(event.currentTarget.value)}
          placeholder={m.conn_list_filter_placeholder()}
          autocomplete="off"
        />
      </div>
      {#if attention}
        <div class="flex flex-col items-start gap-1 sm:items-end">
          <div class="flex items-center gap-2">
            <Switch
              id="attention-only"
              checked={attentionOnly}
              onCheckedChange={(checked) => setParams({ attention: checked })}
            />
            <Label for="attention-only" data-testid="attention-toggle">
              {m.conn_list_attention({ count: attention.count })}
            </Label>
          </div>
          {#if attentionOnly && hiddenAttention > 0}
            <p class="text-xs text-text-secondary" data-testid="attention-more">
              {m.conn_list_attention_more({ count: hiddenAttention })}
            </p>
          {/if}
        </div>
      {:else if !guest && summary.status === "error"}
        <p class="text-xs text-text-secondary">{m.conn_list_attention_off()}</p>
      {/if}
    </div>

    {#if shown.length === 0}
      <p class="py-8 text-center text-sm text-text-secondary" role="status">
        {m.conn_list_none_match()}
      </p>
    {:else}
      <ul
        class="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3"
        aria-label={m.conn_list_label()}
      >
        {#each shown as connection (connection.id)}
          <li class="min-w-0">
            <ConnectionCard {connection} workspaceId={data.workspaceId} {canWake} />
          </li>
        {/each}
      </ul>
    {/if}

    <div class="mt-6 flex flex-col items-center gap-2">
      {#if total !== null}
        <p class="text-sm text-text-secondary" data-testid="list-count">
          {m.conn_list_shown({ shown: loaded, total })}
        </p>
      {/if}
      {#if list.hasNextPage}
        <Button
          variant="outline"
          onclick={() => list.fetchNextPage()}
          disabled={list.isFetchingNextPage}
          aria-busy={list.isFetchingNextPage}
          data-testid="load-more"
        >
          {list.isFetchingNextPage ? m.conn_list_loading_more() : m.conn_list_more()}
        </Button>
      {/if}
    </div>
  {/snippet}
</AsyncView>
