<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import { page } from "$app/state";
  import { browserClient, getPromotionRun, workspace } from "#lib/api/index.ts";
  import ErrorState from "#lib/components/states/ErrorState.svelte";
  import { Skeleton } from "#lib/components/ui/skeleton/index.ts";
  import { presentError } from "#lib/features/errors/present.ts";
  import { migrationsKeys } from "#lib/features/migrations/keys.ts";
  import PromotionRun from "#lib/features/migrations/promotion/PromotionRun.svelte";
  import { seedFromLoad } from "#lib/features/query/seed.ts";
  import { m } from "#paraglide/messages.js";
  import type { PageProps } from "./$types";

  // One promotion run's wizard (Phase 6 task 67, D27). The run is read once by the server
  // load and seeded into the page's query, so a reload re-reads the run and lands on the same
  // step; the realtime frames of task 70 refetch it while the run moves. The target schema
  // chosen at the drift check rides in `?schema=` through import and apply.

  let { data, params }: PageProps = $props();

  const scope = $derived(workspace(data.workspaceId));
  // The schema the drift check chose; the steps read it from here, never from memory.
  const targetSchema = $derived(page.url.searchParams.get("schema"));
  const query = createQuery(() => ({
    queryKey: migrationsKeys.run(scope, params.runId),
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      getPromotionRun(browserClient(scope), params.runId, signal),
    ...seedFromLoad(data.run, data.loadedAt),
  }));
  const run = $derived(query.data ?? data.run);
</script>

<svelte:head><title>{m.promote_run_title()}</title></svelte:head>

{#if query.isPending && !run}
  <Skeleton class="h-64 w-full" data-testid="promotion-loading" />
{:else if query.isError}
  <ErrorState
    error={presentError(query.error, {}, { operation: "read" })}
    onRetry={() => void query.refetch()}
  />
{:else if run}
  <PromotionRun
    workspaceId={data.workspaceId}
    {run}
    {targetSchema}
    role={data.role}
    onChanged={() => query.refetch()}
  />
{/if}
