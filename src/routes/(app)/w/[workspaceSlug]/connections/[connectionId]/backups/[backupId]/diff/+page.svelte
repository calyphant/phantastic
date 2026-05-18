<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/backups/[backupId]/diff/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { onDestroy, onMount } from "svelte";
  import {
    createCalyphantApi,
    createSchemaChangeController,
    extractConfirmationToken,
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
  import { workspaceScopedStatusMessage } from "$lib/utils/workspace-api-errors";
  import type {
    ApplyLeaseState,
    BackupRecord,
    Connection,
    PendingSchemaChange,
    SchemaChangeResult,
    SchemaDiffChange,
  } from "$lib/api";

  const api = createCalyphantApi({ baseUrl: "/api/v1" });
  const conn = $derived($page.data?.connection as Connection | undefined);
  const connId = $derived($page.data?.connectionId as string);
  const slug = $derived($page.data?.workspaceSlug as string);
  const backupId = $derived(($page.params as Record<string, string>).backupId);

  // ── State ──
  let backups = $state<BackupRecord[]>([]);
  let loadingBackups = $state(true);
  let selectedTargetId = $state<string>("");
  type DiffResult = {
    changes: SchemaDiffChange[];
    sql: string;
    has_destructive_changes: boolean;
    summary: string;
  };
  let diffResult = $state<DiffResult | null>(null);
  let running = $state(false);
  let runError = $state("");

  // ── Accept as schema-diff migration ──
  let migrationLabel = $state("");
  let reviewedSql = $state(false);
  let creatingMigration = $state(false);
  let diffMigrationResponse = $state<SchemaChangeResult | null>(null);
  let pendingChanges = $state<PendingSchemaChange[]>([]);
  let applyStatusState = $state<ApplyLeaseState | null>(null);
  let applyStatusTimer: ReturnType<typeof setInterval> | null = null;
  let pollingApplyStatus = $state(false);
  const diffMigrationController = $derived(createSchemaChangeController(diffMigrationResponse));
  const diffMigrationIdentity = $derived(diffMigrationController.canonical);
  const connectionApplyLeaseActive = $derived(isApplyLeaseActive(applyStatusState));

  // ── Filters ──
  type FilterKind = "all" | "add" | "drop" | "alter" | "destructive";
  let filter = $state<FilterKind>("all");
  let searchQuery = $state("");

  // ── Derived ──
  const sourceBackup = $derived(backups.find((b) => b.id === backupId));

  const eligibleTargets = $derived(
    backups.filter((b) => b.id !== backupId && b.status === "completed")
  );

  const filteredChanges = $derived(() => {
    if (!diffResult) return [];
    let changes = diffResult.changes;
    if (filter === "destructive") changes = changes.filter((c) => c.is_destructive);
    else if (filter !== "all") changes = changes.filter((c) => c.kind.toLowerCase() === filter);
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      changes = changes.filter(
        (c) =>
          c.object_name.toLowerCase().includes(q) ||
          c.object_type.toLowerCase().includes(q) ||
          (c.table_name ?? "").toLowerCase().includes(q)
      );
    }
    return changes;
  });

  const changeSummary = $derived(() => {
    if (!diffResult) return null;
    const counts = { add: 0, drop: 0, alter: 0, destructive: 0 };
    for (const c of diffResult.changes) {
      const k = c.kind.toLowerCase();
      if (k.includes("add") || k.includes("create")) counts.add++;
      else if (k.includes("drop") || k.includes("remove")) counts.drop++;
      else counts.alter++;
      if (c.is_destructive) counts.destructive++;
    }
    return counts;
  });

  const changeKindColor: Record<string, string> = {
    add: "var(--success)",
    create: "var(--success)",
    drop: "var(--error)",
    remove: "var(--error)",
    alter: "var(--warning)",
    modify: "var(--warning)",
    rename: "var(--info)",
  };
  const changeCounterItems: Array<
    [value: FilterKind, label: string, count: number, color: string]
  > = $derived.by(() => {
    const cs = changeSummary();
    if (!diffResult || !cs) return [];
    return [
      ["all", "All", diffResult.changes.length, "var(--text-muted)"],
      ["add", "Added", cs.add, "var(--success)"],
      ["drop", "Dropped", cs.drop, "var(--error)"],
      ["alter", "Altered", cs.alter, "var(--warning)"],
      ["destructive", "Destructive", cs.destructive, "var(--error)"],
    ];
  });

  const canAcceptBackupDiff = $derived(
    Boolean(diffResult?.sql?.trim()) &&
      reviewedSql &&
      migrationLabel.trim().length > 0 &&
      !connectionApplyLeaseActive
  );

  function getKindColor(kind: string): string {
    const k = kind.toLowerCase();
    for (const [key, color] of Object.entries(changeKindColor)) {
      if (k.includes(key)) return color;
    }
    return "var(--text-muted)";
  }

  function getKindPrefix(kind: string): string {
    const k = kind.toLowerCase();
    if (k.includes("add") || k.includes("create")) return "+";
    if (k.includes("drop") || k.includes("remove")) return "−";
    if (k.includes("alter") || k.includes("modify")) return "~";
    if (k.includes("rename")) return "→";
    return "·";
  }

  function scopedToast(
    status: number | undefined,
    fallbackTitle: string,
    fallbackMessage?: string
  ) {
    const scoped = workspaceScopedStatusMessage(status);
    if (scoped) toast.error(scoped.title, scoped.message);
    else toast.error(fallbackTitle, fallbackMessage);
  }

  // ── Load backups ──
  async function loadBackups() {
    loadingBackups = true;
    try {
      const res = await api.engine.backups.list(connId);
      if (res.ok) {
        backups = res.data.backups ?? [];
        // Default target: most recent completed backup that isn't this one
        const eligible = (res.data.backups ?? []).filter(
          (b) => b.id !== backupId && b.status === "completed"
        );
        if (eligible.length > 0) {
          selectedTargetId = eligible[0].id;
        }
      } else {
        scopedToast(res.meta.status, "Couldn't load backups", res.error.error ?? "");
      }
    } catch {
      toast.error("Network error");
    } finally {
      loadingBackups = false;
    }
  }

  // ── Run diff ──
  async function runDiff() {
    if (!selectedTargetId) return;
    running = true;
    runError = "";
    diffResult = null;
    reviewedSql = false;
    diffMigrationResponse = null;

    try {
      const res = await api.engine.backups.diff(connId, {
        backup_a_id: backupId,
        backup_b_id: selectedTargetId,
      });

      if (res.ok) {
        diffResult = res.data as DiffResult;
        migrationLabel = `Backup diff: ${sourceBackup?.label ?? "source"} → ${backups.find((b) => b.id === selectedTargetId)?.label ?? "target"}`;
        if (!diffResult?.changes?.length) {
          toast.info("No changes", "These two backups have identical schemas.");
        } else if (diffResult.has_destructive_changes) {
          toast.warning("Destructive changes found", "Some changes would drop data.");
        }
      } else {
        const scoped = workspaceScopedStatusMessage(res.meta.status);
        runError = scoped?.message ?? res.error.error ?? "Diff failed.";
        if (scoped) toast.error(scoped.title, scoped.message);
      }
    } catch {
      runError = "Network error.";
    } finally {
      running = false;
    }
  }

  // ── Copy SQL ──
  function copySql() {
    if (!diffResult?.sql) return;
    navigator.clipboard.writeText(diffResult.sql);
    toast.success("SQL copied to clipboard");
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
      "Wait for the active apply lease before registering this backup diff."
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

  async function registerBackupDiffMigration(confirmToken?: string | null) {
    if (
      (!canAcceptBackupDiff && !confirmToken) ||
      !diffResult?.sql?.trim() ||
      !(await ensureApplyLeaseAvailable())
    )
      return;
    creatingMigration = true;
    startApplyStatusPolling();
    const result = await api.engine.schema.diffMigration(connId, {
      label: migrationLabel.trim(),
      migration_label: migrationLabel.trim(),
      up_sql: diffResult.sql,
      down_sql: "",
      source: "backup_diff",
      schema_name: "public",
      apply_mode: "pending",
      dry_run: false,
      save_as_migration: true,
      confirmed: Boolean(confirmToken),
      confirm_token: confirmToken ?? null,
      backup_source_id: backupId,
      backup_target_id: selectedTargetId,
    });
    creatingMigration = false;
    await refreshApplyStatus();

    if (!result.ok) {
      scopedToast(result.meta.status, "Couldn't register backup diff", result.error.error ?? "");
      return;
    }

    diffMigrationResponse = result.data;
    const controller = createSchemaChangeController(result.data);
    if (controller.flags.is_registered || controller.canonical.migration_id) {
      toast.success(
        "Backup diff migration registered",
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
        controller.canonical.message ?? "The backup diff needs review before it can be registered."
      );
    } else if (controller.flags.is_blocked) {
      toast.error(
        "Backup diff blocked",
        controller.canonical.error ??
          controller.canonical.message ??
          "Resolve blockers before continuing."
      );
    } else {
      toast.info("Backup diff response received");
    }
  }

  async function confirmBackupDiffMigration() {
    const token = extractConfirmationToken(diffMigrationResponse);
    if (!token) return;
    await registerBackupDiffMigration(token);
  }

  function fmtDate(iso: string | null): string {
    if (!iso) return "—";
    return new Date(iso).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function fmtBytes(bytes: number | null): string {
    if (!bytes) return "—";
    if (bytes < 1_048_576) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / 1_048_576).toFixed(1)} MB`;
  }

  // ── Show SQL view ──
  let showSql = $state(false);

  onMount(() => {
    loadBackups();
    loadPendingChanges();
    refreshApplyStatus();
    addSchemaLifecycleListeners(handleLifecycleEvent);
  });

  onDestroy(() => {
    stopApplyStatusPolling();
    removeSchemaLifecycleListeners(handleLifecycleEvent);
  });
</script>

<svelte:head>
  <title>Schema Diff — {conn?.name ?? "Connection"}</title>
</svelte:head>

<div class="diff-page">
  <PendingChangeBanners
    changes={pendingChanges}
    connectionId={connId}
    workspaceSlug={slug}
    title="Backup-diff pending changes"
    emptyTitle=""
    onrefresh={loadPendingChanges}
  />
  <!-- Breadcrumb -->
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
    <a href="/w/{slug}/connections/{connId}/backups/{backupId}" class="breadcrumb__link">
      {sourceBackup?.label ?? "Backup"}
    </a>
    <span class="breadcrumb__sep">/</span>
    <span class="breadcrumb__current">Schema diff</span>
  </div>

  <!-- Header -->
  <div class="diff-header">
    <div class="diff-header__left">
      <div class="diff-icon">
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
          <path
            d="M3 4h14M3 9h8M3 14h5"
            stroke="var(--brand)"
            stroke-width="1.5"
            stroke-linecap="round"
          />
          <path
            d="M13 10l4 4-4 4"
            stroke="var(--brand)"
            stroke-width="1.5"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </div>
      <div>
        <h1 class="diff-header__title">Schema diff</h1>
        <p class="diff-header__sub">Compare what changed between two backup snapshots.</p>
      </div>
    </div>
  </div>

  <!-- Comparison picker -->
  <div class="compare-panel">
    <!-- Source (this backup) -->
    <div class="compare-side compare-side--source">
      <p class="compare-side__label">
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
          <circle cx="5" cy="5" r="4" fill="var(--brand)" />
        </svg>
        Source (this backup)
      </p>
      {#if sourceBackup}
        <div class="backup-chip backup-chip--active">
          <p class="backup-chip__name">{sourceBackup.label}</p>
          <p class="backup-chip__meta">
            {fmtDate(sourceBackup.created_at)} · {fmtBytes(sourceBackup.size_bytes)}
          </p>
        </div>
      {:else if loadingBackups}
        <div class="skel" style="height: 58px; border-radius: 8px;"></div>
      {:else}
        <div class="no-backup-msg">Could not load source backup.</div>
      {/if}
    </div>

    <!-- Arrow -->
    <div class="compare-arrow" aria-hidden="true">
      <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
        <path
          d="M4 10h12M12 5l5 5-5 5"
          stroke="var(--text-muted)"
          stroke-width="1.5"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
      <span>diff</span>
    </div>

    <!-- Target selector -->
    <div class="compare-side compare-side--target">
      <p class="compare-side__label">
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
          <circle cx="5" cy="5" r="4" fill="var(--info)" />
        </svg>
        Target (compare against)
      </p>
      {#if loadingBackups}
        <div class="skel" style="height: 58px; border-radius: 8px;"></div>
      {:else if eligibleTargets.length === 0}
        <div class="no-targets">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
            <circle cx="8" cy="8" r="6.5" stroke="var(--text-muted)" stroke-width="1.2" />
            <path
              d="M8 5v3.5M8 10.5v.5"
              stroke="var(--text-muted)"
              stroke-width="1.3"
              stroke-linecap="round"
            />
          </svg>
          <p>No other completed backups to compare against.</p>
        </div>
      {:else}
        <div class="target-list">
          {#each eligibleTargets as bk (bk.id)}
            <label class="backup-chip {selectedTargetId === bk.id ? 'backup-chip--active' : ''}">
              <input type="radio" bind:group={selectedTargetId} value={bk.id} class="sr-only" />
              <p class="backup-chip__name">{bk.label}</p>
              <p class="backup-chip__meta">{fmtDate(bk.created_at)} · {fmtBytes(bk.size_bytes)}</p>
            </label>
          {/each}
        </div>
      {/if}
    </div>

    <!-- Run button -->
    <div class="compare-run">
      <button
        class="btn-primary btn-run-diff"
        onclick={runDiff}
        disabled={running || !selectedTargetId || loadingBackups}
      >
        {#if running}
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" class="spin">
            <circle cx="7" cy="7" r="5.5" stroke="rgba(255,255,255,0.3)" stroke-width="1.5" />
            <path
              d="M7 1.5a5.5 5.5 0 0 1 5.5 5.5"
              stroke="#fff"
              stroke-width="1.5"
              stroke-linecap="round"
            />
          </svg>
          Comparing…
        {:else}
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
            <path
              d="M2 4h10M2 7.5h6M2 11h4"
              stroke="currentColor"
              stroke-width="1.2"
              stroke-linecap="round"
            />
            <path
              d="M10 9.5l2 2-2 2"
              stroke="currentColor"
              stroke-width="1.2"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
          Run diff
        {/if}
      </button>
    </div>
  </div>

  {#if runError}
    <div class="run-error">
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
        <circle cx="7" cy="7" r="5.5" stroke="var(--error)" stroke-width="1.1" />
        <path
          d="M7 4.5v2.5M7 9v.3"
          stroke="var(--error)"
          stroke-width="1.2"
          stroke-linecap="round"
        />
      </svg>
      <span>{runError}</span>
    </div>
  {/if}

  <!-- ── Results ── -->
  {#if diffResult}
    <!-- Summary bar -->
    <div class="summary-bar">
      <div class="summary-bar__left">
        {#if diffResult.has_destructive_changes}
          <span class="destructive-badge">
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
              <path
                d="M6 1L11 10H1L6 1z"
                stroke="currentColor"
                stroke-width="1.1"
                stroke-linejoin="round"
              />
              <path
                d="M6 5v2M6 8.5v.5"
                stroke="currentColor"
                stroke-width="1.1"
                stroke-linecap="round"
              />
            </svg>
            Destructive changes
          </span>
        {:else}
          <span class="safe-badge">
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
              <path
                d="M2 6l3 3 5-5"
                stroke="currentColor"
                stroke-width="1.3"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
            No destructive changes
          </span>
        {/if}
        <span class="summary-text"
          >{diffResult.changes.length} change{diffResult.changes.length !== 1 ? "s" : ""} total</span
        >
        {#if diffResult.summary}
          <span class="summary-desc">· {diffResult.summary}</span>
        {/if}
      </div>
      <div class="summary-bar__right">
        <button class="btn-outline btn-sm" onclick={() => (showSql = !showSql)}>
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
            <path
              d="M2 3.5h8M4 6h6M2 8.5h5"
              stroke="currentColor"
              stroke-width="1.1"
              stroke-linecap="round"
            />
          </svg>
          {showSql ? "Hide SQL" : "View SQL"}
        </button>
        <button class="btn-outline btn-sm" onclick={copySql}>
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
            <rect
              x="3.5"
              y="3.5"
              width="7"
              height="7"
              rx="1"
              stroke="currentColor"
              stroke-width="1"
            />
            <path
              d="M3.5 3.5V2a1 1 0 0 1 1-1H10a1 1 0 0 1 1 1v6.5a1 1 0 0 1-1 1H8.5"
              stroke="currentColor"
              stroke-width="1"
            />
          </svg>
          Copy SQL
        </button>
      </div>
    </div>

    <!-- SQL view -->
    {#if showSql}
      <div class="sql-panel">
        <div class="sql-panel__head">
          <span class="sql-panel__title">Migration SQL</span>
          <button class="sql-panel__copy" onclick={copySql}>Copy</button>
        </div>
        <pre class="sql-panel__code">{diffResult.sql || "-- No SQL generated"}</pre>
      </div>
    {/if}

    <!-- Accept as migration -->
    <div class="accept-diff-card">
      <div class="accept-diff-card__head">
        <div>
          <p class="accept-diff-card__eyebrow">Schema-diff acceptance</p>
          <h2 class="accept-diff-card__title">Register accepted backup changes as a migration</h2>
          <p class="accept-diff-card__sub">
            Backup diffs stay preview-only until this reviewed SQL is routed through the normal
            schema-diff migration acceptance endpoint.
          </p>
        </div>
        {#if diffMigrationTarget()}
          <a class="accept-diff-card__link" href={diffMigrationHref()}>Open migration</a>
        {/if}
      </div>

      <label class="accept-field">
        <span>Migration label</span>
        <input bind:value={migrationLabel} placeholder="Backup diff migration label" />
      </label>

      <label class="accept-check">
        <input type="checkbox" bind:checked={reviewedSql} disabled={!diffResult.sql} />
        <span>I reviewed the generated backup-diff SQL and want to register it as a migration.</span
        >
      </label>

      <div class="accept-actions">
        <button
          class="btn-primary btn-sm"
          onclick={() => registerBackupDiffMigration()}
          disabled={!canAcceptBackupDiff || creatingMigration || connectionApplyLeaseActive}
        >
          {creatingMigration ? "Registering…" : "Register via schema-diff acceptance"}
        </button>
        {#if extractConfirmationToken(diffMigrationResponse)}
          <button
            class="btn-outline btn-sm"
            onclick={confirmBackupDiffMigration}
            disabled={creatingMigration || connectionApplyLeaseActive}
          >
            Confirm with token
          </button>
        {/if}
      </div>

      {#if diffMigrationResponse}
        <SchemaChangeStatePanel
          response={diffMigrationResponse}
          title="Backup diff migration acceptance"
          tone="compact"
        />
      {/if}
    </div>

    <!-- Change counters -->
    {#if changeSummary()}
      <div class="change-counters">
        {#each changeCounterItems as [val, label, count, color] (val)}
          <button
            class="change-counter {filter === val ? 'change-counter--active' : ''}"
            onclick={() => (filter = val as FilterKind)}
            style="--cc: {color}"
          >
            <span class="change-counter__count" style="color: {color}">{count}</span>
            <span class="change-counter__label">{label}</span>
          </button>
        {/each}
      </div>
    {/if}

    <!-- Search -->
    <div class="diff-toolbar">
      <div class="search-wrap">
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" class="search-icon">
          <circle cx="6" cy="6" r="4.5" stroke="currentColor" stroke-width="1.2" />
          <path
            d="M9.5 9.5L12 12"
            stroke="currentColor"
            stroke-width="1.2"
            stroke-linecap="round"
          />
        </svg>
        <input
          type="text"
          bind:value={searchQuery}
          placeholder="Search tables, columns…"
          class="search-input"
        />
        {#if searchQuery}
          <button
            class="search-clear"
            onclick={() => (searchQuery = "")}
            aria-label="Clear search"
            title="Clear search"
          >
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
              <path
                d="M2 2l8 8M10 2L2 10"
                stroke="currentColor"
                stroke-width="1.3"
                stroke-linecap="round"
              />
            </svg>
          </button>
        {/if}
      </div>
      <span class="result-count">
        {filteredChanges().length} of {diffResult.changes.length}
      </span>
    </div>

    <!-- Changes list -->
    {#if filteredChanges().length === 0}
      <div class="no-changes">
        <svg width="32" height="32" viewBox="0 0 32 32" fill="none">
          <circle cx="16" cy="16" r="13" stroke="var(--border-strong)" stroke-width="1.3" />
          <path
            d="M10 16h12M16 10v12"
            stroke="var(--border-strong)"
            stroke-width="1.5"
            stroke-linecap="round"
          />
        </svg>
        <p>
          {diffResult.changes.length === 0
            ? "These backups have identical schemas."
            : "No changes match your filter."}
        </p>
      </div>
    {:else}
      <div class="changes-list">
        {#each filteredChanges() as change, i (i)}
          {@const kColor = getKindColor(change.kind)}
          {@const kPrefix = getKindPrefix(change.kind)}
          <div class="change-row" class:change-row--destructive={change.is_destructive}>
            <div
              class="change-row__prefix"
              style="color: {kColor}; border-color: color-mix(in oklab, {kColor} 30%, transparent); background: color-mix(in oklab, {kColor} 8%, transparent);"
            >
              {kPrefix}
            </div>
            <div class="change-row__body">
              <div class="change-row__top">
                <span class="change-row__object" class:mono={true}>{change.object_name}</span>
                {#if change.table_name && change.table_name !== change.object_name}
                  <span class="change-row__table"
                    >on <span class="mono">{change.table_name}</span></span
                  >
                {/if}
                <span class="change-kind-pill" style="--kc:{kColor}">
                  {change.object_type} · {change.kind}
                </span>
                {#if change.is_destructive}
                  <span class="destructive-chip">
                    <svg width="9" height="9" viewBox="0 0 9 9" fill="none">
                      <path
                        d="M4.5 1L8 8H1L4.5 1z"
                        stroke="currentColor"
                        stroke-width="0.9"
                        stroke-linejoin="round"
                      />
                    </svg>
                    destructive
                  </span>
                {/if}
              </div>
              {#if change.detail}
                <p class="change-row__detail">{change.detail}</p>
              {/if}
              {#if change.sql}
                <pre class="change-row__sql">{change.sql}</pre>
              {/if}
            </div>
          </div>
        {/each}
      </div>
    {/if}
  {/if}
</div>

<style>
  .diff-page {
    max-width: 1100px;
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

  /* Header */
  .diff-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .diff-header__left {
    display: flex;
    align-items: center;
    gap: 0.875rem;
  }

  .diff-icon {
    width: 44px;
    height: 44px;
    border-radius: 11px;
    background: var(--brand-subtle);
    border: 1px solid var(--brand-border);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .diff-header__title {
    font-size: 1.375rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0 0 3px;
    font-family: var(--font-mono);
    letter-spacing: -0.02em;
  }

  .diff-header__sub {
    font-size: 0.875rem;
    color: var(--text-muted);
    margin: 0;
  }

  /* Compare panel */
  .compare-panel {
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    grid-template-rows: auto auto;
    gap: 1rem;
    align-items: start;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    padding: 1.25rem;
  }

  .compare-side__label {
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: 0.6875rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--text-muted);
    margin: 0 0 0.5rem;
  }

  .backup-chip {
    display: block;
    padding: 0.75rem 0.875rem;
    background: var(--surface-subtle);
    border: 1.5px solid var(--border);
    border-radius: var(--radius-md);
    cursor: pointer;
    transition:
      border-color 0.15s,
      background 0.15s;
  }

  .backup-chip--active {
    border-color: var(--brand);
    background: var(--brand-subtle);
  }

  .backup-chip__name {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0 0 2px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .backup-chip__meta {
    font-size: 0.6875rem;
    color: var(--text-muted);
    margin: 0;
    font-family: var(--font-mono);
  }

  .compare-arrow {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 3px;
    color: var(--text-muted);
    font-size: 0.625rem;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    padding-top: 1.5rem;
  }

  .target-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
    max-height: 240px;
    overflow-y: auto;
  }

  .no-targets {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.5rem;
    padding: 1.5rem;
    text-align: center;
    font-size: 0.8125rem;
    color: var(--text-muted);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
  }

  .no-targets p {
    margin: 0;
  }

  .compare-run {
    grid-column: 1 / -1;
    display: flex;
    justify-content: flex-end;
    border-top: 1px solid var(--border);
    padding-top: 1rem;
  }

  .btn-run-diff {
    padding: 0.5625rem 1.5rem;
    font-size: 0.875rem;
  }

  /* Run error */
  .run-error {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0.75rem 1rem;
    background: var(--error-subtle);
    border: 1px solid var(--error-border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    color: var(--error);
  }

  /* Summary bar */
  .summary-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.875rem 1.25rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    flex-wrap: wrap;
  }

  .summary-bar__left {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    flex-wrap: wrap;
  }

  .summary-bar__right {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .destructive-badge {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 3px 9px;
    background: var(--error-subtle);
    border: 1px solid var(--error-border);
    border-radius: 999px;
    font-size: 0.6875rem;
    font-weight: 700;
    color: var(--error);
  }

  .safe-badge {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 3px 9px;
    background: var(--success-subtle);
    border: 1px solid var(--success-border);
    border-radius: 999px;
    font-size: 0.6875rem;
    font-weight: 700;
    color: var(--success);
  }

  .summary-text {
    font-size: 0.8125rem;
    color: var(--text-secondary);
  }

  .summary-desc {
    font-size: 0.8125rem;
    color: var(--text-muted);
  }

  /* SQL panel */
  .sql-panel {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    overflow: hidden;
    animation: slide-down 0.18s ease both;
  }

  @keyframes slide-down {
    from {
      opacity: 0;
      max-height: 0;
    }
    to {
      opacity: 1;
      max-height: 600px;
    }
  }

  .sql-panel__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.625rem 1rem;
    background: var(--surface-subtle);
    border-bottom: 1px solid var(--border);
  }

  .sql-panel__title {
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--text-secondary);
    font-family: var(--font-mono);
  }

  .sql-panel__copy {
    padding: 3px 10px;
    background: none;
    border: 1px solid var(--border);
    border-radius: var(--radius-xs);
    font-size: 0.6875rem;
    color: var(--text-secondary);
    cursor: pointer;
    font-family: var(--font-sans);
    transition: color 0.12s;
  }
  .sql-panel__copy:hover {
    color: var(--text-primary);
  }

  .sql-panel__code {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    line-height: 1.7;
    color: var(--text-primary);
    padding: 1rem;
    margin: 0;
    white-space: pre;
    overflow-x: auto;
    max-height: 420px;
    overflow-y: auto;
  }

  /* Acceptance card */
  .accept-diff-card {
    display: flex;
    flex-direction: column;
    gap: 0.875rem;
    padding: 1rem 1.25rem;
    background:
      linear-gradient(135deg, color-mix(in oklab, var(--brand) 8%, transparent), transparent 46%),
      var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
  }

  .accept-diff-card__head {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 1rem;
  }

  .accept-diff-card__eyebrow {
    margin: 0 0 0.25rem;
    color: var(--brand);
    font-size: 0.625rem;
    font-weight: 800;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }

  .accept-diff-card__title {
    margin: 0;
    color: var(--text-primary);
    font-size: 0.9375rem;
    font-weight: 800;
  }

  .accept-diff-card__sub {
    margin: 0.25rem 0 0;
    color: var(--text-muted);
    font-size: 0.8125rem;
    line-height: 1.5;
  }

  .accept-diff-card__link {
    flex-shrink: 0;
    color: var(--brand);
    border: 1px solid var(--brand-border);
    background: var(--brand-subtle);
    border-radius: var(--radius-sm);
    padding: 0.375rem 0.625rem;
    text-decoration: none;
    font-size: 0.75rem;
    font-weight: 800;
  }

  .accept-field {
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
  }

  .accept-field span {
    color: var(--text-secondary);
    font-size: 0.75rem;
    font-weight: 800;
  }

  .accept-field input {
    width: 100%;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface-subtle);
    color: var(--text-primary);
    font: inherit;
    font-size: 0.8125rem;
    padding: 0.5625rem 0.75rem;
    outline: none;
  }

  .accept-field input:focus {
    border-color: var(--brand);
    box-shadow: 0 0 0 3px var(--brand-subtle);
  }

  .accept-check {
    display: flex;
    align-items: flex-start;
    gap: 0.5rem;
    color: var(--text-secondary);
    font-size: 0.8125rem;
    line-height: 1.45;
  }

  .accept-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  /* Change counters */
  .change-counters {
    display: flex;
    gap: 0.5rem;
    flex-wrap: wrap;
  }

  .change-counter {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 0.375rem 0.875rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    cursor: pointer;
    font-family: var(--font-sans);
    transition: all 0.15s;
  }

  .change-counter:hover {
    border-color: var(--cc);
  }
  .change-counter--active {
    background: color-mix(in oklab, var(--cc) 8%, var(--surface));
    border-color: color-mix(in oklab, var(--cc) 40%, transparent);
  }

  .change-counter__count {
    font-family: var(--font-mono);
    font-size: 0.875rem;
    font-weight: 700;
  }

  .change-counter__label {
    font-size: 0.75rem;
    color: var(--text-secondary);
  }

  /* Toolbar */
  .diff-toolbar {
    display: flex;
    align-items: center;
    gap: 0.75rem;
  }

  .search-wrap {
    flex: 1;
    position: relative;
    display: flex;
    align-items: center;
    max-width: 380px;
  }

  .search-icon {
    position: absolute;
    left: 10px;
    color: var(--text-muted);
    pointer-events: none;
  }

  .search-input {
    width: 100%;
    padding: 0.4375rem 2rem 0.4375rem 2.125rem;
    font-size: 0.8125rem;
    font-family: var(--font-sans);
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    outline: none;
    transition: border-color 0.15s;
  }
  .search-input:focus {
    border-color: var(--brand);
  }
  .search-input::placeholder {
    color: var(--text-muted);
  }

  .search-clear {
    position: absolute;
    right: 8px;
    background: none;
    border: none;
    cursor: pointer;
    color: var(--text-muted);
    display: flex;
    align-items: center;
    transition: color 0.12s;
  }
  .search-clear:hover {
    color: var(--text-primary);
  }

  .result-count {
    font-size: 0.75rem;
    color: var(--text-muted);
    white-space: nowrap;
    margin-left: auto;
  }

  /* Changes list */
  .no-changes {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.75rem;
    padding: 4rem 2rem;
    text-align: center;
    color: var(--text-muted);
    font-size: 0.875rem;
  }

  .no-changes p {
    margin: 0;
  }

  .changes-list {
    display: flex;
    flex-direction: column;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    overflow: hidden;
  }

  .change-row {
    display: flex;
    align-items: flex-start;
    gap: 0.875rem;
    padding: 0.875rem 1.25rem;
    border-bottom: 1px solid var(--border);
    transition: background 0.12s;
  }

  .change-row:last-child {
    border-bottom: none;
  }
  .change-row:hover {
    background: var(--surface-subtle);
  }

  .change-row--destructive {
    border-left: 3px solid var(--error);
    padding-left: calc(1.25rem - 3px);
  }

  .change-row__prefix {
    width: 22px;
    height: 22px;
    border-radius: 5px;
    border: 1px solid;
    display: flex;
    align-items: center;
    justify-content: center;
    font-family: var(--font-mono);
    font-size: 0.875rem;
    font-weight: 700;
    flex-shrink: 0;
    margin-top: 1px;
  }

  .change-row__body {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .change-row__top {
    display: flex;
    align-items: center;
    gap: 7px;
    flex-wrap: wrap;
  }

  .change-row__object {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text-primary);
  }

  .change-row__table {
    font-size: 0.75rem;
    color: var(--text-muted);
  }

  .change-kind-pill {
    font-size: 0.625rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    padding: 2px 7px;
    border-radius: 999px;
    background: color-mix(in oklab, var(--kc) 10%, transparent);
    border: 1px solid color-mix(in oklab, var(--kc) 30%, transparent);
    color: var(--kc);
    white-space: nowrap;
  }

  .destructive-chip {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    font-size: 0.5625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    padding: 2px 6px;
    background: var(--error-subtle);
    color: var(--error);
    border: 1px solid var(--error-border);
    border-radius: 4px;
  }

  .change-row__detail {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
    line-height: 1.4;
  }

  .change-row__sql {
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    line-height: 1.6;
    color: var(--text-secondary);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    padding: 0.375rem 0.625rem;
    margin: 0;
    white-space: pre-wrap;
    word-break: break-word;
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
  .btn-outline:hover {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }

  .btn-sm {
    font-size: 0.75rem;
    padding: 4px 10px;
  }

  /* Skeleton */
  .skel {
    background: linear-gradient(
      90deg,
      var(--surface-subtle) 25%,
      var(--border) 50%,
      var(--surface-subtle) 75%
    );
    background-size: 200% 100%;
    animation: shimmer 1.5s ease-in-out infinite;
  }

  @keyframes shimmer {
    0% {
      background-position: 200% 0;
    }
    100% {
      background-position: -200% 0;
    }
  }

  .spin {
    animation: spin 1s linear infinite;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  .mono {
    font-family: var(--font-mono);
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

  @media (max-width: 768px) {
    .compare-panel {
      grid-template-columns: 1fr;
    }
    .compare-arrow {
      flex-direction: row;
      justify-content: center;
      padding-top: 0;
    }
    .diff-page {
      padding: 1rem;
    }
    .summary-bar {
      flex-direction: column;
      align-items: flex-start;
    }
  }
</style>
