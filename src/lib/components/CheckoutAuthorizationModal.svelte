<!-- src/lib/components/CheckoutAuthorizationModal.svelte -->
<script lang="ts">
  import type {
    ApiFailure,
    ApiResult,
    BillingAvsAddress,
    BillingCheckoutAuthorizeRequest,
    BillingCheckoutResponse,
    BillingPendingAuthorization,
  } from "$lib/api/types";

  interface Props {
    open: boolean;
    kind: BillingPendingAuthorization;
    title: string;
    onSubmit: (
      body: BillingCheckoutAuthorizeRequest
    ) => Promise<ApiResult<BillingCheckoutResponse>>;
    onResolved: (response: BillingCheckoutResponse) => void;
    onFailure: (failure: ApiFailure) => void;
    onClose: () => void;
  }

  let { open, kind, title, onSubmit, onResolved, onFailure, onClose }: Props = $props();

  // Persisted across steps so a PIN→OTP chain keeps the address already entered.
  let pin = $state("");
  let otp = $state("");
  let avs = $state<BillingAvsAddress>({
    line1: "",
    line2: "",
    city: "",
    state: "",
    country: "",
    postal_code: "",
  });
  let submitting = $state(false);
  let error = $state("");
  let touched = $state<Record<string, boolean>>({});

  const KIND_LABELS: Record<BillingPendingAuthorization, string> = {
    pin: "Card PIN",
    otp: "One-time code",
    avs: "Billing address",
  };

  const KIND_PROMPTS: Record<BillingPendingAuthorization, string> = {
    pin: "Your bank requires a card PIN to authorize this payment.",
    otp: "Enter the one-time code sent to your phone or email by your bank.",
    avs: "Enter your billing address to verify this card with your bank.",
  };

  const KIND_MAX: Record<BillingPendingAuthorization, number> = {
    pin: 12,
    otp: 8,
    avs: 0,
  };

  const COUNTRY_PATTERN = /^[A-Za-z]{2}$/;

  function markTouched(field: string) {
    touched = { ...touched, [field]: true };
  }

  function fieldErrors(): Record<string, string> {
    const errs: Record<string, string> = {};
    if (kind === "pin") {
      if (!pin.trim()) errs.pin = "Required.";
      else if (pin.length < 4 || pin.length > 12) errs.pin = "Must be 4–12 characters.";
    } else if (kind === "otp") {
      if (!otp.trim()) errs.otp = "Required.";
      else if (otp.length < 4 || otp.length > 8) errs.otp = "Must be 4–8 characters.";
    } else {
      if (!avs.line1.trim()) errs.line1 = "Required.";
      else if (avs.line1.length > 255) errs.line1 = "Too long.";
      if (avs.line2 && avs.line2.length > 255) errs.line2 = "Too long.";
      if (!avs.city.trim()) errs.city = "Required.";
      else if (avs.city.length > 120) errs.city = "Too long.";
      if (!avs.state.trim()) errs.state = "Required.";
      else if (avs.state.length > 120) errs.state = "Too long.";
      if (!avs.country.trim()) errs.country = "Enter a 2-letter country code.";
      else if (!COUNTRY_PATTERN.test(avs.country)) errs.country = "Use a 2-letter code (e.g. US).";
      if (!avs.postal_code.trim()) errs.postal_code = "Required.";
      else if (avs.postal_code.length > 32) errs.postal_code = "Too long.";
    }
    return errs;
  }

  const errors = $derived(fieldErrors());
  const isValid = $derived(Object.keys(errors).length === 0);

  function buildBody(): BillingCheckoutAuthorizeRequest {
    if (kind === "pin") return { kind, pin: pin.trim() };
    if (kind === "otp") return { kind, otp_code: otp.trim() };
    const address: BillingAvsAddress = {
      line1: avs.line1.trim(),
      line2: avs.line2 ? avs.line2.trim() : undefined,
      city: avs.city.trim(),
      state: avs.state.trim(),
      country: avs.country.trim().toUpperCase(),
      postal_code: avs.postal_code.trim(),
    };
    return { kind, avs_address: address };
  }

  function reset() {
    pin = "";
    otp = "";
    avs = { line1: "", line2: "", city: "", state: "", country: "", postal_code: "" };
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
    touched = {
      pin: true,
      otp: true,
      line1: true,
      city: true,
      state: true,
      country: true,
      postal_code: true,
    };
    if (!isValid) return;

    error = "";
    submitting = true;
    try {
      const result = await onSubmit(buildBody());
      if (!result.ok) {
        submitting = false;
        onFailure(result);
        return;
      }
      const response = result.data;
      // PIN commonly chains into a fresh OTP challenge — keep prompting.
      if (response.pending_authorization) {
        submitting = false;
        error = "";
        kind = response.pending_authorization;
        return;
      }
      reset();
      onResolved(response);
    } catch {
      submitting = false;
      error = "Network error. Check your connection.";
    }
  }

  function handleFormSubmit(e: SubmitEvent) {
    e.preventDefault();
    submit();
  }

  function handleNumericInput(e: Event, max: number) {
    const target = e.currentTarget as HTMLInputElement;
    target.value = target.value.replace(/\D/g, "").slice(0, max);
    if (target === pinEl) pin = target.value;
    else if (target === otpEl) otp = target.value;
  }

  function handleCountryInput(e: Event) {
    const target = e.currentTarget as HTMLInputElement;
    avs.country = target.value.slice(0, 2);
  }

  let pinEl = $state<HTMLInputElement | null>(null);
  let otpEl = $state<HTMLInputElement | null>(null);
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
      aria-labelledby="authz-modal-title"
      tabindex="-1"
      onclick={(e) => e.stopPropagation()}
      onkeydown={(e) => e.stopPropagation()}
    >
      <h2 id="authz-modal-title" class="modal-title">{title}</h2>
      <p class="modal-sub">{KIND_PROMPTS[kind]}</p>

      <form id="authz-form" class="form" onsubmit={handleFormSubmit}>
        {#if kind === "pin"}
          <div class="field">
            <label for="authz-pin" class="field__label">{KIND_LABELS.pin}</label>
            <input
              id="authz-pin"
              bind:this={pinEl}
              type="password"
              inputmode="numeric"
              autocomplete="off"
              value={pin}
              oninput={(e) => handleNumericInput(e, KIND_MAX.pin)}
              onblur={() => markTouched("pin")}
              placeholder="••••"
              class="field__input"
              class:field__input--error={touched.pin && errors.pin}
              disabled={submitting}
              maxlength={KIND_MAX.pin}
              aria-invalid={touched.pin && !!errors.pin}
            />
            {#if touched.pin && errors.pin}
              <p class="field__error">{errors.pin}</p>
            {/if}
          </div>
        {:else if kind === "otp"}
          <div class="field">
            <label for="authz-otp" class="field__label">{KIND_LABELS.otp}</label>
            <input
              id="authz-otp"
              bind:this={otpEl}
              type="text"
              inputmode="numeric"
              autocomplete="one-time-code"
              value={otp}
              oninput={(e) => handleNumericInput(e, KIND_MAX.otp)}
              onblur={() => markTouched("otp")}
              placeholder="123456"
              class="field__input"
              class:field__input--error={touched.otp && errors.otp}
              disabled={submitting}
              maxlength={KIND_MAX.otp}
              aria-invalid={touched.otp && !!errors.otp}
            />
            {#if touched.otp && errors.otp}
              <p class="field__error">{errors.otp}</p>
            {/if}
          </div>
        {:else}
          <div class="field">
            <label for="authz-line1" class="field__label">Address line 1</label>
            <input
              id="authz-line1"
              type="text"
              autocomplete="address-line1"
              bind:value={avs.line1}
              onblur={() => markTouched("line1")}
              placeholder="Street address"
              class="field__input"
              class:field__input--error={touched.line1 && errors.line1}
              disabled={submitting}
              maxlength="255"
              aria-invalid={touched.line1 && !!errors.line1}
            />
            {#if touched.line1 && errors.line1}
              <p class="field__error">{errors.line1}</p>
            {/if}
          </div>
          <div class="field">
            <label for="authz-line2" class="field__label"
              >Address line 2 <span class="field__optional">optional</span></label
            >
            <input
              id="authz-line2"
              type="text"
              autocomplete="address-line2"
              bind:value={avs.line2}
              placeholder="Apartment, suite, etc."
              class="field__input"
              disabled={submitting}
              maxlength="255"
            />
          </div>
          <div class="field-row">
            <div class="field">
              <label for="authz-city" class="field__label">City</label>
              <input
                id="authz-city"
                type="text"
                autocomplete="address-level2"
                bind:value={avs.city}
                onblur={() => markTouched("city")}
                class="field__input"
                class:field__input--error={touched.city && errors.city}
                disabled={submitting}
                maxlength="120"
                aria-invalid={touched.city && !!errors.city}
              />
              {#if touched.city && errors.city}
                <p class="field__error">{errors.city}</p>
              {/if}
            </div>
            <div class="field">
              <label for="authz-state" class="field__label">State / Region</label>
              <input
                id="authz-state"
                type="text"
                autocomplete="address-level1"
                bind:value={avs.state}
                onblur={() => markTouched("state")}
                class="field__input"
                class:field__input--error={touched.state && errors.state}
                disabled={submitting}
                maxlength="120"
                aria-invalid={touched.state && !!errors.state}
              />
              {#if touched.state && errors.state}
                <p class="field__error">{errors.state}</p>
              {/if}
            </div>
          </div>
          <div class="field-row">
            <div class="field">
              <label for="authz-country" class="field__label">Country</label>
              <input
                id="authz-country"
                type="text"
                autocomplete="country-name"
                value={avs.country}
                oninput={handleCountryInput}
                onblur={() => markTouched("country")}
                placeholder="US"
                class="field__input field__input--country"
                class:field__input--error={touched.country && errors.country}
                disabled={submitting}
                maxlength="2"
                aria-invalid={touched.country && !!errors.country}
              />
              {#if touched.country && errors.country}
                <p class="field__error">{errors.country}</p>
              {/if}
            </div>
            <div class="field">
              <label for="authz-postal" class="field__label">Postal code</label>
              <input
                id="authz-postal"
                type="text"
                autocomplete="postal-code"
                bind:value={avs.postal_code}
                onblur={() => markTouched("postal_code")}
                class="field__input"
                class:field__input--error={touched.postal_code && errors.postal_code}
                disabled={submitting}
                maxlength="32"
                aria-invalid={touched.postal_code && !!errors.postal_code}
              />
              {#if touched.postal_code && errors.postal_code}
                <p class="field__error">{errors.postal_code}</p>
              {/if}
            </div>
          </div>
        {/if}

        {#if error}<p class="field__error field__error--form" role="alert">{error}</p>{/if}
      </form>

      <div class="modal-actions">
        <button type="button" class="btn-secondary" onclick={close} disabled={submitting}
          >Cancel</button
        >
        <button type="submit" form="authz-form" class="btn-primary" disabled={submitting}>
          {#if submitting}
            <span class="spinner"></span>
            Authorizing…
          {:else}
            {kind === "avs" ? "Verify address" : "Authorize"}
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
    from {
      opacity: 0;
      transform: scale(0.96) translateY(8px);
    }
    to {
      opacity: 1;
      transform: scale(1) translateY(0);
    }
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
    transition:
      border-color var(--duration-fast),
      box-shadow var(--duration-fast);
  }

  .field__input--country {
    text-transform: uppercase;
  }

  .field__input::placeholder {
    color: var(--text-muted);
  }
  .field__input:focus {
    border-color: var(--brand);
    box-shadow: 0 0 0 3px var(--focus-ring);
  }
  .field__input:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  .field__input--error {
    border-color: var(--error);
  }
  .field__input--error:focus {
    box-shadow: 0 0 0 3px color-mix(in oklab, var(--error) 20%, transparent);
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

  .btn-primary,
  .btn-secondary {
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
    transition:
      background 0.15s,
      opacity 0.15s;
  }

  .btn-primary {
    background: var(--brand);
    color: #fff;
  }
  .btn-primary:hover:not(:disabled) {
    background: var(--brand-hover);
  }
  .btn-primary:disabled {
    opacity: 0.65;
    cursor: not-allowed;
  }

  .btn-secondary {
    background: var(--surface-subtle);
    color: var(--text-secondary);
    border: 1px solid var(--border);
  }
  .btn-secondary:hover:not(:disabled) {
    border-color: var(--border-strong);
  }
  .btn-secondary:disabled {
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
</style>
