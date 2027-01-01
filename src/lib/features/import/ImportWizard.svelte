<script lang="ts">
  import { beforeNavigate } from "$app/navigation";
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import AlertTriangleIcon from "@lucide/svelte/icons/alert-triangle";
  import CheckCircle2Icon from "@lucide/svelte/icons/check-circle-2";
  import FileSpreadsheetIcon from "@lucide/svelte/icons/file-spreadsheet";
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import UploadIcon from "@lucide/svelte/icons/upload";
  import { untrack } from "svelte";
  import { toast } from "svelte-sonner";
  import {
    browserClient,
    classifyImportFailure,
    completeChunkedImport,
    getSchemaEpochs,
    getSensitiveColumns,
    getTableDetail,
    importAddMissingColumns,
    importAddPostImportIndexes,
    importCreateTable,
    initChunkedImport,
    listTables,
    sendImportChunk,
    workspace,
    type ColumnDefinition,
    type ConnectionResponse,
    type GovernancePolicyResponse,
    type ImportFailure,
    type ImportInitResponse,
    type ImportSchemaAnswer,
    type IndexDefinition,
    type JsonValue,
    type SchemaChangeApplyResponse,
    type SqlPreviewResponse,
    type TableDetailResponse,
  } from "#lib/api/index.ts";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Card from "#lib/components/ui/card/index.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { Progress } from "#lib/components/ui/progress/index.ts";
  import * as RadioGroup from "#lib/components/ui/radio-group/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import * as Table from "#lib/components/ui/table/index.ts";
  import PageHeader from "#lib/components/page/PageHeader.svelte";
  import { can, connectionAccess, type AccessContext } from "#lib/domain/access/can.ts";
  import {
    encodeImportRow,
    SAFE_IMPORT_CHUNK_BYTES,
    splitImportChunks,
    validateColumnMappings,
    type ImportColumnMapping,
  } from "#lib/domain/import/chunk.ts";
  import {
    inferPgType,
    sanitizeIdentifier,
    suggestTableName,
    type ParsedImportTable,
  } from "#lib/domain/import/parse.ts";
  import type { Answer } from "#lib/domain/schema-change/machine.ts";
  import { schemaKeys } from "#lib/features/schema/keys.ts";
  import { SchemaChangeFlow } from "#lib/features/schema-change/flow.svelte.ts";
  import SchemaChangePanel from "#lib/features/schema-change/SchemaChangePanel.svelte";
  import { tablesKeys } from "#lib/features/tables/keys.ts";
  import { m } from "#paraglide/messages.js";
  import { detectImportFileKind, parseImportFile, type ImportFileKind } from "./parse-client.ts";

  const TAB_DELIMITER = "\t";

  let {
    workspaceId,
    connection,
    schemas,
    initialSchema,
    initialTable,
    initialTables,
    initialDetail,
    initialSchemaEpoch = null,
    policy,
    role,
    guest,
    impersonating,
  }: {
    workspaceId: string;
    connection: ConnectionResponse;
    schemas: string[];
    initialSchema: string;
    initialTable: string;
    initialTables: string[];
    initialDetail: TableDetailResponse | null;
    initialSchemaEpoch?: number | null;
    policy: GovernancePolicyResponse | null;
    role: string | null | undefined;
    guest: boolean;
    impersonating: boolean;
  } = $props();

  const id = $props.id();
  const queryClient = useQueryClient();
  const scope = $derived(workspace(workspaceId));

  const connAccess = $derived(connectionAccess(connection));
  const ctx = $derived<AccessContext>({
    role,
    guest,
    impersonating,
    connection: connAccess,
  });
  const importAccess = $derived(can("import.run", ctx));

  // File & parsing state
  let selectedFile = $state<File | null>(null);
  let fileKind = $state<ImportFileKind | null>(null);
  let fileError = $state<string | null>(null);
  let delimiter = $state<string>("auto");
  let hasHeader = $state(true);
  let sheetIndex = $state(0);
  let sheetNames = $state<string[]>([]);
  let parsing = $state(false);
  let parsed = $state<ParsedImportTable | null>(null);
  let parseController: AbortController | null = null;

  // Target table state
  let targetMode = $state<"existing" | "new">(untrack(() => (initialTable ? "existing" : "new")));
  let targetSchema = $state(untrack(() => initialSchema || schemas[0] || "public"));
  let targetTable = $state(untrack(() => initialTable));
  let availableTables = $state<string[]>(untrack(() => initialTables));
  let existingDetail = $state<TableDetailResponse | null>(untrack(() => initialDetail));
  let maskedSet = $state<Set<string>>(new Set());
  let sensitiveLoadError = $state<string | null>(null);

  // Mapping & validation state
  let mappings = $state<ImportColumnMapping[]>([]);

  // Schema init & upload state
  let initResponse = $state<ImportInitResponse | null>(null);
  let importSessionId = $state<string | null>(null);
  let chunkRowLimit = $state(5000);
  let chunkByteBudget = $state(SAFE_IMPORT_CHUNK_BYTES);
  let nextChunkIndex = $state(0);
  let totalChunks = $state(0);
  let insertedTotal = $state(0);
  // Rows already committed by earlier sessions (used when resuming after 404 expiry).
  let committedRowsOffset = $state(0);
  let uploading = $state(false);
  let completed = $state(false);
  let uploadFailure = $state<ImportFailure | null>(null);
  let cooldownSeconds = $state(0);
  let uploadController: AbortController | null = null;
  let importedColumnNames = $state<string[]>([]);
  let selectedIndexCols = $state<string[]>([]);
  let postIndexesApplied = $state(false);
  let postIndexStarted = $state(false);

  const mappingCheck = $derived(validateColumnMappings(mappings));

  const columnDefinitions = $derived<ColumnDefinition[]>(
    mappings
      .filter((col) => col.include)
      .map((col) => ({
        name: col.targetName.trim(),
        data_type: col.pgType,
        nullable: col.nullable,
      }))
  );

  const epochsQuery = createQuery(() => ({
    queryKey: schemaKeys.epochs(scope, connection.id, targetSchema),
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      getSchemaEpochs(browserClient(scope), connection.id, targetSchema, signal),
    initialData: initialSchemaEpoch != null ? { schema_epoch: initialSchemaEpoch } : undefined,
    enabled: Boolean(
      (initResponse && initResponse.status !== "ready_for_chunks") ||
      (completed && selectedIndexCols.length > 0)
    ),
  }));

  function toSchemaAnswer(raw: ImportSchemaAnswer): Answer {
    if ("dry_run" in raw && raw.dry_run) return raw as SqlPreviewResponse;
    return { ...raw, dry_run: false } as SchemaChangeApplyResponse;
  }

  const schemaFlow = new SchemaChangeFlow<{
    schema_name: string;
    table_name: string;
    columns: ColumnDefinition[];
  }>({
    draft: () => ({
      schema_name: targetSchema,
      table_name: targetTable.trim(),
      columns: columnDefinitions,
    }),
    send: async (body, signal) => {
      const fn = targetMode === "new" ? importCreateTable : importAddMissingColumns;
      const raw = await fn(
        browserClient(scope),
        connection.id,
        {
          schema_name: body.schema_name,
          table_name: body.table_name,
          columns: body.columns,
          dry_run: body.dry_run,
          apply_mode: body.apply_mode === "queued" ? "background" : body.apply_mode,
          base_schema_epoch: body.base_schema_epoch,
          confirmed: body.confirmed,
          confirm_token: body.confirm_token,
        },
        signal
      );
      return toSchemaAnswer(raw);
    },
    epoch: () =>
      initResponse?.schema_epoch_metadata?.schema_epoch ??
      existingDetail?.schema_epoch ??
      epochsQuery.data?.schema_epoch ??
      initialSchemaEpoch ??
      null,
    access: () => importAccess,
    applyAccess: () => can("schema.apply", ctx),
    policy: () => policy,
    securityChange: false,
    onSettled: async (settled) => {
      if (settled.status === "applied") {
        const epoch =
          "schema_epoch" in settled.answer && typeof settled.answer.schema_epoch === "number"
            ? settled.answer.schema_epoch
            : undefined;
        if (epoch !== undefined && existingDetail) {
          existingDetail = { ...existingDetail, schema_epoch: epoch };
        }
        await checkAndInitImport();
      }
    },
  });

  const postIndexFlow = new SchemaChangeFlow<{
    schema_name: string;
    table_name: string;
    indexes: IndexDefinition[];
  }>({
    draft: () => ({
      schema_name: targetSchema,
      table_name: targetTable.trim(),
      indexes: selectedIndexCols.map((col) => ({
        name: `idx_${targetTable.trim()}_${col}`,
        columns: [col],
        method: "btree",
        concurrently: true,
        unique: false,
      })),
    }),
    send: async (body, signal) => {
      const raw = await importAddPostImportIndexes(
        browserClient(scope),
        connection.id,
        {
          schema_name: body.schema_name,
          table_name: body.table_name,
          indexes: body.indexes,
          dry_run: body.dry_run,
          apply_mode: body.apply_mode === "queued" ? "background" : body.apply_mode,
          base_schema_epoch: body.base_schema_epoch,
          confirmed: body.confirmed,
          confirm_token: body.confirm_token,
        },
        signal
      );
      return toSchemaAnswer(raw);
    },
    epoch: () =>
      existingDetail?.schema_epoch ?? epochsQuery.data?.schema_epoch ?? initialSchemaEpoch ?? null,
    access: () => importAccess,
    applyAccess: () => can("schema.apply", ctx),
    policy: () => policy,
    securityChange: false,
    onSettled: (settled) => {
      if (settled.status === "applied") {
        postIndexesApplied = true;
        postIndexStarted = false;
        postIndexFlow.close();
        toast.success("Post-import indexes applied.");
      }
    },
  });

  $effect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = setInterval(() => {
      cooldownSeconds = Math.max(0, cooldownSeconds - 1);
    }, 1000);
    return () => clearInterval(timer);
  });

  $effect(() => {
    if (!uploading || typeof window === "undefined") return;
    function onBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  });

  beforeNavigate((navigation) => {
    if (!uploading) return;
    if (
      typeof window !== "undefined" &&
      !window.confirm("An import upload is still running. Leave anyway?")
    ) {
      navigation.cancel();
    }
  });

  $effect(() => {
    return () => {
      parseController?.abort();
      uploadController?.abort();
    };
  });

  async function onSchemaChanged(nextSchema: string) {
    targetSchema = nextSchema;
    existingDetail = null;
    try {
      const list = await listTables(browserClient(scope), connection.id, nextSchema);
      availableTables = list.tables.map((t) => t.table_name);
      if (targetMode === "existing" && !availableTables.includes(targetTable)) {
        targetTable = availableTables[0] ?? "";
        if (targetTable) await loadExistingTable(nextSchema, targetTable);
      }
    } catch {
      availableTables = [];
    }
  }

  async function loadExistingTable(schemaName: string, tableName: string) {
    if (!tableName) {
      existingDetail = null;
      sensitiveLoadError = null;
      return;
    }
    sensitiveLoadError = null;
    try {
      const [detail, sensResult] = await Promise.allSettled([
        getTableDetail(browserClient(scope), connection.id, schemaName, tableName),
        getSensitiveColumns(browserClient(scope), connection.id),
      ]);
      if (detail.status === "rejected") {
        existingDetail = null;
        return;
      }
      existingDetail = detail.value;
      if (sensResult.status === "fulfilled") {
        maskedSet = new Set(
          sensResult.value.sensitive_columns[`${schemaName}.${tableName}`] ??
            sensResult.value.sensitive_columns[tableName] ??
            []
        );
      } else {
        // Do not silently assume columns are unmasked when sensitivity lookup fails (C43, C47).
        maskedSet = new Set();
        sensitiveLoadError =
          "Could not load sensitive-column metadata. Review included columns carefully before importing.";
      }
      rebuildMappingsFromParsed();
    } catch {
      existingDetail = null;
    }
  }

  function rebuildMappingsFromParsed() {
    if (!parsed) {
      mappings = [];
      return;
    }
    const existingByName = new Map((existingDetail?.columns ?? []).map((c) => [c.name, c]));
    mappings = parsed.headers.map((header, idx) => {
      const targetName = sanitizeIdentifier(header, `column_${idx + 1}`);
      const existingCol = targetMode === "existing" ? existingByName.get(targetName) : undefined;
      const sample = parsed!.rows.slice(0, 200).map((row) => row[idx]);
      const inferred = inferPgType(sample);
      const isMasked = maskedSet.has(targetName);
      return {
        sourceIndex: idx,
        sourceName: header,
        targetName,
        pgType: existingCol ? existingCol.data_type : inferred.dataType,
        nullable: existingCol ? existingCol.nullable : inferred.nullable,
        include: !isMasked && existingCol?.is_updatable !== false,
        isMasked,
        isUpdatable: existingCol?.is_updatable,
      };
    });
  }

  async function runParse(file: File, kind: ImportFileKind) {
    parseController?.abort();
    const controller = new AbortController();
    parseController = controller;
    parsing = true;
    fileError = null;
    initResponse = null;
    importSessionId = null;
    completed = false;

    try {
      const res = await parseImportFile(file, kind, {
        delimiter: delimiter === "auto" ? undefined : delimiter,
        hasHeader,
        sheetIndex,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      parsed = res.table;
      sheetNames = res.sheetNames;
      if (targetMode === "new" && !targetTable) {
        targetTable = suggestTableName(file.name);
      }
      rebuildMappingsFromParsed();
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      fileError = err instanceof Error ? err.message : "Failed to parse file.";
      parsed = null;
      mappings = [];
    } finally {
      if (parseController === controller) parseController = null;
      parsing = false;
    }
  }

  function onFileSelected(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    selectedFile = file;
    parsed = null;
    mappings = [];
    fileError = null;
    if (!file) return;

    const detected = detectImportFileKind(file.name);
    if (detected === "legacy_xls") {
      fileError = m.import_legacy_xls_unsupported();
      fileKind = null;
      return;
    }
    if (detected === "unsupported") {
      fileError = "Unsupported file format. Choose CSV, TSV, JSON, NDJSON, or XLSX.";
      fileKind = null;
      return;
    }
    fileKind = detected;
    sheetIndex = 0;
    void runParse(file, detected);
  }

  const encodedPreview = $derived.by(() => {
    if (!parsed || !mappingCheck.ok) {
      return { validRows: [] as Array<Record<string, JsonValue>>, invalidCount: 0 };
    }
    const validRows: Array<Record<string, JsonValue>> = [];
    let invalidCount = 0;
    for (const row of parsed.rows) {
      const encoded = encodeImportRow(row, mappingCheck.included);
      if (encoded.ok) validRows.push(encoded.record);
      else invalidCount++;
    }
    return { validRows, invalidCount };
  });

  async function checkAndInitImport(resumeAfterExpiry = false) {
    if (!mappingCheck.ok || !targetTable.trim() || !parsed) return;
    const knownEpoch =
      existingDetail?.schema_epoch ?? epochsQuery.data?.schema_epoch ?? initialSchemaEpoch ?? null;
    if (knownEpoch === null) {
      uploadFailure = {
        kind: "other",
        code: "SCHEMA_EPOCH_UNKNOWN",
        message: "Schema epoch is unavailable. Refresh the page before starting the import.",
        status: 0,
      };
      return;
    }

    uploadFailure = null;
    initResponse = null;

    const remainingRows = resumeAfterExpiry
      ? encodedPreview.validRows.length - committedRowsOffset
      : encodedPreview.validRows.length;

    try {
      const res = await initChunkedImport(browserClient(scope), connection.id, {
        schema_name: targetSchema,
        table_name: targetTable.trim(),
        columns: mappingCheck.included.map((c) => c.targetName.trim()),
        column_definitions: columnDefinitions,
        total_expected_rows: Math.max(0, remainingRows),
        base_schema_epoch: knownEpoch,
      });
      initResponse = res;
      if (res.status === "ready_for_chunks" && res.import_session_id) {
        importSessionId = res.import_session_id;
        chunkRowLimit = res.chunk_size_limit ?? 5000;
        nextChunkIndex = 0;
        if (!resumeAfterExpiry) {
          committedRowsOffset = 0;
          insertedTotal = 0;
        }
      } else {
        schemaFlow.edit();
      }
    } catch (failure) {
      uploadFailure = classifyImportFailure(failure);
    }
  }

  async function releaseImportSession(sessionId: string) {
    try {
      await completeChunkedImport(browserClient(scope), connection.id, sessionId);
    } catch {
      // Slot cleanup is best-effort after expiry/quota/cancel.
    }
  }

  async function cancelUpload() {
    uploadController?.abort();
    const activeId = importSessionId;
    importSessionId = null;
    uploading = false;
    if (activeId) {
      await releaseImportSession(activeId);
    }
  }

  async function uploadChunks(retried413 = false) {
    if (uploading || !importSessionId || !importAccess.allowed || cooldownSeconds > 0) return;
    uploading = true;
    uploadFailure = null;
    const controller = new AbortController();
    uploadController = controller;
    const activeSessionId = importSessionId;

    try {
      const rowsToSend = encodedPreview.validRows.slice(committedRowsOffset);
      const split = splitImportChunks(rowsToSend, {
        importSessionId: activeSessionId,
        maxRows: chunkRowLimit,
        maxBytes: chunkByteBudget,
      });
      if (!split.ok) {
        uploadFailure = {
          kind: "too_large",
          code: "PAYLOAD_TOO_LARGE",
          message: `Row ${committedRowsOffset + split.rowIndex + 1} exceeds the 5 MiB request ceiling.`,
        };
        return;
      }

      totalChunks = split.chunks.length;
      for (let i = nextChunkIndex; i < split.chunks.length; i++) {
        const chunk = split.chunks[i]!;
        const ans = await sendImportChunk(
          browserClient(scope),
          connection.id,
          {
            import_session_id: activeSessionId,
            chunk_index: chunk.chunkIndex,
            rows: chunk.rows,
          },
          controller.signal
        );
        insertedTotal += ans.inserted;
        nextChunkIndex = i + 1;
      }

      await completeChunkedImport(
        browserClient(scope),
        connection.id,
        activeSessionId,
        controller.signal
      );

      completed = true;
      importedColumnNames = mappingCheck.ok
        ? mappingCheck.included.map((c) => c.targetName.trim()).filter(Boolean)
        : [];
      selectedIndexCols = [];
      postIndexesApplied = false;
      postIndexStarted = false;
      committedRowsOffset = 0;
      // Clear large parsed array buffers after successful commit to free browser RAM.
      parsed = null;
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: tablesKeys.list(scope, connection.id, targetSchema),
        }),
        queryClient.invalidateQueries({
          queryKey: tablesKeys.detail(scope, connection.id, targetSchema, targetTable.trim()),
        }),
      ]);
      toast.success(m.import_completed_title());
    } catch (failure) {
      if (controller.signal.aborted) return;
      const classified = classifyImportFailure(failure);
      uploadFailure = classified;
      if (classified.kind === "too_large") {
        chunkByteBudget = Math.max(256_000, Math.floor(chunkByteBudget / 2));
        if (!retried413) {
          uploading = false;
          if (uploadController === controller) uploadController = null;
          await uploadChunks(true);
          return;
        }
      } else if (classified.kind === "quota_exceeded") {
        await releaseImportSession(activeSessionId);
      } else if (
        (classified.kind === "concurrency_limit" || classified.kind === "rate_limited") &&
        classified.retryAfter
      ) {
        cooldownSeconds = classified.retryAfter;
      } else if (classified.kind === "session_expired") {
        committedRowsOffset = insertedTotal;
        await releaseImportSession(activeSessionId);
        importSessionId = null;
      }
    } finally {
      if (uploadController === controller) uploadController = null;
      uploading = false;
    }
  }
</script>

<PageHeader title={m.import_title()} lead={`${connection.name} · ${m.import_lead()}`} />

<div class="flex flex-col gap-6" data-testid="import-wizard">
  {#if !importAccess.allowed}
    <Alert.Root variant="destructive" data-testid="import-access-blocker">
      <AlertTriangleIcon class="size-4" aria-hidden="true" />
      <Alert.Title>{importAccess.blocker.label}</Alert.Title>
      {#if importAccess.blocker.message}
        <Alert.Description>{importAccess.blocker.message}</Alert.Description>
      {/if}
    </Alert.Root>
  {/if}

  {#if completed}
    <Card.Root data-testid="import-complete-card">
      <Card.Header>
        <Card.Title class="flex items-center gap-2 text-base">
          <CheckCircle2Icon class="size-5 text-success" aria-hidden="true" />
          {m.import_completed_title()}
        </Card.Title>
        <Card.Description>
          {m.import_upload_progress({
            sent: totalChunks,
            total: totalChunks,
            rows: insertedTotal,
          })}
        </Card.Description>
      </Card.Header>
      <Card.Content class="flex flex-col gap-4">
        <div class="flex flex-wrap gap-2">
          <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- direct route path -->
          <Button
            href={`/w/${workspaceId}/c/${connection.id}/tables/${targetSchema}/${targetTable.trim()}`}
            data-testid="import-open-table-link"
          >
            {m.import_view_table()}
          </Button>
          <Button
            type="button"
            variant="outline"
            onclick={() => {
              completed = false;
              selectedFile = null;
              importSessionId = null;
              initResponse = null;
              importedColumnNames = [];
              selectedIndexCols = [];
              postIndexesApplied = false;
              postIndexStarted = false;
              postIndexFlow.close();
            }}
          >
            {m.import_another()}
          </Button>
        </div>

        {#if importedColumnNames.length > 0 && !postIndexesApplied && importAccess.allowed}
          <div
            class="flex flex-col gap-3 rounded-lg border p-3"
            data-testid="import-post-index-section"
          >
            <p class="text-sm font-medium">Optional post-import indexes</p>
            <div class="flex flex-wrap gap-3">
              {#each importedColumnNames as colName (colName)}
                <label class="flex items-center gap-2 font-mono text-xs">
                  <Checkbox
                    checked={selectedIndexCols.includes(colName)}
                    onCheckedChange={(checked) => {
                      if (checked && !selectedIndexCols.includes(colName)) {
                        selectedIndexCols = [...selectedIndexCols, colName];
                      } else if (!checked) {
                        selectedIndexCols = selectedIndexCols.filter((c) => c !== colName);
                      }
                    }}
                  />
                  {colName}
                </label>
              {/each}
            </div>
            <div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={selectedIndexCols.length === 0}
                onclick={() => {
                  postIndexStarted = true;
                  postIndexFlow.edit();
                }}
                data-testid="import-post-index-btn"
              >
                Preview post-import indexes
              </Button>
            </div>
            {#if postIndexStarted}
              <SchemaChangePanel
                flow={postIndexFlow}
                title="Add post-import indexes"
                target={`${targetSchema}.${targetTable.trim()}`}
              />
            {/if}
          </div>
        {/if}
      </Card.Content>
    </Card.Root>
  {:else}
    <Card.Root>
      <Card.Header>
        <Card.Title class="flex items-center gap-2 text-base">
          <FileSpreadsheetIcon class="size-4" aria-hidden="true" />
          {m.import_step_file()}
        </Card.Title>
        <Card.Description>{m.import_dropzone_hint()}</Card.Description>
      </Card.Header>
      <Card.Content class="flex flex-col gap-4">
        {#if fileError}
          <Alert.Root variant="destructive" data-testid="import-file-error">
            <AlertTriangleIcon class="size-4" aria-hidden="true" />
            <Alert.Description>{fileError}</Alert.Description>
          </Alert.Root>
        {/if}

        <div class="flex flex-col gap-1.5">
          <Label for="{id}-file">{m.import_dropzone_label()}</Label>
          <input
            id="{id}-file"
            type="file"
            accept=".csv,.tsv,.txt,.json,.ndjson,.jsonl,.xlsx,.xls"
            onchange={onFileSelected}
            disabled={parsing || uploading}
            class="block w-full rounded-md border border-border bg-surface px-3 py-2 text-sm file:mr-3 file:rounded file:border-0 file:bg-muted file:px-2.5 file:py-1 file:text-xs file:font-medium"
            data-testid="import-file-input"
          />
        </div>

        {#if fileKind === "csv" || fileKind === "xlsx"}
          <div class="flex flex-wrap items-center gap-4">
            {#if fileKind === "csv"}
              <div class="flex items-center gap-2">
                <Label for="{id}-delim">{m.import_csv_delimiter()}</Label>
                <Select.Root
                  type="single"
                  value={delimiter}
                  onValueChange={(next) => {
                    if (next) {
                      delimiter = next;
                      if (selectedFile && fileKind) void runParse(selectedFile, fileKind);
                    }
                  }}
                >
                  <Select.Trigger id="{id}-delim" class="w-28">
                    {delimiter}
                  </Select.Trigger>
                  <Select.Content>
                    <Select.Item value="auto" label="Auto">Auto</Select.Item>
                    <Select.Item value="," label=",">Comma (,)</Select.Item>
                    <Select.Item value=";" label=";">Semicolon (;)</Select.Item>
                    <Select.Item value={TAB_DELIMITER} label="Tab">Tab</Select.Item>
                    <Select.Item value="|" label="|">Pipe (|)</Select.Item>
                  </Select.Content>
                </Select.Root>
              </div>
            {/if}

            {#if fileKind === "xlsx" && sheetNames.length > 1}
              <div class="flex items-center gap-2">
                <Label for="{id}-sheet">Sheet</Label>
                <Select.Root
                  type="single"
                  value={String(sheetIndex)}
                  onValueChange={(next) => {
                    if (next) {
                      sheetIndex = Number(next);
                      if (selectedFile && fileKind) void runParse(selectedFile, fileKind);
                    }
                  }}
                >
                  <Select.Trigger id="{id}-sheet" class="w-40">
                    {sheetNames[sheetIndex] ?? "Sheet 1"}
                  </Select.Trigger>
                  <Select.Content>
                    {#each sheetNames as name, idx (name)}
                      <Select.Item value={String(idx)} label={name}>{name}</Select.Item>
                    {/each}
                  </Select.Content>
                </Select.Root>
              </div>
            {/if}

            <label class="flex items-center gap-2 text-sm">
              <Checkbox
                bind:checked={hasHeader}
                onchange={() => {
                  if (selectedFile && fileKind) void runParse(selectedFile, fileKind);
                }}
              />
              {m.import_csv_has_header()}
            </label>
          </div>
        {/if}

        {#if parsing}
          <p class="flex items-center gap-2 text-sm text-text-secondary">
            <LoaderCircleIcon class="size-4 animate-spin" aria-hidden="true" />
            {m.import_parsing()}
          </p>
        {:else if parsed}
          <p class="text-sm font-medium" data-testid="import-parsed-summary">
            {m.import_preview_summary({ rows: parsed.rows.length, cols: parsed.headers.length })}
          </p>
        {/if}
      </Card.Content>
    </Card.Root>

    {#if parsed}
      <Card.Root>
        <Card.Header>
          <Card.Title class="text-base">{m.import_step_target()}</Card.Title>
        </Card.Header>
        <Card.Content class="flex flex-col gap-4">
          <RadioGroup.Root
            value={targetMode}
            onValueChange={(next) => {
              if (next === "existing" || next === "new") {
                targetMode = next;
                if (next === "new" && selectedFile && !targetTable) {
                  targetTable = suggestTableName(selectedFile.name);
                }
                rebuildMappingsFromParsed();
              }
            }}
            class="flex flex-wrap gap-4"
          >
            <label class="flex items-center gap-2 text-sm">
              <RadioGroup.Item value="existing" />
              {m.import_mode_existing()}
            </label>
            <label class="flex items-center gap-2 text-sm">
              <RadioGroup.Item value="new" />
              {m.import_mode_new()}
            </label>
          </RadioGroup.Root>

          <div class="grid gap-4 sm:grid-cols-2">
            <div class="flex flex-col gap-1.5">
              <Label for="{id}-schema">{m.import_schema_name()}</Label>
              <Select.Root
                type="single"
                value={targetSchema}
                onValueChange={(next) => next && void onSchemaChanged(next)}
              >
                <Select.Trigger id="{id}-schema" class="w-full" data-testid="import-schema-select">
                  {targetSchema}
                </Select.Trigger>
                <Select.Content>
                  {#each schemas as s (s)}
                    <Select.Item value={s} label={s}>{s}</Select.Item>
                  {/each}
                </Select.Content>
              </Select.Root>
            </div>

            <div class="flex flex-col gap-1.5">
              {#if targetMode === "existing"}
                <Label for="{id}-existing-table">{m.import_existing_table()}</Label>
                <Select.Root
                  type="single"
                  value={targetTable}
                  onValueChange={(next) => {
                    if (next) {
                      targetTable = next;
                      void loadExistingTable(targetSchema, next);
                    }
                  }}
                >
                  <Select.Trigger
                    id="{id}-existing-table"
                    class="w-full"
                    data-testid="import-existing-table"
                  >
                    {targetTable || m.import_existing_table()}
                  </Select.Trigger>
                  <Select.Content>
                    {#each availableTables as t (t)}
                      <Select.Item value={t} label={t}>{t}</Select.Item>
                    {/each}
                  </Select.Content>
                </Select.Root>
              {:else}
                <Label for="{id}-new-table">{m.import_table_name()}</Label>
                <Input
                  id="{id}-new-table"
                  bind:value={targetTable}
                  data-testid="import-new-table-input"
                />
              {/if}
            </div>
          </div>
        </Card.Content>
      </Card.Root>

      <Card.Root>
        <Card.Header>
          <Card.Title class="text-base">{m.import_step_mapping()}</Card.Title>
        </Card.Header>
        <Card.Content class="flex flex-col gap-3">
          {#if sensitiveLoadError}
            <Alert.Root data-testid="import-sensitive-warning">
              <AlertTriangleIcon class="size-4 text-warning" aria-hidden="true" />
              <Alert.Description>{sensitiveLoadError}</Alert.Description>
            </Alert.Root>
          {/if}

          {#if !mappingCheck.ok}
            <Alert.Root variant="destructive" data-testid="import-mapping-error">
              <AlertTriangleIcon class="size-4" aria-hidden="true" />
              <Alert.Description>{mappingCheck.errors.join(", ")}</Alert.Description>
            </Alert.Root>
          {/if}

          {#if encodedPreview.invalidCount > 0}
            <Alert.Root data-testid="import-row-validation-warning">
              <AlertTriangleIcon class="size-4 text-warning" aria-hidden="true" />
              <Alert.Description>
                {m.import_row_errors_title({ count: encodedPreview.invalidCount })}
              </Alert.Description>
            </Alert.Root>
          {/if}

          <div class="rounded-lg border">
            <Table.Root>
              <Table.Header>
                <Table.Row>
                  <Table.Head>{m.import_col_include()}</Table.Head>
                  <Table.Head>{m.import_col_source()}</Table.Head>
                  <Table.Head>{m.import_col_target()}</Table.Head>
                  <Table.Head>{m.import_col_type()}</Table.Head>
                  <Table.Head>{m.import_col_nullable()}</Table.Head>
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {#each mappings as col (col.sourceIndex)}
                  <Table.Row>
                    <Table.Cell>
                      <Checkbox
                        bind:checked={col.include}
                        disabled={Boolean(col.isMasked) || col.isUpdatable === false}
                      />
                    </Table.Cell>
                    <Table.Cell class="font-mono text-xs">{col.sourceName}</Table.Cell>
                    <Table.Cell>
                      <Input bind:value={col.targetName} class="h-8 font-mono text-xs" />
                    </Table.Cell>
                    <Table.Cell>
                      <Input
                        bind:value={col.pgType}
                        disabled={targetMode === "existing" &&
                          Boolean(existingDetail?.columns?.some((c) => c.name === col.targetName))}
                        class="h-8 font-mono text-xs"
                      />
                    </Table.Cell>
                    <Table.Cell>
                      <Checkbox bind:checked={col.nullable} />
                    </Table.Cell>
                  </Table.Row>
                {/each}
              </Table.Body>
            </Table.Root>
          </div>
        </Card.Content>
      </Card.Root>

      <Card.Root>
        <Card.Header>
          <Card.Title class="text-base">{m.import_step_schema()}</Card.Title>
        </Card.Header>
        <Card.Content class="flex flex-col gap-4">
          <div class="flex flex-wrap gap-2">
            <Button
              type="button"
              disabled={!importAccess.allowed ||
                !mappingCheck.ok ||
                !targetTable.trim() ||
                uploading}
              onclick={() => void checkAndInitImport(committedRowsOffset > 0)}
              data-testid="import-init-btn"
            >
              {m.import_init_check()}
            </Button>
          </div>

          {#if initResponse?.status === "schema_changes_required"}
            <div data-testid="import-schema-change-box">
              <SchemaChangePanel
                flow={schemaFlow}
                title={targetMode === "new"
                  ? m.import_schema_action_create()
                  : m.import_schema_action_add_cols()}
                target={`${targetSchema}.${targetTable.trim()}`}
              />
            </div>
          {:else if initResponse?.status === "ready_for_chunks"}
            <Alert.Root data-testid="import-schema-ready-alert">
              <CheckCircle2Icon class="size-4 text-success" aria-hidden="true" />
              <Alert.Description>{m.import_schema_ready()}</Alert.Description>
            </Alert.Root>
          {/if}
        </Card.Content>
      </Card.Root>

      {#if importSessionId}
        <Card.Root>
          <Card.Header>
            <Card.Title class="text-base">{m.import_step_upload()}</Card.Title>
          </Card.Header>
          <Card.Content class="flex flex-col gap-4">
            {#if uploadFailure}
              <Alert.Root variant="destructive" data-testid="import-upload-error">
                <AlertTriangleIcon class="size-4" aria-hidden="true" />
                <Alert.Description>
                  {uploadFailure.kind === "network_uncertain"
                    ? m.import_network_uncertain()
                    : uploadFailure.message}
                </Alert.Description>
              </Alert.Root>
            {/if}

            {#if totalChunks > 0}
              <div class="flex flex-col gap-2">
                <Progress value={Math.round((nextChunkIndex / totalChunks) * 100)} />
                <p
                  class="text-sm text-text-secondary tabular-nums"
                  data-testid="import-progress-text"
                >
                  {m.import_upload_progress({
                    sent: nextChunkIndex,
                    total: totalChunks,
                    rows: insertedTotal,
                  })}
                </p>
              </div>
            {/if}

            <div class="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                disabled={uploading || cooldownSeconds > 0 || encodedPreview.validRows.length === 0}
                onclick={() => void uploadChunks()}
                data-testid="import-upload-btn"
              >
                {#if uploading}
                  <LoaderCircleIcon class="size-4 animate-spin" aria-hidden="true" />
                {:else}
                  <UploadIcon class="size-4" aria-hidden="true" />
                {/if}
                {nextChunkIndex > 0 || committedRowsOffset > 0
                  ? m.import_upload_resume()
                  : m.import_upload_start()}
              </Button>
              {#if uploading}
                <Button
                  type="button"
                  variant="outline"
                  onclick={() => void cancelUpload()}
                  data-testid="import-cancel-btn"
                >
                  {m.confirm_cancel()}
                </Button>
              {/if}
              {#if cooldownSeconds > 0}
                <span class="text-xs text-text-secondary tabular-nums">
                  {m.monitoring_cooldown({ seconds: cooldownSeconds })}
                </span>
              {/if}
            </div>
          </Card.Content>
        </Card.Root>
      {/if}
    {/if}
  {/if}
</div>
