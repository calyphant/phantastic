<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/monitoring/recommendations/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { onMount } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import SchemaChangeStatePanel from "$lib/components/SchemaChangeStatePanel.svelte";
  import { toast } from "$lib/stores/toast.svelte";
  import { workspaceScopedStatusMessage } from "$lib/utils/workspace-api-errors";
  import type { VisualMigrationContractResponse } from "$lib/api";

  const api    = createCalyphantApi({ baseUrl: "/api/v1" });
  const conn   = $derived($page.data?.connection);
  const connId = $derived($page.data?.connectionId as string);
  const slug   = $derived($page.data?.workspaceSlug as string);

  interface Recommendation {
    title: string;
    reason: string;
    impact: "low" | "medium" | "high";
    sql: string;
    table: string;
    affected_queries: string[];
  }

  interface RecommendationsData {
    connection_id: string;
    schema: string;
    recommendation_count: number;
    recommendations: Recommendation[];
    note: string;
  }

  let data          = $state<RecommendationsData | null>(null);
  let loading       = $state(false);
  let error         = $state("");
  let rateLimited   = $state(false);
  let cooldownSecs  = $state(0);
  let cooldownTimer: ReturnType<typeof setInterval> | null = null;
  let schemaName    = $state("public");
  let minMs         = $state(100);
  let applying      = $state<Record<string, boolean>>({});
  let applied       = $state<Record<string, boolean>>({});
  let expandedIdx   = $state<number | null>(null);
  let labelInputs   = $state<Record<number, string>>({});
  let applyResults  = $state<Record<number, VisualMigrationContractResponse>>({});

  function scopedToast(status: number | undefined, fallbackTitle: string, fallbackMessage?: string) {
    const scoped = workspaceScopedStatusMessage(status);
    if (scoped) toast.error(scoped.title, scoped.message);
    else toast.error(fallbackTitle, fallbackMessage);
  }

  async function analyze() {
    if (loading || rateLimited) return;

    loading = true;
    error   = "";

    const v = api.platform.monitoring.validateRecommendationsQuery({ schema_name: schemaName, min_ms: minMs });
    if (!v.valid) {
      error   = v.errors.join(", ");
      loading = false;
      return;
    }

    const r = await api.platform.monitoring.recommendations(connId, { schema_name: schemaName, min_ms: minMs });
    loading = false;

    if (!r.ok) {
      const kind = api.platform.monitoring.classifyFailure(r);
      if (kind === "rate_limited") {
        rateLimited  = true;
        cooldownSecs = 60;
        startCooldown();
        toast.warning("Rate limited", "You can run AI recommendations 3 times per minute.");
      } else if (kind === "insufficient_privileges") {
        error = "Your role can't read query stats. Grant pg_monitor or connect as superuser.";
      } else {
        error = r.error.error ?? "Failed to generate recommendations.";
        scopedToast(r.meta.status, "Analysis failed", error);
      }
      return;
    }

    data = r.data;
    if (r.data.recommendation_count === 0) {
      toast.success("Looking great!", "No improvements found for this schema right now.");
    }
  }

  function startCooldown() {
    if (cooldownTimer) clearInterval(cooldownTimer);
    cooldownTimer = setInterval(() => {
      cooldownSecs -= 1;
      if (cooldownSecs <= 0) {
        rateLimited  = false;
        cooldownSecs = 0;
        if (cooldownTimer) clearInterval(cooldownTimer);
        cooldownTimer = null;
      }
    }, 1000);
  }

  async function applyRecommendation(rec: Recommendation, idx: number) {
    const label = labelInputs[idx] ?? `AI: ${rec.title}`;
    if (!label.trim()) {
      toast.error("Give it a name", "Add a label for this migration before applying.");
      return;
    }

    applying = { ...applying, [idx]: true };

    const v = api.platform.monitoring.validateApplyRecommendationInput({ sql: rec.sql, label });
    if (!v.valid) {
      toast.error("Validation error", v.errors.join(", "));
      applying = { ...applying, [idx]: false };
      return;
    }

    const r = await api.platform.monitoring.applyRecommendation(connId, {
      sql: rec.sql,
      label,
      apply_immediately: false,
    });

    applying = { ...applying, [idx]: false };

    if (!r.ok) {
      scopedToast(r.meta.status, "Couldn't apply", r.error.error ?? "Migration creation failed.");
      return;
    }

    applied  = { ...applied, [idx]: true };
    applyResults = {
      ...applyResults,
      [idx]: {
        ...r.data,
        migration_version: r.data.version,
        migration_label: r.data.label,
        sql: [r.data.sql],
        message: r.data.message ?? r.data.apply_error,
      },
    };
    toast.success("Migration created!", `"${label}" is now in your migrations list. Review and apply it when ready.`);
  }

  const impactMeta = {
    high:   { color: "var(--error)",   bg: "var(--error-subtle)",   border: "var(--error-border)",   label: "High impact" },
    medium: { color: "var(--warning)", bg: "var(--warning-subtle)", border: "var(--warning-border)", label: "Medium impact" },
    low:    { color: "var(--info)",    bg: "var(--info-subtle)",    border: "var(--info-border)",    label: "Low impact" },
  };

  onMount(() => {
    // pre-populate labels
  });
</script>

<svelte:head>
  <title>AI Recommendations — {conn?.name ?? "Connection"}</title>
</svelte:head>

<div class="rec-page">

  <!-- ── Header ── -->
  <div class="page-header">
    <div class="page-header__left">
      <div class="page-header__icon">
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
          <circle cx="10" cy="10" r="8" stroke="var(--pulse)" stroke-width="1.5"/>
          <path d="M7 10h6M10 7v6" stroke="var(--pulse)" stroke-width="1.3" stroke-linecap="round"/>
          <circle cx="10" cy="10" r="2" fill="var(--pulse)" fill-opacity="0.5"/>
        </svg>
      </div>
      <div>
        <h1 class="page-title">AI Recommendations</h1>
        <p class="page-sub">We look at your slow queries and figure out which indexes would help most.</p>
      </div>
    </div>
  </div>

  <!-- ── Sub-nav ── -->
  <nav class="mon-subnav" aria-label="Monitoring sections">
    {#each [
      { href: `/w/${slug}/connections/${connId}/monitoring`, label: "Overview" },
      { href: `/w/${slug}/connections/${connId}/monitoring/queries`, label: "Queries" },
      { href: `/w/${slug}/connections/${connId}/monitoring/system`, label: "System" },
      { href: `/w/${slug}/connections/${connId}/monitoring/recommendations`, label: "Recommendations" },
    ] as item (item.href)}
      <a href={item.href} class="mon-subnav__item" class:mon-subnav__item--active={$page.url.pathname === item.href}>
        {item.label}
      </a>
    {/each}
  </nav>

  <!-- ── Analyze controls ── -->
  <div class="analyze-card">
    <div class="analyze-card__body">
      <div class="analyze-card__info">
        <div class="analyze-icon">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
            <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8z" fill="var(--pulse)" opacity="0.2"/>
            <path d="M11 7h2v6h-2zm0 8h2v2h-2z" fill="var(--pulse)"/>
          </svg>
        </div>
        <div>
          <p class="analyze-card__title">How it works</p>
          <p class="analyze-card__desc">
            We look at which queries are running slow (based on pg_stat_statements),
            figure out what's missing, and suggest the exact indexes that would help.
            You get the SQL — you decide when to apply it.
          </p>
          <p class="analyze-card__rate-note">
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
              <circle cx="6" cy="6" r="5" stroke="currentColor" stroke-width="1"/>
              <path d="M6 3.5v3M6 8v.3" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>
            </svg>
            Limited to 3 analyses per minute to keep costs reasonable.
          </p>
        </div>
      </div>
      <div class="analyze-card__controls">
        <div class="control-row">
          <div class="ctrl-group">
            <label class="ctrl-label" for="schema-sel">Schema</label>
            <div class="ctrl-select-wrap">
              <input
                id="schema-sel"
                type="text"
                bind:value={schemaName}
                placeholder="public"
                class="ctrl-input"
              />
            </div>
          </div>
          <div class="ctrl-group">
            <label class="ctrl-label" for="minms-sel">Queries slower than</label>
            <div class="ctrl-select-wrap">
              <select id="minms-sel" bind:value={minMs} class="ctrl-select">
                <option value={50}>50ms</option>
                <option value={100}>100ms</option>
                <option value={250}>250ms</option>
                <option value={500}>500ms</option>
                <option value={1000}>1 second</option>
              </select>
              <svg class="select-arrow" width="10" height="10" viewBox="0 0 10 10" fill="none">
                <path d="M2 3.5l3 3 3-3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
            </div>
          </div>
        </div>

        {#if rateLimited}
          <div class="rate-limit-banner">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <circle cx="7" cy="7" r="5.5" stroke="var(--error)" stroke-width="1.2"/>
              <path d="M7 4v4M7 10v.3" stroke="var(--error)" stroke-width="1.3" stroke-linecap="round"/>
            </svg>
            <p>Rate limited — try again in <strong>{cooldownSecs}s</strong></p>
          </div>
        {/if}

        <button
          class="btn-analyze"
          onclick={analyze}
          disabled={loading || rateLimited}
          type="button"
        >
          {#if loading}
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" class="spin">
              <circle cx="8" cy="8" r="6" stroke="rgba(255,255,255,0.3)" stroke-width="2"/>
              <path d="M8 2a6 6 0 0 1 6 6" stroke="#fff" stroke-width="2" stroke-linecap="round"/>
            </svg>
            Analyzing your queries…
          {:else if rateLimited}
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <circle cx="7" cy="7" r="5.5" stroke="currentColor" stroke-width="1.2"/>
              <path d="M7 4v3.5L9 8.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
            </svg>
            Wait {cooldownSecs}s
          {:else}
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <circle cx="8" cy="8" r="6.5" stroke="currentColor" stroke-width="1.3"/>
              <path d="M5 8h6M8 5v6" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
              <circle cx="8" cy="8" r="2" fill="currentColor" opacity="0.4"/>
            </svg>
            Analyze &amp; Generate Recommendations
          {/if}
        </button>

        {#if error}
          <p class="error-inline">
            <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
              <circle cx="6.5" cy="6.5" r="5.5" stroke="var(--error)" stroke-width="1.1"/>
              <path d="M6.5 4v3M6.5 9v.3" stroke="var(--error)" stroke-width="1.2" stroke-linecap="round"/>
            </svg>
            {error}
          </p>
        {/if}
      </div>
    </div>
  </div>

  <!-- ── Results ── -->
  {#if data}
    <div class="results-header">
      <div class="results-header__left">
        {#if data.recommendation_count === 0}
          <div class="all-good-badge">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <circle cx="7" cy="7" r="5.5" fill="var(--success-subtle)" stroke="var(--success)" stroke-width="1.1"/>
              <path d="M4 7l2.5 2.5 3.5-4" stroke="var(--success)" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
            Your schema looks good!
          </div>
        {:else}
          <p class="results-count">
            Found <strong>{data.recommendation_count}</strong> {data.recommendation_count === 1 ? "recommendation" : "recommendations"}
            for schema <code>{data.schema}</code>
          </p>
        {/if}
      </div>
      {#if data.note}
        <p class="results-note">{data.note}</p>
      {/if}
    </div>

    {#if data.recommendations.length === 0}
      <div class="empty-state">
        <div class="empty-state__icon">
          <svg width="48" height="48" viewBox="0 0 48 48" fill="none">
            <circle cx="24" cy="24" r="20" stroke="var(--success-border)" stroke-width="1.5"/>
            <path d="M14 24l7 7 13-14" stroke="var(--success)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </div>
        <h2 class="empty-state__title">Your indexes are doing great</h2>
        <p class="empty-state__sub">
          We didn't find any queries that would benefit from new indexes right now.
          Run this again after a few days of real traffic to get better signals.
        </p>
      </div>
    {:else}
      <div class="recs-list">
        {#each data.recommendations as rec, i (i)}
          {@const meta = impactMeta[rec.impact]}
          {@const isExpanded = expandedIdx === i}
          {@const isApplied  = applied[i] ?? false}
          {@const isApplying = applying[i] ?? false}

          <div class="rec-card {isExpanded ? 'rec-card--open' : ''} {isApplied ? 'rec-card--applied' : ''}">
            <!-- Card header -->
            <div
              class="rec-card__head"
              role="button"
              tabindex="0"
              onclick={() => (expandedIdx = isExpanded ? null : i)}
              onkeydown={(e) => e.key === "Enter" && (expandedIdx = isExpanded ? null : i)}
            >
              <div class="rec-card__meta">
                <span class="impact-badge" style="--ic: {meta.color}; --ib: {meta.bg}; --ibr: {meta.border}">
                  {meta.label}
                </span>
                {#if isApplied}
                  <span class="applied-badge">
                    <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
                      <circle cx="5.5" cy="5.5" r="4.5" fill="var(--success-subtle)" stroke="var(--success)" stroke-width="0.9"/>
                      <path d="M3 5.5l2 2 3-3.5" stroke="var(--success)" stroke-width="1" stroke-linecap="round" stroke-linejoin="round"/>
                    </svg>
                    Migration created
                  </span>
                {/if}
              </div>
              <div class="rec-card__title-row">
                <h3 class="rec-card__title">{rec.title}</h3>
                <div class="rec-card__table-tag">
                  <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                    <rect x="1" y="1" width="10" height="10" rx="1" stroke="var(--dv-table)" stroke-width="1"/>
                    <path d="M1 4h10M4 4v7" stroke="var(--dv-table)" stroke-width="0.9"/>
                  </svg>
                  <code>{rec.table}</code>
                </div>
                <svg
                  class="rec-card__chevron {isExpanded ? 'rec-card__chevron--open' : ''}"
                  width="16" height="16" viewBox="0 0 16 16" fill="none"
                >
                  <path d="M4 6l4 4 4-4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
              </div>
              <p class="rec-card__reason">{rec.reason}</p>
            </div>

            <!-- Expanded body -->
            {#if isExpanded}
              <div class="rec-card__body">
                <!-- SQL preview -->
                <div class="sql-section">
                  <div class="sql-section__head">
                    <h4 class="sql-section__label">SQL to run</h4>
                    <button
                      class="copy-btn"
                      type="button"
                      onclick={() => navigator.clipboard.writeText(rec.sql).catch(() => {})}
                    >
                      <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                        <rect x="3.5" y="1" width="7" height="8.5" rx="1" stroke="currentColor" stroke-width="1"/>
                        <path d="M1.5 3.5H1a1 1 0 0 0-1 1v5.5A1 1 0 0 0 1 11h5.5a1 1 0 0 0 1-1v-.5" stroke="currentColor" stroke-width="1"/>
                      </svg>
                      Copy
                    </button>
                  </div>
                  <pre class="sql-block">{rec.sql}</pre>
                </div>

                {#if applyResults[i]}
                  <SchemaChangeStatePanel
                    response={applyResults[i]}
                    title="AI migration acceptance"
                  />
                {/if}

                <!-- Affected queries -->
                {#if rec.affected_queries.length > 0}
                  <div class="affected-section">
                    <h4 class="affected-section__label">Queries that will get faster</h4>
                    <div class="affected-list">
                      {#each rec.affected_queries as q, qi (qi)}
                        <div class="affected-item">
                          <span class="affected-item__num">{qi + 1}</span>
                          <code class="affected-item__sql">{q.length > 120 ? q.slice(0, 120) + "…" : q}</code>
                        </div>
                      {/each}
                    </div>
                  </div>
                {/if}

                <!-- Apply section -->
                <div class="apply-section">
                  <div class="apply-section__head">
                    <h4 class="apply-section__label">Create a migration</h4>
                    <p class="apply-section__sub">
                      This adds it to your Migrations list — you still decide when to actually run it.
                    </p>
                  </div>
                  <div class="apply-row">
                    <input
                      type="text"
                      placeholder="Migration label (e.g. add-users-email-idx)"
                      class="label-input"
                      bind:value={labelInputs[i]}
                      disabled={isApplied || isApplying}
                    />
                    {#if isApplied}
                      <button class="btn-applied" disabled type="button">
                        <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                          <path d="M2.5 6.5l3 3 5-5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
                        </svg>
                        Done
                      </button>
                    {:else}
                      <button
                        class="btn-apply"
                        type="button"
                        onclick={() => applyRecommendation(rec, i)}
                        disabled={isApplying}
                      >
                        {#if isApplying}
                          <svg width="13" height="13" viewBox="0 0 13 13" fill="none" class="spin">
                            <circle cx="6.5" cy="6.5" r="5" stroke="rgba(255,255,255,0.3)" stroke-width="1.5"/>
                            <path d="M6.5 1.5a5 5 0 0 1 5 5" stroke="#fff" stroke-width="1.5" stroke-linecap="round"/>
                          </svg>
                          Creating…
                        {:else}
                          <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                            <path d="M2 7h9M7 3l4 4-4 4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
                          </svg>
                          Create Migration
                        {/if}
                      </button>
                    {/if}
                    <a
                      href="/w/{slug}/connections/{connId}/queries?sql={encodeURIComponent(rec.sql)}"
                      class="btn-run-sql"
                    >
                      <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                        <path d="M2.5 2l7 4-7 4V2z" fill="currentColor"/>
                      </svg>
                      Run in editor
                    </a>
                  </div>
                </div>
              </div>
            {/if}
          </div>
        {/each}
      </div>

      <!-- Info footer -->
      <div class="info-footer">
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
          <circle cx="7" cy="7" r="5.5" stroke="var(--text-muted)" stroke-width="1.1"/>
          <path d="M7 4.5v3M7 9.5v.3" stroke="var(--text-muted)" stroke-width="1.2" stroke-linecap="round"/>
        </svg>
        <p>
          Suggestions come from your actual query patterns via pg_stat_statements.
          Always review the SQL before applying — especially on production databases.
          Migrations created here are unapplied until you run them.
        </p>
      </div>
    {/if}
  {:else if !loading}
    <!-- Pre-analyze state -->
    <div class="pre-analyze">
      <div class="pre-analyze__graphic">
        <div class="brain-ring ring-1"></div>
        <div class="brain-ring ring-2"></div>
        <div class="brain-ring ring-3"></div>
        <div class="brain-center">
          <svg width="28" height="28" viewBox="0 0 28 28" fill="none">
            <circle cx="14" cy="14" r="9" stroke="var(--pulse)" stroke-width="1.5" stroke-dasharray="4 3"/>
            <circle cx="14" cy="14" r="4" fill="var(--pulse)" opacity="0.4"/>
            <circle cx="14" cy="14" r="1.5" fill="var(--pulse)"/>
          </svg>
        </div>
      </div>
      <div class="pre-analyze__text">
        <h2 class="pre-analyze__title">Ready when you are</h2>
        <p class="pre-analyze__sub">
          Hit "Analyze" and we'll scan your query history, figure out what's slow,
          and come back with concrete index suggestions — with the exact SQL to create them.
        </p>
      </div>
    </div>
  {/if}

</div>

<style>
  .rec-page {
    padding: 1.5rem;
    max-width: 1100px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
  }

  /* ── Header ── */
  .page-header {
    display: flex;
    align-items: center;
    gap: 0.875rem;
  }

  .page-header__left {
    display: flex;
    align-items: center;
    gap: 0.875rem;
  }

  .page-header__icon {
    width: 44px;
    height: 44px;
    border-radius: 12px;
    background: var(--pulse-subtle);
    border: 1px solid var(--pulse-border);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .page-title {
    font-size: 1.375rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0 0 3px;
    font-family: var(--font-mono);
    letter-spacing: -0.02em;
  }

  .page-sub {
    font-size: 0.8125rem;
    color: var(--text-muted);
    margin: 0;
  }

  /* ── Sub-nav ── */
  .mon-subnav {
    display: flex;
    border-bottom: 1px solid var(--border);
    overflow-x: auto;
    scrollbar-width: none;
  }
  .mon-subnav::-webkit-scrollbar { display: none; }

  .mon-subnav__item {
    padding: 0.5rem 1rem;
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-muted);
    text-decoration: none;
    border-bottom: 2px solid transparent;
    white-space: nowrap;
    transition: color 0.12s, border-color 0.12s;
  }

  .mon-subnav__item:hover { color: var(--text-primary); }
  .mon-subnav__item--active {
    color: var(--brand);
    border-bottom-color: var(--brand);
    font-weight: 600;
  }

  /* ── Analyze card ── */
  .analyze-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    overflow: hidden;
  }

  .analyze-card__body {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0;
  }

  .analyze-card__info {
    display: flex;
    align-items: flex-start;
    gap: 0.875rem;
    padding: 1.5rem;
    border-right: 1px solid var(--border);
    background: var(--surface-subtle);
  }

  .analyze-icon { flex-shrink: 0; margin-top: 2px; }

  .analyze-card__title {
    font-size: 0.9375rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0 0 6px;
  }

  .analyze-card__desc {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0 0 8px;
    line-height: 1.6;
  }

  .analyze-card__rate-note {
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
  }

  .analyze-card__controls {
    padding: 1.5rem;
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  .control-row {
    display: flex;
    gap: 1rem;
    flex-wrap: wrap;
  }

  .ctrl-group {
    display: flex;
    flex-direction: column;
    gap: 5px;
    flex: 1;
    min-width: 120px;
  }

  .ctrl-label {
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--text-muted);
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .ctrl-input, .ctrl-select {
    padding: 7px 12px;
    font-size: 0.8125rem;
    font-family: var(--font-sans);
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    outline: none;
    transition: border-color 0.12s;
    width: 100%;
  }

  .ctrl-input:focus, .ctrl-select:focus { border-color: var(--brand); }

  .ctrl-select { appearance: none; cursor: pointer; padding-right: 28px; }

  .ctrl-select-wrap {
    position: relative;
  }

  .select-arrow {
    position: absolute;
    right: 8px;
    top: 50%;
    transform: translateY(-50%);
    color: var(--text-muted);
    pointer-events: none;
  }

  .rate-limit-banner {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0.625rem 0.875rem;
    background: var(--error-subtle);
    border: 1px solid var(--error-border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    color: var(--text-secondary);
  }

  .rate-limit-banner p { margin: 0; }
  .rate-limit-banner strong { color: var(--error); }

  .btn-analyze {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    width: 100%;
    padding: 0.75rem;
    background: var(--pulse);
    color: #fff;
    border: none;
    border-radius: var(--radius-lg);
    font-size: 0.9375rem;
    font-weight: 700;
    font-family: var(--font-sans);
    cursor: pointer;
    letter-spacing: -0.01em;
    transition: opacity 0.15s, transform 0.12s;
  }

  .btn-analyze:hover:not(:disabled) {
    opacity: 0.9;
    transform: translateY(-1px);
  }

  .btn-analyze:active:not(:disabled) { transform: translateY(0); }
  .btn-analyze:disabled { opacity: 0.5; cursor: not-allowed; transform: none; }

  .error-inline {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 0.8125rem;
    color: var(--error);
    margin: 0;
  }

  .spin { animation: spin 0.8s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }

  /* ── Results header ── */
  .results-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    flex-wrap: wrap;
  }

  .all-good-badge {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 6px 14px;
    background: var(--success-subtle);
    border: 1px solid var(--success-border);
    border-radius: 999px;
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--success);
  }

  .results-count {
    font-size: 0.9375rem;
    color: var(--text-secondary);
    margin: 0;
  }

  .results-count strong { color: var(--text-primary); }

  .results-count code {
    font-family: var(--font-mono);
    font-size: 0.875rem;
    background: var(--surface-subtle);
    padding: 1px 6px;
    border-radius: 4px;
    border: 1px solid var(--border);
  }

  .results-note {
    font-size: 0.8125rem;
    color: var(--text-muted);
    margin: 0;
    line-height: 1.5;
    max-width: 500px;
    text-align: right;
  }

  /* ── Recommendations list ── */
  .recs-list {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .rec-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    overflow: hidden;
    transition: border-color 0.15s;
  }

  .rec-card--open { border-color: var(--brand-border); }
  .rec-card--applied { border-color: var(--success-border); }

  .rec-card__head {
    padding: 1.25rem 1.5rem;
    cursor: pointer;
    transition: background 0.12s;
  }

  .rec-card__head:hover { background: var(--surface-subtle); }

  .rec-card__meta {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 0.5rem;
  }

  .impact-badge {
    display: inline-flex;
    align-items: center;
    padding: 2px 10px;
    border-radius: 999px;
    font-size: 0.625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    background: var(--ib);
    border: 1px solid var(--ibr);
    color: var(--ic);
  }

  .applied-badge {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 8px;
    border-radius: 999px;
    font-size: 0.625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    background: var(--success-subtle);
    border: 1px solid var(--success-border);
    color: var(--success);
  }

  .rec-card__title-row {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    margin-bottom: 0.375rem;
    flex-wrap: wrap;
  }

  .rec-card__title {
    font-size: 1rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
    font-family: var(--font-mono);
    letter-spacing: -0.01em;
    flex: 1;
    min-width: 0;
  }

  .rec-card__table-tag {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 2px 8px;
    background: color-mix(in oklab, var(--dv-table) 12%, transparent);
    border: 1px solid color-mix(in oklab, var(--dv-table) 28%, transparent);
    border-radius: 4px;
    flex-shrink: 0;
  }

  .rec-card__table-tag code {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--dv-table);
  }

  .rec-card__chevron {
    color: var(--text-muted);
    flex-shrink: 0;
    transition: transform 0.2s;
  }

  .rec-card__chevron--open { transform: rotate(180deg); }

  .rec-card__reason {
    font-size: 0.875rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.6;
  }

  /* ── Card body (expanded) ── */
  .rec-card__body {
    border-top: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    gap: 0;
  }

  .sql-section {
    padding: 1.25rem 1.5rem;
    border-bottom: 1px solid var(--border);
  }

  .sql-section__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 0.625rem;
  }

  .sql-section__label {
    font-size: 0.8125rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
  }

  .copy-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 3px 10px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    font-size: 0.75rem;
    color: var(--text-secondary);
    cursor: pointer;
    font-family: var(--font-sans);
    transition: all 0.12s;
  }

  .copy-btn:hover { border-color: var(--border-strong); color: var(--text-primary); }

  .sql-block {
    margin: 0;
    padding: 0.875rem 1.125rem;
    background: color-mix(in oklab, var(--pulse) 5%, var(--surface-subtle));
    border: 1px solid var(--pulse-border);
    border-radius: var(--radius-md);
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    line-height: 1.7;
    color: var(--text-primary);
    white-space: pre-wrap;
    word-break: break-all;
    overflow-x: auto;
  }

  /* ── Affected queries ── */
  .affected-section {
    padding: 1.25rem 1.5rem;
    border-bottom: 1px solid var(--border);
  }

  .affected-section__label {
    font-size: 0.8125rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0 0 0.75rem;
  }

  .affected-list {
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
  }

  .affected-item {
    display: flex;
    align-items: baseline;
    gap: 8px;
    padding: 0.5rem 0.75rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
  }

  .affected-item__num {
    font-size: 0.6875rem;
    font-weight: 700;
    color: var(--text-muted);
    font-family: var(--font-mono);
    flex-shrink: 0;
  }

  .affected-item__sql {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--text-secondary);
    word-break: break-all;
    line-height: 1.4;
  }

  /* ── Apply section ── */
  .apply-section {
    padding: 1.25rem 1.5rem;
    background: color-mix(in oklab, var(--brand) 3%, var(--surface));
  }

  .apply-section__head { margin-bottom: 0.875rem; }

  .apply-section__label {
    font-size: 0.875rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0 0 3px;
  }

  .apply-section__sub {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
  }

  .apply-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }

  .label-input {
    flex: 1;
    min-width: 200px;
    padding: 7px 12px;
    font-size: 0.8125rem;
    font-family: var(--font-sans);
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    outline: none;
    transition: border-color 0.12s;
  }

  .label-input::placeholder { color: var(--text-muted); }
  .label-input:focus { border-color: var(--brand); }
  .label-input:disabled { opacity: 0.5; cursor: not-allowed; }

  .btn-apply {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 7px 16px;
    background: var(--brand);
    color: #fff;
    border: none;
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 600;
    font-family: var(--font-sans);
    cursor: pointer;
    white-space: nowrap;
    transition: background 0.12s;
  }

  .btn-apply:hover:not(:disabled) { background: var(--brand-hover); }
  .btn-apply:disabled { opacity: 0.5; cursor: not-allowed; }

  .btn-applied {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 7px 16px;
    background: var(--success);
    color: #fff;
    border: none;
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 600;
    font-family: var(--font-sans);
    cursor: not-allowed;
    white-space: nowrap;
    opacity: 0.8;
  }

  .btn-run-sql {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 7px 14px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-secondary);
    text-decoration: none;
    white-space: nowrap;
    transition: all 0.12s;
  }

  .btn-run-sql:hover { border-color: var(--border-strong); color: var(--text-primary); }

  /* ── Empty state ── */
  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 1rem;
    padding: 4rem 2rem;
    text-align: center;
  }

  .empty-state__icon { opacity: 0.7; }

  .empty-state__title {
    font-size: 1.25rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
  }

  .empty-state__sub {
    font-size: 0.9375rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.6;
    max-width: 500px;
  }

  /* ── Pre-analyze state ── */
  .pre-analyze {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 1.5rem;
    padding: 4rem 2rem;
    text-align: center;
  }

  .pre-analyze__graphic {
    position: relative;
    width: 120px;
    height: 120px;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .brain-ring {
    position: absolute;
    border-radius: 50%;
    border: 1px solid color-mix(in oklab, var(--pulse) 30%, transparent);
    animation: brain-pulse 3s ease-in-out infinite;
  }

  .ring-1 { width: 80px; height: 80px; animation-delay: 0s; }
  .ring-2 { width: 100px; height: 100px; animation-delay: 0.5s; opacity: 0.6; }
  .ring-3 { width: 120px; height: 120px; animation-delay: 1s; opacity: 0.3; }

  @keyframes brain-pulse {
    0%, 100% { transform: scale(1); opacity: 0.6; }
    50%       { transform: scale(1.05); opacity: 1; }
  }

  .brain-center {
    position: relative;
    z-index: 1;
    width: 56px;
    height: 56px;
    border-radius: 50%;
    background: var(--pulse-subtle);
    border: 1px solid var(--pulse-border);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .pre-analyze__title {
    font-size: 1.5rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
    font-family: var(--font-mono);
    letter-spacing: -0.02em;
  }

  .pre-analyze__sub {
    font-size: 0.9375rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.6;
    max-width: 480px;
  }

  /* ── Info footer ── */
  .info-footer {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 1rem 1.25rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
  }

  .info-footer svg { flex-shrink: 0; margin-top: 2px; }

  .info-footer p {
    font-size: 0.8125rem;
    color: var(--text-muted);
    margin: 0;
    line-height: 1.5;
  }

  @media (max-width: 768px) {
    .rec-page { padding: 1rem; }
    .analyze-card__body { grid-template-columns: 1fr; }
    .analyze-card__info { border-right: none; border-bottom: 1px solid var(--border); }
    .apply-row { flex-direction: column; align-items: stretch; }
    .label-input { min-width: 0; }
  }
</style>