<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import { browserClient, getStorageConfig, getStorageSummary, workspace } from "#lib/api/index.ts";
  import ErrorState from "#lib/components/states/ErrorState.svelte";
  import { Skeleton } from "#lib/components/ui/skeleton/index.ts";
  import { backupKeys } from "#lib/features/backups/keys.ts";
  import StorageSettingsView from "#lib/features/backups/storage/StorageSettingsView.svelte";
  import { presentError } from "#lib/features/errors/present.ts";
  import { seedFromLoad } from "#lib/features/query/seed.ts";
  import { m } from "#paraglide/messages.js";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();
  const scope = $derived(workspace(data.workspaceId));

  const storageQuery = createQuery(() => ({
    queryKey: backupKeys.storage(scope),
    queryFn: ({ signal }) => getStorageConfig(browserClient(scope), signal),
    ...(data.storage.ok ? seedFromLoad(data.storage.data, data.loadedAt) : {}),
  }));

  const summaryQuery = createQuery(() => ({
    queryKey: backupKeys.storageSummary(scope),
    queryFn: ({ signal }) => getStorageSummary(browserClient(scope), signal),
    ...(data.summary.ok ? seedFromLoad(data.summary.data, data.loadedAt) : {}),
  }));
</script>

<svelte:head><title>{m.storage_title()}</title></svelte:head>

{#if storageQuery.isPending && !storageQuery.data}
  <Skeleton class="h-64 w-full" data-testid="storage-loading" />
{:else if storageQuery.isError}
  <ErrorState
    error={presentError(storageQuery.error, {}, { operation: "read" })}
    onRetry={() => void storageQuery.refetch()}
  />
{:else if storageQuery.data}
  <StorageSettingsView
    workspaceId={data.workspaceId}
    role={data.role}
    guest={data.access === "guest"}
    impersonating={data.impersonating}
    storage={storageQuery.data}
    summary={summaryQuery.data ?? null}
  />
{/if}
