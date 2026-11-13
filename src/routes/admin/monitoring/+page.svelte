<!-- src/routes/admin/monitoring/+page.svelte -->
<script lang="ts">
  import { onMount, onDestroy } from "svelte";
  import { createCalyphantApi } from "#lib/api/index.ts";

  const api = createCalyphantApi({});

  // ── State ──────────────────────────────────────────────────────────────────
  type DiagStatus = "success" | "info" | "warning" | "error";

  interface DiagCheck {
    check_id: string;
    status: DiagStatus;
    message: string;
    duration_ms: number;
    details: Record<string, unknown>;
  }

  interface DiagOverview {
    overall_status: DiagStatus;
    generated_at: string;
    checks: DiagCheck[];
  }

  interface PlatformStats {
    users: { total: number; new_last_30_days: number; by_tier: Record<string, number> };
    connections: number;
    backups: number;
    migrations_applied: number;
  }

  let stats = $state<PlatformStats | null>(null);
  let diag = $state<DiagOverview | null>(null);
  let statsLoading = $state(true);
  let diagLoading = $state(true);
  let statsError = $state<string | null>(null);
  let diagError = $state<string | null>(null);
  let diagRefreshing = $state(false);
  let lastRefreshed = $state<Date | null>(null);

  // readiness
  interface ReadinessData {
    status: "ok" | "degraded";
    checks: { database: string; redis: string };
    version: string;
    environment: string;
  }
  let readiness = $state<ReadinessData | null>(null);
  let readinessLoading = $state(true);

  // ── Load ───────────────────────────────────────────────────────────────────
  async function loadStats() {
    statsLoading = true;
    statsError = null;
    const res = await api.platform.admin.stats();
    if (res.ok) {
      stats = res.data;
    } else {
      statsError = res.error.error;
    }
    statsLoading = false;
  }

  async function loadReadiness() {
    readinessLoading = true;
    const res = await api.platform.system.readiness();
    if (res.ok) readiness = res.data;
    readinessLoading = false;
  }

  async function loadDiag(silent = false) {
    if (!silent) diagLoading = true;
    diagRefreshing = true;
    diagError = null;
    const res = await api.platform.admin.diagnosticsOverview();
    if (res.ok) {
      diag = res.data as DiagOverview;
      lastRefreshed = new Date();
    } else {
      diagError = res.error.error;
    }
    diagLoading = false;
    diagRefreshing = false;
  }

  // auto-refresh diag every 60s
  let diagInterval: ReturnType<typeof setInterval>;

  onMount(() => {
    loadStats();
    loadReadiness();
    loadDiag();
    diagInterval = setInterval(() => loadDiag(true), 60_000);
  });

  onDestroy(() => clearInterval(diagInterval));

  // ── Helpers ────────────────────────────────────────────────────────────────
  function statusColor(s: DiagStatus) {
    return { success: "var(--success)", info: "var(--info)", warning: "var(--warning)", error: "var(--error)" }[s];
  }

  function statusBadgeClass(s: DiagStatus) {
    return { success: "badge-success", info: "badge-info", warning: "badge-warning", error: "badge-error" }[s];
  }

  function statusLabel(s: DiagStatus) {
    return { success: "Healthy", info: "Note", warning: "Degraded", error: "Critical" }[s];
  }

  function relativeTime(d: Date) {
    const diff = Math.floor((Date.now() - d.getTime()) / 1000);
    if (diff < 5) return "just now";
    if (diff < 60) return `${diff}s ago`;
    return `${Math.floor(diff / 60)}m ago`;
  }

  let relTime = $state("just now");
  let relInterval: ReturnType<typeof setInterval>;
  $effect(() => {
    if (lastRefreshed) {
      relTime = relativeTime(lastRefreshed);
      relInterval = setInterval(() => {
        relTime = relativeTime(lastRefreshed!);
      }, 5000);
    }
    return () => clearInterval(relInterval);
  });

  // ── Summary numbers ────────────────────────────────────────────────────────
  const statCards = $derived(
    stats
      ? [
          { label: "Total Users", value: stats.users.total.toLocaleString(), sub: `+${stats.users.new_last_30_days} last 30d`, icon: "users" },
          { label: "Connections", value: stats.connections.toLocaleString(), sub: "across all workspaces", icon: "link" },
          { label: "Backups", value: stats.backups.toLocaleString(), sub: "stored", icon: "archive" },
          { label: "Migrations Applied", value: stats.migrations_applied.toLocaleString(), sub: "all time", icon: "git" },
        ]
      : []
  );

  const tierOrder = ["explorer", "builder", "team", "mega_team", "enterprise"];
</script>

<svelte:head>
  <title>Monitoring — Admin</title>
</svelte:head>

<div class="page">
  <!-- ── Header ── -->
  <div class="page-header">
    <div class="page-header__left">
      <h1 class="page-title">Platform Monitoring</h1>
      <p class="page-desc">Live health, stats, and system diagnostics for the whole platform.</p>
    </div>
    <div class="page-header__actions">
      <a href="/admin/monitoring/diagnostics" class="btn btn-secondary btn-sm">
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
          <circle cx="7" cy="7" r="5.5" stroke="currentColor" stroke-width="1.2"/>
          <path d="M7 4.5v3l2 1.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
        </svg>
        Full Diagnostics
      </a>
    </div>
  </div>

  <!-- ── Readiness Banner ── -->
  {#if !readinessLoading && readiness}
    <div class="readiness-banner" class:readiness-banner--ok={readiness.status === "ok"} class:readiness-banner--degraded={readiness.status === "degraded"}>
      <div class="readiness-banner__dot" class:dot-success={readiness.status === "ok"} class:dot-warning={readiness.status === "degraded"}></div>
      <span class="readiness-banner__text">
        {readiness.status === "ok" ? "All systems operational" : "Platform is degraded"}
        &nbsp;·&nbsp; <span class="readiness-banner__env">{readiness.environment}</span>
        &nbsp;·&nbsp; v{readiness.version}
      </span>
      <div class="readiness-checks">
        <span class="readiness-check" class:ok={readiness.checks.database === "ok"}>
          <span class="dot {readiness.checks.database === 'ok' ? 'dot-success' : 'dot-error'}"></span>
          DB
        </span>
        <span class="readiness-check" class:ok={readiness.checks.redis === "ok"}>
          <span class="dot {readiness.checks.redis === 'ok' ? 'dot-success' : 'dot-warning'}"></span>
          Redis
        </span>
      </div>
    </div>
  {/if}

  <!-- ── Stats Grid ── -->
  <section class="section">
    <h2 class="section-title">Platform Stats</h2>
    {#if statsLoading}
      <div class="stats-grid">
        {#each Array(4) as _, i (i)}
          <div class="stat-card">
            <div class="skeleton" style="height:14px;width:80px;margin-bottom:10px"></div>
            <div class="skeleton" style="height:32px;width:60px;margin-bottom:6px"></div>
            <div class="skeleton" style="height:12px;width:100px"></div>
          </div>
        {/each}
      </div>
    {:else if statsError}
      <div class="error-box">{statsError}</div>
    {:else}
      <div class="stats-grid">
        {#each statCards as card (card.label)}
          <div class="stat-card">
            <p class="stat-card__label">{card.label}</p>
            <p class="stat-card__value">{card.value}</p>
            <p class="stat-card__sub">{card.sub}</p>
          </div>
        {/each}
      </div>
    {/if}
  </section>

  <!-- ── Tier Breakdown ── -->
  {#if stats && !statsLoading}
    <section class="section">
      <h2 class="section-title">Users by Tier</h2>
      <div class="tier-table-wrap">
        <table class="data-table tier-table">
          <thead>
            <tr>
              <th>Tier</th>
              <th>Users</th>
              <th>Share</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {#each tierOrder as tier (tier)}
              {@const count = stats!.users.by_tier[tier] ?? 0}
              {@const pct = stats!.users.total > 0 ? ((count / stats!.users.total) * 100).toFixed(1) : "0.0"}
              <tr>
                <td>
                  <span class="tier-pill tier-pill--{tier}">{tier.replace("_", " ")}</span>
                </td>
                <td class="td-mono">{count.toLocaleString()}</td>
                <td class="td-mono">{pct}%</td>
                <td class="td-bar">
                  <div class="bar-track">
                    <div class="bar-fill bar-fill--{tier}" style="width:{pct}%"></div>
                  </div>
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    </section>
  {/if}

  <!-- ── Diagnostics Summary ── -->
  <section class="section">
    <div class="section-row">
      <h2 class="section-title">System Diagnostics</h2>
      <div class="diag-meta">
        {#if lastRefreshed}
          <span class="diag-timestamp">Refreshed {relTime}</span>
        {/if}
        <button
          type="button"
          class="btn btn-ghost btn-sm"
          onclick={() => loadDiag()}
          disabled={diagRefreshing}
        >
          {#if diagRefreshing}
            <span class="spinner"></span>
          {:else}
            <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
              <path d="M11.5 6.5A5 5 0 1 1 6.5 1.5c1.5 0 2.8.66 3.7 1.7" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
              <path d="M10 1l.5 2.2L8.3 4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          {/if}
          Refresh
        </button>
        <a href="/admin/monitoring/diagnostics" class="btn btn-secondary btn-sm">
          Full Report →
        </a>
      </div>
    </div>

    {#if diagLoading}
      <div class="diag-grid">
        {#each Array(3) as _, i (i)}
          <div class="diag-card">
            <div class="skeleton" style="height:12px;width:120px;margin-bottom:8px"></div>
            <div class="skeleton" style="height:20px;width:70px;margin-bottom:6px"></div>
            <div class="skeleton" style="height:12px;width:160px"></div>
          </div>
        {/each}
      </div>
    {:else if diagError}
      <div class="error-box">{diagError}</div>
    {:else if diag}
      <!-- Overall status hero -->
      <div class="diag-hero" style="--status-color:{statusColor(diag.overall_status)}">
        <div class="diag-hero__indicator" style="background:{statusColor(diag.overall_status)}"></div>
        <div class="diag-hero__body">
          <p class="diag-hero__label">Overall Status</p>
          <p class="diag-hero__status">{statusLabel(diag.overall_status)}</p>
          <p class="diag-hero__time">{new Date(diag.generated_at).toLocaleString()}</p>
        </div>
        <span class="badge {statusBadgeClass(diag.overall_status)}" style="font-size:0.75rem;padding:4px 10px">
          {diag.overall_status.toUpperCase()}
        </span>
      </div>

      <!-- Per-check cards -->
      <div class="diag-grid">
        {#each diag.checks as check (check.check_id)}
          <div class="diag-card" style="--check-color:{statusColor(check.status)}">
            <div class="diag-card__header">
              <span class="diag-card__id">{check.check_id.replace(/_/g, " ")}</span>
              <span class="badge {statusBadgeClass(check.status)}">{check.status}</span>
            </div>
            <p class="diag-card__msg">{check.message}</p>
            <p class="diag-card__duration">{check.duration_ms}ms</p>
          </div>
        {/each}
      </div>

      <div class="diag-cta">
        <a href="/admin/monitoring/diagnostics" class="diag-cta__link">
          Run individual checks, view raw details, and audit logs →
        </a>
      </div>
    {/if}
  </section>
</div>

<style>
  .page {
    padding: 2rem;
    max-width: 1100px;
    display: flex;
    flex-direction: column;
    gap: 2rem;
  }

  .page-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    flex-wrap: wrap;
  }

  .page-title {
    font-size: 1.375rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0 0 4px;
    font-family: var(--font-mono);
  }

  .page-desc {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
  }

  .page-header__actions {
    display: flex;
    gap: 8px;
    align-items: center;
  }

  /* ── Readiness banner ── */
  .readiness-banner {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 14px;
    border-radius: var(--radius-md);
    border: 1px solid var(--border);
    font-size: 0.8125rem;
    background: var(--surface-subtle);
    flex-wrap: wrap;
  }

  .readiness-banner--degraded {
    border-color: var(--warning-border);
    background: var(--warning-subtle);
  }

  .readiness-banner__text { color: var(--text-secondary); }
  .readiness-banner__env { font-family: var(--font-mono); font-size: 0.75rem; color: var(--text-muted); }

  .readiness-checks {
    display: flex;
    gap: 10px;
    margin-left: auto;
  }

  .readiness-check {
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: 0.75rem;
    font-family: var(--font-mono);
    color: var(--text-muted);
  }

  /* ── Sections ── */
  .section {
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  .section-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    flex-wrap: wrap;
  }

  .section-title {
    font-size: 0.75rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--text-muted);
    margin: 0;
  }

  /* ── Stats grid ── */
  .stats-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
    gap: 1rem;
  }

  .stat-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    padding: 1rem 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .stat-card__label {
    font-size: 0.6875rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--text-muted);
    margin: 0;
  }

  .stat-card__value {
    font-size: 1.75rem;
    font-weight: 700;
    font-family: var(--font-mono);
    color: var(--text-primary);
    margin: 0;
    line-height: 1;
  }

  .stat-card__sub {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
  }

  /* ── Tier table ── */
  .tier-table-wrap {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    overflow: hidden;
  }

  .tier-table { margin: 0; }

  .td-mono { font-family: var(--font-mono); font-size: 0.8125rem; }

  .td-bar { min-width: 120px; }

  .bar-track {
    height: 4px;
    background: var(--surface-subtle);
    border-radius: 99px;
    overflow: hidden;
  }

  .bar-fill {
    height: 100%;
    border-radius: 99px;
    transition: width 0.5s ease;
    background: var(--brand);
  }

  .bar-fill--explorer { background: var(--text-muted); }
  .bar-fill--builder { background: var(--brand); }
  .bar-fill--team { background: var(--info); }
  .bar-fill--mega_team { background: var(--pulse); }
  .bar-fill--enterprise { background: var(--success); }

  .tier-pill {
    display: inline-block;
    padding: 2px 8px;
    border-radius: var(--radius-sm);
    font-size: 0.6875rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    border: 1px solid;
  }

  .tier-pill--explorer  { background: var(--surface-subtle); color: var(--text-muted); border-color: var(--border); }
  .tier-pill--builder   { background: var(--brand-subtle); color: var(--brand); border-color: var(--brand-border); }
  .tier-pill--team      { background: var(--info-subtle); color: var(--info); border-color: var(--info-border); }
  .tier-pill--mega_team { background: var(--pulse-subtle); color: var(--pulse); border-color: var(--pulse-border); }
  .tier-pill--enterprise{ background: var(--success-subtle); color: var(--success); border-color: var(--success-border); }

  /* ── Diag ── */
  .diag-meta {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
  }

  .diag-timestamp {
    font-size: 0.75rem;
    font-family: var(--font-mono);
    color: var(--text-muted);
  }

  .diag-hero {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 1rem 1.25rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    border-left: 4px solid var(--status-color, var(--border));
  }

  .diag-hero__indicator {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    flex-shrink: 0;
    animation: pulse-diag 2s ease-in-out infinite;
  }

  @keyframes pulse-diag {
    0%, 100% { opacity: 1; transform: scale(1); }
    50% { opacity: 0.6; transform: scale(0.8); }
  }

  .diag-hero__body { flex: 1; }

  .diag-hero__label {
    font-size: 0.6875rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--text-muted);
    margin: 0 0 2px;
  }

  .diag-hero__status {
    font-size: 1rem;
    font-weight: 700;
    color: var(--text-primary);
    font-family: var(--font-mono);
    margin: 0 0 2px;
  }

  .diag-hero__time {
    font-size: 0.6875rem;
    color: var(--text-muted);
    font-family: var(--font-mono);
    margin: 0;
  }

  .diag-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
    gap: 0.75rem;
  }

  .diag-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    padding: 0.875rem 1rem;
    border-left: 3px solid var(--check-color, var(--border));
    display: flex;
    flex-direction: column;
    gap: 6px;
    transition: box-shadow 0.15s;
  }

  .diag-card:hover { box-shadow: var(--shadow-sm); }

  .diag-card__header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .diag-card__id {
    font-size: 0.75rem;
    font-weight: 600;
    font-family: var(--font-mono);
    color: var(--text-secondary);
    text-transform: capitalize;
  }

  .diag-card__msg {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.4;
  }

  .diag-card__duration {
    font-size: 0.6875rem;
    font-family: var(--font-mono);
    color: var(--text-muted);
    margin: 0;
  }

  .diag-cta {
    text-align: right;
  }

  .diag-cta__link {
    font-size: 0.75rem;
    color: var(--brand);
    text-decoration: none;
  }

  .diag-cta__link:hover { color: var(--brand-hover); }

  /* ── Misc ── */
  .error-box {
    padding: 0.75rem 1rem;
    background: var(--error-subtle);
    border: 1px solid var(--error-border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    color: var(--error);
  }

  .spinner {
    display: inline-block;
    width: 12px;
    height: 12px;
    border: 1.5px solid var(--border-strong);
    border-top-color: var(--brand);
    border-radius: 50%;
    animation: spin 0.6s linear infinite;
  }

  @keyframes spin { to { transform: rotate(360deg); } }

  /* ── Responsive ── */
  @media (max-width: 640px) {
    .page { padding: 1rem; gap: 1.5rem; }
    .stats-grid { grid-template-columns: repeat(2, 1fr); }
    .diag-grid { grid-template-columns: 1fr; }
  }
</style>