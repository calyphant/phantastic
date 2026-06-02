<!-- src/routes/(auth)/change-email/confirm/+page.svelte -->
<script lang="ts">
  import { goto } from "$app/navigation";
  import { page } from "$app/stores";
  import { onMount } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import { toast } from "$lib/stores/toast.svelte";
  import { clearAuthTokens } from "$lib/utils/auth-cookies";

  const api = createCalyphantApi();
  const token = $derived($page.url.searchParams.get("token") ?? "");

  type PageState = "confirming" | "success" | "invalid" | "rate_limited" | "unavailable" | "error";

  let viewState = $state<PageState>("confirming");
  let countdown = $state(5);

  function startLoginRedirect() {
    const timer = setInterval(() => {
      countdown -= 1;
      if (countdown <= 0) {
        clearInterval(timer);
        goto("/login?email_changed=1", { invalidateAll: true });
      }
    }, 1000);

    return () => clearInterval(timer);
  }

  onMount(() => {
    let active = true;
    let stopRedirect: (() => void) | undefined;

    async function confirmEmailChange() {
      const validation = api.iam.auth.validateChangeEmailConfirmInput({ token });
      if (!validation.valid) {
        viewState = "invalid";
        return;
      }

      viewState = "confirming";
      try {
        const result = await api.iam.auth.confirmEmailChange({ token });
        if (!active) return;

        if (result.ok) {
          clearAuthTokens();
          viewState = "success";
          toast.success("Email changed", "Sign in again with your new email address.");
          stopRedirect = startLoginRedirect();
          return;
        }

        const failureType = api.iam.auth.classifyChangeEmailConfirmFailure(result);
        if (failureType === "token_invalid_or_expired" || failureType === "validation") {
          viewState = "invalid";
        } else if (failureType === "rate_limited") {
          viewState = "rate_limited";
        } else if (failureType === "temporarily_unavailable") {
          viewState = "unavailable";
        } else {
          viewState = "error";
        }
      } catch {
        if (!active) return;
        viewState = "error";
      }
    }

    void confirmEmailChange();

    return () => {
      active = false;
      stopRedirect?.();
    };
  });
</script>

<svelte:head>
  <title>Confirming email change — Calyphant</title>
</svelte:head>

<div class="card card--email-change">
  {#if viewState === "confirming"}
    <div class="state state--loading" role="status">
      <div class="orbit" aria-label="Confirming email change">
        <span></span><span></span><span></span>
      </div>
      <p class="eyebrow">Email change</p>
      <h1 class="state__title">Confirming your new email…</h1>
      <p class="state__body">We’re checking the one-time link before changing your login email.</p>
    </div>
  {:else if viewState === "success"}
    <div class="state" role="status">
      <div class="icon-circle icon-circle--success">
        <svg
          width="28"
          height="28"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2.5"
        >
          <circle cx="12" cy="12" r="10" />
          <path d="m9 12 2 2 4-4" />
        </svg>
      </div>
      <p class="eyebrow">Email updated</p>
      <h1 class="state__title">Your login email changed</h1>
      <p class="state__body">
        Old sessions were invalidated. Sign in again with the new email address in
        <strong>{countdown}s</strong>.
      </p>
      <a href="/login?email_changed=1" class="btn-primary">Sign in now →</a>
    </div>
  {:else if viewState === "invalid"}
    <div class="state" role="alert">
      <div class="icon-circle icon-circle--warn">
        <svg
          width="28"
          height="28"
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
      <p class="eyebrow">Link unavailable</p>
      <h1 class="state__title">This email-change link can’t be used</h1>
      <p class="state__body">
        It may be expired, already used, stale, or the requested email may no longer be available.
        Sign in and restart email change from account settings.
      </p>
      <a href="/login" class="btn-primary">Sign in</a>
    </div>
  {:else if viewState === "rate_limited"}
    <div class="state" role="alert">
      <div class="icon-circle icon-circle--warn">
        <svg
          width="28"
          height="28"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
        >
          <circle cx="12" cy="12" r="10" />
          <path d="M12 7v5l3 2" />
        </svg>
      </div>
      <p class="eyebrow">Slow down</p>
      <h1 class="state__title">Too many attempts</h1>
      <p class="state__body">Wait a moment, then click the email-change link again.</p>
      <a href="/login" class="btn-ghost">Back to sign in</a>
    </div>
  {:else if viewState === "unavailable"}
    <div class="state" role="alert">
      <div class="icon-circle icon-circle--error">
        <svg
          width="28"
          height="28"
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
      <p class="eyebrow">Service unavailable</p>
      <h1 class="state__title">Email change is temporarily unavailable</h1>
      <p class="state__body">
        Try the link again shortly. We fail closed before changing email state.
      </p>
      <a href="/login" class="btn-ghost">Back to sign in</a>
    </div>
  {:else}
    <div class="state" role="alert">
      <div class="icon-circle icon-circle--error">
        <svg
          width="28"
          height="28"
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
      <p class="eyebrow">Couldn’t confirm</p>
      <h1 class="state__title">Something went wrong</h1>
      <p class="state__body">
        Try clicking the email-change link again, or restart from account settings.
      </p>
      <a href="/login" class="btn-primary">Sign in</a>
    </div>
  {/if}
</div>

<style>
  .card {
    width: 100%;
    max-width: 430px;
    position: relative;
    overflow: hidden;
    background: linear-gradient(
      145deg,
      color-mix(in srgb, var(--color-surface) 94%, transparent),
      var(--color-surface)
    );
    border: 1px solid var(--color-border);
    border-radius: 22px;
    padding: 2.75rem 2.25rem;
    box-shadow:
      0 0 0 1px rgba(34, 197, 94, 0.05),
      0 28px 80px rgba(0, 0, 0, 0.38);
    animation: card-in 0.34s cubic-bezier(0.16, 1, 0.3, 1) both;
  }
  .card--email-change::before {
    content: "";
    position: absolute;
    inset: -40% -20% auto;
    height: 220px;
    background: radial-gradient(
      circle at 50% 0%,
      color-mix(in srgb, var(--success) 30%, transparent),
      transparent 65%
    );
    pointer-events: none;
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
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 1rem;
  }
  .state--loading {
    gap: 1.1rem;
  }
  .eyebrow {
    margin: 0;
    color: var(--success);
    font-size: 0.72rem;
    font-weight: 700;
    letter-spacing: 0.16em;
    text-transform: uppercase;
  }
  .state__title {
    margin: 0;
    color: var(--color-text-primary);
    font-size: clamp(1.65rem, 5vw, 2.2rem);
    line-height: 1.05;
    letter-spacing: -0.04em;
  }
  .state__body {
    margin: 0;
    color: var(--color-text-secondary);
    line-height: 1.65;
    max-width: 34ch;
  }
  .icon-circle {
    width: 64px;
    height: 64px;
    border-radius: 999px;
    display: grid;
    place-items: center;
    border: 1px solid currentColor;
  }
  .icon-circle--success {
    color: var(--success);
    background: color-mix(in srgb, var(--success) 14%, transparent);
  }
  .icon-circle--warn {
    color: var(--warning);
    background: color-mix(in srgb, var(--warning) 14%, transparent);
  }
  .icon-circle--error {
    color: var(--danger);
    background: color-mix(in srgb, var(--danger) 14%, transparent);
  }
  .orbit {
    width: 68px;
    height: 68px;
    position: relative;
    border-radius: 50%;
    border: 1px solid color-mix(in srgb, var(--success) 18%, transparent);
  }
  .orbit span {
    position: absolute;
    inset: 8px;
    border-radius: inherit;
    border: 2px solid transparent;
    border-top-color: var(--success);
    animation: orbit 1.2s linear infinite;
  }
  .orbit span:nth-child(2) {
    inset: 16px;
    border-top-color: var(--brand);
    animation-duration: 0.9s;
    animation-direction: reverse;
  }
  .orbit span:nth-child(3) {
    inset: 26px;
    background: var(--success);
    border: 0;
    animation: pulse 1.4s ease-in-out infinite;
  }
  @keyframes orbit {
    to {
      transform: rotate(360deg);
    }
  }
  @keyframes pulse {
    50% {
      transform: scale(0.72);
      opacity: 0.55;
    }
  }
  .btn-primary,
  .btn-ghost {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 44px;
    padding: 0 1.2rem;
    border-radius: 999px;
    font-weight: 700;
    text-decoration: none;
    transition:
      transform 0.18s ease,
      border-color 0.18s ease,
      background 0.18s ease;
  }
  .btn-primary {
    color: white;
    background: linear-gradient(135deg, var(--success), var(--brand));
    box-shadow: 0 16px 34px color-mix(in srgb, var(--success) 20%, transparent);
  }
  .btn-ghost {
    color: var(--color-text-secondary);
    border: 1px solid var(--color-border);
  }
  .btn-primary:hover,
  .btn-ghost:hover {
    transform: translateY(-1px);
  }
</style>
