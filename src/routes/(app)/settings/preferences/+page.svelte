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

  /* Skeleton */
  .loading-state {
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
  }
  .skeleton-section {
    display: grid;
    grid-template-columns: 140px 1fr;
    gap: 1.5rem;
    padding: 1.5rem 0;
    border-bottom: 1px solid var(--border);
  }
  .skeleton-label {
    width: 80px;
    height: 14px;
    background: var(--border);
    border-radius: 4px;
    margin-top: 4px;
  }
  .skeleton-body {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .skeleton {
    background: linear-gradient(
      90deg,
      var(--surface-subtle) 25%,
      var(--border) 50%,
      var(--surface-subtle) 75%
    );
    background-size: 200% 100%;
    animation: shimmer 1.5s ease-in-out infinite;
    border-radius: 4px;
  }
  .skeleton-line {
    height: 12px;
  }
  @keyframes shimmer {
    0% {
      background-position: 200% 0;
    }
    100% {
      background-position: -200% 0;
    }
  }

  /* Section */
  .settings-section {
    display: grid;
    grid-template-columns: 140px 1fr;
    gap: 1.5rem;
    padding: 1.75rem 0;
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

  .form-field {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .field-label {
    font-size: 0.875rem;
    font-weight: 500;
    color: var(--text-primary);
    margin: 0;
  }

  .field-hint {
    font-size: 0.8125rem;
    color: var(--text-muted);
    margin: 0;
    line-height: 1.5;
  }

  /* Theme picker */
  .theme-picker {
    display: flex;
    gap: 8px;
  }

  .theme-option {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    padding: 0.875rem 1.25rem;
    background: var(--surface);
    border: 1.5px solid var(--border);
    border-radius: var(--radius-lg);
    cursor: pointer;
    transition:
      border-color var(--duration-fast),
      background var(--duration-fast);
    position: relative;
    min-width: 80px;
    font-family: var(--font-sans);
  }

  .theme-option:hover {
    border-color: var(--border-strong);
    background: var(--surface-subtle);
  }
  .theme-option--active {
    border-color: var(--brand);
    background: var(--brand-subtle);
  }

  .theme-icon {
    color: var(--text-secondary);
  }
  .theme-option--active .theme-icon {
    color: var(--brand);
  }

  .theme-label {
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-secondary);
  }

  .theme-option--active .theme-label {
    color: var(--brand);
    font-weight: 600;
  }

  .theme-check {
    position: absolute;
    top: 6px;
    right: 6px;
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: var(--brand-subtle);
    border: 1px solid var(--brand-border);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  /* Prefs rows */
  .pref-row {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1.5rem;
  }

  .toggle-row {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1.5rem;
  }

  .pref-info {
    flex: 1;
    min-width: 0;
  }

  .pref-label {
    font-size: 0.875rem;
    font-weight: 500;
    color: var(--text-primary);
    margin: 0 0 3px;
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
    margin: 0 0;
  }

  .field-select {
    padding: 0.4375rem 0.75rem;
    font-size: 0.8125rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    outline: none;
    cursor: pointer;
    font-family: var(--font-sans);
    transition: border-color var(--duration-fast);
    min-width: 140px;
    flex-shrink: 0;
  }

  .field-select:focus {
    border-color: var(--brand);
    box-shadow: 0 0 0 3px var(--focus-ring);
  }

  .field-input-sm {
    padding: 0.4375rem 0.75rem;
    font-size: 0.8125rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    outline: none;
    font-family: var(--font-mono);
    transition: border-color var(--duration-fast);
    width: 120px;
    flex-shrink: 0;
  }

  .field-input-sm:focus {
    border-color: var(--brand);
    box-shadow: 0 0 0 3px var(--focus-ring);
  }

  /* Toggle switch */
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
    margin-top: 2px;
  }

  .toggle--on {
    background: var(--brand);
    border-color: var(--brand);
  }

  .toggle-thumb {
    position: absolute;
    top: 2px;
    left: 2px;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: white;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.2);
    transition: transform var(--duration-fast) var(--ease-out);
  }

  .toggle--on .toggle-thumb {
    transform: translateX(16px);
  }

  /* Notifications */
  .notif-intro {
    font-size: 0.875rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.5;
  }

  .notif-list {
    display: flex;
    flex-direction: column;
    gap: 0;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    overflow: hidden;
    padding: 1rem;
  }

  .notif-list .toggle-row {
    padding: 0.125rem 0;
  }
  .notif-list .pref-divider {
    margin: 0.75rem 0;
  }

  /* Save bar */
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
    .theme-picker {
      flex-wrap: wrap;
    }
    .field-select,
    .field-input-sm {
      min-width: 0;
      width: auto;
    }
  }
</style>

<!-- src/routes/(app)/settings/preferences/+page.svelte -->
<script lang="ts">
  import { createCalyphantApi } from "$lib/api";
  import { toast } from "$lib/stores/toast.svelte";
  import { themeStore } from "$lib/stores/theme.svelte";
  const api = createCalyphantApi({ baseUrl: "/api/v1" });

  type Theme = "light" | "dark" | "system";
  type Prefs = {
    theme: Theme;
    default_schema: string;
    query_limit: number;
    auto_save_queries: boolean;
    show_row_counts: boolean;
    notifications: {
      email: boolean;
      in_app: boolean;
      security_alerts: boolean;
      team_activity: boolean;
      schema_migrations: boolean;
      backup_alerts: boolean;
      billing_alerts: boolean;
      platform_updates: boolean;
    };
  };

  let prefs = $state<Prefs>({
    theme: "system",
    default_schema: "public",
    query_limit: 1000,
    auto_save_queries: true,
    show_row_counts: true,
    notifications: {
      email: true,
      in_app: true,
      security_alerts: true,
      team_activity: true,
      schema_migrations: true,
      backup_alerts: true,
      billing_alerts: true,
      platform_updates: false,
    },
  });

  let loading = $state(false);
  let saving = $state(false);

  $effect(() => {
    loading = true;
    api.iam.users
      .getPreferences()
      .then((result) => {
        if (!result.ok) {
          toast.error("Couldn't load preferences", result.error.error ?? "Please try again.");
          return;
        }
        prefs = { ...prefs, ...result.data };
      })
      .catch(() => {})
      .finally(() => {
        loading = false;
      });
  });

  async function savePrefs() {
    saving = true;
    try {
      const result = await api.iam.users.patchPreferences(prefs);
      if (!result.ok) {
        toast.error("Couldn't save preferences", result.error.error ?? "Try again in a moment.");
        return;
      }
      toast.success("Preferences saved");

      // Apply theme immediately
      if (prefs.theme !== "system") {
        themeStore.set(prefs.theme as "light" | "dark");
      }
    } catch {
      toast.error("Couldn't save preferences", "Try again in a moment.");
    } finally {
      saving = false;
    }
  }

  const notifLabels: Record<string, { label: string; desc: string }> = {
    email: { label: "Email notifications", desc: "Receive important updates by email" },
    in_app: { label: "In-app notifications", desc: "Show the notification bell in the app" },
    security_alerts: { label: "Security alerts", desc: "Password changes, new logins" },
    team_activity: { label: "Team activity", desc: "Members joining, leaving, role changes" },
    schema_migrations: {
      label: "Schema migrations",
      desc: "Applied, failed, or conflicted migrations",
    },
    backup_alerts: { label: "Backup alerts", desc: "Backup completed, failed, or storage full" },
    billing_alerts: { label: "Billing alerts", desc: "Upcoming charges, failed payments" },
    platform_updates: { label: "Product updates", desc: "New features and announcements" },
  };

  const themes: { id: Theme; label: string; icon: string }[] = [
    {
      id: "light",
      label: "Light",
      icon: `<svg width="18" height="18" viewBox="0 0 18 18" fill="none"><circle cx="9" cy="9" r="4" stroke="currentColor" stroke-width="1.4"/><path d="M9 1.5v2M9 14.5v2M1.5 9h2M14.5 9h2M3.5 3.5l1.4 1.4M13.1 13.1l1.4 1.4M3.5 14.5l1.4-1.4M13.1 4.9l1.4-1.4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`,
    },
    {
      id: "dark",
      label: "Dark",
      icon: `<svg width="18" height="18" viewBox="0 0 18 18" fill="none"><path d="M15.5 10.5A7 7 0 1 1 7.5 2.5a5.5 5.5 0 0 0 8 8z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>`,
    },
    {
      id: "system",
      label: "System",
      icon: `<svg width="18" height="18" viewBox="0 0 18 18" fill="none"><rect x="2" y="3" width="14" height="10" rx="1.5" stroke="currentColor" stroke-width="1.4"/><path d="M6 16h6M9 13v3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`,
    },
  ];

  const queryLimitOptions = [
    { value: 100, label: "100 rows" },
    { value: 500, label: "500 rows" },
    { value: 1000, label: "1,000 rows" },
    { value: 5000, label: "5,000 rows" },
    { value: 10000, label: "10,000 rows" },
  ];
</script>

<svelte:head>
  <title>Preferences — Calyphant Settings</title>
</svelte:head>

<div class="settings-page">
  <div class="settings-header">
    <h1 class="settings-title">Preferences</h1>
    <p class="settings-subtitle">Customize how Calyphant works for you.</p>
  </div>

  {#if loading}
    <div class="loading-state">
      {#each { length: 4 } as _, i (i)}
        <div class="skeleton-section">
          <div class="skeleton-label"></div>
          <div class="skeleton-body">
            <div class="skeleton skeleton-line" style="width: {60 + i * 10}%"></div>
            <div class="skeleton skeleton-line" style="width: {40 + i * 8}%"></div>
          </div>
        </div>
      {/each}
    </div>
  {:else}
    <!-- Theme -->
    <section class="settings-section">
      <div class="section-label">Appearance</div>
      <div class="section-body">
        <div class="form-field">
          <p class="field-label">Theme</p>
          <p class="field-hint">Choose how Calyphant looks. System follows your OS preference.</p>
          <div class="theme-picker">
            {#each themes as theme (theme.id)}
              <button
                class="theme-option {prefs.theme === theme.id ? 'theme-option--active' : ''}"
                onclick={() => (prefs.theme = theme.id)}
                aria-pressed={prefs.theme === theme.id}
              >
                <span class="theme-icon">
                  <!-- eslint-disable-next-line svelte/no-at-html-tags -->
                  {@html theme.icon}
                </span>
                <span class="theme-label">{theme.label}</span>
                {#if prefs.theme === theme.id}
                  <span class="theme-check">
                    <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
                      <path
                        d="M2 5l2 2.5L8 2.5"
                        stroke="var(--brand)"
                        stroke-width="1.5"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      />
                    </svg>
                  </span>
                {/if}
              </button>
            {/each}
          </div>
        </div>
      </div>
    </section>

    <!-- Query defaults -->
    <section class="settings-section">
      <div class="section-label">Query editor</div>
      <div class="section-body">
        <div class="pref-row">
          <div class="pref-info">
            <p class="pref-label">Default result limit</p>
            <p class="pref-desc">
              How many rows to return per query by default. You can override this per query.
            </p>
          </div>
          <select class="field-select" bind:value={prefs.query_limit}>
            {#each queryLimitOptions as opt (opt.value)}
              <option value={opt.value}>{opt.label}</option>
            {/each}
          </select>
        </div>

        <div class="pref-divider"></div>

        <div class="pref-row">
          <div class="pref-info">
            <p class="pref-label">Default schema</p>
            <p class="pref-desc">Which schema to load first when you open a connection.</p>
          </div>
          <input
            type="text"
            bind:value={prefs.default_schema}
            class="field-input-sm"
            placeholder="public"
          />
        </div>

        <div class="pref-divider"></div>

        <div class="toggle-row">
          <div class="pref-info">
            <p class="pref-label">Auto-save queries</p>
            <p class="pref-desc">Automatically save queries to your history when you run them.</p>
          </div>
          <button
            class="toggle {prefs.auto_save_queries ? 'toggle--on' : ''}"
            onclick={() => (prefs.auto_save_queries = !prefs.auto_save_queries)}
            role="switch"
            aria-checked={prefs.auto_save_queries}
            aria-label="Auto-save queries"
          >
            <span class="toggle-thumb"></span>
          </button>
        </div>

        <div class="pref-divider"></div>

        <div class="toggle-row">
          <div class="pref-info">
            <p class="pref-label">Show row counts in sidebar</p>
            <p class="pref-desc">
              Display estimated row counts next to table names. Turning this off makes the sidebar
              load faster.
            </p>
          </div>
          <button
            class="toggle {prefs.show_row_counts ? 'toggle--on' : ''}"
            onclick={() => (prefs.show_row_counts = !prefs.show_row_counts)}
            role="switch"
            aria-checked={prefs.show_row_counts}
            aria-label="Show row counts"
          >
            <span class="toggle-thumb"></span>
          </button>
        </div>
      </div>
    </section>

    <!-- Notifications -->
    <section class="settings-section">
      <div class="section-label">Notifications</div>
      <div class="section-body">
        <p class="notif-intro">
          Choose what you want to hear about. You can always change this later.
        </p>
        <div class="notif-list">
          {#each Object.entries(notifLabels) as [key, info] (key)}
            <div class="toggle-row">
              <div class="pref-info">
                <p class="pref-label">{info.label}</p>
                <p class="pref-desc">{info.desc}</p>
              </div>
              <button
                class="toggle {prefs.notifications[key as keyof typeof prefs.notifications]
                  ? 'toggle--on'
                  : ''}"
                onclick={() => {
                  prefs.notifications = {
                    ...prefs.notifications,
                    [key]: !prefs.notifications[key as keyof typeof prefs.notifications],
                  };
                }}
                role="switch"
                aria-checked={prefs.notifications[key as keyof typeof prefs.notifications]}
                aria-label={info.label}
              >
                <span class="toggle-thumb"></span>
              </button>
            </div>
            {#if key !== "platform_updates"}
              <div class="pref-divider"></div>
            {/if}
          {/each}
        </div>
      </div>
    </section>

    <!-- Save button -->
    <div class="save-bar">
      <button class="btn-save" onclick={savePrefs} disabled={saving}>
        {#if saving}
          <span class="spinner"></span>
          Saving…
        {:else}
          Save preferences
        {/if}
      </button>
    </div>
  {/if}
</div>
