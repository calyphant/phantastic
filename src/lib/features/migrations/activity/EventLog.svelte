<script lang="ts">
  import { createInfiniteQuery } from "@tanstack/svelte-query";
  import {
    browserClient,
    listEvents,
    workspace,
    type MigrationEventListResponse,
  } from "#lib/api/index.ts";
  import EmptyState from "#lib/components/states/EmptyState.svelte";
  import ErrorState from "#lib/components/states/ErrorState.svelte";
  import HistoryIcon from "@lucide/svelte/icons/history";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import { Skeleton } from "#lib/components/ui/skeleton/index.ts";
  import { formatAbsolute } from "#lib/domain/format/time.ts";
  import { presentError } from "#lib/features/errors/present.ts";
  import { getLocale } from "#paraglide/runtime.js";
  import { m } from "#paraglide/messages.js";
  import { migrationsKeys } from "../keys.ts";
  import { EVENT_TYPES, activityEntry, eventTypeLabel } from "./events.ts";

  // The Activity event log (Phase 6 task 76, D30): the connection's governance events, newest
  // first, paged by the server's `total`. Filters and sort are sent to the server (the client
  // never sorts the events itself, guide rule 1); text and date filters apply on submit, so a
  // keystroke never fires a request. A legacy row shows its stored payload as recorded (C39).

  let { workspaceId, connectionId }: { workspaceId: string; connectionId: string } = $props();

  const LIMIT = 50;
  const id = $props.id();
  const scope = $derived(workspace(workspaceId));

  interface Draft {
    type: string;
    actor: string;
    after: string;
    before: string;
  }
  let draft = $state<Draft>({ type: "all", actor: "", after: "", before: "" });
  let applied = $state<Draft>({ type: "all", actor: "", after: "", before: "" });
  let sortBy = $state<"created_at" | "event_type">("created_at");
  let sortDirection = $state<"asc" | "desc">("desc");

  const filters = $derived({
    ...(applied.type !== "all" ? { event_type: applied.type } : {}),
    ...(applied.actor.trim() !== "" ? { actor_id: applied.actor.trim() } : {}),
    ...(applied.after !== "" ? { created_after: `${applied.after}T00:00:00.000Z` } : {}),
    ...(applied.before !== "" ? { created_before: `${applied.before}T23:59:59.999Z` } : {}),
    sort_by: sortBy,
    sort_direction: sortDirection,
    limit: LIMIT,
  });

  const query = createInfiniteQuery(() => ({
    queryKey: migrationsKeys.events(scope, connectionId, filters),
    queryFn: ({ pageParam, signal }: { pageParam: number; signal: AbortSignal }) =>
      listEvents(browserClient(scope), connectionId, { ...filters, offset: pageParam }, signal),
    initialPageParam: 0,
    getNextPageParam: (last: MigrationEventListResponse) =>
      last.offset + last.items.length < last.total && last.items.length > 0
        ? last.offset + last.items.length
        : undefined,
  }));

  const events = $derived(query.data?.pages.flatMap((page) => page.items.map(activityEntry)) ?? []);
  const total = $derived(query.data?.pages[0]?.total ?? 0);
  const locale = getLocale();

  function applyFilters(event: SubmitEvent) {
    event.preventDefault();
    applied = { ...draft };
  }
</script>

<section aria-label={m.migrations_tab_activity()} data-testid="activity-events">
  <form
    class="mb-4 grid gap-3 rounded-lg border border-border bg-surface p-3 sm:grid-cols-2 lg:grid-cols-4"
    onsubmit={applyFilters}
  >
    <div class="grid gap-2">
      <Label for="{id}-type">{m.migrations_activity_events_type()}</Label>
      <Select.Root
        type="single"
        value={draft.type}
        onValueChange={(next) => next && (draft.type = next)}
      >
        <Select.Trigger
          aria-label={m.migrations_activity_events_type()}
          data-testid="event-filter-type"
          >{draft.type === "all"
            ? m.migrations_activity_events_type_all()
            : eventTypeLabel(draft.type)}</Select.Trigger
        >
        <Select.Content>
          <Select.Item value="all" label={m.migrations_activity_events_type_all()} />
          {#each EVENT_TYPES as type (type)}
            <Select.Item value={type} label={eventTypeLabel(type)} />
          {/each}
        </Select.Content>
      </Select.Root>
    </div>
    <div class="grid gap-2">
      <Label for="{id}-actor">{m.migrations_activity_events_actor()}</Label>
      <Input
        id="{id}-actor"
        bind:value={draft.actor}
        placeholder={m.migrations_activity_events_actor_placeholder()}
        data-testid="event-filter-actor"
      />
    </div>
    <div class="grid gap-2">
      <Label for="{id}-after">{m.migrations_activity_events_after()}</Label>
      <Input
        id="{id}-after"
        type="date"
        bind:value={draft.after}
        data-testid="event-filter-after"
      />
    </div>
    <div class="grid gap-2">
      <Label for="{id}-before">{m.migrations_activity_events_before()}</Label>
      <Input
        id="{id}-before"
        type="date"
        bind:value={draft.before}
        data-testid="event-filter-before"
      />
    </div>
    <div class="grid gap-2">
      <Label for="{id}-sort-by">{m.migrations_activity_events_sort_by()}</Label>
      <Select.Root
        type="single"
        value={sortBy}
        onValueChange={(next) => next && (sortBy = next as "created_at" | "event_type")}
      >
        <Select.Trigger
          aria-label={m.migrations_activity_events_sort_by()}
          data-testid="event-sort-by"
          >{sortBy === "created_at"
            ? m.migrations_activity_events_sort_created()
            : m.migrations_activity_events_sort_type()}</Select.Trigger
        >
        <Select.Content>
          <Select.Item value="created_at" label={m.migrations_activity_events_sort_created()} />
          <Select.Item value="event_type" label={m.migrations_activity_events_sort_type()} />
        </Select.Content>
      </Select.Root>
    </div>
    <div class="grid gap-2">
      <Label for="{id}-sort-direction">{m.migrations_activity_events_sort_direction()}</Label>
      <Select.Root
        type="single"
        value={sortDirection}
        onValueChange={(next) => next && (sortDirection = next as "asc" | "desc")}
      >
        <Select.Trigger
          aria-label={m.migrations_activity_events_sort_direction()}
          data-testid="event-sort-direction"
          >{sortDirection === "desc"
            ? m.migrations_activity_events_newest()
            : m.migrations_activity_events_oldest()}</Select.Trigger
        >
        <Select.Content>
          <Select.Item value="desc" label={m.migrations_activity_events_newest()} />
          <Select.Item value="asc" label={m.migrations_activity_events_oldest()} />
        </Select.Content>
      </Select.Root>
    </div>
    <div class="flex items-end">
      <Button type="submit" data-testid="event-filter-apply">
        {m.migrations_activity_events_apply()}
      </Button>
    </div>
  </form>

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
    <EmptyState icon={HistoryIcon} title={m.migrations_activity_events_empty()} />
  {:else}
    <ol class="grid gap-2">
      {#each events as event (event.id)}
        <li class="rounded-lg border border-border bg-card p-3" data-testid={`event-${event.id}`}>
          <div class="flex flex-wrap items-baseline gap-2">
            <span class="font-medium">{event.label}</span>
            <time class="text-xs text-text-secondary" datetime={event.at}
              >{formatAbsolute(event.at, undefined, locale)}</time
            >
          </div>
          {#if event.summary}<p class="mt-1 text-sm break-words">{event.summary}</p>{/if}
          {#if event.recorded}
            <p class="mt-1 text-xs text-text-secondary">
              {m.migrations_activity_events_recorded()}
            </p>
            <pre class="mt-1 overflow-x-auto rounded bg-surface-subtle p-2 text-xs"><code
                >{JSON.stringify(event.payload, null, 2)}</code
              ></pre>
          {/if}
          {#if event.redacted.length > 0}
            <p class="mt-1 text-xs text-text-secondary">
              {m.migrations_history_redacted({ fields: event.redacted.join(", ") })}
            </p>
          {/if}
        </li>
      {/each}
    </ol>
    <p class="mt-3 text-sm text-text-secondary" data-testid="event-showing">
      {m.migrations_activity_events_showing({ shown: events.length, total })}
    </p>
    {#if query.hasNextPage}
      <div class="mt-3 flex justify-center">
        <Button
          variant="outline"
          disabled={query.isFetchingNextPage}
          onclick={() => void query.fetchNextPage()}
          data-testid="event-load-more"
        >
          {query.isFetchingNextPage
            ? m.migrations_loading_more()
            : m.migrations_load_more()}</Button
        >
      </div>
    {/if}
  {/if}
</section>
