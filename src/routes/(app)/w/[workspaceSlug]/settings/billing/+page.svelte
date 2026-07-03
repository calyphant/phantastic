<!-- src/routes/(app)/w/[workspaceSlug]/settings/billing/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { onMount } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { toast } from "$lib/stores/toast.svelte";
  import { workspaceSettingsHref, workspaceSettingsNav } from "$lib/config/workspace-settings-nav";

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });
  const workspace = $derived($page.data?.workspace);
  const slug = $derived(($page.params as Record<string, string>).workspaceSlug);
  const currentPath = $derived($page.url.pathname);

  type Currency = "NGN" | "USD";

  let currency = $state<Currency>("NGN");
  let loading = $state(true);
  let checkingOut = $state<string | null>(null);

  let currentPlan = $state<{
    tier: string;
    status: string;
    billing_currency: "NGN" | "USD";
    current_period_end: string;
    cancelled_at: string | null;
  } | null>(null);

  let plans = $state<Array<{
    tier: string;
    prices: Record<"NGN" | "USD", { amount_minor: number; display: string; currency: string }>;
    limits: Record<string, number>;
    features: string[];
  }>>([]);

  let invoices = $state<Array<{
    id: string;
    amount_minor: number;
    amount_display: string;
    currency: "USD" | "NGN";
    status: string;
    tier: string;
    created_at: string;
  }>>([]);

  let loadingInvoices = $state(false);

  const tierOrder = ["explorer", "builder", "team", "mega_team", "enterprise"];

  const tierMeta: Record<string, { label: string; color: string; desc: string }> = {
    explorer: { label: "Explorer", color: "var(--text-muted)", desc: "For individuals getting started" },
    builder: { label: "Builder", color: "var(--success)", desc: "For professional developers" },
    team: { label: "Team", color: "var(--brand)", desc: "For collaborating teams" },
    mega_team: { label: "Mega Team", color: "var(--pulse)", desc: "For larger teams with more scale" },
    enterprise: { label: "Enterprise", color: "var(--warning)", desc: "Custom everything" },
  };

  const currentTier = $derived(workspace?.billing_tier ?? "explorer");
  const currentTierIndex = $derived(tierOrder.indexOf(currentTier));

  const settingsLinks = $derived(
    workspaceSettingsNav.map((item) => ({
      href: workspaceSettingsHref(slug, item.segment),
      label: item.label,
    }))
  );

  async function loadBilling() {
    loading = true;
    try {
      const [meResult, plansResult] = await Promise.all([
        api.platform.billing.me(),
        api.platform.billing.plans(),
      ]);

      if (meResult.ok) {
        currentPlan = meResult.data;
        currency = meResult.data.billing_currency ?? "NGN";
      }
      if (plansResult.ok) {
        plans = plansResult.data.plans.filter(p => p.tier !== "enterprise");
      }
    } catch {
      toast.error("Couldn't load billing info");
    } finally {
      loading = false;
    }
  }

  async function loadInvoices() {
    loadingInvoices = true;
    try {
      const result = await api.platform.billing.invoices();
      if (result.ok) invoices = result.data.invoices;
    } catch {
      // silent
    } finally {
      loadingInvoices = false;
    }
  }

  async function checkout(tier: string) {
    if (tier === "enterprise") {
      window.open("mailto:hello@calyphant.com?subject=Enterprise+Plan", "_blank");
      return;
    }
    checkingOut = tier;
    try {
      const redirectUrl = `${window.location.origin}/billing/success`;
      const result = await api.platform.billing.checkout({
        tier: tier as "builder" | "team" | "mega_team",
        currency,
        redirect_url: redirectUrl,
        workspace_id: workspace?.id,
      });
      if (result.ok) {
        window.location.href = result.data.payment_link;
      } else {
        const cls = api.platform.billing.classifyFailure(result);
        if (cls === "contact_sales_required") {
          toast.info("Contact us for this plan", "Reach out at hello@calyphant.com");
        } else {
          toast.error("Checkout failed", result.error.error ?? "Please try again.");
        }
      }
    } catch {
      toast.error("Checkout failed");
    } finally {
      checkingOut = null;
    }
  }

  function formatDate(iso: string) {
    return new Date(iso).toLocaleDateString("en-US", {
      month: "short", day: "numeric", year: "numeric"
    });
  }

  function daysUntil(iso: string) {
    const diff = new Date(iso).getTime() - Date.now();
    return Math.ceil(diff / 86400000);
  }

  onMount(() => {
    loadBilling();
    loadInvoices();
  });
</script>

<svelte:head>
  <title>Billing — {workspace?.name ?? "Workspace"}</title>
</svelte:head>

<div class="billing-page">
  <!-- Page header -->
  <div class="page-head">
    <div>
      <h1 class="page-title">Billing</h1>
      <p class="page-desc">Your plan, usage, and payment history.</p>
    </div>
    <!-- Currency toggle -->
    <div class="currency-toggle">
      <button
        class="currency-btn {currency === 'NGN' ? 'currency-btn--active' : ''}"
        onclick={() => (currency = "NGN")}
      >₦ NGN</button>
      <button
        class="currency-btn {currency === 'USD' ? 'currency-btn--active' : ''}"
        onclick={() => (currency = "USD")}
      >$ USD</button>
    </div>
  </div>

  <nav class="settings-tabs" aria-label="Workspace settings sections">
    {#each settingsLinks as item (item.href)}
      <a
        href={item.href}
        class="settings-tab {currentPath === item.href || currentPath.startsWith(item.href + '/') ? 'settings-tab--active' : ''}"
      >
        {item.label}
      </a>
    {/each}
  </nav>

  {#if loading}
    <!-- Skeleton -->
    <div class="skeleton-wrap">
      {#each { length: 3 } as _, i (i)}
        <div class="plan-skeleton">
          <div class="skeleton" style="width: 60px; height: 10px; border-radius: 4px;"></div>
          <div class="skeleton" style="width: 90px; height: 28px; border-radius: 4px; margin-top: 8px;"></div>
          <div class="skeleton" style="width: 140px; height: 11px; border-radius: 4px; margin-top: 6px;"></div>
        </div>
      {/each}
    </div>
  {:else}
    <!-- Current plan status -->
    {#if currentPlan}
      <div class="current-plan-card">
        <div class="current-plan-card__left">
          <div class="current-plan-badge" style="color: {tierMeta[currentTier]?.color ?? 'var(--brand)'}; border-color: {tierMeta[currentTier]?.color ?? 'var(--brand)'}33; background: {tierMeta[currentTier]?.color ?? 'var(--brand)'}11;">
            {tierMeta[currentTier]?.label ?? currentTier}
          </div>
          <div>
            <p class="current-plan-label">Current plan</p>
            <p class="current-plan-detail">
              {#if currentPlan.status === "active" && currentPlan.current_period_end}
                Renews {formatDate(currentPlan.current_period_end)}
                {#if daysUntil(currentPlan.current_period_end) <= 7}
                  <span class="renew-soon">· in {daysUntil(currentPlan.current_period_end)} days</span>
                {/if}
              {:else if currentPlan.cancelled_at}
                Cancelled · ends {formatDate(currentPlan.current_period_end)}
              {:else}
                Free forever
              {/if}
            </p>
          </div>
        </div>
        <a href="/w/{slug}/settings/billing/limits" class="btn-limits-link">
          View usage →
        </a>
      </div>
    {/if}

    <!-- Plans grid -->
    <div class="plans-section">
      <p class="section-label">Available plans</p>
      <div class="plans-grid">
        {#each plans as plan (plan.tier)}
          {@const isCurrent = plan.tier === currentTier}
          {@const isUpgrade = tierOrder.indexOf(plan.tier) > currentTierIndex}
          {@const isDowngrade = tierOrder.indexOf(plan.tier) < currentTierIndex}
          {@const meta = tierMeta[plan.tier]}
          <div class="plan-card {isCurrent ? 'plan-card--current' : ''} {plan.tier === 'team' && !isCurrent ? 'plan-card--popular' : ''}">
            {#if plan.tier === 'team' && !isCurrent}
              <div class="popular-tag">Most popular</div>
            {/if}
            <div class="plan-card__head">
              <div class="plan-tier-dot" style="background: {meta?.color ?? 'var(--brand)'}"></div>
              <span class="plan-tier-name">{meta?.label ?? plan.tier}</span>
              {#if isCurrent}
                <span class="current-chip">Current</span>
              {/if}
            </div>

            <div class="plan-price">
              <span class="plan-price__amount">
                {plan.prices[currency]?.display ?? "—"}
              </span>
              {#if plan.tier !== "explorer"}
                <span class="plan-price__period">/ mo</span>
              {:else}
                <span class="plan-price__period">forever</span>
              {/if}
            </div>

            <p class="plan-desc">{meta?.desc ?? ""}</p>

            <div class="plan-limits">
              <div class="plan-limit-item">
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><circle cx="6" cy="6" r="4.5" stroke="currentColor" stroke-width="1.1"/><circle cx="6" cy="6" r="1.5" fill="currentColor"/></svg>
                <span>{plan.limits.connections ?? "—"} connections</span>
              </div>
              <div class="plan-limit-item">
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><circle cx="4" cy="4" r="2.5" stroke="currentColor" stroke-width="1.1"/><path d="M1 10a3 3 0 0 1 6 0" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/><path d="M8 6l1.5 1.5L12 4" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/></svg>
                <span>{plan.limits.workspace_members === 1 ? "Solo" : `Up to ${plan.limits.workspace_members ?? "—"} members`}</span>
              </div>
              <div class="plan-limit-item">
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M6 1v7M3 5l3 3 3-3M1 10h10" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/></svg>
                <span>{plan.limits.backups_per_month ? `${plan.limits.backups_per_month}/mo backups` : "No backups"}</span>
              </div>
              <div class="plan-limit-item">
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M2 6a2 2 0 012-2h4a2 2 0 010 4H4a2 2 0 01-2-2z" stroke="currentColor" stroke-width="1.1"/><circle cx="6" cy="6" r="1" fill="currentColor"/></svg>
                <span>{plan.limits.ai_requests_per_day === -1 ? "Unlimited AI" : `${plan.limits.ai_requests_per_day ?? 20} AI/day`}</span>
              </div>
            </div>

            <button
              class="plan-cta {isCurrent ? 'plan-cta--current' : isUpgrade ? 'plan-cta--upgrade' : isDowngrade ? 'plan-cta--downgrade' : ''}"
              onclick={() => !isCurrent && checkout(plan.tier)}
              disabled={isCurrent || checkingOut === plan.tier}
            >
              {#if checkingOut === plan.tier}
                <span class="spinner-sm"></span>
                Processing…
              {:else if isCurrent}
                Your plan
              {:else if isUpgrade}
                Upgrade →
              {:else if isDowngrade}
                Downgrade
              {/if}
            </button>
          </div>
        {/each}

        <!-- Enterprise card -->
        <div class="plan-card plan-card--enterprise">
          <div class="plan-card__head">
            <div class="plan-tier-dot" style="background: var(--warning)"></div>
            <span class="plan-tier-name">Enterprise</span>
          </div>
          <div class="plan-price">
            <span class="plan-price__amount">Custom</span>
          </div>
          <p class="plan-desc">For large orgs with custom SLAs, audit logs, and dedicated support.</p>
          <div class="plan-limits">
            <div class="plan-limit-item">
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M2 6l3 3 5-5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>
              <span>Custom connections</span>
            </div>
            <div class="plan-limit-item">
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M2 6l3 3 5-5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>
              <span>Custom member limit</span>
            </div>
            <div class="plan-limit-item">
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M2 6l3 3 5-5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>
              <span>SLA + dedicated support</span>
            </div>
            <div class="plan-limit-item">
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M2 6l3 3 5-5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>
              <span>Audit logs + SAML SSO</span>
            </div>
          </div>
          <a href="mailto:hello@calyphant.com?subject=Enterprise+Plan+Inquiry" class="plan-cta plan-cta--enterprise">
            Contact us →
          </a>
        </div>
      </div>
    </div>
  {/if}

  <!-- Invoices -->
  <div class="invoices-section">
    <p class="section-label">Payment history</p>
    {#if loadingInvoices}
      <div class="invoices-table">
        {#each { length: 3 } as _, i (i)}
          <div class="invoice-skeleton">
            <div class="skeleton" style="width: {80 + i * 20}px; height: 11px; border-radius: 4px;"></div>
            <div class="skeleton" style="width: 60px; height: 11px; border-radius: 4px;"></div>
          </div>
        {/each}
      </div>
    {:else if invoices.length === 0}
      <div class="invoices-empty">
        <svg width="28" height="28" viewBox="0 0 28 28" fill="none">
          <rect x="4" y="4" width="20" height="20" rx="3" stroke="var(--border-strong)" stroke-width="1.3"/>
          <path d="M8 10h12M8 14h8M8 18h5" stroke="var(--text-muted)" stroke-width="1.3" stroke-linecap="round"/>
        </svg>
        <p>No payments yet. Invoices will appear here after your first charge.</p>
      </div>
    {:else}
      <div class="invoices-table">
        <div class="invoices-header">
          <span>Date</span>
          <span>Plan</span>
          <span>Amount</span>
          <span>Status</span>
        </div>
        {#each invoices as inv (inv.id)}
          <div class="invoice-row">
            <span class="invoice-date">{formatDate(inv.created_at)}</span>
            <span class="invoice-tier">{tierMeta[inv.tier]?.label ?? inv.tier}</span>
            <span class="invoice-amount">{inv.amount_display}</span>
            <span class="invoice-status invoice-status--{inv.status}">
              {inv.status}
            </span>
          </div>
        {/each}
      </div>
    {/if}
  </div>

  <!-- Help note -->
  <div class="billing-note">
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
      <circle cx="7" cy="7" r="5.5" stroke="var(--text-muted)" stroke-width="1.2"/>
      <path d="M7 6v4M7 4.5v.5" stroke="var(--text-muted)" stroke-width="1.4" stroke-linecap="round"/>
    </svg>
    <p>Payments are processed by Flutterwave. Need help? Email <a href="mailto:billing@calyphant.com">billing@calyphant.com</a>.</p>
  </div>
</div>

<style>
  .billing-page {
    max-width: 900px;
    margin: 0 auto;
    padding: 2rem 1.5rem 4rem;
    display: flex;
    flex-direction: column;
    gap: 2rem;
  }

  .page-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    padding-bottom: 1.5rem;
    border-bottom: 1px solid var(--border);
    flex-wrap: wrap;
  }

  .page-title {
    font-size: 1.375rem;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.02em;
    margin: 0 0 0.25rem;
  }

  .page-desc {
    font-size: 0.875rem;
    color: var(--text-secondary);
    margin: 0;
  }

  .currency-toggle {
    display: flex;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 3px;
    gap: 2px;
    flex-shrink: 0;
  }

  .currency-btn {
    padding: 5px 14px;
    font-size: 0.8125rem;
    font-weight: 500;
    border-radius: 6px;
    border: none;
    cursor: pointer;
    background: transparent;
    color: var(--text-muted);
    font-family: var(--font-sans);
    transition: background 0.15s, color 0.15s, box-shadow 0.15s;
  }

  .currency-btn--active {
    background: var(--surface);
    color: var(--text-primary);
    box-shadow: var(--shadow-xs);
  }

  /* Settings nav */
  .settings-tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    padding-bottom: 0.25rem;
    margin-top: -1rem;
    border-bottom: 1px solid var(--border);
  }

  .settings-tab {
    display: inline-flex;
    align-items: center;
    border: 1px solid transparent;
    border-radius: 999px;
    padding: 0.4rem 0.7rem;
    font-size: 0.8rem;
    font-weight: 500;
    color: var(--text-secondary);
    text-decoration: none;
    transition: color var(--duration-fast), border-color var(--duration-fast), background var(--duration-fast);
  }

  .settings-tab:hover {
    color: var(--text-primary);
    background: var(--surface-subtle);
  }

  .settings-tab--active {
    color: var(--brand);
    border-color: color-mix(in srgb, var(--brand) 30%, transparent);
    background: color-mix(in srgb, var(--brand) 10%, var(--surface));
  }

  /* Current plan card */
  .current-plan-card {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 1.125rem 1.375rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    flex-wrap: wrap;
  }

  .current-plan-card__left {
    display: flex;
    align-items: center;
    gap: 1rem;
  }

  .current-plan-badge {
    font-size: 0.75rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    padding: 3px 10px;
    border-radius: 999px;
    border: 1px solid;
    white-space: nowrap;
  }

  .current-plan-label {
    font-size: 0.6875rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--text-muted);
    margin: 0 0 2px;
  }

  .current-plan-detail {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
  }

  .renew-soon {
    color: var(--warning);
    font-weight: 500;
  }

  .btn-limits-link {
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--brand);
    text-decoration: none;
    white-space: nowrap;
    transition: color 0.15s;
  }

  .btn-limits-link:hover { color: var(--brand-hover); }

  /* Skeleton */
  .skeleton-wrap {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 0.875rem;
  }

  .plan-skeleton {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    padding: 1.5rem;
  }

  .skeleton {
    background: linear-gradient(90deg, var(--surface-subtle) 25%, var(--border) 50%, var(--surface-subtle) 75%);
    background-size: 200% 100%;
    animation: shimmer 1.5s ease-in-out infinite;
  }

  @keyframes shimmer { 0% { background-position: 200% 0; } 100% { background-position: -200% 0; } }

  /* Section label */
  .section-label {
    font-size: 0.6875rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--text-muted);
    margin: 0 0 0.875rem;
  }

  /* Plans grid */
  .plans-section { display: flex; flex-direction: column; }

  .plans-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
    gap: 0.875rem;
  }

  .plan-card {
    position: relative;
    background: var(--surface);
    border: 1.5px solid var(--border);
    border-radius: var(--radius-lg);
    padding: 1.375rem;
    display: flex;
    flex-direction: column;
    gap: 0.875rem;
    transition: border-color 0.15s, box-shadow 0.15s;
  }

  .plan-card:hover { border-color: var(--border-strong); }

  .plan-card--current {
    border-color: var(--brand);
    background: color-mix(in oklab, var(--brand) 3%, var(--surface));
  }

  .plan-card--popular {
    border-color: var(--brand);
  }

  .plan-card--enterprise {
    border-style: dashed;
  }

  .popular-tag {
    position: absolute;
    top: -12px;
    left: 50%;
    transform: translateX(-50%);
    font-size: 0.625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--brand);
    background: var(--brand-subtle);
    border: 1px solid var(--brand-border);
    padding: 2px 10px;
    border-radius: 999px;
    white-space: nowrap;
  }

  .plan-card__head {
    display: flex;
    align-items: center;
    gap: 7px;
  }

  .plan-tier-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    flex-shrink: 0;
  }

  .plan-tier-name {
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-secondary);
    text-transform: uppercase;
    letter-spacing: 0.05em;
    flex: 1;
  }

  .current-chip {
    font-size: 0.5625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--brand);
    background: var(--brand-subtle);
    border: 1px solid var(--brand-border);
    padding: 1px 6px;
    border-radius: 999px;
  }

  .plan-price {
    display: flex;
    align-items: baseline;
    gap: 4px;
  }

  .plan-price__amount {
    font-family: var(--font-mono);
    font-size: 1.625rem;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.03em;
  }

  .plan-price__period {
    font-size: 0.75rem;
    color: var(--text-muted);
  }

  .plan-desc {
    font-size: 0.75rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.45;
  }

  .plan-limits {
    display: flex;
    flex-direction: column;
    gap: 5px;
    flex: 1;
  }

  .plan-limit-item {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 0.75rem;
    color: var(--text-secondary);
  }

  .plan-limit-item svg { flex-shrink: 0; color: var(--text-muted); }

  .plan-cta {
    width: 100%;
    padding: 0.5rem;
    font-size: 0.8125rem;
    font-weight: 600;
    border-radius: var(--radius-md);
    border: none;
    cursor: pointer;
    font-family: var(--font-sans);
    text-decoration: none;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    transition: background 0.15s, opacity 0.15s;
  }

  .plan-cta--upgrade {
    background: var(--brand);
    color: #fff;
  }

  .plan-cta--upgrade:hover:not(:disabled) { background: var(--brand-hover); }

  .plan-cta--current {
    background: var(--surface-subtle);
    color: var(--text-muted);
    cursor: default;
    border: 1px solid var(--border);
  }

  .plan-cta--downgrade {
    background: var(--surface);
    color: var(--text-secondary);
    border: 1px solid var(--border);
  }

  .plan-cta--downgrade:hover { border-color: var(--border-strong); color: var(--text-primary); }

  .plan-cta--enterprise {
    background: color-mix(in oklab, var(--warning) 10%, transparent);
    color: var(--warning);
    border: 1px solid color-mix(in oklab, var(--warning) 30%, transparent);
  }

  .plan-cta:disabled { opacity: 0.6; cursor: not-allowed; }

  /* Invoices */
  .invoices-section { display: flex; flex-direction: column; }

  .invoices-table {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    overflow: hidden;
  }

  .invoices-header {
    display: grid;
    grid-template-columns: 1fr 1fr 1fr 1fr;
    gap: 0;
    padding: 0.625rem 1.125rem;
    background: var(--surface-subtle);
    border-bottom: 1px solid var(--border);
    font-size: 0.6875rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--text-muted);
  }

  .invoice-row {
    display: grid;
    grid-template-columns: 1fr 1fr 1fr 1fr;
    padding: 0.75rem 1.125rem;
    border-bottom: 1px solid var(--border);
    font-size: 0.8125rem;
    align-items: center;
    transition: background 0.12s;
  }

  .invoice-row:last-child { border-bottom: none; }
  .invoice-row:hover { background: var(--surface-subtle); }

  .invoice-date { color: var(--text-secondary); }
  .invoice-tier { color: var(--text-primary); font-weight: 500; }
  .invoice-amount { font-family: var(--font-mono); color: var(--text-primary); font-weight: 600; }

  .invoice-status {
    font-size: 0.6875rem;
    font-weight: 600;
    text-transform: capitalize;
    padding: 2px 8px;
    border-radius: 999px;
    width: fit-content;
    border: 1px solid;
  }

  .invoice-status--successful, .invoice-status--paid {
    background: var(--success-subtle);
    color: var(--success);
    border-color: var(--success-border);
  }

  .invoice-status--failed, .invoice-status--cancelled {
    background: var(--error-subtle);
    color: var(--error);
    border-color: var(--error-border);
  }

  .invoice-status--pending {
    background: var(--warning-subtle);
    color: var(--warning);
    border-color: var(--warning-border);
  }

  .invoice-skeleton {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.875rem 1.125rem;
    border-bottom: 1px solid var(--border);
  }

  .invoice-skeleton:last-child { border-bottom: none; }

  .invoices-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.75rem;
    padding: 3rem 2rem;
    text-align: center;
    opacity: 0.6;
  }

  .invoices-empty p { font-size: 0.875rem; color: var(--text-secondary); margin: 0; }

  /* Billing note */
  .billing-note {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 0.75rem 1rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
  }

  .billing-note p {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
    line-height: 1.55;
  }

  .billing-note a { color: var(--brand); text-decoration: none; }
  .billing-note a:hover { text-decoration: underline; }

  .spinner-sm {
    width: 13px;
    height: 13px;
    border: 2px solid rgba(255,255,255,0.3);
    border-top-color: #fff;
    border-radius: 50%;
    animation: spin 0.7s linear infinite;
  }

  @keyframes spin { to { transform: rotate(360deg); } }

  @media (max-width: 640px) {
    .plans-grid { grid-template-columns: 1fr 1fr; }
    .invoices-header, .invoice-row { grid-template-columns: 1fr 1fr 1fr; }
    .invoices-header > span:nth-child(2),
    .invoice-row > span:nth-child(2) { display: none; }
  }

  @media (max-width: 480px) {
    .plans-grid { grid-template-columns: 1fr; }
  }
</style>