<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import type {
    MigrationSeriesResponse,
    MigrationSeriesSimulationDetail,
    MigrationSimulationRequest,
  } from "$lib/api/types";
  import {
    createSimulationPreviewState,
    type SimulationFetcher,
    type SimulationPreviewState,
  } from "$lib/stores/migrations/simulation-preview-state.svelte";
  import SimulationDetailsModal, {
    type InspectorTab,
  } from "$lib/components/migrations/SimulationDetailsModal.svelte";
  import { countDependencyItems } from "$lib/utils/simulation-inspect";

  interface Props {
    connectionId: string;
    /**
     * Series to simulate. Pass null to render the "pick a series" empty state.
     * Reassigning the prop rewires the state module without a remount.
     */
    series: MigrationSeriesResponse | null;
    fetch: SimulationFetcher;
    /**
     * Optional filter chip renderer — the series page hides the filter panel
     * because it simulates the whole series; the save-change modal can pass
     * seeded filters for the object being edited.
     */
    initialFilters?: MigrationSimulationRequest;
    /** Show the filter form. Off in embedded contexts that pre-scope filters. */
    showFilters?: boolean;
    /**
     * Notified on running transitions so a host (e.g. a dialog wrapping this
     * panel) can lock dismiss while a run is in flight. Fires only on change,
     * plus a final `false` on unmount when the last notified value was `true`.
     */
    onRunningChange?: (running: boolean) => void;
  }

  let {
    connectionId,
    series,
    fetch,
    initialFilters,
    showFilters = true,
    onRunningChange,
  }: Props = $props();

  // svelte-ignore state_referenced_locally
  const initialConnectionId = connectionId;
  // svelte-ignore state_referenced_locally
  const initialFetch = fetch;
  // svelte-ignore state_referenced_locally
  const seededFilters = initialFilters;
  // svelte-ignore state_referenced_locally
  const seededSeriesId = series?.id ?? null;

  const preview: SimulationPreviewState = createSimulationPreviewState({
    connectionId: initialConnectionId,
    fetch: initialFetch,
    seriesId: seededSeriesId,
    initialFilters: seededFilters,
  });

  // Reflect the reactive `series` prop into the state. `untrack` keeps this
  // one-way: reading `preview.snapshot` elsewhere in the template never re-fires
  // this effect and starts a re-entrant setSeries loop. The inspector only
  // closes on a real series change — store refreshes that hand over a new
  // object for the same id must not nuke an open inspector.
  let inspectorOpen = $state(false);
  let inspectorTab = $state<InspectorTab>("schema");
  $effect(() => {
    const nextId = series?.id ?? null;
    untrack(() => {
      if (preview.snapshot.seriesId !== nextId) inspectorOpen = false;
      preview.setSeries(nextId);
    });
  });

  onDestroy(() => {
    preview.dispose();
    // Unmount with a run in flight (e.g. navigation) must still release a
    // host-side dismiss lock keyed on the last notified value.
    if (lastNotifiedRunning) {
      lastNotifiedRunning = false;
      if (onRunningChange) untrack(() => onRunningChange(false));
    }
  });

  // Running notifications for hosts that lock dismiss mid-run. Plain (not
  // `$state`) accumulator so the effect below fires only on real transitions
  // and never on its own bookkeeping write.
  let lastNotifiedRunning = false;

  const phase = $derived(preview.snapshot.phase);
  const data = $derived(phase.kind === "ready" ? phase.data : null);
  const inspectorRunning = $derived(phase.kind === "running");

  // Last-good projection for the inspector. The modal mount is hoisted to the
  // section root so a re-run (phase → running, `data` → null) never unmounts
  // it mid-flight — it keeps showing the previous projection with a banner.
  let inspectorData = $state<MigrationSeriesSimulationDetail | null>(null);

  $effect(() => {
    const ready = data;
    if (ready) untrack(() => (inspectorData = ready));
  });

  // Running notifications for hosts that lock dismiss mid-run. Plain (not
  // `$state`) accumulator so the effect below fires only on real transitions
  // and never on its own bookkeeping write.
  $effect(() => {
    const runningNow = phase.kind === "running";
    untrack(() => {
      if (runningNow !== lastNotifiedRunning) {
        lastNotifiedRunning = runningNow;
        onRunningChange?.(runningNow);
      }
    });
  });

  // Confidence colour cue — surfaced with a badge so partial/low reads as
  // "don't trust this alone" instead of a silent OK. Preview-only mandate
  // per surface map § 4.2.6. Falls back to muted for unexpected values so a
  // backend label drift never renders unstyled.
  const confidenceClass = $derived.by(() => {
    if (!data) return "";
    switch (data.projection_confidence) {
      case "full":
        return "sim-panel__badge sim-panel__badge--success";
      case "partial":
        return "sim-panel__badge sim-panel__badge--warning";
      case "low":
        return "sim-panel__badge sim-panel__badge--danger";
      default:
        return "sim-panel__badge sim-panel__badge--muted";
    }
  });

  function formatValue(value: unknown): string {
    if (typeof value === "string") return value;
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }

  function describeIncludedMigration(item: unknown): string {
    if (typeof item === "string") return item;
    if (item && typeof item === "object") {
      const rec = item as Record<string, unknown>;
      const version = typeof rec.version === "string" ? rec.version : null;
      const label = typeof rec.label === "string" ? rec.label : null;
      const id =
        typeof rec.migration_id === "string"
          ? rec.migration_id
          : typeof rec.id === "string"
            ? rec.id
            : null;
      const head = [version, label].filter(Boolean).join(" · ");
      if (head && id) return `${head} (${id.slice(0, 8)})`;
      if (head) return head;
      if (id) return id;
    }
    return formatValue(item);
  }

  function countKeys(value: Record<string, unknown>): number {
    return Object.keys(value ?? {}).length;
  }

  function openInspector(tab: InspectorTab): void {
    inspectorTab = tab;
    inspectorOpen = true;
  }

  function updateFilter<K extends keyof MigrationSimulationRequest>(
    key: K,
    value: MigrationSimulationRequest[K] | string
  ): void {
    preview.setFilters({ [key]: value } as Partial<MigrationSimulationRequest>);
  }
</script>

<section class="sim-panel" aria-labelledby="sim-panel-title">
  <header class="sim-panel__header">
    <div>
      <h3 id="sim-panel-title" class="sim-panel__title">Simulation preview</h3>
      <p class="sim-panel__subtitle">
        Projects how the pending migrations would land against the current schema. Preview only —
        apply still runs full validation.
      </p>
    </div>
    <button
      type="button"
      class="btn btn-primary btn-sm"
      disabled={!preview.canRun}
      onclick={() => preview.run()}
    >
      {phase.kind === "running" ? "Simulating…" : data ? "Re-run" : "Run simulation"}
    </button>
  </header>

  {#if series === null}
    <p class="sim-panel__empty">Select a series to simulate.</p>
  {:else}
    {#if showFilters}
      <div class="sim-panel__filters" aria-label="Simulation scope">
        <label class="sim-panel__filter">
          <span class="sim-panel__legend">Schema</span>
          <input
            type="text"
            class="sim-panel__input"
            placeholder="all schemas"
            maxlength="63"
            value={preview.snapshot.filters.schema_name ?? ""}
            oninput={(e) =>
              updateFilter("schema_name", (e.currentTarget as HTMLInputElement).value)}
            disabled={phase.kind === "running"}
          />
          {#if preview.snapshot.filterErrors.schema_name}
            <span class="sim-panel__filter-error">{preview.snapshot.filterErrors.schema_name}</span>
          {/if}
        </label>
        <label class="sim-panel__filter">
          <span class="sim-panel__legend">Kind</span>
          <select
            class="sim-panel__input"
            value={preview.snapshot.filters.target_kind ?? ""}
            onchange={(e) =>
              updateFilter(
                "target_kind",
                (e.currentTarget as HTMLSelectElement).value as
                  MigrationSimulationRequest["target_kind"] | ""
              )}
            disabled={phase.kind === "running"}
          >
            <option value="">Any</option>
            <option value="schema">Schema</option>
            <option value="table">Table</option>
            <option value="column">Column</option>
            <option value="index">Index</option>
            <option value="enum_type">Enum type</option>
            <option value="extension">Extension</option>
          </select>
        </label>
        <label class="sim-panel__filter">
          <span class="sim-panel__legend">Table</span>
          <input
            type="text"
            class="sim-panel__input"
            placeholder="all tables"
            maxlength="255"
            value={preview.snapshot.filters.table_name ?? ""}
            oninput={(e) => updateFilter("table_name", (e.currentTarget as HTMLInputElement).value)}
            disabled={phase.kind === "running"}
          />
          {#if preview.snapshot.filterErrors.table_name}
            <span class="sim-panel__filter-error">{preview.snapshot.filterErrors.table_name}</span>
          {/if}
        </label>
        <label class="sim-panel__filter">
          <span class="sim-panel__legend">Object</span>
          <input
            type="text"
            class="sim-panel__input"
            placeholder="all objects"
            maxlength="255"
            value={preview.snapshot.filters.object_name ?? ""}
            oninput={(e) =>
              updateFilter("object_name", (e.currentTarget as HTMLInputElement).value)}
            disabled={phase.kind === "running"}
          />
          {#if preview.snapshot.filterErrors.object_name}
            <span class="sim-panel__filter-error">{preview.snapshot.filterErrors.object_name}</span>
          {/if}
        </label>
      </div>
    {/if}

    {#if phase.kind === "idle"}
      <p class="sim-panel__empty">
        Run a simulation to project pending migrations on <strong>{series.name}</strong>.
      </p>
    {:else if phase.kind === "running"}
      <p class="sim-panel__empty" aria-live="polite">
        Projecting migrations for <strong>{series.name}</strong>…
      </p>
    {:else if phase.kind === "error"}
      <div class="sim-panel__notice sim-panel__notice--error" role="alert">
        <h4>Simulation failed</h4>
        <p>{phase.message}</p>
        <p class="sim-panel__aside">
          This is a preview — the failure doesn't block apply. Retry, or apply after resolving the
          underlying issue.
        </p>
      </div>
    {:else if data}
      <div class="sim-panel__result">
        {#if preview.stale}
          <p class="sim-panel__stale" role="status">
            Filters changed since this projection ran — re-run for a current preview.
          </p>
        {/if}

        <div class="sim-panel__row">
          <span class="sim-panel__label">Confidence</span>
          <span class={confidenceClass}>{data.projection_confidence}</span>
          {#if data.projection_complete}
            <span class="sim-panel__badge sim-panel__badge--muted">Complete</span>
          {:else}
            <span class="sim-panel__badge sim-panel__badge--warning">Incomplete</span>
          {/if}
          {#if data.unsupported_or_uncertain_state}
            <span class="sim-panel__badge sim-panel__badge--warning">Uncertain</span>
          {/if}
        </div>

        <dl class="sim-panel__stats">
          <div>
            <dt>Base epoch</dt>
            <dd>{data.base_schema_epoch_used}</dd>
          </div>
          <div>
            <dt>Projected epoch</dt>
            <dd>{data.projected_schema_epoch_marker}</dd>
          </div>
          <div>
            <dt>Migrations included</dt>
            <dd>{data.ordered_migrations_included.length}</dd>
          </div>
          <div>
            <dt>Warnings</dt>
            <dd>{data.warnings.length}</dd>
          </div>
          <div>
            <dt>Projection errors</dt>
            <dd>{data.simulation_errors.length}</dd>
          </div>
          <div>
            <dt>Unsupported SQL</dt>
            <dd>{data.unsupported_sql_fragments.length}</dd>
          </div>
        </dl>

        {#if data.ordered_migrations_included.length === 0}
          <div class="sim-panel__notice" role="status">
            <h4>No pending migrations in this projection</h4>
            {#if series.pending_count === 0}
              <p>
                Series <strong>{series.name}</strong> has no pending migrations — there is nothing to
                project. Create a migration or pick a series with pending work.
              </p>
            {:else}
              <p>
                The series has {series.pending_count} pending migration(s), but the current scope filters
                excluded them all. Clear the table / object / kind filters and re-run for the full projection.
              </p>
            {/if}
            {#if data.pending_head_migration_used}
              <p class="sim-panel__aside">Head used: {data.pending_head_migration_used}</p>
            {/if}
          </div>
        {:else}
          <details class="sim-panel__disclosure" open>
            <summary>Included migrations ({data.ordered_migrations_included.length})</summary>
            <ol class="sim-panel__list">
              {#each data.ordered_migrations_included as item, i (i)}
                <li>{describeIncludedMigration(item)}</li>
              {/each}
            </ol>
          </details>
        {/if}

        {#if countKeys(data.pending_projected_state) === 0}
          <p class="sim-panel__empty">Projected schema is empty — no objects were projected.</p>
        {:else}
          <div class="sim-panel__inspect">
            <div class="sim-panel__inspect-head">
              <strong>Projected schema ({countKeys(data.pending_projected_state)} objects)</strong>
              <button
                type="button"
                class="btn btn-ghost btn-sm"
                onclick={() => openInspector("schema")}
              >
                Inspect details
              </button>
            </div>
            <ul class="sim-panel__preview">
              {#each Object.keys(data.pending_projected_state).slice(0, 5) as name, i (i)}
                <li><code>{name}</code></li>
              {/each}
            </ul>
            {#if countKeys(data.pending_projected_state) > 5}
              <p class="sim-panel__aside">
                + {countKeys(data.pending_projected_state) - 5} more — open the inspector for the full
                table.
              </p>
            {/if}
          </div>
        {/if}

        <div class="sim-panel__inspect">
          <div class="sim-panel__inspect-head">
            <strong>Detail views</strong>
            <span class="sim-panel__aside">Tables open in a full-page-capable modal.</span>
          </div>
          <div class="sim-panel__inspect-grid">
            <button
              type="button"
              class="sim-panel__inspect-card"
              disabled={data.source_mappings.length === 0}
              onclick={() => openInspector("mappings")}
            >
              <span>Source mappings</span>
              <strong>{data.source_mappings.length}</strong>
            </button>
            <button
              type="button"
              class="sim-panel__inspect-card"
              disabled={countKeys(data.validation_summary) === 0}
              onclick={() => openInspector("validation")}
            >
              <span>Validation</span>
              <strong>{countKeys(data.validation_summary)}</strong>
            </button>
            <button
              type="button"
              class="sim-panel__inspect-card"
              disabled={countKeys(data.projection_completeness) === 0}
              onclick={() => openInspector("completeness")}
            >
              <span>Completeness</span>
              <strong>{countKeys(data.projection_completeness)}</strong>
            </button>
            <button
              type="button"
              class="sim-panel__inspect-card"
              disabled={countDependencyItems(data.dependency_graph) === 0}
              onclick={() => openInspector("dependencies")}
            >
              <span>Dependencies</span>
              <strong>{countDependencyItems(data.dependency_graph)}</strong>
            </button>
          </div>
        </div>

        {#if data.warnings.length > 0}
          <details class="sim-panel__disclosure" open>
            <summary>Warnings ({data.warnings.length})</summary>
            <ul class="sim-panel__list">
              {#each data.warnings as w, i (i)}
                <li>{typeof w === "string" ? w : JSON.stringify(w)}</li>
              {/each}
            </ul>
          </details>
        {/if}

        {#if data.simulation_errors.length > 0}
          <details class="sim-panel__disclosure" open>
            <summary>Projection errors ({data.simulation_errors.length})</summary>
            <ul class="sim-panel__list">
              {#each data.simulation_errors as err, i (i)}
                <li>{typeof err === "string" ? err : JSON.stringify(err)}</li>
              {/each}
            </ul>
          </details>
        {/if}

        {#if data.unsupported_sql_fragments.length > 0}
          <details class="sim-panel__disclosure">
            <summary>Unsupported SQL fragments ({data.unsupported_sql_fragments.length})</summary>
            <ul class="sim-panel__list">
              {#each data.unsupported_sql_fragments as fragment, i (i)}
                <li>{typeof fragment === "string" ? fragment : JSON.stringify(fragment)}</li>
              {/each}
            </ul>
          </details>
        {/if}

        <p class="sim-panel__foot">
          This projection is a preview and never replaces validate. Apply re-runs the full check
          against live schema.
        </p>
      </div>
    {/if}
  {/if}

  {#if inspectorOpen && inspectorData}
    <SimulationDetailsModal
      data={inspectorData}
      running={inspectorRunning}
      stale={preview.stale}
      initialTab={inspectorTab}
      onClose={() => (inspectorOpen = false)}
    />
  {/if}
</section>

<style>
  .sim-panel {
    border: 1px solid var(--border);
    border-radius: var(--radius-lg, 12px);
    background: var(--surface);
    display: grid;
    gap: 0.75rem;
    padding: 0.875rem 1rem;
  }
  .sim-panel__header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
  }
  .sim-panel__title {
    margin: 0;
    font-size: 0.9375rem;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.01em;
  }
  .sim-panel__subtitle {
    margin: 0.25rem 0 0;
    font-size: 0.75rem;
    color: var(--text-secondary);
    max-width: 44ch;
  }
  .sim-panel__filters {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr));
    gap: 0.5rem;
  }
  .sim-panel__filter {
    display: grid;
    gap: 0.25rem;
  }
  .sim-panel__filter-error {
    font-size: 0.7rem;
    color: var(--error);
  }
  .sim-panel__legend {
    font-size: 0.6875rem;
    font-weight: 600;
    color: var(--text-muted);
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }
  .sim-panel__input {
    font: inherit;
    font-size: 0.8125rem;
    padding: 0.375rem 0.5rem;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-primary);
    border-radius: 6px;
  }
  .sim-panel__input:focus {
    outline: 2px solid var(--brand);
    outline-offset: -1px;
  }
  .sim-panel__input:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .sim-panel__empty {
    margin: 0;
    padding: 1rem;
    text-align: center;
    color: var(--text-muted);
    font-size: 0.8125rem;
    background: var(--surface-subtle);
    border-radius: 8px;
  }
  .sim-panel__notice {
    padding: 0.75rem 0.875rem;
    border-radius: 8px;
    border: 1px solid var(--border);
    background: var(--surface-subtle);
  }
  .sim-panel__notice h4 {
    margin: 0 0 0.375rem;
    font-size: 0.875rem;
    color: var(--text-primary);
  }
  .sim-panel__notice p {
    margin: 0.25rem 0 0;
    font-size: 0.8125rem;
    line-height: 1.5;
    color: var(--text-secondary);
  }
  .sim-panel__aside {
    color: var(--text-muted);
    font-size: 0.75rem !important;
  }
  .sim-panel__notice--error {
    background: color-mix(in oklab, var(--error) 6%, var(--surface));
    border-color: color-mix(in oklab, var(--error) 40%, transparent);
  }
  .sim-panel__notice--error h4 {
    color: var(--error);
  }
  .sim-panel__result {
    display: grid;
    gap: 0.6rem;
  }
  .sim-panel__stale {
    margin: 0;
    padding: 0.5rem 0.625rem;
    border-radius: 6px;
    background: color-mix(in oklab, var(--warning) 8%, var(--surface));
    border: 1px solid color-mix(in oklab, var(--warning) 35%, transparent);
    color: var(--text-primary);
    font-size: 0.75rem;
  }
  .sim-panel__row {
    display: flex;
    align-items: center;
    gap: 0.375rem;
    flex-wrap: wrap;
  }
  .sim-panel__label {
    font-size: 0.6875rem;
    font-weight: 600;
    color: var(--text-muted);
    text-transform: uppercase;
    letter-spacing: 0.05em;
    margin-right: 0.25rem;
  }
  .sim-panel__badge {
    display: inline-flex;
    align-items: center;
    padding: 0.125rem 0.5rem;
    border-radius: 999px;
    font-size: 0.6875rem;
    font-weight: 600;
    letter-spacing: 0.02em;
    border: 1px solid var(--border);
    background: var(--surface-subtle);
    color: var(--text-secondary);
    text-transform: capitalize;
  }
  .sim-panel__badge--success {
    color: var(--success);
    border-color: color-mix(in oklab, var(--success) 40%, transparent);
    background: color-mix(in oklab, var(--success) 8%, var(--surface));
  }
  .sim-panel__badge--warning {
    color: var(--warning);
    border-color: color-mix(in oklab, var(--warning) 40%, transparent);
    background: color-mix(in oklab, var(--warning) 8%, var(--surface));
  }
  .sim-panel__badge--danger {
    color: var(--error);
    border-color: color-mix(in oklab, var(--error) 40%, transparent);
    background: color-mix(in oklab, var(--error) 8%, var(--surface));
  }
  .sim-panel__badge--muted {
    color: var(--text-muted);
  }
  .sim-panel__stats {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(8rem, 1fr));
    gap: 0.5rem;
    margin: 0;
  }
  .sim-panel__stats > div {
    padding: 0.5rem 0.625rem;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--surface-subtle);
  }
  .sim-panel__stats dt {
    font-size: 0.6875rem;
    color: var(--text-muted);
    text-transform: uppercase;
    letter-spacing: 0.04em;
    margin-bottom: 0.125rem;
  }
  .sim-panel__stats dd {
    margin: 0;
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--text-primary);
    font-variant-numeric: tabular-nums;
  }
  .sim-panel__disclosure {
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--surface-subtle);
    padding: 0.5rem 0.75rem;
  }
  .sim-panel__disclosure summary {
    cursor: pointer;
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-primary);
  }
  .sim-panel__list {
    margin: 0.5rem 0 0;
    padding-left: 1.25rem;
    font-size: 0.75rem;
    color: var(--text-secondary);
    display: grid;
    gap: 0.25rem;
    max-height: 12rem;
    overflow-y: auto;
    word-break: break-word;
  }
  .sim-panel__code {
    margin: 0.5rem 0 0;
    padding: 0.5rem 0.625rem;
    font-size: 0.7rem;
    line-height: 1.5;
    color: var(--text-secondary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 6px;
    max-height: 16rem;
    overflow: auto;
    white-space: pre-wrap;
    word-break: break-word;
  }
  .sim-panel__foot {
    margin: 0;
    font-size: 0.7rem;
    color: var(--text-muted);
    font-style: italic;
  }
  .sim-panel__inspect {
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--surface-subtle);
    padding: 0.5rem 0.75rem;
    display: grid;
    gap: 0.5rem;
  }
  .sim-panel__inspect-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    flex-wrap: wrap;
    font-size: 0.8125rem;
    color: var(--text-primary);
  }
  .sim-panel__preview {
    margin: 0;
    padding-left: 1.25rem;
    font-size: 0.75rem;
    color: var(--text-secondary);
    display: grid;
    gap: 0.25rem;
  }
  .sim-panel__preview code {
    font-family: var(--font-mono);
    font-size: 0.72rem;
  }
  .sim-panel__inspect-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr));
    gap: 0.5rem;
  }
  .sim-panel__inspect-card {
    display: grid;
    gap: 0.125rem;
    text-align: left;
    font: inherit;
    padding: 0.5rem 0.625rem;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--surface);
    color: var(--text-secondary);
    cursor: pointer;
  }
  .sim-panel__inspect-card span {
    font-size: 0.6875rem;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--text-muted);
  }
  .sim-panel__inspect-card strong {
    font-size: 0.9375rem;
    color: var(--text-primary);
    font-variant-numeric: tabular-nums;
  }
  .sim-panel__inspect-card:hover:not(:disabled) {
    border-color: var(--brand, var(--border));
  }
  .sim-panel__inspect-card:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
</style>
