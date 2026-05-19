<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/+page.svelte -->
<!-- REDESIGNED — Migration Timeline V2 -->
<script lang="ts">
  import { page } from "$app/stores";
  import { goto } from "$app/navigation";
  import { onDestroy, onMount } from "svelte";
  import { createCalyphantApi, createSchemaChangeController } from "$lib/api";
  import PendingChangeBanners from "$lib/components/PendingChangeBanners.svelte";
  import SchemaChangeStatePanel from "$lib/components/SchemaChangeStatePanel.svelte";
  import { toast } from "$lib/stores/toast.svelte";
  import {
    applyLeaseFromLifecycle,
    isApplyLeaseActive,
    lifecycleEventDetail,
    lifecycleMatchesConnection,
    shouldPollApplyStatusFromLifecycle,
    shouldRefreshSchemaFromLifecycle,
  } from "$lib/utils/schema-lifecycle";
  import { workspaceScopedStatusMessage } from "$lib/utils/workspace-api-errors";
  import type {
    ApplyLeaseState,
    Migration,
    MigrationConflictReport,
    PendingSchemaChange,
    SchemaChangeControllerState,
  } from "$lib/api";

  const api = createCalyphantApi({ baseUrl: "/api/v1" });

  const conn = $derived($page.data?.connection);
  const slug = $derived($page.data?.workspaceSlug as string);
  const connId = $derived($page.data?.connectionId as string);
  const isReadOnly = $derived(conn?.capabilities?.privileges?.is_read_only === true);

  function migrationContract(m: Migration): Record<string, unknown> {
    const restoreRecord = m.generated_by === "restore";
    return {
      ...m,
      status: m.status ?? (m.applied ? "applied" : "pending"),
      migration_id: m.restore_migration_id ?? m.id,
      migration_version: m.version,
      migration_label: m.label,
      source_domain: m.source_domain ?? (restoreRecord ? "backups.restore" : "migrations"),
      source_action: m.source_action ?? (restoreRecord ? "restore" : "migration"),
      sql: m.up_sql ? [m.up_sql] : [],
      conflicts: m.conflict_report?.conflicts ?? [],
      message:
        m.message ??
        m.error ??
        (restoreRecord && !m.down_sql
          ? "Restore record is informational; rollback must be handled manually."
          : null),
      warnings: [
        ...(m.warnings ?? []),
        ...(restoreRecord && !m.down_sql
          ? [
              {
                code: "RESTORE_ROLLBACK_MANUAL",
                message:
                  m.rollback_unavailable_reason ??
                  "This restore record has no executable rollback SQL. Revert manually or restore from another backup.",
              },
            ]
          : []),
      ],
      advisory_only: m.advisory_only ?? restoreRecord,
    };
  }

  function restoreRollbackManualReason(m: Migration): string | null {
    if (m.generated_by !== "restore" || m.down_sql) return null;
    return (
      m.rollback_unavailable_reason ??
      "Restore records without down SQL are informational. To undo this restore, create a manual migration or restore a different backup."
    );
  }

  function scopedToast(status: number | undefined, title: string, msg?: string) {
    const s = workspaceScopedStatusMessage(status);
    if (s) toast.error(s.title, s.message);
    else toast.error(title, msg);
  }

  // ─── State ───────────────────────────────────────────────────────────
  let migrations = $state<Migration[]>([]);
  let loading = $state(true);
  let conflictReport = $state<MigrationConflictReport | null>(null);
  let pendingChanges = $state<PendingSchemaChange[]>([]);

  type Tab = "all" | "active" | "archived" | "applied";
  let activeTab = $state<Tab>("all");

  // ─── Create ──────────────────────────────────────────────────────────
  let showCreate = $state(false);
  let createLabel = $state("");
  let createUpSql = $state("");
  let createDownSql = $state("");
  let creating = $state(false);
  let validatingCreateSql = $state(false);
  let createValidationError = $state<string | null>(null);
  let createValidationCheckedSql = $state("");

  // ─── Actions ─────────────────────────────────────────────────────────
  let applyingId = $state<string | null>(null);
  let rollingBackId = $state<string | null>(null);
  let deletingId = $state<string | null>(null);
  let applyingAll = $state(false);
  let confirmApplyAll = $state(false);
  let applyStatusState = $state<ApplyLeaseState | null>(null);
  let lastApplyController = $state<SchemaChangeControllerState | null>(null);
  let applyStatusTimer: ReturnType<typeof setInterval> | null = null;
  let pollingApplyStatus = $state(false);
  let resolvingId = $state<string | null>(null);
  let resolveStrategy = $state<"accept" | "rebase" | "skip" | "squash">("accept");
  let resolveTarget = $state("");

  // ─── Load ─────────────────────────────────────────────────────────────
  async function loadPendingChanges() {
    if (!connId) return;
    const result = await api.engine.schema.pendingChanges(connId, { schema_name: "public" });
    if (result.ok) pendingChanges = result.data.pending_schema_changes ?? [];
  }

  async function load() {
    loading = true;
    try {
      const [mRes, cRes] = await Promise.all([
        api.engine.migrations.list(connId),
        api.engine.migrations.conflicts(connId),
        loadPendingChanges(),
      ]);
      if (mRes.ok) migrations = mRes.data;
      else scopedToast(mRes.meta.status, "Couldn't load migrations");
      if (cRes.ok) conflictReport = cRes.data;
    } catch {
      toast.error("Network error");
    } finally {
      loading = false;
    }
  }

  // ─── Derived counts ───────────────────────────────────────────────────
  const activePending = $derived(
    migrations.filter((m) => api.engine.migrations.timelineState(m) === "pending_active")
  );
  const applyQueue = $derived(
    migrations.filter((m) => api.engine.migrations.shouldDisplayInApplyQueue(m))
  );
  const archivedPending = $derived(
    migrations.filter((m) => api.engine.migrations.timelineState(m) === "pending_archived")
  );
  const appliedMigs = $derived(
    migrations.filter((m) => api.engine.migrations.timelineState(m) === "applied_active")
  );
  const hasConflicts = $derived(migrations.some((m) => m.has_conflict));

  const counts = $derived({
    all: migrations.length,
    active: activePending.length,
    archived: archivedPending.length,
    applied: appliedMigs.length,
  });

  const connectionApplyLeaseActive = $derived(isApplyLeaseActive(applyStatusState));
  const applyControlsDisabled = $derived(
    applyingAll ||
      applyingId !== null ||
      rollingBackId !== null ||
      pollingApplyStatus ||
      connectionApplyLeaseActive
  );

  const filtered = $derived(() => {
    switch (activeTab) {
      case "active":
        return activePending;
      case "archived":
        return archivedPending;
      case "applied":
        return appliedMigs;
      default:
        return migrations;
    }
  });

  // ─── Timeline state helpers ───────────────────────────────────────────
  function timelineState(m: Migration) {
    return api.engine.migrations.timelineState(m);
  }

  function stateLabel(m: Migration): string {
    const s = timelineState(m);
    if (s === "applied_active") return "Applied";
    if (s === "pending_active") return "Pending";
    if (s === "pending_archived") return "Archived";
    return "Unknown";
  }

  async function refreshApplyStatus(): Promise<ApplyLeaseState | null> {
    if (!connId || pollingApplyStatus) return applyStatusState;
    pollingApplyStatus = true;
    try {
      const result = await api.engine.migrations.applyStatus(connId);
      if (result.ok) {
        applyStatusState = result.data;
        return result.data;
      }
    } finally {
      pollingApplyStatus = false;
    }
    return applyStatusState;
  }

  async function ensureApplyLeaseAvailable(): Promise<boolean> {
    const state = await refreshApplyStatus();
    if (!isApplyLeaseActive(state)) return true;
    startApplyStatusPolling();
    toast.warning(
      "Migration apply in progress",
      "Wait for the active connection-level apply lease to finish before starting another apply."
    );
    return false;
  }

  function startApplyStatusPolling() {
    if (applyStatusTimer) return;
    applyStatusTimer = setInterval(async () => {
      const state = await refreshApplyStatus();
      if (!applyingId && !applyingAll && !isApplyLeaseActive(state)) stopApplyStatusPolling();
    }, 1500);
  }

  function stopApplyStatusPolling() {
    if (!applyStatusTimer) return;
    clearInterval(applyStatusTimer);
    applyStatusTimer = null;
  }

  function reconcileLifecycle(event: Event) {
    if (!lifecycleMatchesConnection(event, connId)) return;
    const lease = applyLeaseFromLifecycle(event);
    if (lease !== undefined) applyStatusState = lease ?? null;
    if (shouldPollApplyStatusFromLifecycle(event) || isApplyLeaseActive(applyStatusState)) {
      startApplyStatusPolling();
      refreshApplyStatus();
    }
    const detail = lifecycleEventDetail(event);
    if (detail?.event === "migration_registered" || shouldRefreshSchemaFromLifecycle(event)) load();
  }

  $effect(() => {
    if (applyingId || applyingAll || connectionApplyLeaseActive) startApplyStatusPolling();
    else stopApplyStatusPolling();
  });

  function showApplyOutcome(controller: SchemaChangeControllerState, successTitle: string) {
    const message =
      controller.canonical.message ?? controller.canonical.next_actions[0]?.message ?? undefined;
    if (controller.flags.is_applied) toast.success(successTitle, message);
    else if (
      controller.flags.is_blocked ||
      controller.flags.requires_review ||
      controller.flags.requires_schema_refresh
    )
      toast.warning(
        "Apply needs attention",
        message ?? "Review the backend apply state before retrying."
      );
    else if (controller.flags.is_queued_or_applying)
      toast.info(
        "Migration apply queued",
        message ?? "Tracking final status from the apply lease."
      );
    else toast.info("Migration apply state updated", message);
  }

  // ─── Actions ──────────────────────────────────────────────────────────
  async function applyOne(m: Migration) {
    if (!(await ensureApplyLeaseAvailable())) return;
    applyingId = m.id;
    startApplyStatusPolling();
    try {
      const r = await api.engine.migrations.apply(connId, m.id);
      if (r.ok) {
        const controller = createSchemaChangeController(r.data);
        lastApplyController = controller;
        if (controller.apply_lease_state !== undefined)
          applyStatusState = controller.apply_lease_state;
        showApplyOutcome(controller, "Migration applied");
        await load();
        if (!controller.flags.is_applied) await refreshApplyStatus();
      } else {
        const k = api.engine.migrations.classifyFailure(r);
        const msgs: Record<string, string> = {
          insufficient_privileges: "Connection is read-only.",
          conflict_blocking: "Resolve conflicts first.",
          syntax_invalid: "Fix the SQL syntax first.",
          already_applied: "Already applied.",
        };
        scopedToast(r.meta.status, "Apply failed", msgs[k] ?? r.error.error);
      }
    } catch {
      toast.error("Network error");
    } finally {
      applyingId = null;
      await refreshApplyStatus();
    }
  }

  async function applyAll() {
    if (!(await ensureApplyLeaseAvailable())) return;
    applyingAll = true;
    confirmApplyAll = false;
    startApplyStatusPolling();
    try {
      const r = await api.engine.migrations.applyAll(connId);
      if (r.ok) {
        const controller = createSchemaChangeController(r.data);
        lastApplyController = controller;
        if (controller.apply_lease_state !== undefined)
          applyStatusState = controller.apply_lease_state;
        const appliedCount =
          r.data.applied_count ??
          r.data.migrations.filter((m) => m.applied || m.status === "applied").length;
        showApplyOutcome(
          controller,
          `Applied ${appliedCount} migration${appliedCount !== 1 ? "s" : ""} (active path)`
        );
        await load();
        if (!controller.flags.is_applied) await refreshApplyStatus();
      } else scopedToast(r.meta.status, "Apply-all failed", r.error.error);
    } catch {
      toast.error("Network error");
    } finally {
      applyingAll = false;
      await refreshApplyStatus();
    }
  }

  async function rollbackOne(m: Migration) {
    if (!(await ensureApplyLeaseAvailable())) return;
    if (!m.down_sql) {
      toast.error("No rollback SQL");
      return;
    }
    rollingBackId = m.id;
    try {
      const r = await api.engine.migrations.rollback(connId, m.id);
      if (r.ok) {
        toast.success("Rolled back", m.label);
        await load();
      } else {
        const k = api.engine.migrations.classifyFailure(r);
        scopedToast(
          r.meta.status,
          "Rollback failed",
          k === "rollback_not_allowed"
            ? "Only the last applied migration can be rolled back."
            : r.error.error
        );
      }
    } catch {
      toast.error("Network error");
    } finally {
      rollingBackId = null;
    }
  }

  async function deleteOne(m: Migration) {
    if (m.applied) {
      toast.error("Roll back first before deleting.");
      return;
    }
    deletingId = m.id;
    try {
      const r = await api.engine.migrations.delete(connId, m.id);
      if (r.ok) {
        toast.success("Deleted");
        await load();
      } else scopedToast(r.meta.status, "Delete failed", r.error.error);
    } catch {
      toast.error("Network error");
    } finally {
      deletingId = null;
    }
  }

  async function resolveConflict(m: Migration) {
    resolvingId = m.id;
    try {
      const r = await api.engine.migrations.resolve(connId, m.id, {
        strategy: resolveStrategy,
        target_migration_id: resolveTarget || null,
      });
      if (r.ok) {
        toast.success("Conflict resolved");
        resolvingId = null;
        resolveTarget = "";
        await load();
      } else {
        scopedToast(r.meta.status, "Resolve failed", r.error.error);
        resolvingId = null;
      }
    } catch {
      toast.error("Network error");
      resolvingId = null;
    }
  }

  async function preflightCreateSql(): Promise<boolean> {
    const upSql = createUpSql.trim();
    createValidationCheckedSql = upSql;
    createValidationError = null;
    validatingCreateSql = true;
    try {
      const result = await api.engine.migrations.validate(connId, { up_sql: upSql });
      if (result.ok) {
        createValidationError = result.data.syntax_valid
          ? null
          : result.data.validation_error || "SQL validation failed.";
        return result.data.syntax_valid;
      }
      createValidationError = result.error.error || "SQL validation failed.";
      return false;
    } finally {
      validatingCreateSql = false;
    }
  }

  async function createMigration() {
    if (connectionApplyLeaseActive) {
      toast.warning(
        "Migration apply in progress",
        "Wait for the active apply lease before creating another migration."
      );
      return;
    }
    if (!createLabel.trim() || !createUpSql.trim()) {
      toast.error("Label and Up SQL required.");
      return;
    }
    creating = true;
    try {
      if (!(await preflightCreateSql())) return;

      const r = await api.engine.migrations.createManual(connId, {
        label: createLabel.trim(),
        up_sql: createUpSql.trim(),
        down_sql: createDownSql.trim() || undefined,
      });
      if (r.ok) {
        if (r.data.has_conflict)
          toast.warning("Created with conflicts", "Apply is blocked until resolved.");
        else toast.success("Migration created", createLabel.trim());
        showCreate = false;
        createLabel = "";
        createUpSql = "";
        createDownSql = "";
        createValidationError = null;
        createValidationCheckedSql = "";
        await load();
      } else {
        const k = api.engine.migrations.classifyFailure(r);
        scopedToast(
          r.meta.status,
          "Create failed",
          k === "syntax_invalid" ? "SQL syntax error." : r.error.error
        );
      }
    } catch {
      toast.error("Network error");
    } finally {
      creating = false;
    }
  }

  $effect(() => {
    if (createUpSql.trim() !== createValidationCheckedSql) createValidationError = null;
  });

  function closeCreateForm() {
    showCreate = false;
    createValidationError = null;
    createValidationCheckedSql = "";
  }

  function fmtDate(iso: string | null): string {
    if (!iso) return "—";
    return new Date(iso).toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function fmtVersion(v: string): string {
    const m = /^(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})/.exec(v);
    if (m) return `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}`;
    return v;
  }

  function genLabel(g: string): string {
    return { manual: "Manual", diff: "Diff", ai: "AI", auto: "Auto", restore: "Restore" }[g] ?? g;
  }

  function handleLifecycleRefresh(event: Event) {
    reconcileLifecycle(event);
  }

  function handleConnectionRestored() {
    load();
    refreshApplyStatus();
  }

  onMount(() => {
    load();
    refreshApplyStatus();
    window.addEventListener("calyphant:connection-restored", handleConnectionRestored);
    window.addEventListener("calyphant:migration_lifecycle", handleLifecycleRefresh);
  });

  onDestroy(() => {
    window.removeEventListener("calyphant:connection-restored", handleConnectionRestored);
    window.removeEventListener("calyphant:migration_lifecycle", handleLifecycleRefresh);
    stopApplyStatusPolling();
  });
</script>

<svelte:head>
  <title>Migrations — {conn?.name ?? "Connection"}</title>
</svelte:head>

<div class="pg">
  <PendingChangeBanners
    changes={pendingChanges}
    connectionId={connId}
    workspaceSlug={slug}
    title="Migration blockers and pending schema changes"
    emptyTitle=""
    onrefresh={load}
  />

  {#if connectionApplyLeaseActive && applyStatusState}
    <div class="apply-lease-banner">
      <div>
        <strong>Migration apply in progress</strong>
        <p>
          {applyStatusState.migration_label ??
            applyStatusState.migration_version ??
            "Connection lease active"}
          {applyStatusState.started_at ? ` · started ${fmtDate(applyStatusState.started_at)}` : ""}
        </p>
      </div>
      <button class="btn btn--ghost" onclick={refreshApplyStatus} disabled={pollingApplyStatus}>
        {pollingApplyStatus ? "Checking…" : "Refresh status"}
      </button>
    </div>
  {/if}

  <!-- ═══════════════════════════════════════
       PAGE HEADER
  ══════════════════════════════════════════ -->
  <header class="pg__header">
    <div class="pg__header-left">
      <div class="pg__icon-wrap">
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path
            d="M3 10h14M11 4l6 6-6 6"
            stroke="currentColor"
            stroke-width="1.6"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </div>
      <div>
        <h1 class="pg__title">Migrations</h1>
        <p class="pg__subtitle">
          {#if loading}Loading timeline…
          {:else}{migrations.length} total · <span class="clr-active">{counts.active} active</span>
            · {counts.applied} applied{counts.archived > 0 ? ` · ${counts.archived} archived` : ""}
          {/if}
        </p>
      </div>
    </div>

    <div class="pg__header-actions">
      {#if !isReadOnly && applyQueue.length > 0 && !hasConflicts}
        <button
          class="btn btn--warning"
          onclick={() => (confirmApplyAll = true)}
          disabled={applyingAll || loading || connectionApplyLeaseActive}
        >
          {#if applyingAll}<span class="spin"></span>Applying…{:else}
            <svg width="13" height="13" viewBox="0 0 13 13" fill="none"
              ><path
                d="M2 6.5h9M7 2.5l4 4-4 4"
                stroke="currentColor"
                stroke-width="1.3"
                stroke-linecap="round"
                stroke-linejoin="round"
              /></svg
            >
            Apply active ({applyQueue.length})
          {/if}
        </button>
      {/if}

      {#if !isReadOnly}
        <button class="btn btn--primary" onclick={() => (showCreate = !showCreate)}>
          <svg width="13" height="13" viewBox="0 0 13 13" fill="none"
            ><path
              d="M6.5 2v9M2 6.5h9"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
            /></svg
          >
          New migration
        </button>
      {/if}

      <button
        class="btn btn--ghost btn--icon"
        onclick={load}
        disabled={loading}
        aria-label="Refresh"
      >
        <svg width="15" height="15" viewBox="0 0 15 15" fill="none" class:spinning={loading}>
          <path
            d="M13 7.5A5.5 5.5 0 1 1 7.5 2M13 2v4H9"
            stroke="currentColor"
            stroke-width="1.4"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </button>
    </div>
  </header>

  {#if lastApplyController?.should_render}
    <SchemaChangeStatePanel
      response={lastApplyController.raw}
      title="Latest migration apply state"
    />
  {/if}

  <!-- ─── Active Series notice ── -->
  {#if !loading && archivedPending.length > 0}
    <div class="banner banner--info">
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none"
        ><circle cx="7" cy="7" r="5.5" stroke="currentColor" stroke-width="1.2" /><path
          d="M7 6v3.5M7 4.5v.5"
          stroke="currentColor"
          stroke-width="1.3"
          stroke-linecap="round"
        /></svg
      >
      <p>
        <strong
          >{archivedPending.length} archived migration{archivedPending.length !== 1
            ? "s"
            : ""}</strong
        > exist on non-active branches and will not auto-apply. Only active-path migrations run during
        apply-all.
      </p>
    </div>
  {/if}

  <!-- ─── Conflict banner ── -->
  {#if hasConflicts && !loading}
    <div class="banner banner--error">
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none"
        ><path
          d="M7 1.5L12.5 12H1.5L7 1.5z"
          stroke="currentColor"
          stroke-width="1.2"
          stroke-linejoin="round"
        /><path
          d="M7 5.5v3M7 10v.4"
          stroke="currentColor"
          stroke-width="1.3"
          stroke-linecap="round"
        /></svg
      >
      <div>
        <p class="banner__title">
          {conflictReport?.conflicts?.length ?? "Some"} conflict{(conflictReport?.conflicts
            ?.length ?? 0) !== 1
            ? "s"
            : ""} detected
        </p>
        <p class="banner__body">
          {conflictReport?.summary ?? "Resolve before applying. Apply-all is blocked."}
        </p>
      </div>
      <button class="btn btn--sm btn--danger" onclick={() => (activeTab = "active")}>View →</button>
    </div>
  {/if}

  <!-- ─── Read-only notice ── -->
  {#if isReadOnly}
    <div class="banner banner--warn">
      <svg width="13" height="13" viewBox="0 0 13 13" fill="none"
        ><rect
          x="0.5"
          y="5"
          width="12"
          height="7.5"
          rx="1"
          stroke="currentColor"
          stroke-width="1.1"
        /><path
          d="M3 5V3.5a3.5 3.5 0 0 1 7 0V5"
          stroke="currentColor"
          stroke-width="1.1"
          stroke-linecap="round"
        /></svg
      >
      <p>Read-only connection — applying, creating, and deleting migrations is disabled.</p>
    </div>
  {/if}

  <!-- ═══════════════════════════════════════
       CREATE FORM
  ══════════════════════════════════════════ -->
  {#if showCreate && !isReadOnly}
    <div class="create-form">
      <div class="create-form__head">
        <h2 class="create-form__title">
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none"
            ><path
              d="M7 1.5v11M1.5 7h11"
              stroke="var(--brand)"
              stroke-width="1.5"
              stroke-linecap="round"
            /></svg
          >
          New migration
        </h2>
        <button class="btn btn--ghost btn--icon" onclick={closeCreateForm} aria-label="Close">
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none"
            ><path
              d="M2 2l10 10M12 2L2 12"
              stroke="currentColor"
              stroke-width="1.3"
              stroke-linecap="round"
            /></svg
          >
        </button>
      </div>

      <div class="create-form__body">
        <div class="field">
          <label class="field__label" for="cf-label"
            >Label <span class="field__required">required</span></label
          >
          <input
            id="cf-label"
            class="field__input"
            bind:value={createLabel}
            placeholder="add_users_email_index"
            maxlength="120"
          />
          <span class="field__hint"
            >Treat it like a commit message — short, imperative, descriptive.</span
          >
        </div>

        <div class="sql-grid">
          <div class="field">
            <label class="field__label" for="cf-up"
              >Up SQL <span class="field__required">required</span></label
            >
            <textarea
              id="cf-up"
              class="field__textarea"
              bind:value={createUpSql}
              placeholder="CREATE INDEX CONCURRENTLY …"
              rows={7}
            ></textarea>
            <span class="field__hint"
              >Runs on apply. It is validated before a manual migration is created.</span
            >
            {#if createValidationError}
              <div class="field__error" role="alert">{createValidationError}</div>
            {/if}
          </div>
          <div class="field">
            <label class="field__label" for="cf-down"
              >Down SQL <span class="field__optional">optional</span></label
            >
            <textarea
              id="cf-down"
              class="field__textarea"
              bind:value={createDownSql}
              placeholder="DROP INDEX IF EXISTS …"
              rows={7}
            ></textarea>
            <span class="field__hint">Runs on rollback. Without it, rollback is unavailable.</span>
          </div>
        </div>
      </div>

      <div class="create-form__footer">
        <button class="btn btn--ghost" onclick={closeCreateForm}>Cancel</button>
        <button
          class="btn btn--primary"
          onclick={createMigration}
          disabled={creating ||
            validatingCreateSql ||
            connectionApplyLeaseActive ||
            !createLabel.trim() ||
            !createUpSql.trim()}
        >
          {#if validatingCreateSql}<span class="spin"></span>Validating…{:else if creating}<span
              class="spin"
            ></span>Creating…{:else}Create migration{/if}
        </button>
      </div>
    </div>
  {/if}

  <!-- ═══════════════════════════════════════
       TABS
  ══════════════════════════════════════════ -->
  <div class="tabs" role="tablist">
    {#each [{ id: "all", label: "All", count: counts.all, accent: false, muted: false }, { id: "active", label: "Active path", count: counts.active, accent: true, muted: false }, { id: "applied", label: "Applied", count: counts.applied, accent: false, muted: false }, { id: "archived", label: "Archived", count: counts.archived, accent: false, muted: true }] as const as tab (tab.id)}
      <button
        role="tab"
        aria-selected={activeTab === tab.id}
        class="tab {activeTab === tab.id ? 'tab--active' : ''} {tab.accent
          ? 'tab--accent'
          : ''} {tab.muted ? 'tab--muted' : ''}"
        onclick={() => (activeTab = tab.id)}
      >
        {tab.label}
        {#if tab.count > 0}
          <span class="tab__pill {activeTab === tab.id && tab.accent ? 'tab__pill--accent' : ''}"
            >{tab.count}</span
          >
        {/if}
      </button>
    {/each}
  </div>

  <!-- ═══════════════════════════════════════
       MIGRATION LIST
  ══════════════════════════════════════════ -->
  {#if loading}
    <div class="list">
      {#each { length: 6 } as _, i (i)}
        <div class="skel-card" style="animation-delay:{i * 60}ms">
          <div class="skel skel--sm"></div>
          <div class="skel skel--md" style="margin-top:6px"></div>
          <div class="skel skel--xs" style="margin-top:5px;width:40%"></div>
        </div>
      {/each}
    </div>
  {:else if filtered().length === 0}
    <div class="empty">
      <div class="empty__graphic">
        <svg width="52" height="52" viewBox="0 0 52 52" fill="none">
          <circle
            cx="26"
            cy="26"
            r="24"
            stroke="var(--border)"
            stroke-width="1.5"
            stroke-dasharray="4 3"
          />
          <path
            d="M18 26h16M26 18l8 8-8 8"
            stroke="var(--border-strong)"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </div>
      <h2 class="empty__title">
        {activeTab === "all"
          ? "No migrations yet"
          : activeTab === "active"
            ? "Active path is clear"
            : activeTab === "applied"
              ? "Nothing applied yet"
              : "No archived migrations"}
      </h2>
      <p class="empty__body">
        {activeTab === "all"
          ? "Create your first migration to start tracking schema changes."
          : activeTab === "active"
            ? "All active-path migrations are applied. You're current."
            : activeTab === "applied"
              ? "Apply a pending migration to see it here."
              : "All pending migrations are on the active branch."}
      </p>
      {#if activeTab === "all" && !isReadOnly}
        <button class="btn btn--primary" onclick={() => (showCreate = true)}
          >Create first migration</button
        >
      {/if}
    </div>
  {:else}
    <!-- Active-path group header -->
    {#if activeTab === "all" && activePending.length > 0}
      <div id="apply-queue" class="group-header">
        <span class="group-header__dot group-header__dot--active"></span>
        <span
          >Active path — {activePending.length} pending migration{activePending.length !== 1
            ? "s"
            : ""} will run on apply-all</span
        >
      </div>
    {/if}

    <div class="list" role="list">
      {#each filtered() as m (m.id)}
        {@const state = timelineState(m)}
        {@const isArchived = state === "pending_archived"}
        {@const isApplied = state === "applied_active"}
        {@const isPending = state === "pending_active"}
        {@const hasConflict = m.has_conflict}
        {@const isInvalid = !m.syntax_valid}

        <article
          class="card {isApplied
            ? 'card--applied'
            : isPending && hasConflict
              ? 'card--conflict'
              : isPending
                ? 'card--pending'
                : isArchived
                  ? 'card--archived'
                  : ''}"
          role="listitem"
        >
          <!-- Left rail: timeline dot + connector -->
          <div class="card__rail" aria-hidden="true">
            <div
              class="card__rail-dot
              {isApplied ? 'card__rail-dot--applied' : ''}
              {isPending && !hasConflict ? 'card__rail-dot--pending' : ''}
              {hasConflict ? 'card__rail-dot--conflict' : ''}
              {isArchived ? 'card__rail-dot--archived' : ''}
              {isInvalid ? 'card__rail-dot--invalid' : ''}
            "
            ></div>
          </div>

          <!-- Body -->
          <div class="card__body">
            <div class="card__top">
              <div class="card__meta-row">
                <!-- State pill -->
                <span
                  class="pill
                  {isApplied ? 'pill--applied' : ''}
                  {isPending && !hasConflict && !isInvalid ? 'pill--pending' : ''}
                  {hasConflict ? 'pill--conflict' : ''}
                  {isArchived ? 'pill--archived' : ''}
                  {isInvalid ? 'pill--invalid' : ''}
                "
                >
                  {#if isApplied}
                    <svg width="8" height="8" viewBox="0 0 8 8" fill="none"
                      ><circle cx="4" cy="4" r="3.5" fill="currentColor" opacity=".3" /><path
                        d="M2 4l1.5 1.5L6 3"
                        stroke="currentColor"
                        stroke-width="1"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      /></svg
                    >
                  {:else if hasConflict}
                    <svg width="8" height="8" viewBox="0 0 8 8" fill="none"
                      ><path d="M4 1L7 7H1L4 1z" fill="currentColor" opacity=".4" /></svg
                    >
                  {:else if isArchived}
                    <svg width="8" height="8" viewBox="0 0 8 8" fill="none"
                      ><circle
                        cx="4"
                        cy="4"
                        r="3"
                        stroke="currentColor"
                        stroke-width="1"
                        stroke-dasharray="2 1.5"
                      /></svg
                    >
                  {:else}
                    <span class="pill__dot"></span>
                  {/if}
                  {stateLabel(m)}
                </span>

                <!-- Gen badge -->
                <span class="gen-badge">{genLabel(m.generated_by)}</span>

                <!-- Version -->
                <span class="version">{fmtVersion(m.version)}</span>

                <!-- Order -->
                <span class="order-num">#{m.order_index}</span>
              </div>

              <!-- Label -->
              <button
                class="card__label"
                onclick={() => goto(`/w/${slug}/connections/${connId}/migrations/${m.id}`)}
              >
                {m.label}
              </button>

              <!-- Timeline dates -->
              <div class="card__dates">
                <span class="date-item">
                  <svg width="10" height="10" viewBox="0 0 10 10" fill="none"
                    ><circle cx="5" cy="5" r="3.5" stroke="currentColor" stroke-width=".9" /><path
                      d="M5 3.5V5l1 1"
                      stroke="currentColor"
                      stroke-width=".9"
                      stroke-linecap="round"
                    /></svg
                  >
                  Created {fmtDate(m.created_at)}
                </span>
                {#if m.applied_at}
                  <span class="date-item date-item--applied">
                    <svg width="10" height="10" viewBox="0 0 10 10" fill="none"
                      ><circle
                        cx="5"
                        cy="5"
                        r="3.5"
                        fill="var(--success-subtle)"
                        stroke="var(--success)"
                        stroke-width=".9"
                      /><path
                        d="M3 5l1.5 1.5 2.5-2.5"
                        stroke="var(--success)"
                        stroke-width=".9"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      /></svg
                    >
                    Applied {fmtDate(m.applied_at)}
                  </span>
                {/if}
                {#if isArchived}
                  <span class="date-item date-item--archived">
                    <svg width="10" height="10" viewBox="0 0 10 10" fill="none"
                      ><circle
                        cx="5"
                        cy="5"
                        r="3.5"
                        stroke="currentColor"
                        stroke-width=".9"
                        stroke-dasharray="2 1"
                      /></svg
                    >
                    Non-active branch — will not auto-apply
                  </span>
                {/if}
              </div>

              {#if restoreRollbackManualReason(m)}
                <div class="card__info card__info--restore">
                  <svg width="11" height="11" viewBox="0 0 11 11" fill="none"
                    ><circle cx="5.5" cy="5.5" r="4" stroke="currentColor" stroke-width="1" /><path
                      d="M5.5 3.4v2.4M5.5 7.4v.3"
                      stroke="currentColor"
                      stroke-width="1"
                      stroke-linecap="round"
                    /></svg
                  >
                  Rollback unavailable — manual restore reversal required.
                </div>
              {/if}

              <!-- Error -->
              {#if m.error}
                <div class="card__error">
                  <svg width="11" height="11" viewBox="0 0 11 11" fill="none"
                    ><circle cx="5.5" cy="5.5" r="4" stroke="currentColor" stroke-width="1" /><path
                      d="M5.5 3.5v2.5M5.5 7.5v.4"
                      stroke="currentColor"
                      stroke-width="1"
                      stroke-linecap="round"
                    /></svg
                  >
                  {m.error.slice(0, 90)}{m.error.length > 90 ? "…" : ""}
                </div>
              {/if}
            </div>

            <SchemaChangeStatePanel
              response={migrationContract(m)}
              title="Migration contract"
              tone="compact"
            />

            <!-- ─── Conflict inline ─── -->
            {#if hasConflict && m.conflict_report}
              <div class="conflict-inline">
                <div class="conflict-inline__head">
                  <svg width="12" height="12" viewBox="0 0 12 12" fill="none"
                    ><path
                      d="M6 1L11 10H1L6 1z"
                      stroke="currentColor"
                      stroke-width="1.1"
                      stroke-linejoin="round"
                    /><path
                      d="M6 4.5v2.5M6 8.5v.3"
                      stroke="currentColor"
                      stroke-width="1.1"
                      stroke-linecap="round"
                    /></svg
                  >
                  {m.conflict_report.summary}
                </div>

                {#if resolvingId === m.id}
                  <div class="resolve-form">
                    <div class="resolve-form__row">
                      <span class="resolve-form__label">Resolution strategy</span>
                      <div class="strategy-btns">
                        {#each ["accept", "rebase", "skip", "squash"] as const as s (s)}
                          <button
                            class="strategy-btn {resolveStrategy === s
                              ? 'strategy-btn--active'
                              : ''}"
                            onclick={() => (resolveStrategy = s)}
                            >{s.charAt(0).toUpperCase() + s.slice(1)}</button
                          >
                        {/each}
                      </div>
                    </div>
                    {#if resolveStrategy === "rebase" || resolveStrategy === "squash"}
                      <div class="resolve-form__row">
                        <label class="resolve-form__label" for="rt-{m.id}"
                          >Target migration ID</label
                        >
                        <input
                          id="rt-{m.id}"
                          class="field__input field__input--sm"
                          bind:value={resolveTarget}
                          placeholder="Migration UUID…"
                        />
                      </div>
                    {/if}
                    <div class="resolve-form__actions">
                      <button class="btn btn--sm btn--primary" onclick={() => resolveConflict(m)}
                        >Apply resolution</button
                      >
                      <button class="btn btn--sm btn--ghost" onclick={() => (resolvingId = null)}
                        >Cancel</button
                      >
                    </div>
                  </div>
                {:else}
                  <div class="conflict-actions">
                    <button class="btn btn--sm btn--danger" onclick={() => (resolvingId = m.id)}>
                      <svg width="11" height="11" viewBox="0 0 11 11" fill="none"
                        ><path
                          d="M2 9L9 2M5.5 2H9v3.5"
                          stroke="currentColor"
                          stroke-width="1.1"
                          stroke-linecap="round"
                          stroke-linejoin="round"
                        /></svg
                      >
                      Resolve conflict
                    </button>
                  </div>
                {/if}
              </div>
            {/if}
          </div>

          <!-- Right: action buttons -->
          {#if !isReadOnly}
            <div class="card__actions">
              <!-- View -->
              <button
                class="card-btn"
                onclick={() => goto(`/w/${slug}/connections/${connId}/migrations/${m.id}`)}
                title="View details"
              >
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none"
                  ><circle cx="7" cy="7" r="5" stroke="currentColor" stroke-width="1.1" /><path
                    d="M7 5v4M7 4v.3"
                    stroke="currentColor"
                    stroke-width="1.3"
                    stroke-linecap="round"
                  /></svg
                >
              </button>

              <!-- Apply -->
              {#if api.engine.migrations.canApply(m)}
                <button
                  class="card-btn card-btn--apply"
                  onclick={() => applyOne(m)}
                  disabled={applyControlsDisabled}
                  title="Apply"
                >
                  {#if applyingId === m.id}
                    <span class="spin spin--sm"></span>
                  {:else}
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="none"
                      ><path
                        d="M2 7h10M7 3l4 4-4 4"
                        stroke="currentColor"
                        stroke-width="1.3"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      /></svg
                    >
                  {/if}
                </button>
              {/if}

              <!-- Rollback -->
              {#if isApplied && m.down_sql}
                <button
                  class="card-btn card-btn--rollback"
                  onclick={() => rollbackOne(m)}
                  disabled={applyControlsDisabled}
                  title="Roll back"
                >
                  {#if rollingBackId === m.id}
                    <span class="spin spin--sm"></span>
                  {:else}
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="none"
                      ><path
                        d="M12 7H4M7 3l-4 4 4 4"
                        stroke="currentColor"
                        stroke-width="1.3"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      /></svg
                    >
                  {/if}
                </button>
              {/if}

              <!-- Delete -->
              {#if !m.applied}
                <button
                  class="card-btn card-btn--delete"
                  onclick={() => deleteOne(m)}
                  disabled={!!deletingId}
                  title="Delete"
                >
                  {#if deletingId === m.id}
                    <span class="spin spin--sm"></span>
                  {:else}
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="none"
                      ><path
                        d="M2 3.5h10l-.8 7a1 1 0 0 1-1 .9H3.8a1 1 0 0 1-1-.9L2 3.5z"
                        stroke="currentColor"
                        stroke-width="1.1"
                        stroke-linejoin="round"
                      /><path
                        d="M1 3.5h12M4.5 3.5V2.5a.5.5 0 0 1 .5-.5h4a.5.5 0 0 1 .5.5v1"
                        stroke="currentColor"
                        stroke-width="1.1"
                        stroke-linecap="round"
                      /></svg
                    >
                  {/if}
                </button>
              {/if}
            </div>
          {:else}
            <div class="card__actions">
              <button
                class="card-btn"
                onclick={() => goto(`/w/${slug}/connections/${connId}/migrations/${m.id}`)}
                title="View"
              >
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none"
                  ><circle cx="7" cy="7" r="5" stroke="currentColor" stroke-width="1.1" /><path
                    d="M7 5v4M7 4v.3"
                    stroke="currentColor"
                    stroke-width="1.3"
                    stroke-linecap="round"
                  /></svg
                >
              </button>
            </div>
          {/if}
        </article>
      {/each}
    </div>
  {/if}
</div>

<!-- ═══════════════════════════════════════
     APPLY-ALL CONFIRM MODAL
══════════════════════════════════════════ -->
{#if confirmApplyAll}
  <div
    class="modal-backdrop"
    role="presentation"
    tabindex="-1"
    onclick={() => (confirmApplyAll = false)}
    onkeydown={(e) => e.key === "Escape" && (confirmApplyAll = false)}
  >
    <div
      class="modal"
      role="dialog"
      aria-modal="true"
      tabindex="-1"
      onclick={(e) => e.stopPropagation()}
      onkeydown={(e) => e.stopPropagation()}
    >
      <div class="modal__head">
        <div class="modal__icon modal__icon--warning">
          <svg width="22" height="22" viewBox="0 0 22 22" fill="none"
            ><path
              d="M11 2L20.5 19H1.5L11 2z"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linejoin="round"
            /><path
              d="M11 9v5M11 15.5v.5"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
            /></svg
          >
        </div>
        <div>
          <h2 class="modal__title">
            Apply {applyQueue.length} active-path migration{applyQueue.length !== 1 ? "s" : ""}?
          </h2>
          <p class="modal__sub">
            Active path only. Archived branches, blocked migrations, lease-blocked migrations, and
            confirmation-gated migrations are untouched.
          </p>
        </div>
      </div>

      <div class="modal__body">
        <div class="modal__detail-list">
          <div class="modal__detail-item">
            <svg width="13" height="13" viewBox="0 0 13 13" fill="none"
              ><circle cx="6.5" cy="6.5" r="5" stroke="var(--success)" stroke-width="1.1" /><path
                d="M4 6.5l2 2 3-3"
                stroke="var(--success)"
                stroke-width="1.1"
                stroke-linecap="round"
                stroke-linejoin="round"
              /></svg
            >
            Each migration runs in a transaction — failure stops at that point.
          </div>
          <div class="modal__detail-item">
            <svg width="13" height="13" viewBox="0 0 13 13" fill="none"
              ><circle cx="6.5" cy="6.5" r="5" stroke="var(--warning)" stroke-width="1.1" /><path
                d="M6.5 4v3.5M6.5 8.5v.5"
                stroke="var(--warning)"
                stroke-width="1.1"
                stroke-linecap="round"
              /></svg
            >
            This runs on your live database. Ensure you have a recent backup in production.
          </div>
        </div>
      </div>

      <div class="modal__footer">
        <button class="btn btn--ghost" onclick={() => (confirmApplyAll = false)}>Cancel</button>
        <button class="btn btn--warning" onclick={applyAll} disabled={applyControlsDisabled}>
          Apply {applyQueue.length} migration{applyQueue.length !== 1 ? "s" : ""}
        </button>
      </div>
    </div>
  </div>
{/if}

<style>
  /* ════════════════════════════════════════
     TOKENS — all from app.css variables
  ════════════════════════════════════════ */
  .apply-lease-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.875rem 1rem;
    border: 1px solid color-mix(in oklab, var(--warning) 35%, var(--border));
    border-radius: var(--radius-lg);
    background: color-mix(in oklab, var(--warning) 8%, var(--surface));
  }

  .apply-lease-banner strong {
    display: block;
    color: var(--text-primary);
    font-size: 0.875rem;
  }

  .apply-lease-banner p {
    margin: 0.25rem 0 0;
    color: var(--text-muted);
    font-size: 0.8125rem;
  }

  .clr-active {
    color: var(--brand);
  }

  /* ════════════════════════════════════════
     PAGE SCAFFOLD
  ════════════════════════════════════════ */
  .pg {
    max-width: 1040px;
    margin: 0 auto;
    padding: 1.75rem 1.75rem 5rem;
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  /* ════════════════════════════════════════
     HEADER
  ════════════════════════════════════════ */
  .pg__header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    flex-wrap: wrap;
  }

  .pg__header-left {
    display: flex;
    align-items: center;
    gap: 1rem;
  }

  .pg__icon-wrap {
    width: 48px;
    height: 48px;
    border-radius: 12px;
    background: color-mix(in oklab, var(--brand) 10%, var(--surface));
    border: 1px solid color-mix(in oklab, var(--brand) 22%, var(--border));
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--brand);
    flex-shrink: 0;
    box-shadow: 0 0 0 4px color-mix(in oklab, var(--brand) 6%, transparent);
  }

  .pg__title {
    font-family: var(--font-mono);
    font-size: 1.375rem;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.025em;
    margin: 0 0 3px;
  }

  .pg__subtitle {
    font-size: 0.8125rem;
    color: var(--text-muted);
    margin: 0;
  }

  .pg__header-actions {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  /* ════════════════════════════════════════
     BANNERS
  ════════════════════════════════════════ */
  .banner {
    display: flex;
    align-items: flex-start;
    gap: 0.75rem;
    padding: 0.875rem 1.125rem;
    border-radius: 10px;
    border: 1px solid;
    font-size: 0.8125rem;
    line-height: 1.5;
    animation: slide-down 0.2s ease both;
  }

  .banner svg {
    flex-shrink: 0;
    margin-top: 1px;
  }

  .banner--error {
    background: color-mix(in oklab, var(--error) 7%, var(--surface));
    border-color: var(--error-border);
    color: var(--text-secondary);
  }
  .banner--error svg {
    color: var(--error);
  }

  .banner--warn {
    background: color-mix(in oklab, var(--warning) 7%, var(--surface));
    border-color: var(--warning-border);
    color: var(--text-secondary);
  }
  .banner--warn svg {
    color: var(--warning);
  }

  .banner--info {
    background: color-mix(in oklab, var(--info) 6%, var(--surface));
    border-color: var(--info-border);
    color: var(--text-secondary);
  }
  .banner--info svg {
    color: var(--info);
  }

  .banner > div {
    flex: 1;
  }
  .banner__title {
    font-weight: 700;
    color: var(--text-primary);
    margin: 0 0 2px;
  }
  .banner__body {
    margin: 0;
  }

  /* ════════════════════════════════════════
     CREATE FORM
  ════════════════════════════════════════ */
  .create-form {
    background: var(--surface);
    border: 1px solid var(--brand-border);
    border-radius: 14px;
    overflow: hidden;
    box-shadow: 0 0 0 4px color-mix(in oklab, var(--brand) 7%, transparent);
    animation: slide-down 0.2s ease both;
  }

  .create-form__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 1rem 1.25rem;
    border-bottom: 1px solid var(--border);
  }

  .create-form__title {
    font-size: 0.9375rem;
    font-weight: 700;
    color: var(--text-primary);
    display: flex;
    align-items: center;
    gap: 7px;
    margin: 0;
  }

  .create-form__body {
    padding: 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  .create-form__footer {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
    padding: 0.875rem 1.25rem;
    background: var(--surface-subtle);
    border-top: 1px solid var(--border);
  }

  .sql-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 1rem;
  }

  /* ════════════════════════════════════════
     FORM FIELDS
  ════════════════════════════════════════ */
  .field {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .field__label {
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--text-secondary);
    display: flex;
    align-items: center;
    gap: 5px;
  }

  .field__required {
    font-size: 0.5625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--brand);
    background: var(--brand-subtle);
    border: 1px solid var(--brand-border);
    padding: 1px 5px;
    border-radius: 3px;
  }

  .field__optional {
    font-size: 0.5625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--text-muted);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    padding: 1px 5px;
    border-radius: 3px;
  }

  .field__input {
    padding: 0.4375rem 0.75rem;
    font-family: var(--font-sans);
    font-size: 0.875rem;
    color: var(--text-primary);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 8px;
    outline: none;
    transition:
      border-color 0.15s,
      background 0.15s;
  }

  .field__input:focus {
    border-color: var(--brand);
    background: var(--surface);
  }

  .field__input--sm {
    font-size: 0.8125rem;
    padding: 0.3125rem 0.625rem;
  }
  .field__input::placeholder {
    color: var(--text-muted);
  }

  .field__textarea {
    padding: 0.625rem 0.75rem;
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    line-height: 1.65;
    color: var(--text-primary);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 8px;
    outline: none;
    resize: vertical;
    tab-size: 2;
    transition:
      border-color 0.15s,
      background 0.15s;
  }

  .field__textarea:focus {
    border-color: var(--brand);
    background: var(--surface);
  }
  .field__textarea::placeholder {
    color: var(--text-muted);
    font-style: italic;
  }

  .field__hint {
    font-size: 0.75rem;
    color: var(--text-muted);
    line-height: 1.4;
  }

  .field__error {
    padding: 0.5rem 0.625rem;
    border: 1px solid var(--error-border);
    border-radius: 8px;
    background: color-mix(in oklab, var(--error) 7%, var(--surface));
    color: var(--error);
    font-family: var(--font-mono);
    font-size: 0.75rem;
    line-height: 1.5;
    white-space: pre-wrap;
  }

  /* ════════════════════════════════════════
     TABS
  ════════════════════════════════════════ */
  .tabs {
    display: flex;
    gap: 0;
    border-bottom: 2px solid var(--border);
    overflow-x: auto;
    scrollbar-width: none;
  }
  .tabs::-webkit-scrollbar {
    display: none;
  }

  .tab {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    padding: 0.5rem 1rem;
    font-size: 0.875rem;
    font-weight: 500;
    color: var(--text-muted);
    background: none;
    border: none;
    border-bottom: 2px solid transparent;
    margin-bottom: -2px;
    cursor: pointer;
    white-space: nowrap;
    font-family: var(--font-sans);
    transition:
      color 0.15s,
      border-color 0.15s;
  }

  .tab:hover {
    color: var(--text-primary);
  }
  .tab--active {
    color: var(--brand);
    border-bottom-color: var(--brand);
    font-weight: 600;
  }
  .tab--muted {
    opacity: 0.6;
  }

  .tab__pill {
    font-size: 0.5625rem;
    font-weight: 700;
    padding: 1px 6px;
    border-radius: 999px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    color: var(--text-muted);
    min-width: 20px;
    text-align: center;
  }

  .tab__pill--accent {
    background: var(--brand-subtle);
    border-color: var(--brand-border);
    color: var(--brand);
  }

  /* ════════════════════════════════════════
     GROUP HEADER
  ════════════════════════════════════════ */
  .group-header {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--text-muted);
    letter-spacing: 0.03em;
    padding: 0.25rem 0;
  }

  .group-header__dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
  }

  .group-header__dot--active {
    background: var(--brand);
    box-shadow: 0 0 0 3px color-mix(in oklab, var(--brand) 20%, transparent);
  }

  /* ════════════════════════════════════════
     MIGRATION CARDS
  ════════════════════════════════════════ */
  .list {
    display: flex;
    flex-direction: column;
    gap: 0;
  }

  .card {
    display: flex;
    align-items: flex-start;
    gap: 0;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 0;
    margin-top: -1px;
    transition:
      border-color 0.15s,
      background 0.15s;
    position: relative;
  }

  .list .card:first-child {
    border-radius: 12px 12px 0 0;
  }
  .list .card:last-child {
    border-radius: 0 0 12px 12px;
  }
  .list .card:only-child {
    border-radius: 12px;
  }

  .card:hover {
    z-index: 1;
    border-color: var(--border-strong);
  }

  /* State-specific left border accent */
  .card--applied {
    border-left: 3px solid var(--success);
  }
  .card--pending {
    border-left: 3px solid var(--brand);
  }
  .card--conflict {
    border-left: 3px solid var(--error);
    background: color-mix(in oklab, var(--error) 2%, var(--surface));
  }
  .card--archived {
    border-left: 3px solid var(--border-strong);
    opacity: 0.75;
  }

  /* ─── Rail ─── */
  .card__rail {
    width: 40px;
    flex-shrink: 0;
    display: flex;
    align-items: flex-start;
    justify-content: center;
    padding: 1.125rem 0 0;
  }

  .card__rail-dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    border: 2px solid;
    background: var(--surface);
    flex-shrink: 0;
  }

  .card__rail-dot--applied {
    border-color: var(--success);
    background: var(--success);
  }
  .card__rail-dot--pending {
    border-color: var(--brand);
    background: var(--brand-subtle);
  }
  .card__rail-dot--conflict {
    border-color: var(--error);
    background: var(--error-subtle);
  }
  .card__rail-dot--archived {
    border-color: var(--border-strong);
    background: var(--surface-subtle);
  }
  .card__rail-dot--invalid {
    border-color: var(--text-muted);
    background: var(--surface-subtle);
    opacity: 0.5;
  }

  /* ─── Body ─── */
  .card__body {
    flex: 1;
    min-width: 0;
    padding: 0.875rem 0.875rem 0.875rem 0;
    display: flex;
    flex-direction: column;
    gap: 0.625rem;
  }

  .card__top {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .card__meta-row {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .card__label {
    font-family: var(--font-mono);
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--text-primary);
    background: none;
    border: none;
    padding: 0;
    cursor: pointer;
    text-align: left;
    line-height: 1.3;
    transition: color 0.12s;
  }
  .card__label:hover {
    color: var(--brand);
  }

  .card__dates {
    display: flex;
    align-items: center;
    gap: 1rem;
    flex-wrap: wrap;
    margin-top: 2px;
  }

  .card__error,
  .card__info {
    display: flex;
    align-items: flex-start;
    gap: 6px;
    font-size: 0.75rem;
    line-height: 1.4;
    margin-top: 2px;
  }

  .card__error {
    color: var(--error);
  }

  .card__info {
    color: var(--info);
  }

  .card__info--restore {
    color: var(--warning);
  }

  /* ─── Badges & pills ─── */
  .pill {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 8px;
    border-radius: 999px;
    font-size: 0.6875rem;
    font-weight: 700;
    border: 1px solid;
  }

  .pill__dot {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: currentColor;
  }

  .pill--applied {
    color: var(--success);
    background: var(--success-subtle);
    border-color: var(--success-border);
  }
  .pill--pending {
    color: var(--brand);
    background: var(--brand-subtle);
    border-color: var(--brand-border);
  }
  .pill--conflict {
    color: var(--error);
    background: var(--error-subtle);
    border-color: var(--error-border);
  }
  .pill--archived {
    color: var(--text-muted);
    background: var(--surface-subtle);
    border-color: var(--border);
  }
  .pill--invalid {
    color: var(--text-muted);
    background: var(--surface-subtle);
    border-color: var(--border);
    opacity: 0.6;
  }

  .gen-badge {
    font-size: 0.5625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--text-muted);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    padding: 1px 5px;
    border-radius: 3px;
  }

  .version {
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    color: var(--text-muted);
  }

  .order-num {
    font-family: var(--font-mono);
    font-size: 0.5625rem;
    color: var(--text-muted);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    padding: 1px 5px;
    border-radius: 3px;
    font-weight: 600;
  }

  .date-item {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 0.75rem;
    color: var(--text-muted);
  }

  .date-item--applied {
    color: var(--success);
  }

  .date-item--archived {
    font-style: italic;
    color: var(--text-muted);
    opacity: 0.7;
  }

  /* ─── Actions column ─── */
  .card__actions {
    display: flex;
    flex-direction: column;
    gap: 3px;
    padding: 0.875rem 0.875rem 0.875rem 0;
    flex-shrink: 0;
    align-self: flex-start;
  }

  .card-btn {
    width: 30px;
    height: 30px;
    border-radius: 7px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    color: var(--text-muted);
    cursor: pointer;
    transition: all 0.12s;
    font-family: var(--font-sans);
  }

  .card-btn:hover {
    color: var(--text-primary);
    border-color: var(--border-strong);
    background: var(--surface);
  }
  .card-btn:disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }

  .card-btn--apply {
    color: var(--success);
    border-color: var(--success-border);
    background: var(--success-subtle);
  }
  .card-btn--apply:hover {
    background: color-mix(in oklab, var(--success) 14%, transparent);
  }
  .card-btn--rollback {
    color: var(--warning);
    border-color: var(--warning-border);
    background: var(--warning-subtle);
  }
  .card-btn--rollback:hover {
    background: color-mix(in oklab, var(--warning) 14%, transparent);
  }
  .card-btn--delete {
    color: var(--error);
    border-color: var(--error-border);
    background: var(--error-subtle);
  }
  .card-btn--delete:hover {
    background: color-mix(in oklab, var(--error) 14%, transparent);
  }

  /* ═══════════════════════════════════════
     CONFLICT INLINE
  ══════════════════════════════════════════ */
  .conflict-inline {
    margin: 0.25rem 0 0;
    padding: 0.75rem 0.875rem;
    background: color-mix(in oklab, var(--error) 5%, var(--surface-subtle));
    border: 1px solid var(--error-border);
    border-radius: 8px;
    display: flex;
    flex-direction: column;
    gap: 0.625rem;
  }

  .conflict-inline__head {
    display: flex;
    align-items: flex-start;
    gap: 6px;
    font-size: 0.8125rem;
    color: var(--error);
    font-weight: 600;
    line-height: 1.4;
  }

  .conflict-actions {
    display: flex;
    gap: 7px;
  }

  .resolve-form {
    display: flex;
    flex-direction: column;
    gap: 0.625rem;
  }
  .resolve-form__row {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .resolve-form__label {
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--text-secondary);
  }
  .resolve-form__actions {
    display: flex;
    gap: 6px;
  }

  .strategy-btns {
    display: flex;
    gap: 4px;
    flex-wrap: wrap;
  }

  .strategy-btn {
    padding: 3px 10px;
    border-radius: 999px;
    font-size: 0.75rem;
    font-weight: 500;
    background: var(--surface);
    border: 1px solid var(--border);
    color: var(--text-secondary);
    cursor: pointer;
    font-family: var(--font-sans);
    transition: all 0.12s;
  }
  .strategy-btn:hover {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }
  .strategy-btn--active {
    background: var(--brand-subtle);
    border-color: var(--brand-border);
    color: var(--brand);
    font-weight: 600;
  }

  /* ════════════════════════════════════════
     BUTTONS
  ════════════════════════════════════════ */
  .btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.4375rem 0.875rem;
    border-radius: 8px;
    font-size: 0.8125rem;
    font-weight: 600;
    cursor: pointer;
    font-family: var(--font-sans);
    border: 1px solid transparent;
    transition: all 0.15s;
    white-space: nowrap;
  }

  .btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .btn--icon {
    padding: 0.4375rem;
  }
  .btn--sm {
    padding: 0.3125rem 0.625rem;
    font-size: 0.75rem;
  }

  .btn--primary {
    background: var(--brand);
    color: #fff;
    border-color: var(--brand);
  }
  .btn--primary:hover:not(:disabled) {
    background: var(--brand-hover);
    border-color: var(--brand-hover);
  }

  .btn--warning {
    background: color-mix(in oklab, var(--warning) 12%, var(--surface));
    color: var(--warning);
    border-color: var(--warning-border);
  }
  .btn--warning:hover:not(:disabled) {
    background: color-mix(in oklab, var(--warning) 18%, var(--surface));
  }

  .btn--ghost {
    background: transparent;
    color: var(--text-secondary);
    border-color: var(--border);
  }
  .btn--ghost:hover:not(:disabled) {
    background: var(--surface-subtle);
    border-color: var(--border-strong);
  }

  .btn--danger {
    background: var(--error-subtle);
    color: var(--error);
    border-color: var(--error-border);
  }
  .btn--danger:hover:not(:disabled) {
    background: color-mix(in oklab, var(--error) 15%, transparent);
  }

  /* ════════════════════════════════════════
     EMPTY STATE
  ════════════════════════════════════════ */
  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.875rem;
    padding: 4.5rem 2rem;
    text-align: center;
  }

  .empty__graphic {
    opacity: 0.45;
  }

  .empty__title {
    font-size: 1.0625rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
    font-family: var(--font-mono);
  }

  .empty__body {
    font-size: 0.875rem;
    color: var(--text-muted);
    margin: 0;
    max-width: 36ch;
    line-height: 1.6;
  }

  /* ════════════════════════════════════════
     SKELETONS
  ════════════════════════════════════════ */
  .skel-card {
    padding: 1rem 1.25rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 10px;
    animation: fade-in 0.3s ease both;
  }

  .skel {
    border-radius: 4px;
    background: linear-gradient(
      90deg,
      var(--surface-subtle) 25%,
      var(--border) 50%,
      var(--surface-subtle) 75%
    );
    background-size: 200% 100%;
    animation: shimmer 1.6s ease-in-out infinite;
  }

  .skel--xs {
    height: 10px;
    width: 30%;
  }
  .skel--sm {
    height: 12px;
    width: 60%;
  }
  .skel--md {
    height: 16px;
    width: 70%;
  }

  /* ════════════════════════════════════════
     MODAL
  ════════════════════════════════════════ */
  .modal-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.48);
    z-index: var(--z-modal);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 1.5rem;
    backdrop-filter: blur(3px);
    animation: fade-in 0.15s ease both;
  }

  .modal {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 16px;
    width: 100%;
    max-width: 440px;
    overflow: hidden;
    box-shadow: var(--shadow-xl);
    animation: scale-in 0.18s ease both;
  }

  .modal__head {
    display: flex;
    align-items: flex-start;
    gap: 1rem;
    padding: 1.25rem 1.5rem;
    border-bottom: 1px solid var(--border);
  }

  .modal__icon {
    width: 46px;
    height: 46px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .modal__icon--warning {
    background: color-mix(in oklab, var(--warning) 12%, transparent);
    border: 2px solid color-mix(in oklab, var(--warning) 30%, transparent);
    color: var(--warning);
  }

  .modal__title {
    font-size: 0.9375rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0 0 3px;
    font-family: var(--font-mono);
  }

  .modal__sub {
    font-size: 0.8125rem;
    color: var(--text-muted);
    margin: 0;
  }

  .modal__body {
    padding: 1.25rem 1.5rem;
  }

  .modal__detail-list {
    display: flex;
    flex-direction: column;
    gap: 0.625rem;
  }

  .modal__detail-item {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    font-size: 0.875rem;
    color: var(--text-secondary);
    line-height: 1.5;
  }

  .modal__detail-item svg {
    flex-shrink: 0;
    margin-top: 2px;
  }

  .modal__footer {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
    padding: 1rem 1.5rem;
    background: var(--surface-subtle);
    border-top: 1px solid var(--border);
  }

  /* ════════════════════════════════════════
     SPINNERS & ANIMATIONS
  ════════════════════════════════════════ */
  .spin {
    width: 13px;
    height: 13px;
    border: 1.5px solid rgba(255, 255, 255, 0.3);
    border-top-color: #fff;
    border-radius: 50%;
    animation: rotate 0.6s linear infinite;
    flex-shrink: 0;
  }

  .spin--sm {
    width: 11px;
    height: 11px;
    border-width: 1.3px;
  }

  .spinning {
    animation: rotate 0.8s linear infinite;
  }

  @keyframes rotate {
    to {
      transform: rotate(360deg);
    }
  }

  @keyframes shimmer {
    0% {
      background-position: 200% 0;
    }
    100% {
      background-position: -200% 0;
    }
  }

  @keyframes fade-in {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }

  @keyframes scale-in {
    from {
      transform: scale(0.96);
      opacity: 0;
    }
    to {
      transform: scale(1);
      opacity: 1;
    }
  }

  @keyframes slide-down {
    from {
      opacity: 0;
      transform: translateY(-6px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  /* ════════════════════════════════════════
     RESPONSIVE
  ════════════════════════════════════════ */
  @media (max-width: 640px) {
    .pg {
      padding: 1rem 1rem 3rem;
    }
    .sql-grid {
      grid-template-columns: 1fr;
    }
    .card {
      flex-direction: column;
    }
    .card__rail {
      flex-direction: row;
      width: 100%;
      padding: 0.875rem 0.875rem 0 0.875rem;
      align-items: center;
    }
    .card__actions {
      flex-direction: row;
      padding: 0 0.875rem 0.875rem;
      align-self: auto;
    }
    .card__body {
      padding-right: 0.875rem;
    }
    .pg__header {
      flex-direction: column;
    }
    .pg__header-actions {
      width: 100%;
    }
  }
</style>
