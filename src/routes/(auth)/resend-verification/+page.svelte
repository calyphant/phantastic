<!-- src/routes/(auth)/resend-verification/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { createCalyphantApi } from "$lib/api";
  import EmailInput from "$lib/components/ui/EmailInput.svelte";

  import { onDestroy, untrack } from "svelte";

  const api = createCalyphantApi();

  const COOLDOWN_SECONDS = 60;

  const RESEND_FAILURE_MESSAGES: Record<string, string> = {
    validation: "That doesn't look like a valid email.",
    rate_limited: "Too many requests. Wait a moment before trying again.",
    temporarily_unavailable: "We're having trouble on our end. Try again shortly.",
    unknown: "Couldn't send the email. Try again in a moment.",
  };

  // Pre-fill from URL param if coming from login or register
  let email = $state(untrack(() => $page.url.searchParams.get("email") ?? ""));
  let loading = $state(false);
  let done = $state(false);
  let error = $state("");
  let cooldown = $state(0);
  let cooldownTimer: ReturnType<typeof setInterval> | undefined;

  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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
  }

  async function handleSubmit(e: SubmitEvent) {
    e.preventDefault();
    error = "";

    if (!email.trim()) {
      error = "Enter your email address first.";
      return;
    }
    if (!EMAIL_RE.test(email.trim())) {
      error = "That doesn't look like a valid email.";
      return;
    }

    loading = true;
    try {
      const result = await api.iam.auth.resendVerification(email.trim());
      if (!result.ok) {
        const failureType = api.iam.auth.classifyResendVerificationFailure(result);
        error = RESEND_FAILURE_MESSAGES[failureType] ?? RESEND_FAILURE_MESSAGES.unknown;
        if (failureType === "rate_limited") startCooldown();
        return;
      }
      done = true;
      startCooldown();
    } catch {
      error = RESEND_FAILURE_MESSAGES.unknown;
    } finally {
      loading = false;
    }
  }

  async function handleResend() {
    if (cooldown > 0 || loading) return;
    error = "";
    loading = true;
    try {
      const result = await api.iam.auth.resendVerification(email.trim());
      if (!result.ok) {
        const failureType = api.iam.auth.classifyResendVerificationFailure(result);
        error = RESEND_FAILURE_MESSAGES[failureType] ?? RESEND_FAILURE_MESSAGES.unknown;
        if (failureType === "rate_limited") startCooldown();
        return;
      }
      startCooldown();
    } catch {
      error = RESEND_FAILURE_MESSAGES.unknown;
    } finally {
      loading = false;
    }
  }
</script>

<svelte:head>
  <title>Resend verification — Calyphant</title>
</svelte:head>

<div class="card">
  {#if done}
    <div class="state" role="status">
      <div class="icon-circle">
        <svg
          width="28"
          height="28"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
        >
          <rect x="2" y="4" width="20" height="16" rx="2" />
          <path d="m2 7 10 7 10-7" />
        </svg>
      </div>
      <h1 class="state__title">Email on its way</h1>
      <p class="state__body">
        If <strong class="em">{email}</strong> has an account, you'll get the link in the next minute
        or two.
      </p>

      <div class="state__tips">
        <p>No email?</p>
        <ul>
          <li>Check your spam or junk folder</li>
          <li>If you have several verification emails, use the newest one</li>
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
      <div class="icon-circle">
        <svg
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
        >
          <rect x="2" y="4" width="20" height="16" rx="2" />
          <path d="m2 7 10 7 10-7" />
        </svg>
      </div>
      <h1 class="card__title">Resend verification</h1>
      <p class="card__sub">
        Enter your email and we'll send a fresh link. Links are valid for 24 hours.
      </p>
    </div>

    <form onsubmit={handleSubmit} class="form" novalidate>
      <EmailInput bind:value={email} {error} label="Your email address" />

      <button type="submit" class="btn-primary" disabled={loading}>
        {#if loading}
          <span class="spinner"></span>
          Sending…
        {:else}
          Send verification email
        {/if}
      </button>
    </form>

    <p class="card__switch">
      Already verified?
      <a href="/login">Sign in</a>
    </p>
    <p class="card__switch">
      Never signed up?
      <a href="/register">Create an account</a>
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

  .state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 1rem;
    width: 100%;
  }

  .icon-circle {
    width: 60px;
    height: 60px;
    border-radius: 50%;
    background: rgba(59, 130, 246, 0.1);
    border: 1px solid rgba(59, 130, 246, 0.2);
    display: flex;
    align-items: center;
    justify-content: center;
    color: #60a5fa;
    flex-shrink: 0;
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
    max-width: 30ch;
  }
  .em {
    color: var(--color-text-primary);
    font-style: normal;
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