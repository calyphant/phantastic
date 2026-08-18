<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import type {
    MigrationApprovalStatusResponse,
    MigrationConflictDiffResponse,
    MigrationResponse,
  } from "$lib/api/types";
  import {
    DETAIL_PANEL_TABS,
    createMigrationDetailState,
    type DetailFetchers,
    type DetailPanelTab,
    type LoadStatus,
    type MigrationDetailSnapshot,
  } from "$lib/stores/migrations/detail-state.svelte";

  interface Props {
    connectionId: string;
    /** Selected migration id. Passing null closes the panel body. */
    migrationId: string | null;
    fetchers: DetailFetchers;
    initialTab?: DetailPanelTab;
    /**
     * Optional consumer hook for snapshot changes — timeline uses this to
     * reflect load state on the row without threading state back through the API.
     */
    onSnapshot?: (snapshot: MigrationDetailSnapshot) => void;
  }

  let { connectionId, migrationId, fetchers, initialTab = "overview", onSnapshot }: Props =
    $props();

  // Panel is mounted per connection; caller remounts via {#key connectionId}
  // if the connection identity ever changes.
  // svelte-ignore state_referenced_locally
  const initialConnectionId = connectionId;
  // svelte-ignore state_referenced_locally
  const initialFetchers = fetchers;
  // svelte-ignore state_referenced_locally
  const initialTabValue = initialTab;

  const state = createMigrationDetailState({
    connectionId: initialConnectionId,
    fetchers: initialFetchers,
    initialTab: initialTabValue,
  });

  $effect(() => {
    const next = migrationId;
    untrack(() => state.selectMigration(next));
  });

  $effect(() => {
    const snapshot = state.snapshot;
    untrack(() => onSnapshot?.(snapshot));
  });

  onDestroy(() => state.dispose());

  function statusLabel<T>(load: LoadStatus<T>): string {
    switch (load.status) {
      case "idle":
        return "";
      case "loading":
        return "Loading…";
      case "loaded":
        return "";
      case "not_found":
        return "Not found";
      case "error":
        return load.message;
    }
  }

  function conflictDiffWarnings(diff: MigrationConflictDiffResponse): string[] {
    const warnings: string[] = [];
    if (!diff.projection_complete) warnings.push("Projection incomplete");
    if (diff.unsupported_sql_fragments.length > 0) {
      warnings.push(`${diff.unsupported_sql_fragments.length} unsupported SQL fragment(s)`);
    }
    return warnings;
  }

  function approvalHeadline(status: MigrationApprovalStatusResponse): string {
    if (!status.approval_required) return "Approval not required";
    return `Approval ${status.status} (${status.received_approvals}/${status.required_approvals})`;
  }

  function migrationHeadline(m: MigrationResponse): string {
    return `${m.version} · ${m.label}`;
  }
</script>

<section class="detail-panel" aria-label="Migration detail" data-tab={state.snapshot.tab}>
  <header class="detail-panel__header">
    {#if state.snapshot.migration.status === "loaded"}
      <h2 class="detail-panel__title">{migrationHeadline(state.snapshot.migration.data)}</h2>
    {:else if state.snapshot.migration.status === "loading"}
      <h2 class="detail-panel__title detail-panel__title--placeholder">Loading migration…</h2>
    {:else if state.snapshot.migration.status === "not_found"}
      <h2 class="detail-panel__title detail-panel__title--error">Migration not found</h2>
    {:else if state.snapshot.migration.status === "error"}
      <h2 class="detail-panel__title detail-panel__title--error">
        {state.snapshot.migration.message}
      </h2>
    {:else}
      <h2 class="detail-panel__title detail-panel__title--placeholder">Select a migration</h2>
    {/if}

    <nav class="detail-panel__tabs" aria-label="Migration detail tabs">
      {#each DETAIL_PANEL_TABS as tab (tab)}
        <button
          type="button"
          class="detail-panel__tab"
          class:detail-panel__tab--active={state.snapshot.tab === tab}
          aria-pressed={state.snapshot.tab === tab}
          onclick={() => state.setTab(tab)}
        >
          {tab}
        </button>
      {/each}
    </nav>
  </header>

  {#if state.snapshot.migrationId && state.snapshot.migration.status === "not_found"}
    <div class="detail-panel__body detail-panel__body--empty">
      <p>The migration you tried to open no longer exists. Refresh the timeline.</p>
    </div>
  {:else if !state.snapshot.migrationId}
    <div class="detail-panel__body detail-panel__body--empty">
      <p>Select a migration to see its detail.</p>
    </div>
  {:else if state.snapshot.tab === "overview"}
    <div class="detail-panel__body">
      {#if state.snapshot.migration.status === "loaded"}
        <dl class="detail-panel__meta">
          <div>
            <dt>Status</dt>
            <dd>{state.snapshot.migration.data.status}</dd>
          </div>
          <div>
            <dt>Version</dt>
            <dd><code>{state.snapshot.migration.data.version}</code></dd>
          </div>
          <div>
            <dt>Series</dt>
            <dd><code>{state.snapshot.migration.data.series_id ?? "—"}</code></dd>
          </div>
        </dl>
        <div class="detail-panel__actions">
          <button type="button" onclick={() => state.requestExport()}>Export</button>
          {#if state.snapshot.exportResult.status === "loading"}
            <span class="detail-panel__hint">Exporting…</span>
          {:else if state.snapshot.exportResult.status === "error"}
            <span class="detail-panel__error-inline"
              >Export failed: {state.snapshot.exportResult.message}</span
            >
          {:else if state.snapshot.exportResult.status === "loaded"}
            <span class="detail-panel__hint"
              >Ready: {state.snapshot.exportResult.data.filename}</span
            >
          {/if}
        </div>
      {:else}
        <p class="detail-panel__hint">{statusLabel(state.snapshot.migration)}</p>
      {/if}
    </div>
  {:else if state.snapshot.tab === "sql"}
    <div class="detail-panel__body">
      {#if state.snapshot.migration.status === "loaded"}
        {@const sqlText = state.snapshot.migration.data.up_sql ?? ""}
        {#if sqlText}
          <pre class="detail-panel__sql"><code>{sqlText}</code></pre>
        {:else}
          <p class="detail-panel__hint">No SQL body returned for this migration.</p>
        {/if}
      {:else}
        <p class="detail-panel__hint">{statusLabel(state.snapshot.migration)}</p>
      {/if}
    </div>
  {:else if state.snapshot.tab === "conflicts"}
    <div class="detail-panel__body">
      {#if state.snapshot.conflictDiff.status === "loaded"}
        {@const warnings = conflictDiffWarnings(state.snapshot.conflictDiff.data)}
        {#if warnings.length > 0}
          <ul class="detail-panel__warnings">
            {#each warnings as warning (warning)}
              <li>{warning}</li>
            {/each}
          </ul>
        {/if}
        <p class="detail-panel__hint">
          {state.snapshot.conflictDiff.data.conflicts_by_object.length} conflict object(s).
        </p>
        <div class="detail-panel__actions">
          <button type="button" onclick={() => state.requestAiExplanation()}>Explain with AI</button
          >
          <button type="button" onclick={() => state.requestRenameSuggestions()}
            >Suggest renames</button
          >
        </div>
        {#if state.snapshot.aiExplanation.status === "loading"}
          <p class="detail-panel__hint">Generating explanation…</p>
        {:else if state.snapshot.aiExplanation.status === "error"}
          <p class="detail-panel__error-inline">
            Explanation unavailable: {state.snapshot.aiExplanation.message}
          </p>
        {:else if state.snapshot.aiExplanation.status === "loaded"}
          <p class="detail-panel__hint">
            {state.snapshot.aiExplanation.data.advisory.summary}
          </p>
        {/if}
      {:else if state.snapshot.conflictDiff.status === "loading"}
        <p class="detail-panel__hint">Computing conflict diff…</p>
      {:else if state.snapshot.conflictDiff.status === "error"}
        <p class="detail-panel__error-inline">{state.snapshot.conflictDiff.message}</p>
      {/if}
    </div>
  {:else if state.snapshot.tab === "approvals"}
    <div class="detail-panel__body">
      {#if state.snapshot.approval.status === "loaded"}
        <p>{approvalHeadline(state.snapshot.approval.data)}</p>
      {:else}
        <p class="detail-panel__hint">{statusLabel(state.snapshot.approval)}</p>
      {/if}
    </div>
  {:else if state.snapshot.tab === "events"}
    <div class="detail-panel__body">
      {#if state.snapshot.events.status === "loaded"}
        <p class="detail-panel__hint">
          {state.snapshot.events.data.items.length} event(s).
        </p>
      {:else if state.snapshot.events.status === "loading"}
        <p class="detail-panel__hint">Loading events…</p>
      {:else if state.snapshot.events.status === "error"}
        <p class="detail-panel__error-inline">{state.snapshot.events.message}</p>
      {:else}
        <p class="detail-panel__hint">Events not available.</p>
      {/if}
    </div>
  {/if}
</section>

<style>
  .detail-panel {
    border: 1px solid var(--border);
    border-radius: var(--radius-lg, 12px);
    background: var(--surface);
    display: grid;
    gap: 0.75rem;
    padding: 0.875rem 1rem;
  }

  .detail-panel__header {
    display: grid;
    gap: 0.5rem;
    border-bottom: 1px solid var(--border);
    padding-bottom: 0.75rem;
  }

  .detail-panel__title {
    margin: 0;
    font-size: 0.9375rem;
    font-weight: 800;
  }

  .detail-panel__title--placeholder {
    color: var(--text-muted);
    font-weight: 600;
  }

  .detail-panel__title--error {
    color: var(--error);
  }

  .detail-panel__tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
  }

  .detail-panel__tab {
    border: 1px solid var(--border);
    border-radius: 999px;
    background: var(--surface-subtle);
    color: var(--text-secondary);
    padding: 0.125rem 0.625rem;
    font-size: 0.75rem;
    text-transform: capitalize;
    cursor: pointer;
  }

  .detail-panel__tab--active {
    background: var(--brand-subtle, var(--surface));
    color: var(--text-primary);
    border-color: var(--brand, var(--border));
  }

  .detail-panel__body {
    display: grid;
    gap: 0.5rem;
  }

  .detail-panel__body--empty {
    color: var(--text-muted);
    font-size: 0.8125rem;
  }

  .detail-panel__meta {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
    gap: 0.5rem;
    margin: 0;
  }

  .detail-panel__meta dt {
    font-size: 0.625rem;
    font-weight: 800;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--text-muted);
  }

  .detail-panel__meta dd {
    margin: 0.125rem 0 0;
    font-size: 0.8125rem;
  }

  .detail-panel__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
  }

  .detail-panel__hint {
    margin: 0;
    color: var(--text-muted);
    font-size: 0.75rem;
  }

  .detail-panel__error-inline {
    color: var(--error);
    font-size: 0.75rem;
  }

  .detail-panel__warnings {
    margin: 0;
    padding-left: 1.125rem;
    color: var(--warning);
    font-size: 0.75rem;
  }

  .detail-panel__sql {
    margin: 0;
    padding: 0.5rem 0.625rem;
    border-radius: 8px;
    background: var(--surface-subtle);
    color: var(--text-primary);
    font-family: var(--font-mono);
    font-size: 0.75rem;
    white-space: pre-wrap;
    overflow-x: auto;
  }
</style>
