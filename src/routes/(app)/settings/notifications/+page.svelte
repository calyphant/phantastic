<!-- src/routes/(app)/settings/notifications/+page.svelte -->
<script lang="ts">
  import { createCalyphantApi } from "$lib/api";
  import type { UserNotificationPreferences } from "$lib/api/types";
  import BackLink from "$lib/components/ui/BackLink.svelte";
  import { toast } from "$lib/stores/toast.svelte";
  import { setupUnsavedChangesGuard } from "$lib/utils/unsaved-changes";
  import { readAccessToken, readAccountAccessToken } from "$lib/utils/auth-cookies";
  import { refreshAccountSession } from "$lib/utils/auth-session";

  const api = createCalyphantApi({
    getAccessToken: () => readAccountAccessToken() ?? readAccessToken(),
    onUnauthorized: async () => {
      const result = await refreshAccountSession();
      return result.ok ? result.accessToken : null;
    },
  });

  const DEFAULTS: UserNotificationPreferences = {
    email: true,
    in_app: true,
    security_alerts: true,
    team_activity: true,
    schema_migrations: true,
    backup_alerts: true,
    billing_alerts: true,
    platform_updates: false,
  };

  let notifs = $state<UserNotificationPreferences>({ ...DEFAULTS });
  let savedSnapshot = $state(JSON.stringify(DEFAULTS));
  const isDirty = $derived(JSON.stringify(notifs) !== savedSnapshot);

  const stopUnsavedGuard = setupUnsavedChangesGuard(() => isDirty);
  $effect(() => stopUnsavedGuard);

  let loading = $state(true);
  let saving = $state(false);

  $effect(() => {
    api.iam.users
      .getPreferences()
      .then((result) => {
        if (!result.ok) {
          toast.error(
            "Couldn't load notification settings",
            result.error.error ?? "Please try again."
          );
          return;
        }
        notifs = { ...DEFAULTS, ...result.data.notifications };
        savedSnapshot = JSON.stringify(notifs);
      })
      .catch(() => {
        toast.error("Couldn't load notification settings", "Check your connection.");
      })
      .finally(() => {
        loading = false;
      });
  });

  async function save() {
    saving = true;
    try {
      const result = await api.iam.users.patchPreferences({
        updates: { notifications: { ...notifs } },
      });
      if (!result.ok) {
        toast.error("Couldn't save", result.error.error ?? "Try again in a moment.");
        return;
      }
      notifs = { ...DEFAULTS, ...result.data.notifications };
      savedSnapshot = JSON.stringify(notifs);
      toast.success("Notification settings saved");
    } catch {
      toast.error("Couldn't save", "Check your connection.");
    } finally {
      saving = false;
    }
  }

  const channels: { key: "email" | "in_app"; label: string; desc: string }[] = [
    { key: "email", label: "Email notifications", desc: "Receive important updates by email." },
    {
      key: "in_app",
      label: "In-app notifications",
      desc: "Show the notification bell and inbox badges.",
    },
  ];

  const categories: {
    key: Exclude<keyof UserNotificationPreferences, "email" | "in_app">;
    label: string;
    desc: string;
  }[] = [
    {
      key: "security_alerts",
      label: "Security alerts",
      desc: "Password changes, new logins, email changes.",
    },
    {
      key: "team_activity",
      label: "Team activity",
      desc: "Members joining, leaving, role changes. Applies to every workspace.",
    },
    {
      key: "schema_migrations",
      label: "Schema migrations",
      desc: "Applied, failed, or conflicted migrations. Applies to every workspace.",
    },
    {
      key: "backup_alerts",
      label: "Backup alerts",
      desc: "Backup completed, failed, or storage full. Applies to every workspace.",
    },
    { key: "billing_alerts", label: "Billing alerts", desc: "Upcoming charges, failed payments." },
    { key: "platform_updates", label: "Product updates", desc: "New features and announcements." },
  ];
</script>

<svelte:head>
  <title>Notification settings — Calyphant Settings</title>
</svelte:head>

<div class="settings-page">
  <BackLink href="/settings" label="Settings" />
  <div class="settings-header">
    <h1 class="settings-title">Notifications</h1>
    <p class="settings-subtitle">
      Choose how we reach you and what you hear about. These apply to every workspace — <a
        href="/notifications"
        class="link-inline">open your inbox</a
      >.
    </p>
  </div>

  {#if loading}
    <div class="loading-state">
      {#each { length: 3 } as _, i (i)}
        <div class="skeleton-row">
          <div
            class="skeleton"
            style="width: {55 + i * 10}%; height: 13px; border-radius: 4px;"
          ></div>
          <div class="skeleton" style="width: 36px; height: 20px; border-radius: 999px;"></div>
        </div>
      {/each}
    </div>
  {:else}
    <section class="settings-section">
      <div class="section-label">Channels</div>
      <div class="section-body">
        <div class="toggle-card">
          {#each channels as ch, i (ch.key)}
            <div class="toggle-row">
              <div class="pref-info">
                <p class="pref-label">{ch.label}</p>
                <p class="pref-desc">{ch.desc}</p>
              </div>
              <button
                class="toggle {notifs[ch.key] ? 'toggle--on' : ''}"
                onclick={() => (notifs = { ...notifs, [ch.key]: !notifs[ch.key] })}
                role="switch"
                aria-checked={notifs[ch.key]}
                aria-label={ch.label}
              >
                <span class="toggle-thumb"></span>
              </button>
            </div>
            {#if i < channels.length - 1}<div class="pref-divider"></div>{/if}
          {/each}
        </div>
      </div>
    </section>

    <section class="settings-section">
      <div class="section-label">Categories</div>
      <div class="section-body">
        <div class="toggle-card">
          {#each categories as cat, i (cat.key)}
            <div class="toggle-row">
              <div class="pref-info">
                <p class="pref-label">{cat.label}</p>
                <p class="pref-desc">{cat.desc}</p>
              </div>
              <button
                class="toggle {notifs[cat.key] ? 'toggle--on' : ''}"
                onclick={() => (notifs = { ...notifs, [cat.key]: !notifs[cat.key] })}
                role="switch"
                aria-checked={notifs[cat.key]}
                aria-label={cat.label}
              >
                <span class="toggle-thumb"></span>
              </button>
            </div>
            {#if i < categories.length - 1}<div class="pref-divider"></div>{/if}
          {/each}
        </div>
        <p class="field-hint">
          Per-workspace mutes aren't supported yet — these toggles cover all workspaces. Filter the <a
            href="/notifications"
            class="link-inline">inbox by workspace</a
          > to focus on one.
        </p>
      </div>
    </section>

    <div class="save-bar">
      <button class="btn-save" onclick={save} disabled={saving || !isDirty}>
        {#if saving}
          <span class="spinner"></span>
          Saving…
        {:else}
          Save notification settings
        {/if}
      </button>
    </div>
  {/if}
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
  .link-inline {
    color: var(--brand);
    text-decoration: none;
  }
  .link-inline:hover {
    text-decoration: underline;
  }
  .loading-state {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    padding: 1rem 0;
  }
  .skeleton-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
  }
  .skeleton {
    background: var(--border);
  }
  .settings-section {
    display: grid;
    grid-template-columns: 140px 1fr;
    gap: 1.5rem;
    padding: 1.5rem 0;
    border-bottom: 1px solid var(--border);
  }
  .section-label {
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-secondary);
    text-transform: uppercase;
    letter-spacing: 0.05em;
    padding-top: 2px;
  }
  .section-body {
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }
  .toggle-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    padding: 1rem;
  }
  .toggle-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.125rem 0;
  }
  .pref-info {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .pref-label {
    font-size: 0.875rem;
    font-weight: 500;
    color: var(--text-primary);
    margin: 0;
  }
  .pref-desc {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.45;
  }
  .pref-divider {
    height: 1px;
    background: var(--border);
    margin: 0.75rem 0;
  }
  .field-hint {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
    line-height: 1.5;
  }
  .toggle {
    width: 36px;
    height: 20px;
    border-radius: 999px;
    background: var(--border);
    border: 1px solid var(--border);
    position: relative;
    cursor: pointer;
    transition:
      background var(--duration-fast),
      border-color var(--duration-fast);
    flex-shrink: 0;
  }
  .toggle--on {
    background: var(--brand);
    border-color: var(--brand);
  }
  .toggle-thumb {
    position: absolute;
    top: 1px;
    left: 1px;
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: #fff;
    transition: transform var(--duration-fast);
  }
  .toggle--on .toggle-thumb {
    transform: translateX(16px);
  }
  .save-bar {
    display: flex;
    justify-content: flex-end;
    padding-top: 1.5rem;
  }
  .btn-save {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 0.5625rem 1.25rem;
    background: var(--brand);
    color: #fff;
    font-family: var(--font-sans);
    font-size: 0.875rem;
    font-weight: 600;
    border: none;
    border-radius: var(--radius-md);
    cursor: pointer;
    transition: background var(--duration-fast);
  }
  .btn-save:hover:not(:disabled) {
    background: var(--brand-hover);
  }
  .btn-save:disabled {
    opacity: 0.65;
    cursor: not-allowed;
  }
  .spinner {
    width: 14px;
    height: 14px;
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
  @media (max-width: 640px) {
    .settings-section {
      grid-template-columns: 1fr;
      gap: 0.75rem;
    }
  }
</style>
