<!-- src/routes/(app)/workspaces/new/+page.svelte -->
<script lang="ts">
  import { onMount } from "svelte";
  import { goto } from "$app/navigation";
  import { createCalyphantApi } from "#lib/api/index.ts";
  import { toast } from "#lib/stores/toast.svelte.ts";
  import { readAccessToken, readAccountAccessToken } from "#lib/utils/auth-cookies.ts";
  import { refreshAccountSession } from "#lib/utils/auth-session.ts";
  import { newIdempotencyKey } from "#lib/utils/idempotency.ts";
  import { createRateLimitCooldown } from "#lib/utils/rate-limit-cooldown.svelte.ts";
  import CardCheckoutModal from "#lib/components/CardCheckoutModal.svelte";
  import CheckoutAuthorizationModal from "#lib/components/CheckoutAuthorizationModal.svelte";
  import type {
    ApiFailure,
    BillingCardFields,
    BillingCheckoutAuthorizeRequest,
    BillingCheckoutResponse,
    BillingPendingAuthorization,
  } from "#lib/api/types.ts";

  const api = createCalyphantApi({
    getAccessToken: () => readAccountAccessToken() ?? readAccessToken(),
    onUnauthorized: async () => {
      const result = await refreshAccountSession();
      return result.ok ? result.accessToken : null;
    },
  });

  let name = $state("");
  let loading = $state(false);
  let error = $state("");

  let slotsLoading = $state(true);
  let slotsRemaining = $state<number | null>(null);
  let slotsTotal = $state<number | null>(null);
  const buySlotCooldown = createRateLimitCooldown();
  let cardModalOpen = $state(false);

  const outOfSlots = $derived(slotsRemaining !== null && slotsRemaining <= 0);

  function validateName(v: string) {
    if (!v.trim()) return "Give your workspace a name.";
    if (v.trim().length < 2) return "Name needs at least 2 characters.";
    if (v.trim().length > 120) return "Name must be 120 characters or fewer.";
    return "";
  }

  const CREATE_WORKSPACE_ERROR_MESSAGES: Record<string, string> = {
    auth_missing: "You've been signed out. Please log in again.",
    token_expired: "Your session has expired. Please log in again.",
    invalid_token: "Your session is invalid. Please log in again.",
    invalid_token_type: "Please log in again to create a workspace.",
    account_inactive: "Your account is inactive. Contact support for help.",
    token_revoked: "Your session was revoked. Please log in again.",
    api_key_invalid_or_expired: "Your session is invalid. Please log in again.",
    share_guest_session_invalid: "Your guest session has expired.",
    api_key_database_not_ready: "We're briefly unavailable. Try again in a moment.",
    auth_database_not_ready: "We're briefly unavailable. Try again in a moment.",
    interactive_account_access_required: "Please log in again to create a workspace.",
    share_guest_forbidden: "Guest links can't be used to create workspaces.",
    validation: "That workspace name isn't valid.",
  };

  async function loadSlots() {
    slotsLoading = true;
    try {
      const result = await api.platform.billing.getWorkspaceSlots();
      if (result.ok) {
        slotsRemaining = result.data.workspace_slots_remaining;
        slotsTotal = result.data.workspace_slots_total;
      }
    } finally {
      slotsLoading = false;
    }
  }

  async function create() {
    if (outOfSlots) return;

    const err = validateName(name);
    if (err) {
      error = err;
      return;
    }
    error = "";
    loading = true;

    try {
      const result = await api.iam.teams.createWorkspace({ name: name.trim() });
      if (!result.ok) {
        const failureType = api.iam.teams.classifyCreateWorkspaceFailure(result);
        error = CREATE_WORKSPACE_ERROR_MESSAGES[failureType] ?? "Something went wrong. Try again.";
        return;
      }

      const data = result.data;
      toast.success("Workspace created", `"${data.name}" is ready.`);
      goto(`/w/${data.slug}`);
    } catch {
      error = "Network error. Check your connection.";
    } finally {
      loading = false;
    }
  }

  function buySlot() {
    if (buySlotCooldown.active) return;
    cardModalOpen = true;
  }

  function submitSlotCheckout(card: BillingCardFields) {
    return api.platform.billing.createWorkspaceSlotCheckout({
      currency: "USD",
      idempotency_key: newIdempotencyKey(),
      redirect_url: window.location.href,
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
    if (response.payment_link) {
      window.location.href = response.payment_link;
      return;
    }
    if (response.status === "succeeded") {
      toast.success("Slot purchased", "Your new workspace slot is ready.");
      loadSlots();
    } else if (response.status === "pending") {
      toast.info("Payment pending", "We'll confirm your slot once the payment settles.");
      loadSlots();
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
      buySlotCooldown.start(failure);
      toast.error("Too many attempts", "Please wait before trying again.");
      return;
    }
    toast.error("Authorization failed", "The bank rejected this authorization step.");
    authorizeModalOpen = false;
  }

  function handleCheckoutFailure(failure: ApiFailure) {
    const cls = api.platform.billing.classifyBillingFailure(failure);
    if (cls === "rate_limited") {
      buySlotCooldown.start(failure);
      toast.error("Too many attempts", "Please wait before trying again.");
      cardModalOpen = false;
      return;
    }
    if (cls === "validation") {
      toast.error("Card declined or invalid", "Check your card details and try again.");
      return;
    }
    const messages: Record<string, string> = {
      checkout_in_progress: "A slot purchase is already in progress.",
      product_price_unavailable: "That price isn't available right now. Try again shortly.",
      payment_provider_timeout: "The payment provider timed out. You can safely retry.",
      payment_provider_unavailable: "The payment provider is unavailable. Try again shortly.",
      payment_provider_rejected:
        "The payment was rejected. Check your card details — retrying won't help.",
    };
    toast.error("Couldn't start checkout", messages[cls] ?? "Please try again.");
    cardModalOpen = false;
  }

  onMount(loadSlots);
</script>

<svelte:head>
  <title>New Workspace — Calyphant</title>
</svelte:head>

<div class="new-ws-page">
  <div class="new-ws-card">
    <div class="new-ws-card__icon">
      <svg width="22" height="22" viewBox="0 0 22 22" fill="none">
        <rect x="2" y="2" width="8" height="8" rx="2" stroke="var(--brand)" stroke-width="1.5" />
        <rect x="12" y="2" width="8" height="8" rx="2" stroke="var(--brand)" stroke-width="1.5" />
        <rect x="2" y="12" width="8" height="8" rx="2" stroke="var(--brand)" stroke-width="1.5" />
        <rect x="12" y="12" width="8" height="8" rx="2" stroke="var(--brand)" stroke-width="1.5" />
      </svg>
    </div>

    <h1 class="new-ws-card__title">Create a workspace</h1>
    <p class="new-ws-card__sub">
      A workspace is your home base — it holds your database connections, your team, migrations, and
      backups.
    </p>

    {#if !slotsLoading && slotsTotal !== null}
      <p class="slots-note" class:slots-note--empty={outOfSlots}>
        {slotsRemaining} of {slotsTotal} workspace slot{slotsTotal === 1 ? "" : "s"} available
      </p>
    {/if}

    {#if outOfSlots}
      <div class="slots-blocked">
        <p>
          You've used all {slotsTotal} of your workspace slots. Free up a slot by deleting an existing
          workspace, or purchase another slot to create more.
        </p>
        <button class="btn-buy-slot" onclick={buySlot} disabled={buySlotCooldown.active}>
          {#if buySlotCooldown.active}
            Try again in {buySlotCooldown.secondsRemaining}s
          {:else}
            Buy a workspace slot
          {/if}
        </button>
      </div>
    {/if}

    <div class="form">
      <div class="field">
        <label for="ws-name" class="field__label">Workspace name</label>
        <input
          id="ws-name"
          type="text"
          bind:value={name}
          placeholder="e.g. Acme Corp, Side Project"
          class="field__input {error ? 'field__input--error' : ''}"
          maxlength="120"
          disabled={outOfSlots}
          onkeydown={(e) => e.key === "Enter" && create()}
        />
        {#if error}<p class="field__error">{error}</p>{/if}
        <p class="field__hint">Your workspace URL will be generated automatically.</p>
      </div>

      <div class="form__actions">
        <a href="/workspaces" class="btn-back">← Cancel</a>
        <button class="btn-create" onclick={create} disabled={loading || outOfSlots}>
          {#if loading}
            <span class="spinner"></span>
            Creating…
          {:else}
            Create workspace
          {/if}
        </button>
      </div>
    </div>

    <div class="feature-list">
      {#each ["Connect unlimited databases (within your plan)", "Invite your team with role-based access", "Full migration history and one-click rollbacks", "Automated backups and schema diff tools"] as feat (feat)}
        <div class="feature-item">
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
            <path
              d="M2 7l3.5 3.5L12 3"
              stroke="var(--brand)"
              stroke-width="1.4"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
          <span>{feat}</span>
        </div>
      {/each}
    </div>
  </div>
</div>

<CardCheckoutModal
  open={cardModalOpen}
  title="Buy a workspace slot"
  submitLabel="Pay for slot"
  onSubmit={submitSlotCheckout}
  onSuccess={handleCheckoutSuccess}
  onFailure={handleCheckoutFailure}
  onClose={() => (cardModalOpen = false)}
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
  .new-ws-page {
    min-height: calc(100vh - 52px);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 3rem 1.5rem;
  }

  .new-ws-card {
    width: 100%;
    max-width: 500px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    padding: 2.5rem;
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
    box-shadow: var(--shadow-md);
    animation: slide-up 0.3s var(--ease-out) both;
  }

  @keyframes slide-up {
    from {
      opacity: 0;
      transform: translateY(12px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  .new-ws-card__icon {
    width: 48px;
    height: 48px;
    border-radius: var(--radius-lg);
    background: var(--brand-subtle);
    border: 1px solid var(--brand-border);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .new-ws-card__title {
    font-family: var(--font-mono);
    font-size: 1.375rem;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.02em;
    margin: 0;
  }

  .new-ws-card__sub {
    font-size: 0.875rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.6;
  }

  .slots-note {
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--text-muted);
    margin: -0.5rem 0 0;
  }

  .slots-note--empty {
    color: var(--error);
  }

  .slots-blocked {
    display: flex;
    flex-direction: column;
    gap: 0.625rem;
    font-size: 0.8125rem;
    color: var(--error);
    background: var(--error-subtle);
    border: 1px solid var(--error-border);
    border-radius: var(--radius-md);
    padding: 0.75rem 0.875rem;
    line-height: 1.5;
  }

  .slots-blocked p {
    margin: 0;
  }

  .btn-buy-slot {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    align-self: flex-start;
    padding: 0.5rem 0.875rem;
    background: var(--surface);
    color: var(--error);
    font-family: var(--font-sans);
    font-size: 0.8125rem;
    font-weight: 600;
    border: 1px solid var(--error-border);
    border-radius: var(--radius-md);
    cursor: pointer;
    transition: background var(--duration-fast);
  }

  .btn-buy-slot:hover:not(:disabled) {
    background: var(--error-subtle);
  }

  .btn-buy-slot:disabled {
    opacity: 0.65;
    cursor: not-allowed;
  }

  .form {
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .field__label {
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-secondary);
  }

  .field__input {
    padding: 0.625rem 0.875rem;
    font-family: var(--font-sans);
    font-size: 0.9375rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    outline: none;
    transition:
      border-color var(--duration-fast),
      box-shadow var(--duration-fast);
  }

  .field__input::placeholder {
    color: var(--text-muted);
  }
  .field__input:focus {
    border-color: var(--brand);
    box-shadow: 0 0 0 3px var(--focus-ring);
  }
  .field__input--error {
    border-color: var(--error);
  }

  .field__error {
    font-size: 0.75rem;
    color: var(--error);
    margin: 0;
  }

  .field__hint {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
    line-height: 1.5;
  }

  .form__actions {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 10px;
  }

  .btn-back {
    font-size: 0.875rem;
    color: var(--text-muted);
    text-decoration: none;
    padding: 0.5rem 0.75rem;
    border-radius: var(--radius-sm);
    transition:
      color var(--duration-fast),
      background var(--duration-fast);
  }

  .btn-back:hover {
    color: var(--text-secondary);
    background: var(--surface-subtle);
  }

  .btn-create {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 0.5625rem 1.25rem;
    background: var(--brand);
    color: #fff;
    font-family: var(--font-sans);
    font-size: 0.875rem;
    font-weight: 600;
    border: none;
    border-radius: var(--radius-md);
    cursor: pointer;
    transition: background var(--duration-fast);
  }

  .btn-create:hover:not(:disabled) {
    background: var(--brand-hover);
  }
  .btn-create:disabled {
    opacity: 0.65;
    cursor: not-allowed;
  }

  .spinner {
    width: 14px;
    height: 14px;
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

  .feature-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 1rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
  }

  .feature-item {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 0.8125rem;
    color: var(--text-secondary);
  }
</style>
