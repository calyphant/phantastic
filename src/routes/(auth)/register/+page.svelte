<!-- src/routes/(auth)/register/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { Label } from "bits-ui";
  import { onDestroy } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import PasswordGenerator from "$lib/components/ui/PasswordGenerator.svelte";
  import { Inbox, Lock, Mail, ShieldCheck, Sparkles, User } from "@lucide/svelte";
  import { toast } from "$lib/stores/toast.svelte";
  import type { AuthRegisterRequest } from "$lib/api/types";

  const api = createCalyphantApi();
  const REGISTER_COOLDOWN_SECONDS = 60;

  // Plan changes copy only; POST /register does not accept a plan field.
  const plan = $derived($page.url.searchParams.get("plan") ?? null);

  let name = $state("");
  let email = $state("");
  let password = $state("");
  let loading = $state(false);
  let checkInbox = $state(false);
  let errors = $state({ name: "", email: "", password: "", form: "" });
  let cooldown = $state(0);
  let cooldownTimer: ReturnType<typeof setInterval> | undefined;

  const pwdValid = $derived({
    length: password.length >= 8,
    lowercase: /[a-z]/.test(password),
    uppercase: /[A-Z]/.test(password),
    number: /[0-9]/.test(password),
    symbol: /[!@#$%^&*()_+\-=[\]{}|;':",.<>?]/.test(password),
  });

  const isStrongPassword = $derived(Object.values(pwdValid).every(Boolean));

  onDestroy(() => {
    if (cooldownTimer) clearInterval(cooldownTimer);
  });

  function startCooldown() {
    cooldown = REGISTER_COOLDOWN_SECONDS;
    if (cooldownTimer) clearInterval(cooldownTimer);
    cooldownTimer = setInterval(() => {
      cooldown = Math.max(0, cooldown - 1);
      if (cooldown === 0 && cooldownTimer) {
        clearInterval(cooldownTimer);
        cooldownTimer = undefined;
      }
    }, 1000);
  }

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
    errors = { name: "", email: "", password: "", form: "" };
    if (cooldown > 0) return;
    if (!validate()) return;

    loading = true;
    try {
      const body: AuthRegisterRequest = {
        full_name: name.trim(),
        email: email.trim(),
        password,
      };

      const result = await api.iam.auth.register(body);
      if (result.ok && result.meta.status === 202) {
        checkInbox = true;
        toast.success("Registration successful", "Please check your email to verify your account.");
        return;
      }

      if (!result.ok) {
        const failureType = api.iam.auth.classifyRegisterFailure(result);
        if (failureType === "rate_limited") {
          startCooldown();
          errors.form = "Too many attempts. Please wait before trying again.";
        } else if (failureType === "temporarily_unavailable") {
          errors.form = "Registration is temporarily unavailable. Please try again shortly.";
        } else if (failureType === "validation") {
          errors.form = "Check the signup details and try again.";
        } else {
          errors.form = result.error.error ?? "Something went wrong. Try again.";
        }
        toast.error("Registration failed", errors.form);
        return;
      }

      checkInbox = true;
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

<section class="signup-stage" aria-labelledby="signup-title">
  <div class="ambient-orbit ambient-orbit--blue" aria-hidden="true"></div>
  <div class="ambient-orbit ambient-orbit--green" aria-hidden="true"></div>

  <div class="identity-panel" aria-hidden="true">
    <div class="identity-card">
      <div class="identity-card__eyebrow">
        <span class="status-dot"></span>
        Verification-first onboarding
      </div>
      <h2>Start quiet. Build with clarity.</h2>
      <p>
        Calyphant opens with a verified identity, then guides every new workspace toward safe schema
        changes and focused data exploration.
      </p>
      <div class="identity-metrics">
        <span>Email verified</span>
        <span>No card needed</span>
        <span>Workspace ready</span>
      </div>
    </div>
  </div>

  {#if checkInbox}
    <div class="signup-card signup-card--inbox">
      <div class="brand-lockup brand-lockup--center">
        <div class="brand-mark" aria-hidden="true">
          <span class="brand-mark__core"></span>
        </div>
        <div>
          <p class="brand-kicker">Calyphant</p>
          <p class="brand-note">Verification sent</p>
        </div>
      </div>

      <div class="inbox-icon" aria-hidden="true">
        <Inbox size={34} />
      </div>

      <div class="card__head card__head--center">
        <p class="card__eyebrow">Almost there</p>
        <h1 id="signup-title" class="card__title">Check your inbox.</h1>
        <p class="card__sub">
          We sent a verification link to <strong class="email-highlight">{email}</strong>. Click it
          to activate your account — it’s good for 24 hours.
        </p>
      </div>

      <div class="inbox-tips">
        <p>No email yet? Check spam or request a fresh verification link.</p>
        <a href="/resend-verification?email={encodeURIComponent(email)}" class="secondary-action">
          Resend verification email
        </a>
      </div>

      <p class="card__switch">
        Already verified?
        <a href="/login">Sign in</a>
      </p>
    </div>
  {:else}
    <div class="signup-card">
      <div class="brand-lockup">
        <div class="brand-mark" aria-hidden="true">
          <span class="brand-mark__core"></span>
        </div>
        <div>
          <p class="brand-kicker">Calyphant</p>
          <p class="brand-note">Create a verified workspace identity</p>
        </div>
      </div>

      <div class="card__head">
        <p class="card__eyebrow">New workspace access</p>
        <h1 id="signup-title" class="card__title">
          {plan ? `Start your ${plan} plan softly.` : "Create your account calmly."}
        </h1>
        <p class="card__sub">
          {plan
            ? "A few verified details and your plan is ready for activation."
            : "Free forever on the starter plan. No credit card needed."}
        </p>
      </div>

      {#if plan}
        <div class="plan-badge">
          <Sparkles size={14} aria-hidden="true" />
          {plan.charAt(0).toUpperCase() + plan.slice(1)} plan selected
        </div>
      {/if}

      <form onsubmit={handleSubmit} class="signup-form" novalidate>
        <div class="form-title-row">
          <h2>Account details</h2>
          <span>Verification required</span>
        </div>

        {#if errors.form}
          <div class="form__error" role="alert">{errors.form}</div>
        {/if}

        <Label.Root class="field-stack" for="signup-name">
          <span>Full name</span>
          <div class="input-shell" class:input-shell--error={Boolean(errors.name)}>
            <User size={17} aria-hidden="true" />
            <input
              id="signup-name"
              name="full_name"
              type="text"
              bind:value={name}
              autocomplete="name"
              placeholder="Jane Doe"
              disabled={loading}
              aria-invalid={Boolean(errors.name)}
              aria-describedby={errors.name ? "signup-name-error" : undefined}
              required
            />
          </div>
        </Label.Root>
        {#if errors.name}
          <p id="signup-name-error" class="field-error">{errors.name}</p>
        {/if}

        <Label.Root class="field-stack" for="signup-email">
          <span>Your email</span>
          <div class="input-shell" class:input-shell--error={Boolean(errors.email)}>
            <Mail size={17} aria-hidden="true" />
            <input
              id="signup-email"
              name="email"
              type="email"
              bind:value={email}
              autocomplete="email"
              placeholder="name@company.com"
              disabled={loading}
              aria-invalid={Boolean(errors.email)}
              aria-describedby={errors.email ? "signup-email-error" : undefined}
              required
            />
          </div>
        </Label.Root>
        {#if errors.email}
          <p id="signup-email-error" class="field-error">{errors.email}</p>
        {/if}

        <Label.Root class="field-stack" for="signup-password">
          <span>Your password</span>
          <div class="input-shell" class:input-shell--error={Boolean(errors.password)}>
            <Lock size={17} aria-hidden="true" />
            <input
              id="signup-password"
              name="password"
              type="password"
              bind:value={password}
              autocomplete="new-password"
              placeholder="••••••••"
              disabled={loading}
              aria-invalid={Boolean(errors.password)}
              aria-describedby={errors.password ? "signup-password-error" : "signup-password-help"}
              required
            />
          </div>
        </Label.Root>
        {#if errors.password}
          <p id="signup-password-error" class="field-error">{errors.password}</p>
        {/if}

        <div id="signup-password-help" class="password-guidance" aria-live="polite">
          <span class:met={pwdValid.length}>8–128 chars</span>
          <span class:met={pwdValid.lowercase}>Lowercase</span>
          <span class:met={pwdValid.uppercase}>Uppercase</span>
          <span class:met={pwdValid.number}>Number</span>
          <span class:met={pwdValid.symbol}>Symbol</span>
        </div>

        <div class="password-tools">
          <PasswordGenerator onapply={applyGeneratedPassword} />
        </div>

        {#if cooldown > 0}
          <p class="cooldown" role="timer">Try creating an account again in {cooldown}s.</p>
        {/if}

        <button type="submit" class="submit-button" disabled={loading || cooldown > 0}>
          {#if loading}
            <span class="spinner" aria-hidden="true"></span>
            Creating your account…
          {:else if cooldown > 0}
            Try again in {cooldown}s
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

      <div class="verification-note">
        <ShieldCheck size={16} aria-hidden="true" />
        <span>We’ll send a verification link before opening your workspace.</span>
      </div>

      <p class="card__switch">
        Already have an account?
        <a href="/login">Sign in</a>
      </p>
    </div>
  {/if}
</section>

<style>
  .signup-stage {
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

  .signup-card {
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

  .signup-card--inbox {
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
  .card__switch,
  .cooldown,
  .field-error,
  .legal,
  .inbox-tips p,
  .verification-note {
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

  .inbox-icon {
    display: grid;
    place-items: center;
    width: 4rem;
    height: 4rem;
    margin: 0 auto 1.25rem;
    border: 1px solid var(--brand-border);
    border-radius: 24px;
    color: var(--brand);
    background: var(--brand-subtle);
    box-shadow: 0 14px 32px color-mix(in oklab, var(--brand) 18%, transparent);
  }

  .email-highlight {
    color: var(--text-primary);
    font-style: normal;
    font-weight: 700;
  }

  .inbox-tips {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.8rem;
    margin: 1.35rem 0;
    color: var(--text-secondary);
    font-size: 0.84rem;
  }

  .secondary-action {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 2.65rem;
    border: 1px solid var(--border);
    border-radius: 14px;
    padding: 0 1rem;
    color: var(--text-primary);
    background: var(--surface-subtle);
    font-size: 0.84rem;
    font-weight: 800;
    text-decoration: none;
    transition:
      border-color var(--duration-fast) var(--ease-out),
      background var(--duration-fast) var(--ease-out),
      color var(--duration-fast) var(--ease-out);
  }

  .secondary-action:hover {
    border-color: var(--brand);
    color: var(--brand);
    background: var(--brand-subtle);
  }

  .plan-badge {
    display: inline-flex;
    align-items: center;
    align-self: flex-start;
    gap: 0.45rem;
    margin-bottom: 1rem;
    border: 1px solid var(--brand-border);
    border-radius: 999px;
    padding: 0.45rem 0.75rem;
    color: var(--brand);
    background: var(--brand-subtle);
    font-size: 0.78rem;
    font-weight: 800;
  }

  .signup-form {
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

  .legal {
    color: var(--text-muted);
    font-size: 0.75rem;
    line-height: 1.5;
    text-align: center;
  }

  .legal a,
  .card__switch a {
    color: var(--brand);
    font-weight: 700;
    text-decoration: none;
  }

  .legal a:hover,
  .card__switch a:hover {
    color: var(--brand-hover);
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
    .signup-stage {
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
    .signup-stage {
      width: min(100%, calc(100vw - 20px));
      padding-inline: 0;
    }

    .signup-card {
      border-radius: 22px;
    }

    .form-title-row {
      align-items: flex-start;
      flex-direction: column;
      gap: 0.65rem;
    }
  }
</style>
