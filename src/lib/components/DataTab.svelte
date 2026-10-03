<!-- src/lib/components/DataTab.svelte -->
<script lang="ts">
  import { onDestroy } from "svelte";
  import { SvelteSet } from "svelte/reactivity";
  import { goto } from "$app/navigation";
  import { createCalyphantApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { toast } from "$lib/stores/toast.svelte";
  import { workspaceScopedStatusMessage } from "$lib/utils/workspace-api-errors";
  import { schemaEpoch } from "$lib/stores/schema-epoch.svelte";
  import { subscribeWorkspaceEvent } from "$lib/stores/workspace-events.svelte";
  import type {
    ApiFailure,
    PubSubRowPresenceEvent,
    TableBulkUpdatePreviewItem,
    TableEpochRef,
    TableFilterOperator,
    TableRow,
    TableRowLockHolder,
    TableRowOperationParams,
    TableSchemaChangeSummary,
    TableCellValue,
    TableStaleConflict,
  } from "$lib/api";
  import RowDrawer from "$lib/components/RowDrawer.svelte";
  import TemporalField from "$lib/components/TemporalField.svelte";
  import { getTemporalKind } from "$lib/utils/temporal-columns";

  interface Props {
    connId: string;
    tableName: string;
    slug: string;
    isReadOnly: boolean;
    schemaName?: string;
  }

  let { connId, tableName, slug, isReadOnly, schemaName = "public" }: Props = $props();

  const api = createCalyphantApi({ getAccessToken: () => readAccessToken() });

  // ── Row data ──
  type Row = TableRow;

  let rows = $state<Row[]>([]);
  let columns = $state<string[]>([]);
  let total = $state(0);
  let loading = $state(true);
  let pkColumn = $state<string | null>(null);

  // Backend-authoritative column types from GET /schema/{conn}/tables/{table}.
  // Feeds the structured date/time pickers in RowDrawer + bulk update so temporal
  // values are never free-typed. Empty when the schema fetch fails — RowDrawer
  // then falls back to inferring from the stored value shape.
  let columnTypes = $state<Record<string, string>>({});
  let columnTypesLoading = $state(false);
  let columnTypesGen = 0;

  // Snapshot of the last /pk response — feeds base_* epoch fields into every
  // subsequent write so the backend's stale-schema check has something to compare against.
  let pkSchemaEpoch = $state<number | null>(null);
  let pkObjectEpochs = $state<TableEpochRef[]>([]);
  let pendingSchemaChanges = $state<TableSchemaChangeSummary[]>([]);

  // Backend masks sensitive columns with a run of the • character
  // (`••••••` per the doc). Track which columns show up masked so we can
  // render them as redacted and refuse to overwrite them from the edit drawer.
  const MASK_CHAR = "•";
  function isMasked(v: unknown): boolean {
    return typeof v === "string" && v.length > 0 && v.split("").every((c) => c === MASK_CHAR);
  }
  let maskedColumns = $state<SvelteSet<string>>(new SvelteSet<string>());

  // ── Pagination ──
  let limit = $state(100);
  let offset = $state(0);

  // ── Filters (sent to backend) ──
  interface ActiveFilter { column: string; operator: TableFilterOperator; value: string; }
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

  // ── Row drawer (add + edit, slide-in from right) ──
  let drawerMode = $state<"add" | "edit" | null>(null);

  // ── New row ──
  let showInsert = $state(false);
  let insertForm = $state<Row>({});
  let insertingRow = $state(false);

  // ── Bulk ──
  let selected = new SvelteSet<string>();
  let bulkDeleting = $state(false);
  let confirmBulkDelete = $state(false);
  let bulkDeletePreview = $state<{ would_delete: number; sample_pks: TableCellValue[] } | null>(
    null
  );

  // ── Single-row delete preview (matches the doc's two-phase delete contract) ──
  let deleteConfirm = $state<{
    row: Row;
    pk: string;
    preview: TableRow;
    message: string;
    executing: boolean;
  } | null>(null);

  // ── Cascade prompt: shown after either single or bulk delete hits a 409 FK block ──
  let cascadeConfirm = $state<
    | { kind: "single"; row: Row; pk: string; reason: string; executing: boolean }
    | { kind: "bulk"; pks: string[]; reason: string; executing: boolean }
    | null
  >(null);

  // ── Bulk-update ──
  let bulkUpdateOpen = $state(false);
  let bulkUpdateColumn = $state("");
  let bulkUpdateValue = $state("");
  let bulkUpdatePreview = $state<{
    preview: TableBulkUpdatePreviewItem[];
    summary: Record<string, number>;
  } | null>(null);
  let bulkUpdateExecuting = $state(false);

  const BULK_DELETE_MAX = 1000;
  const BULK_UPDATE_MAX = 500;

  // ── Row locks from other users ──
  let activeLocks = $state<Record<string, TableRowLockHolder>>({});

  // ── Undo ──
  let lastUndoTarget = $state<{ pk: string; label: string } | null>(null);
  let undoTimeout: ReturnType<typeof setTimeout> | null = null;

  // ── Column header context menu ──
  let colMenu = $state<{ col: string; x: number; y: number } | null>(null);

  // ── Row context menu ──
  let rowMenu = $state<{ row: Row; x: number; y: number; col?: string; value?: unknown } | null>(null);

  // ── UI refs ──
  let gridEl = $state<HTMLDivElement | undefined>(undefined);
  let tableEl = $state<HTMLDivElement | undefined>(undefined);

  // ── Computed: visible columns in order ──
  const visibleColumns = $derived(() => {
    const base = columnOrder.length ? columnOrder : columns;
    return base
      .filter(c => !hiddenColumns.has(c))
      .sort((a, b) => Number(pinnedColumns.has(b)) - Number(pinnedColumns.has(a)));
  });

  // ── CLIENT-SIDE filtered + sorted rows ──
  const processedRows = $derived(() => {
    let result = [...rows];
    if (clientSearch.trim()) {
      const q = clientSearch.toLowerCase();
      result = result.filter(row =>
        Object.values(row).some(v => String(v ?? "").toLowerCase().includes(q))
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
        const an = Number(av), bn = Number(bv);
        if (!isNaN(an) && !isNaN(bn)) return dir === "asc" ? an - bn : bn - an;
        const as = String(av).toLowerCase(), bs = String(bv).toLowerCase();
        return dir === "asc" ? as.localeCompare(bs) : bs.localeCompare(as);
      });
    }
    return result;
  });

  const filteredCount = $derived(processedRows().length);
  const isFiltered = $derived(clientSearch.trim() !== "" || clientSortCol !== null);

  function showScopedError(status: number | undefined, fallbackTitle: string, fallbackMessage?: string) {
    const scoped = workspaceScopedStatusMessage(status);
    if (scoped) toast.error(scoped.title, scoped.message);
    else toast.error(fallbackTitle, fallbackMessage);
  }

  async function loadPk() {
    // Reset up-front so a failed refetch after a schema switch can't leak
    // the previous table's epoch guard onto a subsequent write.
    pkSchemaEpoch = null;
    pkObjectEpochs = [];
    pendingSchemaChanges = [];
    try {
      const r = await api.engine.tables.getPrimaryKey(connId, tableName, schemaName);
      if (!r.ok) return;
      pkColumn = r.data.pk_column;
      pkSchemaEpoch = r.data.schema_epoch;
      pkObjectEpochs = r.data.object_schema_epochs ?? [];
      pendingSchemaChanges = r.data.pending_schema_changes ?? [];
      // Seed the shared connection epoch so pages watching it (e.g. tables listing)
      // don't need to wait for a WS migration_applied event to refetch.
      schemaEpoch.setEpoch(connId, r.data.schema_epoch);
      // Render column headers before the first queryRows lands. loadRows() will
      // still replace them if the row shape ever disagrees with the pk snapshot.
      if (r.data.columns.length && !columns.length) {
        columns = r.data.columns;
        columnOrder = [...r.data.columns];
      }
    } catch { /* silent */ }
  }

  async function loadColumnTypes() {
    const gen = ++columnTypesGen;
    columnTypesLoading = true;
    try {
      const r = await api.engine.schema.table(connId, tableName, { schema_name: schemaName });
      if (gen !== columnTypesGen) return;
      if (!r.ok) {
        columnTypes = {};
        return;
      }
      const next: Record<string, string> = {};
      for (const c of r.data.columns ?? []) {
        if (c?.name && c?.data_type) next[c.name] = String(c.data_type);
      }
      columnTypes = next;
    } catch {
      if (gen === columnTypesGen) columnTypes = {};
    } finally {
      if (gen === columnTypesGen) columnTypesLoading = false;
    }
  }

  const bulkUpdateKind = $derived(
    bulkUpdateColumn ? (getTemporalKind(columnTypes[bulkUpdateColumn]) ?? null) : null,
  );

  // Every mutation that targets a specific row must send both the schema
  // and the PK column, or the backend defaults `pk_column` to `id` and hits
  // the wrong row on any table whose primary key is not literally named `id`.
  function rowOpParams(): TableRowOperationParams {
    return pkColumn ? { schema_name: schemaName, pk_column: pkColumn } : { schema_name: schemaName };
  }

  // Interpret a 409 into one of the shapes the tables doc documents so callers
  // can render the right UX (holder identity, per-column conflicts, FK constraint,
  // or the STALE_SCHEMA refresh prompt) instead of collapsing them into one toast.
  type Conflict =
    | { kind: "lock"; holder: TableRowLockHolder | null; message: string }
    | { kind: "stale_row"; conflicts: TableStaleConflict[]; message: string }
    | { kind: "duplicate"; constraint?: string; db_detail?: string; message: string }
    | { kind: "fk"; constraint?: string; column?: string; db_detail?: string; message: string }
    | { kind: "stale_schema"; message: string }
    | { kind: "other"; message: string };

  function isRecord(v: unknown): v is Record<string, unknown> {
    return typeof v === "object" && v !== null;
  }

  function interpret409(failure: ApiFailure): Conflict {
    const detail = failure.error.detail;
    const message = failure.error.error || "The row could not be saved.";
    if (isRecord(detail)) {
      if ("code" in detail && detail.code === "STALE_SCHEMA") {
        return { kind: "stale_schema", message: typeof detail.message === "string" ? detail.message : message };
      }
      const msg = typeof detail.message === "string" ? detail.message : message;
      if ("holder" in detail) {
        return { kind: "lock", holder: (detail.holder ?? null) as TableRowLockHolder | null, message: msg };
      }
      if ("conflicts" in detail && Array.isArray(detail.conflicts)) {
        return { kind: "stale_row", conflicts: detail.conflicts as TableStaleConflict[], message: msg };
      }
      if ("column" in detail || "constraint" in detail) {
        const constraint = typeof detail.constraint === "string" ? detail.constraint : undefined;
        const db_detail = typeof detail.db_detail === "string" ? detail.db_detail : undefined;
        const column = typeof detail.column === "string" ? detail.column : undefined;
        // Duplicate + insert-FK both carry `constraint`; only FK violations carry `column`
        // or a db_detail that names the referenced table.
        if (column || (db_detail && /foreign key|referenced/i.test(db_detail))) {
          return { kind: "fk", constraint, column, db_detail, message: msg };
        }
        return { kind: "duplicate", constraint, db_detail, message: msg };
      }
      return { kind: "other", message: msg };
    }
    return { kind: "other", message };
  }

  async function refreshAfterStaleSchema() {
    await loadPk();
    await loadRows(true);
  }

  function stripMasked(row: Row): Row {
    const out: Row = {};
    for (const [k, v] of Object.entries(row)) {
      if (maskedColumns.has(k) || isMasked(v)) continue;
      out[k] = v;
    }
    return out;
  }

  function epochGuard() {
    const tableEpoch = pkObjectEpochs.find(
      (o) => o.object_type === "table" && o.schema_name === schemaName && o.table_name === tableName,
    )?.epoch;
    return {
      ...(pkSchemaEpoch !== null ? { base_schema_epoch: pkSchemaEpoch } : {}),
      ...(tableEpoch !== undefined ? { base_table_epoch: tableEpoch } : {}),
      ...(pkObjectEpochs.length ? { base_object_epochs: pkObjectEpochs } : {}),
    };
  }

  async function loadRows(silent = false) {
    if (!silent) loading = true;
    try {
      const sortArg = backendSortCol ? [{ column: backendSortCol, direction: backendSortDir }] : [];
      const filterArg = filters.map(f => ({ column: f.column, operator: f.operator, value: f.value }));
      const result = await api.engine.tables.queryRows(connId, tableName, {
        filters: filterArg,
        sort: sortArg,
        limit,
        offset,
      }, schemaName);
      if (result.ok) {
        rows = result.data.rows;
        if (!columns.length || result.data.columns.length !== columns.length) {
          columns = result.data.columns;
          columnOrder = [...result.data.columns];
        }
        total = result.data.total;
        // Rebuild the masked-column set every reload: a column can transition
        // in and out of sensitive as admins update the connection config.
        const nextMasked = new SvelteSet<string>();
        for (const row of rows) {
          for (const col of columns) if (isMasked(row[col])) nextMasked.add(col);
        }
        maskedColumns = nextMasked;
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

  function toggleClientSort(col: string) {
    if (clientSortCol === col) {
      if (clientSortDir === "asc") clientSortDir = "desc";
      else { clientSortCol = null; clientSortDir = "asc"; }
    } else { clientSortCol = col; clientSortDir = "asc"; }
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

  function onColDragStart(col: string) { dragCol = col; }
  function onColDragOver(col: string, e: DragEvent) { e.preventDefault(); dragOverCol = col; }
  function onColDrop(targetCol: string) {
    if (!dragCol || dragCol === targetCol) { dragCol = null; dragOverCol = null; return; }
    const order = columnOrder.length ? [...columnOrder] : [...columns];
    const fromIdx = order.indexOf(dragCol);
    const toIdx = order.indexOf(targetCol);
    if (fromIdx === -1 || toIdx === -1) { dragCol = null; dragOverCol = null; return; }
    order.splice(fromIdx, 1);
    order.splice(toIdx, 0, dragCol);
    columnOrder = order;
    dragCol = null;
    dragOverCol = null;
  }
  function onColDragEnd() { dragCol = null; dragOverCol = null; }

  function startResize(col: string, e: MouseEvent) {
    e.preventDefault(); e.stopPropagation();
    resizingCol = col; resizeStartX = e.clientX; resizeStartW = columnWidths[col] ?? 160;
    const onMove = (ev: MouseEvent) => {
      if (!resizingCol) return;
      columnWidths = { ...columnWidths, [resizingCol]: Math.max(60, resizeStartW + (ev.clientX - resizeStartX)) };
    };
    const onUp = () => { resizingCol = null; window.removeEventListener("mousemove", onMove); window.removeEventListener("mouseup", onUp); };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }

  function openColMenu(col: string, e: MouseEvent) { e.preventDefault(); e.stopPropagation(); colMenu = { col, x: e.clientX, y: e.clientY }; rowMenu = null; }
  function openRowMenu(row: Row, e: MouseEvent, col?: string, value?: unknown) { e.preventDefault(); rowMenu = { row, x: e.clientX, y: e.clientY, col, value }; colMenu = null; }
  function closeMenus() { colMenu = null; rowMenu = null; }

  function reportLockHolder(holder: TableRowLockHolder | null | undefined) {
    const who = holder?.user_email ?? "another user";
    const since = holder?.claimed_at
      ? ` since ${new Date(holder.claimed_at).toLocaleTimeString()}`
      : "";
    toast.error(`Being edited by ${who}${since}`, "Try again in a moment.");
  }

  async function openEdit(row: Row) {
    if (isReadOnly) return;
    const pk = getPk(row);
    if (!pk || !pkColumn) { toast.warning("No primary key — can't edit this row."); return; }
    const lockResult = await api.engine.tables.claimLock(connId, tableName, pk, { schema_name: schemaName });
    // Doc: a conflict can surface as either 200 with `conflict:true` or a 409
    // that carries the same `holder` payload — handle both, don't collapse the 409.
    if (!lockResult.ok) {
      if (lockResult.meta.status === 409) {
        const c = interpret409(lockResult);
        if (c.kind === "lock") { reportLockHolder(c.holder); return; }
      }
      showScopedError(lockResult.meta.status, "Couldn't claim edit lock.", lockResult.error.error ?? "");
      return;
    }
    if (lockResult.data.conflict) { reportLockHolder(lockResult.data.holder); return; }
    // Redis is the presence layer. If it's down, edits still go through but
    // nobody sees the lock — warn the user so they don't assume they're protected.
    if (lockResult.data.redis_available === false) {
      toast.warning("Presence tracking is offline", "Edits still work, but other users won't see that you're editing this row.");
    }
    editingRow = { ...row }; editingPk = pk; editForm = { ...row };
    drawerMode = "edit";
    rowMenu = null;
    startHeartbeat(pk);
  }

  function startHeartbeat(pk: string) {
    stopHeartbeat();
    // Doc: heartbeat every ~15s while the edit dialog is open. Lock TTL is 30s,
    // so one missed beat is fine; two in a row is a lost lock.
    lockRenewTimer = setInterval(async () => {
      if (editingPk !== pk) return;
      try {
        const r = await api.engine.tables.renewLock(connId, tableName, pk, { schema_name: schemaName });
        if (r.ok && r.data.renewed === false) {
          // Doc: "renewed: false means the lock expired or belongs to someone else."
          onHeartbeatLost("Your edit lock expired.");
        } else if (!r.ok) {
          // 429 (heartbeat rate limit) or 503 are recoverable — just log and hope the next tick succeeds.
          // Anything else, treat as lock loss so we don't overwrite fresh data on save.
          if (r.meta.status !== 429 && r.meta.status !== 503) {
            onHeartbeatLost("Lost contact with the lock service.");
          }
        }
      } catch {
        // Network blip — leave the drawer open; the next tick may recover.
      }
    }, 15_000);
  }

  function stopHeartbeat() {
    if (lockRenewTimer) { clearInterval(lockRenewTimer); lockRenewTimer = null; }
  }

  function onHeartbeatLost(reason: string) {
    stopHeartbeat();
    toast.error(reason, "Your changes weren't saved. Reopen the row to try again.");
    // Skip the release call — we don't hold the lock any more.
    closeEdit(true);
    refreshLocks();
  }

  async function saveEdit() {
    if (!editingPk || !pkColumn) return;
    savingRow = true;
    try {
      // The user can't see or edit masked columns, so we must not echo the
      // mask sentinel back as either the new value or the optimistic-lock
      // snapshot — that would overwrite the real value / trigger a false stale conflict.
      const cleanData = stripMasked(editForm);
      const cleanVersion = stripMasked(editingRow ?? {});
      const result = await api.engine.tables.updateRow(connId, tableName, editingPk, { data: cleanData, row_version: cleanVersion, ...epochGuard() }, rowOpParams());
      if (result.ok) {
        toast.success("Row updated");
        lastUndoTarget = { pk: editingPk, label: `Undo edit to row ${editingPk.slice(0, 8)}…` };
        startUndoTimer();
        await closeEdit(true);
        await loadRows(true);
      } else if (result.meta.status === 409) {
        handleUpdateConflict(result);
      } else {
        showScopedError(result.meta.status, "Save failed", result.error.error ?? "");
      }
    } catch { toast.error("Network error"); }
    finally { savingRow = false; }
  }

  function handleUpdateConflict(failure: ApiFailure) {
    const c = interpret409(failure);
    switch (c.kind) {
      case "lock": {
        const who = c.holder?.user_email ?? "another user";
        const when = c.holder?.claimed_at
          ? ` since ${new Date(c.holder.claimed_at).toLocaleTimeString()}`
          : "";
        toast.error(`Locked by ${who}${when}`, "Wait for them to finish and try again.");
        break;
      }
      case "stale_row": {
        const cols = c.conflicts.map((x) => x.column).filter(Boolean).join(", ");
        toast.error(
          "Row changed since you opened it",
          cols ? `Conflicting columns: ${cols}. Refresh to see the latest values.` : "Refresh to see the latest values.",
        );
        // Refresh so the next edit sees the current row values.
        loadRows(true);
        break;
      }
      case "fk": {
        const detail = [c.column ? `column "${c.column}"` : null, c.constraint ? `constraint ${c.constraint}` : null]
          .filter(Boolean)
          .join(" · ");
        toast.error("Foreign key violation", detail || c.message);
        break;
      }
      case "duplicate": {
        toast.error("Duplicate value", c.constraint ? `Violates ${c.constraint}.` : c.message);
        break;
      }
      case "stale_schema": {
        toast.warning("Schema changed", "Refreshing to pick up the latest table shape.");
        refreshAfterStaleSchema();
        break;
      }
      default:
        toast.error("Save failed", c.message);
    }
  }

  async function closeEdit(skipRelease = false) {
    if (!skipRelease && editingPk) await api.engine.tables.releaseLock(connId, tableName, editingPk, { schema_name: schemaName }).catch(() => {});
    stopHeartbeat();
    editingRow = null; editingPk = null; editForm = {};
    drawerMode = null;
  }

  async function insertRow() {
    insertingRow = true;
    try {
      const result = await api.engine.tables.insertRow(connId, tableName, { data: insertForm, ...epochGuard() }, schemaName);
      if (result.ok) { toast.success("Row added"); showInsert = false; insertForm = {}; drawerMode = null; await loadRows(true); }
      else if (result.meta.status === 409) handleInsertConflict(result);
      else showScopedError(result.meta.status, "Insert failed", result.error.error ?? "");
    } catch { toast.error("Network error"); }
    finally { insertingRow = false; }
  }

  function handleInsertConflict(failure: ApiFailure) {
    const c = interpret409(failure);
    switch (c.kind) {
      case "duplicate":
        toast.error("Duplicate value", c.constraint ? `Violates ${c.constraint}.` : c.message);
        break;
      case "fk":
        toast.error(
          "Referenced row is missing",
          c.column ? `Column "${c.column}" points at a row that doesn't exist.` : c.message,
        );
        break;
      case "stale_schema":
        toast.warning("Schema changed", "Refreshing to pick up the latest table shape.");
        refreshAfterStaleSchema();
        break;
      default:
        toast.error("Insert failed", c.message);
    }
  }

  function closeInsert() {
    showInsert = false; insertForm = {}; drawerMode = null;
  }

  async function deleteRow(row: Row) {
    const pk = getPk(row);
    if (!pk) return;
    rowMenu = null;
    try {
      // Phase 1: preview. Doc's contract: "Call with confirmed=false (default)
      // to preview what would be deleted. Show the preview to the user."
      const preview = await api.engine.tables.deleteRow(connId, tableName, pk, { ...rowOpParams(), confirmed: false });
      if (!preview.ok) {
        showScopedError(preview.meta.status, "Couldn't preview delete", preview.error.error ?? "");
        return;
      }
      if (preview.data.confirmed !== false) return;
      deleteConfirm = { row, pk, preview: preview.data.row, message: preview.data.message, executing: false };
    } catch { toast.error("Network error"); }
  }

  async function executeSingleDelete() {
    if (!deleteConfirm) return;
    const { row, pk } = deleteConfirm;
    deleteConfirm = { ...deleteConfirm, executing: true };
    try {
      const r = await api.engine.tables.deleteRow(connId, tableName, pk, { ...rowOpParams(), confirmed: true });
      if (r.ok) {
        toast.success("Row deleted");
        deleteConfirm = null;
        await loadRows(true);
      } else if (r.meta.status === 409) {
        const c = interpret409(r);
        deleteConfirm = null;
        cascadeConfirm = { kind: "single", row, pk, reason: c.message, executing: false };
      } else {
        showScopedError(r.meta.status, "Delete failed", r.error.error ?? "");
        deleteConfirm = null;
      }
    } catch {
      toast.error("Network error");
      deleteConfirm = null;
    }
  }

  async function executeCascadeDelete() {
    if (!cascadeConfirm) return;
    cascadeConfirm = { ...cascadeConfirm, executing: true };
    try {
      if (cascadeConfirm.kind === "single") {
        const { pk } = cascadeConfirm;
        const r = await api.engine.tables.deleteRow(connId, tableName, pk, { ...rowOpParams(), confirmed: true, cascade: true });
        if (r.ok) toast.success("Row deleted (cascade)");
        else showScopedError(r.meta.status, "Cascade delete failed", r.error.error ?? "");
        await loadRows(true);
      } else {
        if (!pkColumn) return;
        const { pks } = cascadeConfirm;
        const r = await api.engine.tables.bulkDeleteRows(
          connId, tableName,
          { pk_column: pkColumn, pk_values: pks, confirmed: true, cascade: true },
          schemaName,
        );
        if (r.ok && "deleted" in r.data) {
          toast.success(`Deleted ${r.data.deleted} rows (cascade)`);
          selected.clear();
        } else {
          showScopedError(r.meta.status, "Cascade bulk delete failed");
        }
        await loadRows(true);
      }
    } catch { toast.error("Network error"); }
    finally { cascadeConfirm = null; }
  }

  async function deleteRowFromDrawer() {
    if (!editingRow) return;
    const row = editingRow;
    await closeEdit(true);
    await deleteRow(row);
  }

  async function previewBulkDelete() {
    if (!pkColumn || selected.size === 0) return;
    if (selected.size > BULK_DELETE_MAX) {
      toast.error(
        `Too many rows selected`,
        `The backend caps bulk delete at ${BULK_DELETE_MAX} rows per request. You have ${selected.size} selected.`,
      );
      return;
    }
    const r = await api.engine.tables.bulkDeleteRows(connId, tableName, { pk_column: pkColumn, pk_values: [...selected], confirmed: false }, schemaName);
    if (r.ok && "would_delete" in r.data) { bulkDeletePreview = { would_delete: r.data.would_delete, sample_pks: r.data.sample_pks }; confirmBulkDelete = true; }
    else showScopedError(r.meta.status, "Couldn't preview delete");
  }

  async function executeBulkDelete() {
    if (!pkColumn) return;
    bulkDeleting = true;
    try {
      const pks = [...selected];
      const r = await api.engine.tables.bulkDeleteRows(connId, tableName, { pk_column: pkColumn, pk_values: pks, confirmed: true }, schemaName);
      if (r.ok && "deleted" in r.data) {
        toast.success(`Deleted ${r.data.deleted} rows`);
        selected.clear(); confirmBulkDelete = false; bulkDeletePreview = null;
        await loadRows(true);
      } else if (!r.ok && r.meta.status === 409) {
        const c = interpret409(r);
        confirmBulkDelete = false; bulkDeletePreview = null;
        cascadeConfirm = { kind: "bulk", pks, reason: c.message, executing: false };
      } else {
        showScopedError(r.meta.status, "Bulk delete failed");
      }
    } catch { toast.error("Network error"); }
    finally { bulkDeleting = false; }
  }

  function openBulkUpdate() {
    if (!pkColumn || selected.size === 0) return;
    if (selected.size > BULK_UPDATE_MAX) {
      toast.error(
        `Too many rows selected`,
        `The backend caps bulk update at ${BULK_UPDATE_MAX} rows per request. You have ${selected.size} selected.`,
      );
      return;
    }
    bulkUpdateColumn = "";
    bulkUpdateValue = "";
    bulkUpdatePreview = null;
    bulkUpdateOpen = true;
  }

  function closeBulkUpdate() {
    bulkUpdateOpen = false;
    bulkUpdatePreview = null;
  }

  function buildBulkUpdateRows(): TableRow[] {
    if (!pkColumn || !bulkUpdateColumn) return [];
    // The API expects each row to carry the PK column plus the columns to update.
    // We apply the same value across every selected row (the most common bulk-edit case).
    return [...selected].map((pk) => ({
      [pkColumn as string]: pk,
      [bulkUpdateColumn]: bulkUpdateValue === "" ? null : bulkUpdateValue,
    }));
  }

  async function previewBulkUpdate() {
    if (!pkColumn || !bulkUpdateColumn) return;
    const r = await api.engine.tables.bulkUpdateRows(
      connId, tableName,
      { pk_column: pkColumn, rows: buildBulkUpdateRows(), confirmed: false, ...epochGuard() },
      schemaName,
    );
    if (r.ok && "preview" in r.data) {
      bulkUpdatePreview = { preview: r.data.preview, summary: r.data.summary as Record<string, number> };
    } else if (r.ok) {
      toast.error("Preview unavailable", "Backend returned an executed response for a preview call.");
    } else if (r.meta.status === 409) {
      const c = interpret409(r);
      if (c.kind === "stale_schema") {
        toast.warning("Schema changed", "Refreshing to pick up the latest table shape.");
        refreshAfterStaleSchema();
      } else {
        toast.error("Couldn't preview update", c.message);
      }
    } else {
      showScopedError(r.meta.status, "Couldn't preview update");
    }
  }

  async function executeBulkUpdate() {
    if (!pkColumn || !bulkUpdateColumn) return;
    bulkUpdateExecuting = true;
    try {
      const r = await api.engine.tables.bulkUpdateRows(
        connId, tableName,
        { pk_column: pkColumn, rows: buildBulkUpdateRows(), confirmed: true, ...epochGuard() },
        schemaName,
      );
      if (r.ok && "updated" in r.data) {
        toast.success(`Updated ${r.data.updated} rows`);
        closeBulkUpdate();
        selected.clear();
        await loadRows(true);
      } else if (r.ok) {
        toast.error("Bulk update returned an unexpected shape.");
      } else if (r.meta.status === 409) {
        const c = interpret409(r);
        if (c.kind === "stale_schema") {
          toast.warning("Schema changed", "Refreshing and reopening the preview.");
          await refreshAfterStaleSchema();
        } else if (c.kind === "lock") {
          toast.error("Some rows are locked", c.message);
        } else if (c.kind === "stale_row") {
          toast.error("Row values changed under you", "Refresh and try again.");
          await loadRows(true);
        } else {
          toast.error("Bulk update failed", c.message);
        }
      } else {
        showScopedError(r.meta.status, "Bulk update failed");
      }
    } catch { toast.error("Network error"); }
    finally { bulkUpdateExecuting = false; }
  }

  function startUndoTimer() {
    if (undoTimeout) clearTimeout(undoTimeout);
    undoTimeout = setTimeout(() => { lastUndoTarget = null; }, 8000);
  }

  async function undoLastEdit() {
    if (!lastUndoTarget || !pkColumn) return;
    try {
      const r = await api.engine.tables.undoRow(connId, tableName, lastUndoTarget.pk, rowOpParams());
      if (r.ok) {
        toast.success("Undo successful");
        lastUndoTarget = null;
        // The backend returns the restored row — splice it in instead of a full refetch.
        const restored = r.data.restored_row;
        const pk = String(restored[pkColumn as string] ?? "");
        const idx = pk ? rows.findIndex((row) => String(row[pkColumn as string] ?? "") === pk) : -1;
        if (idx >= 0) rows = [...rows.slice(0, idx), restored, ...rows.slice(idx + 1)];
        else await loadRows(true);
      } else showScopedError(r.meta.status, "Couldn't undo", r.error.error ?? "");
    } catch { toast.error("Network error"); }
  }

  function addFilter() {
    if (!filterCol) return;
    filters = [...filters, { column: filterCol, operator: filterOp, value: filterVal }];
    filterCol = ""; filterVal = ""; showFilterBuilder = false; offset = 0; loadRows();
  }

  function removeFilter(i: number) { filters = filters.filter((_, idx) => idx !== i); offset = 0; loadRows(); }

  function toggleSelectAll() {
    if (!pkColumn) return;
    const pks = processedRows().map(r => getPk(r)).filter(Boolean) as string[];
    if (selected.size === pks.length && pks.every(pk => selected.has(pk))) selected.clear();
    else { selected.clear(); pks.forEach(pk => selected.add(pk)); }
  }

  function toggleSelect(pk: string, e: MouseEvent) { e.stopPropagation(); if (selected.has(pk)) selected.delete(pk); else selected.add(pk); }

  function copyCellValue(val: unknown) {
    if (isMasked(val)) { rowMenu = null; toast.warning("Column is masked", "Sensitive data can't be copied."); return; }
    const text = val == null ? "NULL" : typeof val === "object" ? JSON.stringify(val) : String(val);
    navigator.clipboard?.writeText(text); rowMenu = null; toast.success("Copied");
  }

  function copyRowAsJson(row: Row) {
    // Drop masked columns instead of leaking the mask sentinel into whatever the row gets pasted into.
    navigator.clipboard?.writeText(JSON.stringify(stripMasked(row), null, 2));
    toast.success("Row copied as JSON"); rowMenu = null;
  }

  function cellDisplay(val: unknown): string {
    if (val === null || val === undefined) return "";
    if (typeof val === "object") return JSON.stringify(val);
    return String(val);
  }

  function isNull(val: unknown): boolean { return val === null || val === undefined; }
  function getColWidth(col: string): number { return columnWidths[col] ?? 160; }
  const operators: { value: TableFilterOperator; label: string }[] = [
    { value: "eq", label: "=" }, { value: "neq", label: "≠" },
    { value: "gt", label: ">" }, { value: "gte", label: ">=" },
    { value: "lt", label: "<" }, { value: "lte", label: "<=" },
    { value: "like", label: "LIKE" }, { value: "ilike", label: "ILIKE" },
    { value: "is_null", label: "IS NULL" }, { value: "is_not_null", label: "IS NOT NULL" },
    { value: "in", label: "IN" },
  ];

  const totalPages = $derived(Math.ceil(total / limit));
  const currentPage = $derived(Math.floor(offset / limit) + 1);

  function goPage(p: number) { offset = (p - 1) * limit; loadRows(); }

  function navigateToTableAction(action: "import" | "export") {
    goto(`/w/${slug}/connections/${connId}/tables/${tableName}/${action}`);
  }

  function openInsertDrawer() {
    showInsert = true;
    drawerMode = "add";
    columns.forEach(c => { insertForm[c] = ""; });
  }

  function onRowDblClick(row: Row) {
    if (isReadOnly) return;
    openEdit(row);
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
    if (showInsert) closeInsert();
    else openInsertDrawer();
  }

  export function openFilterBuilder() { showFilterBuilder = !showFilterBuilder; }
  export function clearSearch() { clientSearch = ""; }
  export function triggerUndo() { undoLastEdit(); }
  export function triggerBulkDelete() { previewBulkDelete(); }
  export function triggerBulkUpdate() { openBulkUpdate(); }

  async function refreshLocks() {
    try {
      const r = await api.engine.tables.listLocks(connId, tableName, schemaName);
      if (!r.ok) return;
      const next: Record<string, TableRowLockHolder> = {};
      for (const lock of r.data.locks) {
        next[lock.pk_value] = { user_id: lock.user_id, user_email: lock.user_email, claimed_at: lock.claimed_at };
      }
      activeLocks = next;
    } catch { /* transient */ }
  }

  function applyLockEvent(msg: PubSubRowPresenceEvent) {
    // Ignore events for other connections, schemas, or tables — one WS carries the whole workspace.
    if (msg.connection_id !== connId || msg.schema !== schemaName || msg.table !== tableName) return;
    if (msg.event === "row_lock_claimed" && msg.holder) {
      activeLocks = { ...activeLocks, [msg.pk_value]: {
        user_id: msg.holder.user_id,
        user_email: msg.holder.user_email,
        claimed_at: msg.holder.claimed_at,
      } };
    } else if (msg.event === "row_lock_released") {
      if (!(msg.pk_value in activeLocks)) return;
      const { [msg.pk_value]: _drop, ...rest } = activeLocks;
      activeLocks = rest;
    }
  }

  $effect(() => {
    // Re-run on mount and whenever the selected schema changes (e.g. via the URL's ?schema= param).
    void schemaName;
    offset = 0;
    loadPk();
    loadColumnTypes();
    loadRows();
    refreshLocks();
  });

  // Presence layer: one workspace-wide WS pushes row_lock_claimed / row_lock_released.
  // Subscribing here keeps the "another user is editing" indicators fresh without
  // polling listLocks — the effect above only bootstraps on mount / schema switch.
  $effect(() => {
    const claim = subscribeWorkspaceEvent("row_lock_claimed", (m) => applyLockEvent(m as PubSubRowPresenceEvent));
    const release = subscribeWorkspaceEvent("row_lock_released", (m) => applyLockEvent(m as PubSubRowPresenceEvent));
    return () => { claim(); release(); };
  });

  onDestroy(() => {
    stopHeartbeat();
    if (undoTimeout) clearTimeout(undoTimeout);
    if (editingPk) api.engine.tables.releaseLock(connId, tableName, editingPk, { schema_name: schemaName }).catch(() => {});
  });
</script>

<svelte:window onclick={closeMenus} />

<div class="data-tab">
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
              <path d="M1 2h7M2.5 4.5h4M4 7h1" stroke="currentColor" stroke-width="1" stroke-linecap="round"/>
            </svg>
            <span class="count-val">{filteredCount.toLocaleString()}</span>
            <span class="count-label">filtered</span>
          </span>
        {/if}
      </div>

      <!-- Active sort indicator -->
      {#if clientSortCol}
        <button type="button" class="sort-indicator" onclick={() => { clientSortCol = null; }}>
          <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
            <path d={clientSortDir === "asc" ? "M1 7.5l4-4 4 4" : "M1 3.5l4 4 4-4"} stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
          <span class="mono">{clientSortCol}</span>
          <svg width="9" height="9" viewBox="0 0 9 9" fill="none" class="sort-indicator__remove">
            <path d="M2 2l5 5M7 2L2 7" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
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

      {#if pendingSchemaChanges.length > 0}
        <span class="pending-schema" title={pendingSchemaChanges.map((c) => c.label).join(" • ")}>
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
            <circle cx="5" cy="5" r="4" stroke="currentColor" stroke-width="1"/>
            <path d="M5 3v2.5M5 6.5v.5" stroke="currentColor" stroke-width="1" stroke-linecap="round"/>
          </svg>
          {pendingSchemaChanges.length} pending schema {pendingSchemaChanges.length === 1 ? "change" : "changes"}
        </span>
      {/if}

      {#if hiddenColumns.size > 0}
        <button class="hidden-cols-btn" onclick={() => { hiddenColumns.clear(); }}>
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
            <path d="M1 6s2-4 5-4 5 4 5 4-2 4-5 4-5-4-5-4z" stroke="currentColor" stroke-width="1"/>
            <line x1="2" y1="2" x2="10" y2="10" stroke="currentColor" stroke-width="1" stroke-linecap="round"/>
          </svg>
          {hiddenColumns.size} hidden
        </button>
      {/if}
    </div>

    <div class="data-subtoolbar__center">
      <div class="search-box">
        <svg width="13" height="13" viewBox="0 0 13 13" fill="none" class="search-box__icon">
          <circle cx="5.5" cy="5.5" r="4" stroke="currentColor" stroke-width="1.2"/>
          <path d="M9 9l2.5 2.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
        </svg>
        <input type="text" bind:value={clientSearch} placeholder="Search all columns…" class="search-box__input"/>
        {#if clientSearch}
          <button class="search-box__clear" onclick={() => (clientSearch = "")} aria-label="Clear">
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
              <path d="M2 2l6 6M8 2L2 8" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
            </svg>
          </button>
        {/if}
      </div>
    </div>

    <div class="data-subtoolbar__right">
      {#if selected.size > 0 && !isReadOnly}
        <button class="btn btn--ghost" onclick={openBulkUpdate}>
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
            <path d="M8.5 1.5L10.5 3.5 3.5 10.5H1.5v-2L8.5 1.5z" stroke="currentColor" stroke-width="1"/>
          </svg>
          Edit {selected.size}
        </button>
        <button class="btn btn--danger-soft" onclick={previewBulkDelete} disabled={bulkDeleting}>
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
            <path d="M2 3h8l-.7 6a1 1 0 0 1-1 .9H3.7a1 1 0 0 1-1-.9L2 3z" stroke="currentColor" stroke-width="1"/>
            <path d="M1 3h10M4 3V2h4v1" stroke="currentColor" stroke-width="1" stroke-linecap="round"/>
          </svg>
          Delete {selected.size}
        </button>
      {/if}

      {#if lastUndoTarget}
        <button class="btn btn--undo" onclick={undoLastEdit}>
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
            <path d="M2 6a4 4 0 1 1 1.5 3.1M2 3v3h3" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
          Undo
        </button>
      {/if}

      <button class="btn btn--ghost" onclick={() => showFilterBuilder = !showFilterBuilder}>
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
          <path d="M1 3h10M3 6h6M5 9h2" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
        </svg>
        Filter
        {#if filters.length > 0}<span class="badge">{filters.length}</span>{/if}
      </button>

      <button
        type="button"
        class="btn btn--ghost"
        onclick={() => navigateToTableAction("import")}
      >
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
          <path d="M6 2v6M4 6l2 2 2-2M1 10h10" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        Import
      </button>

      <button
        type="button"
        class="btn btn--ghost"
        onclick={() => navigateToTableAction("export")}
      >
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
          <path d="M6 8V2M4 4L6 2l2 2M1 10h10" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        Export
      </button>

      {#if !isReadOnly}
        <button class="btn btn--primary" onclick={openInsertDrawer}>
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
            <path d="M6 1v10M1 6h10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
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
        <input type="text" bind:value={filterVal} class="filter-input" placeholder="Value…"
          onkeydown={(e) => e.key === "Enter" && addFilter()} />
      {/if}
      <button class="btn btn--primary btn--sm" onclick={addFilter} disabled={!filterCol}>Apply</button>
      <button class="btn btn--ghost btn--sm" onclick={() => showFilterBuilder = false}>×</button>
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
              <div class="skeleton-cell" style="width: {120 + c * 20}px; animation-delay: {(r * 6 + c) * 30}ms"></div>
            {/each}
          </div>
        {/each}
      </div>

    {:else if processedRows().length === 0}
      <div class="empty-state">
        <div class="empty-state__icon">
          <svg width="48" height="48" viewBox="0 0 48 48" fill="none">
            <rect x="4" y="4" width="40" height="40" rx="4" stroke="var(--border-strong)" stroke-width="1.5"/>
            <path d="M4 16h40M16 16v28" stroke="var(--border-strong)" stroke-width="1.5"/>
            <circle cx="36" cy="36" r="10" fill="var(--surface)" stroke="var(--border-strong)" stroke-width="1.5"/>
            <path d="M32 36h8M36 32v8" stroke="var(--text-muted)" stroke-width="1.5" stroke-linecap="round"/>
          </svg>
        </div>
        <p class="empty-state__title">
          {clientSearch || filters.length ? "No rows match your filters" : "No rows yet"}
        </p>
        {#if clientSearch || filters.length}
          <button class="btn btn--ghost btn--sm" onclick={() => { clientSearch = ""; filters = []; loadRows(); }}>
            Clear all filters
          </button>
        {/if}
      </div>

    {:else}
      <div class="spreadsheet" bind:this={tableEl} role="grid" aria-label={`Rows for table ${tableName}`}>
        <div class="ss-head" role="rowgroup">
          <div class="ss-th ss-th--num" role="columnheader">
            {#if pkColumn && !isReadOnly}
              <input type="checkbox" class="check"
                checked={selected.size > 0 && processedRows().every(r => { const pk = getPk(r); return pk ? selected.has(pk) : false; })}
                onchange={toggleSelectAll}/>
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
              role="columnheader" tabindex="-1" draggable="true"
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
                      <path d={clientSortDir === "asc" ? "M2 6.5l3-3 3 3" : "M2 3.5l3 3 3-3"} stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
                    </svg>
                  {:else}
                    <svg width="10" height="10" viewBox="0 0 10 10" fill="none" class="sort-arrow sort-arrow--hint">
                      <path d="M5 2v6M2 5.5l3 3 3-3" stroke="currentColor" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" opacity="0.3"/>
                    </svg>
                  {/if}
                </button>
                <button class="ss-th__menu-btn" type="button" aria-label={`Menu for ${col}`} onclick={(e) => openColMenu(col, e)}>
                  <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
                    <circle cx="5.5" cy="2.5" r="1" fill="currentColor"/>
                    <circle cx="5.5" cy="5.5" r="1" fill="currentColor"/>
                    <circle cx="5.5" cy="8.5" r="1" fill="currentColor"/>
                  </svg>
                </button>
              </div>
              <button type="button" class="resize-handle" aria-label={`Resize ${col}`} onmousedown={(e) => startResize(col, e)}></button>
            </div>
          {/each}
          <div class="ss-th ss-th--actions ss-th--sticky-right" role="columnheader">
            <span class="ss-th__actions-label">Actions</span>
          </div>
        </div>

        <div class="ss-body" role="rowgroup">
          {#each processedRows() as row, rowIdx (pkColumn ? getPk(row) ?? rowIdx : rowIdx)}
            {@const pk = getPk(row)}
            {@const isSelected = pk ? selected.has(pk) : false}
            {@const isLocked = !!pk && pk !== editingPk && pk in activeLocks}
            <div class="ss-row {isSelected ? 'ss-row--selected' : ''} {isLocked ? 'ss-row--locked' : ''}"
              role="row" tabindex="-1"
              ondblclick={() => onRowDblClick(row)}
              oncontextmenu={(e) => openRowMenu(row, e)}>
              <div class="ss-cell ss-cell--num" role="rowheader">
                {#if pkColumn && !isReadOnly && pk}
                  <span class="row-num">{offset + rowIdx + 1}</span>
                  <input type="checkbox" class="check row-check" checked={isSelected} onclick={(e) => pk && toggleSelect(pk, e)}/>
                {:else}
                  <span class="row-num">{offset + rowIdx + 1}</span>
                {/if}
              </div>
              {#each visibleColumns() as col (col)}
                {@const w = getColWidth(col)}
                {@const cellVal = row[col]}
                {@const masked = isMasked(cellVal)}
                <div class="ss-cell {isNull(cellVal) ? 'ss-cell--null' : ''} {col === pkColumn ? 'ss-cell--pk' : ''} {masked ? 'ss-cell--masked' : ''}"
                  class:ss-cell--pinned={pinnedColumns.has(col)}
                  style="width: {w}px; min-width: {w}px;"
                  role="gridcell" tabindex="-1"
                  oncontextmenu={(e) => { e.preventDefault(); e.stopPropagation(); openRowMenu(row, e, col, cellVal); }}>
                  <span class="cell-content" title={masked ? "Sensitive column — value is hidden" : isNull(cellVal) ? "NULL" : String(cellVal)}>
                    {#if isNull(cellVal)}<span class="null-chip">NULL</span>
                    {:else if masked}<span class="mask-chip" aria-label="Sensitive value"><svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true"><rect x="1.5" y="4.5" width="7" height="4.5" rx="0.8" stroke="currentColor" stroke-width="0.9"/><path d="M3 4.5v-1.3a2 2 0 0 1 4 0v1.3" stroke="currentColor" stroke-width="0.9" stroke-linecap="round"/></svg>{cellDisplay(cellVal)}</span>
                    {:else}{cellDisplay(cellVal)}{/if}
                  </span>
                </div>
              {/each}
              <div class="ss-cell ss-cell--actions ss-cell--sticky-right">
                {#if isLocked && pk}
                  <span class="lock-badge" title="Locked by {activeLocks[pk]?.user_email}{activeLocks[pk]?.claimed_at ? ` since ${new Date(activeLocks[pk].claimed_at).toLocaleTimeString()}` : ''}">
                    <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
                      <rect x="0.5" y="4.5" width="10" height="6" rx="1" stroke="var(--warning)" stroke-width="0.9"/>
                      <path d="M3 4.5v-1.5a2.5 2.5 0 0 1 5 0v1.5" stroke="var(--warning)" stroke-width="0.9" stroke-linecap="round"/>
                    </svg>
                  </span>
                {:else if !isReadOnly}
                  <button class="row-action-btn row-action-btn--edit" onclick={() => openEdit(row)} title="Edit row">
                    <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                      <path d="M8.5 1.5L10.5 3.5 3.5 10.5H1.5v-2L8.5 1.5z" stroke="currentColor" stroke-width="1"/>
                    </svg>
                  </button>
                  <button class="row-action-btn row-action-btn--delete" onclick={() => deleteRow(row)} title="Delete row">
                    <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                      <path d="M2 3h8l-.7 6a1 1 0 0 1-1 .9H3.7a1 1 0 0 1-1-.9L2 3z" stroke="currentColor" stroke-width="1"/>
                      <path d="M1 3h10M4 3V2h4v1" stroke="currentColor" stroke-width="1" stroke-linecap="round"/>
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
        <span class="pager__range mono">{offset + 1}–{Math.min(offset + limit, total)} of {total.toLocaleString()}</span>
        {#if isFiltered}<span class="pager__filtered">({filteredCount.toLocaleString()} visible)</span>{/if}
      </div>
      <div class="pager__controls">
        <button class="page-btn" onclick={() => goPage(1)} disabled={currentPage === 1}>«</button>
        <button class="page-btn" onclick={() => goPage(currentPage - 1)} disabled={currentPage === 1}>‹</button>
        <span class="page-current">{currentPage} / {totalPages}</span>
        <button class="page-btn" onclick={() => goPage(currentPage + 1)} disabled={currentPage >= totalPages}>›</button>
        <button class="page-btn" onclick={() => goPage(totalPages)} disabled={currentPage >= totalPages}>»</button>
      </div>
      <div class="pager__limit">
        <label class="pager__limit-label" for="rows-per-page">Rows</label>
        <select id="rows-per-page" bind:value={limit} class="pager__limit-select" onchange={() => { offset = 0; loadRows(); }}>
          {#each [50, 100, 250, 500] as n (n)}<option value={n}>{n}</option>{/each}
        </select>
      </div>
    </div>
  {/if}
</div>

<!-- ── Column context menu ── -->
{#if colMenu}
  <div class="ctx-menu" style="left:{colMenu.x}px; top:{colMenu.y}px;" role="menu" tabindex="-1"
    onclick={(e) => e.stopPropagation()} onkeydown={(e) => e.stopPropagation()}>
    <div class="ctx-menu__header"><span class="mono">{colMenu.col}</span></div>
    <button class="ctx-item" onclick={() => toggleClientSort(colMenu!.col)}>
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
        <path d={clientSortDir === "asc" && clientSortCol === colMenu.col ? "M2 7.5l4-4 4 4" : "M2 4.5l4 4 4-4"} stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
      {clientSortCol === colMenu.col ? (clientSortDir === "asc" ? "Sort Z→A" : "Sort A→Z") : "Sort A→Z"}
    </button>
    {#if clientSortCol === colMenu.col}
      <button class="ctx-item" onclick={() => { clientSortCol = null; colMenu = null; }}>
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
          <path d="M2 2l8 8M10 2L2 10" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
        </svg>
        Clear sort
      </button>
    {/if}
    <div class="ctx-divider"></div>
    <button class="ctx-item" onclick={() => { filterCol = colMenu!.col; showFilterBuilder = true; colMenu = null; }}>
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
        <path d="M1 3h10M3 6h6M5 9h2" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
      </svg>
      Filter by this column
    </button>
    <div class="ctx-divider"></div>
    <button class="ctx-item" onclick={() => togglePinnedColumn(colMenu!.col)}>
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
        <path d="M6 1.5l2 2v2l2.5 2.5-1 1L7 7.5V10l-2 1V7.5L2.5 9l-1-1L4 5.5v-2l2-2z" stroke="currentColor" stroke-width="0.9" stroke-linejoin="round"/>
      </svg>
      {pinnedColumns.has(colMenu.col) ? "Unpin column" : "Pin column"}
    </button>
    <div class="ctx-divider"></div>
    <button class="ctx-item" onclick={() => toggleColumnVisibility(colMenu!.col)}>
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
        <path d="M1 6s2-3.5 5-3.5S11 6 11 6s-2 3.5-5 3.5S1 6 1 6z" stroke="currentColor" stroke-width="1"/>
        {#if hiddenColumns.has(colMenu.col)}<circle cx="6" cy="6" r="1.5" fill="currentColor"/>
        {:else}<line x1="2" y1="2" x2="10" y2="10" stroke="currentColor" stroke-width="1" stroke-linecap="round"/>{/if}
      </svg>
      {hiddenColumns.has(colMenu.col) ? "Show column" : "Hide column"}
    </button>
  </div>
{/if}

<!-- ── Row context menu ── -->
{#if rowMenu}
  <div class="ctx-menu" style="left:{rowMenu.x}px; top:{rowMenu.y}px;" role="menu" tabindex="-1"
    onclick={(e) => e.stopPropagation()} onkeydown={(e) => e.stopPropagation()}>
    {#if !isReadOnly}
      <button class="ctx-item" onclick={() => openEdit(rowMenu!.row)}>
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M8.5 1.5L10.5 3.5 3.5 10.5H1.5v-2L8.5 1.5z" stroke="currentColor" stroke-width="1"/></svg>
        Edit row
      </button>
    {/if}
    {#if rowMenu.col !== undefined}
      <button class="ctx-item" onclick={() => copyCellValue(rowMenu!.value)}>
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
          <rect x="3.5" y="0.5" width="7" height="7" rx="1" stroke="currentColor" stroke-width="1"/>
          <rect x="0.5" y="3.5" width="7" height="7" rx="1" stroke="currentColor" stroke-width="1" fill="var(--surface)"/>
        </svg>
        Copy {rowMenu.col}
      </button>
    {/if}
    <button class="ctx-item" onclick={() => copyRowAsJson(rowMenu!.row)}>
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
        <rect x="3.5" y="0.5" width="7" height="7" rx="1" stroke="currentColor" stroke-width="1"/>
        <rect x="0.5" y="3.5" width="7" height="7" rx="1" stroke="currentColor" stroke-width="1" fill="var(--surface)"/>
      </svg>
      Copy as JSON
    </button>
    {#if !isReadOnly}
      <div class="ctx-divider"></div>
      <button class="ctx-item ctx-item--danger" onclick={() => deleteRow(rowMenu!.row)}>
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
          <path d="M2 3h8l-.7 6a1 1 0 0 1-1 .9H3.7a1 1 0 0 1-1-.9L2 3z" stroke="currentColor" stroke-width="1"/>
          <path d="M1 3h10M4 3V2h4v1" stroke="currentColor" stroke-width="1" stroke-linecap="round"/>
        </svg>
        Delete row
      </button>
    {/if}
  </div>
{/if}

<!-- ── Row drawer (insert + edit, slide-in from right) ── -->
{#if drawerMode === "add"}
  <RowDrawer
    open={showInsert}
    mode="add"
    {tableName}
    {columns}
    {pkColumn}
    {columnTypes}
    {columnTypesLoading}
    bind:form={insertForm}
    pk={null}
    {maskedColumns}
    saving={insertingRow}
    onclose={closeInsert}
    onsave={insertRow}
  />
{:else if drawerMode === "edit"}
  <RowDrawer
    open={!!editingRow}
    mode="edit"
    {tableName}
    {columns}
    {pkColumn}
    {columnTypes}
    {columnTypesLoading}
    bind:form={editForm}
    pk={editingPk}
    {maskedColumns}
    saving={savingRow}
    onclose={() => closeEdit()}
    onsave={saveEdit}
    ondelete={deleteRowFromDrawer}
  />
{/if}

<!-- ── Single-row Delete preview (two-phase) ── -->
{#if deleteConfirm}
  <div class="modal-backdrop" role="presentation" tabindex="-1"
    onclick={() => { if (!deleteConfirm?.executing) deleteConfirm = null; }}
    onkeydown={(e) => e.key === "Escape" && !deleteConfirm?.executing && (deleteConfirm = null)}>
    <div class="modal modal--sm" role="dialog" aria-modal="true" tabindex="-1"
      onclick={(e) => e.stopPropagation()} onkeydown={(e) => e.stopPropagation()}>
      <div class="modal__header"><h2 class="modal__title">Delete row?</h2></div>
      <div class="modal__body">
        <p class="confirm-text">{deleteConfirm.message}</p>
        <div class="preview-table">
          {#each Object.entries(deleteConfirm.preview) as [k, v] (k)}
            <div class="preview-row">
              <span class="preview-key mono">{k}</span>
              <span class="preview-val mono">{v == null ? "NULL" : typeof v === "object" ? JSON.stringify(v) : String(v)}</span>
            </div>
          {/each}
        </div>
      </div>
      <div class="modal__footer">
        <button class="btn btn--ghost" onclick={() => (deleteConfirm = null)} disabled={deleteConfirm.executing}>Cancel</button>
        <button class="btn btn--danger" onclick={executeSingleDelete} disabled={deleteConfirm.executing}>
          {deleteConfirm.executing ? "Deleting…" : "Delete row"}
        </button>
      </div>
    </div>
  </div>
{/if}

<!-- ── Cascade prompt (single or bulk) ── -->
{#if cascadeConfirm}
  <div class="modal-backdrop" role="presentation" tabindex="-1"
    onclick={() => { if (!cascadeConfirm?.executing) cascadeConfirm = null; }}
    onkeydown={(e) => e.key === "Escape" && !cascadeConfirm?.executing && (cascadeConfirm = null)}>
    <div class="modal modal--sm" role="dialog" aria-modal="true" tabindex="-1"
      onclick={(e) => e.stopPropagation()} onkeydown={(e) => e.stopPropagation()}>
      <div class="modal__header"><h2 class="modal__title">Delete blocked by foreign key</h2></div>
      <div class="modal__body">
        <div class="confirm-body">
          <div class="confirm-icon">
            <svg width="32" height="32" viewBox="0 0 32 32" fill="none">
              <path d="M16 3L29 27H3L16 3z" stroke="var(--warning)" stroke-width="1.5" stroke-linejoin="round"/>
              <path d="M16 11v8M16 22v1" stroke="var(--warning)" stroke-width="2" stroke-linecap="round"/>
            </svg>
          </div>
          <div>
            <p class="confirm-text">
              {#if cascadeConfirm.kind === "single"}
                This row is referenced by other records.
              {:else}
                Some of these {cascadeConfirm.pks.length} rows are referenced by other records.
              {/if}
            </p>
            <p class="cascade-reason mono">{cascadeConfirm.reason}</p>
            <p class="cascade-hint">
              Cascade will delete the dependent rows too. Only proceed if you're sure.
            </p>
          </div>
        </div>
      </div>
      <div class="modal__footer">
        <button class="btn btn--ghost" onclick={() => (cascadeConfirm = null)} disabled={cascadeConfirm.executing}>Cancel</button>
        <button class="btn btn--danger" onclick={executeCascadeDelete} disabled={cascadeConfirm.executing}>
          {cascadeConfirm.executing ? "Deleting…" : "Delete with cascade"}
        </button>
      </div>
    </div>
  </div>
{/if}

<!-- ── Bulk Update ── -->
{#if bulkUpdateOpen}
  <div class="modal-backdrop" role="presentation" tabindex="-1"
    onclick={() => { if (!bulkUpdateExecuting) closeBulkUpdate(); }}
    onkeydown={(e) => e.key === "Escape" && !bulkUpdateExecuting && closeBulkUpdate()}>
    <div class="modal" role="dialog" aria-modal="true" tabindex="-1"
      onclick={(e) => e.stopPropagation()} onkeydown={(e) => e.stopPropagation()}>
      <div class="modal__header">
        <h2 class="modal__title">Edit {selected.size} rows</h2>
      </div>
      <div class="modal__body">
        <p class="bulk-update__hint">
          Apply one column change across every selected row. Preview first to see per-row conflicts before committing.
        </p>
        <div class="bulk-update__form">
          <label class="bulk-update__label">
            Column
            <select bind:value={bulkUpdateColumn} class="bulk-update__select mono">
              <option value="">— pick a column —</option>
              {#each columns.filter((c) => c !== pkColumn && !maskedColumns.has(c)) as c (c)}
                <option value={c}>{c}</option>
              {/each}
            </select>
          </label>
          <div class="bulk-update__label">
            New value
            {#if bulkUpdateKind && bulkUpdateKind !== "interval"}
              {#key bulkUpdateColumn}
                <TemporalField kind={bulkUpdateKind} bind:value={bulkUpdateValue} id="bulk-update-temporal" />
              {/key}
              <span class="bulk-update__meta mono">{columnTypes[bulkUpdateColumn]}</span>
            {:else}
              <input
                type="text"
                class="bulk-update__input mono"
                bind:value={bulkUpdateValue}
                placeholder="Leave empty for NULL"
              />
            {/if}
          </div>
        </div>
        {#if bulkUpdatePreview}
          <div class="bulk-update__summary">
            {#each Object.entries(bulkUpdatePreview.summary) as [k, n] (k)}
              <span class="summary-pill summary-pill--{k}">
                <span class="mono">{n}</span> {k.replace("_", " ")}
              </span>
            {/each}
          </div>
          <div class="bulk-update__preview">
            {#each bulkUpdatePreview.preview.slice(0, 100) as item (String(item.pk))}
              <div class="preview-item preview-item--{item.status}">
                <span class="mono preview-pk">{String(item.pk)}</span>
                <span class="preview-status">{item.status}</span>
                {#if item.lock_holder}
                  <span class="preview-hint">by {item.lock_holder.user_email}</span>
                {/if}
                {#if item.stale_conflicts && item.stale_conflicts.length}
                  <span class="preview-hint">conflicts: {item.stale_conflicts.map((c) => c.column).join(", ")}</span>
                {/if}
              </div>
            {/each}
            {#if bulkUpdatePreview.preview.length > 100}
              <p class="preview-hint">… and {bulkUpdatePreview.preview.length - 100} more.</p>
            {/if}
          </div>
        {/if}
      </div>
      <div class="modal__footer">
        <button class="btn btn--ghost" onclick={closeBulkUpdate} disabled={bulkUpdateExecuting}>Cancel</button>
        {#if !bulkUpdatePreview}
          <button class="btn btn--primary" onclick={previewBulkUpdate} disabled={!bulkUpdateColumn}>
            Preview changes
          </button>
        {:else}
          <button class="btn btn--ghost" onclick={() => (bulkUpdatePreview = null)}>Back</button>
          <button class="btn btn--primary" onclick={executeBulkUpdate} disabled={bulkUpdateExecuting || (bulkUpdatePreview.summary.would_update ?? 0) === 0}>
            {bulkUpdateExecuting ? "Updating…" : `Update ${bulkUpdatePreview.summary.would_update ?? 0} rows`}
          </button>
        {/if}
      </div>
    </div>
  </div>
{/if}

<!-- ── Bulk Delete Confirm ── -->
{#if confirmBulkDelete && bulkDeletePreview}
  <div class="modal-backdrop" role="presentation" tabindex="-1"
    onclick={() => { confirmBulkDelete = false; }}
    onkeydown={(e) => e.key === "Escape" && (confirmBulkDelete = false)}>
    <div class="modal modal--sm" role="dialog" aria-modal="true" tabindex="-1"
      onclick={(e) => e.stopPropagation()} onkeydown={(e) => e.stopPropagation()}>
      <div class="modal__header"><h2 class="modal__title">Confirm delete</h2></div>
      <div class="modal__body">
        <div class="confirm-body">
          <div class="confirm-icon">
            <svg width="32" height="32" viewBox="0 0 32 32" fill="none">
              <path d="M16 3L29 27H3L16 3z" stroke="var(--error)" stroke-width="1.5" stroke-linejoin="round"/>
              <path d="M16 11v8M16 22v1" stroke="var(--error)" stroke-width="2" stroke-linecap="round"/>
            </svg>
          </div>
          <p class="confirm-text">
            Permanently delete <strong>{bulkDeletePreview.would_delete} rows</strong>? This cannot be undone.
          </p>
        </div>
      </div>
      <div class="modal__footer">
        <button class="btn btn--ghost" onclick={() => { confirmBulkDelete = false; bulkDeletePreview = null; }}>Cancel</button>
        <button class="btn btn--danger" onclick={executeBulkDelete} disabled={bulkDeleting}>
          {bulkDeleting ? "Deleting…" : `Delete ${bulkDeletePreview.would_delete} rows`}
        </button>
      </div>
    </div>
  </div>
{/if}

<style>
  .data-tab { display: flex; flex-direction: column; height: 100%; min-height: 0; font-size: 0.8125rem; }

  /* Sub-toolbar */
  .data-subtoolbar {
    display: flex; align-items: center; gap: 0.75rem;
    padding: 0.4375rem 0.875rem;
    background: var(--surface); border-bottom: 1px solid var(--border);
    flex-shrink: 0; flex-wrap: wrap; min-height: 44px;
  }
  .data-subtoolbar__left { display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap; }
  .data-subtoolbar__center { flex: 1; display: flex; justify-content: center; }
  .data-subtoolbar__right { display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap; margin-left: auto; }

  .count-group { display: flex; align-items: center; gap: 4px; }
  .count-pill {
    display: inline-flex; align-items: center; gap: 3px;
    padding: 1px 7px; background: var(--surface-subtle);
    border: 1px solid var(--border); border-radius: 999px; font-size: 0.6875rem; color: var(--text-muted);
  }
  .count-pill--filtered { background: var(--brand-subtle); border-color: var(--brand-border); color: var(--brand); }
  .count-val { font-family: var(--font-mono); font-weight: 700; color: inherit; }
  .count-label { opacity: 0.7; }

  .sort-indicator {
    display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px;
    background: var(--brand-subtle); border: 1px solid var(--brand-border);
    border-radius: 999px; font-size: 0.75rem; color: var(--brand);
    cursor: pointer; transition: all 0.12s; user-select: none; font: inherit;
  }
  .sort-indicator:hover { background: color-mix(in oklab, var(--brand) 15%, transparent); }
  .sort-indicator__remove { opacity: 0.5; }

  .filter-chips { display: flex; gap: 4px; flex-wrap: wrap; }
  .filter-chip {
    display: inline-flex; align-items: center; gap: 3px; padding: 1px 6px;
    background: var(--brand-subtle); border: 1px solid var(--brand-border);
    border-radius: 999px; font-size: 0.6875rem; color: var(--brand);
  }
  .filter-chip__op { opacity: 0.7; }
  .filter-chip__remove { background: none; border: none; cursor: pointer; color: var(--brand); opacity: 0.6; padding: 0 1px; font-size: 0.875rem; line-height: 1; }
  .filter-chip__remove:hover { opacity: 1; }

  .hidden-cols-btn {
    display: inline-flex; align-items: center; gap: 5px; padding: 2px 8px;
    background: var(--surface-subtle); border: 1px solid var(--border);
    border-radius: 999px; font-size: 0.75rem; color: var(--text-muted); cursor: pointer; transition: all 0.12s;
  }
  .hidden-cols-btn:hover { border-color: var(--brand); color: var(--brand); background: var(--brand-subtle); }

  .pending-schema {
    display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px;
    background: color-mix(in oklab, var(--warning) 12%, var(--surface));
    border: 1px solid var(--warning-border); border-radius: 999px;
    font-size: 0.6875rem; color: var(--warning);
  }

  .search-box { position: relative; display: flex; align-items: center; max-width: 280px; width: 100%; }
  .search-box__icon { position: absolute; left: 9px; color: var(--text-muted); pointer-events: none; }
  .search-box__input {
    width: 100%; padding: 0.375rem 1.875rem 0.375rem 2rem;
    font-size: 0.8125rem; font-family: var(--font-sans); color: var(--text-primary);
    background: var(--surface-subtle); border: 1px solid var(--border);
    border-radius: var(--radius-md); outline: none; transition: border-color 0.15s, background 0.15s;
  }
  .search-box__input:focus { border-color: var(--brand); background: var(--surface); }
  .search-box__input::placeholder { color: var(--text-muted); }
  .search-box__clear {
    position: absolute; right: 7px; background: none; border: none; cursor: pointer;
    color: var(--text-muted); display: flex; padding: 2px; border-radius: 3px; transition: color 0.12s;
  }
  .search-box__clear:hover { color: var(--text-primary); }

  /* Buttons */
  .btn {
    display: inline-flex; align-items: center; gap: 5px; padding: 0.3125rem 0.625rem;
    font-family: var(--font-sans); font-size: 0.8125rem; font-weight: 500;
    border-radius: var(--radius-md); cursor: pointer; border: 1px solid transparent;
    white-space: nowrap; transition: all 0.12s; text-decoration: none;
  }
  .btn--primary { background: var(--brand); color: #fff; border-color: var(--brand); box-shadow: 0 1px 4px color-mix(in oklab, var(--brand) 20%, transparent); }
  .btn--primary:hover:not(:disabled) { background: var(--brand-hover); border-color: var(--brand-hover); }
  .btn--ghost { background: var(--surface); color: var(--text-secondary); border-color: var(--border); }
  .btn--ghost:hover { border-color: var(--border-strong); color: var(--text-primary); }
  .btn--danger-soft { background: var(--error-subtle); color: var(--error); border-color: var(--error-border); }
  .btn--danger-soft:hover { background: color-mix(in oklab, var(--error) 15%, transparent); }
  .btn--danger { background: var(--error); color: #fff; border-color: var(--error); }
  .btn--danger:hover:not(:disabled) { filter: brightness(1.1); }
  .btn--undo { background: var(--info-subtle); color: var(--info); border-color: var(--info-border); animation: pulse-glow 2.5s ease-in-out infinite; }
  .btn--sm { padding: 0.1875rem 0.5rem; font-size: 0.75rem; }
  .btn:disabled { opacity: 0.5; cursor: not-allowed; }
  @keyframes pulse-glow {
    0%, 100% { box-shadow: 0 0 0 0 color-mix(in oklab, var(--info) 0%, transparent); }
    50% { box-shadow: 0 0 0 3px color-mix(in oklab, var(--info) 25%, transparent); }
  }

  .badge { display: inline-flex; align-items: center; justify-content: center; width: 16px; height: 16px; background: var(--brand); color: #fff; font-size: 0.5625rem; font-weight: 700; border-radius: 50%; }

  /* Filter bar */
  .filter-bar {
    display: flex; align-items: center; gap: 0.5rem; padding: 0.5rem 0.875rem;
    background: color-mix(in oklab, var(--brand) 4%, var(--surface));
    border-bottom: 1px solid var(--brand-border); flex-shrink: 0; flex-wrap: wrap;
  }
  .filter-select { padding: 0.3125rem 0.625rem; font-family: var(--font-sans); font-size: 0.8125rem; color: var(--text-primary); background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-sm); outline: none; cursor: pointer; }
  .filter-select:focus { border-color: var(--brand); }
  .filter-select--sm { min-width: 80px; }
  .filter-input { padding: 0.3125rem 0.625rem; flex: 1; min-width: 100px; font-family: var(--font-mono); font-size: 0.8125rem; color: var(--text-primary); background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-sm); outline: none; }
  .filter-input:focus { border-color: var(--brand); }

  /* Grid */
  .grid-wrap { flex: 1; min-height: 0; overflow: auto; position: relative; }

  .spreadsheet { display: flex; flex-direction: column; min-width: fit-content; }

  .ss-head { display: flex; position: sticky; top: 0; z-index: 20; background: var(--surface-subtle); border-bottom: 2px solid var(--border-strong); }

  .ss-th { position: relative; display: flex; align-items: stretch; flex-shrink: 0; border-right: 1px solid var(--border); user-select: none; background: var(--surface-subtle); }
  .ss-th--num { width: 52px; min-width: 52px; max-width: 52px; display: flex; align-items: center; justify-content: center; font-size: 0.6875rem; font-weight: 600; color: var(--text-muted); }
  .ss-th--sorted { background: color-mix(in oklab, var(--brand) 6%, var(--surface-subtle)); }
  .ss-th--pinned { background: color-mix(in oklab, var(--warning) 7%, var(--surface-subtle)); }
  .ss-th--drag-over { background: color-mix(in oklab, var(--brand) 10%, var(--surface-subtle)); box-shadow: inset 2px 0 0 var(--brand); }
  .ss-th__inner { display: flex; align-items: center; flex: 1; min-width: 0; padding: 0 0.375rem; gap: 2px; }
  .ss-th__label { display: flex; align-items: center; gap: 5px; flex: 1; min-width: 0; background: none; border: none; cursor: pointer; padding: 0.4375rem 0.25rem; text-align: left; font-family: var(--font-sans); font-size: 0.6875rem; font-weight: 600; color: var(--text-secondary); text-transform: uppercase; letter-spacing: 0.04em; transition: color 0.12s; }
  .ss-th__label:hover { color: var(--text-primary); }
  .ss-th--sorted .ss-th__label { color: var(--brand); }
  .ss-th__name { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; flex: 1; min-width: 0; }
  .pk-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--warning); flex-shrink: 0; }
  .pin-dot { width: 6px; height: 6px; border-radius: 1px; background: var(--brand); flex-shrink: 0; transform: rotate(45deg); }
  .sort-arrow { flex-shrink: 0; transition: opacity 0.12s; }
  .sort-arrow--hint { opacity: 0; }
  .ss-th:hover .sort-arrow--hint { opacity: 1; }
  .ss-th__menu-btn { width: 20px; height: 20px; border-radius: 3px; background: none; border: none; cursor: pointer; color: var(--text-muted); display: flex; align-items: center; justify-content: center; opacity: 0; flex-shrink: 0; transition: opacity 0.12s, background 0.12s; }
  .ss-th:hover .ss-th__menu-btn { opacity: 1; }
  .ss-th__menu-btn:hover { background: var(--border); color: var(--text-primary); }
  .ss-th--actions, .ss-cell--sticky-right { position: sticky; right: 0; z-index: 10; box-shadow: -2px 0 8px rgba(0,0,0,0.08); border-left: 1px solid var(--border); border-right: none; }
  .ss-th--actions { width: 72px; min-width: 72px; max-width: 72px; display: flex; align-items: center; justify-content: center; background: var(--surface-subtle); z-index: 25; }
  .ss-th__actions-label { font-size: 0.5625rem; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--text-muted); }
  .resize-handle { position: absolute; right: 0; top: 0; bottom: 0; width: 4px; cursor: col-resize; background: transparent; z-index: 5; transition: background 0.12s; border: none; padding: 0; }
  .resize-handle:hover { background: var(--brand); }

  .ss-body { display: flex; flex-direction: column; }
  .ss-row { display: flex; align-items: stretch; border-bottom: 1px solid var(--border); transition: background 0.08s; min-height: 32px; }
  .ss-row:hover { background: var(--surface-subtle); }
  .ss-row:hover .ss-cell--sticky-right { background: var(--surface-subtle); }
  .ss-row--selected { background: color-mix(in oklab, var(--brand) 6%, transparent) !important; }
  .ss-row--selected .ss-cell--sticky-right { background: color-mix(in oklab, var(--brand) 6%, var(--surface)) !important; }
  .ss-row--locked { background: color-mix(in oklab, var(--warning) 5%, transparent) !important; }

  .ss-cell { display: flex; align-items: center; padding: 0 0.625rem; border-right: 1px solid var(--border); font-family: var(--font-mono); font-size: 0.75rem; color: var(--text-primary); flex-shrink: 0; overflow: hidden; cursor: default; min-height: 32px; }
  .ss-cell--num { width: 52px; min-width: 52px; max-width: 52px; display: flex; align-items: center; justify-content: center; padding: 0; position: relative; }
  .row-num { font-size: 0.625rem; color: var(--text-muted); font-family: var(--font-mono); user-select: none; position: absolute; }
  .check { accent-color: var(--brand); cursor: pointer; width: 13px; height: 13px; }
  .row-check { opacity: 0; position: absolute; transition: opacity 0.1s; }
  .ss-row:hover .row-check, .ss-row--selected .row-check { opacity: 1; }
  .ss-row:hover .row-num, .ss-row--selected .row-num { opacity: 0; }
  .ss-cell--null { color: var(--text-muted); }
  .ss-cell--pk { background: color-mix(in oklab, var(--warning) 4%, transparent); }
  .ss-cell--pinned { background: color-mix(in oklab, var(--brand) 4%, transparent); }
  .ss-cell--masked { background: repeating-linear-gradient(135deg, var(--surface) 0 6px, var(--surface-subtle) 6px 12px); cursor: not-allowed; }
  .cell-content { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; width: 100%; }
  .null-chip { font-family: var(--font-sans); font-size: 0.5625rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; color: var(--text-muted); opacity: 0.5; background: var(--surface-subtle); border: 1px solid var(--border); padding: 0 4px; border-radius: 2px; }
  .mask-chip { display: inline-flex; align-items: center; gap: 4px; font-family: var(--font-mono); color: var(--text-muted); letter-spacing: 0.15em; }
  .ss-cell--actions { width: 72px; min-width: 72px; max-width: 72px; display: flex; align-items: center; justify-content: center; gap: 2px; background: var(--surface); border-right: none; }
  .row-action-btn { width: 24px; height: 24px; border-radius: 4px; background: none; border: none; cursor: pointer; display: flex; align-items: center; justify-content: center; color: var(--text-muted); opacity: 0; transition: opacity 0.1s, background 0.1s, color 0.1s; }
  .ss-row:hover .row-action-btn { opacity: 1; }
  .row-action-btn--edit:hover { color: var(--brand); background: var(--brand-subtle); }
  .row-action-btn--delete:hover { color: var(--error); background: var(--error-subtle); }
  .lock-badge { display: flex; align-items: center; justify-content: center; color: var(--warning); opacity: 0.7; }

  /* Skeleton */
  .grid-skeleton { padding: 0; min-width: 100%; }
  .skeleton-head { display: flex; gap: 0; height: 36px; background: var(--surface-subtle); border-bottom: 2px solid var(--border-strong); }
  .skeleton-th { height: 100%; flex-shrink: 0; border-right: 1px solid var(--border); background: linear-gradient(90deg, var(--surface-subtle) 25%, var(--border) 50%, var(--surface-subtle) 75%); background-size: 200% 100%; animation: shimmer 1.5s ease-in-out infinite; }
  .skeleton-row { display: flex; gap: 0; border-bottom: 1px solid var(--border); height: 32px; }
  .skeleton-cell { height: 100%; flex-shrink: 0; border-right: 1px solid var(--border); padding: 0 0.625rem; display: flex; align-items: center; }
  .skeleton-cell::after { content: ""; display: block; height: 10px; width: 70%; border-radius: 2px; background: linear-gradient(90deg, var(--surface-subtle) 25%, var(--border) 50%, var(--surface-subtle) 75%); background-size: 200% 100%; animation: shimmer 1.5s ease-in-out infinite; }
  @keyframes shimmer { 0% { background-position: 200% 0; } 100% { background-position: -200% 0; } }

  /* Empty state */
  .empty-state { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 0.875rem; padding: 5rem 2rem; text-align: center; }
  .empty-state__icon { opacity: 0.5; }
  .empty-state__title { font-size: 1rem; font-weight: 600; color: var(--text-primary); margin: 0; }

  /* Pagination */
  .pager { display: flex; align-items: center; gap: 1rem; padding: 0.4375rem 0.875rem; background: var(--surface); border-top: 1px solid var(--border); flex-shrink: 0; flex-wrap: wrap; min-height: 38px; }
  .pager__info { display: flex; align-items: center; gap: 6px; }
  .pager__range { font-family: var(--font-mono); font-size: 0.75rem; color: var(--text-secondary); }
  .pager__filtered { font-size: 0.75rem; color: var(--brand); }
  .pager__controls { display: flex; align-items: center; gap: 3px; margin: 0 auto; }
  .page-btn { width: 26px; height: 26px; border-radius: var(--radius-sm); background: var(--surface); border: 1px solid var(--border); color: var(--text-secondary); cursor: pointer; font-size: 0.8125rem; display: flex; align-items: center; justify-content: center; font-family: var(--font-sans); transition: all 0.12s; }
  .page-btn:hover:not(:disabled) { border-color: var(--border-strong); color: var(--text-primary); }
  .page-btn:disabled { opacity: 0.35; cursor: not-allowed; }
  .page-current { font-size: 0.75rem; font-family: var(--font-mono); color: var(--text-muted); padding: 0 0.5rem; }
  .pager__limit { display: flex; align-items: center; gap: 5px; }
  .pager__limit-label { font-size: 0.75rem; color: var(--text-muted); }
  .pager__limit-select { padding: 0.1875rem 0.5rem; font-size: 0.75rem; font-family: var(--font-mono); color: var(--text-primary); background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-sm); outline: none; cursor: pointer; }

  /* Context menus */
  .ctx-menu { position: fixed; z-index: 9999; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-lg); box-shadow: var(--shadow-lg); min-width: 180px; padding: 0.25rem; animation: ctx-in 0.1s ease both; }
  @keyframes ctx-in { from { opacity: 0; transform: scale(0.97) translateY(-3px); } to { opacity: 1; transform: scale(1) translateY(0); } }
  .ctx-menu__header { padding: 0.375rem 0.625rem 0.25rem; font-size: 0.6875rem; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; color: var(--text-muted); }
  .ctx-item { display: flex; align-items: center; gap: 8px; width: 100%; padding: 0.4375rem 0.625rem; background: none; border: none; cursor: pointer; font-family: var(--font-sans); font-size: 0.8125rem; color: var(--text-secondary); border-radius: var(--radius-sm); text-align: left; transition: background 0.1s, color 0.1s; }
  .ctx-item:hover { background: var(--surface-subtle); color: var(--text-primary); }
  .ctx-item--danger { color: var(--error); }
  .ctx-item--danger:hover { background: var(--error-subtle); color: var(--error); }
  .ctx-divider { height: 1px; background: var(--border); margin: 0.25rem 0; }

  /* Modals */
  .modal-backdrop { position: fixed; inset: 0; background: rgba(0,0,0,0.4); z-index: var(--z-modal); display: flex; align-items: center; justify-content: center; padding: 1.5rem; backdrop-filter: blur(2px); animation: fade-in 0.15s ease both; }
  @keyframes fade-in { from { opacity: 0; } to { opacity: 1; } }
  .modal { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-xl); width: 100%; max-width: 560px; max-height: calc(100dvh - 3rem); overflow: hidden; display: flex; flex-direction: column; box-shadow: var(--shadow-xl); animation: modal-in 0.18s var(--ease-out) both; }
  .modal--sm { max-width: 400px; }
  @keyframes modal-in { from { transform: scale(0.96); opacity: 0; } to { transform: scale(1); opacity: 1; } }
  .modal__header { display: flex; align-items: center; justify-content: space-between; padding: 1rem 1.25rem; border-bottom: 1px solid var(--border); flex-shrink: 0; }
  .modal__title { font-size: 0.9375rem; font-weight: 700; color: var(--text-primary); margin: 0; }
  .modal__body { flex: 1; overflow-y: auto; padding: 1.25rem; }
  .modal__footer { display: flex; align-items: center; justify-content: flex-end; gap: 0.5rem; padding: 0.875rem 1.25rem; border-top: 1px solid var(--border); background: var(--surface-subtle); flex-shrink: 0; }

  .confirm-body { display: flex; flex-direction: column; align-items: center; gap: 1rem; text-align: center; padding: 1rem 0; }
  .confirm-text { font-size: 0.9375rem; color: var(--text-secondary); margin: 0; line-height: 1.6; }
  .confirm-text strong { color: var(--text-primary); }
  .cascade-reason { margin: 6px 0; padding: 6px 8px; background: var(--surface-subtle); border: 1px solid var(--border); border-radius: 4px; font-size: 0.75rem; color: var(--text-secondary); word-break: break-word; }
  .cascade-hint { margin: 4px 0 0; font-size: 0.75rem; color: var(--text-muted); }

  .preview-table { margin-top: 0.75rem; border: 1px solid var(--border); border-radius: var(--radius-sm); max-height: 240px; overflow-y: auto; }
  .preview-row { display: flex; gap: 8px; padding: 4px 8px; border-bottom: 1px solid var(--border); font-size: 0.75rem; }
  .preview-row:last-child { border-bottom: none; }
  .preview-key { color: var(--text-muted); min-width: 100px; }
  .preview-val { color: var(--text-primary); word-break: break-all; flex: 1; }

  .bulk-update__hint { margin: 0 0 0.875rem; font-size: 0.8125rem; color: var(--text-muted); line-height: 1.5; }
  .bulk-update__form { display: grid; grid-template-columns: 1fr 1fr; gap: 0.75rem; margin-bottom: 0.75rem; }
  .bulk-update__label { display: flex; flex-direction: column; gap: 4px; font-size: 0.75rem; color: var(--text-muted); font-weight: 500; }
  .bulk-update__select, .bulk-update__input { padding: 0.4375rem 0.625rem; font-size: 0.8125rem; color: var(--text-primary); background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-sm); outline: none; }
  .bulk-update__select:focus, .bulk-update__input:focus { border-color: var(--brand); }
  .bulk-update__meta { font-size: 0.6875rem; color: var(--text-muted); }

  .bulk-update__summary { display: flex; gap: 6px; margin: 0.75rem 0; flex-wrap: wrap; }
  .summary-pill { display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px; border-radius: 999px; font-size: 0.6875rem; border: 1px solid var(--border); background: var(--surface-subtle); color: var(--text-muted); text-transform: capitalize; }
  .summary-pill--would_update { background: color-mix(in oklab, var(--success) 10%, var(--surface)); border-color: color-mix(in oklab, var(--success) 30%, transparent); color: var(--success); }
  .summary-pill--locked { background: color-mix(in oklab, var(--warning) 12%, var(--surface)); border-color: var(--warning-border); color: var(--warning); }
  .summary-pill--stale { background: color-mix(in oklab, var(--warning) 12%, var(--surface)); border-color: var(--warning-border); color: var(--warning); }
  .summary-pill--not_found { background: color-mix(in oklab, var(--error) 10%, var(--surface)); border-color: var(--error-border); color: var(--error); }

  .bulk-update__preview { border: 1px solid var(--border); border-radius: var(--radius-sm); max-height: 260px; overflow-y: auto; }
  .preview-item { display: flex; align-items: center; gap: 8px; padding: 4px 8px; font-size: 0.75rem; border-bottom: 1px solid var(--border); }
  .preview-item:last-child { border-bottom: none; }
  .preview-item--locked { background: color-mix(in oklab, var(--warning) 5%, transparent); }
  .preview-item--stale { background: color-mix(in oklab, var(--warning) 5%, transparent); }
  .preview-item--not_found { background: color-mix(in oklab, var(--error) 5%, transparent); }
  .preview-pk { color: var(--text-primary); min-width: 100px; }
  .preview-status { color: var(--text-secondary); text-transform: capitalize; font-size: 0.6875rem; }
  .preview-hint { color: var(--text-muted); font-size: 0.6875rem; margin: 0; }

  .mono { font-family: var(--font-mono); }

  @media (max-width: 768px) {
    .data-subtoolbar { padding: 0.375rem 0.75rem; }
    .data-subtoolbar__center { order: 3; flex-basis: 100%; }
    .search-box { max-width: 100%; }
    .pager { padding: 0.375rem 0.75rem; flex-direction: column; align-items: flex-start; gap: 0.375rem; }
    .pager__controls { margin: 0; }
    .modal { max-width: calc(100% - 2rem); }
  }
</style>
