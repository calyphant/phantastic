<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/series/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { onMount } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { toast } from "$lib/stores/toast.svelte";
  import { workspaceScopedStatusMessage } from "$lib/utils/workspace-api-errors";
  import type {
    MigrationSeriesCompareResponse,
    MigrationSeriesResponse,
    MigrationSeriesTreeResponse,
  } from "$lib/api";
  import { fmtDate, failureMessage, newIdempotencyKey } from "../shared";

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });

  const conn = $derived($page.data?.connection);
  const slug = $derived($page.data?.workspaceSlug as string);
  const connId = $derived($page.data?.connectionId as string);
  const isReadOnly = $derived(conn?.capabilities?.privileges?.is_read_only === true);
  const migrationsUrl = $derived(`/w/${slug}/connections/${connId}/migrations`);

  function scopedToast(status: number | undefined, title: string, msg?: string) {
    const s = workspaceScopedStatusMessage(status);
    if (s) toast.error(s.title, s.message);
    else toast.error(title, msg);
  }

  // ─── State ───────────────────────────────────────────────────────────
  let tree = $state<MigrationSeriesTreeResponse | null>(null);
  let loading = $state(true);

  const STATUS_FILTERS = ["active", "archived", "merged", "abandoned"] as const;
  type StatusFilter = (typeof STATUS_FILTERS)[number] | "all";
  let statusFilter = $state<StatusFilter>("all");

  const series = $derived(tree?.items ?? []);
  const filtered = $derived(
    statusFilter === "all" ? series : series.filter((s) => s.status === statusFilter),
  );
  const activeSeriesId = $derived(tree?.active_series_id ?? null);

  // ─── Create form ──────────────────────────────────────────────────────
  let showCreate = $state(false);
  let createName = $state("");
  let createDescription = $state("");
  let createBaseMigrationId = $state("");
  let createCopyPending = $state(false);
  let createActivate = $state(false);
  let creating = $state(false);

  // ─── Row action state ──────────────────────────────────────────────────
  let activatingId = $state<string | null>(null);
  let archivingId = $state<string | null>(null);
  let restoringId = $state<string | null>(null);
  let confirmActivate = $state<MigrationSeriesResponse | null>(null);
  let confirmArchive = $state<MigrationSeriesResponse | null>(null);

  // ─── Edit ───────────────────────────────────────────────────────────
  let editing = $state<MigrationSeriesResponse | null>(null);
  let editName = $state("");
  let editDescription = $state("");
  let editRetentionHold = $state(false);
  let savingEdit = $state(false);

  // ─── Compare / rebase / merge ──────────────────────────────────────────
  let compareOpen = $state(false);
  let compareSource = $state("");
  let compareTarget = $state("");
  let comparing = $state(false);
  let comparison = $state<MigrationSeriesCompareResponse | null>(null);

  let opBusy = $state(false);
  let opMode = $state<"rebase" | "merge" | null>(null);
  let opTargetMigrationId = $state("");
  let opMergeMode = $state<"move" | "squash">("move");
  let opSquashLabel = $state("");

  // ─── Load ─────────────────────────────────────────────────────────────
  async function load() {
    loading = true;
    try {
      const r = await api.engine.migrations.getSeriesTree(connId, { limit: 200 });
      if (r.ok) tree = r.data;
      else scopedToast(r.meta.status, "Couldn't load series", failureMessage(r));
    } catch {
      toast.error("Network error");
    } finally {
      loading = false;
    }
  }

  // ─── Create ───────────────────────────────────────────────────────────
  async function createSeries() {
    if (!createName.trim()) {
      toast.error("Series name is required.");
      return;
    }
    creating = true;
    try {
      const r = await api.engine.migrations.createSeries(connId, {
        name: createName.trim(),
        description: createDescription.trim() || undefined,
        base_migration_id: createBaseMigrationId.trim() || undefined,
        copy_pending_changes: createCopyPending,
        activate: createActivate,
        idempotency_key: newIdempotencyKey(),
      });
      if (r.ok) {
        toast.success("Series created", r.data.name);
        showCreate = false;
        createName = ""; createDescription = ""; createBaseMigrationId = "";
        createCopyPending = false; createActivate = false;
        await load();
      } else {
        scopedToast(r.meta.status, "Create failed", failureMessage(r));
      }
    } catch {
      toast.error("Network error");
    } finally {
      creating = false;
    }
  }

  // ─── Activate ─────────────────────────────────────────────────────────
  async function activate(s: MigrationSeriesResponse) {
    activatingId = s.id;
    try {
      const r = await api.engine.migrations.activateSeries(connId, s.id, newIdempotencyKey());
      if (r.ok) {
        toast.success("Branch activated", `"${s.name}" is now the active series.`);
        confirmActivate = null;
        await load();
      } else {
        scopedToast(r.meta.status, "Activate failed", failureMessage(r));
      }
    } catch {
      toast.error("Network error");
    } finally {
      activatingId = null;
    }
  }

  // ─── Archive / restore ──────────────────────────────────────────────────
  async function archive(s: MigrationSeriesResponse) {
    archivingId = s.id;
    try {
      const r = await api.engine.migrations.archiveSeries(connId, s.id, { idempotency_key: newIdempotencyKey() });
      if (r.ok) { toast.success("Branch archived", s.name); confirmArchive = null; await load(); }
      else scopedToast(r.meta.status, "Archive failed", failureMessage(r));
    } catch { toast.error("Network error"); }
    finally { archivingId = null; }
  }

  async function restore(s: MigrationSeriesResponse) {
    restoringId = s.id;
    try {
      const r = await api.engine.migrations.restoreSeries(connId, s.id, { idempotency_key: newIdempotencyKey() });
      if (r.ok) { toast.success("Branch restored", s.name); await load(); }
      else scopedToast(r.meta.status, "Restore failed", failureMessage(r));
    } catch { toast.error("Network error"); }
    finally { restoringId = null; }
  }

  // ─── Edit ───────────────────────────────────────────────────────────
  function openEdit(s: MigrationSeriesResponse) {
    editing = s;
    editName = s.name;
    editDescription = s.description ?? "";
    editRetentionHold = s.retention_hold;
  }

  async function saveEdit() {
    if (!editing || !editName.trim()) return;
    savingEdit = true;
    try {
      const r = await api.engine.migrations.updateSeries(connId, editing.id, {
        name: editName.trim(),
        description: editDescription.trim() || null,
        retention_hold: editRetentionHold,
        idempotency_key: newIdempotencyKey(),
      });
      if (r.ok) { toast.success("Series updated"); editing = null; await load(); }
      else scopedToast(r.meta.status, "Update failed", failureMessage(r));
    } catch { toast.error("Network error"); }
    finally { savingEdit = false; }
  }

  // ─── Compare ──────────────────────────────────────────────────────────
  function openCompare(sourceId?: string) {
    compareOpen = true;
    compareSource = sourceId ?? "";
    compareTarget = "";
    comparison = null;
  }

  async function runCompare() {
    if (!compareSource || !compareTarget) return;
    comparing = true;
    try {
      const r = await api.engine.migrations.compareSeries(connId, compareSource, compareTarget);
      if (r.ok) comparison = r.data;
      else scopedToast(r.meta.status, "Compare failed", failureMessage(r));
    } catch { toast.error("Network error"); }
    finally { comparing = false; }
  }

  function nameOf(id: string): string {
    return series.find((s) => s.id === id)?.name ?? id.slice(0, 8);
  }

  // ─── Rebase / merge ─────────────────────────────────────────────────────
  function openOp(mode: "rebase" | "merge") {
    if (!comparison) return;
    opMode = mode;
    opTargetMigrationId = "";
    opMergeMode = "move";
    opSquashLabel = "";
  }

  async function runOp() {
    if (!comparison || !opMode) return;
    opBusy = true;
    try {
      const r = opMode === "rebase"
        ? await api.engine.migrations.rebaseSeries(connId, comparison.source_series_id, {
            target_series_id: comparison.target_series_id,
            target_migration_id: opTargetMigrationId.trim() || undefined,
            idempotency_key: newIdempotencyKey(),
          })
        : await api.engine.migrations.mergeSeries(connId, comparison.source_series_id, {
            target_series_id: comparison.target_series_id,
            mode: opMergeMode,
            squash_label: opMergeMode === "squash" ? (opSquashLabel.trim() || undefined) : undefined,
            idempotency_key: newIdempotencyKey(),
          });
      if (r.ok) {
        toast.success(opMode === "rebase" ? "Rebase complete" : "Merge complete", r.data.warnings.join(" "));
        opMode = null;
        compareOpen = false;
        comparison = null;
        await load();
      } else {
        scopedToast(r.meta.status, opMode === "rebase" ? "Rebase failed" : "Merge failed", failureMessage(r));
      }
    } catch {
      toast.error("Network error");
    } finally {
      opBusy = false;
    }
  }

  onMount(load);
</script>

<svelte:head>
  <title>Series — {conn?.name ?? "Connection"}</title>
</svelte:head>

<div class="pg">
  <header class="pg__header">
    <div class="pg__header-left">
      <div>
        <h1 class="pg__title">Series</h1>
        <p class="pg__subtitle">
          {#if loading}Loading…{:else}{series.length} branch{series.length !== 1 ? "es" : ""}
            {#if activeSeriesId}· active: <span class="clr-brand mono">{nameOf(activeSeriesId)}</span>{/if}
          {/if}
        </p>
      </div>
    </div>
    <div class="pg__header-actions">
      {#if series.length >= 2}
        <button class="btn btn--ghost" onclick={() => openCompare()}>Compare branches</button>
      {/if}
      {#if !isReadOnly}
        <button class="btn btn--primary" onclick={() => (showCreate = !showCreate)}>
          <svg width="13" height="13" viewBox="0 0 13 13" fill="none"><path d="M6.5 2v9M2 6.5h9" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
          New branch
        </button>
      {/if}
      <button class="btn btn--ghost btn--icon" onclick={load} disabled={loading} aria-label="Refresh">
        <svg width="15" height="15" viewBox="0 0 15 15" fill="none" class:spinning={loading}>
          <path d="M13 7.5A5.5 5.5 0 1 1 7.5 2M13 2v4H9" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </button>
    </div>
  </header>

  <p class="section-hint">
    Series (branches) group migrations independently. Exactly one series is active — new
    migrations always attach to it. Switching the active branch affects the whole workspace, not
    just you. <a href={migrationsUrl}>View the migration timeline →</a>
  </p>

  {#if isReadOnly}
    <div class="banner banner--warn">
      <svg width="13" height="13" viewBox="0 0 13 13" fill="none"><rect x="0.5" y="5" width="12" height="7.5" rx="1" stroke="currentColor" stroke-width="1.1"/><path d="M3 5V3.5a3.5 3.5 0 0 1 7 0V5" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/></svg>
      <p>Read-only connection — branch mutations are disabled.</p>
    </div>
  {/if}

  <!-- ─── Create form ─── -->
  {#if showCreate && !isReadOnly}
    <div class="create-form">
      <div class="create-form__head">
        <h2 class="create-form__title">New branch</h2>
        <button class="btn btn--ghost btn--icon" onclick={() => (showCreate = false)} aria-label="Close">
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M2 2l10 10M12 2L2 12" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>
        </button>
      </div>
      <div class="create-form__body">
        <div class="field">
          <label class="field__label" for="cs-name">Name <span class="field__required">required</span></label>
          <input id="cs-name" class="field__input" bind:value={createName} placeholder="feature/add-billing" maxlength="120" />
        </div>
        <div class="field">
          <label class="field__label" for="cs-desc">Description <span class="field__optional">optional</span></label>
          <input id="cs-desc" class="field__input" bind:value={createDescription} placeholder="What this branch is for…" maxlength="500" />
        </div>
        <div class="field">
          <label class="field__label" for="cs-base">Base migration ID <span class="field__optional">optional</span></label>
          <input id="cs-base" class="field__input" bind:value={createBaseMigrationId} placeholder="Seed from an existing migration UUID…" />
          <span class="field__hint">Leave empty to branch from the current head of the active series.</span>
        </div>
        <label class="checkbox-row">
          <input type="checkbox" bind:checked={createCopyPending} />
          <span>Copy pending changes from the current active series</span>
        </label>
        <label class="checkbox-row">
          <input type="checkbox" bind:checked={createActivate} />
          <span>Activate this branch immediately after creation</span>
        </label>
      </div>
      <div class="create-form__footer">
        <button class="btn btn--ghost" onclick={() => (showCreate = false)}>Cancel</button>
        <button class="btn btn--primary" onclick={createSeries} disabled={creating || !createName.trim()}>
          {#if creating}<span class="spin"></span>Creating…{:else}Create branch{/if}
        </button>
      </div>
    </div>
  {/if}

  <!-- ─── Filter ─── -->
  <div class="tabs" role="tablist">
    <button role="tab" aria-selected={statusFilter === "all"} class="tab {statusFilter === 'all' ? 'tab--active' : ''}" onclick={() => (statusFilter = "all")}>
      All <span class="tab__pill">{series.length}</span>
    </button>
    {#each STATUS_FILTERS as st (st)}
      {@const n = series.filter((s) => s.status === st).length}
      <button role="tab" aria-selected={statusFilter === st} class="tab {statusFilter === st ? 'tab--active' : ''}" onclick={() => (statusFilter = st)}>
        {st[0].toUpperCase()}{st.slice(1)}
        {#if n > 0}<span class="tab__pill">{n}</span>{/if}
      </button>
    {/each}
  </div>

  <!-- ─── List ─── -->
  {#if loading}
    <div class="list">
      {#each { length: 4 } as _, i (i)}
        <div class="skel-card" style="animation-delay:{i * 60}ms">
          <div class="skel skel--sm"></div>
          <div class="skel skel--md" style="margin-top:6px"></div>
        </div>
      {/each}
    </div>
  {:else if filtered.length === 0}
    <div class="empty">
      <h2 class="empty__title">No {statusFilter === "all" ? "" : statusFilter + " "}branches</h2>
      <p class="empty__body">
        {statusFilter === "all" ? "Every connection starts with a single default branch — create another to work in parallel." : "Nothing here yet."}
      </p>
    </div>
  {:else}
    <div class="list" role="list">
      {#each filtered as s (s.id)}
        {@const isActiveS = s.id === activeSeriesId}
        <article class="card {isActiveS ? 'card--active' : ''}" role="listitem">
          <div class="card__body">
            <div class="card__meta-row">
              <span class="pill pill--{s.status}">{s.status}</span>
              {#if isActiveS}<span class="pill pill--live">Active</span>{/if}
              {#if s.retention_hold}<span class="gen-badge">retention hold</span>{/if}
            </div>
            <div class="card__name-row">
              <span class="card__name mono">{s.name}</span>
              <button class="icon-link" onclick={() => openEdit(s)} title="Edit" aria-label="Edit">
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M8.5 1.5l2 2L4 10H2V8l6.5-6.5z" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/></svg>
              </button>
            </div>
            {#if s.description}<p class="card__desc">{s.description}</p>{/if}
            <div class="card__stats">
              <span class="stat">{s.pending_count} pending</span>
              <span class="stat stat--applied">{s.applied_count} applied</span>
              {#if s.failed_count > 0}<span class="stat stat--failed">{s.failed_count} failed</span>{/if}
              {#if s.head_migration}<span class="stat">head: <code>{s.head_migration.label}</code></span>{/if}
              {#if s.last_activity_at}<span class="stat">active {fmtDate(s.last_activity_at)}</span>{/if}
            </div>
          </div>

          {#if !isReadOnly}
            <div class="card__actions">
              {#if s.status === "active" && !isActiveS}
                <button class="btn btn--sm btn--primary" onclick={() => (confirmActivate = s)} disabled={activatingId === s.id}>
                  {#if activatingId === s.id}<span class="spin"></span>{:else}Activate{/if}
                </button>
              {/if}
              <button class="btn btn--sm btn--ghost" onclick={() => openCompare(s.id)}>Compare</button>
              {#if s.status === "active" && !isActiveS}
                <button class="btn btn--sm btn--danger" onclick={() => (confirmArchive = s)} disabled={archivingId === s.id}>
                  {#if archivingId === s.id}<span class="spin"></span>{:else}Archive{/if}
                </button>
              {:else if s.status === "archived"}
                <button class="btn btn--sm btn--ghost" onclick={() => restore(s)} disabled={restoringId === s.id}>
                  {#if restoringId === s.id}<span class="spin"></span>{:else}Restore{/if}
                </button>
              {/if}
            </div>
          {/if}
        </article>
      {/each}
    </div>
  {/if}
</div>

<!-- ─── Activate confirm ─── -->
{#if confirmActivate}
  <div class="modal-backdrop" role="presentation" tabindex="-1"
    onclick={() => (confirmActivate = null)} onkeydown={(e) => e.key === "Escape" && (confirmActivate = null)}>
    <div class="modal" role="dialog" aria-modal="true" tabindex="-1"
      onclick={(e) => e.stopPropagation()} onkeydown={(e) => e.stopPropagation()}>
      <div class="modal__head"><h2 class="modal__title">Activate "{confirmActivate.name}"?</h2></div>
      <div class="modal__body">
        <p class="modal__text">
          This switches the active branch for <strong>the whole workspace</strong>, not just you.
          Every new migration created after this point attaches to this branch instead.
        </p>
      </div>
      <div class="modal__footer">
        <button class="btn btn--ghost" onclick={() => (confirmActivate = null)}>Cancel</button>
        <button class="btn btn--primary" onclick={() => activate(confirmActivate as MigrationSeriesResponse)} disabled={!!activatingId}>
          {#if activatingId}<span class="spin"></span>Activating…{:else}Activate{/if}
        </button>
      </div>
    </div>
  </div>
{/if}

<!-- ─── Archive confirm ─── -->
{#if confirmArchive}
  <div class="modal-backdrop" role="presentation" tabindex="-1"
    onclick={() => (confirmArchive = null)} onkeydown={(e) => e.key === "Escape" && (confirmArchive = null)}>
    <div class="modal" role="dialog" aria-modal="true" tabindex="-1"
      onclick={(e) => e.stopPropagation()} onkeydown={(e) => e.stopPropagation()}>
      <div class="modal__head"><h2 class="modal__title">Archive "{confirmArchive.name}"?</h2></div>
      <div class="modal__body">
        <p class="modal__text">Migrations on this branch become read-only. You can restore it later.</p>
      </div>
      <div class="modal__footer">
        <button class="btn btn--ghost" onclick={() => (confirmArchive = null)}>Cancel</button>
        <button class="btn btn--danger" onclick={() => archive(confirmArchive as MigrationSeriesResponse)} disabled={!!archivingId}>
          {#if archivingId}<span class="spin"></span>Archiving…{:else}Archive{/if}
        </button>
      </div>
    </div>
  </div>
{/if}

<!-- ─── Edit modal ─── -->
{#if editing}
  <div class="modal-backdrop" role="presentation" tabindex="-1"
    onclick={() => (editing = null)} onkeydown={(e) => e.key === "Escape" && (editing = null)}>
    <div class="modal" role="dialog" aria-modal="true" tabindex="-1"
      onclick={(e) => e.stopPropagation()} onkeydown={(e) => e.stopPropagation()}>
      <div class="modal__head"><h2 class="modal__title">Edit branch</h2></div>
      <div class="modal__body">
        <div class="field">
          <label class="field__label" for="es-name">Name</label>
          <input id="es-name" class="field__input" bind:value={editName} maxlength="120" />
        </div>
        <div class="field">
          <label class="field__label" for="es-desc">Description</label>
          <input id="es-desc" class="field__input" bind:value={editDescription} maxlength="500" />
        </div>
        <label class="checkbox-row">
          <input type="checkbox" bind:checked={editRetentionHold} />
          <span>Retention hold (exempt from cleanup policies)</span>
        </label>
      </div>
      <div class="modal__footer">
        <button class="btn btn--ghost" onclick={() => (editing = null)}>Cancel</button>
        <button class="btn btn--primary" onclick={saveEdit} disabled={savingEdit || !editName.trim()}>
          {#if savingEdit}<span class="spin"></span>Saving…{:else}Save{/if}
        </button>
      </div>
    </div>
  </div>
{/if}

<!-- ─── Compare / rebase / merge modal ─── -->
{#if compareOpen}
  <div class="modal-backdrop" role="presentation" tabindex="-1"
    onclick={() => { compareOpen = false; opMode = null; }}
    onkeydown={(e) => e.key === "Escape" && (compareOpen = false)}>
    <div class="modal modal--wide" role="dialog" aria-modal="true" tabindex="-1"
      onclick={(e) => e.stopPropagation()} onkeydown={(e) => e.stopPropagation()}>
      <div class="modal__head"><h2 class="modal__title">Compare branches</h2></div>
      <div class="modal__body">
        <div class="compare-pickers">
          <div class="field">
            <label class="field__label" for="cmp-src">Source</label>
            <select id="cmp-src" class="field__input" bind:value={compareSource}>
              <option value="">Select…</option>
              {#each series as s (s.id)}<option value={s.id}>{s.name}</option>{/each}
            </select>
          </div>
          <span class="compare-arrow">→</span>
          <div class="field">
            <label class="field__label" for="cmp-tgt">Target</label>
            <select id="cmp-tgt" class="field__input" bind:value={compareTarget}>
              <option value="">Select…</option>
              {#each series as s (s.id)}<option value={s.id}>{s.name}</option>{/each}
            </select>
          </div>
          <button class="btn btn--primary" onclick={runCompare} disabled={comparing || !compareSource || !compareTarget}>
            {#if comparing}<span class="spin"></span>{:else}Compare{/if}
          </button>
        </div>

        {#if comparison}
          <div class="compare-result">
            <div class="compare-summary">
              <span class="pill pill--{comparison.merge_status === 'clean' ? 'live' : comparison.merge_status === 'conflicts' ? 'failed' : 'archived'}">
                {comparison.merge_status}
              </span>
              <span class="stat">{comparison.migrations_only_in_source.length} only in {nameOf(comparison.source_series_id)}</span>
              <span class="stat">{comparison.migrations_only_in_target.length} only in {nameOf(comparison.target_series_id)}</span>
            </div>
            {#if comparison.warnings.length > 0}
              <ul class="compare-warnings">
                {#each comparison.warnings as w (w)}<li>{w}</li>{/each}
              </ul>
            {/if}

            {#if !isReadOnly && !opMode}
              <div class="compare-actions">
                <button class="btn btn--sm btn--ghost" onclick={() => openOp("rebase")}>Rebase source onto target</button>
                <button class="btn btn--sm btn--ghost" onclick={() => openOp("merge")}>Merge source into target</button>
              </div>
            {/if}

            {#if opMode === "rebase"}
              <div class="op-panel">
                <div class="field">
                  <label class="field__label" for="op-target-mig">Target migration ID <span class="field__optional">optional</span></label>
                  <input id="op-target-mig" class="field__input" bind:value={opTargetMigrationId} placeholder="Rebase onto this specific migration…" />
                </div>
                <div class="op-panel__actions">
                  <button class="btn btn--ghost" onclick={() => (opMode = null)}>Cancel</button>
                  <button class="btn btn--warning" onclick={runOp} disabled={opBusy}>
                    {#if opBusy}<span class="spin"></span>Rebasing…{:else}Confirm rebase{/if}
                  </button>
                </div>
              </div>
            {:else if opMode === "merge"}
              <div class="op-panel">
                <div class="field">
                  <label class="field__label" for="op-merge-mode">Mode</label>
                  <select id="op-merge-mode" class="field__input" bind:value={opMergeMode}>
                    <option value="move">Move — relocate migrations onto target</option>
                    <option value="squash">Squash — combine into one migration</option>
                  </select>
                </div>
                {#if opMergeMode === "squash"}
                  <div class="field">
                    <label class="field__label" for="op-squash-label">Squash label</label>
                    <input id="op-squash-label" class="field__input" bind:value={opSquashLabel} placeholder="Combined label…" maxlength="120" />
                  </div>
                {/if}
                <div class="op-panel__actions">
                  <button class="btn btn--ghost" onclick={() => (opMode = null)}>Cancel</button>
                  <button class="btn btn--warning" onclick={runOp} disabled={opBusy}>
                    {#if opBusy}<span class="spin"></span>Merging…{:else}Confirm merge{/if}
                  </button>
                </div>
              </div>
            {/if}
          </div>
        {/if}
      </div>
      <div class="modal__footer">
        <button class="btn btn--ghost" onclick={() => { compareOpen = false; opMode = null; }}>Close</button>
      </div>
    </div>
  </div>
{/if}

<style>
  .clr-brand { color: var(--brand); }
  .mono { font-family: var(--font-mono); }

  .pg { max-width: 1040px; margin: 0 auto; padding: 1.75rem 1.75rem 5rem; display: flex; flex-direction: column; gap: 1rem; }

  .pg__header { display: flex; align-items: flex-start; justify-content: space-between; gap: 1rem; flex-wrap: wrap; }
  .pg__title { font-family: var(--font-mono); font-size: 1.375rem; font-weight: 700; color: var(--text-primary); letter-spacing: -0.025em; margin: 0 0 3px; }
  .pg__subtitle { font-size: 0.8125rem; color: var(--text-muted); margin: 0; }
  .pg__header-actions { display: flex; align-items: center; gap: 0.5rem; }

  .section-hint { font-size: 0.8125rem; color: var(--text-muted); line-height: 1.6; margin: -0.5rem 0 0; max-width: 70ch; }
  .section-hint a { color: var(--brand); }

  .banner { display: flex; align-items: flex-start; gap: 0.75rem; padding: 0.875rem 1.125rem; border-radius: 10px; border: 1px solid; font-size: 0.8125rem; line-height: 1.5; }
  .banner--warn { background: color-mix(in oklab, var(--warning) 7%, var(--surface)); border-color: var(--warning-border); color: var(--text-secondary); }
  .banner--warn svg { color: var(--warning); flex-shrink: 0; margin-top: 1px; }
  .banner p { margin: 0; }

  .create-form { background: var(--surface); border: 1px solid var(--brand-border); border-radius: 14px; overflow: hidden; }
  .create-form__head { display: flex; align-items: center; justify-content: space-between; padding: 1rem 1.25rem; border-bottom: 1px solid var(--border); }
  .create-form__title { font-size: 0.9375rem; font-weight: 700; color: var(--text-primary); margin: 0; }
  .create-form__body { padding: 1.25rem; display: flex; flex-direction: column; gap: 1rem; }
  .create-form__footer { display: flex; justify-content: flex-end; gap: 0.5rem; padding: 0.875rem 1.25rem; background: var(--surface-subtle); border-top: 1px solid var(--border); }

  .checkbox-row { display: flex; align-items: center; gap: 8px; font-size: 0.8125rem; color: var(--text-secondary); cursor: pointer; }
  .checkbox-row input { accent-color: var(--brand); width: 15px; height: 15px; }

  .field { display: flex; flex-direction: column; gap: 5px; }
  .field__label { font-size: 0.75rem; font-weight: 600; color: var(--text-secondary); display: flex; align-items: center; gap: 5px; }
  .field__required, .field__optional { font-size: 0.5625rem; font-weight: 700; text-transform: uppercase; letter-spacing: .06em; padding: 1px 5px; border-radius: 3px; border: 1px solid; }
  .field__required { color: var(--brand); background: var(--brand-subtle); border-color: var(--brand-border); }
  .field__optional { color: var(--text-muted); background: var(--surface-subtle); border-color: var(--border); }
  .field__input { padding: 0.4375rem 0.75rem; font-family: var(--font-sans); font-size: 0.875rem; color: var(--text-primary); background: var(--surface-subtle); border: 1px solid var(--border); border-radius: 8px; outline: none; transition: border-color .15s, background .15s; }
  .field__input:focus { border-color: var(--brand); background: var(--surface); }
  .field__hint { font-size: 0.75rem; color: var(--text-muted); line-height: 1.4; }

  .tabs { display: flex; border-bottom: 2px solid var(--border); overflow-x: auto; scrollbar-width: none; }
  .tabs::-webkit-scrollbar { display: none; }
  .tab { display: inline-flex; align-items: center; gap: 7px; padding: .5rem 1rem; font-size: 0.875rem; font-weight: 500; color: var(--text-muted); background: none; border: none; border-bottom: 2px solid transparent; margin-bottom: -2px; cursor: pointer; white-space: nowrap; font-family: var(--font-sans); transition: color .15s, border-color .15s; }
  .tab:hover { color: var(--text-primary); }
  .tab--active { color: var(--brand); border-bottom-color: var(--brand); font-weight: 600; }
  .tab__pill { font-size: 0.5625rem; font-weight: 700; padding: 1px 6px; border-radius: 999px; background: var(--surface-subtle); border: 1px solid var(--border); color: var(--text-muted); min-width: 20px; text-align: center; margin-left: 4px; }

  .list { display: flex; flex-direction: column; }
  .card { display: flex; align-items: flex-start; background: var(--surface); border: 1px solid var(--border); margin-top: -1px; padding: 1rem 1.125rem; gap: 0.75rem; }
  .list .card:first-child { border-radius: 12px 12px 0 0; margin-top: 0; }
  .list .card:last-child { border-radius: 0 0 12px 12px; }
  .list .card:only-child { border-radius: 12px; }
  .card:hover { z-index: 1; border-color: var(--border-strong); }
  .card--active { border-left: 3px solid var(--brand); }

  .card__body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 5px; }
  .card__meta-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .card__name-row { display: flex; align-items: center; gap: 6px; }
  .card__name { font-size: 0.9375rem; font-weight: 600; color: var(--text-primary); }
  .card__desc { font-size: 0.8125rem; color: var(--text-muted); margin: 0; line-height: 1.5; }
  .card__stats { display: flex; align-items: center; gap: 1rem; flex-wrap: wrap; margin-top: 2px; }
  .card__actions { display: flex; flex-direction: column; gap: 5px; flex-shrink: 0; }

  .icon-link { display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; color: var(--text-muted); background: none; border: none; cursor: pointer; border-radius: 4px; }
  .icon-link:hover { color: var(--text-primary); background: var(--surface-subtle); }

  .stat { font-size: 0.75rem; color: var(--text-muted); }
  .stat--applied { color: var(--success); }
  .stat--failed { color: var(--error); }
  .stat code { font-family: var(--font-mono); }

  .pill { display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px; border-radius: 999px; font-size: 0.6875rem; font-weight: 700; border: 1px solid; }
  .pill--active { color: var(--brand); background: var(--brand-subtle); border-color: var(--brand-border); }
  .pill--live { color: var(--success); background: var(--success-subtle); border-color: var(--success-border); }
  .pill--archived { color: var(--text-muted); background: var(--surface-subtle); border-color: var(--border); }
  .pill--merged { color: var(--info); background: color-mix(in oklab, var(--info) 12%, var(--surface)); border-color: var(--info-border); }
  .pill--abandoned { color: var(--error); background: var(--error-subtle); border-color: var(--error-border); }
  .pill--failed { color: var(--error); background: var(--error-subtle); border-color: var(--error-border); }

  .gen-badge { font-size: 0.5625rem; font-weight: 700; text-transform: uppercase; letter-spacing: .05em; color: var(--text-muted); background: var(--surface-subtle); border: 1px solid var(--border); padding: 1px 5px; border-radius: 3px; }

  .btn { display: inline-flex; align-items: center; gap: 6px; padding: 0.4375rem 0.875rem; border-radius: 8px; font-size: 0.8125rem; font-weight: 600; cursor: pointer; font-family: var(--font-sans); border: 1px solid transparent; transition: all .15s; white-space: nowrap; text-decoration: none; }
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

  .empty { display: flex; flex-direction: column; align-items: center; gap: 0.875rem; padding: 4.5rem 2rem; text-align: center; }
  .empty__title { font-size: 1.0625rem; font-weight: 700; color: var(--text-primary); margin: 0; font-family: var(--font-mono); }
  .empty__body { font-size: 0.875rem; color: var(--text-muted); margin: 0; max-width: 40ch; line-height: 1.6; }

  .skel-card { padding: 1rem 1.25rem; background: var(--surface); border: 1px solid var(--border); border-radius: 10px; margin-bottom: 6px; }
  .skel { border-radius: 4px; background: linear-gradient(90deg, var(--surface-subtle) 25%, var(--border) 50%, var(--surface-subtle) 75%); background-size: 200% 100%; animation: shimmer 1.6s ease-in-out infinite; }
  .skel--sm { height: 12px; width: 40%; }
  .skel--md { height: 16px; width: 60%; }

  .modal-backdrop { position: fixed; inset: 0; background: rgba(0,0,0,.48); z-index: var(--z-modal); display: flex; align-items: center; justify-content: center; padding: 1.5rem; backdrop-filter: blur(3px); }
  .modal { background: var(--surface); border: 1px solid var(--border); border-radius: 16px; width: 100%; max-width: 460px; overflow: hidden; box-shadow: var(--shadow-xl); }
  .modal--wide { max-width: 640px; }
  .modal__head { padding: 1.25rem 1.5rem 0; }
  .modal__title { font-size: 1rem; font-weight: 700; color: var(--text-primary); margin: 0; font-family: var(--font-mono); }
  .modal__body { padding: 1rem 1.5rem 1.25rem; display: flex; flex-direction: column; gap: 0.875rem; max-height: 70vh; overflow-y: auto; }
  .modal__text { font-size: 0.875rem; color: var(--text-secondary); line-height: 1.6; margin: 0; }
  .modal__footer { display: flex; justify-content: flex-end; gap: .5rem; padding: 1rem 1.5rem; background: var(--surface-subtle); border-top: 1px solid var(--border); }

  .compare-pickers { display: flex; align-items: flex-end; gap: 8px; }
  .compare-pickers .field { flex: 1; }
  .compare-arrow { color: var(--text-muted); padding-bottom: 8px; }
  .compare-result { display: flex; flex-direction: column; gap: 0.75rem; margin-top: 0.5rem; padding-top: 0.875rem; border-top: 1px solid var(--border); }
  .compare-summary { display: flex; align-items: center; gap: 0.75rem; flex-wrap: wrap; }
  .compare-warnings { margin: 0; padding-left: 1.1rem; font-size: 0.8125rem; color: var(--warning); line-height: 1.6; }
  .compare-actions { display: flex; gap: 6px; }
  .op-panel { display: flex; flex-direction: column; gap: 0.75rem; padding: 0.875rem; background: var(--surface-subtle); border: 1px solid var(--border); border-radius: 8px; }
  .op-panel__actions { display: flex; justify-content: flex-end; gap: 6px; }

  .spin { width: 13px; height: 13px; border: 1.5px solid rgba(255,255,255,.3); border-top-color: #fff; border-radius: 50%; animation: rotate .6s linear infinite; flex-shrink: 0; }
  .spinning { animation: rotate .8s linear infinite; }
  @keyframes rotate { to { transform: rotate(360deg); } }
  @keyframes shimmer { 0% { background-position: 200% 0; } 100% { background-position: -200% 0; } }

  @media (max-width: 640px) {
    .pg { padding: 1rem 1rem 3rem; }
    .card { flex-direction: column; }
    .card__actions { flex-direction: row; }
    .pg__header { flex-direction: column; }
    .pg__header-actions { width: 100%; }
    .compare-pickers { flex-direction: column; align-items: stretch; }
  }
</style>
