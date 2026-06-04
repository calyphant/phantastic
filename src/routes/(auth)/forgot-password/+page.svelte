<!-- src/routes/(auth)/forgot-password/+page.svelte -->
<script lang="ts">
  import { Label } from "bits-ui";
  import { onDestroy } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import { Inbox, LockKeyhole, Mail, ShieldCheck } from "@lucide/svelte";
  import { toast } from "$lib/stores/toast.svelte";

  const api = createCalyphantApi();
  const FORGOT_PASSWORD_COOLDOWN_SECONDS = 60;

  let email = $state("");
  let submittedEmail = $state("");
  let loading = $state(false);
  let checkEmail = $state(false);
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
      cooldownRemaining = Math.max(0, cooldownRemaining - 1);
      if (cooldownRemaining === 0) {
        clearCooldown();
      }
    }, 1000);
  }

  onDestroy(clearCooldown);

  function resetToForm() {
    checkEmail = false;
    email = "";
    error = "";
  }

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
      checkEmail = true;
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

<section class="recovery-stage" aria-labelledby="forgot-password-title">
  <div class="ambient-orbit ambient-orbit--blue" aria-hidden="true"></div>
  <div class="ambient-orbit ambient-orbit--green" aria-hidden="true"></div>

  <div class="identity-panel" aria-hidden="true">
    <div class="identity-card">
      <div class="identity-card__eyebrow">
        <span class="status-dot"></span>
        Account recovery is private
      </div>
      <h2>Reset calmly. Reveal nothing.</h2>
      <p>
        Calyphant keeps password recovery quiet and account-safe while guiding you back to a
        verified workspace sign in.
      </p>
      <div class="identity-metrics">
        <span>Generic response</span>
        <span>Newest link wins</span>
        <span>No auth change</span>
      </div>
    </div>
  </div>

  <div class="recovery-card" class:recovery-card--inbox={checkEmail}>
    <div class="brand-lockup" class:brand-lockup--center={checkEmail}>
      <div class="brand-mark" aria-hidden="true">
        <span class="brand-mark__core"></span>
      </div>
      <div>
        <p class="brand-kicker">Calyphant</p>
        <p class="brand-note">
          {checkEmail ? "Reset email requested" : "Private password recovery"}
        </p>
      </div>
    </div>

    {#if checkEmail}
      <div class="inbox-icon" aria-hidden="true">
        <Inbox size={34} />
      </div>

      <div class="card__head card__head--center">
        <p class="card__eyebrow">Check your email</p>
        <h1 id="forgot-password-title" class="card__title">Use the newest reset email.</h1>
        <p class="card__sub">
          If an account exists for <strong class="email-highlight">{submittedEmail}</strong>,
          password reset instructions have been sent.
        </p>
      </div>

      <div class="recovery-tips">
        <p>This page never confirms whether an account exists.</p>
        <ul>
          <li>Older reset links may stop working after a newer request.</li>
          <li>Check spam or junk folders if the message is delayed.</li>
          <li>The reset email will take you to a page where you can set a new password.</li>
        </ul>
      </div>

      <button
        type="button"
        class="secondary-action"
        disabled={cooldownRemaining > 0}
        onclick={resetToForm}
      >
        {#if cooldownRemaining > 0}
          Try again in {cooldownRemaining}s
        {:else}
          Try a different email
        {/if}
      </button>
      <a href="/login" class="quiet-link">Back to sign in</a>
    {:else}
      <div class="card__head">
        <div class="icon-soft" aria-hidden="true">
          <LockKeyhole size={24} />
        </div>
        <p class="card__eyebrow">Password recovery</p>
        <h1 id="forgot-password-title" class="card__title">
          Reset your password without the noise.
        </h1>
        <p class="card__sub">
          Enter your email and we’ll send reset instructions if the account can receive them.
        </p>
      </div>

      <form onsubmit={handleSubmit} class="recovery-form" novalidate>
        <div class="form-title-row">
          <h2>Recovery email</h2>
          <span>Account-safe</span>
        </div>

        {#if error}
          <div class="form__error" role="alert">{error}</div>
        {/if}

        <Label.Root class="field-stack" for="recovery-email">
          <span>Your email</span>
          <div class="input-shell" class:input-shell--error={Boolean(error)}>
            <Mail size={17} aria-hidden="true" />
            <input
              id="recovery-email"
              name="email"
              type="email"
              bind:value={email}
              autocomplete="email"
              placeholder="name@company.com"
              disabled={loading}
              aria-invalid={Boolean(error)}
              aria-describedby={error ? "recovery-error" : "recovery-help"}
              required
            />
          </div>
        </Label.Root>

        <p id="recovery-help" class="privacy-note">
          We respond generically, so this form cannot reveal whether an account exists.
        </p>

        {#if cooldownRemaining > 0}
          <p class="cooldown" role="timer">Try requesting another reset in {cooldownRemaining}s.</p>
        {/if}

        <button type="submit" class="submit-button" disabled={loading || cooldownRemaining > 0}>
          {#if loading}
            <span class="spinner" aria-hidden="true"></span>
            Sending reset link…
          {:else if cooldownRemaining > 0}
            Try again in {cooldownRemaining}s
          {:else}
            Send reset link
          {/if}
        </button>
      </form>

      <div class="verification-note">
        <ShieldCheck size={16} aria-hidden="true" />
        <span>Use the newest password-reset email if you request more than one.</span>
      </div>

      <p class="card__switch">
        Remembered it?
        <a href="/login">Sign in</a>
      </p>
    {/if}
  </div>
</section>

<style>
  .recovery-stage {
    position: relative;
    isolation: isolate;
    width: min(1040px, calc(100vw - 32px));
    min-height: min(720px, calc(100dvh - 128px));
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(360px, 440px);
    align-items: center;
    gap: clamp(2rem, 6vw, 5rem);
    padding: clamp(1rem, 3vw, 2rem);
  }

  .ambient-orbit {
    position: absolute;
    z-index: -1;
    width: 380px;
    height: 380px;
    border-radius: 999px;
    filter: blur(44px);
    opacity: 0.36;
    pointer-events: none;
  }

  .ambient-orbit--blue {
    top: 4%;
    right: 8%;
    background: color-mix(in oklab, var(--brand) 30%, transparent);
  }

  .ambient-orbit--green {
    bottom: 0;
    left: 4%;
    background: color-mix(in oklab, var(--dv-relation) 24%, transparent);
  }

  .identity-panel {
    display: flex;
    align-items: center;
    min-height: 480px;
  }

  .identity-card {
    position: relative;
    overflow: hidden;
    width: min(100%, 460px);
    padding: clamp(1.5rem, 4vw, 2.5rem);
    border: 1px solid color-mix(in oklab, var(--border-strong) 46%, transparent);
    border-radius: 32px;
    background:
      linear-gradient(145deg, color-mix(in oklab, var(--surface) 86%, transparent), transparent),
      radial-gradient(
        circle at 20% 12%,
        color-mix(in oklab, var(--brand) 16%, transparent),
        transparent 34%
      ),
      color-mix(in oklab, var(--surface) 74%, transparent);
    box-shadow: var(--shadow-xl);
    -webkit-backdrop-filter: blur(20px);
    backdrop-filter: blur(20px);
    animation: panel-in 420ms var(--ease-out) both;
  }

  .identity-card::before {
    content: "";
    position: absolute;
    inset: 18px;
    border: 1px solid color-mix(in oklab, var(--border) 64%, transparent);
    border-radius: 24px;
    pointer-events: none;
  }

  .identity-card::after {
    content: "";
    position: absolute;
    right: -72px;
    bottom: -72px;
    width: 220px;
    height: 220px;
    border: 1px solid color-mix(in oklab, var(--brand) 38%, transparent);
    border-radius: 999px;
    box-shadow: inset 0 0 80px color-mix(in oklab, var(--brand) 12%, transparent);
  }

  .identity-card__eyebrow {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    margin-bottom: 5rem;
    color: var(--text-secondary);
    font-size: 0.75rem;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .status-dot {
    width: 0.5rem;
    height: 0.5rem;
    border-radius: 999px;
    background: var(--success);
    box-shadow: 0 0 0 5px var(--success-subtle);
  }

  .identity-card h2 {
    position: relative;
    margin: 0;
    max-width: 11ch;
    color: var(--text-primary);
    font-size: clamp(2rem, 5vw, 3.8rem);
    line-height: 0.94;
    letter-spacing: -0.07em;
  }

  .identity-card p {
    position: relative;
    max-width: 34rem;
    margin: 1.25rem 0 0;
    color: var(--text-secondary);
    font-size: 0.95rem;
  }

  .identity-metrics {
    position: relative;
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin-top: 2rem;
  }

  .identity-metrics span {
    border: 1px solid color-mix(in oklab, var(--border-strong) 52%, transparent);
    border-radius: 999px;
    padding: 0.45rem 0.7rem;
    color: var(--text-secondary);
    background: color-mix(in oklab, var(--surface) 66%, transparent);
    font-size: 0.72rem;
    font-weight: 600;
  }

  .recovery-card {
    width: 100%;
    border: 1px solid color-mix(in oklab, var(--border-strong) 42%, transparent);
    border-radius: 28px;
    padding: clamp(1.4rem, 4vw, 2rem);
    background:
      linear-gradient(180deg, color-mix(in oklab, var(--surface) 94%, transparent), var(--surface)),
      var(--surface);
    box-shadow:
      0 24px 80px rgba(0, 0, 0, 0.12),
      0 1px 0 color-mix(in oklab, white 40%, transparent) inset;
    animation: card-in 360ms var(--ease-out) 80ms both;
  }

  .recovery-card--inbox {
    text-align: center;
  }

  .brand-lockup {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    margin-bottom: 2rem;
  }

  .brand-lockup--center {
    justify-content: center;
  }

  .brand-mark {
    display: grid;
    place-items: center;
    width: 2.65rem;
    height: 2.65rem;
    border-radius: 16px;
    background:
      radial-gradient(circle at 35% 28%, rgba(255, 255, 255, 0.52), transparent 24%),
      linear-gradient(145deg, var(--brand), color-mix(in oklab, var(--brand) 64%, var(--pulse)));
    box-shadow: 0 12px 26px color-mix(in oklab, var(--brand) 28%, transparent);
  }

  .brand-mark__core {
    width: 1rem;
    height: 1rem;
    border: 2px solid white;
    border-radius: 999px;
    box-shadow:
      0.68rem 0 0 -0.28rem white,
      -0.68rem 0 0 -0.28rem white;
  }

  .brand-kicker,
  .brand-note,
  .card__eyebrow,
  .card__title,
  .card__sub,
  .form-title-row h2,
  .privacy-note,
  .cooldown,
  .card__switch,
  .recovery-tips p {
    margin: 0;
  }

  .brand-kicker {
    color: var(--text-primary);
    font-weight: 700;
    letter-spacing: -0.02em;
  }

  .brand-note {
    margin-top: 0.1rem;
    color: var(--text-muted);
    font-size: 0.78rem;
  }

  .card__head {
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
    margin-bottom: 1.35rem;
  }

  .card__head--center {
    align-items: center;
  }

  .icon-soft,
  .inbox-icon {
    display: grid;
    place-items: center;
    border: 1px solid var(--brand-border);
    color: var(--brand);
    background: var(--brand-subtle);
    box-shadow: 0 14px 32px color-mix(in oklab, var(--brand) 18%, transparent);
  }

  .icon-soft {
    width: 3.4rem;
    height: 3.4rem;
    border-radius: 20px;
    margin-bottom: 0.75rem;
  }

  .inbox-icon {
    width: 4rem;
    height: 4rem;
    margin: 0 auto 1.25rem;
    border-radius: 24px;
  }

  .card__eyebrow {
    color: var(--brand);
    font-size: 0.75rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .card__title {
    color: var(--text-primary);
    font-size: clamp(1.85rem, 4vw, 2.55rem);
    line-height: 1;
    letter-spacing: -0.06em;
  }

  .card__sub {
    max-width: 30rem;
    color: var(--text-secondary);
    font-size: 0.92rem;
  }

  .email-highlight {
    color: var(--text-primary);
    font-style: normal;
    font-weight: 700;
  }

  .recovery-tips {
    margin: 1.35rem 0;
    border: 1px solid var(--border);
    border-radius: 18px;
    padding: 0.9rem;
    color: var(--text-secondary);
    background: var(--surface-subtle);
    font-size: 0.84rem;
    text-align: left;
  }

  .recovery-tips p {
    color: var(--text-primary);
    font-weight: 800;
  }

  .recovery-tips ul {
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
    margin: 0.75rem 0 0;
    padding-left: 1.05rem;
  }

  .secondary-action,
  .quiet-link {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    text-decoration: none;
  }

  .secondary-action {
    min-height: 2.65rem;
    border: 1px solid var(--border);
    border-radius: 14px;
    padding: 0 1rem;
    color: var(--text-primary);
    background: var(--surface-subtle);
    font-size: 0.84rem;
    font-weight: 800;
    transition:
      border-color var(--duration-fast) var(--ease-out),
      background var(--duration-fast) var(--ease-out),
      color var(--duration-fast) var(--ease-out),
      opacity var(--duration-fast) var(--ease-out);
  }

  .secondary-action:hover:not(:disabled) {
    border-color: var(--brand);
    color: var(--brand);
    background: var(--brand-subtle);
  }

  .secondary-action:disabled {
    cursor: not-allowed;
    opacity: 0.62;
  }

  .quiet-link {
    margin-top: 0.9rem;
    color: var(--text-secondary);
    font-size: 0.84rem;
    font-weight: 700;
  }

  .quiet-link:hover {
    color: var(--brand-hover);
  }

  .recovery-form {
    display: flex;
    flex-direction: column;
    gap: 0.85rem;
  }

  .form-title-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    margin-bottom: 0.25rem;
  }

  .form-title-row h2 {
    color: var(--text-primary);
    font-size: 1rem;
    letter-spacing: -0.02em;
  }

  .form-title-row span {
    border: 1px solid var(--border);
    border-radius: 999px;
    padding: 0.25rem 0.55rem;
    color: var(--text-muted);
    background: var(--surface-subtle);
    font-size: 0.68rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .form__error {
    padding: 0.78rem 0.9rem;
    border: 1px solid var(--error-border);
    border-radius: 16px;
    color: var(--error);
    background: var(--error-subtle);
    font-size: 0.84rem;
  }

  .field-stack {
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
    color: var(--text-secondary);
    font-size: 0.82rem;
    font-weight: 700;
  }

  .input-shell {
    display: flex;
    align-items: center;
    gap: 0.7rem;
    min-height: 3rem;
    border: 1px solid var(--border);
    border-radius: 16px;
    padding: 0 0.9rem;
    color: var(--text-muted);
    background: color-mix(in oklab, var(--surface) 92%, var(--surface-subtle));
    transition:
      border-color var(--duration-fast) var(--ease-out),
      box-shadow var(--duration-fast) var(--ease-out),
      background var(--duration-fast) var(--ease-out);
  }

  .input-shell:focus-within {
    border-color: var(--brand);
    background: var(--surface);
    box-shadow: 0 0 0 4px var(--focus-ring);
  }

  .input-shell--error {
    border-color: var(--error);
  }

  .input-shell input {
    width: 100%;
    border: 0;
    outline: 0;
    padding: 0.8rem 0;
    color: var(--text-primary);
    background: transparent;
    font: inherit;
    font-size: 0.95rem;
    font-weight: 500;
  }

  .input-shell input::placeholder {
    color: var(--text-muted);
  }

  .input-shell input:disabled {
    cursor: not-allowed;
    opacity: 0.68;
  }

  .privacy-note,
  .cooldown {
    color: var(--text-secondary);
    font-size: 0.82rem;
  }

  .cooldown {
    text-align: center;
  }

  .submit-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.55rem;
    width: 100%;
    min-height: 3.1rem;
    margin-top: 0.2rem;
    border: 0;
    border-radius: 16px;
    color: white;
    background: linear-gradient(
      135deg,
      color-mix(in oklab, var(--brand) 92%, white),
      var(--brand-hover)
    );
    box-shadow: 0 14px 28px color-mix(in oklab, var(--brand) 26%, transparent);
    font-size: 0.96rem;
    font-weight: 800;
    cursor: pointer;
    transition:
      transform var(--duration-fast) var(--ease-out),
      box-shadow var(--duration-fast) var(--ease-out),
      opacity var(--duration-fast) var(--ease-out);
  }

  .submit-button:hover:not(:disabled) {
    transform: translateY(-1px);
    box-shadow: 0 18px 34px color-mix(in oklab, var(--brand) 32%, transparent);
  }

  .submit-button:active:not(:disabled) {
    transform: translateY(0);
  }

  .submit-button:disabled {
    cursor: not-allowed;
    opacity: 0.62;
  }

  .spinner {
    width: 1rem;
    height: 1rem;
    border: 2px solid rgba(255, 255, 255, 0.36);
    border-top-color: white;
    border-radius: 999px;
    animation: spin 700ms linear infinite;
  }

  .verification-note {
    display: flex;
    align-items: flex-start;
    gap: 0.55rem;
    margin-top: 1rem;
    border: 1px solid var(--info-border);
    border-radius: 16px;
    padding: 0.72rem 0.82rem;
    color: var(--info);
    background: var(--info-subtle);
    font-size: 0.82rem;
    line-height: 1.45;
  }

  .card__switch {
    margin-top: 1.2rem;
    color: var(--text-secondary);
    font-size: 0.82rem;
    text-align: center;
  }

  .card__switch a {
    margin-left: 0.25rem;
    color: var(--brand);
    font-weight: 700;
    text-decoration: none;
  }

  .card__switch a:hover {
    color: var(--brand-hover);
  }

  @keyframes card-in {
    from {
      opacity: 0;
      transform: translateY(14px) scale(0.98);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  @keyframes panel-in {
    from {
      opacity: 0;
      transform: translateX(-14px) scale(0.98);
    }
    to {
      opacity: 1;
      transform: translateX(0) scale(1);
    }
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  @media (max-width: 860px) {
    .recovery-stage {
      width: min(480px, calc(100vw - 32px));
      min-height: auto;
      grid-template-columns: 1fr;
      padding-block: 1rem;
    }

    .identity-panel {
      display: none;
    }
  }

  @media (max-width: 480px) {
    .recovery-stage {
      width: min(100%, calc(100vw - 20px));
      padding-inline: 0;
    }

    .recovery-card {
      border-radius: 22px;
    }

    .form-title-row {
      align-items: flex-start;
      flex-direction: column;
      gap: 0.65rem;
    }
  }
</style>
