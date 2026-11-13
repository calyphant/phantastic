<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/monitoring/storage/+page.svelte -->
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
  import RefreshCwIcon from "@lucide/svelte/icons/refresh-cw";
  import type {
    MonitoringTableMetric,
    MonitoringIndexMetric,
    MonitoringBloatMetric,
    MonitoringSeqScanMetric,
  } from "#lib/api/types.ts";

  const api = createCalyphantApi({ getAccessToken: () => readAccessToken() });

  const slug = $derived((page.data?.workspaceSlug as string | undefined) ?? "");
  const connId = $derived((page.data?.connectionId as string | undefined) ?? "");
  const billingTier = $derived(page.data?.workspace?.billing_tier as string | undefined);
  const isTeamPlus = $derived(isTeamPlusTier(billingTier));

  let activeTab = $state<"tables" | "indexes" | "bloat" | "seqscans">("tables");

  interface MetricSlice<T> {
    loading: boolean;
    error: string | null;
    restricted: boolean;
    restrictMsg: string | null;
    requiredRole: string | null;
    data: T[];
  }

  function emptySlice<T>(): MetricSlice<T> {
    return { loading: true, error: null, restricted: false, restrictMsg: null, requiredRole: null, data: [] };
  }

  let tables = $state<MetricSlice<MonitoringTableMetric>>(emptySlice());
  let indexes = $state<MetricSlice<MonitoringIndexMetric>>(emptySlice());
  let bloat = $state<MetricSlice<MonitoringBloatMetric>>(emptySlice());
  let seqScans = $state<MetricSlice<MonitoringSeqScanMetric>>(emptySlice());

  let indexFilter = $state<"all" | "unused">("all");

  async function loadTables() {
    if (!isTeamPlus) return;
    tables.loading = true;
    const r = await api.platform.monitoring.listTables(connId);
    if (r.ok) {
      if (r.data.restricted) {
        tables = { ...tables, restricted: true, restrictMsg: r.data.restriction_message ?? null, requiredRole: r.data.required_role ?? null, loading: false };
      } else {
        tables = { ...tables, restricted: false, data: r.data.data ?? [], loading: false };
      }
    } else {
      tables = { ...tables, error: r.error.error || "Failed to load tables.", loading: false };
      toast.error("Couldn't load tables", tables.error ?? undefined);
    }
  }

  async function loadIndexes() {
    if (!isTeamPlus) return;
    indexes.loading = true;
    const r = await api.platform.monitoring.listIndexes(connId);
    if (r.ok) {
      if (r.data.restricted) {
        indexes = { ...indexes, restricted: true, restrictMsg: r.data.restriction_message ?? null, requiredRole: r.data.required_role ?? null, loading: false };
      } else {
        indexes = { ...indexes, restricted: false, data: r.data.data ?? [], loading: false };
      }
    } else {
      indexes = { ...indexes, error: r.error.error || "Failed to load indexes.", loading: false };
      toast.error("Couldn't load indexes", indexes.error ?? undefined);
    }
  }

  async function loadBloat() {
    if (!isTeamPlus) return;
    bloat.loading = true;
    const r = await api.platform.monitoring.listBloat(connId);
    if (r.ok) {
      if (r.data.restricted) {
        bloat = { ...bloat, restricted: true, restrictMsg: r.data.restriction_message ?? null, requiredRole: r.data.required_role ?? null, loading: false };
      } else {
        bloat = { ...bloat, restricted: false, data: r.data.data ?? [], loading: false };
      }
    } else {
      bloat = { ...bloat, error: r.error.error || "Failed to load bloat stats.", loading: false };
      toast.error("Couldn't load bloat stats", bloat.error ?? undefined);
    }
  }

  async function loadSeqScans() {
    if (!isTeamPlus) return;
    seqScans.loading = true;
    const r = await api.platform.monitoring.listSeqScans(connId);
    if (r.ok) {
      if (r.data.restricted) {
        seqScans = { ...seqScans, restricted: true, restrictMsg: r.data.restriction_message ?? null, requiredRole: r.data.required_role ?? null, loading: false };
      } else {
        seqScans = { ...seqScans, restricted: false, data: r.data.data ?? [], loading: false };
      }
    } else {
      seqScans = { ...seqScans, error: r.error.error || "Failed to load sequential scans.", loading: false };
      toast.error("Couldn't load sequential scans", seqScans.error ?? undefined);
    }
  }

  function loadAll() {
    void loadTables();
    void loadIndexes();
    void loadBloat();
    void loadSeqScans();
  }

  onMount(loadAll);

  const filteredIndexes = $derived(
    indexFilter === "unused" ? indexes.data.filter((i) => i.is_unused) : indexes.data
  );

  function bloatStatus(pct: number): "healthy" | "warning" | "critical" {
    if (pct >= 30) return "critical";
    if (pct >= 15) return "warning";
    return "healthy";
  }
</script>

<svelte:head>
  <title>Monitoring — Storage</title>
</svelte:head>

{#if !isTeamPlus}
  <TierGateNotice requiredTier="team" workspaceSlug={slug} feature="Storage monitoring" variant="page" />
{:else}
  <div class="storage-page">
    <div class="storage-page__toolbar">
      <button type="button" class="btn btn-secondary btn-sm" onclick={loadAll}>
        <RefreshCwIcon size={14} />
        Refresh
      </button>
    </div>

    <Tabs bind:value={activeTab}>
      <TabsList>
        <TabsTrigger value="tables">Tables</TabsTrigger>
        <TabsTrigger value="indexes">
          Indexes
          {#if indexes.data.some((i) => i.is_unused)}
            <Badge variant="secondary">{indexes.data.filter((i) => i.is_unused).length} unused</Badge>
          {/if}
        </TabsTrigger>
        <TabsTrigger value="bloat">
          Bloat
          {#if bloat.data.some((b) => bloatStatus(b.bloat_ratio_pct) !== "healthy")}
            <Badge variant="destructive">{bloat.data.filter((b) => bloatStatus(b.bloat_ratio_pct) !== "healthy").length}</Badge>
          {/if}
        </TabsTrigger>
        <TabsTrigger value="seqscans">Sequential scans</TabsTrigger>
      </TabsList>

      <TabsContent value="tables">
        <MetricPanel
          loading={tables.loading}
          error={tables.error}
          restricted={tables.restricted}
          restrictionMessage={tables.restrictMsg}
          requiredRole={tables.requiredRole}
          empty={tables.data.length === 0}
          emptyTitle="No tables found"
          onRetry={loadTables}
        >
          {#snippet content()}
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Table</TableHead>
                  <TableHead>Total size</TableHead>
                  <TableHead>Table size</TableHead>
                  <TableHead>Index size</TableHead>
                  <TableHead>Rows (est.)</TableHead>
                  <TableHead>XID age</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {#each tables.data as t (t.table_name)}
                  <TableRow>
                    <TableCell class="mono">
                      {t.table_name}
                      {#if !t.has_indexes}<Badge variant="outline">no idx</Badge>{/if}
                    </TableCell>
                    <TableCell>{t.total_size}</TableCell>
                    <TableCell>{t.table_size}</TableCell>
                    <TableCell>{t.index_size}</TableCell>
                    <TableCell>{t.row_estimate.toLocaleString()}</TableCell>
                    <TableCell>{t.xid_age.toLocaleString()}</TableCell>
                  </TableRow>
                {/each}
              </TableBody>
            </Table>
          {/snippet}
        </MetricPanel>
      </TabsContent>

      <TabsContent value="indexes">
        <div class="filter-row">
          <button
            type="button"
            class="btn btn-sm"
            class:btn-primary={indexFilter === "all"}
            class:btn-secondary={indexFilter !== "all"}
            onclick={() => (indexFilter = "all")}
          >
            All
          </button>
          <button
            type="button"
            class="btn btn-sm"
            class:btn-primary={indexFilter === "unused"}
            class:btn-secondary={indexFilter !== "unused"}
            onclick={() => (indexFilter = "unused")}
          >
            Unused only
          </button>
        </div>

        <MetricPanel
          loading={indexes.loading}
          error={indexes.error}
          restricted={indexes.restricted}
          restrictionMessage={indexes.restrictMsg}
          requiredRole={indexes.requiredRole}
          empty={filteredIndexes.length === 0}
          emptyTitle="No matching indexes"
          onRetry={loadIndexes}
        >
          {#snippet content()}
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Index</TableHead>
                  <TableHead>Table</TableHead>
                  <TableHead>Size</TableHead>
                  <TableHead>Scans</TableHead>
                  <TableHead>Flags</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {#each filteredIndexes as idx (idx.index_name)}
                  <TableRow>
                    <TableCell class="mono">{idx.index_name}</TableCell>
                    <TableCell class="mono">{idx.table_name}</TableCell>
                    <TableCell>{idx.size}</TableCell>
                    <TableCell>{idx.scans.toLocaleString()}</TableCell>
                    <TableCell class="flags-cell">
                      {#if idx.is_primary}<Badge variant="secondary">PK</Badge>{/if}
                      {#if idx.is_unique}<Badge variant="outline">Unique</Badge>{/if}
                      {#if idx.is_unused}<Badge variant="destructive">Unused</Badge>{/if}
                    </TableCell>
                  </TableRow>
                {/each}
              </TableBody>
            </Table>
          {/snippet}
        </MetricPanel>
      </TabsContent>

      <TabsContent value="bloat">
        <MetricPanel
          loading={bloat.loading}
          error={bloat.error}
          restricted={bloat.restricted}
          restrictionMessage={bloat.restrictMsg}
          requiredRole={bloat.requiredRole}
          empty={bloat.data.length === 0}
          emptyTitle="No bloat data"
          onRetry={loadBloat}
        >
          {#snippet content()}
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Table</TableHead>
                  <TableHead>Size</TableHead>
                  <TableHead>Live rows</TableHead>
                  <TableHead>Dead rows</TableHead>
                  <TableHead>Bloat %</TableHead>
                  <TableHead>Last autovacuum</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {#each bloat.data as b (`${b.schemaname}.${b.tablename}`)}
                  <TableRow>
                    <TableCell class="mono">{b.schemaname}.{b.tablename}</TableCell>
                    <TableCell>{b.total_size}</TableCell>
                    <TableCell>{b.n_live_tup.toLocaleString()}</TableCell>
                    <TableCell>{b.n_dead_tup.toLocaleString()}</TableCell>
                    <TableCell>
                      <Badge variant={bloatStatus(b.bloat_ratio_pct) === "healthy" ? "outline" : bloatStatus(b.bloat_ratio_pct) === "warning" ? "secondary" : "destructive"}>
                        {b.bloat_ratio_pct.toFixed(1)}%
                      </Badge>
                    </TableCell>
                    <TableCell>{b.last_autovacuum ?? "Never"}</TableCell>
                  </TableRow>
                {/each}
              </TableBody>
            </Table>
          {/snippet}
        </MetricPanel>
      </TabsContent>

      <TabsContent value="seqscans">
        <MetricPanel
          loading={seqScans.loading}
          error={seqScans.error}
          restricted={seqScans.restricted}
          restrictionMessage={seqScans.restrictMsg}
          requiredRole={seqScans.requiredRole}
          empty={seqScans.data.length === 0}
          emptyTitle="No sequential scan data"
          onRetry={loadSeqScans}
        >
          {#snippet content()}
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Table</TableHead>
                  <TableHead>Seq scans</TableHead>
                  <TableHead>Index scans</TableHead>
                  <TableHead>Rows</TableHead>
                  <TableHead>Seq scan ratio</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {#each seqScans.data as s (`${s.schemaname}.${s.tablename}`)}
                  <TableRow>
                    <TableCell class="mono">{s.schemaname}.{s.tablename}</TableCell>
                    <TableCell>{s.seq_scan.toLocaleString()}</TableCell>
                    <TableCell>{s.idx_scan.toLocaleString()}</TableCell>
                    <TableCell>{s.n_live_tup.toLocaleString()}</TableCell>
                    <TableCell>{s.seq_scan_ratio_pct.toFixed(1)}%</TableCell>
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

<style>
  .storage-page {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }
  .storage-page__toolbar {
    display: flex;
    justify-content: flex-end;
  }
  .filter-row {
    display: flex;
    gap: var(--space-2);
    margin: var(--space-3) 0;
  }
  :global(.flags-cell) {
    display: flex;
    gap: 4px;
    flex-wrap: wrap;
  }
  :global(.mono) {
    font-family: var(--font-mono);
    font-size: 0.75rem;
  }
</style>
