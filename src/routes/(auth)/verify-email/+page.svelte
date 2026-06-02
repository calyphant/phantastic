<!-- src/routes/(auth)/verify-email/+page.svelte -->
<script lang="ts">
  import { goto } from "$app/navigation";
  import { page } from "$app/stores";
  import { onMount } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import { persistAuthTokens } from "$lib/utils/auth-cookies";
  import { toast } from "$lib/stores/toast.svelte";

  const token = $derived($page.url.searchParams.get("token"));
  const api = createCalyphantApi();

  type State = "verifying" | "in_progress" | "success" | "expired" | "invalid" | "error";

  const MAX_VERIFY_ATTEMPTS = 3;
  const VERIFY_RETRY_DELAY_MS = 1800;

  let viewState = $state<State>("verifying");
  let countdown = $state(5);
  let timer: ReturnType<typeof setInterval> | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;

  onMount(() => {
    let active = true;

    function clearTimers() {
      if (timer) clearInterval(timer);
      if (retryTimer) clearTimeout(retryTimer);
    }

    function startSuccessRedirect() {
      timer = setInterval(() => {
        countdown -= 1;
        if (countdown <= 0) {
          clearTimers();
          goto("/onboarding", { invalidateAll: true });
        }
      }, 1000);
    }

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

<div class="card">
  {#if viewState === "verifying"}
    <div class="state state--loading">
      <div class="loader" aria-label="Verifying…">
        <span></span><span></span><span></span>
      </div>
      <h1 class="state__title">Verifying your email…</h1>
      <p class="state__body">Hang tight, just a second.</p>
    </div>
  {:else if viewState === "in_progress"}
    <div class="state state--loading" role="status">
      <div class="loader" aria-label="Verification already in progress…">
        <span></span><span></span><span></span>
      </div>
      <h1 class="state__title">Verification already in progress</h1>
      <p class="state__body">We're checking again automatically. Keep this tab open.</p>
    </div>
  {:else if viewState === "success"}
    <div class="state state--success" role="status">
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
      <h1 class="state__title">You're verified!</h1>
      <p class="state__body">
        Your email is confirmed. We'll take you to onboarding in
        <strong>{countdown}s</strong>…
      </p>
      <a href="/onboarding" class="btn-primary">Go now →</a>
    </div>
  {:else if viewState === "expired"}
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
      <h1 class="state__title">Link expired</h1>
      <p class="state__body">
        Verification links are only good for 24 hours and this one has run out. Let's send you a
        fresh one — it only takes a second.
      </p>
      <a href="/resend-verification" class="btn-primary">Get a new link</a>
      <a href="/login" class="btn-ghost">Back to sign in</a>
    </div>
  {:else if viewState === "invalid"}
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
      <h1 class="state__title">This link doesn't work</h1>
      <p class="state__body">
        The link looks broken or has already been used. Each verification link works only once. If
        your account is already verified, just sign in.
      </p>
      <a href="/login" class="btn-primary">Sign in</a>
      <a href="/resend-verification" class="btn-ghost">Request a new link</a>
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
          <path
            d="m10.29 3.86-8.3 14.38A1 1 0 0 0 2.82 20h16.36a1 1 0 0 0 .83-1.76L11.71 3.86a1 1 0 0 0-1.42 0Z"
          />
          <line x1="12" y1="9" x2="12" y2="13" />
          <line x1="12" y1="17" x2="12.01" y2="17" />
        </svg>
      </div>
      <h1 class="state__title">Something went wrong</h1>
      <p class="state__body">
        Our server hiccupped. Try clicking the link in your email again, or request a fresh one
        below.
      </p>
      <a href="/resend-verification" class="btn-primary">Get a new link</a>
    </div>
  {/if}
</div>

<style>
  .card {
    width: 100%;
    max-width: 400px;
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: 16px;
    padding: 2.5rem 2rem;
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
    text-align: center;
    gap: 1rem;
  }
  .state--loading {
    gap: 1.25rem;
  }

  /* Three-dot loader */
  .loader {
    display: flex;
    gap: 6px;
    align-items: center;
    height: 32px;
  }
  .loader span {
    display: block;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: #3b82f6;
    animation: bounce 0.8s ease-in-out infinite;
  }
  .loader span:nth-child(2) {
    animation-delay: 0.15s;
  }
  .loader span:nth-child(3) {
    animation-delay: 0.3s;
  }
  @keyframes bounce {
    0%,
    80%,
    100% {
      transform: scale(0.7);
      opacity: 0.4;
    }
    40% {
      transform: scale(1);
      opacity: 1;
    }
  }

  /* Icon circles */
  .icon-circle {
    width: 64px;
    height: 64px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    border: 1px solid;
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

  .state__title {
    font-family: var(--font-display);
    font-size: 1.5rem;
    font-weight: 700;
    letter-spacing: -0.025em;
    color: var(--color-text-primary);
    margin: 0;
    line-height: 1.15;
  }

  .state__body {
    font-size: 0.875rem;
    color: var(--color-text-secondary);
    margin: 0;
    line-height: 1.6;
    max-width: 30ch;
  }

  .btn-primary {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 0.6875rem 1.375rem;
    background: var(--color-accent);
    color: #fff;
    font-size: 0.9rem;
    font-weight: 600;
    font-family: var(--font-body);
    border: none;
    border-radius: 8px;
    cursor: pointer;
    text-decoration: none;
    transition:
      background 0.15s,
      transform 0.12s;
    box-shadow: 0 2px 8px rgba(59, 130, 246, 0.3);
    width: 100%;
  }
  .btn-primary:hover {
    background: var(--color-accent-hover);
    transform: translateY(-1px);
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
