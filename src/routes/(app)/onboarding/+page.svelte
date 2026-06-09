<!-- src/routes/(app)/onboarding/+page.svelte -->
<script lang="ts">
  import { goto } from "$app/navigation";
  import { page } from "$app/stores";
  import { createCalyphantApi } from "$lib/api";
  import { toast } from "$lib/stores/toast.svelte";
  import { refreshAccountSession } from "$lib/utils/auth-session";
  import {
    enterWorkspace,
    prepareWorkspaceEntry,
    workspaceEntryFailureMessage,
    type WorkspaceEntryTarget,
  } from "$lib/utils/workspace-entry";

  const api = createCalyphantApi({ baseUrl: "/api/v1" });

  // Steps
  const STEPS = [
    { id: "welcome", label: "Welcome" },
    { id: "workspace", label: "Workspace" },
    { id: "connect", label: "Connect" },
    { id: "done", label: "Done" },
  ] as const;

  type StepId = (typeof STEPS)[number]["id"];

  let currentStep = $state<StepId>("welcome");
  let loading = $state(false);

  // Workspace form
  let workspaceName = $state("");
  let workspaceError = $state("");
  let createdWorkspace = $state<WorkspaceEntryTarget | null>(null);

  // Connection form
  let dbUrl = $state("");
  let dbName = $state("");
  let testing = $state(false);
  let testResult = $state<{ success: boolean; message: string; pg_version?: string } | null>(null);
  let skippedConnection = $state(false);

  const stepIndex = $derived(STEPS.findIndex((s) => s.id === currentStep));

  function goTo(step: StepId) {
    currentStep = step;
  }

  async function createWorkspace() {
    if (!workspaceName.trim()) {
      workspaceError = "Give your workspace a name.";
      return;
    }
    if (workspaceName.trim().length < 2) {
      workspaceError = "Name needs at least 2 characters.";
      return;
    }
    workspaceError = "";
    loading = true;
    try {
      const accountSession = await refreshAccountSession();
      if (!accountSession.ok) {
        workspaceError = accountSession.message;
        return;
      }

      const result = await api.iam.teams.createWorkspace(
        { name: workspaceName.trim() },
        accountSession.accessToken
      );
      if (!result.ok) {
        workspaceError = result.error.error ?? "Something went wrong. Try again.";
        return;
      }
      const data = result.data;
      createdWorkspace = { id: data.id, slug: data.slug };
      const entry = await prepareWorkspaceEntry(createdWorkspace);
      if (!entry.ok) {
        workspaceError = workspaceEntryFailureMessage(entry);
        return;
      }
      goTo("connect");
    } catch {
      workspaceError = "Couldn't reach the server. Check your connection.";
    } finally {
      loading = false;
    }
  }

  async function testConnection() {
    if (!dbUrl.trim()) return;
    testing = true;
    testResult = null;
    try {
      const result = await api.engine.connections.test(dbUrl.trim());
      if (result.ok && result.data.success) {
        testResult = {
          success: true,
          message: `Connected to PostgreSQL ${result.data.pg_version ?? ""}`,
          pg_version: result.data.pg_version,
        };
      } else {
        const message = result.ok
          ? (result.data.error ?? "Connection failed.")
          : (result.error.error ?? "Connection failed.");
        testResult = { success: false, message };
      }
    } catch {
      testResult = { success: false, message: "Network error. Check your URL." };
    } finally {
      testing = false;
    }
  }

  async function createConnection() {
    if (!testResult?.success) return;
    loading = true;
    try {
      const result = await api.engine.connections.create({
        url: dbUrl.trim(),
        name: dbName.trim() || "My Database",
      });
      if (!result.ok) throw new Error(result.error.error);
      goTo("done");
    } catch {
      toast.error("Couldn't save connection", "You can add it later from your workspace.");
      goTo("done");
    } finally {
      loading = false;
    }
  }

  function skipConnection() {
    skippedConnection = true;
    goTo("done");
  }

  async function finish() {
    if (!createdWorkspace) {
      goto("/workspaces");
      return;
    }

    loading = true;
    try {
      const entry = await enterWorkspace(createdWorkspace);
      if (!entry.ok) {
        toast.error("Couldn't open workspace", workspaceEntryFailureMessage(entry));
      }
    } finally {
      loading = false;
    }
  }

  const user = $derived($page.data?.user);
  const firstName = $derived(() => {
    const name = user?.full_name ?? user?.email ?? "";
    return name.split(" ")[0] || name.split("@")[0] || "there";
  });
</script>

<svelte:head>
  <title>Getting started — Calyphant</title>
</svelte:head>

<div class="onboarding-shell">
  <!-- Left panel — progress -->
  <aside class="onboarding-sidebar">
    <div class="sidebar-brand">
      <div class="brand-icon">
        <svg width="18" height="18" viewBox="0 0 28 28" fill="none">
          <path
            d="M8 14C8 10.686 10.686 8 14 8C16.093 8 17.933 9.06 19 10.667"
            stroke="white"
            stroke-width="2"
            stroke-linecap="round"
          />
          <circle cx="14" cy="14" r="2.5" fill="white" />
          <path
            d="M20 14C20 17.314 17.314 20 14 20C11.907 20 10.067 18.94 9 17.333"
            stroke="white"
            stroke-width="2"
            stroke-linecap="round"
          />
        </svg>
      </div>
      <span class="brand-name">Calyphant</span>
    </div>

    <div class="step-list">
      {#each STEPS as step, i (step.id)}
        {@const status = i < stepIndex ? "done" : i === stepIndex ? "active" : "upcoming"}
        <div class="step-item step-item--{status}">
          <div class="step-dot">
            {#if status === "done"}
              <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
                <path
                  d="M2 5l2 2 4-4"
                  stroke="currentColor"
                  stroke-width="1.5"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
            {:else if status === "active"}
              <div class="step-dot-pulse"></div>
            {:else}
              <span class="step-num">{i + 1}</span>
            {/if}
          </div>
          <span class="step-label">{step.label}</span>
        </div>
      {/each}
    </div>

    <div class="sidebar-footer">
      <a href="/workspaces" class="skip-link">Skip setup →</a>
    </div>
  </aside>

  <!-- Right panel — content -->
  <main class="onboarding-content">
    <div class="onboarding-card">
      <!-- STEP: Welcome -->
      {#if currentStep === "welcome"}
        <div class="step-content animate-fade-in-up">
          <div class="welcome-badge">
            <svg width="32" height="32" viewBox="0 0 32 32" fill="none">
              <rect width="32" height="32" rx="8" fill="var(--brand)" />
              <path
                d="M9 16C9 12.134 12.134 9 16 9C18.449 9 20.591 10.297 21.75 12.25"
                stroke="white"
                stroke-width="2"
                stroke-linecap="round"
              />
              <circle cx="16" cy="16" r="3" fill="white" />
              <path
                d="M23 16C23 19.866 19.866 23 16 23C13.551 23 11.409 21.703 10.25 19.75"
                stroke="white"
                stroke-width="2"
                stroke-linecap="round"
              />
            </svg>
          </div>
          <h1 class="step-title">Hey {firstName()}, welcome.</h1>
          <p class="step-desc">
            You're in. Let's get you set up so you can actually start working with your databases.
            This takes about 2 minutes — promise.
          </p>

          <div class="welcome-features">
            {#each [{ icon: "🏗️", text: "Create a workspace for your team or project" }, { icon: "🔌", text: "Connect your PostgreSQL database" }, { icon: "🚀", text: "Start browsing, editing, and querying" }] as feat (feat.text)}
              <div class="welcome-feat">
                <span class="feat-icon">{feat.icon}</span>
                <span class="feat-text">{feat.text}</span>
              </div>
            {/each}
          </div>

          <button class="btn-next" onclick={() => goTo("workspace")}>
            Let's go
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <path
                d="M3 8h10M9 4l4 4-4 4"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </button>
        </div>

        <!-- STEP: Workspace -->
      {:else if currentStep === "workspace"}
        <div class="step-content animate-fade-in-up">
          <div class="step-icon-wrap">
            <svg width="22" height="22" viewBox="0 0 22 22" fill="none">
              <rect
                x="2"
                y="2"
                width="8"
                height="8"
                rx="1.5"
                stroke="var(--brand)"
                stroke-width="1.5"
              />
              <rect
                x="12"
                y="2"
                width="8"
                height="8"
                rx="1.5"
                stroke="var(--brand)"
                stroke-width="1.5"
              />
              <rect
                x="2"
                y="12"
                width="8"
                height="8"
                rx="1.5"
                stroke="var(--brand)"
                stroke-width="1.5"
              />
              <rect
                x="12"
                y="12"
                width="8"
                height="8"
                rx="1.5"
                stroke="var(--brand)"
                stroke-width="1.5"
              />
            </svg>
          </div>
          <h1 class="step-title">Name your workspace</h1>
          <p class="step-desc">
            A workspace is where everything lives — your database connections, migrations, backups,
            and team. You can always rename it later.
          </p>

          <div class="form-group">
            <label for="workspace-name" class="form-label">Workspace name</label>
            <input
              id="workspace-name"
              type="text"
              bind:value={workspaceName}
              placeholder="e.g. Acme Corp, Side Project, Personal"
              class="form-input {workspaceError ? 'form-input--error' : ''}"
              onkeydown={(e) => e.key === "Enter" && createWorkspace()}
            />
            {#if workspaceError}
              <p class="form-error">{workspaceError}</p>
            {/if}
            <p class="form-hint">
              This becomes part of your workspace URL: <code>calyphant.com/w/your-name</code>
            </p>
          </div>

          <div class="step-actions">
            <button class="btn-back" onclick={() => goTo("welcome")}>← Back</button>
            <button class="btn-next" onclick={createWorkspace} disabled={loading}>
              {#if loading}
                <span class="spinner"></span>
                Creating…
              {:else}
                Continue →
              {/if}
            </button>
          </div>
        </div>

        <!-- STEP: Connect -->
      {:else if currentStep === "connect"}
        <div class="step-content animate-fade-in-up">
          <div class="step-icon-wrap">
            <svg width="22" height="22" viewBox="0 0 22 22" fill="none">
              <path
                d="M11 2v4M11 16v4M2 11h4M16 11h4"
                stroke="var(--brand)"
                stroke-width="1.5"
                stroke-linecap="round"
              />
              <circle cx="11" cy="11" r="4" stroke="var(--brand)" stroke-width="1.5" />
              <circle cx="11" cy="11" r="1.5" fill="var(--brand)" />
            </svg>
          </div>
          <h1 class="step-title">Connect a database</h1>
          <p class="step-desc">
            Paste your PostgreSQL connection URL. We'll test it and you'll be ready to go. Works
            with Neon, Supabase, Railway, RDS — all of them.
          </p>

          <div class="form-group">
            <label for="db-url" class="form-label">Connection URL</label>
            <div class="url-input-wrap">
              <input
                id="db-url"
                type="password"
                bind:value={dbUrl}
                placeholder="postgresql://user:pass@host:5432/dbname"
                class="form-input url-input"
                autocomplete="off"
              />
              <button class="test-btn" onclick={testConnection} disabled={!dbUrl.trim() || testing}>
                {#if testing}
                  <span class="spinner spinner--sm"></span>
                {:else}
                  Test
                {/if}
              </button>
            </div>

            {#if testResult}
              <div class="test-result test-result--{testResult.success ? 'success' : 'error'}">
                {#if testResult.success}
                  <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                    <circle cx="7" cy="7" r="5.5" stroke="var(--success)" stroke-width="1.2" />
                    <path
                      d="M4 7l2 2 4-4"
                      stroke="var(--success)"
                      stroke-width="1.2"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    />
                  </svg>
                {:else}
                  <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                    <circle cx="7" cy="7" r="5.5" stroke="var(--error)" stroke-width="1.2" />
                    <path
                      d="M4.5 4.5l5 5M9.5 4.5l-5 5"
                      stroke="var(--error)"
                      stroke-width="1.2"
                      stroke-linecap="round"
                    />
                  </svg>
                {/if}
                <span>{testResult.message}</span>
              </div>
            {/if}
          </div>

          {#if testResult?.success}
            <div class="form-group">
              <label for="db-name" class="form-label"
                >Give it a name <span class="label-opt">(optional)</span></label
              >
              <input
                id="db-name"
                type="text"
                bind:value={dbName}
                placeholder="e.g. Production DB, Staging"
                class="form-input"
              />
            </div>
          {/if}

          <div class="step-actions">
            <button class="btn-skip" onclick={skipConnection}>Skip for now</button>
            <button
              class="btn-next"
              onclick={createConnection}
              disabled={!testResult?.success || loading}
            >
              {#if loading}
                <span class="spinner"></span>
                Saving…
              {:else}
                Add connection →
              {/if}
            </button>
          </div>
        </div>

        <!-- STEP: Done -->
      {:else if currentStep === "done"}
        <div class="step-content step-content--done animate-fade-in-up">
          <div class="done-ring">
            <svg width="36" height="36" viewBox="0 0 36 36" fill="none">
              <path
                d="M8 18l6 6 14-14"
                stroke="var(--success)"
                stroke-width="2.5"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </div>
          <h1 class="step-title">You're all set.</h1>
          <p class="step-desc">
            Your workspace is ready.
            {#if !skippedConnection}
              Your database is connected. You can start exploring right now.
            {:else}
              You can connect a database anytime from your workspace.
            {/if}
          </p>

          <div class="done-checklist">
            <div class="done-check done-check--done">
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none"
                ><path
                  d="M2 6l2.5 2.5L10 3"
                  stroke="var(--success)"
                  stroke-width="1.4"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                /></svg
              >
              Workspace created
            </div>
            <div
              class="done-check {!skippedConnection ? 'done-check--done' : 'done-check--skipped'}"
            >
              {#if !skippedConnection}
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none"
                  ><path
                    d="M2 6l2.5 2.5L10 3"
                    stroke="var(--success)"
                    stroke-width="1.4"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  /></svg
                >
              {:else}
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none"
                  ><path
                    d="M3 6h6"
                    stroke="var(--text-muted)"
                    stroke-width="1.4"
                    stroke-linecap="round"
                  /></svg
                >
              {/if}
              Database {!skippedConnection ? "connected" : "— skipped"}
            </div>
          </div>

          <button class="btn-finish" onclick={finish} disabled={loading}>
            {loading ? "Opening workspace…" : "Open my workspace"}
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <path
                d="M3 8h10M9 4l4 4-4 4"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </button>
        </div>
      {/if}
    </div>
  </main>
</div>

<style>
  .onboarding-shell {
    min-height: 100dvh;
    display: grid;
    grid-template-columns: 260px 1fr;
    background: var(--bg);
  }

  /* ── Sidebar ── */
  .onboarding-sidebar {
    background: var(--surface);
    border-right: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    padding: 1.5rem 1.25rem;
    position: sticky;
    top: 0;
    height: 100dvh;
  }

  .sidebar-brand {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 2.5rem;
  }

  .brand-icon {
    width: 28px;
    height: 28px;
    border-radius: 7px;
    background: var(--brand);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .brand-name {
    font-family: var(--font-mono);
    font-size: 0.9375rem;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.02em;
  }

  .step-list {
    display: flex;
    flex-direction: column;
    gap: 0;
    flex: 1;
  }

  .step-item {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 0.5rem 0.625rem;
    border-radius: var(--radius-md);
    transition: background var(--duration-fast) var(--ease-out);
    position: relative;
  }

  .step-item--active {
    background: var(--brand-subtle);
  }

  .step-dot {
    width: 24px;
    height: 24px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    font-size: 0.6875rem;
    font-weight: 600;
    font-family: var(--font-mono);
    transition: all var(--duration-base) var(--ease-out);
  }

  .step-item--done .step-dot {
    background: var(--success-subtle);
    color: var(--success);
    border: 1px solid var(--success-border);
  }

  .step-item--active .step-dot {
    background: var(--brand);
    color: white;
    box-shadow: 0 0 0 4px var(--brand-subtle);
  }

  .step-item--upcoming .step-dot {
    background: var(--surface-subtle);
    color: var(--text-muted);
    border: 1px solid var(--border);
  }

  .step-dot-pulse {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: white;
    animation: pulse-dot 1.5s ease-in-out infinite;
  }

  .step-num {
    font-size: 0.625rem;
    font-weight: 700;
  }

  .step-label {
    font-size: 0.875rem;
    font-weight: 500;
    transition: color var(--duration-fast);
  }

  .step-item--done .step-label {
    color: var(--text-secondary);
  }
  .step-item--active .step-label {
    color: var(--brand);
    font-weight: 600;
  }
  .step-item--upcoming .step-label {
    color: var(--text-muted);
  }

  .sidebar-footer {
    margin-top: auto;
    padding-top: 1rem;
    border-top: 1px solid var(--border);
  }

  .skip-link {
    font-size: 0.8125rem;
    color: var(--text-muted);
    text-decoration: none;
    transition: color var(--duration-fast);
  }

  .skip-link:hover {
    color: var(--text-secondary);
  }

  /* ── Content ── */
  .onboarding-content {
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 3rem 2rem;
    min-height: 100dvh;
  }

  .onboarding-card {
    width: 100%;
    max-width: 520px;
  }

  .step-content {
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
  }

  .step-content--done {
    align-items: center;
    text-align: center;
  }

  /* Welcome step */
  .welcome-badge {
    width: 64px;
    height: 64px;
    margin-bottom: 0.25rem;
  }

  .step-icon-wrap {
    width: 48px;
    height: 48px;
    border-radius: var(--radius-lg);
    background: var(--brand-subtle);
    border: 1px solid var(--brand-border);
    display: flex;
    align-items: center;
    justify-content: center;
    margin-bottom: 0.25rem;
  }

  .step-title {
    font-family: var(--font-sans);
    font-size: 2rem;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.025em;
    margin: 0;
    line-height: 1.15;
  }

  .step-desc {
    font-size: 0.9375rem;
    color: var(--text-secondary);
    line-height: 1.6;
    margin: 0;
    max-width: 44ch;
  }

  .welcome-features {
    display: flex;
    flex-direction: column;
    gap: 0.625rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    padding: 1rem 1.25rem;
  }

  .welcome-feat {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 0.875rem;
    color: var(--text-secondary);
  }

  .feat-icon {
    font-size: 1rem;
    flex-shrink: 0;
  }
  .feat-text {
    line-height: 1.4;
  }

  /* Form */
  .form-group {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .form-label {
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-secondary);
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .label-opt {
    color: var(--text-muted);
    font-weight: 400;
    font-size: 0.75rem;
  }

  .form-input {
    width: 100%;
    padding: 0.6875rem 0.875rem;
    font-family: var(--font-sans);
    font-size: 0.875rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    outline: none;
    transition:
      border-color var(--duration-fast),
      box-shadow var(--duration-fast);
    box-sizing: border-box;
  }

  .form-input::placeholder {
    color: var(--text-muted);
  }
  .form-input:focus {
    border-color: var(--brand);
    box-shadow: 0 0 0 3px var(--focus-ring);
  }
  .form-input--error {
    border-color: var(--error);
  }

  .url-input-wrap {
    display: flex;
    gap: 8px;
  }

  .url-input {
    flex: 1;
    font-family: var(--font-mono);
    font-size: 0.8125rem;
  }

  .test-btn {
    padding: 0 1rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    color: var(--text-primary);
    font-size: 0.8125rem;
    font-weight: 500;
    cursor: pointer;
    white-space: nowrap;
    transition:
      background var(--duration-fast),
      border-color var(--duration-fast);
    display: flex;
    align-items: center;
    gap: 6px;
    font-family: var(--font-sans);
  }

  .test-btn:hover:not(:disabled) {
    background: var(--surface-subtle);
    border-color: var(--border-strong);
  }
  .test-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .test-result {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 0.8125rem;
    padding: 0.5rem 0.75rem;
    border-radius: var(--radius-sm);
    border: 1px solid;
  }

  .test-result--success {
    background: var(--success-subtle);
    border-color: var(--success-border);
    color: var(--success);
  }

  .test-result--error {
    background: var(--error-subtle);
    border-color: var(--error-border);
    color: var(--error);
  }

  .form-error {
    font-size: 0.75rem;
    color: var(--error);
    margin: 0;
  }

  .form-hint {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
    line-height: 1.5;
  }

  .form-hint code {
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    padding: 1px 4px;
    border-radius: var(--radius-xs);
    color: var(--text-secondary);
  }

  /* Done step */
  .done-ring {
    width: 80px;
    height: 80px;
    border-radius: 50%;
    background: color-mix(in oklab, var(--success) 10%, transparent);
    border: 2px solid color-mix(in oklab, var(--success) 30%, transparent);
    display: flex;
    align-items: center;
    justify-content: center;
    animation: pop-in 0.5s cubic-bezier(0.34, 1.56, 0.64, 1) both;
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

  .done-checklist {
    display: flex;
    flex-direction: column;
    gap: 8px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    padding: 1rem 1.25rem;
    width: 100%;
  }

  .done-check {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 0.875rem;
  }

  .done-check--done {
    color: var(--text-secondary);
  }
  .done-check--skipped {
    color: var(--text-muted);
  }

  /* Buttons */
  .step-actions {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-top: 0.5rem;
  }

  .btn-next,
  .btn-finish {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 0.6875rem 1.5rem;
    background: var(--brand);
    color: #fff;
    font-family: var(--font-sans);
    font-size: 0.9375rem;
    font-weight: 600;
    border: none;
    border-radius: var(--radius-md);
    cursor: pointer;
    transition:
      background var(--duration-fast),
      transform var(--duration-fast);
    box-shadow: 0 2px 8px rgba(79, 124, 255, 0.3);
    text-decoration: none;
  }

  .btn-next:hover:not(:disabled),
  .btn-finish:hover {
    background: var(--brand-hover);
    transform: translateY(-1px);
  }

  .btn-next:disabled,
  .btn-finish:disabled {
    opacity: 0.65;
    cursor: not-allowed;
  }

  .btn-finish {
    width: 100%;
    justify-content: center;
    padding: 0.75rem 2rem;
  }

  .btn-back {
    background: none;
    border: none;
    font-size: 0.875rem;
    color: var(--text-muted);
    cursor: pointer;
    padding: 0.5rem 0.75rem;
    border-radius: var(--radius-sm);
    font-family: var(--font-sans);
    transition:
      color var(--duration-fast),
      background var(--duration-fast);
  }

  .btn-back:hover {
    color: var(--text-secondary);
    background: var(--surface-subtle);
  }

  .btn-skip {
    background: none;
    border: none;
    font-size: 0.875rem;
    color: var(--text-muted);
    cursor: pointer;
    padding: 0.5rem;
    font-family: var(--font-sans);
    transition: color var(--duration-fast);
    margin-right: auto;
  }

  .btn-skip:hover {
    color: var(--text-secondary);
  }

  /* Spinner */
  .spinner {
    width: 16px;
    height: 16px;
    border: 2px solid rgba(255, 255, 255, 0.3);
    border-top-color: #fff;
    border-radius: 50%;
    animation: spin 0.7s linear infinite;
    flex-shrink: 0;
  }

  .spinner--sm {
    width: 13px;
    height: 13px;
    border-color: rgba(0, 0, 0, 0.15);
    border-top-color: var(--text-primary);
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  /* Responsive */
  @media (max-width: 640px) {
    .onboarding-shell {
      grid-template-columns: 1fr;
    }

    .onboarding-sidebar {
      position: relative;
      height: auto;
      flex-direction: row;
      align-items: center;
      padding: 1rem;
      border-right: none;
      border-bottom: 1px solid var(--border);
    }

    .sidebar-brand {
      margin-bottom: 0;
      margin-right: auto;
    }
    .step-list {
      flex-direction: row;
      gap: 4px;
    }
    .step-label {
      display: none;
    }
    .sidebar-footer {
      border-top: none;
      padding-top: 0;
      margin-top: 0;
    }

    .onboarding-content {
      align-items: flex-start;
      padding: 2rem 1.25rem;
      min-height: auto;
    }

    .step-title {
      font-size: 1.5rem;
    }
  }
</style>
