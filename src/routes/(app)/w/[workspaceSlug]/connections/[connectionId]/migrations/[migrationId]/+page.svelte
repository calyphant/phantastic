<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import { goto } from "$app/navigation";
  import { page } from "$app/stores";
  import { createCalyphantApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { createMigrationDetailState } from "$lib/stores/migrations/detail.svelte";
  import { createMigrationTimelineState } from "$lib/stores/migrations/timeline.svelte";
  import {
    createMigrationApplyFlowState,
    type MigrationApplyFlowAction,
  } from "$lib/stores/migrations/apply-flow.svelte";
  import MigrationApplyBlockerPanel from "$lib/components/migrations/MigrationApplyBlockerPanel.svelte";
  import MigrationBadges from "$lib/components/migrations/MigrationBadges.svelte";
  import MigrationConfirmModals from "$lib/components/migrations/MigrationConfirmModals.svelte";
  import { createMigrationApprovalState } from "$lib/stores/migrations/approval.svelte";
  import MigrationDetailPanel from "$lib/components/migrations/MigrationDetailPanel.svelte";
  import MigrationApprovalWidget from "$lib/components/migrations/MigrationApprovalWidget.svelte";
  import MigrationConflictPanel from "$lib/components/migrations/MigrationConflictPanel.svelte";

  const api = createCalyphantApi({ getAccessToken: () => readAccessToken() });
  const workspaceSlug =
    ($page.data.workspaceSlug as string) ?? ($page.params.workspaceSlug as string);
  const connectionId = ($page.data.connectionId as string) ?? ($page.params.connectionId as string);
  const migrationId = $derived($page.params.migrationId as string);
  const connection = $derived($page.data.connection);
  const isReadOnly = $derived(connection?.capabilities?.privileges?.is_read_only === true);
  const context = {
    workspaceSlug,
    connectionId,
    api: api.engine.migrations,
    getToken: () => readAccessToken(),
  };
  const detail = createMigrationDetailState(context);
  const timeline = createMigrationTimelineState(context);
  const approval = createMigrationApprovalState(context);
  const applyFlow = createMigrationApplyFlowState(context, async () => {
    await detail.refresh();
    await timeline.loadApplyStatus();
  });
  let confirmOpen = $state(false);
  let confirmAction = $state<MigrationApplyFlowAction>("apply");
  const disabledReason = $derived(isReadOnly ? "This connection is read-only." : null);
  const migration = $derived(detail.detail.data);

  onMount(async () => {
    await Promise.all([
      detail.load(migrationId),
      timeline.loadApplyStatus(),
      timeline.loadConflicts(),
      approval.loadStatus(migrationId),
      approval.loadComments(migrationId),
    ]);
    approval.startStatusPolling(migrationId);
    timeline.startApplyStatusPolling();
  });
  onDestroy(() => {
    detail.dispose();
    timeline.dispose();
    applyFlow.dispose();
    approval.dispose();
  });

  async function handleBlockerAction(action: string) {
    if (action === "request_approval") {
      await goto(`/w/${workspaceSlug}/connections/${connectionId}/migrations/approvals`);
      return;
    }
    if (action === "resolve_conflicts") {
      detail.selectedTab = "conflicts";
      return;
    }
    if (action === "open_apply_window" || action === "edit_policy") {
      await goto(`/w/${workspaceSlug}/connections/${connectionId}/settings/migrations`);
      return;
    }
    await Promise.all([detail.refresh(), timeline.loadApplyStatus(), timeline.loadConflicts()]);
  }

  function openConfirm(action: MigrationApplyFlowAction) {
    confirmAction = action;
    confirmOpen = true;
  }
  async function runConfirmed() {
    if (disabledReason) return;
    if (confirmAction === "apply") await applyFlow.apply(migrationId);
    if (confirmAction === "rollback") await applyFlow.rollback(migrationId);
    if (confirmAction === "delete") {
      await applyFlow.deleteMigration(migrationId);
      await goto(`/w/${workspaceSlug}/connections/${connectionId}/migrations`);
      return;
    }
    confirmOpen = false;
  }
</script>

<svelte:head
  ><title>{migration?.label ?? "Migration detail"} — {connection?.name ?? "Connection"}</title
  ></svelte:head
>

<div class="detail-route">
  <a class="back" href="/w/{workspaceSlug}/connections/{connectionId}/migrations"
    >← Back to migrations</a
  >
  {#if timeline.applyStatus.data?.applying}<div class="lock" role="status">
      Apply lock active for {timeline.applyStatus.data.migration_version ??
        timeline.applyStatus.data.migration_id}.
    </div>{/if}
  <MigrationApplyBlockerPanel blocker={applyFlow.blocker} onAction={handleBlockerAction} />
  {#if detail.notFound}<div class="not-found" role="alert">
      Migration not found. Return to the timeline and refresh.
    </div>{/if}
  {#if migration}<section class="action-bar" aria-label="Migration actions">
      <MigrationBadges
        kind="status"
        label="Status"
        value={migration.derived_status ?? migration.status}
      /><button
        type="button"
        onclick={() => detail.exportSql()}
        disabled={detail.exported.status === "loading"}
        >{detail.exported.status === "loading" ? "Exporting…" : "Export"}</button
      ><button
        type="button"
        onclick={() => openConfirm("apply")}
        disabled={Boolean(disabledReason) || migration.applied}>Apply</button
      ><button
        type="button"
        onclick={() => openConfirm("rollback")}
        disabled={Boolean(disabledReason) || !migration.applied}>Rollback</button
      ><button
        type="button"
        onclick={() => openConfirm("delete")}
        disabled={Boolean(disabledReason)}>Delete</button
      >{#if disabledReason}<span role="alert">{disabledReason}</span>{/if}
    </section>{/if}
  <MigrationDetailPanel state={detail} />
  {#if migration}
    <MigrationApprovalWidget
      state={approval}
      {migrationId}
      reviewerDisabledReason={disabledReason}
    />
    <MigrationConflictPanel
      state={detail}
      {migrationId}
      conflicts={timeline.conflicts.data?.conflicts ?? []}
      canResolve={!disabledReason}
    />
  {/if}
</div>

<MigrationConfirmModals
  open={confirmOpen}
  action={confirmAction}
  pending={applyFlow.pendingAction !== null}
  {disabledReason}
  blocker={applyFlow.blocker}
  backupId={applyFlow.backupId}
  forceReason={applyFlow.forceReason}
  onBackupChange={(v) => (applyFlow.backupId = v)}
  onForceReasonChange={(v) => (applyFlow.forceReason = v)}
  onConfirm={runConfirmed}
  onCancel={() => (confirmOpen = false)}
  onBlockerAction={handleBlockerAction}
/>

<style>
  .detail-route {
    display: grid;
    gap: 1rem;
    padding: 1rem;
    max-width: 1100px;
    margin: 0 auto;
  }
  .back {
    width: max-content;
    text-decoration: none;
    color: #0f3b57;
    font-weight: 800;
  }
  .lock,
  .action-bar {
    border: 1px solid #dbeafe;
    background: #eff6ff;
    border-radius: 1rem;
    padding: 0.85rem;
  }
  .action-bar {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
    background: white;
    border-color: #e5e7eb;
  }
  button {
    border: 1px solid #cbd5e1;
    border-radius: 0.7rem;
    background: white;
    padding: 0.55rem 0.75rem;
  }
  button:disabled {
    opacity: 0.55;
  }
</style>
