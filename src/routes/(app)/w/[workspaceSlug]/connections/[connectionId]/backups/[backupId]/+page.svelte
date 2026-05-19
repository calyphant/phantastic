<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/backups/[backupId]/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { goto } from "$app/navigation";
  import { onMount, onDestroy } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import PendingChangeBanners from "$lib/components/PendingChangeBanners.svelte";
  import SchemaChangeStatePanel from "$lib/components/SchemaChangeStatePanel.svelte";
  import { toast } from "$lib/stores/toast.svelte";
  import {
    addSchemaLifecycleListeners,
    applyLeaseFromLifecycle,
    isApplyLeaseActive,
    lifecycleMatchesConnection,
    removeSchemaLifecycleListeners,
    shouldPollApplyStatusFromLifecycle,
    shouldRefreshSchemaFromLifecycle,
  } from "$lib/utils/schema-lifecycle";
  import { workspaceScopedStatusMessage } from "$lib/utils/workspace-api-errors";
  import type {
    BackupRecord,
    BackupRestorePhase1Result,
    BackupRestorePhase2Result,
    Connection,
    ApplyLeaseState,
    PendingSchemaChange,
    SchemaChangeResult,
  } from "$lib/api";

  const api = createCalyphantApi({ baseUrl: "/api/v1" });
  const conn = $derived($page.data?.connection as Connection | undefined);
  const connId = $derived($page.data?.connectionId as string);
  const slug = $derived($page.data?.workspaceSlug as string);
  const backupId = $derived(($page.params as Record<string, string>).backupId);
  const user = $derived($page.data?.user);

  // ── State ──
  let backup = $state<BackupRecord | null>(null);
  let loading = $state(true);
  let fetchError = $state("");

  // ── Restore flow ──
  type RestorePhase = "idle" | "phase1_loading" | "phase1_done" | "phase2_loading" | "phase2_done";
  let restorePhase = $state<RestorePhase>("idle");
  let phase1Result = $state<BackupRestorePhase1Result | null>(null);
  let phase2Result = $state<BackupRestorePhase2Result | null>(null);
  let restoreSessionId = $state<string | null>(null);
  let selectedStrategy = $state<"skip" | "overwrite" | "review" | null>(null);
  let restoreJobId = $state<string | null>(null);
  let restoreJobStatus = $state<string>("PENDING");
  let restorePollTimer: ReturnType<typeof setInterval> | null = null;
  let restoreError = $state("");
  let pendingChanges = $state<PendingSchemaChange[]>([]);
  let applyStatusState = $state<ApplyLeaseState | null>(null);
  let applyStatusTimer: ReturnType<typeof setInterval> | null = null;
  let pollingApplyStatus = $state(false);
  const strategyOptions: Array<
    [value: "skip" | "overwrite" | "review", label: string, description: string]
  > = [
    ["skip", "Skip conflicts", "Keep existing rows. Only import new ones that don't clash."],
    ["overwrite", "Overwrite", "Replace conflicting rows with the backup version."],
    ["review", "Review per row", "You pick what to keep for each conflict."],
  ];

  // ── Download state ──
  let downloading = $state(false);
  let downloadPart = $state(1);

  // ── Confirm dialogs ──
  let showRestoreConfirm = $state(false);
  let showPhase2Confirm = $state(false);

  // ── Tier check ──
  const connectionApplyLeaseActive = $derived(isApplyLeaseActive(applyStatusState));

  const isBuilderPlus = $derived(
    ["builder", "team", "mega_team", "enterprise"].includes(user?.tier ?? "")
  );


  function restoreCanonicalSchemaChange(result: BackupRestorePhase2Result): SchemaChangeResult {
    const migrationId = result.migration_id ?? result.restore_migration_id;
    const rollbackManual = !result.down_sql;
    const canonical: Partial<SchemaChangeResult> = result.schema_change ?? {};
    return {
      ...canonical,
      status: canonical.status ?? "applied",
      code: canonical.code ?? "backup_restore_completed",
      message:
        canonical.message ??
        `Restored ${result.restored_tables.length} table${result.restored_tables.length === 1 ? "" : "s"}.`,
      migration_id: canonical.migration_id ?? migrationId,
      migration_version: canonical.migration_version ?? result.migration_version ?? result.schema_version,
      migration_label: canonical.migration_label ?? result.migration_label ?? "Backup restore",
      parent_id: canonical.parent_id ?? result.parent_id ?? null,
      series_id: canonical.series_id ?? result.series_id ?? null,
      pending_predecessor_count:
        canonical.pending_predecessor_count ?? result.pending_predecessor_count ?? undefined,
      source_domain: canonical.source_domain ?? "backups.restore",
      source_action: canonical.source_action ?? "restore",
      generated_by: canonical.generated_by ?? result.generated_by ?? "restore",
      backup_id: canonical.backup_id ?? result.backup_id ?? backupId,
      restore_session_id: canonical.restore_session_id ?? result.restore_session_id ?? restoreSessionId,
      restore_backup_id: canonical.restore_backup_id ?? result.restore_backup_id ?? backupId,
      rollback_unavailable_reason:
        canonical.rollback_unavailable_reason ?? result.rollback_unavailable_reason ?? null,
      affected_objects:
        canonical.affected_objects ??
        result.restored_tables.map((table) => ({ type: "table", name: table, operation: "restore" })),
      warnings: [
        ...(canonical.warnings ?? []),
        ...(result.audit_warning
          ? [{ code: "audit_warning", message: "Restore completed with an audit warning." }]
          : []),
        ...(rollbackManual
          ? [
              {
                code: "RESTORE_ROLLBACK_MANUAL",
                message:
                  result.rollback_unavailable_reason ??
                  "No executable rollback SQL was returned for this restore record.",
              },
            ]
          : []),
      ],
      applied: canonical.applied ?? true,
      advisory_only: canonical.advisory_only ?? result.advisory_only ?? rollbackManual,
    } satisfies SchemaChangeResult;
  }

  function restoreContract(result: BackupRestorePhase2Result): Record<string, unknown> {
    return restoreCanonicalSchemaChange(result);
  }

  function restoreMigrationHref(result: BackupRestorePhase2Result): string {
    const canonical = restoreCanonicalSchemaChange(result);
    const migrationId = canonical.migration_id ?? result.migration_id ?? result.restore_migration_id;
    return migrationId
      ? `/w/${slug}/connections/${connId}/migrations/${migrationId}`
      : `/w/${slug}/connections/${connId}/migrations`;
  }

  function applyScopedError(status: number | undefined, fallback: string): string {
    const scoped = workspaceScopedStatusMessage(status);
    const msg = scoped?.message ?? fallback;
    if (scoped) toast.error(scoped.title, scoped.message);
    return msg;
  }

  // ── Load backup ──
  async function loadBackup() {
    loading = true;
    fetchError = "";
    try {
      const res = await api.engine.backups.list(connId);
      if (res.ok) {
        const found = (res.data.backups ?? []).find((b) => b.id === backupId);
        if (found) {
          backup = found;
        } else {
          fetchError = "Backup not found.";
        }
      } else {
        fetchError = applyScopedError(res.meta.status, res.error.error ?? "Couldn't load backup.");
      }
    } catch {
      fetchError = "Network error.";
    } finally {
      loading = false;
    }
  }

  // ── Phase 1: scan for conflicts ──
  async function startRestore() {
    if (!backup || backup.status !== "completed") return;
    restorePhase = "phase1_loading";
    restoreError = "";
    showRestoreConfirm = false;

    try {
      const res = await api.engine.backups.restore(connId, backupId, {
        strategy: null,
      });

      if (res.ok) {
        const data = res.data as unknown as { result?: BackupRestorePhase1Result; status?: string };
        // Phase 1 returns immediately with conflict info
        if (data.result && (data.result as BackupRestorePhase1Result).phase === 1) {
          phase1Result = data.result as BackupRestorePhase1Result;
          restoreSessionId = phase1Result.restore_session_id;
          restorePhase = "phase1_done";
        } else {
          const directResult = (res.data as unknown as { result?: BackupRestorePhase2Result })
            .result;
          if (directResult?.phase === 2) phase2Result = directResult;
          // No conflicts — treat as direct success
          restorePhase = "phase2_done";
        }
      } else {
        restoreError = applyScopedError(res.meta.status, res.error.error ?? "Restore scan failed.");
        restorePhase = "idle";
      }
    } catch {
      restoreError = "Network error during restore.";
      restorePhase = "idle";
    }
  }

  async function loadPendingChanges() {
    if (!connId) return;
    const result = await api.engine.schema.pendingChanges(connId, { schema_name: "public" });
    if (result.ok) pendingChanges = result.data.pending_schema_changes ?? [];
  }

  async function refreshApplyStatus(): Promise<ApplyLeaseState | null> {
    if (!connId || pollingApplyStatus) return applyStatusState;
    pollingApplyStatus = true;
    try {
      const result = await api.engine.migrations.applyStatus(connId);
      if (result.ok) applyStatusState = result.data;
    } finally {
      pollingApplyStatus = false;
    }
    return applyStatusState;
  }

  function startApplyStatusPolling() {
    if (applyStatusTimer) return;
    applyStatusTimer = setInterval(async () => {
      const state = await refreshApplyStatus();
      if (restorePhase !== "phase2_loading" && !isApplyLeaseActive(state)) stopApplyStatusPolling();
    }, 1500);
  }

  function stopApplyStatusPolling() {
    if (!applyStatusTimer) return;
    clearInterval(applyStatusTimer);
    applyStatusTimer = null;
  }

  async function ensureApplyLeaseAvailable(): Promise<boolean> {
    const state = await refreshApplyStatus();
    if (!isApplyLeaseActive(state)) return true;
    startApplyStatusPolling();
    toast.warning(
      "Migration apply in progress",
      "Wait for the active apply lease before restoring a backup."
    );
    return false;
  }

  function handleLifecycleEvent(event: Event) {
    if (!lifecycleMatchesConnection(event, connId)) return;
    const lease = applyLeaseFromLifecycle(event);
    if (lease !== undefined) applyStatusState = lease ?? null;
    if (shouldPollApplyStatusFromLifecycle(event) || isApplyLeaseActive(applyStatusState))
      startApplyStatusPolling();
    if (shouldRefreshSchemaFromLifecycle(event)) loadPendingChanges();
  }

  // ── Phase 2: execute restore ──
  async function executeRestore() {
    if (!restoreSessionId || !selectedStrategy || !(await ensureApplyLeaseAvailable())) return;
    restorePhase = "phase2_loading";
    startApplyStatusPolling();
    showPhase2Confirm = false;

    try {
      const res = await api.engine.backups.restore(connId, backupId, {
        strategy: selectedStrategy,
        restore_session_id: restoreSessionId,
      });

      if (res.ok) {
        const data = res.data as unknown as { job_id?: string };
        if (data.job_id) {
          restoreJobId = data.job_id;
          restoreJobStatus = "PENDING";
          startRestorePoll();
        } else {
          const directResult = (res.data as unknown as { result?: BackupRestorePhase2Result })
            .result;
          if (directResult?.phase === 2) phase2Result = directResult;
          restorePhase = "phase2_done";
          toast.success("Restore complete", "Your data has been restored.");
        }
      } else {
        restoreError = applyScopedError(res.meta.status, res.error.error ?? "Restore failed.");
        restorePhase = "phase1_done";
      }
    } catch {
      restoreError = "Network error during restore.";
      restorePhase = "phase1_done";
    }
  }

  function startRestorePoll() {
    if (restorePollTimer) return;
    restorePollTimer = setInterval(async () => {
      if (!restoreJobId) return;
      try {
        const res = await api.engine.backups.restoreStatus(restoreJobId);
        if (res.ok) {
          restoreJobStatus = res.data.status;
          if (res.data.status === "COMPLETED") {
            stopRestorePoll();
            restorePhase = "phase2_done";
            phase2Result = res.data.result as BackupRestorePhase2Result;
            toast.success("Restore complete", "Your database has been restored.");
          } else if (res.data.status === "FAILED" || res.data.status === "TIMEOUT") {
            stopRestorePoll();
            restoreError = res.data.error ?? "Restore job failed.";
            restorePhase = "phase1_done";
          }
        } else {
          restoreError = applyScopedError(
            res.meta.status,
            "Restore status unavailable in this workspace."
          );
          stopRestorePoll();
          restorePhase = "phase1_done";
        }
      } catch {
        // silent poll error
      }
    }, 2000);
  }

  function stopRestorePoll() {
    if (restorePollTimer) {
      clearInterval(restorePollTimer);
      restorePollTimer = null;
    }
  }

  function resetRestore() {
    restorePhase = "idle";
    phase1Result = null;
    phase2Result = null;
    restoreSessionId = null;
    selectedStrategy = null;
    restoreJobId = null;
    restoreJobStatus = "PENDING";
    restoreError = "";
    showPhase2Confirm = false;
  }

  async function goToBackups() {
    await goto(`/w/${slug}/connections/${connId}/backups`);
  }

  // ── Download ──
  async function downloadBackup(part = 1) {
    downloading = true;
    try {
      const res = await api.engine.backups.download(connId, backupId, part);
      if (res.ok) {
        const totalParts = res.data.total_parts;
        const a = document.createElement("a");
        a.href = res.data.url;
        a.download = "";
        a.target = "_blank";
        document.body.appendChild(a);
        a.click();
        a.remove();
        toast.success("Download started", `Part ${part} of ${totalParts}`);
      } else {
        const scoped = workspaceScopedStatusMessage(res.meta.status);
        if (scoped) toast.error(scoped.title, scoped.message);
        else toast.error("Download failed", res.error.error ?? "");
      }
    } catch {
      toast.error("Download failed", "Network error.");
    } finally {
      downloading = false;
    }
  }

  // ── Helpers ──
  function fmtBytes(bytes: number | null): string {
    if (!bytes) return "—";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1_048_576) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1_073_741_824) return `${(bytes / 1_048_576).toFixed(1)} MB`;
    return `${(bytes / 1_073_741_824).toFixed(2)} GB`;
  }

  function fmtDate(iso: string | null): string {
    if (!iso) return "—";
    return new Date(iso).toLocaleDateString("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function fmtRelative(iso: string | null): string {
    if (!iso) return "—";
    const diff = Date.now() - new Date(iso).getTime();
    const mins = Math.floor(diff / 60_000);
    const hrs = Math.floor(diff / 3_600_000);
    const days = Math.floor(diff / 86_400_000);
    if (mins < 1) return "just now";
    if (mins < 60) return `${mins}m ago`;
    if (hrs < 24) return `${hrs}h ago`;
    return `${days}d ago`;
  }

  const statusMeta: Record<string, { label: string; color: string }> = {
    pending: { label: "Pending", color: "var(--text-muted)" },
    running: { label: "Running", color: "var(--brand)" },
    completed: { label: "Completed", color: "var(--success)" },
    failed: { label: "Failed", color: "var(--error)" },
    restored: { label: "Restored", color: "var(--info)" },
  };

  const conflictCount = $derived(
    phase1Result
      ? Object.values(phase1Result.conflict_report).reduce((sum, c) => sum + c.conflicting_count, 0)
      : 0
  );

  const totalNewRows = $derived(
    phase1Result
      ? Object.values(phase1Result.conflict_report).reduce((sum, c) => sum + c.new_rows, 0)
      : 0
  );

  onMount(() => {
    loadBackup();
    loadPendingChanges();
    refreshApplyStatus();
    addSchemaLifecycleListeners(handleLifecycleEvent);
  });
  onDestroy(() => {
    stopRestorePoll();
    stopApplyStatusPolling();
    removeSchemaLifecycleListeners(handleLifecycleEvent);
  });
</script>

<svelte:head>
  <title>Backup Detail — {conn?.name ?? "Connection"}</title>
</svelte:head>

<!-- ── Phase 1 Confirm Dialog ── -->
{#if showRestoreConfirm}
  <div class="overlay" role="dialog" aria-modal="true">
    <div class="dialog">
      <div class="dialog__head">
        <div class="dialog__icon dialog__icon--warn">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
            <path
              d="M8 2L14 13H2L8 2z"
              stroke="var(--warning)"
              stroke-width="1.4"
              stroke-linejoin="round"
            />
            <path
              d="M8 6v3M8 11v.5"
              stroke="var(--warning)"
              stroke-width="1.4"
              stroke-linecap="round"
            />
          </svg>
        </div>
        <h3 class="dialog__title">Restore this backup?</h3>
      </div>
      <div class="dialog__body">
        <p class="dialog__desc">
          We'll scan your database first and show you exactly what would change before anything
          happens. Nothing gets applied until you say go.
        </p>
        <div class="info-box info-box--warn">
          <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
            <circle cx="6.5" cy="6.5" r="5.5" stroke="var(--warning)" stroke-width="1.1" />
            <path
              d="M6.5 4v3M6.5 8.5v.4"
              stroke="var(--warning)"
              stroke-width="1.2"
              stroke-linecap="round"
            />
          </svg>
          <p>
            Restore applies to <strong>{conn?.database}</strong> on <strong>{conn?.host}</strong>.
            Make sure you're on the right connection.
          </p>
        </div>
      </div>
      <div class="dialog__footer">
        <button class="btn-ghost" onclick={() => (showRestoreConfirm = false)}>Cancel</button>
        <button class="btn-warn" onclick={startRestore}>
          <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
            <path
              d="M6.5 11.5V5M3.5 8 6.5 5 9.5 8M1.5 1.5h10"
              stroke="currentColor"
              stroke-width="1.3"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
          Scan & preview
        </button>
      </div>
    </div>
  </div>
{/if}

<!-- ── Phase 2 Confirm Dialog ── -->
{#if showPhase2Confirm && selectedStrategy}
  <div class="overlay" role="dialog" aria-modal="true">
    <div class="dialog">
      <div class="dialog__head">
        <div class="dialog__icon dialog__icon--error">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
            <circle cx="8" cy="8" r="6.5" stroke="var(--error)" stroke-width="1.3" />
            <path
              d="M8 5v3.5M8 10.5v.5"
              stroke="var(--error)"
              stroke-width="1.4"
              stroke-linecap="round"
            />
          </svg>
        </div>
        <h3 class="dialog__title">Apply restore?</h3>
      </div>
      <div class="dialog__body">
        <p class="dialog__desc">
          Strategy: <strong class="strategy-chip">{selectedStrategy}</strong>. This runs in the
          background — rows will be written to your database.
        </p>
        {#if conflictCount > 0}
          <div class="info-box info-box--error">
            <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
              <circle cx="6.5" cy="6.5" r="5.5" stroke="var(--error)" stroke-width="1.1" />
              <path
                d="M6.5 4v3M6.5 8.5v.4"
                stroke="var(--error)"
                stroke-width="1.2"
                stroke-linecap="round"
              />
            </svg>
            <p>
              {conflictCount} conflicting rows will be handled using "<strong
                >{selectedStrategy}</strong
              >".
            </p>
          </div>
        {/if}
      </div>
      <div class="dialog__footer">
        <button class="btn-ghost" onclick={() => (showPhase2Confirm = false)}>Back</button>
        <button class="btn-danger" onclick={executeRestore} disabled={connectionApplyLeaseActive}>
          Apply restore
        </button>
      </div>
    </div>
  </div>
{/if}

<div class="bd-page">
  <PendingChangeBanners
    changes={pendingChanges}
    connectionId={connId}
    workspaceSlug={slug}
    title="Restore pending changes"
    emptyTitle=""
    onrefresh={loadPendingChanges}
  />
  <!-- ── Back breadcrumb ── -->
  <div class="breadcrumb">
    <a href="/w/{slug}/connections/{connId}/backups" class="breadcrumb__link">
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
        <path
          d="M9 2L4 7l5 5"
          stroke="currentColor"
          stroke-width="1.3"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
      Backups
    </a>
    <span class="breadcrumb__sep">/</span>
    <span class="breadcrumb__current">Detail</span>
  </div>

  {#if loading}
    <div class="loading-state">
      <svg width="32" height="32" viewBox="0 0 32 32" fill="none" class="spin">
        <circle cx="16" cy="16" r="13" stroke="var(--border)" stroke-width="2.5" />
        <path
          d="M16 3a13 13 0 0 1 13 13"
          stroke="var(--brand)"
          stroke-width="2.5"
          stroke-linecap="round"
        />
      </svg>
      <p>Loading backup…</p>
    </div>
  {:else if fetchError}
    <div class="error-state">
      <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
        <circle cx="10" cy="10" r="8.5" stroke="var(--error)" stroke-width="1.3" />
        <path
          d="M10 6v4.5M10 13v.5"
          stroke="var(--error)"
          stroke-width="1.5"
          stroke-linecap="round"
        />
      </svg>
      <p>{fetchError}</p>
      <button class="btn-ghost" onclick={loadBackup}>Retry</button>
    </div>
  {:else if backup}
    {@const sm = statusMeta[backup.status] ?? { label: backup.status, color: "var(--text-muted)" }}

    <!-- ── Header ── -->
    <div class="bd-header">
      <div class="bd-header__left">
        <div class="bd-icon">
          <svg width="22" height="22" viewBox="0 0 22 22" fill="none">
            <path
              d="M11 3v11M6 9l5 5 5-5M3 18h16"
              stroke="var(--brand)"
              stroke-width="1.6"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </div>
        <div>
          <h1 class="bd-header__title">{backup.label}</h1>
          <div class="bd-header__meta">
            <span class="status-pill" style="--sc:{sm.color}">
              <span class="status-dot" class:pulse={backup.status === "running"}></span>
              {sm.label}
            </span>
            <span class="meta-sep">·</span>
            <span class="meta-text">{fmtRelative(backup.created_at)}</span>
            <span class="meta-sep">·</span>
            <span class="meta-text mono">{backup.format === "calyph" ? ".calyph" : ".sql"}</span>
          </div>
        </div>
      </div>

      <!-- Actions -->
      <div class="bd-header__actions">
        <a href="/w/{slug}/connections/{connId}/backups/{backupId}/diff" class="btn-outline">
          <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
            <path
              d="M1.5 4h10M1.5 8.5h10M4 1.5v10M9 1.5v10"
              stroke="currentColor"
              stroke-width="1.2"
              stroke-linecap="round"
            />
          </svg>
          Compare schemas
        </a>

        {#if backup.status === "completed"}
          {#if backup.part_count > 1}
            <div class="part-download-wrap">
              {#each { length: backup.part_count } as _, i (i)}
                <button
                  class="btn-outline"
                  onclick={() => downloadBackup(i + 1)}
                  disabled={downloading}
                >
                  {#if downloading && downloadPart === i + 1}
                    <span class="spin-xs"></span>
                  {:else}
                    <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                      <path
                        d="M6.5 1.5v7M3.5 6 6.5 9l3-3M1 11.5h11"
                        stroke="currentColor"
                        stroke-width="1.3"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      />
                    </svg>
                  {/if}
                  Part {i + 1}
                </button>
              {/each}
            </div>
          {:else}
            <button class="btn-outline" onclick={() => downloadBackup(1)} disabled={downloading}>
              {#if downloading}
                <span class="spin-xs"></span>
                Preparing…
              {:else}
                <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                  <path
                    d="M6.5 1.5v7M3.5 6 6.5 9l3-3M1 11.5h11"
                    stroke="currentColor"
                    stroke-width="1.3"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                </svg>
                Download
              {/if}
            </button>
          {/if}

          {#if restorePhase === "idle"}
            <button
              class="btn-primary"
              onclick={() => (showRestoreConfirm = true)}
              disabled={!isBuilderPlus}
            >
              <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                <path
                  d="M6.5 11.5V4M3.5 7 6.5 4 9.5 7M1 11.5h11"
                  stroke="currentColor"
                  stroke-width="1.3"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
              {isBuilderPlus ? "Restore" : "Builder+ required"}
            </button>
          {/if}
        {/if}
      </div>
    </div>

    <!-- ── Info cards ── -->
    <div class="info-grid">
      <div class="info-card">
        <span class="info-card__label">Created</span>
        <span class="info-card__value">{fmtDate(backup.created_at)}</span>
      </div>
      <div class="info-card">
        <span class="info-card__label">Size</span>
        <span class="info-card__value mono">{fmtBytes(backup.size_bytes)}</span>
      </div>
      <div class="info-card">
        <span class="info-card__label">Parts</span>
        <span class="info-card__value"
          >{backup.part_count} file{backup.part_count !== 1 ? "s" : ""}</span
        >
      </div>
      <div class="info-card">
        <span class="info-card__label">Format</span>
        <span class="info-card__value mono"
          >{backup.format === "calyph" ? "Calyphant" : "Plain SQL"}</span
        >
      </div>
      {#if backup.schema_version}
        <div class="info-card">
          <span class="info-card__label">Schema version</span>
          <span class="info-card__value mono">{backup.schema_version.slice(0, 12)}…</span>
        </div>
      {/if}
      {#if backup.total_rows}
        <div class="info-card">
          <span class="info-card__label">Total rows</span>
          <span class="info-card__value mono">{backup.total_rows.toLocaleString()}</span>
        </div>
      {/if}
    </div>

    {#if backup.error}
      <div class="error-banner">
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
          <circle cx="7" cy="7" r="5.5" stroke="var(--error)" stroke-width="1.1" />
          <path
            d="M7 4.5v2.5M7 9v.3"
            stroke="var(--error)"
            stroke-width="1.2"
            stroke-linecap="round"
          />
        </svg>
        <div>
          <p class="error-banner__title">This backup failed</p>
          <p class="error-banner__msg">{backup.error}</p>
        </div>
      </div>
    {/if}

    <!-- ── Restore flow ── -->
    {#if backup.status === "completed" && restorePhase !== "idle"}
      <div class="restore-panel">
        <div class="restore-panel__head">
          <div class="restore-panel__icon">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <path
                d="M8 13V6M5 9l3-3 3 3M2 13h12"
                stroke="var(--brand)"
                stroke-width="1.4"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </div>
          <div>
            <h2 class="restore-panel__title">Restore wizard</h2>
            <p class="restore-panel__sub">Two steps: scan first, then apply.</p>
          </div>
          {#if restorePhase !== "phase2_loading" && restorePhase !== "phase2_done"}
            <button
              class="restore-panel__cancel"
              onclick={resetRestore}
              aria-label="Cancel restore wizard"
              title="Cancel restore wizard"
            >
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                <path
                  d="M2 2l10 10M12 2L2 12"
                  stroke="currentColor"
                  stroke-width="1.4"
                  stroke-linecap="round"
                />
              </svg>
            </button>
          {/if}
        </div>

        <!-- Phase 1 loading -->
        {#if restorePhase === "phase1_loading"}
          <div class="restore-step restore-step--loading">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" class="spin">
              <circle cx="12" cy="12" r="10" stroke="var(--border)" stroke-width="2" />
              <path
                d="M12 2a10 10 0 0 1 10 10"
                stroke="var(--brand)"
                stroke-width="2"
                stroke-linecap="round"
              />
            </svg>
            <p>Scanning your database for conflicts…</p>
            <p class="restore-step__sub">This only reads — nothing is written yet.</p>
          </div>
        {/if}

        <!-- Phase 1 results -->
        {#if restorePhase === "phase1_done" && phase1Result}
          <div class="restore-step">
            {#if phase1Result.has_conflicts}
              <div class="conflict-summary">
                <div class="conflict-summary__header">
                  <div class="conflict-summary__icon">
                    <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                      <path
                        d="M8 1.5L14.5 12.5H1.5L8 1.5z"
                        stroke="var(--warning)"
                        stroke-width="1.3"
                        stroke-linejoin="round"
                      />
                      <path
                        d="M8 6v3M8 10.5v.5"
                        stroke="var(--warning)"
                        stroke-width="1.4"
                        stroke-linecap="round"
                      />
                    </svg>
                  </div>
                  <div>
                    <p class="conflict-summary__title">Found {conflictCount} conflicting rows</p>
                    <p class="conflict-summary__sub">
                      {totalNewRows} new rows ready to import across {Object.keys(
                        phase1Result.conflict_report
                      ).length} tables
                    </p>
                  </div>
                </div>

                <!-- Conflict table -->
                <div class="conflict-table-wrap">
                  <table class="conflict-table">
                    <thead>
                      <tr>
                        <th>Table</th>
                        <th>New rows</th>
                        <th>Conflicts</th>
                      </tr>
                    </thead>
                    <tbody>
                      {#each Object.entries(phase1Result.conflict_report) as [table, report] (table)}
                        <tr>
                          <td class="mono">{table}</td>
                          <td>{report.new_rows.toLocaleString()}</td>
                          <td>
                            <span
                              class="conflict-count"
                              class:conflict-count--zero={report.conflicting_count === 0}
                            >
                              {report.conflicting_count}
                            </span>
                          </td>
                        </tr>
                      {/each}
                    </tbody>
                  </table>
                </div>
              </div>

              <!-- Strategy picker -->
              <div class="strategy-section">
                <p class="strategy-section__label">How should we handle the conflicts?</p>
                <div class="strategy-options">
                  {#each strategyOptions as [val, label, desc] (val)}
                    <label
                      class="strategy-option {selectedStrategy === val
                        ? 'strategy-option--active'
                        : ''}"
                    >
                      <input
                        type="radio"
                        bind:group={selectedStrategy}
                        value={val}
                        class="sr-only"
                      />
                      <div class="strategy-option__dot"></div>
                      <div class="strategy-option__text">
                        <span class="strategy-option__label">{label}</span>
                        <span class="strategy-option__desc">{desc}</span>
                      </div>
                    </label>
                  {/each}
                </div>
              </div>
            {:else}
              <div class="no-conflicts">
                <div class="no-conflicts__icon">
                  <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
                    <path
                      d="M4 10l4 4 8-8"
                      stroke="var(--success)"
                      stroke-width="2"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    />
                  </svg>
                </div>
                <p class="no-conflicts__title">No conflicts found</p>
                <p class="no-conflicts__sub">
                  {totalNewRows} rows ready to import. Clean restore — no overwriting needed.
                </p>
              </div>
            {/if}

            {#if restoreError}
              <div class="inline-error">{restoreError}</div>
            {/if}

            <div class="restore-step__actions">
              <button class="btn-ghost" onclick={resetRestore}>Cancel</button>
              {#if phase1Result.has_conflicts}
                <button
                  class="btn-primary"
                  disabled={!selectedStrategy || connectionApplyLeaseActive}
                  onclick={() => (showPhase2Confirm = true)}
                >
                  Apply with "{selectedStrategy ?? "—"}"
                </button>
              {:else}
                <button
                  class="btn-primary"
                  onclick={() => {
                    selectedStrategy = "skip";
                    showPhase2Confirm = true;
                  }}
                >
                  Apply restore
                </button>
              {/if}
            </div>
          </div>
        {/if}

        <!-- Phase 2 loading -->
        {#if restorePhase === "phase2_loading"}
          <div class="restore-step restore-step--loading">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" class="spin">
              <circle cx="12" cy="12" r="10" stroke="var(--border)" stroke-width="2" />
              <path
                d="M12 2a10 10 0 0 1 10 10"
                stroke="var(--brand)"
                stroke-width="2"
                stroke-linecap="round"
              />
            </svg>
            <p>Applying restore…</p>
            <p class="restore-step__sub">
              Job status: <span class="job-status-badge">{restoreJobStatus}</span>
            </p>
          </div>
        {/if}

        <!-- Phase 2 done -->
        {#if restorePhase === "phase2_done"}
          <div class="restore-step restore-step--done">
            <div class="done-icon">
              <svg width="32" height="32" viewBox="0 0 32 32" fill="none">
                <circle cx="16" cy="16" r="13" stroke="var(--success)" stroke-width="2" />
                <path
                  d="M9 16l5 5 9-9"
                  stroke="var(--success)"
                  stroke-width="2.5"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
            </div>
            <p class="done-title">Restore complete!</p>
            {#if phase2Result}
              <div class="done-stats">
                <span>{phase2Result.restored_tables.length} tables restored</span>
                {#if phase2Result.restore_migration_id}
                  <span>Migration recorded</span>
                {/if}
              </div>
              <SchemaChangeStatePanel
                response={restoreContract(phase2Result)}
                title="Backup restore contract"
              />
              <div class="restore-migration-actions">
                <a class="btn-outline" href={restoreMigrationHref(phase2Result)}>
                  {phase2Result.migration_id || phase2Result.restore_migration_id
                    ? "Open restore migration"
                    : "Open migration timeline"}
                </a>
              </div>
            {/if}
            <button class="btn-outline" onclick={goToBackups}>Done</button>
          </div>
        {/if}
      </div>
    {/if}

    <!-- ── Help strip ── -->
    <div class="help-strip">
      <div class="help-item">
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
          <circle cx="7" cy="7" r="5.5" stroke="var(--info)" stroke-width="1.1" />
          <path
            d="M7 4.5v3M7 9.5v.3"
            stroke="var(--info)"
            stroke-width="1.2"
            stroke-linecap="round"
          />
        </svg>
        <p>
          Download links expire in 1 hour. If they stop working, just click download again to get a
          fresh one.
        </p>
      </div>
      <div class="help-item">
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
          <circle cx="7" cy="7" r="5.5" stroke="var(--info)" stroke-width="1.1" />
          <path
            d="M7 4.5v3M7 9.5v.3"
            stroke="var(--info)"
            stroke-width="1.2"
            stroke-linecap="round"
          />
        </svg>
        <p>
          Restores run in the background. The two-step process means nothing gets applied until
          you've reviewed and confirmed.
        </p>
      </div>
    </div>
  {/if}
</div>

<style>
  .bd-page {
    max-width: 960px;
    margin: 0 auto;
    padding: 1.75rem 1.5rem;
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
  }

  /* Breadcrumb */
  .breadcrumb {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.8125rem;
    color: var(--text-muted);
  }

  .breadcrumb__link {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--text-secondary);
    text-decoration: none;
    transition: color 0.15s;
  }
  .breadcrumb__link:hover {
    color: var(--brand);
  }

  .breadcrumb__sep {
    opacity: 0.4;
  }
  .breadcrumb__current {
    color: var(--text-primary);
    font-weight: 500;
  }

  /* Loading / error */
  .loading-state,
  .error-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.875rem;
    padding: 5rem 2rem;
    text-align: center;
    font-size: 0.875rem;
    color: var(--text-muted);
  }

  .spin {
    animation: spin 1s linear infinite;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  /* Header */
  .bd-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    flex-wrap: wrap;
  }

  .bd-header__left {
    display: flex;
    align-items: center;
    gap: 0.875rem;
    min-width: 0;
  }

  .bd-icon {
    width: 48px;
    height: 48px;
    border-radius: 12px;
    background: var(--brand-subtle);
    border: 1px solid var(--brand-border);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .bd-header__title {
    font-size: 1.375rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0 0 5px;
    font-family: var(--font-mono);
    letter-spacing: -0.02em;
  }

  .bd-header__meta {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .status-pill {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 2px 8px;
    border-radius: 999px;
    background: color-mix(in oklab, var(--sc) 12%, transparent);
    border: 1px solid color-mix(in oklab, var(--sc) 30%, transparent);
    font-size: 0.6875rem;
    font-weight: 600;
    color: var(--sc);
  }

  .status-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: currentColor;
    flex-shrink: 0;
  }

  .status-dot.pulse {
    animation: pulse-dot 2s ease-in-out infinite;
  }
  @keyframes pulse-dot {
    0%,
    100% {
      opacity: 1;
    }
    50% {
      opacity: 0.4;
    }
  }

  .meta-sep {
    opacity: 0.3;
    font-size: 0.75rem;
  }
  .meta-text {
    font-size: 0.8125rem;
    color: var(--text-muted);
  }
  .mono {
    font-family: var(--font-mono);
  }

  /* Header actions */
  .bd-header__actions {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
    flex-shrink: 0;
  }

  .part-download-wrap {
    display: flex;
    gap: 0.375rem;
  }

  /* Buttons */
  .btn-primary {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.5rem 1rem;
    background: var(--brand);
    color: #fff;
    border: none;
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 600;
    cursor: pointer;
    font-family: var(--font-sans);
    transition: background 0.15s;
    white-space: nowrap;
  }
  .btn-primary:hover:not(:disabled) {
    background: var(--brand-hover);
  }
  .btn-primary:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .btn-outline {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.4375rem 0.875rem;
    background: var(--surface);
    color: var(--text-secondary);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 500;
    cursor: pointer;
    font-family: var(--font-sans);
    text-decoration: none;
    transition:
      border-color 0.15s,
      color 0.15s;
    white-space: nowrap;
  }
  .btn-outline:hover:not(:disabled) {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }
  .btn-outline:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .btn-ghost {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.4375rem 0.875rem;
    background: none;
    color: var(--text-secondary);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 500;
    cursor: pointer;
    font-family: var(--font-sans);
  }
  .btn-ghost:hover {
    color: var(--text-primary);
  }

  .btn-warn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.5rem 1rem;
    background: color-mix(in oklab, var(--warning) 12%, var(--surface));
    color: var(--warning);
    border: 1px solid var(--warning-border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 600;
    cursor: pointer;
    font-family: var(--font-sans);
    transition: background 0.15s;
  }
  .btn-warn:hover {
    background: color-mix(in oklab, var(--warning) 20%, var(--surface));
  }

  .btn-danger {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.5rem 1rem;
    background: var(--error);
    color: #fff;
    border: none;
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 600;
    cursor: pointer;
    font-family: var(--font-sans);
  }
  .btn-danger:hover {
    filter: brightness(1.08);
  }

  /* Info grid */
  .info-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
    gap: 0.75rem;
  }

  .info-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    padding: 0.875rem 1rem;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .info-card__label {
    font-size: 0.625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--text-muted);
  }

  .info-card__value {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text-primary);
  }

  /* Error banner */
  .error-banner {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 1rem 1.25rem;
    background: color-mix(in oklab, var(--error) 7%, var(--surface));
    border: 1px solid var(--error-border);
    border-radius: var(--radius-lg);
  }

  .error-banner svg {
    flex-shrink: 0;
    margin-top: 1px;
  }

  .error-banner__title {
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--error);
    margin: 0 0 3px;
  }

  .error-banner__msg {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--text-secondary);
    margin: 0;
    word-break: break-all;
  }

  /* Restore panel */
  .restore-panel {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    overflow: hidden;
    animation: fade-in 0.2s ease both;
  }

  @keyframes fade-in {
    from {
      opacity: 0;
      transform: translateY(-4px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  .restore-panel__head {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 1rem 1.25rem;
    background: var(--surface-subtle);
    border-bottom: 1px solid var(--border);
  }

  .restore-panel__icon {
    width: 34px;
    height: 34px;
    border-radius: 8px;
    background: var(--brand-subtle);
    border: 1px solid var(--brand-border);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .restore-panel__title {
    font-size: 0.9375rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0 0 2px;
  }

  .restore-panel__sub {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
  }

  .restore-panel__cancel {
    margin-left: auto;
    width: 28px;
    height: 28px;
    border-radius: 6px;
    background: none;
    border: none;
    cursor: pointer;
    color: var(--text-muted);
    display: flex;
    align-items: center;
    justify-content: center;
    transition:
      color 0.12s,
      background 0.12s;
  }
  .restore-panel__cancel:hover {
    color: var(--text-primary);
    background: var(--surface);
  }

  .restore-step {
    padding: 1.5rem 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  .restore-step--loading {
    align-items: center;
    text-align: center;
    padding: 3rem 2rem;
    color: var(--text-secondary);
    font-size: 0.875rem;
  }

  .restore-step__sub {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
  }
  .restore-step__actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
    padding-top: 0.5rem;
    border-top: 1px solid var(--border);
  }

  /* Conflict summary */
  .conflict-summary {
    background: color-mix(in oklab, var(--warning) 5%, var(--surface-subtle));
    border: 1px solid var(--warning-border);
    border-radius: var(--radius-lg);
    overflow: hidden;
  }

  .conflict-summary__header {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0.875rem 1rem;
    border-bottom: 1px solid var(--warning-border);
  }

  .conflict-summary__icon {
    width: 30px;
    height: 30px;
    border-radius: 7px;
    background: color-mix(in oklab, var(--warning) 12%, transparent);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .conflict-summary__title {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--warning);
    margin: 0 0 2px;
  }

  .conflict-summary__sub {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
  }

  .conflict-table-wrap {
    overflow-x: auto;
  }

  .conflict-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.8125rem;
  }

  .conflict-table th {
    text-align: left;
    padding: 0.4375rem 1rem;
    font-size: 0.625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--text-muted);
    background: var(--surface-subtle);
    border-bottom: 1px solid var(--border);
  }

  .conflict-table td {
    padding: 0.5rem 1rem;
    color: var(--text-secondary);
    border-bottom: 1px solid var(--border);
  }

  .conflict-table tr:last-child td {
    border-bottom: none;
  }

  .conflict-count {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    font-weight: 700;
    padding: 2px 7px;
    border-radius: 4px;
    background: var(--error-subtle);
    color: var(--error);
    border: 1px solid var(--error-border);
  }

  .conflict-count--zero {
    background: var(--success-subtle);
    color: var(--success);
    border-color: var(--success-border);
  }

  /* Strategy picker */
  .strategy-section__label {
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-secondary);
    margin: 0 0 0.625rem;
  }

  .strategy-options {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .strategy-option {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 0.75rem;
    background: var(--surface-subtle);
    border: 1.5px solid var(--border);
    border-radius: var(--radius-md);
    cursor: pointer;
    transition: border-color 0.15s;
  }

  .strategy-option--active {
    border-color: var(--brand);
    background: var(--brand-subtle);
  }

  .strategy-option__dot {
    width: 14px;
    height: 14px;
    border-radius: 50%;
    border: 1.5px solid var(--border-strong);
    flex-shrink: 0;
    margin-top: 2px;
    transition:
      border-color 0.15s,
      background 0.15s;
  }

  .strategy-option--active .strategy-option__dot {
    border-color: var(--brand);
    background: var(--brand);
    box-shadow: inset 0 0 0 3px var(--surface);
  }

  .strategy-option__text {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .strategy-option__label {
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-primary);
  }
  .strategy-option__desc {
    font-size: 0.75rem;
    color: var(--text-muted);
    line-height: 1.4;
  }

  /* No conflicts */
  .no-conflicts {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.625rem;
    padding: 2rem;
    text-align: center;
    background: color-mix(in oklab, var(--success) 5%, var(--surface-subtle));
    border: 1px solid var(--success-border);
    border-radius: var(--radius-lg);
  }

  .no-conflicts__icon {
    width: 40px;
    height: 40px;
    border-radius: 50%;
    background: var(--success-subtle);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .no-conflicts__title {
    font-size: 1rem;
    font-weight: 700;
    color: var(--success);
    margin: 0;
  }
  .no-conflicts__sub {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
  }

  /* Done state */
  .restore-step--done {
    align-items: center;
    text-align: center;
    padding: 3rem 2rem;
    gap: 0.75rem;
  }

  .done-icon {
    animation: pop-in 0.4s cubic-bezier(0.34, 1.56, 0.64, 1) both;
  }

  @keyframes pop-in {
    from {
      transform: scale(0);
      opacity: 0;
    }
    to {
      transform: scale(1);
      opacity: 1;
    }
  }

  .done-title {
    font-size: 1.125rem;
    font-weight: 700;
    color: var(--success);
    margin: 0;
    font-family: var(--font-mono);
  }

  .done-stats {
    display: flex;
    gap: 1rem;
    font-size: 0.75rem;
    color: var(--text-muted);
  }

  .restore-migration-actions {
    display: flex;
    justify-content: center;
    margin-top: 0.25rem;
  }

  .job-status-badge {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    padding: 1px 6px;
    background: var(--brand-subtle);
    color: var(--brand);
    border: 1px solid var(--brand-border);
    border-radius: 4px;
  }

  .inline-error {
    font-size: 0.8125rem;
    color: var(--error);
    padding: 0.5rem 0.75rem;
    background: var(--error-subtle);
    border: 1px solid var(--error-border);
    border-radius: var(--radius-md);
  }

  .strategy-chip {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    padding: 1px 6px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 4px;
  }

  /* Info boxes */
  .info-box {
    display: flex;
    align-items: flex-start;
    gap: 7px;
    padding: 0.625rem 0.875rem;
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    line-height: 1.5;
  }

  .info-box svg {
    flex-shrink: 0;
    margin-top: 1px;
  }
  .info-box p {
    margin: 0;
    color: var(--text-secondary);
  }

  .info-box--warn {
    background: color-mix(in oklab, var(--warning) 8%, var(--surface));
    border: 1px solid var(--warning-border);
  }

  .info-box--error {
    background: var(--error-subtle);
    border: 1px solid var(--error-border);
  }

  /* Help strip */
  .help-strip {
    display: flex;
    gap: 1rem;
    flex-wrap: wrap;
  }

  .help-item {
    display: flex;
    align-items: flex-start;
    gap: 7px;
    flex: 1;
    min-width: 220px;
    padding: 0.875rem 1rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    font-size: 0.8125rem;
    color: var(--text-secondary);
    line-height: 1.5;
  }

  .help-item svg {
    flex-shrink: 0;
    margin-top: 1px;
  }
  .help-item p {
    margin: 0;
  }

  /* Dialog */
  .overlay {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.5);
    z-index: 500;
    display: flex;
    align-items: center;
    justify-content: center;
    backdrop-filter: blur(3px);
  }

  .dialog {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    box-shadow: var(--shadow-xl);
    width: min(460px, calc(100vw - 2rem));
    overflow: hidden;
    animation: dialog-in 0.2s cubic-bezier(0.16, 1, 0.3, 1) both;
  }

  @keyframes dialog-in {
    from {
      opacity: 0;
      transform: translateY(10px) scale(0.97);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  .dialog__head {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 1rem 1.25rem;
    border-bottom: 1px solid var(--border);
    background: var(--surface-subtle);
  }

  .dialog__icon {
    width: 30px;
    height: 30px;
    border-radius: 7px;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .dialog__icon--warn {
    background: color-mix(in oklab, var(--warning) 12%, transparent);
    border: 1px solid var(--warning-border);
  }

  .dialog__icon--error {
    background: var(--error-subtle);
    border: 1px solid var(--error-border);
  }

  .dialog__title {
    font-size: 0.9375rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
  }
  .dialog__body {
    padding: 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 0.875rem;
  }
  .dialog__desc {
    font-size: 0.875rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.5;
  }

  .dialog__footer {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
    padding: 0.875rem 1.25rem;
    border-top: 1px solid var(--border);
    background: var(--surface-subtle);
  }

  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }

  .spin-xs {
    display: inline-block;
    width: 12px;
    height: 12px;
    border: 1.5px solid rgba(255, 255, 255, 0.3);
    border-top-color: #fff;
    border-radius: 50%;
    animation: spin 0.6s linear infinite;
  }

  @media (max-width: 640px) {
    .bd-page {
      padding: 1rem;
    }
    .bd-header {
      flex-direction: column;
    }
    .info-grid {
      grid-template-columns: repeat(2, 1fr);
    }
  }
</style>
