<script lang="ts">
  import { onDestroy } from "svelte";
  import MigrationApplyBlockerPanel from "./MigrationApplyBlockerPanel.svelte";
  import {
    createPromotionApplyConfirmationState,
    type PromotionApplyConfirmationState,
    type PromotionApplyFetcher,
    type PromotionClassifyFailure,
  } from "#lib/stores/migrations/promotion-apply-confirmation-state.svelte.ts";
  import type { ApplyResubmitField } from "#lib/stores/migrations/apply-blocker-panel-branches.ts";

  interface Props {
    /** Injected fetcher — wraps `promotionState.applyRun`. Modal never imports the SDK directly. */
    fetch: PromotionApplyFetcher;
    classifyFailure: PromotionClassifyFailure;
    environmentRequiresApproval?: boolean;
    environmentRequiresBackup?: boolean;
    viewerIsAdmin?: boolean;
    /** Called after a successful apply. Caller owns refreshing the active run. */
    onSuccess?: () => void;
    onClose: () => void;
    /** User asked to re-run drift-check from the `promotion_drift_stale` branch. */
    onDriftStale: () => void;
    /** Backup picker cross-domain entry point — modal owns nothing about backups directly. */
    onPickBackup?: () => void;
  }

  let {
    fetch,
    classifyFailure,
    environmentRequiresApproval = false,
    environmentRequiresBackup = false,
    viewerIsAdmin = false,
    onSuccess,
    onClose,
    onDriftStale,
    onPickBackup,
  }: Props = $props();

  // svelte-ignore state_referenced_locally
  const initialFetch = fetch;
  // svelte-ignore state_referenced_locally
  const initialClassify = classifyFailure;
  // svelte-ignore state_referenced_locally
  const initialRequiresApproval = environmentRequiresApproval;
  // svelte-ignore state_referenced_locally
  const initialRequiresBackup = environmentRequiresBackup;
  // svelte-ignore state_referenced_locally
  const initialViewerIsAdmin = viewerIsAdmin;

  const state: PromotionApplyConfirmationState = createPromotionApplyConfirmationState({
    fetch: initialFetch,
    classifyFailure: initialClassify,
    environmentRequiresApproval: initialRequiresApproval,
    environmentRequiresBackup: initialRequiresBackup,
    viewerIsAdmin: initialViewerIsAdmin,
    onSuccess: () => onSuccess?.(),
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

  function isRequired(field: ApplyResubmitField): boolean {
    return state.snapshot.requiredFields.has(field);
  }

  async function handleSubmit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    await state.submit();
  }
</script>

<div
  class="prom-apply-modal-backdrop"
  role="presentation"
  tabindex="-1"
  onclick={handleBackdrop}
  onkeydown={(e) => e.key === "Escape" && handleBackdrop()}
>
  <div
    class="prom-apply-modal"
    role="dialog"
    aria-modal="true"
    aria-labelledby="prom-apply-modal-title"
    tabindex="-1"
    onclick={(e) => e.stopPropagation()}
    onkeydown={(e) => e.stopPropagation()}
  >
    <header class="prom-apply-modal__header">
      <div>
        <span class="prom-apply-modal__eyebrow">Apply promotion</span>
        <h2 id="prom-apply-modal-title" class="prom-apply-modal__title">
          Apply imported migrations to the target
        </h2>
        <p class="prom-apply-modal__subtitle">
          This is the only step that writes SQL to the target database.
        </p>
      </div>
      <button
        type="button"
        class="prom-apply-modal__close"
        onclick={handleCancel}
        aria-label="Close"
        disabled={state.snapshot.phase.kind === "submitting"}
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

    <form class="prom-apply-modal__body" onsubmit={handleSubmit}>
      {#if state.snapshot.phase.kind === "success"}
        <div class="prom-apply-modal__success" role="status">
          <h3>Promotion applied</h3>
          <p>The imported migrations have been applied to the target connection.</p>
        </div>
      {:else if state.snapshot.phase.kind === "error"}
        <div class="prom-apply-modal__error" role="alert">
          <h3>Apply failed</h3>
          <p>
            {state.snapshot.phase.failure.error.detail &&
            typeof state.snapshot.phase.failure.error.detail === "string"
              ? state.snapshot.phase.failure.error.detail
              : state.snapshot.phase.failure.error.error}
          </p>
        </div>
      {:else if state.snapshot.phase.kind === "drift_stale"}
        <div class="prom-apply-modal__warning" role="status">
          <h3>Drift detected since last check</h3>
          <p>
            The target schema changed since the last drift-check. Re-run the drift check before
            applying again.
          </p>
          <button type="button" class="btn btn-secondary" onclick={onDriftStale}>
            Re-run drift check
          </button>
        </div>
      {:else}
        {#if state.snapshot.phase.kind === "blocked"}
          <MigrationApplyBlockerPanel
            failureType={state.snapshot.phase.branch.failureType}
            failure={state.snapshot.phase.failure}
            {environmentRequiresApproval}
            {environmentRequiresBackup}
            {viewerIsAdmin}
            onRemediate={({ resubmitFields }) => {
              const first = resubmitFields[0];
              if (first === "backup_id") onPickBackup?.();
              queueMicrotask(() => {
                const el = document.querySelector<HTMLElement>(
                  `[data-prom-apply-field="${first}"]`
                );
                el?.focus();
              });
            }}
          />
        {/if}

        <fieldset
          class="prom-apply-modal__fields"
          disabled={state.snapshot.phase.kind === "submitting"}
        >
          {#if isRequired("confirmed") || isRequired("confirm_token")}
            <div class="prom-apply-modal__field">
              <label class="prom-apply-modal__checkbox">
                <input
                  type="checkbox"
                  data-prom-apply-field="confirmed"
                  checked={state.snapshot.input.confirmed}
                  onchange={(e) =>
                    state.setInput({ confirmed: (e.target as HTMLInputElement).checked })}
                />
                <span>I confirm this apply</span>
              </label>
              {#if isRequired("confirm_token")}
                <label class="prom-apply-modal__label" for="prom-apply-confirm-token"
                  >Confirmation token</label
                >
                <input
                  id="prom-apply-confirm-token"
                  type="text"
                  data-prom-apply-field="confirm_token"
                  class="prom-apply-modal__input"
                  value={state.snapshot.input.confirmToken}
                  oninput={(e) =>
                    state.setInput({ confirmToken: (e.target as HTMLInputElement).value })}
                  placeholder="Paste the token from the confirmation step"
                  autocomplete="off"
                />
              {/if}
            </div>
          {/if}

          {#if isRequired("backup_id")}
            <div class="prom-apply-modal__field">
              <label class="prom-apply-modal__label" for="prom-apply-backup-id">Backup</label>
              {#if state.snapshot.input.backupId}
                <div class="prom-apply-modal__backup-picked">
                  <code>{state.snapshot.input.backupId}</code>
                  <button
                    type="button"
                    class="prom-apply-modal__link"
                    onclick={() => state.setInput({ backupId: null })}>Change</button
                  >
                </div>
              {:else}
                <button
                  id="prom-apply-backup-id"
                  type="button"
                  data-prom-apply-field="backup_id"
                  class="btn btn-secondary"
                  onclick={() => onPickBackup?.()}
                >
                  Pick a backup
                </button>
              {/if}
            </div>
          {/if}

          {#if isRequired("force_apply") || isRequired("force_reason")}
            <div class="prom-apply-modal__field prom-apply-modal__field--danger">
              <label class="prom-apply-modal__checkbox">
                <input
                  type="checkbox"
                  data-prom-apply-field="force_apply"
                  checked={state.snapshot.input.forceApply}
                  onchange={(e) =>
                    state.setInput({ forceApply: (e.target as HTMLInputElement).checked })}
                />
                <span>Force apply — override the block</span>
              </label>
              {#if state.snapshot.input.forceApply}
                <label class="prom-apply-modal__label" for="prom-apply-force-reason"
                  >Reason (recorded in the force-apply audit)</label
                >
                <textarea
                  id="prom-apply-force-reason"
                  data-prom-apply-field="force_reason"
                  class="prom-apply-modal__textarea"
                  rows="2"
                  value={state.snapshot.input.forceReason}
                  oninput={(e) =>
                    state.setInput({ forceReason: (e.target as HTMLTextAreaElement).value })}
                  placeholder="Why is a force apply necessary?"></textarea>
              {/if}
            </div>
          {/if}
        </fieldset>
      {/if}
    </form>

    <footer class="prom-apply-modal__footer">
      {#if state.snapshot.phase.kind === "success"}
        <button type="button" class="btn btn-primary" onclick={onClose}>Done</button>
      {:else if state.snapshot.phase.kind === "drift_stale"}
        <button type="button" class="btn btn-ghost" onclick={handleCancel}>Close</button>
      {:else}
        <button
          type="button"
          class="btn btn-ghost"
          onclick={handleCancel}
          disabled={state.snapshot.phase.kind === "submitting"}
        >
          Cancel
        </button>
        <button
          type="button"
          class="btn btn-primary"
          disabled={!state.canSubmit}
          onclick={() => state.submit()}
        >
          {#if state.snapshot.phase.kind === "submitting"}
            Applying…
          {:else}
            Apply promotion
          {/if}
        </button>
      {/if}
    </footer>
  </div>
</div>

<style>
  .prom-apply-modal-backdrop {
    position: fixed;
    inset: 0;
    background: color-mix(in oklab, black 42%, transparent);
    backdrop-filter: blur(3px);
    z-index: var(--z-modal);
    display: grid;
    place-items: center;
    padding: 1.25rem;
  }

  .prom-apply-modal {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl, 14px);
    box-shadow: var(--shadow-xl, 0 20px 40px -20px rgba(0, 0, 0, 0.35));
    width: min(560px, calc(100dvw - 2.5rem));
    max-height: calc(100dvh - 2.5rem);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    animation: prom-apply-modal-in 180ms cubic-bezier(0.2, 0.9, 0.3, 1);
  }

  @keyframes prom-apply-modal-in {
    from {
      opacity: 0;
      transform: translateY(6px) scale(0.98);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  .prom-apply-modal__header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 1rem 1.125rem 0.75rem;
    border-bottom: 1px solid var(--border);
  }

  .prom-apply-modal__eyebrow {
    display: inline-block;
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--brand, var(--text-muted));
  }

  .prom-apply-modal__title {
    margin: 0.125rem 0 0;
    font-size: 1rem;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.01em;
  }

  .prom-apply-modal__subtitle {
    margin: 0.25rem 0 0;
    font-size: 0.75rem;
    color: var(--text-secondary);
  }

  .prom-apply-modal__close {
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

  .prom-apply-modal__close:hover:not(:disabled) {
    background: var(--surface-subtle);
    color: var(--text-primary);
  }

  .prom-apply-modal__body {
    padding: 1rem 1.125rem;
    overflow-y: auto;
    display: grid;
    gap: 0.875rem;
  }

  .prom-apply-modal__fields {
    display: grid;
    gap: 0.75rem;
    border: none;
    padding: 0;
    margin: 0;
  }

  .prom-apply-modal__field {
    display: grid;
    gap: 0.375rem;
    padding: 0.625rem 0.75rem;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--surface);
  }

  .prom-apply-modal__field--danger {
    border-color: color-mix(in oklab, var(--error) 40%, var(--border));
    background: color-mix(in oklab, var(--error) 4%, var(--surface));
  }

  .prom-apply-modal__label {
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--text-secondary);
  }

  .prom-apply-modal__checkbox {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.8125rem;
    color: var(--text-primary);
    cursor: pointer;
  }

  .prom-apply-modal__input,
  .prom-apply-modal__textarea {
    width: 100%;
    padding: 0.4375rem 0.625rem;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--surface);
    color: var(--text-primary);
    font-family: var(--font-sans);
    font-size: 0.8125rem;
  }

  .prom-apply-modal__textarea {
    resize: vertical;
    min-height: 3.5rem;
  }

  .prom-apply-modal__input:focus,
  .prom-apply-modal__textarea:focus {
    outline: 2px solid var(--brand, #6366f1);
    outline-offset: 1px;
  }

  .prom-apply-modal__backup-picked {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    font-size: 0.8125rem;
  }

  .prom-apply-modal__backup-picked code {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--text-secondary);
  }

  .prom-apply-modal__link {
    background: none;
    border: none;
    color: var(--brand, #6366f1);
    padding: 0;
    font-size: 0.75rem;
    text-decoration: underline;
    cursor: pointer;
  }

  .prom-apply-modal__success,
  .prom-apply-modal__error,
  .prom-apply-modal__warning {
    padding: 0.75rem 0.875rem;
    border-radius: 8px;
    border: 1px solid var(--border);
  }

  .prom-apply-modal__success {
    background: color-mix(in oklab, var(--success) 6%, var(--surface));
    border-color: color-mix(in oklab, var(--success) 40%, transparent);
  }

  .prom-apply-modal__success h3 {
    margin: 0 0 0.25rem;
    font-size: 0.875rem;
    color: var(--success);
  }

  .prom-apply-modal__error {
    background: color-mix(in oklab, var(--error) 6%, var(--surface));
    border-color: color-mix(in oklab, var(--error) 40%, transparent);
  }

  .prom-apply-modal__error h3 {
    margin: 0 0 0.25rem;
    font-size: 0.875rem;
    color: var(--error);
  }

  .prom-apply-modal__warning {
    background: color-mix(in oklab, var(--warning) 6%, var(--surface));
    border-color: color-mix(in oklab, var(--warning) 40%, transparent);
    display: grid;
    gap: 0.5rem;
    justify-items: start;
  }

  .prom-apply-modal__warning h3 {
    margin: 0;
    font-size: 0.875rem;
    color: var(--warning);
  }

  .prom-apply-modal__error p,
  .prom-apply-modal__success p,
  .prom-apply-modal__warning p {
    margin: 0;
    font-size: 0.8125rem;
    line-height: 1.45;
    color: var(--text-secondary);
  }

  .prom-apply-modal__footer {
    padding: 0.75rem 1.125rem;
    border-top: 1px solid var(--border);
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
