<!-- src/routes/(auth)/verify-email/+page.svelte -->
<script lang="ts">
  import { goto } from "$app/navigation";
  import { page } from "$app/stores";
  import { Label } from "bits-ui";
  import { onMount, untrack } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import { toast } from "$lib/stores/toast.svelte";
  import { persistAuthTokens } from "$lib/utils/auth-cookies";
  import {
    Check,
    Clock,
    Mail,
    RefreshCw,
    Send,
    ShieldCheck,
    TriangleAlert,
    X,
  } from "@lucide/svelte";

  const token = $derived($page.url.searchParams.get("token"));
  const api = createCalyphantApi();

  type State = "verifying" | "in_progress" | "success" | "expired" | "invalid" | "error";
  type RecoveryState = "idle" | "check_inbox" | "rate_limited" | "unavailable";

  const MAX_VERIFY_ATTEMPTS = 3;
  const VERIFY_RETRY_DELAY_MS = 1800;
  const RESEND_COOLDOWN_SECONDS = 60;

  let viewState = $state<State>("verifying");
  let recoveryState = $state<RecoveryState>("idle");
  let countdown = $state(5);
  let resendEmail = $state(untrack(() => $page.url.searchParams.get("email") ?? ""));
  let resendSubmitting = $state(false);
  let resendFieldError = $state("");
  let resendFormError = $state("");
  let cooldown = $state(0);
  let timer: ReturnType<typeof setInterval> | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let cooldownTimer: ReturnType<typeof setInterval> | undefined;

  const showRecovery = $derived(
    viewState === "expired" || viewState === "invalid" || viewState === "error"
  );
  const canResend = $derived(!resendSubmitting && cooldown === 0);

  function clearTimers() {
    if (timer) clearInterval(timer);
    if (retryTimer) clearTimeout(retryTimer);
    if (cooldownTimer) clearInterval(cooldownTimer);
  }

  function startSuccessRedirect() {
    countdown = 5;
    if (timer) clearInterval(timer);
    timer = setInterval(() => {
      countdown -= 1;
      if (countdown <= 0) {
        clearTimers();
        goto("/onboarding", { invalidateAll: true });
      }
    }, 1000);
  }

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

  function resetResendErrors() {
    resendFieldError = "";
    resendFormError = "";
  }

  function normalizeEmailInput(value: string) {
    return value.replace(/^\s+|\s+$/g, "");
  }

  function validateResendEmail(normalizedEmail: string): boolean {
    const validation = api.iam.auth.validateResendVerificationInput({ email: normalizedEmail });
    if (validation.valid) return true;

    resendFieldError = "Enter a valid email address under 255 characters.";
    return false;
  }

  async function submitResend() {
    resetResendErrors();
    if (cooldown > 0) return;

    const normalizedEmail = normalizeEmailInput(resendEmail);
    if (!validateResendEmail(normalizedEmail)) return;

    resendSubmitting = true;
    try {
      const result = await api.iam.auth.resendVerification({ email: normalizedEmail });
      if (result.ok) {
        resendEmail = normalizedEmail;
        recoveryState = "check_inbox";
        startCooldown();
        toast.success("Verification email requested", result.data.message);
        return;
      }

      const failureType = api.iam.auth.classifyResendVerificationFailure(result);
      if (failureType === "validation") {
        resendFieldError = "Enter a valid email address under 255 characters.";
      } else if (failureType === "rate_limited") {
        recoveryState = "rate_limited";
        resendFormError = "Too many resend attempts. Please wait before requesting another email.";
        startCooldown();
      } else if (failureType === "temporarily_unavailable") {
        recoveryState = "unavailable";
        resendFormError =
          "Resend verification is temporarily unavailable. Please try again shortly.";
      } else {
        resendFormError = result.error.error ?? "Couldn't send the email. Try again in a moment.";
      }

      toast.error("Couldn't send verification", resendFormError || resendFieldError);
    } catch {
      resendFormError = "Couldn't reach the server. Try again in a moment.";
      toast.error("Couldn't send verification", resendFormError);
    } finally {
      resendSubmitting = false;
    }
  }

  async function handleResendSubmit(e: SubmitEvent) {
    e.preventDefault();
    await submitResend();
  }

  onMount(() => {
    let active = true;

    async function verify(attempt: number) {
      if (!token) {
        viewState = "invalid";
        toast.error("Email verification failed", "Your verification link is invalid.");
        return;
      }

      viewState = attempt === 1 ? "verifying" : "in_progress";

      try {
        const result = await api.iam.auth.verifyEmail({ token });
        if (!active) return;

        if (result.ok) {
          persistAuthTokens(result.data);
          viewState = "success";
          startSuccessRedirect();
          return;
        }

        const failureType = api.iam.auth.classifyVerifyEmailFailure(result);
        if (failureType === "verification_in_progress" && attempt < MAX_VERIFY_ATTEMPTS) {
          viewState = "in_progress";
          retryTimer = setTimeout(() => void verify(attempt + 1), VERIFY_RETRY_DELAY_MS);
          return;
        }

        if (failureType === "token_invalid_or_expired") {
          viewState = "expired";
        } else if (failureType === "validation") {
          viewState = "invalid";
        } else {
          viewState = "error";
        }

        toast.error(
          "Email verification failed",
          result.error.error ?? "Please request a new verification email."
        );
      } catch {
        if (!active) return;
        viewState = "error";
        toast.error("Email verification failed", "Please request a new verification email.");
      }
    }

    void verify(1);

    return () => {
      active = false;
      clearTimers();
    };
  });
</script>

<svelte:head>
  <title>Verifying your email — Calyphant</title>
</svelte:head>

<section class="verify-stage" aria-labelledby="verify-email-title">
  <div class="ambient-orbit ambient-orbit--blue" aria-hidden="true"></div>
  <div class="ambient-orbit ambient-orbit--green" aria-hidden="true"></div>

  <div class="identity-panel" aria-hidden="true">
    <div class="identity-card">
      <div class="identity-card__eyebrow">
        <span class="status-dot"></span>
        Email verification
      </div>
      <h2>Confirm the door. Open the workspace.</h2>
      <p>
        Calyphant verifies the single-use email token, creates your default workspace, and sends you
        straight into onboarding.
      </p>
      <div class="identity-metrics">
        <span>Single-use link</span>
        <span>Workspace scoped</span>
        <span>Onboarding next</span>
      </div>
    </div>
  </div>

  <div class="verify-card" class:verify-card--state={viewState !== "success" && !showRecovery}>
    <div class="brand-lockup" class:brand-lockup--center={viewState !== "success" && !showRecovery}>
      <div class="brand-mark" aria-hidden="true">
        <span class="brand-mark__core"></span>
      </div>
      <div>
        <p class="brand-kicker">Calyphant</p>
        <p class="brand-note">
          {viewState === "success" ? "Email verified" : "Verification link"}
        </p>
      </div>
    </div>

    {#if viewState === "verifying"}
      <div class="state state--loading" role="status">
        <div class="state-icon state-icon--blue">
          <span class="spinner spinner--blue" aria-hidden="true"></span>
        </div>
        <p class="card__eyebrow">Checking link</p>
        <h1 id="verify-email-title" class="card__title">Verifying your email.</h1>
        <p class="card__sub">Hang tight while we confirm the token from your email.</p>
      </div>
    {:else if viewState === "in_progress"}
      <div class="state state--loading" role="status">
        <div class="state-icon state-icon--blue">
          <RefreshCw size={28} aria-hidden="true" />
        </div>
        <p class="card__eyebrow">Already running</p>
        <h1 id="verify-email-title" class="card__title">Verification already in progress.</h1>
        <p class="card__sub">We’re checking again automatically. Keep this tab open.</p>
      </div>
    {:else if viewState === "success"}
      <div class="state state--success" role="status">
        <div class="state-icon state-icon--success">
          <Check size={28} aria-hidden="true" />
        </div>
        <p class="card__eyebrow">Verified</p>
        <h1 id="verify-email-title" class="card__title">Your email is confirmed.</h1>
        <p class="card__sub">
          We created your workspace credentials. Taking you to onboarding in
          <strong>{countdown}s</strong>…
        </p>
        <div class="redirect-bar" aria-hidden="true">
          <div class="redirect-bar__fill"></div>
        </div>
        <a href="/onboarding" class="submit-link">Go to onboarding now</a>
      </div>
    {:else if showRecovery}
      <div class="recovery-shell">
        <div class="card__head">
          <div
            class="icon-soft"
            class:icon-soft--warn={viewState === "expired"}
            class:icon-soft--error={viewState !== "expired"}
            aria-hidden="true"
          >
            {#if viewState === "expired"}
              <Clock size={24} />
            {:else if viewState === "invalid"}
              <X size={24} />
            {:else}
              <TriangleAlert size={24} />
            {/if}
          </div>
          <p class="card__eyebrow">
            {viewState === "expired"
              ? "Expired link"
              : viewState === "invalid"
                ? "Invalid link"
                : "Verification paused"}
          </p>
          <h1 id="verify-email-title" class="card__title">
            {viewState === "expired"
              ? "Use the newest verification email."
              : viewState === "invalid"
                ? "This verification link doesn't work."
                : "We couldn't finish verification."}
          </h1>
          <p class="card__sub">
            {viewState === "expired"
              ? "Older verification links can expire or be replaced by a newer email. Request a fresh link below."
              : viewState === "invalid"
                ? "The link may be broken, already used, or no longer current. If your account is already verified, sign in."
                : "Try clicking your email link again, or request a fresh verification email with the form below."}
          </p>
        </div>

        {#if recoveryState === "check_inbox"}
          <div class="check-inbox" role="status">
            <div class="mini-icon mini-icon--success" aria-hidden="true">
              <Check size={18} />
            </div>
            <div>
              <h2>Check your inbox.</h2>
              <p>
                If <strong class="email-highlight">{resendEmail}</strong> is unverified, the newest usable
                link will arrive shortly. Use the newest email if more than one arrives.
              </p>
              {#if cooldown > 0}
                <p class="cooldown-pill" role="timer">
                  You can request another email in {cooldown}s.
                </p>
              {/if}
            </div>
          </div>
        {:else}
          {#if recoveryState === "rate_limited"}
            <div class="banner banner--warning" role="alert">
              <Clock size={16} aria-hidden="true" />
              <span>{resendFormError}</span>
            </div>
          {:else if recoveryState === "unavailable"}
            <div class="banner banner--error" role="alert">
              <TriangleAlert size={16} aria-hidden="true" />
              <span>{resendFormError}</span>
            </div>
          {:else if resendFormError}
            <div class="banner banner--error" role="alert">
              <TriangleAlert size={16} aria-hidden="true" />
              <span>{resendFormError}</span>
            </div>
          {/if}

          <form onsubmit={handleResendSubmit} class="resend-form" novalidate>
            <Label.Root class="field-stack" for="email">
              <span>Email address</span>
              <div class="input-shell" class:input-shell--error={Boolean(resendFieldError)}>
                <Mail size={17} aria-hidden="true" />
                <input
                  id="email"
                  name="email"
                  type="email"
                  bind:value={resendEmail}
                  autocomplete="email"
                  placeholder="name@company.com"
                  maxlength="255"
                  disabled={resendSubmitting}
                  aria-invalid={Boolean(resendFieldError)}
                  aria-describedby={resendFieldError ? "email-error" : "resend-privacy-note"}
                  required
                />
              </div>
            </Label.Root>
            {#if resendFieldError}
              <p id="email-error" class="field-error">{resendFieldError}</p>
            {/if}

            <button type="submit" class="submit-button" disabled={!canResend}>
              {#if resendSubmitting}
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
        {/if}

        <div id="resend-privacy-note" class="verification-note">
          <ShieldCheck size={16} aria-hidden="true" />
          <span>For privacy, resend responses never reveal whether an email is registered.</span>
        </div>

        <div class="state-actions">
          {#if recoveryState === "check_inbox"}
            <button
              type="button"
              class="submit-button"
              disabled={cooldown > 0}
              onclick={() => void submitResend()}
            >
              {cooldown > 0 ? `Try again in ${cooldown}s` : "Send another verification email"}
            </button>
          {/if}
          <a href="/login" class="quiet-link">Back to sign in</a>
        </div>
      </div>
    {/if}
  </div>
</section>

<style>
  .verify-stage {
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

  .verify-card {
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

  .verify-card--state {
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
  .field-error {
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

  .state--success {
    text-align: center;
  }

  .icon-soft,
  .state-icon,
  .mini-icon {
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

  .icon-soft--warn {
    border-color: var(--warning-border);
    color: var(--warning);
    background: var(--warning-subtle);
  }

  .icon-soft--error {
    border-color: var(--error-border);
    color: var(--error);
    background: var(--error-subtle);
  }

  .state-icon {
    width: 4rem;
    height: 4rem;
    margin-bottom: 1.1rem;
    border-radius: 24px;
  }

  .state-icon--success,
  .mini-icon--success {
    border-color: var(--success-border);
    color: var(--success);
    background: var(--success-subtle);
  }

  .state-icon--blue {
    border-color: var(--brand-border);
    color: var(--brand);
    background: var(--brand-subtle);
  }

  .mini-icon {
    flex: 0 0 auto;
    width: 2.4rem;
    height: 2.4rem;
    border-radius: 14px;
    box-shadow: none;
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

  .redirect-bar {
    overflow: hidden;
    width: 100%;
    height: 0.4rem;
    margin-top: 1.4rem;
    border-radius: 999px;
    background: var(--surface-subtle);
  }

  .redirect-bar__fill {
    width: 100%;
    height: 100%;
    border-radius: inherit;
    background: var(--success);
    transform-origin: left;
    animation: redirect-fill 5000ms linear forwards;
  }

  .submit-link,
  .submit-button,
  .quiet-link {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 3.1rem;
    border-radius: 16px;
    font-size: 0.96rem;
    font-weight: 800;
    text-decoration: none;
  }

  .submit-link,
  .submit-button {
    width: 100%;
    border: 0;
    color: white;
    background: linear-gradient(
      135deg,
      color-mix(in oklab, var(--brand) 92%, white),
      var(--brand-hover)
    );
    box-shadow: 0 14px 28px color-mix(in oklab, var(--brand) 26%, transparent);
  }

  .submit-link {
    margin-top: 1.35rem;
  }

  .submit-button {
    gap: 0.55rem;
    margin-top: 0.2rem;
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

  .submit-button:disabled {
    cursor: not-allowed;
    opacity: 0.62;
  }

  .quiet-link {
    color: var(--text-secondary);
  }

  .quiet-link:hover {
    color: var(--brand-hover);
  }

  .recovery-shell {
    display: flex;
    flex-direction: column;
  }

  .check-inbox {
    display: flex;
    gap: 0.85rem;
    margin: 1rem 0 0;
    border: 1px solid var(--success-border);
    border-radius: 18px;
    padding: 0.9rem;
    color: var(--success);
    background: var(--success-subtle);
  }

  .check-inbox h2,
  .check-inbox p {
    margin: 0;
  }

  .check-inbox h2 {
    color: var(--text-primary);
    font-size: 0.96rem;
  }

  .check-inbox p {
    margin-top: 0.2rem;
    color: var(--text-secondary);
    font-size: 0.82rem;
    line-height: 1.45;
  }

  .email-highlight {
    color: var(--text-primary);
    font-weight: 800;
  }

  .cooldown-pill {
    display: inline-flex;
    margin: 0.7rem 0 0;
    border: 1px solid var(--info-border);
    border-radius: 999px;
    padding: 0.35rem 0.6rem;
    color: var(--info);
    background: var(--info-subtle);
    font-size: 0.76rem;
    font-weight: 700;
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

  .state-actions {
    display: flex;
    flex-direction: column;
    gap: 0.65rem;
    width: 100%;
    margin-top: 1rem;
  }

  .spinner {
    width: 1rem;
    height: 1rem;
    border: 2px solid rgba(255, 255, 255, 0.36);
    border-top-color: white;
    border-radius: 999px;
    animation: spin 700ms linear infinite;
  }

  .spinner--blue {
    width: 1.4rem;
    height: 1.4rem;
    border-color: color-mix(in oklab, var(--brand) 24%, transparent);
    border-top-color: var(--brand);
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

  @keyframes redirect-fill {
    from {
      transform: scaleX(0);
    }
    to {
      transform: scaleX(1);
    }
  }

  @media (max-width: 860px) {
    .verify-stage {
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
    .verify-stage {
      width: min(100%, calc(100vw - 20px));
      padding-inline: 0;
    }

    .verify-card {
      border-radius: 22px;
    }

    .check-inbox {
      flex-direction: column;
    }
  }
</style>
