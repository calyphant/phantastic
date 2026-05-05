<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/tables/[tableName]/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { onMount, onDestroy } from "svelte";
  import { SvelteSet } from "svelte/reactivity";
  import { goto } from "$app/navigation";
  import { createCalyphantApi } from "$lib/api";
  import { toast } from "$lib/stores/toast.svelte";
  import { workspaceScopedStatusMessage } from "$lib/utils/workspace-api-errors";
  import type { TableFilterOperator, RowLockHolder } from "$lib/api";

  const api = createCalyphantApi({ baseUrl: "/api/v1" });

  const conn = $derived($page.data?.connection);
  const slug = $derived($page.data?.workspaceSlug as string);
  const connId = $derived($page.data?.connectionId as string);
  const tableName = $derived($page.params.tableName);
  const isReadOnly = $derived(conn?.capabilities?.privileges?.is_read_only === true);

  // ── Row data ──
  type Row = Record<string, unknown>;

  let rows = $state<Row[]>([]);
  let columns = $state<string[]>([]);
  let total = $state(0);
  let loading = $state(true);
  let pkColumn = $state<string | null>(null);

  // ── Pagination ──
  let limit = $state(100);
  let offset = $state(0);

  // ── Filters ──
  interface ActiveFilter { column: string; operator: TableFilterOperator; value: string; }
  let filters = $state<ActiveFilter[]>([]);
  let showFilterBuilder = $state(false);
  let filterCol = $state("");
  let filterOp = $state<TableFilterOperator>("eq");
  let filterVal = $state("");

  // ── Sort ──
  let sortCol = $state<string | null>(null);
  let sortDir = $state<"asc" | "desc">("asc");

  // ── Row editing ──
  let editingRow = $state<Row | null>(null);
  let editingPk = $state<string | null>(null);
  let editForm = $state<Row>({});
  let savingRow = $state(false);
  let lockRenewTimer: ReturnType<typeof setInterval> | null = null;

  // ── New row ──
  let showInsert = $state(false);
  let insertForm = $state<Row>({});
  let insertingRow = $state(false);

  // ── Bulk ──
  let selected = new SvelteSet<string>();
  let bulkDeleting = $state(false);
  let confirmBulkDelete = $state(false);
  let bulkDeletePreview = $state<{ would_delete: number; sample_pks: string[] } | null>(null);

  // ── Row locks from other users ──
  let activeLocks = $state<Record<string, RowLockHolder>>({});

  function showScopedError(status: number | undefined, fallbackTitle: string, fallbackMessage?: string) {
    const scoped = workspaceScopedStatusMessage(status);
    if (scoped) toast.error(scoped.title, scoped.message);
    else toast.error(fallbackTitle, fallbackMessage);
  }

  // ── Undo ──
  let lastUndoTarget = $state<{ pk: string; label: string } | null>(null);
  let undoTimeout: ReturnType<typeof setTimeout> | null = null;

  async function loadPk() {
    try {
      const r = await api.engine.tables.primaryKey(connId!, tableName!);
      if (r.ok) pkColumn = r.data.pk_column;
    } catch { /* silent */ }
  }

  async function loadRows(silent = false) {
    if (!silent) loading = true;
    try {
      const sortArg = sortCol ? [{ column: sortCol, direction: sortDir }] : [];
      const filterArg = filters.map((f) => ({ column: f.column, operator: f.operator, value: f.value }));
      const result = await api.engine.tables.queryRows(connId!, tableName!, {
        filters: filterArg,
        sort: sortArg,
        limit,
        offset,
      });
      if (result.ok) {
        rows = result.data.rows;
        columns = result.data.columns;
        total = result.data.total;
      } else {
        showScopedError(result.meta.status, "Couldn't load rows", result.error.error ?? "");
      }
    } catch {
      toast.error("Network error");
    } finally {
      loading = false;
    }
  }

  function getPk(row: Row): string | null {
    if (!pkColumn) return null;
    const v = row[pkColumn];
    return v != null ? String(v) : null;
  }

  // ── Edit row ──
  async function openEdit(row: Row) {
    if (isReadOnly) return;
    const pk = getPk(row);
    if (!pk || !pkColumn) {
      toast.warning("No primary key — can't edit this row.");
      return;
    }
    // Claim lock
    const lockResult = await api.engine.tables.claimLock(connId!, tableName!, pk);
    if (!lockResult.ok) {
      showScopedError(lockResult.meta.status, "Couldn't claim edit lock.", lockResult.error.error ?? "");
      return;
    }
    if (lockResult.data.conflict) {
      const holder = lockResult.data.holder;
      toast.error(`Being edited by ${holder.user_email}`, "Try again in a moment.");
      return;
    }
    editingRow = { ...row };
    editingPk = pk;
    editForm = { ...row };

    // Heartbeat every 15s
    lockRenewTimer = setInterval(async () => {
      if (editingPk) await api.engine.tables.renewLock(connId!, tableName!, editingPk);
    }, 15_000);
  }

  async function saveEdit() {
    if (!editingPk || !pkColumn) return;
    savingRow = true;
    try {
      const result = await api.engine.tables.updateRow(connId!, tableName!, editingPk, {
        data: editForm,
        row_version: editingRow ?? {},
      });
      if (result.ok) {
        toast.success("Row updated");
        await closeEdit(true);
        await loadRows(true);
        lastUndoTarget = { pk: editingPk, label: `Undo edit to row ${editingPk.slice(0, 8)}…` };
        startUndoTimer();
      } else if (result.meta.status === 409) {
        toast.error("Row changed since you opened it", "Refresh and try again.");
      } else {
        showScopedError(result.meta.status, "Save failed", result.error.error ?? "");
      }
    } catch {
      toast.error("Network error");
    } finally {
      savingRow = false;
    }
  }

  async function closeEdit(skipRelease = false) {
    if (!skipRelease && editingPk) {
      await api.engine.tables.releaseLock(connId!, tableName!, editingPk).catch(() => {});
    }
    if (lockRenewTimer) { clearInterval(lockRenewTimer); lockRenewTimer = null; }
    editingRow = null;
    editingPk = null;
    editForm = {};
  }

  // ── Insert ──
  async function insertRow() {
    insertingRow = true;
    try {
      const result = await api.engine.tables.insertRow(connId!, tableName!, insertForm);
      if (result.ok) {
        toast.success("Row added");
        showInsert = false;
        insertForm = {};
        await loadRows(true);
      } else {
        showScopedError(result.meta.status, "Insert failed", result.error.error ?? "");
      }
    } catch {
      toast.error("Network error");
    } finally {
      insertingRow = false;
    }
  }

  // ── Delete single row ──
  async function deleteRow(row: Row) {
    const pk = getPk(row);
    if (!pk) return;
    try {
      const r1 = await api.engine.tables.deleteRow(connId!, tableName!, pk, { confirmed: true });
      if (r1.ok) {
        toast.success("Row deleted");
        await loadRows(true);
      } else if (r1.meta.status === 409) {
        // FK violation — ask about cascade
        if (confirm("This row is referenced by other records. Delete with cascade?")) {
          const r2 = await api.engine.tables.deleteRow(connId!, tableName!, pk, { confirmed: true, cascade: true });
          if (r2.ok) toast.success("Row deleted (cascade)");
          else showScopedError(r2.meta.status, "Delete failed", r2.error.error ?? "");
          await loadRows(true);
        }
      } else {
        showScopedError(r1.meta.status, "Delete failed", r1.error.error ?? "");
      }
    } catch {
      toast.error("Network error");
    }
  }

  // ── Bulk delete ──
  async function previewBulkDelete() {
    if (!pkColumn || selected.size === 0) return;
    const pkValues = [...selected];
    const r = await api.engine.tables.bulkDelete(connId!, tableName!, {
      pk_column: pkColumn,
      pk_values: pkValues,
      confirmed: false,
    });
    if (r.ok && "would_delete" in r.data) {
      bulkDeletePreview = { would_delete: r.data.would_delete, sample_pks: r.data.sample_pks };
      confirmBulkDelete = true;
    } else {
      showScopedError(r.meta.status, "Couldn't preview delete");
    }
  }

  async function executeBulkDelete() {
    if (!pkColumn) return;
    bulkDeleting = true;
    try {
      const r = await api.engine.tables.bulkDelete(connId!, tableName!, {
        pk_column: pkColumn,
        pk_values: [...selected],
        confirmed: true,
      });
      if (r.ok && "deleted" in r.data) {
        toast.success(`Deleted ${r.data.deleted} rows`);
        selected.clear();
        confirmBulkDelete = false;
        bulkDeletePreview = null;
        await loadRows(true);
      } else {
        showScopedError(r.meta.status, "Bulk delete failed");
      }
    } catch {
      toast.error("Network error");
    } finally {
      bulkDeleting = false;
    }
  }

  // ── Undo last update ──
  function startUndoTimer() {
    if (undoTimeout) clearTimeout(undoTimeout);
    undoTimeout = setTimeout(() => { lastUndoTarget = null; }, 8000);
  }

  async function undoLastEdit() {
    if (!lastUndoTarget || !pkColumn) return;
    const pk = lastUndoTarget.pk;
    try {
      const r = await api.engine.tables.undoRow(connId!, tableName!, pk);
      if (r.ok) {
        toast.success("Undo successful");
        lastUndoTarget = null;
        await loadRows(true);
      } else {
        showScopedError(r.meta.status, "Couldn't undo", r.error.error ?? "");
      }
    } catch {
      toast.error("Network error");
    }
  }

  // ── Filters ──
  function addFilter() {
    if (!filterCol) return;
    filters = [...filters, { column: filterCol, operator: filterOp, value: filterVal }];
    filterCol = ""; filterVal = "";
    showFilterBuilder = false;
    offset = 0;
    loadRows();
  }

  function removeFilter(i: number) {
    filters = filters.filter((_, idx) => idx !== i);
    offset = 0;
    loadRows();
  }

  // ── Sort ──
  function toggleSort(col: string) {
    if (sortCol === col) sortDir = sortDir === "asc" ? "desc" : "asc";
    else { sortCol = col; sortDir = "asc"; }
    offset = 0;
    loadRows();
  }

  // ── Select all on page ──
  function toggleSelectAll() {
    if (!pkColumn) return;
    if (selected.size === rows.length) {
      selected.clear();
    } else {
      const pks = rows.map((r) => getPk(r)).filter(Boolean) as string[];
      selected.clear();
      pks.forEach((pk) => selected.add(pk));
    }
  }

  function toggleSelect(pk: string) {
    if (selected.has(pk)) selected.delete(pk); else selected.add(pk);
  }

  function cellDisplay(val: unknown): string {
    if (val === null || val === undefined) return "NULL";
    if (typeof val === "object") return JSON.stringify(val);
    return String(val);
  }

  function isNull(val: unknown): boolean {
    return val === null || val === undefined;
  }

  const operators: { value: TableFilterOperator; label: string }[] = [
    { value: "eq", label: "=" },
    { value: "neq", label: "≠" },
    { value: "gt", label: ">" },
    { value: "gte", label: ">=" },
    { value: "lt", label: "<" },
    { value: "lte", label: "<=" },
    { value: "like", label: "LIKE" },
    { value: "ilike", label: "ILIKE" },
    { value: "is_null", label: "IS NULL" },
    { value: "is_not_null", label: "IS NOT NULL" },
    { value: "in", label: "IN" },
  ];

  const totalPages = $derived(Math.ceil(total / limit));
  const currentPage = $derived(Math.floor(offset / limit) + 1);

  function goPage(p: number) {
    offset = (p - 1) * limit;
    loadRows();
  }

  onMount(async () => {
    await loadPk();
    await loadRows();
  });

  onDestroy(() => {
    if (lockRenewTimer) clearInterval(lockRenewTimer);
    if (undoTimeout) clearTimeout(undoTimeout);
    if (editingPk) api.engine.tables.releaseLock(connId!, tableName!, editingPk).catch(() => {});
  });
</script>

<svelte:head>
  <title>{tableName} — Tables — {conn?.name ?? ""}</title>
</svelte:head>

<div class="editor-page">
  <!-- Header -->
  <div class="editor-header">
    <div class="editor-header__left">
      <button class="back-btn" aria-label="Back to tables" onclick={() => goto(`/w/${slug}/connections/${connId}/tables`)}>
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
          <path d="M9 2L4 7l5 5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </button>
      <div class="editor-title-group">
        <h1 class="editor-title">{tableName}</h1>
        <span class="editor-count">{total.toLocaleString()} rows</span>
        {#if isReadOnly}
          <span class="ro-chip">
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
              <rect x="0.5" y="4.5" width="9" height="5" rx="1" stroke="currentColor" stroke-width="0.9"/>
              <path d="M2.5 4.5v-1a2.5 2.5 0 0 1 5 0v1" stroke="currentColor" stroke-width="0.9" stroke-linecap="round"/>
            </svg>
            Read-only
          </span>
        {/if}
      </div>
    </div>

    <div class="editor-header__actions">
      <!-- Bulk delete -->
      {#if selected.size > 0 && !isReadOnly}
        <button class="btn-bulk-delete" onclick={previewBulkDelete} disabled={bulkDeleting}>
          <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
            <path d="M2 3h9l-.8 6.5a1 1 0 0 1-1 .9H3.8a1 1 0 0 1-1-.9L2 3z" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/>
            <path d="M1 3h11M4.5 3V2h4v1" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>
          </svg>
          Delete {selected.size} row{selected.size !== 1 ? "s" : ""}
        </button>
      {/if}

      <!-- Undo toast -->
      {#if lastUndoTarget}
        <button class="btn-undo" onclick={undoLastEdit}>
          <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
            <path d="M3 6.5A4 4 0 1 1 6.5 10M3 3.5v3H6" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
          Undo edit
        </button>
      {/if}

      <a href="/w/{slug}/connections/{connId}/tables/{tableName}/import" class="btn-action">
        <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
          <path d="M6.5 2v7M4 7l2.5 2.5L9 7" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M1 11h11" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
        </svg>
        Import
      </a>

      <a href="/w/{slug}/connections/{connId}/tables/{tableName}/export" class="btn-action">
        <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
          <path d="M6.5 9V2M4 4.5l2.5-2.5L9 4.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M1 11h11" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
        </svg>
        Export
      </a>

      <a href="/w/{slug}/connections/{connId}/tables/{tableName}/stream" class="btn-action">
        <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
          <circle cx="6.5" cy="6.5" r="5" stroke="currentColor" stroke-width="1.2"/>
          <circle cx="6.5" cy="6.5" r="2" fill="currentColor"/>
          <path d="M6.5 1.5v2M6.5 9.5v2M1.5 6.5h2M9.5 6.5h2" stroke="currentColor" stroke-width="1" stroke-linecap="round"/>
        </svg>
        Stream
      </a>

      {#if !isReadOnly}
        <button class="btn-add" onclick={() => { showInsert = !showInsert; if (showInsert && columns.length > 0) { columns.forEach(c => { insertForm[c] = ""; }); } }}>
          <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
            <path d="M6.5 2v9M2 6.5h9" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
          </svg>
          Insert row
        </button>
      {/if}
    </div>
  </div>

  <!-- Filters -->
  <div class="filter-row">
    <div class="active-filters">
      {#each filters as f, i (i)}
        <div class="filter-chip">
          <span class="filter-chip__text">
            <span class="mono">{f.column}</span>
            <span class="filter-op">{f.operator}</span>
            {#if f.value}<span class="mono">'{f.value}'</span>{/if}
          </span>
          <button class="filter-chip__remove" aria-label="Remove filter" onclick={() => removeFilter(i)}>
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
              <path d="M2 2l6 6M8 2L2 8" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
            </svg>
          </button>
        </div>
      {/each}
    </div>

    <button class="btn-filter" onclick={() => (showFilterBuilder = !showFilterBuilder)}>
      <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
        <path d="M1 3h11M3 6.5h7M5 10h3" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
      </svg>
      Filter
      {#if filters.length > 0}<span class="filter-badge">{filters.length}</span>{/if}
    </button>

    <button class="btn-filter" onclick={() => loadRows()}>
      <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
        <path d="M11 6.5A4.5 4.5 0 1 1 6.5 2M11 2v3H8" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
      Refresh
    </button>
  </div>

  <!-- Filter builder -->
  {#if showFilterBuilder && columns.length > 0}
    <div class="filter-builder">
      <select bind:value={filterCol} class="filter-select">
        <option value="">— pick column —</option>
        {#each columns as c (c)}
          <option value={c}>{c}</option>
        {/each}
      </select>
      <select bind:value={filterOp} class="filter-select filter-select--op">
        {#each operators as op (op.value)}
          <option value={op.value}>{op.label}</option>
        {/each}
      </select>
      {#if filterOp !== "is_null" && filterOp !== "is_not_null"}
        <input
          type="text"
          bind:value={filterVal}
          class="filter-input"
          placeholder="Value…"
          onkeydown={(e) => e.key === "Enter" && addFilter()}
        />
      {/if}
      <button class="btn-apply-filter" onclick={addFilter} disabled={!filterCol}>Apply</button>
      <button class="btn-cancel-filter" onclick={() => (showFilterBuilder = false)}>Cancel</button>
    </div>
  {/if}

  <!-- Insert form -->
  {#if showInsert && !isReadOnly}
    <div class="insert-form">
      <div class="insert-form__head">
        <h3 class="insert-form__title">Insert new row</h3>
        <button class="close-btn" aria-label="Close insert form" onclick={() => { showInsert = false; insertForm = {}; }}>
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
            <path d="M2 2l10 10M12 2L2 12" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
          </svg>
        </button>
      </div>
      <div class="insert-form__fields">
        {#each columns as col (col)}
          <div class="insert-field">
            <label class="insert-field__label" for="insert-{col}">{col}</label>
            <input
              id="insert-{col}"
              type="text"
              bind:value={insertForm[col]}
              class="insert-field__input"
              placeholder="NULL"
            />
          </div>
        {/each}
      </div>
      <div class="insert-form__actions">
        <button class="btn-brand" onclick={insertRow} disabled={insertingRow}>
          {insertingRow ? "Inserting…" : "Insert row"}
        </button>
        <button class="btn-ghost-sm" onclick={() => { showInsert = false; insertForm = {}; }}>Cancel</button>
      </div>
    </div>
  {/if}

  <!-- Data grid -->
  <div class="grid-wrap">
    {#if loading}
      <div class="grid-loading">
        {#each { length: 8 } as _, i (i)}
          <div class="grid-loading__row">
            {#each { length: 5 } as _, j (j)}
              <div class="skeleton" style="width: {55 + (j + i) % 4 * 12}%; height: 12px; border-radius: 3px;"></div>
            {/each}
          </div>
        {/each}
      </div>
    {:else if rows.length === 0}
      <div class="grid-empty">
        <svg width="36" height="36" viewBox="0 0 36 36" fill="none">
          <rect x="3" y="3" width="30" height="30" rx="3" stroke="var(--border-strong)" stroke-width="1.5"/>
          <path d="M3 13h30M13 13v20" stroke="var(--border-strong)" stroke-width="1.5"/>
        </svg>
        <p>No rows match your current filters.</p>
        {#if filters.length > 0}
          <button class="btn-ghost-sm" onclick={() => { filters = []; loadRows(); }}>Clear filters</button>
        {/if}
      </div>
    {:else}
      <div class="data-grid">
        <!-- Header row -->
        <div class="grid-head">
          <!-- Checkbox col -->
          {#if pkColumn && !isReadOnly}
            <div class="grid-cell grid-cell--head grid-cell--check">
              <input
                type="checkbox"
                class="row-check"
                checked={selected.size === rows.length && rows.length > 0}
                onchange={toggleSelectAll}
              />
            </div>
          {/if}
          {#each columns as col (col)}
            <div
              class="grid-cell grid-cell--head {sortCol === col ? 'grid-cell--sorted' : ''}"
              onclick={() => toggleSort(col)}
              role="button"
              tabindex="0"
              onkeydown={(e) => e.key === "Enter" && toggleSort(col)}
            >
              <span class="col-name">
                {col}
                {#if col === pkColumn}
                  <span class="pk-tag">PK</span>
                {/if}
              </span>
              {#if sortCol === col}
                <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
                  <path d={sortDir === "asc" ? "M2 6.5l3-3 3 3" : "M2 3.5l3 3 3-3"} stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
              {/if}
            </div>
          {/each}
          {#if !isReadOnly}
            <div class="grid-cell grid-cell--head grid-cell--actions"></div>
          {/if}
        </div>

        <!-- Data rows -->
        {#each rows as row, idx (pkColumn ? getPk(row) : idx)}
          {@const pk = getPk(row)}
          {@const isLocked = pk ? pk in activeLocks : false}
          {@const isSelected = pk ? selected.has(pk) : false}
          <div
            class="grid-row {isSelected ? 'grid-row--selected' : ''} {isLocked ? 'grid-row--locked' : ''}"
          >
            {#if pkColumn && !isReadOnly}
              <div class="grid-cell grid-cell--check">
                {#if pk}
                  <input
                    type="checkbox"
                    class="row-check"
                    checked={isSelected}
                    onchange={() => pk && toggleSelect(pk)}
                  />
                {/if}
              </div>
            {/if}

            {#each columns as col (col)}
              <div class="grid-cell {isNull(row[col]) ? 'grid-cell--null' : ''}">
                {#if isNull(row[col])}
                  <span class="null-label">NULL</span>
                {:else}
                  <span class="cell-text" title={String(row[col])}>
                    {cellDisplay(row[col])}
                  </span>
                {/if}
              </div>
            {/each}

            {#if !isReadOnly}
              <div class="grid-cell grid-cell--actions">
                {#if isLocked && pk}
                  <span class="lock-indicator" title="Being edited by {activeLocks[pk]?.user_email}">
                    <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
                      <rect x="0.5" y="4.5" width="10" height="6" rx="1" stroke="var(--warning)" stroke-width="0.9"/>
                      <path d="M3 4.5v-1.5a2.5 2.5 0 0 1 5 0v1.5" stroke="var(--warning)" stroke-width="0.9" stroke-linecap="round"/>
                    </svg>
                  </span>
                {:else}
                  <button
                    class="row-action-btn"
                    onclick={() => openEdit(row)}
                    title="Edit row"
                  >
                    <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                      <path d="M8.5 1.5L10.5 3.5 3.5 10.5H1.5v-2L8.5 1.5z" stroke="currentColor" stroke-width="1"/>
                    </svg>
                  </button>
                  <button
                    class="row-action-btn row-action-btn--danger"
                    onclick={() => deleteRow(row)}
                    title="Delete row"
                  >
                    <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                      <path d="M2 2l8 8M10 2L2 10" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
                    </svg>
                  </button>
                {/if}
              </div>
            {/if}
          </div>
        {/each}
      </div>
    {/if}
  </div>

  <!-- Pagination -->
  {#if !loading && rows.length > 0}
    <div class="pagination">
      <span class="pagination__info">
        Rows {offset + 1}–{Math.min(offset + limit, total)} of {total.toLocaleString()}
      </span>
      <div class="pagination__controls">
        <button
          class="page-btn"
          onclick={() => goPage(1)}
          disabled={currentPage === 1}
        >«</button>
        <button
          class="page-btn"
          onclick={() => goPage(currentPage - 1)}
          disabled={currentPage === 1}
        >‹</button>
        <span class="page-current">{currentPage} / {totalPages}</span>
        <button
          class="page-btn"
          onclick={() => goPage(currentPage + 1)}
          disabled={currentPage >= totalPages}
        >›</button>
        <button
          class="page-btn"
          onclick={() => goPage(totalPages)}
          disabled={currentPage >= totalPages}
        >»</button>
      </div>
      <div class="pagination__limit">
        <label class="limit-label" for="limit-select">Rows per page</label>
        <select
          id="limit-select"
          bind:value={limit}
          class="limit-select"
          onchange={() => { offset = 0; loadRows(); }}
        >
          {#each [50, 100, 250, 500] as n (n)}
            <option value={n}>{n}</option>
          {/each}
        </select>
      </div>
    </div>
  {/if}
</div>

<!-- Edit Row Modal -->
{#if editingRow && editForm}
  <div class="modal-backdrop" role="presentation" tabindex="-1" onclick={() => closeEdit()} onkeydown={(e) => e.key === 'Escape' && closeEdit()}>
    <div class="modal" role="dialog" aria-modal="true" tabindex="-1" onclick={(e) => e.stopPropagation()} onkeydown={(e) => e.stopPropagation()}>
      <div class="modal-header">
        <h2 class="modal-title">Edit row</h2>
        <span class="modal-pk">{pkColumn}: {editingPk}</span>
        <button class="modal-close" aria-label="Close dialog" onclick={() => closeEdit()}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
            <path d="M3 3l10 10M13 3L3 13" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
          </svg>
        </button>
      </div>
      <div class="modal-body">
        <div class="edit-fields">
          {#each columns as col (col)}
            <div class="edit-field">
              <label class="edit-field__label" for="edit-{col}">
                {col}
                {#if col === pkColumn}<span class="pk-badge">PK</span>{/if}
              </label>
              <input
                id="edit-{col}"
                type="text"
                bind:value={editForm[col]}
                class="edit-field__input {col === pkColumn ? 'edit-field__input--pk' : ''}"
                placeholder="NULL"
                readonly={col === pkColumn}
              />
            </div>
          {/each}
        </div>
      </div>
      <div class="modal-footer">
        <button class="btn-ghost-sm" onclick={() => closeEdit()}>Cancel</button>
        <button class="btn-brand" onclick={saveEdit} disabled={savingRow}>
          {savingRow ? "Saving…" : "Save changes"}
        </button>
      </div>
    </div>
  </div>
{/if}

<!-- Bulk Delete Confirm -->
{#if confirmBulkDelete && bulkDeletePreview}
  <div class="modal-backdrop" role="presentation" tabindex="-1" onclick={() => { confirmBulkDelete = false; }} onkeydown={(e) => e.key === 'Escape' && (confirmBulkDelete = false)}>
    <div class="modal modal--sm" role="dialog" aria-modal="true" tabindex="-1" onclick={(e) => e.stopPropagation()} onkeydown={(e) => e.stopPropagation()}>
      <div class="modal-header">
        <h2 class="modal-title">Confirm bulk delete</h2>
      </div>
      <div class="modal-body">
        <div class="confirm-body">
          <div class="confirm-icon">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
              <path d="M12 2L2 20h20L12 2z" stroke="var(--error)" stroke-width="1.5" stroke-linejoin="round"/>
              <path d="M12 9v6M12 17.5v.5" stroke="var(--error)" stroke-width="1.5" stroke-linecap="round"/>
            </svg>
          </div>
          <p class="confirm-text">
            You're about to permanently delete <strong>{bulkDeletePreview.would_delete} row{bulkDeletePreview.would_delete !== 1 ? "s" : ""}</strong>. This can't be undone.
          </p>
        </div>
      </div>
      <div class="modal-footer">
        <button class="btn-ghost-sm" onclick={() => { confirmBulkDelete = false; bulkDeletePreview = null; }}>Cancel</button>
        <button class="btn-danger" onclick={executeBulkDelete} disabled={bulkDeleting}>
          {bulkDeleting ? "Deleting…" : `Delete ${bulkDeletePreview.would_delete} rows`}
        </button>
      </div>
    </div>
  </div>
{/if}

<style>
  .editor-page {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    gap: 0;
  }

  /* Header */
  .editor-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.875rem 1.25rem;
    border-bottom: 1px solid var(--border);
    background: var(--surface);
    flex-wrap: wrap;
    flex-shrink: 0;
  }

  .editor-header__left {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    min-width: 0;
  }

  .back-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border-radius: var(--radius-sm);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    color: var(--text-muted);
    text-decoration: none;
    flex-shrink: 0;
    transition: color 0.15s, background 0.15s;
  }
  .back-btn:hover { color: var(--text-primary); background: var(--surface); }

  .editor-title-group {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .editor-title {
    font-family: var(--font-mono);
    font-size: 1rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
    letter-spacing: -0.02em;
  }

  .editor-count {
    font-size: 0.75rem;
    font-family: var(--font-mono);
    color: var(--text-muted);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    padding: 1px 7px;
    border-radius: 999px;
  }

  .ro-chip {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    font-size: 0.5625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--warning);
    background: var(--warning-subtle);
    border: 1px solid var(--warning-border);
    padding: 2px 6px;
    border-radius: 999px;
  }

  .editor-header__actions {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
    flex-shrink: 0;
  }

  .btn-action {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 0.375rem 0.75rem;
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-secondary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    text-decoration: none;
    cursor: pointer;
    font-family: var(--font-sans);
    white-space: nowrap;
    transition: all 0.15s;
  }
  .btn-action:hover { border-color: var(--border-strong); color: var(--text-primary); }

  .btn-add {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 0.375rem 0.875rem;
    font-size: 0.8125rem;
    font-weight: 600;
    color: #fff;
    background: var(--brand);
    border: none;
    border-radius: var(--radius-md);
    cursor: pointer;
    font-family: var(--font-sans);
    white-space: nowrap;
    transition: background 0.15s;
  }
  .btn-add:hover { background: var(--brand-hover); }

  .btn-bulk-delete {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 0.375rem 0.875rem;
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--error);
    background: var(--error-subtle);
    border: 1px solid var(--error-border);
    border-radius: var(--radius-md);
    cursor: pointer;
    font-family: var(--font-sans);
    transition: all 0.15s;
  }
  .btn-bulk-delete:hover { background: color-mix(in oklab, var(--error) 15%, transparent); }
  .btn-bulk-delete:disabled { opacity: 0.5; cursor: not-allowed; }

  .btn-undo {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 0.375rem 0.875rem;
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--info);
    background: var(--info-subtle);
    border: 1px solid var(--info-border);
    border-radius: var(--radius-md);
    cursor: pointer;
    font-family: var(--font-sans);
    animation: pulse-glow 2s ease-in-out infinite;
    transition: all 0.15s;
  }
  .btn-undo:hover { background: color-mix(in oklab, var(--info) 15%, transparent); }

  @keyframes pulse-glow {
    0%, 100% { box-shadow: 0 0 0 0 color-mix(in oklab, var(--info) 30%, transparent); }
    50% { box-shadow: 0 0 0 4px color-mix(in oklab, var(--info) 0%, transparent); }
  }

  /* Filter row */
  .filter-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.5rem 1.25rem;
    border-bottom: 1px solid var(--border);
    background: var(--surface-subtle);
    flex-wrap: wrap;
    flex-shrink: 0;
    min-height: 44px;
  }

  .active-filters {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
    flex: 1;
  }

  .filter-chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 2px 8px;
    background: var(--brand-subtle);
    border: 1px solid var(--brand-border);
    border-radius: 999px;
    font-size: 0.75rem;
    color: var(--brand);
  }

  .filter-chip__text { display: flex; align-items: center; gap: 4px; }
  .mono { font-family: var(--font-mono); font-size: 0.75rem; }
  .filter-op { font-weight: 600; color: var(--text-muted); }

  .filter-chip__remove {
    background: none;
    border: none;
    cursor: pointer;
    color: var(--brand);
    display: flex;
    padding: 1px;
    opacity: 0.7;
    transition: opacity 0.12s;
  }
  .filter-chip__remove:hover { opacity: 1; }

  .btn-filter {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 0.25rem 0.625rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--text-secondary);
    cursor: pointer;
    font-family: var(--font-sans);
    white-space: nowrap;
    transition: all 0.12s;
    position: relative;
  }
  .btn-filter:hover { border-color: var(--border-strong); color: var(--text-primary); }

  .filter-badge {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 16px;
    height: 16px;
    background: var(--brand);
    color: #fff;
    font-size: 0.5625rem;
    font-weight: 700;
    border-radius: 50%;
  }

  /* Filter builder */
  .filter-builder {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.625rem 1.25rem;
    background: color-mix(in oklab, var(--brand) 4%, var(--surface));
    border-bottom: 1px solid var(--brand-border);
    flex-wrap: wrap;
    flex-shrink: 0;
  }

  .filter-select {
    padding: 0.3125rem 0.625rem;
    font-family: var(--font-sans);
    font-size: 0.8125rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    outline: none;
    cursor: pointer;
  }
  .filter-select:focus { border-color: var(--brand); }
  .filter-select--op { min-width: 90px; }

  .filter-input {
    padding: 0.3125rem 0.625rem;
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    outline: none;
    flex: 1;
    min-width: 120px;
    transition: border-color 0.15s;
  }
  .filter-input:focus { border-color: var(--brand); }

  .btn-apply-filter {
    padding: 0.3125rem 0.875rem;
    background: var(--brand);
    color: #fff;
    border: none;
    border-radius: var(--radius-sm);
    font-size: 0.8125rem;
    font-weight: 600;
    cursor: pointer;
    font-family: var(--font-sans);
  }
  .btn-apply-filter:disabled { opacity: 0.5; cursor: not-allowed; }

  .btn-cancel-filter {
    padding: 0.3125rem 0.75rem;
    background: none;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    font-size: 0.8125rem;
    color: var(--text-secondary);
    cursor: pointer;
    font-family: var(--font-sans);
  }

  /* Insert form */
  .insert-form {
    padding: 1rem 1.25rem;
    background: var(--surface-subtle);
    border-bottom: 1px solid var(--border);
    flex-shrink: 0;
  }

  .insert-form__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 0.875rem;
  }

  .insert-form__title {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
  }

  .close-btn {
    width: 24px;
    height: 24px;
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
  .close-btn:hover { color: var(--text-primary); background: var(--surface); }

  .insert-form__fields {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
    gap: 0.625rem;
    margin-bottom: 0.875rem;
  }

  .insert-field { display: flex; flex-direction: column; gap: 3px; }

  .insert-field__label {
    font-size: 0.6875rem;
    font-weight: 500;
    color: var(--text-muted);
    font-family: var(--font-mono);
  }

  .insert-field__input {
    padding: 0.375rem 0.625rem;
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    outline: none;
    transition: border-color 0.15s;
  }
  .insert-field__input:focus { border-color: var(--brand); }
  .insert-field__input::placeholder { color: var(--text-muted); font-style: italic; }

  .insert-form__actions { display: flex; gap: 0.5rem; }

  /* Grid */
  .grid-wrap {
    flex: 1;
    overflow: auto;
    min-height: 0;
  }

  .grid-loading {
    display: flex;
    flex-direction: column;
    gap: 0;
    padding: 1rem 1.25rem;
  }

  .grid-loading__row {
    display: flex;
    gap: 1.5rem;
    padding: 0.75rem 0;
    border-bottom: 1px solid var(--border);
  }

  .skeleton {
    background: linear-gradient(90deg, var(--surface-subtle) 25%, var(--border) 50%, var(--surface-subtle) 75%);
    background-size: 200% 100%;
    animation: shimmer 1.5s ease-in-out infinite;
  }
  @keyframes shimmer { 0% { background-position: 200% 0; } 100% { background-position: -200% 0; } }

  .grid-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.75rem;
    padding: 4rem 2rem;
    text-align: center;
    color: var(--text-muted);
    font-size: 0.875rem;
  }
  .grid-empty p { margin: 0; }

  .data-grid {
    display: table;
    width: 100%;
    border-collapse: collapse;
    font-size: 0.8125rem;
  }

  .grid-head {
    display: table-row;
    position: sticky;
    top: 0;
    z-index: 5;
    background: var(--surface-subtle);
  }

  .grid-row {
    display: table-row;
    transition: background 0.1s;
  }
  .grid-row:hover { background: var(--surface-subtle); }
  .grid-row--selected { background: var(--brand-subtle) !important; }
  .grid-row--locked { background: color-mix(in oklab, var(--warning) 5%, transparent) !important; }

  .grid-cell {
    display: table-cell;
    padding: 0.4375rem 0.875rem;
    border-bottom: 1px solid var(--border);
    vertical-align: middle;
    max-width: 240px;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    color: var(--text-primary);
    font-family: var(--font-mono);
    font-size: 0.75rem;
  }

  .grid-cell--head {
    font-family: var(--font-sans);
    font-size: 0.6875rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--text-muted);
    background: var(--surface-subtle);
    border-bottom: 2px solid var(--border-strong);
    cursor: pointer;
    user-select: none;
    white-space: nowrap;
  }
  .grid-cell--head:hover { background: color-mix(in oklab, var(--border) 60%, var(--surface-subtle)); color: var(--text-secondary); }
  .grid-cell--sorted { color: var(--brand) !important; }

  .grid-cell--check {
    width: 36px;
    padding: 0.4375rem 0.625rem;
    text-align: center;
    cursor: default;
  }
  .grid-cell--check.grid-cell--head { cursor: default; }
  .grid-cell--check.grid-cell--head:hover { background: var(--surface-subtle); }

  .grid-cell--null { color: var(--text-muted); }
  .null-label { font-style: italic; opacity: 0.5; }

  .grid-cell--actions {
    width: 60px;
    text-align: right;
    padding: 0.25rem 0.5rem;
  }
  .grid-cell--actions.grid-cell--head { cursor: default; }
  .grid-cell--actions.grid-cell--head:hover { background: var(--surface-subtle); }

  .col-name {
    display: flex;
    align-items: center;
    gap: 5px;
    font-family: var(--font-sans);
  }

  .pk-tag {
    font-size: 0.5rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    color: var(--warning);
    background: var(--warning-subtle);
    border: 1px solid var(--warning-border);
    padding: 0 4px;
    border-radius: 2px;
  }

  .cell-text {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .row-check {
    cursor: pointer;
    accent-color: var(--brand);
  }

  /* Row action buttons */
  .row-action-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    border-radius: 5px;
    background: none;
    border: none;
    color: var(--text-muted);
    cursor: pointer;
    opacity: 0;
    transition: opacity 0.1s, color 0.1s, background 0.1s;
    flex-shrink: 0;
  }

  .grid-row:hover .row-action-btn { opacity: 1; }

  .row-action-btn:hover { color: var(--text-primary); background: var(--surface); }
  .row-action-btn--danger:hover { color: var(--error); background: var(--error-subtle); }

  .lock-indicator {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--warning);
  }

  /* Pagination */
  .pagination {
    display: flex;
    align-items: center;
    gap: 1rem;
    padding: 0.625rem 1.25rem;
    border-top: 1px solid var(--border);
    background: var(--surface);
    flex-shrink: 0;
    flex-wrap: wrap;
  }

  .pagination__info {
    font-size: 0.8125rem;
    color: var(--text-muted);
    font-family: var(--font-mono);
  }

  .pagination__controls {
    display: flex;
    align-items: center;
    gap: 4px;
    margin: 0 auto;
  }

  .page-btn {
    width: 28px;
    height: 28px;
    border-radius: var(--radius-sm);
    background: var(--surface);
    border: 1px solid var(--border);
    color: var(--text-secondary);
    cursor: pointer;
    font-size: 0.8125rem;
    display: flex;
    align-items: center;
    justify-content: center;
    transition: all 0.12s;
    font-family: var(--font-sans);
  }
  .page-btn:hover:not(:disabled) { border-color: var(--border-strong); color: var(--text-primary); }
  .page-btn:disabled { opacity: 0.4; cursor: not-allowed; }

  .page-current {
    font-size: 0.75rem;
    font-family: var(--font-mono);
    color: var(--text-muted);
    padding: 0 0.5rem;
    white-space: nowrap;
  }

  .pagination__limit {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .limit-label {
    font-size: 0.75rem;
    color: var(--text-muted);
    white-space: nowrap;
  }

  .limit-select {
    padding: 0.25rem 0.5rem;
    font-size: 0.75rem;
    font-family: var(--font-mono);
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    outline: none;
    cursor: pointer;
  }

  /* Modal */
  .modal-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.45);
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
    max-width: 560px;
    max-height: calc(100vh - 3rem);
    overflow: hidden;
    display: flex;
    flex-direction: column;
    box-shadow: var(--shadow-xl);
    animation: scale-in 0.18s ease both;
  }

  .modal--sm { max-width: 420px; }

  @keyframes scale-in {
    from { transform: scale(0.96); opacity: 0; }
    to { transform: scale(1); opacity: 1; }
  }

  .modal-header {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 1rem 1.25rem;
    border-bottom: 1px solid var(--border);
    flex-shrink: 0;
  }

  .modal-title {
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
    flex: 1;
  }

  .modal-pk {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--text-muted);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    padding: 1px 7px;
    border-radius: 4px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 160px;
  }

  .modal-close {
    width: 28px;
    height: 28px;
    border-radius: var(--radius-sm);
    background: none;
    border: none;
    cursor: pointer;
    color: var(--text-muted);
    display: flex;
    align-items: center;
    justify-content: center;
    transition: color 0.12s, background 0.12s;
    flex-shrink: 0;
  }
  .modal-close:hover { color: var(--text-primary); background: var(--surface-subtle); }

  .modal-body {
    flex: 1;
    overflow-y: auto;
    padding: 1.25rem;
  }

  .modal-footer {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 0.5rem;
    padding: 0.875rem 1.25rem;
    border-top: 1px solid var(--border);
    background: var(--surface-subtle);
    flex-shrink: 0;
  }

  /* Edit fields */
  .edit-fields {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
    gap: 0.875rem;
  }

  .edit-field { display: flex; flex-direction: column; gap: 4px; }

  .edit-field__label {
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--text-secondary);
    font-family: var(--font-mono);
    display: flex;
    align-items: center;
    gap: 5px;
  }

  .pk-badge {
    font-size: 0.5625rem;
    font-weight: 700;
    color: var(--warning);
    background: var(--warning-subtle);
    border: 1px solid var(--warning-border);
    padding: 1px 4px;
    border-radius: 2px;
  }

  .edit-field__input {
    padding: 0.4375rem 0.625rem;
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    outline: none;
    transition: border-color 0.15s;
  }
  .edit-field__input:focus { border-color: var(--brand); }
  .edit-field__input--pk { background: var(--surface-subtle); color: var(--text-muted); cursor: not-allowed; }
  .edit-field__input::placeholder { color: var(--text-muted); font-style: italic; }

  /* Confirm */
  .confirm-body {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 1rem;
    text-align: center;
    padding: 1rem 0;
  }

  .confirm-icon { opacity: 0.8; }

  .confirm-text {
    font-size: 0.9375rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.6;
  }
  .confirm-text strong { color: var(--text-primary); }

  /* Buttons */
  .btn-brand {
    padding: 0.4375rem 1.125rem;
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

  .btn-danger {
    padding: 0.4375rem 1.125rem;
    background: var(--error);
    color: #fff;
    border: none;
    border-radius: var(--radius-md);
    font-size: 0.875rem;
    font-weight: 600;
    cursor: pointer;
    font-family: var(--font-sans);
    transition: opacity 0.15s;
  }
  .btn-danger:disabled { opacity: 0.6; cursor: not-allowed; }

  @media (max-width: 768px) {
    .editor-header { padding: 0.75rem 1rem; }
    .filter-row { padding: 0.5rem 1rem; }
    .filter-builder { padding: 0.625rem 1rem; }
    .insert-form { padding: 1rem; }
    .pagination { padding: 0.5rem 1rem; flex-direction: column; align-items: flex-start; }
    .pagination__controls { margin: 0; }
    .modal { max-width: calc(100% - 2rem); }
    .edit-fields { grid-template-columns: 1fr; }
  }
</style>