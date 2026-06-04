<!-- src/routes/(auth)/reset-password/+page.svelte -->
<script lang="ts">
  import { goto } from "$app/navigation";
  import { page } from "$app/stores";
  import { Label } from "bits-ui";
  import { onDestroy, onMount } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import PasswordGenerator from "$lib/components/ui/PasswordGenerator.svelte";
  import { Check, Clock, KeyRound, Lock, ShieldCheck, TriangleAlert, X } from "@lucide/svelte";
  import { toast } from "$lib/stores/toast.svelte";
  import { clearAuthTokens } from "$lib/utils/auth-cookies";

  const token = $derived($page.url.searchParams.get("token") ?? "");
  const api = createCalyphantApi();

  type PageState =
    | "idle"
    | "loading"
    | "success"
    | "invalid"
    | "rate_limited"
    | "unavailable"
    | "support";

  let viewState = $state<PageState>("loading");
  let redirectTimer: ReturnType<typeof setTimeout> | null = null;

  onMount(() => {
    if (token) {
      viewState = "idle";
    } else {
      viewState = "invalid";
    }
  });

  let password = $state("");
  let confirm = $state("");
  let submitting = $state(false);
  let errors = $state({ password: "", confirm: "", form: "" });

  const pwdValid = $derived({
    length: password.length >= 8 && password.length <= 128,
    lowercase: /[a-z]/.test(password),
    uppercase: /[A-Z]/.test(password),
    number: /[0-9]/.test(password),
    symbol: /[!@#$%^&*()_+\-=[\]{}|;':",.<>?]/.test(password),
  });

  function clearRedirectTimer() {
    if (redirectTimer) {
      clearTimeout(redirectTimer);
      redirectTimer = null;
    }
  }

  onDestroy(clearRedirectTimer);

  function validate(): boolean {
    const e = { password: "", confirm: "", form: "" };
    let ok = true;
    const inputValidation = api.iam.auth.validateResetPasswordInput({
      token,
      new_password: password,
    });

    if (inputValidation.errors.some((entry) => entry.includes("token"))) {
      e.form = "This reset link is invalid or expired. Request a fresh password reset email.";
      viewState = "invalid";
      ok = false;
    }
    if (inputValidation.errors.some((entry) => entry.includes("password"))) {
      e.password = "Password must be 8–128 characters.";
      ok = false;
    }
    if (!confirm) {
      e.confirm = "Please confirm your new password.";
      ok = false;
    } else if (password !== confirm) {
      e.confirm = "Passwords don't match.";
      ok = false;
    }
    errors = e;
    return ok;
  }

  async function handleSubmit(e: SubmitEvent) {
    e.preventDefault();
    errors = { password: "", confirm: "", form: "" };
    if (!validate()) return;

    submitting = true;
    try {
      const payload = { token, new_password: password };
      const result = await api.iam.auth.resetPassword(payload);

      if (result.ok) {
        clearAuthTokens();
        viewState = "success";
        toast.success("Password updated!", "Sign in with your new password.");
        clearRedirectTimer();
        redirectTimer = setTimeout(() => goto("/login?reset=1"), 2500);
      } else {
        const failureType = api.iam.auth.classifyResetPasswordFailure(result);
        if (failureType === "token_invalid_or_expired" || failureType === "validation") {
          viewState = "invalid";
        } else if (failureType === "user_not_found") {
          viewState = "support";
        } else if (failureType === "rate_limited") {
          viewState = "rate_limited";
        } else if (failureType === "temporarily_unavailable") {
          viewState = "unavailable";
        } else {
          errors.form = result.error.error ?? "Something went wrong. Try again.";
        }
      }
    } catch {
      errors.form = "Couldn't reach the server. Try again.";
    } finally {
      submitting = false;
    }
  }

  function applyGeneratedPassword(pwd: string) {
    password = pwd;
    confirm = pwd;
  }
</script>

<svelte:head>
  <title>Set new password — Calyphant</title>
</svelte:head>

<section class="reset-stage" aria-labelledby="reset-password-title">
  <div class="ambient-orbit ambient-orbit--blue" aria-hidden="true"></div>
  <div class="ambient-orbit ambient-orbit--green" aria-hidden="true"></div>

  <div class="identity-panel" aria-hidden="true">
    <div class="identity-card">
      <div class="identity-card__eyebrow">
        <span class="status-dot"></span>
        Token-based password reset
      </div>
      <h2>Set a new key. Keep the old one closed.</h2>
      <p>
        Calyphant consumes each reset token once, updates the password, and invalidates older
        sessions before sending you back to sign in.
      </p>
      <div class="identity-metrics">
        <span>Single-use token</span>
        <span>Old tokens cleared</span>
        <span>Manual sign in</span>
      </div>
    </div>
  </div>

  <div class="reset-card" class:reset-card--state={viewState !== "idle"}>
    <div class="brand-lockup" class:brand-lockup--center={viewState !== "idle"}>
      <div class="brand-mark" aria-hidden="true">
        <span class="brand-mark__core"></span>
      </div>
      <div>
        <p class="brand-kicker">Calyphant</p>
        <p class="brand-note">
          {viewState === "success" ? "Password updated" : "Secure password reset"}
        </p>
      </div>
    </div>

    {#if viewState === "loading"}
      <div class="state" role="status">
        <div class="state-icon state-icon--blue">
          <span class="spinner spinner--blue" aria-hidden="true"></span>
        </div>
        <p class="card__eyebrow">Preparing reset</p>
        <h1 id="reset-password-title" class="card__title">Checking your reset link.</h1>
        <p class="card__sub">One quiet moment while we prepare the password form.</p>
      </div>
    {:else if viewState === "invalid"}
      <div class="state" role="alert">
        <div class="state-icon state-icon--error">
          <X size={28} aria-hidden="true" />
        </div>
        <p class="card__eyebrow">Invalid link</p>
        <h1 id="reset-password-title" class="card__title">Use the newest password-reset email.</h1>
        <p class="card__sub">
          This link may be invalid, expired, already used, or replaced by a newer reset email.
          Request a fresh link if you are not sure.
        </p>
        <div class="state-actions">
          <a href="/forgot-password" class="submit-link">Request a new link</a>
          <a href="/login" class="quiet-link">Back to sign in</a>
        </div>
      </div>
    {:else if viewState === "success"}
      <div class="state" role="status">
        <div class="state-icon state-icon--success">
          <Check size={28} aria-hidden="true" />
        </div>
        <p class="card__eyebrow">Password updated</p>
        <h1 id="reset-password-title" class="card__title">Your new password is set.</h1>
        <p class="card__sub">
          Old sessions were cleared. Taking you back to sign in with your new password…
        </p>
        <div class="redirect-bar" aria-hidden="true">
          <div class="redirect-bar__fill"></div>
        </div>
      </div>
    {:else if viewState === "rate_limited"}
      <div class="state" role="alert">
        <div class="state-icon state-icon--warn">
          <Clock size={28} aria-hidden="true" />
        </div>
        <p class="card__eyebrow">Too many attempts</p>
        <h1 id="reset-password-title" class="card__title">Pause before trying again.</h1>
        <p class="card__sub">Wait a moment, then try the newest password-reset email again.</p>
        <div class="state-actions">
          <a href="/forgot-password" class="submit-link">Start over</a>
          <a href="/login" class="quiet-link">Back to sign in</a>
        </div>
      </div>
    {:else if viewState === "unavailable"}
      <div class="state" role="alert">
        <div class="state-icon state-icon--error">
          <TriangleAlert size={28} aria-hidden="true" />
        </div>
        <p class="card__eyebrow">Temporarily unavailable</p>
        <h1 id="reset-password-title" class="card__title">Password reset is paused.</h1>
        <p class="card__sub">Try again shortly. We fail closed before consuming the reset token.</p>
        <div class="state-actions">
          <a href="/forgot-password" class="submit-link">Request a new link</a>
          <a href="/login" class="quiet-link">Back to sign in</a>
        </div>
      </div>
    {:else if viewState === "support"}
      <div class="state" role="alert">
        <div class="state-icon state-icon--warn">
          <TriangleAlert size={28} aria-hidden="true" />
        </div>
        <p class="card__eyebrow">Reset could not finish</p>
        <h1 id="reset-password-title" class="card__title">Restart recovery or contact support.</h1>
        <p class="card__sub">
          The account was unavailable after the token was consumed. Contact support or restart
          recovery.
        </p>
        <div class="state-actions">
          <a href="/forgot-password" class="submit-link">Start over</a>
          <a href="/login" class="quiet-link">Back to sign in</a>
        </div>
      </div>
    {:else}
      <div class="card__head">
        <div class="icon-soft" aria-hidden="true">
          <KeyRound size={24} />
        </div>
        <p class="card__eyebrow">New password</p>
        <h1 id="reset-password-title" class="card__title">Choose a fresh password.</h1>
        <p class="card__sub">
          Set a new password for your Calyphant account. The reset link is single-use.
        </p>
      </div>

      <form onsubmit={handleSubmit} class="reset-form" novalidate>
        <div class="form-title-row">
          <h2>Reset credentials</h2>
          <span>Single-use token</span>
        </div>

        {#if errors.form}
          <div class="form__error" role="alert">{errors.form}</div>
        {/if}

        <Label.Root class="field-stack" for="new-password">
          <span>New password</span>
          <div class="input-shell" class:input-shell--error={Boolean(errors.password)}>
            <Lock size={17} aria-hidden="true" />
            <input
              id="new-password"
              name="new_password"
              type="password"
              bind:value={password}
              autocomplete="new-password"
              placeholder="••••••••"
              disabled={submitting}
              aria-invalid={Boolean(errors.password)}
              aria-describedby={errors.password ? "new-password-error" : "password-guidance"}
              required
            />
          </div>
        </Label.Root>
        {#if errors.password}
          <p id="new-password-error" class="field-error">{errors.password}</p>
        {/if}

        <Label.Root class="field-stack" for="confirm-password">
          <span>Confirm password</span>
          <div class="input-shell" class:input-shell--error={Boolean(errors.confirm)}>
            <ShieldCheck size={17} aria-hidden="true" />
            <input
              id="confirm-password"
              name="confirm_password"
              type="password"
              bind:value={confirm}
              autocomplete="new-password"
              placeholder="••••••••"
              disabled={submitting}
              aria-invalid={Boolean(errors.confirm)}
              aria-describedby={errors.confirm ? "confirm-password-error" : undefined}
              required
            />
          </div>
        </Label.Root>
        {#if errors.confirm}
          <p id="confirm-password-error" class="field-error">{errors.confirm}</p>
        {/if}

        <div id="password-guidance" class="password-guidance" aria-live="polite">
          <span class:met={pwdValid.length}>8–128 chars</span>
          <span class:met={pwdValid.lowercase}>Lowercase</span>
          <span class:met={pwdValid.uppercase}>Uppercase</span>
          <span class:met={pwdValid.number}>Number</span>
          <span class:met={pwdValid.symbol}>Symbol</span>
        </div>

        <div class="password-tools">
          <PasswordGenerator onapply={applyGeneratedPassword} />
        </div>

        <button type="submit" class="submit-button" disabled={submitting}>
          {#if submitting}
            <span class="spinner" aria-hidden="true"></span>
            Updating password…
          {:else}
            Update password
          {/if}
        </button>
      </form>

      <div class="reset-note">
        <ShieldCheck size={16} aria-hidden="true" />
        <span>After reset, sign in manually. We will not authenticate automatically.</span>
      </div>
    {/if}
  </div>
</section>

<style>
  .reset-stage {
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

  .reset-card {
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

  .reset-card--state {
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

  .state-icon--warn {
    border-color: var(--warning-border);
    color: var(--warning);
    background: var(--warning-subtle);
  }

  .state-icon--error {
    border-color: var(--error-border);
    color: var(--error);
    background: var(--error-subtle);
  }

  .state-icon--blue {
    border-color: var(--brand-border);
    color: var(--brand);
    background: var(--brand-subtle);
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

  .state-actions {
    display: flex;
    flex-direction: column;
    gap: 0.65rem;
    width: 100%;
    margin-top: 1.4rem;
  }

  .submit-link,
  .quiet-link {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 2.85rem;
    border-radius: 16px;
    font-size: 0.9rem;
    font-weight: 800;
    text-decoration: none;
  }

  .submit-link {
    color: white;
    background: linear-gradient(
      135deg,
      color-mix(in oklab, var(--brand) 92%, white),
      var(--brand-hover)
    );
    box-shadow: 0 14px 28px color-mix(in oklab, var(--brand) 26%, transparent);
  }

  .quiet-link {
    color: var(--text-secondary);
  }

  .quiet-link:hover {
    color: var(--brand-hover);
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
    animation: redirect-fill 2500ms linear forwards;
  }

  .reset-form {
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

  .field-error {
    margin-top: -0.5rem;
    color: var(--error);
    font-size: 0.76rem;
  }

  .password-guidance {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    margin-top: -0.25rem;
  }

  .password-guidance span {
    border: 1px solid var(--border);
    border-radius: 999px;
    padding: 0.28rem 0.5rem;
    color: var(--text-muted);
    background: var(--surface-subtle);
    font-size: 0.68rem;
    font-weight: 800;
  }

  .password-guidance span.met {
    border-color: var(--success-border);
    color: var(--success);
    background: var(--success-subtle);
  }

  .password-tools {
    margin-top: 0.15rem;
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

  .spinner--blue {
    border-color: color-mix(in oklab, var(--brand) 24%, transparent);
    border-top-color: var(--brand);
  }

  .reset-note {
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
    .reset-stage {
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
    .reset-stage {
      width: min(100%, calc(100vw - 20px));
      padding-inline: 0;
    }

    .reset-card {
      border-radius: 22px;
    }

    .form-title-row {
      align-items: flex-start;
      flex-direction: column;
      gap: 0.65rem;
    }
  }
</style>
