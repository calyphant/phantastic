<!-- src/routes/(app)/settings/workspace-slots/+page.svelte -->
<script lang="ts">
  import { onMount } from "svelte";
  import { goto } from "$app/navigation";
  import { page } from "$app/stores";
  import { createCalyphantApi } from "$lib/api";
  import { toast } from "$lib/stores/toast.svelte";
  import { readAccessToken, readAccountAccessToken } from "$lib/utils/auth-cookies";
  import { refreshAccountSession } from "$lib/utils/auth-session";
  import { newIdempotencyKey } from "$lib/utils/idempotency";
  import { createRateLimitCooldown } from "$lib/utils/rate-limit-cooldown.svelte";
  import { formatMoney } from "$lib/utils/money";
  import CardCheckoutModal from "$lib/components/CardCheckoutModal.svelte";
  import CheckoutAuthorizationModal from "$lib/components/CheckoutAuthorizationModal.svelte";
  import type {
    ApiFailure,
    BillingCardFields,
    BillingCheckoutAuthorizeRequest,
    BillingCheckoutResponse,
    BillingInvoice,
    BillingInvoicePdfStatus,
    BillingPendingAuthorization,
    BillingWorkspaceSlotLedgerEntry,
  } from "$lib/api/types";

  interface HistoryRow {
    id: string;
    created_at: string;
    delta: number;
    reason: string;
    invoice: BillingInvoice | null;
  }

  const api = createCalyphantApi({
    getAccessToken: () => readAccountAccessToken() ?? readAccessToken(),
    onUnauthorized: async () => {
      const result = await refreshAccountSession();
      return result.ok ? result.accessToken : null;
    },
  });

  const currentPath = $derived($page.url.pathname);

  let loading = $state(true);
  let slotsTotal = $state(0);
  let slotsRemaining = $state(0);
  let activeWorkspaces = $state(0);
  let ledger = $state<BillingWorkspaceSlotLedgerEntry[]>([]);
  let invoices = $state<BillingInvoice[]>([]);
  const buySlotCooldown = createRateLimitCooldown();
  let cardModalOpen = $state(false);
  let invoiceModal = $state<BillingInvoice | null>(null);
  let invoiceModalLoading = $state(false);
  let billingProfileIncomplete = $state(false);
  const billingProfileHref = "/settings/workspace-slots/billing";
  let invoicePdfLoading = $state(false);

  const history = $derived.by((): HistoryRow[] => {
    const invoicesById = new Map(invoices.map((inv) => [inv.id, inv]));
    const linkedInvoiceIds = new Set<string>();

    const rows: HistoryRow[] = ledger.map((entry) => {
      const invoiceId = typeof entry.meta.invoice_id === "string" ? entry.meta.invoice_id : null;
      const invoice = invoiceId ? (invoicesById.get(invoiceId) ?? null) : null;
      if (invoice) linkedInvoiceIds.add(invoice.id);
      return {
        id: entry.id,
        created_at: entry.created_at,
        delta: entry.delta,
        reason: entry.reason,
        invoice,
      };
    });

    for (const invoice of invoices) {
      if (linkedInvoiceIds.has(invoice.id)) continue;
      rows.push({
        id: invoice.id,
        created_at: invoice.created_at,
        delta: 0,
        reason: "workspace_slot_purchased",
        invoice,
      });
    }

    return rows.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  });

  async function load() {
    loading = true;
    try {
      const [slotsResult, ledgerResult, invoicesResult] = await Promise.all([
        api.platform.billing.getWorkspaceSlots(),
        api.platform.billing.listWorkspaceSlotLedger(),
        api.platform.billing.listInvoices(),
      ]);
      if (slotsResult.ok) {
        slotsTotal = slotsResult.data.workspace_slots_total;
        slotsRemaining = slotsResult.data.workspace_slots_remaining;
        activeWorkspaces = slotsResult.data.active_owned_workspace_count;
      }
      if (ledgerResult.ok) ledger = ledgerResult.data;
      if (invoicesResult.ok) invoices = invoicesResult.data;
    } catch {
      toast.error("Couldn't load workspace slots");
    } finally {
      loading = false;
    }
  }

  async function openInvoice(invoiceId: string) {
    invoiceModalLoading = true;
    invoiceModal = null;
    billingProfileIncomplete = false;
    const result = await api.platform.billing.getInvoice(invoiceId);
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
    const result = await api.platform.billing.getInvoicePdf(invoiceModal.id);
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
      load();
    } else if (response.status === "pending") {
      toast.info("Payment pending", "We'll confirm your slot once the payment settles.");
      load();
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

  function formatDate(iso: string) {
    return new Date(iso).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  }

  function reasonLabel(reason: string): string {
    const labels: Record<string, string> = {
      workspace_slot_purchased: "Slot purchased",
      workspace_slot_consumed: "Slot used (workspace created)",
    };
    return labels[reason] ?? reason.replace(/_/g, " ");
  }

  function invoiceProductTypeLabel(type: string): string {
    const labels: Record<string, string> = {
      subscription: "Subscription",
      workspace_slot: "Workspace slot",
      ai_refill: "AI credit refill",
    };
    return labels[type] ?? type;
  }

  onMount(load);
</script>

<svelte:head>
  <title>Workspace slots — Calyphant</title>
</svelte:head>

<div class="slots-page">
  <div class="page-head">
    <div>
      <h1 class="page-title">Workspace slots</h1>
      <p class="page-desc">
        Slots control how many workspaces you can own. They're tied to your account, not a specific
        workspace.
      </p>
    </div>
    <button class="btn-buy" onclick={buySlot} disabled={buySlotCooldown.active}>
      {#if buySlotCooldown.active}
        Try again in {buySlotCooldown.secondsRemaining}s
      {:else}
        Buy a slot
      {/if}
    </button>
  </div>

  <nav class="settings-tabs" aria-label="Workspace slots sections">
    <a
      href="/settings/workspace-slots"
      class="settings-tab {currentPath === '/settings/workspace-slots' ||
      (currentPath.startsWith('/settings/workspace-slots/') &&
        !currentPath.startsWith('/settings/workspace-slots/billing'))
        ? 'settings-tab--active'
        : ''}">Workspace slots</a
    >
    <a
      href="/settings/workspace-slots/billing"
      class="settings-tab {currentPath.startsWith('/settings/workspace-slots/billing')
        ? 'settings-tab--active'
        : ''}">Billing profile</a
    >
  </nav>

  {#if loading}
    <div class="summary-skeleton">
      {#each { length: 3 } as _, i (i)}
        <div class="skeleton" style="height: 64px; border-radius: var(--radius-lg);"></div>
      {/each}
    </div>
  {:else}
    <div class="summary-grid">
      <div class="summary-card">
        <span class="summary-label">Total slots</span>
        <span class="summary-value">{slotsTotal}</span>
      </div>
      <div class="summary-card">
        <span class="summary-label">In use</span>
        <span class="summary-value">{activeWorkspaces}</span>
      </div>
      <div class="summary-card" class:summary-card--warn={slotsRemaining === 0}>
        <span class="summary-label">Remaining</span>
        <span class="summary-value">{slotsRemaining}</span>
      </div>
    </div>

    {#if slotsRemaining > 0}
      <button class="create-ws-nudge" onclick={() => goto("/workspaces/new")}>
        <span
          >You have {slotsRemaining} free slot{slotsRemaining === 1 ? "" : "s"} — create a workspace →</span
        >
      </button>
    {/if}
  {/if}

  <div class="section">
    <p class="section-label">History</p>
    {#if loading}
      <div class="ledger-table">
        {#each { length: 3 } as _, i (i)}
          <div class="ledger-skeleton">
            <div class="skeleton" style="width: 120px; height: 11px; border-radius: 4px;"></div>
            <div class="skeleton" style="width: 160px; height: 11px; border-radius: 4px;"></div>
          </div>
        {/each}
      </div>
    {:else if history.length === 0}
      <div class="ledger-empty">
        <svg width="26" height="26" viewBox="0 0 26 26" fill="none">
          <rect
            x="4"
            y="4"
            width="18"
            height="18"
            rx="3"
            stroke="var(--border-strong)"
            stroke-width="1.3"
          />
          <path
            d="M8 9h10M8 13h7M8 17h4"
            stroke="var(--text-muted)"
            stroke-width="1.3"
            stroke-linecap="round"
          />
        </svg>
        <p>No slot activity yet.</p>
      </div>
    {:else}
      <div class="ledger-table">
        <div class="ledger-header">
          <span>Date</span>
          <span>Change</span>
          <span>Reason</span>
          <span>Amount</span>
          <span>Status</span>
        </div>
        {#each history as row (row.id)}
          {#if row.invoice}
            {@const invoice = row.invoice}
            <button
              type="button"
              class="ledger-row ledger-row--invoice"
              onclick={() => openInvoice(invoice.id)}
            >
              <span class="ledger-date">{formatDate(row.created_at)}</span>
              <span
                class="ledger-delta {row.delta > 0 ? 'ledger-delta--pos' : 'ledger-delta--neg'}"
              >
                {row.delta !== 0 ? `${row.delta > 0 ? "+" : ""}${row.delta}` : ""}
              </span>
              <span class="ledger-reason">{reasonLabel(row.reason)}</span>
              <span class="ledger-reason"
                >{formatMoney(invoice.amount_minor, invoice.currency)}</span
              >
              <span class="ledger-reason">{invoice.status}</span>
            </button>
          {:else}
            <div class="ledger-row">
              <span class="ledger-date">{formatDate(row.created_at)}</span>
              <span
                class="ledger-delta {row.delta > 0 ? 'ledger-delta--pos' : 'ledger-delta--neg'}"
              >
                {row.delta > 0 ? "+" : ""}{row.delta}
              </span>
              <span class="ledger-reason">{reasonLabel(row.reason)}</span>
              <span class="ledger-reason"></span>
              <span class="ledger-reason"></span>
            </div>
          {/if}
        {/each}
      </div>
      <p class="ledger-note">Showing your most recent 100 entries.</p>
    {/if}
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
          <a class="btn-buy" href={billingProfileHref}>Complete billing profile</a>
        {:else}
          <button
            type="button"
            class="btn-buy"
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
  .slots-page {
    max-width: 760px;
    margin: 0 auto;
    padding: 2rem 1.5rem 4rem;
    display: flex;
    flex-direction: column;
    gap: 1.75rem;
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
    margin: 0 0 0.375rem;
  }

  .page-desc {
    font-size: 0.875rem;
    color: var(--text-secondary);
    margin: 0;
    max-width: 46ch;
    line-height: 1.5;
  }

  .btn-buy {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 0.5625rem 1.125rem;
    background: var(--brand);
    color: #fff;
    font-family: var(--font-sans);
    font-size: 0.875rem;
    font-weight: 600;
    border: none;
    border-radius: var(--radius-md);
    cursor: pointer;
    white-space: nowrap;
    transition: background var(--duration-fast);
  }

  .btn-buy:hover:not(:disabled) {
    background: var(--brand-hover);
  }
  .btn-buy:disabled {
    opacity: 0.65;
    cursor: not-allowed;
  }

  .summary-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 0.75rem;
  }

  .summary-skeleton {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 0.75rem;
  }

  .summary-card {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 0.875rem 1rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
  }

  .summary-card--warn {
    border-color: var(--warning-border);
    background: color-mix(in oklab, var(--warning) 4%, var(--surface));
  }

  .summary-label {
    font-size: 0.6875rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--text-muted);
  }

  .summary-value {
    font-family: var(--font-mono);
    font-size: 1.5rem;
    font-weight: 700;
    color: var(--text-primary);
  }

  .create-ws-nudge {
    display: flex;
    align-items: center;
    padding: 0.75rem 1rem;
    background: var(--brand-subtle);
    border: 1px solid var(--brand-border);
    border-radius: var(--radius-md);
    color: var(--brand);
    font-size: 0.8125rem;
    font-weight: 600;
    font-family: var(--font-sans);
    cursor: pointer;
    text-align: left;
    transition: background 0.15s;
  }

  .create-ws-nudge:hover {
    background: color-mix(in oklab, var(--brand) 14%, var(--surface));
  }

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

  .ledger-table {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    overflow: hidden;
  }

  .ledger-header {
    display: grid;
    grid-template-columns: 1.1fr 0.6fr 1.2fr 0.9fr 0.7fr;
    padding: 0.625rem 1.125rem;
    background: var(--surface-subtle);
    border-bottom: 1px solid var(--border);
    font-size: 0.6875rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--text-muted);
  }

  .ledger-row {
    display: grid;
    grid-template-columns: 1.1fr 0.6fr 1.2fr 0.9fr 0.7fr;
    padding: 0.75rem 1.125rem;
    border-bottom: 1px solid var(--border);
    font-size: 0.8125rem;
    align-items: center;
  }

  .ledger-row:last-child {
    border-bottom: none;
  }
  .ledger-row:hover {
    background: var(--surface-subtle);
  }

  .ledger-row--invoice {
    width: 100%;
    background: none;
    border: none;
    border-bottom: 1px solid var(--border);
    font-family: var(--font-sans);
    cursor: pointer;
    text-align: left;
  }

  .ledger-row--invoice:last-child {
    border-bottom: none;
  }
  .ledger-row--invoice:hover:not(:disabled) {
    background: var(--surface-subtle);
  }
  .ledger-row--invoice:disabled {
    cursor: default;
    opacity: 0.7;
  }

  .ledger-date {
    color: var(--text-secondary);
  }

  .ledger-delta {
    font-family: var(--font-mono);
    font-weight: 700;
  }

  .ledger-delta--pos {
    color: var(--success);
  }
  .ledger-delta--neg {
    color: var(--text-muted);
  }

  .ledger-reason {
    color: var(--text-primary);
    text-transform: capitalize;
  }

  .ledger-skeleton {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.875rem 1.125rem;
    border-bottom: 1px solid var(--border);
  }

  .ledger-skeleton:last-child {
    border-bottom: none;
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

  .ledger-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.625rem;
    padding: 2.5rem 2rem;
    text-align: center;
    opacity: 0.6;
  }

  .ledger-empty p {
    font-size: 0.875rem;
    color: var(--text-secondary);
    margin: 0;
  }

  .ledger-note {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
  }

  @media (max-width: 560px) {
    .summary-grid,
    .summary-skeleton {
      grid-template-columns: 1fr;
    }
    .ledger-header,
    .ledger-row,
    .ledger-row--invoice {
      grid-template-columns: 1fr 0.5fr;
    }
    .ledger-header > span:nth-child(3),
    .ledger-row > span:nth-child(3),
    .ledger-row--invoice > span:nth-child(3),
    .ledger-header > span:nth-child(4),
    .ledger-row > span:nth-child(4),
    .ledger-row--invoice > span:nth-child(4),
    .ledger-header > span:nth-child(5),
    .ledger-row > span:nth-child(5),
    .ledger-row--invoice > span:nth-child(5) {
      display: none;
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

  .btn-outline-sm {
    padding: 5px 14px;
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-secondary);
    border: 1px solid var(--border);
    border-radius: 6px;
    background: transparent;
    cursor: pointer;
    font-family: var(--font-sans);
    transition:
      border-color 0.15s,
      color 0.15s;
  }

  .btn-outline-sm:hover {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }

  .settings-tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    padding-bottom: 0.25rem;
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
</style>
