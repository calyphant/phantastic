<!-- src/routes/(auth)/reset-password/+page.svelte -->
<script lang="ts">
  import { goto } from "$app/navigation";
  import { page } from "$app/stores";
  import { onDestroy, onMount } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import PasswordInput from "$lib/components/ui/PasswordInput.svelte";
  import PasswordGenerator from "$lib/components/ui/PasswordGenerator.svelte";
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

<div class="card">
  {#if viewState === "invalid"}
    <div class="state" role="alert">
      <div class="icon-circle icon-circle--error">
        <svg
          width="26"
          height="26"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
        >
          <circle cx="12" cy="12" r="10" />
          <line x1="15" y1="9" x2="9" y2="15" />
          <line x1="9" y1="9" x2="15" y2="15" />
        </svg>
      </div>
      <h1 class="state__title">Invalid reset link</h1>
      <p class="state__body">
        This link may be invalid, expired, already used, or replaced by a newer reset email. Start
        fresh or use the newest password-reset email.
      </p>
      <a href="/forgot-password" class="btn-primary">Request a new link</a>
      <a href="/login" class="btn-ghost">Back to sign in</a>
    </div>
  {:else if viewState === "success"}
    <div class="state" role="status">
      <div class="icon-circle icon-circle--success">
        <svg
          width="26"
          height="26"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2.5"
        >
          <circle cx="12" cy="12" r="10" />
          <path d="m9 12 2 2 4-4" />
        </svg>
      </div>
      <h1 class="state__title">Password updated</h1>
      <p class="state__body">
        Your new password is set and old sessions were cleared. Taking you to sign in now…
      </p>
      <div class="redirect-bar">
        <div class="redirect-bar__fill"></div>
      </div>
    </div>
  {:else if viewState === "rate_limited"}
    <div class="state" role="alert">
      <div class="icon-circle icon-circle--warn">
        <svg
          width="26"
          height="26"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
        >
          <circle cx="12" cy="12" r="10" />
          <path d="M12 7v5l3 2" />
        </svg>
      </div>
      <h1 class="state__title">Too many attempts</h1>
      <p class="state__body">Wait a moment, then try the newest password-reset email again.</p>
      <a href="/forgot-password" class="btn-primary">Start over</a>
      <a href="/login" class="btn-ghost">Back to sign in</a>
    </div>
  {:else if viewState === "unavailable"}
    <div class="state" role="alert">
      <div class="icon-circle icon-circle--error">
        <svg
          width="26"
          height="26"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
        >
          <path
            d="m10.29 3.86-8.3 14.38A1 1 0 0 0 2.82 20h16.36a1 1 0 0 0 .83-1.76L11.71 3.86a1 1 0 0 0-1.42 0Z"
          />
          <line x1="12" y1="9" x2="12" y2="13" />
          <line x1="12" y1="17" x2="12.01" y2="17" />
        </svg>
      </div>
      <h1 class="state__title">Password reset is temporarily unavailable</h1>
      <p class="state__body">Try again shortly. We fail closed before consuming the reset token.</p>
      <a href="/forgot-password" class="btn-primary">Request a new link</a>
      <a href="/login" class="btn-ghost">Back to sign in</a>
    </div>
  {:else if viewState === "support"}
    <div class="state" role="alert">
      <div class="icon-circle icon-circle--warn">
        <svg
          width="26"
          height="26"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
        >
          <circle cx="12" cy="12" r="10" />
          <line x1="12" y1="8" x2="12" y2="12" />
          <line x1="12" y1="16" x2="12.01" y2="16" />
        </svg>
      </div>
      <h1 class="state__title">Reset could not finish</h1>
      <p class="state__body">
        The account was unavailable after the token was consumed. Contact support or restart
        recovery.
      </p>
      <a href="/forgot-password" class="btn-primary">Start over</a>
      <a href="/login" class="btn-ghost">Back to sign in</a>
    </div>
  {:else}
    <div class="card__head">
      <div class="icon-circle icon-circle--neutral">
        <svg
          width="22"
          height="22"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
        >
          <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
          <path d="M7 11V7a5 5 0 0 1 10 0v4" />
        </svg>
      </div>
      <h1 class="card__title">Set a new password</h1>
      <p class="card__sub">
        Pick something strong and unique. You won't need to memorize it if you use a password
        manager — or let us generate one for you.
      </p>
    </div>

    <form onsubmit={handleSubmit} class="form" novalidate>
      {#if errors.form}
        <div class="form__error" role="alert">{errors.form}</div>
      {/if}

      <div class="pw-field">
        <PasswordInput
          bind:value={password}
          error={errors.password}
          label="New password"
          name="new-password"
          showStrength={true}
        />
        <PasswordGenerator onapply={applyGeneratedPassword} />
      </div>

      <PasswordInput
        bind:value={confirm}
        error={errors.confirm}
        label="Confirm new password"
        name="confirm-password"
        showStrength={false}
        placeholder="Type it again"
      />

      {#if password && confirm}
        <div
          class="match"
          class:match--ok={password === confirm}
          class:match--bad={password !== confirm}
        >
          {#if password === confirm}
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2.5"><circle cx="12" cy="12" r="10" /><path d="m9 12 2 2 4-4" /></svg
            >
            Passwords match
          {:else}
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2.5"
              ><circle cx="12" cy="12" r="10" /><line x1="15" y1="9" x2="9" y2="15" /><line
                x1="9"
                y1="9"
                x2="15"
                y2="15"
              /></svg
            >
            Passwords don't match yet
          {/if}
        </div>
      {/if}

      <button type="submit" class="btn-primary" disabled={submitting}>
        {#if submitting}
          <span class="spinner"></span>
          Updating password…
        {:else}
          Set new password
        {/if}
      </button>
    </form>
  {/if}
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
    align-items: center;
    gap: 1.25rem;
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
    text-align: center;
    width: 100%;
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
  .icon-circle--neutral {
    background: rgba(148, 163, 184, 0.08);
    border-color: var(--color-border);
    color: var(--color-text-secondary);
  }
  .icon-circle--success {
    background: rgba(16, 185, 129, 0.1);
    border-color: rgba(16, 185, 129, 0.25);
    color: #10b981;
    animation: pop-in 0.4s cubic-bezier(0.34, 1.56, 0.64, 1) both;
  }
  .icon-circle--warn {
    background: rgba(245, 158, 11, 0.1);
    border-color: rgba(245, 158, 11, 0.25);
    color: #f59e0b;
  }
  .icon-circle--error {
    background: rgba(239, 68, 68, 0.1);
    border-color: rgba(239, 68, 68, 0.25);
    color: #ef4444;
  }
  @keyframes pop-in {
    from {
      transform: scale(0);
      opacity: 0;
    }
    to {
      transform: scale(1);
      opacity: 1;
    }
  }

  .card__head {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.875rem;
    text-align: center;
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

  .form {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    width: 100%;
  }
  .form__error {
    padding: 0.7rem 0.875rem;
    background: rgba(239, 68, 68, 0.08);
    border: 1px solid rgba(239, 68, 68, 0.25);
    border-radius: 8px;
    font-size: 0.8125rem;
    color: #f87171;
  }

  .pw-field {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  /* Password match indicator */
  .match {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 0.75rem;
    font-weight: 500;
    padding: 0.4rem 0;
  }
  .match--ok {
    color: #10b981;
  }
  .match--bad {
    color: #f87171;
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
    margin-top: 0.25rem;
    text-decoration: none;
    display: flex;
    align-items: center;
    justify-content: center;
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

  /* Redirect progress bar */
  .redirect-bar {
    width: 100%;
    height: 3px;
    background: var(--color-border);
    border-radius: 9999px;
    overflow: hidden;
  }
  .redirect-bar__fill {
    height: 100%;
    background: #10b981;
    border-radius: 9999px;
    animation: fill 2.5s linear both;
  }
  @keyframes fill {
    from {
      width: 0%;
    }
    to {
      width: 100%;
    }
  }

  a.btn-primary {
    display: flex;
    align-items: center;
    justify-content: center;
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
</style>
