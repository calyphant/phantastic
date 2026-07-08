<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/ai/quota/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { onMount } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import type { Connection } from "$lib/api";

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });
  const conn   = $derived($page.data?.connection as Connection | undefined);
  const connId = $derived($page.data?.connectionId as string);
  const slug   = $derived($page.data?.workspaceSlug as string);

  // ── Quota state ──
  interface QuotaData {
    tier: string;
    daily_limit: number;
    used_today: number;
    remaining: number;
    unlimited: boolean;
    resets_at: string;
  }

  interface AiStatus {
    available: boolean;
    default_model: string;
    thinking_model: string;
  }

  let quota      = $state<QuotaData | null>(null);
  let aiStatus   = $state<AiStatus | null>(null);
  let loading    = $state(true);
  let error      = $state("");

  async function load() {
    loading = true;
    error   = "";
    try {
      const [quotaRes, statusRes] = await Promise.all([
        api.ai.quota(),
        api.ai.status(),
      ]);
      if (quotaRes.ok)  quota    = quotaRes.data;
      else              error    = quotaRes.error.error ?? "Couldn't load quota.";
      if (statusRes.ok) aiStatus = statusRes.data;
    } catch {
      error = "Network error. Check your connection.";
    } finally {
      loading = false;
    }
  }

  // ── Tier info ──
  const tierMeta: Record<string, { label: string; color: string; requests: number | "custom"; description: string }> = {
    explorer:   { label: "Explorer",   color: "var(--text-muted)",  requests: 20,          description: "Free tier — great for getting started." },
    builder:    { label: "Builder",    color: "var(--success)",     requests: 200,          description: "Solo builders & indie hackers." },
    team:       { label: "Team",       color: "var(--brand)",       requests: 1000,         description: "Small teams who ship fast." },
    mega_team:  { label: "Mega Team",  color: "var(--pulse)",       requests: 5000,         description: "Growing orgs with heavy AI usage." },
    enterprise: { label: "Enterprise", color: "var(--warning)",     requests: "custom",  description: "Custom quota. Full power." },
  };

  // ── Derived ──
  const usedPct = $derived(
    quota && !quota.unlimited
      ? Math.min(100, Math.round((quota.used_today / quota.daily_limit) * 100))
      : 0
  );

  const remainingPct = $derived(100 - usedPct);

  const barColor = $derived(
    usedPct >= 90 ? "var(--error)"   :
    usedPct >= 70 ? "var(--warning)" :
                    "var(--pulse)"
  );

  const resetTime = $derived(() => {
    if (!quota?.resets_at) return "—";
    const d = new Date(quota.resets_at);
    const now = new Date();
    const diffMs = d.getTime() - now.getTime();
    if (diffMs <= 0) return "Soon";
    const hours   = Math.floor(diffMs / 3_600_000);
    const minutes = Math.floor((diffMs % 3_600_000) / 60_000);
    if (hours > 0) return `in ${hours}h ${minutes}m`;
    return `in ${minutes}m`;
  });

  const resetTimeAbsolute = $derived(() => {
    if (!quota?.resets_at) return "—";
    return new Date(quota.resets_at).toLocaleTimeString("en-US", {
      hour: "2-digit", minute: "2-digit", timeZoneName: "short"
    });
  });

  const currentTierMeta = $derived(tierMeta[quota?.tier ?? "explorer"] ?? tierMeta["explorer"]);

  onMount(load);
</script>

<svelte:head>
  <title>AI Quota — {conn?.name ?? "Connection"}</title>
</svelte:head>

<div class="quota-page">

  <!-- ── Header ── -->
  <div class="qp-header">
    <a href="/w/{slug}/connections/{connId}/ai" class="back-link">
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
        <path d="M9 2L4 7l5 5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
      Back to AI assistant
    </a>
    <div class="qp-header__title-row">
      <div class="qp-icon">
        <svg width="22" height="22" viewBox="0 0 22 22" fill="none">
          <circle cx="11" cy="11" r="9" stroke="var(--pulse)" stroke-width="1.5"/>
          <path d="M7.5 11h7M11 7.5v7" stroke="var(--pulse)" stroke-width="1.3" stroke-linecap="round"/>
          <circle cx="11" cy="11" r="2.5" fill="var(--pulse)" fill-opacity="0.3"/>
        </svg>
      </div>
      <div>
        <h1 class="qp-header__title">AI Quota</h1>
        <p class="qp-header__sub">How many SQL generations you get per day, and where you stand right now.</p>
      </div>
    </div>
  </div>

  {#if loading}
    <div class="loading-state">
      <div class="loading-spinner">
        <svg width="32" height="32" viewBox="0 0 32 32" fill="none" class="spin">
          <circle cx="16" cy="16" r="13" stroke="var(--border)" stroke-width="2.5"/>
          <path d="M16 3a13 13 0 0 1 13 13" stroke="var(--pulse)" stroke-width="2.5" stroke-linecap="round"/>
        </svg>
      </div>
      <p>Loading your quota…</p>
    </div>

  {:else if error}
    <div class="error-state">
      <div class="error-state__icon">
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
          <circle cx="10" cy="10" r="8.5" stroke="var(--error)" stroke-width="1.3"/>
          <path d="M10 6v4.5M10 13v.5" stroke="var(--error)" stroke-width="1.5" stroke-linecap="round"/>
        </svg>
      </div>
      <p>{error}</p>
      <button class="retry-btn" onclick={load}>Try again</button>
    </div>

  {:else if quota}
    <div class="quota-grid">

      <!-- ── Main quota card ── -->
      <div class="main-card">
        <div class="main-card__head">
          <div class="main-card__left">
            <span class="tier-badge" style="--tc: {currentTierMeta.color}">
              {currentTierMeta.label}
            </span>
            <h2 class="main-card__title">Daily usage</h2>
          </div>
          <div class="main-card__right">
            {#if aiStatus}
              <div class="ai-status {aiStatus.available ? 'ai-status--on' : 'ai-status--off'}">
                <span class="ai-status__dot"></span>
                <span>AI {aiStatus.available ? "available" : "unavailable"}</span>
              </div>
            {/if}
          </div>
        </div>

        {#if quota.unlimited}
          <!-- Unlimited tier -->
          <div class="unlimited-display">
            <div class="unlimited-display__symbol">∞</div>
            <div class="unlimited-display__text">
              <p class="unlimited-display__label">Custom requests</p>
              <p class="unlimited-display__sub">Your plan uses custom quota settings managed by your organization.</p>
            </div>
          </div>
        {:else}
          <!-- Metered tier -->
          <div class="usage-display">
            <div class="usage-numbers">
              <div class="usage-numbers__used">
                <span class="usage-big">{quota.used_today}</span>
                <span class="usage-label">used today</span>
              </div>
              <div class="usage-numbers__divider">/</div>
              <div class="usage-numbers__total">
                <span class="usage-big usage-big--muted">{quota.daily_limit}</span>
                <span class="usage-label">daily limit</span>
              </div>
              <div class="usage-numbers__remaining">
                <span class="usage-big" style="color: {barColor}">{quota.remaining}</span>
                <span class="usage-label">left</span>
              </div>
            </div>

            <!-- Bar -->
            <div class="usage-bar-wrap">
              <div class="usage-bar">
                <div
                  class="usage-bar__fill"
                  style="width: {usedPct}%; background: {barColor};"
                ></div>
              </div>
              <div class="usage-bar__labels">
                <span class="usage-bar__pct" style="color: {barColor}">{usedPct}% used</span>
                <span class="usage-bar__reset">{remainingPct}% remaining · Resets {resetTime()}</span>
              </div>
            </div>

            <!-- Reset time -->
            <div class="reset-row">
              <div class="reset-row__icon">
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                  <circle cx="7" cy="7" r="5.5" stroke="var(--text-muted)" stroke-width="1.1"/>
                  <path d="M7 4v3.5L9 8.5" stroke="var(--text-muted)" stroke-width="1.2" stroke-linecap="round"/>
                </svg>
              </div>
              <p class="reset-row__text">
                Quota resets daily at <strong>{resetTimeAbsolute()}</strong>
              </p>
            </div>

            <!-- Warning if low -->
            {#if quota.remaining <= 5 && quota.remaining > 0}
              <div class="quota-warn">
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                  <path d="M7 1.5L12.5 11H1.5L7 1.5z" stroke="var(--warning)" stroke-width="1.2" stroke-linejoin="round"/>
                  <path d="M7 5.5v2.5M7 10v.4" stroke="var(--warning)" stroke-width="1.3" stroke-linecap="round"/>
                </svg>
                <p>Almost out — only <strong>{quota.remaining} {quota.remaining === 1 ? "request" : "requests"}</strong> left today. Use them wisely, or upgrade for more.</p>
              </div>
            {:else if quota.remaining === 0}
              <div class="quota-empty">
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                  <circle cx="7" cy="7" r="5.5" stroke="var(--error)" stroke-width="1.2"/>
                  <path d="M4.5 4.5l5 5M9.5 4.5l-5 5" stroke="var(--error)" stroke-width="1.3" stroke-linecap="round"/>
                </svg>
                <p>You've hit today's limit. Resets {resetTime()} at {resetTimeAbsolute()}.</p>
              </div>
            {/if}
          </div>
        {/if}

        <!-- Thinking mode note -->
        <div class="thinking-note">
          <div class="thinking-note__icon">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path d="M7 1.5L12.5 11H1.5L7 1.5z" stroke="var(--pulse)" stroke-width="1.2" stroke-linejoin="round"/>
              <path d="M7 5.5v2.5M7 10v.4" stroke="var(--pulse)" stroke-width="1.3" stroke-linecap="round"/>
            </svg>
          </div>
          <p>Deep reasoning mode uses <strong>3× your daily quota</strong> per request. Worth it for complex schemas, but save it for when you really need it.</p>
        </div>
      </div>

      <!-- ── Side column ── -->
      <div class="side-col">

        <!-- Models card -->
        {#if aiStatus}
          <div class="info-card">
            <div class="info-card__head">
              <h3 class="info-card__title">Models</h3>
            </div>
            <div class="model-rows">
              <div class="model-row">
                <div class="model-row__icon model-row__icon--standard">
                  <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                    <path d="M7 1.5l1.5.9 1.7-.4 1 1.5 1.3 1.1-.4 1.6.9 1.5-.9 1.5.4 1.6-1.3 1.1-1 1.5-1.7-.4L7 12.5 5.5 13.4l-1.7-.4-1-1.5-1.3-1.1.4-1.6-.9-1.5.9-1.5-.4-1.6 1.3-1.1 1-1.5 1.7.4 1.5-.9z" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/>
                    <circle cx="7" cy="7" r="1.8" fill="currentColor"/>
                  </svg>
                </div>
                <div class="model-row__info">
                  <span class="model-row__name">Standard</span>
                  <span class="model-row__model">{aiStatus.default_model}</span>
                </div>
                <span class="model-row__cost">1× quota</span>
              </div>
              <div class="model-row">
                <div class="model-row__icon model-row__icon--thinking">
                  <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                    <circle cx="7" cy="7" r="5.5" stroke="var(--pulse)" stroke-width="1.1"/>
                    <path d="M4.5 7h5M7 4.5v5" stroke="var(--pulse)" stroke-width="1.2" stroke-linecap="round"/>
                    <circle cx="7" cy="7" r="1.5" fill="var(--pulse)" opacity="0.4"/>
                  </svg>
                </div>
                <div class="model-row__info">
                  <span class="model-row__name">Deep reasoning</span>
                  <span class="model-row__model">{aiStatus.thinking_model}</span>
                </div>
                <span class="model-row__cost model-row__cost--expensive">3× quota</span>
              </div>
            </div>
          </div>
        {/if}

        <!-- All tiers card -->
        <div class="info-card">
          <div class="info-card__head">
            <h3 class="info-card__title">Quota by plan</h3>
          </div>
          <div class="tier-rows">
            {#each Object.entries(tierMeta) as [key, meta] (key)}
              <div class="tier-row {key === (quota?.tier ?? 'explorer') ? 'tier-row--active' : ''}">
                <div class="tier-row__left">
                  <span class="tier-row__dot" style="background: {meta.color}"></span>
                  <span class="tier-row__label">{meta.label}</span>
                  {#if key === (quota?.tier ?? 'explorer')}
                    <span class="tier-row__you">You</span>
                  {/if}
                </div>
                <span class="tier-row__requests">
                  {meta.requests === "custom" ? "Custom" : `${meta.requests.toLocaleString()} / day`}
                </span>
              </div>
            {/each}
          </div>
          <div class="tier-upgrade-hint">
            <a href="/w/{slug}/settings/billing" class="upgrade-link">
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                <path d="M6 1.5v9M2 5.5l4-4 4 4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
              Upgrade your plan
            </a>
            <a href="/w/{slug}/settings/billing/ai-credits" class="upgrade-link">
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                <circle cx="6" cy="6" r="4.5" stroke="currentColor" stroke-width="1.2"/>
                <path d="M6 3.5v5M4 6h4" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
              </svg>
              Buy AI credits
            </a>
          </div>
        </div>

        <!-- Tips card -->
        <div class="info-card">
          <div class="info-card__head">
            <h3 class="info-card__title">Getting the most out of AI</h3>
          </div>
          <ul class="tips-list">
            <li>Include table names when you know them — saves a round-trip</li>
            <li>Use standard mode for quick lookups, deep reasoning for complex JOINs</li>
            <li>The "Explain" feature uses your quota too — one request per explain</li>
            <li>Generated SQL can be tweaked in the query editor before running</li>
          </ul>
        </div>
      </div>
    </div>
  {/if}
</div>

<style>
  .quota-page {
    max-width: 960px;
    margin: 0 auto;
    padding: 1.75rem 1.5rem;
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
  }

  /* ── Header ── */
  .back-link {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 0.8125rem;
    color: var(--text-muted);
    text-decoration: none;
    margin-bottom: 0.75rem;
    transition: color 0.15s;
  }
  .back-link:hover { color: var(--text-secondary); }

  .qp-header__title-row {
    display: flex;
    align-items: center;
    gap: 0.875rem;
  }

  .qp-icon {
    width: 48px;
    height: 48px;
    border-radius: 12px;
    background: var(--pulse-subtle);
    border: 1px solid var(--pulse-border);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .qp-header__title {
    font-size: 1.5rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0 0 3px;
    letter-spacing: -0.02em;
    font-family: var(--font-mono);
  }

  .qp-header__sub {
    font-size: 0.875rem;
    color: var(--text-muted);
    margin: 0;
  }

  /* ── Loading / Error ── */
  .loading-state, .error-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.875rem;
    padding: 4rem 2rem;
    text-align: center;
    font-size: 0.875rem;
    color: var(--text-muted);
  }

  .loading-spinner { animation: spin 1s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }

  .error-state__icon { color: var(--error); }

  .retry-btn {
    padding: 0.4375rem 1rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    color: var(--text-secondary);
    cursor: pointer;
    font-family: var(--font-sans);
    transition: border-color 0.15s;
  }
  .retry-btn:hover { border-color: var(--border-strong); color: var(--text-primary); }

  /* ── Grid ── */
  .quota-grid {
    display: grid;
    grid-template-columns: 1fr 300px;
    gap: 1.25rem;
    align-items: start;
  }

  /* ── Main card ── */
  .main-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    overflow: hidden;
    display: flex;
    flex-direction: column;
  }

  .main-card__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 1.25rem 1.5rem;
    border-bottom: 1px solid var(--border);
    background: var(--surface-subtle);
    gap: 0.75rem;
    flex-wrap: wrap;
  }

  .main-card__left {
    display: flex;
    align-items: center;
    gap: 0.625rem;
  }

  .tier-badge {
    display: inline-flex;
    align-items: center;
    padding: 2px 10px;
    border-radius: 999px;
    font-size: 0.6875rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    border: 1px solid color-mix(in oklab, var(--tc) 35%, transparent);
    background: color-mix(in oklab, var(--tc) 12%, transparent);
    color: var(--tc);
  }

  .main-card__title {
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
  }

  .ai-status {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 0.75rem;
    font-weight: 500;
    padding: 4px 10px;
    border-radius: 999px;
    border: 1px solid;
  }

  .ai-status--on {
    color: var(--success);
    border-color: var(--success-border);
    background: var(--success-subtle);
  }

  .ai-status--off {
    color: var(--text-muted);
    border-color: var(--border);
    background: var(--surface-subtle);
  }

  .ai-status__dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: currentColor;
    flex-shrink: 0;
  }

  /* ── Unlimited display ── */
  .unlimited-display {
    display: flex;
    align-items: center;
    gap: 1.5rem;
    padding: 2.5rem 1.5rem;
  }

  .unlimited-display__symbol {
    font-size: 4rem;
    font-family: var(--font-mono);
    font-weight: 700;
    color: var(--pulse);
    line-height: 1;
    flex-shrink: 0;
    text-shadow: 0 0 30px color-mix(in oklab, var(--pulse) 40%, transparent);
  }

  .unlimited-display__label {
    font-size: 1.25rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0 0 6px;
  }

  .unlimited-display__sub {
    font-size: 0.875rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.5;
  }

  /* ── Metered display ── */
  .usage-display {
    padding: 1.5rem;
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
  }

  .usage-numbers {
    display: flex;
    align-items: flex-end;
    gap: 1.5rem;
  }

  .usage-numbers__used,
  .usage-numbers__total,
  .usage-numbers__remaining {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .usage-numbers__divider {
    font-size: 1.75rem;
    color: var(--border-strong);
    font-family: var(--font-mono);
    line-height: 1;
    padding-bottom: 18px;
  }

  .usage-big {
    font-size: 2.75rem;
    font-family: var(--font-mono);
    font-weight: 700;
    color: var(--text-primary);
    line-height: 1;
    letter-spacing: -0.03em;
  }

  .usage-big--muted { color: var(--text-muted); }

  .usage-label {
    font-size: 0.6875rem;
    color: var(--text-muted);
    font-weight: 500;
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  /* Bar */
  .usage-bar-wrap {
    display: flex;
    flex-direction: column;
    gap: 0.4375rem;
  }

  .usage-bar {
    height: 8px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 999px;
    overflow: hidden;
  }

  .usage-bar__fill {
    height: 100%;
    border-radius: 999px;
    transition: width 0.6s cubic-bezier(0.34, 1.56, 0.64, 1);
  }

  .usage-bar__labels {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .usage-bar__pct {
    font-size: 0.75rem;
    font-weight: 600;
    font-family: var(--font-mono);
  }

  .usage-bar__reset {
    font-size: 0.75rem;
    color: var(--text-muted);
  }

  /* Reset row */
  .reset-row {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0.625rem 0.875rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
  }

  .reset-row__text {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
  }

  .reset-row__text strong { color: var(--text-primary); font-weight: 600; }

  /* Warnings */
  .quota-warn, .quota-empty {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 0.75rem 0.875rem;
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    line-height: 1.5;
    animation: pop-in 0.2s ease both;
  }

  @keyframes pop-in {
    from { opacity: 0; transform: scale(0.97); }
    to   { opacity: 1; transform: scale(1); }
  }

  .quota-warn {
    background: var(--warning-subtle);
    border: 1px solid var(--warning-border);
    color: var(--text-secondary);
  }
  .quota-warn svg { flex-shrink: 0; margin-top: 1px; }
  .quota-warn p  { margin: 0; }
  .quota-warn strong { color: var(--warning); }

  .quota-empty {
    background: var(--error-subtle);
    border: 1px solid var(--error-border);
    color: var(--text-secondary);
  }
  .quota-empty svg { flex-shrink: 0; margin-top: 1px; }
  .quota-empty p  { margin: 0; }

  /* Thinking note */
  .thinking-note {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 1rem 1.5rem;
    border-top: 1px solid var(--border);
    background: color-mix(in oklab, var(--pulse) 5%, var(--surface));
    font-size: 0.8125rem;
    color: var(--text-secondary);
    line-height: 1.5;
  }

  .thinking-note__icon { flex-shrink: 0; margin-top: 1px; }
  .thinking-note p  { margin: 0; }
  .thinking-note strong { color: var(--pulse); }

  /* ── Side column ── */
  .side-col {
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  .info-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    overflow: hidden;
  }

  .info-card__head {
    padding: 0.875rem 1.125rem;
    border-bottom: 1px solid var(--border);
    background: var(--surface-subtle);
  }

  .info-card__title {
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
  }

  /* Model rows */
  .model-rows {
    display: flex;
    flex-direction: column;
  }

  .model-row {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0.75rem 1.125rem;
    border-bottom: 1px solid var(--border);
  }

  .model-row:last-child { border-bottom: none; }

  .model-row__icon {
    width: 28px;
    height: 28px;
    border-radius: 7px;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    border: 1px solid var(--border);
  }

  .model-row__icon--standard {
    background: var(--surface-subtle);
    color: var(--text-secondary);
  }

  .model-row__icon--thinking {
    background: var(--pulse-subtle);
    border-color: var(--pulse-border);
  }

  .model-row__info {
    display: flex;
    flex-direction: column;
    gap: 2px;
    flex: 1;
    min-width: 0;
  }

  .model-row__name {
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-primary);
  }

  .model-row__model {
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    color: var(--text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .model-row__cost {
    font-size: 0.6875rem;
    font-weight: 600;
    padding: 2px 7px;
    border-radius: 999px;
    background: var(--surface-subtle);
    color: var(--text-muted);
    border: 1px solid var(--border);
    white-space: nowrap;
  }

  .model-row__cost--expensive {
    background: var(--pulse-subtle);
    color: var(--pulse);
    border-color: var(--pulse-border);
  }

  /* Tier rows */
  .tier-rows {
    display: flex;
    flex-direction: column;
  }

  .tier-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    padding: 0.5625rem 1.125rem;
    border-bottom: 1px solid var(--border);
    transition: background 0.12s;
  }

  .tier-row:last-child { border-bottom: none; }

  .tier-row--active {
    background: color-mix(in oklab, var(--brand) 5%, var(--surface));
  }

  .tier-row__left {
    display: flex;
    align-items: center;
    gap: 7px;
  }

  .tier-row__dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    flex-shrink: 0;
  }

  .tier-row__label {
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-primary);
  }

  .tier-row__you {
    font-size: 0.5625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    padding: 1px 5px;
    border-radius: 3px;
    background: var(--brand-subtle);
    color: var(--brand);
    border: 1px solid var(--brand-border);
  }

  .tier-row__requests {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--text-secondary);
    font-weight: 500;
  }

  .tier-upgrade-hint {
    padding: 0.625rem 1.125rem;
    border-top: 1px solid var(--border);
    background: var(--surface-subtle);
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
    align-items: flex-start;
  }

  .upgrade-link {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--brand);
    text-decoration: none;
    transition: color 0.15s;
  }
  .upgrade-link:hover { color: var(--brand-hover); }

  /* Tips */
  .tips-list {
    padding: 0.875rem 1.125rem 0.875rem 2.125rem;
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .tips-list li {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    line-height: 1.5;
  }

  /* ── Responsive ── */
  @media (max-width: 800px) {
    .quota-grid {
      grid-template-columns: 1fr;
    }
    .usage-numbers {
      flex-wrap: wrap;
      gap: 1rem;
    }
    .usage-numbers__divider { display: none; }
  }

  @media (max-width: 600px) {
    .quota-page { padding: 1rem; }
    .usage-big { font-size: 2rem; }
  }
</style>
