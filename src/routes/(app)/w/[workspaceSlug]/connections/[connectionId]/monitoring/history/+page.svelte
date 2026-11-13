<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/monitoring/history/+page.svelte -->
<script lang="ts">
  import { page } from "$app/state";
  import { onMount } from "svelte";
  import { createCalyphantApi } from "#lib/api/index.ts";
  import { readAccessToken } from "#lib/utils/auth-cookies.ts";
  import { toast } from "#lib/stores/toast.svelte.ts";
  import { isBusinessPlusTier } from "#lib/utils/monitoring-tier.ts";
  import { Card, CardContent, CardHeader, CardTitle } from "#lib/components/ui/card/index.ts";
  import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "#lib/components/ui/table/index.ts";
  import { Skeleton } from "#lib/components/ui/skeleton/index.ts";
  import TierGateNotice from "#lib/components/monitoring/TierGateNotice.svelte";
  import StatusBadge from "#lib/components/monitoring/StatusBadge.svelte";
  import TrendChart from "#lib/components/charts/TrendChart.svelte";
  import RefreshCwIcon from "@lucide/svelte/icons/refresh-cw";
  import type { MonitoringHistory } from "#lib/api/types.ts";

  const api = createCalyphantApi({ getAccessToken: () => readAccessToken() });

  const slug = $derived((page.data?.workspaceSlug as string | undefined) ?? "");
  const connId = $derived((page.data?.connectionId as string | undefined) ?? "");
  const billingTier = $derived(page.data?.workspace?.billing_tier as string | undefined);
  const isBusinessPlus = $derived(isBusinessPlusTier(billingTier));

  let hours = $state(24);
  let loading = $state(true);
  let error = $state<string | null>(null);
  let history = $state<MonitoringHistory | null>(null);

  async function load() {
    if (!isBusinessPlus) return;
    loading = true;
    error = null;
    const r = await api.platform.monitoring.getHistory(connId, { hours });
    if (r.ok) {
      history = r.data;
    } else {
      error = r.error.error || "Failed to load history.";
      toast.error("Couldn't load monitoring history", error);
    }
    loading = false;
  }

  onMount(load);

  $effect(() => {
    hours;
    if (isBusinessPlus) void load();
  });
</script>

<svelte:head>
  <title>Monitoring — History</title>
</svelte:head>

{#if !isBusinessPlus}
  <TierGateNotice requiredTier="mega_team" workspaceSlug={slug} feature="Historical trends" variant="page" />
{:else}
  <div class="history-page">
    <div class="history-page__toolbar">
      <label class="filter-field">
        <span>Range</span>
        <select class="input" bind:value={hours}>
          <option value={6}>Last 6 hours</option>
          <option value={24}>Last 24 hours</option>
          <option value={72}>Last 3 days</option>
          <option value={168}>Last 7 days</option>
          <option value={720}>Last 30 days</option>
        </select>
      </label>
      <button type="button" class="btn btn-secondary btn-sm" onclick={load}>
        <RefreshCwIcon size={14} />
        Refresh
      </button>
    </div>

    {#if loading}
      <Skeleton class="history-skeleton" />
    {:else if error}
      <Card class="history-error">
        <CardContent class="history-error__content">
          <p>{error}</p>
          <button type="button" class="btn btn-secondary btn-sm" onclick={load}>Try again</button>
        </CardContent>
      </Card>
    {:else if history}
      <Card>
        <CardHeader>
          <CardTitle>Health score trend</CardTitle>
        </CardHeader>
        <CardContent>
          <TrendChart points={history.trend} {hours} height={240} />
          {#if history.truncated}
            <p class="truncated-note">Showing a truncated window — narrow the range for full resolution.</p>
          {/if}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Snapshots</CardTitle>
        </CardHeader>
        <CardContent>
          {#if history.snapshots.length === 0}
            <p class="empty-note">No snapshots recorded yet in this window.</p>
          {:else}
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Collected at</TableHead>
                  <TableHead>Score</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Findings</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {#each history.snapshots as snap (snap.id)}
                  <TableRow>
                    <TableCell>{new Date(snap.collected_at).toLocaleString()}</TableCell>
                    <TableCell class="mono">{snap.score}</TableCell>
                    <TableCell><StatusBadge status={snap.overall_status} size="sm" /></TableCell>
                    <TableCell>{snap.finding_count}</TableCell>
                  </TableRow>
                {/each}
              </TableBody>
            </Table>
          {/if}
        </CardContent>
      </Card>
    {/if}
  </div>
{/if}

<style>
  .history-page {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }
  .history-page__toolbar {
    display: flex;
    align-items: flex-end;
    justify-content: flex-end;
    gap: var(--space-3);
  }
  .filter-field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 0.75rem;
    color: var(--text-secondary);
  }
  .filter-field .input {
    width: auto;
    min-width: 160px;
  }

  :global(.history-skeleton) {
    height: 240px;
    width: 100%;
  }

  :global(.history-error) {
    border-color: var(--error-border);
    background: var(--error-subtle);
  }
  :global(.history-error__content) {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-3);
    text-align: center;
  }
  :global(.history-error__content) p {
    color: var(--text-secondary);
    margin: 0;
  }

  .truncated-note {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: var(--space-2) 0 0;
  }
  .empty-note {
    font-size: 0.8125rem;
    color: var(--text-muted);
    margin: 0;
  }
  :global(.mono) {
    font-family: var(--font-mono);
  }
</style>
