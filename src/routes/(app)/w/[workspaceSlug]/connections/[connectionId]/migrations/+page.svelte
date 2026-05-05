<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { goto } from "$app/navigation";
  import { onMount } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import { toast } from "$lib/stores/toast.svelte";
  import { workspaceScopedStatusMessage } from "$lib/utils/workspace-api-errors";
  import type { Migration, MigrationConflictReport } from "$lib/api";

  const api = createCalyphantApi({ baseUrl: "/api/v1" });

  const conn = $derived($page.data?.connection);
  const slug = $derived($page.data?.workspaceSlug as string);
  const connId = $derived($page.data?.connectionId as string);
  const isReadOnly = $derived(conn?.capabilities?.privileges?.is_read_only === true);

  function scopedToast(status: number | undefined, fallbackTitle: string, fallbackMessage?: string) {
    const scoped = workspaceScopedStatusMessage(status);
    if (scoped) toast.error(scoped.title, scoped.message);
    else toast.error(fallbackTitle, fallbackMessage);
  }

  // ── State ──
  let migrations = $state<Migration[]>([]);
  let loading = $state(true);
  let conflictReport = $state<MigrationConflictReport | null>(null);
  let loadingConflicts = $state(false);

  // ── Filter tabs ──
  type Tab = "all" | "pending" | "applied" | "conflicted";
  let activeTab = $state<Tab>("all");

  // ── Create migration ──
  let showCreate = $state(false);
  let createLabel = $state("");
  let createUpSql = $state("");
  let createDownSql = $state("");
  let creating = $state(false);

  // ── Apply / Rollback ──
  let applyingId = $state<string | null>(null);
  let rollingBackId = $state<string | null>(null);
  let deletingId = $state<string | null>(null);

  // ── Apply-all ──
  let applyingAll = $state(false);
  let confirmApplyAll = $state(false);

  // ── Conflict resolution ──
  let resolvingId = $state<string | null>(null);
  let resolveStrategy = $state<"accept" | "rebase" | "skip" | "squash">("accept");
  let resolveTarget = $state("");

  // ── Force apply ──
  let forceApplyId = $state<string | null>(null);

  async function load() {
    loading = true;
    try {
      const r = await api.engine.migrations.list(connId);
      if (r.ok) {
        migrations = r.data;
      } else {
        scopedToast(r.meta.status, "Couldn't load migrations", r.error.error ?? "");
      }
    } catch {
      toast.error("Network error loading migrations");
    } finally {
      loading = false;
    }
  }

  async function loadConflicts() {
    loadingConflicts = true;
    try {
      const r = await api.engine.migrations.conflicts(connId);
      if (r.ok) {
        conflictReport = r.data;
      }
    } catch {
      // silent
    } finally {
      loadingConflicts = false;
    }
  }

  function navigateToMigration(id: string) {
    goto(`/w/${slug}/connections/${connId}/migrations/${id}`);
  }

  const filtered = $derived(() => {
    switch (activeTab) {
      case "pending":
        return migrations.filter((m) => !m.applied && !m.has_conflict);
      case "applied":
        return migrations.filter((m) => m.applied);
      case "conflicted":
        return migrations.filter((m) => m.has_conflict);
      default:
        return migrations;
    }
  });

  const counts = $derived({
    all: migrations.length,
    pending: migrations.filter((m) => !m.applied && !m.has_conflict).length,
    applied: migrations.filter((m) => m.applied).length,
    conflicted: migrations.filter((m) => m.has_conflict).length,
  });

  const pendingCount = $derived(migrations.filter((m) => !m.applied).length);
  const hasConflicts = $derived(migrations.some((m) => m.has_conflict));

  async function applyOne(m: Migration) {
    if (m.has_conflict && !forceApplyId) {
      toast.error("This migration has conflicts", "Resolve the conflict first, or use force apply.");
      return;
    }
    applyingId = m.id;
    try {
      const forceApply = forceApplyId === m.id;
      const r = await api.engine.migrations.apply(connId, m.id, forceApply);
      if (r.ok) {
        toast.success("Migration applied", m.label);
        forceApplyId = null;
        await load();
      } else {
        const kind = api.engine.migrations.classifyFailure(r);
        if (kind === "insufficient_privileges") {
          toast.error("No write privileges", "This connection is read-only.");
        } else if (kind === "conflict_blocking") {
          toast.error("Conflict is blocking apply", "Resolve first.");
        } else if (kind === "syntax_invalid") {
          toast.error("SQL syntax invalid", "Fix the SQL before applying.");
        } else {
          scopedToast(r.meta.status, "Apply failed", r.error.error ?? "");
        }
      }
    } catch {
      toast.error("Network error");
    } finally {
      applyingId = null;
    }
  }

  async function rollbackOne(m: Migration) {
    if (!m.down_sql) {
      toast.error("No rollback SQL", "This migration was created without a down script.");
      return;
    }
    rollingBackId = m.id;
    try {
      const r = await api.engine.migrations.rollback(connId, m.id);
      if (r.ok) {
        toast.success("Migration rolled back", m.label);
        await load();
      } else {
        const kind = api.engine.migrations.classifyFailure(r);
        if (kind === "rollback_not_allowed") {
          toast.error("Rollback not allowed", "Only the most recently applied migration can be rolled back.");
        } else {
          scopedToast(r.meta.status, "Rollback failed", r.error.error ?? "");
        }
      }
    } catch {
      toast.error("Network error");
    } finally {
      rollingBackId = null;
    }
  }

  async function deleteOne(m: Migration) {
    if (m.applied) {
      toast.error("Can't delete applied migration", "Roll it back first.");
      return;
    }
    deletingId = m.id;
    try {
      const r = await api.engine.migrations.delete(connId, m.id);
      if (r.ok) {
        toast.success("Migration deleted");
        await load();
      } else {
        scopedToast(r.meta.status, "Delete failed", r.error.error ?? "");
      }
    } catch {
      toast.error("Network error");
    } finally {
      deletingId = null;
    }
  }

  async function applyAll() {
    if (hasConflicts) {
      toast.error("Conflicts must be resolved first", "Fix all conflicted migrations before running apply-all.");
      confirmApplyAll = false;
      return;
    }
    applyingAll = true;
    confirmApplyAll = false;
    try {
      const r = await api.engine.migrations.applyAll(connId);
      if (r.ok) {
        const count = r.data.filter((m) => m.applied).length;
        toast.success(`Applied ${count} migration${count !== 1 ? "s" : ""}`);
        await load();
      } else {
        const kind = api.engine.migrations.classifyFailure(r);
        if (kind === "insufficient_privileges") {
          toast.error("No write privileges");
        } else {
          scopedToast(r.meta.status, "Apply-all failed", r.error.error ?? "");
        }
      }
    } catch {
      toast.error("Network error");
    } finally {
      applyingAll = false;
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
        await loadConflicts();
      } else {
        scopedToast(r.meta.status, "Resolve failed", r.error.error ?? "");
        resolvingId = null;
      }
    } catch {
      toast.error("Network error");
      resolvingId = null;
    }
  }

  async function createMigration() {
    if (!createLabel.trim() || !createUpSql.trim()) {
      toast.error("Label and up SQL are required.");
      return;
    }
    creating = true;
    try {
      const r = await api.engine.migrations.create(connId, {
        label: createLabel.trim(),
        up_sql: createUpSql.trim(),
        down_sql: createDownSql.trim() || undefined,
        generated_by: "manual",
      });
      if (r.ok) {
        toast.success("Migration created", createLabel);
        showCreate = false;
        createLabel = "";
        createUpSql = "";
        createDownSql = "";
        await load();
      } else {
        const kind = api.engine.migrations.classifyFailure(r);
        if (kind === "syntax_invalid") {
          toast.error("SQL syntax error", "Fix your SQL and try again.");
        } else {
          scopedToast(r.meta.status, "Create failed", r.error.error ?? "");
        }
      }
    } catch {
      toast.error("Network error");
    } finally {
      creating = false;
    }
  }

  function statusOf(m: Migration): "applied" | "pending" | "conflicted" | "invalid" {
    if (!m.syntax_valid) return "invalid";
    if (m.has_conflict) return "conflicted";
    if (m.applied) return "applied";
    return "pending";
  }

  function generatedByLabel(g: string): string {
    const map: Record<string, string> = {
      manual: "Manual",
      diff: "Schema diff",
      ai: "AI",
      auto: "Auto",
      restore: "Restore",
    };
    return map[g] ?? g;
  }

  function fmtDate(iso: string): string {
    return new Date(iso).toLocaleDateString("en-US", {
      month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
    });
  }

  function fmtVersion(v: string): string {
    // 20240115_143022 → 2024-01-15 14:30
    const m = /^(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})/.exec(v);
    if (m) return `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}`;
    return v;
  }

  onMount(async () => {
    await load();
    await loadConflicts();
  });
</script>

<svelte:head>
  <title>Migrations — {conn?.name ?? "Connection"}</title>
</svelte:head>

<div class="migrations-page">

  <!-- ── Header ── -->
  <div class="page-header">
    <div class="page-header__left">
      <div class="page-icon">
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
          <path d="M2 10h16M10 4l6 6-6 6" stroke="var(--warning)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </div>
      <div>
        <h1 class="page-title">Migrations</h1>
        <p class="page-sub">
          {#if loading}
            Loading…
          {:else}
            {migrations.length} migration{migrations.length !== 1 ? "s" : ""}
            · {counts.applied} applied · {counts.pending} pending
            {#if counts.conflicted > 0}
              · <span class="conflict-count">{counts.conflicted} conflicted</span>
            {/if}
          {/if}
        </p>
      </div>
    </div>

    <div class="page-header__actions">
      {#if !isReadOnly}
        {#if pendingCount > 0 && !hasConflicts}
          <button
            class="btn-apply-all"
            onclick={() => (confirmApplyAll = true)}
            disabled={applyingAll || loading}
          >
            {#if applyingAll}
              <span class="spinner-xs"></span>
              Applying…
            {:else}
              <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                <path d="M2 6.5h9M7 2.5l4 4-4 4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
              Apply all ({pendingCount})
            {/if}
          </button>
        {/if}

        <button class="btn-create" onclick={() => (showCreate = !showCreate)}>
          <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
            <path d="M6.5 2v9M2 6.5h9" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
          </svg>
          New migration
        </button>
      {/if}

      <button class="btn-refresh" onclick={load} disabled={loading} title="Refresh">
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" class:spinning={loading}>
          <path d="M12 7A5 5 0 1 1 7 2M12 2v3.5H8.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </button>
    </div>
  </div>

  <!-- ── Conflict alert ── -->
  {#if hasConflicts && !loading}
    <div class="conflict-alert">
      <div class="conflict-alert__icon">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
          <path d="M8 1.5L14.5 13H1.5L8 1.5z" stroke="var(--error)" stroke-width="1.3" stroke-linejoin="round"/>
          <path d="M8 6v3.5M8 11v.5" stroke="var(--error)" stroke-width="1.3" stroke-linecap="round"/>
        </svg>
      </div>
      <div class="conflict-alert__body">
        <p class="conflict-alert__title">
          {counts.conflicted} migration{counts.conflicted !== 1 ? "s have" : " has"} conflicts
        </p>
        <p class="conflict-alert__sub">
          {#if conflictReport?.summary}
            {conflictReport.summary}
          {:else}
            You can't apply anything until these are resolved. Click a conflicted migration to see your options.
          {/if}
        </p>
      </div>
      <button class="conflict-alert__cta" onclick={() => (activeTab = "conflicted")}>
        View conflicts →
      </button>
    </div>
  {/if}

  <!-- ── Read-only banner ── -->
  {#if isReadOnly}
    <div class="ro-notice">
      <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
        <rect x="0.5" y="5" width="12" height="7.5" rx="1" stroke="var(--warning)" stroke-width="1.1"/>
        <path d="M3 5V3.5a3.5 3.5 0 0 1 7 0V5" stroke="var(--warning)" stroke-width="1.1" stroke-linecap="round"/>
      </svg>
      <span>Read-only connection — applying or creating migrations requires write privileges.</span>
    </div>
  {/if}

  <!-- ── Create form ── -->
  {#if showCreate && !isReadOnly}
    <div class="create-form">
      <div class="create-form__head">
        <h2 class="create-form__title">New migration</h2>
        <button class="close-btn" onclick={() => (showCreate = false)} aria-label="Close">
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
            <path d="M2 2l10 10M12 2L2 12" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
          </svg>
        </button>
      </div>

      <div class="create-form__body">
        <div class="form-field">
          <label class="form-label" for="create-label">Label</label>
          <input
            id="create-label"
            type="text"
            bind:value={createLabel}
            class="form-input"
            placeholder="e.g. add users email index"
            maxlength="120"
          />
          <p class="form-hint">Keep it short and descriptive — like a commit message.</p>
        </div>

        <div class="sql-fields">
          <div class="form-field">
            <label class="form-label" for="create-up">
              Up SQL
              <span class="required-badge">required</span>
            </label>
            <textarea
              id="create-up"
              bind:value={createUpSql}
              class="form-textarea form-textarea--sql"
              placeholder="CREATE INDEX CONCURRENTLY idx_users_email ON users(email);"
              rows={6}
            ></textarea>
            <p class="form-hint">This runs when you apply the migration.</p>
          </div>

          <div class="form-field">
            <label class="form-label" for="create-down">
              Down SQL
              <span class="optional-badge">optional</span>
            </label>
            <textarea
              id="create-down"
              bind:value={createDownSql}
              class="form-textarea form-textarea--sql"
              placeholder="DROP INDEX IF EXISTS idx_users_email;"
              rows={4}
            ></textarea>
            <p class="form-hint">This runs when you roll back. Without it, rollback is disabled.</p>
          </div>
        </div>
      </div>

      <div class="create-form__footer">
        <button class="btn-ghost-sm" onclick={() => (showCreate = false)}>Cancel</button>
        <button
          class="btn-brand"
          onclick={createMigration}
          disabled={creating || !createLabel.trim() || !createUpSql.trim()}
        >
          {#if creating}
            <span class="spinner-xs"></span>
            Creating…
          {:else}
            Create migration
          {/if}
        </button>
      </div>
    </div>
  {/if}

  <!-- ── Tabs ── -->
  <div class="tabs-row">
    {#each [
      { id: "all" as Tab, label: "All", count: counts.all },
      { id: "pending" as Tab, label: "Pending", count: counts.pending },
      { id: "applied" as Tab, label: "Applied", count: counts.applied },
      { id: "conflicted" as Tab, label: "Conflicted", count: counts.conflicted },
    ] as tab (tab.id)}
      <button
        class="tab-btn {activeTab === tab.id ? 'tab-btn--active' : ''} {tab.id === 'conflicted' && counts.conflicted > 0 ? 'tab-btn--danger' : ''}"
        onclick={() => (activeTab = tab.id)}
      >
        {tab.label}
        {#if tab.id === 'conflicted' && loadingConflicts}
          <span class="spinner-xs"></span>
        {:else if tab.count > 0}
          <span class="tab-count {tab.id === 'conflicted' && tab.count > 0 ? 'tab-count--danger' : ''}">{tab.count}</span>
        {/if}
      </button>
    {/each}
  </div>

  <!-- ── Migration list ── -->
  {#if loading}
    <div class="migrations-list">
      {#each { length: 5 } as _, i (i)}
        <div class="migration-skeleton">
          <div class="skeleton" style="width: 80px; height: 10px; border-radius: 3px;"></div>
          <div class="skeleton" style="width: 45%; height: 14px; border-radius: 4px; margin-top: 6px;"></div>
          <div class="skeleton" style="width: 30%; height: 11px; border-radius: 3px; margin-top: 5px;"></div>
        </div>
      {/each}
    </div>

  {:else if filtered().length === 0}
    <div class="empty-state">
      <div class="empty-icon">
        <svg width="48" height="48" viewBox="0 0 48 48" fill="none">
          <path d="M6 24h36M24 10l14 14-14 14" stroke="var(--border-strong)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </div>
      <h2 class="empty-title">
        {activeTab === "all" ? "No migrations yet" :
         activeTab === "pending" ? "Nothing pending" :
         activeTab === "applied" ? "Nothing applied yet" :
         "No conflicts — nice!"}
      </h2>
      <p class="empty-sub">
        {activeTab === "all" ? "Create your first migration to start tracking schema changes." :
         activeTab === "pending" ? "All migrations are applied. You're up to date." :
         activeTab === "applied" ? "Apply a pending migration to see it here." :
         "All migrations are clean. That's exactly where you want to be."}
      </p>
      {#if activeTab === "all" && !isReadOnly}
        <button class="btn-brand" onclick={() => (showCreate = true)}>
          Create your first migration
        </button>
      {/if}
    </div>

  {:else}
    <div class="migrations-list">
      {#each filtered() as m (m.id)}
        {@const status = statusOf(m)}
        <div class="migration-card migration-card--{status}">
          <!-- Left: version + status -->
          <div class="migration-card__left">
            <div class="version-col">
              <span class="version-text">{fmtVersion(m.version)}</span>
              <span class="order-badge">#{m.order_index}</span>
            </div>
            <div class="status-col">
              <span class="status-pill status-pill--{status}">
                {#if status === "applied"}
                  <svg width="9" height="9" viewBox="0 0 9 9" fill="none">
                    <circle cx="4.5" cy="4.5" r="4" fill="var(--success)"/>
                    <path d="M2.5 4.5l1.5 1.5 2.5-2.5" stroke="white" stroke-width="1" stroke-linecap="round" stroke-linejoin="round"/>
                  </svg>
                  Applied
                {:else if status === "pending"}
                  <span class="status-dot status-dot--pending"></span>
                  Pending
                {:else if status === "conflicted"}
                  <svg width="9" height="9" viewBox="0 0 9 9" fill="none">
                    <path d="M4.5 1L8 7.5H1L4.5 1z" fill="var(--error)" stroke="none"/>
                    <path d="M4.5 3.5v2M4.5 6.5v.3" stroke="white" stroke-width="0.8" stroke-linecap="round"/>
                  </svg>
                  Conflicted
                {:else}
                  <span class="status-dot status-dot--invalid"></span>
                  Invalid SQL
                {/if}
              </span>
              <span class="gen-badge">{generatedByLabel(m.generated_by)}</span>
            </div>
          </div>

          <!-- Center: label + meta -->
          <div class="migration-card__body">
            <button
              class="migration-label"
              onclick={() => navigateToMigration(m.id)}
            >
              {m.label}
            </button>
            <div class="migration-meta">
              <span class="meta-item">
                <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
                  <circle cx="5.5" cy="5.5" r="4" stroke="currentColor" stroke-width="0.9"/>
                  <path d="M5.5 3v2.5l1.5 1" stroke="currentColor" stroke-width="0.9" stroke-linecap="round"/>
                </svg>
                {fmtDate(m.created_at)}
              </span>
              {#if m.applied_at}
                <span class="meta-item meta-item--applied">
                  <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
                    <circle cx="5.5" cy="5.5" r="4" fill="var(--success-subtle)" stroke="var(--success)" stroke-width="0.9"/>
                    <path d="M3.5 5.5l1.5 1.5 2.5-2.5" stroke="var(--success)" stroke-width="0.9" stroke-linecap="round" stroke-linejoin="round"/>
                  </svg>
                  Applied {fmtDate(m.applied_at)}
                </span>
              {/if}
              {#if m.error}
                <span class="meta-item meta-item--error">
                  <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
                    <circle cx="5.5" cy="5.5" r="4" stroke="var(--error)" stroke-width="0.9"/>
                    <path d="M5.5 3.5v2.5M5.5 7.5v.3" stroke="var(--error)" stroke-width="0.9" stroke-linecap="round"/>
                  </svg>
                  {m.error.slice(0, 60)}{m.error.length > 60 ? "…" : ""}
                </span>
              {/if}
              {#if !m.down_sql && m.applied}
                <span class="meta-item meta-item--warn">No rollback SQL</span>
              {/if}
            </div>

            <!-- Conflict detail ── -->
            {#if m.has_conflict && m.conflict_report}
              <div class="conflict-inline">
                <div class="conflict-inline__header">
                  <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                    <path d="M6 1L11 10H1L6 1z" fill="var(--error-subtle)" stroke="var(--error)" stroke-width="0.9" stroke-linejoin="round"/>
                    <path d="M6 4.5v2.5M6 8.5v.3" stroke="var(--error)" stroke-width="0.9" stroke-linecap="round"/>
                  </svg>
                  <span>Conflict: {m.conflict_report.summary}</span>
                </div>

                <!-- Resolve controls -->
                {#if resolvingId === m.id}
                  <div class="resolve-form">
                    <div class="resolve-form__row">
                      <span class="resolve-label">Strategy</span>
                      <div class="strategy-buttons">
                        {#each ["accept", "rebase", "skip", "squash"] as s (s)}
                          <button
                            class="strategy-btn {resolveStrategy === s ? 'strategy-btn--active' : ''}"
                            onclick={() => (resolveStrategy = s as typeof resolveStrategy)}
                          >
                            {s.charAt(0).toUpperCase() + s.slice(1)}
                          </button>
                        {/each}
                      </div>
                    </div>
                    {#if resolveStrategy === "rebase" || resolveStrategy === "squash"}
                      <div class="resolve-form__row">
                        <label class="resolve-label" for="resolve-target">Target migration ID</label>
                        <input
                          id="resolve-target"
                          type="text"
                          bind:value={resolveTarget}
                          class="form-input form-input--sm"
                          placeholder="Migration UUID…"
                        />
                      </div>
                    {/if}
                    <div class="resolve-form__actions">
                      <button class="btn-resolve" onclick={() => resolveConflict(m)}>
                        Apply resolution
                      </button>
                      <button class="btn-ghost-xs" onclick={() => (resolvingId = null)}>
                        Cancel
                      </button>
                    </div>
                  </div>
                {:else}
                  <div class="conflict-actions">
                    <button class="btn-resolve-trigger" onclick={() => (resolvingId = m.id)}>
                      <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
                        <path d="M2 9L9 2M5 2h4v4" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/>
                      </svg>
                      Resolve conflict
                    </button>
                    <button
                      class="btn-force-apply"
                      onclick={() => { forceApplyId = m.id; applyOne(m); }}
                      title="Apply anyway — use with caution"
                    >
                      Force apply
                    </button>
                  </div>
                {/if}
              </div>
            {/if}
          </div>

          <!-- Right: actions -->
          <div class="migration-card__actions">
            <button
              class="card-action-btn"
              onclick={() => navigateToMigration(m.id)}
              title="View details"
            >
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                <path d="M7 1.5c-3 0-5 3-5 5.5s2 5.5 5 5.5 5-3 5-5.5-2-5.5-5-5.5z" stroke="currentColor" stroke-width="1.1"/>
                <path d="M7 5.5v4M7 4.5v.3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
              </svg>
            </button>

            {#if !isReadOnly}
              {#if !m.applied && m.syntax_valid && !m.has_conflict}
                <button
                  class="card-action-btn card-action-btn--apply"
                  onclick={() => applyOne(m)}
                  disabled={!!applyingId || !!applyingAll}
                  title="Apply this migration"
                >
                  {#if applyingId === m.id}
                    <span class="spinner-xs"></span>
                  {:else}
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                      <path d="M2 7h10M7 3l4 4-4 4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
                    </svg>
                  {/if}
                </button>
              {/if}

              {#if m.applied && m.down_sql}
                <button
                  class="card-action-btn card-action-btn--rollback"
                  onclick={() => rollbackOne(m)}
                  disabled={!!rollingBackId || !!applyingId}
                  title="Roll back this migration"
                >
                  {#if rollingBackId === m.id}
                    <span class="spinner-xs"></span>
                  {:else}
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                      <path d="M12 7H4M7 3l-4 4 4 4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
                    </svg>
                  {/if}
                </button>
              {/if}

              {#if !m.applied}
                <button
                  class="card-action-btn card-action-btn--delete"
                  onclick={() => deleteOne(m)}
                  disabled={!!deletingId}
                  title="Delete this migration"
                >
                  {#if deletingId === m.id}
                    <span class="spinner-xs"></span>
                  {:else}
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                      <path d="M2 3h10l-.8 7.5a1 1 0 0 1-1 .9H3.8a1 1 0 0 1-1-.9L2 3z" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/>
                      <path d="M1 3h12M4.5 3V2h5v1" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>
                    </svg>
                  {/if}
                </button>
              {/if}
            {/if}
          </div>
        </div>
      {/each}
    </div>
  {/if}

  <!-- ── Apply-all confirmation ── -->
  {#if confirmApplyAll}
    <div class="modal-backdrop" role="presentation" tabindex="-1" onclick={() => (confirmApplyAll = false)} onkeydown={(e) => e.key === "Escape" && (confirmApplyAll = false)}>
      <div class="modal modal--sm" role="dialog" aria-modal="true" tabindex="-1" onclick={(e) => e.stopPropagation()} onkeydown={(e) => e.stopPropagation()}>
        <div class="modal-header">
          <h2 class="modal-title">Apply all pending migrations?</h2>
        </div>
        <div class="modal-body">
          <div class="confirm-body">
            <div class="confirm-icon">
              <svg width="28" height="28" viewBox="0 0 28 28" fill="none">
                <path d="M7 14h14M14 7l7 7-7 7" stroke="var(--warning)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
            </div>
            <p class="confirm-text">
              You're about to run <strong>{pendingCount} migration{pendingCount !== 1 ? "s" : ""}</strong> in order.
              Each one runs inside a transaction — if one fails, it stops there without touching the ones after it.
            </p>
            <p class="confirm-subtext">This affects your live database. Make sure you have a backup if you're on production.</p>
          </div>
        </div>
        <div class="modal-footer">
          <button class="btn-ghost-sm" onclick={() => (confirmApplyAll = false)}>Cancel</button>
          <button class="btn-warning" onclick={applyAll}>
            Apply {pendingCount} migration{pendingCount !== 1 ? "s" : ""}
          </button>
        </div>
      </div>
    </div>
  {/if}

</div>

<style>
  .migrations-page {
    max-width: 1000px;
    margin: 0 auto;
    padding: 1.5rem 1.5rem 4rem;
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
  }

  /* ── Header ── */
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
    width: 44px;
    height: 44px;
    border-radius: 11px;
    background: color-mix(in oklab, var(--warning) 10%, var(--surface));
    border: 1px solid color-mix(in oklab, var(--warning) 22%, var(--border));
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

  .conflict-count {
    color: var(--error);
    font-weight: 600;
  }

  .page-header__actions {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .btn-apply-all {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.4375rem 0.875rem;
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
  .btn-apply-all:hover:not(:disabled) {
    background: color-mix(in oklab, var(--warning) 18%, var(--surface));
  }
  .btn-apply-all:disabled { opacity: 0.5; cursor: not-allowed; }

  .btn-create {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.4375rem 0.875rem;
    background: var(--brand);
    color: #fff;
    border: none;
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 600;
    cursor: pointer;
    font-family: var(--font-sans);
    transition: background 0.15s;
  }
  .btn-create:hover { background: var(--brand-hover); }

  .btn-refresh {
    width: 32px;
    height: 32px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    color: var(--text-muted);
    cursor: pointer;
    transition: color 0.15s, border-color 0.15s;
  }
  .btn-refresh:hover:not(:disabled) { color: var(--text-primary); border-color: var(--border-strong); }
  .btn-refresh:disabled { opacity: 0.5; cursor: not-allowed; }

  @keyframes spin { to { transform: rotate(360deg); } }
  .spinning { animation: spin 1s linear infinite; }

  /* ── Conflict alert ── */
  .conflict-alert {
    display: flex;
    align-items: flex-start;
    gap: 0.875rem;
    padding: 1rem 1.25rem;
    background: color-mix(in oklab, var(--error) 7%, var(--surface));
    border: 1px solid var(--error-border);
    border-radius: var(--radius-lg);
    flex-wrap: wrap;
    animation: slide-down 0.2s ease both;
  }

  @keyframes slide-down {
    from { opacity: 0; transform: translateY(-6px); }
    to { opacity: 1; transform: translateY(0); }
  }

  .conflict-alert__icon { flex-shrink: 0; margin-top: 1px; }

  .conflict-alert__body { flex: 1; min-width: 0; }

  .conflict-alert__title {
    font-size: 0.875rem;
    font-weight: 700;
    color: var(--error);
    margin: 0 0 3px;
  }

  .conflict-alert__sub {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.5;
  }

  .conflict-alert__cta {
    padding: 4px 12px;
    background: var(--error);
    color: #fff;
    border: none;
    border-radius: 999px;
    font-size: 0.75rem;
    font-weight: 700;
    cursor: pointer;
    white-space: nowrap;
    font-family: var(--font-sans);
    align-self: flex-start;
    transition: opacity 0.15s;
  }
  .conflict-alert__cta:hover { opacity: 0.85; }

  /* ── Read-only notice ── */
  .ro-notice {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0.625rem 1rem;
    background: color-mix(in oklab, var(--warning) 7%, var(--surface));
    border: 1px solid var(--warning-border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    color: var(--text-secondary);
  }

  /* ── Create form ── */
  .create-form {
    background: var(--surface);
    border: 1px solid var(--brand-border);
    border-radius: var(--radius-xl);
    overflow: hidden;
    animation: slide-down 0.2s ease both;
    box-shadow: 0 0 0 3px var(--brand-subtle);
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
    margin: 0;
  }

  .close-btn {
    width: 26px;
    height: 26px;
    border-radius: var(--radius-sm);
    background: none;
    border: none;
    cursor: pointer;
    color: var(--text-muted);
    display: flex;
    align-items: center;
    justify-content: center;
    transition: color 0.12s, background 0.12s;
  }
  .close-btn:hover { color: var(--text-primary); background: var(--surface-subtle); }

  .create-form__body {
    padding: 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  .sql-fields {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 1rem;
  }

  .form-field { display: flex; flex-direction: column; gap: 5px; }

  .form-label {
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--text-secondary);
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .required-badge {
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

  .optional-badge {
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

  .form-input {
    padding: 0.4375rem 0.75rem;
    font-family: var(--font-sans);
    font-size: 0.875rem;
    color: var(--text-primary);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    outline: none;
    transition: border-color 0.15s;
  }
  .form-input:focus { border-color: var(--brand); background: var(--surface); }
  .form-input::placeholder { color: var(--text-muted); }

  .form-input--sm { font-size: 0.8125rem; padding: 0.3125rem 0.625rem; }

  .form-textarea {
    padding: 0.625rem 0.75rem;
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    color: var(--text-primary);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    outline: none;
    resize: vertical;
    transition: border-color 0.15s;
    line-height: 1.6;
  }
  .form-textarea:focus { border-color: var(--brand); background: var(--surface); }
  .form-textarea::placeholder { color: var(--text-muted); font-style: italic; }
  .form-textarea--sql { tab-size: 2; }

  .form-hint {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
    line-height: 1.4;
  }

  .create-form__footer {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 0.5rem;
    padding: 0.875rem 1.25rem;
    background: var(--surface-subtle);
    border-top: 1px solid var(--border);
  }

  /* ── Tabs ── */
  .tabs-row {
    display: flex;
    gap: 2px;
    border-bottom: 2px solid var(--border);
    padding-bottom: 0;
    overflow-x: auto;
    scrollbar-width: none;
  }
  .tabs-row::-webkit-scrollbar { display: none; }

  .tab-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.5rem 1rem;
    background: none;
    border: none;
    border-bottom: 2px solid transparent;
    margin-bottom: -2px;
    font-size: 0.875rem;
    font-weight: 500;
    color: var(--text-muted);
    cursor: pointer;
    white-space: nowrap;
    transition: color 0.15s, border-color 0.15s;
    font-family: var(--font-sans);
  }
  .tab-btn:hover { color: var(--text-primary); }
  .tab-btn--active { color: var(--brand); border-bottom-color: var(--brand); font-weight: 600; }
  .tab-btn--danger.tab-btn--active { color: var(--error); border-bottom-color: var(--error); }

  .tab-count {
    font-size: 0.625rem;
    font-weight: 700;
    padding: 1px 5px;
    border-radius: 999px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    color: var(--text-muted);
    min-width: 18px;
    text-align: center;
  }

  .tab-count--danger {
    background: var(--error-subtle);
    border-color: var(--error-border);
    color: var(--error);
  }

  /* ── Migration list ── */
  .migrations-list {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  /* ── Skeleton ── */
  .migration-skeleton {
    padding: 1rem 1.25rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
  }

  .skeleton {
    background: linear-gradient(90deg, var(--surface-subtle) 25%, var(--border) 50%, var(--surface-subtle) 75%);
    background-size: 200% 100%;
    animation: shimmer 1.5s ease-in-out infinite;
  }

  @keyframes shimmer { 0% { background-position: 200% 0; } 100% { background-position: -200% 0; } }

  /* ── Migration card ── */
  .migration-card {
    display: flex;
    align-items: flex-start;
    gap: 1rem;
    padding: 1rem 1.25rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    transition: border-color 0.15s, box-shadow 0.15s;
    position: relative;
  }

  .migration-card:hover { border-color: var(--border-strong); box-shadow: var(--shadow-sm); }

  .migration-card--applied {
    border-left: 3px solid var(--success);
  }

  .migration-card--pending {
    border-left: 3px solid var(--border-strong);
  }

  .migration-card--conflicted {
    border-left: 3px solid var(--error);
    background: color-mix(in oklab, var(--error) 2%, var(--surface));
  }

  .migration-card--invalid {
    border-left: 3px solid var(--text-muted);
    opacity: 0.75;
  }

  .migration-card__left {
    display: flex;
    flex-direction: column;
    gap: 5px;
    min-width: 140px;
    flex-shrink: 0;
  }

  .version-col {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .version-text {
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    color: var(--text-muted);
  }

  .order-badge {
    font-size: 0.5625rem;
    font-weight: 700;
    color: var(--text-muted);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    padding: 1px 5px;
    border-radius: 3px;
    font-family: var(--font-mono);
  }

  .status-col {
    display: flex;
    align-items: center;
    gap: 5px;
    flex-wrap: wrap;
  }

  .status-pill {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 7px;
    border-radius: 999px;
    font-size: 0.6875rem;
    font-weight: 600;
    border: 1px solid;
  }

  .status-pill--applied {
    background: var(--success-subtle);
    color: var(--success);
    border-color: var(--success-border);
  }

  .status-pill--pending {
    background: var(--surface-subtle);
    color: var(--text-secondary);
    border-color: var(--border);
  }

  .status-pill--conflicted {
    background: var(--error-subtle);
    color: var(--error);
    border-color: var(--error-border);
  }

  .status-pill--invalid {
    background: var(--surface-subtle);
    color: var(--text-muted);
    border-color: var(--border);
  }

  .status-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    flex-shrink: 0;
  }

  .status-dot--pending { background: var(--text-muted); }
  .status-dot--invalid { background: var(--text-muted); opacity: 0.5; }

  .gen-badge {
    font-size: 0.5625rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--text-muted);
    padding: 1px 5px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 3px;
  }

  .migration-card__body {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .migration-label {
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--text-primary);
    text-decoration: none;
    display: block;
    transition: color 0.12s;
  }

  .migration-label:hover { color: var(--brand); }

  .migration-meta {
    display: flex;
    align-items: center;
    gap: 0.875rem;
    flex-wrap: wrap;
  }

  .meta-item {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 0.75rem;
    color: var(--text-muted);
  }

  .meta-item--applied { color: var(--success); }
  .meta-item--error { color: var(--error); }
  .meta-item--warn { color: var(--warning); }

  /* ── Conflict inline ── */
  .conflict-inline {
    margin-top: 8px;
    padding: 0.75rem;
    background: color-mix(in oklab, var(--error) 5%, var(--surface-subtle));
    border: 1px solid var(--error-border);
    border-radius: var(--radius-md);
  }

  .conflict-inline__header {
    display: flex;
    align-items: flex-start;
    gap: 6px;
    font-size: 0.8125rem;
    color: var(--error);
    margin-bottom: 8px;
    line-height: 1.4;
  }

  .conflict-actions {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .btn-resolve-trigger {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 4px 10px;
    background: var(--error);
    color: #fff;
    border: none;
    border-radius: var(--radius-sm);
    font-size: 0.75rem;
    font-weight: 600;
    cursor: pointer;
    font-family: var(--font-sans);
    transition: opacity 0.15s;
  }
  .btn-resolve-trigger:hover { opacity: 0.85; }

  .btn-force-apply {
    padding: 3px 9px;
    background: none;
    border: 1px solid var(--error-border);
    border-radius: var(--radius-sm);
    font-size: 0.75rem;
    color: var(--error);
    cursor: pointer;
    font-family: var(--font-sans);
    opacity: 0.7;
    transition: opacity 0.15s;
  }
  .btn-force-apply:hover { opacity: 1; background: var(--error-subtle); }

  /* ── Resolve form ── */
  .resolve-form {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .resolve-form__row {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .resolve-label {
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--text-secondary);
  }

  .strategy-buttons {
    display: flex;
    gap: 4px;
    flex-wrap: wrap;
  }

  .strategy-btn {
    padding: 3px 10px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 999px;
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--text-secondary);
    cursor: pointer;
    font-family: var(--font-sans);
    transition: all 0.12s;
  }
  .strategy-btn:hover { border-color: var(--border-strong); color: var(--text-primary); }
  .strategy-btn--active {
    background: var(--brand-subtle);
    border-color: var(--brand-border);
    color: var(--brand);
    font-weight: 600;
  }

  .resolve-form__actions {
    display: flex;
    gap: 6px;
    align-items: center;
  }

  .btn-resolve {
    padding: 4px 12px;
    background: var(--brand);
    color: #fff;
    border: none;
    border-radius: var(--radius-sm);
    font-size: 0.75rem;
    font-weight: 600;
    cursor: pointer;
    font-family: var(--font-sans);
    transition: background 0.15s;
  }
  .btn-resolve:hover { background: var(--brand-hover); }

  .btn-ghost-xs {
    padding: 3px 8px;
    background: none;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    font-size: 0.75rem;
    color: var(--text-muted);
    cursor: pointer;
    font-family: var(--font-sans);
  }

  /* ── Card action buttons ── */
  .migration-card__actions {
    display: flex;
    flex-direction: column;
    gap: 4px;
    flex-shrink: 0;
  }

  .card-action-btn {
    width: 30px;
    height: 30px;
    border-radius: var(--radius-sm);
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    color: var(--text-muted);
    cursor: pointer;
    text-decoration: none;
    transition: all 0.12s;
    font-family: var(--font-sans);
  }
  .card-action-btn:hover { color: var(--text-primary); border-color: var(--border-strong); background: var(--surface); }
  .card-action-btn:disabled { opacity: 0.4; cursor: not-allowed; }

  .card-action-btn--apply {
    color: var(--success);
    border-color: var(--success-border);
    background: var(--success-subtle);
  }
  .card-action-btn--apply:hover { background: color-mix(in oklab, var(--success) 15%, transparent); }

  .card-action-btn--rollback {
    color: var(--warning);
    border-color: var(--warning-border);
    background: var(--warning-subtle);
  }
  .card-action-btn--rollback:hover { background: color-mix(in oklab, var(--warning) 15%, transparent); }

  .card-action-btn--delete {
    color: var(--error);
    border-color: var(--error-border);
    background: var(--error-subtle);
  }
  .card-action-btn--delete:hover { background: color-mix(in oklab, var(--error) 15%, transparent); }

  /* ── Empty state ── */
  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.875rem;
    padding: 4rem 2rem;
    text-align: center;
  }

  .empty-icon { opacity: 0.4; }

  .empty-title {
    font-size: 1.0625rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
  }

  .empty-sub {
    font-size: 0.875rem;
    color: var(--text-muted);
    margin: 0;
    max-width: 38ch;
    line-height: 1.6;
  }

  /* ── Modal ── */
  .modal-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(0,0,0,0.45);
    z-index: var(--z-modal);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 1.5rem;
    backdrop-filter: blur(2px);
    animation: fade-in 0.15s ease both;
  }

  @keyframes fade-in { from { opacity: 0; } to { opacity: 1; } }

  .modal {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    width: 100%;
    max-width: 480px;
    overflow: hidden;
    box-shadow: var(--shadow-xl);
    display: flex;
    flex-direction: column;
    animation: scale-in 0.18s ease both;
  }
  .modal--sm { max-width: 400px; }
  @keyframes scale-in { from { transform: scale(0.95); opacity: 0; } to { transform: scale(1); opacity: 1; } }

  .modal-header {
    padding: 1rem 1.25rem;
    border-bottom: 1px solid var(--border);
  }

  .modal-title {
    font-size: 0.9375rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
  }

  .modal-body { padding: 1.25rem; }

  .modal-footer {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
    padding: 0.875rem 1.25rem;
    border-top: 1px solid var(--border);
    background: var(--surface-subtle);
  }

  .confirm-body {
    display: flex;
    flex-direction: column;
    gap: 0.875rem;
    text-align: center;
    align-items: center;
  }

  .confirm-icon {
    width: 56px;
    height: 56px;
    border-radius: 50%;
    background: color-mix(in oklab, var(--warning) 10%, transparent);
    border: 2px solid color-mix(in oklab, var(--warning) 30%, transparent);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .confirm-text {
    font-size: 0.9375rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.6;
  }
  .confirm-text strong { color: var(--text-primary); }

  .confirm-subtext {
    font-size: 0.8125rem;
    color: var(--text-muted);
    margin: 0;
    line-height: 1.5;
    font-style: italic;
  }

  /* ── Buttons ── */
  .btn-brand {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.4375rem 1rem;
    background: var(--brand);
    color: #fff;
    border: none;
    border-radius: var(--radius-md);
    font-size: 0.875rem;
    font-weight: 600;
    cursor: pointer;
    font-family: var(--font-sans);
    transition: background 0.15s;
  }
  .btn-brand:hover:not(:disabled) { background: var(--brand-hover); }
  .btn-brand:disabled { opacity: 0.5; cursor: not-allowed; }

  .btn-warning {
    padding: 0.4375rem 1rem;
    background: var(--warning);
    color: #fff;
    border: none;
    border-radius: var(--radius-md);
    font-size: 0.875rem;
    font-weight: 600;
    cursor: pointer;
    font-family: var(--font-sans);
    transition: opacity 0.15s;
  }
  .btn-warning:hover { opacity: 0.88; }

  .btn-ghost-sm {
    padding: 0.4375rem 0.875rem;
    background: none;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    font-size: 0.875rem;
    color: var(--text-secondary);
    cursor: pointer;
    font-family: var(--font-sans);
    transition: border-color 0.15s;
  }
  .btn-ghost-sm:hover { border-color: var(--border-strong); }

  /* Spinner */
  .spinner-xs {
    width: 12px;
    height: 12px;
    border: 1.5px solid rgba(255,255,255,0.3);
    border-top-color: #fff;
    border-radius: 50%;
    animation: spin 0.6s linear infinite;
    flex-shrink: 0;
  }

  @media (max-width: 640px) {
    .migrations-page { padding: 1rem 1rem 3rem; }
    .sql-fields { grid-template-columns: 1fr; }
    .migration-card { flex-direction: column; gap: 0.625rem; }
    .migration-card__actions { flex-direction: row; }
    .migration-card__left { min-width: unset; }
  }
</style>