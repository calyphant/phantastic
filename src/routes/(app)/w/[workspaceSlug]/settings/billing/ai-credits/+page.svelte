<!-- src/routes/(app)/w/[workspaceSlug]/settings/billing/ai-credits/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { onMount } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { toast } from "$lib/stores/toast.svelte";
  import { newIdempotencyKey, stashPendingCheckout } from "$lib/utils/idempotency";
  import { createRateLimitCooldown } from "$lib/utils/rate-limit-cooldown.svelte";
  import CardCheckoutModal from "$lib/components/CardCheckoutModal.svelte";
  import CheckoutAuthorizationModal from "$lib/components/CheckoutAuthorizationModal.svelte";
  import type {
    ApiFailure,
    BillingAiCreditGrant,
    BillingAiCreditUsageEntry,
    BillingAiCreditsBalance,
    BillingAiRefillCheckoutRequest,
    BillingCardFields,
    BillingCheckoutAuthorizeRequest,
    BillingCheckoutResponse,
    BillingCurrency,
    BillingPendingAuthorization,
  } from "$lib/api/types";

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });

  const workspace = $derived($page.data?.workspace);
  const slug = $derived(($page.params as Record<string, string>).workspaceSlug);
  const myRole = $derived(workspace?.role ?? "viewer");
  const canManageCredits = $derived(["owner", "admin"].includes(myRole));

  type RefillCode = "ai_refill_1000" | "ai_refill_5000" | "ai_refill_10000";

  const REFILL_BUNDLES: { code: RefillCode; credits: number; blurb: string }[] = [
    { code: "ai_refill_1000", credits: 1000, blurb: "Good for a top-up between plan renewals." },
    { code: "ai_refill_5000", credits: 5000, blurb: "Best value for regular AI-heavy workflows." },
    { code: "ai_refill_10000", credits: 10000, blurb: "For teams running AI at scale." },
  ];

  let currency = $state<BillingCurrency>("USD");
  let loading = $state(true);
  let loadError = $state("");
  let balance = $state<BillingAiCreditsBalance | null>(null);

  let cardModalOpen = $state(false);
  let pendingBundle = $state<RefillCode | null>(null);
  let checkingOut = $state<RefillCode | null>(null);
  const checkoutCooldown = createRateLimitCooldown();

  // Grants
  let grants = $state<BillingAiCreditGrant[]>([]);
  let grantsCursor = $state<string | null>(null);
  let grantsHasMore = $state(false);
  let loadingGrants = $state(false);

  // Usage ledger
  let usage = $state<BillingAiCreditUsageEntry[]>([]);
  let usageCursor = $state<string | null>(null);
  let usageHasMore = $state(false);
  let loadingUsage = $state(false);

  async function loadBalance() {
    loading = true;
    loadError = "";
    try {
      const result = await api.platform.billing.getAiCredits(workspace.id);
      if (result.ok) balance = result.data;
      else loadError = result.error.error ?? "Couldn't load AI credit balance.";
    } catch {
      loadError = "Network error. Check your connection.";
    } finally {
      loading = false;
    }
  }

  async function loadGrants(reset = false) {
    if (loadingGrants) return;
    loadingGrants = true;
    try {
      const result = await api.platform.billing.listAiCreditGrants(workspace.id, {
        limit: 20,
        cursor: reset ? null : grantsCursor,
      });
      if (result.ok) {
        grants = reset ? result.data.items : [...grants, ...result.data.items];
        grantsHasMore = result.data.has_more;
        const last = result.data.items[result.data.items.length - 1];
        grantsCursor = last ? btoa(`${last.created_at}:${last.id}`) : grantsCursor;
      }
    } finally {
      loadingGrants = false;
    }
  }

  async function loadUsage(reset = false) {
    if (loadingUsage) return;
    loadingUsage = true;
    try {
      const result = await api.platform.billing.listAiCreditUsage(workspace.id, {
        limit: 20,
        cursor: reset ? null : usageCursor,
        status: "settled",
      });
      if (result.ok) {
        usage = reset ? result.data.items : [...usage, ...result.data.items];
        usageHasMore = result.data.has_more;
        const last = result.data.items[result.data.items.length - 1];
        usageCursor = last ? btoa(`${last.occurred_at}:${last.id}`) : usageCursor;
      }
    } finally {
      loadingUsage = false;
    }
  }

  function openBundle(code: RefillCode) {
    if (checkoutCooldown.active) return;
    pendingBundle = code;
    checkingOut = code;
    cardModalOpen = true;
  }

  function submitRefillCheckout(card: BillingCardFields) {
    const body: BillingAiRefillCheckoutRequest = {
      product_code: pendingBundle ?? "ai_refill_1000",
      currency,
      redirect_url: window.location.href,
      idempotency_key: newIdempotencyKey(),
      card,
    };
    return api.platform.billing.createAiCreditsRefillCheckout(workspace.id, body);
  }

  let authorizeModalOpen = $state(false);
  let authorizeKind = $state<BillingPendingAuthorization>("pin");
  let authorizeCheckoutIntentId = $state<string | null>(null);

  function handleCheckoutSuccess(response: BillingCheckoutResponse) {
    cardModalOpen = false;
    checkingOut = null;
    if (response.pending_authorization) {
      authorizeCheckoutIntentId = response.checkout_intent_id;
      authorizeKind = response.pending_authorization;
      authorizeModalOpen = true;
      return;
    }
    resolveCheckout(response);
  }

  function resolveCheckout(response: BillingCheckoutResponse) {
    stashPendingCheckout({ productType: "ai_refill", txRef: response.tx_ref });
    if (response.payment_link) {
      window.location.href = response.payment_link;
      return;
    }
    if (response.status === "succeeded") {
      toast.success(
        "Credits added",
        `${response.amount_display} charged — your balance will update shortly.`
      );
      loadBalance();
      loadGrants(true);
    } else if (response.status === "pending") {
      toast.info("Payment pending", "We'll add your credits once the payment settles.");
      loadBalance();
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
    toast.error("Authorization failed", refillFailureMessage(cls));
    authorizeModalOpen = false;
  }

  function handleCheckoutFailure(failure: ApiFailure) {
    checkingOut = null;
    const cls = api.platform.billing.classifyBillingFailure(failure);
    if (cls === "rate_limited") {
      checkoutCooldown.start(failure);
      toast.error("Too many attempts", "Please wait before trying again.");
      cardModalOpen = false;
    } else if (cls === "validation") {
      toast.error("Card declined or invalid", "Check your card details and try again.");
    } else {
      toast.error("Checkout failed", refillFailureMessage(cls));
      cardModalOpen = false;
    }
  }

  function refillFailureMessage(cls: string): string {
    const messages: Record<string, string> = {
      product_price_unavailable: "That bundle isn't available right now. Try again shortly.",
      payment_provider_timeout: "The payment provider timed out. You can safely retry.",
      payment_provider_unavailable: "The payment provider is unavailable. Try again shortly.",
      payment_provider_rejected:
        "The payment was rejected. Check your card details — retrying won't help.",
      checkout_in_progress: "A checkout is already in progress for this bundle.",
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

  function grantTypeLabel(type: string) {
    return (
      {
        monthly_allocation: "Monthly allocation",
        paid_refill: "Paid refill",
        rollover: "Rollover",
      }[type] ?? type
    );
  }

  function grantStatusColor(status: string) {
    return { active: "success", depleted: "neutral", expired: "error" }[status] ?? "neutral";
  }

  onMount(() => {
    loadBalance();
    loadGrants(true);
    loadUsage(true);
  });
</script>

<svelte:head>
  <title>AI Credits — {workspace?.name ?? "Workspace"}</title>
</svelte:head>

<div class="credits-page">
  <div class="page-head">
    <a href="/w/{slug}/settings/billing" class="back-link">
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
        <path
          d="M9 2L4 7l5 5"
          stroke="currentColor"
          stroke-width="1.3"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
      Back to Billing
    </a>
    <div class="page-head__row">
      <div>
        <h1 class="page-title">AI Credits</h1>
        <p class="page-desc">
          Buy extra AI credits and track how they're used across your workspace.
        </p>
      </div>
      <div class="currency-toggle">
        <button
          class="currency-btn {currency === 'USD' ? 'currency-btn--active' : ''}"
          onclick={() => (currency = "USD")}>$ USD</button
        >
        <button
          class="currency-btn {currency === 'NGN' ? 'currency-btn--active' : ''}"
          onclick={() => (currency = "NGN")}>₦ NGN</button
        >
      </div>
    </div>
  </div>

  <p class="quota-note">
    Looking for your daily AI request quota instead? That's tracked separately —
    <a href="/w/{slug}/connections">open a connection</a> and check its AI tab.
  </p>

  {#if !canManageCredits}
    <div class="access-notice">
      <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
        <rect
          x="3"
          y="8"
          width="12"
          height="8"
          rx="1.5"
          stroke="var(--text-muted)"
          stroke-width="1.2"
        />
        <path
          d="M6 8V5.5a3 3 0 0 1 6 0V8"
          stroke="var(--text-muted)"
          stroke-width="1.2"
          stroke-linecap="round"
        />
      </svg>
      <div>
        <p class="access-notice__title">Owners and admins only</p>
        <p class="access-notice__desc">
          Only workspace owners and admins can view or manage AI credits. Ask your workspace owner
          if you need more AI capacity.
        </p>
      </div>
    </div>
  {:else if loading}
    <div class="skeleton-wrap">
      <div class="balance-skeleton">
        <div class="skeleton" style="width: 120px; height: 12px; border-radius: 4px;"></div>
        <div
          class="skeleton"
          style="width: 180px; height: 40px; border-radius: 6px; margin-top: 10px;"
        ></div>
      </div>
    </div>
  {:else if loadError}
    <div class="error-state">
      <p>{loadError}</p>
      <button class="retry-btn" onclick={loadBalance}>Try again</button>
    </div>
  {:else if balance}
    <!-- Balance card -->
    <div class="balance-card">
      <div class="balance-card__main">
        <p class="balance-card__label">Total AI credits</p>
        <p class="balance-card__total">{balance.total_remaining.toLocaleString()}</p>
      </div>
      <div class="balance-buckets">
        <div class="bucket">
          <span class="bucket__dot" style="background: var(--brand)"></span>
          <span class="bucket__label">Monthly allocation</span>
          <span class="bucket__value">{balance.monthly_remaining.toLocaleString()}</span>
        </div>
        <div class="bucket">
          <span class="bucket__dot" style="background: var(--pulse)"></span>
          <span class="bucket__label">Paid refills</span>
          <span class="bucket__value">{balance.paid_refill_remaining.toLocaleString()}</span>
        </div>
        <div class="bucket">
          <span class="bucket__dot" style="background: var(--success)"></span>
          <span class="bucket__label">Rollover</span>
          <span class="bucket__value">{balance.rollover_remaining.toLocaleString()}</span>
        </div>
      </div>
    </div>

    <!-- Buy credits -->
    <div class="section">
      <p class="section-label">Buy more credits</p>
      <div class="bundles-grid">
        {#each REFILL_BUNDLES as bundle (bundle.code)}
          <div class="bundle-card">
            <p class="bundle-card__credits">
              {bundle.credits.toLocaleString()}<span class="bundle-card__unit">credits</span>
            </p>
            <p class="bundle-card__blurb">{bundle.blurb}</p>
            <p class="bundle-card__expiry">Expires 90 days after purchase</p>
            <button
              class="bundle-cta"
              onclick={() => openBundle(bundle.code)}
              disabled={checkingOut === bundle.code || checkoutCooldown.active}
            >
              {#if checkingOut === bundle.code && cardModalOpen}
                Buy now
              {:else if checkoutCooldown.active}
                Wait {checkoutCooldown.secondsRemaining}s
              {:else}
                Buy now
              {/if}
            </button>
          </div>
        {/each}
      </div>
    </div>

    <!-- Grant history -->
    <div class="section">
      <p class="section-label">Grant history</p>
      {#if grants.length === 0 && !loadingGrants}
        <div class="empty-state">
          <p>No credit grants yet.</p>
        </div>
      {:else}
        <div class="data-table">
          <div class="data-table__header data-table__header--grants">
            <span>Type</span>
            <span>Granted</span>
            <span>Remaining</span>
            <span>Status</span>
            <span>Expires</span>
          </div>
          {#each grants as grant (grant.id)}
            <div class="data-table__row data-table__row--grants">
              <span>{grantTypeLabel(grant.grant_type)}</span>
              <span class="mono">{grant.quantity_granted.toLocaleString()}</span>
              <span class="mono">{grant.quantity_remaining.toLocaleString()}</span>
              <span class="status-chip status-chip--{grantStatusColor(grant.status)}"
                >{grant.status}</span
              >
              <span>{grant.expires_at ? formatDate(grant.expires_at) : "—"}</span>
            </div>
          {/each}
        </div>
        {#if grantsHasMore}
          <button class="load-more-btn" onclick={() => loadGrants()} disabled={loadingGrants}>
            {loadingGrants ? "Loading…" : "Load more"}
          </button>
        {/if}
      {/if}
    </div>

    <!-- Usage ledger -->
    <div class="section">
      <p class="section-label">Usage history</p>
      {#if usage.length === 0 && !loadingUsage}
        <div class="empty-state">
          <p>No AI credit usage recorded yet.</p>
        </div>
      {:else}
        <div class="data-table">
          <div class="data-table__header data-table__header--usage">
            <span>Date</span>
            <span>Source</span>
            <span>Credits used</span>
          </div>
          {#each usage as entry (entry.id)}
            <div class="data-table__row data-table__row--usage">
              <span>{formatDate(entry.occurred_at)}</span>
              <span class="mono">{entry.source_domain}</span>
              <span class="mono">-{entry.quantity.toLocaleString()}</span>
            </div>
          {/each}
        </div>
        {#if usageHasMore}
          <button class="load-more-btn" onclick={() => loadUsage()} disabled={loadingUsage}>
            {loadingUsage ? "Loading…" : "Load more"}
          </button>
        {/if}
      {/if}
    </div>
  {/if}
</div>

<CardCheckoutModal
  open={cardModalOpen}
  title={`Buy ${REFILL_BUNDLES.find((b) => b.code === pendingBundle)?.credits.toLocaleString() ?? ""} AI credits`}
  submitLabel="Pay & add credits"
  onSubmit={submitRefillCheckout}
  onSuccess={handleCheckoutSuccess}
  onFailure={handleCheckoutFailure}
  onClose={() => {
    cardModalOpen = false;
    checkingOut = null;
    pendingBundle = null;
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

<style>
  .credits-page {
    max-width: 900px;
    margin: 0 auto;
    padding: 2rem 1.5rem 4rem;
    display: flex;
    flex-direction: column;
    gap: 1.75rem;
  }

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
  .back-link:hover {
    color: var(--text-secondary);
  }

  .page-head__row {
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

  .quota-note {
    font-size: 0.8125rem;
    color: var(--text-muted);
    margin: -0.75rem 0 0;
  }

  .quota-note a {
    color: var(--brand);
    text-decoration: none;
  }
  .quota-note a:hover {
    text-decoration: underline;
  }

  /* Access notice */
  .access-notice {
    display: flex;
    align-items: flex-start;
    gap: 0.875rem;
    padding: 1.5rem;
    background: var(--surface-subtle);
    border: 1px dashed var(--border-strong);
    border-radius: var(--radius-lg);
  }

  .access-notice__title {
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0 0 4px;
  }

  .access-notice__desc {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.5;
  }

  /* Loading / error */
  .skeleton-wrap {
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }
  .balance-skeleton {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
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

  .error-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.875rem;
    padding: 3rem 2rem;
    text-align: center;
    font-size: 0.875rem;
    color: var(--text-muted);
  }

  .retry-btn {
    padding: 0.4375rem 1rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    color: var(--text-secondary);
    cursor: pointer;
    font-family: var(--font-sans);
  }

  /* Balance card */
  .balance-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    padding: 1.5rem;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1.5rem;
    flex-wrap: wrap;
  }

  .balance-card__label {
    font-size: 0.6875rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--text-muted);
    margin: 0 0 4px;
  }

  .balance-card__total {
    font-family: var(--font-mono);
    font-size: 2.5rem;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.03em;
    margin: 0;
    line-height: 1;
  }

  .balance-buckets {
    display: flex;
    gap: 1.5rem;
    flex-wrap: wrap;
  }

  .bucket {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 0.8125rem;
  }

  .bucket__dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    flex-shrink: 0;
  }

  .bucket__label {
    color: var(--text-muted);
  }
  .bucket__value {
    font-family: var(--font-mono);
    font-weight: 600;
    color: var(--text-primary);
  }

  /* Sections */
  .section {
    display: flex;
    flex-direction: column;
    gap: 0.875rem;
  }

  .section-label {
    font-size: 0.6875rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--text-muted);
    margin: 0;
  }

  /* Bundles */
  .bundles-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
    gap: 0.875rem;
  }

  .bundle-card {
    background: var(--surface);
    border: 1.5px solid var(--border);
    border-radius: var(--radius-lg);
    padding: 1.375rem;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    transition: border-color 0.15s;
  }
  .bundle-card:hover {
    border-color: var(--border-strong);
  }

  .bundle-card__credits {
    font-family: var(--font-mono);
    font-size: 1.5rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
    letter-spacing: -0.02em;
  }

  .bundle-card__unit {
    font-family: var(--font-sans);
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--text-muted);
    margin-left: 6px;
  }

  .bundle-card__blurb {
    font-size: 0.75rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.45;
    flex: 1;
  }

  .bundle-card__expiry {
    font-size: 0.6875rem;
    color: var(--text-muted);
    margin: 0;
  }

  .bundle-cta {
    width: 100%;
    padding: 0.5rem;
    font-size: 0.8125rem;
    font-weight: 600;
    border-radius: var(--radius-md);
    border: none;
    cursor: pointer;
    font-family: var(--font-sans);
    background: var(--brand);
    color: #fff;
    margin-top: 0.25rem;
    transition:
      background 0.15s,
      opacity 0.15s;
  }
  .bundle-cta:hover:not(:disabled) {
    background: var(--brand-hover);
  }
  .bundle-cta:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  /* Tables */
  .empty-state {
    padding: 2rem;
    text-align: center;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
  }
  .empty-state p {
    font-size: 0.8125rem;
    color: var(--text-muted);
    margin: 0;
  }

  .data-table {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    overflow: hidden;
  }

  .data-table__header,
  .data-table__row {
    display: grid;
    padding: 0.625rem 1.125rem;
    align-items: center;
    font-size: 0.8125rem;
  }

  .data-table__header--grants,
  .data-table__row--grants {
    grid-template-columns: 1.4fr 1fr 1fr 1fr 1fr;
  }

  .data-table__header--usage,
  .data-table__row--usage {
    grid-template-columns: 1fr 1fr 1fr;
  }

  .data-table__header {
    background: var(--surface-subtle);
    border-bottom: 1px solid var(--border);
    font-size: 0.6875rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--text-muted);
  }

  .data-table__row {
    border-bottom: 1px solid var(--border);
    color: var(--text-secondary);
    transition: background 0.12s;
  }
  .data-table__row:last-child {
    border-bottom: none;
  }
  .data-table__row:hover {
    background: var(--surface-subtle);
  }

  .mono {
    font-family: var(--font-mono);
    color: var(--text-primary);
  }

  .status-chip {
    font-size: 0.6875rem;
    font-weight: 600;
    text-transform: capitalize;
    padding: 2px 8px;
    border-radius: 999px;
    width: fit-content;
    border: 1px solid;
  }
  .status-chip--success {
    background: var(--success-subtle);
    color: var(--success);
    border-color: var(--success-border);
  }
  .status-chip--error {
    background: var(--error-subtle);
    color: var(--error);
    border-color: var(--error-border);
  }
  .status-chip--neutral {
    background: var(--surface-subtle);
    color: var(--text-muted);
    border-color: var(--border);
  }

  .load-more-btn {
    align-self: center;
    padding: 0.5rem 1.25rem;
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-secondary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    cursor: pointer;
    font-family: var(--font-sans);
    transition: border-color 0.15s;
  }
  .load-more-btn:hover:not(:disabled) {
    border-color: var(--border-strong);
  }
  .load-more-btn:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  @media (max-width: 640px) {
    .data-table__header--grants,
    .data-table__row--grants {
      grid-template-columns: 1.2fr 1fr 1fr;
    }
    .data-table__header--grants > span:nth-child(4),
    .data-table__row--grants > span:nth-child(4),
    .data-table__header--grants > span:nth-child(5),
    .data-table__row--grants > span:nth-child(5) {
      display: none;
    }
  }
</style>
