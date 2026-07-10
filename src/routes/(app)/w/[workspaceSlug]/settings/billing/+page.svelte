<!-- src/routes/(app)/w/[workspaceSlug]/settings/billing/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { onMount } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { toast } from "$lib/stores/toast.svelte";
  import { newIdempotencyKey, stashPendingCheckout } from "$lib/utils/idempotency";
  import { createRateLimitCooldown } from "$lib/utils/rate-limit-cooldown.svelte";
  import { workspaceSettingsHref, workspaceSettingsNav } from "$lib/config/workspace-settings-nav";
  import { formatMoney } from "$lib/utils/money";
  import CardCheckoutModal from "$lib/components/CardCheckoutModal.svelte";
  import type {
    ApiFailure,
    BillingCardFields,
    BillingCheckoutAuthorizeRequest,
    BillingCheckoutResponse,
    BillingCurrency,
    BillingInvoice,
    BillingInvoicePdfStatus,
    BillingPendingAuthorization,
    BillingPlan,
    BillingSubscription,
  } from "$lib/api/types";
  import CheckoutAuthorizationModal from "$lib/components/CheckoutAuthorizationModal.svelte";

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });
  const workspace = $derived($page.data?.workspace);
  const slug = $derived(($page.params as Record<string, string>).workspaceSlug);
  const currentPath = $derived($page.url.pathname);

  let currency = $state<BillingCurrency>("NGN");
  let loading = $state(true);
  let checkingOut = $state<string | null>(null);
  const checkoutCooldown = createRateLimitCooldown();
  let cancelling = $state(false);
  let showCancelConfirm = $state(false);
  let cardModalOpen = $state(false);
  let pendingCheckoutTier = $state<"team" | "business" | null>(null);

  let subscription = $state<BillingSubscription | null>(null);
  let plans = $state<BillingPlan[]>([]);
  let invoices = $state<BillingInvoice[]>([]);
  let loadingInvoices = $state(false);
  let invoiceModal = $state<BillingInvoice | null>(null);
  let invoiceModalLoading = $state(false);
  let invoicePdfLoading = $state(false);
  let billingProfileIncomplete = $state(false);
  const billingProfileHref = $derived(`/w/${slug}/settings/billing/profile`);

  const CHECKOUT_SUPPORTED_TIERS = ["team", "business"];

  const tierMeta: Record<string, { label: string; color: string; desc: string }> = {
    explorer: {
      label: "Explorer",
      color: "var(--text-muted)",
      desc: "For individuals getting started",
    },
    team: { label: "Team", color: "var(--brand)", desc: "For collaborating teams" },
    business: {
      label: "Business",
      color: "var(--pulse)",
      desc: "For larger teams with more scale",
    },
    enterprise: { label: "Enterprise", color: "var(--warning)", desc: "Custom everything" },
  };

  const tierOrder = ["explorer", "team", "business", "enterprise"];

  const currentTier = $derived(subscription?.plan_code ?? "explorer");
  const currentTierIndex = $derived(tierOrder.indexOf(currentTier));
  const currentStatus = $derived(subscription?.status ?? "explorer");

  const settingsLinks = $derived(
    workspaceSettingsNav.map((item) => ({
      href: workspaceSettingsHref(slug, item.segment),
      label: item.label,
    }))
  );

  async function loadBilling() {
    loading = true;
    try {
      const [subResult, plansResult] = await Promise.all([
        api.platform.billing.getWorkspaceSubscription(workspace.id),
        api.platform.billing.listPlans(),
      ]);

      if (subResult.ok) subscription = subResult.data;
      if (plansResult.ok) plans = plansResult.data.filter((p) => p.tier !== "enterprise");
    } catch {
      toast.error("Couldn't load billing info");
    } finally {
      loading = false;
    }
  }

  async function loadInvoices() {
    loadingInvoices = true;
    try {
      const result = await api.platform.billing.listWorkspaceInvoices(workspace.id, { limit: 20 });
      if (result.ok) invoices = result.data;
    } catch {
      // silent — invoices are supplementary
    } finally {
      loadingInvoices = false;
    }
  }

  async function openInvoice(invoiceId: string) {
    invoiceModalLoading = true;
    invoiceModal = null;
    billingProfileIncomplete = false;
    const result = await api.platform.billing.getWorkspaceInvoice(workspace.id, invoiceId);
    invoiceModalLoading = false;
    if (!result.ok) {
      toast.error("Couldn't load invoice", result.error.error ?? "Please try again.");
      return;
    }
    invoiceModal = result.data;
  }

  function closeInvoiceModal() {
    invoiceModal = null;
    billingProfileIncomplete = false;
  }

  async function downloadInvoicePdf() {
    if (!invoiceModal) return;
    invoicePdfLoading = true;
    const result = await api.platform.billing.getWorkspaceInvoicePdf(workspace.id, invoiceModal.id);
    invoicePdfLoading = false;
    if (!result.ok) {
      const cls = api.platform.billing.classifyBillingFailure(result);
      if (cls === "billing_profile_incomplete") {
        billingProfileIncomplete = true;
        toast.error(
          "Complete your billing profile",
          "Add your legal name, address, and country before downloading invoices."
        );
        return;
      }
      if (cls === "invoice_pdf_generation_failed") {
        toast.error("PDF generation failed", "Please try again shortly.");
        return;
      }
      toast.error("Couldn't load PDF", result.error.error ?? "Please try again.");
      return;
    }
    branchInvoicePdf(result.data.status, result.data.pdf_url);
  }

  function branchInvoicePdf(status: BillingInvoicePdfStatus, pdfUrl: string | null) {
    if (status === "ready" && pdfUrl) {
      window.open(pdfUrl, "_blank", "noopener");
      return;
    }
    if (status === "pending") {
      toast.info("Generating PDF", "We'll email you a download link when it's ready.");
      return;
    }
    if (status === "failed") {
      toast.error("PDF generation failed", "Please try again shortly.");
      return;
    }
    toast.error("PDF not available", "This invoice doesn't have a downloadable PDF yet.");
  }

  async function checkout(tier: string) {
    if (tier === "enterprise") {
      window.open("mailto:hello@calyphant.com?subject=Enterprise+Plan", "_blank");
      return;
    }
    if (!CHECKOUT_SUPPORTED_TIERS.includes(tier)) return;
    if (checkoutCooldown.active) return;

    checkingOut = tier;
    try {
      const isUpgrade = tierOrder.indexOf(tier) > currentTierIndex;
      const isDowngrade = tierOrder.indexOf(tier) < currentTierIndex;

      // Existing paid subscription: scheduling changes uses the dedicated
      // upgrade/downgrade routes, not a fresh checkout session.
      if (currentTier !== "explorer" && (isUpgrade || isDowngrade)) {
        const idempotency_key = newIdempotencyKey();
        const result = isUpgrade
          ? await api.platform.billing.upgradeWorkspaceSubscription(workspace.id, {
              target_plan_code: tier,
              idempotency_key,
            })
          : await api.platform.billing.downgradeWorkspaceSubscription(workspace.id, {
              target_plan_code: tier,
              idempotency_key,
            });

        if (result.ok) {
          subscription = result.data;
          toast.success(isUpgrade ? "Upgrade scheduled" : "Downgrade scheduled");
        } else {
          const cls = api.platform.billing.classifySubscriptionChangeFailure(result);
          toast.error("Couldn't change plan", subscriptionChangeMessage(cls));
        }
        return;
      }

      // New paid subscription: collect card details, then charge directly
      // via the Flutterwave v4 checkout route.
      pendingCheckoutTier = tier as "team" | "business";
      cardModalOpen = true;
    } catch {
      toast.error("Checkout failed");
    } finally {
      checkingOut = null;
    }
  }

  function submitSubscriptionCheckout(card: BillingCardFields) {
    return api.platform.billing.createCheckout({
      product_type: "subscription",
      product_code: pendingCheckoutTier ?? "team",
      currency,
      redirect_url: window.location.href,
      workspace_id: workspace.id,
      idempotency_key: newIdempotencyKey(),
      card,
    });
  }

  let authorizeModalOpen = $state(false);
  let authorizeKind = $state<BillingPendingAuthorization>("pin");
  let authorizeCheckoutIntentId = $state<string | null>(null);

  function handleCheckoutSuccess(response: BillingCheckoutResponse) {
    cardModalOpen = false;
    if (response.pending_authorization) {
      authorizeCheckoutIntentId = response.checkout_intent_id;
      authorizeKind = response.pending_authorization;
      authorizeModalOpen = true;
      return;
    }
    resolveCheckout(response);
  }

  function resolveCheckout(response: BillingCheckoutResponse) {
    stashPendingCheckout({ productType: "subscription", txRef: response.tx_ref });
    if (response.payment_link) {
      window.location.href = response.payment_link;
      return;
    }
    if (response.status === "succeeded") {
      toast.success("Subscription active", "Your plan is now active.");
      loadBilling();
    } else if (response.status === "pending") {
      toast.info("Payment pending", "We'll activate your plan once the payment settles.");
      loadBilling();
    } else {
      toast.error("Payment failed", "The charge didn't go through. You can try again.");
    }
  }

  function submitCheckoutAuthorize(body: BillingCheckoutAuthorizeRequest) {
    return api.platform.billing.authorizeCheckout(authorizeCheckoutIntentId ?? "", body);
  }

  function handleAuthorizeFailure(failure: ApiFailure) {
    const cls = api.platform.billing.classifyBillingFailure(failure);
    if (cls === "checkout_authorization_mismatch") {
      toast.error("Authorization step changed", "Please retry the payment from the start.");
      authorizeModalOpen = false;
      return;
    }
    if (cls === "rate_limited") {
      checkoutCooldown.start(failure);
      toast.error("Too many attempts", "Please wait before trying again.");
      return;
    }
    toast.error("Authorization failed", billingFailureMessage(cls));
    authorizeModalOpen = false;
  }

  function handleCheckoutFailure(failure: ApiFailure) {
    const cls = api.platform.billing.classifyBillingFailure(failure);
    if (cls === "sales_contact_required") {
      toast.info("Contact us for this plan", "Reach out at hello@calyphant.com");
      cardModalOpen = false;
    } else if (cls === "rate_limited") {
      checkoutCooldown.start(failure);
      toast.error("Too many attempts", "Please wait before trying again.");
      cardModalOpen = false;
    } else if (cls === "validation") {
      toast.error("Card declined or invalid", "Check your card details and try again.");
    } else {
      toast.error("Checkout failed", billingFailureMessage(cls));
      cardModalOpen = false;
    }
  }

  async function cancelSubscription(immediate: boolean) {
    cancelling = true;
    try {
      const result = await api.platform.billing.cancelWorkspaceSubscription(workspace.id, {
        immediate,
      });
      if (result.ok) {
        subscription = result.data;
        toast.success(immediate ? "Subscription cancelled" : "Cancellation scheduled");
        showCancelConfirm = false;
      } else {
        toast.error("Couldn't cancel subscription");
      }
    } finally {
      cancelling = false;
    }
  }

  function billingFailureMessage(cls: string): string {
    const messages: Record<string, string> = {
      product_price_unavailable: "That price isn't available right now. Try again shortly.",
      payment_provider_timeout: "The payment provider timed out. You can safely retry.",
      payment_provider_unavailable: "The payment provider is unavailable. Try again shortly.",
      payment_provider_rejected:
        "The payment was rejected. Check your card details — retrying won't help.",
      checkout_in_progress: "A checkout is already in progress for this plan.",
      workspace_required: "A workspace is required for this purchase.",
    };
    return messages[cls] ?? "Please try again.";
  }

  function subscriptionChangeMessage(cls: string): string {
    const messages: Record<string, string> = {
      downgrade_in_progress: "A downgrade is already scheduled.",
      upgrade_in_progress: "An upgrade is already scheduled.",
      not_a_downgrade: "That plan isn't lower than your current plan.",
      cancelled_subscription: "Your subscription is cancelled — resubscribe to change plans.",
    };
    return messages[cls] ?? "Please try again.";
  }

  function formatDate(iso: string) {
    return new Date(iso).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  }

  function invoiceProductTypeLabel(type: string): string {
    const labels: Record<string, string> = {
      subscription: "Subscription",
      workspace_slot: "Workspace slot",
      ai_refill: "AI credit refill",
    };
    return labels[type] ?? type;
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
        onclick={() => (currency = "NGN")}>₦ NGN</button
      >
      <button
        class="currency-btn {currency === 'USD' ? 'currency-btn--active' : ''}"
        onclick={() => (currency = "USD")}>$ USD</button
      >
    </div>
  </div>

  <nav class="settings-tabs" aria-label="Workspace settings sections">
    {#each settingsLinks as item (item.href)}
      <a
        href={item.href}
        class="settings-tab {currentPath === item.href || currentPath.startsWith(item.href + '/')
          ? 'settings-tab--active'
          : ''}"
      >
        {item.label}
      </a>
    {/each}
  </nav>

  <nav class="sub-tabs" aria-label="Billing sections">
    <a
      href={workspaceSettingsHref(slug, "billing")}
      class="sub-tab {!currentPath.startsWith(billingProfileHref) ? 'sub-tab--active' : ''}"
      >Overview</a
    >
    <a
      href={billingProfileHref}
      class="sub-tab {currentPath.startsWith(billingProfileHref) ? 'sub-tab--active' : ''}"
      >Billing profile</a
    >
  </nav>

  {#if loading}
    <!-- Skeleton -->
    <div class="skeleton-wrap">
      {#each { length: 3 } as _, i (i)}
        <div class="plan-skeleton">
          <div class="skeleton" style="width: 60px; height: 10px; border-radius: 4px;"></div>
          <div
            class="skeleton"
            style="width: 90px; height: 28px; border-radius: 4px; margin-top: 8px;"
          ></div>
          <div
            class="skeleton"
            style="width: 140px; height: 11px; border-radius: 4px; margin-top: 6px;"
          ></div>
        </div>
      {/each}
    </div>
  {:else}
    <!-- Current plan status -->
    <div class="current-plan-card">
      <div class="current-plan-card__left">
        <div
          class="current-plan-badge"
          style="color: {tierMeta[currentTier]?.color ?? 'var(--brand)'}; border-color: {tierMeta[
            currentTier
          ]?.color ?? 'var(--brand)'}33; background: {tierMeta[currentTier]?.color ??
            'var(--brand)'}11;"
        >
          {tierMeta[currentTier]?.label ?? currentTier}
        </div>
        <div>
          <p class="current-plan-label">Current plan</p>
          <p class="current-plan-detail">
            {#if currentStatus === "explorer"}
              Free forever
            {:else if subscription?.cancel_at_period_end && subscription?.current_period_end}
              Cancels {formatDate(subscription.current_period_end)}
            {:else if currentStatus === "active" && subscription?.current_period_end}
              Renews {formatDate(subscription.current_period_end)}
              {#if daysUntil(subscription.current_period_end) <= 7}
                <span class="renew-soon"
                  >· in {daysUntil(subscription.current_period_end)} days</span
                >
              {/if}
            {:else if currentStatus === "grace_period"}
              Payment overdue — grace period
            {:else if currentStatus === "past_due"}
              Payment past due
            {:else}
              {currentStatus}
            {/if}
            {#if subscription?.pending_plan_code}
              <span class="renew-soon">
                · switching to {tierMeta[subscription.pending_plan_code]?.label ??
                  subscription.pending_plan_code} at period end
              </span>
            {/if}
          </p>
        </div>
      </div>
      <div class="current-plan-card__actions">
        <a href="/w/{slug}/settings/billing/ai-credits" class="btn-limits-link">AI credits →</a>
        <a href="/w/{slug}/settings/billing/limits" class="btn-limits-link">View usage →</a>
        {#if currentStatus === "active" && !subscription?.cancel_at_period_end}
          <button class="btn-cancel-link" onclick={() => (showCancelConfirm = true)}
            >Cancel plan</button
          >
        {/if}
      </div>
    </div>

    {#if showCancelConfirm}
      <div class="cancel-confirm">
        <p>
          Cancel your subscription? You'll keep access until the end of the current billing period.
        </p>
        <div class="cancel-confirm__actions">
          <button
            class="btn-outline-sm"
            onclick={() => (showCancelConfirm = false)}
            disabled={cancelling}
          >
            Keep plan
          </button>
          <button
            class="btn-danger-sm"
            onclick={() => cancelSubscription(false)}
            disabled={cancelling}
          >
            {cancelling ? "Cancelling…" : "Cancel at period end"}
          </button>
        </div>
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
          {@const price = plan.prices[currency]}
          <div
            class="plan-card {isCurrent ? 'plan-card--current' : ''} {plan.tier === 'team' &&
            !isCurrent
              ? 'plan-card--popular'
              : ''}"
          >
            {#if plan.tier === "team" && !isCurrent}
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
                {price !== undefined ? formatMoney(price, currency) : "—"}
              </span>
              <span class="plan-price__period">/ mo</span>
            </div>

            <p class="plan-desc">{meta?.desc ?? ""}</p>

            <div class="plan-limits">
              <div class="plan-limit-item">
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none"
                  ><circle cx="6" cy="6" r="4.5" stroke="currentColor" stroke-width="1.1" /><circle
                    cx="6"
                    cy="6"
                    r="1.5"
                    fill="currentColor"
                  /></svg
                >
                <span>{plan.limits.connections ?? "—"} connections</span>
              </div>
              <div class="plan-limit-item">
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none"
                  ><circle cx="4" cy="4" r="2.5" stroke="currentColor" stroke-width="1.1" /><path
                    d="M1 10a3 3 0 0 1 6 0"
                    stroke="currentColor"
                    stroke-width="1.1"
                    stroke-linecap="round"
                  /><path
                    d="M8 6l1.5 1.5L12 4"
                    stroke="currentColor"
                    stroke-width="1.1"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  /></svg
                >
                <span
                  >{plan.limits.workspace_members === 1
                    ? "Solo"
                    : `Up to ${plan.limits.workspace_members ?? "—"} members`}</span
                >
              </div>
              <div class="plan-limit-item">
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none"
                  ><path
                    d="M2 6l3 3 5-5"
                    stroke="currentColor"
                    stroke-width="1.2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  /></svg
                >
                <span
                  >{plan.features.includes("ai_assist") ? "AI assistant" : "No AI assistant"}</span
                >
              </div>
            </div>

            <button
              class="plan-cta {isCurrent
                ? 'plan-cta--current'
                : isUpgrade
                  ? 'plan-cta--upgrade'
                  : isDowngrade
                    ? 'plan-cta--downgrade'
                    : ''}"
              onclick={() => !isCurrent && plan.checkout_supported && checkout(plan.tier)}
              disabled={isCurrent ||
                checkingOut === plan.tier ||
                !plan.checkout_supported ||
                checkoutCooldown.active}
            >
              {#if checkingOut === plan.tier}
                <span class="spinner-sm"></span>
                Processing…
              {:else if checkoutCooldown.active}
                Wait {checkoutCooldown.secondsRemaining}s
              {:else if isCurrent}
                Your plan
              {:else if !plan.checkout_supported}
                Contact sales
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
          <p class="plan-desc">
            For large orgs with custom SLAs, audit logs, and dedicated support.
          </p>
          <div class="plan-limits">
            <div class="plan-limit-item">
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none"
                ><path
                  d="M2 6l3 3 5-5"
                  stroke="currentColor"
                  stroke-width="1.2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                /></svg
              >
              <span>Custom connections</span>
            </div>
            <div class="plan-limit-item">
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none"
                ><path
                  d="M2 6l3 3 5-5"
                  stroke="currentColor"
                  stroke-width="1.2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                /></svg
              >
              <span>Custom member limit</span>
            </div>
            <div class="plan-limit-item">
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none"
                ><path
                  d="M2 6l3 3 5-5"
                  stroke="currentColor"
                  stroke-width="1.2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                /></svg
              >
              <span>SLA + dedicated support</span>
            </div>
            <div class="plan-limit-item">
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none"
                ><path
                  d="M2 6l3 3 5-5"
                  stroke="currentColor"
                  stroke-width="1.2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                /></svg
              >
              <span>Audit logs + SAML SSO</span>
            </div>
          </div>
          <a
            href="mailto:hello@calyphant.com?subject=Enterprise+Plan+Inquiry"
            class="plan-cta plan-cta--enterprise"
          >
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
            <div
              class="skeleton"
              style="width: {80 + i * 20}px; height: 11px; border-radius: 4px;"
            ></div>
            <div class="skeleton" style="width: 60px; height: 11px; border-radius: 4px;"></div>
          </div>
        {/each}
      </div>
    {:else if invoices.length === 0}
      <div class="invoices-empty">
        <svg width="28" height="28" viewBox="0 0 28 28" fill="none">
          <rect
            x="4"
            y="4"
            width="20"
            height="20"
            rx="3"
            stroke="var(--border-strong)"
            stroke-width="1.3"
          />
          <path
            d="M8 10h12M8 14h8M8 18h5"
            stroke="var(--text-muted)"
            stroke-width="1.3"
            stroke-linecap="round"
          />
        </svg>
        <p>No payments yet. Invoices will appear here after your first charge.</p>
      </div>
    {:else}
      <div class="invoices-table">
        <div class="invoices-header">
          <span>Date</span>
          <span>Invoice</span>
          <span>Amount</span>
          <span>Status</span>
        </div>
        {#each invoices as inv (inv.id)}
          <button
            type="button"
            class="invoice-row invoice-row--clickable"
            onclick={() => openInvoice(inv.id)}
          >
            <span class="invoice-date">{formatDate(inv.created_at)}</span>
            <span class="invoice-tier">{inv.invoice_number}</span>
            <span class="invoice-amount">{formatMoney(inv.amount_minor, inv.currency)}</span>
            <span class="invoice-status invoice-status--{inv.status}">
              {inv.status}
            </span>
          </button>
        {/each}
      </div>
    {/if}
  </div>

  <!-- Help note -->
  <div class="billing-note">
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
      <circle cx="7" cy="7" r="5.5" stroke="var(--text-muted)" stroke-width="1.2" />
      <path
        d="M7 6v4M7 4.5v.5"
        stroke="var(--text-muted)"
        stroke-width="1.4"
        stroke-linecap="round"
      />
    </svg>
    <p>
      Payments are processed by Flutterwave. Need help? Email <a href="mailto:billing@calyphant.com"
        >billing@calyphant.com</a
      >.
    </p>
  </div>
</div>

<CardCheckoutModal
  open={cardModalOpen}
  title={`Subscribe to ${tierMeta[pendingCheckoutTier ?? "team"]?.label ?? "plan"}`}
  submitLabel="Pay & subscribe"
  onSubmit={submitSubscriptionCheckout}
  onSuccess={handleCheckoutSuccess}
  onFailure={handleCheckoutFailure}
  onClose={() => {
    cardModalOpen = false;
    pendingCheckoutTier = null;
  }}
/>

<CheckoutAuthorizationModal
  open={authorizeModalOpen}
  kind={authorizeKind}
  title="Authorize payment"
  onSubmit={submitCheckoutAuthorize}
  onResolved={resolveCheckout}
  onFailure={handleAuthorizeFailure}
  onClose={() => {
    authorizeModalOpen = false;
    authorizeCheckoutIntentId = null;
  }}
/>

{#if invoiceModalLoading || invoiceModal}
  <button type="button" class="modal-overlay" aria-label="Close dialog" onclick={closeInvoiceModal}
  ></button>
  <div class="modal" role="dialog" aria-modal="true" aria-labelledby="invoice-modal-title">
    {#if invoiceModalLoading}
      <p class="modal__text">Loading invoice…</p>
    {:else if invoiceModal}
      <p id="invoice-modal-title" class="modal__title">{invoiceModal.invoice_number}</p>
      <div class="invoice-detail">
        <div class="invoice-detail__row">
          <span>Status</span>
          <span class="invoice-detail__value">{invoiceModal.status}</span>
        </div>
        {#if invoiceModal.product_type}
          <div class="invoice-detail__row">
            <span>Type</span>
            <span class="invoice-detail__value"
              >{invoiceProductTypeLabel(invoiceModal.product_type)}</span
            >
          </div>
        {/if}
        <div class="invoice-detail__row">
          <span>Subtotal</span>
          <span class="invoice-detail__value"
            >{formatMoney(invoiceModal.subtotal_minor, invoiceModal.currency)}</span
          >
        </div>
        <div class="invoice-detail__row">
          <span>Tax</span>
          <span class="invoice-detail__value"
            >{formatMoney(invoiceModal.tax_minor, invoiceModal.currency)}</span
          >
        </div>
        <div class="invoice-detail__row">
          <span>Total</span>
          <span class="invoice-detail__value"
            >{formatMoney(invoiceModal.amount_minor, invoiceModal.currency)}</span
          >
        </div>
        <div class="invoice-detail__row">
          <span>Paid</span>
          <span class="invoice-detail__value"
            >{formatMoney(invoiceModal.amount_paid_minor, invoiceModal.currency)}</span
          >
        </div>
        {#if invoiceModal.issued_at}
          <div class="invoice-detail__row">
            <span>Issued</span>
            <span class="invoice-detail__value">{formatDate(invoiceModal.issued_at)}</span>
          </div>
        {/if}
        {#if invoiceModal.paid_at}
          <div class="invoice-detail__row">
            <span>Paid at</span>
            <span class="invoice-detail__value">{formatDate(invoiceModal.paid_at)}</span>
          </div>
        {/if}
      </div>
      <div class="modal__actions">
        <button type="button" class="btn-outline-sm" onclick={closeInvoiceModal}> Close </button>
        {#if billingProfileIncomplete}
          <a class="btn-download" href={billingProfileHref}>Complete billing profile</a>
        {:else}
          <button
            type="button"
            class="btn-download"
            onclick={downloadInvoicePdf}
            disabled={invoicePdfLoading}
          >
            {invoicePdfLoading ? "Loading…" : "Download PDF"}
          </button>
        {/if}
      </div>
    {/if}
  </div>
{/if}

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
    transition:
      background 0.15s,
      color 0.15s,
      box-shadow 0.15s;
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
    transition:
      color var(--duration-fast),
      border-color var(--duration-fast),
      background var(--duration-fast);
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

  .sub-tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 0.375rem;
  }

  .sub-tab {
    font-size: 0.8rem;
    font-weight: 500;
    color: var(--text-secondary);
    text-decoration: none;
    padding: 0.3rem 0.6rem;
    border-radius: var(--radius-md);
    transition:
      color var(--duration-fast),
      background var(--duration-fast);
  }

  .sub-tab:hover {
    color: var(--text-primary);
    background: var(--surface-subtle);
  }

  .sub-tab--active {
    color: var(--text-primary);
    background: var(--surface-subtle);
    font-weight: 600;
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

  .current-plan-card__actions {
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

  .btn-limits-link:hover {
    color: var(--brand-hover);
  }

  .btn-cancel-link {
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-muted);
    background: none;
    border: none;
    cursor: pointer;
    padding: 0;
    font-family: var(--font-sans);
    transition: color 0.15s;
  }

  .btn-cancel-link:hover {
    color: var(--error);
  }

  .cancel-confirm {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.875rem 1.125rem;
    background: var(--error-subtle);
    border: 1px solid var(--error-border);
    border-radius: var(--radius-lg);
    flex-wrap: wrap;
  }

  .cancel-confirm p {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
  }

  .cancel-confirm__actions {
    display: flex;
    gap: 0.5rem;
    flex-shrink: 0;
  }

  .btn-outline-sm,
  .btn-danger-sm {
    padding: 0.4rem 0.75rem;
    font-size: 0.8125rem;
    font-weight: 600;
    border-radius: var(--radius-md);
    cursor: pointer;
    font-family: var(--font-sans);
  }

  .btn-outline-sm {
    background: var(--surface);
    border: 1px solid var(--border);
    color: var(--text-secondary);
  }

  .btn-danger-sm {
    background: var(--error);
    border: none;
    color: #fff;
  }

  .btn-outline-sm:disabled,
  .btn-danger-sm:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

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
    background: linear-gradient(
      90deg,
      var(--surface-subtle) 25%,
      var(--border) 50%,
      var(--surface-subtle) 75%
    );
    background-size: 200% 100%;
    animation: shimmer 1.5s ease-in-out infinite;
  }

  @keyframes shimmer {
    0% {
      background-position: 200% 0;
    }
    100% {
      background-position: -200% 0;
    }
  }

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
  .plans-section {
    display: flex;
    flex-direction: column;
  }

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
    transition:
      border-color 0.15s,
      box-shadow 0.15s;
  }

  .plan-card:hover {
    border-color: var(--border-strong);
  }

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

  .plan-limit-item svg {
    flex-shrink: 0;
    color: var(--text-muted);
  }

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
    transition:
      background 0.15s,
      opacity 0.15s;
  }

  .plan-cta--upgrade {
    background: var(--brand);
    color: #fff;
  }

  .plan-cta--upgrade:hover:not(:disabled) {
    background: var(--brand-hover);
  }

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

  .plan-cta--downgrade:hover {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }

  .plan-cta--enterprise {
    background: color-mix(in oklab, var(--warning) 10%, transparent);
    color: var(--warning);
    border: 1px solid color-mix(in oklab, var(--warning) 30%, transparent);
  }

  .plan-cta:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  /* Invoices */
  .invoices-section {
    display: flex;
    flex-direction: column;
  }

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

  .invoice-row--clickable {
    width: 100%;
    background: none;
    border: none;
    border-bottom: 1px solid var(--border);
    font-family: var(--font-sans);
    cursor: pointer;
    text-align: left;
  }

  .invoice-row:last-child {
    border-bottom: none;
  }
  .invoice-row:hover {
    background: var(--surface-subtle);
  }

  .invoice-date {
    color: var(--text-secondary);
  }
  .invoice-tier {
    color: var(--text-primary);
    font-weight: 500;
  }
  .invoice-amount {
    font-family: var(--font-mono);
    color: var(--text-primary);
    font-weight: 600;
  }

  .invoice-status {
    font-size: 0.6875rem;
    font-weight: 600;
    text-transform: capitalize;
    padding: 2px 8px;
    border-radius: 999px;
    width: fit-content;
    border: 1px solid;
  }

  .invoice-status--paid {
    background: var(--success-subtle);
    color: var(--success);
    border-color: var(--success-border);
  }

  .invoice-status--void,
  .invoice-status--uncollectible {
    background: var(--error-subtle);
    color: var(--error);
    border-color: var(--error-border);
  }

  .invoice-status--open {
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

  .invoice-skeleton:last-child {
    border-bottom: none;
  }

  .invoices-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.75rem;
    padding: 3rem 2rem;
    text-align: center;
    opacity: 0.6;
  }

  .invoices-empty p {
    font-size: 0.875rem;
    color: var(--text-secondary);
    margin: 0;
  }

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

  .billing-note a {
    color: var(--brand);
    text-decoration: none;
  }
  .billing-note a:hover {
    text-decoration: underline;
  }

  .spinner-sm {
    width: 13px;
    height: 13px;
    border: 2px solid rgba(255, 255, 255, 0.3);
    border-top-color: #fff;
    border-radius: 50%;
    animation: spin 0.7s linear infinite;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  /* Invoice modal */
  .modal-overlay {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.5);
    border: none;
    z-index: var(--z-modal, 1000);
    cursor: default;
  }

  .modal {
    position: fixed;
    inset: 0;
    margin: auto;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 12px;
    padding: 1.5rem;
    max-width: 360px;
    width: calc(100% - 2rem);
    height: fit-content;
    box-shadow: var(--shadow-xl);
    z-index: calc(var(--z-modal, 1000) + 1);
  }

  .modal__title {
    font-size: 1rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0 0 1rem;
  }

  .modal__text {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    line-height: 1.5;
    margin: 0;
  }

  .modal__actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
    margin-top: 1.25rem;
  }

  .invoice-detail {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .invoice-detail__row {
    display: flex;
    justify-content: space-between;
    font-size: 0.8125rem;
    color: var(--text-secondary);
  }

  .invoice-detail__value {
    color: var(--text-primary);
    font-weight: 600;
    text-transform: capitalize;
  }

  .btn-download {
    padding: 5px 14px;
    font-size: 0.8125rem;
    font-weight: 600;
    color: #fff;
    background: var(--brand);
    border: none;
    border-radius: 6px;
    cursor: pointer;
    font-family: var(--font-sans);
    transition: background 0.15s;
  }

  .btn-download:hover:not(:disabled) {
    background: var(--brand-hover);
  }
  .btn-download:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  @media (max-width: 640px) {
    .plans-grid {
      grid-template-columns: 1fr 1fr;
    }
    .invoices-header,
    .invoice-row {
      grid-template-columns: 1fr 1fr 1fr;
    }
    .invoices-header > span:nth-child(2),
    .invoice-row > span:nth-child(2) {
      display: none;
    }
  }

  @media (max-width: 480px) {
    .plans-grid {
      grid-template-columns: 1fr;
    }
  }
</style>
