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

  type CardBrand = "visa" | "mastercard" | "verve" | "amex" | "unknown";

  // Card number grouping and max length differ by brand (amex: 4-6-5, others: 4-4-4-4).
  const BRAND_RULES: Record<Exclude<CardBrand, "unknown">, { pattern: RegExp; groups: number[]; cvvLength: number }> = {
    visa: { pattern: /^4/, groups: [4, 4, 4, 4], cvvLength: 3 },
    mastercard: { pattern: /^(5[1-5]|2[2-7])/, groups: [4, 4, 4, 4], cvvLength: 3 },
    verve: { pattern: /^(506[01]|6500)/, groups: [4, 4, 4, 4], cvvLength: 3 },
    amex: { pattern: /^3[47]/, groups: [4, 6, 5], cvvLength: 4 },
  };

  let cardNumber = $state("");
  let expiry = $state(""); // single "MM / YY" field, industry-standard UX
  let cvv = $state("");
  let cardholderName = $state("");
  let submitting = $state(false);
  let error = $state("");
  let touched = $state<Record<string, boolean>>({});

  let cardNumberEl = $state<HTMLInputElement | null>(null);
  let cvvEl = $state<HTMLInputElement | null>(null);

  function detectBrand(digits: string): CardBrand {
    for (const [brand, rule] of Object.entries(BRAND_RULES)) {
      if (rule.pattern.test(digits)) return brand as CardBrand;
    }
    return "unknown";
  }

  const digits = $derived(cardNumber.replace(/\D/g, ""));
  const brand = $derived(detectBrand(digits));
  const brandRule = $derived(brand !== "unknown" ? BRAND_RULES[brand] : null);
  const maxDigits = $derived(brandRule ? brandRule.groups.reduce((a, b) => a + b, 0) : 19);
  const cvvMaxLength = $derived(brandRule?.cvvLength ?? 4);

  function formatCardNumber(raw: string): string {
    const d = raw.replace(/\D/g, "").slice(0, maxDigits);
    const groups = brandRule?.groups ?? [4, 4, 4, 4, 3];
    const parts: string[] = [];
    let idx = 0;
    for (const len of groups) {
      if (idx >= d.length) break;
      parts.push(d.slice(idx, idx + len));
      idx += len;
    }
    return parts.join(" ");
  }

  function handleCardNumberInput(e: Event) {
    const target = e.currentTarget as HTMLInputElement;
    const caretWasAtEnd = target.selectionStart === target.value.length;
    cardNumber = formatCardNumber(target.value);
    if (caretWasAtEnd) {
      requestAnimationFrame(() => target.setSelectionRange(cardNumber.length, cardNumber.length));
    }
  }

  function formatExpiry(raw: string): string {
    const d = raw.replace(/\D/g, "").slice(0, 4);
    if (d.length <= 2) return d;
    return `${d.slice(0, 2)} / ${d.slice(2)}`;
  }

  function handleExpiryInput(e: Event) {
    const target = e.currentTarget as HTMLInputElement;
    expiry = formatExpiry(target.value);
  }

  function handleCvvInput(e: Event) {
    const target = e.currentTarget as HTMLInputElement;
    cvv = target.value.replace(/\D/g, "").slice(0, cvvMaxLength);
  }

  // Luhn checksum — catches typos before they ever hit the network.
  function passesLuhn(value: string): boolean {
    let sum = 0;
    let alternate = false;
    for (let i = value.length - 1; i >= 0; i--) {
      let n = Number(value[i]);
      if (alternate) {
        n *= 2;
        if (n > 9) n -= 9;
      }
      sum += n;
      alternate = !alternate;
    }
    return sum % 10 === 0;
  }

  function parseExpiry(): { month: string; year: string } | null {
    const m = expiry.match(/^(\d{2})\s*\/\s*(\d{2}|\d{4})$/);
    if (!m) return null;
    return { month: m[1], year: m[2] };
  }

  function fieldErrors(): Record<string, string> {
    const errs: Record<string, string> = {};

    if (!digits) errs.cardNumber = "Card number is required.";
    else if (digits.length < 12 || digits.length > 19) errs.cardNumber = "Card number looks too short.";
    else if (!passesLuhn(digits)) errs.cardNumber = "That card number doesn't look valid.";

    const parsedExpiry = parseExpiry();
    if (!expiry.trim()) errs.expiry = "Required.";
    else if (!parsedExpiry) errs.expiry = "Use MM / YY.";
    else {
      const month = Number(parsedExpiry.month);
      if (!Number.isInteger(month) || month < 1 || month > 12) {
        errs.expiry = "Invalid month.";
      } else {
        const year = parsedExpiry.year.length === 2 ? 2000 + Number(parsedExpiry.year) : Number(parsedExpiry.year);
        const now = new Date();
        const currentYear = now.getFullYear();
        const currentMonth = now.getMonth() + 1;
        if (year < currentYear || (year === currentYear && month < currentMonth)) {
          errs.expiry = "Card has expired.";
        }
      }
    }

    if (!cvv) errs.cvv = "Required.";
    else if (cvv.length < 3 || cvv.length > 4) errs.cvv = "Invalid CVV.";

    return errs;
  }

  const errors = $derived(fieldErrors());
  const isValid = $derived(Object.keys(errors).length === 0);

  function markTouched(field: string) {
    touched = { ...touched, [field]: true };
  }

  function reset() {
    cardNumber = "";
    expiry = "";
    cvv = "";
    cardholderName = "";
    submitting = false;
    error = "";
    touched = {};
  }

  function close() {
    if (submitting) return;
    reset();
    onClose();
  }

  async function submit() {
    if (submitting) return;
    touched = { cardNumber: true, expiry: true, cvv: true };
    if (!isValid) {
      const firstError = errors.cardNumber ? cardNumberEl : errors.cvv ? cvvEl : null;
      firstError?.focus();
      return;
    }
    const parsedExpiry = parseExpiry();
    if (!parsedExpiry) return;

    error = "";
    submitting = true;
    try {
      const card: BillingCardFields = {
        card_number: digits,
        expiry_month: parsedExpiry.month.padStart(2, "0"),
        expiry_year: parsedExpiry.year,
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

  function handleFormSubmit(e: SubmitEvent) {
    e.preventDefault();
    submit();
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
      aria-labelledby="checkout-modal-title"
      tabindex="-1"
      onclick={(e) => e.stopPropagation()}
      onkeydown={(e) => e.stopPropagation()}
    >
      <h2 id="checkout-modal-title" class="modal-title">{title}</h2>
      <p class="modal-sub">
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
          <rect x="2" y="5" width="8" height="6" rx="1" stroke="currentColor" stroke-width="1"/>
          <path d="M4 5V3.5a2 2 0 0 1 4 0V5" stroke="currentColor" stroke-width="1" stroke-linecap="round"/>
        </svg>
        Processed by Flutterwave. Your card details are encrypted in transit and never stored on our servers.
      </p>

      <form id="checkout-form" class="form" onsubmit={handleFormSubmit}>
        <div class="field">
          <label for="cardholder-name" class="field__label">Cardholder name <span class="field__optional">optional</span></label>
          <input
            id="cardholder-name"
            type="text"
            autocomplete="cc-name"
            bind:value={cardholderName}
            placeholder="As shown on card"
            class="field__input"
            disabled={submitting}
          />
        </div>

        <div class="field">
          <label for="card-number" class="field__label">Card number</label>
          <div class="field__input-wrap">
            <input
              id="card-number"
              bind:this={cardNumberEl}
              type="text"
              inputmode="numeric"
              autocomplete="cc-number"
              value={cardNumber}
              oninput={handleCardNumberInput}
              onblur={() => markTouched("cardNumber")}
              placeholder="1234 5678 9012 3456"
              class="field__input field__input--with-icon"
              class:field__input--error={touched.cardNumber && errors.cardNumber}
              disabled={submitting}
              maxlength="23"
              aria-invalid={touched.cardNumber && !!errors.cardNumber}
              aria-describedby={touched.cardNumber && errors.cardNumber ? "card-number-error" : undefined}
            />
            <span class="brand-icon" class:brand-icon--visible={brand !== "unknown"} aria-hidden="true">
              {#if brand === "visa"}
                <svg width="28" height="18" viewBox="0 0 28 18" fill="none"><rect width="28" height="18" rx="3" fill="#1A1F71"/><text x="14" y="12.5" text-anchor="middle" fill="#fff" font-size="7.5" font-weight="700" font-family="Arial, sans-serif" font-style="italic">VISA</text></svg>
              {:else if brand === "mastercard"}
                <svg width="28" height="18" viewBox="0 0 28 18" fill="none"><rect width="28" height="18" rx="3" fill="#F5F5F5"/><circle cx="11.5" cy="9" r="5.5" fill="#EB001B"/><circle cx="16.5" cy="9" r="5.5" fill="#F79E1B" fill-opacity="0.9"/></svg>
              {:else if brand === "verve"}
                <svg width="28" height="18" viewBox="0 0 28 18" fill="none"><rect width="28" height="18" rx="3" fill="#0A6640"/><text x="14" y="12" text-anchor="middle" fill="#fff" font-size="6.5" font-weight="700" font-family="Arial, sans-serif">VERVE</text></svg>
              {:else if brand === "amex"}
                <svg width="28" height="18" viewBox="0 0 28 18" fill="none"><rect width="28" height="18" rx="3" fill="#2E77BC"/><text x="14" y="12" text-anchor="middle" fill="#fff" font-size="6" font-weight="700" font-family="Arial, sans-serif">AMEX</text></svg>
              {/if}
            </span>
          </div>
          {#if touched.cardNumber && errors.cardNumber}
            <p id="card-number-error" class="field__error">{errors.cardNumber}</p>
          {/if}
        </div>

        <div class="field-row">
          <div class="field">
            <label for="card-expiry" class="field__label">Expiry</label>
            <input
              id="card-expiry"
              type="text"
              inputmode="numeric"
              autocomplete="cc-exp"
              value={expiry}
              oninput={handleExpiryInput}
              onblur={() => markTouched("expiry")}
              placeholder="MM / YY"
              class="field__input"
              class:field__input--error={touched.expiry && errors.expiry}
              disabled={submitting}
              maxlength="7"
              aria-invalid={touched.expiry && !!errors.expiry}
              aria-describedby={touched.expiry && errors.expiry ? "card-expiry-error" : undefined}
            />
            {#if touched.expiry && errors.expiry}
              <p id="card-expiry-error" class="field__error">{errors.expiry}</p>
            {/if}
          </div>
          <div class="field">
            <label for="card-cvv" class="field__label">CVV</label>
            <input
              id="card-cvv"
              bind:this={cvvEl}
              type="password"
              inputmode="numeric"
              autocomplete="cc-csc"
              value={cvv}
              oninput={handleCvvInput}
              onblur={() => markTouched("cvv")}
              placeholder={brand === "amex" ? "1234" : "123"}
              class="field__input"
              class:field__input--error={touched.cvv && errors.cvv}
              disabled={submitting}
              maxlength={cvvMaxLength}
              aria-invalid={touched.cvv && !!errors.cvv}
              aria-describedby={touched.cvv && errors.cvv ? "card-cvv-error" : undefined}
            />
            {#if touched.cvv && errors.cvv}
              <p id="card-cvv-error" class="field__error">{errors.cvv}</p>
            {/if}
          </div>
        </div>

        {#if error}<p class="field__error field__error--form" role="alert">{error}</p>{/if}
      </form>

      <div class="modal-actions">
        <button type="button" class="btn-secondary" onclick={close} disabled={submitting}>Cancel</button>
        <button type="submit" form="checkout-form" class="btn-primary" disabled={submitting}>
          {#if submitting}
            <span class="spinner"></span>
            Processing…
          {:else}
            <svg width="13" height="13" viewBox="0 0 13 13" fill="none" aria-hidden="true">
              <rect x="1.5" y="3.5" width="10" height="7" rx="1.2" stroke="currentColor" stroke-width="1.1"/>
              <path d="M1.5 5.5h10" stroke="currentColor" stroke-width="1.1"/>
            </svg>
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
    display: flex;
    align-items: flex-start;
    gap: 6px;
    font-size: 0.78125rem;
    color: var(--text-secondary);
    line-height: 1.5;
    margin: 0 0 0.5rem;
  }

  .modal-sub svg {
    flex-shrink: 0;
    margin-top: 2px;
    color: var(--text-muted);
  }

  .form {
    display: flex;
    flex-direction: column;
    gap: 0.875rem;
  }

  .field-row {
    display: grid;
    grid-template-columns: 1fr 1fr;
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

  .field__optional {
    font-weight: 400;
    color: var(--text-muted);
    opacity: 0.8;
  }

  .field__input-wrap {
    position: relative;
    display: flex;
    align-items: center;
  }

  .field__input {
    width: 100%;
    padding: 0.5625rem 0.75rem;
    font-family: var(--font-sans);
    font-variant-numeric: tabular-nums;
    font-size: 0.875rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    outline: none;
    box-sizing: border-box;
    transition: border-color var(--duration-fast), box-shadow var(--duration-fast);
  }

  .field__input--with-icon {
    padding-right: 2.75rem;
  }

  .field__input::placeholder { color: var(--text-muted); }
  .field__input:focus {
    border-color: var(--brand);
    box-shadow: 0 0 0 3px var(--focus-ring);
  }
  .field__input:disabled { opacity: 0.6; cursor: not-allowed; }

  .field__input--error {
    border-color: var(--error);
  }
  .field__input--error:focus {
    box-shadow: 0 0 0 3px color-mix(in oklab, var(--error) 20%, transparent);
  }

  .brand-icon {
    position: absolute;
    right: 8px;
    opacity: 0;
    transform: scale(0.9);
    transition: opacity 0.15s, transform 0.15s;
    pointer-events: none;
    display: flex;
    align-items: center;
  }

  .brand-icon--visible {
    opacity: 1;
    transform: scale(1);
  }

  .field__error {
    font-size: 0.75rem;
    color: var(--error);
    margin: 0;
  }

  .field__error--form {
    padding: 0.5rem 0.625rem;
    background: var(--error-subtle);
    border: 1px solid var(--error-border);
    border-radius: var(--radius-md);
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
    gap: 7px;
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
