<!-- src/routes/(app)/w/[workspaceSlug]/settings/billing/limits/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { onMount } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import { toast } from "$lib/stores/toast.svelte";
  import { readAccessToken } from "$lib/utils/auth-cookies";

  const api = createCalyphantApi({ baseUrl: "/api/v1", getAccessToken: readAccessToken });
  const workspace = $derived($page.data?.workspace);
  const slug = $derived(($page.params as Record<string, string>).workspaceSlug);

  type Tier = "explorer" | "builder" | "team" | "mega_team" | "enterprise";

  interface LimitsData {
    tier: Tier;
    limits: Record<string, number>;
    features: string[];
  }

  let limitsData = $state<LimitsData | null>(null);
  let loading = $state(true);
  let connectionCount = $state(0);
  let memberCount = $state(0);

  // Live usage counts
  async function loadUsage() {
    const [limitsResult, connectionsResult, membersResult] = await Promise.all([
      api.platform.billing.limits(),
      api.engine.connections.list({ limit: 1 }),
      api.iam.teams.listWorkspaceMembers(workspace?.id ?? ""),
    ]);

    if (limitsResult.ok) limitsData = limitsResult.data;
    if (connectionsResult.ok) connectionCount = connectionsResult.data.total ?? 0;
    if (membersResult.ok) memberCount = membersResult.data.members?.length ?? 0;
  }

  onMount(async () => {
    loading = true;
    try {
      await loadUsage();
    } catch {
      toast.error("Couldn't load usage data");
    } finally {
      loading = false;
    }
  });

  // ── Helpers ──────────────────────────────────────────────────────────────
  function pct(used: number, max: number): number {
    if (max <= 0) return 0;
    return Math.min(Math.round((used / max) * 100), 100);
  }

  function barColor(p: number): string {
    if (p >= 90) return "var(--error)";
    if (p >= 70) return "var(--warning)";
    return "var(--brand)";
  }

  function barGlow(p: number): string {
    if (p >= 90) return "var(--error-subtle)";
    if (p >= 70) return "var(--warning-subtle)";
    return "var(--brand-subtle)";
  }

  function fmt(val: number): string {
    if (val === -1 || val >= 999999) return "Unlimited";
    if (val >= 1000) return `${(val / 1000).toFixed(0)}k`;
    return String(val);
  }

  function statusLabel(p: number): { text: string; color: string } {
    if (p >= 90) return { text: "Critical", color: "var(--error)" };
    if (p >= 70) return { text: "High", color: "var(--warning)" };
    if (p >= 40) return { text: "Moderate", color: "var(--brand)" };
    return { text: "Good", color: "var(--success)" };
  }

  // ── Tier meta ─────────────────────────────────────────────────────────────
  const tierMeta: Record<Tier, { label: string; color: string; next: string | null }> = {
    explorer: { label: "Explorer", color: "var(--text-muted)", next: "builder" },
    builder: { label: "Builder", color: "var(--success)", next: "team" },
    team: { label: "Team", color: "var(--brand)", next: "mega_team" },
    mega_team: { label: "Mega Team", color: "var(--pulse)", next: "enterprise" },
    enterprise: { label: "Enterprise", color: "var(--warning)", next: null },
  };

  // ── Feature flag display ───────────────────────────────────────────────────
  const featureMeta: Record<string, { label: string; desc: string; icon: string }> = {
    ai_assist: {
      label: "AI Assistant",
      desc: "Natural language to SQL, query explain, optimizations",
      icon: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M8 1.5L10 6h4.5L10.8 9 12 13.5 8 11l-4 2.5 1.2-4.5L1.5 6H6L8 1.5z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>`,
    },
    backups: {
      label: "Backups",
      desc: "Scheduled and manual database snapshots",
      icon: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M8 2v8M5 7l3 3 3-3M3 13h10" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
    },
    migrations: {
      label: "Migrations",
      desc: "Schema migration history, apply/rollback, conflict resolution",
      icon: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M3 8h10M9 4l4 4-4 4" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
    },
    team_collab: {
      label: "Team Collaboration",
      desc: "Invite members with role-based access control",
      icon: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none"><circle cx="6" cy="5" r="2.5" stroke="currentColor" stroke-width="1.2"/><path d="M1 13.5a5 5 0 0 1 10 0" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/><path d="M12 7l1.5 1.5L15 6" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
    },
    monitoring: {
      label: "Monitoring",
      desc: "Query performance, index health, connection stats",
      icon: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none"><polyline points="2,12 5,7 8,9 11,4 14,8" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
    },
    advanced_diff: {
      label: "Advanced Schema Diff",
      desc: "Semantic diff between live databases, SQL files, and backups",
      icon: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M4 4h8M4 8h5M4 12h3" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/><path d="M11 10l2 2-2 2" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
    },
    workspace_subdomain: {
      label: "Custom Subdomain",
      desc: "yourteam.calyphant.com workspace URL",
      icon: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none"><circle cx="8" cy="8" r="6.5" stroke="currentColor" stroke-width="1.2"/><path d="M8 1.5C6 4 5 6 5 8s1 4 3 6.5M8 1.5C10 4 11 6 11 8s-1 4-3 6.5M1.5 8h13" stroke="currentColor" stroke-width="1.2"/></svg>`,
    },
    audit_logs: {
      label: "Audit Logs",
      desc: "Full history of every action taken in the workspace",
      icon: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none"><rect x="2.5" y="2" width="11" height="12" rx="1.5" stroke="currentColor" stroke-width="1.2"/><path d="M5 5.5h6M5 8h6M5 10.5h4" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>`,
    },
    ai_assist_lite: {
      label: "AI Assistant (Lite)",
      desc: "Limited daily AI queries with basic SQL generation",
      icon: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M8 1.5L10 6h4.5L10.8 9 12 13.5 8 11l-4 2.5 1.2-4.5L1.5 6H6L8 1.5z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>`,
    },
  };

  // ── Computed usage cards ───────────────────────────────────────────────────
  interface UsageStat {
    key: string;
    label: string;
    used: number;
    max: number;
    unit?: string;
    icon: string;
    description: string;
  }

  const usageStats = $derived((): UsageStat[] => {
    if (!limitsData) return [];
    const l = limitsData.limits;

    return [
      {
        key: "connections",
        label: "Database Connections",
        used: connectionCount,
        max: l.connections ?? -1,
        icon: `<svg width="18" height="18" viewBox="0 0 18 18" fill="none"><circle cx="9" cy="9" r="5.5" stroke="currentColor" stroke-width="1.3"/><circle cx="9" cy="9" r="2" stroke="currentColor" stroke-width="1.3"/><path d="M9 3.5v2M9 12.5v2M3.5 9h2M12.5 9h2" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>`,
        description: "Active database connections in this workspace",
      },
      {
        key: "workspace_members",
        label: "Team Members",
        used: memberCount,
        max: l.workspace_members ?? -1,
        icon: `<svg width="18" height="18" viewBox="0 0 18 18" fill="none"><circle cx="7" cy="6" r="2.5" stroke="currentColor" stroke-width="1.3"/><path d="M2 15a5 5 0 0 1 10 0" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><path d="M13 8.5a2 2 0 1 0 0-4M16 15a3 3 0 0 0-3-3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>`,
        description: "Invited members who can access this workspace",
      },
      {
        key: "ai_requests_per_day",
        label: "Daily AI Requests",
        used: 0,
        max: l.ai_requests_per_day ?? 20,
        unit: "/ day",
        icon: `<svg width="18" height="18" viewBox="0 0 18 18" fill="none"><path d="M9 2L11.5 7.5H17L12.5 11 14 16.5 9 13.5 4 16.5 5.5 11 1 7.5H6.5L9 2z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>`,
        description: "AI queries used today — resets every 24h",
      },
      {
        key: "backups_per_month",
        label: "Monthly Backups",
        used: 0,
        max: l.backups_per_month ?? (limitsData.features.includes("backups") ? 30 : 0),
        unit: "/ month",
        icon: `<svg width="18" height="18" viewBox="0 0 18 18" fill="none"><path d="M9 2v10M5.5 8.5l3.5 3.5 3.5-3.5M3 15.5h12" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
        description: "Database backups created this month",
      },
      {
        key: "query_timeout_seconds",
        label: "Query Timeout",
        used: l.query_timeout_seconds ?? 60,
        max: l.query_timeout_seconds ?? 60,
        icon: `<svg width="18" height="18" viewBox="0 0 18 18" fill="none"><circle cx="9" cy="9" r="6.5" stroke="currentColor" stroke-width="1.3"/><path d="M9 5v4l2.5 2" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
        description: "Max seconds a query can run before it's cancelled",
      },
    ].filter((s) => s.max !== 0);
  });

  // All features in a consistent order
  const allFeatureKeys = [
    "monitoring",
    "migrations",
    "backups",
    "ai_assist_lite",
    "ai_assist",
    "team_collab",
    "advanced_diff",
    "workspace_subdomain",
    "audit_logs",
  ];

  const features = $derived(() => {
    if (!limitsData) return [];
    return allFeatureKeys.map((key) => ({
      key,
      ...(featureMeta[key] ?? { label: key, desc: "", icon: "" }),
      enabled: limitsData?.features.includes(key) ?? false,
    }));
  });

  const tier = $derived((limitsData?.tier ?? "explorer") as Tier);
  const meta = $derived(tierMeta[tier] ?? tierMeta.explorer);
  const hasUpgrade = $derived(meta.next !== null);
</script>

<svelte:head>
  <title>Usage & Limits — {workspace?.name ?? "Workspace"}</title>
</svelte:head>

<div class="limits-page">
  <!-- Header -->
  <div class="page-head">
    <div class="page-head__left">
      <a href="/w/{slug}/settings/billing" class="back-link">
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
          <path d="M9 2L4 7l5 5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        Billing
      </a>
      <h1 class="page-title">Usage & Limits</h1>
      <p class="page-desc">Here's how much of your {meta.label} plan you're using right now.</p>
    </div>

    {#if !loading && hasUpgrade}
      <a href="/w/{slug}/settings/billing" class="btn-upgrade">
        <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
          <path d="M6.5 1L8.5 5.5H12.5L9.3 8 10.5 12.5 6.5 10l-4 2.5 1.2-4.5L.5 5.5H4.5L6.5 1z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>
        </svg>
        Upgrade plan
      </a>
    {/if}
  </div>

  <!-- Current tier banner -->
  {#if !loading && limitsData}
    <div class="tier-banner" style="--tier-color: {meta.color}">
      <div class="tier-banner__dot" style="background: {meta.color}"></div>
      <div class="tier-banner__info">
        <span class="tier-banner__label">{meta.label} plan</span>
        <span class="tier-banner__sub">
          {#if tier === "explorer"}
            You're on the free plan. Upgrade for more connections, backups, and AI power.
          {:else if tier === "enterprise"}
            You've got the full suite. Everything is unlocked.
          {:else}
            Your plan renews monthly. Limits reset each billing cycle.
          {/if}
        </span>
      </div>
      {#if tier === "explorer"}
        <div class="tier-banner__badge">Free</div>
      {:else}
        <div class="tier-banner__badge tier-banner__badge--paid">{meta.label}</div>
      {/if}
    </div>
  {/if}

  {#if loading}
    <!-- Skeleton state -->
    <div class="skeleton-grid">
      {#each { length: 5 } as _, i (i)}
        <div class="usage-skeleton">
          <div class="skeleton" style="width: 32px; height: 32px; border-radius: 8px;"></div>
          <div style="flex:1; display:flex; flex-direction:column; gap:8px;">
            <div class="skeleton" style="width: {50 + i * 8}%; height: 12px; border-radius: 4px;"></div>
            <div class="skeleton" style="width: 100%; height: 6px; border-radius: 999px;"></div>
            <div class="skeleton" style="width: 30%; height: 10px; border-radius: 4px;"></div>
          </div>
        </div>
      {/each}
    </div>
  {:else if limitsData}
    <!-- Usage meters -->
    <div class="section">
      <p class="section-label">Usage</p>
      <div class="usage-grid">
        {#each usageStats() as stat (stat.key)}
          {@const p = stat.key === "query_timeout_seconds" ? 100 : pct(stat.used, stat.max)}
          {@const isUnlimited = stat.max === -1}
          {@const isFixed = stat.key === "query_timeout_seconds"}
          {@const status = isFixed ? { text: `${stat.used}s limit`, color: "var(--brand)" } : isUnlimited ? { text: "Unlimited", color: "var(--success)" } : statusLabel(p)}

          <div class="usage-card" class:usage-card--alert={!isFixed && !isUnlimited && p >= 90}>
            <div class="usage-card__top">
              <div class="usage-icon" style="color: {isFixed || isUnlimited ? 'var(--brand)' : barColor(p)}">
                <!-- eslint-disable-next-line svelte/no-at-html-tags -->
                {@html stat.icon}
              </div>
              <div class="usage-card__head">
                <p class="usage-label">{stat.label}</p>
                <p class="usage-desc">{stat.description}</p>
              </div>
              <span class="usage-status" style="color: {status.color}">{status.text}</span>
            </div>

            {#if isFixed}
              <!-- Static info for timeout -->
              <div class="usage-fixed">
                <span class="usage-fixed__val">{stat.used}s</span>
                <span class="usage-fixed__sub">maximum per query on your plan</span>
              </div>
            {:else}
              <div class="usage-meter-area">
                <div class="usage-numbers">
                  <span class="used-num">{isUnlimited ? "∞" : stat.used}</span>
                  <span class="max-num">/ {fmt(stat.max)} {stat.unit ?? ""}</span>
                </div>

                {#if !isUnlimited}
                  <div class="usage-bar" style="--glow-color: {barGlow(p)}">
                    <div
                      class="usage-bar__fill"
                      style="width: {p}%; background: {barColor(p)}"
                      class:pulsing={p >= 90}
                    ></div>
                  </div>

                  {#if p >= 80}
                    <div class="usage-warn">
                      <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                        <path d="M6 1.5L10.5 10H1.5L6 1.5z" stroke="var(--warning)" stroke-width="1.1" stroke-linejoin="round"/>
                        <path d="M6 5v2.5M6 9v.5" stroke="var(--warning)" stroke-width="1.1" stroke-linecap="round"/>
                      </svg>
                      <span>
                        {p >= 90
                          ? `You've used ${p}% of your ${stat.label.toLowerCase()} limit. Upgrade now to avoid disruption.`
                          : `${100 - p}% remaining. Consider upgrading before you run out.`}
                      </span>
                    </div>
                  {/if}
                {:else}
                  <div class="usage-unlimited-bar">
                    <span class="unlimited-label">No limit on your plan</span>
                  </div>
                {/if}
              </div>
            {/if}
          </div>
        {/each}
      </div>
    </div>

    <!-- Feature matrix -->
    <div class="section">
      <p class="section-label">What's included in {meta.label}</p>
      <div class="features-grid">
        {#each features() as feat (feat.key)}
          <div class="feat-card {feat.enabled ? 'feat-card--on' : 'feat-card--off'}">
            <div class="feat-card__icon" style="color: {feat.enabled ? 'var(--brand)' : 'var(--text-muted)'}">
              <!-- eslint-disable-next-line svelte/no-at-html-tags -->
              {@html feat.icon}
            </div>
            <div class="feat-card__body">
              <div class="feat-card__name-row">
                <span class="feat-name">{feat.label}</span>
                {#if feat.enabled}
                  <span class="feat-check">
                    <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
                      <path d="M2 5.5l2.5 2.5L9 3" stroke="var(--success)" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
                    </svg>
                  </span>
                {:else}
                  <span class="feat-lock">
                    <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
                      <rect x="1.5" y="4.5" width="8" height="6" rx="1.2" stroke="currentColor" stroke-width="1.1"/>
                      <path d="M3 4.5V3.5a2.5 2.5 0 0 1 5 0v1" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>
                    </svg>
                  </span>
                {/if}
              </div>
              <p class="feat-desc">{feat.desc}</p>
            </div>
          </div>
        {/each}
      </div>
    </div>

    <!-- Upgrade nudge if on free or close to limits -->
    {#if hasUpgrade}
      <div class="upgrade-nudge">
        <div class="upgrade-nudge__left">
          <div class="upgrade-nudge__icon">
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
              <path d="M10 2L13 8.5H19L14 12.5 16 19 10 15.5 4 19 6 12.5 1 8.5H7L10 2z" stroke="var(--brand)" stroke-width="1.4" stroke-linejoin="round"/>
            </svg>
          </div>
          <div>
            <p class="upgrade-nudge__title">Want more?</p>
            <p class="upgrade-nudge__sub">
              Upgrade to unlock more connections, team seats, AI quota, automated backups, and advanced features. Plans start affordable.
            </p>
          </div>
        </div>
        <a href="/w/{slug}/settings/billing" class="btn-upgrade-lg">Compare plans →</a>
      </div>
    {/if}
  {/if}
</div>

<style>
  .limits-page {
    max-width: 860px;
    margin: 0 auto;
    padding: 2rem 1.5rem 4rem;
    display: flex;
    flex-direction: column;
    gap: 2rem;
  }

  /* ── Head ── */
  .page-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    flex-wrap: wrap;
  }

  .page-head__left {
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
  }

  .back-link {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--text-muted);
    text-decoration: none;
    transition: color 0.15s;
    margin-bottom: 0.25rem;
  }

  .back-link:hover { color: var(--text-secondary); }

  .page-title {
    font-size: 1.375rem;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.02em;
    margin: 0;
  }

  .page-desc {
    font-size: 0.875rem;
    color: var(--text-secondary);
    margin: 0;
  }

  .btn-upgrade {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.5rem 1.125rem;
    background: var(--brand);
    color: #fff;
    font-size: 0.8125rem;
    font-weight: 600;
    border: none;
    border-radius: var(--radius-md);
    text-decoration: none;
    font-family: var(--font-sans);
    transition: background 0.15s;
    white-space: nowrap;
    flex-shrink: 0;
  }

  .btn-upgrade:hover { background: var(--brand-hover); }

  /* ── Tier banner ── */
  .tier-banner {
    display: flex;
    align-items: center;
    gap: 0.875rem;
    padding: 1rem 1.25rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    border-left: 3px solid var(--tier-color, var(--brand));
  }

  .tier-banner__dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    flex-shrink: 0;
    box-shadow: 0 0 0 3px color-mix(in oklab, var(--tier-color, var(--brand)) 20%, transparent);
  }

  .tier-banner__info {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .tier-banner__label {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text-primary);
  }

  .tier-banner__sub {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    line-height: 1.4;
  }

  .tier-banner__badge {
    padding: 2px 9px;
    border-radius: 999px;
    font-size: 0.6875rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    background: var(--surface-subtle);
    color: var(--text-muted);
    border: 1px solid var(--border);
    flex-shrink: 0;
  }

  .tier-banner__badge--paid {
    background: var(--brand-subtle);
    color: var(--brand);
    border-color: var(--brand-border);
  }

  /* ── Section ── */
  .section { display: flex; flex-direction: column; gap: 0.875rem; }

  .section-label {
    font-size: 0.6875rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--text-muted);
    margin: 0;
  }

  /* ── Usage grid ── */
  .usage-grid {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .usage-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    padding: 1.125rem 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 0.875rem;
    transition: border-color 0.15s;
  }

  .usage-card--alert {
    border-color: var(--error-border);
    background: color-mix(in oklab, var(--error) 2%, var(--surface));
  }

  .usage-card__top {
    display: flex;
    align-items: flex-start;
    gap: 0.875rem;
  }

  .usage-icon {
    width: 36px;
    height: 36px;
    border-radius: 9px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .usage-card__head {
    flex: 1;
    min-width: 0;
  }

  .usage-label {
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0 0 2px;
  }

  .usage-desc {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
  }

  .usage-status {
    font-size: 0.75rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    white-space: nowrap;
    flex-shrink: 0;
    margin-top: 2px;
  }

  .usage-meter-area {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .usage-numbers {
    display: flex;
    align-items: baseline;
    gap: 4px;
  }

  .used-num {
    font-family: var(--font-mono);
    font-size: 1.375rem;
    font-weight: 700;
    color: var(--text-primary);
  }

  .max-num {
    font-size: 0.8125rem;
    color: var(--text-muted);
    font-family: var(--font-mono);
  }

  .usage-bar {
    height: 8px;
    background: var(--surface-subtle);
    border-radius: 999px;
    overflow: hidden;
    position: relative;
  }

  .usage-bar__fill {
    height: 100%;
    border-radius: 999px;
    transition: width 0.6s cubic-bezier(0.16, 1, 0.3, 1);
  }

  .usage-bar__fill.pulsing {
    animation: pulse-bar 2s ease-in-out infinite;
  }

  @keyframes pulse-bar {
    0%, 100% { opacity: 1; }
    50% { opacity: 0.6; }
  }

  .usage-unlimited-bar {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .unlimited-label {
    font-size: 0.75rem;
    color: var(--success);
    font-weight: 500;
  }

  .usage-warn {
    display: flex;
    align-items: flex-start;
    gap: 6px;
    font-size: 0.75rem;
    color: var(--text-secondary);
    line-height: 1.45;
  }

  .usage-warn svg { flex-shrink: 0; margin-top: 1px; }

  .usage-fixed {
    display: flex;
    align-items: baseline;
    gap: 8px;
  }

  .usage-fixed__val {
    font-family: var(--font-mono);
    font-size: 1.375rem;
    font-weight: 700;
    color: var(--text-primary);
  }

  .usage-fixed__sub {
    font-size: 0.8125rem;
    color: var(--text-muted);
  }

  /* ── Features grid ── */
  .features-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
    gap: 0.625rem;
  }

  .feat-card {
    display: flex;
    align-items: flex-start;
    gap: 0.75rem;
    padding: 0.875rem 1rem;
    border-radius: var(--radius-md);
    border: 1px solid var(--border);
    transition: border-color 0.15s;
  }

  .feat-card--on {
    background: var(--surface);
  }

  .feat-card--off {
    background: var(--surface-subtle);
    opacity: 0.65;
  }

  .feat-card__icon {
    flex-shrink: 0;
    margin-top: 2px;
  }

  .feat-card__body {
    flex: 1;
    min-width: 0;
  }

  .feat-card__name-row {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-bottom: 3px;
  }

  .feat-name {
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-primary);
  }

  .feat-check {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: var(--success-subtle);
    border: 1px solid var(--success-border);
    flex-shrink: 0;
  }

  .feat-lock {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    color: var(--text-muted);
    flex-shrink: 0;
  }

  .feat-desc {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
    line-height: 1.4;
  }

  /* ── Upgrade nudge ── */
  .upgrade-nudge {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1.5rem;
    padding: 1.25rem 1.5rem;
    background: color-mix(in oklab, var(--brand) 4%, var(--surface));
    border: 1px solid var(--brand-border);
    border-radius: var(--radius-lg);
    flex-wrap: wrap;
  }

  .upgrade-nudge__left {
    display: flex;
    align-items: flex-start;
    gap: 0.875rem;
    flex: 1;
    min-width: 0;
  }

  .upgrade-nudge__icon {
    width: 40px;
    height: 40px;
    border-radius: 10px;
    background: var(--brand-subtle);
    border: 1px solid var(--brand-border);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .upgrade-nudge__title {
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0 0 4px;
  }

  .upgrade-nudge__sub {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.5;
  }

  .btn-upgrade-lg {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.625rem 1.25rem;
    background: var(--brand);
    color: #fff;
    font-size: 0.875rem;
    font-weight: 600;
    border: none;
    border-radius: var(--radius-md);
    text-decoration: none;
    font-family: var(--font-sans);
    white-space: nowrap;
    transition: background 0.15s;
    flex-shrink: 0;
  }

  .btn-upgrade-lg:hover { background: var(--brand-hover); }

  /* ── Skeleton ── */
  .skeleton-grid {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .usage-skeleton {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    padding: 1.125rem 1.25rem;
    display: flex;
    align-items: flex-start;
    gap: 0.875rem;
  }

  .skeleton {
    background: linear-gradient(90deg, var(--surface-subtle) 25%, var(--border) 50%, var(--surface-subtle) 75%);
    background-size: 200% 100%;
    animation: shimmer 1.5s ease-in-out infinite;
  }

  @keyframes shimmer { 0% { background-position: 200% 0; } 100% { background-position: -200% 0; } }

  @media (max-width: 640px) {
    .features-grid { grid-template-columns: 1fr; }
    .usage-card__top { flex-wrap: wrap; }
    .upgrade-nudge { flex-direction: column; }
  }
</style>