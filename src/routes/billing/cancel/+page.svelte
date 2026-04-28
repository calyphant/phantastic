<svelte:head>
  <title>Payment cancelled — Calyphant</title>
</svelte:head>

<div class="billing-result">
  <div class="billing-result-card">
    <div class="billing-result-icon cancelled">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
    </div>
    <h1 style="font-size: 1.375rem; font-weight: 700; margin: 0 0 var(--space-2);">Payment cancelled</h1>
    <p style="font-size: 0.875rem; color: var(--text-secondary); margin: 0 0 var(--space-6); line-height: 1.6;">
      No charges were made. Your current plan remains active. 
      You can upgrade anytime from your workspace settings.
    </p>
    <div style="display: flex; flex-direction: column; gap: var(--space-3);">
      <a href="/pricing" class="btn btn-primary btn-lg" style="width: 100%; justify-content: center;">View plans</a>
      <a href="/workspaces" class="btn btn-secondary btn-lg" style="width: 100%; justify-content: center;">Back to workspaces</a>
    </div>
  </div>
</div>
