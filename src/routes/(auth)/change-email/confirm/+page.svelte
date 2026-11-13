<!-- src/routes/(auth)/change-email/confirm/+page.svelte -->
<script lang="ts">
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { onMount } from "svelte";
  import { createCalyphantApi } from "#lib/api/index.ts";
  import { clearAuthTokens } from "#lib/utils/auth-cookies.ts";

  const token = $derived(page.url.searchParams.get("token"));
  const api = createCalyphantApi();

  type State = "confirming" | "success" | "token_invalid_or_expired" | "rate_limited" | "error";
  let viewState = $state<State>("confirming");
  let countdown = $state(5);
  let timer: ReturnType<typeof setInterval> | undefined;

  onMount(() => {
    if (!token) {
      viewState = "token_invalid_or_expired";
      return;
    }

    api.iam.auth
      .confirmEmailChange(token)
      .then((result) => {
        if (result.ok) {
          // Auth version bumped — old sessions are dead everywhere.
          clearAuthTokens();
          viewState = "success";
          timer = setInterval(() => {
            countdown -= 1;
            if (countdown <= 0) {
              clearInterval(timer);
              goto("/login", { invalidateAll: true });
            }
          }, 1000);
        } else {
          const failureType = api.iam.auth.classifyChangeEmailConfirmFailure(result);
          if (failureType === "token_invalid_or_expired" || failureType === "validation") {
            viewState = "token_invalid_or_expired";
          } else if (failureType === "rate_limited") {
            viewState = "rate_limited";
          } else {
            viewState = "error";
          }
        }
      })
      .catch(() => {
        viewState = "error";
      });

    return () => clearInterval(timer);
  });
</script>

<svelte:head>
  <title>Confirm email change — Calyphant</title>
</svelte:head>

<div class="card">
  {#if viewState === "confirming"}
    <div class="state">
      <span class="spinner" aria-hidden="true"></span>
      <h1 class="state__title">Confirming your new email…</h1>
      <p class="state__body">Give us a moment.</p>
    </div>
  {:else if viewState === "success"}
    <div class="state">
      <div class="icon-circle icon-circle--green" aria-hidden="true">
        <svg
          width="26"
          height="26"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          ><path d="M2 7l3.5 3.5L12 3" stroke-linecap="round" stroke-linejoin="round" /><path
            d="M2 7l10 7 10-7"
          /></svg
        >
      </div>
      <h1 class="state__title">Email changed</h1>
      <p class="state__body">
        Your login email is updated and old sessions were signed out. Log in again with your new
        address{countdown > 0 ? ` — redirecting in ${countdown}s` : ""}.
      </p>
      <a href="/login" class="btn-primary">Back to sign in</a>
    </div>
  {:else if viewState === "token_invalid_or_expired"}
    <div class="state">
      <div class="icon-circle icon-circle--red" aria-hidden="true">
        <svg
          width="26"
          height="26"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          ><circle cx="12" cy="12" r="10" /><path
            d="M12 8v4M12 16h.01"
            stroke-linecap="round"
          /></svg
        >
      </div>
      <h1 class="state__title">Link expired or already used</h1>
      <p class="state__body">
        Confirmation links last an hour and work once. Restart the change from
        <a href="/settings/profile" class="link-inline">Profile settings</a>.
      </p>
      <a href="/settings/profile" class="btn-ghost">Back to settings</a>
    </div>
  {:else if viewState === "rate_limited"}
    <div class="state">
      <h1 class="state__title">Too many attempts</h1>
      <p class="state__body">Wait a bit, then open the link again or request a fresh one.</p>
      <a href="/settings/profile" class="btn-ghost">Back to settings</a>
    </div>
  {:else}
    <div class="state">
      <h1 class="state__title">Something went wrong</h1>
      <p class="state__body">
        We couldn't confirm the change. Check your connection and try again.
      </p>
      <a href="/settings/profile" class="btn-ghost">Back to settings</a>
    </div>
  {/if}
</div>

<style>
  .card {
    max-width: 440px;
    margin: 8vh auto;
    padding: 2rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
  }
  .state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 1rem;
    text-align: center;
  }
  .state__title {
    font-size: 1.5rem;
    font-weight: 700;
    letter-spacing: -0.025em;
    color: var(--text-primary);
    margin: 0;
  }
  .state__body {
    font-size: 0.875rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.5;
  }
  .icon-circle {
    width: 52px;
    height: 52px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .icon-circle--green {
    background: var(--success-subtle, rgba(34, 197, 94, 0.12));
    color: var(--success);
  }
  .icon-circle--red {
    background: var(--error-subtle, rgba(239, 68, 68, 0.12));
    color: var(--error);
  }
  .spinner {
    width: 28px;
    height: 28px;
    border: 3px solid var(--border);
    border-top-color: var(--brand);
    border-radius: 50%;
    animation: spin 0.7s linear infinite;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
  .btn-primary {
    display: inline-block;
    padding: 0.625rem 1.25rem;
    background: var(--brand);
    color: var(--btn-primary-text, #fff);
    border-radius: var(--radius-md);
    font-size: 0.875rem;
    font-weight: 600;
    text-decoration: none;
  }
  .btn-ghost {
    display: inline-block;
    padding: 0.625rem 1.25rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    font-size: 0.875rem;
    color: var(--text-secondary);
    text-decoration: none;
  }
  .link-inline {
    color: var(--brand);
    text-decoration: none;
  }
  .link-inline:hover {
    text-decoration: underline;
  }
</style>
