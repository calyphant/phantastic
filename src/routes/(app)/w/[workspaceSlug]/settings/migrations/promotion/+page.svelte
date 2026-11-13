<script lang="ts">
  import { page } from "$app/state";
  import { onDestroy } from "svelte";
  import { SvelteMap } from "svelte/reactivity";
  import { createCalyphantApi } from "#lib/api/index.ts";
  import type {
    ApiFailure,
    ApiResult,
    ConnectionResponse,
    MigrationEnvironmentKind,
    MigrationEnvironmentResponse,
    MigrationPromotionApplyRequest,
    MigrationPromotionRunResponse,
  } from "#lib/api/types.ts";
  import { readAccessToken } from "#lib/utils/auth-cookies.ts";
  import BackLink from "#lib/components/ui/BackLink.svelte";
  import { createMigrationEventRefreshDispatcher } from "#lib/stores/migrations/event-refresh-dispatcher.svelte.ts";
  import {
    createMigrationPromotionState,
    createPromotionFetchersFromApi,
    type PromotionWizardStep,
  } from "#lib/stores/migrations/promotion-state.svelte.ts";
  import MigrationEnvironmentCreateModal from "#lib/components/migrations/MigrationEnvironmentCreateModal.svelte";
  import MigrationEnvironmentEditModal from "#lib/components/migrations/MigrationEnvironmentEditModal.svelte";
  import MigrationEnvironmentDeleteModal from "#lib/components/migrations/MigrationEnvironmentDeleteModal.svelte";
  import MigrationPromotionCreateModal from "#lib/components/migrations/MigrationPromotionCreateModal.svelte";
  import MigrationPromotionCancelModal from "#lib/components/migrations/MigrationPromotionCancelModal.svelte";
  import MigrationPromotionApplyConfirmationModal from "#lib/components/migrations/MigrationPromotionApplyConfirmationModal.svelte";
  import MigrationPromotionRunStatusPanel from "#lib/components/migrations/MigrationPromotionRunStatusPanel.svelte";
  import MigrationPromotionBundleViewerPanel from "#lib/components/migrations/MigrationPromotionBundleViewerPanel.svelte";

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });

  const workspace = $derived(page.data?.workspace as { id: string; slug: string } | undefined);
  const slug = $derived(page.params.workspaceSlug);
  const workspaceId = $derived(workspace?.id ?? "");

  // svelte-ignore state_referenced_locally
  const initialWorkspaceId = workspaceId;

  const dispatcher = createMigrationEventRefreshDispatcher();
  const promotionState = createMigrationPromotionState({
    workspaceId: initialWorkspaceId,
    fetchers: createPromotionFetchersFromApi(api.engine.migrations),
    eventDispatcher: dispatcher,
    // Env connection ids attach lazily as the active run adopts a source/target
    // pair (via replaceEventScope on setActiveRun) — the initial load has no
    // run so there is nothing to subscribe to yet.
    eventConnectionIds: [],
  });

  // Cross-domain read for wizard selectors and environment ↔ connection names.
  // The connections list is workspace-scoped and small; a single load is enough
  // for the hub. Tasks 39/40 will wire the selectors themselves — the load
  // sits here so both the environments panel and the wizard read the same map.
  let connections = $state<ConnectionResponse[]>([]);
  let connectionsLoading = $state(true);
  let connectionsError = $state<string | null>(null);

  async function loadConnections(): Promise<void> {
    connectionsLoading = true;
    connectionsError = null;
    const result = await api.engine.connections.list();
    if (result.ok) {
      connections = result.data.items ?? [];
    } else {
      connectionsError = result.error.error;
    }
    connectionsLoading = false;
  }
  void loadConnections();

  onDestroy(() => {
    promotionState.dispose();
    dispatcher.dispose();
  });

  const connectionsById = $derived.by(() => {
    const map = new SvelteMap<string, ConnectionResponse>();
    for (const c of connections) map.set(c.id, c);
    return map;
  });

  const environmentsList = $derived(
    promotionState.snapshot.environments.status === "loaded"
      ? promotionState.snapshot.environments.data
      : []
  );

  const activeRun = $derived(promotionState.snapshot.activeRun);
  const currentStep = $derived(promotionState.currentStep());

  function kindLabel(kind: MigrationEnvironmentKind): string {
    return kind.charAt(0).toUpperCase() + kind.slice(1);
  }

  function connectionLabel(connectionId: string): string {
    return connectionsById.get(connectionId)?.name ?? connectionId;
  }

  // Wizard steps ordered for the stepper. `terminal` is not a step the user
  // interacts with — it renders inline in the header instead.
  const WIZARD_STEPS: readonly PromotionWizardStep[] = [
    "create",
    "drift_check",
    "import",
    "apply",
  ] as const;

  const wizardStepLabels: Record<PromotionWizardStep, string> = {
    create: "Create run",
    drift_check: "Drift check",
    import: "Import",
    apply: "Apply",
    terminal: "Done",
  };

  function stepStatus(step: PromotionWizardStep): "pending" | "current" | "complete" {
    if (currentStep === "terminal") return "complete";
    const currentIdx = WIZARD_STEPS.indexOf(currentStep);
    const stepIdx = WIZARD_STEPS.indexOf(step);
    if (stepIdx < currentIdx) return "complete";
    if (stepIdx === currentIdx) return "current";
    return "pending";
  }

  const runPhaseLabels: Record<string, string> = {
    created: "Created",
    drift_checking: "Checking drift…",
    ready: "Ready to import",
    blocked: "Blocked by drift",
    importing: "Importing…",
    imported: "Ready to apply",
    applying: "Applying…",
    applied: "Applied",
    cancelled: "Cancelled",
    failed: "Failed",
  };

  function phaseLabel(status: string): string {
    return runPhaseLabels[status] ?? status;
  }

  function isTerminalRun(run: MigrationPromotionRunResponse | null): boolean {
    return run?.status === "applied" || run?.status === "cancelled" || run?.status === "failed";
  }

  // Wizard action buttons — thin wrappers around the state module.
  async function handleDriftCheck(): Promise<void> {
    await promotionState.driftCheck();
  }
  async function handleImport(): Promise<void> {
    await promotionState.importRun();
  }
  function handleApply(): void {
    applyConfirmModalOpen = true;
  }
  function handleResetWizard(): void {
    promotionState.setActiveRun(null);
    promotionState.clearBundle();
  }

  // `promotionState.applyRun` returns null when there is no active run —
  // shouldn't happen while the modal is open (it only renders when `activeRun`
  // is set) but the guard keeps the fetcher honest against a concurrent reset.
  const NO_ACTIVE_RUN_FAILURE: ApiFailure = {
    ok: false,
    error: { error: "no_active_run", detail: "No active promotion run to apply.", status: 0 },
    meta: { status: 0, headers: new Headers(), contentType: "" },
  };
  async function applyPromotionRunFetcher(
    body: MigrationPromotionApplyRequest
  ): Promise<ApiResult<unknown>> {
    const result = await promotionState.applyRun(body);
    return result ?? NO_ACTIVE_RUN_FAILURE;
  }

  const envMutationDisabled = $derived(promotionState.snapshot.environments.status === "loading");

  // ─── Modal state ────────────────────────────────────────────────────────
  let envCreateModalOpen = $state(false);
  let envEditModalTarget: MigrationEnvironmentResponse | null = $state(null);
  let envDeleteModalTarget: MigrationEnvironmentResponse | null = $state(null);
  let createRunModalOpen = $state(false);
  let cancelRunModalTarget: MigrationPromotionRunResponse | null = $state(null);
  let bundleViewerOpen = $state(false);
  let applyConfirmModalOpen = $state(false);

  function handleOpenBundle(): void {
    bundleViewerOpen = true;
    if (promotionState.snapshot.bundle.status === "idle") {
      promotionState.loadBundle();
    }
  }
  function handleCloseBundle(): void {
    bundleViewerOpen = false;
  }

  function handleEnvCreated(env: MigrationEnvironmentResponse): void {
    promotionState.replaceEnvironment(env);
    envCreateModalOpen = false;
  }

  function handleEnvEdited(env: MigrationEnvironmentResponse): void {
    promotionState.replaceEnvironment(env);
    envEditModalTarget = null;
  }

  function handleEnvNotFound(envId: string): void {
    // Peer removed the environment — drop it locally so the row disappears
    // when the user dismisses the modal.
    promotionState.removeEnvironment(envId);
  }

  function handleEnvDeleted(envId: string): void {
    promotionState.removeEnvironment(envId);
    envDeleteModalTarget = null;
  }

  function handleRunCreated(run: MigrationPromotionRunResponse): void {
    // createRun on the state module already adopts the returned run; the
    // modal's onSuccess fires after that adoption is complete, so we just
    // close it here.
    void run;
    createRunModalOpen = false;
  }

  function handleRunCancelled(run: MigrationPromotionRunResponse): void {
    void run;
    cancelRunModalTarget = null;
  }

  const currentTargetEnvironment = $derived(
    activeRun
      ? (environmentsList.find((e) => e.connection_id === activeRun.target_connection_id) ?? null)
      : null
  );

  // Cross-domain reader: the wizard's series selector needs the source's
  // series list. Wrap the API in the shape the modal expects.
  const listSeriesForModal = async (sourceConnectionId: string, signal: AbortSignal) => {
    const result = await api.engine.migrations.listSeries(sourceConnectionId);
    if (signal.aborted) throw new DOMException("aborted", "AbortError");
    if (result.ok) {
      return {
        ok: true as const,
        data: result.data.items ?? [],
        meta: result.meta,
      };
    }
    return result;
  };

  const groupedByKind = $derived.by(() => {
    const groups = new SvelteMap<MigrationEnvironmentKind, MigrationEnvironmentResponse[]>();
    for (const env of environmentsList) {
      const list = groups.get(env.kind) ?? [];
      list.push(env);
      groups.set(env.kind, list);
    }
    return groups;
  });

  const KIND_ORDER: readonly MigrationEnvironmentKind[] = [
    "production",
    "staging",
    "development",
    "custom",
  ];
</script>

<svelte:head>
  <title>Promotion — {workspace?.slug ?? slug}</title>
</svelte:head>

<div class="prom-page">
  <BackLink href="/w/{slug}/settings/migrations" label="Migrations" />
  <header class="prom-page__header">
    <div class="prom-page__title-row">
      <div>
        <h1>Migration promotion</h1>
        <p class="prom-page__hint">
          Move migrations from a source connection to a target through named environments.
        </p>
      </div>
      <div class="prom-page__toolbar">
        <button
          type="button"
          class="btn btn-secondary"
          disabled={envMutationDisabled}
          onclick={() => promotionState.refreshEnvironments()}
        >
          Refresh
        </button>
        <button
          type="button"
          class="btn btn-primary"
          disabled={(activeRun !== null && !isTerminalRun(activeRun)) || connectionsLoading}
          title={activeRun !== null && !isTerminalRun(activeRun)
            ? "A promotion is already in progress. Complete or cancel it first."
            : undefined}
          onclick={() => (createRunModalOpen = true)}
        >
          New promotion run
        </button>
      </div>
    </div>

    {#if promotionState.snapshot.environments.status === "error" && promotionState.snapshot.environments.failureType === "insufficient_role"}
      <div class="prom-page__banner prom-page__banner--error" role="alert">
        You don't have permission to view promotion environments for this workspace.
      </div>
    {:else if promotionState.snapshot.environments.status === "error"}
      <div class="prom-page__banner prom-page__banner--error" role="alert">
        Failed to load environments: {promotionState.snapshot.environments.message}
      </div>
    {/if}
  </header>

  <div class="prom-page__body">
    <section class="prom-page__envs" aria-label="Promotion environments">
      <div class="prom-page__section-head">
        <h2>Environments</h2>
        <div class="prom-page__section-actions">
          <a class="prom-page__link-btn" href="/w/{slug}/settings/migrations"> Manage all </a>
          <button
            type="button"
            class="prom-page__link-btn"
            disabled={envMutationDisabled}
            onclick={() => (envCreateModalOpen = true)}
          >
            + Add environment
          </button>
        </div>
      </div>

      {#if promotionState.snapshot.environments.status === "loading"}
        <div class="prom-page__skeleton" aria-hidden="true">
          {#each Array(3) as _, i (i)}
            <div class="prom-page__skeleton-row"></div>
          {/each}
        </div>
      {:else if environmentsList.length === 0}
        <div class="prom-page__empty">
          <h3>No environments yet</h3>
          <p>
            Add a promotion environment for each of your target databases (staging, production, and
            so on). Environments control approval and backup requirements for migrations promoted
            into them.
          </p>
          <button
            type="button"
            class="btn btn-primary"
            disabled={envMutationDisabled}
            onclick={() => (envCreateModalOpen = true)}
          >
            Add your first environment
          </button>
        </div>
      {:else}
        <div class="prom-page__env-groups">
          {#each KIND_ORDER as kind (kind)}
            {@const items = groupedByKind.get(kind) ?? []}
            {#if items.length > 0}
              <div class="prom-page__env-group">
                <h3 class="prom-page__env-group-title">{kindLabel(kind)}</h3>
                <ul class="prom-page__env-list">
                  {#each items as env (env.id)}
                    <li class="prom-page__env">
                      <div class="prom-page__env-head">
                        <span class="prom-page__env-name">{env.name}</span>
                        <span class="prom-page__pill" data-kind={env.kind}>
                          {kindLabel(env.kind)}
                        </span>
                        <span class="prom-page__pill prom-page__pill--muted">
                          Order {env.promotion_order}
                        </span>
                      </div>
                      <div class="prom-page__env-meta">
                        <span class="prom-page__env-conn">
                          {connectionLabel(env.connection_id)}
                        </span>
                        {#if env.requires_approval}
                          <span class="prom-page__flag" title="Approval required">
                            Approval required
                          </span>
                        {/if}
                        {#if env.requires_backup}
                          <span class="prom-page__flag" title="Backup required">
                            Backup required
                          </span>
                        {/if}
                      </div>
                      <div class="prom-page__env-actions">
                        <button
                          type="button"
                          class="prom-page__action"
                          onclick={() => (envEditModalTarget = env)}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          class="prom-page__action prom-page__action--danger"
                          onclick={() => (envDeleteModalTarget = env)}
                        >
                          Delete
                        </button>
                      </div>
                    </li>
                  {/each}
                </ul>
              </div>
            {/if}
          {/each}
        </div>
      {/if}

      {#if connectionsError}
        <p class="prom-page__note" role="note">
          Couldn't load connection names ({connectionsError}). Showing ids instead.
        </p>
      {/if}
    </section>

    <section class="prom-page__wizard" aria-label="Promotion run">
      <div class="prom-page__section-head">
        <h2>Promotion run</h2>
        {#if activeRun}
          <span class="prom-page__pill" data-phase={activeRun.status}>
            {phaseLabel(activeRun.status)}
          </span>
          {#if promotionState.snapshot.polling}
            <span class="prom-page__polling" aria-live="polite">Refreshing…</span>
          {/if}
        {/if}
      </div>

      {#if !activeRun}
        <div class="prom-page__empty prom-page__empty--wizard">
          <h3>No active promotion run</h3>
          <p>
            Start a new promotion run to package migrations from a source series and promote them to
            a target connection.
          </p>
          <button
            type="button"
            class="btn btn-primary"
            disabled={connectionsLoading}
            onclick={() => (createRunModalOpen = true)}
          >
            Start promotion
          </button>
        </div>
      {:else}
        <ol class="prom-page__steps" aria-label="Promotion steps">
          {#each WIZARD_STEPS as step (step)}
            {@const status = stepStatus(step)}
            <li
              class="prom-page__step"
              class:prom-page__step--current={status === "current"}
              class:prom-page__step--complete={status === "complete"}
            >
              <span class="prom-page__step-dot" aria-hidden="true"></span>
              <span class="prom-page__step-label">{wizardStepLabels[step]}</span>
            </li>
          {/each}
        </ol>

        <MigrationPromotionRunStatusPanel
          run={activeRun}
          polling={promotionState.snapshot.polling}
          sourceConnectionName={connectionsById.get(activeRun.source_connection_id)?.name ?? null}
          targetConnectionName={connectionsById.get(activeRun.target_connection_id)?.name ?? null}
          onOpenBundle={handleOpenBundle}
          onRefresh={() => promotionState.refreshActiveRun()}
        />

        {#if bundleViewerOpen}
          {#if promotionState.snapshot.bundle.status === "loading"}
            <div class="prom-page__bundle-status" role="status" aria-live="polite">
              Loading bundle…
            </div>
          {:else if promotionState.snapshot.bundle.status === "error"}
            <div class="prom-page__banner prom-page__banner--error" role="alert">
              Could not load the bundle: {promotionState.snapshot.bundle.message}
              {#if promotionState.snapshot.bundle.failureType === "promotion_bundle_not_found"}
                — the bundle export is missing. Re-create the promotion run.
              {/if}
            </div>
          {:else if promotionState.snapshot.bundle.status === "loaded"}
            <MigrationPromotionBundleViewerPanel
              promotionRunId={activeRun.id}
              bundle={promotionState.snapshot.bundle.data}
              onClose={handleCloseBundle}
            />
          {/if}
        {/if}

        {#if currentStep === "drift_check"}
          <div class="prom-page__step-body">
            <p>
              Run a drift check to compare the source bundle against the target's live schema. If
              drift is detected, the report will show what changed.
            </p>
            {#if activeRun.status === "blocked"}
              <div class="prom-page__banner prom-page__banner--warning" role="status">
                Drift detected. Resolve the differences on the target and re-run the check before
                proceeding.
              </div>
            {/if}
            <div class="prom-page__step-actions">
              <button
                type="button"
                class="btn btn-primary"
                disabled={promotionState.snapshot.driftCheck.status === "pending"}
                onclick={handleDriftCheck}
              >
                {promotionState.snapshot.driftCheck.status === "pending"
                  ? "Checking…"
                  : activeRun.status === "blocked"
                    ? "Re-run drift check"
                    : "Run drift check"}
              </button>
              <button
                type="button"
                class="btn btn-secondary"
                onclick={() => (cancelRunModalTarget = activeRun)}
              >
                Cancel run
              </button>
            </div>
            {#if promotionState.snapshot.driftCheck.status === "error"}
              <p class="prom-page__step-error">
                {promotionState.snapshot.driftCheck.message}
              </p>
            {/if}
          </div>
        {:else if currentStep === "import"}
          <div class="prom-page__step-body">
            <p>
              Drift check passed. Import the bundle to create the migration records on the target
              connection. No SQL runs on the target until you apply.
            </p>
            <div class="prom-page__step-actions">
              <button
                type="button"
                class="btn btn-primary"
                disabled={promotionState.snapshot.import.status === "pending"}
                onclick={handleImport}
              >
                {promotionState.snapshot.import.status === "pending"
                  ? "Importing…"
                  : "Import bundle"}
              </button>
              <button
                type="button"
                class="btn btn-secondary"
                onclick={() => (cancelRunModalTarget = activeRun)}
              >
                Cancel run
              </button>
            </div>
            {#if promotionState.snapshot.import.status === "error"}
              <p class="prom-page__step-error">
                {promotionState.snapshot.import.message}
              </p>
            {/if}
          </div>
        {:else if currentStep === "apply"}
          <div class="prom-page__step-body">
            <p>
              Apply the imported migrations to the target database. This is the only step that
              writes SQL to the target.
            </p>
            <div class="prom-page__step-actions">
              <button
                type="button"
                class="btn btn-primary"
                disabled={promotionState.snapshot.apply.status === "pending" ||
                  activeRun.status === "applying"}
                onclick={handleApply}
              >
                {promotionState.snapshot.apply.status === "pending" ||
                activeRun.status === "applying"
                  ? "Applying…"
                  : "Apply promotion"}
              </button>
              <button
                type="button"
                class="btn btn-secondary"
                disabled={activeRun.status === "applying"}
                onclick={() => (cancelRunModalTarget = activeRun)}
              >
                Cancel run
              </button>
            </div>
          </div>
        {:else if currentStep === "terminal"}
          <div class="prom-page__step-body">
            {#if activeRun.status === "applied"}
              <p class="prom-page__done">Promotion applied successfully.</p>
            {:else if activeRun.status === "cancelled"}
              <p class="prom-page__done prom-page__done--muted">
                Promotion cancelled. The target was not modified.
              </p>
            {:else}
              <p class="prom-page__done prom-page__done--error">
                Promotion did not complete: {activeRun.status}.
              </p>
            {/if}
            <div class="prom-page__step-actions">
              <button type="button" class="btn btn-secondary" onclick={handleResetWizard}>
                Start another promotion
              </button>
            </div>
          </div>
        {/if}
      {/if}
    </section>
  </div>
</div>

{#if envCreateModalOpen}
  <MigrationEnvironmentCreateModal
    {connections}
    fetch={async (body, signal) => {
      const result = await api.engine.migrations.createEnvironment(body);
      if (signal.aborted) throw new DOMException("aborted", "AbortError");
      return result;
    }}
    classifyFailure={(f) => api.engine.migrations.classifyFailure(f)}
    onSuccess={handleEnvCreated}
    onClose={() => (envCreateModalOpen = false)}
  />
{/if}

{#if envEditModalTarget}
  {@const target = envEditModalTarget}
  {#key target.id}
    <MigrationEnvironmentEditModal
      environment={target}
      {connections}
      fetch={async (id, body, signal) => {
        const result = await api.engine.migrations.updateEnvironment(id, body);
        if (signal.aborted) throw new DOMException("aborted", "AbortError");
        return result;
      }}
      classifyFailure={(f) => api.engine.migrations.classifyFailure(f)}
      onSuccess={handleEnvEdited}
      onNotFound={handleEnvNotFound}
      onClose={() => (envEditModalTarget = null)}
    />
  {/key}
{/if}

{#if envDeleteModalTarget}
  {@const target = envDeleteModalTarget}
  {#key target.id}
    <MigrationEnvironmentDeleteModal
      environment={target}
      {connections}
      fetch={async (id, signal) => {
        const result = await api.engine.migrations.deleteEnvironment(id, null, signal);
        if (signal.aborted) throw new DOMException("aborted", "AbortError");
        return result;
      }}
      classifyFailure={(f) => api.engine.migrations.classifyFailure(f)}
      onSuccess={handleEnvDeleted}
      onNotFound={handleEnvNotFound}
      onClose={() => (envDeleteModalTarget = null)}
    />
  {/key}
{/if}

{#if createRunModalOpen}
  <MigrationPromotionCreateModal
    {connections}
    listSeries={listSeriesForModal}
    createRun={(sourceId, seriesId, body) => promotionState.createRun(sourceId, seriesId, body)}
    classifyFailure={(f) => api.engine.migrations.classifyFailure(f)}
    onSuccess={handleRunCreated}
    onClose={() => (createRunModalOpen = false)}
  />
{/if}

{#if cancelRunModalTarget}
  {@const target = cancelRunModalTarget}
  {#key target.id}
    <MigrationPromotionCancelModal
      run={target}
      cancel={() => promotionState.cancelRun()}
      classifyFailure={(f) => api.engine.migrations.classifyFailure(f)}
      onSuccess={handleRunCancelled}
      onClose={() => (cancelRunModalTarget = null)}
    />
  {/key}
{/if}

{#if applyConfirmModalOpen && activeRun}
  {@const target = activeRun}
  {#key target.id}
    <MigrationPromotionApplyConfirmationModal
      fetch={applyPromotionRunFetcher}
      classifyFailure={(f) => api.engine.migrations.classifyFailure(f)}
      environmentRequiresApproval={currentTargetEnvironment?.requires_approval ?? false}
      environmentRequiresBackup={currentTargetEnvironment?.requires_backup ?? false}
      onSuccess={() => (applyConfirmModalOpen = false)}
      onDriftStale={() => {
        applyConfirmModalOpen = false;
        void handleDriftCheck();
      }}
      onClose={() => (applyConfirmModalOpen = false)}
    />
  {/key}
{/if}

<style>
  .prom-page {
    display: grid;
    gap: 1rem;
    padding: 1.25rem 1.5rem 2rem;
    max-width: 1200px;
    margin: 0 auto;
    width: 100%;
  }

  .prom-page__header {
    display: grid;
    gap: 0.5rem;
  }

  .prom-page__title-row {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 1rem;
    flex-wrap: wrap;
  }

  .prom-page__title-row h1 {
    margin: 0;
    font-size: 1.25rem;
    font-weight: 700;
    letter-spacing: -0.01em;
  }

  .prom-page__hint {
    margin: 0.125rem 0 0;
    color: var(--text-secondary);
    font-size: 0.875rem;
  }

  .prom-page__toolbar {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .prom-page__banner {
    padding: 0.5rem 0.75rem;
    border-radius: var(--radius-md, 8px);
    font-size: 0.8125rem;
    border: 1px solid var(--border);
  }

  .prom-page__banner--warning {
    background: color-mix(in oklab, var(--warning) 8%, var(--surface));
    border-color: var(--warning-border);
    color: var(--warning);
  }

  .prom-page__banner--error {
    background: color-mix(in oklab, var(--error) 8%, var(--surface));
    border-color: var(--error);
    color: var(--error);
  }

  .prom-page__body {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 1rem;
  }

  @media (min-width: 960px) {
    .prom-page__body {
      grid-template-columns: minmax(0, 5fr) minmax(0, 7fr);
    }
  }

  .prom-page__envs,
  .prom-page__wizard {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg, 12px);
    padding: 0.75rem;
    display: grid;
    gap: 0.75rem;
    align-content: start;
    min-width: 0;
  }

  .prom-page__section-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    flex-wrap: wrap;
  }

  .prom-page__section-head h2 {
    margin: 0;
    font-size: 0.9375rem;
    font-weight: 600;
  }

  .prom-page__section-actions {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
  }

  .prom-page__link-btn {
    background: none;
    border: none;
    color: var(--accent, var(--text-primary));
    font-size: 0.8125rem;
    cursor: pointer;
    padding: 2px 4px;
  }

  .prom-page__link-btn:hover:not(:disabled) {
    text-decoration: underline;
  }

  .prom-page__link-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .prom-page__skeleton {
    display: grid;
    gap: 0.375rem;
  }

  .prom-page__skeleton-row {
    height: 56px;
    border-radius: 6px;
    background: linear-gradient(
      90deg,
      var(--surface-subtle) 0%,
      var(--border) 50%,
      var(--surface-subtle) 100%
    );
    background-size: 200% 100%;
    animation: prom-skeleton-shimmer 1.4s infinite;
  }

  @keyframes prom-skeleton-shimmer {
    0% {
      background-position: 200% 0;
    }
    100% {
      background-position: -200% 0;
    }
  }

  .prom-page__empty {
    padding: 1.5rem 1rem;
    text-align: center;
    color: var(--text-secondary);
    display: grid;
    gap: 0.5rem;
    justify-items: center;
  }

  .prom-page__empty h3 {
    margin: 0;
    font-size: 0.9375rem;
    color: var(--text-primary);
  }

  .prom-page__empty p {
    margin: 0;
    font-size: 0.8125rem;
    max-width: 42ch;
  }

  .prom-page__empty--wizard {
    padding: 2rem 1rem;
  }

  .prom-page__env-groups {
    display: grid;
    gap: 0.75rem;
  }

  .prom-page__env-group-title {
    margin: 0 0 0.25rem;
    font-size: 0.6875rem;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--text-muted);
    font-weight: 600;
  }

  .prom-page__env-list {
    list-style: none;
    padding: 0;
    margin: 0;
    display: grid;
    gap: 0.375rem;
  }

  .prom-page__env {
    display: grid;
    gap: 0.25rem;
    padding: 0.5rem 0.625rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 8px;
  }

  .prom-page__env-head {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }

  .prom-page__env-name {
    font-weight: 600;
    color: var(--text-primary);
    font-size: 0.875rem;
  }

  .prom-page__env-meta {
    display: flex;
    gap: 0.5rem;
    align-items: center;
    flex-wrap: wrap;
    font-size: 0.75rem;
    color: var(--text-muted);
  }

  .prom-page__env-conn {
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: 0.75rem;
  }

  .prom-page__flag {
    display: inline-flex;
    padding: 1px 6px;
    border-radius: 4px;
    background: color-mix(in oklab, var(--warning) 10%, transparent);
    color: var(--warning);
    font-size: 0.6875rem;
    border: 1px solid color-mix(in oklab, var(--warning) 30%, transparent);
  }

  .prom-page__env-actions {
    display: flex;
    gap: 0.25rem;
    justify-content: flex-end;
  }

  .prom-page__pill {
    display: inline-flex;
    padding: 2px 8px;
    border-radius: 999px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    font-size: 0.6875rem;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--text-muted);
  }

  .prom-page__pill--muted {
    opacity: 0.75;
  }

  .prom-page__pill[data-kind="production"] {
    color: var(--error);
    border-color: color-mix(in oklab, var(--error) 40%, transparent);
    background: color-mix(in oklab, var(--error) 8%, var(--surface));
  }

  .prom-page__pill[data-kind="staging"] {
    color: var(--warning);
    border-color: color-mix(in oklab, var(--warning) 40%, transparent);
  }

  .prom-page__pill[data-phase="applied"] {
    color: var(--success);
    border-color: color-mix(in oklab, var(--success) 40%, transparent);
    background: color-mix(in oklab, var(--success) 8%, var(--surface));
  }

  .prom-page__pill[data-phase="blocked"],
  .prom-page__pill[data-phase="failed"] {
    color: var(--error);
    border-color: color-mix(in oklab, var(--error) 40%, transparent);
  }

  .prom-page__polling {
    font-size: 0.75rem;
    color: var(--text-muted);
  }

  .prom-page__steps {
    list-style: none;
    padding: 0;
    margin: 0;
    display: flex;
    gap: 0.75rem;
    flex-wrap: wrap;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 0.5rem 0.75rem;
  }

  .prom-page__step {
    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
    font-size: 0.8125rem;
    color: var(--text-muted);
  }

  .prom-page__step-dot {
    display: inline-block;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--border);
  }

  .prom-page__step--current {
    color: var(--text-primary);
    font-weight: 600;
  }

  .prom-page__step--current .prom-page__step-dot {
    background: var(--accent, var(--text-primary));
    box-shadow: 0 0 0 3px color-mix(in oklab, var(--accent, var(--text-primary)) 15%, transparent);
  }

  .prom-page__step--complete {
    color: var(--success);
  }

  .prom-page__step--complete .prom-page__step-dot {
    background: var(--success);
  }

  .prom-page__bundle-status {
    padding: 0.75rem;
    text-align: center;
    color: var(--text-secondary);
    font-size: 0.8125rem;
    border: 1px dashed var(--border);
    border-radius: 8px;
  }

  .prom-page__step-body {
    display: grid;
    gap: 0.5rem;
    padding: 0.75rem;
    border: 1px dashed var(--border);
    border-radius: 8px;
  }

  .prom-page__step-body p {
    margin: 0;
    color: var(--text-secondary);
    font-size: 0.8125rem;
  }

  .prom-page__step-actions {
    display: flex;
    gap: 0.5rem;
    flex-wrap: wrap;
  }

  .prom-page__step-error {
    margin: 0;
    color: var(--error);
    font-size: 0.8125rem;
  }

  .prom-page__done {
    margin: 0;
    font-size: 0.9375rem;
    color: var(--success);
    font-weight: 600;
  }

  .prom-page__done--muted {
    color: var(--text-secondary);
  }

  .prom-page__done--error {
    color: var(--error);
  }

  .prom-page__action {
    background: var(--surface);
    border: 1px solid var(--border);
    color: var(--text-secondary);
    padding: 3px 8px;
    border-radius: 6px;
    font-size: 0.75rem;
    cursor: pointer;
  }

  .prom-page__action:hover:not(:disabled) {
    color: var(--text-primary);
    border-color: var(--border-strong);
  }

  .prom-page__action--danger:hover:not(:disabled) {
    color: var(--error);
    border-color: color-mix(in oklab, var(--error) 40%, transparent);
  }

  .prom-page__note {
    margin: 0.25rem 0 0;
    color: var(--text-muted);
    font-size: 0.75rem;
  }
</style>
