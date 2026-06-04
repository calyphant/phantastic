<!-- src/routes/(auth)/resend-verification/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { Label } from "bits-ui";
  import { onDestroy, untrack } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import { toast } from "$lib/stores/toast.svelte";
  import { Check, Clock, Mail, Send, ShieldCheck, TriangleAlert } from "@lucide/svelte";

  const api = createCalyphantApi();
  const RESEND_COOLDOWN_SECONDS = 60;

  type PageState = "idle" | "check_inbox" | "rate_limited" | "unavailable";

  // Pre-fill only; the generic 202 response must not reveal account state.
  let email = $state(untrack(() => $page.url.searchParams.get("email") ?? ""));
  let submitting = $state(false);
  let viewState = $state<PageState>("idle");
  let fieldError = $state("");
  let formError = $state("");
  let cooldown = $state(0);
  let cooldownTimer: ReturnType<typeof setInterval> | undefined;

  const canSubmit = $derived(!submitting && cooldown === 0);

  onDestroy(() => {
    if (cooldownTimer) clearInterval(cooldownTimer);
  });

  function startCooldown() {
    cooldown = RESEND_COOLDOWN_SECONDS;
    if (cooldownTimer) clearInterval(cooldownTimer);
    cooldownTimer = setInterval(() => {
      cooldown = Math.max(0, cooldown - 1);
      if (cooldown === 0 && cooldownTimer) {
        clearInterval(cooldownTimer);
        cooldownTimer = undefined;
      }
    }, 1000);
  }

  function resetErrors() {
    fieldError = "";
    formError = "";
  }

  function validateEmailInput(normalizedEmail: string): boolean {
    const validation = api.iam.auth.validateResendVerificationInput({ email: normalizedEmail });
    if (validation.valid) return true;

    fieldError = "Enter a valid email address under 255 characters.";
    return false;
  }

  async function submitResend() {
    resetErrors();
    if (cooldown > 0) return;

    const normalizedEmail = email.trim();
    if (!validateEmailInput(normalizedEmail)) return;

    submitting = true;
    try {
      const result = await api.iam.auth.resendVerification({ email: normalizedEmail });
      if (result.ok) {
        email = normalizedEmail;
        viewState = "check_inbox";
        startCooldown();
        toast.success("Verification email requested", result.data.message);
        return;
      }

      const failureType = api.iam.auth.classifyResendVerificationFailure(result);
      if (failureType === "validation") {
        fieldError = "Enter a valid email address under 255 characters.";
      } else if (failureType === "rate_limited") {
        viewState = "rate_limited";
        formError = "Too many resend attempts. Please wait before requesting another email.";
        startCooldown();
      } else if (failureType === "temporarily_unavailable") {
        viewState = "unavailable";
        formError = "Resend verification is temporarily unavailable. Please try again shortly.";
      } else {
        formError = result.error.error ?? "Couldn't send the email. Try again in a moment.";
      }

      toast.error("Couldn't send verification", formError || fieldError);
    } catch {
      formError = "Couldn't reach the server. Try again in a moment.";
      toast.error("Couldn't send verification", formError);
    } finally {
      submitting = false;
    }
  }

  async function handleSubmit(e: SubmitEvent) {
    e.preventDefault();
    await submitResend();
  }
</script>

<svelte:head>
  <title>Resend verification — Calyphant</title>
</svelte:head>

<section class="resend-stage" aria-labelledby="resend-verification-title">
  <div class="ambient-orbit ambient-orbit--blue" aria-hidden="true"></div>
  <div class="ambient-orbit ambient-orbit--green" aria-hidden="true"></div>

  <div class="identity-panel" aria-hidden="true">
    <div class="identity-card">
      <div class="identity-card__eyebrow">
        <span class="status-dot"></span>
        Verification recovery
      </div>
      <h2>One quiet link back to your workspace.</h2>
      <p>
        Calyphant keeps resend responses intentionally generic, so every address receives the same
        account-safe confirmation.
      </p>
      <div class="identity-metrics">
        <span>Generic response</span>
        <span>Newest email wins</span>
        <span>60s cooldown</span>
      </div>
    </div>
  </div>

  <div class="resend-card" class:resend-card--state={viewState !== "idle"}>
    <div class="brand-lockup" class:brand-lockup--center={viewState !== "idle"}>
      <div class="brand-mark" aria-hidden="true">
        <span class="brand-mark__core"></span>
      </div>
      <div>
        <p class="brand-kicker">Calyphant</p>
        <p class="brand-note">
          {viewState === "check_inbox" ? "Check your inbox" : "Email verification"}
        </p>
      </div>
    </div>

    {#if viewState === "check_inbox"}
      <div class="state" role="status">
        <div class="state-icon state-icon--success">
          <Check size={28} aria-hidden="true" />
        </div>
        <p class="card__eyebrow">Request accepted</p>
        <h1 id="resend-verification-title" class="card__title">Check your inbox.</h1>
        <p class="card__sub">
          If <strong class="email-highlight">{email}</strong> is unverified, the newest usable link will
          be in your inbox shortly. Use the newest email if more than one arrives.
        </p>
        {#if cooldown > 0}
          <p class="cooldown-pill" role="timer">You can request another email in {cooldown}s.</p>
        {/if}
        <div class="state-actions">
          <button
            type="button"
            class="submit-button"
            disabled={cooldown > 0}
            onclick={() => void submitResend()}
          >
            {cooldown > 0 ? `Try again in ${cooldown}s` : "Send another verification email"}
          </button>
          <a href="/login" class="quiet-link">Back to sign in</a>
        </div>
      </div>
    {:else}
      <div class="card__head">
        <div class="icon-soft" aria-hidden="true">
          <Mail size={24} />
        </div>
        <p class="card__eyebrow">Verify email</p>
        <h1 id="resend-verification-title" class="card__title">Send a fresh verification link.</h1>
        <p class="card__sub">
          Enter the email you used to register. We'll show the same safe confirmation for every
          address.
        </p>
      </div>

      {#if viewState === "rate_limited"}
        <div class="banner banner--warning" role="alert">
          <Clock size={16} aria-hidden="true" />
          <span>{formError}</span>
        </div>
      {:else if viewState === "unavailable"}
        <div class="banner banner--error" role="alert">
          <TriangleAlert size={16} aria-hidden="true" />
          <span>{formError}</span>
        </div>
      {:else if formError}
        <div class="banner banner--error" role="alert">
          <TriangleAlert size={16} aria-hidden="true" />
          <span>{formError}</span>
        </div>
      {/if}

      <form onsubmit={handleSubmit} class="resend-form" novalidate>
        <Label.Root class="field-stack" for="email">
          <span>Email address</span>
          <div class="input-shell" class:input-shell--error={Boolean(fieldError)}>
            <Mail size={17} aria-hidden="true" />
            <input
              id="email"
              name="email"
              type="email"
              bind:value={email}
              autocomplete="email"
              placeholder="name@company.com"
              maxlength="255"
              disabled={submitting}
              aria-invalid={Boolean(fieldError)}
              aria-describedby={fieldError ? "email-error" : "resend-privacy-note"}
              required
            />
          </div>
        </Label.Root>
        {#if fieldError}
          <p id="email-error" class="field-error">{fieldError}</p>
        {/if}

        <button type="submit" class="submit-button" disabled={!canSubmit}>
          {#if submitting}
            <span class="spinner" aria-hidden="true"></span>
            Sending…
          {:else if cooldown > 0}
            Try again in {cooldown}s
          {:else}
            <Send size={17} aria-hidden="true" />
            Send verification email
          {/if}
        </button>
      </form>

      <div id="resend-privacy-note" class="verification-note">
        <ShieldCheck size={16} aria-hidden="true" />
        <span>
          For privacy, we never reveal whether an email is registered or already verified.
        </span>
      </div>

      <p class="card__switch">
        Already verified?
        <a href="/login">Sign in</a>
      </p>
    {/if}
  </div>
</section>

<style>
  .resend-stage {
    position: relative;
    isolation: isolate;
    width: min(1040px, calc(100vw - 32px));
    min-height: min(760px, calc(100dvh - 128px));
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(380px, 460px);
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
    min-height: 500px;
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
    max-width: 12ch;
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

  .resend-card {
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

  .resend-card--state {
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
  .field-error,
  .card__switch {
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

  .card__head,
  .state {
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
  }

  .card__head {
    margin-bottom: 1.35rem;
  }

  .state {
    align-items: center;
  }

  .icon-soft,
  .state-icon {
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

  .state-icon {
    width: 4rem;
    height: 4rem;
    margin-bottom: 1.1rem;
    border-radius: 24px;
  }

  .state-icon--success {
    border-color: var(--success-border);
    color: var(--success);
    background: var(--success-subtle);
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
    font-weight: 800;
  }

  .cooldown-pill {
    margin: 1rem 0 0;
    border: 1px solid var(--info-border);
    border-radius: 999px;
    padding: 0.45rem 0.75rem;
    color: var(--info);
    background: var(--info-subtle);
    font-size: 0.78rem;
    font-weight: 700;
  }

  .state-actions {
    display: flex;
    flex-direction: column;
    gap: 0.65rem;
    width: 100%;
    margin-top: 1.4rem;
  }

  .quiet-link {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 2.85rem;
    border-radius: 16px;
    color: var(--text-secondary);
    font-size: 0.9rem;
    font-weight: 800;
    text-decoration: none;
  }

  .quiet-link:hover {
    color: var(--brand-hover);
  }

  .banner {
    display: flex;
    align-items: flex-start;
    gap: 0.55rem;
    margin-bottom: 1rem;
    border-radius: 16px;
    padding: 0.75rem 0.85rem;
    font-size: 0.84rem;
    line-height: 1.45;
  }

  .banner--warning {
    border: 1px solid var(--warning-border);
    color: var(--warning);
    background: var(--warning-subtle);
  }

  .banner--error {
    border: 1px solid var(--error-border);
    color: var(--error);
    background: var(--error-subtle);
  }

  .resend-form {
    display: flex;
    flex-direction: column;
    gap: 0.85rem;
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

  .field-error {
    margin-top: -0.5rem;
    color: var(--error);
    font-size: 0.76rem;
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
    margin-top: 1rem;
    color: var(--text-secondary);
    font-size: 0.86rem;
  }

  .card__switch a {
    color: var(--brand-hover);
    font-weight: 800;
    text-decoration: none;
  }

  .card__switch a:hover {
    text-decoration: underline;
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
    .resend-stage {
      width: min(500px, calc(100vw - 32px));
      min-height: auto;
      grid-template-columns: 1fr;
      padding-block: 1rem;
    }

    .identity-panel {
      display: none;
    }
  }

  @media (max-width: 480px) {
    .resend-stage {
      width: min(100%, calc(100vw - 20px));
      padding-inline: 0;
    }

    .resend-card {
      border-radius: 22px;
    }
  }
</style>
