<!-- src/lib/components/CardCheckoutModal.svelte -->
<script lang="ts">
  import type { ApiFailure, ApiResult, BillingCardFields, BillingCheckoutResponse } from "$lib/api/types";

  interface Props {
    open: boolean;
    title: string;
    submitLabel: string;
    onSubmit: (card: BillingCardFields) => Promise<ApiResult<BillingCheckoutResponse>>;
    onSuccess: (response: BillingCheckoutResponse) => void;
    onFailure: (failure: ApiFailure) => void;
    onClose: () => void;
  }

  let { open, title, submitLabel, onSubmit, onSuccess, onFailure, onClose }: Props = $props();

  let cardNumber = $state("");
  let expiryMonth = $state("");
  let expiryYear = $state("");
  let cvv = $state("");
  let submitting = $state(false);
  let error = $state("");

  function reset() {
    cardNumber = "";
    expiryMonth = "";
    expiryYear = "";
    cvv = "";
    submitting = false;
    error = "";
  }

  function close() {
    if (submitting) return;
    reset();
    onClose();
  }

  function validate(): string {
    const digits = cardNumber.replace(/\s+/g, "");
    if (!/^\d{12,19}$/.test(digits)) return "Enter a valid card number.";
    const month = Number(expiryMonth);
    if (!expiryMonth || !Number.isInteger(month) || month < 1 || month > 12) {
      return "Enter a valid expiry month.";
    }
    if (!/^\d{2,4}$/.test(expiryYear)) return "Enter a valid expiry year.";
    if (!/^\d{3,4}$/.test(cvv)) return "Enter a valid CVV.";
    return "";
  }

  async function submit() {
    if (submitting) return;
    const validationError = validate();
    if (validationError) {
      error = validationError;
      return;
    }
    error = "";
    submitting = true;
    try {
      const card: BillingCardFields = {
        card_number: cardNumber.replace(/\s+/g, ""),
        expiry_month: expiryMonth.padStart(2, "0"),
        expiry_year: expiryYear,
        cvv,
      };
      const result = await onSubmit(card);
      if (result.ok) {
        reset();
        onSuccess(result.data);
      } else {
        submitting = false;
        onFailure(result);
      }
    } catch {
      submitting = false;
      error = "Network error. Check your connection.";
    }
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
      <h2 class="modal-title">{title}</h2>
      <p class="modal-sub">Payments are processed by Flutterwave. Your card details are encrypted and never stored on our servers.</p>

      <div class="form">
        <div class="field">
          <label for="card-number" class="field__label">Card number</label>
          <input
            id="card-number"
            type="text"
            inputmode="numeric"
            autocomplete="cc-number"
            bind:value={cardNumber}
            placeholder="4111 1111 1111 1111"
            class="field__input"
            disabled={submitting}
            maxlength="23"
          />
        </div>

        <div class="field-row">
          <div class="field">
            <label for="card-month" class="field__label">Month</label>
            <input
              id="card-month"
              type="text"
              inputmode="numeric"
              autocomplete="cc-exp-month"
              bind:value={expiryMonth}
              placeholder="MM"
              class="field__input"
              disabled={submitting}
              maxlength="2"
            />
          </div>
          <div class="field">
            <label for="card-year" class="field__label">Year</label>
            <input
              id="card-year"
              type="text"
              inputmode="numeric"
              autocomplete="cc-exp-year"
              bind:value={expiryYear}
              placeholder="YYYY"
              class="field__input"
              disabled={submitting}
              maxlength="4"
            />
          </div>
          <div class="field">
            <label for="card-cvv" class="field__label">CVV</label>
            <input
              id="card-cvv"
              type="text"
              inputmode="numeric"
              autocomplete="cc-csc"
              bind:value={cvv}
              placeholder="123"
              class="field__input"
              disabled={submitting}
              maxlength="4"
            />
          </div>
        </div>

        {#if error}<p class="field__error">{error}</p>{/if}
      </div>

      <div class="modal-actions">
        <button class="btn-secondary" onclick={close} disabled={submitting}>Cancel</button>
        <button class="btn-primary" onclick={submit} disabled={submitting}>
          {#if submitting}
            <span class="spinner"></span>
            Processing…
          {:else}
            {submitLabel}
          {/if}
        </button>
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
    gap: 0.5rem;
    box-shadow: var(--shadow-md);
    animation: pop-in 0.2s cubic-bezier(0.34, 1.56, 0.64, 1) both;
  }

  @keyframes pop-in {
    from { opacity: 0; transform: scale(0.96) translateY(8px); }
    to { opacity: 1; transform: scale(1) translateY(0); }
  }

  .modal-title {
    font-size: 1.125rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
  }

  .modal-sub {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    line-height: 1.5;
    margin: 0 0 0.5rem;
  }

  .form {
    display: flex;
    flex-direction: column;
    gap: 0.875rem;
  }

  .field-row {
    display: grid;
    grid-template-columns: 1fr 1fr 1fr;
    gap: 0.625rem;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .field__label {
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--text-secondary);
  }

  .field__input {
    padding: 0.5625rem 0.75rem;
    font-family: var(--font-sans);
    font-size: 0.875rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    outline: none;
    transition: border-color var(--duration-fast), box-shadow var(--duration-fast);
  }

  .field__input::placeholder { color: var(--text-muted); }
  .field__input:focus {
    border-color: var(--brand);
    box-shadow: 0 0 0 3px var(--focus-ring);
  }
  .field__input:disabled { opacity: 0.6; cursor: not-allowed; }

  .field__error {
    font-size: 0.75rem;
    color: var(--error);
    margin: 0;
  }

  .modal-actions {
    display: flex;
    gap: 0.625rem;
    margin-top: 0.75rem;
    width: 100%;
  }

  .btn-primary, .btn-secondary {
    flex: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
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
  .btn-secondary:hover:not(:disabled) { border-color: var(--border-strong); }
  .btn-secondary:disabled { opacity: 0.65; cursor: not-allowed; }

  .spinner {
    width: 14px;
    height: 14px;
    border: 2px solid rgba(255,255,255,0.3);
    border-top-color: #fff;
    border-radius: 50%;
    animation: spin 0.7s linear infinite;
  }

  @keyframes spin { to { transform: rotate(360deg); } }
</style>
