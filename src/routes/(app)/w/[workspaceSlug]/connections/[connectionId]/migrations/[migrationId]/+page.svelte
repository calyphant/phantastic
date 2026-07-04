<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/[migrationId]/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { goto } from "$app/navigation";
  import { onMount, onDestroy } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { toast } from "$lib/stores/toast.svelte";
  import { workspaceScopedStatusMessage } from "$lib/utils/workspace-api-errors";
  import type {
    ApplyMigrationRequest,
    MigrationApplyStatusResponse,
    MigrationConflictDiffResponse,
    MigrationConflictStrategy,
    MigrationEventResponse,
    MigrationExplainConflictsResponse,
    MigrationResponse,
    MigrationSuggestRenameResolutionResponse,
    ResolveMigrationRequest,
  } from "$lib/api";
  import {
    displayState,
    fmtDate,
    fmtDateLong,
    fmtVersion,
    classifyApplyFailure,
    failureMessage,
    newIdempotencyKey,
    splitStatements,
    STATE_LABELS,
    RISK_LABELS,
    GENERATED_BY_LABELS,
    type ApplyRecovery,
  } from "../shared";

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });

  const conn = $derived($page.data?.connection);
  const slug = $derived($page.data?.workspaceSlug as string);
  const connId = $derived($page.data?.connectionId as string);
  const migId = $derived(($page.params as Record<string, string>).migrationId);
  const isReadOnly = $derived(conn?.capabilities?.privileges?.is_read_only === true);
  const listUrl = $derived(`/w/${slug}/connections/${connId}/migrations`);

  function scopedToast(status: number | undefined, title: string, msg?: string) {
    const s = workspaceScopedStatusMessage(status);
    if (s) toast.error(s.title, s.message);
    else toast.error(title, msg);
  }

  // ─── State ───────────────────────────────────────────────────────────
  let migration = $state<MigrationResponse | null>(null);
  let loading = $state(true);
  let notFound = $state(false);

  let applying = $state(false);
  let rollingBack = $state(false);
  let exporting = $state(false);
  let deleting = $state(false);
  let confirmDelete = $state(false);

  let applyStatus = $state<MigrationApplyStatusResponse | null>(null);
  let pollTimer: ReturnType<typeof setInterval> | null = null;

  type SqlTab = "up" | "down";
  let sqlTab = $state<SqlTab>("up");
  let copied = $state<SqlTab | null>(null);

  // ─── Activity (events log) ──────────────────────────────────────────────
  let activityOpen = $state(false);
  let events = $state<MigrationEventResponse[]>([]);
  let eventsLoading = $state(false);
  let eventsLoaded = $state(false);

  // ─── Apply handshake ──────────────────────────────────────────────────
  let handshake = $state<ApplyRecovery | null>(null);
  let handshakeBusy = $state(false);
  let forceReason = $state("");
  let backupId = $state("");

  // ─── Conflict workbench ───────────────────────────────────────────────
  let diff = $state<MigrationConflictDiffResponse | null>(null);
  let diffLoading = $state(false);
  let diffOpen = $state(false);
  let explanation = $state<MigrationExplainConflictsResponse | null>(null);
  let explainLoading = $state(false);
  let renameSuggestions = $state<MigrationSuggestRenameResolutionResponse | null>(null);
  let renameLoading = $state(false);

  let resolveOpen = $state(false);
  let resolving = $state(false);
  let strategy = $state<MigrationConflictStrategy>("accept");
  let resolveTarget = $state("");
  let resolveComment = $state("");
  let renameIndex = $state(0);
  // split: group number (1-based) per statement index
  let splitAssignments = $state<number[]>([]);

  const migState = $derived(migration ? displayState(migration) : null);
  const applyLocked = $derived(applyStatus?.applying === true);
  const canApply = $derived(!!migration && !isReadOnly && !migration.applied && migration.syntax_valid !== false && !migration.has_conflict);
  const canRollback = $derived(!!migration?.applied && !!migration?.down_sql && !isReadOnly);
  const canDelete = $derived(!!migration && !migration.applied && !isReadOnly);
  const statements = $derived(migration?.up_sql ? splitStatements(migration.up_sql) : []);

  const STRATEGIES: Array<{ id: MigrationConflictStrategy; label: string; hint: string }> = [
    { id: "accept", label: "Accept", hint: "Keep this migration as-is; mark the conflict reviewed." },
    { id: "rebase", label: "Rebase", hint: "Reorder this migration after a target migration." },
    { id: "skip", label: "Skip", hint: "Mark this migration as skipped; it will never run." },
    { id: "squash", label: "Squash", hint: "Merge this migration into a target migration." },
    { id: "split", label: "Split", hint: "Break the migration into independent parts by statement." },
    { id: "convert_to_rename", label: "Convert to rename", hint: "Replace drop+create with a rename, keeping data." },
  ];

  // ─── Load ─────────────────────────────────────────────────────────────
  async function load() {
    loading = true;
    const [r, sRes] = await Promise.all([
      api.engine.migrations.get(connId, migId),
      api.engine.migrations.applyStatus(connId),
    ]);
    if (r.ok) migration = r.data;
    else if (r.meta.status === 404) notFound = true;
    else scopedToast(r.meta.status, "Couldn't load migration", failureMessage(r));
    if (sRes.ok) {
      applyStatus = sRes.data;
      if (sRes.data.applying) ensurePoll();
    }
    loading = false;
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
      if (!applyStatus?.applying) await load();
    }, 5000);
  }

  function stopPoll() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  // ─── Apply with handshake ─────────────────────────────────────────────
  async function apply(body: ApplyMigrationRequest = {}) {
    if (!migration) return;
    applying = true;
    try {
      const r = await api.engine.migrations.apply(connId, migId, { idempotency_key: newIdempotencyKey(), ...body });
      if (r.ok) {
        toast.success("Migration applied", migration.label);
        migration = r.data;
        handshake = null;
      } else {
        const kind = api.engine.migrations.classifyFailure(r);
        const recovery = classifyApplyFailure(kind, r, migration.force_apply_allowed === true);
        if (recovery.kind === "blocked") {
          handshake = null;
          toast.error(recovery.title, recovery.message);
          if (kind === "apply_lock_contention") void refreshApplyStatus();
        } else {
          forceReason = "";
          backupId = "";
          handshake = recovery;
        }
      }
    } catch {
      toast.error("Network error");
    } finally {
      applying = false;
      handshakeBusy = false;
      await refreshApplyStatus();
    }
  }

  function confirmHandshake() {
    if (!handshake) return;
    handshakeBusy = true;
    const body: ApplyMigrationRequest =
      handshake.kind === "confirm"
        ? { confirmed: true, confirm_token: handshake.confirmToken ?? undefined }
        : handshake.kind === "backup"
          ? { backup_id: backupId.trim() || undefined }
          : { force_apply: true, force_reason: forceReason.trim() };
    void apply(body);
  }

  // ─── Rollback / export / delete ───────────────────────────────────────
  async function rollback() {
    if (!migration) return;
    rollingBack = true;
    try {
      const r = await api.engine.migrations.rollback(connId, migId);
      if (r.ok) {
        toast.success("Rolled back", migration.label);
        migration = r.data;
      } else {
        const kind = api.engine.migrations.classifyFailure(r);
        toast.error("Rollback failed",
          kind === "baseline_rollback_forbidden" ? "Baseline migrations can't be rolled back." : failureMessage(r));
        if (kind === "apply_lock_contention") void refreshApplyStatus();
      }
    } finally {
      rollingBack = false;
      await refreshApplyStatus();
    }
  }

  async function exportAlembic() {
    exporting = true;
    const r = await api.engine.migrations.export(connId, migId);
    if (r.ok) {
      const blob = new Blob([r.data.content], { type: r.data.content_type ?? "text/x-python" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = r.data.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 0);
      toast.success("Exported", r.data.filename);
    } else {
      scopedToast(r.meta.status, "Export failed", failureMessage(r));
    }
    exporting = false;
  }

  async function deleteMigration() {
    if (!migration || migration.applied) return;
    deleting = true;
    const r = await api.engine.migrations.delete(connId, migId);
    if (r.ok) {
      toast.success("Migration deleted");
      goto(listUrl);
    } else {
      scopedToast(r.meta.status, "Delete failed", failureMessage(r));
      deleting = false;
      confirmDelete = false;
    }
  }

  // ─── Conflict workbench ───────────────────────────────────────────────
  async function loadDiff() {
    if (diff) { diffOpen = !diffOpen; return; }
    diffLoading = true;
    const r = await api.engine.migrations.conflictDiff(connId, migId);
    if (r.ok) { diff = r.data; diffOpen = true; }
    else scopedToast(r.meta.status, "Couldn't load conflict diff", failureMessage(r));
    diffLoading = false;
  }

  async function loadExplanation() {
    explainLoading = true;
    const r = await api.engine.migrations.explainConflicts(connId, migId, {});
    if (r.ok) explanation = r.data;
    else scopedToast(r.meta.status, "Couldn't get explanation", failureMessage(r));
    explainLoading = false;
  }

  async function loadRenameSuggestions() {
    renameLoading = true;
    const r = await api.engine.migrations.suggestRenameResolution(connId, migId, {});
    if (r.ok) {
      renameSuggestions = r.data;
      renameIndex = 0;
      if (r.data.suggestions.length === 0) toast.info("No rename suggestions", "The backend found no drop+create pair to convert.");
    } else {
      scopedToast(r.meta.status, "Couldn't get suggestions", failureMessage(r));
    }
    renameLoading = false;
  }

  function selectStrategy(s: MigrationConflictStrategy) {
    strategy = s;
    if (s === "split" && splitAssignments.length !== statements.length) {
      splitAssignments = statements.map(() => 1);
    }
    if (s === "convert_to_rename" && !renameSuggestions && !renameLoading) {
      void loadRenameSuggestions();
    }
  }

  const splitGroups = $derived.by(() => {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- local scratch map, discarded every recomputation, never read reactively
    const groups = new Map<number, number[]>();
    splitAssignments.forEach((g, i) => {
      const list = groups.get(g) ?? [];
      list.push(i);
      groups.set(g, list);
    });
    return [...groups.entries()].sort(([a], [b]) => a - b).map(([, idxs]) => idxs);
  });

  const resolveReady = $derived.by(() => {
    if (strategy === "rebase" || strategy === "squash") return resolveTarget.trim().length > 0;
    if (strategy === "split") return splitGroups.length >= 2;
    if (strategy === "convert_to_rename") return (renameSuggestions?.suggestions.length ?? 0) > 0;
    return true;
  });

  async function resolve() {
    if (!migration) return;
    resolving = true;
    const body: ResolveMigrationRequest = {
      strategy,
      comment: resolveComment.trim() || null,
      ...(strategy === "rebase" || strategy === "squash" ? { target_migration_id: resolveTarget.trim() } : {}),
      ...(strategy === "split" ? { split_groups: splitGroups } : {}),
      ...(strategy === "convert_to_rename" ? { rename_suggestion_index: renameIndex } : {}),
    };
    const r = await api.engine.migrations.resolve(connId, migId, body);
    if (r.ok) {
      if ("contract" in r.data) {
        toast.success("Migration split", `Created ${r.data.migrations.length} new migrations.`);
        goto(listUrl);
      } else {
        toast.success("Conflict resolved");
        migration = r.data;
        resolveOpen = false;
        diff = null;
        explanation = null;
      }
    } else {
      scopedToast(r.meta.status, "Resolve failed", failureMessage(r));
    }
    resolving = false;
  }

  // ─── Activity (events log) ──────────────────────────────────────────────
  async function loadEvents() {
    eventsLoading = true;
    const r = await api.engine.migrations.listEvents(connId, { migration_id: migId, limit: 100, sort_direction: "desc" });
    if (r.ok) { events = r.data.items; eventsLoaded = true; }
    else scopedToast(r.meta.status, "Couldn't load activity", failureMessage(r));
    eventsLoading = false;
  }

  function toggleActivity() {
    activityOpen = !activityOpen;
    if (activityOpen && !eventsLoaded && !eventsLoading) void loadEvents();
  }

  // ─── Misc ─────────────────────────────────────────────────────────────
  async function copyCode(code: string, which: SqlTab) {
    await navigator.clipboard.writeText(code).catch(() => {});
    copied = which;
    setTimeout(() => (copied = null), 2000);
  }

  function pretty(value: unknown): string {
    try { return JSON.stringify(value, null, 2); } catch { return String(value); }
  }

  function hasEntries(value: unknown): boolean {
    return !!value && typeof value === "object" && Object.keys(value as object).length > 0;
  }

  onMount(load);
  onDestroy(stopPoll);
</script>

<svelte:head>
  <title>{migration?.label ?? "Migration"} — {conn?.name ?? "Connection"}</title>
</svelte:head>

<div class="mig-page">

  <!-- ─── Breadcrumb ─── -->
  <div class="breadcrumb">
    <a href={listUrl} class="back-link">
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M9 2L4 7l5 5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>
      Migrations
    </a>
    <span class="breadcrumb__sep">/</span>
    <span class="breadcrumb__cur">{#if loading}Loading…{:else}{migration?.label ?? "Not found"}{/if}</span>
  </div>

  {#if loading}
    <div class="skeleton-wrap">
      <div class="skel skel--title"></div>
      <div class="skel skel--sub"></div>
      <div class="skel skel--block"></div>
    </div>

  {:else if notFound}
    <div class="not-found">
      <h1 class="not-found__title">Migration not found</h1>
      <p class="not-found__sub">It may have been deleted, or you don't have access to it.</p>
      <a href={listUrl} class="btn btn--ghost">Back to migrations</a>
    </div>

  {:else if migration && migState}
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

    <!-- ─── Header ─── -->
    <div class="panel">
      <div class="mig-header__top">
        <div class="mig-title-row">
          <h1 class="mig-title">{migration.label}</h1>
          <span class="pill pill--{migState}">{STATE_LABELS[migState]}</span>
          {#if migration.risk_level && migration.risk_level !== "normal"}
            <span class="pill pill--risk-{migration.risk_level}">{RISK_LABELS[migration.risk_level]}</span>
          {/if}
        </div>
        <div class="mig-actions">
          {#if canApply}
            <button class="btn btn--apply" onclick={() => apply()} disabled={applying || applyLocked}>
              {#if applying}<span class="spin"></span>Applying…{:else}Apply{/if}
            </button>
          {/if}
          {#if canRollback}
            <button class="btn btn--warning" onclick={rollback} disabled={rollingBack || applyLocked}>
              {#if rollingBack}<span class="spin"></span>Rolling back…{:else}Roll back{/if}
            </button>
          {/if}
          <button class="btn btn--ghost" onclick={exportAlembic} disabled={exporting}>
            {#if exporting}<span class="spin spin--dark"></span>Exporting…{:else}Export Alembic{/if}
          </button>
          {#if canDelete}
            <button class="btn btn--danger" onclick={() => (confirmDelete = true)} disabled={deleting}>Delete</button>
          {/if}
        </div>
      </div>

      <!-- ─── Meta grid ─── -->
      <div class="meta-grid">
        <div class="meta-item"><span class="meta-label">Version</span><span class="meta-val mono">{fmtVersion(migration.version)}</span></div>
        <div class="meta-item"><span class="meta-label">Order</span><span class="meta-val mono">#{migration.order_index}</span></div>
        <div class="meta-item"><span class="meta-label">Source</span><span class="meta-val">{migration.generated_by ? (GENERATED_BY_LABELS[migration.generated_by] ?? migration.generated_by) : "—"}</span></div>
        <div class="meta-item"><span class="meta-label">Execution</span><span class="meta-val">{migration.execution_status ?? migration.status}</span></div>
        {#if migration.series_name}
          <div class="meta-item">
            <span class="meta-label">Series</span>
            <span class="meta-val mono">{migration.series_name}{migration.is_active_series ? " (active)" : migration.series_status ? ` (${migration.series_status})` : ""}</span>
          </div>
        {/if}
        {#if migration.approval_status}
          <div class="meta-item"><span class="meta-label">Approval</span><span class="meta-val">{migration.approval_status}</span></div>
        {/if}
        {#if (migration.pending_predecessor_count ?? 0) > 0}
          <div class="meta-item"><span class="meta-label">Blocked by</span><span class="meta-val" style="color: var(--warning);">{migration.pending_predecessor_count} earlier pending</span></div>
        {/if}
        <div class="meta-item"><span class="meta-label">Created</span><span class="meta-val">{fmtDateLong(migration.created_at)}</span></div>
        {#if migration.applied_at}
          <div class="meta-item"><span class="meta-label">Applied</span><span class="meta-val" style="color: var(--success);">{fmtDateLong(migration.applied_at)}</span></div>
        {/if}
        {#if migration.rolled_back_at}
          <div class="meta-item"><span class="meta-label">Rolled back</span><span class="meta-val" style="color: var(--warning);">{fmtDateLong(migration.rolled_back_at)}</span></div>
        {/if}
        <div class="meta-item">
          <span class="meta-label">Syntax</span>
          <span class="meta-val" style="color: {migration.syntax_valid === false ? 'var(--error)' : 'var(--success)'};">
            {migration.syntax_valid === false ? "Invalid" : "Valid"}
          </span>
        </div>
        <div class="meta-item"><span class="meta-label">Has rollback</span><span class="meta-val">{migration.down_sql ? "Yes" : "No"}</span></div>
        {#if migration.requires_confirmation}
          <div class="meta-item"><span class="meta-label">Apply</span><span class="meta-val" style="color: var(--warning);">Needs confirmation</span></div>
        {/if}
      </div>

      <!-- ─── Affected objects ─── -->
      {#if (migration.affected_objects ?? []).length > 0}
        <div class="objects-row">
          <span class="meta-label">Affected objects</span>
          <div class="objects-chips">
            {#each migration.affected_objects ?? [] as obj (obj.kind + (obj.schema ?? "") + obj.name)}
              <code class="obj-chip"><span class="obj-chip__kind">{obj.kind}</span>{obj.schema ? `${obj.schema}.` : ""}{obj.name}</code>
            {/each}
          </div>
        </div>
      {/if}

      <!-- ─── Error ─── -->
      {#if migration.error}
        <div class="error-box">
          <div class="error-box__head">Last execution error</div>
          <pre class="error-box__text">{migration.error}</pre>
        </div>
      {/if}
    </div>

    <!-- ═══ Conflict workbench ═══ -->
    {#if migration.has_conflict}
      <div class="panel panel--conflict">
        <div class="wb-head">
          <div>
            <h2 class="wb-title">Conflict detected</h2>
            <p class="wb-sub">Apply is blocked until this conflict is resolved.</p>
          </div>
          <div class="wb-tools">
            <button class="btn btn--sm btn--ghost" onclick={loadDiff} disabled={diffLoading}>
              {#if diffLoading}<span class="spin spin--dark"></span>{/if}
              {diff ? (diffOpen ? "Hide diff" : "Show diff") : "View structural diff"}
            </button>
            <button class="btn btn--sm btn--ghost" onclick={loadExplanation} disabled={explainLoading || !!explanation}>
              {#if explainLoading}<span class="spin spin--dark"></span>Analyzing…{:else}Explain with AI{/if}
            </button>
            {#if !isReadOnly}
              <button class="btn btn--sm btn--danger" onclick={() => (resolveOpen = !resolveOpen)}>
                {resolveOpen ? "Close resolver" : "Resolve conflict"}
              </button>
            {/if}
          </div>
        </div>

        {#if migration.conflict_report != null}
          <details class="raw-report">
            <summary>Raw conflict report</summary>
            <pre class="code-block">{pretty(migration.conflict_report)}</pre>
          </details>
        {/if}

        <!-- ── AI explanation ── -->
        {#if explanation}
          <div class="advisory">
            <div class="advisory__head">AI analysis · risk: {explanation.safety.risk_level}</div>
            <p class="advisory__summary">{explanation.advisory.summary}</p>
            <p class="advisory__body">{explanation.advisory.explanation}</p>
            <p class="advisory__rec"><strong>Recommended:</strong> {explanation.advisory.recommended_resolution}</p>
          </div>
        {/if}

        <!-- ── Structural diff ── -->
        {#if diff && diffOpen}
          <div class="diff-view">
            {#if diff.recommended_actions.length > 0}
              <div class="diff-actions">
                <span class="meta-label">Recommended actions</span>
                {#each diff.recommended_actions as a (a.code)}
                  <span class="pill pill--pending">{a.label}</span>
                {/each}
              </div>
            {/if}
            {#if !diff.projection_complete}
              <p class="diff-warn">Projection is incomplete — some SQL couldn't be analyzed; treat this diff as partial.</p>
            {/if}
            {#if diff.conflicts_by_object.length > 0}
              <div class="diff-section">
                <span class="meta-label">Conflicts by object</span>
                <pre class="code-block">{pretty(diff.conflicts_by_object)}</pre>
              </div>
            {/if}
            <div class="diff-grid">
              {#if hasEntries(diff.before_live_object_summary)}
                <div class="diff-section"><span class="meta-label">Live state (before)</span><pre class="code-block">{pretty(diff.before_live_object_summary)}</pre></div>
              {/if}
              {#if hasEntries(diff.final_projected_object_if_applied_in_current_order)}
                <div class="diff-section"><span class="meta-label">Projected (after, current order)</span><pre class="code-block">{pretty(diff.final_projected_object_if_applied_in_current_order)}</pre></div>
              {/if}
            </div>
          </div>
        {/if}

        <!-- ── Resolver ── -->
        {#if resolveOpen && !isReadOnly}
          <div class="resolver">
            <div class="strategy-btns">
              {#each STRATEGIES as s (s.id)}
                <button class="strategy-btn {strategy === s.id ? 'strategy-btn--active' : ''}" onclick={() => selectStrategy(s.id)}>
                  {s.label}
                </button>
              {/each}
            </div>
            <p class="resolver__hint">{STRATEGIES.find((s) => s.id === strategy)?.hint}</p>

            {#if strategy === "rebase" || strategy === "squash"}
              <div class="field">
                <label class="field__label" for="rt-target">Target migration ID <span class="field__required">required</span></label>
                <input id="rt-target" class="field__input" bind:value={resolveTarget} placeholder="Migration UUID…" />
              </div>
            {/if}

            {#if strategy === "split"}
              {#if statements.length < 2}
                <p class="resolver__warn">This migration has only one statement — nothing to split.</p>
              {:else}
                <div class="split-list">
                  <span class="meta-label">Assign each statement to a group ({splitGroups.length} group{splitGroups.length !== 1 ? "s" : ""})</span>
                  {#each statements as stmt, i (i)}
                    <div class="split-row">
                      <select class="split-select" bind:value={splitAssignments[i]}>
                        {#each { length: Math.min(statements.length, 6) } as _, g (g)}
                          <option value={g + 1}>Group {g + 1}</option>
                        {/each}
                      </select>
                      <code class="split-stmt">{stmt.length > 140 ? stmt.slice(0, 140) + "…" : stmt}</code>
                    </div>
                  {/each}
                </div>
              {/if}
            {/if}

            {#if strategy === "convert_to_rename"}
              {#if renameLoading}
                <p class="resolver__hint"><span class="spin spin--dark"></span> Fetching rename suggestions…</p>
              {:else if renameSuggestions}
                {#if renameSuggestions.suggestions.length === 0}
                  <p class="resolver__warn">No rename suggestions available for this migration.</p>
                {:else}
                  <div class="rename-list">
                    {#each renameSuggestions.suggestions as sug, i (i)}
                      <label class="rename-option {renameIndex === i ? 'rename-option--active' : ''}">
                        <input type="radio" name="rename" value={i} bind:group={renameIndex} />
                        <span class="rename-option__body">
                          <span class="rename-option__title">{sug.object_type}: <code>{sug.old_name}</code> → <code>{sug.new_name}</code></span>
                          <code class="rename-option__sql">{sug.sql}</code>
                        </span>
                      </label>
                    {/each}
                  </div>
                  {#if renameSuggestions.risks.length > 0}
                    <div class="resolver__warn">Risks: {renameSuggestions.risks.join("; ")}</div>
                  {/if}
                {/if}
              {/if}
            {/if}

            <div class="field">
              <label class="field__label" for="rt-comment">Comment <span class="field__optional">optional</span></label>
              <input id="rt-comment" class="field__input" bind:value={resolveComment} placeholder="Why this resolution…" maxlength="500" />
            </div>

            <div class="resolver__actions">
              <button class="btn btn--danger" onclick={resolve} disabled={resolving || !resolveReady}>
                {#if resolving}<span class="spin"></span>Resolving…{:else}Apply resolution{/if}
              </button>
              <button class="btn btn--ghost" onclick={() => (resolveOpen = false)}>Cancel</button>
            </div>
          </div>
        {/if}
      </div>
    {/if}

    <!-- ─── SQL panel ─── -->
    <div class="sql-panel">
      <div class="sql-tabs">
        <button class="sql-tab {sqlTab === 'up' ? 'sql-tab--active' : ''}" onclick={() => (sqlTab = "up")}>
          Up SQL <span class="tab-badge tab-badge--up">apply</span>
        </button>
        <button
          class="sql-tab {sqlTab === 'down' ? 'sql-tab--active' : ''} {!migration.down_sql ? 'sql-tab--disabled' : ''}"
          onclick={() => migration?.down_sql && (sqlTab = "down")}
        >
          Down SQL
          {#if migration.down_sql}<span class="tab-badge tab-badge--down">rollback</span>
          {:else}<span class="tab-badge tab-badge--none">none</span>{/if}
        </button>
      </div>
      {#if sqlTab === "up" && migration.up_sql != null}
        <div class="sql-toolbar">
          <span class="sql-lines">{migration.up_sql.split("\n").length} lines</span>
          <button class="copy-btn" onclick={() => migration?.up_sql != null && copyCode(migration.up_sql, "up")}>
            {copied === "up" ? "Copied!" : "Copy"}
          </button>
        </div>
        <pre class="sql-code"><code>{migration.up_sql}</code></pre>
      {:else if sqlTab === "down" && migration.down_sql}
        <div class="sql-toolbar">
          <span class="sql-lines">{migration.down_sql.split("\n").length} lines</span>
          <button class="copy-btn" onclick={() => migration?.down_sql && copyCode(migration.down_sql, "down")}>
            {copied === "down" ? "Copied!" : "Copy"}
          </button>
        </div>
        <pre class="sql-code"><code>{migration.down_sql}</code></pre>
      {/if}
    </div>

    <!-- ─── Activity (events log) ─── -->
    <div class="activity-panel">
      <button class="activity-toggle" onclick={toggleActivity} aria-expanded={activityOpen}>
        <span class="activity-toggle__title">Activity</span>
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" class="activity-chevron" class:activity-chevron--open={activityOpen}>
          <path d="M3 4.5l3 3 3-3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </button>
      {#if activityOpen}
        <div class="activity-body">
          {#if eventsLoading}
            <p class="activity-empty"><span class="spin spin--dark"></span> Loading activity…</p>
          {:else if events.length === 0}
            <p class="activity-empty">No governance events recorded for this migration yet.</p>
          {:else}
            <ul class="event-list">
              {#each events as ev (ev.id)}
                <li class="event-row">
                  <span class="event-dot"></span>
                  <div class="event-row__body">
                    <div class="event-row__head">
                      <span class="event-type">{ev.event_type.replace(/_/g, " ")}</span>
                      <span class="event-date">{fmtDateLong(ev.created_at)}</span>
                    </div>
                    {#if ev.actor_id}<span class="event-actor">by {ev.actor_id.slice(0, 8)}</span>{/if}
                    {#if hasEntries(ev.payload)}
                      <details class="event-payload">
                        <summary>Payload</summary>
                        <pre class="code-block">{pretty(ev.payload)}</pre>
                      </details>
                    {/if}
                    {#if ev.redacted_fields.length > 0}
                      <span class="event-redacted">redacted: {ev.redacted_fields.join(", ")}</span>
                    {/if}
                  </div>
                </li>
              {/each}
            </ul>
          {/if}
        </div>
      {/if}
    </div>

    {#if migration.checksum}
      <div class="checksum-row">
        <span class="meta-label">Checksum</span>
        <code class="checksum-val">{migration.checksum}</code>
      </div>
    {/if}
  {/if}
</div>

<!-- ─── Apply handshake modal ─── -->
{#if handshake && migration}
  <div class="modal-backdrop" role="presentation" tabindex="-1"
    onclick={() => (handshake = null)}
    onkeydown={(e) => e.key === "Escape" && (handshake = null)}>
    <div class="modal" role="dialog" aria-modal="true" tabindex="-1"
      onclick={(e) => e.stopPropagation()} onkeydown={(e) => e.stopPropagation()}>
      <div class="modal__head">
        <h2 class="modal__title">
          {handshake.kind === "confirm" ? "Confirmation required"
          : handshake.kind === "backup" ? "Backup required"
          : "Force apply?"}
        </h2>
      </div>
      <div class="modal__body">
        <p class="modal__text">{handshake.message}</p>
        {#if handshake.kind === "backup"}
          <div class="field">
            <label class="field__label" for="hs-backup">Backup ID <span class="field__optional">optional</span></label>
            <input id="hs-backup" class="field__input" bind:value={backupId} placeholder="Existing backup UUID…" />
            <span class="field__hint">
              No recent backup? <a href="/w/{slug}/connections/{connId}/backups">Create one on the backups page</a>, then retry with its ID.
            </span>
          </div>
        {:else if handshake.kind === "force_offer"}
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
          disabled={handshakeBusy || (handshake.kind === "force_offer" && !forceReason.trim())}>
          {#if handshakeBusy}<span class="spin"></span>Working…
          {:else}{handshake.kind === "confirm" ? "Confirm and apply" : handshake.kind === "backup" ? "Retry apply" : "Force apply"}{/if}
        </button>
      </div>
    </div>
  </div>
{/if}

<!-- ─── Delete confirm modal ─── -->
{#if confirmDelete && migration}
  <div class="modal-backdrop" role="presentation" tabindex="-1"
    onclick={() => (confirmDelete = false)}
    onkeydown={(e) => e.key === "Escape" && (confirmDelete = false)}>
    <div class="modal" role="dialog" aria-modal="true" tabindex="-1"
      onclick={(e) => e.stopPropagation()} onkeydown={(e) => e.stopPropagation()}>
      <div class="modal__head">
        <h2 class="modal__title">Delete this migration?</h2>
      </div>
      <div class="modal__body">
        <p class="modal__text">
          You're about to permanently delete <strong>"{migration.label}"</strong>. This can't be undone.
        </p>
      </div>
      <div class="modal__footer">
        <button class="btn btn--ghost" onclick={() => (confirmDelete = false)}>Cancel</button>
        <button class="btn btn--delete-solid" onclick={deleteMigration} disabled={deleting}>
          {deleting ? "Deleting…" : "Yes, delete it"}
        </button>
      </div>
    </div>
  </div>
{/if}

<style>
  .mig-page {
    max-width: 960px;
    margin: 0 auto;
    padding: 1.5rem 1.5rem 4rem;
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
  }

  /* ─── Breadcrumb ─── */
  .breadcrumb { display: flex; align-items: center; gap: 0.5rem; font-size: 0.8125rem; color: var(--text-muted); }
  .back-link { display: inline-flex; align-items: center; gap: 5px; color: var(--brand); text-decoration: none; font-weight: 500; }
  .back-link:hover { color: var(--brand-hover); }
  .breadcrumb__sep { opacity: 0.4; }
  .breadcrumb__cur { color: var(--text-secondary); max-width: 40ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

  /* ─── Banners ─── */
  .banner {
    display: flex; align-items: flex-start; gap: 0.75rem;
    padding: 0.875rem 1.125rem; border-radius: 10px; border: 1px solid;
    font-size: 0.8125rem; line-height: 1.5;
  }
  .banner .spin { flex-shrink: 0; margin-top: 1px; }
  .banner--info { background: color-mix(in oklab, var(--info) 6%, var(--surface)); border-color: var(--info-border); color: var(--text-secondary); }
  .banner p { margin: 0; }

  /* ─── Panels ─── */
  .panel {
    background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-xl);
    padding: 1.5rem; display: flex; flex-direction: column; gap: 1.25rem;
  }
  .panel--conflict { border-color: var(--error-border); background: color-mix(in oklab, var(--error) 2%, var(--surface)); }

  /* ─── Header ─── */
  .mig-header__top { display: flex; align-items: flex-start; justify-content: space-between; gap: 1rem; flex-wrap: wrap; }
  .mig-title-row { display: flex; align-items: center; gap: 0.75rem; flex-wrap: wrap; min-width: 0; flex: 1; }
  .mig-title { font-size: 1.375rem; font-weight: 700; color: var(--text-primary); margin: 0; letter-spacing: -0.025em; font-family: var(--font-mono); min-width: 0; }
  .mig-actions { display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap; flex-shrink: 0; }

  /* ─── Pills ─── */
  .pill {
    display: inline-flex; align-items: center; gap: 4px; padding: 3px 10px;
    border-radius: 999px; font-size: 0.6875rem; font-weight: 700;
    text-transform: uppercase; letter-spacing: 0.05em; border: 1px solid; flex-shrink: 0;
  }
  .pill--applied    { color: var(--success); background: var(--success-subtle); border-color: var(--success-border); }
  .pill--pending    { color: var(--brand); background: var(--brand-subtle); border-color: var(--brand-border); }
  .pill--failed,
  .pill--conflicted { color: var(--error); background: var(--error-subtle); border-color: var(--error-border); }
  .pill--invalid    { color: var(--warning); background: var(--warning-subtle); border-color: var(--warning-border); }
  .pill--skipped, .pill--superseded, .pill--archived { color: var(--text-muted); background: var(--surface-subtle); border-color: var(--border); }
  .pill--risk-elevated { color: var(--warning); background: var(--warning-subtle); border-color: var(--warning-border); }
  .pill--risk-high, .pill--risk-critical { color: var(--error); background: var(--error-subtle); border-color: var(--error-border); }

  /* ─── Meta grid ─── */
  .meta-grid {
    display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
    border: 1px solid var(--border); border-radius: var(--radius-lg); overflow: hidden;
  }
  .meta-item {
    display: flex; flex-direction: column; gap: 3px; padding: 0.75rem 1rem;
    border-right: 1px solid var(--border); border-bottom: 1px solid var(--border);
    background: var(--surface-subtle);
  }
  .meta-label { font-size: 0.625rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.07em; color: var(--text-muted); }
  .meta-val { font-size: 0.8125rem; font-weight: 500; color: var(--text-primary); }
  .mono { font-family: var(--font-mono); }

  /* ─── Affected objects ─── */
  .objects-row { display: flex; flex-direction: column; gap: 6px; }
  .objects-chips { display: flex; gap: 5px; flex-wrap: wrap; }
  .obj-chip {
    font-family: var(--font-mono); font-size: 0.6875rem; padding: 2px 7px;
    background: var(--surface-subtle); border: 1px solid var(--border);
    border-radius: 4px; color: var(--text-secondary);
  }
  .obj-chip__kind { color: var(--text-muted); text-transform: uppercase; font-size: 0.5625rem; margin-right: 5px; letter-spacing: .04em; }

  /* ─── Error box ─── */
  .error-box {
    background: color-mix(in oklab, var(--error) 6%, var(--surface-subtle));
    border: 1px solid var(--error-border); border-radius: var(--radius-lg); padding: 0.875rem 1rem;
  }
  .error-box__head { font-size: 0.8125rem; font-weight: 700; color: var(--error); margin-bottom: 0.5rem; }
  .error-box__text { font-family: var(--font-mono); font-size: 0.8125rem; color: var(--text-secondary); margin: 0; white-space: pre-wrap; line-height: 1.6; }

  /* ─── Conflict workbench ─── */
  .wb-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 1rem; flex-wrap: wrap; }
  .wb-title { font-size: 1rem; font-weight: 700; color: var(--error); margin: 0 0 2px; font-family: var(--font-mono); }
  .wb-sub { font-size: 0.8125rem; color: var(--text-secondary); margin: 0; }
  .wb-tools { display: flex; gap: 6px; flex-wrap: wrap; }

  .raw-report summary { font-size: 0.75rem; color: var(--text-muted); cursor: pointer; }
  .code-block {
    font-family: var(--font-mono); font-size: 0.6875rem; line-height: 1.6;
    color: var(--text-secondary); background: var(--surface-subtle);
    border: 1px solid var(--border); border-radius: 8px;
    padding: 0.75rem 0.875rem; margin: 0.5rem 0 0;
    overflow-x: auto; max-height: 320px; overflow-y: auto; white-space: pre;
  }

  .advisory {
    background: color-mix(in oklab, var(--info) 6%, var(--surface));
    border: 1px solid var(--info-border); border-radius: var(--radius-lg); padding: 1rem;
    display: flex; flex-direction: column; gap: 0.5rem;
  }
  .advisory__head { font-size: 0.6875rem; font-weight: 700; text-transform: uppercase; letter-spacing: .05em; color: var(--info); }
  .advisory__summary { font-size: 0.875rem; font-weight: 600; color: var(--text-primary); margin: 0; line-height: 1.5; }
  .advisory__body { font-size: 0.8125rem; color: var(--text-secondary); margin: 0; line-height: 1.6; }
  .advisory__rec { font-size: 0.8125rem; color: var(--text-secondary); margin: 0; line-height: 1.6; }

  .diff-view { display: flex; flex-direction: column; gap: 0.875rem; }
  .diff-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .diff-warn { font-size: 0.8125rem; color: var(--warning); margin: 0; }
  .diff-section { display: flex; flex-direction: column; min-width: 0; }
  .diff-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 0.875rem; }

  /* ─── Resolver ─── */
  .resolver {
    display: flex; flex-direction: column; gap: 0.875rem;
    padding: 1rem; background: var(--surface); border: 1px solid var(--error-border); border-radius: var(--radius-lg);
  }
  .resolver__hint { font-size: 0.8125rem; color: var(--text-muted); margin: 0; line-height: 1.5; display: flex; align-items: center; gap: 6px; }
  .resolver__warn { font-size: 0.8125rem; color: var(--warning); margin: 0; line-height: 1.5; }
  .resolver__actions { display: flex; gap: 6px; }

  .strategy-btns { display: flex; gap: 4px; flex-wrap: wrap; }
  .strategy-btn {
    padding: 4px 12px; border-radius: 999px; font-size: 0.75rem; font-weight: 500;
    background: var(--surface); border: 1px solid var(--border); color: var(--text-secondary);
    cursor: pointer; font-family: var(--font-sans); transition: all .12s;
  }
  .strategy-btn:hover { border-color: var(--border-strong); color: var(--text-primary); }
  .strategy-btn--active { background: var(--brand-subtle); border-color: var(--brand-border); color: var(--brand); font-weight: 600; }

  .split-list { display: flex; flex-direction: column; gap: 6px; }
  .split-row { display: flex; align-items: flex-start; gap: 8px; }
  .split-select {
    font-size: 0.75rem; padding: 3px 6px; border-radius: 6px;
    border: 1px solid var(--border); background: var(--surface-subtle); color: var(--text-primary);
    font-family: var(--font-sans); flex-shrink: 0;
  }
  .split-stmt {
    font-family: var(--font-mono); font-size: 0.6875rem; color: var(--text-secondary);
    background: var(--surface-subtle); border: 1px solid var(--border); border-radius: 6px;
    padding: 4px 8px; line-height: 1.5; min-width: 0; overflow-wrap: anywhere;
  }

  .rename-list { display: flex; flex-direction: column; gap: 6px; }
  .rename-option {
    display: flex; align-items: flex-start; gap: 8px;
    padding: 0.625rem 0.75rem; border: 1px solid var(--border); border-radius: 8px;
    background: var(--surface-subtle); cursor: pointer; transition: border-color .12s;
  }
  .rename-option--active { border-color: var(--brand-border); background: var(--brand-subtle); }
  .rename-option input { margin-top: 3px; }
  .rename-option__body { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
  .rename-option__title { font-size: 0.8125rem; color: var(--text-primary); }
  .rename-option__sql { font-family: var(--font-mono); font-size: 0.6875rem; color: var(--text-muted); overflow-wrap: anywhere; }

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
  }
  .field__input:focus { border-color: var(--brand); background: var(--surface); }
  .field__hint { font-size: 0.75rem; color: var(--text-muted); line-height: 1.4; }
  .field__hint a { color: var(--brand); }

  /* ─── SQL panel ─── */
  .sql-panel { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-xl); overflow: hidden; }
  .sql-tabs { display: flex; border-bottom: 1px solid var(--border); padding: 0 1.25rem; background: var(--surface-subtle); }
  .sql-tab {
    display: inline-flex; align-items: center; gap: 6px; padding: 0.75rem 1rem;
    background: none; border: none; border-bottom: 2px solid transparent; margin-bottom: -1px;
    font-size: 0.875rem; font-weight: 500; color: var(--text-muted); cursor: pointer;
    font-family: var(--font-sans); transition: color 0.15s, border-color 0.15s; white-space: nowrap;
  }
  .sql-tab:hover:not(.sql-tab--disabled) { color: var(--text-primary); }
  .sql-tab--active { color: var(--brand); border-bottom-color: var(--brand); font-weight: 600; }
  .sql-tab--disabled { opacity: 0.45; cursor: not-allowed; }
  .tab-badge {
    font-size: 0.5625rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em;
    padding: 1px 6px; border-radius: 999px; border: 1px solid;
  }
  .tab-badge--up { background: var(--success-subtle); color: var(--success); border-color: var(--success-border); }
  .tab-badge--down { background: var(--warning-subtle); color: var(--warning); border-color: var(--warning-border); }
  .tab-badge--none { background: var(--surface); color: var(--text-muted); border-color: var(--border); }

  .sql-toolbar {
    display: flex; align-items: center; justify-content: space-between;
    padding: 0.5rem 1.25rem; border-bottom: 1px solid var(--border); background: var(--surface-subtle);
  }
  .sql-lines { font-family: var(--font-mono); font-size: 0.6875rem; color: var(--text-muted); }
  .copy-btn {
    display: inline-flex; align-items: center; gap: 5px; padding: 3px 10px;
    background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-sm);
    font-size: 0.75rem; font-weight: 500; color: var(--text-secondary); cursor: pointer;
    font-family: var(--font-sans); transition: all 0.12s;
  }
  .copy-btn:hover { border-color: var(--border-strong); color: var(--text-primary); }
  .sql-code {
    margin: 0; padding: 1.25rem 1.5rem; font-family: var(--font-mono);
    font-size: 0.8125rem; line-height: 1.7; color: var(--text-primary);
    overflow-x: auto; white-space: pre; tab-size: 2; background: var(--surface);
    max-height: 520px; overflow-y: auto;
  }

  /* ─── Checksum ─── */
  .checksum-row { display: flex; align-items: center; gap: 0.75rem; }
  .checksum-val { font-family: var(--font-mono); font-size: 0.75rem; color: var(--text-muted); word-break: break-all; }

  /* ─── Activity ─── */
  .activity-panel { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-xl); overflow: hidden; }
  .activity-toggle {
    display: flex; align-items: center; justify-content: space-between; width: 100%;
    padding: 0.875rem 1.25rem; background: none; border: none; cursor: pointer;
    font-family: var(--font-sans);
  }
  .activity-toggle__title { font-size: 0.875rem; font-weight: 700; color: var(--text-primary); font-family: var(--font-mono); }
  .activity-chevron { color: var(--text-muted); transition: transform 0.15s; }
  .activity-chevron--open { transform: rotate(180deg); }
  .activity-body { padding: 0 1.25rem 1.25rem; border-top: 1px solid var(--border); padding-top: 1rem; }
  .activity-empty { font-size: 0.8125rem; color: var(--text-muted); margin: 0; display: flex; align-items: center; gap: 6px; }

  .event-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.875rem; }
  .event-row { display: flex; gap: 10px; }
  .event-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--brand); margin-top: 5px; flex-shrink: 0; }
  .event-row__body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
  .event-row__head { display: flex; align-items: baseline; justify-content: space-between; gap: 0.75rem; flex-wrap: wrap; }
  .event-type { font-size: 0.8125rem; font-weight: 600; color: var(--text-primary); text-transform: capitalize; }
  .event-date { font-size: 0.6875rem; color: var(--text-muted); white-space: nowrap; }
  .event-actor { font-size: 0.75rem; color: var(--text-muted); font-family: var(--font-mono); }
  .event-payload summary { font-size: 0.6875rem; color: var(--text-muted); cursor: pointer; margin-top: 2px; }
  .event-redacted { font-size: 0.6875rem; color: var(--warning); }

  /* ─── Buttons ─── */
  .btn {
    display: inline-flex; align-items: center; gap: 6px;
    padding: 0.4375rem 0.875rem; border-radius: var(--radius-md);
    font-size: 0.8125rem; font-weight: 600; cursor: pointer;
    font-family: var(--font-sans); border: 1px solid transparent;
    transition: all .15s; white-space: nowrap; text-decoration: none;
  }
  .btn:disabled { opacity: .5; cursor: not-allowed; }
  .btn--sm { padding: 0.3125rem 0.625rem; font-size: 0.75rem; }
  .btn--apply { background: var(--success); color: #fff; border-color: var(--success); }
  .btn--apply:hover:not(:disabled) { opacity: 0.88; }
  .btn--warning { background: color-mix(in oklab, var(--warning) 12%, var(--surface)); color: var(--warning); border-color: var(--warning-border); }
  .btn--warning:hover:not(:disabled) { background: color-mix(in oklab, var(--warning) 18%, var(--surface)); }
  .btn--ghost { background: var(--surface); color: var(--text-secondary); border-color: var(--border); }
  .btn--ghost:hover:not(:disabled) { border-color: var(--border-strong); color: var(--text-primary); }
  .btn--danger { background: var(--error-subtle); color: var(--error); border-color: var(--error-border); }
  .btn--danger:hover:not(:disabled) { background: color-mix(in oklab, var(--error) 15%, transparent); }
  .btn--delete-solid { background: var(--error); color: #fff; border-color: var(--error); }
  .btn--delete-solid:hover:not(:disabled) { opacity: 0.88; }

  /* ─── Skeleton / not found ─── */
  .skeleton-wrap {
    display: flex; flex-direction: column; gap: 12px; padding: 1.5rem;
    background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-xl);
  }
  .skel {
    border-radius: 4px;
    background: linear-gradient(90deg, var(--surface-subtle) 25%, var(--border) 50%, var(--surface-subtle) 75%);
    background-size: 200% 100%; animation: shimmer 1.5s ease-in-out infinite;
  }
  .skel--title { height: 28px; width: 55%; }
  .skel--sub { height: 14px; width: 35%; }
  .skel--block { height: 200px; width: 100%; margin-top: 8px; }
  @keyframes shimmer { 0% { background-position: 200% 0; } 100% { background-position: -200% 0; } }

  .not-found { display: flex; flex-direction: column; align-items: center; gap: 1rem; padding: 4rem 2rem; text-align: center; }
  .not-found__title { font-size: 1.25rem; font-weight: 700; color: var(--text-primary); margin: 0; }
  .not-found__sub { font-size: 0.875rem; color: var(--text-muted); margin: 0; }

  /* ─── Modal ─── */
  .modal-backdrop {
    position: fixed; inset: 0; background: rgba(0,0,0,0.45); z-index: var(--z-modal);
    display: flex; align-items: center; justify-content: center; padding: 1.5rem;
    backdrop-filter: blur(3px);
  }
  .modal {
    background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-xl);
    width: 100%; max-width: 460px; overflow: hidden; box-shadow: var(--shadow-xl);
  }
  .modal__head { padding: 1.25rem 1.5rem 0; }
  .modal__title { font-size: 1rem; font-weight: 700; color: var(--text-primary); margin: 0; font-family: var(--font-mono); }
  .modal__body { padding: 1rem 1.5rem 1.25rem; display: flex; flex-direction: column; gap: 0.875rem; }
  .modal__text { font-size: 0.875rem; color: var(--text-secondary); line-height: 1.6; margin: 0; }
  .modal__text strong { color: var(--text-primary); }
  .modal__footer {
    display: flex; justify-content: flex-end; gap: 0.5rem;
    padding: 1rem 1.5rem; border-top: 1px solid var(--border); background: var(--surface-subtle);
  }

  /* ─── Spinners ─── */
  .spin {
    width: 12px; height: 12px; border: 1.5px solid rgba(255,255,255,0.3); border-top-color: #fff;
    border-radius: 50%; animation: rotate 0.6s linear infinite; flex-shrink: 0;
  }
  .spin--dark { border-color: color-mix(in oklab, var(--text-muted) 30%, transparent); border-top-color: var(--text-secondary); }
  .spin--info { border-color: color-mix(in oklab, var(--info) 30%, transparent); border-top-color: var(--info); }
  @keyframes rotate { to { transform: rotate(360deg); } }

  @media (max-width: 640px) {
    .mig-page { padding: 1rem 1rem 3rem; }
    .mig-header__top { flex-direction: column; }
    .mig-actions { width: 100%; }
    .meta-grid { grid-template-columns: 1fr 1fr; }
    .diff-grid { grid-template-columns: 1fr; }
  }
</style>
