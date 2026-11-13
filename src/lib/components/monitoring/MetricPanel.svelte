<!-- src/lib/components/monitoring/MetricPanel.svelte -->
<script lang="ts">
  import type { Snippet } from "svelte";
  import { Skeleton } from "#lib/components/ui/skeleton/index.ts";
  import RestrictedNotice from "./RestrictedNotice.svelte";
  import AlertTriangleIcon from "@lucide/svelte/icons/alert-triangle";
  import InboxIcon from "@lucide/svelte/icons/inbox";

  interface Props {
    loading: boolean;
    error?: string | null;
    restricted?: boolean;
    restrictionMessage?: string | null;
    requiredRole?: string | null;
    empty?: boolean;
    emptyTitle?: string;
    emptySubtitle?: string;
    onRetry?: () => void;
    skeletonRows?: number;
    content: Snippet;
  }

  let {
    loading,
    error = null,
    restricted = false,
    restrictionMessage = null,
    requiredRole = null,
    empty = false,
    emptyTitle = "Nothing here yet",
    emptySubtitle,
    onRetry,
    skeletonRows = 4,
    content,
  }: Props = $props();
</script>

{#if loading}
  <div class="metric-panel__skeleton">
    {#each Array(skeletonRows) as _, i (i)}
      <Skeleton class="metric-panel__skeleton-row" />
    {/each}
  </div>
{:else if error}
  <div class="metric-panel__error">
    <AlertTriangleIcon size={20} />
    <p>{error}</p>
    {#if onRetry}
      <button type="button" class="btn btn-secondary btn-sm" onclick={onRetry}>Try again</button>
    {/if}
  </div>
{:else if restricted}
  <RestrictedNotice message={restrictionMessage ?? "This metric is restricted for the connected role."} {requiredRole} />
{:else if empty}
  <div class="empty-state">
    <InboxIcon size={28} class="empty-state-icon" />
    <div>
      <p class="empty-state__title">{emptyTitle}</p>
      {#if emptySubtitle}
        <p class="empty-state__subtitle">{emptySubtitle}</p>
      {/if}
    </div>
  </div>
{:else}
  {@render content()}
{/if}

<style>
  .metric-panel__skeleton {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  :global(.metric-panel__skeleton-row) {
    height: 2.25rem;
    width: 100%;
  }

  .metric-panel__error {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-8);
    text-align: center;
    color: var(--error);
  }
  .metric-panel__error p {
    color: var(--text-secondary);
    font-size: 0.8125rem;
    margin: 0;
  }

  .empty-state__title {
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-secondary);
    margin: 0;
  }
  .empty-state__subtitle {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: var(--space-1) 0 0;
  }
</style>
