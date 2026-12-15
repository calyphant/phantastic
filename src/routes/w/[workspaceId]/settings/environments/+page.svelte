<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import { workspace } from "#lib/api/index.ts";
  import EmptyState from "#lib/components/states/EmptyState.svelte";
  import ErrorState from "#lib/components/states/ErrorState.svelte";
  import { Skeleton } from "#lib/components/ui/skeleton/index.ts";
  import Environments from "#lib/features/migrations/environments/Environments.svelte";
  import { environmentsQueryOptions } from "#lib/features/migrations/environments/environments.svelte.ts";
  import { presentError } from "#lib/features/errors/present.ts";
  import { seedFromLoad } from "#lib/features/query/seed.ts";
  import { m } from "#paraglide/messages.js";
  import type { PageProps } from "./$types";

  // The Environments settings page (Phase 6 task 64, D28): the workspace's environments in the
  // order returned, with the connections a new one can name. The server reads both; a failure of
  // either settles as an error state instead of blanking the page. Viewers read; admins change.

  let { data }: PageProps = $props();

  const scope = $derived(workspace(data.workspaceId));
  const query = createQuery(() => ({
    ...environmentsQueryOptions(scope),
    ...(data.environments.ok ? seedFromLoad(data.environments.data, data.loadedAt) : {}),
  }));
  const connections = $derived(
    data.connections.ok
      ? data.connections.data.items.map((item) => ({ id: item.id, name: item.name }))
      : []
  );
  const connectionsFailed = $derived(!data.connections.ok);
</script>

<svelte:head><title>{m.environments_title()}</title></svelte:head>

{#if query.isPending && !query.data}
  <Skeleton class="h-64 w-full" data-testid="environments-loading" />
{:else if query.isError || !data.environments.ok}
  <ErrorState
    error={presentError(
      query.error ?? new Error(m.environments_failed()),
      {},
      { operation: "read" }
    )}
    onRetry={() => void query.refetch()}
  />
{:else if query.data}
  {#if connectionsFailed}
    <p
      class="text-sm text-text-secondary"
      role="status"
      data-testid="environments-connections-failed"
    >
      {m.environments_connections_failed()}
    </p>
  {/if}
  <Environments
    workspaceId={data.workspaceId}
    role={data.role}
    environments={query.data}
    {connections}
  />
{:else}
  <EmptyState title={m.environments_empty()} />
{/if}
