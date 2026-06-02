<!-- src/routes/(auth)/forgot-password/+page.svelte -->
<script lang="ts">
  import { onDestroy } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import EmailInput from "$lib/components/ui/EmailInput.svelte";
  import { toast } from "$lib/stores/toast.svelte";

  const api = createCalyphantApi();
  const FORGOT_PASSWORD_COOLDOWN_SECONDS = 60;

  let email = $state("");
  let submittedEmail = $state("");
  let loading = $state(false);
  let done = $state(false);
  let error = $state("");
  let cooldownRemaining = $state(0);
  let cooldownTimer: ReturnType<typeof setInterval> | null = null;

  function clearCooldown() {
    if (cooldownTimer) {
      clearInterval(cooldownTimer);
      cooldownTimer = null;
    }
  }

  function startCooldown() {
    clearCooldown();
    cooldownRemaining = FORGOT_PASSWORD_COOLDOWN_SECONDS;
    cooldownTimer = setInterval(() => {
      cooldownRemaining -= 1;
      if (cooldownRemaining <= 0) {
        cooldownRemaining = 0;
        clearCooldown();
      }
    }, 1000);
  }

  onDestroy(clearCooldown);

  async function handleSubmit(e: SubmitEvent) {
    e.preventDefault();
    error = "";

    if (cooldownRemaining > 0) {
      error = `Please wait ${cooldownRemaining}s before requesting another reset link.`;
      return;
    }

    const normalizedEmail = email.trim();
    const validation = api.iam.auth.validateForgotPasswordInput({ email: normalizedEmail });
    if (!validation.valid) {
      error = "Enter a valid email address under 255 characters.";
      return;
    }

    loading = true;
    try {
      const result = await api.iam.auth.forgotPassword({ email: normalizedEmail });
      if (!result.ok) {
        const failureType = api.iam.auth.classifyForgotPasswordFailure(result);
        if (failureType === "rate_limited") {
          error = "Too many password reset requests. Please wait and try again.";
          startCooldown();
        } else if (failureType === "temporarily_unavailable") {
          error = "Password reset is temporarily unavailable. Please try again shortly.";
        } else if (failureType === "validation") {
          error = "Enter a valid email address under 255 characters.";
        } else {
          error =
            result.error.error ?? "Couldn't send the email. Check your connection and try again.";
        }
        toast.error("Couldn't send reset link", error);
        return;
      }

      submittedEmail = normalizedEmail;
      done = true;
      startCooldown();
      toast.success("Check your email", "If an account exists, reset instructions were sent.");
    } catch {
      error = "Couldn't send the email. Check your connection and try again.";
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
        If an account exists for <strong class="em">{submittedEmail}</strong>, password reset
        instructions have been sent.
      </p>
      <div class="state__tips">
        <p>Use the newest email</p>
        <ul>
          <li>Older reset links may stop working after a newer request.</li>
          <li>Check spam or junk folders if the message is delayed.</li>
          <li>This page never confirms whether an account exists.</li>
        </ul>
      </div>
      <button
        type="button"
        class="btn-ghost-small"
        disabled={cooldownRemaining > 0}
        onclick={() => {
          done = false;
          email = "";
          error = "";
        }}
      >
        {cooldownRemaining > 0 ? `Try again in ${cooldownRemaining}s` : "Try a different email"}
      </button>
      <a href="/login" class="btn-ghost">Back to sign in</a>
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
        Enter your email and we'll send reset instructions if the account can receive them.
      </p>
    </div>

    <form onsubmit={handleSubmit} class="form" novalidate>
      <EmailInput
        bind:value={email}
        {error}
        label="Your email address"
        placeholder="the one you signed up with"
        disabled={loading || cooldownRemaining > 0}
      />

      <button type="submit" class="btn-primary" disabled={loading || cooldownRemaining > 0}>
        {#if loading}
          <span class="spinner"></span>
          Sending reset link…
        {:else if cooldownRemaining > 0}
          Try again in {cooldownRemaining}s
        {:else}
          Send reset link
        {/if}
      </button>
    </form>

    <p class="privacy-note">
      We always show the same response, so this form does not reveal whether an email has an
      account.
    </p>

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
  .card__sub,
  .privacy-note {
    font-size: 0.875rem;
    color: var(--color-text-secondary);
    margin: 0;
    line-height: 1.55;
  }
  .privacy-note {
    padding: 0.75rem 0.875rem;
    border: 1px solid var(--color-border);
    border-radius: 10px;
    background: var(--color-surface-raised);
    text-align: left;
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

  .form {
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }
  .btn-primary,
  .btn-ghost,
  .btn-ghost-small {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: 10px;
    font-weight: 600;
    text-decoration: none;
    transition:
      transform 0.15s ease,
      background 0.15s ease,
      border-color 0.15s ease,
      opacity 0.15s ease;
  }
  .btn-primary {
    width: 100%;
    min-height: 44px;
    border: none;
    background: var(--brand);
    color: white;
    font-size: 0.9375rem;
    cursor: pointer;
  }
  .btn-primary:hover:not(:disabled),
  .btn-ghost-small:hover:not(:disabled) {
    transform: translateY(-1px);
  }
  .btn-primary:disabled,
  .btn-ghost-small:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }
  .btn-ghost {
    color: var(--color-text-secondary);
    font-size: 0.875rem;
  }
  .btn-ghost:hover {
    color: var(--color-text-primary);
  }
  .btn-ghost-small {
    background: transparent;
    border: 1px solid var(--color-border);
    color: var(--color-text-secondary);
    min-height: 40px;
    padding: 0 1rem;
    cursor: pointer;
  }
  .spinner {
    width: 16px;
    height: 16px;
    border-radius: 50%;
    border: 2px solid rgba(255, 255, 255, 0.3);
    border-top-color: white;
    animation: spin 0.8s linear infinite;
    margin-right: 0.5rem;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
  .card__switch {
    font-size: 0.875rem;
    color: var(--color-text-secondary);
    margin: 0;
  }
  .card__switch a {
    color: var(--brand);
    font-weight: 600;
    text-decoration: none;
  }
  .card__switch a:hover {
    text-decoration: underline;
  }
</style>
