<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import { goto } from "$app/navigation";
  import { page } from "$app/stores";
  import { createCalyphantApi, type MigrationResponse } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { toast } from "$lib/stores/toast.svelte";
  import { createMigrationTimelineState } from "$lib/stores/migrations/timeline.svelte";
  import { createMigrationDetailState } from "$lib/stores/migrations/detail.svelte";
  import {
    createMigrationApplyFlowState,
    type MigrationApplyFlowAction,
  } from "$lib/stores/migrations/apply-flow.svelte";
  import { createMigrationSeriesState } from "$lib/stores/migrations/series.svelte";
  import { createMigrationApprovalState } from "$lib/stores/migrations/approval.svelte";
  import MigrationApplyBlockerPanel from "$lib/components/migrations/MigrationApplyBlockerPanel.svelte";
  import MigrationBadges from "$lib/components/migrations/MigrationBadges.svelte";
  import MigrationConfirmModals from "$lib/components/migrations/MigrationConfirmModals.svelte";
  import MigrationDetailPanel from "$lib/components/migrations/MigrationDetailPanel.svelte";
  import MigrationSaveChangeModal from "$lib/components/migrations/MigrationSaveChangeModal.svelte";
  import MigrationSeriesSelector from "$lib/components/migrations/MigrationSeriesSelector.svelte";
  import MigrationValidationPanel from "$lib/components/migrations/MigrationValidationPanel.svelte";
  import MigrationApprovalWidget from "$lib/components/migrations/MigrationApprovalWidget.svelte";
  import MigrationConflictPanel from "$lib/components/migrations/MigrationConflictPanel.svelte";

  const api = createCalyphantApi({ getAccessToken: () => readAccessToken() });
  const workspaceSlug =
    ($page.data.workspaceSlug as string) ?? ($page.params.workspaceSlug as string);
  const connectionId = ($page.data.connectionId as string) ?? ($page.params.connectionId as string);
  const connection = $derived($page.data.connection);
  const isReadOnly = $derived(connection?.capabilities?.privileges?.is_read_only === true);
  const role = $derived(
    ($page.data.user?.role as string | undefined) ??
      ($page.data.user?.workspace_role as string | undefined)
  );
  const canMutate = $derived(!isReadOnly && role !== "viewer" && role !== "guest");
  const tableParam = $derived($page.url.searchParams.get("table_name") ?? undefined);

  const context = {
    workspaceSlug,
    connectionId,
    api: api.engine.migrations,
    getToken: () => readAccessToken(),
  };
  const timeline = createMigrationTimelineState(context);
  const detail = createMigrationDetailState(context);
  const series = createMigrationSeriesState(context);
  const approval = createMigrationApprovalState(context);
  const applyFlow = createMigrationApplyFlowState(context, async () => {
    await timeline.refresh();
    if (detail.migrationId) await detail.refresh();
    await timeline.loadApplyStatus();
    await timeline.loadConflicts();
  });

  let appliedFilter = $state("all");
  let branchFilter = $state("");
  let tableFilter = $state("");
  let manualSql = $state("");
  let manualDownSql = $state("");
  let manualValid = $state(false);
  let saveModalOpen = $state(false);
  let confirmOpen = $state(false);
  let confirmAction = $state<MigrationApplyFlowAction>("apply");
  let confirmMigrationId = $state<string | null>(null);
  let selectedForPanel = $state<string | null>(null);

  const migrations = $derived(timeline.list.data ?? []);
  const pendingCount = $derived(migrations.filter((m) => !m.applied).length);
  const tableScoped = $derived(Boolean(tableParam || tableFilter));
  const disabledReason = $derived(
    isReadOnly
      ? "This connection is read-only."
      : !canMutate
        ? "You need an editor role to mutate migrations."
        : null
  );

  function loadFilters() {
    const filters: Record<string, string | boolean | number | undefined> = { limit: 100 };
    if (appliedFilter === "applied") filters.applied = true;
    if (appliedFilter === "pending") filters.applied = false;
    if (tableFilter || tableParam) filters.table_name = tableFilter || tableParam;
    void branchFilter;
    return timeline.load(filters);
  }

  async function bootstrap() {
    tableFilter = tableParam ?? "";
    await Promise.all([
      loadFilters(),
      timeline.loadConflicts(),
      timeline.loadApplyStatus(),
      series.load(),
    ]);
    timeline.startApplyStatusPolling();
  }

  onMount(() => void bootstrap());
  onDestroy(() => {
    timeline.dispose();
    detail.dispose();
    applyFlow.dispose();
    series.dispose();
    approval.dispose();
  });

  async function selectMigration(migration: MigrationResponse) {
    selectedForPanel = migration.id;
    timeline.selectedMigrationId = migration.id;
    await detail.load(migration.id);
    await Promise.all([approval.loadStatus(migration.id), approval.loadComments(migration.id)]);
  }

  async function exportMigration(migration: MigrationResponse) {
    await selectMigration(migration);
    await detail.exportSql();
    if (detail.exported.data) toast.success("Export ready", detail.exported.data.filename);
  }

  function openConfirm(action: MigrationApplyFlowAction, migrationId: string | null = null) {
    confirmAction = action;
    confirmMigrationId = migrationId;
    confirmOpen = true;
  }

  async function runConfirmed() {
    if (disabledReason) return;
    if (confirmAction === "apply" && confirmMigrationId) await applyFlow.apply(confirmMigrationId);
    if (confirmAction === "rollback" && confirmMigrationId)
      await applyFlow.rollback(confirmMigrationId);
    if (confirmAction === "delete" && confirmMigrationId)
      await applyFlow.deleteMigration(confirmMigrationId);
    if (confirmAction === "apply-all") await applyFlow.applyAll();
    confirmOpen = false;
  }

  async function createManualFromInline() {
    if (!manualValid || !manualSql.trim() || disabledReason) return;
    saveModalOpen = true;
  }

  async function afterManualCreated(migration: MigrationResponse) {
    saveModalOpen = false;
    manualSql = "";
    manualDownSql = "";
    manualValid = false;
    await timeline.refresh();
    await selectMigration(migration);
  }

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
    await Promise.all([loadFilters(), timeline.loadConflicts(), timeline.loadApplyStatus()]);
    if (detail.migrationId) await detail.refresh();
  }
</script>

<svelte:head><title>Migrations — {connection?.name ?? "Connection"}</title></svelte:head>

<div class="mig-shell">
  <section class="hero">
    <div>
      <p class="kicker">Migration control room</p>
      <h1>Ship schema changes with a paper trail.</h1>
      <p>
        Review lineage, validate SQL, apply safely, and inspect backend-declared blockers without
        leaving this route.
      </p>
    </div>
    <div class="hero-stats">
      <span><strong>{migrations.length}</strong> loaded</span><span
        ><strong>{pendingCount}</strong> pending</span
      ><span><strong>{timeline.conflicts.data?.conflicted_count ?? 0}</strong> conflicts</span>
    </div>
  </section>

  {#if isReadOnly}<div class="gate" role="alert">
      Read-only connection. Migration mutations are disabled, but history and exports remain
      available.
    </div>{/if}
  {#if timeline.applyStatus.data?.applying}<div class="gate gate--lock" role="status">
      Apply lock held by {timeline.applyStatus.data.user_id ?? "another user"} for migration {timeline
        .applyStatus.data.migration_version ?? timeline.applyStatus.data.migration_id}.
    </div>{/if}
  <MigrationApplyBlockerPanel
    blocker={applyFlow.blocker ?? timeline.blocker}
    onAction={handleBlockerAction}
  />

  <section class="toolbar" aria-label="Migration filters">
    <label
      >State<select bind:value={appliedFilter} onchange={loadFilters}
        ><option value="all">All</option><option value="pending">Pending</option><option
          value="applied">Applied</option
        ></select
      ></label
    >
    <label
      >Branch<input
        bind:value={branchFilter}
        placeholder="Series filter"
        oninput={loadFilters}
      /></label
    >
    <label
      >Table<input bind:value={tableFilter} placeholder="table_name" oninput={loadFilters} /></label
    >
    <button
      type="button"
      onclick={() =>
        void Promise.all([loadFilters(), timeline.loadConflicts(), timeline.loadApplyStatus()])}
      >Refresh</button
    >
    <button
      type="button"
      onclick={() => openConfirm("apply-all")}
      disabled={Boolean(disabledReason) || pendingCount === 0 || applyFlow.pendingAction !== null}
      >Apply all</button
    >
  </section>

  <div class="content-grid">
    <section class="timeline-card" aria-labelledby="timeline-title">
      <h2 id="timeline-title">Timeline</h2>
      {#if timeline.list.status === "loading"}<p class="state">
          Loading migrations…
        </p>{:else if timeline.list.status === "error"}<p class="state state--error" role="alert">
          {timeline.list.error?.recovery.message}
        </p>{:else if timeline.list.status === "empty"}<p class="state">
          {tableScoped
            ? "No migrations touch this table yet."
            : timeline.emptyReason === "filtered"
              ? "No migrations match these filters."
              : "No migrations have been created yet."}
        </p>{:else}
        <table>
          <thead
            ><tr><th>Version</th><th>Status</th><th>Source</th><th>Risk</th><th>Actions</th></tr
            ></thead
          ><tbody
            >{#each migrations as migration (migration.id)}<tr
                class:active={selectedForPanel === migration.id}
                ><td
                  ><button type="button" class="link" onclick={() => selectMigration(migration)}
                    >{migration.version}<span>{migration.label}</span></button
                  ></td
                ><td
                  ><MigrationBadges
                    kind="status"
                    label="Status"
                    value={migration.derived_status ?? migration.status}
                  /></td
                ><td>{migration.generated_by ?? "manual"}</td><td
                  ><MigrationBadges
                    kind="risk"
                    label="Risk"
                    value={migration.risk_level ?? "normal"}
                  /></td
                ><td class="actions"
                  ><a href="/w/{workspaceSlug}/connections/{connectionId}/migrations/{migration.id}"
                    >Open</a
                  ><button type="button" onclick={() => exportMigration(migration)}>Export</button
                  ><button
                    type="button"
                    onclick={() => openConfirm("apply", migration.id)}
                    disabled={Boolean(disabledReason) || migration.applied}>Apply</button
                  ><button
                    type="button"
                    onclick={() => openConfirm("rollback", migration.id)}
                    disabled={Boolean(disabledReason) || !migration.applied}>Rollback</button
                  ><button
                    type="button"
                    onclick={() => openConfirm("delete", migration.id)}
                    disabled={Boolean(disabledReason)}>Delete</button
                  ></td
                ></tr
              >{/each}</tbody
          >
        </table>
      {/if}
    </section>

    <aside class="side-stack">
      <section class="manual-card" aria-labelledby="manual-title">
        <h2 id="manual-title">Author migration</h2>
        <textarea bind:value={manualSql} placeholder="-- backend validates this SQL before create"
        ></textarea><textarea bind:value={manualDownSql} placeholder="-- optional rollback SQL"
        ></textarea><MigrationValidationPanel
          api={api.engine.migrations}
          {connectionId}
          sql={manualSql}
          token={readAccessToken()}
          onValidated={(valid) => (manualValid = valid)}
        /><MigrationSeriesSelector state={series} /><button
          type="button"
          onclick={createManualFromInline}
          disabled={Boolean(disabledReason) || !manualValid || !manualSql.trim()}
          >Create manual migration</button
        >
      </section>
      <section class="conflict-card">
        <h2>Conflict summary</h2>
        {#if timeline.conflicts.status === "loading"}<p>
            Loading conflicts…
          </p>{:else if timeline.conflicts.status === "error"}<p role="alert">
            {timeline.conflicts.error?.recovery.message}
          </p>{:else}<p>{timeline.conflicts.data?.summary ?? "No conflicts reported."}</p>
          <p>
            {timeline.conflicts.data?.pending_count ?? 0} pending · {timeline.conflicts.data
              ?.conflicted_count ?? 0} conflicted
          </p>{/if}
      </section>
      <MigrationDetailPanel state={detail} />
      {#if selectedForPanel}
        <MigrationApprovalWidget
          state={approval}
          migrationId={selectedForPanel}
          reviewerDisabledReason={disabledReason}
        />
        <MigrationConflictPanel
          state={detail}
          migrationId={selectedForPanel}
          conflicts={timeline.conflicts.data?.conflicts ?? []}
          canResolve={!disabledReason}
        />
      {/if}
    </aside>
  </div>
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
<MigrationSaveChangeModal
  open={saveModalOpen}
  api={api.engine.migrations}
  {connectionId}
  sql={manualSql}
  downSql={manualDownSql || null}
  generatedBy="manual"
  token={readAccessToken()}
  onClose={() => (saveModalOpen = false)}
  onCreated={afterManualCreated}
/>

<style>
  .mig-shell {
    --ink: #10151f;
    --brass: #b88746;
    --blue: #0f3b57;
    display: grid;
    gap: 1rem;
    padding: 1rem;
    color: var(--ink);
  }
  .hero {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 1rem;
    padding: 1.25rem;
    border-radius: 1.25rem;
    background: linear-gradient(135deg, #f8f2e8, #eaf4f6);
    border: 1px solid #d8c8af;
    box-shadow: 0 20px 60px rgba(15, 59, 87, 0.12);
  }
  .kicker {
    margin: 0 0 0.3rem;
    color: var(--brass);
    text-transform: uppercase;
    letter-spacing: 0.12em;
    font-weight: 800;
    font-size: 0.75rem;
  }
  h1,
  h2,
  p {
    margin: 0;
  }
  h1 {
    font-family: Georgia, serif;
    font-size: clamp(1.8rem, 4vw, 3.2rem);
    line-height: 0.95;
  }
  .hero p {
    max-width: 52rem;
    color: #52606d;
  }
  .hero-stats {
    display: grid;
    gap: 0.5rem;
  }
  .hero-stats span {
    background: #fffaf2;
    border: 1px solid #e6d6bf;
    border-radius: 1rem;
    padding: 0.75rem;
    min-width: 8rem;
  }
  .hero-stats strong {
    display: block;
    font-size: 1.5rem;
    color: var(--blue);
  }
  .gate {
    border: 1px solid #d8a23d;
    background: #fff8e7;
    border-radius: 1rem;
    padding: 0.8rem;
  }
  .gate--lock {
    background: #eef6ff;
    border-color: #9bc2db;
  }
  .toolbar {
    display: flex;
    flex-wrap: wrap;
    gap: 0.75rem;
    align-items: end;
    background: #fff;
    border: 1px solid #e5e7eb;
    border-radius: 1rem;
    padding: 0.85rem;
  }
  .toolbar label {
    display: grid;
    gap: 0.25rem;
    font-weight: 700;
    font-size: 0.8rem;
  }
  select,
  input,
  textarea,
  button {
    border: 1px solid #cbd5e1;
    border-radius: 0.7rem;
    padding: 0.55rem 0.7rem;
    background: white;
  }
  button:not(:disabled) {
    cursor: pointer;
  }
  button:disabled {
    opacity: 0.55;
  }
  .content-grid {
    display: grid;
    grid-template-columns: minmax(0, 1.35fr) minmax(22rem, 0.65fr);
    gap: 1rem;
  }
  .timeline-card,
  .manual-card,
  .conflict-card,
  .side-stack :global(.detail) {
    background: white;
    border: 1px solid #e5e7eb;
    border-radius: 1rem;
    padding: 1rem;
  }
  .side-stack {
    display: grid;
    gap: 1rem;
    align-content: start;
  }
  table {
    width: 100%;
    border-collapse: collapse;
  }
  th,
  td {
    padding: 0.7rem;
    border-bottom: 1px solid #edf0f4;
    text-align: left;
    vertical-align: top;
  }
  tr.active {
    background: #f8fbff;
  }
  .link {
    border: 0;
    background: transparent;
    padding: 0;
    text-align: left;
    font-weight: 800;
  }
  .link span {
    display: block;
    font-weight: 500;
    color: #64748b;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }
  .actions a {
    border: 1px solid #cbd5e1;
    border-radius: 0.7rem;
    padding: 0.55rem 0.7rem;
    text-decoration: none;
    color: inherit;
  }
  .manual-card {
    display: grid;
    gap: 0.75rem;
  }
  .manual-card textarea {
    min-height: 7rem;
    font-family: var(--font-mono, monospace);
  }
  .state {
    padding: 2rem;
    text-align: center;
    color: #64748b;
  }
  .state--error {
    color: #b91c1c;
  }
  @media (max-width: 900px) {
    .hero,
    .content-grid {
      grid-template-columns: 1fr;
    }
    .hero-stats {
      grid-template-columns: repeat(3, 1fr);
    }
  }
</style>
