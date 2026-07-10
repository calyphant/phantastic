<!-- src/lib/components/BillingProfileForm.svelte -->
<script lang="ts">
  import { onMount } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import { toast } from "$lib/stores/toast.svelte";
  import { readAccessToken, readAccountAccessToken } from "$lib/utils/auth-cookies";
  import { refreshAccountSession } from "$lib/utils/auth-session";
  import type { ApiFailure, BillingAccount, BillingAccountPatchRequest } from "$lib/api/types";

  interface Props {
    scope: "workspace" | "personal";
    workspaceId?: string;
    /** Heading shown above the form (e.g. "Workspace billing profile"). */
    title: string;
  }

  let { scope, workspaceId, title }: Props = $props();

  const api = createCalyphantApi({
    getAccessToken: () =>
      scope === "workspace" ? readAccessToken() : (readAccountAccessToken() ?? readAccessToken()),
    onUnauthorized: async () => {
      if (scope !== "workspace") {
        const result = await refreshAccountSession();
        return result.ok ? result.accessToken : null;
      }
      return null;
    },
  });

  interface ProfileForm {
    legal_name: string;
    billing_email: string;
    tax_id: string;
    vat_number: string;
    address_line1: string;
    address_line2: string;
    city: string;
    state: string;
    postal_code: string;
    country: string;
  }

  const FORM_FIELDS: (keyof ProfileForm)[] = [
    "legal_name",
    "billing_email",
    "address_line1",
    "address_line2",
    "city",
    "state",
    "postal_code",
    "country",
  ];

  const COUNTRY_PATTERN = /^[A-Za-z]{2}$/;
  // Fields required before an invoice PDF can be generated.
  const PDF_REQUIRED: (keyof ProfileForm)[] = ["legal_name", "address_line1", "country"];

  function emptyForm(): ProfileForm {
    return {
      legal_name: "",
      billing_email: "",
      tax_id: "",
      vat_number: "",
      address_line1: "",
      address_line2: "",
      city: "",
      state: "",
      postal_code: "",
      country: "",
    };
  }

  let form = $state<ProfileForm>(emptyForm());
  let loaded = $state<ProfileForm | null>(null);
  let isBusiness = $state(false);
  let loading = $state(true);
  let loadingError = $state("");
  let readOnly = $state(false);
  let saving = $state(false);
  let saveError = $state("");
  let fieldErrors = $state<Record<string, string>>({});

  const missingPdfFields = $derived(
    PDF_REQUIRED.filter((f) => !form[f].trim()).map((f) =>
      f === "legal_name" ? "legal name" : f === "address_line1" ? "address" : "country"
    )
  );

  function accountToForm(a: BillingAccount): ProfileForm {
    return {
      legal_name: a.legal_name ?? "",
      billing_email: a.billing_email ?? "",
      tax_id: a.tax_id ?? "",
      vat_number: a.vat_number ?? "",
      address_line1: a.address_line1 ?? "",
      address_line2: a.address_line2 ?? "",
      city: a.city ?? "",
      state: a.state ?? "",
      postal_code: a.postal_code ?? "",
      country: a.country ?? "",
    };
  }

  async function load() {
    loading = true;
    loadingError = "";
    readOnly = false;
    try {
      const result =
        scope === "workspace"
          ? await api.platform.billing.getWorkspaceBillingAccount(workspaceId ?? "")
          : await api.platform.billing.getPersonalBillingAccount();

      if (result.ok) {
        const f = accountToForm(result.data);
        form = f;
        loaded = f;
        isBusiness = Boolean(result.data.tax_id || result.data.vat_number);
        return;
      }

      const cls = api.platform.billing.classifyBillingFailure(result);
      if (cls === "billing_account_not_found") {
        // No profile yet — show an empty, editable form (not an error state).
        form = emptyForm();
        loaded = emptyForm();
        isBusiness = false;
        return;
      }
      if (scope === "workspace" && cls === "not_found") {
        // Non-admin / non-member: the route 404s, so degrade to read-only.
        readOnly = true;
        form = emptyForm();
        loaded = emptyForm();
        return;
      }
      loadingError = result.error.error ?? "Couldn't load the billing profile.";
    } catch {
      loadingError = "Couldn't reach the server. Check your connection and try again.";
    } finally {
      loading = false;
    }
  }

  function validate(): Record<string, string> {
    const e: Record<string, string> = {};
    if (form.legal_name.length > 255) e.legal_name = "Max 255 characters.";
    if (form.billing_email.length > 255) e.billing_email = "Max 255 characters.";
    if (form.tax_id.length > 64) e.tax_id = "Max 64 characters.";
    if (form.vat_number.length > 64) e.vat_number = "Max 64 characters.";
    if (form.address_line1.length > 255) e.address_line1 = "Max 255 characters.";
    if (form.address_line2.length > 255) e.address_line2 = "Max 255 characters.";
    if (form.city.length > 120) e.city = "Max 120 characters.";
    if (form.state.length > 120) e.state = "Max 120 characters.";
    if (form.postal_code.length > 32) e.postal_code = "Max 32 characters.";
    if (form.country && !COUNTRY_PATTERN.test(form.country)) {
      e.country = "Use a 2-letter country code (e.g. US).";
    }
    return e;
  }

  function buildBody(): BillingAccountPatchRequest {
    const body: BillingAccountPatchRequest = {};
    for (const f of FORM_FIELDS) {
      if (form[f] !== loaded?.[f]) body[f] = form[f];
    }
    if (isBusiness) {
      if (form.tax_id !== loaded?.tax_id) body.tax_id = form.tax_id;
      if (form.vat_number !== loaded?.vat_number) body.vat_number = form.vat_number;
    } else {
      // Clear tax fields server-side if they were previously set.
      if ((loaded?.tax_id ?? "") !== "") body.tax_id = "";
      if ((loaded?.vat_number ?? "") !== "") body.vat_number = "";
    }
    return body;
  }

  function mapFieldErrors(failure: ApiFailure) {
    const detail = failure.error.detail;
    if (Array.isArray(detail)) {
      for (const entry of detail) {
        const loc = Array.isArray((entry as { loc?: unknown }).loc)
          ? (entry as { loc: unknown[] }).loc
          : [];
        const field = String(loc[loc.length - 1] ?? "");
        const msg = (entry as { msg?: string }).msg ?? "Invalid value.";
        if (field in emptyForm()) fieldErrors = { ...fieldErrors, [field]: msg };
      }
    } else {
      saveError = failure.error.error ?? "Please check the submitted fields.";
    }
  }

  async function submit() {
    if (readOnly || saving) return;
    const v = validate();
    if (Object.keys(v).length > 0) {
      fieldErrors = v;
      return;
    }
    saving = true;
    saveError = "";
    fieldErrors = {};
    try {
      const body = buildBody();
      const result =
        scope === "workspace"
          ? await api.platform.billing.updateWorkspaceBillingAccount(workspaceId ?? "", body)
          : await api.platform.billing.updatePersonalBillingAccount(body);

      if (!result.ok) {
        const cls = api.platform.billing.classifyBillingFailure(result);
        if (cls === "validation") {
          mapFieldErrors(result);
          return;
        }
        if (scope === "workspace" && cls === "not_found") {
          readOnly = true;
          return;
        }
        if (cls === "rate_limited") {
          toast.error("Too many attempts", "Please wait before trying again.");
          return;
        }
        saveError = result.error.error ?? "Couldn't save the billing profile.";
        toast.error("Couldn't save", saveError);
        return;
      }

      const f = accountToForm(result.data);
      form = f;
      loaded = f;
      isBusiness = Boolean(result.data.tax_id || result.data.vat_number);
      toast.success("Billing profile saved");
    } catch {
      saveError = "Couldn't reach the server. Check your connection and try again.";
    } finally {
      saving = false;
    }
  }

  onMount(load);
</script>

<div class="profile-form">
  <h2 class="profile-form__title">{title}</h2>
  <p class="profile-form__sub">
    {#if scope === "workspace"}
      Legal and tax details printed on this workspace's invoices.
    {:else}
      Legal and tax details printed on invoices for purchases billed to your account.
    {/if}
  </p>

  {#if loading}
    <div class="profile-form__skeleton">
      <div class="skeleton skeleton--line"></div>
      <div class="skeleton skeleton--line"></div>
      <div class="skeleton skeleton--line short"></div>
    </div>
  {:else if loadingError}
    <div class="profile-form__error">
      <p>{loadingError}</p>
      <button type="button" class="btn-outline-sm" onclick={load}>Retry</button>
    </div>
  {:else}
    {#if readOnly}
      <div class="profile-form__notice">
        Only workspace owners and admins can edit the billing profile.
      </div>
    {/if}

    {#if missingPdfFields.length > 0}
      <div class="profile-form__notice profile-form__notice--warn">
        Add your <strong>{missingPdfFields.join(", ")}</strong> to enable invoice PDF downloads.
      </div>
    {/if}

    <form
      class="form"
      onsubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div class="field">
        <label for="legal_name" class="field__label">Legal name</label>
        <input
          id="legal_name"
          type="text"
          bind:value={form.legal_name}
          class="field__input"
          class:field__input--error={fieldErrors.legal_name}
          disabled={readOnly || saving}
          maxlength="255"
          aria-invalid={!!fieldErrors.legal_name}
        />
        {#if fieldErrors.legal_name}<p class="field__error">{fieldErrors.legal_name}</p>{/if}
      </div>

      <div class="field">
        <label for="billing_email" class="field__label"
          >Billing email <span class="field__optional">optional</span></label
        >
        <input
          id="billing_email"
          type="email"
          bind:value={form.billing_email}
          class="field__input"
          class:field__input--error={fieldErrors.billing_email}
          disabled={readOnly || saving}
          maxlength="255"
          aria-invalid={!!fieldErrors.billing_email}
        />
        {#if fieldErrors.billing_email}<p class="field__error">{fieldErrors.billing_email}</p>{/if}
      </div>

      <div class="field">
        <label for="address_line1" class="field__label">Address line 1</label>
        <input
          id="address_line1"
          type="text"
          autocomplete="address-line1"
          bind:value={form.address_line1}
          class="field__input"
          class:field__input--error={fieldErrors.address_line1}
          disabled={readOnly || saving}
          maxlength="255"
          aria-invalid={!!fieldErrors.address_line1}
        />
        {#if fieldErrors.address_line1}<p class="field__error">{fieldErrors.address_line1}</p>{/if}
      </div>

      <div class="field">
        <label for="address_line2" class="field__label"
          >Address line 2 <span class="field__optional">optional</span></label
        >
        <input
          id="address_line2"
          type="text"
          autocomplete="address-line2"
          bind:value={form.address_line2}
          class="field__input"
          class:field__input--error={fieldErrors.address_line2}
          disabled={readOnly || saving}
          maxlength="255"
          aria-invalid={!!fieldErrors.address_line2}
        />
        {#if fieldErrors.address_line2}<p class="field__error">{fieldErrors.address_line2}</p>{/if}
      </div>

      <div class="field-row">
        <div class="field">
          <label for="city" class="field__label">City</label>
          <input
            id="city"
            type="text"
            autocomplete="address-level2"
            bind:value={form.city}
            class="field__input"
            class:field__input--error={fieldErrors.city}
            disabled={readOnly || saving}
            maxlength="120"
            aria-invalid={!!fieldErrors.city}
          />
          {#if fieldErrors.city}<p class="field__error">{fieldErrors.city}</p>{/if}
        </div>
        <div class="field">
          <label for="state" class="field__label">State / Region</label>
          <input
            id="state"
            type="text"
            autocomplete="address-level1"
            bind:value={form.state}
            class="field__input"
            class:field__input--error={fieldErrors.state}
            disabled={readOnly || saving}
            maxlength="120"
            aria-invalid={!!fieldErrors.state}
          />
          {#if fieldErrors.state}<p class="field__error">{fieldErrors.state}</p>{/if}
        </div>
      </div>

      <div class="field-row">
        <div class="field">
          <label for="country" class="field__label">Country</label>
          <input
            id="country"
            type="text"
            autocomplete="country-name"
            bind:value={form.country}
            oninput={(e) =>
              (form.country = (e.currentTarget as HTMLInputElement).value
                .slice(0, 2)
                .toUpperCase())}
            class="field__input field__input--country"
            class:field__input--error={fieldErrors.country}
            disabled={readOnly || saving}
            maxlength="2"
            aria-invalid={!!fieldErrors.country}
          />
          {#if fieldErrors.country}<p class="field__error">{fieldErrors.country}</p>{/if}
        </div>
        <div class="field">
          <label for="postal_code" class="field__label">Postal code</label>
          <input
            id="postal_code"
            type="text"
            autocomplete="postal-code"
            bind:value={form.postal_code}
            class="field__input"
            class:field__input--error={fieldErrors.postal_code}
            disabled={readOnly || saving}
            maxlength="32"
            aria-invalid={!!fieldErrors.postal_code}
          />
          {#if fieldErrors.postal_code}<p class="field__error">{fieldErrors.postal_code}</p>{/if}
        </div>
      </div>

      <div class="business-toggle">
        <label class="business-toggle__label">
          <input type="checkbox" bind:checked={isBusiness} disabled={readOnly || saving} />
          <span>I'm a business (add tax ID &amp; VAT number)</span>
        </label>
      </div>

      {#if isBusiness}
        <div class="field-row">
          <div class="field">
            <label for="tax_id" class="field__label"
              >Tax ID <span class="field__optional">optional</span></label
            >
            <input
              id="tax_id"
              type="text"
              bind:value={form.tax_id}
              class="field__input"
              class:field__input--error={fieldErrors.tax_id}
              disabled={readOnly || saving}
              maxlength="64"
              aria-invalid={!!fieldErrors.tax_id}
            />
            {#if fieldErrors.tax_id}<p class="field__error">{fieldErrors.tax_id}</p>{/if}
          </div>
          <div class="field">
            <label for="vat_number" class="field__label"
              >VAT number <span class="field__optional">optional</span></label
            >
            <input
              id="vat_number"
              type="text"
              bind:value={form.vat_number}
              class="field__input"
              class:field__input--error={fieldErrors.vat_number}
              disabled={readOnly || saving}
              maxlength="64"
              aria-invalid={!!fieldErrors.vat_number}
            />
            {#if fieldErrors.vat_number}<p class="field__error">{fieldErrors.vat_number}</p>{/if}
          </div>
        </div>
      {/if}

      {#if saveError}<p class="field__error field__error--form" role="alert">{saveError}</p>{/if}

      {#if !readOnly}
        <div class="profile-form__actions">
          <button type="submit" class="btn-primary" disabled={saving}>
            {#if saving}
              <span class="spinner"></span>
              Saving…
            {:else}
              Save billing profile
            {/if}
          </button>
        </div>
      {/if}
    </form>
  {/if}
</div>

<style>
  .profile-form {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    padding: 1.5rem;
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  .profile-form__title {
    font-size: 1.125rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
  }

  .profile-form__sub {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.5;
  }

  .profile-form__skeleton {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .skeleton {
    height: 38px;
    border-radius: var(--radius-md);
    background: linear-gradient(
      90deg,
      var(--surface-subtle) 25%,
      var(--border) 50%,
      var(--surface-subtle) 75%
    );
    background-size: 200% 100%;
    animation: shimmer 1.5s ease-in-out infinite;
  }
  .skeleton--line {
    height: 14px;
    width: 100%;
  }
  .skeleton--line.short {
    width: 60%;
  }

  @keyframes shimmer {
    0% {
      background-position: 200% 0;
    }
    100% {
      background-position: -200% 0;
    }
  }

  .profile-form__error {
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
  .profile-form__error p {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
  }

  .profile-form__notice {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    padding: 0.75rem 1rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    line-height: 1.5;
  }
  .profile-form__notice--warn {
    background: color-mix(in oklab, var(--warning) 10%, transparent);
    border-color: color-mix(in oklab, var(--warning) 30%, transparent);
    color: var(--text-primary);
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

  .business-toggle {
    border-top: 1px solid var(--border);
    padding-top: 0.875rem;
  }

  .business-toggle__label {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.8125rem;
    color: var(--text-secondary);
    cursor: pointer;
  }
  .business-toggle__label input {
    width: 16px;
    height: 16px;
    accent-color: var(--brand);
  }

  .profile-form__actions {
    display: flex;
    justify-content: flex-end;
  }

  .btn-primary {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    padding: 0.625rem 1.25rem;
    font-size: 0.875rem;
    font-weight: 600;
    border-radius: var(--radius-md);
    cursor: pointer;
    font-family: var(--font-sans);
    border: none;
    background: var(--brand);
    color: #fff;
    transition:
      background 0.15s,
      opacity 0.15s;
  }
  .btn-primary:hover:not(:disabled) {
    background: var(--brand-hover);
  }
  .btn-primary:disabled {
    opacity: 0.65;
    cursor: not-allowed;
  }

  .btn-outline-sm {
    padding: 0.4rem 0.75rem;
    font-size: 0.8125rem;
    font-weight: 600;
    border-radius: var(--radius-md);
    cursor: pointer;
    font-family: var(--font-sans);
    background: var(--surface);
    border: 1px solid var(--border);
    color: var(--text-secondary);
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
