<script lang="ts">
  import { onDestroy } from "svelte";
  import type { MigrationSeriesResponse } from "#lib/api/types.ts";
  import {
    createSeriesCreateState,
    type ClassifyFailure,
    type SeriesCreateFetcher,
    type SeriesCreateState,
  } from "#lib/stores/migrations/series-create-state.svelte.ts";

  interface Props {
    connectionId: string;
    fetch: SeriesCreateFetcher;
    classifyFailure: ClassifyFailure;
    /** Optional base migration options — the picker is hidden when the list is empty. */
    baseMigrations?: Array<{ id: string; label: string; version: string }>;
    onSuccess?: (series: MigrationSeriesResponse) => void;
    onClose: () => void;
  }

  let {
    connectionId,
    fetch,
    classifyFailure,
    baseMigrations = [],
    onSuccess,
    onClose,
  }: Props = $props();

  // svelte-ignore state_referenced_locally
  const initialConnectionId = connectionId;
  // svelte-ignore state_referenced_locally
  const initialFetch = fetch;
  // svelte-ignore state_referenced_locally
  const initialClassify = classifyFailure;

  const state: SeriesCreateState = createSeriesCreateState({
    connectionId: initialConnectionId,
    fetch: initialFetch,
    classifyFailure: initialClassify,
    onSuccess: (series) => onSuccess?.(series),
  });

  onDestroy(() => state.dispose());

  function handleBackdrop(): void {
    if (state.snapshot.phase.kind === "submitting") return;
    handleCancel();
  }

  function handleCancel(): void {
    state.cancel();
    onClose();
  }

  const phase = $derived(state.snapshot.phase);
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
    aria-labelledby="ser-create-title"
    tabindex="-1"
    onclick={(e) => e.stopPropagation()}
    onkeydown={(e) => e.stopPropagation()}
  >
    <header class="ser-modal__header">
      <div>
        <span class="ser-modal__eyebrow">Create series</span>
        <h2 id="ser-create-title" class="ser-modal__title">New migration series</h2>
        <p class="ser-modal__subtitle">
          Fork a branch of migrations from the current head or an earlier ancestor.
        </p>
      </div>
      <button
        type="button"
        class="ser-modal__close"
        onclick={handleCancel}
        aria-label="Close"
        disabled={phase.kind === "submitting"}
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
          <h3>Series created</h3>
          <p>
            <code>{phase.series.name}</code> is ready. New migrations can now target this branch.
          </p>
        </section>
      {:else}
        {#if phase.kind === "error"}
          <section class="ser-modal__notice ser-modal__notice--error" role="alert">
            <h3>Create failed</h3>
            <p>
              {typeof phase.failure.error.detail === "string"
                ? phase.failure.error.detail
                : phase.failure.error.error}
            </p>
            {#if phase.failureType === "series_limit_reached"}
              <p class="ser-modal__aside">
                This workspace has hit its series limit. Archive an existing series first.
              </p>
            {:else if phase.failureType === "invalid_migration_series_request"}
              <p class="ser-modal__aside">
                The base migration is not on the active head; pick a different ancestor.
              </p>
            {/if}
          </section>
        {/if}

        <label class="ser-modal__field">
          <span class="ser-modal__legend">Name</span>
          <input
            class="ser-modal__input"
            type="text"
            autocomplete="off"
            spellcheck="false"
            maxlength="120"
            placeholder="e.g. feature-payments"
            value={state.snapshot.input.name}
            oninput={(e) => state.setInput({ name: (e.currentTarget as HTMLInputElement).value })}
            disabled={phase.kind === "submitting"}
          />
          {#if state.snapshot.nameError && state.snapshot.input.name !== ""}
            <span class="ser-modal__field-error">{state.snapshot.nameError}</span>
          {/if}
        </label>

        <label class="ser-modal__field">
          <span class="ser-modal__legend">Description <em>(optional)</em></span>
          <textarea
            class="ser-modal__textarea"
            rows="2"
            maxlength="4000"
            placeholder="What is this branch for?"
            value={state.snapshot.input.description}
            oninput={(e) =>
              state.setInput({ description: (e.currentTarget as HTMLTextAreaElement).value })}
            disabled={phase.kind === "submitting"}></textarea>
          {#if state.snapshot.descriptionError}
            <span class="ser-modal__field-error">{state.snapshot.descriptionError}</span>
          {/if}
        </label>

        {#if baseMigrations.length > 0}
          <label class="ser-modal__field">
            <span class="ser-modal__legend">Base migration <em>(optional)</em></span>
            <select
              class="ser-modal__input"
              value={state.snapshot.input.baseMigrationId ?? ""}
              onchange={(e) =>
                state.setInput({
                  baseMigrationId: (e.currentTarget as HTMLSelectElement).value || null,
                })}
              disabled={phase.kind === "submitting"}
            >
              <option value="">Fork from active head</option>
              {#each baseMigrations as m (m.id)}
                <option value={m.id}>{m.version} — {m.label}</option>
              {/each}
            </select>
            <span class="ser-modal__hint">
              Leave unset to fork from the active series' head migration.
            </span>
          </label>
        {/if}

        <div class="ser-modal__toggles">
          <label class="ser-modal__toggle">
            <input
              type="checkbox"
              checked={state.snapshot.input.copyPendingChanges}
              onchange={(e) =>
                state.setInput({
                  copyPendingChanges: (e.currentTarget as HTMLInputElement).checked,
                })}
              disabled={phase.kind === "submitting"}
            />
            <span>Copy pending changes from the current series</span>
          </label>
          <label class="ser-modal__toggle">
            <input
              type="checkbox"
              checked={state.snapshot.input.activate}
              onchange={(e) =>
                state.setInput({ activate: (e.currentTarget as HTMLInputElement).checked })}
              disabled={phase.kind === "submitting"}
            />
            <span>Activate immediately after create</span>
          </label>
        </div>
      {/if}
    </div>

    <footer class="ser-modal__footer">
      {#if phase.kind === "success"}
        <button type="button" class="btn btn-primary" onclick={onClose}>Done</button>
      {:else}
        <button
          type="button"
          class="btn btn-ghost"
          onclick={handleCancel}
          disabled={phase.kind === "submitting"}
        >
          Cancel
        </button>
        <button
          type="button"
          class="btn btn-primary"
          disabled={!state.canSubmit}
          onclick={() => state.submit()}
        >
          {#if phase.kind === "submitting"}Creating…{:else}Create series{/if}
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
    width: min(520px, calc(100dvw - 2.5rem));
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
  .ser-modal__field {
    display: grid;
    gap: 0.375rem;
  }
  .ser-modal__legend {
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--text-secondary);
  }
  .ser-modal__legend em {
    font-style: normal;
    font-weight: 500;
    color: var(--text-muted);
  }
  .ser-modal__input,
  .ser-modal__textarea {
    font: inherit;
    padding: 0.5rem 0.625rem;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-primary);
    border-radius: 6px;
  }
  .ser-modal__textarea {
    resize: vertical;
  }
  .ser-modal__input:focus,
  .ser-modal__textarea:focus {
    outline: 2px solid var(--brand);
    outline-offset: -1px;
  }
  .ser-modal__input:disabled,
  .ser-modal__textarea:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }
  .ser-modal__hint {
    font-size: 0.7rem;
    color: var(--text-muted);
  }
  .ser-modal__field-error {
    font-size: 0.7rem;
    color: var(--error);
  }
  .ser-modal__toggles {
    display: grid;
    gap: 0.375rem;
  }
  .ser-modal__toggle {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.8125rem;
    color: var(--text-secondary);
  }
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
  .ser-modal__footer {
    padding: 0.75rem 1.125rem;
    border-top: 1px solid var(--border);
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
