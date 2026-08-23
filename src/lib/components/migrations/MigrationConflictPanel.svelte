<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import type {
    MigrationAffectedObject,
    MigrationConflictDiffResponse,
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

  // Doc: `target_migration_id` is required for rebase and squash.
  function strategyRequiresTarget(s: MigrationConflictStrategy | null): boolean {
    return s === "rebase" || s === "squash";
  }

  // Wire recommended_action codes to the tab / strategy they map to. Codes
  // that name a strategy we can handle inline (accept/skip/rebase/squash) flip
  // the resolve tab open and preselect it; split and convert_to_rename jump
  // to their dedicated tabs.
  function handleRecommendedAction(code: string): void {
    const normalized = code.toLowerCase();
    if (normalized === "split") {
      state.setTab("split");
      return;
    }
    if (normalized === "convert_to_rename" || normalized === "rename") {
      state.setTab("rename");
      return;
    }
    if (
      normalized === "accept" ||
      normalized === "skip" ||
      normalized === "rebase" ||
      normalized === "squash"
    ) {
      state.setTab("resolve");
      state.setResolveStrategy(normalized as MigrationConflictStrategy);
    }
  }

  function recommendedActionSupported(code: string): boolean {
    const normalized = code.toLowerCase();
    return (
      normalized === "accept" ||
      normalized === "skip" ||
      normalized === "rebase" ||
      normalized === "squash" ||
      normalized === "split" ||
      normalized === "convert_to_rename" ||
      normalized === "rename"
    );
  }

  function formatObjectHeading(obj: unknown): string {
    const parts: string[] = [];
    if (obj && typeof obj === "object") {
      const key = (obj as { key?: unknown }).key;
      const kind = (obj as { kind?: unknown }).kind;
      if (typeof kind === "string") parts.push(kind);
      if (typeof key === "string") parts.push(key);
    }
    return parts.length > 0 ? parts.join(" · ") : "Object";
  }

  // Best-effort extraction of the per-object slice from the diff's summary
  // maps. Backend delivers these as free-shape objects keyed by the same
  // identifier the conflict entries expose — we look under a few plausible
  // keys and fall back to the whole summary if none match.
  function pickLiveSummary(diff: MigrationConflictDiffResponse, obj: unknown): unknown {
    return pickByObjectKey(diff.before_live_object_summary, obj);
  }
  function pickIncomingSummary(diff: MigrationConflictDiffResponse, obj: unknown): unknown {
    return pickByObjectKey(diff.incoming_projected_object_summary, obj);
  }
  function pickByObjectKey(summary: unknown, obj: unknown): unknown {
    if (!summary || typeof summary !== "object" || Array.isArray(summary)) return summary;
    const bag = summary as Record<string, unknown>;
    const key = obj && typeof obj === "object" ? (obj as { key?: unknown }).key : null;
    if (typeof key === "string" && key in bag) return bag[key];
    return summary;
  }
  function formatJsonSummary(value: unknown): string {
    if (value === undefined || value === null) return "—";
    if (typeof value === "string") return value;
    try {
      return JSON.stringify(value, null, 2);
    } catch {
      return String(value);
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

          {#if diff.conflicts_by_object.length > 0}
            <ul class="conflict-panel__object-cards">
              {#each diff.conflicts_by_object as obj, oIdx (oIdx)}
                <li class="conflict-panel__object-card">
                  <header class="conflict-panel__object-card-header">
                    <span class="conflict-panel__object-name">
                      {formatObjectHeading(obj)}
                    </span>
                  </header>
                  <div class="conflict-panel__before-after">
                    <div class="conflict-panel__before-after-col">
                      <span class="conflict-panel__before-after-label">Live (before)</span>
                      <pre class="conflict-panel__json-preview"><code
                          >{formatJsonSummary(pickLiveSummary(diff, obj))}</code
                        ></pre>
                    </div>
                    <div class="conflict-panel__before-after-col">
                      <span class="conflict-panel__before-after-label">Incoming (this migration)</span>
                      <pre class="conflict-panel__json-preview"><code
                          >{formatJsonSummary(
                            pickIncomingSummary(diff, obj)
                          )}</code
                        ></pre>
                    </div>
                  </div>
                </li>
              {/each}
            </ul>
          {/if}

          {#if diff.recommended_actions.length > 0}
            <div class="conflict-panel__recommended">
              <span class="conflict-panel__recommended-label">Recommended actions</span>
              <div class="conflict-panel__recommended-buttons">
                {#each diff.recommended_actions as action (action.code)}
                  <button
                    type="button"
                    class="conflict-panel__btn conflict-panel__btn--small"
                    onclick={() => handleRecommendedAction(action.code)}
                    disabled={!recommendedActionSupported(action.code)}
                    title={recommendedActionSupported(action.code)
                      ? action.label
                      : `${action.label} (open the corresponding tab)`}
                  >
                    {action.label}
                  </button>
                {/each}
              </div>
            </div>
          {/if}
        {:else}
          <p class="conflict-panel__hint">Select a migration with conflicts.</p>
        {/if}
      {:else if state.snapshot.tab === "explain"}
        <label class="conflict-panel__thinking-toggle">
          <input
            type="checkbox"
            checked={state.snapshot.explainUseThinkingModel}
            disabled={state.snapshot.explain.status === "loading"}
            onchange={(e) =>
              state.setExplainUseThinkingModel((e.target as HTMLInputElement).checked)}
          />
          <span>Use extended-thinking model (deeper analysis)</span>
        </label>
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
          <p class="conflict-panel__hint" aria-live="polite">Generating explanation…</p>
        {:else if state.snapshot.explain.status === "error"}
          {@const err = state.snapshot.explain}
          <div class="conflict-panel__prompt">
            {#if err.kind === "quota_exhausted"}
              <p class="conflict-panel__error">
                AI quota exceeded. Try again later or contact your workspace admin.
              </p>
            {:else if err.kind === "ai_unavailable"}
              <p class="conflict-panel__error">
                AI temporarily unavailable. Please try again shortly.
              </p>
            {:else}
              <p class="conflict-panel__error">
                Explanation unavailable: {err.message}
              </p>
            {/if}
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
            <details class="conflict-panel__explain-details">
              <summary>Full explanation</summary>
              <p class="conflict-panel__explain-text">{adv.explanation}</p>
            </details>
            <p class="conflict-panel__explain-rec">
              <strong>Recommendation:</strong>
              {adv.recommended_resolution}
            </p>
            {#if safety.risk_level}
              <p
                class="conflict-panel__risk-badge"
                data-risk={safety.risk_level}
                aria-label="Risk level"
              >
                Risk: <strong>{safety.risk_level}</strong>
              </p>
            {/if}
            {#if safety.concerns.length > 0}
              <ul class="conflict-panel__safety-concerns" role="alert">
                {#each safety.concerns as concern, index (`${index}-${concern}`)}
                  <li>{concern}</li>
                {/each}
              </ul>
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
                {@const splitResult = state.snapshot.splitSubmit.result}
                <p class="conflict-panel__success" role="status">
                  Split into {splitResult.superseded_by_migration_ids.length} migrations.
                </p>
                {#if splitResult.idempotent_replay}
                  <p class="conflict-panel__notice" role="status">
                    Replayed previous split — no new migrations were created.
                  </p>
                {/if}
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

            {#if strategyRequiresTarget(state.snapshot.resolveStrategy)}
              <label class="conflict-panel__resolve-target-label">
                Target migration ID
                <input
                  type="text"
                  class="conflict-panel__resolve-target-input"
                  placeholder="uuid of the migration to {state.snapshot.resolveStrategy === 'rebase'
                    ? 'rebase after'
                    : 'squash into'}"
                  value={state.snapshot.resolveTargetMigrationId}
                  oninput={(e) =>
                    state.setResolveTargetMigrationId((e.target as HTMLInputElement).value)}
                />
                <span class="conflict-panel__hint">
                  Required for {state.snapshot.resolveStrategy}. Copy the target migration's ID from
                  the timeline.
                </span>
              </label>
            {/if}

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
                state.snapshot.resolveSubmit.kind === "submitting" ||
                (strategyRequiresTarget(state.snapshot.resolveStrategy) &&
                  !state.snapshot.resolveTargetMigrationId.trim())}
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

  .conflict-panel__thinking-toggle {
    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
    font-size: 0.75rem;
    color: var(--text-secondary);
  }

  .conflict-panel__explain-details {
    font-size: 0.8125rem;
    color: var(--text-secondary);
  }

  .conflict-panel__explain-details summary {
    cursor: pointer;
    color: var(--text-primary);
    font-weight: 600;
  }

  .conflict-panel__risk-badge {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    padding: 0.125rem 0.5rem;
    border-radius: 999px;
    font-size: 0.6875rem;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    margin: 0;
    background: color-mix(in oklab, var(--text-muted) 15%, transparent);
    color: var(--text-secondary);
  }

  .conflict-panel__risk-badge[data-risk="high"],
  .conflict-panel__risk-badge[data-risk="critical"] {
    background: color-mix(in oklab, var(--error) 15%, transparent);
    color: var(--error);
  }

  .conflict-panel__risk-badge[data-risk="elevated"],
  .conflict-panel__risk-badge[data-risk="moderate"] {
    background: color-mix(in oklab, var(--warning) 20%, transparent);
    color: var(--warning);
  }

  .conflict-panel__safety-concerns {
    margin: 0;
    padding-left: 1.25rem;
    color: var(--warning, #b45309);
    font-size: 0.75rem;
  }

  .conflict-panel__object-cards {
    list-style: none;
    padding: 0;
    margin: 0;
    display: grid;
    gap: 0.5rem;
  }

  .conflict-panel__object-card {
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 0.5rem 0.625rem;
    background: var(--surface-subtle);
  }

  .conflict-panel__object-card-header {
    margin-bottom: 0.375rem;
  }

  .conflict-panel__object-name {
    font-size: 0.75rem;
    font-weight: 700;
    color: var(--text-primary);
  }

  .conflict-panel__before-after {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.5rem;
  }

  .conflict-panel__before-after-col {
    display: grid;
    gap: 0.25rem;
    min-width: 0;
  }

  .conflict-panel__before-after-label {
    font-size: 0.6875rem;
    color: var(--text-muted);
    text-transform: uppercase;
    letter-spacing: 0.06em;
  }

  .conflict-panel__json-preview {
    margin: 0;
    max-height: 12rem;
    overflow: auto;
    font-size: 0.6875rem;
    font-family: var(--font-mono, ui-monospace, monospace);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 6px;
    padding: 0.375rem 0.5rem;
    white-space: pre;
  }

  .conflict-panel__recommended {
    display: grid;
    gap: 0.375rem;
    padding-top: 0.25rem;
  }

  .conflict-panel__recommended-label {
    font-size: 0.6875rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--text-muted);
  }

  .conflict-panel__recommended-buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 0.375rem;
  }

  .conflict-panel__resolve-target-label {
    display: grid;
    gap: 0.25rem;
    font-size: 0.75rem;
    color: var(--text-secondary);
  }

  .conflict-panel__resolve-target-input {
    padding: 0.375rem 0.5rem;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--surface);
    color: var(--text-primary);
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: 0.75rem;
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
