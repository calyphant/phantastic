<script lang="ts">
  import HistoryIcon from "@lucide/svelte/icons/history";
  import { createInfiniteQuery } from "@tanstack/svelte-query";
  import {
    browserClient,
    listEvents,
    workspace,
    type MigrationEventListResponse,
  } from "#lib/api/index.ts";
  import EmptyState from "#lib/components/states/EmptyState.svelte";
  import ErrorState from "#lib/components/states/ErrorState.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Skeleton } from "#lib/components/ui/skeleton/index.ts";
  import { formatAbsolute } from "#lib/domain/format/time.ts";
  import { presentError } from "#lib/features/errors/present.ts";
  import { getLocale } from "#paraglide/runtime.js";
  import { m } from "#paraglide/messages.js";
  import { migrationsKeys } from "../keys.ts";
  import { eventTypeLabel, historyEntry } from "./events.ts";

  // A migration's History tab (Phase 6 task 34): its governance events, newest first, paged by
  // the server's `total`. A governance frame naming this migration refetches the events key (D9).

  let {
    workspaceId,
    connectionId,
    migrationId,
  }: { workspaceId: string; connectionId: string; migrationId: string } = $props();

  const LIMIT = 50;
  const scope = $derived(workspace(workspaceId));
  const query = createInfiniteQuery(() => ({
    queryKey: migrationsKeys.events(scope, connectionId, { migration_id: migrationId }),
    queryFn: ({ pageParam, signal }: { pageParam: number; signal: AbortSignal }) =>
      listEvents(
        browserClient(scope),
        connectionId,
        {
          migration_id: migrationId,
          sort_by: "created_at",
          sort_direction: "desc",
          limit: LIMIT,
          offset: pageParam,
        },
        signal
      ),
    initialPageParam: 0,
    getNextPageParam: (last: MigrationEventListResponse) =>
      last.offset + last.items.length < last.total && last.items.length > 0
        ? last.offset + last.items.length
        : undefined,
  }));

  const events = $derived(query.data?.pages.flatMap((page) => page.items.map(historyEntry)) ?? []);
  const locale = getLocale();
</script>

<section aria-label={m.migrations_tab_history()} data-testid="history-tab">
  {#if query.status === "pending"}
    <div class="grid gap-2" aria-busy="true">
      {#each [0, 1, 2] as i (i)}<Skeleton class="h-12 w-full" />{/each}
    </div>
  {:else if query.status === "error"}
    <ErrorState
      error={presentError(query.error, {}, { operation: "read" })}
      onRetry={() => void query.refetch()}
    />
  {:else if events.length === 0}
    <EmptyState icon={HistoryIcon} title={m.migrations_history_empty()} />
  {:else}
    <ol class="grid gap-2">
      {#each events as event (event.id)}
        <li class="rounded-lg border border-border bg-card p-3" data-testid={`event-${event.id}`}>
          <div class="flex flex-wrap items-baseline gap-2">
            <span class="font-medium">{eventTypeLabel(event.type)}</span>
            <time class="text-xs text-text-secondary" datetime={event.at}
              >{formatAbsolute(event.at, undefined, locale)}</time
            >
          </div>
          {#if event.summary}<p class="mt-1 text-sm break-words">{event.summary}</p>{/if}
          {#if event.redacted.length > 0}
            <p class="mt-1 text-xs text-text-secondary">
              {m.migrations_history_redacted({ fields: event.redacted.join(", ") })}
            </p>
          {/if}
        </li>
      {/each}
    </ol>
    {#if query.hasNextPage}
      <div class="mt-3 flex justify-center">
        <Button
          variant="outline"
          disabled={query.isFetchingNextPage}
          onclick={() => void query.fetchNextPage()}
          >{query.isFetchingNextPage
            ? m.migrations_loading_more()
            : m.migrations_load_more()}</Button
        >
      </div>
    {/if}
  {/if}
</section>
