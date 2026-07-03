<!-- src/routes/(auth)/forgot-password/+page.svelte -->
<script lang="ts">
  import { createCalyphantApi } from "$lib/api";
  import EmailInput from "$lib/components/ui/EmailInput.svelte";

  import { onDestroy } from "svelte";

  const api = createCalyphantApi();

  const COOLDOWN_SECONDS = 60;

  const FORGOT_PASSWORD_FAILURE_MESSAGES: Record<string, string> = {
    validation: "That doesn't look like a valid email.",
    rate_limited: "Too many requests. Wait a moment before trying again.",
    temporarily_unavailable: "We're having trouble on our end. Try again shortly.",
    unknown: "Couldn't send the email. Check your connection and try again.",
  };

  let email = $state("");
  let loading = $state(false);
  let done = $state(false);
  let error = $state("");
  let cooldown = $state(0);
  let cooldownTimer: ReturnType<typeof setInterval> | undefined;

  function startCooldown() {
    cooldown = COOLDOWN_SECONDS;
    clearInterval(cooldownTimer);
    cooldownTimer = setInterval(() => {
      cooldown -= 1;
      if (cooldown <= 0) clearInterval(cooldownTimer);
    }, 1000);
  }

  onDestroy(() => clearInterval(cooldownTimer));

  function resetForm() {
    done = false;
    error = "";
    email = "";
  }

  function validateEmailInput(value: string): string | null {
    if (!value.trim()) return "Enter your email address.";
    const validation = api.iam.auth.validateEmail(value.trim());
    if (!validation.valid) return "That doesn't look like a valid email.";
    return null;
  }

  async function sendResetLink(): Promise<boolean> {
    const result = await api.iam.auth.forgotPassword(email.trim());
    if (!result.ok) {
      const failureType = api.iam.auth.classifyForgotPasswordFailure(result);
      error =
        FORGOT_PASSWORD_FAILURE_MESSAGES[failureType] ?? FORGOT_PASSWORD_FAILURE_MESSAGES.unknown;
      if (failureType === "rate_limited") startCooldown();
      return false;
    }
    return true;
  }

  async function handleSubmit(e: SubmitEvent) {
    e.preventDefault();
    error = "";

    const validationError = validateEmailInput(email);
    if (validationError) {
      error = validationError;
      return;
    }

    loading = true;
    try {
      const sent = await sendResetLink();
      if (sent) {
        done = true;
        startCooldown();
      }
    } catch {
      error = FORGOT_PASSWORD_FAILURE_MESSAGES.unknown;
    } finally {
      loading = false;
    }
  }

  async function handleResend() {
    if (cooldown > 0 || loading) return;
    error = "";
    loading = true;
    try {
      const sent = await sendResetLink();
      if (sent) startCooldown();
    } catch {
      error = FORGOT_PASSWORD_FAILURE_MESSAGES.unknown;
    } finally {
      loading = false;
    }
  }
</script>

<svelte:head>
  <title>Reset your password — Calyphant</title>
</svelte:head>

<div class="card">
  {#if done}
    <div class="state" role="status">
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
      <h1 class="state__title">Check your email</h1>
      <p class="state__body">
        If <strong class="em">{email}</strong> has an account, you'll get a reset link shortly. It expires
        in 15 minutes.
      </p>
      <div class="state__tips">
        <p>No email?</p>
        <ul>
          <li>Check your spam or junk folder</li>
          <li>Make sure you used the right email</li>
          <li>Wait a minute and try again</li>
        </ul>
      </div>

      {#if error}
        <p class="form-error" role="alert">{error}</p>
      {/if}

      <button
        type="button"
        class="btn-primary"
        disabled={cooldown > 0 || loading}
        onclick={handleResend}
      >
        {#if loading}
          <span class="spinner"></span>
          Sending…
        {:else if cooldown > 0}
          Resend in {cooldown}s
        {:else}
          Resend email
        {/if}
      </button>

      <div class="state__actions">
        <button type="button" class="btn-ghost-small" onclick={resetForm}>
          Try a different email
        </button>
        <a href="/login" class="btn-ghost">← Back to sign in</a>
      </div>
    </div>
  {:else}
    <div class="card__head">
      <div class="icon-circle icon-circle--neutral">
        <svg
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
        >
          <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
          <path d="M7 11V7a5 5 0 0 1 10 0v4" />
        </svg>
      </div>
      <h1 class="card__title">Reset your password</h1>
      <p class="card__sub">
        Tell us your email and we'll send you a link to reset your password. It's quick — takes less
        than a minute.
      </p>
    </div>

    <form onsubmit={handleSubmit} class="form" novalidate>
      <EmailInput
        bind:value={email}
        {error}
        label="Your email address"
        placeholder="the one you signed up with"
      />

      <button type="submit" class="btn-primary" disabled={loading}>
        {#if loading}
          <span class="spinner"></span>
          Sending reset link…
        {:else}
          Send reset link
        {/if}
      </button>
    </form>

    <p class="card__switch">
      Remember it now?
      <a href="/login">Sign in</a>
    </p>
  {/if}
</div>
<style>
  .card {
    width: 100%;
    max-width: 400px;
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: 16px;
    padding: 2.25rem 2rem;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 1.25rem;
    text-align: center;
    box-shadow:
      0 0 0 1px rgba(59, 130, 246, 0.06),
      0 20px 60px rgba(0, 0, 0, 0.35);
    animation: card-in 0.32s cubic-bezier(0.16, 1, 0.3, 1) both;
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
  .icon-circle--neutral {
    background: rgba(148, 163, 184, 0.08);
    border-color: var(--color-border);
    color: var(--color-text-secondary);
  }

  .card__head {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.875rem;
    width: 100%;
  }
  .card__title {
    font-family: var(--font-display);
    font-size: 1.5rem;
    font-weight: 700;
    letter-spacing: -0.025em;
    color: var(--color-text-primary);
    margin: 0;
  }
  .card__sub {
    font-size: 0.875rem;
    color: var(--color-text-secondary);
    margin: 0;
    line-height: 1.55;
  }

  .state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 1rem;
    width: 100%;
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

  .form-error {
    font-size: 0.8125rem;
    color: #f87171;
    margin: 0;
  }

  .state__actions {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.625rem;
  }

  .form {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    width: 100%;
    text-align: left;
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
      transform 0.12s;
    box-shadow: 0 2px 8px rgba(59, 130, 246, 0.3);
  }
  .btn-primary:hover:not(:disabled) {
    background: var(--color-accent-hover);
    transform: translateY(-1px);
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

  .btn-ghost-small {
    background: none;
    border: none;
    cursor: pointer;
    font-size: 0.8125rem;
    color: var(--color-accent);
    font-weight: 500;
    padding: 0;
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

  .card__switch {
    font-size: 0.8125rem;
    color: var(--color-text-secondary);
    margin: 0;
  }
  .card__switch a {
    color: var(--color-accent);
    font-weight: 600;
    text-decoration: none;
    margin-left: 4px;
  }
  .card__switch a:hover {
    color: var(--color-accent-hover);
  }
</style>
