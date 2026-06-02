<!-- src/routes/(auth)/login/+page.svelte -->
<script lang="ts">
  import { goto } from "$app/navigation";
  import { onDestroy, untrack } from "svelte";
  import { page } from "$app/stores";
  import { createCalyphantApi } from "$lib/api";
  import EmailInput from "$lib/components/ui/EmailInput.svelte";
  import PasswordInput from "$lib/components/ui/PasswordInput.svelte";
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

      persistAuthTokens(result.data);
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

<div class="card">
  <!-- Identity mark -->
  <div class="card__head">
    <h1 class="card__title">Welcome back</h1>
    <p class="card__sub">Sign in to your account</p>
  </div>

  <!-- Inline banners -->
  {#if justVerified}
    <div class="banner banner--success">
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"><circle cx="12" cy="12" r="10" /><path d="m9 12 2 2 4-4" /></svg
      >
      Email verified — you're good to go!
    </div>
  {/if}
  {#if justReset}
    <div class="banner banner--success">
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"><circle cx="12" cy="12" r="10" /><path d="m9 12 2 2 4-4" /></svg
      >
      Password updated. Sign in with your new one.
    </div>
  {/if}
  {#if needsVerify}
    <div class="banner banner--warning">
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        ><path
          d="m10.29 3.86-8.3 14.38A1 1 0 0 0 2.82 20h16.36a1 1 0 0 0 .83-1.76L11.71 3.86a1 1 0 0 0-1.42 0Z"
        /><line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" /></svg
      >
      <span>
        Check your inbox — we sent you a verification link.
        <a href="/resend-verification?email={encodeURIComponent(email)}">Didn't get it?</a>
      </span>
    </div>
  {/if}

  <form onsubmit={handleSubmit} class="form" novalidate>
    {#if errors.form}
      <div class="form__error" role="alert">{errors.form}</div>
    {/if}

    <EmailInput bind:value={email} error={errors.email} />

    <div class="password-group">
      <PasswordInput
        bind:value={password}
        error={errors.password}
        label="Password"
        autocomplete="current-password"
        showStrength={false}
      />
      <a href="/forgot-password" class="forgot-link">Forgot your password?</a>
    </div>

    {#if cooldown > 0}
      <p class="cooldown" role="timer">Try signing in again in {cooldown}s.</p>
    {/if}

    <button type="submit" class="btn-primary" disabled={loading || cooldown > 0}>
      {#if loading}
        <span class="spinner"></span>
        Signing in…
      {:else if cooldown > 0}
        Try again in {cooldown}s
      {:else}
        Sign in
      {/if}
    </button>
  </form>

  <p class="card__switch">
    Don't have an account?
    <a href="/register">Create one free</a>
  </p>
</div>

<style>
  .card {
    width: 100%;
    max-width: 420px;
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: 16px;
    padding: 2.25rem 2rem;
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
    box-shadow:
      0 0 0 1px rgba(59, 130, 246, 0.06),
      0 20px 60px rgba(0, 0, 0, 0.35),
      0 4px 12px rgba(0, 0, 0, 0.2);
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

  .card__head {
    text-align: center;
  }

  .card__title {
    font-family: var(--font-display);
    font-size: 1.625rem;
    font-weight: 700;
    letter-spacing: -0.03em;
    margin: 0 0 0.25rem;
    color: var(--color-text-primary);
    line-height: 1.15;
  }

  .card__sub {
    font-size: 0.875rem;
    color: var(--color-text-secondary);
    margin: 0;
  }

  /* Banners */
  .banner {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 0.75rem 0.875rem;
    border-radius: 8px;
    font-size: 0.8125rem;
    line-height: 1.45;
    border: 1px solid;
    animation: banner-in 0.2s ease both;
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
  .banner svg {
    flex-shrink: 0;
    margin-top: 1px;
  }
  .banner--success {
    background: rgba(16, 185, 129, 0.08);
    border-color: rgba(16, 185, 129, 0.25);
    color: #34d399;
  }
  .banner--warning {
    background: rgba(245, 158, 11, 0.08);
    border-color: rgba(245, 158, 11, 0.25);
    color: #fbbf24;
  }
  .banner--warning a {
    color: #fbbf24;
    font-weight: 600;
    margin-left: 4px;
  }

  .form {
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  .cooldown {
    margin: -0.25rem 0 0;
    color: var(--color-text-secondary);
    font-size: 0.8125rem;
    text-align: center;
  }

  .form__error {
    padding: 0.7rem 0.875rem;
    background: rgba(239, 68, 68, 0.08);
    border: 1px solid rgba(239, 68, 68, 0.25);
    border-radius: 8px;
    font-size: 0.8125rem;
    color: #f87171;
  }

  .password-group {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .forgot-link {
    font-size: 0.75rem;
    color: var(--color-accent);
    text-decoration: none;
    align-self: flex-end;
    transition: color 0.15s;
    font-weight: 500;
  }
  .forgot-link:hover {
    color: var(--color-accent-hover);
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
    flex-shrink: 0;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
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
