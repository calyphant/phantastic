<!-- src/lib/components/DataTab.svelte -->
<script lang="ts">
  import { onMount, onDestroy } from "svelte";
  import { SvelteSet } from "svelte/reactivity";
  import { goto } from "$app/navigation";
  import {
    createCalyphantApi,
    schemaEpochFieldsFromResponse,
    staleSchemaResponseFromFailure,
  } from "$lib/api";
  import PendingChangeBanners from "$lib/components/PendingChangeBanners.svelte";
  import SchemaChangeStatePanel from "$lib/components/SchemaChangeStatePanel.svelte";
  import { toast } from "$lib/stores/toast.svelte";
  import { workspaceScopedStatusMessage } from "$lib/utils/workspace-api-errors";
  import type {
    ApiFailure,
    PendingSchemaChange,
    RowLockHolder,
    RowWriteEpochFields,
    SchemaEpochsResponse,
    TableFilterOperator,
    VisualMigrationContractResponse,
  } from "$lib/api";

  interface Props {
    connId: string;
    tableName: string;
    slug: string;
    isReadOnly: boolean;
  }

  let { connId, tableName, slug, isReadOnly }: Props = $props();

  const api = createCalyphantApi({ baseUrl: "/api/v1" });

  // ── Row data ──
  type Row = Record<string, unknown>;

  let rows = $state<Row[]>([]);
  let columns = $state<string[]>([]);
  let total = $state(0);
  let loading = $state(true);
  let pkColumn = $state<string | null>(null);
  let schemaEpochs = $state<SchemaEpochsResponse | null>(null);
  let staleSchemaState = $state<VisualMigrationContractResponse | null>(null);
  let pendingChanges = $state<PendingSchemaChange[]>([]);

  // ── Pagination ──
  let limit = $state(100);
  let offset = $state(0);

  // ── Filters (sent to backend) ──
  interface ActiveFilter {
    column: string;
    operator: TableFilterOperator;
    value: string;
  }
  let filters = $state<ActiveFilter[]>([]);
  let showFilterBuilder = $state(false);
  let filterCol = $state("");
  let filterOp = $state<TableFilterOperator>("eq");
  let filterVal = $state("");

  // ── CLIENT-SIDE state ──
  let clientSearch = $state("");
  let clientSortCol = $state<string | null>(null);
  let clientSortDir = $state<"asc" | "desc">("asc");
  let hiddenColumns = new SvelteSet<string>();
  let columnWidths = $state<Record<string, number>>({});
  let columnOrder = $state<string[]>([]);
  let pinnedColumns = new SvelteSet<string>();

  // Resizing
  let resizingCol = $state<string | null>(null);
  let resizeStartX = $state(0);
  let resizeStartW = $state(0);

  // ── Sort (backend) ──
  let backendSortCol = $state<string | null>(null);
  let backendSortDir = $state<"asc" | "desc">("asc");

  // ── Row editing ──
  let editingRow = $state<Row | null>(null);
  let editingPk = $state<string | null>(null);
  let editForm = $state<Row>({});
  let savingRow = $state(false);
  let lockRenewTimer: ReturnType<typeof setInterval> | null = null;

  // Inline cell editing
  let inlineEditCell = $state<{ rowIdx: number; col: string } | null>(null);
  let inlineEditValue = $state<string>("");
  let inlineEditEl = $state<HTMLInputElement | undefined>(undefined);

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

  // ── Undo ──
  let lastUndoTarget = $state<{ pk: string; label: string } | null>(null);
  let undoTimeout: ReturnType<typeof setTimeout> | null = null;

  // ── Column header context menu ──
  let colMenu = $state<{ col: string; x: number; y: number } | null>(null);

  // ── Row context menu ──
  let rowMenu = $state<{ row: Row; x: number; y: number; col?: string; value?: unknown } | null>(
    null
  );

  // ── UI refs ──
  let gridEl = $state<HTMLDivElement | undefined>(undefined);
  let tableEl = $state<HTMLDivElement | undefined>(undefined);

  // ── Computed: visible columns in order ──
  const visibleColumns = $derived(() => {
    const base = columnOrder.length ? columnOrder : columns;
    return base
      .filter((c) => !hiddenColumns.has(c))
      .sort((a, b) => Number(pinnedColumns.has(b)) - Number(pinnedColumns.has(a)));
  });

  // ── CLIENT-SIDE filtered + sorted rows ──
  const processedRows = $derived(() => {
    let result = [...rows];
    if (clientSearch.trim()) {
      const q = clientSearch.toLowerCase();
      result = result.filter((row) =>
        Object.values(row).some((v) =>
          String(v ?? "")
            .toLowerCase()
            .includes(q)
        )
      );
    }
    if (clientSortCol) {
      const col = clientSortCol;
      const dir = clientSortDir;
      result = result.sort((a, b) => {
        const av = a[col];
        const bv = b[col];
        if (av === null || av === undefined) return dir === "asc" ? 1 : -1;
        if (bv === null || bv === undefined) return dir === "asc" ? -1 : 1;
        const an = Number(av),
          bn = Number(bv);
        if (!isNaN(an) && !isNaN(bn)) return dir === "asc" ? an - bn : bn - an;
        const as = String(av).toLowerCase(),
          bs = String(bv).toLowerCase();
        return dir === "asc" ? as.localeCompare(bs) : bs.localeCompare(as);
      });
    }
    return result;
  });

  const filteredCount = $derived(processedRows().length);
  const isFiltered = $derived(clientSearch.trim() !== "" || clientSortCol !== null);

  function showScopedError(
    status: number | undefined,
    fallbackTitle: string,
    fallbackMessage?: string
  ) {
    const scoped = workspaceScopedStatusMessage(status);
    if (scoped) toast.error(scoped.title, scoped.message);
    else toast.error(fallbackTitle, fallbackMessage);
  }

  async function loadPk() {
    try {
      const r = await api.engine.tables.primaryKey(connId, tableName);
      if (r.ok) pkColumn = r.data.pk_column;
    } catch {
      /* silent */
    }
  }

  async function loadPendingChanges() {
    if (!connId || !tableName) return;
    const result = await api.engine.schema.pendingChanges(connId, {
      schema_name: "public",
      table_name: tableName,
    });
    if (result.ok) pendingChanges = result.data.pending_schema_changes ?? [];
  }

  async function loadSchemaEpochs() {
    if (!connId || !tableName) return;
    const result = await api.engine.schema.schemaEpochs(connId, {
      schema_name: "public",
      table_name: tableName,
      object_type: "table",
      object_name: tableName,
    });
    if (result.ok) schemaEpochs = result.data;
  }

  function currentEpochFields(): RowWriteEpochFields {
    return schemaEpochFieldsFromResponse(schemaEpochs, tableName, "public");
  }

  async function refreshAfterStaleSchema() {
    staleSchemaState = null;
    await Promise.all([loadSchemaEpochs(), loadPendingChanges(), loadRows(true)]);
  }

  function handleWriteFailure(result: ApiFailure, title: string, fallbackMessage?: string) {
    const stale = staleSchemaResponseFromFailure(result);
    if (stale) {
      staleSchemaState = stale;
      toast.warning("Schema changed", stale.message ?? "Refresh this table before continuing.");
      return;
    }
    showScopedError(result.meta.status, title, fallbackMessage ?? result.error.error ?? "");
  }

  async function loadRows(silent = false) {
    if (!silent) loading = true;
    if (!silent) staleSchemaState = null;
    try {
      const sortArg = backendSortCol ? [{ column: backendSortCol, direction: backendSortDir }] : [];
      const filterArg = filters.map((f) => ({
        column: f.column,
        operator: f.operator,
        value: f.value,
      }));
      const result = await api.engine.tables.queryRows(connId, tableName, {
        filters: filterArg,
        sort: sortArg,
        limit,
        offset,
      });
      if (result.ok) {
        rows = result.data.rows;
        if (!columns.length || result.data.columns.length !== columns.length) {
          columns = result.data.columns;
          columnOrder = [...result.data.columns];
        }
        total = result.data.total;
      } else {
        showScopedError(result.meta.status, "Couldn't load rows", result.error.error ?? "");
      }
      if (result.ok) await Promise.all([loadSchemaEpochs(), loadPendingChanges()]);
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

  function toggleClientSort(col: string) {
    if (clientSortCol === col) {
      if (clientSortDir === "asc") clientSortDir = "desc";
      else {
        clientSortCol = null;
        clientSortDir = "asc";
      }
    } else {
      clientSortCol = col;
      clientSortDir = "asc";
    }
    colMenu = null;
  }

  function toggleColumnVisibility(col: string) {
    if (hiddenColumns.has(col)) hiddenColumns.delete(col);
    else hiddenColumns.add(col);
    if (hiddenColumns.has(col) && pinnedColumns.has(col)) pinnedColumns.delete(col);
    colMenu = null;
  }

  function togglePinnedColumn(col: string) {
    if (pinnedColumns.has(col)) pinnedColumns.delete(col);
    else pinnedColumns.add(col);
    colMenu = null;
  }

  let dragCol = $state<string | null>(null);
  let dragOverCol = $state<string | null>(null);

  function onColDragStart(col: string) {
    dragCol = col;
  }
  function onColDragOver(col: string, e: DragEvent) {
    e.preventDefault();
    dragOverCol = col;
  }
  function onColDrop(targetCol: string) {
    if (!dragCol || dragCol === targetCol) {
      dragCol = null;
      dragOverCol = null;
      return;
    }
    const order = columnOrder.length ? [...columnOrder] : [...columns];
    const fromIdx = order.indexOf(dragCol);
    const toIdx = order.indexOf(targetCol);
    if (fromIdx === -1 || toIdx === -1) {
      dragCol = null;
      dragOverCol = null;
      return;
    }
    order.splice(fromIdx, 1);
    order.splice(toIdx, 0, dragCol);
    columnOrder = order;
    dragCol = null;
    dragOverCol = null;
  }
  function onColDragEnd() {
    dragCol = null;
    dragOverCol = null;
  }

  function startResize(col: string, e: MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    resizingCol = col;
    resizeStartX = e.clientX;
    resizeStartW = columnWidths[col] ?? 160;
    const onMove = (ev: MouseEvent) => {
      if (!resizingCol) return;
      columnWidths = {
        ...columnWidths,
        [resizingCol]: Math.max(60, resizeStartW + (ev.clientX - resizeStartX)),
      };
    };
    const onUp = () => {
      resizingCol = null;
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }

  function startInlineEdit(rowIdx: number, col: string, row: Row) {
    if (isReadOnly) return;
    if (col === pkColumn) return;
    const pk = getPk(row);
    if (!pk) return;
    inlineEditCell = { rowIdx, col };
    inlineEditValue = row[col] != null ? String(row[col]) : "";
    setTimeout(() => inlineEditEl?.focus(), 0);
  }

  async function commitInlineEdit(row: Row) {
    if (!inlineEditCell) return;
    const { col } = inlineEditCell;
    const pk = getPk(row);
    if (!pk || !pkColumn) {
      inlineEditCell = null;
      return;
    }
    const oldVal = row[col];
    const newVal = inlineEditValue === "" ? null : inlineEditValue;
    if (String(oldVal ?? "") === String(newVal ?? "")) {
      inlineEditCell = null;
      return;
    }
    const idx = rows.findIndex((r) => getPk(r) === pk);
    if (idx !== -1) rows = rows.map((r, i) => (i === idx ? { ...r, [col]: newVal } : r));
    inlineEditCell = null;
    const result = await api.engine.tables.updateRow(connId, tableName, pk, {
      data: { [col]: newVal },
      row_version: row,
      ...currentEpochFields(),
    });
    if (!result.ok) {
      if (idx !== -1) rows = rows.map((r, i) => (i === idx ? { ...r, [col]: oldVal } : r));
      handleWriteFailure(result, "Cell update failed", result.error.error ?? "");
    } else {
      lastUndoTarget = { pk, label: `Undo edit to ${col}` };
      startUndoTimer();
    }
  }

  function cancelInlineEdit() {
    inlineEditCell = null;
  }

  function openColMenu(col: string, e: MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    colMenu = { col, x: e.clientX, y: e.clientY };
    rowMenu = null;
  }
  function openRowMenu(row: Row, e: MouseEvent, col?: string, value?: unknown) {
    e.preventDefault();
    rowMenu = { row, x: e.clientX, y: e.clientY, col, value };
    colMenu = null;
  }
  function closeMenus() {
    colMenu = null;
    rowMenu = null;
  }

  async function openEdit(row: Row) {
    if (isReadOnly) return;
    const pk = getPk(row);
    if (!pk || !pkColumn) {
      toast.warning("No primary key — can't edit this row.");
      return;
    }
    const lockResult = await api.engine.tables.claimLock(connId, tableName, pk);
    if (!lockResult.ok) {
      showScopedError(
        lockResult.meta.status,
        "Couldn't claim edit lock.",
        lockResult.error.error ?? ""
      );
      return;
    }
    if (lockResult.data.conflict) {
      toast.error(`Being edited by ${lockResult.data.holder.user_email}`, "Try again in a moment.");
      return;
    }
    editingRow = { ...row };
    editingPk = pk;
    editForm = { ...row };
    lockRenewTimer = setInterval(async () => {
      if (editingPk) await api.engine.tables.renewLock(connId, tableName, editingPk);
    }, 15_000);
  }

  async function saveEdit() {
    if (!editingPk || !pkColumn) return;
    savingRow = true;
    try {
      const result = await api.engine.tables.updateRow(connId, tableName, editingPk, {
        data: editForm,
        row_version: editingRow ?? {},
        ...currentEpochFields(),
      });
      if (result.ok) {
        toast.success("Row updated");
        lastUndoTarget = { pk: editingPk, label: `Undo edit to row ${editingPk.slice(0, 8)}…` };
        startUndoTimer();
        await closeEdit(true);
        await loadRows(true);
      } else if (staleSchemaResponseFromFailure(result)) {
        handleWriteFailure(result, "Save failed", result.error.error ?? "");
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
    if (!skipRelease && editingPk)
      await api.engine.tables.releaseLock(connId, tableName, editingPk).catch(() => {});
    if (lockRenewTimer) {
      clearInterval(lockRenewTimer);
      lockRenewTimer = null;
    }
    editingRow = null;
    editingPk = null;
    editForm = {};
  }

  async function insertRow() {
    insertingRow = true;
    try {
      const result = await api.engine.tables.insertRow(
        connId,
        tableName,
        insertForm,
        { schema_name: "public" },
        currentEpochFields()
      );
      if (result.ok) {
        toast.success("Row added");
        showInsert = false;
        insertForm = {};
        await loadRows(true);
      } else handleWriteFailure(result, "Insert failed", result.error.error ?? "");
    } catch {
      toast.error("Network error");
    } finally {
      insertingRow = false;
    }
  }

  async function deleteRow(row: Row) {
    const pk = getPk(row);
    if (!pk) return;
    rowMenu = null;
    try {
      const r1 = await api.engine.tables.deleteRow(connId, tableName, pk, { confirmed: true });
      if (r1.ok) {
        toast.success("Row deleted");
        await loadRows(true);
      } else if (r1.meta.status === 409) {
        if (confirm("This row is referenced by other records. Delete with cascade?")) {
          const r2 = await api.engine.tables.deleteRow(connId, tableName, pk, {
            confirmed: true,
            cascade: true,
          });
          if (r2.ok) toast.success("Row deleted (cascade)");
          else showScopedError(r2.meta.status, "Delete failed", r2.error.error ?? "");
          await loadRows(true);
        }
      } else showScopedError(r1.meta.status, "Delete failed", r1.error.error ?? "");
    } catch {
      toast.error("Network error");
    }
  }

  async function previewBulkDelete() {
    if (!pkColumn || selected.size === 0) return;
    const r = await api.engine.tables.bulkDelete(connId, tableName, {
      pk_column: pkColumn,
      pk_values: [...selected],
      confirmed: false,
    });
    if (r.ok && "would_delete" in r.data) {
      bulkDeletePreview = { would_delete: r.data.would_delete, sample_pks: r.data.sample_pks };
      confirmBulkDelete = true;
    } else showScopedError(r.meta.status, "Couldn't preview delete");
  }

  async function executeBulkDelete() {
    if (!pkColumn) return;
    bulkDeleting = true;
    try {
      const r = await api.engine.tables.bulkDelete(connId, tableName, {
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
      } else showScopedError(r.meta.status, "Bulk delete failed");
    } catch {
      toast.error("Network error");
    } finally {
      bulkDeleting = false;
    }
  }

  function startUndoTimer() {
    if (undoTimeout) clearTimeout(undoTimeout);
    undoTimeout = setTimeout(() => {
      lastUndoTarget = null;
    }, 8000);
  }

  async function undoLastEdit() {
    if (!lastUndoTarget || !pkColumn) return;
    try {
      const r = await api.engine.tables.undoRow(connId, tableName, lastUndoTarget.pk);
      if (r.ok) {
        toast.success("Undo successful");
        lastUndoTarget = null;
        await loadRows(true);
      } else showScopedError(r.meta.status, "Couldn't undo", r.error.error ?? "");
    } catch {
      toast.error("Network error");
    }
  }

  function addFilter() {
    if (!filterCol) return;
    filters = [...filters, { column: filterCol, operator: filterOp, value: filterVal }];
    filterCol = "";
    filterVal = "";
    showFilterBuilder = false;
    offset = 0;
    loadRows();
  }

  function removeFilter(i: number) {
    filters = filters.filter((_, idx) => idx !== i);
    offset = 0;
    loadRows();
  }

  function toggleSelectAll() {
    if (!pkColumn) return;
    const pks = processedRows()
      .map((r) => getPk(r))
      .filter(Boolean) as string[];
    if (selected.size === pks.length && pks.every((pk) => selected.has(pk))) selected.clear();
    else {
      selected.clear();
      pks.forEach((pk) => selected.add(pk));
    }
  }

  function toggleSelect(pk: string, e: MouseEvent) {
    e.stopPropagation();
    if (selected.has(pk)) selected.delete(pk);
    else selected.add(pk);
  }

  function copyCellValue(val: unknown) {
    const text = val == null ? "NULL" : typeof val === "object" ? JSON.stringify(val) : String(val);
    navigator.clipboard?.writeText(text);
    rowMenu = null;
    toast.success("Copied");
  }

  function copyRowAsJson(row: Row) {
    navigator.clipboard?.writeText(JSON.stringify(row, null, 2));
    toast.success("Row copied as JSON");
    rowMenu = null;
  }

  function cellDisplay(val: unknown): string {
    if (val === null || val === undefined) return "";
    if (typeof val === "object") return JSON.stringify(val);
    return String(val);
  }

  function isNull(val: unknown): boolean {
    return val === null || val === undefined;
  }
  function getColWidth(col: string): number {
    return columnWidths[col] ?? 160;
  }
  function fieldId(prefix: string, col: string): string {
    return `${prefix}-${col.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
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

  function navigateToTableAction(action: "import" | "export") {
    goto(`/w/${slug}/connections/${connId}/tables/${tableName}/${action}`);
  }

  function onInlineKeydown(e: KeyboardEvent, row: Row) {
    if (e.key === "Enter") commitInlineEdit(row);
    else if (e.key === "Escape") cancelInlineEdit();
    else if (e.key === "Tab") {
      e.preventDefault();
      commitInlineEdit(row);
      if (inlineEditCell) {
        const { rowIdx, col } = inlineEditCell;
        const vis = visibleColumns();
        const colIdx = vis.indexOf(col);
        if (colIdx < vis.length - 1)
          startInlineEdit(rowIdx, vis[colIdx + 1], processedRows()[rowIdx]);
      }
    }
  }

  // Expose current toolbar state for parent to read
  export function toolbarState() {
    return {
      clientSearch,
      filters,
      selected: selected.size,
      lastUndoTarget,
      hiddenColumns: hiddenColumns.size,
      showInsert,
    };
  }

  // Expose toolbar actions for parent to call
  export function openInsert() {
    showInsert = !showInsert;
    if (showInsert)
      columns.forEach((c) => {
        insertForm[c] = "";
      });
  }

  export function openFilterBuilder() {
    showFilterBuilder = !showFilterBuilder;
  }
  export function clearSearch() {
    clientSearch = "";
  }
  export function triggerUndo() {
    undoLastEdit();
  }
  export function triggerBulkDelete() {
    previewBulkDelete();
  }

  function shouldRefreshEpochState(event: Event): boolean {
    if (!(event instanceof CustomEvent)) return true;
    const eventName = event.detail?.event;
    return (
      eventName === "schema_changed" ||
      eventName === "table_schema_epoch_changed" ||
      eventName === "migration_applied" ||
      event.detail?.status === "applied"
    );
  }

  function handleEpochRefreshEvent(event: Event) {
    if (!shouldRefreshEpochState(event)) return;
    Promise.all([loadSchemaEpochs(), loadPendingChanges()]);
  }

  function handleOnline() {
    Promise.all([loadSchemaEpochs(), loadPendingChanges()]);
  }

  onMount(async () => {
    await Promise.all([loadPk(), loadSchemaEpochs(), loadPendingChanges()]);
    await loadRows();
    window.addEventListener("online", handleOnline);
    window.addEventListener("calyphant:connection-restored", handleEpochRefreshEvent);
    window.addEventListener("calyphant:migration_lifecycle", handleEpochRefreshEvent);
    window.addEventListener("calyphant:schema_changed", handleEpochRefreshEvent);
    window.addEventListener("calyphant:table_schema_epoch_changed", handleEpochRefreshEvent);
  });

  onDestroy(() => {
    window.removeEventListener("online", handleOnline);
    window.removeEventListener("calyphant:connection-restored", handleEpochRefreshEvent);
    window.removeEventListener("calyphant:migration_lifecycle", handleEpochRefreshEvent);
    window.removeEventListener("calyphant:schema_changed", handleEpochRefreshEvent);
    window.removeEventListener("calyphant:table_schema_epoch_changed", handleEpochRefreshEvent);
    if (lockRenewTimer) clearInterval(lockRenewTimer);
    if (undoTimeout) clearTimeout(undoTimeout);
    if (editingPk) api.engine.tables.releaseLock(connId, tableName, editingPk).catch(() => {});
  });
</script>

<svelte:window onclick={closeMenus} />

<div class="data-tab">
  {#if staleSchemaState}
    <div class="stale-schema-banner">
      <div class="stale-schema-banner__content">
        <div>
          <strong>Schema changed while this table was open.</strong>
          <p>Refresh before continuing so row edits use the latest columns and table epoch.</p>
        </div>
        <SchemaChangeStatePanel
          response={staleSchemaState}
          title="Stale schema details"
          tone="compact"
        />
      </div>
      <button class="btn btn--ghost btn--sm" onclick={refreshAfterStaleSchema}>Refresh table</button
      >
    </div>
  {/if}

  <PendingChangeBanners
    changes={pendingChanges}
    connectionId={connId}
    workspaceSlug={slug}
    title="Table-level pending changes"
    emptyTitle=""
    onrefresh={refreshAfterStaleSchema}
  />

  <!-- ── Sub-toolbar (filters, search, insert) ── -->
  <div class="data-subtoolbar">
    <div class="data-subtoolbar__left">
      <!-- Row counts -->
      <div class="count-group">
        <span class="count-pill">
          <span class="count-val">{total.toLocaleString()}</span>
          <span class="count-label">total</span>
        </span>
        {#if isFiltered}
          <span class="count-pill count-pill--filtered">
            <svg width="9" height="9" viewBox="0 0 9 9" fill="none">
              <path
                d="M1 2h7M2.5 4.5h4M4 7h1"
                stroke="currentColor"
                stroke-width="1"
                stroke-linecap="round"
              />
            </svg>
            <span class="count-val">{filteredCount.toLocaleString()}</span>
            <span class="count-label">filtered</span>
          </span>
        {/if}
      </div>

      <!-- Active sort indicator -->
      {#if clientSortCol}
        <button
          type="button"
          class="sort-indicator"
          onclick={() => {
            clientSortCol = null;
          }}
        >
          <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
            <path
              d={clientSortDir === "asc" ? "M1 7.5l4-4 4 4" : "M1 3.5l4 4 4-4"}
              stroke="currentColor"
              stroke-width="1.3"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
          <span class="mono">{clientSortCol}</span>
          <svg width="9" height="9" viewBox="0 0 9 9" fill="none" class="sort-indicator__remove">
            <path
              d="M2 2l5 5M7 2L2 7"
              stroke="currentColor"
              stroke-width="1.2"
              stroke-linecap="round"
            />
          </svg>
        </button>
      {/if}

      <!-- Backend filter chips -->
      {#if filters.length > 0}
        <div class="filter-chips">
          {#each filters as f, i (i)}
            <div class="filter-chip">
              <span class="mono">{f.column}</span>
              <span class="filter-chip__op">{f.operator}</span>
              {#if f.value}<span class="mono">'{f.value}'</span>{/if}
              <button class="filter-chip__remove" onclick={() => removeFilter(i)}>×</button>
            </div>
          {/each}
        </div>
      {/if}

      {#if pinnedColumns.size > 0}
        <span class="count-pill">
          <span class="count-val">{pinnedColumns.size}</span>
          <span class="count-label">pinned</span>
        </span>
      {/if}

      {#if hiddenColumns.size > 0}
        <button
          class="hidden-cols-btn"
          onclick={() => {
            hiddenColumns.clear();
          }}
        >
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
            <path
              d="M1 6s2-4 5-4 5 4 5 4-2 4-5 4-5-4-5-4z"
              stroke="currentColor"
              stroke-width="1"
            />
            <line
              x1="2"
              y1="2"
              x2="10"
              y2="10"
              stroke="currentColor"
              stroke-width="1"
              stroke-linecap="round"
            />
          </svg>
          {hiddenColumns.size} hidden
        </button>
      {/if}
    </div>

    <div class="data-subtoolbar__center">
      <div class="search-box">
        <svg width="13" height="13" viewBox="0 0 13 13" fill="none" class="search-box__icon">
          <circle cx="5.5" cy="5.5" r="4" stroke="currentColor" stroke-width="1.2" />
          <path d="M9 9l2.5 2.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" />
        </svg>
        <input
          type="text"
          bind:value={clientSearch}
          placeholder="Search all columns…"
          class="search-box__input"
        />
        {#if clientSearch}
          <button class="search-box__clear" onclick={() => (clientSearch = "")} aria-label="Clear">
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
              <path
                d="M2 2l6 6M8 2L2 8"
                stroke="currentColor"
                stroke-width="1.3"
                stroke-linecap="round"
              />
            </svg>
          </button>
        {/if}
      </div>
    </div>

    <div class="data-subtoolbar__right">
      {#if selected.size > 0 && !isReadOnly}
        <button class="btn btn--danger-soft" onclick={previewBulkDelete} disabled={bulkDeleting}>
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
            <path
              d="M2 3h8l-.7 6a1 1 0 0 1-1 .9H3.7a1 1 0 0 1-1-.9L2 3z"
              stroke="currentColor"
              stroke-width="1"
            />
            <path
              d="M1 3h10M4 3V2h4v1"
              stroke="currentColor"
              stroke-width="1"
              stroke-linecap="round"
            />
          </svg>
          Delete {selected.size}
        </button>
      {/if}

      {#if lastUndoTarget}
        <button class="btn btn--undo" onclick={undoLastEdit}>
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
            <path
              d="M2 6a4 4 0 1 1 1.5 3.1M2 3v3h3"
              stroke="currentColor"
              stroke-width="1.2"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
          Undo
        </button>
      {/if}

      <button class="btn btn--ghost" onclick={() => (showFilterBuilder = !showFilterBuilder)}>
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
          <path
            d="M1 3h10M3 6h6M5 9h2"
            stroke="currentColor"
            stroke-width="1.2"
            stroke-linecap="round"
          />
        </svg>
        Filter
        {#if filters.length > 0}<span class="badge">{filters.length}</span>{/if}
      </button>

      <button type="button" class="btn btn--ghost" onclick={() => navigateToTableAction("import")}>
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
          <path
            d="M6 2v6M4 6l2 2 2-2M1 10h10"
            stroke="currentColor"
            stroke-width="1.2"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
        Import
      </button>

      <button type="button" class="btn btn--ghost" onclick={() => navigateToTableAction("export")}>
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
          <path
            d="M6 8V2M4 4L6 2l2 2M1 10h10"
            stroke="currentColor"
            stroke-width="1.2"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
        Export
      </button>

      {#if !isReadOnly}
        <button
          class="btn btn--primary"
          onclick={() => {
            showInsert = !showInsert;
            if (showInsert)
              columns.forEach((c) => {
                insertForm[c] = "";
              });
          }}
        >
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
            <path
              d="M6 1v10M1 6h10"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
            />
          </svg>
          Insert row
        </button>
      {/if}
    </div>
  </div>

  <!-- ── Filter builder ── -->
  {#if showFilterBuilder && columns.length > 0}
    <div class="filter-bar">
      <select bind:value={filterCol} class="filter-select">
        <option value="">— column —</option>
        {#each columns as c (c)}<option value={c}>{c}</option>{/each}
      </select>
      <select bind:value={filterOp} class="filter-select filter-select--sm">
        {#each operators as op (op.value)}<option value={op.value}>{op.label}</option>{/each}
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
      <button class="btn btn--primary btn--sm" onclick={addFilter} disabled={!filterCol}
        >Apply</button
      >
      <button class="btn btn--ghost btn--sm" onclick={() => (showFilterBuilder = false)}>×</button>
    </div>
  {/if}

  <!-- ── Insert row form ── -->
  {#if showInsert && !isReadOnly}
    <div class="insert-panel">
      <div class="insert-panel__head">
        <div class="insert-panel__title">
          <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
            <path
              d="M6.5 1v11M1 6.5h11"
              stroke="var(--brand)"
              stroke-width="1.5"
              stroke-linecap="round"
            />
          </svg>
          Insert new row
        </div>
        <button
          class="icon-btn"
          type="button"
          aria-label="Close insert panel"
          onclick={() => {
            showInsert = false;
            insertForm = {};
          }}
        >
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
            <path
              d="M2 2l10 10M12 2L2 12"
              stroke="currentColor"
              stroke-width="1.3"
              stroke-linecap="round"
            />
          </svg>
        </button>
      </div>
      <div class="insert-panel__fields">
        {#each columns as col (col)}
          <div class="insert-field">
            <label class="insert-field__label" for={fieldId("insert", col)}
              >{col}{#if col === pkColumn}
                <span class="pk-tag">PK</span>{/if}</label
            >
            <input
              id={fieldId("insert", col)}
              type="text"
              bind:value={insertForm[col]}
              class="insert-field__input"
              placeholder="NULL"
              readonly={col === pkColumn}
            />
          </div>
        {/each}
      </div>
      <div class="insert-panel__footer">
        <button
          class="btn btn--ghost btn--sm"
          onclick={() => {
            showInsert = false;
            insertForm = {};
          }}>Cancel</button
        >
        <button class="btn btn--primary" onclick={insertRow} disabled={insertingRow}>
          {insertingRow ? "Inserting…" : "Insert row"}
        </button>
      </div>
    </div>
  {/if}

  <!-- ── Spreadsheet grid ── -->
  <div class="grid-wrap" bind:this={gridEl}>
    {#if loading}
      <div class="grid-skeleton">
        <div class="skeleton-head">
          {#each { length: 6 } as _, i (i)}
            <div class="skeleton-th" style="width: {120 + i * 20}px"></div>
          {/each}
        </div>
        {#each { length: 12 } as _, r (r)}
          <div class="skeleton-row">
            {#each { length: 6 } as _, c (c)}
              <div
                class="skeleton-cell"
                style="width: {120 + c * 20}px; animation-delay: {(r * 6 + c) * 30}ms"
              ></div>
            {/each}
          </div>
        {/each}
      </div>
    {:else if processedRows().length === 0}
      <div class="empty-state">
        <div class="empty-state__icon">
          <svg width="48" height="48" viewBox="0 0 48 48" fill="none">
            <rect
              x="4"
              y="4"
              width="40"
              height="40"
              rx="4"
              stroke="var(--border-strong)"
              stroke-width="1.5"
            />
            <path d="M4 16h40M16 16v28" stroke="var(--border-strong)" stroke-width="1.5" />
            <circle
              cx="36"
              cy="36"
              r="10"
              fill="var(--surface)"
              stroke="var(--border-strong)"
              stroke-width="1.5"
            />
            <path
              d="M32 36h8M36 32v8"
              stroke="var(--text-muted)"
              stroke-width="1.5"
              stroke-linecap="round"
            />
          </svg>
        </div>
        <p class="empty-state__title">
          {clientSearch || filters.length ? "No rows match your filters" : "No rows yet"}
        </p>
        {#if clientSearch || filters.length}
          <button
            class="btn btn--ghost btn--sm"
            onclick={() => {
              clientSearch = "";
              filters = [];
              loadRows();
            }}
          >
            Clear all filters
          </button>
        {/if}
      </div>
    {:else}
      <div
        class="spreadsheet"
        bind:this={tableEl}
        role="grid"
        aria-label={`Rows for table ${tableName}`}
      >
        <div class="ss-head" role="rowgroup">
          <div class="ss-th ss-th--num" role="columnheader">
            {#if pkColumn && !isReadOnly}
              <input
                type="checkbox"
                class="check"
                checked={selected.size > 0 &&
                  processedRows().every((r) => {
                    const pk = getPk(r);
                    return pk ? selected.has(pk) : false;
                  })}
                onchange={toggleSelectAll}
              />
            {:else}#
            {/if}
          </div>
          {#each visibleColumns() as col (col)}
            {@const isSorted = clientSortCol === col}
            {@const isDragOver = dragOverCol === col}
            <div
              class="ss-th {isSorted ? 'ss-th--sorted' : ''} {isDragOver ? 'ss-th--drag-over' : ''}"
              class:ss-th--pinned={pinnedColumns.has(col)}
              style="width: {getColWidth(col)}px; min-width: {getColWidth(col)}px;"
              role="columnheader"
              tabindex="-1"
              draggable="true"
              ondragstart={() => onColDragStart(col)}
              ondragover={(e) => onColDragOver(col, e)}
              ondrop={() => onColDrop(col)}
              ondragend={onColDragEnd}
              oncontextmenu={(e) => openColMenu(col, e)}
            >
              <div class="ss-th__inner">
                <button class="ss-th__label" onclick={() => toggleClientSort(col)}>
                  {#if col === pkColumn}<span class="pk-dot" title="Primary key"></span>{/if}
                  {#if pinnedColumns.has(col)}<span class="pin-dot" title="Pinned"></span>{/if}
                  <span class="ss-th__name">{col}</span>
                  {#if isSorted}
                    <svg width="10" height="10" viewBox="0 0 10 10" fill="none" class="sort-arrow">
                      <path
                        d={clientSortDir === "asc" ? "M2 6.5l3-3 3 3" : "M2 3.5l3 3 3-3"}
                        stroke="currentColor"
                        stroke-width="1.3"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      />
                    </svg>
                  {:else}
                    <svg
                      width="10"
                      height="10"
                      viewBox="0 0 10 10"
                      fill="none"
                      class="sort-arrow sort-arrow--hint"
                    >
                      <path
                        d="M5 2v6M2 5.5l3 3 3-3"
                        stroke="currentColor"
                        stroke-width="1"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        opacity="0.3"
                      />
                    </svg>
                  {/if}
                </button>
                <button
                  class="ss-th__menu-btn"
                  type="button"
                  aria-label={`Menu for ${col}`}
                  onclick={(e) => openColMenu(col, e)}
                >
                  <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
                    <circle cx="5.5" cy="2.5" r="1" fill="currentColor" />
                    <circle cx="5.5" cy="5.5" r="1" fill="currentColor" />
                    <circle cx="5.5" cy="8.5" r="1" fill="currentColor" />
                  </svg>
                </button>
              </div>
              <button
                type="button"
                class="resize-handle"
                aria-label={`Resize ${col}`}
                onmousedown={(e) => startResize(col, e)}
              ></button>
            </div>
          {/each}
          <div class="ss-th ss-th--actions ss-th--sticky-right" role="columnheader">
            <span class="ss-th__actions-label">Actions</span>
          </div>
        </div>

        <div class="ss-body" role="rowgroup">
          {#each processedRows() as row, rowIdx (pkColumn ? (getPk(row) ?? rowIdx) : rowIdx)}
            {@const pk = getPk(row)}
            {@const isSelected = pk ? selected.has(pk) : false}
            {@const isLocked = pk ? pk in activeLocks : false}
            <div
              class="ss-row {isSelected ? 'ss-row--selected' : ''} {isLocked
                ? 'ss-row--locked'
                : ''}"
              role="row"
              tabindex="-1"
              oncontextmenu={(e) => openRowMenu(row, e)}
            >
              <div class="ss-cell ss-cell--num" role="rowheader">
                {#if pkColumn && !isReadOnly && pk}
                  <span class="row-num">{offset + rowIdx + 1}</span>
                  <input
                    type="checkbox"
                    class="check row-check"
                    checked={isSelected}
                    onclick={(e) => pk && toggleSelect(pk, e)}
                  />
                {:else}
                  <span class="row-num">{offset + rowIdx + 1}</span>
                {/if}
              </div>
              {#each visibleColumns() as col (col)}
                {@const isEditingThis =
                  inlineEditCell?.rowIdx === rowIdx && inlineEditCell?.col === col}
                {@const w = getColWidth(col)}
                <div
                  class="ss-cell {isNull(row[col]) ? 'ss-cell--null' : ''} {isEditingThis
                    ? 'ss-cell--editing'
                    : ''} {col === pkColumn ? 'ss-cell--pk' : ''}"
                  class:ss-cell--pinned={pinnedColumns.has(col)}
                  style="width: {w}px; min-width: {w}px;"
                  role="gridcell"
                  tabindex="-1"
                  ondblclick={() => startInlineEdit(rowIdx, col, row)}
                  oncontextmenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    openRowMenu(row, e, col, row[col]);
                  }}
                >
                  {#if isEditingThis}
                    <input
                      bind:this={inlineEditEl}
                      type="text"
                      class="inline-edit-input"
                      bind:value={inlineEditValue}
                      onkeydown={(e) => onInlineKeydown(e, row)}
                      onblur={() => commitInlineEdit(row)}
                    />
                  {:else}
                    <span class="cell-content" title={isNull(row[col]) ? "NULL" : String(row[col])}>
                      {#if isNull(row[col])}<span class="null-chip">NULL</span>{:else}{cellDisplay(
                          row[col]
                        )}{/if}
                    </span>
                  {/if}
                </div>
              {/each}
              <div class="ss-cell ss-cell--actions ss-cell--sticky-right">
                {#if isLocked && pk}
                  <span class="lock-badge" title="Locked by {activeLocks[pk]?.user_email}">
                    <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
                      <rect
                        x="0.5"
                        y="4.5"
                        width="10"
                        height="6"
                        rx="1"
                        stroke="var(--warning)"
                        stroke-width="0.9"
                      />
                      <path
                        d="M3 4.5v-1.5a2.5 2.5 0 0 1 5 0v1.5"
                        stroke="var(--warning)"
                        stroke-width="0.9"
                        stroke-linecap="round"
                      />
                    </svg>
                  </span>
                {:else if !isReadOnly}
                  <button
                    class="row-action-btn row-action-btn--edit"
                    onclick={() => openEdit(row)}
                    title="Edit row"
                  >
                    <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                      <path
                        d="M8.5 1.5L10.5 3.5 3.5 10.5H1.5v-2L8.5 1.5z"
                        stroke="currentColor"
                        stroke-width="1"
                      />
                    </svg>
                  </button>
                  <button
                    class="row-action-btn row-action-btn--delete"
                    onclick={() => deleteRow(row)}
                    title="Delete row"
                  >
                    <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                      <path
                        d="M2 3h8l-.7 6a1 1 0 0 1-1 .9H3.7a1 1 0 0 1-1-.9L2 3z"
                        stroke="currentColor"
                        stroke-width="1"
                      />
                      <path
                        d="M1 3h10M4 3V2h4v1"
                        stroke="currentColor"
                        stroke-width="1"
                        stroke-linecap="round"
                      />
                    </svg>
                  </button>
                {/if}
              </div>
            </div>
          {/each}
        </div>
      </div>
    {/if}
  </div>

  <!-- ── Pagination ── -->
  {#if !loading && rows.length > 0}
    <div class="pager">
      <div class="pager__info">
        <span class="pager__range mono"
          >{offset + 1}–{Math.min(offset + limit, total)} of {total.toLocaleString()}</span
        >
        {#if isFiltered}<span class="pager__filtered"
            >({filteredCount.toLocaleString()} visible)</span
          >{/if}
      </div>
      <div class="pager__controls">
        <button class="page-btn" onclick={() => goPage(1)} disabled={currentPage === 1}>«</button>
        <button
          class="page-btn"
          onclick={() => goPage(currentPage - 1)}
          disabled={currentPage === 1}>‹</button
        >
        <span class="page-current">{currentPage} / {totalPages}</span>
        <button
          class="page-btn"
          onclick={() => goPage(currentPage + 1)}
          disabled={currentPage >= totalPages}>›</button
        >
        <button
          class="page-btn"
          onclick={() => goPage(totalPages)}
          disabled={currentPage >= totalPages}>»</button
        >
      </div>
      <div class="pager__limit">
        <label class="pager__limit-label" for="rows-per-page">Rows</label>
        <select
          id="rows-per-page"
          bind:value={limit}
          class="pager__limit-select"
          onchange={() => {
            offset = 0;
            loadRows();
          }}
        >
          {#each [50, 100, 250, 500] as n (n)}<option value={n}>{n}</option>{/each}
        </select>
      </div>
    </div>
  {/if}
</div>

<!-- ── Column context menu ── -->
{#if colMenu}
  <div
    class="ctx-menu"
    style="left:{colMenu.x}px; top:{colMenu.y}px;"
    role="menu"
    tabindex="-1"
    onclick={(e) => e.stopPropagation()}
    onkeydown={(e) => e.stopPropagation()}
  >
    <div class="ctx-menu__header"><span class="mono">{colMenu.col}</span></div>
    <button class="ctx-item" onclick={() => toggleClientSort(colMenu!.col)}>
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
        <path
          d={clientSortDir === "asc" && clientSortCol === colMenu.col
            ? "M2 7.5l4-4 4 4"
            : "M2 4.5l4 4 4-4"}
          stroke="currentColor"
          stroke-width="1.2"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
      {clientSortCol === colMenu.col
        ? clientSortDir === "asc"
          ? "Sort Z→A"
          : "Sort A→Z"
        : "Sort A→Z"}
    </button>
    {#if clientSortCol === colMenu.col}
      <button
        class="ctx-item"
        onclick={() => {
          clientSortCol = null;
          colMenu = null;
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
        Clear sort
      </button>
    {/if}
    <div class="ctx-divider"></div>
    <button
      class="ctx-item"
      onclick={() => {
        filterCol = colMenu!.col;
        showFilterBuilder = true;
        colMenu = null;
      }}
    >
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
        <path
          d="M1 3h10M3 6h6M5 9h2"
          stroke="currentColor"
          stroke-width="1.2"
          stroke-linecap="round"
        />
      </svg>
      Filter by this column
    </button>
    <div class="ctx-divider"></div>
    <button class="ctx-item" onclick={() => togglePinnedColumn(colMenu!.col)}>
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
        <path
          d="M6 1.5l2 2v2l2.5 2.5-1 1L7 7.5V10l-2 1V7.5L2.5 9l-1-1L4 5.5v-2l2-2z"
          stroke="currentColor"
          stroke-width="0.9"
          stroke-linejoin="round"
        />
      </svg>
      {pinnedColumns.has(colMenu.col) ? "Unpin column" : "Pin column"}
    </button>
    <div class="ctx-divider"></div>
    <button class="ctx-item" onclick={() => toggleColumnVisibility(colMenu!.col)}>
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
        <path
          d="M1 6s2-3.5 5-3.5S11 6 11 6s-2 3.5-5 3.5S1 6 1 6z"
          stroke="currentColor"
          stroke-width="1"
        />
        {#if hiddenColumns.has(colMenu.col)}<circle cx="6" cy="6" r="1.5" fill="currentColor" />
        {:else}<line
            x1="2"
            y1="2"
            x2="10"
            y2="10"
            stroke="currentColor"
            stroke-width="1"
            stroke-linecap="round"
          />{/if}
      </svg>
      {hiddenColumns.has(colMenu.col) ? "Show column" : "Hide column"}
    </button>
  </div>
{/if}

<!-- ── Row context menu ── -->
{#if rowMenu}
  <div
    class="ctx-menu"
    style="left:{rowMenu.x}px; top:{rowMenu.y}px;"
    role="menu"
    tabindex="-1"
    onclick={(e) => e.stopPropagation()}
    onkeydown={(e) => e.stopPropagation()}
  >
    {#if !isReadOnly}
      <button class="ctx-item" onclick={() => openEdit(rowMenu!.row)}>
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none"
          ><path
            d="M8.5 1.5L10.5 3.5 3.5 10.5H1.5v-2L8.5 1.5z"
            stroke="currentColor"
            stroke-width="1"
          /></svg
        >
        Edit row
      </button>
    {/if}
    {#if rowMenu.col !== undefined}
      <button class="ctx-item" onclick={() => copyCellValue(rowMenu!.value)}>
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
          <rect
            x="3.5"
            y="0.5"
            width="7"
            height="7"
            rx="1"
            stroke="currentColor"
            stroke-width="1"
          />
          <rect
            x="0.5"
            y="3.5"
            width="7"
            height="7"
            rx="1"
            stroke="currentColor"
            stroke-width="1"
            fill="var(--surface)"
          />
        </svg>
        Copy {rowMenu.col}
      </button>
    {/if}
    <button class="ctx-item" onclick={() => copyRowAsJson(rowMenu!.row)}>
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
        <rect x="3.5" y="0.5" width="7" height="7" rx="1" stroke="currentColor" stroke-width="1" />
        <rect
          x="0.5"
          y="3.5"
          width="7"
          height="7"
          rx="1"
          stroke="currentColor"
          stroke-width="1"
          fill="var(--surface)"
        />
      </svg>
      Copy as JSON
    </button>
    {#if !isReadOnly}
      <div class="ctx-divider"></div>
      <button class="ctx-item ctx-item--danger" onclick={() => deleteRow(rowMenu!.row)}>
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
          <path
            d="M2 3h8l-.7 6a1 1 0 0 1-1 .9H3.7a1 1 0 0 1-1-.9L2 3z"
            stroke="currentColor"
            stroke-width="1"
          />
          <path
            d="M1 3h10M4 3V2h4v1"
            stroke="currentColor"
            stroke-width="1"
            stroke-linecap="round"
          />
        </svg>
        Delete row
      </button>
    {/if}
  </div>
{/if}

<!-- ── Edit Row Modal ── -->
{#if editingRow && editForm}
  <div
    class="modal-backdrop"
    role="presentation"
    tabindex="-1"
    onclick={() => closeEdit()}
    onkeydown={(e) => e.key === "Escape" && closeEdit()}
  >
    <div
      class="modal"
      role="dialog"
      aria-modal="true"
      tabindex="-1"
      onclick={(e) => e.stopPropagation()}
      onkeydown={(e) => e.stopPropagation()}
    >
      <div class="modal__header">
        <div class="modal__title-group">
          <h2 class="modal__title">Edit row</h2>
          {#if editingPk}<span class="modal__pk"
              >{pkColumn}: <span class="mono">{editingPk}</span></span
            >{/if}
        </div>
        <button class="icon-btn" type="button" aria-label="Close" onclick={() => closeEdit()}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
            <path
              d="M3 3l10 10M13 3L3 13"
              stroke="currentColor"
              stroke-width="1.4"
              stroke-linecap="round"
            />
          </svg>
        </button>
      </div>
      <div class="modal__body">
        <div class="edit-grid">
          {#each columns as col (col)}
            <div class="edit-field">
              <label class="edit-field__label" for={fieldId("edit", col)}>
                {col}{#if col === pkColumn}<span class="pk-tag">PK</span>{/if}
              </label>
              <input
                id={fieldId("edit", col)}
                type="text"
                bind:value={editForm[col]}
                class="edit-field__input {col === pkColumn ? 'edit-field__input--readonly' : ''}"
                placeholder="NULL"
                readonly={col === pkColumn}
              />
            </div>
          {/each}
        </div>
      </div>
      <div class="modal__footer">
        <button class="btn btn--ghost" onclick={() => closeEdit()}>Cancel</button>
        <button class="btn btn--primary" onclick={saveEdit} disabled={savingRow}>
          {savingRow ? "Saving…" : "Save changes"}
        </button>
      </div>
    </div>
  </div>
{/if}

<!-- ── Bulk Delete Confirm ── -->
{#if confirmBulkDelete && bulkDeletePreview}
  <div
    class="modal-backdrop"
    role="presentation"
    tabindex="-1"
    onclick={() => {
      confirmBulkDelete = false;
    }}
    onkeydown={(e) => e.key === "Escape" && (confirmBulkDelete = false)}
  >
    <div
      class="modal modal--sm"
      role="dialog"
      aria-modal="true"
      tabindex="-1"
      onclick={(e) => e.stopPropagation()}
      onkeydown={(e) => e.stopPropagation()}
    >
      <div class="modal__header"><h2 class="modal__title">Confirm delete</h2></div>
      <div class="modal__body">
        <div class="confirm-body">
          <div class="confirm-icon">
            <svg width="32" height="32" viewBox="0 0 32 32" fill="none">
              <path
                d="M16 3L29 27H3L16 3z"
                stroke="var(--error)"
                stroke-width="1.5"
                stroke-linejoin="round"
              />
              <path
                d="M16 11v8M16 22v1"
                stroke="var(--error)"
                stroke-width="2"
                stroke-linecap="round"
              />
            </svg>
          </div>
          <p class="confirm-text">
            Permanently delete <strong>{bulkDeletePreview.would_delete} rows</strong>? This cannot
            be undone.
          </p>
        </div>
      </div>
      <div class="modal__footer">
        <button
          class="btn btn--ghost"
          onclick={() => {
            confirmBulkDelete = false;
            bulkDeletePreview = null;
          }}>Cancel</button
        >
        <button class="btn btn--danger" onclick={executeBulkDelete} disabled={bulkDeleting}>
          {bulkDeleting ? "Deleting…" : `Delete ${bulkDeletePreview.would_delete} rows`}
        </button>
      </div>
    </div>
  </div>
{/if}

<style>
  .data-tab {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    font-size: 0.8125rem;
  }

  /* Sub-toolbar */
  .data-subtoolbar {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0.4375rem 0.875rem;
    background: var(--surface);
    border-bottom: 1px solid var(--border);
    flex-shrink: 0;
    flex-wrap: wrap;
    min-height: 44px;
  }
  .data-subtoolbar__left {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }
  .data-subtoolbar__center {
    flex: 1;
    display: flex;
    justify-content: center;
  }
  .data-subtoolbar__right {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
    margin-left: auto;
  }

  .count-group {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .count-pill {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 1px 7px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 999px;
    font-size: 0.6875rem;
    color: var(--text-muted);
  }
  .count-pill--filtered {
    background: var(--brand-subtle);
    border-color: var(--brand-border);
    color: var(--brand);
  }
  .count-val {
    font-family: var(--font-mono);
    font-weight: 700;
    color: inherit;
  }
  .count-label {
    opacity: 0.7;
  }

  .sort-indicator {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 8px;
    background: var(--brand-subtle);
    border: 1px solid var(--brand-border);
    border-radius: 999px;
    font-size: 0.75rem;
    color: var(--brand);
    cursor: pointer;
    transition: all 0.12s;
    user-select: none;
    font: inherit;
  }
  .sort-indicator:hover {
    background: color-mix(in oklab, var(--brand) 15%, transparent);
  }
  .sort-indicator__remove {
    opacity: 0.5;
  }

  .filter-chips {
    display: flex;
    gap: 4px;
    flex-wrap: wrap;
  }
  .filter-chip {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 1px 6px;
    background: var(--brand-subtle);
    border: 1px solid var(--brand-border);
    border-radius: 999px;
    font-size: 0.6875rem;
    color: var(--brand);
  }
  .filter-chip__op {
    opacity: 0.7;
  }
  .filter-chip__remove {
    background: none;
    border: none;
    cursor: pointer;
    color: var(--brand);
    opacity: 0.6;
    padding: 0 1px;
    font-size: 0.875rem;
    line-height: 1;
  }
  .filter-chip__remove:hover {
    opacity: 1;
  }

  .hidden-cols-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 2px 8px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 999px;
    font-size: 0.75rem;
    color: var(--text-muted);
    cursor: pointer;
    transition: all 0.12s;
  }
  .hidden-cols-btn:hover {
    border-color: var(--brand);
    color: var(--brand);
    background: var(--brand-subtle);
  }

  .search-box {
    position: relative;
    display: flex;
    align-items: center;
    max-width: 280px;
    width: 100%;
  }
  .search-box__icon {
    position: absolute;
    left: 9px;
    color: var(--text-muted);
    pointer-events: none;
  }
  .search-box__input {
    width: 100%;
    padding: 0.375rem 1.875rem 0.375rem 2rem;
    font-size: 0.8125rem;
    font-family: var(--font-sans);
    color: var(--text-primary);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    outline: none;
    transition:
      border-color 0.15s,
      background 0.15s;
  }
  .search-box__input:focus {
    border-color: var(--brand);
    background: var(--surface);
  }
  .search-box__input::placeholder {
    color: var(--text-muted);
  }
  .search-box__clear {
    position: absolute;
    right: 7px;
    background: none;
    border: none;
    cursor: pointer;
    color: var(--text-muted);
    display: flex;
    padding: 2px;
    border-radius: 3px;
    transition: color 0.12s;
  }
  .search-box__clear:hover {
    color: var(--text-primary);
  }

  /* Buttons */
  .btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 0.3125rem 0.625rem;
    font-family: var(--font-sans);
    font-size: 0.8125rem;
    font-weight: 500;
    border-radius: var(--radius-md);
    cursor: pointer;
    border: 1px solid transparent;
    white-space: nowrap;
    transition: all 0.12s;
    text-decoration: none;
  }
  .btn--primary {
    background: var(--brand);
    color: #fff;
    border-color: var(--brand);
    box-shadow: 0 1px 4px color-mix(in oklab, var(--brand) 20%, transparent);
  }
  .btn--primary:hover:not(:disabled) {
    background: var(--brand-hover);
    border-color: var(--brand-hover);
  }
  .btn--ghost {
    background: var(--surface);
    color: var(--text-secondary);
    border-color: var(--border);
  }
  .btn--ghost:hover {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }
  .btn--danger-soft {
    background: var(--error-subtle);
    color: var(--error);
    border-color: var(--error-border);
  }
  .btn--danger-soft:hover {
    background: color-mix(in oklab, var(--error) 15%, transparent);
  }
  .btn--danger {
    background: var(--error);
    color: #fff;
    border-color: var(--error);
  }
  .btn--danger:hover:not(:disabled) {
    filter: brightness(1.1);
  }
  .btn--undo {
    background: var(--info-subtle);
    color: var(--info);
    border-color: var(--info-border);
    animation: pulse-glow 2.5s ease-in-out infinite;
  }
  .btn--sm {
    padding: 0.1875rem 0.5rem;
    font-size: 0.75rem;
  }
  .btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  @keyframes pulse-glow {
    0%,
    100% {
      box-shadow: 0 0 0 0 color-mix(in oklab, var(--info) 0%, transparent);
    }
    50% {
      box-shadow: 0 0 0 3px color-mix(in oklab, var(--info) 25%, transparent);
    }
  }

  .badge {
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
  .icon-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    background: none;
    border: none;
    cursor: pointer;
    color: var(--text-muted);
    border-radius: var(--radius-sm);
    transition: all 0.12s;
  }
  .icon-btn:hover {
    background: var(--surface-subtle);
    color: var(--text-primary);
  }

  /* Filter bar */
  .filter-bar {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.5rem 0.875rem;
    background: color-mix(in oklab, var(--brand) 4%, var(--surface));
    border-bottom: 1px solid var(--brand-border);
    flex-shrink: 0;
    flex-wrap: wrap;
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
  .filter-select:focus {
    border-color: var(--brand);
  }
  .filter-select--sm {
    min-width: 80px;
  }
  .filter-input {
    padding: 0.3125rem 0.625rem;
    flex: 1;
    min-width: 100px;
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    outline: none;
  }
  .filter-input:focus {
    border-color: var(--brand);
  }

  /* Insert panel */
  .insert-panel {
    background: var(--surface);
    border-bottom: 1px solid var(--border);
    flex-shrink: 0;
  }
  .insert-panel__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.625rem 0.875rem;
    border-bottom: 1px solid var(--border);
  }
  .insert-panel__title {
    display: flex;
    align-items: center;
    gap: 7px;
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text-primary);
  }
  .insert-panel__fields {
    display: flex;
    gap: 0.5rem;
    flex-wrap: wrap;
    padding: 0.75rem 0.875rem;
  }
  .insert-field {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 140px;
    flex: 0 0 auto;
  }
  .insert-field__label {
    font-size: 0.6875rem;
    font-weight: 500;
    color: var(--text-muted);
    font-family: var(--font-mono);
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .insert-field__input {
    padding: 0.3125rem 0.5rem;
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    outline: none;
    transition: border-color 0.15s;
  }
  .insert-field__input:focus {
    border-color: var(--brand);
  }
  .insert-field__input::placeholder {
    color: var(--text-muted);
    font-style: italic;
  }
  .insert-panel__footer {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
    padding: 0.625rem 0.875rem;
    border-top: 1px solid var(--border);
    background: var(--surface-subtle);
  }

  /* Grid */
  .grid-wrap {
    flex: 1;
    min-height: 0;
    overflow: auto;
    position: relative;
  }

  .spreadsheet {
    display: flex;
    flex-direction: column;
    min-width: fit-content;
  }

  .ss-head {
    display: flex;
    position: sticky;
    top: 0;
    z-index: 20;
    background: var(--surface-subtle);
    border-bottom: 2px solid var(--border-strong);
  }

  .ss-th {
    position: relative;
    display: flex;
    align-items: stretch;
    flex-shrink: 0;
    border-right: 1px solid var(--border);
    user-select: none;
    background: var(--surface-subtle);
  }
  .ss-th--num {
    width: 52px;
    min-width: 52px;
    max-width: 52px;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 0.6875rem;
    font-weight: 600;
    color: var(--text-muted);
  }
  .ss-th--sorted {
    background: color-mix(in oklab, var(--brand) 6%, var(--surface-subtle));
  }
  .ss-th--pinned {
    background: color-mix(in oklab, var(--warning) 7%, var(--surface-subtle));
  }
  .ss-th--drag-over {
    background: color-mix(in oklab, var(--brand) 10%, var(--surface-subtle));
    box-shadow: inset 2px 0 0 var(--brand);
  }
  .ss-th__inner {
    display: flex;
    align-items: center;
    flex: 1;
    min-width: 0;
    padding: 0 0.375rem;
    gap: 2px;
  }
  .ss-th__label {
    display: flex;
    align-items: center;
    gap: 5px;
    flex: 1;
    min-width: 0;
    background: none;
    border: none;
    cursor: pointer;
    padding: 0.4375rem 0.25rem;
    text-align: left;
    font-family: var(--font-sans);
    font-size: 0.6875rem;
    font-weight: 600;
    color: var(--text-secondary);
    text-transform: uppercase;
    letter-spacing: 0.04em;
    transition: color 0.12s;
  }
  .ss-th__label:hover {
    color: var(--text-primary);
  }
  .ss-th--sorted .ss-th__label {
    color: var(--brand);
  }
  .ss-th__name {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    flex: 1;
    min-width: 0;
  }
  .pk-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--warning);
    flex-shrink: 0;
  }
  .pin-dot {
    width: 6px;
    height: 6px;
    border-radius: 1px;
    background: var(--brand);
    flex-shrink: 0;
    transform: rotate(45deg);
  }
  .sort-arrow {
    flex-shrink: 0;
    transition: opacity 0.12s;
  }
  .sort-arrow--hint {
    opacity: 0;
  }
  .ss-th:hover .sort-arrow--hint {
    opacity: 1;
  }
  .ss-th__menu-btn {
    width: 20px;
    height: 20px;
    border-radius: 3px;
    background: none;
    border: none;
    cursor: pointer;
    color: var(--text-muted);
    display: flex;
    align-items: center;
    justify-content: center;
    opacity: 0;
    flex-shrink: 0;
    transition:
      opacity 0.12s,
      background 0.12s;
  }
  .ss-th:hover .ss-th__menu-btn {
    opacity: 1;
  }
  .ss-th__menu-btn:hover {
    background: var(--border);
    color: var(--text-primary);
  }
  .ss-th--actions,
  .ss-cell--sticky-right {
    position: sticky;
    right: 0;
    z-index: 10;
    box-shadow: -2px 0 8px rgba(0, 0, 0, 0.08);
    border-left: 1px solid var(--border);
    border-right: none;
  }
  .ss-th--actions {
    width: 72px;
    min-width: 72px;
    max-width: 72px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--surface-subtle);
    z-index: 25;
  }
  .ss-th__actions-label {
    font-size: 0.5625rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--text-muted);
  }
  .resize-handle {
    position: absolute;
    right: 0;
    top: 0;
    bottom: 0;
    width: 4px;
    cursor: col-resize;
    background: transparent;
    z-index: 5;
    transition: background 0.12s;
    border: none;
    padding: 0;
  }
  .resize-handle:hover {
    background: var(--brand);
  }

  .ss-body {
    display: flex;
    flex-direction: column;
  }
  .ss-row {
    display: flex;
    align-items: stretch;
    border-bottom: 1px solid var(--border);
    transition: background 0.08s;
    min-height: 32px;
  }
  .ss-row:hover {
    background: var(--surface-subtle);
  }
  .ss-row:hover .ss-cell--sticky-right {
    background: var(--surface-subtle);
  }
  .ss-row--selected {
    background: color-mix(in oklab, var(--brand) 6%, transparent) !important;
  }
  .ss-row--selected .ss-cell--sticky-right {
    background: color-mix(in oklab, var(--brand) 6%, var(--surface)) !important;
  }
  .ss-row--locked {
    background: color-mix(in oklab, var(--warning) 5%, transparent) !important;
  }

  .ss-cell {
    display: flex;
    align-items: center;
    padding: 0 0.625rem;
    border-right: 1px solid var(--border);
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--text-primary);
    flex-shrink: 0;
    overflow: hidden;
    cursor: default;
    min-height: 32px;
  }
  .ss-cell--num {
    width: 52px;
    min-width: 52px;
    max-width: 52px;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    position: relative;
  }
  .row-num {
    font-size: 0.625rem;
    color: var(--text-muted);
    font-family: var(--font-mono);
    user-select: none;
    position: absolute;
  }
  .check {
    accent-color: var(--brand);
    cursor: pointer;
    width: 13px;
    height: 13px;
  }
  .row-check {
    opacity: 0;
    position: absolute;
    transition: opacity 0.1s;
  }
  .ss-row:hover .row-check,
  .ss-row--selected .row-check {
    opacity: 1;
  }
  .ss-row:hover .row-num,
  .ss-row--selected .row-num {
    opacity: 0;
  }
  .ss-cell--null {
    color: var(--text-muted);
  }
  .ss-cell--pk {
    background: color-mix(in oklab, var(--warning) 4%, transparent);
  }
  .ss-cell--pinned {
    background: color-mix(in oklab, var(--brand) 4%, transparent);
  }
  .ss-cell--editing {
    padding: 0;
    outline: 2px solid var(--brand);
    outline-offset: -2px;
    background: var(--surface) !important;
    z-index: 5;
  }
  .cell-content {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    width: 100%;
  }
  .null-chip {
    font-family: var(--font-sans);
    font-size: 0.5625rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--text-muted);
    opacity: 0.5;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    padding: 0 4px;
    border-radius: 2px;
  }
  .inline-edit-input {
    width: 100%;
    height: 100%;
    padding: 0 0.625rem;
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--text-primary);
    background: var(--surface);
    border: none;
    outline: none;
  }
  .ss-cell--actions {
    width: 72px;
    min-width: 72px;
    max-width: 72px;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 2px;
    background: var(--surface);
    border-right: none;
  }
  .row-action-btn {
    width: 24px;
    height: 24px;
    border-radius: 4px;
    background: none;
    border: none;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--text-muted);
    opacity: 0;
    transition:
      opacity 0.1s,
      background 0.1s,
      color 0.1s;
  }
  .ss-row:hover .row-action-btn {
    opacity: 1;
  }
  .row-action-btn--edit:hover {
    color: var(--brand);
    background: var(--brand-subtle);
  }
  .row-action-btn--delete:hover {
    color: var(--error);
    background: var(--error-subtle);
  }
  .lock-badge {
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--warning);
    opacity: 0.7;
  }

  /* Skeleton */
  .grid-skeleton {
    padding: 0;
    min-width: 100%;
  }
  .skeleton-head {
    display: flex;
    gap: 0;
    height: 36px;
    background: var(--surface-subtle);
    border-bottom: 2px solid var(--border-strong);
  }
  .skeleton-th {
    height: 100%;
    flex-shrink: 0;
    border-right: 1px solid var(--border);
    background: linear-gradient(
      90deg,
      var(--surface-subtle) 25%,
      var(--border) 50%,
      var(--surface-subtle) 75%
    );
    background-size: 200% 100%;
    animation: shimmer 1.5s ease-in-out infinite;
  }
  .skeleton-row {
    display: flex;
    gap: 0;
    border-bottom: 1px solid var(--border);
    height: 32px;
  }
  .skeleton-cell {
    height: 100%;
    flex-shrink: 0;
    border-right: 1px solid var(--border);
    padding: 0 0.625rem;
    display: flex;
    align-items: center;
  }
  .skeleton-cell::after {
    content: "";
    display: block;
    height: 10px;
    width: 70%;
    border-radius: 2px;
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

  /* Empty state */
  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.875rem;
    padding: 5rem 2rem;
    text-align: center;
  }
  .empty-state__icon {
    opacity: 0.5;
  }
  .empty-state__title {
    font-size: 1rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
  }

  /* Pagination */
  .pager {
    display: flex;
    align-items: center;
    gap: 1rem;
    padding: 0.4375rem 0.875rem;
    background: var(--surface);
    border-top: 1px solid var(--border);
    flex-shrink: 0;
    flex-wrap: wrap;
    min-height: 38px;
  }
  .pager__info {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .pager__range {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--text-secondary);
  }
  .pager__filtered {
    font-size: 0.75rem;
    color: var(--brand);
  }
  .pager__controls {
    display: flex;
    align-items: center;
    gap: 3px;
    margin: 0 auto;
  }
  .page-btn {
    width: 26px;
    height: 26px;
    border-radius: var(--radius-sm);
    background: var(--surface);
    border: 1px solid var(--border);
    color: var(--text-secondary);
    cursor: pointer;
    font-size: 0.8125rem;
    display: flex;
    align-items: center;
    justify-content: center;
    font-family: var(--font-sans);
    transition: all 0.12s;
  }
  .page-btn:hover:not(:disabled) {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }
  .page-btn:disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }
  .page-current {
    font-size: 0.75rem;
    font-family: var(--font-mono);
    color: var(--text-muted);
    padding: 0 0.5rem;
  }
  .pager__limit {
    display: flex;
    align-items: center;
    gap: 5px;
  }
  .pager__limit-label {
    font-size: 0.75rem;
    color: var(--text-muted);
  }
  .pager__limit-select {
    padding: 0.1875rem 0.5rem;
    font-size: 0.75rem;
    font-family: var(--font-mono);
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    outline: none;
    cursor: pointer;
  }

  /* Context menus */
  .ctx-menu {
    position: fixed;
    z-index: 9999;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    box-shadow: var(--shadow-lg);
    min-width: 180px;
    padding: 0.25rem;
    animation: ctx-in 0.1s ease both;
  }
  @keyframes ctx-in {
    from {
      opacity: 0;
      transform: scale(0.97) translateY(-3px);
    }
    to {
      opacity: 1;
      transform: scale(1) translateY(0);
    }
  }
  .ctx-menu__header {
    padding: 0.375rem 0.625rem 0.25rem;
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--text-muted);
  }
  .ctx-item {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 0.4375rem 0.625rem;
    background: none;
    border: none;
    cursor: pointer;
    font-family: var(--font-sans);
    font-size: 0.8125rem;
    color: var(--text-secondary);
    border-radius: var(--radius-sm);
    text-align: left;
    transition:
      background 0.1s,
      color 0.1s;
  }
  .ctx-item:hover {
    background: var(--surface-subtle);
    color: var(--text-primary);
  }
  .ctx-item--danger {
    color: var(--error);
  }
  .ctx-item--danger:hover {
    background: var(--error-subtle);
    color: var(--error);
  }
  .ctx-divider {
    height: 1px;
    background: var(--border);
    margin: 0.25rem 0;
  }

  /* Modals */
  .modal-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.4);
    z-index: var(--z-modal);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 1.5rem;
    backdrop-filter: blur(2px);
    animation: fade-in 0.15s ease both;
  }
  @keyframes fade-in {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }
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
    animation: modal-in 0.18s var(--ease-out) both;
  }
  .modal--sm {
    max-width: 400px;
  }
  @keyframes modal-in {
    from {
      transform: scale(0.96);
      opacity: 0;
    }
    to {
      transform: scale(1);
      opacity: 1;
    }
  }
  .modal__header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 1rem 1.25rem;
    border-bottom: 1px solid var(--border);
    flex-shrink: 0;
  }
  .modal__title-group {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .modal__title {
    font-size: 0.9375rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
  }
  .modal__pk {
    font-size: 0.75rem;
    color: var(--text-muted);
  }
  .modal__body {
    flex: 1;
    overflow-y: auto;
    padding: 1.25rem;
  }
  .modal__footer {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 0.5rem;
    padding: 0.875rem 1.25rem;
    border-top: 1px solid var(--border);
    background: var(--surface-subtle);
    flex-shrink: 0;
  }
  .edit-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
    gap: 0.875rem;
  }
  .edit-field {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .edit-field__label {
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--text-secondary);
    font-family: var(--font-mono);
    display: flex;
    align-items: center;
    gap: 4px;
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
  .edit-field__input:focus {
    border-color: var(--brand);
  }
  .edit-field__input--readonly {
    background: var(--surface-subtle);
    color: var(--text-muted);
    cursor: not-allowed;
  }
  .edit-field__input::placeholder {
    color: var(--text-muted);
    font-style: italic;
  }

  .pk-tag {
    font-size: 0.5rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--warning);
    background: var(--warning-subtle);
    border: 1px solid var(--warning-border);
    padding: 0 3px;
    border-radius: 2px;
  }

  .confirm-body {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 1rem;
    text-align: center;
    padding: 1rem 0;
  }
  .confirm-text {
    font-size: 0.9375rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.6;
  }
  .confirm-text strong {
    color: var(--text-primary);
  }

  .mono {
    font-family: var(--font-mono);
  }

  @media (max-width: 768px) {
    .data-subtoolbar {
      padding: 0.375rem 0.75rem;
    }
    .data-subtoolbar__center {
      order: 3;
      flex-basis: 100%;
    }
    .search-box {
      max-width: 100%;
    }
    .pager {
      padding: 0.375rem 0.75rem;
      flex-direction: column;
      align-items: flex-start;
      gap: 0.375rem;
    }
    .pager__controls {
      margin: 0;
    }
    .modal {
      max-width: calc(100% - 2rem);
    }
    .edit-grid {
      grid-template-columns: 1fr;
    }
  }
  .stale-schema-banner {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    margin-bottom: 0.75rem;
    padding: 0.75rem 0.875rem;
    border: 1px solid color-mix(in srgb, var(--warning) 35%, var(--border));
    border-radius: var(--radius-lg);
    background: color-mix(in srgb, var(--warning) 8%, var(--surface));
    color: var(--text-primary);
  }

  .stale-schema-banner__content {
    display: grid;
    gap: 0.625rem;
    min-width: 0;
  }

  .stale-schema-banner p {
    margin: 0.2rem 0 0;
    color: var(--text-secondary);
    font-size: 0.8125rem;
  }
</style>
