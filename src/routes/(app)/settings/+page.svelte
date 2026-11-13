<!-- src/routes/(app)/settings/+page.svelte -->
<script lang="ts">
  import { accountSettingsNav } from "#lib/config/account-settings-nav.ts";

  const descriptions: Record<string, string> = {
    profile: "Your name, avatar, login email, password, and account deletion.",
    preferences: "Theme, query editor defaults, and result display.",
    notifications: "Delivery channels and per-category toggles for every workspace.",
    "api-keys": "Machine keys for scripts and apps, scoped per workspace.",
    "workspace-slots": "Your workspaces, slot ledger, and personal invoices.",
  };
</script>

<svelte:head>
  <title>Settings — Calyphant</title>
</svelte:head>

<div class="settings-page">
  <div class="settings-header">
    <h1 class="settings-title">Settings</h1>
    <p class="settings-subtitle">Everything about your account in one place.</p>
  </div>

  <nav class="dir-list" aria-label="Account settings">
    {#each accountSettingsNav as item (item.segment)}
      {@const Icon = item.icon}
      <a href="/settings/{item.segment}" class="dir-card">
        <span class="dir-card__icon"><Icon size={18} /></span>
        <span class="dir-card__text">
          <span class="dir-card__label">{item.label}</span>
          <span class="dir-card__desc">{descriptions[item.segment] ?? ""}</span>
        </span>
        <span class="dir-card__chev" aria-hidden="true">→</span>
      </a>
    {/each}
  </nav>
</div>

<style>
  .settings-page {
    max-width: 680px;
    margin: 0 auto;
    padding: 2rem 1.5rem 4rem;
  }
  .settings-header {
    margin-bottom: 2rem;
    padding-bottom: 1.5rem;
    border-bottom: 1px solid var(--border);
  }
  .settings-title {
    font-size: 1.375rem;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.02em;
    margin: 0 0 0.25rem;
  }
  .settings-subtitle {
    font-size: 0.875rem;
    color: var(--text-secondary);
    margin: 0;
  }
  .dir-list {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }
  .dir-card {
    display: flex;
    align-items: center;
    gap: 1rem;
    padding: 1rem 1.125rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    text-decoration: none;
    transition:
      border-color var(--duration-fast),
      transform var(--duration-fast);
  }
  .dir-card:hover {
    border-color: var(--border-strong);
    transform: translateY(-1px);
  }
  .dir-card__icon {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 38px;
    height: 38px;
    border-radius: var(--radius-md);
    background: var(--brand-subtle);
    color: var(--brand);
    flex-shrink: 0;
  }
  .dir-card__text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    flex: 1;
    min-width: 0;
  }
  .dir-card__label {
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--text-primary);
  }
  .dir-card__desc {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    line-height: 1.45;
  }
  .dir-card__chev {
    color: var(--text-muted);
    font-size: 1rem;
    flex-shrink: 0;
  }
  .dir-card:hover .dir-card__chev {
    color: var(--brand);
  }
</style>
