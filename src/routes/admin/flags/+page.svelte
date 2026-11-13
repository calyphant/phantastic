<!-- src/routes/admin/flags/+page.svelte -->
<script lang="ts">
  import { createCalyphantApi } from "#lib/api/index.ts";
  import { toast } from "#lib/stores/toast.svelte.ts";

  const api = createCalyphantApi({});

  // Known platform feature flags
  const knownFlags = [
    { name: "ai_thinking_mode", description: "Enable deep-reasoning AI model (3× quota cost). Use for power users.", risky: false },
    { name: "beta_schema_editor", description: "Access to the next-gen visual schema editor. Still in testing.", risky: false },
    { name: "unlimited_ai_quota", description: "Remove daily AI request limits for the user.", risky: true },
    { name: "extended_query_timeout", description: "Doubles the query timeout limit beyond the tier default.", risky: false },
    { name: "admin_debug_panel", description: "Shows internal debug info on connection detail pages.", risky: false },
    { name: "early_access_monitoring", description: "Experimental monitoring dashboard with more raw PostgreSQL stats.", risky: false },
  ] as const;

  type FlagName = typeof knownFlags[number]["name"] | string;

  // Form state
  let userId = $state("");
  let selectedFlag = $state<FlagName>("ai_thinking_mode");
  let customFlag = $state("");
  let enabled = $state(true);
  let ttlDays = $state<number | null>(null);

  let submitting = $state(false);
  let setResult = $state<{ success: boolean; message: string } | null>(null);

  // Recent flag actions (local session history only)
  type RecentAction = {
    id: string;
    flag_name: string;
    user_id: string;
    enabled: boolean;
    ttl_days: number | null;
    at: Date;
  };
  let recentActions = $state<RecentAction[]>([]);

  const effectiveFlag = $derived(selectedFlag === "__custom__" ? customFlag.trim() : selectedFlag);

  async function handleSet() {
    if (!userId.trim()) { toast.error("User ID required", "Paste the user's UUID."); return; }
    if (!effectiveFlag) { toast.error("Flag name required"); return; }

    submitting = true;
    setResult = null;

    const res = await api.platform.admin.setFeatureFlag({
      flag_name: effectiveFlag,
      user_id: userId.trim(),
      enabled,
      ttl_days: ttlDays ?? undefined,
    });

    if (res.ok) {
      setResult = { success: true, message: `Flag "${effectiveFlag}" ${enabled ? "enabled" : "disabled"} for user ${userId.slice(0, 8)}…` };
      toast.success("Flag updated", setResult.message);
      recentActions = [
        { id: crypto.randomUUID(), flag_name: effectiveFlag, user_id: userId.trim(), enabled, ttl_days: ttlDays, at: new Date() },
        ...recentActions.slice(0, 9),
      ];
    } else {
      setResult = { success: false, message: res.error.error };
      toast.error("Failed to set flag", res.error.error);
    }

    submitting = false;
  }

  async function handleRemove(flagName: string, targetUserId: string) {
    const res = await api.platform.admin.removeFeatureFlag(flagName, targetUserId);
    if (res.ok) {
      toast.success("Flag removed");
      recentActions = recentActions.filter(a => !(a.flag_name === flagName && a.user_id === targetUserId));
    } else {
      toast.error("Failed to remove flag", res.error.error);
    }
  }
</script>

<svelte:head>
  <title>Feature Flags — Admin</title>
</svelte:head>

<div class="page">
  <header class="page-header">
    <div>
      <h1 class="page-title">Feature Flags</h1>
      <p class="page-sub">Turn specific features on or off for individual users. Great for testing, support, and early access.</p>
    </div>
  </header>

  <div class="content">
    <!-- Set flag form -->
    <div class="card-panel">
      <h2 class="panel-title">Set a Flag</h2>
      <p class="panel-sub">Changes take effect immediately. The user doesn't get notified.</p>

      <div class="form-grid">
        <div class="form-field">
          <label class="field-label" for="user-id">User ID</label>
          <input
            id="user-id"
            class="input"
            type="text"
            placeholder="Paste the user's UUID here..."
            bind:value={userId}
          />
        </div>

        <div class="form-field">
          <label class="field-label" for="flag-select">Flag</label>
          <select class="input" bind:value={selectedFlag} id="flag-select">
            {#each knownFlags as f (f.name)}
              <option value={f.name}>{f.name}</option>
            {/each}
            <option value="__custom__">— Custom flag name…</option>
          </select>
        </div>

        {#if selectedFlag === "__custom__"}
          <div class="form-field form-field--full">
            <label class="field-label" for="custom-flag">Custom Flag Name</label>
            <input
              id="custom-flag"
              class="input input--mono"
              type="text"
              placeholder="e.g. my_experimental_feature"
              bind:value={customFlag}
            />
          </div>
        {:else}
          {@const info = knownFlags.find(f => f.name === selectedFlag)}
          {#if info}
            <div class="flag-info form-field--full">
              <p class="flag-info__desc">{info.description}</p>
              {#if info.risky}
                <span class="badge badge-warning">Use carefully</span>
              {/if}
            </div>
          {/if}
        {/if}

        <div class="form-field">
          <label class="field-label" for="ttl">TTL (days)</label>
          <input
            id="ttl"
            class="input"
            type="number"
            min="1"
            max="365"
            placeholder="Leave empty = permanent"
            bind:value={ttlDays}
          />
          <span class="field-hint">Optional. Auto-removes the flag after N days.</span>
        </div>

        <div class="form-field">
          <span class="field-label" id="action-label">Action</span>
          <div class="toggle-group">
            <button
              class="toggle-btn {enabled ? 'toggle-btn--on' : ''}"
              onclick={() => (enabled = true)}
              type="button"
              aria-labelledby="action-label"
            >Enable</button>
            <button
              class="toggle-btn {!enabled ? 'toggle-btn--off' : ''}"
              onclick={() => (enabled = false)}
              type="button"
              aria-labelledby="action-label"
            >Disable</button>
          </div>
        </div>
      </div>

      {#if setResult}
        <div class="result-banner {setResult.success ? 'result-banner--success' : 'result-banner--error'}">
          {setResult.message}
        </div>
      {/if}

      <div class="form-footer">
        <button class="btn btn-primary" onclick={handleSet} disabled={submitting} type="button">
          {submitting ? "Saving…" : enabled ? "Enable Flag" : "Disable Flag"}
        </button>
      </div>
    </div>

    <!-- Known flags reference -->
    <div class="card-panel">
      <h2 class="panel-title">Available Flags</h2>
      <div class="flags-list">
        {#each knownFlags as f (f.name)}
          <div class="flag-row">
            <code class="flag-row__name">{f.name}</code>
            <p class="flag-row__desc">{f.description}</p>
            {#if f.risky}
              <span class="badge badge-warning badge-sm">Risky</span>
            {/if}
          </div>
        {/each}
      </div>
    </div>
  </div>

  <!-- Session history -->
  {#if recentActions.length > 0}
    <div class="session-history">
      <h2 class="panel-title">This Session's Changes</h2>
      <div class="history-table">
        <div class="history-head">
          <span>Flag</span>
          <span>User</span>
          <span>Action</span>
          <span>TTL</span>
          <span>Time</span>
          <span></span>
        </div>
        {#each recentActions as action (action.id)}
          <div class="history-row">
            <code class="history-flag">{action.flag_name}</code>
            <code class="history-uid">{action.user_id.slice(0, 8)}…</code>
            <span class="badge {action.enabled ? 'badge-success' : 'badge-neutral'}">{action.enabled ? "Enabled" : "Disabled"}</span>
            <span class="history-ttl">{action.ttl_days ? `${action.ttl_days}d` : "∞"}</span>
            <span class="history-time">{action.at.toLocaleTimeString()}</span>
            <button
              class="btn btn-ghost btn-sm"
              onclick={() => handleRemove(action.flag_name, action.user_id)}
              type="button"
            >Remove</button>
          </div>
        {/each}
      </div>
    </div>
  {/if}
</div>

<style>
  .page {
    padding: 2rem;
    max-width: 900px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
  }

  .page-title { font-size: 1.5rem; font-weight: 700; color: var(--text-primary); margin: 0 0 4px; }
  .page-sub { font-size: 0.875rem; color: var(--text-muted); margin: 0; }

  .content { display: flex; flex-direction: column; gap: 1rem; }

  .card-panel {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    padding: 1.5rem;
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  .panel-title {
    font-size: 0.9375rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
  }

  .panel-sub {
    font-size: 0.8125rem;
    color: var(--text-muted);
    margin: -0.5rem 0 0;
  }

  .form-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 1rem;
  }

  .form-field { display: flex; flex-direction: column; gap: 4px; }
  .form-field--full { grid-column: 1 / -1; }

  .field-label {
    font-size: 0.6875rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--text-muted);
  }

  .field-hint { font-size: 0.6875rem; color: var(--text-muted); }

  .input--mono { font-family: var(--font-mono); }

  .flag-info {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0.75rem 1rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
  }

  .flag-info__desc { font-size: 0.8125rem; color: var(--text-secondary); margin: 0; flex: 1; }

  .toggle-group { display: flex; gap: 0; }

  .toggle-btn {
    padding: 6px 16px;
    font-size: 0.8125rem;
    font-weight: 500;
    border: 1px solid var(--border);
    background: var(--surface-subtle);
    color: var(--text-muted);
    cursor: pointer;
    transition: all 0.12s;
  }

  .toggle-btn:first-child { border-radius: var(--radius-md) 0 0 var(--radius-md); }
  .toggle-btn:last-child { border-radius: 0 var(--radius-md) var(--radius-md) 0; border-left: none; }

  .toggle-btn--on {
    background: color-mix(in oklab, var(--success) 12%, var(--surface));
    color: var(--success);
    border-color: var(--success-border);
    font-weight: 600;
  }

  .toggle-btn--off {
    background: color-mix(in oklab, var(--error) 12%, var(--surface));
    color: var(--error);
    border-color: var(--error-border);
    font-weight: 600;
  }

  .result-banner {
    padding: 0.75rem 1rem;
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    border: 1px solid;
  }

  .result-banner--success {
    background: var(--success-subtle);
    border-color: var(--success-border);
    color: var(--success);
  }

  .result-banner--error {
    background: var(--error-subtle);
    border-color: var(--error-border);
    color: var(--error);
  }

  .form-footer { display: flex; justify-content: flex-end; }

  .flags-list { display: flex; flex-direction: column; gap: 0; }

  .flag-row {
    display: flex;
    align-items: center;
    gap: 1rem;
    padding: 0.75rem 0;
    border-bottom: 1px solid var(--border);
  }
  .flag-row:last-child { border-bottom: none; }

  .flag-row__name {
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    color: var(--text-primary);
    font-weight: 600;
    flex-shrink: 0;
    min-width: 200px;
  }

  .flag-row__desc {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
    flex: 1;
  }

  .badge-sm { font-size: 0.625rem; padding: 1px 6px; }

  .session-history {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    padding: 1.5rem;
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  .history-table { display: flex; flex-direction: column; gap: 0; }

  .history-head {
    display: grid;
    grid-template-columns: 1fr 100px 80px 50px 80px 80px;
    gap: 1rem;
    padding: 0.5rem 0;
    border-bottom: 1px solid var(--border);
    font-size: 0.625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.1em;
    color: var(--text-muted);
  }

  .history-row {
    display: grid;
    grid-template-columns: 1fr 100px 80px 50px 80px 80px;
    gap: 1rem;
    padding: 0.625rem 0;
    border-bottom: 1px solid var(--border);
    align-items: center;
    font-size: 0.8125rem;
  }

  .history-row:last-child { border-bottom: none; }

  .history-flag { font-family: var(--font-mono); font-size: 0.75rem; color: var(--text-primary); }
  .history-uid { font-family: var(--font-mono); font-size: 0.75rem; color: var(--text-muted); }
  .history-ttl { font-family: var(--font-mono); font-size: 0.75rem; color: var(--text-muted); }
  .history-time { font-size: 0.75rem; color: var(--text-muted); }

  @media (max-width: 700px) {
    .page { padding: 1rem; }
    .form-grid { grid-template-columns: 1fr; }
    .flag-row { flex-wrap: wrap; }
    .flag-row__name { min-width: auto; }
    .history-head, .history-row { grid-template-columns: 1fr 1fr 60px; }
    .history-head span:nth-child(3), .history-head span:nth-child(4), .history-head span:nth-child(5),
    .history-row > :nth-child(3), .history-row > :nth-child(4), .history-row > :nth-child(5) { display: none; }
  }
</style>
