<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/monitoring/queries/+page.svelte -->
<script lang="ts">
  import { page } from "$app/state";
  import { onMount, onDestroy } from "svelte";
  import { createCalyphantApi } from "#lib/api/index.ts";
  import { readAccessToken } from "#lib/utils/auth-cookies.ts";
  import { toast } from "#lib/stores/toast.svelte.ts";
  import { isTeamPlusTier } from "#lib/utils/monitoring-tier.ts";
  import { Tabs, TabsList, TabsTrigger, TabsContent } from "#lib/components/ui/tabs/index.ts";
  import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "#lib/components/ui/table/index.ts";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import MetricPanel from "#lib/components/monitoring/MetricPanel.svelte";
  import TierGateNotice from "#lib/components/monitoring/TierGateNotice.svelte";
  import Drawer from "#lib/components/ui/Drawer.svelte";
  import RefreshCwIcon from "@lucide/svelte/icons/refresh-cw";
  import CopyIcon from "@lucide/svelte/icons/copy";
  import type { MonitoringQueryMetric, MonitoringLockMetric } from "#lib/api/types.ts";

  const api = createCalyphantApi({ getAccessToken: () => readAccessToken() });

  const slug = $derived((page.data?.workspaceSlug as string | undefined) ?? "");
  const connId = $derived((page.data?.connectionId as string | undefined) ?? "");
  const billingTier = $derived(page.data?.workspace?.billing_tier as string | undefined);
  const isTeamPlus = $derived(isTeamPlusTier(billingTier));

  let activeTab = $state<"slow" | "locks">("slow");
  let minMs = $state(100);
  let queryLimit = $state(25);
  let autoRefresh = $state(false);
  let refreshInterval: ReturnType<typeof setInterval> | null = null;

  let queriesLoading = $state(true);
  let queriesError = $state<string | null>(null);
  let queriesRestricted = $state(false);
  let queriesRestrictMsg = $state<string | null>(null);
  let queriesRequiredRole = $state<string | null>(null);
  let slowQueries = $state<MonitoringQueryMetric[]>([]);

  let locksLoading = $state(true);
  let locksError = $state<string | null>(null);
  let locksRestricted = $state(false);
  let locksRestrictMsg = $state<string | null>(null);
  let locksRequiredRole = $state<string | null>(null);
  let locks = $state<MonitoringLockMetric[]>([]);

  let selectedQuery = $state<MonitoringQueryMetric | null>(null);
  let selectedLock = $state<MonitoringLockMetric | null>(null);

  let queriesController: AbortController | null = null;
  let locksController: AbortController | null = null;

  async function loadQueries() {
    if (!isTeamPlus) return;
    queriesController?.abort();
    queriesController = new AbortController();
    queriesLoading = true;
    queriesError = null;

    const result = await api.platform.monitoring.listQueries(
      connId,
      { min_ms: minMs, limit: queryLimit },
      undefined,
      queriesController.signal
    );
    if (result.ok) {
      if (result.data.restricted) {
        queriesRestricted = true;
        queriesRestrictMsg = result.data.restriction_message ?? "This metric is restricted for the connected role.";
        queriesRequiredRole = result.data.required_role ?? null;
      } else {
        queriesRestricted = false;
        slowQueries = result.data.data ?? [];
      }
    } else if (result.meta.status !== 0) {
      queriesError = result.error.error || "Failed to load slow queries.";
      toast.error("Couldn't load slow queries", queriesError);
    }
    queriesLoading = false;
  }

  async function loadLocks() {
    if (!isTeamPlus) return;
    locksController?.abort();
    locksController = new AbortController();
    locksLoading = true;
    locksError = null;

    const result = await api.platform.monitoring.listLocks(connId, undefined, locksController.signal);
    if (result.ok) {
      if (result.data.restricted) {
        locksRestricted = true;
        locksRestrictMsg = result.data.restriction_message ?? "This metric is restricted for the connected role.";
        locksRequiredRole = result.data.required_role ?? null;
      } else {
        locksRestricted = false;
        const list = result.data.data ?? [];
        locks = [...list].sort((a, b) => Number(a.granted) - Number(b.granted));
      }
    } else if (result.meta.status !== 0) {
      locksError = result.error.error || "Failed to load locks.";
      toast.error("Couldn't load locks", locksError);
    }
    locksLoading = false;
  }

  function loadAll() {
    void loadQueries();
    void loadLocks();
  }

  function toggleAutoRefresh() {
    autoRefresh = !autoRefresh;
    if (autoRefresh) {
      refreshInterval = setInterval(loadAll, 10_000);
    } else if (refreshInterval) {
      clearInterval(refreshInterval);
      refreshInterval = null;
    }
  }

  async function copySql(sql: string) {
    await navigator.clipboard.writeText(sql);
    toast.success("Copied", "SQL copied to clipboard.");
  }

  function openInEditor(sql: string) {
    window.location.href = `/w/${slug}/connections/${connId}/queries?sql=${encodeURIComponent(sql)}`;
  }

  const blockedLocksCount = $derived(locks.filter((l) => !l.granted).length);

  onMount(() => {
    loadAll();
  });

  onDestroy(() => {
    if (refreshInterval) clearInterval(refreshInterval);
    queriesController?.abort();
    locksController?.abort();
  });

  $effect(() => {
    minMs;
    queryLimit;
    if (isTeamPlus) void loadQueries();
  });
</script>

<svelte:head>
  <title>Monitoring — Queries</title>
</svelte:head>

{#if !isTeamPlus}
  <TierGateNotice requiredTier="team" workspaceSlug={slug} feature="Query performance monitoring" variant="page" />
{:else}
  <div class="queries-page">
    <div class="queries-page__toolbar">
      <button type="button" class="btn btn-secondary btn-sm" class:btn-primary={autoRefresh} onclick={toggleAutoRefresh}>
        {autoRefresh ? "Live" : "Auto-refresh"}
      </button>
      <button type="button" class="btn btn-secondary btn-sm" onclick={loadAll}>
        <RefreshCwIcon size={14} />
        Refresh
      </button>
    </div>

    <Tabs bind:value={activeTab}>
      <TabsList>
        <TabsTrigger value="slow">
          Slow queries
          {#if slowQueries.length > 0}<Badge variant="secondary">{slowQueries.length}</Badge>{/if}
        </TabsTrigger>
        <TabsTrigger value="locks">
          Active locks
          {#if blockedLocksCount > 0}<Badge variant="destructive">{blockedLocksCount}</Badge>{/if}
        </TabsTrigger>
      </TabsList>

      <TabsContent value="slow">
        <div class="filters-row">
          <label class="filter-field">
            <span>Min duration</span>
            <select class="input" bind:value={minMs}>
              <option value={0}>Any</option>
              <option value={50}>50ms+</option>
              <option value={100}>100ms+</option>
              <option value={500}>500ms+</option>
              <option value={1000}>1s+</option>
            </select>
          </label>
          <label class="filter-field">
            <span>Limit</span>
            <select class="input" bind:value={queryLimit}>
              <option value={10}>10</option>
              <option value={25}>25</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
            </select>
          </label>
        </div>

        <MetricPanel
          loading={queriesLoading}
          error={queriesError}
          restricted={queriesRestricted}
          restrictionMessage={queriesRestrictMsg}
          requiredRole={queriesRequiredRole}
          empty={slowQueries.length === 0}
          emptyTitle="Nothing's dragging its feet"
          emptySubtitle="No queries matched the current threshold."
          onRetry={loadQueries}
        >
          {#snippet content()}
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Query</TableHead>
                  <TableHead>Calls</TableHead>
                  <TableHead>Avg</TableHead>
                  <TableHead>Max</TableHead>
                  <TableHead>Rows</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {#each slowQueries as q, i (i)}
                  <TableRow class="clickable-row" onclick={() => (selectedQuery = q)}>
                    <TableCell class="mono truncate-cell">{q.query}</TableCell>
                    <TableCell>{q.calls}</TableCell>
                    <TableCell>{q.avg_ms.toFixed(1)}ms</TableCell>
                    <TableCell>{q.max_ms.toFixed(1)}ms</TableCell>
                    <TableCell>{q.rows}</TableCell>
                  </TableRow>
                {/each}
              </TableBody>
            </Table>
          {/snippet}
        </MetricPanel>
      </TabsContent>

      <TabsContent value="locks">
        {#if blockedLocksCount > 0}
          <div class="lock-alert">{blockedLocksCount} lock{blockedLocksCount === 1 ? "" : "s"} currently blocked.</div>
        {/if}

        <MetricPanel
          loading={locksLoading}
          error={locksError}
          restricted={locksRestricted}
          restrictionMessage={locksRestrictMsg}
          requiredRole={locksRequiredRole}
          empty={locks.length === 0}
          emptyTitle="No active locks"
          onRetry={loadLocks}
        >
          {#snippet content()}
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>PID</TableHead>
                  <TableHead>Mode</TableHead>
                  <TableHead>Table</TableHead>
                  <TableHead>Granted</TableHead>
                  <TableHead>Duration</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {#each locks as lock, i (i)}
                  <TableRow class="clickable-row" onclick={() => (selectedLock = lock)}>
                    <TableCell class="mono">{lock.pid}</TableCell>
                    <TableCell>{lock.mode}</TableCell>
                    <TableCell class="mono">{lock.table_name}</TableCell>
                    <TableCell>
                      {#if lock.granted}
                        <Badge variant="outline">Granted</Badge>
                      {:else}
                        <Badge variant="destructive">Waiting</Badge>
                      {/if}
                    </TableCell>
                    <TableCell class="mono">{lock.duration}</TableCell>
                  </TableRow>
                {/each}
              </TableBody>
            </Table>
          {/snippet}
        </MetricPanel>
      </TabsContent>
    </Tabs>
  </div>
{/if}

<Drawer
  open={selectedQuery !== null}
  title="Query detail"
  subtitle={selectedQuery ? `${selectedQuery.calls} calls` : undefined}
  width="lg"
  onclose={() => (selectedQuery = null)}
>
  {#snippet body()}
    {#if selectedQuery}
      <pre class="sql-block">{selectedQuery.query}</pre>
      <div class="detail-stats">
        <div><span>Min</span><strong>{selectedQuery.min_ms.toFixed(1)}ms</strong></div>
        <div><span>Max</span><strong>{selectedQuery.max_ms.toFixed(1)}ms</strong></div>
        <div><span>Avg</span><strong>{selectedQuery.avg_ms.toFixed(1)}ms</strong></div>
        <div><span>Total</span><strong>{selectedQuery.total_ms.toFixed(1)}ms</strong></div>
        <div><span>Rows</span><strong>{selectedQuery.rows}</strong></div>
        <div><span>Cache hit</span><strong>{selectedQuery.cache_hit_pct.toFixed(1)}%</strong></div>
      </div>
    {/if}
  {/snippet}
  {#snippet footer()}
    {#if selectedQuery}
      <button type="button" class="btn btn-secondary btn-sm" onclick={() => selectedQuery && copySql(selectedQuery.query)}>
        <CopyIcon size={14} />
        Copy SQL
      </button>
      <button type="button" class="btn btn-primary btn-sm" onclick={() => selectedQuery && openInEditor(selectedQuery.query)}>
        Open in SQL editor
      </button>
    {/if}
  {/snippet}
</Drawer>

<Drawer
  open={selectedLock !== null}
  title="Lock detail"
  subtitle={selectedLock ? `PID ${selectedLock.pid}` : undefined}
  onclose={() => (selectedLock = null)}
>
  {#snippet body()}
    {#if selectedLock}
      <div class="detail-stats">
        <div><span>Mode</span><strong>{selectedLock.mode}</strong></div>
        <div><span>Lock type</span><strong>{selectedLock.locktype}</strong></div>
        <div><span>Table</span><strong class="mono">{selectedLock.table_name}</strong></div>
        <div><span>State</span><strong>{selectedLock.state}</strong></div>
        <div><span>Duration</span><strong>{selectedLock.duration}</strong></div>
        <div><span>Granted</span><strong>{selectedLock.granted ? "Yes" : "No"}</strong></div>
      </div>
      {#if selectedLock.query}
        <pre class="sql-block">{selectedLock.query}</pre>
      {/if}
    {/if}
  {/snippet}
</Drawer>

<style>
  .queries-page {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }

  .queries-page__toolbar {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-2);
  }

  .filters-row {
    display: flex;
    align-items: flex-end;
    gap: var(--space-4);
    margin: var(--space-3) 0;
  }
  .filter-field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 0.75rem;
    color: var(--text-secondary);
  }
  .filter-field select {
    width: auto;
    min-width: 100px;
  }

  .lock-alert {
    padding: var(--space-2) var(--space-3);
    background: var(--error-subtle);
    border: 1px solid var(--error-border);
    border-radius: var(--radius-md);
    color: var(--error);
    font-size: 0.8125rem;
    margin: var(--space-3) 0;
  }

  :global(.clickable-row) {
    cursor: pointer;
  }
  :global(.truncate-cell) {
    max-width: 320px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .mono {
    font-family: var(--font-mono);
    font-size: 0.75rem;
  }

  .detail-stats {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: var(--space-3);
  }
  .detail-stats div {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .detail-stats span {
    font-size: 0.6875rem;
    color: var(--text-muted);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .detail-stats strong {
    font-size: 0.875rem;
    color: var(--text-primary);
  }
</style>
