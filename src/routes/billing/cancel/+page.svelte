<!-- src/routes/billing/cancel/+page.svelte -->
<script lang="ts">
  import { page } from '$app/stores';

  const txRef = $derived($page.url.searchParams.get('tx_ref'));
</script>

<svelte:head>
  <title>Payment cancelled — Calyphant</title>
</svelte:head>

<div class="billing-page">
  <div class="billing-card">
    <div class="cancel-glow" aria-hidden="true"></div>

    <div class="icon-wrap">
      <div class="icon-ring">
        <svg width="28" height="28" viewBox="0 0 28 28" fill="none">
          <path d="M7 7l14 14M21 7L7 21" stroke="var(--text-muted)" stroke-width="2" stroke-linecap="round"/>
        </svg>
      </div>
    </div>

    <div class="content">
      <h1 class="title">Payment cancelled</h1>
      <p class="subtitle">
        No charge was made. Your current plan is still active.
        You can upgrade whenever you're ready.
      </p>

      {#if txRef}
        <div class="ref-box">
          <span class="ref-label">Reference</span>
          <code class="ref-code">{txRef}</code>
        </div>
      {/if}

      <div class="info-box">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
          <circle cx="8" cy="8" r="6.5" stroke="var(--info)" stroke-width="1.2"/>
          <path d="M8 7v4M8 5.5v.5" stroke="var(--info)" stroke-width="1.4" stroke-linecap="round"/>
        </svg>
        <p>If you ran into a payment issue, our plans are available in both NGN and USD. Try switching currencies on the pricing page.</p>
      </div>

      <div class="actions">
        <a href="/pricing" class="btn-primary">View plans</a>
        <a href="/workspaces" class="btn-outline">Go to workspaces</a>
      </div>
    </div>
  </div>
</div>

<style>
  .billing-page {
    min-height: 100dvh;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--bg);
    padding: 2rem 1rem;
    position: relative;
  }

  .billing-page::before {
    content: '';
    position: fixed;
    inset: 0;
    background-image:
      linear-gradient(color-mix(in oklab, var(--border) 40%, transparent) 1px, transparent 1px),
      linear-gradient(90deg, color-mix(in oklab, var(--border) 40%, transparent) 1px, transparent 1px);
    background-size: 48px 48px;
    opacity: 0.4;
    pointer-events: none;
  }

  .billing-card {
    position: relative;
    width: 100%;
    max-width: 440px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 20px;
    overflow: hidden;
    box-shadow: 0 24px 60px rgba(0,0,0,0.25);
    animation: card-in 0.35s cubic-bezier(0.16, 1, 0.3, 1) both;
  }

  @keyframes card-in {
    from { opacity: 0; transform: translateY(20px); }
    to { opacity: 1; transform: translateY(0); }
  }

  .cancel-glow {
    position: absolute;
    top: -40px;
    left: 50%;
    transform: translateX(-50%);
    width: 200px;
    height: 80px;
    background: radial-gradient(ellipse, color-mix(in oklab, var(--text-muted) 10%, transparent), transparent 70%);
    filter: blur(16px);
    pointer-events: none;
  }

  .icon-wrap {
    display: flex;
    justify-content: center;
    padding-top: 2.5rem;
    padding-bottom: 1rem;
  }

  .icon-ring {
    width: 64px;
    height: 64px;
    border-radius: 50%;
    background: var(--surface-subtle);
    border: 1.5px solid var(--border);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .content {
    padding: 0 2rem 2rem;
    display: flex;
    flex-direction: column;
    gap: 1.125rem;
    text-align: center;
  }

  .title {
    font-family: var(--font-sans);
    font-size: 1.625rem;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.03em;
    margin: 0;
  }

  .subtitle {
    font-size: 0.9rem;
    color: var(--text-secondary);
    line-height: 1.6;
    margin: 0;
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
    background: none;
    border: none;
    padding: 0;
    word-break: break-all;
  }

  .info-box {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    background: var(--info-subtle);
    border: 1px solid var(--info-border);
    border-radius: 8px;
    padding: 0.75rem 1rem;
    text-align: left;
  }

  .info-box svg { flex-shrink: 0; margin-top: 1px; }

  .info-box p {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    line-height: 1.5;
    margin: 0;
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
    transition: background 0.15s, transform 0.12s;
  }

  .btn-primary:hover { background: var(--brand-hover); transform: translateY(-1px); }

  .btn-outline {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0.6875rem 1rem;
    background: transparent;
    color: var(--text-secondary);
    font-size: 0.875rem;
    font-weight: 500;
    border: 1px solid var(--border);
    border-radius: 8px;
    cursor: pointer;
    text-decoration: none;
    transition: border-color 0.15s, color 0.15s;
  }

  .btn-outline:hover { border-color: var(--border-strong); color: var(--text-primary); }
</style>