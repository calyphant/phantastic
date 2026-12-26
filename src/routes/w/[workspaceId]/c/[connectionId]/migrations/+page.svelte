<script lang="ts">
  import { untrack } from "svelte";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { toApiError } from "#lib/api/index.ts";
  import ErrorState from "#lib/components/states/ErrorState.svelte";
  import { Skeleton } from "#lib/components/ui/skeleton/index.ts";
  import { can, connectionAccess } from "#lib/domain/access/can.ts";
  import { useAiState } from "#lib/features/ai/state.svelte.ts";
  import { useConnection } from "#lib/features/connections/overview/queries.svelte.ts";
  import { presentError } from "#lib/features/errors/present.ts";
  import ConflictBanner from "#lib/features/migrations/ConflictBanner.svelte";
  import LeaseBanner from "#lib/features/migrations/LeaseBanner.svelte";
  import { connectionLease } from "#lib/features/migrations/lease.svelte.ts";
  import Timeline from "#lib/features/migrations/timeline/Timeline.svelte";
  import { timelineRows } from "#lib/features/migrations/timeline/rows.svelte.ts";
  import { seedOf } from "#lib/features/workspace/settled.ts";
  import type { PageProps } from "./$types";

  // The Timeline page (Phase 6 tasks 21, 22, 25, 31). Rows, conflicts and the lease are seeded
  // from the server load, so the first paint makes no client request. `?table=` is the server's
  // `table_name` filter (D4): it lives in the URL so a link opens the same filtered list.

  let { data }: PageProps = $props();

  const live = useConnection(() => ({
    workspaceId: data.workspaceId,
    connection: data.connection,
    loadedAt: data.connectionLoadedAt,
  }));
  const ai = useAiState();
  $effect(() => {
    if (!ai) return;
    const connectionId = data.connection.id;
    const ready = live.current.schema_cache_ready ?? false;
    untrack(() => {
      ai.setContext({ connectionId, surface: "migrations", schemaCacheReady: ready });
    });
  });
  const tableName = $derived(page.url.searchParams.get("table") || null);

  const timeline = timelineRows(() => ({
    workspaceId: data.workspaceId,
    connectionId: data.connection.id,
    tableName,
    seed: seedOf(data.first, data.loadedAt) ?? null,
  }));
  const lease = connectionLease(() => ({
    workspaceId: data.workspaceId,
    connectionId: data.connection.id,
    rows: timeline.rows,
    seed: seedOf(data.lease, data.loadedAt) ?? null,
  }));

  const ctx = $derived({
    role: data.role,
    guest: data.access === "guest",
    impersonating: data.impersonating,
    connection: connectionAccess(live.current),
  });
  const access = $derived({
    apply: can("migration.apply", ctx),
    create: can("migration.create", ctx),
    revert: can("migration.revert", ctx),
  });

  // A clock for "started 3 minutes ago", ticking only while the lease is held.
  let now = $state(Date.now());
  $effect(() => {
    if (!lease.view.applying) return;
    now = Date.now();
    const timer = setInterval(() => (now = Date.now()), 30_000);
    return () => clearInterval(timer);
  });

  function chooseTable(table: string | null) {
    const url = new URL(page.url.href);
    if (table) url.searchParams.set("table", table);
    else url.searchParams.delete("table");
    // eslint-disable-next-line svelte/no-navigation-without-resolve -- the current page, query only
    void goto(`${url.pathname}${url.search}`, { replace: true, reset: false });
  }
</script>

<LeaseBanner view={lease.view} {now} />
<ConflictBanner
  workspaceId={data.workspaceId}
  connectionId={data.connection.id}
  seed={seedOf(data.conflicts, data.loadedAt) ?? null}
/>

{#if timeline.status === "pending"}
  <div class="grid gap-2" aria-busy="true" data-testid="timeline-loading">
    {#each [0, 1, 2, 3] as i (i)}<Skeleton class="h-16 w-full" />{/each}
  </div>
{:else if timeline.status === "error"}
  <ErrorState
    error={presentError(
      timeline.error ?? toApiError(null, new Response(null, { status: 0 })),
      {},
      {
        operation: "read",
      }
    )}
    onRetry={() => timeline.reload()}
  />
{:else}
  <Timeline
    workspaceId={data.workspaceId}
    connectionId={data.connection.id}
    {timeline}
    {tableName}
    ontablechange={chooseTable}
    {access}
    lease={lease.view}
    onqueued={(taskId) => lease.claim(taskId)}
  />
{/if}
