<!-- src/routes/(auth)/login/+page.svelte -->
<script lang="ts">
  import { goto } from "$app/navigation";
  import { Checkbox, Label } from "bits-ui";
  import { onDestroy, untrack } from "svelte";
  import { page } from "$app/stores";
  import { createCalyphantApi } from "$lib/api";
  import { Check, Lock, Mail, ShieldCheck } from "@lucide/svelte";
  import { toast } from "$lib/stores/toast.svelte";
  import { persistAuthTokens } from "$lib/utils/auth-cookies";

  const api = createCalyphantApi();
  const LOGIN_COOLDOWN_SECONDS = 60;

  // Read URL flags
  const redirectTo = $derived.by(() => sanitizeRedirect($page.url.searchParams.get("redirect")));
  const needsVerify = $derived($page.url.searchParams.get("requires_verification") === "1");
  const justVerified = $derived($page.url.searchParams.get("verified") === "1");
  const justReset = $derived($page.url.searchParams.get("reset") === "1");

  let email = $state(untrack(() => $page.url.searchParams.get("email") ?? ""));
  let password = $state("");
  let loading = $state(false);
  let rememberMe = $state(true);
  let errors = $state({ email: "", password: "", form: "" });
  let cooldown = $state(0);
  let cooldownTimer: ReturnType<typeof setInterval> | undefined;

  onDestroy(() => {
    if (cooldownTimer) clearInterval(cooldownTimer);
  });

  function startCooldown() {
    cooldown = LOGIN_COOLDOWN_SECONDS;
    if (cooldownTimer) clearInterval(cooldownTimer);
    cooldownTimer = setInterval(() => {
      cooldown = Math.max(0, cooldown - 1);
      if (cooldown === 0 && cooldownTimer) {
        clearInterval(cooldownTimer);
        cooldownTimer = undefined;
      }
    }, 1000);
  }

  function sanitizeRedirect(target: string | null): string {
    if (!target) return "/workspaces";
    if (!target.startsWith("/") || target.startsWith("//")) return "/workspaces";
    if (target.startsWith("/w/")) return "/workspaces";
    return target;
  }

  async function handleSubmit(e: SubmitEvent) {
    e.preventDefault();
    errors = { email: "", password: "", form: "" };
    if (cooldown > 0) return;

    const normalizedEmail = email.trim();
    const validation = api.iam.auth.validateLoginInput({ email: normalizedEmail, password });
    if (!validation.valid) {
      if (validation.errors.some((entry) => entry.includes("email"))) {
        errors.email = "Please enter a valid email.";
      }
      if (validation.errors.some((entry) => entry.includes("password"))) {
        errors.password = "Password must be 8–128 characters.";
      }
      return;
    }

    loading = true;
    try {
      const result = await api.iam.auth.login({ email: normalizedEmail, password });

      if (!result.ok) {
        const failureType = api.iam.auth.classifyLoginFailure(result);
        if (failureType === "requires_verification") {
          await goto(`/login?requires_verification=1&email=${encodeURIComponent(normalizedEmail)}`);
          return;
        }
        if (failureType === "rate_limited") {
          startCooldown();
          errors.form = "Too many login attempts. Please wait before trying again.";
          return;
        }
        if (failureType === "temporarily_unavailable") {
          errors.form = "Login is temporarily unavailable. Please try again shortly.";
          return;
        }
        if (failureType === "account_inactive") {
          errors.form = "This account is inactive. Contact support if you think this is a mistake.";
          return;
        }
        if (failureType === "account_blocked") {
          errors.form = "This account cannot sign in yet. Check your email or contact support.";
          return;
        }
        errors.form = "Wrong email or password. Give it another try.";
        return;
      }

      persistAuthTokens(result.data, { remember: rememberMe });
      toast.success("Welcome back!", "Logging you in…");
      await goto(redirectTo, { invalidateAll: true });
    } catch {
      errors.form = "Something went wrong on our end. Try again in a moment.";
    } finally {
      loading = false;
    }
  }
</script>

<svelte:head>
  <title>Sign in — Calyphant</title>
</svelte:head>

<section class="login-stage" aria-labelledby="login-title">
  <div class="ambient-orbit ambient-orbit--blue" aria-hidden="true"></div>
  <div class="ambient-orbit ambient-orbit--green" aria-hidden="true"></div>

  <div class="identity-panel" aria-hidden="true">
    <div class="identity-card">
      <div class="identity-card__eyebrow">
        <span class="status-dot"></span>
        Workspace identity online
      </div>
      <h2>Soft access for precise data work.</h2>
      <p>
        Calyphant keeps the path into your database workspace calm, verified, and ready for
        schema-heavy days.
      </p>
      <div class="identity-metrics">
        <span>JWT aware</span>
        <span>Workspace scoped</span>
        <span>Email verified</span>
      </div>
    </div>
  </div>

  <div class="login-card">
    <div class="brand-lockup">
      <div class="brand-mark" aria-hidden="true">
        <span class="brand-mark__core"></span>
      </div>
      <div>
        <p class="brand-kicker">Calyphant</p>
        <p class="brand-note">Secure workspace sign in</p>
      </div>
    </div>

    <div class="card__head">
      <p class="card__eyebrow">Welcome back</p>
      <h1 id="login-title" class="card__title">Sign in without the noise.</h1>
      <p class="card__sub">Use your verified Calyphant identity to open your workspace.</p>
    </div>

    {#if justVerified}
      <div class="banner banner--success" role="status">
        <Check size={16} aria-hidden="true" />
        <span>Email verified — you're good to go.</span>
      </div>
    {/if}

    {#if justReset}
      <div class="banner banner--success" role="status">
        <Check size={16} aria-hidden="true" />
        <span>Password updated. Sign in with your new one.</span>
      </div>
    {/if}

    {#if needsVerify}
      <div class="banner banner--warning" role="status">
        <ShieldCheck size={16} aria-hidden="true" />
        <span>
          Verify your email before signing in.
          <a href="/resend-verification?email={encodeURIComponent(email)}">Send the link again</a>.
        </span>
      </div>
    {/if}

    <form onsubmit={handleSubmit} class="login-form" novalidate>
      <div class="form-title-row">
        <h2>Account access</h2>
        <span>Protected session</span>
      </div>

      {#if errors.form}
        <div class="form__error" role="alert">{errors.form}</div>
      {/if}

      <Label.Root class="field-stack" for="login-email">
        <span>Your email</span>
        <div class="input-shell" class:input-shell--error={Boolean(errors.email)}>
          <Mail size={17} aria-hidden="true" />
          <input
            id="login-email"
            name="email"
            type="email"
            bind:value={email}
            autocomplete="email"
            placeholder="name@company.com"
            disabled={loading}
            aria-invalid={Boolean(errors.email)}
            aria-describedby={errors.email ? "login-email-error" : undefined}
            required
          />
        </div>
      </Label.Root>
      {#if errors.email}
        <p id="login-email-error" class="field-error">{errors.email}</p>
      {/if}

      <Label.Root class="field-stack" for="login-password">
        <span>Your password</span>
        <div class="input-shell" class:input-shell--error={Boolean(errors.password)}>
          <Lock size={17} aria-hidden="true" />
          <input
            id="login-password"
            name="password"
            type="password"
            bind:value={password}
            autocomplete="current-password"
            placeholder="••••••••"
            disabled={loading}
            aria-invalid={Boolean(errors.password)}
            aria-describedby={errors.password ? "login-password-error" : undefined}
            required
          />
        </div>
      </Label.Root>
      {#if errors.password}
        <p id="login-password-error" class="field-error">{errors.password}</p>
      {/if}

      <div class="form-options">
        <div class="remember-row">
          <Checkbox.Root
            id="remember-session"
            name="remember"
            bind:checked={rememberMe}
            disabled={loading}
            class="remember-box"
            aria-label="Keep me signed in"
          >
            <span class="remember-box__surface" class:remember-box__surface--checked={rememberMe}>
              {#if rememberMe}
                <Check size={12} aria-hidden="true" />
              {/if}
            </span>
          </Checkbox.Root>
          <Label.Root for="remember-session" class="remember-label">Keep me signed in</Label.Root>
        </div>
        <a href="/forgot-password" class="forgot-link">Forgot password?</a>
      </div>

      {#if cooldown > 0}
        <p class="cooldown" role="timer">Try signing in again in {cooldown}s.</p>
      {/if}

      <button type="submit" class="submit-button" disabled={loading || cooldown > 0}>
        {#if loading}
          <span class="spinner" aria-hidden="true"></span>
          Signing in…
        {:else if cooldown > 0}
          Try again in {cooldown}s
        {:else}
          Sign in
        {/if}
      </button>
    </form>

    <p class="card__switch">
      Don’t have an account yet?
      <a href="/register">Create one free</a>
    </p>
  </div>
</section>

<style>
  .login-stage {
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

  .login-card {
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

  .brand-lockup {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    margin-bottom: 2rem;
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
  .card__switch,
  .cooldown,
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

  .card__head {
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
    margin-bottom: 1.35rem;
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

  .banner {
    display: flex;
    align-items: flex-start;
    gap: 0.65rem;
    margin-bottom: 0.8rem;
    padding: 0.82rem 0.9rem;
    border: 1px solid;
    border-radius: 16px;
    font-size: 0.84rem;
    line-height: 1.45;
    animation: banner-in 180ms var(--ease-out) both;
  }

  .banner svg {
    flex-shrink: 0;
    margin-top: 0.1rem;
  }

  .banner--success {
    color: var(--success);
    border-color: var(--success-border);
    background: var(--success-subtle);
  }

  .banner--warning {
    color: var(--warning);
    border-color: var(--warning-border);
    background: var(--warning-subtle);
  }

  .banner--warning a {
    color: var(--warning);
    font-weight: 700;
  }

  .login-form {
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

  .form-options {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    margin-top: 0.15rem;
  }

  .remember-row {
    display: flex;
    align-items: center;
    gap: 0.55rem;
  }

  .remember-box {
    border: 0;
    padding: 0;
    background: transparent;
  }

  .remember-box__surface {
    display: grid;
    place-items: center;
    width: 1.05rem;
    height: 1.05rem;
    border: 1px solid var(--border-strong);
    border-radius: 5px;
    color: white;
    background: var(--surface);
    transition:
      border-color var(--duration-fast) var(--ease-out),
      background var(--duration-fast) var(--ease-out),
      box-shadow var(--duration-fast) var(--ease-out);
  }

  .remember-box:focus-visible .remember-box__surface {
    outline: 2px solid var(--brand);
    outline-offset: 2px;
  }

  .remember-box__surface--checked {
    border-color: var(--brand);
    background: var(--brand);
    box-shadow: 0 0 0 4px var(--brand-subtle);
  }

  .remember-label,
  .forgot-link,
  .card__switch {
    color: var(--text-secondary);
    font-size: 0.82rem;
  }

  .remember-label {
    cursor: pointer;
  }

  .forgot-link,
  .card__switch a {
    color: var(--brand);
    font-weight: 700;
    text-decoration: none;
  }

  .forgot-link:hover,
  .card__switch a:hover,
  .banner--warning a:hover {
    color: var(--brand-hover);
  }

  .cooldown {
    color: var(--text-secondary);
    font-size: 0.82rem;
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

  .card__switch {
    margin-top: 1.2rem;
    text-align: center;
  }

  .card__switch a {
    margin-left: 0.25rem;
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

  @keyframes banner-in {
    from {
      opacity: 0;
      transform: translateY(-4px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  @media (max-width: 860px) {
    .login-stage {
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
    .login-stage {
      width: min(100%, calc(100vw - 20px));
      padding-inline: 0;
    }

    .login-card {
      border-radius: 22px;
    }

    .form-options {
      align-items: flex-start;
      flex-direction: column;
      gap: 0.75rem;
    }
  }
</style>
