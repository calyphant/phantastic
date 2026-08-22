<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import type {
    MigrationAffectedObject,
    MigrationConflictStrategy,
    MigrationResponse,
    MigrationSplitResponse,
    ResolveMigrationResponse,
  } from "$lib/api/types";
  import {
    createConflictPanelState,
    type ConflictPanelFetchers,
    type ConflictPanelTab,
  } from "$lib/stores/migrations/conflict-panel-state.svelte";

  interface Props {
    connectionId: string;
    migrationId: string | null;
    fetchers: ConflictPanelFetchers;
    resolutionOptions?: readonly MigrationConflictStrategy[];
    statementCount?: number;
    affectedObjects?: readonly MigrationAffectedObject[];
    /** Statements from up_sql, split on `;`, for the split tab preview. */
    statements?: readonly string[];
    onResolveSuccess?: (result: ResolveMigrationResponse) => void;
    onSplitSuccess?: (result: MigrationSplitResponse) => void;
    onRenameApplySuccess?: (result: MigrationResponse) => void;
    onError?: (err: unknown) => void;
  }

  let {
    connectionId,
    migrationId,
    fetchers,
    resolutionOptions = [],
    statementCount = 0,
    affectedObjects = [],
    statements = [],
    onResolveSuccess,
    onSplitSuccess,
    onRenameApplySuccess,
    onError,
  }: Props = $props();

  // svelte-ignore state_referenced_locally
  const initialConnectionId = connectionId;
  // svelte-ignore state_referenced_locally
  const initialFetchers = fetchers;
  // svelte-ignore state_referenced_locally
  const initialResolutionOptions = resolutionOptions;
  // svelte-ignore state_referenced_locally
  const initialStatementCount = statementCount;
  // svelte-ignore state_referenced_locally
  const initialAffectedObjects = affectedObjects;
  // svelte-ignore state_referenced_locally
  const initialOnResolveSuccess = onResolveSuccess;
  // svelte-ignore state_referenced_locally
  const initialOnSplitSuccess = onSplitSuccess;
  // svelte-ignore state_referenced_locally
  const initialOnRenameApplySuccess = onRenameApplySuccess;
  // svelte-ignore state_referenced_locally
  const initialOnError = onError;

  const state = createConflictPanelState({
    connectionId: initialConnectionId,
    fetchers: initialFetchers,
    resolutionOptions: initialResolutionOptions,
    statementCount: initialStatementCount,
    affectedObjects: initialAffectedObjects,
    onResolveSuccess: initialOnResolveSuccess,
    onSplitSuccess: initialOnSplitSuccess,
    onRenameApplySuccess: initialOnRenameApplySuccess,
    onError: initialOnError,
  });

  $effect(() => {
    const next = migrationId;
    untrack(() => state.selectMigration(next));
  });

  onDestroy(() => state.dispose());

  const TABS: { id: ConflictPanelTab; label: string }[] = [
    { id: "diff", label: "Diff" },
    { id: "explain", label: "Explain" },
    { id: "rename", label: "Rename" },
    { id: "split", label: "Split" },
    { id: "resolve", label: "Resolve" },
  ];

  function visibleTabs(strategies: readonly MigrationConflictStrategy[]) {
    return TABS.filter((tab) => {
      if (tab.id === "diff" || tab.id === "resolve") return true;
      if (tab.id === "explain") return true;
      if (tab.id === "rename") return strategies.includes("convert_to_rename");
      if (tab.id === "split") return strategies.includes("split");
      return true;
    });
  }

  function strategyLabel(s: MigrationConflictStrategy): string {
    switch (s) {
      case "accept":
        return "Accept";
      case "rebase":
        return "Rebase";
      case "skip":
        return "Skip";
      case "squash":
        return "Squash";
      case "split":
        return "Split";
      case "convert_to_rename":
        return "Convert to rename";
      default:
        return s;
    }
  }
</script>

<section class="conflict-panel" aria-label="Conflict resolution">
  {#if !state.snapshot.migrationId}
    <p class="conflict-panel__empty">No migration selected.</p>
  {:else}
    <nav class="conflict-panel__tabs" aria-label="Conflict panel tabs">
      {#each visibleTabs(state.snapshot.availableStrategies) as tab (tab.id)}
        <button
          type="button"
          class="conflict-panel__tab"
          class:conflict-panel__tab--active={state.snapshot.tab === tab.id}
          aria-pressed={state.snapshot.tab === tab.id}
          onclick={() => state.setTab(tab.id)}
        >
          {tab.label}
        </button>
      {/each}
    </nav>

    <div class="conflict-panel__body">
      {#if state.snapshot.tab === "diff"}
        <!-- § 4.7.5: schema selector when affected_objects span >1 schema -->
        {#if state.snapshot.diffSchemaOptions.length > 0}
          <div class="conflict-panel__schema-selector">
            <label class="conflict-panel__schema-label">
              Schema
              <select
                class="conflict-panel__schema-select"
                value={state.snapshot.diffSchemaName ?? ""}
                onchange={(e) => {
                  const v = (e.target as HTMLSelectElement).value;
                  state.setDiffSchema(v || null);
                }}
              >
                <option value="">All schemas</option>
                {#each state.snapshot.diffSchemaOptions as schema (schema)}
                  <option value={schema}>{schema}</option>
                {/each}
              </select>
            </label>
          </div>
        {/if}

        {#if state.snapshot.diff.status === "loading"}
          <p class="conflict-panel__hint">Computing conflict diff…</p>
        {:else if state.snapshot.diff.status === "error"}
          <p class="conflict-panel__error">{state.snapshot.diff.message}</p>
        {:else if state.snapshot.diff.status === "loaded"}
          {@const diff = state.snapshot.diff.data}

          {#if !diff.projection_complete}
            <p class="conflict-panel__warning" role="alert">
              Projection incomplete — diff may be partial.
            </p>
          {/if}
          {#if diff.unsupported_sql_fragments.length > 0}
            <p class="conflict-panel__warning" role="alert">
              {diff.unsupported_sql_fragments.length} unsupported SQL fragment(s) could not be projected.
            </p>
          {/if}

          <p class="conflict-panel__stat">
            {diff.conflicts_by_object.length} conflict object(s)
          </p>

          {#if diff.recommended_actions.length > 0}
            <ul class="conflict-panel__actions-list">
              {#each diff.recommended_actions as action (action.code)}
                <li><strong>{action.code}</strong>: {action.label}</li>
              {/each}
            </ul>
          {/if}
        {:else}
          <p class="conflict-panel__hint">Select a migration with conflicts.</p>
        {/if}
      {:else if state.snapshot.tab === "explain"}
        {#if state.snapshot.explain.status === "idle"}
          <div class="conflict-panel__prompt">
            <p class="conflict-panel__hint">Request an AI explanation of the conflict.</p>
            <button
              type="button"
              class="conflict-panel__btn"
              onclick={() => state.requestExplain()}
            >
              Explain with AI
            </button>
          </div>
        {:else if state.snapshot.explain.status === "loading"}
          <p class="conflict-panel__hint">Generating explanation…</p>
        {:else if state.snapshot.explain.status === "error"}
          <div class="conflict-panel__prompt">
            <p class="conflict-panel__error">
              Explanation unavailable: {state.snapshot.explain.message}
            </p>
            <button
              type="button"
              class="conflict-panel__btn conflict-panel__btn--subtle"
              onclick={() => state.requestExplain()}
            >
              Retry
            </button>
          </div>
        {:else if state.snapshot.explain.status === "loaded"}
          {@const adv = state.snapshot.explain.data.advisory}
          {@const safety = state.snapshot.explain.data.safety}
          <div class="conflict-panel__explain">
            <h4 class="conflict-panel__explain-heading">{adv.summary}</h4>
            <p class="conflict-panel__explain-text">{adv.explanation}</p>
            <p class="conflict-panel__explain-rec">
              <strong>Recommendation:</strong>
              {adv.recommended_resolution}
            </p>
            {#if safety.concerns.length > 0}
              <p class="conflict-panel__warning" role="alert">
                Risk: {safety.risk_level} — {safety.concerns.length} concern(s)
              </p>
            {/if}
          </div>
        {/if}
      {:else if state.snapshot.tab === "rename"}
        {#if state.snapshot.renameSuggestions.status === "idle"}
          <div class="conflict-panel__prompt">
            <p class="conflict-panel__hint">Load rename suggestions for this conflict.</p>
            <button
              type="button"
              class="conflict-panel__btn"
              onclick={() => state.requestRenameSuggestions()}
            >
              Suggest renames
            </button>
          </div>
        {:else if state.snapshot.renameSuggestions.status === "loading"}
          <p class="conflict-panel__hint">Loading rename suggestions…</p>
        {:else if state.snapshot.renameSuggestions.status === "error"}
          <p class="conflict-panel__error">{state.snapshot.renameSuggestions.message}</p>
        {:else if state.snapshot.renameSuggestions.status === "loaded"}
          {@const data = state.snapshot.renameSuggestions.data}

          {#if data.risks.length > 0}
            <ul class="conflict-panel__risk-list">
              {#each data.risks as risk (risk)}
                <li class="conflict-panel__warning">{risk}</li>
              {/each}
            </ul>
          {/if}
          {#if data.required_approval}
            <p class="conflict-panel__notice">This resolution requires approval before apply.</p>
          {/if}
          {#if data.required_confirmation}
            <p class="conflict-panel__notice">
              This resolution requires confirmation before apply.
            </p>
          {/if}

          {#if data.suggestions.length === 0}
            <p class="conflict-panel__hint">No rename suggestions available.</p>
          {:else}
            <ul class="conflict-panel__rename-list">
              {#each data.suggestions as suggestion, idx (idx)}
                <li class="conflict-panel__rename-card">
                  <div class="conflict-panel__rename-pair">
                    <span class="conflict-panel__rename-old">{suggestion.old_name}</span>
                    <span class="conflict-panel__rename-arrow">→</span>
                    <span class="conflict-panel__rename-new">{suggestion.new_name}</span>
                    <span class="conflict-panel__rename-type">({suggestion.object_type})</span>
                  </div>
                  <pre class="conflict-panel__rename-sql"><code>{suggestion.sql}</code></pre>
                  <button
                    type="button"
                    class="conflict-panel__btn"
                    disabled={state.snapshot.renameApply.kind === "submitting"}
                    onclick={() => state.applyRenameSuggestion(idx)}
                  >
                    {#if state.snapshot.renameApply.kind === "submitting" && state.snapshot.renameApply.suggestionIndex === idx}
                      Applying…
                    {:else}
                      Apply this suggestion
                    {/if}
                  </button>
                </li>
              {/each}
            </ul>
          {/if}

          {#if state.snapshot.renameApply.kind === "success"}
            <p class="conflict-panel__success" role="status">Rename applied. Migration replaced.</p>
          {:else if state.snapshot.renameApply.kind === "error"}
            <p class="conflict-panel__error" role="alert">
              Rename failed: {state.snapshot.renameApply.message}
            </p>
          {/if}
        {/if}
      {:else if state.snapshot.tab === "split"}
        <!-- § 4.7.3: numbered read-only statement list with group assignment -->
        {#if state.snapshot.splitStatementCount === 0}
          <p class="conflict-panel__hint">No statements to split.</p>
        {:else}
          {@const validation = state.splitValidation}

          <div class="conflict-panel__split-layout">
            <div class="conflict-panel__split-statements">
              <h4 class="conflict-panel__split-heading">Statements</h4>
              <ol class="conflict-panel__statement-list" start={0}>
                {#each { length: state.snapshot.splitStatementCount } as _, idx (idx)}
                  <li
                    class="conflict-panel__statement-item"
                    class:conflict-panel__statement-item--unassigned={validation.unassignedStatements.includes(
                      idx
                    )}
                  >
                    <span class="conflict-panel__statement-index">{idx}</span>
                    {#if statements[idx]}
                      <code class="conflict-panel__statement-preview">{statements[idx]}</code>
                    {/if}
                  </li>
                {/each}
              </ol>
            </div>

            <div class="conflict-panel__split-groups">
              <div class="conflict-panel__split-groups-header">
                <h4 class="conflict-panel__split-heading">
                  Groups ({state.snapshot.splitGroups.length})
                </h4>
                <button
                  type="button"
                  class="conflict-panel__btn conflict-panel__btn--small"
                  onclick={() => state.addSplitGroup()}
                  disabled={state.snapshot.splitGroups.length >= 100}
                >
                  Add group
                </button>
              </div>

              {#each state.snapshot.splitGroups as group, gIdx (gIdx)}
                <fieldset
                  class="conflict-panel__group-fieldset"
                  class:conflict-panel__group-fieldset--empty={validation.emptyGroups.includes(
                    gIdx
                  )}
                >
                  <legend class="conflict-panel__group-legend">
                    <input
                      type="text"
                      class="conflict-panel__group-label-input"
                      value={group.label}
                      oninput={(e) =>
                        state.setSplitGroupLabel(gIdx, (e.target as HTMLInputElement).value)}
                    />
                    {#if state.snapshot.splitGroups.length > 2}
                      <button
                        type="button"
                        class="conflict-panel__btn conflict-panel__btn--danger conflict-panel__btn--small"
                        onclick={() => state.removeSplitGroup(gIdx)}
                      >
                        Remove
                      </button>
                    {/if}
                  </legend>
                  <div class="conflict-panel__group-checks">
                    {#each { length: state.snapshot.splitStatementCount } as _, sIdx (sIdx)}
                      <label class="conflict-panel__group-check">
                        <input
                          type="checkbox"
                          checked={group.statementIndexes.has(sIdx)}
                          onchange={() => state.toggleSplitStatement(gIdx, sIdx)}
                        />
                        <span>{sIdx}</span>
                      </label>
                    {/each}
                  </div>
                </fieldset>
              {/each}

              {#if validation.unassignedStatements.length > 0}
                <p class="conflict-panel__warning" role="alert">
                  Unassigned statements: {validation.unassignedStatements.join(", ")}
                </p>
              {/if}
              {#if validation.emptyGroups.length > 0}
                <p class="conflict-panel__warning" role="alert">
                  Empty groups: {validation.emptyGroups
                    .map((i) => state.snapshot.splitGroups[i]?.label ?? i)
                    .join(", ")}
                </p>
              {/if}
              {#if validation.tooFewGroups}
                <p class="conflict-panel__warning" role="alert">At least 2 groups are required.</p>
              {/if}

              <div class="conflict-panel__split-footer">
                <label class="conflict-panel__split-comment-label">
                  Comment (optional)
                  <textarea
                    class="conflict-panel__split-comment"
                    value={state.snapshot.splitComment}
                    oninput={(e) => state.setSplitComment((e.target as HTMLTextAreaElement).value)}
                    rows={2}></textarea>
                </label>
                <button
                  type="button"
                  class="conflict-panel__btn conflict-panel__btn--primary"
                  disabled={!state.canSubmitSplit}
                  onclick={() => state.submitSplit()}
                >
                  {#if state.snapshot.splitSubmit.kind === "submitting"}
                    Splitting…
                  {:else}
                    Split migration
                  {/if}
                </button>
              </div>

              {#if state.snapshot.splitSubmit.kind === "success"}
                <p class="conflict-panel__success" role="status">
                  Split into {state.snapshot.splitSubmit.result.migrations.length} migrations.
                </p>
              {:else if state.snapshot.splitSubmit.kind === "error"}
                <p class="conflict-panel__error" role="alert">
                  Split failed: {state.snapshot.splitSubmit.message}
                </p>
              {/if}
            </div>
          </div>
        {/if}
      {:else if state.snapshot.tab === "resolve"}
        <div class="conflict-panel__resolve">
          {#if state.snapshot.availableStrategies.length === 0}
            <p class="conflict-panel__hint">No resolution strategies available.</p>
          {:else}
            <fieldset class="conflict-panel__strategy-fieldset">
              <legend class="conflict-panel__strategy-legend">Strategy</legend>
              {#each state.snapshot.availableStrategies as strategy (strategy)}
                {#if strategy !== "split" && strategy !== "convert_to_rename"}
                  <label class="conflict-panel__strategy-option">
                    <input
                      type="radio"
                      name="resolve-strategy"
                      value={strategy}
                      checked={state.snapshot.resolveStrategy === strategy}
                      onchange={() => state.setResolveStrategy(strategy)}
                    />
                    <span>{strategyLabel(strategy)}</span>
                  </label>
                {/if}
              {/each}
            </fieldset>

            <label class="conflict-panel__resolve-comment-label">
              Comment (optional)
              <textarea
                class="conflict-panel__resolve-comment"
                value={state.snapshot.resolveComment}
                oninput={(e) => state.setResolveComment((e.target as HTMLTextAreaElement).value)}
                rows={2}></textarea>
            </label>

            <button
              type="button"
              class="conflict-panel__btn conflict-panel__btn--primary"
              disabled={!state.snapshot.resolveStrategy ||
                state.snapshot.resolveSubmit.kind === "submitting"}
              onclick={() => state.submitResolve()}
            >
              {#if state.snapshot.resolveSubmit.kind === "submitting"}
                Resolving…
              {:else}
                Resolve conflict
              {/if}
            </button>

            {#if state.snapshot.resolveSubmit.kind === "success"}
              <p class="conflict-panel__success" role="status">Conflict resolved.</p>
            {:else if state.snapshot.resolveSubmit.kind === "error"}
              <p class="conflict-panel__error" role="alert">
                Resolve failed: {state.snapshot.resolveSubmit.message}
              </p>
            {/if}
          {/if}
        </div>
      {/if}
    </div>
  {/if}
</section>

<style>
  .conflict-panel {
    border: 1px solid var(--border);
    border-radius: var(--radius-lg, 12px);
    background: var(--surface);
    display: grid;
    gap: 0.75rem;
    padding: 0.875rem 1rem;
  }

  .conflict-panel__empty {
    color: var(--text-muted);
    font-size: 0.8125rem;
    margin: 0;
  }

  .conflict-panel__tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
    border-bottom: 1px solid var(--border);
    padding-bottom: 0.5rem;
  }

  .conflict-panel__tab {
    border: 1px solid var(--border);
    border-radius: 999px;
    background: var(--surface-subtle);
    color: var(--text-secondary);
    padding: 0.125rem 0.625rem;
    font-size: 0.75rem;
    cursor: pointer;
  }

  .conflict-panel__tab--active {
    background: var(--brand-subtle, var(--surface));
    color: var(--text-primary);
    border-color: var(--brand, var(--border));
  }

  .conflict-panel__body {
    display: grid;
    gap: 0.5rem;
  }

  .conflict-panel__hint {
    margin: 0;
    color: var(--text-muted);
    font-size: 0.75rem;
  }

  .conflict-panel__stat {
    margin: 0;
    font-size: 0.8125rem;
  }

  .conflict-panel__error {
    color: var(--error);
    font-size: 0.75rem;
    margin: 0;
  }

  .conflict-panel__warning {
    color: var(--warning, #b45309);
    font-size: 0.75rem;
    margin: 0;
  }

  .conflict-panel__notice {
    color: var(--text-secondary);
    font-size: 0.75rem;
    font-style: italic;
    margin: 0;
  }

  .conflict-panel__success {
    color: var(--success, #16a34a);
    font-size: 0.75rem;
    margin: 0;
  }

  .conflict-panel__actions-list {
    margin: 0;
    padding-left: 1.25rem;
    font-size: 0.75rem;
  }

  .conflict-panel__prompt {
    display: grid;
    gap: 0.375rem;
  }

  .conflict-panel__btn {
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--surface-subtle);
    color: var(--text-primary);
    padding: 0.3125rem 0.75rem;
    font-size: 0.75rem;
    cursor: pointer;
    justify-self: start;
  }

  .conflict-panel__btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .conflict-panel__btn--primary {
    background: var(--brand, #2563eb);
    color: var(--brand-text, #fff);
    border-color: var(--brand, #2563eb);
  }

  .conflict-panel__btn--subtle {
    border-color: transparent;
    background: transparent;
    text-decoration: underline;
    padding: 0;
  }

  .conflict-panel__btn--danger {
    color: var(--error);
    border-color: var(--error);
  }

  .conflict-panel__btn--small {
    padding: 0.125rem 0.5rem;
    font-size: 0.6875rem;
  }

  /* ── Schema selector ───────────────────────────────────────────── */

  .conflict-panel__schema-selector {
    padding-bottom: 0.375rem;
    border-bottom: 1px solid var(--border);
  }

  .conflict-panel__schema-label {
    display: flex;
    align-items: center;
    gap: 0.375rem;
    font-size: 0.6875rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--text-muted);
  }

  .conflict-panel__schema-select {
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--surface);
    color: var(--text-primary);
    padding: 0.125rem 0.375rem;
    font-size: 0.75rem;
  }

  /* ── Explain ───────────────────────────────────────────────────── */

  .conflict-panel__explain {
    display: grid;
    gap: 0.375rem;
  }

  .conflict-panel__explain-heading {
    margin: 0;
    font-size: 0.875rem;
    font-weight: 700;
  }

  .conflict-panel__explain-text {
    margin: 0;
    font-size: 0.8125rem;
    line-height: 1.5;
  }

  .conflict-panel__explain-rec {
    margin: 0;
    font-size: 0.8125rem;
  }

  /* ── Rename ────────────────────────────────────────────────────── */

  .conflict-panel__risk-list {
    margin: 0;
    padding-left: 1.125rem;
    list-style: disc;
  }

  .conflict-panel__rename-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.625rem;
  }

  .conflict-panel__rename-card {
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 0.625rem;
    display: grid;
    gap: 0.375rem;
  }

  .conflict-panel__rename-pair {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.25rem;
    font-size: 0.8125rem;
  }

  .conflict-panel__rename-old {
    color: var(--error);
    text-decoration: line-through;
    font-family: var(--font-mono);
  }

  .conflict-panel__rename-arrow {
    color: var(--text-muted);
  }

  .conflict-panel__rename-new {
    color: var(--success, #16a34a);
    font-family: var(--font-mono);
    font-weight: 600;
  }

  .conflict-panel__rename-type {
    color: var(--text-muted);
    font-size: 0.6875rem;
  }

  .conflict-panel__rename-sql {
    margin: 0;
    padding: 0.375rem 0.5rem;
    border-radius: 6px;
    background: var(--surface-subtle);
    font-size: 0.6875rem;
    white-space: pre-wrap;
    overflow-x: auto;
    font-family: var(--font-mono);
  }

  /* ── Split ─────────────────────────────────────────────────────── */

  .conflict-panel__split-layout {
    display: grid;
    gap: 0.75rem;
  }

  @media (min-width: 640px) {
    .conflict-panel__split-layout {
      grid-template-columns: 1fr 1.5fr;
    }
  }

  .conflict-panel__split-heading {
    margin: 0;
    font-size: 0.6875rem;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--text-muted);
  }

  .conflict-panel__statement-list {
    margin: 0.375rem 0 0;
    padding-left: 0;
    list-style: none;
    display: grid;
    gap: 0.125rem;
  }

  .conflict-panel__statement-item {
    display: flex;
    align-items: baseline;
    gap: 0.375rem;
    padding: 0.125rem 0.25rem;
    border-radius: 4px;
    font-size: 0.75rem;
  }

  .conflict-panel__statement-item--unassigned {
    background: color-mix(in srgb, var(--warning, #f59e0b) 12%, transparent);
  }

  .conflict-panel__statement-index {
    font-family: var(--font-mono);
    font-size: 0.625rem;
    color: var(--text-muted);
    min-width: 1.25rem;
    flex-shrink: 0;
  }

  .conflict-panel__statement-preview {
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 20rem;
  }

  .conflict-panel__split-groups-header {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .conflict-panel__group-fieldset {
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 0.375rem 0.5rem;
    margin: 0.375rem 0 0;
  }

  .conflict-panel__group-fieldset--empty {
    border-color: var(--warning, #f59e0b);
  }

  .conflict-panel__group-legend {
    display: flex;
    align-items: center;
    gap: 0.375rem;
    font-size: 0.75rem;
    font-weight: 600;
  }

  .conflict-panel__group-label-input {
    border: 1px solid var(--border);
    border-radius: 4px;
    padding: 0.0625rem 0.375rem;
    font-size: 0.75rem;
    background: var(--surface);
    color: var(--text-primary);
    width: 8rem;
  }

  .conflict-panel__group-checks {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
    margin-top: 0.25rem;
  }

  .conflict-panel__group-check {
    display: flex;
    align-items: center;
    gap: 0.125rem;
    font-size: 0.6875rem;
    font-family: var(--font-mono);
    cursor: pointer;
  }

  .conflict-panel__split-footer {
    display: grid;
    gap: 0.375rem;
    margin-top: 0.5rem;
  }

  .conflict-panel__split-comment-label {
    display: grid;
    gap: 0.125rem;
    font-size: 0.6875rem;
    color: var(--text-muted);
  }

  .conflict-panel__split-comment {
    border: 1px solid var(--border);
    border-radius: 6px;
    padding: 0.25rem 0.375rem;
    font-size: 0.75rem;
    background: var(--surface);
    color: var(--text-primary);
    resize: vertical;
    font-family: inherit;
  }

  /* ── Resolve ───────────────────────────────────────────────────── */

  .conflict-panel__resolve {
    display: grid;
    gap: 0.5rem;
  }

  .conflict-panel__strategy-fieldset {
    border: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.25rem;
  }

  .conflict-panel__strategy-legend {
    font-size: 0.6875rem;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--text-muted);
    margin-bottom: 0.25rem;
  }

  .conflict-panel__strategy-option {
    display: flex;
    align-items: center;
    gap: 0.375rem;
    font-size: 0.8125rem;
    cursor: pointer;
  }

  .conflict-panel__resolve-comment-label {
    display: grid;
    gap: 0.125rem;
    font-size: 0.6875rem;
    color: var(--text-muted);
  }

  .conflict-panel__resolve-comment {
    border: 1px solid var(--border);
    border-radius: 6px;
    padding: 0.25rem 0.375rem;
    font-size: 0.75rem;
    background: var(--surface);
    color: var(--text-primary);
    resize: vertical;
    font-family: inherit;
  }
</style>
