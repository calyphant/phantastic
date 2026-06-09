<!-- src/routes/share/[token]/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { onMount } from "svelte";
  import { createCalyphantApi } from "$lib/api";

  const token = $derived($page.params.token);
  const api = createCalyphantApi();
  const SHARE_GUEST_SESSION_PREFIX = "caly_share_guest:";

  type State = "loading" | "success" | "invalid" | "expired";

  let viewState = $state<State>("loading");
  let shareLabel = $state<string | null>(null);
  let error = $state("");

  function storedGuestSession(shareToken: string): string | null {
    if (typeof sessionStorage === "undefined") return null;
    return sessionStorage.getItem(`${SHARE_GUEST_SESSION_PREFIX}${shareToken}`);
  }

  function storeGuestSession(shareToken: string, guestSessionToken: string): void {
    if (typeof sessionStorage === "undefined") return;
    sessionStorage.setItem(`${SHARE_GUEST_SESSION_PREFIX}${shareToken}`, guestSessionToken);
  }

  onMount(async () => {
    if (!token) {
      viewState = "invalid";
      error = "This share link is not valid.";
      return;
    }

    try {
      const guestSessionToken = storedGuestSession(token);
      const result = await api.iam.teams.redeemShareLink(
        token,
        guestSessionToken ? { guest_session_token: guestSessionToken } : undefined
      );

      if (result.ok) {
        storeGuestSession(token, result.data.guest_session_token);
        shareLabel = result.data.label;
        viewState = "success";
        return;
      }

      const failure = api.iam.teams.classifyRedeemShareLinkFailure(result);
      if (failure === "share_link_not_found_or_exhausted") {
        viewState = "expired";
        error = "This share link is expired, revoked, exhausted, or no longer available.";
      } else {
        viewState = "invalid";
        error = result.error.error ?? "This share link is not valid.";
      }
    } catch {
      viewState = "invalid";
      error = "Something went wrong. Check your connection.";
    }
  });
</script>

<svelte:head>
  <title>Workspace Share Link — Calyphant</title>
</svelte:head>

<div class="shell">
  <div class="shell__bg" aria-hidden="true">
    <div class="blob b1"></div>
    <div class="blob b2"></div>
    <div class="grid-pattern"></div>
  </div>

  <div class="card">
    {#if viewState === "loading"}
      <div class="state">
        <div class="spinner-lg">
          <svg width="40" height="40" viewBox="0 0 40 40" fill="none">
            <circle cx="20" cy="20" r="16" stroke="var(--border)" stroke-width="3" />
            <path
              d="M20 4a16 16 0 0 1 16 16"
              stroke="var(--brand)"
              stroke-width="3"
              stroke-linecap="round"
            />
          </svg>
        </div>
        <h1 class="state__title">Opening share link…</h1>
        <p class="state__sub">Just a second while we prepare viewer access.</p>
      </div>
    {:else if viewState === "success"}
      <div class="state">
        <div class="icon-ring icon-ring--success">
          <svg width="28" height="28" viewBox="0 0 28 28" fill="none">
            <path
              d="M6 14l5 5 11-11"
              stroke="var(--success)"
              stroke-width="2.5"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </div>
        <h1 class="state__title">Share link opened</h1>
        <p class="state__sub">
          Viewer access for {shareLabel || "this workspace"} is ready in this browser session.
        </p>
      </div>
    {:else if viewState === "expired"}
      <div class="state">
        <div class="icon-circle icon-circle--warn">
          <svg
            width="32"
            height="32"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
          >
            <circle cx="12" cy="12" r="10" />
            <path d="M12 8v4" />
            <path d="M12 16h.01" />
          </svg>
        </div>
        <h1 class="state__title">Share link unavailable</h1>
        <p class="state__body">{error}</p>
      </div>
    {:else}
      <div class="state">
        <div class="icon-circle icon-circle--error">
          <svg
            width="32"
            height="32"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
          >
            <circle cx="12" cy="12" r="10" />
            <path d="M15 9l-6 6" />
            <path d="M9 9l6 6" />
          </svg>
        </div>
        <h1 class="state__title">Invalid share link</h1>
        <p class="state__body">{error}</p>
        <a href="/" class="btn-primary">Go home</a>
      </div>
    {/if}
  </div>
</div>

<style>
  .shell {
    position: relative;
    min-height: 100vh;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 2rem;
    overflow: hidden;
    background: var(--bg-primary);
  }

  .shell__bg {
    position: absolute;
    inset: 0;
    overflow: hidden;
  }

  .blob {
    position: absolute;
    border-radius: 999px;
    filter: blur(60px);
    opacity: 0.35;
  }

  .b1 {
    width: 420px;
    height: 420px;
    background: var(--brand);
    top: -120px;
    left: -100px;
  }

  .b2 {
    width: 360px;
    height: 360px;
    background: var(--pulse);
    bottom: -100px;
    right: -80px;
  }

  .grid-pattern {
    position: absolute;
    inset: 0;
    background-image: linear-gradient(var(--border) 1px, transparent 1px),
      linear-gradient(90deg, var(--border) 1px, transparent 1px);
    background-size: 48px 48px;
    opacity: 0.18;
  }

  .card {
    position: relative;
    width: min(480px, 100%);
    padding: 3rem 2.5rem;
    border: 1px solid var(--border);
    border-radius: 28px;
    background: color-mix(in srgb, var(--bg-secondary) 92%, transparent);
    box-shadow: 0 24px 80px color-mix(in srgb, var(--shadow) 30%, transparent);
    backdrop-filter: blur(20px);
  }

  .state {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 1rem;
  }

  .spinner-lg svg {
    animation: spin 0.9s linear infinite;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  .icon-ring,
  .icon-circle {
    width: 64px;
    height: 64px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .icon-ring--success {
    background: color-mix(in srgb, var(--success) 14%, transparent);
    border: 1px solid color-mix(in srgb, var(--success) 28%, transparent);
  }

  .icon-circle--warn {
    background: color-mix(in srgb, var(--warning) 14%, transparent);
    color: var(--warning);
  }

  .icon-circle--error {
    background: color-mix(in srgb, var(--error) 14%, transparent);
    color: var(--error);
  }

  .state__title {
    margin: 0;
    font-size: 1.8rem;
    font-weight: 750;
    letter-spacing: -0.03em;
    color: var(--text-primary);
  }

  .state__sub,
  .state__body {
    margin: 0;
    color: var(--text-muted);
    line-height: 1.6;
  }

  .btn-primary {
    margin-top: 0.75rem;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0.85rem 1.25rem;
    border-radius: 999px;
    background: var(--brand);
    color: white;
    text-decoration: none;
    font-weight: 700;
  }
</style>
