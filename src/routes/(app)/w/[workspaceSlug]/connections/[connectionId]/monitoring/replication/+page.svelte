<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/monitoring/replication/+page.svelte -->
<script lang="ts">
  import { page } from "$app/state";
  import { onMount } from "svelte";
  import { createCalyphantApi } from "#lib/api/index.ts";
  import { readAccessToken } from "#lib/utils/auth-cookies.ts";
  import { toast } from "#lib/stores/toast.svelte.ts";
  import { isTeamPlusTier } from "#lib/utils/monitoring-tier.ts";
  import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "#lib/components/ui/table/index.ts";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import MetricPanel from "#lib/components/monitoring/MetricPanel.svelte";
  import TierGateNotice from "#lib/components/monitoring/TierGateNotice.svelte";
  import RefreshCwIcon from "@lucide/svelte/icons/refresh-cw";
  import type { MonitoringReplicationMetric } from "#lib/api/types.ts";

  const api = createCalyphantApi({ getAccessToken: () => readAccessToken() });

  const slug = $derived((page.data?.workspaceSlug as string | undefined) ?? "");
  const connId = $derived((page.data?.connectionId as string | undefined) ?? "");
  const billingTier = $derived(page.data?.workspace?.billing_tier as string | undefined);
  const isTeamPlus = $derived(isTeamPlusTier(billingTier));

  let loading = $state(true);
  let error = $state<string | null>(null);
  let restricted = $state(false);
  let restrictMsg = $state<string | null>(null);
  let requiredRole = $state<string | null>(null);
  let replicas = $state<MonitoringReplicationMetric[]>([]);

  async function load() {
    if (!isTeamPlus) return;
    loading = true;
    error = null;
    const r = await api.platform.monitoring.listReplication(connId);
    if (r.ok) {
      if (r.data.restricted) {
        restricted = true;
        restrictMsg = r.data.restriction_message ?? null;
        requiredRole = r.data.required_role ?? null;
      } else {
        restricted = false;
        replicas = r.data.data ?? [];
      }
    } else {
      error = r.error.error || "Failed to load replication status.";
      toast.error("Couldn't load replication status", error);
    }
    loading = false;
  }

  onMount(load);

  function lagStatus(seconds: number): "healthy" | "warning" | "critical" {
    if (seconds >= 60) return "critical";
    if (seconds >= 10) return "warning";
    return "healthy";
  }
</script>

<svelte:head>
  <title>Monitoring — Replication</title>
</svelte:head>

{#if !isTeamPlus}
  <TierGateNotice requiredTier="team" workspaceSlug={slug} feature="Replication monitoring" variant="page" />
{:else}
  <div class="replication-page">
    <div class="replication-page__toolbar">
      <button type="button" class="btn btn-secondary btn-sm" onclick={load}>
        <RefreshCwIcon size={14} />
        Refresh
      </button>
    </div>

    <MetricPanel
      {loading}
      {error}
      {restricted}
      restrictionMessage={restrictMsg}
      {requiredRole}
      empty={replicas.length === 0}
      emptyTitle="No replicas configured"
      emptySubtitle="This connection has no active streaming replicas."
      onRetry={load}
    >
      {#snippet content()}
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Client</TableHead>
              <TableHead>Application</TableHead>
              <TableHead>State</TableHead>
              <TableHead>Replay lag</TableHead>
              <TableHead>Write lag</TableHead>
              <TableHead>Flush lag</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {#each replicas as r (r.client_addr + r.application_name)}
              <TableRow>
                <TableCell class="mono">{r.client_addr}</TableCell>
                <TableCell>{r.application_name}</TableCell>
                <TableCell>{r.state}</TableCell>
                <TableCell>
                  <Badge variant={lagStatus(r.replay_lag_seconds) === "healthy" ? "outline" : lagStatus(r.replay_lag_seconds) === "warning" ? "secondary" : "destructive"}>
                    {r.replay_lag_seconds.toFixed(1)}s
                  </Badge>
                </TableCell>
                <TableCell>{r.write_lag_seconds.toFixed(1)}s</TableCell>
                <TableCell>{r.flush_lag_seconds.toFixed(1)}s</TableCell>
              </TableRow>
            {/each}
          </TableBody>
        </Table>
      {/snippet}
    </MetricPanel>
  </div>
{/if}

<style>
  .replication-page {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }
  .replication-page__toolbar {
    display: flex;
    justify-content: flex-end;
  }
  :global(.mono) {
    font-family: var(--font-mono);
    font-size: 0.75rem;
  }
</style>
