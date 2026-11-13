<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/monitoring/+page.svelte -->
<script lang="ts">
  import { page } from "$app/state";
  import { onMount } from "svelte";
  import { createCalyphantApi } from "#lib/api/index.ts";
  import { readAccessToken } from "#lib/utils/auth-cookies.ts";
  import { toast } from "#lib/stores/toast.svelte.ts";
  import { isTeamPlusTier, isBusinessPlusTier } from "#lib/utils/monitoring-tier.ts";
  import { Card, CardContent, CardHeader, CardTitle } from "#lib/components/ui/card/index.ts";
  import { Skeleton } from "#lib/components/ui/skeleton/index.ts";
  import StatusBadge from "#lib/components/monitoring/StatusBadge.svelte";
  import TierGateNotice from "#lib/components/monitoring/TierGateNotice.svelte";
  import GaugeChart from "#lib/components/charts/GaugeChart.svelte";
  import HealthRadarChart from "#lib/components/charts/HealthRadarChart.svelte";
  import RefreshCwIcon from "@lucide/svelte/icons/refresh-cw";
  import AlertTriangleIcon from "@lucide/svelte/icons/alert-triangle";
  import type { MonitoringHealthReport, MonitoringOverview } from "#lib/api/types.ts";

  const api = createCalyphantApi({ getAccessToken: () => readAccessToken() });

  const slug = $derived((page.data?.workspaceSlug as string | undefined) ?? "");
  const connId = $derived((page.data?.connectionId as string | undefined) ?? "");
  const billingTier = $derived(page.data?.workspace?.billing_tier as string | undefined);
  const isTeamPlus = $derived(isTeamPlusTier(billingTier));
  const isBusinessPlus = $derived(isBusinessPlusTier(billingTier));

  let loading = $state(true);
  let error = $state<string | null>(null);
  let overview = $state<MonitoringOverview | null>(null);
  let report = $state<MonitoringHealthReport | null>(null);
  let lastRefresh = $state<Date | null>(null);

  async function load() {
    if (!isTeamPlus) {
      loading = false;
      return;
    }
    loading = true;
    error = null;

    const overviewResult = await api.platform.monitoring.getOverview(connId);
    if (overviewResult.ok) {
      overview = overviewResult.data;
    } else {
      error = overviewResult.error.error || "Failed to load overview.";
      toast.error("Couldn't load monitoring overview", error);
      loading = false;
      return;
    }

    if (isBusinessPlus) {
      const reportResult = await api.platform.monitoring.getHealthReport(connId);
      if (reportResult.ok) {
        report = reportResult.data;
      } else if (reportResult.meta.status !== 403) {
        toast.warning("Health report unavailable", reportResult.error.error);
      }
    }

    lastRefresh = new Date();
    loading = false;
  }

  onMount(() => void load());

  function unitSuffix(unit: string): string {
    if (unit === "percent") return "%";
    return "";
  }
</script>

<svelte:head>
  <title>Monitoring — Overview</title>
</svelte:head>

{#if !isTeamPlus}
  <TierGateNotice requiredTier="team" workspaceSlug={slug} feature="Monitoring" variant="page" />
{:else}
  <div class="overview">
    <div class="overview__toolbar">
      {#if lastRefresh}
        <span class="overview__refreshed">Updated {lastRefresh.toLocaleTimeString()}</span>
      {/if}
      <button type="button" class="btn btn-secondary btn-sm" onclick={load} disabled={loading}>
        <RefreshCwIcon size={14} class={loading ? "spin" : ""} />
        Refresh
      </button>
    </div>

    {#if loading}
      <div class="overview__skeleton-grid">
        {#each Array(4) as _, i (i)}
          <Skeleton class="overview__skeleton-card" />
        {/each}
      </div>
    {:else if error}
      <Card class="overview__error">
        <CardContent class="overview__error-content">
          <AlertTriangleIcon size={20} />
          <p>{error}</p>
          <button type="button" class="btn btn-secondary btn-sm" onclick={load}>Try again</button>
        </CardContent>
      </Card>
    {:else}
      {#if !isBusinessPlus}
        <TierGateNotice
          requiredTier="mega_team"
          workspaceSlug={slug}
          feature="The full health dashboard"
          variant="inline"
        />
      {/if}

      {#if report}
        <div class="overview__health-row">
          <Card class="overview__score-card">
            <CardContent class="overview__score-content">
              <GaugeChart value={report.score} label="Health score" status={report.overall_status} displayValue={`${report.score}`} size={160} />
              <StatusBadge status={report.overall_status} />
            </CardContent>
          </Card>

          <Card class="overview__radar-card">
            <CardHeader>
              <CardTitle>Category breakdown</CardTitle>
            </CardHeader>
            <CardContent>
              <HealthRadarChart categories={report.category_scores} size={200} />
            </CardContent>
          </Card>
        </div>

        {#if report.gauges.length > 0}
          <div class="overview__gauges-grid">
            {#each report.gauges as gauge (gauge.label)}
              <Card class="gauge-card">
                <CardContent class="gauge-card__content">
                  <GaugeChart
                    value={gauge.unit === "percent" ? gauge.value : Math.min(100, (gauge.value / (gauge.range_max || 1)) * 100)}
                    label={gauge.label}
                    status={gauge.status}
                    displayValue={`${gauge.display}${unitSuffix(gauge.unit)}`}
                    size={110}
                  />
                </CardContent>
              </Card>
            {/each}
          </div>
        {/if}

        {#if report.findings.length > 0}
          <Card>
            <CardHeader>
              <CardTitle>Findings</CardTitle>
            </CardHeader>
            <CardContent class="findings-list">
              {#each report.findings as finding (finding.title)}
                <div class="finding">
                  <StatusBadge status={finding.status} size="sm" />
                  <div class="finding__body">
                    <p class="finding__title">{finding.title}</p>
                    <p class="finding__detail">{finding.detail}</p>
                    <p class="finding__remediation">{finding.remediation}</p>
                  </div>
                </div>
              {/each}
            </CardContent>
          </Card>
        {/if}
      {/if}

      {#if overview}
        <div class="overview__stats-grid">
          <Card>
            <CardContent class="stat-card">
              <p class="stat-card__label">Database size</p>
              <p class="stat-card__value">{overview.total_size}</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent class="stat-card">
              <p class="stat-card__label">Tables</p>
              <p class="stat-card__value">{overview.tables}</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent class="stat-card">
              <p class="stat-card__label">Indexes</p>
              <p class="stat-card__value">{overview.indexes}</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent class="stat-card">
              <p class="stat-card__label">Connections</p>
              <p class="stat-card__value">{overview.active_connections} / {overview.max_connections}</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent class="stat-card">
              <p class="stat-card__label">Cache hit ratio</p>
              <p class="stat-card__value">{overview.cache_hit_ratio.toFixed(1)}%</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent class="stat-card">
              <p class="stat-card__label">PostgreSQL version</p>
              <p class="stat-card__value stat-card__value--sm">{overview.pg_version}</p>
            </CardContent>
          </Card>
        </div>

        {#if !overview.monitoring_available && overview.restricted_features.length > 0}
          <Card class="restricted-features">
            <CardContent class="restricted-features__content">
              <AlertTriangleIcon size={16} />
              <p>
                Some monitoring features are restricted for this connection's role: {overview.restricted_features.join(", ")}.
              </p>
            </CardContent>
          </Card>
        {/if}
      {/if}
    {/if}
  </div>
{/if}

<style>
  .overview {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
  }

  .overview__toolbar {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-3);
  }

  .overview__refreshed {
    font-size: 0.75rem;
    color: var(--text-muted);
  }

  :global(.spin) {
    animation: spin 0.6s linear infinite;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  .overview__skeleton-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
    gap: var(--space-3);
  }
  :global(.overview__skeleton-card) {
    height: 90px;
    width: 100%;
  }

  :global(.overview__error) {
    border-color: var(--error-border);
    background: var(--error-subtle);
  }
  :global(.overview__error-content) {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-3);
    color: var(--error);
    text-align: center;
  }
  :global(.overview__error-content) p {
    color: var(--text-secondary);
    margin: 0;
  }

  .overview__health-row {
    display: grid;
    grid-template-columns: minmax(200px, 1fr) minmax(260px, 1.4fr);
    gap: var(--space-4);
  }

  :global(.overview__score-content) {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-3);
    padding-top: var(--space-4);
  }

  .overview__gauges-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
    gap: var(--space-3);
  }
  :global(.gauge-card__content) {
    display: flex;
    align-items: center;
    justify-content: center;
    padding-block: var(--space-4);
  }

  :global(.findings-list) {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }
  .finding {
    display: flex;
    align-items: flex-start;
    gap: var(--space-3);
  }
  .finding__body {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .finding__title {
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
  }
  .finding__detail {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
  }
  .finding__remediation {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
  }

  .overview__stats-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
    gap: var(--space-3);
  }
  :global(.stat-card) {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }
  .stat-card__label {
    font-size: 0.6875rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--text-muted);
    margin: 0;
  }
  .stat-card__value {
    font-family: var(--font-mono);
    font-size: 1.25rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
  }
  .stat-card__value--sm {
    font-size: 0.875rem;
    font-weight: 500;
  }

  :global(.restricted-features) {
    background: var(--info-subtle);
    border-color: var(--info-border);
  }
  :global(.restricted-features__content) {
    display: flex;
    align-items: flex-start;
    gap: var(--space-2);
    color: var(--info);
  }
  :global(.restricted-features__content) p {
    color: var(--text-secondary);
    margin: 0;
    font-size: 0.8125rem;
  }

  @media (max-width: 768px) {
    .overview__health-row {
      grid-template-columns: 1fr;
    }
  }
</style>
