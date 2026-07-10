<!-- src/routes/(auth)/register/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { createCalyphantApi } from "$lib/api";
  import EmailInput from "$lib/components/ui/EmailInput.svelte";
  import PasswordInput from "$lib/components/ui/PasswordInput.svelte";
  import PasswordGenerator from "$lib/components/ui/PasswordGenerator.svelte";
  import { toast } from "$lib/stores/toast.svelte";

  const api = createCalyphantApi();

  // Display-only: shapes the headline/CTA copy. Not sent to the backend —
  // AuthRegisterRequest has no plan field.
  const plan = $derived($page.url.searchParams.get("plan") ?? null);

  let name = $state("");
  let email = $state("");
  let password = $state("");
  let loading = $state(false);
  let done = $state(false); // Show "check inbox" state
  let errors = $state({ name: "", email: "", password: "", form: "" });

  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  const pwdValid = $derived({
    length: password.length >= 8,
    lowercase: /[a-z]/.test(password),
    uppercase: /[A-Z]/.test(password),
    number: /[0-9]/.test(password),
    symbol: /[!@#$%^&*()_+\-=[\]{}|;':",.<>?]/.test(password),
  });

  const isStrongPassword = $derived(Object.values(pwdValid).every(Boolean));

  const REGISTER_FAILURE_MESSAGES: Record<string, string> = {
    validation: "Check your details and try again.",
    rate_limited: "Too many attempts. Wait a bit before trying again.",
    temporarily_unavailable: "We're having trouble on our end. Try again in a moment.",
  };

  function validate(): boolean {
    const e = { name: "", email: "", password: "", form: "" };
    let ok = true;

    if (!name.trim()) {
      e.name = "What should we call you?";
      ok = false;
    } else if (name.trim().length > 120) {
      e.name = "Name must be at most 120 characters.";
      ok = false;
    }

    if (!email.trim()) {
      e.email = "We need your email to create your account.";
      ok = false;
    } else if (!EMAIL_RE.test(email.trim())) {
      e.email = "That doesn't look like a valid email.";
      ok = false;
    }

    if (!password) {
      e.password = "Pick a password to protect your account.";
      ok = false;
    } else if (!isStrongPassword) {
      e.password = "Password needs to be stronger — check the requirements below.";
      ok = false;
    }

    errors = e;
    return ok;
  }

  async function handleSubmit(e: SubmitEvent) {
    e.preventDefault();
    if (!validate()) return;

    loading = true;
    try {
      const result = await api.iam.auth.register({
        full_name: name.trim(),
        email: email.trim(),
        password,
      });

      if (!result.ok) {
        const failureType = api.iam.auth.classifyRegisterFailure(result);
        errors.form =
          REGISTER_FAILURE_MESSAGES[failureType] ??
          result.error.error ??
          "Something went wrong. Try again.";
        toast.error("Registration failed", errors.form);
        return;
      }

      // Registration is anti-enumeration: this response is identical whether
      // the email is new or already has an account, so we can't and shouldn't
      // branch on it — always show the generic "check inbox" state.
      done = true;
      toast.success("Almost there", "Check your inbox for a verification link.");
    } catch {
      errors.form = "Couldn't reach the server. Check your connection and try again.";
    } finally {
      loading = false;
    }
  }

  function applyGeneratedPassword(pwd: string) {
    password = pwd;
  }
</script>

<svelte:head>
  <title>Create account — Calyphant</title>
</svelte:head>

{#if done}
  <!-- ─── Check inbox state ─── -->
  <div class="card card--state">
    <div class="icon-circle icon-circle--blue">
      <svg
        width="26"
        height="26"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
      >
        <rect x="2" y="4" width="20" height="16" rx="2" />
        <path d="m2 7 10 7 10-7" />
      </svg>
    </div>
    <h1 class="state__title">Check your inbox</h1>
    <p class="state__body">
      If <strong class="em">{email}</strong> isn't already in use, we've sent a verification link. Click
      it to activate your account — it's good for 24 hours.
    </p>
    <div class="state__tips">
      <p>No email?</p>
      <ul>
        <li>Check your spam or junk folder</li>
        <li>Make sure you used the right email</li>
        <li>Wait a minute and try again</li>
      </ul>
    </div>
    <a href="/resend-verification?email={encodeURIComponent(email)}" class="btn-ghost-small">
      Resend verification email
    </a>
    <a href="/login" class="btn-ghost">Back to sign in</a>
  </div>
{:else}
  <!-- ─── Registration form ─── -->
  <div class="card">
    <div class="card__head">
      <h1 class="card__title">
        {plan ? `Start your ${plan} plan` : "Create your account"}
      </h1>
      <p class="card__sub">
        {plan
          ? "A few details and you're in."
          : "Free forever on the starter plan. No credit card needed."}
      </p>
    </div>

    {#if plan}
      <div class="plan-badge">
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          ><path
            d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"
          /></svg
        >
        {plan.charAt(0).toUpperCase() + plan.slice(1)} plan selected
      </div>
    {/if}

    <form onsubmit={handleSubmit} class="form" novalidate>
      {#if errors.form}
        <div class="form__error" role="alert">{errors.form}</div>
      {/if}

      <!-- Name -->
      <div class="field">
        <label for="full_name" class="field__label">Full name</label>
        <div class="field__wrap" class:errored={!!errors.name}>
          <span class="field__icon">
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              ><circle cx="12" cy="7" r="4" /><path d="M5.5 21a8.38 8.38 0 0 1 13 0" /></svg
            >
          </span>
          <input
            id="full_name"
            name="full_name"
            type="text"
            autocomplete="name"
            placeholder="Jane Doe"
            bind:value={name}
            class="field__input"
          />
        </div>
        {#if errors.name}<p class="field__error">{errors.name}</p>{/if}
      </div>

      <EmailInput bind:value={email} error={errors.email} />

      <div class="pw-field">
        <PasswordInput bind:value={password} error={errors.password} showStrength={true} />
        <PasswordGenerator onapply={applyGeneratedPassword} />
      </div>

      <button type="submit" class="btn-primary" disabled={loading}>
        {#if loading}
          <span class="spinner"></span>
          Creating your account…
        {:else}
          Create account
          {#if plan}
            · {plan.charAt(0).toUpperCase() + plan.slice(1)} plan
          {/if}
        {/if}
      </button>

      <p class="legal">
        By signing up you agree to our
        <a href="/terms">Terms of Service</a> and
        <a href="/privacy">Privacy Policy</a>.
      </p>
    </form>

    <p class="card__switch">
      Already have an account?
      <a href="/login">Sign in</a>
    </p>
  </div>
{/if}

<style>
  .card {
    width: 100%;
    max-width: 440px;
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: 16px;
    padding: 2.25rem 2rem;
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
    box-shadow:
      0 0 0 1px rgba(59, 130, 246, 0.06),
      0 20px 60px rgba(0, 0, 0, 0.35),
      0 4px 12px rgba(0, 0, 0, 0.2);
    animation: card-in 0.32s cubic-bezier(0.16, 1, 0.3, 1) both;
  }
  .card--state {
    align-items: center;
    text-align: center;
    max-width: 400px;
  }

  @keyframes card-in {
    from {
      opacity: 0;
      transform: translateY(16px) scale(0.98);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  .card__head {
    text-align: center;
  }
  .card__title {
    font-family: var(--font-display);
    font-size: 1.5625rem;
    font-weight: 700;
    letter-spacing: -0.03em;
    margin: 0 0 0.3rem;
    color: var(--color-text-primary);
    line-height: 1.15;
  }
  .card__sub {
    font-size: 0.875rem;
    color: var(--color-text-secondary);
    margin: 0;
    line-height: 1.5;
  }

  /* Check-inbox / state view (matches forgot-password & resend-verification) */
  .icon-circle {
    width: 60px;
    height: 60px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    border: 1px solid;
    flex-shrink: 0;
  }
  .icon-circle--blue {
    background: rgba(59, 130, 246, 0.1);
    border-color: rgba(59, 130, 246, 0.2);
    color: #60a5fa;
  }
  .state__title {
    font-family: var(--font-display);
    font-size: 1.5rem;
    font-weight: 700;
    letter-spacing: -0.025em;
    color: var(--color-text-primary);
    margin: 0;
  }
  .state__body {
    font-size: 0.875rem;
    color: var(--color-text-secondary);
    margin: 0;
    line-height: 1.6;
  }
  .em {
    color: var(--color-text-primary);
    font-style: normal;
    font-weight: 600;
  }
  .state__tips {
    background: var(--color-surface-raised);
    border: 1px solid var(--color-border);
    border-radius: 8px;
    padding: 0.875rem 1rem;
    text-align: left;
    width: 100%;
    font-size: 0.8125rem;
    color: var(--color-text-secondary);
  }
  .state__tips p {
    margin: 0 0 0.5rem;
    font-weight: 500;
    color: var(--color-text-primary);
  }
  .state__tips ul {
    margin: 0;
    padding-left: 1.125rem;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .state__tips li {
    line-height: 1.4;
  }

  .btn-ghost-small {
    background: none;
    border: none;
    cursor: pointer;
    font-size: 0.8125rem;
    color: var(--color-accent);
    font-weight: 500;
    padding: 0;
    text-decoration: none;
    transition: color 0.15s;
    font-family: var(--font-body);
  }
  .btn-ghost-small:hover {
    color: var(--color-accent-hover);
  }

  .btn-ghost {
    font-size: 0.8125rem;
    color: var(--color-text-secondary);
    text-decoration: none;
    transition: color 0.15s;
  }
  .btn-ghost:hover {
    color: var(--color-text-primary);
  }

  /* Plan badge */
  .plan-badge {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 0.5rem 0.875rem;
    border-radius: 9999px;
    background: rgba(59, 130, 246, 0.08);
    border: 1px solid rgba(59, 130, 246, 0.2);
    color: #60a5fa;
    font-size: 0.8125rem;
    font-weight: 600;
    align-self: center;
    letter-spacing: 0.01em;
  }

  .form {
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  .form__error {
    padding: 0.7rem 0.875rem;
    background: rgba(239, 68, 68, 0.08);
    border: 1px solid rgba(239, 68, 68, 0.25);
    border-radius: 8px;
    font-size: 0.8125rem;
    color: #f87171;
  }

  /* Inline name field (matches EmailInput style) */
  .field {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .field__label {
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--color-text-secondary);
    letter-spacing: 0.01em;
  }
  .field__wrap {
    display: flex;
    align-items: center;
    border-radius: 8px;
    border: 1.5px solid var(--color-border);
    background: var(--color-input-bg);
    transition:
      border-color 0.18s ease,
      box-shadow 0.18s ease;
    overflow: hidden;
  }
  .field__wrap:focus-within {
    border-color: #3b82f6;
    box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.12);
  }
  .field__wrap.errored {
    border-color: #ef4444;
  }
  .field__icon {
    display: flex;
    align-items: center;
    padding: 0 10px 0 12px;
    color: var(--color-text-muted);
    flex-shrink: 0;
  }
  .field__input {
    flex: 1;
    padding: 0.6875rem 0.875rem 0.6875rem 0;
    font-size: 0.875rem;
    font-family: var(--font-body);
    background: transparent;
    border: none;
    outline: none;
    color: var(--color-text-primary);
    width: 100%;
  }
  .field__input::placeholder {
    color: var(--color-text-muted);
  }
  .field__error {
    font-size: 0.75rem;
    color: #f87171;
    margin: 0;
  }

  .pw-field {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .btn-primary {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    padding: 0.75rem 1rem;
    background: var(--color-accent);
    color: #fff;
    font-family: var(--font-body);
    font-size: 0.9375rem;
    font-weight: 600;
    border: none;
    border-radius: 8px;
    cursor: pointer;
    transition:
      background 0.15s,
      transform 0.12s,
      box-shadow 0.15s;
    box-shadow: 0 2px 8px rgba(59, 130, 246, 0.3);
    margin-top: 0.25rem;
  }
  .btn-primary:hover:not(:disabled) {
    background: var(--color-accent-hover);
    box-shadow: 0 4px 16px rgba(59, 130, 246, 0.4);
    transform: translateY(-1px);
  }
  .btn-primary:active:not(:disabled) {
    transform: translateY(0);
  }
  .btn-primary:disabled {
    opacity: 0.65;
    cursor: not-allowed;
  }

  .spinner {
    width: 16px;
    height: 16px;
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

  .legal {
    font-size: 0.75rem;
    color: var(--color-text-muted);
    text-align: center;
    margin: 0;
    line-height: 1.5;
  }
  .legal a {
    color: var(--color-text-secondary);
    text-decoration: none;
  }
  .legal a:hover {
    color: var(--color-accent);
  }

  .card__switch {
    text-align: center;
    font-size: 0.8125rem;
    color: var(--color-text-secondary);
    margin: 0;
  }
  .card__switch a {
    color: var(--color-accent);
    font-weight: 600;
    text-decoration: none;
    margin-left: 4px;
    transition: color 0.15s;
  }
  .card__switch a:hover {
    color: var(--color-accent-hover);
  }
</style>
