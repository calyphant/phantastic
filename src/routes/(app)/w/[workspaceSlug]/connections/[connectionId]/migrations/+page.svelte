<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { onMount, onDestroy } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { toast } from "$lib/stores/toast.svelte";
  import { workspaceScopedStatusMessage } from "$lib/utils/workspace-api-errors";
  import type {
    ApplyMigrationRequest,
    MigrationApplyStatusResponse,
    MigrationConflict,
    MigrationConflictsResponse,
    MigrationResponse,
  } from "$lib/api";
  import {
    displayState,
    isActionablePending,
    fmtDate,
    fmtVersion,
    classifyApplyFailure,
    failureMessage,
    newIdempotencyKey,
    STATE_LABELS,
    RISK_LABELS,
    GENERATED_BY_LABELS,
    type ApplyRecovery,
  } from "./shared";

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });

  const conn = $derived($page.data?.connection);
  const slug = $derived($page.data?.workspaceSlug as string);
  const connId = $derived($page.data?.connectionId as string);
  const isReadOnly = $derived(conn?.capabilities?.privileges?.is_read_only === true);

  function scopedToast(status: number | undefined, title: string, msg?: string) {
    const s = workspaceScopedStatusMessage(status);
    if (s) toast.error(s.title, s.message);
    else toast.error(title, msg);
  }

  // ─── State ───────────────────────────────────────────────────────────
  const PAGE_SIZE = 50;
  let migrations = $state<MigrationResponse[]>([]);
  let loading = $state(true);
  let loadingMore = $state(false);
  let hasMore = $state(false);
  let conflictReport = $state<MigrationConflictsResponse | null>(null);
  let applyStatus = $state<MigrationApplyStatusResponse | null>(null);
  let pollTimer: ReturnType<typeof setInterval> | null = null;

  type Tab = "all" | "pending" | "applied" | "issues" | "archived";
  let activeTab = $state<Tab>("all");

  // ─── Create form ──────────────────────────────────────────────────────
  let showCreate = $state(false);
  let createLabel = $state("");
  let createUpSql = $state("");
  let createDownSql = $state("");
  let creating = $state(false);
  let validating = $state(false);
  let validation = $state<{ valid: boolean; error: string | null } | null>(null);
  let validateTimer: ReturnType<typeof setTimeout> | null = null;

  // ─── Action state ─────────────────────────────────────────────────────
  let applyingId = $state<string | null>(null);
  let applyingAll = $state(false);
  let rollingBackId = $state<string | null>(null);
  let deletingId = $state<string | null>(null);
  let confirmApplyAll = $state(false);

  // ─── Apply handshake ──────────────────────────────────────────────────
  type HandshakeTarget = { type: "one"; migration: MigrationResponse } | { type: "all" };
  let handshake = $state<{ recovery: ApplyRecovery; target: HandshakeTarget } | null>(null);
  let handshakeBusy = $state(false);
  let forceReason = $state("");
  let backupId = $state("");

  // ─── Derived ──────────────────────────────────────────────────────────
  const conflictsById = $derived(new Map<string, MigrationConflict[]>(
    (conflictReport?.conflicts ?? []).reduce((acc, c) => {
      const list = acc.get(c.migration_id) ?? [];
      list.push(c);
      acc.set(c.migration_id, list);
      return acc;
    }, new Map<string, MigrationConflict[]>()),
  ));

  const actionablePending = $derived(migrations.filter(isActionablePending));
  const appliedMigs = $derived(migrations.filter((m) => displayState(m) === "applied"));
  const issueMigs = $derived(migrations.filter((m) =>
    ["failed", "conflicted", "invalid"].includes(displayState(m)),
  ));
  const archivedMigs = $derived(migrations.filter((m) => displayState(m) === "archived"));
  const hasConflicts = $derived((conflictReport?.conflicted_count ?? 0) > 0 || migrations.some((m) => m.has_conflict));
  const applyLocked = $derived(applyStatus?.applying === true);

  const counts = $derived({
    all: migrations.length,
    pending: actionablePending.length,
    applied: appliedMigs.length,
    issues: issueMigs.length,
    archived: archivedMigs.length,
  });

  const filtered = $derived.by(() => {
    switch (activeTab) {
      case "pending": return actionablePending;
      case "applied": return appliedMigs;
      case "issues": return issueMigs;
      case "archived": return archivedMigs;
      default: return migrations;
    }
  });

  // ─── Load ─────────────────────────────────────────────────────────────
  async function load({ showSpinner = true }: { showSpinner?: boolean } = {}) {
    if (showSpinner) loading = true;
    try {
      const loadedCount = Math.max(migrations.length, PAGE_SIZE);
      const [mRes, cRes, sRes] = await Promise.all([
        api.engine.migrations.list(connId, { limit: loadedCount, offset: 0 }),
        api.engine.migrations.conflicts(connId),
        api.engine.migrations.applyStatus(connId),
      ]);
      if (mRes.ok) {
        migrations = mRes.data;
        hasMore = mRes.data.length === loadedCount;
      } else {
        scopedToast(mRes.meta.status, "Couldn't load migrations", failureMessage(mRes));
      }
      if (cRes.ok) conflictReport = cRes.data;
      if (sRes.ok) {
        applyStatus = sRes.data;
        if (sRes.data.applying) ensurePoll();
      }
    } catch {
      toast.error("Network error");
    } finally {
      if (showSpinner) loading = false;
    }
  }

  async function loadMore() {
    loadingMore = true;
    try {
      const r = await api.engine.migrations.list(connId, { limit: PAGE_SIZE, offset: migrations.length });
      if (r.ok) {
        migrations = [...migrations, ...r.data];
        hasMore = r.data.length === PAGE_SIZE;
      } else {
        scopedToast(r.meta.status, "Couldn't load more", failureMessage(r));
      }
    } catch {
      toast.error("Network error");
    } finally {
      loadingMore = false;
    }
  }

  async function refreshApplyStatus() {
    const r = await api.engine.migrations.applyStatus(connId);
    if (r.ok) {
      applyStatus = r.data;
      if (r.data.applying) ensurePoll();
      else stopPoll();
    }
  }

  function ensurePoll() {
    if (pollTimer) return;
    pollTimer = setInterval(async () => {
      await refreshApplyStatus();
      if (!applyStatus?.applying) await load({ showSpinner: false });
    }, 5000);
  }

  function stopPoll() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  // ─── Create ───────────────────────────────────────────────────────────
  function onUpSqlInput() {
    validation = null;
    if (validateTimer) clearTimeout(validateTimer);
    const sql = createUpSql.trim();
    if (!sql) return;
    validateTimer = setTimeout(async () => {
      validating = true;
      const r = await api.engine.migrations.validate(connId, { up_sql: sql });
      if (r.ok) validation = { valid: r.data.syntax_valid, error: r.data.validation_error };
      validating = false;
    }, 600);
  }

  async function createMigration() {
    if (!createLabel.trim() || !createUpSql.trim()) {
      toast.error("Label and Up SQL are required.");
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
        if (r.data.has_conflict) toast.warning("Created with conflicts", "Apply is blocked until they're resolved.");
        else toast.success("Migration created", createLabel.trim());
        showCreate = false;
        createLabel = ""; createUpSql = ""; createDownSql = ""; validation = null;
        await load();
      } else {
        const k = api.engine.migrations.classifyFailure(r);
        scopedToast(r.meta.status, "Create failed",
          k === "syntax_validation_failed" ? failureMessage(r) : failureMessage(r));
      }
    } catch {
      toast.error("Network error");
    } finally {
      creating = false;
    }
  }

  // ─── Apply (single / all) with guided handshake ───────────────────────
  async function runApply(target: HandshakeTarget, body: ApplyMigrationRequest = {}) {
    const req: ApplyMigrationRequest = { idempotency_key: newIdempotencyKey(), ...body };
    if (target.type === "one") {
      applyingId = target.migration.id;
      try {
        const r = await api.engine.migrations.apply(connId, target.migration.id, req);
        if (r.ok) {
          toast.success("Migration applied", target.migration.label);
          handshake = null;
          await load();
        } else {
          handleApplyFailure(r, target);
        }
      } catch {
        toast.error("Network error");
      } finally {
        applyingId = null;
        handshakeBusy = false;
        await refreshApplyStatus();
      }
    } else {
      applyingAll = true;
      confirmApplyAll = false;
      try {
        const r = await api.engine.migrations.applyAll(connId, req);
        if (r.ok) {
          const n = r.data.filter((m) => m.applied).length;
          toast.success(`Applied ${n} migration${n !== 1 ? "s" : ""}`);
          handshake = null;
          await load();
        } else {
          handleApplyFailure(r, target);
        }
      } catch {
        toast.error("Network error");
      } finally {
        applyingAll = false;
        handshakeBusy = false;
        await refreshApplyStatus();
      }
    }
  }

  function handleApplyFailure(
    r: Extract<Awaited<ReturnType<typeof api.engine.migrations.apply>>, { ok: false }>,
    target: HandshakeTarget,
  ) {
    const kind = api.engine.migrations.classifyFailure(r);
    const forceAllowed = target.type === "one" && target.migration.force_apply_allowed === true;
    const recovery = classifyApplyFailure(kind, r, forceAllowed);
    if (recovery.kind === "blocked") {
      handshake = null;
      toast.error(recovery.title, recovery.message);
      if (kind === "apply_lock_contention") void refreshApplyStatus();
    } else {
      forceReason = "";
      backupId = "";
      handshake = { recovery, target };
    }
  }

  function confirmHandshake() {
    if (!handshake) return;
    handshakeBusy = true;
    const rec = handshake.recovery;
    const body: ApplyMigrationRequest =
      rec.kind === "confirm"
        ? { confirmed: true, confirm_token: rec.confirmToken ?? undefined }
        : rec.kind === "backup"
          ? { backup_id: backupId.trim() || undefined }
          : { force_apply: true, force_reason: forceReason.trim() };
    void runApply(handshake.target, body);
  }

  // ─── Rollback / delete ────────────────────────────────────────────────
  async function rollbackOne(m: MigrationResponse) {
    if (!m.down_sql) { toast.error("No rollback SQL on this migration."); return; }
    rollingBackId = m.id;
    try {
      const r = await api.engine.migrations.rollback(connId, m.id);
      if (r.ok) { toast.success("Rolled back", m.label); await load(); }
      else {
        const k = api.engine.migrations.classifyFailure(r);
        scopedToast(r.meta.status, "Rollback failed",
          k === "baseline_rollback_forbidden" ? "Baseline migrations can't be rolled back." : failureMessage(r));
      }
    } catch { toast.error("Network error"); }
    finally { rollingBackId = null; }
  }

  async function deleteOne(m: MigrationResponse) {
    if (m.applied) { toast.error("Roll back first before deleting."); return; }
    deletingId = m.id;
    try {
      const r = await api.engine.migrations.delete(connId, m.id);
      if (r.ok) { toast.success("Deleted", m.label); await load(); }
      else scopedToast(r.meta.status, "Delete failed", failureMessage(r));
    } catch { toast.error("Network error"); }
    finally { deletingId = null; }
  }

  function detailUrl(m: MigrationResponse): string {
    return `/w/${slug}/connections/${connId}/migrations/${m.id}`;
  }

  onMount(() => {
    void load();
    return () => {
      stopPoll();
      if (validateTimer) clearTimeout(validateTimer);
    };
  });
  onDestroy(stopPoll);
</script>

<svelte:head>
  <title>Migrations — {conn?.name ?? "Connection"}</title>
</svelte:head>

<div class="pg">

  <!-- ─── Header ─── -->
  <header class="pg__header">
    <div class="pg__header-left">
      <div class="pg__icon-wrap">
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path d="M3 10h14M11 4l6 6-6 6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </div>
      <div>
        <h1 class="pg__title">Migrations</h1>
        <p class="pg__subtitle">
          {#if loading}Loading…
          {:else}{counts.all}{hasMore ? "+" : ""} total · <span class="clr-brand">{counts.pending} pending</span> · {counts.applied} applied{counts.issues > 0 ? ` · ${counts.issues} need attention` : ""}
          {/if}
        </p>
      </div>
    </div>

    <div class="pg__header-actions">
      {#if !isReadOnly && counts.pending > 0}
        <button class="btn btn--warning" onclick={() => (confirmApplyAll = true)} disabled={applyingAll || loading || applyLocked || hasConflicts}>
          {#if applyingAll}<span class="spin"></span>Applying…{:else}Apply pending ({counts.pending}){/if}
        </button>
      {/if}
      {#if !isReadOnly}
        <button class="btn btn--primary" onclick={() => (showCreate = !showCreate)}>
          <svg width="13" height="13" viewBox="0 0 13 13" fill="none"><path d="M6.5 2v9M2 6.5h9" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
          New migration
        </button>
      {/if}
      <button class="btn btn--ghost btn--icon" onclick={() => load()} disabled={loading} aria-label="Refresh">
        <svg width="15" height="15" viewBox="0 0 15 15" fill="none" class:spinning={loading}>
          <path d="M13 7.5A5.5 5.5 0 1 1 7.5 2M13 2v4H9" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </button>
    </div>
  </header>

  <!-- ─── Apply-lock banner ─── -->
  {#if applyLocked && applyStatus}
    <div class="banner banner--info" role="status">
      <span class="spin spin--info"></span>
      <p>
        <strong>An apply is in progress</strong>
        {#if applyStatus.migration_version}— {applyStatus.migration_version}{/if}
        {#if applyStatus.started_at}(started {fmtDate(applyStatus.started_at)}){/if}.
        Apply actions are disabled until it finishes.
      </p>
    </div>
  {/if}

  <!-- ─── Conflict banner ─── -->
  {#if hasConflicts && !loading}
    <div class="banner banner--error">
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M7 1.5L12.5 12H1.5L7 1.5z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><path d="M7 5.5v3M7 10v.4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>
      <div>
        <p class="banner__title">
          {conflictReport?.conflicted_count ?? "Some"} migration{(conflictReport?.conflicted_count ?? 0) !== 1 ? "s" : ""} conflicted
          {#if conflictReport?.has_divergent_heads}· divergent heads: {conflictReport.divergent_head_versions.join(", ")}{/if}
        </p>
        <p class="banner__body">{conflictReport?.summary ?? "Resolve conflicts before applying — apply-all is blocked."}</p>
      </div>
      <button class="btn btn--sm btn--danger" onclick={() => (activeTab = "issues")}>View →</button>
    </div>
  {/if}

  {#if isReadOnly}
    <div class="banner banner--warn">
      <svg width="13" height="13" viewBox="0 0 13 13" fill="none"><rect x="0.5" y="5" width="12" height="7.5" rx="1" stroke="currentColor" stroke-width="1.1"/><path d="M3 5V3.5a3.5 3.5 0 0 1 7 0V5" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/></svg>
      <p>Read-only connection — creating, applying, and deleting migrations is disabled.</p>
    </div>
  {/if}

  <!-- ─── Create form ─── -->
  {#if showCreate && !isReadOnly}
    <div class="create-form">
      <div class="create-form__head">
        <h2 class="create-form__title">New migration</h2>
        <button class="btn btn--ghost btn--icon" onclick={() => (showCreate = false)} aria-label="Close">
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M2 2l10 10M12 2L2 12" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>
        </button>
      </div>

      <div class="create-form__body">
        <div class="field">
          <label class="field__label" for="cf-label">Label <span class="field__required">required</span></label>
          <input id="cf-label" class="field__input" bind:value={createLabel} placeholder="add_users_email_index" maxlength="120" />
          <span class="field__hint">Treat it like a commit message — short, imperative, descriptive.</span>
        </div>

        <div class="sql-grid">
          <div class="field">
            <label class="field__label" for="cf-up">
              Up SQL <span class="field__required">required</span>
              {#if validating}
                <span class="validate-chip validate-chip--busy">checking…</span>
              {:else if validation}
                <span class="validate-chip {validation.valid ? 'validate-chip--ok' : 'validate-chip--bad'}">
                  {validation.valid ? "syntax OK" : "syntax error"}
                </span>
              {/if}
            </label>
            <textarea id="cf-up" class="field__textarea" bind:value={createUpSql} oninput={onUpSqlInput} placeholder="CREATE INDEX CONCURRENTLY …" rows={7}></textarea>
            {#if validation && !validation.valid && validation.error}
              <span class="field__error">{validation.error}</span>
            {:else}
              <span class="field__hint">Runs on apply. Checked as you type.</span>
            {/if}
          </div>
          <div class="field">
            <label class="field__label" for="cf-down">Down SQL <span class="field__optional">optional</span></label>
            <textarea id="cf-down" class="field__textarea" bind:value={createDownSql} placeholder="DROP INDEX IF EXISTS …" rows={7}></textarea>
            <span class="field__hint">Runs on rollback. Without it, rollback is unavailable.</span>
          </div>
        </div>
      </div>

      <div class="create-form__footer">
        <button class="btn btn--ghost" onclick={() => (showCreate = false)}>Cancel</button>
        <button class="btn btn--primary" onclick={createMigration} disabled={creating || validating || !createLabel.trim() || !createUpSql.trim() || (validation !== null && !validation.valid)}>
          {#if creating}<span class="spin"></span>Creating…{:else}Create migration{/if}
        </button>
      </div>
    </div>
  {/if}

  <!-- ─── Tabs ─── -->
  <div class="tabs" role="tablist">
    {#each ([
      { id: "all",      label: "All",      count: counts.all },
      { id: "pending",  label: "Pending",  count: counts.pending },
      { id: "applied",  label: "Applied",  count: counts.applied },
      { id: "issues",   label: "Issues",   count: counts.issues },
      { id: "archived", label: "Archived", count: counts.archived },
    ] as const) as tab (tab.id)}
      <button
        role="tab"
        aria-selected={activeTab === tab.id}
        class="tab {activeTab === tab.id ? 'tab--active' : ''} {tab.id === 'issues' && tab.count > 0 ? 'tab--alert' : ''}"
        onclick={() => (activeTab = tab.id)}
      >
        {tab.label}
        {#if tab.count > 0}<span class="tab__pill">{tab.count}</span>{/if}
      </button>
    {/each}
  </div>

  <!-- ─── List ─── -->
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

  {:else if filtered.length === 0}
    <div class="empty">
      <h2 class="empty__title">
        {activeTab === "all" ? "No migrations yet"
        : activeTab === "pending" ? "Nothing pending"
        : activeTab === "applied" ? "Nothing applied yet"
        : activeTab === "issues" ? "No issues"
        : "No archived migrations"}
      </h2>
      <p class="empty__body">
        {activeTab === "all" ? "Create your first migration to start tracking schema changes."
        : activeTab === "pending" ? "Every active-series migration is applied. You're current."
        : activeTab === "applied" ? "Apply a pending migration to see it here."
        : activeTab === "issues" ? "No failed, conflicted, or invalid migrations."
        : "No migrations on archived series."}
      </p>
      {#if activeTab === "all" && !isReadOnly}
        <button class="btn btn--primary" onclick={() => (showCreate = true)}>Create first migration</button>
      {/if}
    </div>

  {:else}
    <div class="list" role="list">
      {#each filtered as m (m.id)}
        {@const state = displayState(m)}
        {@const cardConflicts = conflictsById.get(m.id) ?? []}
        {@const objects = m.affected_objects ?? []}
        <article class="card card--{state}" role="listitem">
          <div class="card__body">
            <div class="card__meta-row">
              <span class="pill pill--{state}">{STATE_LABELS[state]}</span>
              {#if m.risk_level && m.risk_level !== "normal"}
                <span class="pill pill--risk-{m.risk_level}">{RISK_LABELS[m.risk_level]}</span>
              {/if}
              {#if m.approval_status}
                <span class="gen-badge">approval: {m.approval_status}</span>
              {/if}
              {#if m.generated_by}
                <span class="gen-badge">{GENERATED_BY_LABELS[m.generated_by] ?? m.generated_by}</span>
              {/if}
              {#if m.series_name && !m.is_active_series}
                <span class="gen-badge gen-badge--series">{m.series_name}</span>
              {/if}
              <span class="version">{fmtVersion(m.version)}</span>
              <span class="order-num">#{m.order_index}</span>
            </div>

            <a class="card__label" href={detailUrl(m)}>{m.label}</a>

            <div class="card__dates">
              <span class="date-item">Created {fmtDate(m.created_at)}</span>
              {#if m.applied_at}<span class="date-item date-item--applied">Applied {fmtDate(m.applied_at)}</span>{/if}
              {#if m.rolled_back_at}<span class="date-item">Rolled back {fmtDate(m.rolled_back_at)}</span>{/if}
              {#if (m.pending_predecessor_count ?? 0) > 0}
                <span class="date-item date-item--warn">{m.pending_predecessor_count} earlier pending</span>
              {/if}
              {#if objects.length > 0}
                <span class="date-item" title={objects.map((o) => `${o.kind} ${o.schema ? o.schema + "." : ""}${o.name}`).join(", ")}>
                  {objects.length} object{objects.length !== 1 ? "s" : ""} affected
                </span>
              {/if}
            </div>

            {#if m.error}
              <div class="card__error">{m.error.slice(0, 120)}{m.error.length > 120 ? "…" : ""}</div>
            {/if}

            {#if cardConflicts.length > 0}
              <div class="conflict-inline">
                {#each cardConflicts as c (c.code + c.migration_id)}
                  <div class="conflict-inline__row">
                    <span class="conflict-inline__code">{c.severity} · {c.code}</span>
                    <span>{c.message}</span>
                  </div>
                {/each}
                <a class="btn btn--sm btn--danger" href={detailUrl(m)}>Resolve on detail page →</a>
              </div>
            {/if}
          </div>

          <div class="card__actions">
            <a class="card-btn" href={detailUrl(m)} title="View details" aria-label="View details">
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><circle cx="7" cy="7" r="5" stroke="currentColor" stroke-width="1.1"/><path d="M7 5v4M7 4v.3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>
            </a>
            {#if !isReadOnly}
              {#if state === "pending" || state === "failed"}
                <button class="card-btn card-btn--apply" onclick={() => runApply({ type: "one", migration: m })}
                  disabled={!!applyingId || applyingAll || applyLocked} title="Apply" aria-label="Apply">
                  {#if applyingId === m.id}<span class="spin spin--sm"></span>{:else}
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M2 7h10M7 3l4 4-4 4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>
                  {/if}
                </button>
              {/if}
              {#if state === "applied" && m.down_sql}
                <button class="card-btn card-btn--rollback" onclick={() => rollbackOne(m)}
                  disabled={!!rollingBackId || !!applyingId || applyLocked} title="Roll back" aria-label="Roll back">
                  {#if rollingBackId === m.id}<span class="spin spin--sm"></span>{:else}
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M12 7H4M7 3l-4 4 4 4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>
                  {/if}
                </button>
              {/if}
              {#if !m.applied}
                <button class="card-btn card-btn--delete" onclick={() => deleteOne(m)}
                  disabled={!!deletingId} title="Delete" aria-label="Delete">
                  {#if deletingId === m.id}<span class="spin spin--sm"></span>{:else}
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M2 3.5h10l-.8 7a1 1 0 0 1-1 .9H3.8a1 1 0 0 1-1-.9L2 3.5z" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/><path d="M1 3.5h12M4.5 3.5V2.5a.5.5 0 0 1 .5-.5h4a.5.5 0 0 1 .5.5v1" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/></svg>
                  {/if}
                </button>
              {/if}
            {/if}
          </div>
        </article>
      {/each}
    </div>

    {#if hasMore && activeTab === "all"}
      <button class="btn btn--ghost load-more" onclick={loadMore} disabled={loadingMore}>
        {#if loadingMore}<span class="spin"></span>Loading…{:else}Load more{/if}
      </button>
    {/if}
  {/if}
</div>

<!-- ─── Apply-all confirm ─── -->
{#if confirmApplyAll}
  <div class="modal-backdrop" role="presentation" tabindex="-1"
    onclick={() => (confirmApplyAll = false)}
    onkeydown={(e) => e.key === "Escape" && (confirmApplyAll = false)}>
    <div class="modal" role="dialog" aria-modal="true" tabindex="-1"
      onclick={(e) => e.stopPropagation()} onkeydown={(e) => e.stopPropagation()}>
      <div class="modal__head">
        <h2 class="modal__title">Apply {counts.pending} pending migration{counts.pending !== 1 ? "s" : ""}?</h2>
      </div>
      <div class="modal__body">
        <p class="modal__text">
          Runs every pending active-series migration in order against the live database.
          A failure stops the run at that migration. Ensure you have a recent backup.
        </p>
      </div>
      <div class="modal__footer">
        <button class="btn btn--ghost" onclick={() => (confirmApplyAll = false)}>Cancel</button>
        <button class="btn btn--warning" onclick={() => runApply({ type: "all" })}>Apply all</button>
      </div>
    </div>
  </div>
{/if}

<!-- ─── Apply handshake modal ─── -->
{#if handshake}
  {@const rec = handshake.recovery}
  <div class="modal-backdrop" role="presentation" tabindex="-1"
    onclick={() => (handshake = null)}
    onkeydown={(e) => e.key === "Escape" && (handshake = null)}>
    <div class="modal" role="dialog" aria-modal="true" tabindex="-1"
      onclick={(e) => e.stopPropagation()} onkeydown={(e) => e.stopPropagation()}>
      <div class="modal__head">
        <h2 class="modal__title">
          {rec.kind === "confirm" ? "Confirmation required"
          : rec.kind === "backup" ? "Backup required"
          : "Force apply?"}
        </h2>
      </div>
      <div class="modal__body">
        <p class="modal__text">{rec.message}</p>

        {#if handshake.target.type === "one"}
          {@const m = handshake.target.migration}
          <div class="handshake-summary">
            <strong>{m.label}</strong>
            {#if m.risk_level && m.risk_level !== "normal"}
              <span class="pill pill--risk-{m.risk_level}">{RISK_LABELS[m.risk_level]}</span>
            {/if}
            {#if (m.affected_objects ?? []).length > 0}
              <span class="modal__hint">Affects: {(m.affected_objects ?? []).map((o) => o.name).join(", ")}</span>
            {/if}
          </div>
        {/if}

        {#if rec.kind === "backup"}
          <div class="field">
            <label class="field__label" for="hs-backup">Backup ID <span class="field__optional">optional</span></label>
            <input id="hs-backup" class="field__input" bind:value={backupId} placeholder="Existing backup UUID…" />
            <span class="field__hint">
              No recent backup? <a href="/w/{slug}/connections/{connId}/backups">Create one on the backups page</a>, then retry with its ID.
            </span>
          </div>
        {:else if rec.kind === "force_offer"}
          <div class="field">
            <label class="field__label" for="hs-reason">Reason <span class="field__required">required</span></label>
            <input id="hs-reason" class="field__input" bind:value={forceReason} placeholder="Why this must run now…" maxlength="500" />
            <span class="field__hint">Recorded in the force-apply audit log.</span>
          </div>
        {/if}
      </div>
      <div class="modal__footer">
        <button class="btn btn--ghost" onclick={() => (handshake = null)}>Cancel</button>
        <button class="btn btn--warning" onclick={confirmHandshake}
          disabled={handshakeBusy || (rec.kind === "force_offer" && !forceReason.trim())}>
          {#if handshakeBusy}<span class="spin"></span>Working…
          {:else}{rec.kind === "confirm" ? "Confirm and apply" : rec.kind === "backup" ? "Retry apply" : "Force apply"}{/if}
        </button>
      </div>
    </div>
  </div>
{/if}

<style>
  .clr-brand { color: var(--brand); }

  .pg {
    max-width: 1040px;
    margin: 0 auto;
    padding: 1.75rem 1.75rem 5rem;
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  /* ─── Header ─── */
  .pg__header { display: flex; align-items: flex-start; justify-content: space-between; gap: 1rem; flex-wrap: wrap; }
  .pg__header-left { display: flex; align-items: center; gap: 1rem; }
  .pg__icon-wrap {
    width: 48px; height: 48px; border-radius: 12px;
    background: color-mix(in oklab, var(--brand) 10%, var(--surface));
    border: 1px solid color-mix(in oklab, var(--brand) 22%, var(--border));
    display: flex; align-items: center; justify-content: center;
    color: var(--brand); flex-shrink: 0;
  }
  .pg__title { font-family: var(--font-mono); font-size: 1.375rem; font-weight: 700; color: var(--text-primary); letter-spacing: -0.025em; margin: 0 0 3px; }
  .pg__subtitle { font-size: 0.8125rem; color: var(--text-muted); margin: 0; }
  .pg__header-actions { display: flex; align-items: center; gap: 0.5rem; }

  /* ─── Banners ─── */
  .banner {
    display: flex; align-items: flex-start; gap: 0.75rem;
    padding: 0.875rem 1.125rem; border-radius: 10px; border: 1px solid;
    font-size: 0.8125rem; line-height: 1.5;
  }
  .banner svg, .banner .spin { flex-shrink: 0; margin-top: 1px; }
  .banner--error { background: color-mix(in oklab, var(--error) 7%, var(--surface)); border-color: var(--error-border); color: var(--text-secondary); }
  .banner--error svg { color: var(--error); }
  .banner--warn { background: color-mix(in oklab, var(--warning) 7%, var(--surface)); border-color: var(--warning-border); color: var(--text-secondary); }
  .banner--warn svg { color: var(--warning); }
  .banner--info { background: color-mix(in oklab, var(--info) 6%, var(--surface)); border-color: var(--info-border); color: var(--text-secondary); }
  .banner > div { flex: 1; }
  .banner__title { font-weight: 700; color: var(--text-primary); margin: 0 0 2px; }
  .banner__body { margin: 0; }
  .banner p { margin: 0; }

  /* ─── Create form ─── */
  .create-form {
    background: var(--surface); border: 1px solid var(--brand-border);
    border-radius: 14px; overflow: hidden;
  }
  .create-form__head { display: flex; align-items: center; justify-content: space-between; padding: 1rem 1.25rem; border-bottom: 1px solid var(--border); }
  .create-form__title { font-size: 0.9375rem; font-weight: 700; color: var(--text-primary); margin: 0; }
  .create-form__body { padding: 1.25rem; display: flex; flex-direction: column; gap: 1rem; }
  .create-form__footer { display: flex; justify-content: flex-end; gap: 0.5rem; padding: 0.875rem 1.25rem; background: var(--surface-subtle); border-top: 1px solid var(--border); }
  .sql-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 1rem; }

  /* ─── Fields ─── */
  .field { display: flex; flex-direction: column; gap: 5px; }
  .field__label { font-size: 0.75rem; font-weight: 600; color: var(--text-secondary); display: flex; align-items: center; gap: 5px; }
  .field__required, .field__optional {
    font-size: 0.5625rem; font-weight: 700; text-transform: uppercase; letter-spacing: .06em;
    padding: 1px 5px; border-radius: 3px; border: 1px solid;
  }
  .field__required { color: var(--brand); background: var(--brand-subtle); border-color: var(--brand-border); }
  .field__optional { color: var(--text-muted); background: var(--surface-subtle); border-color: var(--border); }
  .field__input {
    padding: 0.4375rem 0.75rem; font-family: var(--font-sans); font-size: 0.875rem;
    color: var(--text-primary); background: var(--surface-subtle);
    border: 1px solid var(--border); border-radius: 8px; outline: none;
    transition: border-color .15s, background .15s;
  }
  .field__input:focus { border-color: var(--brand); background: var(--surface); }
  .field__textarea {
    padding: 0.625rem 0.75rem; font-family: var(--font-mono); font-size: 0.8125rem; line-height: 1.65;
    color: var(--text-primary); background: var(--surface-subtle);
    border: 1px solid var(--border); border-radius: 8px; outline: none; resize: vertical; tab-size: 2;
    transition: border-color .15s, background .15s;
  }
  .field__textarea:focus { border-color: var(--brand); background: var(--surface); }
  .field__hint { font-size: 0.75rem; color: var(--text-muted); line-height: 1.4; }
  .field__hint a { color: var(--brand); }
  .field__error { font-size: 0.75rem; color: var(--error); line-height: 1.4; font-family: var(--font-mono); }

  .validate-chip {
    font-size: 0.625rem; font-weight: 700; padding: 1px 7px; border-radius: 999px; border: 1px solid;
  }
  .validate-chip--busy { color: var(--text-muted); background: var(--surface-subtle); border-color: var(--border); }
  .validate-chip--ok { color: var(--success); background: var(--success-subtle); border-color: var(--success-border); }
  .validate-chip--bad { color: var(--error); background: var(--error-subtle); border-color: var(--error-border); }

  /* ─── Tabs ─── */
  .tabs { display: flex; border-bottom: 2px solid var(--border); overflow-x: auto; scrollbar-width: none; }
  .tabs::-webkit-scrollbar { display: none; }
  .tab {
    display: inline-flex; align-items: center; gap: 7px; padding: .5rem 1rem;
    font-size: 0.875rem; font-weight: 500; color: var(--text-muted);
    background: none; border: none; border-bottom: 2px solid transparent; margin-bottom: -2px;
    cursor: pointer; white-space: nowrap; font-family: var(--font-sans);
    transition: color .15s, border-color .15s;
  }
  .tab:hover { color: var(--text-primary); }
  .tab--active { color: var(--brand); border-bottom-color: var(--brand); font-weight: 600; }
  .tab--alert { color: var(--error); }
  .tab__pill {
    font-size: 0.5625rem; font-weight: 700; padding: 1px 6px; border-radius: 999px;
    background: var(--surface-subtle); border: 1px solid var(--border); color: var(--text-muted);
    min-width: 20px; text-align: center;
  }

  /* ─── Cards ─── */
  .list { display: flex; flex-direction: column; }
  .card {
    display: flex; align-items: flex-start;
    background: var(--surface); border: 1px solid var(--border); margin-top: -1px;
    transition: border-color .15s; position: relative;
    padding: 0.875rem 0.875rem 0.875rem 1.125rem;
    gap: 0.75rem;
  }
  .list .card:first-child { border-radius: 12px 12px 0 0; margin-top: 0; }
  .list .card:last-child { border-radius: 0 0 12px 12px; }
  .list .card:only-child { border-radius: 12px; }
  .card:hover { z-index: 1; border-color: var(--border-strong); }

  .card--applied    { border-left: 3px solid var(--success); }
  .card--pending    { border-left: 3px solid var(--brand); }
  .card--failed     { border-left: 3px solid var(--error); }
  .card--conflicted { border-left: 3px solid var(--error); background: color-mix(in oklab, var(--error) 2%, var(--surface)); }
  .card--invalid    { border-left: 3px solid var(--warning); }
  .card--skipped, .card--superseded, .card--archived { border-left: 3px solid var(--border-strong); opacity: .75; }

  .card__body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 5px; }
  .card__meta-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .card__label {
    font-family: var(--font-mono); font-size: 0.9375rem; font-weight: 600;
    color: var(--text-primary); text-decoration: none; line-height: 1.3; width: fit-content;
  }
  .card__label:hover { color: var(--brand); }
  .card__dates { display: flex; align-items: center; gap: 1rem; flex-wrap: wrap; margin-top: 2px; }
  .card__error { font-size: 0.75rem; color: var(--error); line-height: 1.4; font-family: var(--font-mono); }

  .pill {
    display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px;
    border-radius: 999px; font-size: 0.6875rem; font-weight: 700; border: 1px solid;
  }
  .pill--applied    { color: var(--success); background: var(--success-subtle); border-color: var(--success-border); }
  .pill--pending    { color: var(--brand); background: var(--brand-subtle); border-color: var(--brand-border); }
  .pill--failed,
  .pill--conflicted { color: var(--error); background: var(--error-subtle); border-color: var(--error-border); }
  .pill--invalid    { color: var(--warning); background: var(--warning-subtle); border-color: var(--warning-border); }
  .pill--skipped, .pill--superseded, .pill--archived { color: var(--text-muted); background: var(--surface-subtle); border-color: var(--border); }
  .pill--risk-elevated { color: var(--warning); background: var(--warning-subtle); border-color: var(--warning-border); }
  .pill--risk-high, .pill--risk-critical { color: var(--error); background: var(--error-subtle); border-color: var(--error-border); }

  .gen-badge {
    font-size: 0.5625rem; font-weight: 700; text-transform: uppercase; letter-spacing: .05em;
    color: var(--text-muted); background: var(--surface-subtle); border: 1px solid var(--border);
    padding: 1px 5px; border-radius: 3px;
  }
  .gen-badge--series { text-transform: none; letter-spacing: 0; font-family: var(--font-mono); }
  .version { font-family: var(--font-mono); font-size: 0.6875rem; color: var(--text-muted); }
  .order-num {
    font-family: var(--font-mono); font-size: 0.5625rem; font-weight: 600; color: var(--text-muted);
    background: var(--surface-subtle); border: 1px solid var(--border); padding: 1px 5px; border-radius: 3px;
  }
  .date-item { display: inline-flex; align-items: center; gap: 4px; font-size: 0.75rem; color: var(--text-muted); }
  .date-item--applied { color: var(--success); }
  .date-item--warn { color: var(--warning); }

  .card__actions { display: flex; flex-direction: column; gap: 3px; flex-shrink: 0; }
  .card-btn {
    width: 30px; height: 30px; border-radius: 7px;
    display: flex; align-items: center; justify-content: center;
    background: var(--surface-subtle); border: 1px solid var(--border); color: var(--text-muted);
    cursor: pointer; transition: all .12s; font-family: var(--font-sans);
  }
  .card-btn:hover { color: var(--text-primary); border-color: var(--border-strong); background: var(--surface); }
  .card-btn:disabled { opacity: .35; cursor: not-allowed; }
  .card-btn--apply { color: var(--success); border-color: var(--success-border); background: var(--success-subtle); }
  .card-btn--rollback { color: var(--warning); border-color: var(--warning-border); background: var(--warning-subtle); }
  .card-btn--delete { color: var(--error); border-color: var(--error-border); background: var(--error-subtle); }

  /* ─── Conflicts inline ─── */
  .conflict-inline {
    margin-top: 0.375rem; padding: 0.75rem 0.875rem;
    background: color-mix(in oklab, var(--error) 5%, var(--surface-subtle));
    border: 1px solid var(--error-border); border-radius: 8px;
    display: flex; flex-direction: column; gap: 0.5rem; align-items: flex-start;
  }
  .conflict-inline__row { display: flex; flex-direction: column; gap: 2px; font-size: 0.8125rem; color: var(--text-secondary); line-height: 1.4; }
  .conflict-inline__code { font-size: 0.6875rem; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; color: var(--error); }

  /* ─── Buttons ─── */
  .btn {
    display: inline-flex; align-items: center; gap: 6px;
    padding: 0.4375rem 0.875rem; border-radius: 8px;
    font-size: 0.8125rem; font-weight: 600; cursor: pointer;
    font-family: var(--font-sans); border: 1px solid transparent;
    transition: all .15s; white-space: nowrap; text-decoration: none;
  }
  .btn:disabled { opacity: .45; cursor: not-allowed; }
  .btn--icon { padding: 0.4375rem; }
  .btn--sm { padding: 0.3125rem 0.625rem; font-size: 0.75rem; }
  .btn--primary { background: var(--brand); color: #fff; border-color: var(--brand); }
  .btn--primary:hover:not(:disabled) { background: var(--brand-hover); border-color: var(--brand-hover); }
  .btn--warning { background: color-mix(in oklab, var(--warning) 12%, var(--surface)); color: var(--warning); border-color: var(--warning-border); }
  .btn--warning:hover:not(:disabled) { background: color-mix(in oklab, var(--warning) 18%, var(--surface)); }
  .btn--ghost { background: transparent; color: var(--text-secondary); border-color: var(--border); }
  .btn--ghost:hover:not(:disabled) { background: var(--surface-subtle); border-color: var(--border-strong); }
  .btn--danger { background: var(--error-subtle); color: var(--error); border-color: var(--error-border); }
  .btn--danger:hover:not(:disabled) { background: color-mix(in oklab, var(--error) 15%, transparent); }

  .load-more { align-self: center; margin-top: 0.5rem; }

  /* ─── Empty / skeleton ─── */
  .empty { display: flex; flex-direction: column; align-items: center; gap: 0.875rem; padding: 4.5rem 2rem; text-align: center; }
  .empty__title { font-size: 1.0625rem; font-weight: 700; color: var(--text-primary); margin: 0; font-family: var(--font-mono); }
  .empty__body { font-size: 0.875rem; color: var(--text-muted); margin: 0; max-width: 40ch; line-height: 1.6; }

  .skel-card { padding: 1rem 1.25rem; background: var(--surface); border: 1px solid var(--border); border-radius: 10px; margin-bottom: 6px; }
  .skel {
    border-radius: 4px;
    background: linear-gradient(90deg, var(--surface-subtle) 25%, var(--border) 50%, var(--surface-subtle) 75%);
    background-size: 200% 100%; animation: shimmer 1.6s ease-in-out infinite;
  }
  .skel--xs { height: 10px; width: 30%; }
  .skel--sm { height: 12px; width: 60%; }
  .skel--md { height: 16px; width: 70%; }

  /* ─── Modals ─── */
  .modal-backdrop {
    position: fixed; inset: 0; background: rgba(0,0,0,.48); z-index: var(--z-modal);
    display: flex; align-items: center; justify-content: center; padding: 1.5rem;
    backdrop-filter: blur(3px);
  }
  .modal {
    background: var(--surface); border: 1px solid var(--border); border-radius: 16px;
    width: 100%; max-width: 460px; overflow: hidden; box-shadow: var(--shadow-xl);
  }
  .modal__head { padding: 1.25rem 1.5rem 0; }
  .modal__title { font-size: 1rem; font-weight: 700; color: var(--text-primary); margin: 0; font-family: var(--font-mono); }
  .modal__body { padding: 1rem 1.5rem 1.25rem; display: flex; flex-direction: column; gap: 0.875rem; }
  .modal__text { font-size: 0.875rem; color: var(--text-secondary); line-height: 1.6; margin: 0; }
  .modal__hint { font-size: 0.75rem; color: var(--text-muted); }
  .modal__footer { display: flex; justify-content: flex-end; gap: .5rem; padding: 1rem 1.5rem; background: var(--surface-subtle); border-top: 1px solid var(--border); }

  .handshake-summary {
    display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
    padding: 0.625rem 0.875rem; background: var(--surface-subtle);
    border: 1px solid var(--border); border-radius: 8px;
    font-size: 0.8125rem; color: var(--text-primary); font-family: var(--font-mono);
  }

  /* ─── Spinners ─── */
  .spin {
    width: 13px; height: 13px; border: 1.5px solid rgba(255,255,255,.3); border-top-color: #fff;
    border-radius: 50%; animation: rotate .6s linear infinite; flex-shrink: 0;
  }
  .spin--sm { width: 11px; height: 11px; border-width: 1.3px; }
  .spin--info { border-color: color-mix(in oklab, var(--info) 30%, transparent); border-top-color: var(--info); }
  .spinning { animation: rotate .8s linear infinite; }

  @keyframes rotate { to { transform: rotate(360deg); } }
  @keyframes shimmer { 0% { background-position: 200% 0; } 100% { background-position: -200% 0; } }

  @media (max-width: 640px) {
    .pg { padding: 1rem 1rem 3rem; }
    .sql-grid { grid-template-columns: 1fr; }
    .card { flex-direction: column; }
    .card__actions { flex-direction: row; }
    .pg__header { flex-direction: column; }
    .pg__header-actions { width: 100%; }
  }
</style>
