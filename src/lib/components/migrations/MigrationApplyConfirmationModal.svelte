<script lang="ts">
  import { onDestroy } from "svelte";
  import type { MigrationApplyLeaseState, MigrationResponse } from "$lib/api/types";
  import MigrationApplyBlockerPanel from "./MigrationApplyBlockerPanel.svelte";
  import {
    createApplyConfirmationState,
    type ApplyConfirmationState,
    type ApplyFetcher,
    type ClassifyFailure,
  } from "$lib/stores/migrations/apply-confirmation-state.svelte";
  import type { ApplyResubmitField } from "$lib/stores/migrations/apply-blocker-panel-branches";

  interface Props {
    connectionId: string;
    migration: MigrationResponse;
    /** Injected fetcher — wraps `MigrationsApi.apply`. Panel never imports the SDK directly. */
    fetch: ApplyFetcher;
    classifyFailure: ClassifyFailure;
    viewerIsAdmin?: boolean;
    /** Live lease pushed from the timeline poller so the lock branch reflects reality. */
    applyLeaseState?: MigrationApplyLeaseState | null;
    /** Deep-link href for admins when the outside-apply-window blocker fires. */
    governanceSettingsHref?: string | null;
    /** Deep-link href for the parent migration on `parent_not_applied`. */
    parentMigrationHref?: string | null;
    /**
     * Success handoff. Caller refreshes the timeline row and bumps schema-epoch
     * on the connection — the modal never touches those stores directly.
     */
    onSuccess?: (migration: MigrationResponse) => void;
    onClose: () => void;
    /** Blocker escapes that need to open another surface (conflicts, approvals, connections). */
    onOpenConflicts?: () => void;
    onOpenApprovals?: () => void;
    onReconnect?: () => void;
    onAuthRefresh?: () => void;
    /** Backup picker cross-domain entry point — modal owns nothing about backups directly. */
    onPickBackup?: () => void;
  }

  let {
    connectionId,
    migration,
    fetch,
    classifyFailure,
    viewerIsAdmin = false,
    applyLeaseState = null,
    governanceSettingsHref = null,
    parentMigrationHref = null,
    onSuccess,
    onClose,
    onOpenConflicts,
    onOpenApprovals,
    onReconnect,
    onAuthRefresh,
    onPickBackup,
  }: Props = $props();

  // Modal is mounted per-migration. Callers remount via {#key migration.id}
  // if the row changes underneath — the state module does not reconcile between
  // migrations because the idempotency key would leak from one intent to another.
  // svelte-ignore state_referenced_locally
  const initialConnectionId = connectionId;
  // svelte-ignore state_referenced_locally
  const initialMigration = migration;
  // svelte-ignore state_referenced_locally
  const initialFetch = fetch;
  // svelte-ignore state_referenced_locally
  const initialClassify = classifyFailure;
  // svelte-ignore state_referenced_locally
  const initialAdmin = viewerIsAdmin;

  const state: ApplyConfirmationState = createApplyConfirmationState({
    connectionId: initialConnectionId,
    migration: initialMigration,
    fetch: initialFetch,
    classifyFailure: initialClassify,
    viewerIsAdmin: initialAdmin,
    onSuccess: (m) => onSuccess?.(m),
  });

  // Pipe live lease updates into the state module so the lock banner refreshes
  // as the timeline poller ticks. Effect is one-way; snapshot reads never
  // re-fire this branch.
  $effect(() => {
    const next = applyLeaseState;
    // Guarded by a shallow-equals check inside the state module.
    state.setApplyLeaseState(next);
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

  function riskLabel(): string | null {
    const risk = migration.risk_level;
    if (!risk || risk === "normal") return null;
    return risk;
  }

  function approvalLabel(): string | null {
    const status = migration.approval_status;
    if (!status || status === "not_required") return null;
    return status;
  }

  async function handleSubmit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    await state.submit();
  }
</script>

<div
  class="apply-modal-backdrop"
  role="presentation"
  tabindex="-1"
  onclick={handleBackdrop}
  onkeydown={(e) => e.key === "Escape" && handleBackdrop()}
>
  <div
    class="apply-modal"
    role="dialog"
    aria-modal="true"
    aria-labelledby="apply-modal-title"
    tabindex="-1"
    onclick={(e) => e.stopPropagation()}
    onkeydown={(e) => e.stopPropagation()}
  >
    <header class="apply-modal__header">
      <div>
        <span class="apply-modal__eyebrow">Apply migration</span>
        <h2 id="apply-modal-title" class="apply-modal__title">{migration.label}</h2>
        <p class="apply-modal__subtitle">
          <code>{migration.version}</code>
          {#if riskLabel()}
            <span class="apply-modal__pill apply-modal__pill--risk" data-risk={migration.risk_level}
              >{riskLabel()}</span
            >
          {/if}
          {#if migration.has_conflict}
            <span class="apply-modal__pill apply-modal__pill--conflict">Conflict</span>
          {/if}
          {#if approvalLabel()}
            <span class="apply-modal__pill apply-modal__pill--approval"
              >Approval: {approvalLabel()}</span
            >
          {/if}
        </p>
      </div>
      <button
        type="button"
        class="apply-modal__close"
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

    <form class="apply-modal__body" onsubmit={handleSubmit}>
      {#if state.snapshot.phase.kind === "success"}
        <div class="apply-modal__success" role="status">
          <h3>Migration applied</h3>
          <p>
            <code>{state.snapshot.phase.migration.label}</code> is applied. Timeline and schema
            state have been refreshed.
          </p>
        </div>
      {:else if state.snapshot.phase.kind === "error"}
        <div class="apply-modal__error" role="alert">
          <h3>Apply failed</h3>
          <p>
            {state.snapshot.phase.failure.error.detail &&
            typeof state.snapshot.phase.failure.error.detail === "string"
              ? state.snapshot.phase.failure.error.detail
              : state.snapshot.phase.failure.error.error}
          </p>
          {#if state.snapshot.phase.failure.error.request_id}
            <p class="apply-modal__request-id">
              Request id <code>{state.snapshot.phase.failure.error.request_id}</code>
            </p>
          {/if}
        </div>
      {:else}
        <section class="apply-modal__summary" aria-label="Migration summary">
          <dl>
            <div>
              <dt>Order</dt>
              <dd>#{migration.order_index}</dd>
            </div>
            {#if migration.pending_predecessor_count !== undefined && migration.pending_predecessor_count > 0}
              <div>
                <dt>Predecessors pending</dt>
                <dd>{migration.pending_predecessor_count}</dd>
              </div>
            {/if}
            {#if migration.requires_confirmation}
              <div>
                <dt>Requires confirmation</dt>
                <dd>Yes</dd>
              </div>
            {/if}
            {#if migration.force_apply_allowed}
              <div>
                <dt>Force apply</dt>
                <dd>Available</dd>
              </div>
            {/if}
          </dl>
        </section>

        {#if state.snapshot.phase.kind === "blocked"}
          <MigrationApplyBlockerPanel
            failureType={state.snapshot.phase.branch.failureType}
            failure={state.snapshot.phase.failure}
            applyLeaseState={state.snapshot.applyLeaseState}
            approvalStatus={migration.approval_status ?? null}
            requiresConfirmation={migration.requires_confirmation === true}
            forceApplyAllowed={migration.force_apply_allowed === true}
            viewerIsAdmin={viewerIsAdmin}
            {governanceSettingsHref}
            {parentMigrationHref}
            onOpenConflicts={onOpenConflicts}
            onOpenApprovals={onOpenApprovals}
            onReconnect={onReconnect}
            onAuthRefresh={onAuthRefresh}
            onRemediate={({ resubmitFields }) => {
              // Bring the first required field into focus. Panel emits the
              // list; modal owns the DOM so it decides where the cursor goes.
              const first = resubmitFields[0];
              if (first === "backup_id") onPickBackup?.();
              queueMicrotask(() => {
                const el = document.querySelector<HTMLElement>(
                  `[data-apply-field="${first}"]`
                );
                el?.focus();
              });
            }}
          />
        {/if}

        <fieldset
          class="apply-modal__fields"
          disabled={state.snapshot.phase.kind === "submitting"}
        >
          {#if isRequired("confirmed") || isRequired("confirm_token")}
            <div class="apply-modal__field">
              <label class="apply-modal__checkbox">
                <input
                  type="checkbox"
                  data-apply-field="confirmed"
                  checked={state.snapshot.input.confirmed}
                  onchange={(e) =>
                    state.setInput({ confirmed: (e.target as HTMLInputElement).checked })}
                />
                <span>I confirm this apply</span>
              </label>
              {#if isRequired("confirm_token")}
                <label class="apply-modal__label" for="apply-confirm-token">Confirmation token</label>
                <input
                  id="apply-confirm-token"
                  type="text"
                  data-apply-field="confirm_token"
                  class="apply-modal__input"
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
            <div class="apply-modal__field">
              <label class="apply-modal__label" for="apply-backup-id">Backup</label>
              {#if state.snapshot.input.backupId}
                <div class="apply-modal__backup-picked">
                  <code>{state.snapshot.input.backupId}</code>
                  <button
                    type="button"
                    class="apply-modal__link"
                    onclick={() => state.setInput({ backupId: null })}>Change</button
                  >
                </div>
              {:else}
                <button
                  id="apply-backup-id"
                  type="button"
                  data-apply-field="backup_id"
                  class="btn btn-secondary"
                  onclick={() => onPickBackup?.()}
                >
                  Pick a backup
                </button>
              {/if}
            </div>
          {/if}

          {#if isRequired("force_apply") || isRequired("force_reason")}
            <div class="apply-modal__field apply-modal__field--danger">
              <label class="apply-modal__checkbox">
                <input
                  type="checkbox"
                  data-apply-field="force_apply"
                  checked={state.snapshot.input.forceApply}
                  onchange={(e) =>
                    state.setInput({ forceApply: (e.target as HTMLInputElement).checked })}
                />
                <span>Force apply — override projection failures</span>
              </label>
              {#if state.snapshot.input.forceApply}
                <label class="apply-modal__label" for="apply-force-reason"
                  >Reason (recorded in the force-apply audit)</label
                >
                <textarea
                  id="apply-force-reason"
                  data-apply-field="force_reason"
                  class="apply-modal__textarea"
                  rows="2"
                  value={state.snapshot.input.forceReason}
                  oninput={(e) =>
                    state.setInput({ forceReason: (e.target as HTMLTextAreaElement).value })}
                  placeholder="Why is a force apply necessary?"
                ></textarea>
              {/if}
            </div>
          {/if}
        </fieldset>
      {/if}
    </form>

    <footer class="apply-modal__footer">
      {#if state.snapshot.phase.kind === "success"}
        <button type="button" class="btn btn-primary" onclick={onClose}>Done</button>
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
            Apply migration
          {/if}
        </button>
      {/if}
    </footer>
  </div>
</div>

<style>
  .apply-modal-backdrop {
    position: fixed;
    inset: 0;
    background: color-mix(in oklab, black 42%, transparent);
    backdrop-filter: blur(3px);
    z-index: var(--z-modal);
    display: grid;
    place-items: end;
    padding: 1.25rem;
  }

  .apply-modal {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl, 14px);
    box-shadow: var(--shadow-xl, 0 20px 40px -20px rgba(0, 0, 0, 0.35));
    width: min(560px, calc(100dvw - 2.5rem));
    max-height: calc(100dvh - 2.5rem);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    /* Small entrance — anchored so the modal grows from its corner rather
       than jumping to place. Matches app.css .modal timing tokens. */
    animation: apply-modal-in 180ms cubic-bezier(0.2, 0.9, 0.3, 1);
    transform-origin: bottom right;
  }

  @keyframes apply-modal-in {
    from {
      opacity: 0;
      transform: translateY(6px) scale(0.98);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  .apply-modal__header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 1rem 1.125rem 0.75rem;
    border-bottom: 1px solid var(--border);
  }

  .apply-modal__eyebrow {
    display: inline-block;
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--text-muted);
    margin-bottom: 0.125rem;
  }

  .apply-modal__title {
    margin: 0;
    font-size: 1rem;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.01em;
  }

  .apply-modal__subtitle {
    margin: 0.25rem 0 0;
    display: flex;
    gap: 0.375rem;
    flex-wrap: wrap;
    align-items: center;
    font-size: 0.75rem;
    color: var(--text-secondary);
  }

  .apply-modal__subtitle code {
    font-family: var(--font-mono);
    font-size: 0.7rem;
    color: var(--text-muted);
  }

  .apply-modal__pill {
    display: inline-flex;
    padding: 1px 7px;
    border-radius: 999px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    font-size: 0.6875rem;
    font-weight: 600;
    letter-spacing: 0.02em;
    color: var(--text-muted);
    text-transform: capitalize;
  }

  .apply-modal__pill--risk[data-risk="high"],
  .apply-modal__pill--risk[data-risk="critical"] {
    color: var(--error);
    border-color: color-mix(in oklab, var(--error) 45%, transparent);
    background: color-mix(in oklab, var(--error) 8%, var(--surface));
  }

  .apply-modal__pill--risk[data-risk="elevated"] {
    color: var(--warning);
    border-color: color-mix(in oklab, var(--warning) 45%, transparent);
  }

  .apply-modal__pill--conflict {
    color: var(--warning);
    border-color: color-mix(in oklab, var(--warning) 45%, transparent);
  }

  .apply-modal__close {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 26px;
    border-radius: var(--radius-md, 6px);
    border: none;
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
  }

  .apply-modal__close:hover:not(:disabled) {
    background: var(--surface-subtle);
    color: var(--text-primary);
  }

  .apply-modal__close:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .apply-modal__body {
    padding: 1rem 1.125rem;
    overflow-y: auto;
    display: grid;
    gap: 0.875rem;
  }

  .apply-modal__summary dl {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.5rem 1rem;
    margin: 0;
    padding: 0.625rem 0.75rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md, 8px);
  }

  .apply-modal__summary dt {
    font-size: 0.6875rem;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--text-muted);
    margin-bottom: 0.125rem;
  }

  .apply-modal__summary dd {
    margin: 0;
    font-size: 0.8125rem;
    color: var(--text-primary);
    font-weight: 600;
  }

  .apply-modal__fields {
    display: grid;
    gap: 0.75rem;
    border: none;
    padding: 0;
    margin: 0;
  }

  .apply-modal__field {
    display: grid;
    gap: 0.375rem;
    padding: 0.625rem 0.75rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-md, 8px);
    background: var(--surface);
  }

  .apply-modal__field--danger {
    border-color: color-mix(in oklab, var(--error) 40%, var(--border));
    background: color-mix(in oklab, var(--error) 4%, var(--surface));
  }

  .apply-modal__label {
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--text-secondary);
  }

  .apply-modal__checkbox {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.8125rem;
    color: var(--text-primary);
    cursor: pointer;
  }

  .apply-modal__input,
  .apply-modal__textarea {
    width: 100%;
    padding: 0.4375rem 0.625rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-md, 6px);
    background: var(--surface);
    color: var(--text-primary);
    font-family: var(--font-sans);
    font-size: 0.8125rem;
  }

  .apply-modal__textarea {
    font-family: var(--font-sans);
    resize: vertical;
    min-height: 3.5rem;
  }

  .apply-modal__input:focus,
  .apply-modal__textarea:focus {
    outline: 2px solid var(--brand);
    outline-offset: 1px;
    border-color: var(--brand);
  }

  .apply-modal__backup-picked {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    font-size: 0.8125rem;
  }

  .apply-modal__backup-picked code {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--text-secondary);
  }

  .apply-modal__link {
    background: none;
    border: none;
    color: var(--brand);
    padding: 0;
    font-size: 0.75rem;
    text-decoration: underline;
    cursor: pointer;
  }

  .apply-modal__success,
  .apply-modal__error {
    padding: 0.75rem 0.875rem;
    border-radius: var(--radius-md, 8px);
    border: 1px solid var(--border);
  }

  .apply-modal__success {
    background: color-mix(in oklab, var(--success) 6%, var(--surface));
    border-color: color-mix(in oklab, var(--success) 40%, transparent);
    color: var(--text-primary);
  }

  .apply-modal__success h3 {
    margin: 0 0 0.25rem;
    font-size: 0.875rem;
    color: var(--success);
  }

  .apply-modal__error {
    background: color-mix(in oklab, var(--error) 6%, var(--surface));
    border-color: color-mix(in oklab, var(--error) 40%, transparent);
  }

  .apply-modal__error h3 {
    margin: 0 0 0.25rem;
    font-size: 0.875rem;
    color: var(--error);
  }

  .apply-modal__error p,
  .apply-modal__success p {
    margin: 0;
    font-size: 0.8125rem;
    line-height: 1.45;
    color: var(--text-secondary);
  }

  .apply-modal__request-id code {
    font-family: var(--font-mono);
    font-size: 0.6875rem;
  }

  .apply-modal__footer {
    padding: 0.75rem 1.125rem;
    border-top: 1px solid var(--border);
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
