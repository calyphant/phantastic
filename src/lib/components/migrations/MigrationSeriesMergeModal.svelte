<script lang="ts">
  import { onDestroy } from "svelte";
  import type {
    MigrationSeriesCompareResponse,
    MigrationSeriesOperationResponse,
    MigrationSeriesResponse,
  } from "#lib/api/types.ts";
  import {
    createSeriesRebaseMergeState,
    type ClassifyFailure,
    type SeriesCompareFetcher,
    type SeriesMergeFetcher,
    type SeriesMergeInput,
    type SeriesRebaseMergeState,
  } from "#lib/stores/migrations/series-rebase-merge-state.svelte.ts";

  interface Props {
    connectionId: string;
    sourceSeries: MigrationSeriesResponse;
    targetSeries: MigrationSeriesResponse;
    referenceCompare: MigrationSeriesCompareResponse;
    compareFetcher: SeriesCompareFetcher;
    mergeFetcher: SeriesMergeFetcher;
    classifyFailure: ClassifyFailure;
    onOperationLock?: (seriesId: string, message: string | null) => void;
    onSuccess?: (data: MigrationSeriesOperationResponse) => void;
    onClose: () => void;
  }

  let {
    connectionId,
    sourceSeries,
    targetSeries,
    referenceCompare,
    compareFetcher,
    mergeFetcher,
    classifyFailure,
    onOperationLock,
    onSuccess,
    onClose,
  }: Props = $props();

  // svelte-ignore state_referenced_locally
  const initialConnectionId = connectionId;
  // svelte-ignore state_referenced_locally
  const initialSource = sourceSeries;
  // svelte-ignore state_referenced_locally
  const initialTarget = targetSeries;
  // svelte-ignore state_referenced_locally
  const initialReference = referenceCompare;
  // svelte-ignore state_referenced_locally
  const initialCompareFetcher = compareFetcher;
  // svelte-ignore state_referenced_locally
  const initialMergeFetcher = mergeFetcher;
  // svelte-ignore state_referenced_locally
  const initialClassify = classifyFailure;

  const state: SeriesRebaseMergeState = createSeriesRebaseMergeState({
    connectionId: initialConnectionId,
    sourceSeriesId: initialSource.id,
    referenceCompare: initialReference,
    input: {
      op: "merge",
      targetSeriesId: initialTarget.id,
      mode: "move",
      squashLabel: "",
    },
    compareFetcher: initialCompareFetcher,
    mergeFetcher: initialMergeFetcher,
    classifyFailure: initialClassify,
    onOperationLock: (id, msg) => onOperationLock?.(id, msg),
    onSuccess: (data) => onSuccess?.(data),
  });

  onDestroy(() => state.dispose());

  function handleBackdrop(): void {
    const k = state.snapshot.phase.kind;
    if (k === "submitting" || k === "checking_stale") return;
    handleCancel();
  }

  function handleCancel(): void {
    state.cancel();
    onClose();
  }

  const phase = $derived(state.snapshot.phase);
  const busy = $derived(phase.kind === "submitting" || phase.kind === "checking_stale");
  const input = $derived(state.snapshot.input as SeriesMergeInput);
</script>

<div
  class="ser-modal-backdrop"
  role="presentation"
  tabindex="-1"
  onclick={handleBackdrop}
  onkeydown={(e) => e.key === "Escape" && handleBackdrop()}
>
  <div
    class="ser-modal"
    role="dialog"
    aria-modal="true"
    aria-labelledby="ser-merge-title"
    tabindex="-1"
    onclick={(e) => e.stopPropagation()}
    onkeydown={(e) => e.stopPropagation()}
  >
    <header class="ser-modal__header">
      <div>
        <span class="ser-modal__eyebrow">Merge series</span>
        <h2 id="ser-merge-title" class="ser-modal__title">
          Merge {sourceSeries.name} into {targetSeries.name}
        </h2>
        <p class="ser-modal__subtitle">
          Choose how <strong>{sourceSeries.name}</strong>'s migrations arrive on
          <strong>{targetSeries.name}</strong>.
        </p>
      </div>
      <button
        type="button"
        class="ser-modal__close"
        onclick={handleCancel}
        aria-label="Close"
        disabled={busy}
      >
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"
          ><path
            d="M3 3l10 10M13 3L3 13"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
          /></svg
        >
      </button>
    </header>

    <div class="ser-modal__body">
      {#if phase.kind === "success"}
        <section class="ser-modal__notice ser-modal__notice--success" role="status">
          <h3>Merge complete</h3>
          {#if phase.data.squashed_migration_id}
            <p>
              Merged as a single squashed migration
              <code>{phase.data.squashed_migration_id}</code>.
            </p>
          {:else}
            <p>
              {phase.data.moved_migration_ids.length} migration{phase.data.moved_migration_ids
                .length === 1
                ? ""
                : "s"}
              moved onto <code>{targetSeries.name}</code>.
            </p>
          {/if}
          {#if phase.data.warnings.length > 0}
            <ul class="ser-modal__warn-list">
              {#each phase.data.warnings as w, i (i)}<li>{w}</li>{/each}
            </ul>
          {/if}
        </section>
      {:else if phase.kind === "stale_compare"}
        <section class="ser-modal__notice ser-modal__notice--warn" role="alert">
          <h3>Compare changed since you opened this</h3>
          <p>
            Merge status is now <strong>{phase.current.merge_status}</strong>
            (was {phase.previous.merge_status}). Review the fresh comparison and confirm to
            re-enable submit.
          </p>
        </section>
      {:else if phase.kind === "error"}
        <section class="ser-modal__notice ser-modal__notice--error" role="alert">
          <h3>Merge failed</h3>
          <p>
            {typeof phase.failure.error.detail === "string"
              ? phase.failure.error.detail
              : phase.failure.error.error}
          </p>
          {#if phase.failureType === "series_operation_lock_contention"}
            <p class="ser-modal__aside">
              Another series operation holds the lock. Retry once the page banner clears.
            </p>
          {/if}
        </section>
      {:else}
        <fieldset class="ser-modal__group">
          <legend class="ser-modal__legend">Mode</legend>
          <label class="ser-modal__radio">
            <input
              type="radio"
              name="merge-mode"
              value="move"
              checked={input.mode === "move"}
              onchange={() => state.setInput({ mode: "move" })}
              disabled={busy}
            />
            <span>
              <strong>Move</strong>
              — reparent each source migration onto the target head, keeping them individual.
            </span>
          </label>
          <label class="ser-modal__radio">
            <input
              type="radio"
              name="merge-mode"
              value="squash"
              checked={input.mode === "squash"}
              onchange={() => state.setInput({ mode: "squash" })}
              disabled={busy}
            />
            <span>
              <strong>Squash</strong>
              — collapse source migrations into a single labelled migration on the target.
            </span>
          </label>
        </fieldset>

        {#if input.mode === "squash"}
          <label class="ser-modal__field">
            <span class="ser-modal__legend">Squash label</span>
            <input
              class="ser-modal__input"
              type="text"
              autocomplete="off"
              spellcheck="false"
              maxlength="255"
              placeholder="e.g. Merge {sourceSeries.name}"
              value={input.squashLabel}
              oninput={(e) =>
                state.setInput({ squashLabel: (e.currentTarget as HTMLInputElement).value })}
              disabled={busy}
            />
            {#if state.snapshot.inputError}
              <span class="ser-modal__field-error">{state.snapshot.inputError}</span>
            {/if}
          </label>
        {/if}

        <section class="ser-modal__warning" role="status">
          <p>
            <strong>{referenceCompare.migrations_only_in_source.length}</strong>
            migration{referenceCompare.migrations_only_in_source.length === 1 ? "" : "s"}
            will arrive on <code>{targetSeries.name}</code>.
            {#if referenceCompare.merge_status !== "clean"}
              Merge status is <strong>{referenceCompare.merge_status}</strong>.
            {/if}
          </p>
          {#if referenceCompare.warnings.length > 0}
            <ul class="ser-modal__warn-list">
              {#each referenceCompare.warnings as w, i (i)}<li>{w}</li>{/each}
            </ul>
          {/if}
        </section>
      {/if}
    </div>

    <footer class="ser-modal__footer">
      {#if phase.kind === "success"}
        <button type="button" class="btn btn-primary" onclick={onClose}>Done</button>
      {:else if phase.kind === "stale_compare"}
        <button type="button" class="btn btn-ghost" onclick={handleCancel}>Cancel</button>
        <button type="button" class="btn btn-primary" onclick={() => state.acceptFreshCompare()}>
          Use latest compare
        </button>
      {:else}
        <button type="button" class="btn btn-ghost" onclick={handleCancel} disabled={busy}>
          Cancel
        </button>
        <button
          type="button"
          class="btn btn-primary"
          disabled={!state.canSubmit}
          onclick={() => state.submit()}
        >
          {#if phase.kind === "checking_stale"}Checking…
          {:else if phase.kind === "submitting"}Merging…
          {:else}Merge{/if}
        </button>
      {/if}
    </footer>
  </div>
</div>

<style>
  .ser-modal-backdrop {
    position: fixed;
    inset: 0;
    background: color-mix(in oklab, black 42%, transparent);
    backdrop-filter: blur(3px);
    z-index: var(--z-modal);
    display: grid;
    place-items: end;
    padding: 1.25rem;
  }
  .ser-modal {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl, 14px);
    box-shadow: var(--shadow-xl, 0 20px 40px -20px rgba(0, 0, 0, 0.35));
    width: min(560px, calc(100dvw - 2.5rem));
    max-height: calc(100dvh - 2.5rem);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    animation: ser-in 180ms cubic-bezier(0.2, 0.9, 0.3, 1);
    transform-origin: bottom right;
  }
  @keyframes ser-in {
    from {
      opacity: 0;
      transform: translateY(6px) scale(0.98);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }
  .ser-modal__header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 1rem 1.125rem 0.75rem;
    border-bottom: 1px solid var(--border);
  }
  .ser-modal__eyebrow {
    display: inline-block;
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--brand, var(--text-muted));
    margin-bottom: 0.125rem;
  }
  .ser-modal__title {
    margin: 0;
    font-size: 1rem;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.01em;
  }
  .ser-modal__subtitle {
    margin: 0.25rem 0 0;
    font-size: 0.75rem;
    color: var(--text-secondary);
  }
  .ser-modal__close {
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
  .ser-modal__close:hover:not(:disabled) {
    background: var(--surface-subtle);
    color: var(--text-primary);
  }
  .ser-modal__close:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }
  .ser-modal__body {
    padding: 1rem 1.125rem;
    overflow-y: auto;
    display: grid;
    gap: 0.75rem;
  }
  .ser-modal__group {
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 0.625rem 0.75rem;
    display: grid;
    gap: 0.5rem;
    background: var(--surface);
  }
  .ser-modal__group .ser-modal__legend {
    padding: 0 0.25rem;
  }
  .ser-modal__radio {
    display: flex;
    gap: 0.5rem;
    font-size: 0.8125rem;
    color: var(--text-secondary);
    align-items: flex-start;
    line-height: 1.4;
  }
  .ser-modal__radio input {
    margin-top: 0.2rem;
  }
  .ser-modal__field {
    display: grid;
    gap: 0.375rem;
  }
  .ser-modal__legend {
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--text-secondary);
  }
  .ser-modal__input {
    font: inherit;
    padding: 0.5rem 0.625rem;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-primary);
    border-radius: 6px;
  }
  .ser-modal__input:focus {
    outline: 2px solid var(--brand);
    outline-offset: -1px;
  }
  .ser-modal__input:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }
  .ser-modal__field-error {
    font-size: 0.7rem;
    color: var(--error);
  }
  .ser-modal__warning,
  .ser-modal__notice {
    padding: 0.75rem 0.875rem;
    border-radius: 8px;
    border: 1px solid var(--border);
    background: var(--surface-subtle);
  }
  .ser-modal__notice h3 {
    margin: 0 0 0.375rem;
    font-size: 0.875rem;
    color: var(--text-primary);
  }
  .ser-modal__warning p,
  .ser-modal__notice p {
    margin: 0.25rem 0 0;
    font-size: 0.8125rem;
    line-height: 1.5;
    color: var(--text-secondary);
  }
  .ser-modal__aside {
    color: var(--text-muted);
    font-size: 0.75rem !important;
  }
  .ser-modal__notice--success {
    background: color-mix(in oklab, var(--success) 6%, var(--surface));
    border-color: color-mix(in oklab, var(--success) 40%, transparent);
  }
  .ser-modal__notice--success h3 {
    color: var(--success);
  }
  .ser-modal__notice--warn {
    background: color-mix(in oklab, var(--warning) 8%, var(--surface));
    border-color: color-mix(in oklab, var(--warning) 40%, transparent);
  }
  .ser-modal__notice--warn h3 {
    color: var(--warning);
  }
  .ser-modal__notice--error {
    background: color-mix(in oklab, var(--error) 6%, var(--surface));
    border-color: color-mix(in oklab, var(--error) 40%, transparent);
  }
  .ser-modal__notice--error h3 {
    color: var(--error);
  }
  .ser-modal__notice code {
    font-family: var(--font-mono);
    font-size: 0.75rem;
  }
  .ser-modal__warn-list {
    margin: 0.375rem 0 0;
    padding-left: 1rem;
    font-size: 0.75rem;
    color: var(--text-muted);
  }
  .ser-modal__footer {
    padding: 0.75rem 1.125rem;
    border-top: 1px solid var(--border);
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
