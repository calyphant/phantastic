<script lang="ts">
  import { onDestroy } from "svelte";
  import type {
    MigrationApplyLeaseState,
    MigrationApprovalPolicyRiskLevel,
    MigrationResponse,
  } from "$lib/api/types";
  import MigrationApplyBlockerPanel from "./MigrationApplyBlockerPanel.svelte";
  import {
    createApplyAllState,
    type ApplyAllFetcher,
    type ApplyAllState,
    type ClassifyFailure,
  } from "$lib/stores/migrations/apply-all-state.svelte";

  interface Props {
    connectionId: string;
    /** Batch to apply, in execution order — rendered read-only per § 4.7.2. */
    migrations: MigrationResponse[];
    fetch: ApplyAllFetcher;
    classifyFailure: ClassifyFailure;
    /** Risk levels the effective policy requires a backup for. */
    backupRequiredRiskLevels?: readonly (MigrationApprovalPolicyRiskLevel | string)[];
    /** Viewer's role is in effective policy `force_apply_allowed_roles`. */
    forceApplyAllowedForViewer?: boolean;
    viewerIsAdmin?: boolean;
    applyLeaseState?: MigrationApplyLeaseState | null;
    governanceSettingsHref?: string | null;
    onSuccess?: (applied: MigrationResponse[]) => void;
    onClose: () => void;
    onOpenConflicts?: () => void;
    onOpenApprovals?: () => void;
    onReconnect?: () => void;
    onAuthRefresh?: () => void;
    onPickBackup?: () => void;
  }

  let {
    connectionId,
    migrations,
    fetch,
    classifyFailure,
    backupRequiredRiskLevels = [],
    forceApplyAllowedForViewer = false,
    viewerIsAdmin = false,
    applyLeaseState = null,
    governanceSettingsHref = null,
    onSuccess,
    onClose,
    onOpenConflicts,
    onOpenApprovals,
    onReconnect,
    onAuthRefresh,
    onPickBackup,
  }: Props = $props();

  // Modal is mounted for one batch snapshot. Callers remount via {#key} if the
  // pending set changes — the idempotency key would leak otherwise.
  // svelte-ignore state_referenced_locally
  const initialConnectionId = connectionId;
  // svelte-ignore state_referenced_locally
  const initialMigrations = migrations;
  // svelte-ignore state_referenced_locally
  const initialFetch = fetch;
  // svelte-ignore state_referenced_locally
  const initialClassify = classifyFailure;
  // svelte-ignore state_referenced_locally
  const initialBackupRisks = backupRequiredRiskLevels;
  // svelte-ignore state_referenced_locally
  const initialForceAllowed = forceApplyAllowedForViewer;
  // svelte-ignore state_referenced_locally
  const initialAdmin = viewerIsAdmin;
  // svelte-ignore state_referenced_locally
  const initialLease = applyLeaseState;

  const state: ApplyAllState = createApplyAllState({
    connectionId: initialConnectionId,
    migrations: initialMigrations,
    fetch: initialFetch,
    classifyFailure: initialClassify,
    backupRequiredRiskLevels: initialBackupRisks,
    forceApplyAllowedForViewer: initialForceAllowed,
    viewerIsAdmin: initialAdmin,
    applyLeaseState: initialLease,
    onSuccess: (rows) => onSuccess?.(rows),
  });

  // Live lease pushed from the timeline poller so the lock branch reflects
  // reality. One-way effect; snapshot reads never re-fire it.
  $effect(() => {
    const next = applyLeaseState;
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

  function isRevealed(section: "confirmation" | "backup" | "force"): boolean {
    return state.snapshot.revealed.has(section);
  }

  function riskLabel(row: MigrationResponse): string | null {
    const risk = row.risk_level;
    if (!risk || risk === "normal") return null;
    return risk;
  }

  function approvalLabel(row: MigrationResponse): string | null {
    const status = row.approval_status;
    if (!status || status === "not_required") return null;
    return status;
  }

  async function handleSubmit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    await state.submit();
  }
</script>

<div
  class="apply-all-backdrop"
  role="presentation"
  tabindex="-1"
  onclick={handleBackdrop}
  onkeydown={(e) => e.key === "Escape" && handleBackdrop()}
>
  <div
    class="apply-all"
    role="dialog"
    aria-modal="true"
    aria-labelledby="apply-all-title"
    tabindex="-1"
    onclick={(e) => e.stopPropagation()}
    onkeydown={(e) => e.stopPropagation()}
  >
    <header class="apply-all__header">
      <div>
        <span class="apply-all__eyebrow">Apply all pending</span>
        <h2 id="apply-all-title" class="apply-all__title">
          {migrations.length} migration{migrations.length === 1 ? "" : "s"} in order
        </h2>
        <p class="apply-all__subtitle">
          The batch is applied in one call. Batch inputs below apply to every
          migration — never per row.
        </p>
      </div>
      <button
        type="button"
        class="apply-all__close"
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

    <form class="apply-all__body" onsubmit={handleSubmit}>
      {#if state.snapshot.phase.kind === "success"}
        <div class="apply-all__success" role="status">
          <h3>Batch applied</h3>
          <p>
            Applied {state.snapshot.phase.applied.length} migration{state.snapshot.phase.applied
              .length === 1
              ? ""
              : "s"}. Timeline and schema state have been refreshed.
          </p>
        </div>
      {:else if state.snapshot.phase.kind === "error"}
        <div class="apply-all__error" role="alert">
          <h3>Apply-all failed</h3>
          <p>
            {state.snapshot.phase.failure.error.detail &&
            typeof state.snapshot.phase.failure.error.detail === "string"
              ? state.snapshot.phase.failure.error.detail
              : state.snapshot.phase.failure.error.error}
          </p>
          {#if state.snapshot.phase.failure.error.request_id}
            <p class="apply-all__request-id">
              Request id <code>{state.snapshot.phase.failure.error.request_id}</code>
            </p>
          {/if}
        </div>
      {:else}
        <section aria-label="Review list" class="apply-all__review">
          <header class="apply-all__review-header">
            <h3>Review</h3>
            <span class="apply-all__hint">Read-only. No per-row controls.</span>
          </header>
          <ol class="apply-all__list">
            {#each migrations as row, i (row.id)}
              <li class="apply-all__row">
                <span class="apply-all__row-index">{i + 1}</span>
                <span class="apply-all__row-body">
                  <span class="apply-all__row-label">{row.label}</span>
                  <code class="apply-all__row-version">{row.version}</code>
                </span>
                <span class="apply-all__row-badges" aria-label="Row status">
                  {#if riskLabel(row)}
                    <span
                      class="apply-all__badge apply-all__badge--risk"
                      data-risk={row.risk_level}
                      title="Risk level">{riskLabel(row)}</span
                    >
                  {/if}
                  {#if row.requires_confirmation}
                    <span class="apply-all__badge apply-all__badge--confirm" title="Requires confirmation"
                      >Confirm</span
                    >
                  {/if}
                  {#if approvalLabel(row)}
                    <span class="apply-all__badge apply-all__badge--approval"
                      >Approval: {approvalLabel(row)}</span
                    >
                  {/if}
                  {#if row.has_conflict}
                    <span class="apply-all__badge apply-all__badge--conflict">Conflict</span>
                  {/if}
                </span>
              </li>
            {/each}
          </ol>
        </section>

        {#if state.snapshot.phase.kind === "blocked"}
          <MigrationApplyBlockerPanel
            failureType={state.snapshot.phase.branch.failureType}
            failure={state.snapshot.phase.failure}
            applyLeaseState={state.snapshot.applyLeaseState}
            {viewerIsAdmin}
            {governanceSettingsHref}
            onOpenConflicts={onOpenConflicts}
            onOpenApprovals={onOpenApprovals}
            onReconnect={onReconnect}
            onAuthRefresh={onAuthRefresh}
            onRemediate={({ resubmitFields }) => {
              const first = resubmitFields[0];
              if (first === "backup_id") onPickBackup?.();
              queueMicrotask(() => {
                const el = document.querySelector<HTMLElement>(
                  `[data-apply-all-field="${first}"]`
                );
                el?.focus();
              });
            }}
          />
        {/if}

        <fieldset
          class="apply-all__fields"
          disabled={state.snapshot.phase.kind === "submitting"}
        >
          {#if isRevealed("confirmation")}
            <div class="apply-all__field">
              <header class="apply-all__field-header">
                <span class="apply-all__field-title">Confirmation</span>
                <span class="apply-all__field-hint">Applies to the whole batch.</span>
              </header>
              <label class="apply-all__checkbox">
                <input
                  type="checkbox"
                  data-apply-all-field="confirmed"
                  checked={state.snapshot.input.confirmed}
                  onchange={(e) =>
                    state.setInput({ confirmed: (e.target as HTMLInputElement).checked })}
                />
                <span>I confirm applying every migration in this batch.</span>
              </label>
              <label class="apply-all__label" for="apply-all-confirm-token"
                >Confirmation token</label
              >
              <input
                id="apply-all-confirm-token"
                type="text"
                data-apply-all-field="confirm_token"
                class="apply-all__input"
                value={state.snapshot.input.confirmToken}
                oninput={(e) =>
                  state.setInput({ confirmToken: (e.target as HTMLInputElement).value })}
                placeholder="Paste the token from the confirmation step"
                autocomplete="off"
              />
            </div>
          {/if}

          {#if isRevealed("backup")}
            <div class="apply-all__field">
              <header class="apply-all__field-header">
                <span class="apply-all__field-title">Backup</span>
                <span class="apply-all__field-hint">
                  A batch-level backup covers every migration below.
                </span>
              </header>
              {#if state.snapshot.input.backupId}
                <div class="apply-all__backup-picked">
                  <code>{state.snapshot.input.backupId}</code>
                  <button
                    type="button"
                    class="apply-all__link"
                    onclick={() => state.setInput({ backupId: null })}>Change</button
                  >
                </div>
              {:else}
                <button
                  type="button"
                  data-apply-all-field="backup_id"
                  class="btn btn-secondary"
                  onclick={() => onPickBackup?.()}
                >
                  Pick a backup
                </button>
              {/if}
            </div>
          {/if}

          {#if isRevealed("force")}
            <div class="apply-all__field apply-all__field--danger">
              <header class="apply-all__field-header">
                <span class="apply-all__field-title">Force apply</span>
                <span class="apply-all__field-hint">
                  Override projection failures for the whole batch.
                </span>
              </header>
              <label class="apply-all__checkbox">
                <input
                  type="checkbox"
                  data-apply-all-field="force_apply"
                  checked={state.snapshot.input.forceApply}
                  onchange={(e) =>
                    state.setInput({ forceApply: (e.target as HTMLInputElement).checked })}
                />
                <span>Force apply the batch</span>
              </label>
              {#if state.snapshot.input.forceApply}
                <label class="apply-all__label" for="apply-all-force-reason"
                  >Reason (recorded in the force-apply audit)</label
                >
                <textarea
                  id="apply-all-force-reason"
                  data-apply-all-field="force_reason"
                  class="apply-all__textarea"
                  rows="2"
                  value={state.snapshot.input.forceReason}
                  oninput={(e) =>
                    state.setInput({ forceReason: (e.target as HTMLTextAreaElement).value })}
                  placeholder="Why is a force apply necessary for the batch?"
                ></textarea>
              {/if}
            </div>
          {/if}
        </fieldset>
      {/if}
    </form>

    <footer class="apply-all__footer">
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
            Applying batch…
          {:else}
            Apply {migrations.length} migration{migrations.length === 1 ? "" : "s"}
          {/if}
        </button>
      {/if}
    </footer>
  </div>
</div>

<style>
  .apply-all-backdrop {
    position: fixed;
    inset: 0;
    background: color-mix(in oklab, black 42%, transparent);
    backdrop-filter: blur(3px);
    z-index: var(--z-modal);
    display: grid;
    place-items: end;
    padding: 1.25rem;
  }

  .apply-all {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl, 14px);
    box-shadow: var(--shadow-xl, 0 20px 40px -20px rgba(0, 0, 0, 0.35));
    width: min(640px, calc(100dvw - 2.5rem));
    max-height: calc(100dvh - 2.5rem);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    animation: apply-all-in 180ms cubic-bezier(0.2, 0.9, 0.3, 1);
    transform-origin: bottom right;
  }

  @keyframes apply-all-in {
    from {
      opacity: 0;
      transform: translateY(6px) scale(0.98);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  .apply-all__header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 1rem 1.125rem 0.75rem;
    border-bottom: 1px solid var(--border);
  }

  .apply-all__eyebrow {
    display: inline-block;
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--text-muted);
    margin-bottom: 0.125rem;
  }

  .apply-all__title {
    margin: 0;
    font-size: 1rem;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.01em;
  }

  .apply-all__subtitle {
    margin: 0.25rem 0 0;
    font-size: 0.75rem;
    color: var(--text-secondary);
    line-height: 1.45;
  }

  .apply-all__close {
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

  .apply-all__close:hover:not(:disabled) {
    background: var(--surface-subtle);
    color: var(--text-primary);
  }

  .apply-all__close:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .apply-all__body {
    padding: 1rem 1.125rem;
    overflow-y: auto;
    display: grid;
    gap: 0.875rem;
  }

  .apply-all__review {
    display: grid;
    gap: 0.5rem;
  }

  .apply-all__review-header {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
  }

  .apply-all__review-header h3 {
    margin: 0;
    font-size: 0.8125rem;
    color: var(--text-primary);
    font-weight: 700;
  }

  .apply-all__hint {
    font-size: 0.6875rem;
    color: var(--text-muted);
  }

  .apply-all__list {
    list-style: none;
    padding: 0;
    margin: 0;
    display: grid;
    gap: 0.25rem;
    max-height: 240px;
    overflow-y: auto;
    border: 1px solid var(--border);
    border-radius: var(--radius-md, 8px);
    background: var(--surface-subtle);
  }

  .apply-all__row {
    display: grid;
    grid-template-columns: auto 1fr auto;
    align-items: center;
    gap: 0.5rem;
    padding: 0.375rem 0.625rem;
    border-bottom: 1px solid var(--border);
    font-size: 0.8125rem;
  }

  .apply-all__row:last-child {
    border-bottom: none;
  }

  .apply-all__row-index {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    border-radius: 999px;
    background: var(--surface);
    border: 1px solid var(--border);
    color: var(--text-muted);
    font-size: 0.6875rem;
    font-weight: 700;
  }

  .apply-all__row-body {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .apply-all__row-label {
    color: var(--text-primary);
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .apply-all__row-version {
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    color: var(--text-muted);
  }

  .apply-all__row-badges {
    display: flex;
    gap: 0.25rem;
    flex-wrap: wrap;
    justify-content: flex-end;
  }

  .apply-all__badge {
    display: inline-flex;
    padding: 1px 6px;
    border-radius: 999px;
    background: var(--surface);
    border: 1px solid var(--border);
    font-size: 0.625rem;
    font-weight: 600;
    color: var(--text-muted);
    text-transform: capitalize;
  }

  .apply-all__badge--risk[data-risk="high"],
  .apply-all__badge--risk[data-risk="critical"] {
    color: var(--error);
    border-color: color-mix(in oklab, var(--error) 45%, transparent);
    background: color-mix(in oklab, var(--error) 8%, var(--surface));
  }

  .apply-all__badge--risk[data-risk="elevated"] {
    color: var(--warning);
    border-color: color-mix(in oklab, var(--warning) 45%, transparent);
  }

  .apply-all__badge--conflict {
    color: var(--warning);
    border-color: color-mix(in oklab, var(--warning) 45%, transparent);
  }

  .apply-all__fields {
    display: grid;
    gap: 0.75rem;
    border: none;
    padding: 0;
    margin: 0;
  }

  .apply-all__field {
    display: grid;
    gap: 0.375rem;
    padding: 0.625rem 0.75rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-md, 8px);
    background: var(--surface);
  }

  .apply-all__field--danger {
    border-color: color-mix(in oklab, var(--error) 40%, var(--border));
    background: color-mix(in oklab, var(--error) 4%, var(--surface));
  }

  .apply-all__field-header {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .apply-all__field-title {
    font-size: 0.75rem;
    font-weight: 700;
    color: var(--text-primary);
  }

  .apply-all__field-hint {
    font-size: 0.6875rem;
    color: var(--text-muted);
  }

  .apply-all__label {
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--text-secondary);
  }

  .apply-all__checkbox {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.8125rem;
    color: var(--text-primary);
    cursor: pointer;
  }

  .apply-all__input,
  .apply-all__textarea {
    width: 100%;
    padding: 0.4375rem 0.625rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-md, 6px);
    background: var(--surface);
    color: var(--text-primary);
    font-family: var(--font-sans);
    font-size: 0.8125rem;
  }

  .apply-all__textarea {
    resize: vertical;
    min-height: 3.5rem;
  }

  .apply-all__input:focus,
  .apply-all__textarea:focus {
    outline: 2px solid var(--brand);
    outline-offset: 1px;
    border-color: var(--brand);
  }

  .apply-all__backup-picked {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    font-size: 0.8125rem;
  }

  .apply-all__backup-picked code {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--text-secondary);
  }

  .apply-all__link {
    background: none;
    border: none;
    color: var(--brand);
    padding: 0;
    font-size: 0.75rem;
    text-decoration: underline;
    cursor: pointer;
  }

  .apply-all__success,
  .apply-all__error {
    padding: 0.75rem 0.875rem;
    border-radius: var(--radius-md, 8px);
    border: 1px solid var(--border);
  }

  .apply-all__success {
    background: color-mix(in oklab, var(--success) 6%, var(--surface));
    border-color: color-mix(in oklab, var(--success) 40%, transparent);
  }

  .apply-all__success h3 {
    margin: 0 0 0.25rem;
    font-size: 0.875rem;
    color: var(--success);
  }

  .apply-all__error {
    background: color-mix(in oklab, var(--error) 6%, var(--surface));
    border-color: color-mix(in oklab, var(--error) 40%, transparent);
  }

  .apply-all__error h3 {
    margin: 0 0 0.25rem;
    font-size: 0.875rem;
    color: var(--error);
  }

  .apply-all__error p,
  .apply-all__success p {
    margin: 0;
    font-size: 0.8125rem;
    color: var(--text-secondary);
    line-height: 1.45;
  }

  .apply-all__request-id code {
    font-family: var(--font-mono);
    font-size: 0.6875rem;
  }

  .apply-all__footer {
    padding: 0.75rem 1.125rem;
    border-top: 1px solid var(--border);
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
