<script lang="ts">
  import { onDestroy } from "svelte";
  import type { MigrationResponse, MigrationSeriesResponse } from "#lib/api/types.ts";
  import {
    createManualCreateState,
    type ManualCreateFetchers,
    type ManualCreateState,
  } from "#lib/stores/migrations/manual-create-state.svelte.ts";
  import MigrationSeriesSelector from "./MigrationSeriesSelector.svelte";

  interface Props {
    connectionId: string;
    fetchers: ManualCreateFetchers;
    /**
     * Series list for the read-only active-series display (§ 4.4.5). The
     * manual create route does not accept `series_id` today, so this is
     * information-only — the migration lands on whichever series the backend
     * considers active for the connection.
     */
    series?: readonly MigrationSeriesResponse[];
    activeSeriesId?: string | null;
    /**
     * Optional draft to seed the composer with (e.g. persisted between
     * closes). Not required.
     */
    initialLabel?: string;
    initialUpSql?: string;
    initialDownSql?: string;
    /** Fires after a 201. Callers refresh the timeline from here. */
    onSuccess?: (migration: MigrationResponse) => void;
    onClose: () => void;
  }

  let {
    connectionId,
    fetchers,
    series = [],
    activeSeriesId = null,
    initialLabel = "",
    initialUpSql = "",
    initialDownSql = "",
    onSuccess,
    onClose,
  }: Props = $props();

  // svelte-ignore state_referenced_locally
  const initialConnectionId = connectionId;
  // svelte-ignore state_referenced_locally
  const initialFetchers = fetchers;
  // svelte-ignore state_referenced_locally
  const seedLabel = initialLabel;
  // svelte-ignore state_referenced_locally
  const seedUpSql = initialUpSql;
  // svelte-ignore state_referenced_locally
  const seedDownSql = initialDownSql;

  const state: ManualCreateState = createManualCreateState({
    connectionId: initialConnectionId,
    fetchers: initialFetchers,
    initial: { label: seedLabel, upSql: seedUpSql, downSql: seedDownSql },
    onSuccess: (migration) => onSuccess?.(migration),
  });

  onDestroy(() => state.dispose());

  function handleBackdrop() {
    if (state.snapshot.submission.kind === "submitting") return;
    handleClose();
  }

  function handleClose() {
    state.cancel();
    onClose();
  }

  function handleUpSqlInput(e: Event) {
    state.setUpSql((e.currentTarget as HTMLTextAreaElement).value);
  }

  function handleDownSqlInput(e: Event) {
    state.setDownSql((e.currentTarget as HTMLTextAreaElement).value);
  }

  function handleLabelInput(e: Event) {
    state.setLabel((e.currentTarget as HTMLInputElement).value);
  }
</script>

<div
  class="mc-modal-backdrop"
  role="presentation"
  tabindex="-1"
  onclick={handleBackdrop}
  onkeydown={(e) => e.key === "Escape" && handleBackdrop()}
>
  <div
    class="mc-modal"
    role="dialog"
    aria-modal="true"
    aria-labelledby="mc-modal-title"
    tabindex="-1"
    onclick={(e) => e.stopPropagation()}
    onkeydown={(e) => e.stopPropagation()}
  >
    <header class="mc-modal__header">
      <div>
        <span class="mc-modal__eyebrow">Manual create · migration</span>
        <h2 id="mc-modal-title" class="mc-modal__title">New migration</h2>
        <p class="mc-modal__subtitle">
          Author the SQL yourself. Validate before saving; the migration lands as
          <code>generated_by = "manual"</code>.
        </p>
      </div>
      <button
        type="button"
        class="mc-modal__close"
        onclick={handleClose}
        aria-label="Close"
        disabled={state.snapshot.submission.kind === "submitting"}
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

    <div class="mc-modal__body">
      {#if state.snapshot.submission.kind === "success"}
        {@const created = state.snapshot.submission.migration}
        <section class="mc-modal__notice mc-modal__notice--success" role="status">
          <h3>Migration created</h3>
          <p>
            Created <code>{created.version}</code> (<code>{created.id}</code>). The timeline has
            been refreshed.
          </p>
        </section>
        {#if created.has_conflict}
          <section
            class="mc-modal__notice mc-modal__notice--conflict"
            role="alert"
            data-testid="create-conflict-notice"
          >
            <h3>Conflicts detected</h3>
            <p>
              This migration was created but cannot be applied until its conflicts are resolved.
              Open the conflict resolution panel from the timeline.
            </p>
          </section>
        {/if}
        {#if created.risk_level && created.risk_level !== "normal"}
          <section
            class="mc-modal__notice mc-modal__notice--risk"
            role="alert"
            data-risk={created.risk_level}
            data-testid="create-risk-notice"
          >
            <h3>Risk level: {created.risk_level}</h3>
            <p>
              Review the diff before applying. Higher-risk migrations may lock tables or drop
              data.
            </p>
          </section>
        {/if}
        {#if created.requires_confirmation}
          <section
            class="mc-modal__notice mc-modal__notice--confirm"
            role="alert"
            data-testid="create-confirm-notice"
          >
            <h3>Confirmation required before apply</h3>
            <p>
              The apply flow will require an explicit confirmation for this migration under the
              current governance policy.
            </p>
          </section>
        {/if}
      {:else}
        <MigrationSeriesSelector {series} {activeSeriesId} allowSeriesSelection={false} />

        <label class="mc-modal__field">
          <span class="mc-modal__label">Migration label</span>
          <input
            class="mc-modal__input"
            type="text"
            placeholder="Short human-readable name"
            value={state.snapshot.label}
            oninput={handleLabelInput}
          />
        </label>

        <label class="mc-modal__field">
          <span class="mc-modal__label">Up SQL</span>
          <textarea
            class="mc-modal__textarea mc-modal__textarea--code"
            rows="8"
            spellcheck="false"
            placeholder="-- SQL to apply"
            value={state.snapshot.upSql}
            oninput={handleUpSqlInput}></textarea>
        </label>

        <details class="mc-modal__collapsible" open={state.snapshot.downSql.length > 0}>
          <summary>Down SQL (optional — used on rollback)</summary>
          <textarea
            class="mc-modal__textarea mc-modal__textarea--code"
            rows="5"
            spellcheck="false"
            placeholder="-- SQL to run on rollback"
            value={state.snapshot.downSql}
            oninput={handleDownSqlInput}></textarea>
        </details>

        <div class="mc-modal__panel" role="status">
          <div class="mc-modal__panel-head">
            <strong>Validation</strong>
            {#if state.snapshot.validation.kind === "validating"}
              <span class="mc-modal__badge mc-modal__badge--pending">Checking…</span>
            {:else if state.snapshot.validation.kind === "valid"}
              <span class="mc-modal__badge mc-modal__badge--success">Syntax valid</span>
            {:else if state.snapshot.validation.kind === "invalid"}
              <span class="mc-modal__badge mc-modal__badge--error">Invalid</span>
            {:else if state.snapshot.validation.kind === "network_error"}
              <span class="mc-modal__badge mc-modal__badge--error">Failed</span>
            {:else}
              <span class="mc-modal__badge mc-modal__badge--muted">Not run</span>
            {/if}
            <button
              type="button"
              class="btn btn-ghost btn-sm"
              disabled={!state.canValidate}
              onclick={() => state.validate()}
            >
              {state.snapshot.validation.kind === "validating" ? "Running…" : "Validate SQL"}
            </button>
          </div>
          {#if state.snapshot.validation.kind === "invalid"}
            <p class="mc-modal__panel-body">{state.snapshot.validation.error}</p>
          {:else if state.snapshot.validation.kind === "network_error"}
            <p class="mc-modal__panel-body">{state.snapshot.validation.message}</p>
          {:else if state.snapshot.validation.kind === "idle"}
            <p class="mc-modal__panel-body mc-modal__muted">
              Validation is required before create.
            </p>
          {/if}
        </div>

        {#if state.snapshot.submission.kind === "error"}
          <section class="mc-modal__notice mc-modal__notice--error" role="alert">
            <h3>Create failed</h3>
            <p>
              {typeof state.snapshot.submission.failure.error.detail === "string"
                ? state.snapshot.submission.failure.error.detail
                : state.snapshot.submission.failure.error.error}
            </p>
          </section>
        {/if}
      {/if}
    </div>

    <footer class="mc-modal__footer">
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
            Creating…
          {:else}
            Create migration
          {/if}
        </button>
      {/if}
    </footer>
  </div>
</div>

<style>
  .mc-modal-backdrop {
    position: fixed;
    inset: 0;
    background: color-mix(in oklab, black 42%, transparent);
    backdrop-filter: blur(3px);
    z-index: var(--z-modal);
    display: grid;
    place-items: center;
    padding: 1.25rem;
  }

  .mc-modal {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl, 14px);
    box-shadow: var(--shadow-xl, 0 20px 40px -20px rgba(0, 0, 0, 0.35));
    width: min(720px, calc(100dvw - 2.5rem));
    max-height: calc(100dvh - 2.5rem);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    animation: mc-in 180ms cubic-bezier(0.2, 0.9, 0.3, 1);
  }

  @keyframes mc-in {
    from {
      opacity: 0;
      transform: translateY(6px) scale(0.98);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  .mc-modal__header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 1rem 1.125rem 0.75rem;
    border-bottom: 1px solid var(--border);
  }

  .mc-modal__eyebrow {
    display: inline-block;
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--brand, var(--text-muted));
    margin-bottom: 0.125rem;
  }

  .mc-modal__title {
    margin: 0;
    font-size: 1rem;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.01em;
  }

  .mc-modal__subtitle {
    margin: 0.25rem 0 0;
    font-size: 0.8125rem;
    color: var(--text-secondary);
    line-height: 1.4;
  }

  .mc-modal__subtitle code {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    background: var(--surface-subtle);
    padding: 1px 4px;
    border-radius: 4px;
  }

  .mc-modal__close {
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

  .mc-modal__close:hover:not(:disabled) {
    background: var(--surface-subtle);
    color: var(--text-primary);
  }

  .mc-modal__close:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .mc-modal__body {
    padding: 1rem 1.125rem;
    overflow-y: auto;
    display: grid;
    gap: 0.75rem;
  }

  .mc-modal__field {
    display: grid;
    gap: 0.375rem;
  }

  .mc-modal__label {
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--text-secondary);
  }

  .mc-modal__input {
    font: inherit;
    padding: 0.5rem 0.625rem;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-primary);
    border-radius: 6px;
  }

  .mc-modal__textarea {
    font: inherit;
    padding: 0.5rem 0.625rem;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-primary);
    border-radius: 6px;
    resize: vertical;
    min-height: 6.5rem;
  }

  .mc-modal__textarea--code {
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    line-height: 1.5;
    background: var(--surface-subtle);
    white-space: pre;
  }

  .mc-modal__collapsible summary {
    cursor: pointer;
    font-size: 0.8125rem;
    padding: 0.25rem 0;
    color: var(--text-secondary);
  }

  .mc-modal__collapsible[open] summary {
    margin-bottom: 0.375rem;
  }

  .mc-modal__panel {
    display: grid;
    gap: 0.375rem;
    padding: 0.625rem 0.75rem;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--surface);
  }

  .mc-modal__panel-head {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }

  .mc-modal__panel-body {
    margin: 0;
    font-size: 0.8125rem;
    color: var(--text-secondary);
    line-height: 1.4;
  }

  .mc-modal__badge {
    font-size: 0.6875rem;
    padding: 2px 6px;
    border-radius: 999px;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    border: 1px solid var(--border);
    background: var(--surface-subtle);
    color: var(--text-muted);
  }

  .mc-modal__badge--pending {
    color: var(--warning);
    border-color: color-mix(in oklab, var(--warning) 40%, transparent);
  }

  .mc-modal__badge--success {
    color: var(--success);
    border-color: color-mix(in oklab, var(--success) 40%, transparent);
  }

  .mc-modal__badge--error {
    color: var(--error);
    border-color: color-mix(in oklab, var(--error) 40%, transparent);
  }

  .mc-modal__badge--muted {
    color: var(--text-muted);
  }

  .mc-modal__muted {
    color: var(--text-muted);
  }

  .mc-modal__notice {
    padding: 0.75rem 0.875rem;
    border-radius: 8px;
    border: 1px solid var(--border);
    background: var(--surface-subtle);
  }

  .mc-modal__notice h3 {
    margin: 0 0 0.375rem;
    font-size: 0.875rem;
    color: var(--text-primary);
  }

  .mc-modal__notice p {
    margin: 0.25rem 0 0;
    font-size: 0.8125rem;
    color: var(--text-secondary);
    line-height: 1.5;
  }

  .mc-modal__notice--success {
    background: color-mix(in oklab, var(--success) 6%, var(--surface));
    border-color: color-mix(in oklab, var(--success) 40%, transparent);
  }

  .mc-modal__notice--success h3 {
    color: var(--success);
  }

  .mc-modal__notice--conflict {
    background: color-mix(in oklab, var(--error) 6%, var(--surface));
    border-color: color-mix(in oklab, var(--error) 40%, transparent);
  }

  .mc-modal__notice--conflict h3 {
    color: var(--error);
  }

  .mc-modal__notice--risk {
    background: color-mix(in oklab, var(--warning) 6%, var(--surface));
    border-color: color-mix(in oklab, var(--warning) 40%, transparent);
  }

  .mc-modal__notice--risk h3 {
    color: var(--warning);
  }

  .mc-modal__notice--confirm {
    background: color-mix(in oklab, var(--warning) 4%, var(--surface));
    border-color: color-mix(in oklab, var(--warning) 30%, transparent);
  }

  .mc-modal__notice--error {
    background: color-mix(in oklab, var(--error) 6%, var(--surface));
    border-color: color-mix(in oklab, var(--error) 40%, transparent);
  }

  .mc-modal__notice--error h3 {
    color: var(--error);
  }

  .mc-modal__footer {
    padding: 0.75rem 1.125rem;
    border-top: 1px solid var(--border);
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
