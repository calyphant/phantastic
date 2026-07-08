<!-- src/lib/components/PaymentStatusModal.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { goto, replaceState } from "$app/navigation";
  import { createCalyphantApi } from "$lib/api";
  import { readAccessToken, readAccountAccessToken } from "$lib/utils/auth-cookies";
  import { refreshAccountSession } from "$lib/utils/auth-session";
  import { consumePendingCheckout } from "$lib/utils/idempotency";
  import type { BillingProductType } from "$lib/api/types";

  const api = createCalyphantApi({
    getAccessToken: () => readAccountAccessToken() ?? readAccessToken(),
    onUnauthorized: async () => {
      const result = await refreshAccountSession();
      return result.ok ? result.accessToken : null;
    },
  });

  type Phase = "verifying" | "confirmed" | "pending" | "failed";

  let open = $state(false);
  let phase = $state<Phase>("verifying");
  let productType = $state<BillingProductType | null>(null);
  let txRef = $state<string | null>(null);
  let pollTimer: ReturnType<typeof setInterval> | undefined;
  let pollDeadline = 0;

  const POLL_INTERVAL_MS = 2000;
  const POLL_TIMEOUT_MS = 30000;

  function stripQueryParams() {
    const url = new URL($page.url);
    url.searchParams.delete("tx_ref");
    url.searchParams.delete("status");
    url.searchParams.delete("transaction_id");
    replaceState(url, $page.state);
  }

  function stopPolling() {
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = undefined;
  }

  async function pollWorkspaceSlots() {
    pollDeadline = Date.now() + POLL_TIMEOUT_MS;
    const check = async () => {
      const before = Date.now();
      const result = await api.platform.billing.getWorkspaceSlots();
      if (result.ok && result.data.workspace_slots_remaining > 0) {
        phase = "confirmed";
        stopPolling();
        return;
      }
      if (before >= pollDeadline) {
        phase = "pending";
        stopPolling();
      }
    };
    await check();
    if (phase === "verifying") {
      pollTimer = setInterval(check, POLL_INTERVAL_MS);
    }
  }

  async function pollAiCredits(baselineTotal: number, workspaceId: string) {
    pollDeadline = Date.now() + POLL_TIMEOUT_MS;
    const check = async () => {
      const before = Date.now();
      const result = await api.platform.billing.getAiCredits(workspaceId);
      if (result.ok && result.data.total_remaining > baselineTotal) {
        phase = "confirmed";
        stopPolling();
        return;
      }
      if (before >= pollDeadline) {
        phase = "pending";
        stopPolling();
      }
    };
    await check();
    if (phase === "verifying") {
      pollTimer = setInterval(check, POLL_INTERVAL_MS);
    }
  }

  async function handleReturn(params: URLSearchParams) {
    const status = params.get("status");
    txRef = params.get("tx_ref");
    const pending = consumePendingCheckout(txRef);
    productType = pending?.productType ?? null;
    open = true;
    phase = "verifying";

    if (status === "failed" || status === "cancelled") {
      phase = "failed";
      return;
    }

    if (productType === "workspace_slot") {
      pollWorkspaceSlots();
    } else if (productType === "ai_refill") {
      const workspaceId = ($page.data?.workspace as { id?: string } | undefined)?.id;
      if (!workspaceId) {
        // Redirected somewhere outside the workspace context — fall back to
        // single-signal confirmation; the AI credits page refetches on mount.
        phase = "confirmed";
        return;
      }
      const before = await api.platform.billing.getAiCredits(workspaceId);
      pollAiCredits(before.ok ? before.data.total_remaining : 0, workspaceId);
    } else {
      // Subscription: a single confirmed redirect is enough signal; the
      // underlying page re-fetches its own state (subscription) on mount.
      phase = "confirmed";
    }
  }

  $effect(() => {
    const params = $page.url.searchParams;
    if (params.has("tx_ref") || params.has("transaction_id")) {
      handleReturn(params);
      stripQueryParams();
    }
  });

  function close() {
    stopPolling();
    open = false;
  }

  function createWorkspaceNow() {
    close();
    goto("/workspaces/new");
  }
</script>

{#if open}
  <div
    class="modal-backdrop"
    role="button"
    tabindex="-1"
    onclick={close}
    onkeydown={(e) => e.key === "Escape" && close()}
  >
    <div
      class="modal-card"
      role="dialog"
      aria-modal="true"
      tabindex="-1"
      onclick={(e) => e.stopPropagation()}
      onkeydown={(e) => e.stopPropagation()}
    >
      {#if phase === "verifying"}
        <div class="modal-icon modal-icon--loading">
          <span class="spinner"></span>
        </div>
        <h2 class="modal-title">Confirming your payment…</h2>
        <p class="modal-sub">This usually takes a few seconds.</p>
      {:else if phase === "confirmed"}
        <div class="modal-icon modal-icon--success">
          <svg width="26" height="26" viewBox="0 0 26 26" fill="none">
            <path d="M6 13l4.5 4.5L20 8" stroke="var(--success)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </div>
        {#if productType === "workspace_slot"}
          <h2 class="modal-title">Slot added</h2>
          <p class="modal-sub">You now have room for another workspace.</p>
        {:else if productType === "ai_refill"}
          <h2 class="modal-title">Credits added</h2>
          <p class="modal-sub">Your AI credit balance has been topped up.</p>
        {:else}
          <h2 class="modal-title">Payment successful</h2>
          <p class="modal-sub">Your purchase is confirmed.</p>
        {/if}
      {:else if phase === "pending"}
        <div class="modal-icon modal-icon--pending">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
            <circle cx="12" cy="12" r="9" stroke="var(--warning)" stroke-width="1.6" />
            <path d="M12 7v5l3 2" stroke="var(--warning)" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </div>
        <h2 class="modal-title">Payment received</h2>
        <p class="modal-sub">
          {#if productType === "ai_refill"}
            We're still crediting your balance — this can take a minute. Refresh this page shortly if it doesn't show up.
          {:else}
            We're still finishing setup on our side — this can take a minute. Refresh this page shortly if it doesn't show up.
          {/if}
        </p>
      {:else}
        <div class="modal-icon modal-icon--failed">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
            <circle cx="12" cy="12" r="9" stroke="var(--error)" stroke-width="1.6" />
            <path d="M9 9l6 6M15 9l-6 6" stroke="var(--error)" stroke-width="1.6" stroke-linecap="round" />
          </svg>
        </div>
        <h2 class="modal-title">Payment didn't go through</h2>
        <p class="modal-sub">No charge was completed. You can try again anytime.</p>
      {/if}

      {#if txRef}
        <div class="modal-ref">
          <span>Reference</span>
          <code>{txRef}</code>
        </div>
      {/if}

      <div class="modal-actions">
        {#if phase === "confirmed" && productType === "workspace_slot"}
          <button class="btn-secondary" onclick={close}>Close</button>
          <button class="btn-primary" onclick={createWorkspaceNow}>Create workspace now</button>
        {:else}
          <button class="btn-primary" onclick={close} disabled={phase === "verifying"}>
            {phase === "verifying" ? "Please wait…" : "Close"}
          </button>
        {/if}
      </div>
    </div>
  </div>
{/if}

<style>
  .modal-backdrop {
    position: fixed;
    inset: 0;
    background: color-mix(in oklab, black 55%, transparent);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 1000;
    padding: 1rem;
  }

  .modal-card {
    width: 100%;
    max-width: 380px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    padding: 1.75rem;
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 0.5rem;
    box-shadow: var(--shadow-md);
    animation: pop-in 0.2s cubic-bezier(0.34, 1.56, 0.64, 1) both;
  }

  @keyframes pop-in {
    from { opacity: 0; transform: scale(0.96) translateY(8px); }
    to { opacity: 1; transform: scale(1) translateY(0); }
  }

  .modal-icon {
    width: 52px;
    height: 52px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    margin-bottom: 0.25rem;
  }

  .modal-icon--loading { background: var(--brand-subtle); }
  .modal-icon--success { background: var(--success-subtle); border: 1px solid var(--success-border); }
  .modal-icon--pending { background: var(--warning-subtle); border: 1px solid var(--warning-border); }
  .modal-icon--failed { background: var(--error-subtle); border: 1px solid var(--error-border); }

  .spinner {
    width: 22px;
    height: 22px;
    border: 2.5px solid var(--brand-border);
    border-top-color: var(--brand);
    border-radius: 50%;
    animation: spin 0.7s linear infinite;
  }

  @keyframes spin { to { transform: rotate(360deg); } }

  .modal-title {
    font-size: 1.125rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
  }

  .modal-sub {
    font-size: 0.875rem;
    color: var(--text-secondary);
    line-height: 1.5;
    margin: 0;
  }

  .modal-ref {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 0.5rem;
    padding: 0.5rem 0.75rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    font-size: 0.75rem;
    color: var(--text-muted);
  }

  .modal-ref code {
    color: var(--text-secondary);
    word-break: break-all;
  }

  .modal-actions {
    display: flex;
    gap: 0.625rem;
    margin-top: 1rem;
    width: 100%;
  }

  .btn-primary, .btn-secondary {
    flex: 1;
    padding: 0.625rem 1rem;
    font-size: 0.875rem;
    font-weight: 600;
    border-radius: var(--radius-md);
    cursor: pointer;
    font-family: var(--font-sans);
    border: none;
    transition: background 0.15s, opacity 0.15s;
  }

  .btn-primary {
    background: var(--brand);
    color: #fff;
  }
  .btn-primary:hover:not(:disabled) { background: var(--brand-hover); }
  .btn-primary:disabled { opacity: 0.65; cursor: not-allowed; }

  .btn-secondary {
    background: var(--surface-subtle);
    color: var(--text-secondary);
    border: 1px solid var(--border);
  }
  .btn-secondary:hover { border-color: var(--border-strong); }
</style>
