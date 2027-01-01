<script lang="ts">
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import ActivityIcon from "@lucide/svelte/icons/activity";
  import AlertTriangleIcon from "@lucide/svelte/icons/alert-triangle";
  import CheckCircle2Icon from "@lucide/svelte/icons/check-circle-2";
  import InfoIcon from "@lucide/svelte/icons/info";
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import RefreshCwIcon from "@lucide/svelte/icons/refresh-cw";
  import { LineChart, PieChart } from "layerchart";
  import { toast } from "svelte-sonner";
  import {
    applyMonitoringRecommendation,
    browserClient,
    classifyMonitoringFailure,
    getMonitoringBloat,
    getMonitoringCache,
    getMonitoringCheckpoints,
    getMonitoringConnections,
    getMonitoringHealthReport,
    getMonitoringHistory,
    getMonitoringIndexes,
    getMonitoringLocks,
    getMonitoringOverview,
    getMonitoringQueries,
    getMonitoringRecommendations,
    getMonitoringReplication,
    getMonitoringSeqScans,
    getMonitoringTables,
    getMonitoringTempFiles,
    getMonitoringTransactions,
    getMonitoringVacuum,
    getMonitoringXid,
    workspace,
    type ConnectionResponse,
    type DiagnosticFinding,
    type HealthReport,
    type HistoryResponse,
    type IndexRecommendationsResponse,
    type MonitoringFailure,
    type MonitoringOverview,
    type RemediationAction,
  } from "#lib/api/index.ts";
  import { TONE_CLASS } from "#lib/components/badges/tone.ts";
  import CodeView from "#lib/components/code/CodeView.svelte";
  import PageHeader from "#lib/components/page/PageHeader.svelte";
  import ErrorState from "#lib/components/states/ErrorState.svelte";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Card from "#lib/components/ui/card/index.ts";
  import { Skeleton } from "#lib/components/ui/skeleton/index.ts";
  import * as Table from "#lib/components/ui/table/index.ts";
  import * as Tabs from "#lib/components/ui/tabs/index.ts";
  import { can, connectionAccess, type AccessContext } from "#lib/domain/access/can.ts";
  import { formatAbsolute } from "#lib/domain/format/time.ts";
  import { metricStatusTone } from "#lib/domain/monitoring/thresholds.ts";
  import { presentError } from "#lib/features/errors/present.ts";
  import { monitoringKeys } from "#lib/features/monitoring/keys.ts";
  import { seedFromLoad } from "#lib/features/query/seed.ts";
  import { cn } from "#lib/utils.ts";
  import { m } from "#paraglide/messages.js";
  import { getLocale } from "#paraglide/runtime.js";
  import FindingActionModal from "./FindingActionModal.svelte";
  import PlanUpgradeBanner from "./PlanUpgradeBanner.svelte";
  import RestrictedNotice from "./RestrictedNotice.svelte";

  const MONITORING_TABS = [
    "health",
    "overview",
    "tables",
    "indexes",
    "queries",
    "locks",
    "connections",
    "cache",
    "bloat",
    "vacuum",
    "replication",
    "xid",
    "transactions",
    "seq-scans",
    "checkpoints",
    "temp-files",
  ] as const;

  type MonitoringTab = (typeof MONITORING_TABS)[number];

  let {
    workspaceId,
    connection,
    role,
    guest,
    impersonating,
    initialOverview,
    initialHealth,
    initialHistory,
    loadedAt,
  }: {
    workspaceId: string;
    connection: ConnectionResponse;
    role: string | null | undefined;
    guest: boolean;
    impersonating: boolean;
    initialOverview: MonitoringOverview | null;
    initialHealth: HealthReport | null;
    initialHistory: HistoryResponse | null;
    loadedAt: number;
  } = $props();

  const queryClient = useQueryClient();
  const locale = $derived(getLocale());
  const scope = $derived(workspace(workspaceId));

  const ctx = $derived<AccessContext>({
    role,
    guest,
    impersonating,
    connection: connectionAccess(connection),
  });
  const canExecute = $derived(can("monitoring.execute", ctx).allowed);

  const TAB_LABELS: Record<MonitoringTab, () => string> = {
    health: m.monitoring_tab_health,
    overview: m.monitoring_tab_overview,
    tables: m.monitoring_tab_tables,
    indexes: m.monitoring_tab_indexes,
    queries: m.monitoring_tab_queries,
    locks: m.monitoring_tab_locks,
    connections: m.monitoring_tab_connections,
    cache: m.monitoring_tab_cache,
    bloat: m.monitoring_tab_bloat,
    vacuum: m.monitoring_tab_vacuum,
    replication: m.monitoring_tab_replication,
    xid: m.monitoring_tab_xid,
    transactions: m.monitoring_tab_transactions,
    "seq-scans": m.monitoring_tab_seq_scans,
    checkpoints: m.monitoring_tab_checkpoints,
    "temp-files": m.monitoring_tab_temp_files,
  };

  const activeTab = $derived.by<MonitoringTab>(() => {
    const raw = page.url.searchParams.get("tab") ?? "health";
    return (MONITORING_TABS as readonly string[]).includes(raw) ? (raw as MonitoringTab) : "health";
  });

  function selectTab(next: string) {
    if (!(MONITORING_TABS as readonly string[]).includes(next)) return;
    const url = new URL(page.url.href);
    if (next === "health") url.searchParams.delete("tab");
    else url.searchParams.set("tab", next);
    // eslint-disable-next-line svelte/no-navigation-without-resolve -- preserving route query
    void goto(url, { replace: true, reset: false });
  }

  let cooldown = $state(0);
  $effect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      cooldown = Math.max(0, cooldown - 1);
    }, 1000);
    return () => clearInterval(timer);
  });

  let generatingRecs = $state(false);
  let recsData = $state<IndexRecommendationsResponse | null>(null);
  let recsError = $state<string | null>(null);
  let applyingSql = $state<string | null>(null);

  let selectedAction = $state<{ metric: string; action: RemediationAction } | null>(null);
  let actionModalOpen = $state(false);

  function noteFailure(error: unknown): MonitoringFailure {
    const classified = classifyMonitoringFailure(error);
    if (classified.kind === "rate_limited" && classified.retryAfter) {
      cooldown = Math.max(cooldown, classified.retryAfter);
    }
    return classified;
  }

  // All monitoring queries are disabled from polling cleanly; they fetch on demand for active tab.
  const healthQuery = createQuery(() => ({
    queryKey: monitoringKeys.healthReport(scope, connection.id),
    queryFn: ({ signal }) =>
      getMonitoringHealthReport(browserClient(scope), connection.id, undefined, signal),
    enabled: activeTab === "health",
    retry: false,
    ...(initialHealth ? seedFromLoad(initialHealth, loadedAt) : {}),
  }));

  const historyQuery = createQuery(() => ({
    queryKey: monitoringKeys.history(scope, connection.id, "24"),
    queryFn: ({ signal }) =>
      getMonitoringHistory(browserClient(scope), connection.id, { hours: 24 }, signal),
    enabled: activeTab === "health" && Boolean(healthQuery.data),
    retry: false,
    ...(initialHistory ? seedFromLoad(initialHistory, loadedAt) : {}),
  }));

  const overviewQuery = createQuery(() => ({
    queryKey: monitoringKeys.metric(scope, connection.id, "overview"),
    queryFn: ({ signal }) => getMonitoringOverview(browserClient(scope), connection.id, signal),
    enabled: activeTab === "overview",
    retry: false,
    ...(initialOverview ? seedFromLoad(initialOverview, loadedAt) : {}),
  }));

  const TAB_FETCHERS: Record<
    Exclude<MonitoringTab, "health" | "overview">,
    (signal?: AbortSignal) => Promise<unknown>
  > = {
    tables: (s) => getMonitoringTables(browserClient(scope), connection.id, {}, s),
    indexes: (s) => getMonitoringIndexes(browserClient(scope), connection.id, {}, s),
    queries: (s) => getMonitoringQueries(browserClient(scope), connection.id, {}, s),
    locks: (s) => getMonitoringLocks(browserClient(scope), connection.id, s),
    connections: (s) => getMonitoringConnections(browserClient(scope), connection.id, s),
    cache: (s) => getMonitoringCache(browserClient(scope), connection.id, s),
    bloat: (s) => getMonitoringBloat(browserClient(scope), connection.id, {}, s),
    vacuum: (s) => getMonitoringVacuum(browserClient(scope), connection.id, {}, s),
    replication: (s) => getMonitoringReplication(browserClient(scope), connection.id, s),
    xid: (s) => getMonitoringXid(browserClient(scope), connection.id, s),
    transactions: (s) => getMonitoringTransactions(browserClient(scope), connection.id, s),
    "seq-scans": (s) => getMonitoringSeqScans(browserClient(scope), connection.id, {}, s),
    checkpoints: (s) => getMonitoringCheckpoints(browserClient(scope), connection.id, s),
    "temp-files": (s) => getMonitoringTempFiles(browserClient(scope), connection.id, s),
  };

  const tabMetricQuery = createQuery(() => ({
    queryKey: monitoringKeys.metric(scope, connection.id, activeTab),
    queryFn: ({ signal }) => {
      if (activeTab === "health" || activeTab === "overview") return Promise.resolve(null);
      return TAB_FETCHERS[activeTab](signal);
    },
    enabled: activeTab !== "health" && activeTab !== "overview",
    retry: false,
  }));

  // Mirror Retry-After into cooldown outside template rendering (C20).
  $effect(() => {
    const err = healthQuery.error ?? overviewQuery.error ?? tabMetricQuery.error;
    if (!err) return;
    const classified = classifyMonitoringFailure(err);
    if (classified.kind === "rate_limited" && classified.retryAfter) {
      cooldown = Math.max(cooldown, classified.retryAfter);
    }
  });

  async function refreshActive() {
    if (cooldown > 0) return;
    try {
      if (activeTab === "health") {
        await queryClient.invalidateQueries({
          queryKey: monitoringKeys.healthReport(scope, connection.id),
        });
        await queryClient.invalidateQueries({
          queryKey: monitoringKeys.history(scope, connection.id, "24"),
        });
      } else {
        await queryClient.invalidateQueries({
          queryKey: monitoringKeys.metric(scope, connection.id, activeTab),
        });
      }
    } catch (err) {
      noteFailure(err);
    }
  }

  async function analyzeWorkload() {
    if (generatingRecs) return;
    generatingRecs = true;
    recsError = null;
    try {
      recsData = await getMonitoringRecommendations(browserClient(scope), connection.id);
    } catch (failure) {
      recsError = noteFailure(failure).message;
    } finally {
      generatingRecs = false;
    }
  }

  async function applyRec(label: string, sql: string) {
    if (!canExecute || applyingSql) return;
    applyingSql = sql;
    try {
      const res = await applyMonitoringRecommendation(browserClient(scope), connection.id, {
        label,
        sql,
        apply_immediately: false,
      });
      toast.success(res.message ?? `Saved migration ${res.version}`);
    } catch (failure) {
      toast.error(noteFailure(failure).message);
    } finally {
      applyingSql = null;
    }
  }

  function openFindingAction(finding: DiagnosticFinding, action: RemediationAction) {
    selectedAction = { metric: finding.metric, action };
    actionModalOpen = true;
  }

  function sortedFindings(items: readonly DiagnosticFinding[]): DiagnosticFinding[] {
    const rank = { critical: 0, warning: 1, healthy: 2, unknown: 3 };
    return [...items].sort((a, b) => rank[a.status] - rank[b.status]);
  }

  function metricEnvelope(payload: unknown): {
    restricted?: boolean;
    required_role?: string | null;
    restriction_message?: string | null;
    data?: unknown;
  } | null {
    return typeof payload === "object" && payload !== null
      ? (payload as {
          restricted?: boolean;
          required_role?: string | null;
          restriction_message?: string | null;
          data?: unknown;
        })
      : null;
  }
  function severityBreakdown(items: readonly DiagnosticFinding[]) {
    const counts = { critical: 0, warning: 0, healthy: 0, unknown: 0 };
    for (const item of items) {
      counts[item.status] = (counts[item.status] ?? 0) + 1;
    }
    return [
      { label: "Critical", value: counts.critical, tone: "critical" as const },
      { label: "Warning", value: counts.warning, tone: "warning" as const },
      { label: "Healthy", value: counts.healthy, tone: "healthy" as const },
      { label: "Unknown", value: counts.unknown, tone: "unknown" as const },
    ].filter((slice) => slice.value > 0);
  }

  function historySeries(points: HistoryResponse["trend"]) {
    return points.slice(0, 120).map((point) => ({
      t: new Date(point.t),
      tLabel: formatAbsolute(point.t, undefined, locale) ?? point.t,
      score: point.score,
    }));
  }

  let replicationEmpty = $state(false);
  $effect(() => {
    if (activeTab !== "replication" || !tabMetricQuery.data) return;
    const env = metricEnvelope(tabMetricQuery.data);
    replicationEmpty = Array.isArray(env?.data) && env.data.length === 0;
  });

  const visibleTabs = $derived(
    MONITORING_TABS.filter((tabId) =>
      tabId === "replication" && replicationEmpty && activeTab !== "replication" ? false : true
    )
  );
</script>

<PageHeader title={m.monitoring_title()} lead={`${connection.name} · ${m.monitoring_lead()}`}>
  {#snippet actions()}
    <Button
      type="button"
      variant="outline"
      disabled={cooldown > 0}
      onclick={refreshActive}
      data-testid="monitoring-refresh-btn"
    >
      <RefreshCwIcon class="size-4" aria-hidden="true" />
      {cooldown > 0 ? m.monitoring_cooldown({ seconds: cooldown }) : m.monitoring_refresh()}
    </Button>
  {/snippet}
</PageHeader>

<Tabs.Root value={activeTab} onValueChange={selectTab}>
  <Tabs.List class="flex h-auto flex-wrap justify-start gap-1">
    {#each visibleTabs as tabId (tabId)}
      <Tabs.Trigger value={tabId} data-testid={`monitoring-tab-${tabId}`}>
        {TAB_LABELS[tabId]()}
      </Tabs.Trigger>
    {/each}
  </Tabs.List>

  <Tabs.Content value="health" class="flex flex-col gap-6 pt-4">
    {#if healthQuery.isPending && !healthQuery.data}
      <Skeleton class="h-64 w-full" data-testid="monitoring-health-loading" />
    {:else if healthQuery.isError}
      {@const failure = classifyMonitoringFailure(healthQuery.error)}
      {#if failure.kind === "plan_gate"}
        <PlanUpgradeBanner {workspaceId} requiredPlan={failure.requiredPlan ?? "business"} />
      {:else}
        <ErrorState
          error={presentError(healthQuery.error, {}, { operation: "read" })}
          onRetry={() => void healthQuery.refetch()}
        />
      {/if}
    {:else if healthQuery.data}
      {@const report = healthQuery.data}
      {#if report.partial}
        <Alert.Root>
          <AlertTriangleIcon class="size-4 text-warning" aria-hidden="true" />
          <Alert.Description>{m.monitoring_partial_notice()}</Alert.Description>
        </Alert.Root>
      {/if}

      <div class="grid gap-4 md:grid-cols-3">
        <Card.Root data-testid="monitoring-score-card">
          <Card.Header>
            <Card.Title class="flex items-center gap-2 text-base">
              <ActivityIcon class="size-4" aria-hidden="true" />
              {m.monitoring_score_label()}
            </Card.Title>
            <Card.Description
              >{formatAbsolute(report.collected_at, undefined, locale)}</Card.Description
            >
          </Card.Header>
          <Card.Content class="flex items-center gap-3">
            <span class="text-4xl font-semibold tabular-nums">{report.score}</span>
            <Badge class={cn("border", TONE_CLASS[metricStatusTone(report.overall_status)])}>
              {report.overall_status}
            </Badge>
          </Card.Content>
        </Card.Root>

        <Card.Root class="md:col-span-2">
          <Card.Header>
            <Card.Title class="text-base">Category scores</Card.Title>
          </Card.Header>
          <Card.Content class="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {#each report.category_scores as cat (cat.category)}
              <div class="flex items-center justify-between rounded-md border px-3 py-2 text-sm">
                <span>{cat.category}</span>
                <span class="font-medium tabular-nums">{cat.score}/100</span>
              </div>
            {/each}
          </Card.Content>
        </Card.Root>
      </div>

      {#if report.gauges.length > 0}
        <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {#each report.gauges as gauge (gauge.label)}
            <Card.Root>
              <Card.Header class="pb-2">
                <Card.Title class="text-sm font-medium">{gauge.label}</Card.Title>
              </Card.Header>
              <Card.Content class="flex items-center justify-between">
                <span class="text-2xl font-semibold tabular-nums">{gauge.display}</span>
                <Badge class={cn("border", TONE_CLASS[metricStatusTone(gauge.status)])}>
                  {gauge.status}
                </Badge>
              </Card.Content>
            </Card.Root>
          {/each}
        </div>
      {/if}

      {#if report.findings.length > 0}
        {@const slices = severityBreakdown(report.findings)}
        <Card.Root data-testid="monitoring-severity-card">
          <Card.Header>
            <Card.Title class="text-base">Findings by severity</Card.Title>
          </Card.Header>
          <Card.Content class="flex flex-wrap items-center gap-6">
            <div
              class="relative h-40 w-40 shrink-0"
              style="width: 160px; height: 160px;"
              data-testid="monitoring-severity-donut"
            >
              <PieChart data={slices} key="label" value="value" c="label" innerRadius={0.6} />
            </div>
            <ul class="flex flex-col gap-1.5 text-sm">
              {#each slices as slice (slice.label)}
                <li class="flex items-center gap-2">
                  <Badge class={cn("border", TONE_CLASS[metricStatusTone(slice.tone)])}>
                    {slice.label}
                  </Badge>
                  <span class="font-medium tabular-nums">{slice.value}</span>
                </li>
              {/each}
            </ul>
          </Card.Content>
        </Card.Root>
      {/if}

      {#if historyQuery.data}
        {@const series = historySeries(historyQuery.data.trend)}
        <Card.Root data-testid="monitoring-history-card">
          <Card.Header>
            <Card.Title class="text-base">24h score history</Card.Title>
            {#if historyQuery.data.truncated}
              <Card.Description>{m.monitoring_history_truncated()}</Card.Description>
            {/if}
          </Card.Header>
          <Card.Content class="flex flex-col gap-3">
            {#if series.length > 0}
              <div
                class="relative h-56 w-full rounded-md border p-3"
                style="height: 224px; width: 100%;"
                data-testid="monitoring-history-chart"
              >
                <LineChart data={series} x="t" y="score" />
              </div>
              <details class="rounded-md border p-2 text-xs">
                <summary class="cursor-pointer font-medium">Data table</summary>
                <table class="mt-2 w-full text-left">
                  <thead class="border-b">
                    <tr>
                      <th class="px-2 py-1">Time</th>
                      <th class="px-2 py-1 text-right">Score</th>
                    </tr>
                  </thead>
                  <tbody>
                    {#each series as point (point.tLabel)}
                      <tr class="border-b last:border-b-0">
                        <td class="px-2 py-1">{point.tLabel}</td>
                        <td class="px-2 py-1 text-right font-mono tabular-nums">{point.score}</td>
                      </tr>
                    {/each}
                  </tbody>
                </table>
              </details>
            {:else}
              <p class="text-sm text-text-secondary">No history points recorded yet.</p>
            {/if}
          </Card.Content>
        </Card.Root>
      {/if}

      {#if report.findings.length > 0}
        <Card.Root data-testid="monitoring-findings-card">
          <Card.Header>
            <Card.Title class="text-base">Findings ({report.findings.length})</Card.Title>
          </Card.Header>
          <Card.Content class="flex flex-col gap-3">
            {#each sortedFindings(report.findings) as finding (`${finding.metric}:${finding.title}`)}
              <div class="flex flex-col gap-2 rounded-lg border p-3 text-sm">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <span class="font-medium">{finding.title}</span>
                  <Badge class={cn("border", TONE_CLASS[metricStatusTone(finding.status)])}>
                    {finding.status}
                  </Badge>
                </div>
                <p class="text-text-secondary">{finding.detail}</p>
                <p class="text-xs">{finding.remediation}</p>
                {#if finding.sql_hint}
                  <CodeView code={finding.sql_hint} label="SQL hint" />
                {/if}
                {#if finding.actions && finding.actions.length > 0}
                  <div class="flex flex-wrap gap-2 pt-1">
                    {#each finding.actions as action (action.kind)}
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onclick={() => openFindingAction(finding, action)}
                        data-testid={`finding-action-${finding.metric}-${action.kind}`}
                      >
                        {action.title}
                      </Button>
                    {/each}
                  </div>
                {/if}
              </div>
            {/each}
          </Card.Content>
        </Card.Root>
      {/if}

      <Card.Root data-testid="monitoring-recommendations-card">
        <Card.Header class="flex flex-row flex-wrap items-center justify-between gap-2">
          <Card.Title class="text-base">{m.monitoring_recs_title()}</Card.Title>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={generatingRecs}
            onclick={analyzeWorkload}
            data-testid="analyze-workload-btn"
          >
            {#if generatingRecs}
              <LoaderCircleIcon class="size-3.5 animate-spin" aria-hidden="true" />
            {/if}
            {m.monitoring_recs_generate()}
          </Button>
        </Card.Header>
        <Card.Content class="flex flex-col gap-3">
          {#if recsError}
            <Alert.Root variant="destructive">
              <AlertTriangleIcon class="size-4" aria-hidden="true" />
              <Alert.Description>{recsError}</Alert.Description>
            </Alert.Root>
          {/if}
          {#if recsData}
            {#each recsData.recommendations as rec (`${rec.table}:${rec.title}`)}
              <div class="flex flex-col gap-2 rounded-lg border p-3 text-sm">
                <div class="flex items-center justify-between gap-2">
                  <span class="font-medium">{rec.title}</span>
                  <Badge variant="outline">{rec.impact}</Badge>
                </div>
                <p class="text-text-secondary">{rec.reason}</p>
                <CodeView code={rec.sql} label={rec.title} />
                {#if canExecute}
                  <div>
                    <Button
                      type="button"
                      size="sm"
                      disabled={applyingSql === rec.sql}
                      onclick={() => applyRec(rec.title, rec.sql)}
                      data-testid="apply-recommendation-btn"
                    >
                      {m.monitoring_recs_apply()}
                    </Button>
                  </div>
                {/if}
              </div>
            {/each}
          {/if}
        </Card.Content>
      </Card.Root>
    {/if}
  </Tabs.Content>

  <Tabs.Content value="overview" class="pt-4">
    {#if overviewQuery.isPending && !overviewQuery.data}
      <Skeleton class="h-48 w-full" />
    {:else if overviewQuery.isError}
      {@const failure = noteFailure(overviewQuery.error)}
      {#if failure.kind === "plan_gate"}
        <PlanUpgradeBanner {workspaceId} requiredPlan={failure.requiredPlan ?? "team"} />
      {:else}
        <ErrorState
          error={presentError(overviewQuery.error, {}, { operation: "read" })}
          onRetry={() => void overviewQuery.refetch()}
        />
      {/if}
    {:else if overviewQuery.data}
      {@const ov = overviewQuery.data}
      <div class="flex flex-col gap-4" data-testid="monitoring-overview-panel">
        {#if ov.restriction_message}
          <RestrictedNotice
            {workspaceId}
            connectionId={connection.id}
            restrictionMessage={ov.restriction_message}
          />
        {/if}
        <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card.Root>
            <Card.Header><Card.Title class="text-sm">Database size</Card.Title></Card.Header>
            <Card.Content class="text-xl font-semibold tabular-nums">{ov.total_size}</Card.Content>
          </Card.Root>
          <Card.Root>
            <Card.Header><Card.Title class="text-sm">Connections</Card.Title></Card.Header>
            <Card.Content class="text-xl font-semibold tabular-nums">
              {ov.active_connections} / {ov.max_connections}
            </Card.Content>
          </Card.Root>
          <Card.Root>
            <Card.Header><Card.Title class="text-sm">Cache hit ratio</Card.Title></Card.Header>
            <Card.Content class="text-xl font-semibold tabular-nums">
              {ov.cache_hit_ratio}%
            </Card.Content>
          </Card.Root>
          <Card.Root>
            <Card.Header><Card.Title class="text-sm">Tables / Indexes</Card.Title></Card.Header>
            <Card.Content class="text-xl font-semibold tabular-nums">
              {ov.tables} / {ov.indexes}
            </Card.Content>
          </Card.Root>
        </div>
      </div>
    {/if}
  </Tabs.Content>

  {#if activeTab !== "health" && activeTab !== "overview"}
    <Tabs.Content value={activeTab} class="pt-4">
      {#if tabMetricQuery.isPending && !tabMetricQuery.data}
        <Skeleton class="h-48 w-full" />
      {:else if tabMetricQuery.isError}
        {@const failure = classifyMonitoringFailure(tabMetricQuery.error)}
        {#if failure.kind === "plan_gate"}
          <PlanUpgradeBanner {workspaceId} requiredPlan={failure.requiredPlan ?? "team"} />
        {:else}
          <ErrorState
            error={presentError(tabMetricQuery.error, {}, { operation: "read" })}
            onRetry={() => void tabMetricQuery.refetch()}
          />
        {/if}
      {:else if tabMetricQuery.data}
        {@const env = metricEnvelope(tabMetricQuery.data)}
        <div class="flex flex-col gap-4" data-testid={`monitoring-panel-${activeTab}`}>
          {#if env?.restricted}
            <RestrictedNotice
              {workspaceId}
              connectionId={connection.id}
              requiredRole={env.required_role}
              restrictionMessage={env.restriction_message}
            />
            {#if activeTab === "queries" && (env.restriction_message?.includes("pg_stat_statements") ?? false)}
              <Alert.Root data-testid="queries-extensions-link-alert">
                <InfoIcon class="size-4" aria-hidden="true" />
                <Alert.Description
                  class="flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <span>Enable pg_stat_statements in Extensions to collect query statistics.</span>
                  <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- direct route path -->
                  <Button
                    size="sm"
                    variant="outline"
                    href={`/w/${workspaceId}/c/${connection.id}/extensions`}
                  >
                    Open Extensions
                  </Button>
                </Alert.Description>
              </Alert.Root>
            {/if}
          {/if}

          {#if activeTab === "xid" && env?.data && typeof env.data === "object" && !Array.isArray(env.data)}
            {@const xidData = env.data as Record<string, unknown>}
            {@const xidPct = Number(xidData.xid_age_pct ?? xidData.max_xid_pct ?? 0)}
            {#if Number.isFinite(xidPct) && xidPct >= 75}
              <Alert.Root variant="destructive" data-testid="xid-critical-alert">
                <AlertTriangleIcon class="size-4" aria-hidden="true" />
                <Alert.Description class="text-xs">
                  Transaction ID wraparound risk is critical ({xidPct}%). Run VACUUM FREEZE on the
                  oldest databases immediately.
                </Alert.Description>
              </Alert.Root>
            {/if}
          {/if}

          {#if Array.isArray(env?.data)}
            {#if env.data.length === 0}
              <Alert.Root>
                <CheckCircle2Icon class="size-4 text-success" aria-hidden="true" />
                <Alert.Description>No items reported for this metric.</Alert.Description>
              </Alert.Root>
            {:else}
              {@const rows = env.data as Array<Record<string, unknown>>}
              {@const cols = Object.keys(rows[0] ?? {})}
              <div class="overflow-x-auto rounded-lg border">
                <Table.Root>
                  <Table.Header>
                    <Table.Row>
                      {#each cols as col (col)}
                        <Table.Head class="font-mono text-xs">{col}</Table.Head>
                      {/each}
                    </Table.Row>
                  </Table.Header>
                  <Table.Body>
                    {#each rows as row, rowIdx (rowIdx)}
                      <Table.Row>
                        {#each cols as col (col)}
                          <Table.Cell class="font-mono text-xs">
                            {row[col] === null || row[col] === undefined ? "—" : String(row[col])}
                          </Table.Cell>
                        {/each}
                      </Table.Row>
                    {/each}
                  </Table.Body>
                </Table.Root>
              </div>
            {/if}
          {:else if env?.data && typeof env.data === "object"}
            <dl class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {#each Object.entries(env.data as Record<string, unknown>) as [k, v] (k)}
                {#if !Array.isArray(v)}
                  <div class="rounded-lg border p-3">
                    <dt class="font-mono text-xs text-text-secondary">{k}</dt>
                    <dd class="mt-1 text-lg font-semibold tabular-nums">
                      {v === null || v === undefined ? "—" : String(v)}
                    </dd>
                  </div>
                {/if}
              {/each}
            </dl>
          {:else}
            <p class="flex items-center gap-2 text-sm text-text-secondary">
              <InfoIcon class="size-4" aria-hidden="true" />
              No collector payload returned.
            </p>
          {/if}
        </div>
      {/if}
    </Tabs.Content>
  {/if}
</Tabs.Root>

{#if selectedAction}
  <FindingActionModal
    bind:open={actionModalOpen}
    {workspaceId}
    connectionId={connection.id}
    metric={selectedAction.metric}
    action={selectedAction.action}
    {canExecute}
    onExecuted={() => {
      void queryClient.invalidateQueries({
        queryKey: monitoringKeys.healthReport(scope, connection.id),
      });
    }}
  />
{/if}
