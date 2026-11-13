<script lang="ts">
  import type { ApiFailure, MigrationApplyLeaseState, MigrationConflict } from "#lib/api/types.ts";
  import type { MigrationRecoveryKey } from "#lib/stores/migrations/failure-recovery.ts";
  import {
    selectApplyBlockerBranch,
    type ApplyBlockerBranch,
    type ApplyBlockerContext,
    type ApplyResubmitField,
  } from "#lib/stores/migrations/apply-blocker-panel-branches.ts";

  interface Props {
    failureType: MigrationRecoveryKey;
    failure?: ApiFailure | null;
    applyLeaseState?: MigrationApplyLeaseState | null;
    approvalStatus?: string | null;
    requiresConfirmation?: boolean;
    forceApplyAllowed?: boolean;
    environmentRequiresApproval?: boolean;
    environmentRequiresBackup?: boolean;
    viewerIsAdmin?: boolean;
    /** Deep-link href for admins on `outside_apply_window`. Panel does not build routes itself. */
    governanceSettingsHref?: string | null;
    /** Deep-link href for `parent_not_applied`, when the caller knows where the parent lives. */
    parentMigrationHref?: string | null;
    /**
     * Remediation dispatch. Panel emits a branch id + the resubmit fields the caller modal
     * should focus/pre-fill on its next submit. The panel never mutates the request itself
     * — the modal owns the payload (§ 4.2.4 "returns control to the modal that opened it").
     */
    onRemediate?: (input: {
      branch: ApplyBlockerBranch["id"];
      resubmitFields: readonly ApplyResubmitField[];
    }) => void;
    onRefreshApplyStatus?: () => void;
    onOpenConflicts?: () => void;
    onOpenApprovals?: () => void;
    onReconnect?: () => void;
    onAuthRefresh?: () => void;
  }

  let {
    failureType,
    failure = null,
    applyLeaseState = null,
    approvalStatus = null,
    requiresConfirmation = false,
    forceApplyAllowed = false,
    environmentRequiresApproval = false,
    environmentRequiresBackup = false,
    viewerIsAdmin = false,
    governanceSettingsHref = null,
    parentMigrationHref = null,
    onRemediate,
    onRefreshApplyStatus,
    onOpenConflicts,
    onOpenApprovals,
    onReconnect,
    onAuthRefresh,
  }: Props = $props();

  const context = $derived<ApplyBlockerContext>({
    failureType,
    failure,
    applyLeaseState,
    approvalStatus,
    requiresConfirmation,
    forceApplyAllowed,
    environmentRequiresApproval,
    environmentRequiresBackup,
    viewerIsAdmin,
  });

  const branch = $derived(selectApplyBlockerBranch(context));

  // Surface `detail.next_actions` from the domain error envelope. The doc
  // requires this for apply-all's 409 blockers ("show the blocking reason
  // and resolution actions from `detail.next_actions`"); the single-apply
  // route ships the same shape so we render it uniformly.
  const nextActions = $derived(extractNextActions(failure));

  function emitRemediate(): void {
    onRemediate?.({ branch: branch.id, resubmitFields: branch.resubmitFields });
  }

  function conflictKey(conflict: MigrationConflict): string {
    return `${conflict.migration_id}:${conflict.code}`;
  }

  function extractNextActions(f: ApiFailure | null): string[] {
    const detail = f?.error.detail;
    if (!detail || typeof detail !== "object" || Array.isArray(detail)) return [];
    const raw = (detail as { next_actions?: unknown }).next_actions;
    if (!Array.isArray(raw)) return [];
    return raw.filter((entry): entry is string => typeof entry === "string" && entry.length > 0);
  }
</script>

<section
  class="apply-blocker apply-blocker--{branch.id}"
  aria-label="Apply blocker"
  data-branch={branch.id}
  data-failure-type={branch.failureType}
>
  <header class="apply-blocker__header">
    <span class="apply-blocker__chip">Apply blocked</span>
    <h3 class="apply-blocker__title">{branch.descriptor.uiElement}</h3>
    <p class="apply-blocker__hint">{branch.descriptor.hint}</p>
    {#if branch.detail.message}
      <p class="apply-blocker__message">{branch.detail.message}</p>
    {/if}
  </header>

  <div class="apply-blocker__body">
    {#if branch.id === "apply_lock_contention"}
      <div class="apply-blocker__lock">
        {#if applyLeaseState?.holder_id}
          <p>
            Held by <code>{applyLeaseState.holder_id}</code>
            {#if applyLeaseState.operation}
              running <code>{applyLeaseState.operation}</code>
            {/if}
            {#if applyLeaseState.expires_at}
              until <time datetime={String(applyLeaseState.expires_at)}
                >{applyLeaseState.expires_at}</time
              >
            {/if}
          </p>
        {:else}
          <p>Another operation is holding the apply lock. Polling until it clears.</p>
        {/if}
        <button type="button" class="btn btn-secondary btn-sm" onclick={() => onRefreshApplyStatus?.()}>Refresh lock status</button>
      </div>
    {:else if branch.id === "insufficient_privileges"}
      <div class="apply-blocker__privileges">
        {#if branch.detail.missingPrivileges.length > 0}
          <p>Missing database privileges:</p>
          <ul>
            {#each branch.detail.missingPrivileges as privilege (privilege)}
              <li><code>{privilege}</code></li>
            {/each}
          </ul>
        {:else}
          <p>The connected database role is missing privileges required to apply this migration.</p>
        {/if}
        <button type="button" class="btn btn-secondary btn-sm" onclick={() => onReconnect?.()}>Reconnect with a stronger role</button
        >
      </div>
    {:else if branch.id === "unresolved_conflicts"}
      <div class="apply-blocker__conflicts">
        {#if branch.detail.conflicts.length > 0}
          <ul>
            {#each branch.detail.conflicts as conflict (conflictKey(conflict))}
              <li>
                <strong>{conflict.migration_label}</strong>
                <code>{conflict.code}</code>
                <span class="apply-blocker__severity">{conflict.severity}</span>
                <p>{conflict.message}</p>
              </li>
            {/each}
          </ul>
        {:else}
          <p>Resolve the outstanding conflicts before applying this migration.</p>
        {/if}
        <button type="button" class="btn btn-secondary btn-sm" onclick={() => onOpenConflicts?.()}>Open conflicts</button>
      </div>
    {:else if branch.id === "pending_predecessors"}
      <div class="apply-blocker__predecessors">
        {#if branch.detail.pendingPredecessorCount !== null}
          <p>
            {branch.detail.pendingPredecessorCount} predecessor migration{branch.detail
              .pendingPredecessorCount === 1
              ? ""
              : "s"} still pending.
          </p>
        {:else}
          <p>Earlier migrations in this series must be applied first.</p>
        {/if}
        <button type="button" class="btn btn-primary btn-sm" onclick={emitRemediate}>Apply all pending</button>
      </div>
    {:else if branch.id === "parent_not_applied"}
      <div class="apply-blocker__parent">
        {#if branch.detail.parentMigrationId}
          <p>
            Parent migration <code>{branch.detail.parentMigrationId}</code> has not been applied yet.
          </p>
        {:else}
          <p>The parent migration for this change has not been applied yet.</p>
        {/if}
        {#if parentMigrationHref}
          <a class="apply-blocker__link" href={parentMigrationHref}>Open parent migration</a>
        {/if}
      </div>
    {:else if branch.id === "outside_apply_window"}
      <div class="apply-blocker__window">
        {#if branch.detail.nextApplyWindow}
          <p>
            Next apply window opens <time datetime={branch.detail.nextApplyWindow}
              >{branch.detail.nextApplyWindow}</time
            >
            {#if branch.detail.applyWindowTimezone}
              ({branch.detail.applyWindowTimezone})
            {/if}
          </p>
        {:else}
          <p>Apply is outside the configured apply window for this connection.</p>
        {/if}
        {#if branch.offersGovernanceDeepLink && governanceSettingsHref}
          <a class="apply-blocker__link" href={governanceSettingsHref}>Edit apply windows</a>
        {:else if !viewerIsAdmin}
          <p class="apply-blocker__aside">Ask a workspace admin to update the apply window.</p>
        {/if}
      </div>
    {:else if branch.id === "confirmation_required"}
      <div class="apply-blocker__confirm">
        <p>Confirmation is required before this migration can be applied.</p>
        <button type="button" class="btn btn-primary btn-sm" onclick={emitRemediate}>Enter confirmation</button>
      </div>
    {:else if branch.id === "backup_required"}
      <div class="apply-blocker__backup">
        <p>Select a backup before applying this migration.</p>
        <button type="button" class="btn btn-primary btn-sm" onclick={emitRemediate}>Pick a backup</button>
      </div>
    {:else if branch.id === "projected_chain_validation_failed"}
      <div class="apply-blocker__projection">
        {#if branch.detail.projectionFailures.length > 0}
          <ul>
            {#each branch.detail.projectionFailures as failureText, index (`${index}-${failureText}`)}
              <li>{failureText}</li>
            {/each}
          </ul>
        {:else}
          <p>Projecting this migration onto the chain produced validation failures.</p>
        {/if}
        {#if forceApplyAllowed}
          <button type="button" class="btn btn-primary btn-sm" onclick={emitRemediate}>Force apply with reason</button>
        {:else}
          <p class="apply-blocker__aside">Force apply is not available for this migration.</p>
        {/if}
      </div>
    {:else if branch.id === "migration_safety_checks_required"}
      <div class="apply-blocker__safety">
        {#if branch.detail.requiredSafetyChecks.length > 0}
          <ul>
            {#each branch.detail.requiredSafetyChecks as check (check)}
              <li><label><input type="checkbox" name={check} />{check}</label></li>
            {/each}
          </ul>
        {:else}
          <p>Additional safety checks are required for this migration.</p>
        {/if}
        <button type="button" class="btn btn-primary btn-sm" onclick={emitRemediate}>Confirm safety checks</button>
      </div>
    {:else if branch.id === "expired_approval_request"}
      <div class="apply-blocker__approval">
        {#if branch.detail.approvalExpiresAt}
          <p>
            Approval request expired
            <time datetime={branch.detail.approvalExpiresAt}>{branch.detail.approvalExpiresAt}</time
            >.
          </p>
        {:else}
          <p>The approval request for this migration has expired.</p>
        {/if}
        <button type="button" class="btn btn-secondary btn-sm" onclick={() => onOpenApprovals?.()}>Request approval again</button>
      </div>
    {:else if branch.id === "connection_not_found"}
      <div class="apply-blocker__connection">
        <p>The connection this migration belongs to is no longer available.</p>
        <button type="button" class="btn btn-secondary btn-sm" onclick={() => onReconnect?.()}>Back to connections</button>
      </div>
    {:else if branch.id === "token_expired"}
      <div class="apply-blocker__auth">
        <p>Your session expired. Refresh authentication and retry.</p>
        <button type="button" class="btn btn-secondary btn-sm" onclick={() => onAuthRefresh?.()}>Refresh session</button>
      </div>
    {:else}
      <div class="apply-blocker__generic">
        <p>
          Unhandled apply blocker: <code>{branch.failureType}</code>.
          {#if branch.detail.requestId}
            Request id <code>{branch.detail.requestId}</code>.
          {/if}
        </p>
        <p class="apply-blocker__aside">
          Refresh the migration and try again. If the problem persists, share the request id with an
          admin.
        </p>
      </div>
    {/if}
  </div>

  {#if nextActions.length > 0}
    <div class="apply-blocker__next-actions" data-testid="apply-blocker-next-actions">
      <span class="apply-blocker__next-actions-label">Suggested next actions</span>
      <ul>
        {#each nextActions as action, index (`${index}-${action}`)}
          <li>{action}</li>
        {/each}
      </ul>
    </div>
  {/if}
</section>

<style>
  .apply-blocker {
    border: 1px solid var(--error-border, var(--border));
    border-radius: var(--radius-md, 10px);
    background: var(--error-subtle, var(--surface-subtle));
    color: var(--text-primary);
    display: grid;
    gap: 0.75rem;
    padding: 0.875rem 1rem;
  }

  .apply-blocker__header {
    display: grid;
    gap: 0.25rem;
  }

  .apply-blocker__chip {
    justify-self: start;
    border: 1px solid var(--error-border, var(--border));
    border-radius: 999px;
    padding: 0.125rem 0.5rem;
    color: var(--error, var(--text-primary));
    font-size: 0.6875rem;
    font-weight: 800;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .apply-blocker__title {
    margin: 0;
    font-size: 0.9375rem;
    font-weight: 800;
  }

  .apply-blocker__hint,
  .apply-blocker__message,
  .apply-blocker__aside {
    margin: 0;
    font-size: 0.8125rem;
    line-height: 1.5;
    color: var(--text-secondary);
  }

  .apply-blocker__aside {
    color: var(--text-muted);
  }

  .apply-blocker__body ul,
  .apply-blocker__next-actions ul {
    margin: 0.25rem 0;
    padding-left: 1.25rem;
    display: grid;
    gap: 0.25rem;
  }

  .apply-blocker__next-actions {
    display: grid;
    gap: 0.25rem;
    padding-top: 0.5rem;
    border-top: 1px dashed color-mix(in oklab, var(--border) 60%, transparent);
    font-size: 0.8125rem;
    color: var(--text-secondary);
  }

  .apply-blocker__next-actions-label {
    font-size: 0.6875rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--text-muted);
  }

  .apply-blocker__body button {
    margin-top: 0.5rem;
  }

  .apply-blocker__severity {
    margin-left: 0.25rem;
    padding: 0 0.375rem;
    border-radius: 999px;
    font-size: 0.6875rem;
    font-weight: 700;
    background: color-mix(in oklab, var(--warning-subtle) 60%, transparent);
    color: var(--warning);
  }

  .apply-blocker__link {
    color: var(--brand);
    text-decoration: underline;
  }
</style>
