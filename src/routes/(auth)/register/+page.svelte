<!-- src/routes/(auth)/register/+page.svelte -->
<script lang="ts">
  import { goto } from "$app/navigation";
  import { page } from "$app/stores";
  import { createCalyphantApi } from "$lib/api";
  import EmailInput from "$lib/components/ui/EmailInput.svelte";
  import PasswordInput from "$lib/components/ui/PasswordInput.svelte";
  import PasswordGenerator from "$lib/components/ui/PasswordGenerator.svelte";
  import { toast } from "$lib/stores/toast.svelte";
  import type { AuthRegisterRequest } from "$lib/api/types";

  const api = createCalyphantApi({ baseUrl: "/api/v1" });

  // Silent plan capture from ?plan= param
  const plan = $derived($page.url.searchParams.get("plan") ?? null);

  let name = $state("");
  let email = $state("");
  let password = $state("");
  let loading = $state(false);
  let done = $state(false); // Show "check inbox" state
  let errors = $state({ name: "", email: "", password: "", form: "" });

  const pwdValid = $derived({
    length: password.length >= 8,
    lowercase: /[a-z]/.test(password),
    uppercase: /[A-Z]/.test(password),
    number: /[0-9]/.test(password),
    symbol: /[!@#$%^&*()_+\-=[\]{}|;':",.<>?]/.test(password),
  });

  const isStrongPassword = $derived(Object.values(pwdValid).every(Boolean));

  function validate(): boolean {
    const e = { name: "", email: "", password: "", form: "" };
    let ok = true;

    if (!name.trim()) {
      e.name = "What should we call you?";
      ok = false;
    } else if (name.trim().length < 2) {
      e.name = "Name needs at least 2 characters.";
      ok = false;
    }

    const authValidation = api.iam.auth.validateRegisterInput({
      full_name: name.trim(),
      email: email.trim(),
      password,
      ...(plan ? { plan } : {}),
    });
    if (!authValidation.valid) {
      if (authValidation.errors.some((entry) => entry.includes("email"))) {
        e.email = "That doesn't look like a valid email.";
      }
      if (authValidation.errors.some((entry) => entry.includes("password"))) {
        e.password = "Password must be at least 8 characters.";
      }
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
      const body: AuthRegisterRequest = {
        full_name: name.trim(),
        email: email.trim(),
        password,
      };
      if (plan) body.plan = plan;

      const result = await api.iam.auth.register(body);
      if (result.ok && result.meta.status === 202) {
        done = true; // "check your inbox" view
        toast.success("Registration successful", "Please check your email to verify your account.");
        return;
      }

      if (!result.ok) {
        if (result.meta.status === 409) {
          errors.email = "That email is already registered. Try signing in.";
          toast.error("Email already registered", "Taking you to sign in...");
          setTimeout(() => goto("/login"), 2500);
        } else {
          errors.form = result.error.error ?? "Something went wrong. Try again.";
          toast.error("Registration failed", errors.form);
        }
        return;
      }

      done = true;
      toast.success("Registration successful", "Please check your email to verify your account.");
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
  <div class="card card--inbox">
    <div class="inbox-icon" aria-hidden="true">
      <svg
        width="40"
        height="40"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.5"
      >
        <rect x="2" y="4" width="20" height="16" rx="2" />
        <path d="m2 7 10 7 10-7" />
      </svg>
    </div>
    <div class="card__head">
      <h1 class="card__title">Check your inbox</h1>
      <p class="card__sub">
        We just sent a verification link to
        <strong class="email-highlight">{email}</strong>. Click it to activate your account — it's
        good for 24 hours.
      </p>
    </div>
    <div class="inbox-tips">
      <p>No email? Check your spam folder, or:</p>
      <a href="/resend-verification?email={encodeURIComponent(email)}" class="btn-secondary">
        Resend verification email
      </a>
    </div>
    <p class="card__switch">
      Already verified?
      <a href="/login">Sign in</a>
    </p>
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
  .card--inbox {
    text-align: center;
    align-items: center;
    max-width: 420px;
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

  /* Inbox */
  .inbox-icon {
    width: 72px;
    height: 72px;
    border-radius: 50%;
    background: rgba(59, 130, 246, 0.1);
    border: 1px solid rgba(59, 130, 246, 0.2);
    display: flex;
    align-items: center;
    justify-content: center;
    color: #60a5fa;
  }
  .email-highlight {
    color: var(--color-text-primary);
    font-style: normal;
    font-weight: 600;
  }
  .inbox-tips {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    font-size: 0.8125rem;
    color: var(--color-text-secondary);
  }
  .inbox-tips p {
    margin: 0;
  }

  .btn-secondary {
    display: inline-flex;
    align-items: center;
    padding: 0.5625rem 1rem;
    border-radius: 8px;
    border: 1.5px solid var(--color-border);
    background: transparent;
    color: var(--color-text-primary);
    font-size: 0.8125rem;
    font-weight: 600;
    text-decoration: none;
    transition:
      border-color 0.15s,
      background 0.15s;
  }
  .btn-secondary:hover {
    border-color: var(--color-accent);
    background: var(--color-accent-subtle);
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
