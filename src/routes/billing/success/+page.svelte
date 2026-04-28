<style>
  .billing-page {
    min-height: 100dvh;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--bg);
    padding: 2rem 1rem;
    position: relative;
    overflow: hidden;
  }

  .billing-page::before {
    content: "";
    position: fixed;
    inset: 0;
    background-image:
      linear-gradient(color-mix(in oklab, var(--border) 40%, transparent) 1px, transparent 1px),
      linear-gradient(
        90deg,
        color-mix(in oklab, var(--border) 40%, transparent) 1px,
        transparent 1px
      );
    background-size: 48px 48px;
    opacity: 0.4;
    pointer-events: none;
  }

  .billing-card {
    position: relative;
    width: 100%;
    max-width: 480px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 20px;
    overflow: hidden;
    box-shadow:
      0 0 0 1px color-mix(in oklab, var(--success) 20%, transparent),
      0 32px 80px rgba(0, 0, 0, 0.3);
    animation: card-in 0.4s cubic-bezier(0.16, 1, 0.3, 1) both;
  }

  @keyframes card-in {
    from {
      opacity: 0;
      transform: translateY(24px) scale(0.97);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  .success-glow {
    position: absolute;
    top: -60px;
    left: 50%;
    transform: translateX(-50%);
    width: 240px;
    height: 120px;
    background: radial-gradient(
      ellipse,
      color-mix(in oklab, var(--success) 20%, transparent),
      transparent 70%
    );
    filter: blur(20px);
    pointer-events: none;
  }

  .icon-wrap {
    display: flex;
    justify-content: center;
    padding-top: 2.5rem;
    padding-bottom: 1rem;
  }

  .icon-ring {
    width: 72px;
    height: 72px;
    border-radius: 50%;
    background: color-mix(in oklab, var(--success) 10%, transparent);
    border: 2px solid color-mix(in oklab, var(--success) 30%, transparent);
    display: flex;
    align-items: center;
    justify-content: center;
    animation: pop-in 0.5s cubic-bezier(0.34, 1.56, 0.64, 1) 0.2s both;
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

  .content {
    padding: 0 2rem 2rem;
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
    text-align: center;
  }

  .title {
    font-family: var(--font-sans);
    font-size: 1.75rem;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.03em;
    margin: 0;
  }

  .subtitle {
    font-size: 0.9375rem;
    color: var(--text-secondary);
    line-height: 1.6;
    margin: 0;
  }

  .tier-badge {
    display: inline-block;
    padding: 1px 8px;
    background: var(--brand-subtle);
    color: var(--brand);
    border: 1px solid var(--brand-border);
    border-radius: 999px;
    font-size: 0.875rem;
    font-weight: 600;
  }

  .ref-box {
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 0.75rem 1rem;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    text-align: left;
  }

  .ref-label {
    font-size: 0.75rem;
    color: var(--text-muted);
    font-weight: 500;
    white-space: nowrap;
  }

  .ref-code {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--text-secondary);
    word-break: break-all;
    background: none;
    border: none;
    padding: 0;
  }

  .what-next {
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 1rem 1.25rem;
    text-align: left;
  }

  .what-next__title {
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--text-muted);
    text-transform: uppercase;
    letter-spacing: 0.07em;
    margin: 0 0 0.75rem;
  }

  .what-next__list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .what-next__list li {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 0.875rem;
    color: var(--text-secondary);
  }

  .actions {
    display: flex;
    flex-direction: column;
    gap: 0.625rem;
  }

  .btn-primary {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0.75rem 1rem;
    background: var(--brand);
    color: #fff;
    font-size: 0.9375rem;
    font-weight: 600;
    border: none;
    border-radius: 8px;
    cursor: pointer;
    text-decoration: none;
    transition:
      background 0.15s,
      transform 0.12s;
  }

  .btn-primary:hover {
    background: var(--brand-hover);
    transform: translateY(-1px);
  }

  .btn-ghost {
    width: 100%;
    background: none;
    border: none;
    font-size: 0.8125rem;
    color: var(--text-muted);
    cursor: pointer;
    padding: 0.25rem;
    font-family: var(--font-sans);
    transition: color 0.15s;
  }

  .btn-ghost:hover {
    color: var(--text-secondary);
  }

  .redirect-bar {
    height: 3px;
    background: var(--border);
    overflow: hidden;
  }

  .redirect-bar__fill {
    height: 100%;
    background: var(--success);
    animation: shrink linear both;
  }

  @keyframes shrink {
    from {
      width: 100%;
    }
    to {
      width: 0%;
    }
  }
</style>

<!-- src/routes/billing/success/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { goto } from "$app/navigation";
  import { onMount } from "svelte";
  import { createCalyphantApi } from "$lib/api";

  const txRef = $derived($page.url.searchParams.get("tx_ref"));
  const status = $derived($page.url.searchParams.get("status") ?? "successful");

  let confirmed = $state(false);
  let tier = $state<string | null>(null);
  let countdown = $state(8);
  let timer: ReturnType<typeof setInterval>;
  const api = createCalyphantApi({ baseUrl: "/api/v1" });

  const viewState = $derived(
    !confirmed ? "loading" : status === "successful" ? "success" : "failed"
  );

  onMount(() => {
    // Confirm subscription from backend
    api.platform.billing
      .me()
      .then((result) => {
        if (result.ok) {
          tier = result.data.tier;
        }
        confirmed = true;
      })
      .catch(() => {
        confirmed = true; // Still show success even if check fails
      });

    if (status === "successful") {
      timer = setInterval(() => {
        countdown -= 1;
        if (countdown <= 0) {
          clearInterval(timer);
          goto("/workspaces");
        }
      }, 1000);
    }

    return () => {
      if (timer) clearInterval(timer);
    };
  });

  const tierLabel: Record<string, string> = {
    builder: "Builder",
    team: "Team",
    mega_team: "Mega Team",
    enterprise: "Enterprise",
    explorer: "Explorer",
  };
</script>

<svelte:head>
  <title>Payment successful — Calyphant</title>
</svelte:head>

<div class="billing-page">
  <div class="billing-card">
    <div class="success-glow" aria-hidden="true"></div>

    <div class="icon-wrap">
      <div class="icon-ring">
        <svg width="32" height="32" viewBox="0 0 32 32" fill="none">
          <path
            d="M8 16l5 5 11-11"
            stroke="var(--success)"
            stroke-width="2.5"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </div>
    </div>

    <div class="content">
      {#if viewState === "loading"}
        <h1 class="title">Confirming payment...</h1>
        <p class="subtitle">Please wait while we verify your transaction.</p>
      {:else if viewState === "failed"}
        <h1 class="title">Payment failed</h1>
        <p class="subtitle">There was an issue processing your payment. Please try again.</p>
      {:else}
        <h1 class="title">You're all set!</h1>
        {#if tier && tier !== "explorer"}
          <p class="subtitle">
            Your <span class="tier-badge">{tierLabel[tier] ?? tier}</span> plan is now active. Everything
            unlocked and ready to use.
          </p>
        {:else}
          <p class="subtitle">Your payment went through. Your plan has been upgraded.</p>
        {/if}
      {/if}

      {#if txRef}
        <div class="ref-box">
          <span class="ref-label">Transaction ref</span>
          <code class="ref-code">{txRef}</code>
        </div>
      {/if}

      {#if viewState === "success"}
        <div class="what-next">
          <h2 class="what-next__title">What's next?</h2>
          <ul class="what-next__list">
            {#if tier === "builder" || tier === "mega_team" || tier === "team"}
              <li>
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none"
                  ><path
                    d="M2 7l3.5 3.5L12 3"
                    stroke="var(--success)"
                    stroke-width="1.4"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  /></svg
                >
                Set up automated database backups
              </li>
            {/if}
            {#if tier === "team" || tier === "mega_team"}
              <li>
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none"
                  ><path
                    d="M2 7l3.5 3.5L12 3"
                    stroke="var(--success)"
                    stroke-width="1.4"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  /></svg
                >
                Invite your teammates to the workspace
              </li>
            {/if}
            <li>
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none"
                ><path
                  d="M2 7l3.5 3.5L12 3"
                  stroke="var(--success)"
                  stroke-width="1.4"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                /></svg
              >
              Connect your first database
            </li>
            <li>
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none"
                ><path
                  d="M2 7l3.5 3.5L12 3"
                  stroke="var(--success)"
                  stroke-width="1.4"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                /></svg
              >
              Check your new plan limits in workspace settings
            </li>
          </ul>
        </div>
      {/if}

      <div class="actions">
        <a href="/workspaces" class="btn-primary"> Go to workspaces </a>
        {#if viewState === "success"}
          <button type="button" class="btn-ghost" onclick={() => goto("/workspaces")}>
            Redirecting in {countdown}s...
          </button>
        {/if}
      </div>
    </div>

    {#if viewState === "success"}
      <div class="redirect-bar">
        <div class="redirect-bar__fill" style="animation-duration: {countdown + 1}s"></div>
      </div>
    {/if}
  </div>
</div>
