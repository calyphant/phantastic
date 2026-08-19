<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import type { MigrationResponse } from "$lib/api/types";
  import {
    createSaveChangeState,
    type MigrationSaveChangePayload,
    type MigrationSaveRefreshTarget,
    type SaveChangeFetchers,
    type SaveChangeState,
  } from "$lib/stores/migrations/save-change-state.svelte";

  interface Props {
    payload: MigrationSaveChangePayload;
    fetchers: SaveChangeFetchers;
    /**
     * Fired after a 201. Callers execute every target in `payload.callerRefresh`
     * from here; the modal itself never refreshes caller state.
     */
    onSuccess?: (migration: MigrationResponse, refresh: readonly MigrationSaveRefreshTarget[]) => void;
    onClose: () => void;
  }

  let { payload, fetchers, onSuccess, onClose }: Props = $props();

  // svelte-ignore state_referenced_locally
  const initialPayload = payload;
  // svelte-ignore state_referenced_locally
  const initialFetchers = fetchers;

  const state: SaveChangeState = createSaveChangeState({
    payload: initialPayload,
    fetchers: initialFetchers,
    onSuccess: (migration) => onSuccess?.(migration, initialPayload.callerRefresh),
  });

  // Validate is always required before create (§ 5 rule). Fire it on mount so
  // the user sees the syntax check even before they touch the label field.
  onMount(() => {
    void state.validate();
    if (initialPayload.requiresSimulation) void state.simulate();
  });

  onDestroy(() => state.dispose());

  function handleBackdrop(): void {
    if (state.snapshot.submission.kind === "submitting") return;
    handleClose();
  }

  function handleClose(): void {
    state.cancel();
    onClose();
  }
</script>

<div
  class="save-modal-backdrop"
  role="presentation"
  tabindex="-1"
  onclick={handleBackdrop}
  onkeydown={(e) => e.key === "Escape" && handleBackdrop()}
>
  <div
    class="save-modal"
    role="dialog"
    aria-modal="true"
    aria-labelledby="save-modal-title"
    tabindex="-1"
    onclick={(e) => e.stopPropagation()}
    onkeydown={(e) => e.stopPropagation()}
  >
    <header class="save-modal__header">
      <div>
        <span class="save-modal__eyebrow">Save as migration · {payload.source.replace("_", " ")}</span>
        <h2 id="save-modal-title" class="save-modal__title">{payload.title}</h2>
        <p class="save-modal__subtitle">{payload.changeSummary}</p>
      </div>
      <button
        type="button"
        class="save-modal__close"
        onclick={handleClose}
        aria-label="Close"
        disabled={state.snapshot.submission.kind === "submitting"}
      >
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"
          ><path d="M3 3l10 10M13 3L3 13" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" /></svg
        >
      </button>
    </header>

    <div class="save-modal__body">
      {#if state.snapshot.submission.kind === "success"}
        <section class="save-modal__notice save-modal__notice--success" role="status">
          <h3>Migration saved</h3>
          <p>
            Created <code>{state.snapshot.submission.migration.version}</code>
            (<code>{state.snapshot.submission.migration.id}</code>). Timeline and related
            surfaces have been refreshed.
          </p>
        </section>
      {:else}
        <!-- Series selector (§ 4.4.5). Read-only until CreateMigrationRequest
             accepts series_id; task 23 will replace this with the dedicated
             MigrationSeriesSelector component. -->
        <div class="save-modal__series">
          <span class="save-modal__label">Series</span>
          {#if payload.activeSeriesId}
            <code class="save-modal__series-id">{payload.activeSeriesId}</code>
            <span class="save-modal__series-mode">
              {#if payload.allowSeriesSelection}
                selectable
              {:else}
                read-only (active series)
              {/if}
            </span>
          {:else}
            <span class="save-modal__muted">No active series</span>
          {/if}
          {#if state.snapshot.activeSeriesStale}
            <p class="save-modal__stale" role="alert">
              The active series changed while this dialog was open. Close and reopen to
              pick it up before saving.
            </p>
          {/if}
        </div>

        <label class="save-modal__field">
          <span class="save-modal__label">Migration label</span>
          <input
            class="save-modal__input"
            type="text"
            placeholder="Short human-readable name"
            value={state.snapshot.label}
            oninput={(e) => state.setLabel((e.currentTarget as HTMLInputElement).value)}
          />
        </label>

        <div class="save-modal__field">
          <span class="save-modal__label">SQL to apply</span>
          <pre class="save-modal__sql"><code>{payload.generatedSql}</code></pre>
        </div>

        {#if payload.generatedDownSql}
          <details class="save-modal__collapsible">
            <summary>Down SQL (used on rollback)</summary>
            <pre class="save-modal__sql"><code>{payload.generatedDownSql}</code></pre>
          </details>
        {/if}

        {#if payload.affectedObjects.length > 0}
          <div class="save-modal__field">
            <span class="save-modal__label">Affected objects</span>
            <ul class="save-modal__objects">
              {#each payload.affectedObjects as obj, i (i)}
                <li>
                  <span class="save-modal__obj-kind">{obj.kind}</span>
                  {#if obj.schema}
                    <code>{obj.schema}.{obj.name}</code>
                  {:else}
                    <code>{obj.name}</code>
                  {/if}
                </li>
              {/each}
            </ul>
          </div>
        {/if}

        <!-- Validation panel (§ 5 rule: always required before create). -->
        <div class="save-modal__panel save-modal__panel--validation" role="status">
          <div class="save-modal__panel-head">
            <strong>Validation</strong>
            {#if state.snapshot.validation.kind === "validating"}
              <span class="save-modal__badge save-modal__badge--pending">Checking…</span>
            {:else if state.snapshot.validation.kind === "valid"}
              <span class="save-modal__badge save-modal__badge--success">Syntax valid</span>
            {:else if state.snapshot.validation.kind === "invalid"}
              <span class="save-modal__badge save-modal__badge--error">Invalid</span>
            {:else if state.snapshot.validation.kind === "network_error"}
              <span class="save-modal__badge save-modal__badge--error">Failed</span>
            {:else}
              <span class="save-modal__badge save-modal__badge--pending">Pending</span>
            {/if}
          </div>
          {#if state.snapshot.validation.kind === "invalid"}
            <p class="save-modal__panel-body">{state.snapshot.validation.error}</p>
            <button type="button" class="btn btn-ghost btn-sm" onclick={() => state.validate()}>
              Re-run validation
            </button>
          {:else if state.snapshot.validation.kind === "network_error"}
            <p class="save-modal__panel-body">{state.snapshot.validation.message}</p>
            <button type="button" class="btn btn-ghost btn-sm" onclick={() => state.validate()}>
              Retry
            </button>
          {/if}
        </div>

        <!-- Simulation panel (§ 5 rule: optional preview, warnings not authorization). -->
        {#if fetchers.simulate}
          <div class="save-modal__panel save-modal__panel--simulation">
            <div class="save-modal__panel-head">
              <strong>Simulation</strong>
              {#if state.snapshot.simulation.kind === "simulating"}
                <span class="save-modal__badge save-modal__badge--pending">Projecting…</span>
              {:else if state.snapshot.simulation.kind === "simulated"}
                <span
                  class="save-modal__badge save-modal__badge--{state.snapshot.simulation.data.projection_confidence === 'full' ? 'success' : 'warning'}"
                >
                  Confidence: {state.snapshot.simulation.data.projection_confidence}
                </span>
              {:else if state.snapshot.simulation.kind === "error"}
                <span class="save-modal__badge save-modal__badge--warning">Preview failed</span>
              {:else}
                <span class="save-modal__badge save-modal__badge--muted">Not run</span>
              {/if}
              <button
                type="button"
                class="btn btn-ghost btn-sm"
                disabled={!state.canSimulate}
                onclick={() => state.simulate()}
              >
                {state.snapshot.simulation.kind === "simulating" ? "Running…" : "Run simulation"}
              </button>
            </div>
            {#if state.snapshot.simulation.kind === "simulated"}
              <p class="save-modal__panel-body">
                Projected {state.snapshot.simulation.data.warnings.length} warning(s),
                {state.snapshot.simulation.data.simulation_errors.length} projection error(s).
                Simulation is a preview — it does not gate save.
              </p>
            {:else if state.snapshot.simulation.kind === "error"}
              <p class="save-modal__panel-body">
                {state.snapshot.simulation.message}
                (preview only — you can still save.)
              </p>
            {:else if !state.canSimulate && !payload.activeSeriesId}
              <p class="save-modal__panel-body save-modal__muted">
                No active series — simulation is unavailable.
              </p>
            {/if}
          </div>
        {/if}

        {#if state.snapshot.submission.kind === "error"}
          <section class="save-modal__notice save-modal__notice--error" role="alert">
            <h3>Save failed</h3>
            <p>
              {typeof state.snapshot.submission.failure.error.detail === "string"
                ? state.snapshot.submission.failure.error.detail
                : state.snapshot.submission.failure.error.error}
            </p>
          </section>
        {/if}
      {/if}
    </div>

    <footer class="save-modal__footer">
      {#if state.snapshot.submission.kind === "success"}
        <button type="button" class="btn btn-primary" onclick={onClose}>Done</button>
      {:else}
        <button
          type="button"
          class="btn btn-ghost"
          onclick={handleClose}
          disabled={state.snapshot.submission.kind === "submitting"}
        >
          Cancel
        </button>
        <button
          type="button"
          class="btn btn-primary"
          disabled={!state.canSubmit}
          onclick={() => state.submit()}
        >
          {#if state.snapshot.submission.kind === "submitting"}
            Saving…
          {:else}
            Save migration
          {/if}
        </button>
      {/if}
    </footer>
  </div>
</div>

<style>
  .save-modal-backdrop {
    position: fixed;
    inset: 0;
    background: color-mix(in oklab, black 42%, transparent);
    backdrop-filter: blur(3px);
    z-index: var(--z-modal);
    display: grid;
    place-items: center;
    padding: 1.25rem;
  }

  .save-modal {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl, 14px);
    box-shadow: var(--shadow-xl, 0 20px 40px -20px rgba(0, 0, 0, 0.35));
    width: min(680px, calc(100dvw - 2.5rem));
    max-height: calc(100dvh - 2.5rem);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    animation: save-in 180ms cubic-bezier(0.2, 0.9, 0.3, 1);
  }

  @keyframes save-in {
    from { opacity: 0; transform: translateY(6px) scale(0.98); }
    to { opacity: 1; transform: translateY(0) scale(1); }
  }

  .save-modal__header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 1rem 1.125rem 0.75rem;
    border-bottom: 1px solid var(--border);
  }

  .save-modal__eyebrow {
    display: inline-block;
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--brand, var(--text-muted));
    margin-bottom: 0.125rem;
  }

  .save-modal__title {
    margin: 0;
    font-size: 1rem;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.01em;
  }

  .save-modal__subtitle {
    margin: 0.25rem 0 0;
    font-size: 0.8125rem;
    color: var(--text-secondary);
    line-height: 1.4;
  }

  .save-modal__close {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 26px;
    border-radius: 6px;
    border: none;
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
  }

  .save-modal__close:hover:not(:disabled) {
    background: var(--surface-subtle);
    color: var(--text-primary);
  }

  .save-modal__close:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .save-modal__body {
    padding: 1rem 1.125rem;
    overflow-y: auto;
    display: grid;
    gap: 0.75rem;
  }

  .save-modal__series {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    padding: 0.5rem 0.625rem;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--surface-subtle);
  }

  .save-modal__series-id {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--text-primary);
  }

  .save-modal__series-mode {
    font-size: 0.75rem;
    color: var(--text-muted);
  }

  .save-modal__stale {
    flex-basis: 100%;
    margin: 0.25rem 0 0;
    padding: 0.375rem 0.5rem;
    border-radius: 6px;
    background: color-mix(in oklab, var(--warning) 8%, var(--surface));
    color: var(--warning);
    font-size: 0.75rem;
  }

  .save-modal__field {
    display: grid;
    gap: 0.375rem;
  }

  .save-modal__label {
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--text-secondary);
  }

  .save-modal__input {
    font: inherit;
    padding: 0.5rem 0.625rem;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-primary);
    border-radius: 6px;
  }

  .save-modal__sql {
    margin: 0;
    padding: 0.625rem 0.75rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 6px;
    font-family: var(--font-mono);
    font-size: 0.75rem;
    max-height: 240px;
    overflow: auto;
    white-space: pre;
  }

  .save-modal__collapsible summary {
    cursor: pointer;
    font-size: 0.8125rem;
    padding: 0.25rem 0;
  }

  .save-modal__objects {
    list-style: none;
    padding: 0;
    margin: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 0.375rem;
  }

  .save-modal__objects li {
    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
    padding: 2px 6px;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--surface-subtle);
    font-size: 0.75rem;
  }

  .save-modal__obj-kind {
    font-size: 0.6875rem;
    color: var(--text-muted);
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .save-modal__panel {
    display: grid;
    gap: 0.375rem;
    padding: 0.625rem 0.75rem;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--surface);
  }

  .save-modal__panel-head {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }

  .save-modal__panel-body {
    margin: 0;
    font-size: 0.8125rem;
    color: var(--text-secondary);
    line-height: 1.4;
  }

  .save-modal__badge {
    font-size: 0.6875rem;
    padding: 2px 6px;
    border-radius: 999px;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    border: 1px solid var(--border);
    background: var(--surface-subtle);
    color: var(--text-muted);
  }

  .save-modal__badge--pending {
    color: var(--warning);
    border-color: color-mix(in oklab, var(--warning) 40%, transparent);
  }

  .save-modal__badge--success {
    color: var(--success);
    border-color: color-mix(in oklab, var(--success) 40%, transparent);
  }

  .save-modal__badge--warning {
    color: var(--warning);
    border-color: color-mix(in oklab, var(--warning) 40%, transparent);
  }

  .save-modal__badge--error {
    color: var(--error);
    border-color: color-mix(in oklab, var(--error) 40%, transparent);
  }

  .save-modal__badge--muted {
    color: var(--text-muted);
  }

  .save-modal__muted {
    color: var(--text-muted);
  }

  .save-modal__notice {
    padding: 0.75rem 0.875rem;
    border-radius: 8px;
    border: 1px solid var(--border);
    background: var(--surface-subtle);
  }

  .save-modal__notice h3 {
    margin: 0 0 0.375rem;
    font-size: 0.875rem;
    color: var(--text-primary);
  }

  .save-modal__notice p {
    margin: 0.25rem 0 0;
    font-size: 0.8125rem;
    color: var(--text-secondary);
    line-height: 1.5;
  }

  .save-modal__notice--success {
    background: color-mix(in oklab, var(--success) 6%, var(--surface));
    border-color: color-mix(in oklab, var(--success) 40%, transparent);
  }

  .save-modal__notice--success h3 {
    color: var(--success);
  }

  .save-modal__notice--error {
    background: color-mix(in oklab, var(--error) 6%, var(--surface));
    border-color: color-mix(in oklab, var(--error) 40%, transparent);
  }

  .save-modal__notice--error h3 {
    color: var(--error);
  }

  .save-modal__footer {
    padding: 0.75rem 1.125rem;
    border-top: 1px solid var(--border);
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
