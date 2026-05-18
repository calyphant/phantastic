<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/schema/diff/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { goto } from "$app/navigation";
  import { onMount, onDestroy } from "svelte";
  import {
    createCalyphantApi,
    createSchemaChangeController,
    extractConfirmationToken,
    schemaEpochFieldsFromResponse,
  } from "$lib/api";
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
  import type {
    ApplyLeaseState,
    Connection,
    PendingSchemaChange,
    SchemaChangeResult,
    SchemaDiffChange,
    SchemaEpochsResponse,
  } from "$lib/api";

  const api = createCalyphantApi({ baseUrl: "/api/v1" });

  const conn = $derived($page.data?.connection as Connection);
  const slug = $derived($page.data?.workspaceSlug as string);
  const connId = $derived($page.data?.connectionId as string);
  const backHref = $derived(`/w/${slug}/connections/${connId}`);

  type DiffSource = "live" | "sql" | "calyph";

  let sourceType = $state<DiffSource>("live");
  let targetConnectionId = $state("");
  let sqlInput = $state("");
  let calyphFile = $state<File | null>(null);
  let calyphFileInput = $state<HTMLInputElement | undefined>(undefined);
  let schemaName = $state("public");

  let jobStatus = $state<"idle" | "PENDING" | "PROCESSING" | "COMPLETED" | "FAILED" | "TIMEOUT">(
    "idle"
  );
  let jobId = $state<string | null>(null);
  let changes = $state<SchemaDiffChange[]>([]);
  let diffSummary = $state("");
  let diffSourceLabel = $state("");
  let diffTargetLabel = $state("");
  let diffSql = $state("");
  let hasDestructive = $state(false);
  let errorMsg = $state("");
  let elapsedSecs = $state(0);

  let selectedChangeIndexes = $state<number[]>([]);
  let reviewedSql = $state(false);
  let migrationLabel = $state("");
  let creatingMigration = $state(false);
  let diffMigrationResponse = $state<SchemaChangeResult | null>(null);
  let schemaEpochs = $state<SchemaEpochsResponse | null>(null);
  let pendingChanges = $state<PendingSchemaChange[]>([]);
  let applyStatusState = $state<ApplyLeaseState | null>(null);
  let applyStatusTimer: ReturnType<typeof setInterval> | null = null;
  let pollingApplyStatus = $state(false);

  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let elapsedTimer: ReturnType<typeof setInterval> | null = null;
  let connections = $state<Connection[]>([]);

  // Change grouping
  const groupedChanges = $derived(() => {
    const groups: Record<string, SchemaDiffChange[]> = {};
    for (const c of changes) {
      const key = c.object_type;
      if (!groups[key]) groups[key] = [];
      groups[key].push(c);
    }
    return groups;
  });

  const objectTypeLabel = (t: string) => {
    const map: Record<string, string> = {
      table: "Tables",
      column: "Columns",
      index: "Indexes",
      constraint: "Constraints",
      foreign_key: "Foreign Keys",
      view: "Views",
      function: "Functions",
      enum: "Enum Types",
      sequence: "Sequences",
      extension: "Extensions",
    };
    return map[t] ?? t.replace(/_/g, " ");
  };

  const kindColor = (k: string) => {
    if (k === "add" || k === "create") return "var(--success)";
    if (k === "drop" || k === "delete") return "var(--error)";
    if (k === "alter" || k === "modify") return "var(--warning)";
    return "var(--text-muted)";
  };

  const kindLabel = (k: string) => {
    const map: Record<string, string> = {
      add: "Added",
      create: "Created",
      drop: "Dropped",
      delete: "Deleted",
      alter: "Altered",
      modify: "Modified",
      rename: "Renamed",
    };
    return map[k] ?? k;
  };

  function buildSelectedSqlBundle(selected: SchemaDiffChange[]): string {
    const selectedSql = selected
      .map((change) => change.sql?.trim())
      .filter((sql): sql is string => Boolean(sql));
    if (selectedSql.length > 0) return selectedSql.join("\n\n");
    if (selected.length === changes.length) return diffSql.trim();
    return "";
  }

  function changeIndex(change: SchemaDiffChange): number {
    return changes.indexOf(change);
  }

  function isChangeSelected(change: SchemaDiffChange): boolean {
    const idx = changeIndex(change);
    return idx >= 0 && selectedChangeIndexes.includes(idx);
  }

  function setChangeSelected(change: SchemaDiffChange, selected: boolean) {
    const idx = changeIndex(change);
    if (idx < 0) return;
    selectedChangeIndexes = selected
      ? [...selectedChangeIndexes, idx]
          .filter((value, position, all) => all.indexOf(value) === position)
          .sort((a, b) => a - b)
      : selectedChangeIndexes.filter((value) => value !== idx);
    reviewedSql = false;
    diffMigrationResponse = null;
  }

  function selectAllChanges() {
    selectedChangeIndexes = changes.map((_, idx) => idx);
    reviewedSql = false;
    diffMigrationResponse = null;
  }

  function selectSafeChanges() {
    selectedChangeIndexes = changes
      .map((change, idx) => (change.is_destructive ? null : idx))
      .filter((idx): idx is number => idx !== null);
    reviewedSql = false;
    diffMigrationResponse = null;
  }

  function clearSelectedChanges() {
    selectedChangeIndexes = [];
    reviewedSql = false;
    diffMigrationResponse = null;
  }

  function diffMigrationTarget(): string | null {
    return diffMigrationIdentity.migration_id ?? diffMigrationIdentity.migration_version;
  }

  function diffMigrationHref(): string {
    const target = diffMigrationTarget();
    return target
      ? `/w/${slug}/connections/${connId}/migrations/${target}`
      : `/w/${slug}/connections/${connId}/migrations`;
  }

  function currentEpochFields() {
    return schemaEpochFieldsFromResponse(schemaEpochs, null, schemaName);
  }

  // Filter state
  let filterKind = $state<"all" | "add" | "drop" | "alter">("all");
  let filterDestructive = $state(false);

  const filteredChanges = $derived(
    (() => {
      let list = changes;
      if (filterKind !== "all") {
        list = list.filter((c) => c.kind.startsWith(filterKind));
      }
      if (filterDestructive) {
        list = list.filter((c) => c.is_destructive);
      }
      return list;
    })()
  );

  const isRunning = $derived(jobStatus === "PENDING" || jobStatus === "PROCESSING");
  const selectedChanges = $derived(changes.filter((_, idx) => selectedChangeIndexes.includes(idx)));
  const selectedSqlBundle = $derived(buildSelectedSqlBundle(selectedChanges));
  const diffMigrationController = $derived(createSchemaChangeController(diffMigrationResponse));
  const diffMigrationIdentity = $derived(diffMigrationController.canonical);
  const connectionApplyLeaseActive = $derived(isApplyLeaseActive(applyStatusState));
  const canCreateDiffMigration = $derived(
    selectedChanges.length > 0 &&
      selectedSqlBundle.trim().length > 0 &&
      reviewedSql &&
      migrationLabel.trim().length > 0 &&
      !creatingMigration &&
      !connectionApplyLeaseActive
  );

  async function loadConnections() {
    try {
      const result = await api.engine.connections.list({ limit: 50 });
      if (result.ok) connections = result.data.items ?? [];
    } catch {
      // silent
    }
  }

  async function loadPendingChanges() {
    if (!connId) return;
    const result = await api.engine.schema.pendingChanges(connId, { schema_name: schemaName });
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
      if (!creatingMigration && !isApplyLeaseActive(state)) stopApplyStatusPolling();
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
      "Wait for the active apply lease before registering this diff."
    );
    return false;
  }

  function handleLifecycleEvent(event: Event) {
    if (!lifecycleMatchesConnection(event, connId)) return;
    const lease = applyLeaseFromLifecycle(event);
    if (lease !== undefined) applyStatusState = lease ?? null;
    if (shouldPollApplyStatusFromLifecycle(event) || isApplyLeaseActive(applyStatusState))
      startApplyStatusPolling();
    if (shouldRefreshSchemaFromLifecycle(event)) {
      loadSchemaEpochs();
      loadPendingChanges();
    }
  }

  async function loadSchemaEpochs() {
    if (!connId) return;
    const result = await api.engine.schema.schemaEpochs(connId, { schema_name: schemaName });
    if (result.ok) schemaEpochs = result.data;
  }

  function startElapsed() {
    elapsedSecs = 0;
    elapsedTimer = setInterval(() => {
      elapsedSecs += 1;
    }, 1000);
  }

  function stopElapsed() {
    if (elapsedTimer) {
      clearInterval(elapsedTimer);
      elapsedTimer = null;
    }
  }

  function stopPolling() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  async function pollStatus(id: string) {
    try {
      const result = await api.engine.schema.diffStatus(id);
      if (!result.ok) return;

      const job = result.data;
      jobStatus = job.status as typeof jobStatus;

      if (job.status === "COMPLETED" && job.result) {
        stopPolling();
        stopElapsed();
        changes = job.result.changes ?? [];
        diffSummary = job.result.summary ?? "";
        diffSourceLabel = job.result.source_label ?? "Source";
        diffTargetLabel = job.result.target_label ?? "Target";
        diffSql = job.result.sql ?? "";
        hasDestructive = job.result.has_destructive_changes ?? false;
        selectedChangeIndexes = changes.map((_, idx) => idx);
        reviewedSql = false;
        migrationLabel = `${schemaName} diff: ${diffSourceLabel || "source"} to ${diffTargetLabel || "target"}`;
        diffMigrationResponse = null;
        loadSchemaEpochs();
      } else if (job.status === "FAILED" || job.status === "TIMEOUT") {
        stopPolling();
        stopElapsed();
        errorMsg = job.error ?? "The diff job failed. Try again.";
      }
    } catch {
      // silent — keep polling
    }
  }

  async function runDiff() {
    errorMsg = "";
    changes = [];
    diffSummary = "";

    if (sourceType === "live") {
      if (!targetConnectionId) {
        toast.error("Pick a target connection to compare against.");
        return;
      }
      jobStatus = "PENDING";
      startElapsed();

      try {
        const result = await api.engine.schema.diff({
          source_connection_id: connId,
          target_connection_id: targetConnectionId,
          schema_name: schemaName,
        });

        if (!result.ok) {
          jobStatus = "idle";
          stopElapsed();
          errorMsg = result.error.error ?? "Couldn't start diff job.";
          return;
        }

        jobId = result.data.job_id;
        jobStatus = result.data.status as typeof jobStatus;

        // Poll every 2 seconds
        pollTimer = setInterval(() => pollStatus(jobId!), 2000);
      } catch {
        jobStatus = "idle";
        stopElapsed();
        errorMsg = "Network error starting diff.";
      }
    } else if (sourceType === "sql") {
      if (!sqlInput.trim()) {
        toast.error("Paste some SQL to compare against.");
        return;
      }
      jobStatus = "PENDING";
      startElapsed();

      try {
        const result = await api.engine.schema.diffAgainstSql(connId, {
          schema_sql: sqlInput,
          schema_name: schemaName,
        });

        if (!result.ok) {
          jobStatus = "idle";
          stopElapsed();
          errorMsg = result.error.error ?? "Couldn't start diff job.";
          return;
        }

        jobId = result.data.job_id;
        jobStatus = result.data.status as typeof jobStatus;
        pollTimer = setInterval(() => pollStatus(jobId!), 2000);
      } catch {
        jobStatus = "idle";
        stopElapsed();
        errorMsg = "Network error starting diff.";
      }
    } else if (sourceType === "calyph") {
      if (!calyphFile) {
        toast.error("Upload a .calyph backup file first.");
        return;
      }
      jobStatus = "PENDING";
      startElapsed();

      try {
        const formData = new FormData();
        formData.append("file", calyphFile);

        const result = await api.engine.schema.diffAgainstCalyph(connId, formData);

        if (!result.ok) {
          jobStatus = "idle";
          stopElapsed();
          errorMsg = result.error.error ?? "Couldn't start diff job.";
          return;
        }

        jobId = result.data.job_id;
        jobStatus = result.data.status as typeof jobStatus;
        pollTimer = setInterval(() => pollStatus(jobId!), 2000);
      } catch {
        jobStatus = "idle";
        stopElapsed();
        errorMsg = "Network error starting diff.";
      }
    }
  }

  function reset() {
    stopPolling();
    stopElapsed();
    jobStatus = "idle";
    jobId = null;
    changes = [];
    diffSummary = "";
    diffSql = "";
    errorMsg = "";
    hasDestructive = false;
    elapsedSecs = 0;
    selectedChangeIndexes = [];
    reviewedSql = false;
    migrationLabel = "";
    diffMigrationResponse = null;
  }

  async function registerDiffMigration(confirmToken?: string | null) {
    if ((!canCreateDiffMigration && !confirmToken) || !(await ensureApplyLeaseAvailable())) return;
    creatingMigration = true;
    startApplyStatusPolling();
    try {
      const result = await api.engine.schema.diffMigration(connId, {
        label: migrationLabel.trim(),
        migration_label: migrationLabel.trim(),
        up_sql: selectedSqlBundle,
        down_sql: "",
        source: diffSourceLabel || sourceType,
        schema_name: schemaName,
        apply_mode: "pending",
        dry_run: false,
        save_as_migration: true,
        confirmed: Boolean(confirmToken),
        confirm_token: confirmToken ?? null,
        ...currentEpochFields(),
      });

      if (result.ok) {
        diffMigrationResponse = result.data;
        const controller = createSchemaChangeController(result.data);
        if (controller.flags.is_registered || controller.canonical.migration_id) {
          toast.success(
            "Diff migration registered",
            controller.canonical.migration_label ?? migrationLabel
          );
        } else if (controller.requires_confirmation) {
          toast.warning(
            "Confirmation required",
            controller.canonical.message ?? "Review the returned confirmation before continuing."
          );
        } else if (controller.flags.requires_review) {
          toast.warning(
            "Review required",
            controller.canonical.message ??
              "The backend requires review before this diff can be registered."
          );
        } else if (controller.flags.is_queued_or_applying) {
          toast.info(
            "Diff migration queued",
            controller.canonical.message ?? "The backend accepted the diff migration request."
          );
        } else if (controller.flags.is_blocked) {
          toast.error(
            "Diff migration blocked",
            controller.canonical.error ??
              controller.canonical.message ??
              "Resolve conflicts before continuing."
          );
        } else {
          toast.info("Diff migration response received");
        }
      } else {
        toast.error("Couldn't create diff migration", result.error.error ?? "Try again.");
      }
    } catch {
      toast.error("Network error creating diff migration");
    } finally {
      creatingMigration = false;
      await refreshApplyStatus();
    }
  }

  async function confirmDiffMigration() {
    const token = extractConfirmationToken(diffMigrationResponse);
    if (!token) return;
    await registerDiffMigration(token);
  }

  function openDiffMigrationFlow() {
    goto(diffMigrationHref());
  }

  function fmtElapsed(s: number): string {
    if (s < 60) return `${s}s`;
    return `${Math.floor(s / 60)}m ${s % 60}s`;
  }

  onMount(() => {
    loadConnections();
    loadSchemaEpochs();
    loadPendingChanges();
    refreshApplyStatus();
    addSchemaLifecycleListeners(handleLifecycleEvent);
  });
  onDestroy(() => {
    stopPolling();
    stopElapsed();
    stopApplyStatusPolling();
    removeSchemaLifecycleListeners(handleLifecycleEvent);
  });
</script>

<svelte:head>
  <title>Schema Diff — {conn?.name ?? "Connection"}</title>
</svelte:head>

<a class="back-link" href={backHref}>
  <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
    <path
      d="M7.5 2L3 6l4.5 4"
      stroke="currentColor"
      stroke-width="1.3"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
  </svg>
  Back to connection
</a>

<div class="diff-page">
  <PendingChangeBanners
    changes={pendingChanges}
    connectionId={connId}
    workspaceSlug={slug}
    title="Schema-diff pending changes"
    emptyTitle=""
    onrefresh={loadPendingChanges}
  />
  <!-- Page header -->
  <div class="page-header">
    <div class="page-header__left">
      <div class="page-icon">
        <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
          <path
            d="M2 5h6M2 9h4M2 13h7"
            stroke="var(--success)"
            stroke-width="1.4"
            stroke-linecap="round"
          />
          <path
            d="M10 5h6M12 9h4M11 13h5"
            stroke="var(--error)"
            stroke-width="1.4"
            stroke-linecap="round"
          />
          <path d="M8 1v16" stroke="var(--border-strong)" stroke-width="1" stroke-dasharray="2 2" />
        </svg>
      </div>
      <div>
        <h1 class="page-title">Schema Diff</h1>
        <p class="page-sub">Compare this schema against another source to see what's different.</p>
      </div>
    </div>

    {#if jobStatus === "COMPLETED" || jobStatus === "FAILED" || jobStatus === "TIMEOUT"}
      <button class="btn-reset" onclick={reset}>
        <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
          <path
            d="M11 6.5A4.5 4.5 0 1 1 6.5 2M11 2v3H8"
            stroke="currentColor"
            stroke-width="1.3"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
        New diff
      </button>
    {/if}
  </div>

  <!-- Config form (shown when idle or failed) -->
  {#if jobStatus === "idle" || jobStatus === "FAILED" || jobStatus === "TIMEOUT"}
    <div class="config-card">
      <div class="config-card__head">
        <h2 class="config-card__title">Configure diff</h2>
        <p class="config-card__sub">
          Pick what you want to compare this schema against. We'll run it in the background — no
          freezes, no timeouts on your end.
        </p>
      </div>

      <!-- Source type selector -->
      <div class="source-tabs">
        <button
          class="source-tab {sourceType === 'live' ? 'source-tab--active' : ''}"
          onclick={() => (sourceType = "live")}
        >
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
            <circle cx="7" cy="7" r="5" stroke="currentColor" stroke-width="1.2" />
            <circle cx="7" cy="7" r="2" stroke="currentColor" stroke-width="1.2" />
            <path
              d="M7 2v1.5M7 10.5V12M2 7h1.5M10.5 7H12"
              stroke="currentColor"
              stroke-width="1.2"
              stroke-linecap="round"
            />
          </svg>
          Live database
        </button>
        <button
          class="source-tab {sourceType === 'sql' ? 'source-tab--active' : ''}"
          onclick={() => (sourceType = "sql")}
        >
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
            <path
              d="M2 3.5h10M2 6.5h7M2 9.5h5"
              stroke="currentColor"
              stroke-width="1.2"
              stroke-linecap="round"
            />
          </svg>
          SQL schema
        </button>
        <button
          class="source-tab {sourceType === 'calyph' ? 'source-tab--active' : ''}"
          onclick={() => (sourceType = "calyph")}
        >
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
            <path
              d="M3 2h8l2 2v9a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1z"
              stroke="currentColor"
              stroke-width="1.2"
              stroke-linejoin="round"
            />
            <path
              d="M9 2v3h3"
              stroke="currentColor"
              stroke-width="1.2"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
          .calyph backup
        </button>
      </div>

      <div class="config-body">
        <!-- Live: pick target connection -->
        {#if sourceType === "live"}
          <div class="field">
            <label class="field__label" for="target-conn">Target database</label>
            <select id="target-conn" class="field__select" bind:value={targetConnectionId}>
              <option value="">— pick a connection —</option>
              {#each connections.filter((c) => c.id !== connId) as c (c.id)}
                <option value={c.id}>{c.name} ({c.host}/{c.database})</option>
              {/each}
            </select>
            <p class="field__hint">
              We'll compare <strong>{conn?.name}</strong> against the database you pick here. Both need
              to be accessible.
            </p>
          </div>

          <!-- SQL: paste schema -->
        {:else if sourceType === "sql"}
          <div class="field">
            <label class="field__label" for="sql-input">SQL schema</label>
            <textarea
              id="sql-input"
              bind:value={sqlInput}
              class="field__textarea field__textarea--code"
              placeholder="-- Paste your CREATE TABLE statements here&#10;&#10;CREATE TABLE users (&#10;  id uuid PRIMARY KEY,&#10;  email text NOT NULL,&#10;  ...&#10;);"
              rows="12"
            ></textarea>
            <p class="field__hint">
              Paste a .sql dump or any valid PostgreSQL DDL. We'll compare what this schema <em
                >would</em
              > have versus what's live.
            </p>
          </div>

          <!-- .calyph: upload file -->
        {:else if sourceType === "calyph"}
          <div class="field">
            <label class="field__label" for="calyph-file-input">Backup file</label>
            <div
              class="file-drop"
              class:file-drop--filled={!!calyphFile}
              role="button"
              tabindex="0"
              onclick={() => calyphFileInput?.click()}
              onkeydown={(e) => {
                if (e.key === "Enter" || e.key === " ") calyphFileInput?.click();
              }}
            >
              {#if calyphFile}
                <div class="file-drop__filled">
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                    <path
                      d="M4 2h8l3 3v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1z"
                      stroke="var(--success)"
                      stroke-width="1.2"
                    />
                    <path
                      d="M10 2v4h3"
                      stroke="var(--success)"
                      stroke-width="1.2"
                      stroke-linecap="round"
                    />
                  </svg>
                  <span>{calyphFile.name}</span>
                  <span class="file-size">{(calyphFile.size / 1024).toFixed(1)} KB</span>
                  <button
                    class="file-remove"
                    aria-label="Remove file"
                    onclick={(e) => {
                      e.stopPropagation();
                      calyphFile = null;
                    }}
                  >
                    <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                      <path
                        d="M2 2l8 8M10 2L2 10"
                        stroke="currentColor"
                        stroke-width="1.2"
                        stroke-linecap="round"
                      />
                    </svg>
                  </button>
                </div>
              {:else}
                <div class="file-drop__empty">
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
                    <path
                      d="M12 3v12M8 7l4-4 4 4"
                      stroke="var(--text-muted)"
                      stroke-width="1.5"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    />
                    <path
                      d="M3 17v2a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-2"
                      stroke="var(--text-muted)"
                      stroke-width="1.5"
                      stroke-linecap="round"
                    />
                  </svg>
                  <p>Click to upload a .calyph backup file</p>
                  <span>or drag and drop</span>
                </div>
              {/if}
            </div>
            <input
              id="calyph-file-input"
              type="file"
              accept=".calyph"
              style="display:none"
              bind:this={calyphFileInput}
              onchange={(e) => {
                const f = (e.target as HTMLInputElement).files?.[0];
                if (f) calyphFile = f;
              }}
            />
            <p class="field__hint">
              Download a .calyph backup from the Backups section and upload it here to compare
              schemas across time.
            </p>
          </div>
        {/if}

        <!-- Schema name picker (shared) -->
        <div class="field">
          <label class="field__label" for="schema-name">Schema name</label>
          <select id="schema-name" class="field__select field__select--sm" bind:value={schemaName}>
            <option value="public">public</option>
          </select>
        </div>

        {#if errorMsg}
          <div class="error-box">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <circle cx="7" cy="7" r="5.5" stroke="currentColor" stroke-width="1.2" />
              <path
                d="M7 4.5v3M7 9.5v.5"
                stroke="currentColor"
                stroke-width="1.4"
                stroke-linecap="round"
              />
            </svg>
            <p>{errorMsg}</p>
          </div>
        {/if}

        <div class="config-actions">
          <button class="btn-run" onclick={runDiff} disabled={isRunning}>
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path
                d="M2 4h10M2 7h5M2 10h3M7 7l4 3-4 3V7z"
                stroke="currentColor"
                stroke-width="1.2"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
            Run diff
          </button>
          <p class="config-actions__note">
            Diffs run as background jobs — usually done in 5–30 seconds.
          </p>
        </div>
      </div>
    </div>

    <!-- Running state -->
  {:else if jobStatus === "PENDING" || jobStatus === "PROCESSING"}
    <div class="running-card">
      <div class="running-spinner">
        <svg width="48" height="48" viewBox="0 0 48 48" fill="none">
          <circle cx="24" cy="24" r="20" stroke="var(--border)" stroke-width="3" />
          <path
            d="M24 4a20 20 0 0 1 20 20"
            stroke="var(--brand)"
            stroke-width="3"
            stroke-linecap="round"
          />
        </svg>
      </div>
      <div class="running-text">
        <h2 class="running-title">
          {jobStatus === "PENDING" ? "Job queued…" : "Computing diff…"}
        </h2>
        <p class="running-sub">
          We're comparing schemas in the background. This takes 5–30 seconds depending on schema
          size.
        </p>
        <div class="running-meta">
          <span class="running-elapsed">
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
              <circle cx="6" cy="6" r="4.5" stroke="currentColor" stroke-width="1" />
              <path
                d="M6 3.5V6l2 1.5"
                stroke="currentColor"
                stroke-width="1.1"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
            {fmtElapsed(elapsedSecs)} elapsed
          </span>
          <span class="running-status-badge">{jobStatus}</span>
        </div>
      </div>
    </div>

    <!-- Results -->
  {:else if jobStatus === "COMPLETED"}
    <!-- Summary bar -->
    <div class="results-header">
      <div class="results-header__labels">
        <div class="diff-label diff-label--source">
          <span class="diff-label__dot diff-label__dot--source"></span>
          <span>Source: <strong>{diffSourceLabel}</strong></span>
        </div>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
          <path
            d="M4 8h8M9 4l4 4-4 4"
            stroke="var(--text-muted)"
            stroke-width="1.3"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
        <div class="diff-label diff-label--target">
          <span class="diff-label__dot diff-label__dot--target"></span>
          <span>Target: <strong>{diffTargetLabel}</strong></span>
        </div>
      </div>

      <div class="results-header__stats">
        {#each [{ label: "Added", count: changes.filter((c) => c.kind === "add" || c.kind === "create").length, color: "var(--success)" }, { label: "Dropped", count: changes.filter((c) => c.kind === "drop" || c.kind === "delete").length, color: "var(--error)" }, { label: "Altered", count: changes.filter((c) => c.kind === "alter" || c.kind === "modify" || c.kind === "rename").length, color: "var(--warning)" }] as stat (stat.label)}
          <div class="stat-pill" style="--sc: {stat.color}">
            <span class="stat-pill__count">{stat.count}</span>
            <span class="stat-pill__label">{stat.label}</span>
          </div>
        {/each}

        {#if hasDestructive}
          <div class="destructive-badge">
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
              <path
                d="M6 1.5L10.5 10H1.5L6 1.5z"
                stroke="currentColor"
                stroke-width="1.1"
                stroke-linejoin="round"
              />
              <path
                d="M6 5v2.5M6 9v.5"
                stroke="currentColor"
                stroke-width="1.1"
                stroke-linecap="round"
              />
            </svg>
            Destructive changes
          </div>
        {/if}
      </div>
    </div>

    {#if diffSummary}
      <div class="summary-box">
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
          <circle cx="7" cy="7" r="5.5" stroke="var(--brand)" stroke-width="1.2" />
          <path d="M7 5v4M7 4v.5" stroke="var(--brand)" stroke-width="1.2" stroke-linecap="round" />
        </svg>
        <p>{diffSummary}</p>
      </div>
    {/if}

    {#if changes.length > 0}
      <section class="review-card" aria-labelledby="review-diff-title">
        <div class="review-card__header">
          <div>
            <p class="review-card__eyebrow">Reviewed diff acceptance</p>
            <h2 id="review-diff-title" class="review-card__title">
              Build migration from selected SQL
            </h2>
            <p class="review-card__sub">
              Select the reviewed changes to include, inspect the generated SQL bundle, then
              register it as a normal migration for timeline review and apply.
            </p>
          </div>
          <div class="review-card__stats">
            <span><strong>{selectedChanges.length}</strong> selected</span>
            <span
              ><strong>{selectedSqlBundle ? selectedSqlBundle.split("\n").length : 0}</strong> SQL lines</span
            >
          </div>
        </div>

        <div class="review-toolbar">
          <button class="review-link" onclick={selectAllChanges}>Select all</button>
          <button class="review-link" onclick={selectSafeChanges}>Select non-destructive</button>
          <button class="review-link review-link--muted" onclick={clearSelectedChanges}
            >Clear</button
          >
        </div>

        <div class="review-form">
          <div class="field">
            <label class="field__label" for="diff-migration-label">Migration label</label>
            <input
              id="diff-migration-label"
              class="field__input"
              bind:value={migrationLabel}
              placeholder="Describe this reviewed diff"
            />
          </div>

          <div class="field">
            <label class="field__label" for="selected-sql-bundle">Selected SQL bundle</label>
            <textarea
              id="selected-sql-bundle"
              class="field__textarea field__textarea--code review-sql"
              value={selectedSqlBundle || diffSql}
              rows="10"
              readonly
            ></textarea>
            {#if !selectedSqlBundle}
              <p class="field__hint field__hint--warning">
                No selected changes include SQL. Select changes with generated SQL before
                registering a diff migration.
              </p>
            {:else}
              <p class="field__hint">
                This bundle is generated only from the selected reviewed changes. The migration will
                be registered as pending, so the normal migration timeline controls handle apply.
              </p>
            {/if}
          </div>

          <label class="review-confirm">
            <input type="checkbox" bind:checked={reviewedSql} disabled={!selectedSqlBundle} />
            <span>I reviewed this SQL bundle and want to create a migration from it.</span>
          </label>

          <div class="review-actions">
            <button
              class="btn-register"
              onclick={() => registerDiffMigration()}
              disabled={!canCreateDiffMigration}
            >
              {creatingMigration ? "Registering…" : "Register reviewed diff migration"}
            </button>
            {#if diffMigrationTarget()}
              <button class="btn-open-flow" onclick={openDiffMigrationFlow}>
                Open migration timeline/apply flow
              </button>
            {/if}
          </div>
        </div>

        {#if diffMigrationResponse}
          <div class="review-result">
            <div class="review-result__head">
              <div>
                <p class="review-card__eyebrow">Migration response</p>
                <h3 class="review-result__title">
                  {diffMigrationIdentity.migration_version ??
                    diffMigrationIdentity.migration_id ??
                    "Diff migration"}
                </h3>
                {#if diffMigrationIdentity.migration_label}
                  <p class="review-result__label">{diffMigrationIdentity.migration_label}</p>
                {/if}
              </div>
              <div class="review-result__actions">
                {#if extractConfirmationToken(diffMigrationResponse)}
                  <button
                    class="btn-register btn-register--warning"
                    onclick={confirmDiffMigration}
                    disabled={creatingMigration || connectionApplyLeaseActive}
                  >
                    {creatingMigration ? "Confirming…" : "Confirm and register"}
                  </button>
                {/if}
                <button class="btn-open-flow" onclick={openDiffMigrationFlow}>
                  Go to migrations
                </button>
              </div>
            </div>
            <SchemaChangeStatePanel
              response={diffMigrationResponse}
              title="Reviewed diff migration"
            />
          </div>
        {/if}
      </section>
    {/if}

    {#if changes.length === 0}
      <div class="no-changes">
        <svg width="40" height="40" viewBox="0 0 40 40" fill="none">
          <circle cx="20" cy="20" r="16" stroke="var(--success)" stroke-width="1.5" opacity="0.4" />
          <path
            d="M13 20l5 5 9-9"
            stroke="var(--success)"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
        <h2>Schemas are identical</h2>
        <p>No differences found between these two schemas. They match completely.</p>
      </div>
    {:else}
      <!-- Filters -->
      <div class="filter-bar">
        <div class="kind-filters">
          {#each [{ value: "all", label: "All changes", count: changes.length }, { value: "add", label: "Added", count: changes.filter((c) => c.kind === "add" || c.kind === "create").length }, { value: "drop", label: "Dropped", count: changes.filter((c) => c.kind === "drop" || c.kind === "delete").length }, { value: "alter", label: "Altered", count: changes.filter((c) => c.kind.startsWith("alter") || c.kind === "rename" || c.kind === "modify").length }] as f (f.value)}
            <button
              class="filter-btn {filterKind === f.value ? 'filter-btn--active' : ''}"
              onclick={() => (filterKind = f.value as typeof filterKind)}
            >
              {f.label}
              <span class="filter-count">{f.count}</span>
            </button>
          {/each}
        </div>

        <label class="destructive-filter">
          <input type="checkbox" bind:checked={filterDestructive} />
          <span>Destructive only</span>
        </label>
      </div>

      <!-- Change groups -->
      <div class="changes-list">
        {#each Object.entries(groupedChanges()) as [objectType, typeChanges] (objectType)}
          {@const visibleChanges = filteredChanges.filter((c) => c.object_type === objectType)}
          {#if visibleChanges.length > 0 && typeChanges.length > 0}
            <div class="change-group">
              <div class="change-group__head">
                <h3 class="change-group__title">{objectTypeLabel(objectType)}</h3>
                <span class="change-group__count">{visibleChanges.length}</span>
              </div>
              <div class="change-group__items">
                {#each visibleChanges as change, idx (idx)}
                  <div class="change-item" class:change-item--destructive={change.is_destructive}>
                    <div class="change-item__left">
                      <label
                        class="change-select"
                        aria-label="Include {change.object_name} in migration"
                      >
                        <input
                          type="checkbox"
                          checked={isChangeSelected(change)}
                          onchange={(event) =>
                            setChangeSelected(
                              change,
                              (event.currentTarget as HTMLInputElement).checked
                            )}
                        />
                      </label>
                      <span
                        class="change-kind"
                        style="color: {kindColor(
                          change.kind
                        )}; background: color-mix(in oklab, {kindColor(
                          change.kind
                        )} 10%, transparent); border-color: color-mix(in oklab, {kindColor(
                          change.kind
                        )} 25%, transparent)"
                      >
                        {kindLabel(change.kind)}
                      </span>
                      <div class="change-item__names">
                        {#if change.table_name}
                          <span class="change-table">{change.table_name}.</span>
                        {/if}
                        <span class="change-name">{change.object_name}</span>
                      </div>
                    </div>
                    <div class="change-item__right">
                      {#if change.is_destructive}
                        <span class="destructive-tag">
                          <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
                            <path
                              d="M5 1L9 8.5H1L5 1z"
                              stroke="currentColor"
                              stroke-width="1"
                              stroke-linejoin="round"
                            />
                            <path
                              d="M5 4v2M5 7.5v.5"
                              stroke="currentColor"
                              stroke-width="1"
                              stroke-linecap="round"
                            />
                          </svg>
                          Destructive
                        </span>
                      {/if}
                      {#if change.detail}
                        <span class="change-detail" title={change.detail}>{change.detail}</span>
                      {/if}
                    </div>
                    {#if change.sql}
                      <details class="change-sql">
                        <summary class="change-sql__trigger">View SQL</summary>
                        <pre class="change-sql__code">{change.sql}</pre>
                      </details>
                    {/if}
                  </div>
                {/each}
              </div>
            </div>
          {/if}
        {/each}
      </div>
    {/if}
  {/if}
</div>

<style>
  .back-link {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 0.8125rem;
    color: var(--text-muted);
    text-decoration: none;
    transition: color 0.15s;
  }
  .back-link:hover {
    color: var(--text-primary);
  }

  .diff-page {
    padding: 1.5rem;
    max-width: 1100px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
  }

  /* Header */
  .page-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    flex-wrap: wrap;
  }

  .page-header__left {
    display: flex;
    align-items: center;
    gap: 0.875rem;
  }

  .page-icon {
    width: 40px;
    height: 40px;
    border-radius: 10px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .page-title {
    font-size: 1.25rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0 0 3px;
    letter-spacing: -0.02em;
  }

  .page-sub {
    font-size: 0.8125rem;
    color: var(--text-muted);
    margin: 0;
  }

  .btn-reset {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.4375rem 0.875rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-secondary);
    cursor: pointer;
    font-family: var(--font-sans);
    transition: all 0.15s;
  }
  .btn-reset:hover {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }

  /* Config card */
  .config-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    overflow: hidden;
  }

  .config-card__head {
    padding: 1.25rem;
    border-bottom: 1px solid var(--border);
    background: var(--surface-subtle);
  }

  .config-card__title {
    font-size: 1rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0 0 4px;
  }

  .config-card__sub {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.5;
  }

  /* Source type tabs */
  .source-tabs {
    display: flex;
    border-bottom: 1px solid var(--border);
  }

  .source-tab {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.75rem 1.25rem;
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-muted);
    background: none;
    border: none;
    border-bottom: 2px solid transparent;
    cursor: pointer;
    font-family: var(--font-sans);
    white-space: nowrap;
    transition:
      color 0.15s,
      border-color 0.15s;
  }

  .source-tab:hover {
    color: var(--text-primary);
  }
  .source-tab--active {
    color: var(--brand);
    border-bottom-color: var(--brand);
    font-weight: 600;
  }

  .config-body {
    padding: 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 1.125rem;
  }

  /* Fields */
  .field {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .field__label {
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-secondary);
  }

  .field__select {
    padding: 0.5rem 0.75rem;
    font-family: var(--font-sans);
    font-size: 0.875rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    outline: none;
    cursor: pointer;
    transition: border-color 0.15s;
  }
  .field__select:focus {
    border-color: var(--brand);
  }
  .field__select--sm {
    max-width: 180px;
  }

  .field__textarea {
    padding: 0.625rem 0.875rem;
    font-size: 0.875rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    outline: none;
    resize: vertical;
    font-family: var(--font-sans);
    line-height: 1.5;
    transition: border-color 0.15s;
  }
  .field__textarea--code {
    font-family: var(--font-mono);
    font-size: 0.8125rem;
  }
  .field__textarea:focus {
    border-color: var(--brand);
  }

  .field__hint {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
    line-height: 1.5;
  }

  /* File drop */
  .file-drop {
    border: 2px dashed var(--border);
    border-radius: var(--radius-lg);
    cursor: pointer;
    transition:
      border-color 0.15s,
      background 0.15s;
  }

  .file-drop:hover,
  .file-drop:focus {
    border-color: var(--brand);
    background: var(--brand-subtle);
    outline: none;
  }
  .file-drop--filled {
    border-style: solid;
    border-color: var(--success-border);
    background: var(--success-subtle);
  }

  .file-drop__empty {
    padding: 2rem;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.5rem;
    text-align: center;
    color: var(--text-muted);
    font-size: 0.875rem;
  }
  .file-drop__empty p {
    margin: 0;
    color: var(--text-secondary);
    font-weight: 500;
  }
  .file-drop__empty span {
    font-size: 0.75rem;
    color: var(--text-muted);
  }

  .file-drop__filled {
    padding: 0.875rem 1.25rem;
    display: flex;
    align-items: center;
    gap: 8px;
    color: var(--success);
    font-size: 0.875rem;
    font-weight: 500;
  }
  .file-size {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin-left: auto;
  }

  .file-remove {
    background: none;
    border: none;
    cursor: pointer;
    color: var(--text-muted);
    display: flex;
    padding: 2px;
    transition: color 0.12s;
  }
  .file-remove:hover {
    color: var(--error);
  }

  /* Error box */
  .error-box {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 0.75rem 1rem;
    background: var(--error-subtle);
    border: 1px solid var(--error-border);
    border-radius: var(--radius-md);
    color: var(--error);
    font-size: 0.8125rem;
  }
  .error-box svg {
    flex-shrink: 0;
    margin-top: 1px;
  }
  .error-box p {
    margin: 0;
  }

  .config-actions {
    display: flex;
    align-items: center;
    gap: 1rem;
    flex-wrap: wrap;
    padding-top: 0.25rem;
  }

  .btn-run {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.5625rem 1.5rem;
    background: var(--brand);
    color: #fff;
    border: none;
    border-radius: var(--radius-md);
    font-size: 0.9375rem;
    font-weight: 700;
    cursor: pointer;
    font-family: var(--font-sans);
    transition: background 0.15s;
  }
  .btn-run:hover:not(:disabled) {
    background: var(--brand-hover);
  }
  .btn-run:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .config-actions__note {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
  }

  /* Running state */
  .running-card {
    display: flex;
    align-items: center;
    gap: 1.5rem;
    padding: 2.5rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    flex-wrap: wrap;
  }

  .running-spinner {
    flex-shrink: 0;
    animation: spin 1.2s linear infinite;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  .running-title {
    font-size: 1.125rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0 0 6px;
    letter-spacing: -0.02em;
  }

  .running-sub {
    font-size: 0.875rem;
    color: var(--text-secondary);
    margin: 0 0 10px;
    line-height: 1.5;
  }

  .running-meta {
    display: flex;
    align-items: center;
    gap: 0.75rem;
  }

  .running-elapsed {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 0.75rem;
    font-family: var(--font-mono);
    color: var(--text-muted);
  }

  .running-status-badge {
    font-size: 0.625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    padding: 2px 7px;
    border-radius: 999px;
    background: var(--brand-subtle);
    color: var(--brand);
    border: 1px solid var(--brand-border);
  }

  .field__input {
    padding: 0.5rem 0.75rem;
    font-family: var(--font-sans);
    font-size: 0.875rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    outline: none;
    transition:
      border-color 0.15s,
      box-shadow 0.15s;
  }

  .field__input:focus {
    border-color: var(--brand);
    box-shadow: 0 0 0 3px var(--focus-ring);
  }

  .field__hint--warning {
    color: var(--warning);
  }

  .review-card {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    padding: 1.125rem;
    background:
      linear-gradient(135deg, color-mix(in oklab, var(--brand) 7%, transparent), transparent 42%),
      var(--surface);
    border: 1px solid var(--brand-border);
    border-radius: var(--radius-xl);
    box-shadow: 0 18px 40px color-mix(in oklab, var(--brand) 7%, transparent);
  }

  .review-card__header,
  .review-result__head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    flex-wrap: wrap;
  }

  .review-card__eyebrow {
    margin: 0 0 0.25rem;
    font-size: 0.6875rem;
    font-weight: 800;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--brand);
  }

  .review-card__title,
  .review-result__title {
    margin: 0;
    color: var(--text-primary);
    font-size: 1rem;
    font-weight: 750;
    letter-spacing: -0.02em;
  }

  .review-card__sub,
  .review-result__label {
    margin: 0.35rem 0 0;
    color: var(--text-secondary);
    font-size: 0.8125rem;
    line-height: 1.5;
    max-width: 70ch;
  }

  .review-card__stats {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }

  .review-card__stats span {
    display: inline-flex;
    align-items: baseline;
    gap: 4px;
    padding: 0.375rem 0.625rem;
    border-radius: 999px;
    background: var(--surface);
    border: 1px solid var(--border);
    color: var(--text-secondary);
    font-size: 0.75rem;
  }

  .review-card__stats strong {
    color: var(--text-primary);
    font-family: var(--font-mono);
  }

  .review-toolbar,
  .review-actions,
  .review-result__actions {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    flex-wrap: wrap;
  }

  .review-link {
    border: none;
    background: none;
    padding: 0;
    color: var(--brand);
    font-family: var(--font-sans);
    font-size: 0.75rem;
    font-weight: 700;
    cursor: pointer;
  }

  .review-link:hover {
    text-decoration: underline;
  }

  .review-link--muted {
    color: var(--text-muted);
  }

  .review-form {
    display: grid;
    grid-template-columns: minmax(220px, 0.55fr) minmax(320px, 1fr);
    gap: 1rem;
  }

  .review-form .review-confirm,
  .review-form .review-actions,
  .review-result {
    grid-column: 1 / -1;
  }

  .review-sql {
    min-height: 14rem;
    background: color-mix(in oklab, var(--surface-subtle) 70%, var(--surface));
  }

  .review-confirm {
    display: flex;
    align-items: flex-start;
    gap: 0.625rem;
    padding: 0.75rem 0.875rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    color: var(--text-secondary);
    font-size: 0.8125rem;
    line-height: 1.5;
  }

  .review-confirm input,
  .change-select input {
    accent-color: var(--brand);
  }

  .btn-register,
  .btn-open-flow {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 0.5625rem 0.875rem;
    border-radius: var(--radius-md);
    font-family: var(--font-sans);
    font-size: 0.8125rem;
    font-weight: 750;
    cursor: pointer;
    transition:
      transform 0.15s,
      border-color 0.15s,
      background 0.15s;
  }

  .btn-register {
    background: var(--brand);
    color: #fff;
    border: 1px solid var(--brand);
  }

  .btn-register--warning {
    background: var(--warning);
    border-color: var(--warning);
  }

  .btn-open-flow {
    background: var(--surface);
    color: var(--text-primary);
    border: 1px solid var(--border);
  }

  .btn-register:hover:not(:disabled),
  .btn-open-flow:hover:not(:disabled) {
    transform: translateY(-1px);
  }

  .btn-register:disabled,
  .btn-open-flow:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .review-result {
    padding: 1rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    background: var(--surface);
  }

  .change-select {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 1.25rem;
    height: 1.25rem;
  }

  /* Results header */
  .results-header {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    padding: 1rem 1.25rem;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    flex-wrap: wrap;
  }

  .results-header__labels {
    display: flex;
    align-items: center;
    gap: 0.875rem;
    flex-wrap: wrap;
  }

  .diff-label {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 0.8125rem;
    color: var(--text-secondary);
  }

  .diff-label strong {
    color: var(--text-primary);
  }

  .diff-label__dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    flex-shrink: 0;
  }
  .diff-label__dot--source {
    background: var(--brand);
  }
  .diff-label__dot--target {
    background: var(--dv-column);
  }

  .results-header__stats {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    flex-wrap: wrap;
  }

  .stat-pill {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 3px 10px;
    border-radius: 999px;
    background: color-mix(in oklab, var(--sc) 10%, transparent);
    border: 1px solid color-mix(in oklab, var(--sc) 25%, transparent);
  }

  .stat-pill__count {
    font-family: var(--font-mono);
    font-size: 0.875rem;
    font-weight: 700;
    color: var(--sc);
  }

  .stat-pill__label {
    font-size: 0.75rem;
    color: var(--sc);
    font-weight: 500;
  }

  .destructive-badge {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 0.6875rem;
    font-weight: 700;
    color: var(--error);
    background: var(--error-subtle);
    border: 1px solid var(--error-border);
    padding: 3px 10px;
    border-radius: 999px;
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  /* Summary */
  .summary-box {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 0.75rem 1rem;
    background: var(--brand-subtle);
    border: 1px solid var(--brand-border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    color: var(--text-secondary);
  }
  .summary-box svg {
    flex-shrink: 0;
    margin-top: 1px;
  }
  .summary-box p {
    margin: 0;
  }

  /* No changes */
  .no-changes {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.875rem;
    padding: 4rem 2rem;
    text-align: center;
  }
  .no-changes h2 {
    font-size: 1.125rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
  }
  .no-changes p {
    font-size: 0.875rem;
    color: var(--text-muted);
    margin: 0;
    max-width: 34ch;
  }

  /* Filter bar */
  .filter-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    flex-wrap: wrap;
  }

  .kind-filters {
    display: flex;
    gap: 0.375rem;
    flex-wrap: wrap;
  }

  .filter-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.3125rem 0.75rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 999px;
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--text-secondary);
    cursor: pointer;
    font-family: var(--font-sans);
    transition: all 0.15s;
  }
  .filter-btn:hover {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }
  .filter-btn--active {
    background: var(--brand-subtle);
    border-color: var(--brand-border);
    color: var(--brand);
  }

  .filter-count {
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    opacity: 0.7;
  }

  .destructive-filter {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 0.8125rem;
    color: var(--text-secondary);
    cursor: pointer;
  }

  /* Change groups */
  .changes-list {
    display: flex;
    flex-direction: column;
    gap: 0.875rem;
  }

  .change-group {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    overflow: hidden;
  }

  .change-group__head {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0.75rem 1.125rem;
    border-bottom: 1px solid var(--border);
    background: var(--surface-subtle);
  }

  .change-group__title {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
    text-transform: capitalize;
  }

  .change-group__count {
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    color: var(--text-muted);
    background: var(--surface);
    border: 1px solid var(--border);
    padding: 1px 6px;
    border-radius: 999px;
  }

  .change-group__items {
    display: flex;
    flex-direction: column;
  }

  .change-item {
    padding: 0.625rem 1.125rem;
    border-bottom: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    gap: 5px;
    transition: background 0.12s;
  }
  .change-item:last-child {
    border-bottom: none;
  }
  .change-item:hover {
    background: var(--surface-subtle);
  }
  .change-item--destructive {
    border-left: 3px solid var(--error);
  }

  .change-item__left {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .change-kind {
    font-size: 0.625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    padding: 2px 6px;
    border-radius: 4px;
    border: 1px solid;
    flex-shrink: 0;
  }

  .change-item__names {
    display: flex;
    align-items: baseline;
    gap: 0;
    font-family: var(--font-mono);
    font-size: 0.875rem;
  }

  .change-table {
    color: var(--text-muted);
    font-size: 0.8125rem;
  }
  .change-name {
    color: var(--text-primary);
    font-weight: 600;
  }

  .change-item__right {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    padding-left: calc(0.625rem + 1rem);
  }

  .destructive-tag {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 0.625rem;
    font-weight: 700;
    color: var(--error);
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .change-detail {
    font-size: 0.75rem;
    color: var(--text-muted);
    font-family: var(--font-mono);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 300px;
  }

  .change-sql {
    margin-top: 4px;
    padding-left: calc(0.625rem + 1rem);
  }

  .change-sql__trigger {
    font-size: 0.6875rem;
    color: var(--brand);
    cursor: pointer;
    font-weight: 500;
    list-style: none;
  }

  .change-sql__code {
    margin-top: 6px;
    padding: 0.5rem 0.75rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--text-primary);
    overflow-x: auto;
    white-space: pre;
    line-height: 1.6;
  }

  @media (max-width: 640px) {
    .diff-page {
      padding: 1rem;
    }
    .results-header {
      flex-direction: column;
      align-items: flex-start;
    }
    .running-card {
      flex-direction: column;
      align-items: flex-start;
      gap: 1rem;
      padding: 1.5rem;
    }
    .review-form {
      grid-template-columns: 1fr;
    }
  }
</style>
