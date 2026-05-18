<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/tables/[tableName]/import/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { goto } from "$app/navigation";
  import { onMount, onDestroy } from "svelte";
  import {
    createCalyphantApi,
    schemaEpochFieldsFromResponse,
    staleSchemaResponseFromFailure,
  } from "$lib/api";
  import type { ApiFailure } from "$lib/api";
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
    CreateTableRequest,
    ImportInitResponse,
    ImportSchemaChangeOffer,
    PendingSchemaChange,
    RowWriteEpochFields,
    SchemaEpochsResponse,
  } from "$lib/api";

  const api = createCalyphantApi({ baseUrl: "/api/v1" });

  const conn = $derived($page.data?.connection);
  const slug = $derived($page.data?.workspaceSlug as string);
  const connId = $derived($page.data?.connectionId as string);
  const tableName = $derived($page.params.tableName);

  // ── State ──
  type ImportPhase =
    | "idle"
    | "parsing"
    | "mapping"
    | "schema_required"
    | "importing"
    | "done"
    | "error";

  let phase = $state<ImportPhase>("idle");
  let dragOver = $state(false);
  let fileInput = $state<HTMLInputElement | undefined>(undefined);
  let selectedFile = $state<File | null>(null);

  // Parsed data
  let parsedHeaders = $state<string[]>([]);
  let parsedRows = $state<string[][]>([]);
  let totalRowCount = $state(0);
  let parseError = $state("");
  let hasHeader = $state(true);

  // Column mapping: parsedHeader → dbColumn (null = skip)
  let columnMap = $state<Record<string, string | null>>({});
  let dbColumns = $state<string[]>([]);
  let loadingColumns = $state(false);

  // Import progress
  let importSessionId = $state<string | null>(null);
  let chunkSize = $state(5000);
  let chunksTotal = $state(0);
  let chunksDone = $state(0);
  let rowsInserted = $state(0);
  let importError = $state("");
  let importSchemaState = $state<ImportInitResponse | null>(null);
  let schemaEpochs = $state<SchemaEpochsResponse | null>(null);
  let schemaEpochMetadata = $state<ImportInitResponse["schema_epoch_metadata"] | null>(null);
  let missingColumnDefinitions = $state<Record<string, CreateTableRequest["columns"][number]>>({});
  let schemaActionBusy = $state<string | null>(null);
  let pendingChanges = $state<PendingSchemaChange[]>([]);
  let applyStatusState = $state<ApplyLeaseState | null>(null);
  let applyStatusTimer: ReturnType<typeof setInterval> | null = null;
  let pollingApplyStatus = $state(false);
  let aborted = $state(false);
  let abortController = $state<AbortController | null>(null);

  const CHUNK_SIZE = 5000;
  const connectionApplyLeaseActive = $derived(isApplyLeaseActive(applyStatusState));

  function scopedErrorMessage(status: number | undefined, fallback: string): string {
    const scoped = workspaceScopedStatusMessage(status);
    if (scoped) toast.error(scoped.title, scoped.message);
    return scoped?.message ?? fallback;
  }

  async function loadPendingChanges() {
    if (!connId || !tableName) return;
    const result = await api.engine.schema.pendingChanges(connId, {
      schema_name: "public",
      table_name: tableName,
    });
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
      if (!schemaActionBusy && !isApplyLeaseActive(state)) stopApplyStatusPolling();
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
      "Schema change in progress",
      "Wait for the active apply lease before importing or registering import schema changes."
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

  // ── Load DB columns ──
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

  async function loadDbColumns() {
    if (!connId || !tableName) return;
    loadingColumns = true;
    try {
      // Use schema API to get column names
      const r = await api.engine.schema.table(connId, tableName);
      if (r.ok) {
        dbColumns = r.data.columns.map((c) => c.name);
        if (r.data.schema_epochs) schemaEpochs = r.data.schema_epochs;
        else if (r.data.schema_epoch != null || r.data.object_schema_epochs) {
          schemaEpochs = {
            schema_name: r.data.schema,
            table_name: r.data.name,
            schema_epoch: r.data.schema_epoch ?? 0,
            object_schema_epochs: r.data.object_schema_epochs ?? [],
          };
        }
      } else {
        // Fall back to querying a row
        const r2 = await api.engine.tables.queryRows(connId, tableName, { limit: 1 });
        if (r2.ok) dbColumns = r2.data.columns;
      }
    } catch {
      // silent — user can type column names
    } finally {
      loadingColumns = false;
    }
    await loadSchemaEpochs();
  }

  // ── File handling ──
  function handleDrop(e: DragEvent) {
    e.preventDefault();
    dragOver = false;
    const file = e.dataTransfer?.files[0];
    if (file) processFile(file);
  }

  function handleFileSelect(e: Event) {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) processFile(file);
  }

  async function processFile(file: File) {
    selectedFile = file;
    phase = "parsing";
    parseError = "";
    parsedHeaders = [];
    parsedRows = [];

    const ext = file.name.split(".").pop()?.toLowerCase();
    if (!ext || !["csv", "tsv", "xlsx", "xls"].includes(ext)) {
      parseError = "Only CSV, TSV, XLSX, and XLS files are supported.";
      phase = "idle";
      return;
    }

    try {
      if (ext === "csv" || ext === "tsv") {
        await parseCSV(file, ext === "tsv" ? "\t" : ",");
      } else {
        await parseExcel(file);
      }
    } catch (err) {
      parseError = err instanceof Error ? err.message : "Parsing failed.";
      phase = "idle";
    }
  }

  async function parseCSV(file: File, delimiter: string) {
    const text = await file.text();
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    if (lines.length === 0) throw new Error("File is empty.");

    const parse = (line: string) => {
      const result: string[] = [];
      let cur = "";
      let inQ = false;
      for (let i = 0; i < line.length; i++) {
        const c = line[i];
        if (c === '"') {
          if (inQ && line[i + 1] === '"') {
            cur += '"';
            i++;
          } else inQ = !inQ;
        } else if (c === delimiter && !inQ) {
          result.push(cur.trim());
          cur = "";
        } else {
          cur += c;
        }
      }
      result.push(cur.trim());
      return result;
    };

    const allRows = lines.map(parse);
    if (hasHeader) {
      parsedHeaders = allRows[0];
      parsedRows = allRows.slice(1).filter((r) => r.some((c) => c !== ""));
    } else {
      // Generate generic column names when there is no header row
      parsedHeaders = allRows[0].map((_, i) => `column_${i + 1}`);
      parsedRows = allRows.filter((r) => r.some((c) => c !== ""));
    }
    totalRowCount = parsedRows.length;

    initColumnMap();
    phase = "mapping";
  }

  async function parseExcel(file: File) {
    // Dynamically import SheetJS
    const XLSX = await import("xlsx").catch(() => null);
    if (!XLSX) throw new Error("Excel parsing library not available. Try CSV export instead.");

    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: "array" });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const data: string[][] = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" });

    if (data.length === 0) throw new Error("Sheet is empty.");
    if (hasHeader) {
      parsedHeaders = (data[0] as unknown[]).map(String);
      parsedRows = data
        .slice(1)
        .map((r) => (r as unknown[]).map(String))
        .filter((r) => r.some((c) => c !== ""));
    } else {
      // Generate generic column names when there is no header row
      parsedHeaders = (data[0] as unknown[]).map((_, i) => `column_${i + 1}`);
      parsedRows = data
        .map((r) => (r as unknown[]).map(String))
        .filter((r) => r.some((c) => c !== ""));
    }
    totalRowCount = parsedRows.length;

    initColumnMap();
    phase = "mapping";
  }

  function initColumnMap() {
    const map: Record<string, string | null> = {};
    parsedHeaders.forEach((h) => {
      // Try to auto-match by name (case-insensitive)
      const match = dbColumns.find((c) => c.toLowerCase() === h.toLowerCase());
      map[h] = match ?? null;
    });
    columnMap = map;
  }

  function currentImportColumns(): string[] {
    return Object.entries(columnMap)
      .filter(([, value]) => value !== null)
      .map(([, value]) => value!);
  }

  function mappedColumnDefinitions(): CreateTableRequest["columns"] {
    return currentImportColumns().map((name) => ({
      ...(missingColumnDefinitions[name] ?? {}),
      name,
      data_type: missingColumnDefinitions[name]?.data_type ?? "text",
      nullable: missingColumnDefinitions[name]?.nullable ?? true,
    }));
  }

  function missingColumnsForRequiredOffers(): string[] {
    return [
      ...new Set(
        (importSchemaState?.required_schema_changes ?? []).flatMap((offer) =>
          Array.isArray(offer.missing_column_definitions) ? offer.missing_column_definitions : []
        )
      ),
    ];
  }

  function definitionsForMissingColumns(): CreateTableRequest["columns"] {
    const requiredMissing = missingColumnsForRequiredOffers();
    if (requiredMissing.length === 0) return Object.values(missingColumnDefinitions);
    return requiredMissing.map((name) =>
      missingColumnDefinitions[name]
        ? { ...missingColumnDefinitions[name], name }
        : { name, data_type: "text", nullable: true }
    );
  }

  function normalizeImportInitFromFailure(failure: ApiFailure): ImportInitResponse | null {
    const detail =
      failure.error.detail && typeof failure.error.detail === "object"
        ? (failure.error.detail as Record<string, unknown>)
        : null;
    const payload = detail ?? (failure.error as unknown as Record<string, unknown>);

    const status = typeof payload.status === "string" ? payload.status : null;
    const code = typeof payload.code === "string" ? payload.code : failure.error.code;
    const required = Array.isArray(payload.required_schema_changes)
      ? (payload.required_schema_changes as ImportSchemaChangeOffer[])
      : [];
    const optional = Array.isArray(payload.optional_schema_changes)
      ? (payload.optional_schema_changes as ImportSchemaChangeOffer[])
      : [];

    if (code !== "IMPORT_SCHEMA_NOT_READY" && status !== "schema_changes_required") {
      return null;
    }

    return {
      import_session_id:
        typeof payload.import_session_id === "string" ? payload.import_session_id : null,
      chunk_size_limit:
        typeof payload.chunk_size_limit === "number" ? payload.chunk_size_limit : CHUNK_SIZE,
      status: "schema_changes_required",
      message:
        typeof payload.message === "string"
          ? payload.message
          : failure.error.error || "Import schema is not ready.",
      required_schema_changes: required,
      optional_schema_changes: optional,
      schema_epoch_metadata:
        payload.schema_epoch_metadata && typeof payload.schema_epoch_metadata === "object"
          ? (payload.schema_epoch_metadata as ImportInitResponse["schema_epoch_metadata"])
          : undefined,
    };
  }

  function postImportIndexes(): NonNullable<CreateTableRequest["indexes"]> {
    return (importSchemaState?.optional_schema_changes ?? []).flatMap((offer) => {
      const indexes = offer.indexes ?? offer.post_import_indexes;
      return Array.isArray(indexes) ? indexes : [];
    }) as NonNullable<CreateTableRequest["indexes"]>;
  }

  function offerValue(offer: ImportSchemaChangeOffer, key: string): string | null {
    const value = offer[key];
    if (typeof value === "string" && value.length > 0) return value;
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
    return null;
  }

  function offerRegistrationValue(offer: ImportSchemaChangeOffer, key: string): string | null {
    const registration = offer.registration;
    if (!registration || typeof registration !== "object") return null;
    const value = (registration as Record<string, unknown>)[key];
    if (typeof value === "string" && value.length > 0) return value;
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
    return null;
  }

  function offerMigrationId(offer: ImportSchemaChangeOffer): string | null {
    return (
      offerRegistrationValue(offer, "migration_id") ??
      offerValue(offer, "migration_id") ??
      offerValue(offer, "id")
    );
  }

  function offerMigrationLabel(offer: ImportSchemaChangeOffer): string | null {
    return (
      offerRegistrationValue(offer, "migration_label") ??
      offerRegistrationValue(offer, "label") ??
      offerValue(offer, "migration_label") ??
      offer.label ??
      null
    );
  }

  function offerMigrationVersion(offer: ImportSchemaChangeOffer): string | null {
    return (
      offerRegistrationValue(offer, "migration_version") ?? offerValue(offer, "migration_version")
    );
  }

  function offerDetails(offer: ImportSchemaChangeOffer): string {
    const { registration: _registration, ...rest } = offer;
    return JSON.stringify(rest, null, 2);
  }

  function collectMissingColumnDefinitions(response: ImportInitResponse | null) {
    const next = { ...missingColumnDefinitions };
    for (const offer of response?.required_schema_changes ?? []) {
      for (const column of offer.missing_column_definitions ?? []) {
        next[column] ??= { name: column, data_type: "text", nullable: true };
      }
    }
    missingColumnDefinitions = next;
  }

  function migrationApplyHref(migrationId: string): string {
    return `/w/${slug}/connections/${connId}/migrations/${migrationId}`;
  }

  function setSchemaRequiredState(response: ImportInitResponse, fallbackMessage?: string) {
    importSchemaState = response;
    schemaEpochMetadata = response.schema_epoch_metadata ?? null;
    collectMissingColumnDefinitions(response);
    importError =
      response.message ?? fallbackMessage ?? "Schema changes are required before importing.";
    phase = "schema_required";
  }

  function importReadyForChunks(
    response: ImportInitResponse | null
  ): response is ImportInitResponse & {
    status: "ready_for_chunks";
    import_session_id: string;
  } {
    return response?.status === "ready_for_chunks" && Boolean(response.import_session_id);
  }

  function importReadinessEpochFields(): RowWriteEpochFields {
    if (!schemaEpochMetadata)
      return schemaEpochFieldsFromResponse(schemaEpochs, tableName, "public");
    return schemaEpochFieldsFromResponse(
      {
        schema_name: "public",
        table_name: tableName,
        schema_epoch: schemaEpochMetadata.schema_epoch,
        object_schema_epochs: schemaEpochMetadata.object_schema_epochs,
      } as unknown as SchemaEpochsResponse,
      tableName,
      "public"
    );
  }

  function requiredOfferReviewHref(offer: ImportSchemaChangeOffer): string {
    const target = offerMigrationId(offer) ?? offerMigrationVersion(offer);
    return target ? migrationApplyHref(target) : `/w/${slug}/connections/${connId}/migrations`;
  }

  function updateMissingColumnDefinition(
    column: string,
    patch: Partial<CreateTableRequest["columns"][number]>
  ) {
    missingColumnDefinitions = {
      ...missingColumnDefinitions,
      [column]: {
        ...(missingColumnDefinitions[column] ?? {
          name: column,
          data_type: "text",
          nullable: true,
        }),
        ...patch,
      },
    };
  }

  async function rerunInit() {
    await loadSchemaEpochs();
    await startImport();
  }

  async function runSchemaSuggestionAction(
    kind: "missing_columns" | "create_table" | "post_indexes"
  ) {
    if (!connId || !tableName || schemaActionBusy || !(await ensureApplyLeaseAvailable())) return;
    schemaActionBusy = kind;
    startApplyStatusPolling();
    try {
      const epochFields = schemaEpochFieldsFromResponse(schemaEpochs, tableName, "public");
      const missingDefinitions = definitionsForMissingColumns();
      const importTableDefinitions = mappedColumnDefinitions();
      const indexes = postImportIndexes();

      const result =
        kind === "missing_columns"
          ? await api.engine.tables.addImportMissingColumns(connId, {
              table_name: tableName,
              schema_name: "public",
              columns: missingDefinitions.length ? missingDefinitions : importTableDefinitions,
              migration_label: `Add import columns for ${tableName}`,
              apply_mode: "pending",
              ...epochFields,
            })
          : kind === "create_table"
            ? await api.engine.tables.createImportTable(connId, {
                table_name: tableName,
                schema_name: "public",
                columns: importTableDefinitions,
                if_not_exists: true,
                migration_label: `Create import table ${tableName}`,
                apply_mode: "pending",
                ...epochFields,
              })
            : await api.engine.tables.addPostImportIndexes(connId, {
                table_name: tableName,
                schema_name: "public",
                indexes,
                post_import_indexes: indexes,
                migration_label: `Add post-import indexes for ${tableName}`,
                apply_mode: "pending",
                ...epochFields,
              });

      if (result.ok) {
        toast.success(
          "Schema migration registered",
          result.data.migration_label ??
            result.data.message ??
            "Review or apply it before importing."
        );
        await rerunInit();
      } else {
        toast.error("Schema action failed", result.error.error);
      }
    } finally {
      schemaActionBusy = null;
      await refreshApplyStatus();
    }
  }

  // ── Start import ──
  async function startImport() {
    if (!(await ensureApplyLeaseAvailable())) return;
    if (!connId || !tableName) {
      toast.error("Missing connection or table information.");
      return;
    }

    const mappedColumns = Object.entries(columnMap)
      .filter(([, v]) => v !== null)
      .map(([k]) => k);

    if (mappedColumns.length === 0) {
      toast.error("Map at least one column before importing.");
      return;
    }

    const dbCols = mappedColumns.map((h) => columnMap[h]!);
    const collectedDefinitions = definitionsForMissingColumns();
    const suggestedPostImportIndexes = postImportIndexes();

    phase = "importing";
    aborted = false;
    abortController = new AbortController();
    importError = "";
    importSchemaState = null;
    schemaEpochMetadata = null;
    rowsInserted = 0;
    chunksDone = 0;

    // Init session first so we can use server-provided chunk_size_limit
    const initResult = await api.engine.tables.initImport(connId, {
      table_name: tableName,
      columns: dbCols,
      total_expected_rows: totalRowCount,
      column_definitions: collectedDefinitions.length ? collectedDefinitions : undefined,
      post_import_indexes: suggestedPostImportIndexes.length
        ? suggestedPostImportIndexes
        : undefined,
      apply_mode: "pending",
      ...schemaEpochFieldsFromResponse(schemaEpochs, tableName, "public"),
    });

    if (!initResult.ok) {
      const notReady = normalizeImportInitFromFailure(initResult);
      if (notReady) {
        setSchemaRequiredState(notReady, "Import schema is not ready for chunks yet.");
        return;
      }

      const stale = staleSchemaResponseFromFailure(initResult);
      if (stale) {
        importSchemaState = stale as unknown as ImportInitResponse;
        importError =
          stale.message ?? "Schema changed since this import was prepared. Refresh and try again.";
      } else {
        importError = scopedErrorMessage(
          initResult.meta.status,
          initResult.error.error ?? "Failed to start import session."
        );
      }
      phase = "error";
      return;
    }

    importSchemaState = initResult.data;

    if (initResult.data.status === "schema_changes_required") {
      setSchemaRequiredState(
        initResult.data,
        "Schema changes are required before this import can continue."
      );
      return;
    }

    if (!importReadyForChunks(initResult.data)) {
      importError =
        initResult.data.status === "ready_for_chunks"
          ? "Import session was not created. Rerun the readiness check before uploading chunks."
          : `Unsupported import init status: ${initResult.data.status}`;
      phase = "error";
      return;
    }

    schemaEpochMetadata = initResult.data.schema_epoch_metadata ?? null;
    importSessionId = initResult.data.import_session_id;
    chunkSize = initResult.data.chunk_size_limit;

    // Build chunks using the server-provided chunk size
    const effectiveChunkSize = chunkSize ?? CHUNK_SIZE;
    const chunks: Record<string, unknown>[][] = [];
    for (let i = 0; i < parsedRows.length; i += effectiveChunkSize) {
      const slice = parsedRows.slice(i, i + effectiveChunkSize);
      chunks.push(
        slice.map((row) => {
          const obj: Record<string, unknown> = {};
          parsedHeaders.forEach((h, hi) => {
            const dbCol = columnMap[h];
            if (dbCol) obj[dbCol] = row[hi] === "" ? null : row[hi];
          });
          return obj;
        })
      );
    }
    chunksTotal = chunks.length;

    // Stream chunks
    for (let i = 0; i < chunks.length; i++) {
      if (aborted || abortController.signal.aborted) break;

      const chunk = chunks[i];
      if (!importReadyForChunks(importSchemaState) || !importSessionId) {
        importError = "Import chunks are blocked until the readiness contract is ready_for_chunks.";
        phase = "error";
        return;
      }

      const result = await api.engine.tables.importChunk(connId, {
        import_session_id: importSessionId,
        chunk_index: i,
        rows: chunk,
        ...importReadinessEpochFields(),
      });

      if (!result.ok) {
        const notReady = normalizeImportInitFromFailure(result);
        if (notReady) {
          setSchemaRequiredState(notReady, "Import schema changed before all chunks uploaded.");
          return;
        }
        if (result.meta.status === 402) {
          importError = "Row limit reached on your current plan. Upgrade to import more rows.";
        } else if (result.meta.status === 429) {
          importError = "Another import is already running on this database. Try again shortly.";
        } else {
          importError = scopedErrorMessage(
            result.meta.status,
            result.error.error ?? "Chunk upload failed."
          );
        }
        phase = "error";
        return;
      }

      chunksDone = i + 1;
      rowsInserted += result.data.inserted;
    }

    if (!aborted) {
      phase = "done";
      toast.success(
        "Import complete",
        `${rowsInserted.toLocaleString()} rows imported into ${tableName}.`
      );
    }
  }

  function abort() {
    aborted = true;
    abortController?.abort();
    phase = "idle";
    toast.info("Import cancelled");
  }

  async function refreshSchemaAndReset() {
    await Promise.all([
      loadDbColumns(),
      loadSchemaEpochs(),
      loadPendingChanges(),
      refreshApplyStatus(),
    ]);
    reset();
  }

  function reset() {
    phase = "idle";
    selectedFile = null;
    parsedHeaders = [];
    parsedRows = [];
    totalRowCount = 0;
    parseError = "";
    columnMap = {};
    importSessionId = null;
    chunksDone = 0;
    chunksTotal = 0;
    rowsInserted = 0;
    importError = "";
    importSchemaState = null;
    schemaEpochMetadata = null;
    missingColumnDefinitions = {};
    aborted = false;
  }

  const progress = $derived(chunksTotal > 0 ? Math.round((chunksDone / chunksTotal) * 100) : 0);

  const mappedCount = $derived(Object.values(columnMap).filter(Boolean).length);

  // Preview rows (first 5)
  const previewRows = $derived(parsedRows.slice(0, 5));

  function fmtNum(n: number) {
    return n.toLocaleString();
  }

  onMount(async () => {
    await Promise.all([
      loadDbColumns(),
      loadSchemaEpochs(),
      loadPendingChanges(),
      refreshApplyStatus(),
    ]);
    addSchemaLifecycleListeners(handleLifecycleEvent);
  });

  onDestroy(() => {
    abortController?.abort();
    stopApplyStatusPolling();
    removeSchemaLifecycleListeners(handleLifecycleEvent);
  });
</script>

<svelte:head>
  <title>Import — {tableName} — {conn?.name ?? ""}</title>
</svelte:head>

<div class="import-page">
  <PendingChangeBanners
    changes={pendingChanges}
    connectionId={connId}
    workspaceSlug={slug}
    title="Import table pending changes"
    emptyTitle=""
    onrefresh={loadPendingChanges}
  />
  <!-- Header -->
  <div class="page-header">
    <div class="page-header__left">
      <button
        class="back-btn"
        onclick={() => goto(`/w/${slug}/connections/${connId}/tables/${tableName}`)}
        aria-label="Back to table"
      >
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
          <path
            d="M9 2L4 7l5 5"
            stroke="currentColor"
            stroke-width="1.3"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </button>
      <div class="page-header__titles">
        <p class="page-header__breadcrumb">
          <span class="mono">{tableName}</span> / Import
        </p>
        <h1 class="page-header__title">Import data</h1>
      </div>
    </div>

    {#if phase !== "idle" && phase !== "parsing"}
      <button class="btn-ghost-sm" onclick={reset}>Start over</button>
    {/if}
  </div>

  <!-- Content -->
  <div class="import-body">
    <!-- PHASE: idle / drop zone -->
    {#if phase === "idle" || phase === "parsing"}
      <div class="section">
        <div class="section__head">
          <div class="step-badge">1</div>
          <div>
            <h2 class="section__title">Upload your file</h2>
            <p class="section__sub">CSV, TSV, Excel (XLSX/XLS) — up to 1MB per chunk</p>
          </div>
        </div>

        {#if parseError}
          <div class="alert alert--error">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <circle cx="7" cy="7" r="5.5" stroke="currentColor" stroke-width="1.2" />
              <path
                d="M7 4.5v3M7 9.5v.5"
                stroke="currentColor"
                stroke-width="1.3"
                stroke-linecap="round"
              />
            </svg>
            {parseError}
          </div>
        {/if}

        <!-- Drop zone -->
        <div
          class="dropzone {dragOver ? 'dropzone--active' : ''} {phase === 'parsing'
            ? 'dropzone--loading'
            : ''}"
          ondragover={(e) => {
            e.preventDefault();
            dragOver = true;
          }}
          ondragleave={() => (dragOver = false)}
          ondrop={handleDrop}
          onclick={() => fileInput?.click()}
          role="button"
          tabindex="0"
          onkeydown={(e) => e.key === "Enter" && fileInput?.click()}
          aria-label="Upload file"
        >
          {#if phase === "parsing"}
            <div class="dropzone__spinner">
              <svg width="36" height="36" viewBox="0 0 36 36" fill="none" class="spin">
                <circle cx="18" cy="18" r="14" stroke="var(--border)" stroke-width="2.5" />
                <path
                  d="M18 4a14 14 0 0 1 14 14"
                  stroke="var(--brand)"
                  stroke-width="2.5"
                  stroke-linecap="round"
                />
              </svg>
            </div>
            <p class="dropzone__label">Parsing file…</p>
          {:else}
            <div class="dropzone__icon">
              <svg width="32" height="32" viewBox="0 0 32 32" fill="none">
                <rect
                  x="4"
                  y="2"
                  width="20"
                  height="26"
                  rx="2"
                  stroke="var(--border-strong)"
                  stroke-width="1.5"
                />
                <path
                  d="M20 2v6h6"
                  stroke="var(--border-strong)"
                  stroke-width="1.5"
                  stroke-linejoin="round"
                />
                <path
                  d="M16 14v8M12 18l4-4 4 4"
                  stroke="var(--brand)"
                  stroke-width="1.5"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
            </div>
            <p class="dropzone__label">
              {dragOver ? "Drop it here" : "Drag & drop your file here"}
            </p>
            <p class="dropzone__sub">or <span class="dropzone__link">click to browse</span></p>
            <div class="dropzone__formats">
              {#each ["CSV", "TSV", "XLSX", "XLS"] as fmt (fmt)}
                <span class="fmt-chip">{fmt}</span>
              {/each}
            </div>
          {/if}
        </div>

        <input
          bind:this={fileInput}
          type="file"
          accept=".csv,.tsv,.xlsx,.xls"
          class="sr-only"
          onchange={handleFileSelect}
        />

        <!-- Header toggle -->
        <label class="header-toggle">
          <input type="checkbox" bind:checked={hasHeader} id="has-header-checkbox" />
          <span class="header-toggle__label">First row contains column headers</span>
        </label>

        <!-- Info boxes -->
        <div class="info-grid">
          <div class="info-box">
            <div class="info-box__icon">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                <path
                  d="M8 2v8M5 7l3 3 3-3"
                  stroke="var(--brand)"
                  stroke-width="1.3"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
                <path
                  d="M2 13h12"
                  stroke="var(--brand)"
                  stroke-width="1.3"
                  stroke-linecap="round"
                />
              </svg>
            </div>
            <div>
              <p class="info-box__label">5,000 rows per chunk</p>
              <p class="info-box__desc">
                We split your file automatically — no limit on total size
              </p>
            </div>
          </div>
          <div class="info-box">
            <div class="info-box__icon">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                <path
                  d="M2 8h12M9 4l4 4-4 4"
                  stroke="var(--success)"
                  stroke-width="1.3"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
            </div>
            <div>
              <p class="info-box__label">Column mapping</p>
              <p class="info-box__desc">
                Map your file columns to table columns — skip anything you don't need
              </p>
            </div>
          </div>
          <div class="info-box">
            <div class="info-box__icon">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                <circle cx="8" cy="8" r="6" stroke="var(--warning)" stroke-width="1.3" />
                <path
                  d="M8 5v3.5M8 10.5v.5"
                  stroke="var(--warning)"
                  stroke-width="1.3"
                  stroke-linecap="round"
                />
              </svg>
            </div>
            <div>
              <p class="info-box__label">First row = headers</p>
              <p class="info-box__desc">
                Your file should have column names in row 1 — we use them for mapping
              </p>
            </div>
          </div>
        </div>
      </div>

      <!-- PHASE: mapping -->
    {:else if phase === "mapping"}
      <div class="section">
        <div class="section__head">
          <div class="step-badge step-badge--done">✓</div>
          <div>
            <h2 class="section__title">File parsed</h2>
            <p class="section__sub">
              <strong class="mono">{selectedFile?.name}</strong>
              — {fmtNum(totalRowCount)} rows, {parsedHeaders.length} columns found
            </p>
          </div>
        </div>
      </div>

      <div class="section">
        <div class="section__head">
          <div class="step-badge">2</div>
          <div>
            <h2 class="section__title">Map your columns</h2>
            <p class="section__sub">
              Match each file column to a database column — or skip columns you don't want.
              {#if loadingColumns}<span class="loading-text">Loading table columns…</span>{/if}
            </p>
          </div>
        </div>

        <!-- Column mapping table -->
        <div class="mapping-table">
          <div class="mapping-table__head">
            <span>File column</span>
            <span>Maps to (database column)</span>
            <span>Preview</span>
          </div>
          {#each parsedHeaders as header (header)}
            <div class="mapping-row">
              <div class="mapping-row__file-col">
                <div class="col-icon">
                  <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                    <rect
                      x="0.5"
                      y="0.5"
                      width="11"
                      height="11"
                      rx="1"
                      stroke="var(--dv-column)"
                      stroke-width="0.9"
                    />
                    <path d="M0.5 4h11" stroke="var(--dv-column)" stroke-width="0.9" />
                  </svg>
                </div>
                <span class="mono col-name-text">{header}</span>
              </div>

              <div class="mapping-row__arrow">
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                  <path
                    d="M3 8h10M9 4l4 4-4 4"
                    stroke="var(--text-muted)"
                    stroke-width="1.2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                </svg>
              </div>

              <div class="mapping-row__db-col">
                {#if dbColumns.length > 0}
                  <select
                    class="col-select {columnMap[header]
                      ? 'col-select--mapped'
                      : 'col-select--skip'}"
                    bind:value={columnMap[header]}
                  >
                    <option value={null}>— skip this column —</option>
                    {#each dbColumns as dbCol (dbCol)}
                      <option value={dbCol}>{dbCol}</option>
                    {/each}
                  </select>
                {:else}
                  <input
                    type="text"
                    class="col-input {columnMap[header] ? 'col-input--mapped' : ''}"
                    bind:value={columnMap[header]}
                    placeholder="db column name (blank = skip)"
                  />
                {/if}
              </div>

              <div class="mapping-row__preview">
                {#if previewRows[0]?.[parsedHeaders.indexOf(header)] !== undefined}
                  <span class="preview-val" title={previewRows[0][parsedHeaders.indexOf(header)]}>
                    {#if previewRows[0][parsedHeaders.indexOf(header)]}
                      {previewRows[0][parsedHeaders.indexOf(header)]}
                    {:else}
                      <em>empty</em>
                    {/if}
                  </span>
                {/if}
              </div>
            </div>
          {/each}
        </div>

        <!-- Preview table -->
        {#if previewRows.length > 0}
          <details class="preview-details">
            <summary class="preview-summary">
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                <path
                  d="M3 4.5l3 3 3-3"
                  stroke="currentColor"
                  stroke-width="1.2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
              Preview first {previewRows.length} rows
            </summary>
            <div class="preview-table-wrap">
              <table class="preview-table">
                <thead>
                  <tr>
                    {#each parsedHeaders as h (h)}
                      <th class={columnMap[h] ? "" : "th--skipped"}>{h}</th>
                    {/each}
                  </tr>
                </thead>
                <tbody>
                  {#each previewRows as row, ri (ri)}
                    <tr>
                      {#each parsedHeaders as h, hi (hi)}
                        <td class={columnMap[h] ? "" : "td--skipped"}>
                          {#if row[hi]}
                            {row[hi]}
                          {:else}
                            <span class="null-val">empty</span>
                          {/if}
                        </td>
                      {/each}
                    </tr>
                  {/each}
                </tbody>
              </table>
            </div>
          </details>
        {/if}

        <div class="mapping-actions">
          <div class="mapping-stats">
            <span class="stat-pill stat-pill--brand">{mappedCount} mapped</span>
            <span class="stat-pill">{parsedHeaders.length - mappedCount} skipped</span>
            <span class="stat-pill">{fmtNum(totalRowCount)} rows to import</span>
          </div>
          <button
            class="btn-import"
            onclick={startImport}
            disabled={mappedCount === 0 || connectionApplyLeaseActive}
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path
                d="M7 2v8M4 7l3 3 3-3"
                stroke="currentColor"
                stroke-width="1.4"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
              <path d="M1 12h12" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
            </svg>
            Import {fmtNum(totalRowCount)} rows
          </button>
        </div>
      </div>

      <!-- PHASE: schema changes required -->
    {:else if phase === "schema_required"}
      <div class="section">
        <div class="section__head">
          <div class="step-badge step-badge--warn">!</div>
          <div>
            <h2 class="section__title">Schema changes required</h2>
            <p class="section__sub">
              {importError || "Review and apply the schema changes before uploading chunks."}
            </p>
          </div>
        </div>

        {#if importSchemaState}
          <SchemaChangeStatePanel response={importSchemaState} title="Import readiness contract" />
        {/if}

        {#if schemaEpochMetadata}
          <details class="schema-epoch-metadata">
            <summary>Cached schema epoch metadata</summary>
            <pre>{JSON.stringify(schemaEpochMetadata, null, 2)}</pre>
          </details>
        {/if}

        {#if Object.keys(missingColumnDefinitions).length > 0}
          <div class="schema-action-card">
            <div>
              <h3 class="schema-action-title">Missing column definitions</h3>
              <p class="schema-action-sub">
                Choose definitions for columns the backend marked as required, then register the
                missing-column migration and rerun readiness.
              </p>
            </div>
            <div class="missing-columns-grid">
              {#each Object.entries(missingColumnDefinitions) as [column, definition] (column)}
                <div class="missing-column-row">
                  <label class="schema-field">
                    <span>Column</span>
                    <input class="schema-input mono" value={column} disabled />
                  </label>
                  <label class="schema-field">
                    <span>Type</span>
                    <input
                      class="schema-input mono"
                      value={definition.data_type}
                      oninput={(event) =>
                        updateMissingColumnDefinition(column, {
                          data_type: (event.currentTarget as HTMLInputElement).value || "text",
                        })}
                    />
                  </label>
                  <label class="schema-field schema-field--check">
                    <input
                      type="checkbox"
                      checked={definition.nullable !== false}
                      onchange={(event) =>
                        updateMissingColumnDefinition(column, {
                          nullable: (event.currentTarget as HTMLInputElement).checked,
                        })}
                    />
                    Nullable
                  </label>
                  <label class="schema-field">
                    <span>Default</span>
                    <input
                      class="schema-input mono"
                      value={definition.default ?? ""}
                      placeholder="optional"
                      oninput={(event) =>
                        updateMissingColumnDefinition(column, {
                          default: (event.currentTarget as HTMLInputElement).value || null,
                        })}
                    />
                  </label>
                </div>
              {/each}
            </div>
          </div>
        {/if}

        {#if importSchemaState?.required_schema_changes?.length}
          <div class="schema-offer-list">
            <h3 class="schema-action-title">Required schema changes</h3>
            {#each importSchemaState.required_schema_changes as offer, index (`required-${offer.kind}-${index}`)}
              {@const migrationId = offerMigrationId(offer)}
              {@const migrationLabel = offerMigrationLabel(offer)}
              {@const migrationVersion = offerMigrationVersion(offer)}
              <div class="schema-offer-card schema-offer-card--required">
                <div class="schema-offer-card__top">
                  <span class="schema-offer-kind">{offer.kind}</span>
                  <strong>{migrationLabel ?? "Required migration"}</strong>
                  <a class="schema-offer-link" href={requiredOfferReviewHref(offer)}
                    >Review/apply migration</a
                  >
                </div>
                {#if migrationId || migrationVersion || migrationLabel}
                  <dl class="migration-identity">
                    {#if migrationId}
                      <div>
                        <dt>Migration</dt>
                        <dd class="mono">{migrationId}</dd>
                      </div>
                    {/if}
                    {#if migrationVersion}
                      <div>
                        <dt>Version</dt>
                        <dd class="mono">{migrationVersion}</dd>
                      </div>
                    {/if}
                    {#if migrationLabel}
                      <div>
                        <dt>Label</dt>
                        <dd>{migrationLabel}</dd>
                      </div>
                    {/if}
                  </dl>
                {/if}
                {#if offer.registration}
                  <SchemaChangeStatePanel
                    response={offer.registration}
                    title="Registered migration"
                    tone="compact"
                  />
                {/if}
                <details class="schema-offer-details">
                  <summary>Offer payload</summary>
                  <pre>{offerDetails(offer)}</pre>
                </details>
              </div>
            {/each}
          </div>
        {/if}

        {#if importSchemaState?.optional_schema_changes?.length}
          <div class="schema-offer-list">
            <h3 class="schema-action-title">Optional follow-up suggestions</h3>
            <p class="schema-action-sub">
              Optional post-import indexes are treated as follow-up migration suggestions. You can
              import rows first, then register them after the data lands.
            </p>
            {#each importSchemaState.optional_schema_changes as offer, index (`optional-${offer.kind}-${index}`)}
              {@const migrationId = offerMigrationId(offer)}
              {@const migrationLabel = offerMigrationLabel(offer)}
              {@const migrationVersion = offerMigrationVersion(offer)}
              <div class="schema-offer-card">
                <div class="schema-offer-card__top">
                  <span class="schema-offer-kind">{offer.kind}</span>
                  <strong>{migrationLabel ?? "Optional migration"}</strong>
                  {#if migrationId}
                    <a class="schema-offer-link" href={migrationApplyHref(migrationId)}
                      >Review/apply migration</a
                    >
                  {/if}
                </div>
                {#if migrationId || migrationVersion || migrationLabel}
                  <dl class="migration-identity">
                    {#if migrationId}
                      <div>
                        <dt>Migration</dt>
                        <dd class="mono">{migrationId}</dd>
                      </div>
                    {/if}
                    {#if migrationVersion}
                      <div>
                        <dt>Version</dt>
                        <dd class="mono">{migrationVersion}</dd>
                      </div>
                    {/if}
                    {#if migrationLabel}
                      <div>
                        <dt>Label</dt>
                        <dd>{migrationLabel}</dd>
                      </div>
                    {/if}
                  </dl>
                {/if}
                {#if offer.registration}
                  <SchemaChangeStatePanel
                    response={offer.registration}
                    title="Registered migration"
                    tone="compact"
                  />
                {/if}
                <details class="schema-offer-details">
                  <summary>Offer payload</summary>
                  <pre>{offerDetails(offer)}</pre>
                </details>
              </div>
            {/each}
          </div>
        {/if}

        <div class="schema-action-bar">
          <button
            class="btn-ghost-sm"
            onclick={() => runSchemaSuggestionAction("missing_columns")}
            disabled={schemaActionBusy !== null || connectionApplyLeaseActive}
          >
            {schemaActionBusy === "missing_columns" ? "Registering…" : "Add missing columns"}
          </button>
          <button
            class="btn-ghost-sm"
            onclick={() => runSchemaSuggestionAction("create_table")}
            disabled={schemaActionBusy !== null || connectionApplyLeaseActive}
          >
            {schemaActionBusy === "create_table" ? "Registering…" : "Create import table"}
          </button>
          <button
            class="btn-ghost-sm"
            onclick={() => runSchemaSuggestionAction("post_indexes")}
            disabled={schemaActionBusy !== null ||
              connectionApplyLeaseActive ||
              !importSchemaState?.optional_schema_changes?.length}
          >
            {schemaActionBusy === "post_indexes" ? "Registering…" : "Add post-import indexes"}
          </button>
          <button
            class="btn-primary"
            onclick={rerunInit}
            disabled={schemaActionBusy !== null || connectionApplyLeaseActive}
          >
            Rerun readiness check
          </button>
          <a
            href="/w/{slug}/connections/{connId}/migrations?tab=active#apply-queue"
            class="btn-ghost-sm"
          >
            Open apply queue
          </a>
        </div>
      </div>

      <!-- PHASE: importing -->
    {:else if phase === "importing"}
      <div class="section">
        <div class="section__head">
          <div class="step-badge">3</div>
          <div>
            <h2 class="section__title">Importing…</h2>
            <p class="section__sub">
              Sending data to your database in chunks. Don't close this tab.
            </p>
          </div>
        </div>

        {#if schemaEpochMetadata}
          <details class="schema-epoch-metadata schema-epoch-metadata--inline">
            <summary>Readiness epoch cached before chunks</summary>
            <pre>{JSON.stringify(schemaEpochMetadata, null, 2)}</pre>
          </details>
        {/if}

        <div class="progress-card">
          <div class="progress-card__top">
            <div class="progress-card__status">
              <div class="import-spinner">
                <svg width="20" height="20" viewBox="0 0 20 20" fill="none" class="spin">
                  <circle cx="10" cy="10" r="8" stroke="var(--border)" stroke-width="2" />
                  <path
                    d="M10 2a8 8 0 0 1 8 8"
                    stroke="var(--brand)"
                    stroke-width="2"
                    stroke-linecap="round"
                  />
                </svg>
              </div>
              <span class="progress-label">
                Chunk {chunksDone} of {chunksTotal}
              </span>
            </div>
            <button class="btn-cancel-import" onclick={abort}>Cancel</button>
          </div>

          <div class="progress-bar-wrap">
            <div class="progress-bar">
              <div class="progress-bar__fill" style="width: {progress}%"></div>
            </div>
            <span class="progress-pct">{progress}%</span>
          </div>

          <div class="progress-stats">
            <div class="prog-stat">
              <span class="prog-stat__val mono">{fmtNum(rowsInserted)}</span>
              <span class="prog-stat__label">rows inserted</span>
            </div>
            <div class="prog-stat">
              <span class="prog-stat__val mono">{fmtNum(totalRowCount - rowsInserted)}</span>
              <span class="prog-stat__label">remaining</span>
            </div>
            <div class="prog-stat">
              <span class="prog-stat__val mono">{chunksTotal - chunksDone}</span>
              <span class="prog-stat__label">chunks left</span>
            </div>
          </div>
        </div>
      </div>

      <!-- PHASE: done -->
    {:else if phase === "done"}
      <div class="section">
        <div class="done-card">
          <div class="done-card__icon">
            <svg width="36" height="36" viewBox="0 0 36 36" fill="none">
              <circle
                cx="18"
                cy="18"
                r="16"
                fill="color-mix(in oklab, var(--success) 10%, transparent)"
                stroke="color-mix(in oklab, var(--success) 30%, transparent)"
                stroke-width="1.5"
              />
              <path
                d="M10 18l6 6 10-12"
                stroke="var(--success)"
                stroke-width="2.5"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </div>
          <div class="done-card__text">
            <h2 class="done-card__title">Import complete!</h2>
            <p class="done-card__sub">
              {fmtNum(rowsInserted)} rows successfully imported into
              <span class="mono">{tableName}</span>.
            </p>
          </div>
          <div class="done-card__actions">
            <a href="/w/{slug}/connections/{connId}/tables/{tableName}" class="btn-primary">
              View table
            </a>
            <button class="btn-ghost-sm" onclick={reset}>Import another file</button>
          </div>
          {#if importSchemaState?.optional_schema_changes?.length}
            <div class="post-import-suggestions">
              <h3 class="schema-action-title">Post-import index suggestions</h3>
              <p class="schema-action-sub">
                The import is complete. Register optional indexes as a follow-up migration if you
                want the backend-recommended read performance changes.
              </p>
              <button
                class="btn-ghost-sm"
                onclick={() => runSchemaSuggestionAction("post_indexes")}
                disabled={schemaActionBusy !== null ||
                  connectionApplyLeaseActive ||
                  !postImportIndexes()?.length}
              >
                {schemaActionBusy === "post_indexes"
                  ? "Registering…"
                  : "Register post-import indexes"}
              </button>
            </div>
          {/if}
        </div>
      </div>

      <!-- PHASE: error -->
    {:else if phase === "error"}
      <div class="section">
        <div class="error-card">
          <div class="error-card__icon">
            <svg width="36" height="36" viewBox="0 0 36 36" fill="none">
              <circle
                cx="18"
                cy="18"
                r="16"
                fill="color-mix(in oklab, var(--error) 10%, transparent)"
                stroke="color-mix(in oklab, var(--error) 30%, transparent)"
                stroke-width="1.5"
              />
              <path
                d="M12 12l12 12M24 12L12 24"
                stroke="var(--error)"
                stroke-width="2.5"
                stroke-linecap="round"
              />
            </svg>
          </div>
          <div class="error-card__text">
            <h2 class="error-card__title">Import failed</h2>
            <pre class="error-card__msg">{importError}</pre>
            {#if rowsInserted > 0}
              <p class="error-card__partial">
                {fmtNum(rowsInserted)} rows were imported before the error occurred.
              </p>
            {/if}
            {#if importSchemaState}
              <SchemaChangeStatePanel response={importSchemaState} title="Import schema contract" />
            {/if}
          </div>
          <div class="error-card__actions">
            <button class="btn-ghost-sm" onclick={refreshSchemaAndReset}
              >Refresh schema and retry</button
            >
            <button class="btn-ghost-sm" onclick={reset}>Try again</button>
            <a href="/w/{slug}/connections/{connId}/tables/{tableName}" class="btn-primary">
              Back to table
            </a>
          </div>
        </div>
      </div>
    {/if}
  </div>
</div>

<style>
  .import-page {
    max-width: 860px;
    margin: 0 auto;
    padding: 1.5rem 1.5rem 4rem;
    display: flex;
    flex-direction: column;
    gap: 0;
  }

  /* ── Header ── */
  .page-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    margin-bottom: 2rem;
    gap: 1rem;
    flex-wrap: wrap;
  }

  .page-header__left {
    display: flex;
    align-items: center;
    gap: 0.875rem;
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
    cursor: pointer;
    flex-shrink: 0;
    transition: all 0.15s;
  }
  .back-btn:hover {
    color: var(--text-primary);
    border-color: var(--border-strong);
  }

  .page-header__titles {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .page-header__breadcrumb {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
    display: flex;
    align-items: center;
    gap: 5px;
  }

  .page-header__title {
    font-size: 1.375rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
    letter-spacing: -0.02em;
  }

  /* ── Section ── */
  .section {
    margin-bottom: 2rem;
  }

  .section__head {
    display: flex;
    align-items: flex-start;
    gap: 0.875rem;
    margin-bottom: 1.25rem;
  }

  .step-badge {
    width: 28px;
    height: 28px;
    border-radius: 50%;
    background: var(--brand);
    color: #fff;
    font-size: 0.75rem;
    font-weight: 700;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    margin-top: 2px;
  }

  .step-badge--done {
    background: var(--success);
  }

  .section__title {
    font-size: 1.0625rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0 0 3px;
    letter-spacing: -0.01em;
  }

  .section__sub {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.5;
  }

  .loading-text {
    color: var(--text-muted);
    font-style: italic;
  }

  /* ── Header toggle ── */
  .header-toggle {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    cursor: pointer;
    margin-top: 0.75rem;
  }

  .header-toggle input[type="checkbox"] {
    width: 15px;
    height: 15px;
    accent-color: var(--brand);
    cursor: pointer;
    flex-shrink: 0;
  }

  .header-toggle__label {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    user-select: none;
  }

  /* ── Alert ── */
  .alert {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 0.75rem 1rem;
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    margin-bottom: 1rem;
    border: 1px solid;
  }

  .alert--error {
    background: var(--error-subtle);
    border-color: var(--error-border);
    color: var(--error);
  }

  /* ── Dropzone ── */
  .dropzone {
    border: 2px dashed var(--border-strong);
    border-radius: var(--radius-xl);
    padding: 3.5rem 2rem;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.75rem;
    cursor: pointer;
    transition: all 0.2s;
    background: var(--surface);
    text-align: center;
    position: relative;
    overflow: hidden;
  }

  .dropzone::before {
    content: "";
    position: absolute;
    inset: 0;
    background: radial-gradient(circle at 50% 50%, var(--brand-subtle), transparent 70%);
    opacity: 0;
    transition: opacity 0.3s;
    pointer-events: none;
  }

  .dropzone:hover::before,
  .dropzone--active::before {
    opacity: 1;
  }

  .dropzone:hover,
  .dropzone--active {
    border-color: var(--brand);
    background: color-mix(in oklab, var(--brand) 3%, var(--surface));
  }

  .dropzone--loading {
    cursor: default;
    pointer-events: none;
  }

  .dropzone__spinner {
    animation: spin 1s linear infinite;
  }

  .dropzone__icon {
    opacity: 0.5;
    transition: opacity 0.2s;
  }
  .dropzone:hover .dropzone__icon {
    opacity: 1;
  }

  .dropzone__label {
    font-size: 1rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
  }

  .dropzone__sub {
    font-size: 0.875rem;
    color: var(--text-muted);
    margin: 0;
  }

  .dropzone__link {
    color: var(--brand);
    font-weight: 600;
  }

  .dropzone__formats {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
    justify-content: center;
    margin-top: 4px;
  }

  .fmt-chip {
    padding: 2px 8px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 999px;
    font-size: 0.6875rem;
    font-weight: 600;
    color: var(--text-muted);
    font-family: var(--font-mono);
  }

  /* ── Info grid ── */
  .info-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 0.75rem;
    margin-top: 1.25rem;
  }

  .info-box {
    display: flex;
    align-items: flex-start;
    gap: 0.75rem;
    padding: 0.875rem 1rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
  }

  .info-box__icon {
    width: 32px;
    height: 32px;
    border-radius: 8px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .info-box__label {
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0 0 3px;
  }

  .info-box__desc {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
    line-height: 1.4;
  }

  /* ── Mapping table ── */
  .mapping-table {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    overflow: hidden;
    margin-bottom: 1rem;
  }

  .mapping-table__head {
    display: grid;
    grid-template-columns: 1fr auto 1fr 1fr;
    gap: 1rem;
    padding: 0.625rem 1rem;
    background: var(--surface-subtle);
    border-bottom: 1px solid var(--border);
    font-size: 0.6875rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--text-muted);
  }

  .mapping-row {
    display: grid;
    grid-template-columns: 1fr auto 1fr 1fr;
    align-items: center;
    gap: 1rem;
    padding: 0.625rem 1rem;
    border-bottom: 1px solid var(--border);
    transition: background 0.12s;
  }
  .mapping-row:last-child {
    border-bottom: none;
  }
  .mapping-row:hover {
    background: var(--surface-subtle);
  }

  .mapping-row__file-col {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }

  .col-icon {
    flex-shrink: 0;
  }

  .col-name-text {
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    color: var(--text-primary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .mapping-row__arrow {
    flex-shrink: 0;
    opacity: 0.4;
  }

  .col-select {
    width: 100%;
    padding: 0.3125rem 0.625rem;
    font-family: var(--font-sans);
    font-size: 0.8125rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    outline: none;
    cursor: pointer;
    transition: border-color 0.15s;
  }
  .col-select:focus {
    border-color: var(--brand);
  }
  .col-select--mapped {
    border-color: color-mix(in oklab, var(--success) 40%, var(--border));
  }
  .col-select--skip {
    color: var(--text-muted);
  }

  .col-input {
    width: 100%;
    padding: 0.3125rem 0.625rem;
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    outline: none;
    transition: border-color 0.15s;
  }
  .col-input:focus {
    border-color: var(--brand);
  }
  .col-input--mapped {
    border-color: color-mix(in oklab, var(--success) 40%, var(--border));
  }
  .col-input::placeholder {
    color: var(--text-muted);
    font-style: italic;
  }

  .mapping-row__preview {
    min-width: 0;
  }

  .preview-val {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--text-secondary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    display: block;
  }

  /* ── Preview table ── */
  .preview-details {
    margin-bottom: 1rem;
  }

  .preview-summary {
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--brand);
    cursor: pointer;
    padding: 0.5rem 0;
    list-style: none;
    user-select: none;
  }
  .preview-summary::-webkit-details-marker {
    display: none;
  }
  .preview-summary:hover {
    color: var(--brand-hover);
  }

  .preview-table-wrap {
    overflow-x: auto;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    margin-top: 0.5rem;
  }

  .preview-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.75rem;
    font-family: var(--font-mono);
  }

  .preview-table th {
    padding: 0.375rem 0.75rem;
    background: var(--surface-subtle);
    border-bottom: 1px solid var(--border);
    text-align: left;
    font-weight: 600;
    color: var(--text-secondary);
    white-space: nowrap;
  }

  .preview-table td {
    padding: 0.3125rem 0.75rem;
    border-bottom: 1px solid var(--border);
    color: var(--text-primary);
    white-space: nowrap;
  }

  .preview-table tr:last-child td {
    border-bottom: none;
  }

  .th--skipped {
    opacity: 0.4;
    text-decoration: line-through;
  }
  .td--skipped {
    opacity: 0.3;
  }

  .null-val {
    color: var(--text-muted);
    font-style: italic;
  }

  /* ── Mapping actions ── */
  .mapping-actions {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    flex-wrap: wrap;
    padding-top: 0.5rem;
  }

  .mapping-stats {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
  }

  .stat-pill {
    padding: 3px 10px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 999px;
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--text-muted);
  }

  .stat-pill--brand {
    background: var(--brand-subtle);
    border-color: var(--brand-border);
    color: var(--brand);
  }

  .btn-import {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    padding: 0.5625rem 1.5rem;
    background: var(--brand);
    color: #fff;
    font-family: var(--font-sans);
    font-size: 0.875rem;
    font-weight: 700;
    border: none;
    border-radius: var(--radius-lg);
    cursor: pointer;
    transition:
      background 0.15s,
      box-shadow 0.15s;
    box-shadow: 0 2px 10px color-mix(in oklab, var(--brand) 30%, transparent);
  }
  .btn-import:hover:not(:disabled) {
    background: var(--brand-hover);
    box-shadow: 0 4px 16px color-mix(in oklab, var(--brand) 40%, transparent);
  }
  .btn-import:disabled {
    opacity: 0.5;
    cursor: not-allowed;
    box-shadow: none;
  }

  /* ── Progress card ── */
  .progress-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    padding: 1.75rem;
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
  }

  .progress-card__top {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .progress-card__status {
    display: flex;
    align-items: center;
    gap: 0.75rem;
  }

  .import-spinner {
    flex-shrink: 0;
  }

  .progress-label {
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--text-primary);
  }

  .btn-cancel-import {
    padding: 0.375rem 0.875rem;
    background: var(--error-subtle);
    color: var(--error);
    border: 1px solid var(--error-border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 600;
    cursor: pointer;
    font-family: var(--font-sans);
    transition: background 0.15s;
  }
  .btn-cancel-import:hover {
    background: color-mix(in oklab, var(--error) 15%, transparent);
  }

  .progress-bar-wrap {
    display: flex;
    align-items: center;
    gap: 0.75rem;
  }

  .progress-bar {
    flex: 1;
    height: 8px;
    background: var(--surface-subtle);
    border-radius: 999px;
    overflow: hidden;
    border: 1px solid var(--border);
  }

  .progress-bar__fill {
    height: 100%;
    background: linear-gradient(
      90deg,
      var(--brand),
      color-mix(in oklab, var(--brand) 70%, var(--success))
    );
    border-radius: 999px;
    transition: width 0.4s var(--ease-out);
    position: relative;
    overflow: hidden;
  }

  .progress-bar__fill::after {
    content: "";
    position: absolute;
    inset: 0;
    background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.2), transparent);
    animation: shimmer-progress 1.5s ease-in-out infinite;
  }

  @keyframes shimmer-progress {
    0% {
      transform: translateX(-100%);
    }
    100% {
      transform: translateX(200%);
    }
  }

  .progress-pct {
    font-family: var(--font-mono);
    font-size: 0.875rem;
    font-weight: 700;
    color: var(--brand);
    width: 36px;
    text-align: right;
  }

  .progress-stats {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 0;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    overflow: hidden;
    background: var(--surface-subtle);
  }

  .prog-stat {
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 0.875rem;
    gap: 3px;
    border-right: 1px solid var(--border);
  }
  .prog-stat:last-child {
    border-right: none;
  }

  .prog-stat__val {
    font-family: var(--font-mono);
    font-size: 1.125rem;
    font-weight: 700;
    color: var(--text-primary);
  }

  .prog-stat__label {
    font-size: 0.6875rem;
    color: var(--text-muted);
    text-transform: uppercase;
    letter-spacing: 0.05em;
    font-weight: 600;
  }

  /* ── Done card ── */
  .done-card {
    background: var(--surface);
    border: 1px solid color-mix(in oklab, var(--success) 30%, var(--border));
    border-radius: var(--radius-xl);
    padding: 2.5rem;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 1.25rem;
    text-align: center;
    animation: scale-in 0.3s var(--ease-out) both;
  }

  .done-card__title {
    font-size: 1.375rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
    letter-spacing: -0.02em;
  }

  .done-card__sub {
    font-size: 0.9375rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.5;
  }

  .done-card__actions {
    display: flex;
    gap: 0.75rem;
    align-items: center;
  }

  /* ── Error card ── */
  .error-card {
    background: var(--surface);
    border: 1px solid color-mix(in oklab, var(--error) 30%, var(--border));
    border-radius: var(--radius-xl);
    padding: 2.5rem;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 1.25rem;
    text-align: center;
    animation: scale-in 0.3s var(--ease-out) both;
  }

  .error-card__title {
    font-size: 1.375rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
  }

  .error-card__msg {
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    color: var(--error);
    margin: 0;
    white-space: pre-wrap;
    word-break: break-word;
    background: var(--error-subtle);
    border: 1px solid var(--error-border);
    padding: 0.75rem 1rem;
    border-radius: var(--radius-md);
    text-align: left;
  }

  .error-card__partial {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
  }

  .error-card__actions {
    display: flex;
    gap: 0.75rem;
    align-items: center;
  }

  /* ── Buttons ── */
  .btn-primary {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.5rem 1.25rem;
    background: var(--brand);
    color: #fff;
    font-size: 0.875rem;
    font-weight: 600;
    border: none;
    border-radius: var(--radius-md);
    text-decoration: none;
    cursor: pointer;
    font-family: var(--font-sans);
    transition: background 0.15s;
  }
  .btn-primary:hover {
    background: var(--brand-hover);
  }

  .btn-ghost-sm {
    padding: 0.4375rem 0.875rem;
    background: none;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    color: var(--text-secondary);
    cursor: pointer;
    font-family: var(--font-sans);
    transition: border-color 0.15s;
  }
  .btn-ghost-sm:hover {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }

  .step-badge--warn {
    color: var(--warning);
    background: color-mix(in oklab, var(--warning) 12%, transparent);
    border-color: color-mix(in oklab, var(--warning) 35%, var(--border));
  }

  .schema-action-card,
  .schema-offer-list,
  .schema-epoch-metadata,
  .post-import-suggestions {
    display: grid;
    gap: 0.75rem;
    margin-top: 1rem;
    padding: 1rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    background: var(--surface-subtle);
  }

  .schema-epoch-metadata summary {
    cursor: pointer;
    color: var(--text-secondary);
    font-size: 0.8125rem;
    font-weight: 650;
  }

  .schema-epoch-metadata pre {
    overflow: auto;
    max-height: 12rem;
    margin: 0.625rem 0 0;
    color: var(--text-secondary);
    font-family: var(--font-mono);
    font-size: 0.72rem;
    line-height: 1.45;
  }

  .schema-epoch-metadata--inline {
    margin-bottom: 1rem;
  }

  .schema-action-title {
    margin: 0;
    color: var(--text-primary);
    font-size: 0.92rem;
    font-weight: 700;
  }

  .schema-action-sub {
    margin: 0.25rem 0 0;
    color: var(--text-muted);
    font-size: 0.8125rem;
    line-height: 1.5;
  }

  .missing-columns-grid {
    display: grid;
    gap: 0.625rem;
  }

  .missing-column-row {
    display: grid;
    grid-template-columns: minmax(10rem, 1.2fr) minmax(8rem, 0.8fr) auto minmax(8rem, 1fr);
    gap: 0.625rem;
    align-items: end;
    padding: 0.625rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface);
  }

  .schema-field {
    display: grid;
    gap: 0.25rem;
    color: var(--text-muted);
    font-size: 0.72rem;
    font-weight: 650;
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }

  .schema-field--check {
    display: flex;
    align-items: center;
    align-self: center;
    gap: 0.4rem;
    color: var(--text-secondary);
    text-transform: none;
    letter-spacing: 0;
  }

  .schema-input {
    min-height: 2rem;
    padding: 0.375rem 0.5rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface);
    color: var(--text-primary);
    font-size: 0.8125rem;
  }

  .schema-offer-card {
    display: grid;
    gap: 0.625rem;
    padding: 0.75rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface);
  }

  .schema-offer-card--required {
    border-color: color-mix(in oklab, var(--warning) 35%, var(--border));
  }

  .schema-offer-card__top,
  .schema-action-bar {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.625rem;
  }

  .schema-offer-kind {
    padding: 0.125rem 0.45rem;
    border: 1px solid var(--border);
    border-radius: 999px;
    color: var(--text-muted);
    font-family: var(--font-mono);
    font-size: 0.68rem;
  }

  .schema-offer-link {
    color: var(--brand);
    font-size: 0.8125rem;
    font-weight: 650;
    text-decoration: none;
  }

  .schema-offer-link:hover {
    text-decoration: underline;
  }

  .migration-identity {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
    gap: 0.5rem;
    margin: 0;
    padding: 0.625rem;
    border: 1px dashed var(--border);
    border-radius: var(--radius-md);
    background: var(--surface-subtle);
  }

  .migration-identity div {
    min-width: 0;
  }

  .migration-identity dt {
    color: var(--text-muted);
    font-size: 0.68rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .migration-identity dd {
    overflow-wrap: anywhere;
    margin: 0.125rem 0 0;
    color: var(--text-primary);
    font-size: 0.78rem;
  }

  .schema-offer-details {
    color: var(--text-muted);
    font-size: 0.78rem;
  }

  .schema-offer-details summary {
    cursor: pointer;
    font-weight: 650;
  }

  .schema-offer-details pre {
    overflow: auto;
    max-height: 14rem;
    margin: 0.5rem 0 0;
    padding: 0.625rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface);
    color: var(--text-secondary);
    font-family: var(--font-mono);
    font-size: 0.72rem;
    line-height: 1.45;
  }

  .schema-action-bar {
    margin-top: 1rem;
  }

  /* ── Utils ── */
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
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
  @keyframes scale-in {
    from {
      transform: scale(0.96);
      opacity: 0;
    }
    to {
      transform: scale(1);
      opacity: 1;
    }
  }

  /* ── Responsive ── */
  @media (max-width: 640px) {
    .import-page {
      padding: 1rem 1rem 3rem;
    }
    .info-grid {
      grid-template-columns: 1fr;
    }
    .mapping-table__head {
      grid-template-columns: 1fr 1fr;
    }
    .mapping-row {
      grid-template-columns: 1fr 1fr;
    }
    .mapping-row__arrow,
    .mapping-row__preview {
      display: none;
    }
    .progress-stats,
    .missing-column-row {
      grid-template-columns: 1fr;
    }
    .prog-stat {
      border-right: none;
      border-bottom: 1px solid var(--border);
    }
    .prog-stat:last-child {
      border-bottom: none;
    }
  }
</style>
