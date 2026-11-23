<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import type {
    ConnectionPage,
    SummaryAttentionItem,
    WorkspaceSummaryResponse,
  } from "#lib/api/index.ts";
  import AsyncView from "#lib/components/async-view/AsyncView.svelte";
  import Unknown from "#lib/components/states/Unknown.svelte";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { formatRelative } from "#lib/domain/format/time.ts";
  import type { Seed } from "#lib/features/account/queries.ts";
  import { pageExists, pathOf } from "#lib/features/shell/routes.ts";
  import { m } from "#paraglide/messages.js";
  import { getLocale } from "#paraglide/runtime.js";
  import { workspaceMessages } from "../messages.ts";
  import BoardCard from "./BoardCard.svelte";
  import { boardConnectionsQuery, summaryQuery } from "./queries.ts";

  // The three summary cards (task 17): the exact `count` of each, up to 20 items, and "and N
  // more" past them. Approval and backup items carry only a connection id and are named from the
  // connection list, Unknown when it is not there (D13). A failed read shows an error with
  // Retry, never zeros. The page mounts this for members only (D1).

  let {
    workspaceId,
    summarySeed,
    connectionsSeed,
  }: {
    workspaceId: string;
    summarySeed?: Seed<WorkspaceSummaryResponse>;
    connectionsSeed?: Seed<ConnectionPage>;
  } = $props();

  const summary = createQuery(() => summaryQuery(workspaceId, true, summarySeed));
  const connections = createQuery(() => boardConnectionsQuery(workspaceId, true, connectionsSeed));
  const names = $derived(new Map((connections.data?.items ?? []).map((c) => [c.id, c.name])));

  const REASONS = {
    unreachable: m.board_reason_unreachable,
    degraded: m.board_reason_degraded,
    baseline_required: m.board_reason_baseline_required,
  } satisfies Record<SummaryAttentionItem["reason"], () => string>;

  const now = Date.now();
  const when = (iso: string) => formatRelative(iso, now, getLocale()) ?? iso;
  const connectionHref = (connectionId: string) =>
    pageExists("/w/[workspaceId]/c/[connectionId]")
      ? pathOf("/w/[workspaceId]/c/[connectionId]", { workspaceId, connectionId })
      : null;
  const more = (part: { count: number; items: readonly unknown[] }) =>
    Math.max(0, part.count - part.items.length);
</script>

{#snippet count(value: number)}
  <p class="text-3xl font-medium tabular-nums" data-testid="summary-count">{value}</p>
{/snippet}

{#snippet moreLine(part: { count: number; items: readonly unknown[] })}
  {#if more(part) > 0}
    <p class="text-sm text-text-secondary" data-testid="summary-more">
      {m.board_more({ count: more(part) })}
    </p>
  {/if}
{/snippet}

{#snippet connectionName(connectionId: string)}
  {@const name = names.get(connectionId)}
  {@const href = name ? connectionHref(connectionId) : null}
  {#if name}
    <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- built by pathOf -->
    {#if href}<a class="underline-offset-4 hover:underline" {href}>{name}</a>{:else}{name}{/if}
  {:else}
    <Unknown reason={m.board_unknown_connection()} />
  {/if}
{/snippet}

<BoardCard title={m.board_attention_title()} testid="card-attention">
  <AsyncView query={summary} messages={workspaceMessages}>
    {#snippet success(data)}
      {@const part = data.connections_needing_attention}
      {@render count(part.count)}
      {#if part.count === 0}
        <p class="text-sm text-text-secondary">{m.board_attention_none()}</p>
      {:else}
        <ul class="flex flex-col gap-1.5 text-sm">
          {#each part.items as item (item.id)}
            {@const href = connectionHref(item.id)}
            <li class="flex items-center justify-between gap-2">
              <span class="truncate">
                <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- built by pathOf -->
                {#if href}<a class="underline-offset-4 hover:underline" {href}>{item.name}</a
                  >{:else}{item.name}{/if}
              </span>
              <Badge variant="outline">{(REASONS[item.reason] ?? m.state_unknown)()}</Badge>
            </li>
          {/each}
        </ul>
        {@render moreLine(part)}
      {/if}
    {/snippet}
  </AsyncView>
</BoardCard>

<BoardCard
  title={m.board_backups_title()}
  description={summary.data
    ? m.board_backups_window({ days: summary.data.failed_backups.window_days })
    : undefined}
  testid="card-backups"
>
  <AsyncView query={summary} messages={workspaceMessages}>
    {#snippet success(data)}
      {@const part = data.failed_backups}
      {@render count(part.count)}
      {#if part.count === 0}
        <p class="text-sm text-text-secondary">{m.board_backups_none()}</p>
      {:else}
        <ul class="flex flex-col gap-1.5 text-sm">
          {#each part.items as item (item.id)}
            <li class="flex items-center justify-between gap-2">
              <span class="truncate">{@render connectionName(item.connection_id)}</span>
              <span class="shrink-0 text-xs text-text-secondary">{when(item.created_at)}</span>
            </li>
          {/each}
        </ul>
        {@render moreLine(part)}
      {/if}
    {/snippet}
  </AsyncView>
</BoardCard>

<BoardCard title={m.board_approvals_title()} testid="card-approvals">
  <AsyncView query={summary} messages={workspaceMessages}>
    {#snippet success(data)}
      {@const part = data.pending_approvals}
      {@render count(part.count)}
      {#if part.count === 0}
        <p class="text-sm text-text-secondary">{m.board_approvals_none()}</p>
      {:else}
        <ul class="flex flex-col gap-1.5 text-sm">
          {#each part.items as item (item.id)}
            <li class="flex items-center justify-between gap-2">
              <span class="truncate">{@render connectionName(item.connection_id)}</span>
              <span class="shrink-0 text-xs text-text-secondary">{when(item.created_at)}</span>
            </li>
          {/each}
        </ul>
        {@render moreLine(part)}
      {/if}
    {/snippet}
  </AsyncView>
</BoardCard>
