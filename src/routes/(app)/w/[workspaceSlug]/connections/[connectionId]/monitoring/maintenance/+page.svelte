<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/monitoring/maintenance/+page.svelte -->
<script lang="ts">
  import { page } from "$app/state";
  import { onMount } from "svelte";
  import { createCalyphantApi } from "#lib/api/index.ts";
  import { readAccessToken } from "#lib/utils/auth-cookies.ts";
  import { toast } from "#lib/stores/toast.svelte.ts";
  import { isTeamPlusTier } from "#lib/utils/monitoring-tier.ts";
  import { Tabs, TabsList, TabsTrigger, TabsContent } from "#lib/components/ui/tabs/index.ts";
  import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "#lib/components/ui/table/index.ts";
  import { Card, CardContent } from "#lib/components/ui/card/index.ts";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import MetricPanel from "#lib/components/monitoring/MetricPanel.svelte";
  import TierGateNotice from "#lib/components/monitoring/TierGateNotice.svelte";
  import RefreshCwIcon from "@lucide/svelte/icons/refresh-cw";
  import type {
    MonitoringVacuumMetric,
    MonitoringTransactionMetric,
    MonitoringXidMetric,
    MonitoringCheckpointsMetric,
    MonitoringTempFilesMetric,
  } from "#lib/api/types.ts";

  const api = createCalyphantApi({ getAccessToken: () => readAccessToken() });

  const slug = $derived((page.data?.workspaceSlug as string | undefined) ?? "");
  const connId = $derived((page.data?.connectionId as string | undefined) ?? "");
  const billingTier = $derived(page.data?.workspace?.billing_tier as string | undefined);
  const isTeamPlus = $derived(isTeamPlusTier(billingTier));

  let activeTab = $state<"vacuum" | "transactions" | "internals">("vacuum");

  let vacuumLoading = $state(true);
  let vacuumError = $state<string | null>(null);
  let vacuumRestricted = $state(false);
  let vacuumRestrictMsg = $state<string | null>(null);
  let vacuumRequiredRole = $state<string | null>(null);
  let vacuum = $state<MonitoringVacuumMetric[]>([]);

  let txLoading = $state(true);
  let txError = $state<string | null>(null);
  let txRestricted = $state(false);
  let txRestrictMsg = $state<string | null>(null);
  let txRequiredRole = $state<string | null>(null);
  let transactions = $state<MonitoringTransactionMetric[]>([]);

  let xid = $state<MonitoringXidMetric | null>(null);
  let xidRestricted = $state(false);
  let checkpoints = $state<MonitoringCheckpointsMetric | null>(null);
  let checkpointsRestricted = $state(false);
  let tempFiles = $state<MonitoringTempFilesMetric | null>(null);
  let tempFilesRestricted = $state(false);
  let internalsLoading = $state(true);

  async function loadVacuum() {
    if (!isTeamPlus) return;
    vacuumLoading = true;
    const r = await api.platform.monitoring.listVacuum(connId);
    if (r.ok) {
      if (r.data.restricted) {
        vacuumRestricted = true;
        vacuumRestrictMsg = r.data.restriction_message ?? null;
        vacuumRequiredRole = r.data.required_role ?? null;
      } else {
        vacuumRestricted = false;
        vacuum = r.data.data ?? [];
      }
    } else {
      vacuumError = r.error.error || "Failed to load vacuum stats.";
      toast.error("Couldn't load vacuum stats", vacuumError);
    }
    vacuumLoading = false;
  }

  async function loadTransactions() {
    if (!isTeamPlus) return;
    txLoading = true;
    const r = await api.platform.monitoring.listTransactions(connId);
    if (r.ok) {
      if (r.data.restricted) {
        txRestricted = true;
        txRestrictMsg = r.data.restriction_message ?? null;
        txRequiredRole = r.data.required_role ?? null;
      } else {
        txRestricted = false;
        transactions = [...(r.data.data ?? [])].sort((a, b) => b.txn_duration_seconds - a.txn_duration_seconds);
      }
    } else {
      txError = r.error.error || "Failed to load transactions.";
      toast.error("Couldn't load transactions", txError);
    }
    txLoading = false;
  }

  async function loadInternals() {
    if (!isTeamPlus) return;
    internalsLoading = true;
    const [xidResult, checkpointsResult, tempFilesResult] = await Promise.all([
      api.platform.monitoring.getXid(connId),
      api.platform.monitoring.getCheckpoints(connId),
      api.platform.monitoring.getTempFiles(connId),
    ]);
    if (xidResult.ok) {
      xidRestricted = xidResult.data.restricted;
      xid = xidResult.data.data;
    }
    if (checkpointsResult.ok) {
      checkpointsRestricted = checkpointsResult.data.restricted;
      checkpoints = checkpointsResult.data.data;
    }
    if (tempFilesResult.ok) {
      tempFilesRestricted = tempFilesResult.data.restricted;
      tempFiles = tempFilesResult.data.data;
    }
    internalsLoading = false;
  }

  function loadAll() {
    void loadVacuum();
    void loadTransactions();
    void loadInternals();
  }

  onMount(loadAll);

  function xidStatus(pct: number): "healthy" | "warning" | "critical" {
    if (pct >= 80) return "critical";
    if (pct >= 50) return "warning";
    return "healthy";
  }

  function formatDuration(seconds: number): string {
    if (seconds < 60) return `${seconds.toFixed(0)}s`;
    if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${Math.round(seconds % 60)}s`;
    return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`;
  }

  function formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    const units = ["KB", "MB", "GB", "TB"];
    let value = bytes;
    let i = -1;
    do {
      value /= 1024;
      i++;
    } while (value >= 1024 && i < units.length - 1);
    return `${value.toFixed(1)} ${units[i]}`;
  }
</script>

<svelte:head>
  <title>Monitoring — Maintenance</title>
</svelte:head>

{#if !isTeamPlus}
  <TierGateNotice requiredTier="team" workspaceSlug={slug} feature="Maintenance monitoring" variant="page" />
{:else}
  <div class="maintenance-page">
    <div class="maintenance-page__toolbar">
      <button type="button" class="btn btn-secondary btn-sm" onclick={loadAll}>
        <RefreshCwIcon size={14} />
        Refresh
      </button>
    </div>

    <Tabs bind:value={activeTab}>
      <TabsList>
        <TabsTrigger value="vacuum">Vacuum activity</TabsTrigger>
        <TabsTrigger value="transactions">
          Transactions
          {#if transactions.some((t) => t.txn_duration_seconds > 60)}
            <Badge variant="destructive">{transactions.filter((t) => t.txn_duration_seconds > 60).length} long-running</Badge>
          {/if}
        </TabsTrigger>
        <TabsTrigger value="internals">Engine internals</TabsTrigger>
      </TabsList>

      <TabsContent value="vacuum">
        <MetricPanel
          loading={vacuumLoading}
          error={vacuumError}
          restricted={vacuumRestricted}
          restrictionMessage={vacuumRestrictMsg}
          requiredRole={vacuumRequiredRole}
          empty={vacuum.length === 0}
          emptyTitle="No vacuum data"
          onRetry={loadVacuum}
        >
          {#snippet content()}
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Table</TableHead>
                  <TableHead>Live / dead rows</TableHead>
                  <TableHead>Dead ratio</TableHead>
                  <TableHead>Last autovacuum</TableHead>
                  <TableHead>Autovacuum count</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {#each vacuum as v (`${v.schemaname}.${v.tablename}`)}
                  <TableRow>
                    <TableCell class="mono">{v.schemaname}.{v.tablename}</TableCell>
                    <TableCell>{v.n_live_tup.toLocaleString()} / {v.n_dead_tup.toLocaleString()}</TableCell>
                    <TableCell>
                      <Badge variant={v.dead_ratio_pct >= 20 ? "destructive" : v.dead_ratio_pct >= 10 ? "secondary" : "outline"}>
                        {v.dead_ratio_pct.toFixed(1)}%
                      </Badge>
                    </TableCell>
                    <TableCell>{v.last_autovacuum ?? "Never"}</TableCell>
                    <TableCell>{v.autovacuum_count}</TableCell>
                  </TableRow>
                {/each}
              </TableBody>
            </Table>
          {/snippet}
        </MetricPanel>
      </TabsContent>

      <TabsContent value="transactions">
        <MetricPanel
          loading={txLoading}
          error={txError}
          restricted={txRestricted}
          restrictionMessage={txRestrictMsg}
          requiredRole={txRequiredRole}
          empty={transactions.length === 0}
          emptyTitle="No active transactions"
          onRetry={loadTransactions}
        >
          {#snippet content()}
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>PID</TableHead>
                  <TableHead>User</TableHead>
                  <TableHead>State</TableHead>
                  <TableHead>Txn duration</TableHead>
                  <TableHead>Query</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {#each transactions as t (t.pid)}
                  <TableRow>
                    <TableCell class="mono">{t.pid}</TableCell>
                    <TableCell>{t.usename}</TableCell>
                    <TableCell>{t.state}</TableCell>
                    <TableCell>
                      <Badge variant={t.txn_duration_seconds > 300 ? "destructive" : t.txn_duration_seconds > 60 ? "secondary" : "outline"}>
                        {formatDuration(t.txn_duration_seconds)}
                      </Badge>
                    </TableCell>
                    <TableCell class="mono truncate-cell">{t.query}</TableCell>
                  </TableRow>
                {/each}
              </TableBody>
            </Table>
          {/snippet}
        </MetricPanel>
      </TabsContent>

      <TabsContent value="internals">
        {#if internalsLoading}
          <p class="internals-loading">Loading…</p>
        {:else}
          <div class="internals-grid">
            <Card>
              <CardContent class="internal-block">
                <p class="internal-block__title">Transaction ID (XID)</p>
                {#if xidRestricted}
                  <p class="internal-block__restricted">Restricted for this role.</p>
                {:else if xid}
                  <p class="internal-block__value">
                    <Badge variant={xidStatus(xid.xid_percent_used) === "healthy" ? "outline" : xidStatus(xid.xid_percent_used) === "warning" ? "secondary" : "destructive"}>
                      {xid.xid_percent_used.toFixed(1)}% used
                    </Badge>
                  </p>
                  <p class="internal-block__meta">Age: {xid.xid_age.toLocaleString()} · Remaining: {xid.xids_remaining.toLocaleString()}</p>
                {/if}
              </CardContent>
            </Card>

            <Card>
              <CardContent class="internal-block">
                <p class="internal-block__title">Checkpoints</p>
                {#if checkpointsRestricted}
                  <p class="internal-block__restricted">Restricted for this role.</p>
                {:else if checkpoints}
                  <p class="internal-block__value">
                    <Badge variant={checkpoints.requested_checkpoint_pct >= 50 ? "destructive" : "outline"}>
                      {checkpoints.requested_checkpoint_pct.toFixed(1)}% requested
                    </Badge>
                  </p>
                  <p class="internal-block__meta">
                    Timed: {checkpoints.checkpoints_timed.toLocaleString()} · Requested: {checkpoints.checkpoints_req.toLocaleString()}
                  </p>
                {/if}
              </CardContent>
            </Card>

            <Card>
              <CardContent class="internal-block">
                <p class="internal-block__title">Temp files &amp; deadlocks</p>
                {#if tempFilesRestricted}
                  <p class="internal-block__restricted">Restricted for this role.</p>
                {:else if tempFiles}
                  <p class="internal-block__value">
                    <Badge variant={tempFiles.deadlocks > 0 ? "destructive" : "outline"}>
                      {tempFiles.deadlocks} deadlock{tempFiles.deadlocks === 1 ? "" : "s"}
                    </Badge>
                  </p>
                  <p class="internal-block__meta">
                    {tempFiles.temp_files.toLocaleString()} temp files · {formatBytes(tempFiles.temp_bytes)}
                  </p>
                {/if}
              </CardContent>
            </Card>
          </div>
        {/if}
      </TabsContent>
    </Tabs>
  </div>
{/if}

<style>
  .maintenance-page {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }
  .maintenance-page__toolbar {
    display: flex;
    justify-content: flex-end;
  }
  :global(.mono) {
    font-family: var(--font-mono);
    font-size: 0.75rem;
  }
  :global(.truncate-cell) {
    max-width: 320px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .internals-loading {
    padding: var(--space-6);
    text-align: center;
    color: var(--text-muted);
    font-size: 0.8125rem;
  }

  .internals-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    gap: var(--space-3);
  }
  :global(.internal-block) {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .internal-block__title {
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--text-secondary);
    margin: 0;
  }
  .internal-block__value {
    margin: 0;
  }
  .internal-block__meta {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
  }
  .internal-block__restricted {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
    font-style: italic;
  }
</style>
