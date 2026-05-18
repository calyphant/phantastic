<!-- src/lib/components/SchemaTab.svelte -->
<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import {
    createCalyphantApi,
    extractConfirmationToken,
    isConfirmationRequiredSchemaChange,
    isReviewRequiredSchemaChange,
    isStaleSchemaResponse,
    schemaEpochFieldsFromResponse,
    staleSchemaResponseFromFailure,
  } from "$lib/api";
  import PendingChangeBanners from "$lib/components/PendingChangeBanners.svelte";
  import SchemaChangeStatePanel from "$lib/components/SchemaChangeStatePanel.svelte";
  import { toast } from "$lib/stores/toast.svelte";
  import type {
    PendingSchemaChange,
    SchemaTableDetails,
    ApiFailure,
    SchemaColumn,
    SchemaIndex,
    SchemaForeignKey,
    SchemaPolicy,
    SchemaPolicyCapabilities,
    SchemaPolicyDefinition,
    SchemaPolicyExpression,
    SchemaPolicyCommand,
    SchemaEpochsResponse,
    SchemaPolicyMode,
    SqlPreviewResponse,
    VisualMigrationContractResponse,
  } from "$lib/api";

  // ── AST builder types ──
  type OperandKind =
    | "column"
    | "literal"
    | "auth_uid"
    | "auth_jwt_claim"
    | "current_user"
    | "current_role";
  type BackendOperand = Extract<SchemaPolicyExpression, { kind: string }>;

  type ExprOperator =
    | "AND"
    | "OR"
    | "NOT"
    | "="
    | "!="
    | ">"
    | ">="
    | "<"
    | "<="
    | "IS NULL"
    | "IS NOT NULL"
    | "IN";

  interface AstNode {
    id: string;
    kind: "binary" | "unary" | "operand";
    operator?: ExprOperator;
    left?: AstNode;
    right?: AstNode | AstNode[];
    expression?: AstNode;
    operandKind?: OperandKind;
    column?: string;
    value?: string;
    claim?: string;
  }

  interface Props {
    connId: string;
    tableName: string;
    slug: string;
    workspaceSlug: string;
    isReadOnly: boolean;
    details: SchemaTableDetails | null;
    loading: boolean;
    onrefresh: () => void;
  }

  let { connId, tableName, slug, workspaceSlug, isReadOnly, details, loading, onrefresh }: Props =
    $props();

  const api = createCalyphantApi({ baseUrl: "/api/v1" });

  // ── Schema sub-navigation ──
  type SchemaSectionId =
    | "overview"
    | "columns"
    | "relationships"
    | "constraints"
    | "indexes"
    | "policies"
    | "permissions"
    | "activity"
    | "settings";

  const schemaSections: Array<{
    id: SchemaSectionId;
    label: string;
    icon: string;
    description: string;
  }> = [
    {
      id: "overview",
      label: "Overview",
      icon: "⌘",
      description: "Summary, table state, and key health signals",
    },
    {
      id: "columns",
      label: "Columns",
      icon: "▦",
      description: "Column definitions, defaults, nullability, and comments",
    },
    {
      id: "relationships",
      label: "Relationships",
      icon: "↔",
      description: "Foreign keys and table connections",
    },
    {
      id: "constraints",
      label: "Constraints",
      icon: "◇",
      description: "Primary, unique, check, and correctness rules",
    },
    {
      id: "indexes",
      label: "Indexes",
      icon: "≡",
      description: "Performance indexes and access paths",
    },
    {
      id: "policies",
      label: "Policies",
      icon: "◈",
      description: "Row-level security and access policies",
    },
    {
      id: "permissions",
      label: "Permissions",
      icon: "◉",
      description: "Role, grant, and capability context",
    },
    {
      id: "activity",
      label: "Activity / Migrations",
      icon: "↺",
      description: "Schema history, migrations, and lifecycle events",
    },
    {
      id: "settings",
      label: "Settings",
      icon: "⚙",
      description: "Table-level settings and danger-zone actions",
    },
  ];

  let activeSchemaSection = $state<SchemaSectionId>("overview");

  function selectSchemaSection(section: SchemaSectionId) {
    activeSchemaSection = section;
  }

  // ── Column types + index methods (fetched once) ──
  let columnTypes = $state<
    Array<{
      type: string;
      name: string;
      requires_extension: string | null;
      smart_defaults?: Array<{ label: string; value: string }>;
    }>
  >([]);
  let indexMethods = $state<
    Array<{
      method: string;
      requires_extension: string | null;
      description: string;
      with_options?: string[];
    }>
  >([]);
  let policyCapabilities = $state<SchemaPolicyCapabilities | null>(null);
  let metaLoaded = $state(false);
  let schemaEpochs = $state<SchemaEpochsResponse | null>(null);
  let loadingSchemaEpochs = $state(false);
  let loadedSchemaEpochKey = $state<string | null>(null);
  let pendingChanges = $state<PendingSchemaChange[]>([]);
  let objectPendingChanges = $state<PendingSchemaChange[]>([]);
  const emptyIndexes: SchemaIndex[] = [];
  const emptyForeignKeys: SchemaForeignKey[] = [];
  const defaultPolicyCommands: SchemaPolicyCommand[] = [
    "SELECT",
    "INSERT",
    "UPDATE",
    "DELETE",
    "ALL",
  ];
  const defaultPolicyModes: SchemaPolicyMode[] = ["PERMISSIVE", "RESTRICTIVE"];

  async function loadMeta() {
    if (metaLoaded) return;
    const [ct, im, pc] = await Promise.all([
      api.engine.schema.columnTypes(),
      api.engine.schema.indexMethods(),
      api.engine.schema.policyCapabilities(),
    ]);
    if (ct.ok) columnTypes = ct.data.column_types;
    if (im.ok) indexMethods = im.data.index_methods;
    if (pc.ok) policyCapabilities = pc.data;
    metaLoaded = true;
  }

  $effect(() => {
    if (details) {
      loadMeta();
      hydrateEpochsFromDetails(details);
      loadSchemaEpochs();
      loadPendingChanges();
    }
  });

  function hydrateEpochsFromDetails(tableDetails: SchemaTableDetails | null) {
    if (!tableDetails) return;
    if (tableDetails.schema_epochs) {
      schemaEpochs = tableDetails.schema_epochs;
      return;
    }
    if (tableDetails.schema_epoch != null || tableDetails.object_schema_epochs) {
      schemaEpochs = {
        schema_name: tableDetails.schema,
        table_name: tableDetails.name,
        schema_epoch: tableDetails.schema_epoch ?? 0,
        object_schema_epochs: tableDetails.object_schema_epochs ?? [],
      };
    }
  }

  async function loadPendingChanges() {
    if (!connId || !tableName) return;
    const result = await api.engine.schema.pendingChanges(connId, {
      schema_name: details?.schema ?? "public",
      table_name: tableName,
    });
    if (result.ok) pendingChanges = result.data.pending_schema_changes ?? [];
  }

  async function loadObjectPendingChanges(object_type: string, object_name: string) {
    if (!connId || !object_name) return;
    const result = await api.engine.schema.pendingChanges(connId, {
      schema_name: details?.schema ?? "public",
      table_name: tableName,
      object_type,
      object_name,
    });
    if (result.ok) objectPendingChanges = result.data.pending_schema_changes ?? [];
  }

  async function loadSchemaEpochs(force = false) {
    const schemaName = details?.schema ?? "public";
    const key = `${connId}:${schemaName}:${tableName}`;
    if (!connId || !tableName || loadingSchemaEpochs || (!force && loadedSchemaEpochKey === key))
      return;
    loadingSchemaEpochs = true;
    try {
      const result = await api.engine.schema.schemaEpochs(connId, {
        schema_name: schemaName,
        table_name: tableName,
        object_type: "table",
        object_name: tableName,
      });
      if (result.ok) {
        schemaEpochs = result.data;
        loadedSchemaEpochKey = key;
      }
    } finally {
      loadingSchemaEpochs = false;
    }
  }

  function currentEpochFields() {
    return schemaEpochFieldsFromResponse(schemaEpochs, tableName, details?.schema ?? "public");
  }

  function updateEpochsFromResponse(response: VisualMigrationContractResponse | null | undefined) {
    if (!response) return;
    if (response.schema_epoch == null && !Array.isArray(response.object_schema_epochs)) return;
    schemaEpochs = {
      schema_name: details?.schema ?? "public",
      table_name: tableName,
      schema_epoch: Number(response.schema_epoch ?? schemaEpochs?.schema_epoch ?? 0),
      object_schema_epochs: Array.isArray(response.object_schema_epochs)
        ? response.object_schema_epochs
        : (schemaEpochs?.object_schema_epochs ?? []),
      current_schema_epoch:
        typeof response.current_schema_epoch === "number"
          ? response.current_schema_epoch
          : undefined,
      current_table_epoch:
        typeof response.current_table_epoch === "number" ? response.current_table_epoch : undefined,
    };
  }

  async function refreshPendingAndSchema() {
    await Promise.all([loadSchemaEpochs(true), loadPendingChanges()]);
    await onrefresh();
  }

  async function refreshAfterStaleSchema() {
    await refreshPendingAndSchema();
  }

  function handleSchemaFailure(result: ApiFailure, label = "Failed"): boolean {
    const stale = staleSchemaResponseFromFailure(result);
    if (!stale) return false;
    showSqlPreview(stale as SqlPreviewResponse, label, refreshAfterStaleSchema);
    toast.warning("Schema refresh needed", stale.message ?? "Refresh the schema and try again.");
    return true;
  }

  const routeWorkspaceSlug = $derived(workspaceSlug || slug);
  const schemaIndexes = $derived(details?.indexes ?? emptyIndexes);
  const schemaForeignKeys = $derived(details?.foreign_keys ?? emptyForeignKeys);
  const policyCommands = $derived(
    policyCapabilities?.policy_commands.length
      ? policyCapabilities.policy_commands
      : defaultPolicyCommands
  );
  const policyModes = $derived(
    policyCapabilities?.policy_modes.length ? policyCapabilities.policy_modes : defaultPolicyModes
  );

  function formatCapabilityLabel(value: string): string {
    return value.replaceAll("_", " ");
  }

  function confirmationToken(response: SqlPreviewResponse): string | null {
    return extractConfirmationToken(response);
  }

  function confirmationRetryFields(token: string | null | undefined) {
    return token
      ? { apply_mode: "now" as const, confirmed: true, confirm_token: token }
      : { apply_mode: "now" as const };
  }

  function isConfirmationBlocked(response: SqlPreviewResponse): boolean {
    return isConfirmationRequiredSchemaChange(response);
  }

  function isReviewBlocked(response: SqlPreviewResponse): boolean {
    return isReviewRequiredSchemaChange(response);
  }

  function canApplySchemaResponse(response: SqlPreviewResponse): boolean {
    if (isReviewBlocked(response)) return false;
    if (isConfirmationBlocked(response)) return confirmationToken(response) !== null;
    return true;
  }

  function toDomIdPart(value: string | number): string {
    return (
      String(value)
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, "-")
        .replace(/^-+|-+$/g, "") || "field"
    );
  }

  function fieldId(...parts: Array<string | number>): string {
    return parts.map(toDomIdPart).join("-");
  }

  function enabledPolicyFeatures(): string[] {
    if (!policyCapabilities) return [];
    return Object.entries(policyCapabilities.features)
      .filter(([, enabled]) => enabled)
      .map(([feature]) => formatCapabilityLabel(feature));
  }

  type LooseRecord = Record<string, unknown>;
  type TableGrantRow = { grantee: string; privilege_type: string; grantable?: boolean };
  type ActivityRow = {
    id?: string;
    migration_id?: string;
    version?: string;
    label?: string;
    status?: string;
    applied?: boolean;
    created_at?: string;
    applied_at?: string | null;
    summary?: string;
  };

  function detailValue<T>(key: string, fallback: T): T {
    const value = (details as (SchemaTableDetails & LooseRecord) | null)?.[key];
    return (value ?? fallback) as T;
  }

  function splitColumns(value: string): string[] {
    return value
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
  }

  function selectedIndexMethod() {
    return indexMethods.find((method) => method.method === idxForm.method) ?? null;
  }

  function selectedIndexExtension(): string | null {
    return selectedIndexMethod()?.requires_extension ?? null;
  }

  function selectedIndexSupportsVectorOptions(): boolean {
    const method = idxForm.method.toLowerCase();
    return ["ivfflat", "hnsw"].includes(method) || method.includes("vector");
  }

  function selectedIndexSupportsConcurrentBuild(): boolean {
    const method = selectedIndexMethod();
    return Boolean(
      method?.with_options?.includes("concurrently") ||
      method?.with_options?.includes("concurrent") ||
      detailValue<boolean>("supports_concurrent_index_build", false)
    );
  }

  function indexCoversColumn(columnName: string): boolean {
    return schemaIndexes.some((index) => index.columns.includes(columnName));
  }

  function missingIndexWarnings(): string[] {
    const warnings: string[] = [];
    for (const fk of schemaForeignKeys) {
      for (const column of fk.columns) {
        if (!indexCoversColumn(column)) {
          warnings.push(`Foreign key column ${column} has no visible supporting index.`);
        }
      }
    }

    for (const policy of overviewPolicies) {
      const text = `${policy.using ?? ""} ${policy.with_check ?? ""}`;
      for (const column of details?.columns ?? []) {
        if (text.includes(column.name) && !indexCoversColumn(column.name)) {
          warnings.push(
            `Policy ${policy.name} references ${column.name}, but no visible index covers it.`
          );
        }
      }
    }

    return [...new Set(warnings)];
  }

  function columnDependencies(columnName: string): string[] {
    const dependencies: string[] = [];
    for (const index of schemaIndexes) {
      if (index.columns.includes(columnName)) dependencies.push(`Index ${index.name}`);
    }
    for (const fk of schemaForeignKeys) {
      if (fk.columns.includes(columnName)) dependencies.push(`Foreign key ${fk.name}`);
    }
    for (const unique of details?.unique_constraints ?? []) {
      if (unique.columns.includes(columnName))
        dependencies.push(`Unique constraint ${unique.name}`);
    }
    for (const check of details?.check_constraints ?? []) {
      if (check.expression.includes(columnName))
        dependencies.push(`Check constraint ${check.name}`);
    }
    for (const policy of overviewPolicies) {
      if (`${policy.using ?? ""} ${policy.with_check ?? ""}`.includes(columnName)) {
        dependencies.push(`Policy ${policy.name}`);
      }
    }
    return dependencies;
  }

  function policyGroups(): Array<{ command: SchemaPolicyCommand; policies: SchemaPolicy[] }> {
    return policyCommands.map((command) => ({
      command,
      policies: (policiesData?.policies ?? []).filter((policy) => policy.command === command),
    }));
  }

  function canonicalTableHref(table: string): string {
    return `/w/${routeWorkspaceSlug}/connections/${connId}/tables/${table}`;
  }

  function tableActivityRows(): ActivityRow[] {
    return [
      ...detailValue<ActivityRow[]>("migrations", []),
      ...detailValue<ActivityRow[]>("activity", []),
    ];
  }

  function tableGrantRows(): TableGrantRow[] {
    return detailValue<TableGrantRow[]>("grants", []);
  }

  // ── Operation result / confirmation modals ──
  type SchemaMutationMode = "preview" | "apply" | "migration";

  let sqlPreview = $state<SqlPreviewResponse | null>(null);
  let sqlPreviewAction = $state<(() => Promise<void>) | null>(null);
  let sqlPreviewMigrationAction = $state<((migrationLabel: string | null) => Promise<void>) | null>(
    null
  );
  let sqlPreviewLabel = $state("");
  let sqlPreviewMigrationLabel = $state("");
  let applyingSqlPreview = $state(false);
  let savingSqlMigration = $state(false);

  interface SchemaOperationChoice {
    title: string;
    message: string;
    danger?: boolean;
    migrationLabel: string;
    preview: () => Promise<void>;
    apply: () => Promise<void>;
    saveMigration: (migrationLabel: string | null) => Promise<void>;
  }

  let schemaOperationChoice = $state<SchemaOperationChoice | null>(null);
  let schemaOperationChoiceBusy = $state<"preview" | "apply" | "migration" | null>(null);
  let schemaInlineMigrationLabel = $state("");

  function mutationOptions(mode: SchemaMutationMode, migrationLabel?: string | null) {
    return {
      ...currentEpochFields(),
      dry_run: mode === "preview",
      save_as_migration: mode === "migration" ? true : undefined,
      migration_label: mode === "migration" ? migrationLabel?.trim() || null : undefined,
    };
  }

  function mutationSuccess(
    label: string,
    mode: SchemaMutationMode,
    response?: SqlPreviewResponse
  ): string {
    if (mode !== "migration") return label;
    return response?.migration_version
      ? `Migration saved (${response.migration_version})`
      : "Migration saved";
  }

  function responseWarnings(response: SqlPreviewResponse): string[] {
    const maybe = response as SqlPreviewResponse & { warnings?: unknown; health_checks?: unknown };
    const warnings = Array.isArray(maybe.warnings) ? maybe.warnings : [];
    const healthChecks = Array.isArray(maybe.health_checks) ? maybe.health_checks : [];
    return [...warnings, ...healthChecks]
      .map((item) => (typeof item === "string" ? item : JSON.stringify(item)))
      .filter(Boolean);
  }

  function hasOperationDetails(response: SqlPreviewResponse): boolean {
    return (
      responseWarnings(response).length > 0 ||
      (response.extensions_required?.length ?? 0) > 0 ||
      isConfirmationBlocked(response) ||
      isReviewBlocked(response) ||
      !!response.migration_id ||
      !!response.migration_version ||
      !!response.migration_label
    );
  }

  function completeMutation(
    successLabel: string,
    resultLabel: string,
    mode: SchemaMutationMode,
    response: SqlPreviewResponse
  ) {
    updateEpochsFromResponse(response);
    if (isStaleSchemaResponse(response)) {
      showSqlPreview(response, resultLabel, refreshAfterStaleSchema);
      return;
    }
    if (mode === "apply" || mode === "migration") {
      loadPendingChanges();
    }
    if (mode === "migration" || hasOperationDetails(response)) {
      showSqlPreview(response, resultLabel);
      return;
    }
    toast.success(mutationSuccess(successLabel, mode, response));
  }

  function showSqlPreview(
    res: SqlPreviewResponse,
    label: string,
    onApply?: () => Promise<void>,
    onSaveMigration?: (migrationLabel: string | null) => Promise<void>
  ) {
    sqlPreview = res;
    sqlPreviewLabel = label;
    sqlPreviewAction = onApply && canApplySchemaResponse(res) ? onApply : null;
    sqlPreviewMigrationAction = onSaveMigration ?? null;
    sqlPreviewMigrationLabel = res.migration_label ?? "";
  }

  function closeSqlPreview() {
    sqlPreview = null;
    sqlPreviewAction = null;
    sqlPreviewMigrationAction = null;
    sqlPreviewMigrationLabel = "";
  }

  async function applySqlPreview() {
    if (!sqlPreviewAction || applyingSqlPreview) return;
    applyingSqlPreview = true;
    try {
      await sqlPreviewAction();
      closeSqlPreview();
    } finally {
      applyingSqlPreview = false;
    }
  }

  async function saveSqlPreviewAsMigration() {
    if (!sqlPreviewMigrationAction || savingSqlMigration) return;
    savingSqlMigration = true;
    try {
      await sqlPreviewMigrationAction(sqlPreviewMigrationLabel);
      closeSqlPreview();
    } finally {
      savingSqlMigration = false;
    }
  }

  function openSchemaOperationChoice(choice: Omit<SchemaOperationChoice, "migrationLabel">) {
    schemaOperationChoice = { ...choice, migrationLabel: "" };
  }

  function closeSchemaOperationChoice() {
    if (schemaOperationChoiceBusy) return;
    schemaOperationChoice = null;
  }

  async function runSchemaOperationChoice(mode: "preview" | "apply" | "migration") {
    if (!schemaOperationChoice || schemaOperationChoiceBusy) return;
    schemaOperationChoiceBusy = mode;
    try {
      if (mode === "preview") await schemaOperationChoice.preview();
      else if (mode === "apply") await schemaOperationChoice.apply();
      else await schemaOperationChoice.saveMigration(schemaOperationChoice.migrationLabel);
      schemaOperationChoice = null;
    } finally {
      schemaOperationChoiceBusy = null;
    }
  }

  // ══════════════════════════════════════════════
  // COLUMNS
  // ══════════════════════════════════════════════
  let expandedCol = $state<string | null>(null);
  let addingColumn = $state(false);
  let savingCol = $state(false);
  let droppingCol = $state<string | null>(null);

  interface ColForm {
    name: string;
    data_type: string;
    nullable: boolean;
    default: string;
    comment: string;
    vector_dimensions: string;
    primary_key: boolean;
    unique: boolean;
    simple_check: boolean;
    check_operator: string;
    check_value: string;
    foreign_key_table: string;
    foreign_key_column: string;
  }

  const defaultColForm = (): ColForm => ({
    name: "",
    data_type: "text",
    nullable: true,
    default: "",
    comment: "",
    vector_dimensions: "",
    primary_key: false,
    unique: false,
    simple_check: false,
    check_operator: ">",
    check_value: "",
    foreign_key_table: "",
    foreign_key_column: "id",
  });
  let colForm = $state<ColForm>(defaultColForm());
  let editColOriginal = $state<SchemaColumn | null>(null);

  function openColEdit(col: SchemaColumn) {
    if (isReadOnly) return;
    loadObjectPendingChanges("column", col.name);
    expandedCol = col.name;
    addingColumn = false;
    editColOriginal = col;
    colForm = {
      name: col.name,
      data_type: col.data_type,
      nullable: col.nullable,
      default: col.default ?? "",
      comment: col.comment ?? "",
      vector_dimensions: "",
      primary_key: col.is_primary_key,
      unique: false,
      simple_check: false,
      check_operator: ">",
      check_value: "",
      foreign_key_table: "",
      foreign_key_column: "id",
    };
    loadMeta();
  }

  function openAddColumn() {
    if (isReadOnly) return;
    loadObjectPendingChanges("table", tableName);
    addingColumn = true;
    expandedCol = "__new__";
    editColOriginal = null;
    colForm = defaultColForm();
    loadMeta();
  }

  function closeColEdit() {
    objectPendingChanges = [];
    expandedCol = null;
    addingColumn = false;
    editColOriginal = null;
  }

  async function saveColumn(mode: SchemaMutationMode = "apply", migrationLabel?: string | null) {
    savingCol = true;
    try {
      if (addingColumn) {
        const res = await api.engine.schema.addColumn(connId, {
          table_name: tableName,
          column: {
            name: colForm.name,
            data_type: colForm.data_type,
            nullable: colForm.nullable,
            default: colForm.default || null,
            comment: colForm.comment || null,
            vector_dimensions: colForm.vector_dimensions ? Number(colForm.vector_dimensions) : null,
            primary_key: colForm.primary_key || undefined,
            unique: colForm.unique || undefined,
            check: colForm.simple_check
              ? { operator: colForm.check_operator, value: colForm.check_value || undefined }
              : null,
            references: colForm.foreign_key_table
              ? `${colForm.foreign_key_table}(${colForm.foreign_key_column || "id"})`
              : null,
          },
          ...mutationOptions(mode, migrationLabel),
        });
        if (!res.ok) {
          if (!handleSchemaFailure(res, "Add column")) toast.error("Failed", res.error.error);
          return;
        }
        if (mode === "preview") {
          showSqlPreview(
            res.data,
            "Add column",
            () => saveColumn("apply"),
            (label) => saveColumn("migration", label)
          );
          return;
        }
        completeMutation("Column added", "Add column", mode, res.data);
        closeColEdit();
        if (mode === "apply") onrefresh();
      } else if (editColOriginal) {
        const res = await api.engine.schema.alterColumn(connId, {
          table_name: tableName,
          column_name: editColOriginal.name,
          new_name: colForm.name !== editColOriginal.name ? colForm.name : undefined,
          new_type: colForm.data_type !== editColOriginal.data_type ? colForm.data_type : undefined,
          set_nullable:
            colForm.nullable !== editColOriginal.nullable ? colForm.nullable : undefined,
          set_default:
            colForm.default && colForm.default !== (editColOriginal.default ?? "")
              ? colForm.default
              : undefined,
          drop_default: !colForm.default && !!editColOriginal.default ? true : undefined,
          ...mutationOptions(mode, migrationLabel),
        });
        if (!res.ok) {
          if (!handleSchemaFailure(res, "Alter column")) toast.error("Failed", res.error.error);
          return;
        }
        if (mode === "preview") {
          showSqlPreview(
            res.data,
            "Alter column",
            () => saveColumn("apply"),
            (label) => saveColumn("migration", label)
          );
          return;
        }
        const commentChanged = colForm.comment !== (editColOriginal.comment ?? "");
        if (commentChanged) {
          const commentRes = await api.engine.schema.setColumnComment(
            connId,
            tableName,
            editColOriginal.name,
            { comment: colForm.comment || null, ...mutationOptions(mode, migrationLabel) }
          );
          if (!commentRes.ok) {
            toast.error("Column saved, comment failed", commentRes.error.error);
            return;
          }
        }
        await saveColumnShortcuts(editColOriginal.name, mode, migrationLabel);
        completeMutation("Column updated", "Alter column", mode, res.data);
        closeColEdit();
        if (mode === "apply") onrefresh();
      }
    } finally {
      savingCol = false;
    }
  }

  async function saveColumnShortcuts(
    columnName: string,
    mode: SchemaMutationMode,
    migrationLabel?: string | null
  ) {
    if (colForm.primary_key && !editColOriginal?.is_primary_key) {
      await api.engine.schema.addPrimaryKey(connId, {
        table: tableName,
        name: `${tableName}_${columnName}_pk`,
        columns: [columnName],
        ...mutationOptions(mode, migrationLabel),
      });
    }
    if (colForm.unique) {
      await api.engine.schema.addUniqueConstraint(connId, {
        table: tableName,
        name: `${tableName}_${columnName}_key`,
        columns: [columnName],
        ...mutationOptions(mode, migrationLabel),
      });
    }
    if (colForm.simple_check) {
      await api.engine.schema.addCheckConstraint(connId, {
        table: tableName,
        name: `${tableName}_${columnName}_check`,
        column_name: columnName,
        constraint: { operator: colForm.check_operator, value: colForm.check_value || undefined },
        ...mutationOptions(mode, migrationLabel),
      });
    }
    if (colForm.foreign_key_table) {
      await api.engine.schema.addForeignKey(connId, {
        table: tableName,
        name: `${tableName}_${columnName}_fkey`,
        columns: [columnName],
        ref_table: colForm.foreign_key_table,
        ref_columns: [colForm.foreign_key_column || "id"],
        ...mutationOptions(mode, migrationLabel),
      });
    }
  }

  async function dropColumnOperation(
    colName: string,
    mode: SchemaMutationMode = "apply",
    migrationLabel?: string | null,
    confirmTokenValue?: string | null
  ) {
    droppingCol = colName;
    try {
      const res = await api.engine.schema.dropColumn(connId, {
        table_name: tableName,
        column_name: colName,
        ...mutationOptions(mode, migrationLabel),
        ...(mode === "apply" && confirmTokenValue
          ? confirmationRetryFields(confirmTokenValue)
          : {}),
      });
      if (!res.ok) {
        if (!handleSchemaFailure(res, "Schema operation")) toast.error("Failed", res.error.error);
        return;
      }
      if (mode === "preview" || isConfirmationBlocked(res.data) || isReviewBlocked(res.data)) {
        showSqlPreview(
          res.data,
          `Drop column ${colName}`,
          () => dropColumnOperation(colName, "apply", null, confirmationToken(res.data)),
          (label) => dropColumnOperation(colName, "migration", label, confirmationToken(res.data))
        );
        return;
      }
      completeMutation("Column dropped", `Drop column ${colName}`, mode, res.data);
      if (mode === "apply") onrefresh();
    } finally {
      droppingCol = null;
    }
  }

  function dropColumn(colName: string) {
    openSchemaOperationChoice({
      title: `Drop column ${colName}`,
      message: `Dropping column "${colName}" can permanently remove stored data and dependent objects. Dependencies: ${columnDependencies(colName).join(", ") || "none detected"}. Review generated SQL before applying or save it as a migration for review.`,
      danger: true,
      preview: () => dropColumnOperation(colName, "preview"),
      apply: () => dropColumnOperation(colName, "apply"),
      saveMigration: (label) => dropColumnOperation(colName, "migration", label),
    });
  }

  // ══════════════════════════════════════════════
  // INDEXES
  // ══════════════════════════════════════════════
  let addingIndex = $state(false);
  let savingIndex = $state(false);

  interface IdxForm {
    name: string;
    columns: string;
    unique: boolean;
    method: string;
    predicate: string;
    vector_lists: string;
    vector_m: string;
    vector_ef_construction: string;
    concurrently: boolean;
  }
  let idxForm = $state<IdxForm>({
    name: "",
    columns: "",
    unique: false,
    method: "btree",
    predicate: "",
    vector_lists: "",
    vector_m: "",
    vector_ef_construction: "",
    concurrently: false,
  });

  function openAddIndex() {
    if (isReadOnly) return;
    loadObjectPendingChanges("index", idxForm.name || tableName);
    addingIndex = true;
    loadMeta();
  }
  function closeAddIndex() {
    objectPendingChanges = [];
    addingIndex = false;
    idxForm = {
      name: "",
      columns: "",
      unique: false,
      method: "btree",
      predicate: "",
      vector_lists: "",
      vector_m: "",
      vector_ef_construction: "",
      concurrently: false,
    };
  }

  async function saveIndex(mode: SchemaMutationMode = "apply", migrationLabel?: string | null) {
    savingIndex = true;
    try {
      const cols = idxForm.columns
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await api.engine.schema.createIndex(connId, {
        table_name: tableName,
        index: {
          name: idxForm.name,
          columns: cols,
          unique: idxForm.unique,
          method: idxForm.method,
          predicate: idxForm.predicate || null,
          vector_lists: idxForm.vector_lists ? Number(idxForm.vector_lists) : null,
          vector_m: idxForm.vector_m ? Number(idxForm.vector_m) : null,
          vector_ef_construction: idxForm.vector_ef_construction
            ? Number(idxForm.vector_ef_construction)
            : null,
        },
        concurrently: selectedIndexSupportsConcurrentBuild() ? idxForm.concurrently : undefined,
        ...mutationOptions(mode, migrationLabel),
      });
      if (!res.ok) {
        if (!handleSchemaFailure(res, "Schema operation")) toast.error("Failed", res.error.error);
        return;
      }
      if (mode === "preview") {
        showSqlPreview(
          res.data,
          "Create index",
          () => saveIndex("apply"),
          (label) => saveIndex("migration", label)
        );
        return;
      }
      completeMutation("Index created", "Create index", mode, res.data);
      closeAddIndex();
      if (mode === "apply") onrefresh();
    } finally {
      savingIndex = false;
    }
  }

  async function dropIndexOperation(
    indexName: string,
    mode: SchemaMutationMode = "apply",
    migrationLabel?: string | null,
    confirmTokenValue?: string | null
  ) {
    const res = await api.engine.schema.dropIndex(connId, indexName, {
      schema_name: "public",
      ...mutationOptions(mode, migrationLabel),
      ...(mode === "apply" && confirmTokenValue ? confirmationRetryFields(confirmTokenValue) : {}),
    });
    if (!res.ok) {
      if (!handleSchemaFailure(res, "Schema operation")) toast.error("Failed", res.error.error);
      return;
    }
    if (mode === "preview" || isConfirmationBlocked(res.data) || isReviewBlocked(res.data)) {
      showSqlPreview(
        res.data,
        `Drop index ${indexName}`,
        () => dropIndexOperation(indexName, "apply", null, confirmationToken(res.data)),
        (label) => dropIndexOperation(indexName, "migration", label, confirmationToken(res.data))
      );
      return;
    }
    completeMutation("Index dropped", `Drop index ${indexName}`, mode, res.data);
    if (mode === "apply") onrefresh();
  }

  function dropIndex(indexName: string) {
    openSchemaOperationChoice({
      title: `Drop index ${indexName}`,
      message: `Dropping index "${indexName}" can affect query performance. Review generated SQL before applying or save it as a migration for review.`,
      danger: true,
      preview: () => dropIndexOperation(indexName, "preview"),
      apply: () => dropIndexOperation(indexName, "apply"),
      saveMigration: (label) => dropIndexOperation(indexName, "migration", label),
    });
  }

  // ══════════════════════════════════════════════
  // CONSTRAINTS
  // ══════════════════════════════════════════════
  let addingConstraint = $state<"primary_key" | "unique" | "check" | null>(null);
  let savingConstraint = $state(false);
  interface ConstraintForm {
    name: string;
    columns: string;
    expression: string;
    operator: string;
    value: string;
    column: string;
  }
  let constraintForm = $state<ConstraintForm>({
    name: "",
    columns: "",
    expression: "",
    operator: ">",
    value: "",
    column: "",
  });

  function openAddConstraint(type: "primary_key" | "unique" | "check") {
    if (isReadOnly) return;
    loadObjectPendingChanges("constraint", constraintForm.name || tableName);
    addingConstraint = type;
  }
  function closeAddConstraint() {
    objectPendingChanges = [];
    addingConstraint = null;
    constraintForm = {
      name: "",
      columns: "",
      expression: "",
      operator: ">",
      value: "",
      column: "",
    };
  }

  async function saveConstraint(
    mode: SchemaMutationMode = "apply",
    migrationLabel?: string | null
  ) {
    savingConstraint = true;
    try {
      let res;
      if (addingConstraint === "primary_key") {
        res = await api.engine.schema.addPrimaryKey(connId, {
          table: tableName,
          name: constraintForm.name || null,
          columns: splitColumns(constraintForm.columns),
          ...mutationOptions(mode, migrationLabel),
        });
      } else if (addingConstraint === "unique") {
        res = await api.engine.schema.addUniqueConstraint(connId, {
          table: tableName,
          name: constraintForm.name,
          columns: splitColumns(constraintForm.columns),
          ...mutationOptions(mode, migrationLabel),
        });
      } else {
        res = await api.engine.schema.addCheckConstraint(connId, {
          table: tableName,
          name: constraintForm.name,
          column_name: constraintForm.column,
          constraint: { operator: constraintForm.operator, value: constraintForm.value },
          ...mutationOptions(mode, migrationLabel),
        });
      }
      if (!res.ok) {
        if (!handleSchemaFailure(res, "Schema operation")) toast.error("Failed", res.error.error);
        return;
      }
      if (mode === "preview") {
        showSqlPreview(
          res.data,
          `Add ${addingConstraint} constraint`,
          () => saveConstraint("apply"),
          (label) => saveConstraint("migration", label)
        );
        return;
      }
      completeMutation("Constraint added", `Add ${addingConstraint} constraint`, mode, res.data);
      closeAddConstraint();
      if (mode === "apply") onrefresh();
    } finally {
      savingConstraint = false;
    }
  }

  async function dropConstraintOperation(
    name: string,
    mode: SchemaMutationMode = "apply",
    migrationLabel?: string | null,
    confirmTokenValue?: string | null
  ) {
    const res = await api.engine.schema.dropConstraint(connId, name, {
      table: tableName,
      ...mutationOptions(mode, migrationLabel),
      ...(mode === "apply" && confirmTokenValue ? confirmationRetryFields(confirmTokenValue) : {}),
    });
    if (!res.ok) {
      if (!handleSchemaFailure(res, "Schema operation")) toast.error("Failed", res.error.error);
      return;
    }
    if (mode === "preview" || isConfirmationBlocked(res.data) || isReviewBlocked(res.data)) {
      showSqlPreview(
        res.data,
        `Drop constraint ${name}`,
        () => dropConstraintOperation(name, "apply", null, confirmationToken(res.data)),
        (label) => dropConstraintOperation(name, "migration", label, confirmationToken(res.data))
      );
      return;
    }
    completeMutation("Constraint dropped", `Drop constraint ${name}`, mode, res.data);
    if (mode === "apply") onrefresh();
  }

  function dropConstraint(name: string) {
    openSchemaOperationChoice({
      title: `Drop constraint ${name}`,
      message: `Dropping constraint "${name}" can reduce data correctness guarantees. Review generated SQL before applying or save it as a migration for review.`,
      danger: true,
      preview: () => dropConstraintOperation(name, "preview"),
      apply: () => dropConstraintOperation(name, "apply"),
      saveMigration: (label) => dropConstraintOperation(name, "migration", label),
    });
  }

  // ══════════════════════════════════════════════
  // RELATIONSHIPS (FK)
  // ══════════════════════════════════════════════
  let addingFk = $state(false);
  let savingFk = $state(false);
  type ForeignKeyAction = "NO ACTION" | "RESTRICT" | "CASCADE" | "SET NULL" | "SET DEFAULT";
  interface FkForm {
    name: string;
    columns: string;
    ref_table: string;
    ref_columns: string;
    on_delete: ForeignKeyAction;
    on_update: ForeignKeyAction;
  }
  let fkForm = $state<FkForm>({
    name: "",
    columns: "",
    ref_table: "",
    ref_columns: "",
    on_delete: "NO ACTION",
    on_update: "NO ACTION",
  });

  let editingFk = $state<string | null>(null);

  function openAddFk() {
    if (isReadOnly) return;
    loadObjectPendingChanges("foreign_key", fkForm.name || tableName);
    addingFk = true;
  }
  function closeAddFk() {
    objectPendingChanges = [];
    addingFk = false;
    editingFk = null;
    fkForm = {
      name: "",
      columns: "",
      ref_table: "",
      ref_columns: "",
      on_delete: "NO ACTION",
      on_update: "NO ACTION",
    };
  }

  function openEditFk(fk: SchemaForeignKey) {
    if (isReadOnly) return;
    addingFk = true;
    editingFk = fk.name;
    fkForm = {
      name: fk.name,
      columns: fk.columns.join(", "),
      ref_table: fk.referred_table,
      ref_columns: fk.referred_columns.join(", "),
      on_delete: fk.on_delete as ForeignKeyAction,
      on_update: fk.on_update as ForeignKeyAction,
    };
  }

  async function saveFk(mode: SchemaMutationMode = "apply", migrationLabel?: string | null) {
    savingFk = true;
    try {
      const res = editingFk
        ? await api.engine.schema.alterForeignKey(connId, editingFk, {
            table: tableName,
            on_delete: fkForm.on_delete,
            on_update: fkForm.on_update,
            ...mutationOptions(mode, migrationLabel),
          })
        : await api.engine.schema.addForeignKey(connId, {
            table: tableName,
            name: fkForm.name,
            columns: fkForm.columns
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean),
            ref_table: fkForm.ref_table,
            ref_columns: fkForm.ref_columns
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean),
            on_delete: fkForm.on_delete,
            on_update: fkForm.on_update,
            ...mutationOptions(mode, migrationLabel),
          });
      if (!res.ok) {
        if (!handleSchemaFailure(res, "Schema operation")) toast.error("Failed", res.error.error);
        return;
      }
      if (mode === "preview") {
        showSqlPreview(
          res.data,
          editingFk ? "Edit foreign key" : "Add foreign key",
          () => saveFk("apply"),
          (label) => saveFk("migration", label)
        );
        return;
      }
      completeMutation(
        editingFk ? "Foreign key updated" : "Foreign key added",
        editingFk ? "Edit foreign key" : "Add foreign key",
        mode,
        res.data
      );
      closeAddFk();
      if (mode === "apply") onrefresh();
    } finally {
      savingFk = false;
    }
  }

  async function dropFkOperation(
    name: string,
    mode: SchemaMutationMode = "apply",
    migrationLabel?: string | null,
    confirmTokenValue?: string | null
  ) {
    await dropConstraintOperation(name, mode, migrationLabel, confirmTokenValue);
  }

  function dropFk(name: string) {
    openSchemaOperationChoice({
      title: `Drop foreign key ${name}`,
      message: `Dropping foreign key "${name}" removes relationship enforcement. Review generated SQL before applying or save it as a migration for review.`,
      danger: true,
      preview: () => dropFkOperation(name, "preview"),
      apply: () => dropFkOperation(name, "apply"),
      saveMigration: (label) => dropFkOperation(name, "migration", label),
    });
  }

  // ══════════════════════════════════════════════
  // POLICIES
  // ══════════════════════════════════════════════
  let policiesData = $state<{
    rls: { enabled: boolean; forced: boolean };
    policies: SchemaPolicy[];
  } | null>(null);
  let loadingPolicies = $state(false);
  let policiesLoaded = $state(false);
  let togglingRls = $state(false);
  let addingPolicy = $state(false);
  let expandedPolicy = $state<string | null>(null);
  let savingPolicy = $state(false);

  interface PolicyForm {
    name: string;
    command: SchemaPolicyCommand;
    mode: SchemaPolicyMode;
    roles: string;
    using: string;
    with_check: string;
  }

  const defaultPolicyForm = (): PolicyForm => ({
    name: "",
    command: "SELECT",
    mode: "PERMISSIVE",
    roles: "authenticated",
    using: "",
    with_check: "",
  });

  let policyForm = $state<PolicyForm>(defaultPolicyForm());

  // ── AST builder state ──
  let usingAst = $state<AstNode | null>(null);
  let withCheckAst = $state<AstNode | null>(null);

  function makeId(): string {
    return Math.random().toString(36).slice(2, 8);
  }

  function makeOperand(operandKind: OperandKind = "column"): AstNode {
    return { id: makeId(), kind: "operand", operandKind, column: "", value: "", claim: "" };
  }

  function makeBinary(operator: ExprOperator = "="): AstNode {
    return {
      id: makeId(),
      kind: "binary",
      operator,
      left: makeOperand("column"),
      right: makeOperand("auth_uid"),
    };
  }

  function operandToBackend(node: AstNode): BackendOperand | null {
    if (node.kind !== "operand") return null;
    if (node.operandKind === "column") return { kind: "column", column: node.column ?? "" };
    if (node.operandKind === "literal") return { kind: "literal", value: node.value ?? "" };
    if (node.operandKind === "auth_uid") return { kind: "auth_uid" };
    if (node.operandKind === "current_user") return { kind: "current_user" };
    if (node.operandKind === "current_role") return { kind: "current_role" };
    if (node.operandKind === "auth_jwt_claim")
      return { kind: "auth_jwt_claim", claim: node.claim ?? "" };
    return null;
  }

  // Converts our UI AstNode into the SchemaPolicyExpression shape the backend expects
  function astToBackend(node: AstNode): SchemaPolicyExpression | null {
    if (!node) return null;
    if (node.kind === "operand") {
      return operandToBackend(node);
    }
    if (node.kind === "unary" && node.operator === "NOT" && node.expression) {
      const expression = astToBackend(node.expression);
      return expression ? { operator: "NOT", expression } : null;
    }
    if (node.kind === "binary" && node.operator && node.left) {
      const left = astToBackend(node.left);
      if (!left) return null;
      if (node.operator === "IS NULL" || node.operator === "IS NOT NULL") {
        return { operator: node.operator, left };
      }
      if (node.operator === "IN" && Array.isArray(node.right)) {
        const right = node.right
          .map((child) => operandToBackend(child))
          .filter((child): child is BackendOperand => child !== null);
        return { operator: "IN", left, right };
      }
      const rightNode = Array.isArray(node.right) ? null : node.right;
      const right = rightNode ? astToBackend(rightNode) : null;
      if (!right) return null;
      return {
        operator: node.operator as Exclude<ExprOperator, "NOT" | "IS NULL" | "IS NOT NULL" | "IN">,
        left,
        right,
      };
    }
    return null;
  }

  // Depth guard — reads from policyCapabilities if available, default 5
  function maxDepth(): number {
    return policyCapabilities?.limits?.max_expression_depth ?? 5;
  }

  function nodeDepth(node: AstNode | null, d = 0): number {
    if (!node) return d;
    if (node.kind === "operand") return d;
    if (node.kind === "unary") return nodeDepth(node.expression ?? null, d + 1);
    const leftD = nodeDepth(node.left ?? null, d + 1);
    const rightD = Array.isArray(node.right)
      ? node.right.length
        ? Math.max(...node.right.map((child) => nodeDepth(child, d + 1)))
        : d + 1
      : nodeDepth(node.right ?? null, d + 1);
    return Math.max(leftD, rightD);
  }

  function canNest(node: AstNode): boolean {
    return nodeDepth(node) < maxDepth() - 1;
  }

  function setBinaryOperator(node: AstNode, operator: ExprOperator): AstNode {
    if (node.kind !== "binary") return node;

    let right: AstNode | AstNode[] | undefined = node.right;
    if (operator === "IS NULL" || operator === "IS NOT NULL") {
      right = undefined;
    } else if (operator === "IN") {
      right =
        Array.isArray(node.right) && node.right.length ? node.right : [makeOperand("literal")];
    } else if (operator === "AND" || operator === "OR") {
      right =
        !Array.isArray(node.right) && node.right && node.right.kind !== "operand"
          ? node.right
          : makeBinary();
    } else {
      right =
        !Array.isArray(node.right) && node.right?.kind === "operand"
          ? node.right
          : makeOperand("auth_uid");
    }

    return { ...node, operator, left: node.left ?? makeOperand("column"), right };
  }

  // Mutate helpers — return a new tree (Svelte $state reactivity)
  function updateNode(root: AstNode, id: string, updater: (n: AstNode) => AstNode): AstNode {
    if (root.id === id) return updater(root);
    return {
      ...root,
      left: root.left ? updateNode(root.left, id, updater) : undefined,
      right: Array.isArray(root.right)
        ? root.right.map((child) => updateNode(child, id, updater))
        : root.right
          ? updateNode(root.right, id, updater)
          : undefined,
      expression: root.expression ? updateNode(root.expression, id, updater) : undefined,
    };
  }

  function patchUsing(id: string, updater: (n: AstNode) => AstNode) {
    if (usingAst) usingAst = updateNode(usingAst, id, updater);
  }

  function patchCheck(id: string, updater: (n: AstNode) => AstNode) {
    if (withCheckAst) withCheckAst = updateNode(withCheckAst, id, updater);
  }

  // Sync ast state when opening a policy (converts existing raw SQL to a minimal AST if recognisable)
  function initAstFromForm() {
    if (policyForm.using.trim()) {
      const match = /^(\w+)\s*=\s*auth\.uid\(\)$/.exec(policyForm.using.trim());
      usingAst = match
        ? {
            id: makeId(),
            kind: "binary",
            operator: "=",
            left: { id: makeId(), kind: "operand", operandKind: "column", column: match[1] },
            right: { id: makeId(), kind: "operand", operandKind: "auth_uid" },
          }
        : makeBinary();
    } else {
      usingAst = null;
    }

    if (policyForm.with_check.trim()) {
      const match = /^(\w+)\s*=\s*auth\.uid\(\)$/.exec(policyForm.with_check.trim());
      withCheckAst = match
        ? {
            id: makeId(),
            kind: "binary",
            operator: "=",
            left: { id: makeId(), kind: "operand", operandKind: "column", column: match[1] },
            right: { id: makeId(), kind: "operand", operandKind: "auth_uid" },
          }
        : makeBinary();
    } else {
      withCheckAst = null;
    }
  }

  async function loadPolicies(force = false) {
    if (policiesLoaded && !force) return;
    loadingPolicies = true;
    try {
      const res = await api.engine.schema.listPolicies(connId, tableName);
      if (res.ok) {
        policiesData = { rls: res.data.rls, policies: res.data.policies };
        policiesLoaded = true;
      }
    } finally {
      loadingPolicies = false;
    }
  }

  $effect(() => {
    if (["overview", "policies"].includes(activeSchemaSection) && details) loadPolicies();
  });

  async function toggleRls(
    enable: boolean,
    mode: SchemaMutationMode = "apply",
    migrationLabel?: string | null,
    confirmTokenValue?: string | null
  ) {
    togglingRls = true;
    try {
      const body = {
        ...mutationOptions(mode, migrationLabel),
        ...(mode === "apply" && confirmTokenValue
          ? confirmationRetryFields(confirmTokenValue)
          : {}),
      };
      const res = enable
        ? await api.engine.schema.enableRls(connId, tableName, body)
        : await api.engine.schema.disableRls(connId, tableName, body);
      if (!res.ok) {
        if (!handleSchemaFailure(res, "Schema operation")) toast.error("Failed", res.error.error);
        return;
      }
      const label = enable ? "Enable RLS" : "Disable RLS";
      if (mode === "preview" || isConfirmationBlocked(res.data) || isReviewBlocked(res.data)) {
        showSqlPreview(
          res.data,
          label,
          () => toggleRls(enable, "apply", null, confirmationToken(res.data)),
          (saveLabel) => toggleRls(enable, "migration", saveLabel, confirmationToken(res.data))
        );
        return;
      }
      completeMutation(enable ? "RLS enabled" : "RLS disabled", label, mode, res.data);
      policiesLoaded = false;
      loadPolicies();
    } finally {
      togglingRls = false;
    }
  }

  function requestToggleForceRls(force: boolean) {
    if (force) {
      toggleForceRls(true, "apply");
      return;
    }
    openSchemaOperationChoice({
      title: "Disable force RLS",
      message:
        "Disabling force RLS can reduce isolation for the table owner. Preview SQL, apply now, or save this as a migration for review.",
      danger: true,
      preview: () => toggleForceRls(false, "preview"),
      apply: () => toggleForceRls(false, "apply"),
      saveMigration: (label) => toggleForceRls(false, "migration", label),
    });
  }

  async function toggleForceRls(
    force: boolean,
    mode: SchemaMutationMode = "apply",
    migrationLabel?: string | null,
    confirmTokenValue?: string | null
  ) {
    const body = {
      ...mutationOptions(mode, migrationLabel),
      ...(mode === "apply" && confirmTokenValue ? confirmationRetryFields(confirmTokenValue) : {}),
    };
    const res = force
      ? await api.engine.schema.forceRls(connId, tableName, body)
      : await api.engine.schema.noForceRls(connId, tableName, body);
    if (!res.ok) {
      if (!handleSchemaFailure(res, "Schema operation")) toast.error("Failed", res.error.error);
      return;
    }
    const label = force ? "Force RLS" : "No force RLS";
    if (mode === "preview" || isConfirmationBlocked(res.data) || isReviewBlocked(res.data)) {
      showSqlPreview(
        res.data,
        label,
        () => toggleForceRls(force, "apply", null, confirmationToken(res.data)),
        (saveLabel) => toggleForceRls(force, "migration", saveLabel, confirmationToken(res.data))
      );
      return;
    }
    completeMutation(force ? "Force RLS on" : "Force RLS off", label, mode, res.data);
    policiesLoaded = false;
    loadPolicies();
  }

  function openAddPolicy() {
    if (isReadOnly) return;
    loadObjectPendingChanges("policy", tableName);
    addingPolicy = true;
    expandedPolicy = null;
    policyForm = defaultPolicyForm();
    usingAst = null;
    withCheckAst = null;
    loadMeta();
  }

  function closeAddPolicy() {
    objectPendingChanges = [];
    addingPolicy = false;
    expandedPolicy = null;
  }

  function openEditPolicy(p: SchemaPolicy) {
    if (isReadOnly || !p.editable_visual) return;
    loadObjectPendingChanges("policy", p.name);
    expandedPolicy = p.name;
    addingPolicy = false;
    policyForm = {
      name: p.name,
      command: p.command,
      mode: p.permissive,
      roles: p.roles.join(", "),
      using: p.using ?? "",
      with_check: p.with_check ?? "",
    };
    initAstFromForm();
  }

  async function savePolicy(mode: SchemaMutationMode = "apply", migrationLabel?: string | null) {
    savingPolicy = true;
    try {
      const compiledUsing = showUsing && usingAst ? astToBackend(usingAst) : null;
      const compiledCheck = showWithCheck && withCheckAst ? astToBackend(withCheckAst) : null;
      const def: SchemaPolicyDefinition = {
        name: policyForm.name,
        command: policyForm.command,
        mode: policyForm.mode,
        roles: policyForm.roles
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        using: compiledUsing,
        with_check: compiledCheck,
      };

      if (addingPolicy) {
        const res = await api.engine.schema.createPolicy(connId, tableName, {
          policy: def,
          ...mutationOptions(mode, migrationLabel),
        });
        if (!res.ok) {
          if (!handleSchemaFailure(res, "Schema operation")) toast.error("Failed", res.error.error);
          return;
        }
        if (mode === "preview") {
          showSqlPreview(
            res.data,
            "Create policy",
            () => savePolicy("apply"),
            (label) => savePolicy("migration", label)
          );
          return;
        }
        completeMutation("Policy created", "Create policy", mode, res.data);
        closeAddPolicy();
        if (mode === "apply") {
          policiesLoaded = false;
          loadPolicies();
        }
      } else if (expandedPolicy) {
        const res = await api.engine.schema.alterPolicy(connId, tableName, expandedPolicy, {
          new_name: policyForm.name !== expandedPolicy ? policyForm.name : undefined,
          roles: def.roles,
          using: compiledUsing,
          with_check: compiledCheck,
          ...mutationOptions(mode, migrationLabel),
        });
        if (!res.ok) {
          if (!handleSchemaFailure(res, "Schema operation")) toast.error("Failed", res.error.error);
          return;
        }
        if (mode === "preview") {
          showSqlPreview(
            res.data,
            "Alter policy",
            () => savePolicy("apply"),
            (label) => savePolicy("migration", label)
          );
          return;
        }
        completeMutation("Policy updated", "Alter policy", mode, res.data);
        closeAddPolicy();
        if (mode === "apply") {
          policiesLoaded = false;
          loadPolicies();
        }
      }
    } finally {
      savingPolicy = false;
    }
  }

  async function dropPolicyOperation(
    name: string,
    mode: SchemaMutationMode = "apply",
    migrationLabel?: string | null,
    confirmTokenValue?: string | null
  ) {
    const res = await api.engine.schema.dropPolicy(connId, tableName, name, {
      ...mutationOptions(mode, migrationLabel),
      ...(mode === "apply" && confirmTokenValue ? confirmationRetryFields(confirmTokenValue) : {}),
    });
    if (!res.ok) {
      if (!handleSchemaFailure(res, "Schema operation")) toast.error("Failed", res.error.error);
      return;
    }
    if (mode === "preview" || isConfirmationBlocked(res.data) || isReviewBlocked(res.data)) {
      showSqlPreview(
        res.data,
        `Drop policy ${name}`,
        () => dropPolicyOperation(name, "apply", null, confirmationToken(res.data)),
        (label) => dropPolicyOperation(name, "migration", label, confirmationToken(res.data))
      );
      return;
    }
    completeMutation("Policy dropped", `Drop policy ${name}`, mode, res.data);
    if (mode === "apply") {
      policiesLoaded = false;
      loadPolicies();
    }
  }

  function dropPolicy(name: string) {
    openSchemaOperationChoice({
      title: `Drop policy ${name}`,
      message: `Dropping policy "${name}" can change who can access or mutate rows. Review generated SQL before applying or save it as a migration for review.`,
      danger: true,
      preview: () => dropPolicyOperation(name, "preview"),
      apply: () => dropPolicyOperation(name, "apply"),
      saveMigration: (label) => dropPolicyOperation(name, "migration", label),
    });
  }

  // ══════════════════════════════════════════════
  // SETTINGS
  // ══════════════════════════════════════════════
  let renamingTable = $state(false);
  let newTableName = $state("");
  let savingRename = $state(false);
  let droppingTable = $state(false);
  let tableComment = $derived(details?.comment ?? "");
  let savingComment = $state(false);

  async function exportTableSchema() {
    const res = await api.engine.schema.exportTable(connId, tableName, {
      include_indexes: true,
      include_constraints: true,
      include_drop: false,
    });
    if (!res.ok) {
      toast.error("Export failed", res.error.error);
      return;
    }
    const blob = new Blob([res.data.sql], { type: "text/sql;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${tableName}.schema.sql`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function saveTableComment(
    mode: SchemaMutationMode = "apply",
    migrationLabel?: string | null
  ) {
    savingComment = true;
    try {
      const res = await api.engine.schema.setTableComment(connId, tableName, {
        comment: tableComment || null,
        ...mutationOptions(mode, migrationLabel),
      });
      if (!res.ok) {
        if (!handleSchemaFailure(res, "Schema operation")) toast.error("Failed", res.error.error);
        return;
      }
      if (mode === "preview") {
        showSqlPreview(
          res.data,
          "Update table comment",
          () => saveTableComment("apply"),
          (label) => saveTableComment("migration", label)
        );
        return;
      }
      completeMutation("Comment saved", "Update table comment", mode, res.data);
      if (mode === "apply") onrefresh();
    } finally {
      savingComment = false;
    }
  }

  async function renameTable(mode: SchemaMutationMode = "apply", migrationLabel?: string | null) {
    if (!newTableName.trim()) return;
    savingRename = true;
    try {
      const targetName = newTableName.trim();
      const res = await api.engine.schema.renameTable(connId, tableName, {
        new_name: targetName,
        ...mutationOptions(mode, migrationLabel),
      });
      if (!res.ok) {
        if (!handleSchemaFailure(res, "Schema operation")) toast.error("Failed", res.error.error);
        return;
      }
      if (mode === "preview") {
        showSqlPreview(
          res.data,
          "Rename table",
          () => renameTable("apply"),
          (label) => renameTable("migration", label)
        );
        return;
      }
      completeMutation("Table renamed", "Rename table", mode, res.data);
      renamingTable = false;
      if (mode === "apply") {
        window.location.href = `/w/${routeWorkspaceSlug}/connections/${connId}/tables/${targetName}`;
      }
    } finally {
      savingRename = false;
    }
  }

  async function dropTableOperation(
    mode: SchemaMutationMode = "apply",
    migrationLabel?: string | null,
    confirmTokenValue?: string | null
  ) {
    droppingTable = true;
    try {
      const res = await api.engine.schema.dropTable(connId, tableName, {
        ...mutationOptions(mode, migrationLabel),
        ...(mode === "apply" && confirmTokenValue
          ? confirmationRetryFields(confirmTokenValue)
          : {}),
      });
      if (!res.ok) {
        if (!handleSchemaFailure(res, "Schema operation")) toast.error("Failed", res.error.error);
        return;
      }
      if (mode === "preview" || isConfirmationBlocked(res.data) || isReviewBlocked(res.data)) {
        showSqlPreview(
          res.data,
          `DROP TABLE ${tableName}`,
          () => dropTableOperation("apply", null, confirmationToken(res.data)),
          (label) => dropTableOperation("migration", label, confirmationToken(res.data))
        );
        return;
      }
      if (mode === "migration") {
        completeMutation("Migration saved", `DROP TABLE ${tableName}`, mode, res.data);
        return;
      }
      window.location.href = `/w/${routeWorkspaceSlug}/connections/${connId}/tables`;
    } finally {
      droppingTable = false;
    }
  }

  function dropTable() {
    openSchemaOperationChoice({
      title: `Drop table ${tableName}`,
      message: `Dropping table "${tableName}" permanently deletes the table and all of its data. Review generated SQL before applying or save it as a migration for review.`,
      danger: true,
      preview: () => dropTableOperation("preview"),
      apply: () => dropTableOperation("apply"),
      saveMigration: (label) => dropTableOperation("migration", label),
    });
  }

  // ── policy command options that show USING / WITH CHECK ──
  const showUsing = $derived(["SELECT", "UPDATE", "DELETE", "ALL"].includes(policyForm.command));
  const showWithCheck = $derived(["INSERT", "UPDATE", "ALL"].includes(policyForm.command));

  // ── derived stats ──
  const rlsEnabled = $derived(policiesData?.rls.enabled ?? details?.rls?.enabled ?? false);
  const rlsForced = $derived(policiesData?.rls.forced ?? details?.rls?.forced ?? false);
  const overviewPolicies = $derived(policiesData?.policies ?? details?.policies ?? []);
  const policyCount = $derived(overviewPolicies.length);
  const databaseManagedPolicyCount = $derived(
    overviewPolicies.filter((policy) => policy.source !== "visual_editor").length
  );
  const visuallyEditablePolicyCount = $derived(
    overviewPolicies.filter((policy) => policy.editable_visual).length
  );
  const primaryKeySummary = $derived(
    details?.primary_key.length ? details.primary_key.join(", ") : "No primary key"
  );
  const tableCommentSummary = $derived(details?.comment?.trim() || "No comment");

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
    Promise.all([loadSchemaEpochs(true), loadPendingChanges()]);
  }

  function handlePolicyMetadataRefresh(event: Event) {
    if (event instanceof CustomEvent && event.detail?.connection_id !== connId) return;
    policiesLoaded = false;
    if (["overview", "policies"].includes(activeSchemaSection)) loadPolicies(true);
  }

  function handleOnline() {
    Promise.all([loadSchemaEpochs(true), loadPendingChanges()]);
  }

  onMount(() => {
    window.addEventListener("online", handleOnline);
    window.addEventListener("calyphant:connection-restored", handleEpochRefreshEvent);
    window.addEventListener("calyphant:migration_lifecycle", handleEpochRefreshEvent);
    window.addEventListener("calyphant:schema_changed", handleEpochRefreshEvent);
    window.addEventListener("calyphant:table_schema_epoch_changed", handleEpochRefreshEvent);
    window.addEventListener(
      "calyphant:policy_metadata_refresh_required",
      handlePolicyMetadataRefresh
    );
  });

  onDestroy(() => {
    window.removeEventListener("online", handleOnline);
    window.removeEventListener("calyphant:connection-restored", handleEpochRefreshEvent);
    window.removeEventListener("calyphant:migration_lifecycle", handleEpochRefreshEvent);
    window.removeEventListener("calyphant:schema_changed", handleEpochRefreshEvent);
    window.removeEventListener("calyphant:table_schema_epoch_changed", handleEpochRefreshEvent);
    window.removeEventListener(
      "calyphant:policy_metadata_refresh_required",
      handlePolicyMetadataRefresh
    );
  });
</script>

{#if loading}
  <div class="schema-loading">
    <div class="schema-loading__spinner"></div>
    <p>Loading schema…</p>
  </div>
{:else if !details}
  <div class="schema-empty">
    <p>No schema data. Click refresh to load.</p>
    <button class="btn btn--ghost" onclick={onrefresh}>Refresh</button>
  </div>
{:else}
  <div class="schema-doc">
    <PendingChangeBanners
      changes={pendingChanges}
      connectionId={connId}
      workspaceSlug={routeWorkspaceSlug}
      title="Table-level pending changes"
      emptyTitle=""
      onrefresh={refreshPendingAndSchema}
    />
    <PendingChangeBanners
      changes={objectPendingChanges}
      connectionId={connId}
      workspaceSlug={routeWorkspaceSlug}
      title="Object-level pending changes"
      emptyTitle=""
      onrefresh={refreshPendingAndSchema}
    />
    {#snippet astNode(
      node: AstNode,
      patch: (id: string, u: (n: AstNode) => AstNode) => void,
      columns: Array<{ name: string }>,
      depth: number
    )}
      <div class="ast-node" class:ast-node--deep={depth > 0}>
        {#if node.kind === "operand"}
          <div class="ast-operand">
            <select
              class="ast-select ast-select--kind"
              value={node.operandKind}
              onchange={(e) =>
                patch(node.id, (n) => ({
                  ...n,
                  operandKind: (e.target as HTMLSelectElement).value as OperandKind,
                }))}
            >
              <option value="column">Column</option>
              <option value="literal">Literal</option>
              <option value="auth_uid">auth.uid()</option>
              <option value="auth_jwt_claim">JWT claim</option>
              <option value="current_user">current_user</option>
              <option value="current_role">current_role</option>
            </select>
            {#if node.operandKind === "column"}
              <select
                class="ast-select ast-select--col"
                value={node.column}
                onchange={(e) =>
                  patch(node.id, (n) => ({ ...n, column: (e.target as HTMLSelectElement).value }))}
              >
                <option value="">— pick column —</option>
                {#each columns as c (c.name)}
                  <option value={c.name}>{c.name}</option>
                {/each}
              </select>
            {:else if node.operandKind === "literal"}
              <input
                class="ast-input"
                type="text"
                placeholder="value"
                value={node.value ?? ""}
                oninput={(e) =>
                  patch(node.id, (n) => ({ ...n, value: (e.target as HTMLInputElement).value }))}
              />
            {:else if node.operandKind === "auth_jwt_claim"}
              <input
                class="ast-input"
                type="text"
                placeholder="claim name e.g. workspace_id"
                value={node.claim ?? ""}
                oninput={(e) =>
                  patch(node.id, (n) => ({ ...n, claim: (e.target as HTMLInputElement).value }))}
              />
            {/if}
          </div>
        {:else if node.kind === "binary"}
          <div class="ast-binary">
            <div class="ast-binary__left">
              {@render astNode(node.left!, patch, columns, depth + 1)}
            </div>
            <select
              class="ast-select ast-select--op"
              value={node.operator}
              onchange={(e) =>
                patch(node.id, (n) =>
                  setBinaryOperator(n, (e.target as HTMLSelectElement).value as ExprOperator)
                )}
            >
              {#each ["=", "!=", ">", ">=", "<", "<=", "AND", "OR", "IS NULL", "IS NOT NULL", "IN"] as op (op)}
                <option value={op}>{op}</option>
              {/each}
            </select>
            {#if node.operator !== "IS NULL" && node.operator !== "IS NOT NULL"}
              <div class="ast-binary__right">
                {#if node.operator === "IN"}
                  <div class="ast-in-list">
                    {#each Array.isArray(node.right) ? node.right : [] as rn (rn.id)}
                      {@render astNode(rn, patch, columns, depth + 1)}
                    {/each}
                    <button
                      type="button"
                      class="ast-add-btn"
                      onclick={() =>
                        patch(node.id, (n) => ({
                          ...n,
                          right: [
                            ...(Array.isArray(n.right) ? n.right : []),
                            makeOperand("literal"),
                          ],
                        }))}
                    >
                      + value
                    </button>
                  </div>
                {:else if node.operator === "AND" || node.operator === "OR"}
                  {@render astNode(
                    !Array.isArray(node.right) && node.right ? node.right : makeBinary(),
                    patch,
                    columns,
                    depth + 1
                  )}
                {:else}
                  {@render astNode(
                    !Array.isArray(node.right) && node.right ? node.right : makeOperand(),
                    patch,
                    columns,
                    depth + 1
                  )}
                {/if}
              </div>
            {/if}
            {#if canNest(node)}
              <div class="ast-node-actions">
                <button
                  type="button"
                  class="ast-action-btn"
                  onclick={() =>
                    patch(node.id, (n) => ({
                      id: makeId(),
                      kind: "binary",
                      operator: "AND",
                      left: n,
                      right: makeBinary(),
                    }))}
                >
                  AND
                </button>
                <button
                  type="button"
                  class="ast-action-btn"
                  onclick={() =>
                    patch(node.id, (n) => ({
                      id: makeId(),
                      kind: "binary",
                      operator: "OR",
                      left: n,
                      right: makeBinary(),
                    }))}
                >
                  OR
                </button>
                <button
                  type="button"
                  class="ast-action-btn"
                  onclick={() =>
                    patch(node.id, (n) => ({
                      id: makeId(),
                      kind: "unary",
                      operator: "NOT",
                      expression: n,
                    }))}
                >
                  NOT
                </button>
              </div>
            {/if}
          </div>
        {:else if node.kind === "unary" && node.operator === "NOT"}
          <div class="ast-unary">
            <span class="ast-not-label">NOT</span>
            {@render astNode(node.expression!, patch, columns, depth + 1)}
            <button
              type="button"
              class="ast-action-btn ast-action-btn--remove"
              onclick={() => patch(node.id, (n) => n.expression!)}
            >
              unwrap
            </button>
          </div>
        {/if}
      </div>
    {/snippet}

    <div class="schema-subtabs" aria-label="Schema sections" role="tablist">
      {#each schemaSections as section (section.id)}
        {@const selected = activeSchemaSection === section.id}
        <button
          type="button"
          class="schema-subtab"
          class:schema-subtab--active={selected}
          role="tab"
          aria-selected={selected}
          aria-controls={`schema-panel-${section.id}`}
          id={`schema-tab-${section.id}`}
          title={section.description}
          aria-label={`${section.label}: ${section.description}`}
          onclick={() => selectSchemaSection(section.id)}
        >
          <span class="schema-subtab__icon" aria-hidden="true">{section.icon}</span>
          <span class="schema-subtab__label">{section.label}</span>
        </button>
      {/each}
    </div>

    <div class="schema-tab-panels">
      {#if activeSchemaSection === "overview"}
        <!-- ══ OVERVIEW ══ -->
        <div
          class="schema-section"
          id="schema-panel-overview"
          role="tabpanel"
          aria-labelledby="schema-tab-overview"
        >
          <div class="section-head section-head--static">
            <span class="section-head__title">Overview</span>
            <span class="section-head__meta">{details.kind} · {details.schema}</span>
          </div>
          <div class="overview-grid">
            <div class="stat-card">
              <span class="stat-card__val stat-card__val--sm mono">{details.schema}</span>
              <span class="stat-card__label">schema name</span>
            </div>
            <div class="stat-card">
              <span class="stat-card__val stat-card__val--sm mono">{details.name}</span>
              <span class="stat-card__label">table name</span>
            </div>
            <div class="stat-card">
              <span class="stat-card__val stat-card__val--sm"
                >{details.kind.replaceAll("_", " ")}</span
              >
              <span class="stat-card__label">table kind</span>
            </div>
            <div class="stat-card stat-card--wide">
              <span class="stat-card__val stat-card__val--sm">{tableCommentSummary}</span>
              <span class="stat-card__label">table comment</span>
            </div>
            <div class="stat-card">
              <span class="stat-card__val">{details.row_count_estimate.toLocaleString()}</span>
              <span class="stat-card__label">row estimate</span>
            </div>
            <div class="stat-card">
              <span class="stat-card__val">{details.columns.length}</span>
              <span class="stat-card__label">column count</span>
            </div>
            <div class="stat-card stat-card--wide">
              <span class="stat-card__val stat-card__val--sm mono">{primaryKeySummary}</span>
              <span class="stat-card__label">primary key summary</span>
            </div>
            <div class="stat-card">
              <span class="stat-card__val">{schemaForeignKeys.length}</span>
              <span class="stat-card__label">foreign key count</span>
            </div>
            <div class="stat-card">
              <span class="stat-card__val">{details.unique_constraints.length}</span>
              <span class="stat-card__label">unique constraints</span>
            </div>
            <div class="stat-card">
              <span class="stat-card__val">{details.check_constraints.length}</span>
              <span class="stat-card__label">check constraints</span>
            </div>
            <div class="stat-card">
              <span class="stat-card__val">{schemaIndexes.length}</span>
              <span class="stat-card__label">index count</span>
            </div>
            <div class="stat-card stat-card--rls" class:stat-card--rls-on={rlsEnabled}>
              <span class="stat-card__val">{rlsEnabled ? "Enabled" : "Disabled"}</span>
              <span class="stat-card__label">RLS status</span>
            </div>
            <div class="stat-card stat-card--rls" class:stat-card--rls-on={rlsForced}>
              <span class="stat-card__val">{rlsForced ? "Enabled" : "Disabled"}</span>
              <span class="stat-card__label">force RLS status</span>
            </div>
            <div class="stat-card">
              <span class="stat-card__val">{policyCount}</span>
              <span class="stat-card__label">policy count</span>
            </div>
            <div class="stat-card">
              <span class="stat-card__val">{databaseManagedPolicyCount}</span>
              <span class="stat-card__label">database-managed policies</span>
            </div>
            <div class="stat-card">
              <span class="stat-card__val">{visuallyEditablePolicyCount}</span>
              <span class="stat-card__label">visually editable policies</span>
            </div>
            <div class="stat-card stat-card--placeholder">
              <span class="stat-card__val stat-card__val--sm">Awaiting backend</span>
              <span class="stat-card__label">warnings</span>
            </div>
            <div class="stat-card stat-card--placeholder">
              <span class="stat-card__val stat-card__val--sm">Awaiting backend</span>
              <span class="stat-card__label">health checks</span>
            </div>
            <div class="stat-card stat-card--placeholder stat-card--wide">
              <span class="stat-card__val stat-card__val--sm">Awaiting backend</span>
              <span class="stat-card__label">last migration touching table</span>
            </div>
            <div class="stat-card stat-card--placeholder">
              <span class="stat-card__val stat-card__val--sm">Awaiting backend</span>
              <span class="stat-card__label">pending migration count</span>
            </div>
          </div>
        </div>
      {/if}

      {#if activeSchemaSection === "columns"}
        <!-- ══ COLUMNS ══ -->
        <div
          class="schema-section"
          id="schema-panel-columns"
          role="tabpanel"
          aria-labelledby="schema-tab-columns"
        >
          <div class="section-head">
            <div class="section-head__summary">
              <span class="section-head__title">Columns</span>
              <span class="section-head__count">{details.columns.length}</span>
            </div>
            {#if !isReadOnly}
              <div class="section-head__actions">
                <button
                  class="section-head__add"
                  type="button"
                  onclick={openAddColumn}
                  title="Add column"
                >
                  <svg width="12" height="12" viewBox="0 0 12 12" fill="none"
                    ><path
                      d="M6 1v10M1 6h10"
                      stroke="currentColor"
                      stroke-width="1.5"
                      stroke-linecap="round"
                    /></svg
                  >
                  Add column
                </button>
              </div>
            {/if}
          </div>
          <div class="entity-list">
            {#each details.columns as col (col.name)}
              {@const isExpanded = expandedCol === col.name}
              {@const colFieldPrefix = fieldId("edit-column", col.name)}
              <div class="entity-row" class:entity-row--expanded={isExpanded}>
                <button
                  class="entity-row__main"
                  onclick={() => (isExpanded ? closeColEdit() : openColEdit(col))}
                >
                  <span class="entity-row__icon col-icon">
                    <svg width="11" height="11" viewBox="0 0 11 11" fill="none"
                      ><rect
                        x="0.5"
                        y="0.5"
                        width="10"
                        height="10"
                        rx="1"
                        stroke="var(--dv-column)"
                        stroke-width="0.9"
                      /><path d="M0.5 3.5h10" stroke="var(--dv-column)" stroke-width="0.9" /></svg
                    >
                  </span>
                  <span class="entity-row__name mono">{col.name}</span>
                  <span class="entity-row__type">{col.data_type}</span>
                  {#if col.is_primary_key}<span class="entity-tag entity-tag--pk">PK</span>{/if}
                  {#if !col.nullable}<span class="entity-tag entity-tag--nn">NOT NULL</span>{/if}
                  {#if col.default}<span class="entity-tag entity-tag--default">DEFAULT</span>{/if}
                  {#if col.comment}<span class="entity-tag entity-tag--comment" title={col.comment}
                      >note</span
                    >{/if}
                  <span class="entity-row__chevron" class:rotated={isExpanded}>
                    <svg width="10" height="10" viewBox="0 0 10 10" fill="none"
                      ><path
                        d="M2.5 4l2.5 2.5 2.5-2.5"
                        stroke="currentColor"
                        stroke-width="1.2"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      /></svg
                    >
                  </span>
                </button>

                {#if isExpanded}
                  <div class="entity-editor">
                    <div class="editor-grid">
                      <div class="editor-field">
                        <label class="editor-label" for={`${colFieldPrefix}-name`}>Name</label>
                        <input
                          id={`${colFieldPrefix}-name`}
                          class="editor-input mono"
                          type="text"
                          bind:value={colForm.name}
                        />
                      </div>
                      <div class="editor-field">
                        <label class="editor-label" for={`${colFieldPrefix}-data-type`}
                          >Data type</label
                        >
                        {#if columnTypes.length}
                          <select
                            id={`${colFieldPrefix}-data-type`}
                            class="editor-select"
                            bind:value={colForm.data_type}
                          >
                            {#each columnTypes as ct (ct.type)}
                              <option value={ct.type}
                                >{ct.name}{ct.requires_extension
                                  ? ` (${ct.requires_extension})`
                                  : ""}</option
                              >
                            {/each}
                          </select>
                        {:else}
                          <input
                            id={`${colFieldPrefix}-data-type`}
                            class="editor-input mono"
                            type="text"
                            bind:value={colForm.data_type}
                          />
                        {/if}
                      </div>
                      <div class="editor-field">
                        <label class="editor-label" for={`${colFieldPrefix}-default`}>Default</label
                        >
                        <input
                          id={`${colFieldPrefix}-default`}
                          class="editor-input mono"
                          type="text"
                          bind:value={colForm.default}
                          placeholder="NULL"
                        />
                      </div>
                      <div class="editor-field">
                        <label class="editor-label" for={`${colFieldPrefix}-comment`}>Comment</label
                        >
                        <input
                          id={`${colFieldPrefix}-comment`}
                          class="editor-input"
                          type="text"
                          bind:value={colForm.comment}
                        />
                      </div>
                      <div class="editor-field editor-field--check">
                        <label class="editor-check-label">
                          <input
                            id={`${colFieldPrefix}-nullable`}
                            type="checkbox"
                            bind:checked={colForm.nullable}
                          />
                          Nullable
                        </label>
                      </div>
                      {#if columnDependencies(col.name).length || colForm.name !== col.name || colForm.data_type !== col.data_type}
                        <div class="editor-field editor-field--wide">
                          <span class="editor-label">Dependencies before risky edits</span>
                          <div class="dependency-box">
                            {#if columnDependencies(col.name).length}
                              {#each columnDependencies(col.name) as dep (dep)}
                                <span class="entity-tag">{dep}</span>
                              {/each}
                            {:else}
                              <span>No dependencies detected for rename, drop, or type change.</span
                              >
                            {/if}
                          </div>
                        </div>
                      {/if}
                      <div class="editor-field editor-field--wide">
                        <span class="editor-label">Column shortcuts</span>
                        <div class="shortcut-grid">
                          <label class="editor-check-label">
                            <input
                              type="checkbox"
                              bind:checked={colForm.primary_key}
                              disabled={col.is_primary_key}
                            />
                            Primary key
                          </label>
                          <label class="editor-check-label">
                            <input type="checkbox" bind:checked={colForm.unique} />
                            Unique
                          </label>
                          <label class="editor-check-label">
                            <input type="checkbox" bind:checked={colForm.simple_check} />
                            Simple check
                          </label>
                          <label class="editor-check-label">
                            FK table
                            <input
                              class="editor-input mono"
                              type="text"
                              bind:value={colForm.foreign_key_table}
                              placeholder="users"
                            />
                          </label>
                        </div>
                        {#if colForm.simple_check}
                          <div class="shortcut-grid">
                            <select
                              class="editor-select"
                              bind:value={colForm.check_operator}
                              aria-label="Check operator"
                            >
                              {#each [">", ">=", "<", "<=", "=", "!=", "IS NOT NULL", "IS NULL"] as op (op)}<option
                                  value={op}>{op}</option
                                >{/each}
                            </select>
                            <input
                              class="editor-input mono"
                              type="text"
                              bind:value={colForm.check_value}
                              placeholder="Value"
                            />
                          </div>
                        {/if}
                        {#if colForm.foreign_key_table}
                          <input
                            class="editor-input mono"
                            type="text"
                            bind:value={colForm.foreign_key_column}
                            placeholder="Referenced column"
                            aria-label="Referenced foreign key column"
                          />
                        {/if}
                      </div>
                    </div>
                    <div class="editor-actions">
                      <button class="btn btn--ghost btn--sm" onclick={closeColEdit}>Cancel</button>
                      <button
                        class="btn btn--ghost btn--sm"
                        onclick={() => saveColumn("preview")}
                        disabled={savingCol}>Preview SQL</button
                      >
                      <input
                        class="editor-input editor-input--migration-label"
                        type="text"
                        bind:value={schemaInlineMigrationLabel}
                        placeholder="Migration label"
                        aria-label="Migration label"
                      />
                      <button
                        class="btn btn--ghost btn--sm"
                        onclick={() => saveColumn("migration", schemaInlineMigrationLabel)}
                        disabled={savingCol}>Save as migration</button
                      >
                      <button
                        class="btn btn--primary btn--sm"
                        onclick={() => saveColumn("apply")}
                        disabled={savingCol}
                      >
                        {savingCol ? "Applying…" : "Apply now"}
                      </button>
                      <button
                        class="btn btn--danger-soft btn--sm"
                        onclick={() => dropColumn(col.name)}
                        disabled={droppingCol === col.name}
                      >
                        {droppingCol === col.name ? "Dropping…" : "Drop column"}
                      </button>
                    </div>
                  </div>
                {/if}
              </div>
            {/each}

            <!-- Add column inline form -->
            {#if expandedCol === "__new__" && addingColumn}
              {@const newColFieldPrefix = fieldId("new-column")}
              <div class="entity-add-form">
                <div class="entity-add-form__head">
                  <span class="entity-add-form__title">New column</span>
                  <button
                    class="icon-btn"
                    type="button"
                    onclick={closeColEdit}
                    aria-label="Close new column form"
                    title="Close new column form"
                  >
                    <svg width="13" height="13" viewBox="0 0 13 13" fill="none"
                      ><path
                        d="M2 2l9 9M11 2L2 11"
                        stroke="currentColor"
                        stroke-width="1.3"
                        stroke-linecap="round"
                      /></svg
                    >
                  </button>
                </div>
                <div class="editor-grid">
                  <div class="editor-field">
                    <label class="editor-label" for={`${newColFieldPrefix}-name`}>Name</label>
                    <input
                      id={`${newColFieldPrefix}-name`}
                      class="editor-input mono"
                      type="text"
                      bind:value={colForm.name}
                      placeholder="column_name"
                    />
                  </div>
                  <div class="editor-field">
                    <label class="editor-label" for={`${newColFieldPrefix}-data-type`}
                      >Data type</label
                    >
                    {#if columnTypes.length}
                      <select
                        id={`${newColFieldPrefix}-data-type`}
                        class="editor-select"
                        bind:value={colForm.data_type}
                      >
                        {#each columnTypes as ct (ct.type)}
                          <option value={ct.type}
                            >{ct.name}{ct.requires_extension
                              ? ` (${ct.requires_extension})`
                              : ""}</option
                          >
                        {/each}
                      </select>
                    {:else}
                      <input
                        id={`${newColFieldPrefix}-data-type`}
                        class="editor-input mono"
                        type="text"
                        bind:value={colForm.data_type}
                        placeholder="text"
                      />
                    {/if}
                  </div>
                  <div class="editor-field">
                    <label class="editor-label" for={`${newColFieldPrefix}-default`}>Default</label>
                    <input
                      id={`${newColFieldPrefix}-default`}
                      class="editor-input mono"
                      type="text"
                      bind:value={colForm.default}
                      placeholder="NULL"
                    />
                  </div>
                  <div class="editor-field">
                    <label class="editor-label" for={`${newColFieldPrefix}-comment`}>Comment</label>
                    <input
                      id={`${newColFieldPrefix}-comment`}
                      class="editor-input"
                      type="text"
                      bind:value={colForm.comment}
                    />
                  </div>
                  <div class="editor-field editor-field--check">
                    <label class="editor-check-label">
                      <input type="checkbox" bind:checked={colForm.nullable} />
                      Nullable
                    </label>
                  </div>
                  <div class="editor-field editor-field--wide">
                    <span class="editor-label">Column shortcuts</span>
                    <div class="shortcut-grid">
                      <label class="editor-check-label"
                        ><input type="checkbox" bind:checked={colForm.primary_key} /> Primary key</label
                      >
                      <label class="editor-check-label"
                        ><input type="checkbox" bind:checked={colForm.unique} /> Unique</label
                      >
                      <label class="editor-check-label"
                        ><input type="checkbox" bind:checked={colForm.simple_check} /> Simple check</label
                      >
                      <label class="editor-check-label"
                        >FK table <input
                          class="editor-input mono"
                          type="text"
                          bind:value={colForm.foreign_key_table}
                          placeholder="users"
                        /></label
                      >
                      <label class="editor-check-label"
                        >FK column <input
                          class="editor-input mono"
                          type="text"
                          bind:value={colForm.foreign_key_column}
                          placeholder="id"
                        /></label
                      >
                    </div>
                    {#if colForm.simple_check}
                      <div class="shortcut-grid">
                        <select
                          class="editor-select"
                          bind:value={colForm.check_operator}
                          aria-label="Check operator"
                        >
                          {#each [">", ">=", "<", "<=", "=", "!=", "IS NOT NULL", "IS NULL"] as op (op)}<option
                              value={op}>{op}</option
                            >{/each}
                        </select>
                        <input
                          class="editor-input mono"
                          type="text"
                          bind:value={colForm.check_value}
                          placeholder="Value"
                        />
                      </div>
                    {/if}
                  </div>
                </div>
                <div class="editor-actions">
                  <button class="btn btn--ghost btn--sm" onclick={closeColEdit}>Cancel</button>
                  <button
                    class="btn btn--ghost btn--sm"
                    onclick={() => saveColumn("preview")}
                    disabled={savingCol}>Preview SQL</button
                  >
                  <input
                    class="editor-input editor-input--migration-label"
                    type="text"
                    bind:value={schemaInlineMigrationLabel}
                    placeholder="Migration label"
                    aria-label="Migration label"
                  />
                  <button
                    class="btn btn--ghost btn--sm"
                    onclick={() => saveColumn("migration", schemaInlineMigrationLabel)}
                    disabled={savingCol}>Save as migration</button
                  >
                  <button
                    class="btn btn--primary btn--sm"
                    onclick={() => saveColumn("apply")}
                    disabled={savingCol}
                  >
                    {savingCol ? "Applying…" : "Apply now"}
                  </button>
                </div>
              </div>
            {/if}
          </div>
        </div>
      {/if}

      {#if activeSchemaSection === "constraints"}
        <!-- ══ CONSTRAINTS ══ -->
        <div
          class="schema-section"
          id="schema-panel-constraints"
          role="tabpanel"
          aria-labelledby="schema-tab-constraints"
        >
          <div class="section-head">
            <div class="section-head__summary">
              <span class="section-head__title">Constraints</span>
              <span class="section-head__count"
                >{details.unique_constraints.length +
                  details.check_constraints.length +
                  schemaForeignKeys.length +
                  (details.primary_key.length ? 1 : 0)}</span
              >
            </div>
            {#if !isReadOnly}
              <div class="section-head__actions">
                <button
                  class="section-head__add"
                  type="button"
                  onclick={() => openAddConstraint("primary_key")}>+ Primary key</button
                >
                <button
                  class="section-head__add"
                  type="button"
                  onclick={() => openAddConstraint("unique")}>+ Unique</button
                >
                <button
                  class="section-head__add"
                  type="button"
                  onclick={() => openAddConstraint("check")}>+ Check</button
                >
              </div>
            {/if}
          </div>
          <div class="entity-list">
            {#if details.primary_key.length}
              <div class="entity-row">
                <div class="entity-row__main entity-row__main--static">
                  <span class="entity-tag entity-tag--pk">PK</span>
                  <span class="entity-row__name mono">{details.primary_key.join(", ")}</span>
                  <span class="entity-row__type">PRIMARY KEY</span>
                </div>
              </div>
            {/if}
            {#each details.unique_constraints as uc (uc.name)}
              <div class="entity-row">
                <div class="entity-row__main">
                  <span class="entity-tag entity-tag--unique">UNIQUE</span>
                  <span class="entity-row__name mono">{uc.name}</span>
                  <span class="entity-row__type mono">{uc.columns.join(", ")}</span>
                  {#if !isReadOnly}
                    <button
                      class="btn btn--ghost btn--sm"
                      disabled
                      title="Backend edit support not advertised">Edit when supported</button
                    >
                    <button
                      class="entity-row__drop"
                      onclick={() => dropConstraint(uc.name)}
                      title="Drop"
                    >
                      <svg width="11" height="11" viewBox="0 0 11 11" fill="none"
                        ><path
                          d="M2 3h7l-.6 5a1 1 0 0 1-1 .9H3.6a1 1 0 0 1-1-.9L2 3z"
                          stroke="currentColor"
                          stroke-width="0.9"
                        /><path
                          d="M1 3h9M4 3V2h3v1"
                          stroke="currentColor"
                          stroke-width="0.9"
                          stroke-linecap="round"
                        /></svg
                      >
                    </button>
                  {/if}
                </div>
              </div>
            {/each}
            {#each details.check_constraints as cc (cc.name)}
              <div class="entity-row">
                <div class="entity-row__main">
                  <span class="entity-tag entity-tag--check">CHECK</span>
                  <span class="entity-row__name mono">{cc.name}</span>
                  <span class="entity-row__type mono">{cc.expression}</span>
                  {#if !isReadOnly}
                    <button
                      class="btn btn--ghost btn--sm"
                      disabled
                      title="Backend edit support not advertised">Edit when supported</button
                    >
                    <button
                      class="entity-row__drop"
                      onclick={() => dropConstraint(cc.name)}
                      title="Drop"
                    >
                      <svg width="11" height="11" viewBox="0 0 11 11" fill="none"
                        ><path
                          d="M2 3h7l-.6 5a1 1 0 0 1-1 .9H3.6a1 1 0 0 1-1-.9L2 3z"
                          stroke="currentColor"
                          stroke-width="0.9"
                        /><path
                          d="M1 3h9M4 3V2h3v1"
                          stroke="currentColor"
                          stroke-width="0.9"
                          stroke-linecap="round"
                        /></svg
                      >
                    </button>
                  {/if}
                </div>
              </div>
            {/each}
            {#each schemaForeignKeys as fk (fk.name)}
              <div class="entity-row">
                <div class="entity-row__main">
                  <span class="entity-tag">FK</span>
                  <span class="entity-row__name mono">{fk.name}</span>
                  <span class="entity-row__type mono"
                    >{fk.columns.join(", ")} → {fk.referred_schema}.{fk.referred_table}({fk.referred_columns.join(
                      ", "
                    )})</span
                  >
                  <a class="btn btn--ghost btn--sm" href={canonicalTableHref(fk.referred_table)}
                    >Open referenced table</a
                  >
                </div>
              </div>
            {/each}

            {#if addingConstraint}
              {@const constraintFieldPrefix = fieldId("new-constraint", addingConstraint)}
              <div class="entity-add-form">
                <div class="entity-add-form__head">
                  <span class="entity-add-form__title">New {addingConstraint} constraint</span>
                  <button
                    class="icon-btn"
                    type="button"
                    onclick={closeAddConstraint}
                    aria-label="Close new constraint form"
                  >
                    <svg width="13" height="13" viewBox="0 0 13 13" fill="none"
                      ><path
                        d="M2 2l9 9M11 2L2 11"
                        stroke="currentColor"
                        stroke-width="1.3"
                        stroke-linecap="round"
                      /></svg
                    >
                  </button>
                </div>
                <div class="editor-grid">
                  <div class="editor-field">
                    <label class="editor-label" for={`${constraintFieldPrefix}-name`}
                      >Constraint name</label
                    >
                    <input
                      id={`${constraintFieldPrefix}-name`}
                      class="editor-input mono"
                      type="text"
                      bind:value={constraintForm.name}
                      placeholder="constraint_name"
                    />
                  </div>
                  {#if addingConstraint === "unique" || addingConstraint === "primary_key"}
                    <div class="editor-field">
                      <label class="editor-label" for={`${constraintFieldPrefix}-columns`}
                        >Columns (comma-separated)</label
                      >
                      <input
                        id={`${constraintFieldPrefix}-columns`}
                        class="editor-input mono"
                        type="text"
                        bind:value={constraintForm.columns}
                        placeholder="col1, col2"
                      />
                    </div>
                  {:else}
                    <div class="editor-field">
                      <label class="editor-label" for={`${constraintFieldPrefix}-column`}
                        >Column</label
                      >
                      <select
                        id={`${constraintFieldPrefix}-column`}
                        class="editor-select"
                        bind:value={constraintForm.column}
                      >
                        {#each details.columns as c (c.name)}<option value={c.name}>{c.name}</option
                          >{/each}
                      </select>
                    </div>
                    <div class="editor-field">
                      <label class="editor-label" for={`${constraintFieldPrefix}-operator`}
                        >Operator</label
                      >
                      <select
                        id={`${constraintFieldPrefix}-operator`}
                        class="editor-select"
                        bind:value={constraintForm.operator}
                      >
                        {#each [">", ">=", "<", "<=", "=", "!=", "IS NOT NULL", "IS NULL"] as op (op)}<option
                            value={op}>{op}</option
                          >{/each}
                      </select>
                    </div>
                    {#if !["IS NOT NULL", "IS NULL"].includes(constraintForm.operator)}
                      <div class="editor-field">
                        <label class="editor-label" for={`${constraintFieldPrefix}-value`}
                          >Value</label
                        >
                        <input
                          id={`${constraintFieldPrefix}-value`}
                          class="editor-input mono"
                          type="text"
                          bind:value={constraintForm.value}
                        />
                      </div>
                    {/if}
                  {/if}
                </div>
                <div class="editor-actions">
                  <button class="btn btn--ghost btn--sm" onclick={closeAddConstraint}>Cancel</button
                  >
                  <button
                    class="btn btn--ghost btn--sm"
                    onclick={() => saveConstraint("preview")}
                    disabled={savingConstraint}>Preview SQL</button
                  >
                  <input
                    class="editor-input editor-input--migration-label"
                    type="text"
                    bind:value={schemaInlineMigrationLabel}
                    placeholder="Migration label"
                    aria-label="Migration label"
                  />
                  <button
                    class="btn btn--ghost btn--sm"
                    onclick={() => saveConstraint("migration", schemaInlineMigrationLabel)}
                    disabled={savingConstraint}>Save as migration</button
                  >
                  <button
                    class="btn btn--primary btn--sm"
                    onclick={() => saveConstraint("apply")}
                    disabled={savingConstraint}
                  >
                    {savingConstraint ? "Applying…" : "Apply now"}
                  </button>
                </div>
              </div>
            {/if}

            {#if !details.unique_constraints.length && !details.check_constraints.length && !addingConstraint}
              <div class="empty-section">No constraints defined</div>
            {/if}
          </div>
        </div>
      {/if}

      {#if activeSchemaSection === "indexes"}
        <!-- ══ INDEXES ══ -->
        <div
          class="schema-section"
          id="schema-panel-indexes"
          role="tabpanel"
          aria-labelledby="schema-tab-indexes"
        >
          <div class="section-head">
            <div class="section-head__summary">
              <span class="section-head__title">Indexes</span>
              <span class="section-head__count">{schemaIndexes.length}</span>
            </div>
            {#if !isReadOnly}
              <div class="section-head__actions">
                <button class="section-head__add" type="button" onclick={openAddIndex}>
                  <svg width="12" height="12" viewBox="0 0 12 12" fill="none"
                    ><path
                      d="M6 1v10M1 6h10"
                      stroke="currentColor"
                      stroke-width="1.5"
                      stroke-linecap="round"
                    /></svg
                  >
                  Add index
                </button>
              </div>
            {/if}
          </div>
          <div class="entity-list">
            {#if missingIndexWarnings().length}
              <div class="dependency-box dependency-box--warn">
                <strong>Index recommendations</strong>
                {#each missingIndexWarnings() as warning (warning)}
                  <span>{warning}</span>
                {/each}
              </div>
            {/if}
            {#each schemaIndexes as idx (idx.name)}
              <div class="entity-row">
                <div class="entity-row__main">
                  <span class="entity-row__icon">
                    <svg width="11" height="11" viewBox="0 0 11 11" fill="none"
                      ><path
                        d="M1 2.5h9M1 5.5h6M1 8.5h3"
                        stroke="var(--dv-index)"
                        stroke-width="1.1"
                        stroke-linecap="round"
                      /></svg
                    >
                  </span>
                  <span class="entity-row__name mono">{idx.name}</span>
                  <span class="entity-row__type mono">{idx.columns.join(", ")}</span>
                  {#if idx.unique}<span class="entity-tag entity-tag--unique">UNIQUE</span>{/if}
                  <span class="entity-tag">{idx.method.toUpperCase()}</span>
                  {#if idx.partial}<span
                      class="entity-tag entity-tag--check"
                      title={idx.predicate ?? ""}>PARTIAL</span
                    >{/if}
                  {#if !isReadOnly}
                    <button
                      class="entity-row__drop"
                      onclick={() => dropIndex(idx.name)}
                      title="Drop index"
                    >
                      <svg width="11" height="11" viewBox="0 0 11 11" fill="none"
                        ><path
                          d="M2 3h7l-.6 5a1 1 0 0 1-1 .9H3.6a1 1 0 0 1-1-.9L2 3z"
                          stroke="currentColor"
                          stroke-width="0.9"
                        /><path
                          d="M1 3h9M4 3V2h3v1"
                          stroke="currentColor"
                          stroke-width="0.9"
                          stroke-linecap="round"
                        /></svg
                      >
                    </button>
                  {/if}
                </div>
              </div>
            {/each}

            {#if addingIndex}
              {@const indexFieldPrefix = fieldId("new-index")}
              <div class="entity-add-form">
                <div class="entity-add-form__head">
                  <span class="entity-add-form__title">New index</span>
                  <button
                    class="icon-btn"
                    type="button"
                    onclick={closeAddIndex}
                    aria-label="Close new index form"
                    title="Close new index form"
                  >
                    <svg width="13" height="13" viewBox="0 0 13 13" fill="none"
                      ><path
                        d="M2 2l9 9M11 2L2 11"
                        stroke="currentColor"
                        stroke-width="1.3"
                        stroke-linecap="round"
                      /></svg
                    >
                  </button>
                </div>
                <div class="editor-grid">
                  <div class="editor-field">
                    <label class="editor-label" for={`${indexFieldPrefix}-name`}>Index name</label>
                    <input
                      id={`${indexFieldPrefix}-name`}
                      class="editor-input mono"
                      type="text"
                      bind:value={idxForm.name}
                      placeholder="idx_table_column"
                    />
                  </div>
                  <div class="editor-field">
                    <label class="editor-label" for={`${indexFieldPrefix}-columns`}
                      >Columns (comma-separated)</label
                    >
                    <input
                      id={`${indexFieldPrefix}-columns`}
                      class="editor-input mono"
                      type="text"
                      bind:value={idxForm.columns}
                      placeholder="col1, col2"
                    />
                  </div>
                  <div class="editor-field">
                    <label class="editor-label" for={`${indexFieldPrefix}-method`}>Method</label>
                    {#if indexMethods.length}
                      <select
                        id={`${indexFieldPrefix}-method`}
                        class="editor-select"
                        bind:value={idxForm.method}
                      >
                        {#each indexMethods as m (m.method)}<option value={m.method}
                            >{m.method.toUpperCase()}{m.requires_extension
                              ? ` (${m.requires_extension})`
                              : ""}</option
                          >{/each}
                      </select>
                    {:else}
                      <select
                        id={`${indexFieldPrefix}-method`}
                        class="editor-select"
                        bind:value={idxForm.method}
                      >
                        {#each ["btree", "hash", "gin", "gist", "spgist", "brin", "hnsw", "ivfflat"] as m (m)}<option
                            value={m}>{m.toUpperCase()}</option
                          >{/each}
                      </select>
                    {/if}
                  </div>
                  <div class="editor-field">
                    <label class="editor-label" for={`${indexFieldPrefix}-predicate`}
                      >Predicate (partial index, optional)</label
                    >
                    <input
                      id={`${indexFieldPrefix}-predicate`}
                      class="editor-input mono"
                      type="text"
                      bind:value={idxForm.predicate}
                      placeholder="WHERE is_active = true"
                    />
                  </div>
                  <div class="editor-field editor-field--check">
                    <label class="editor-check-label">
                      <input type="checkbox" bind:checked={idxForm.unique} />
                      Unique
                    </label>
                  </div>
                  {#if selectedIndexExtension()}
                    <div class="editor-field editor-field--wide">
                      <div class="dependency-box dependency-box--warn">
                        Extension required before apply: {selectedIndexExtension()}
                      </div>
                    </div>
                  {/if}
                  {#if selectedIndexSupportsVectorOptions()}
                    <div class="editor-field">
                      <label class="editor-label" for={`${indexFieldPrefix}-vector-lists`}
                        >Vector lists</label
                      >
                      <input
                        id={`${indexFieldPrefix}-vector-lists`}
                        class="editor-input mono"
                        type="number"
                        bind:value={idxForm.vector_lists}
                      />
                    </div>
                    <div class="editor-field">
                      <label class="editor-label" for={`${indexFieldPrefix}-vector-m`}
                        >Vector M</label
                      >
                      <input
                        id={`${indexFieldPrefix}-vector-m`}
                        class="editor-input mono"
                        type="number"
                        bind:value={idxForm.vector_m}
                      />
                    </div>
                    <div class="editor-field">
                      <label class="editor-label" for={`${indexFieldPrefix}-vector-ef`}
                        >Vector ef construction</label
                      >
                      <input
                        id={`${indexFieldPrefix}-vector-ef`}
                        class="editor-input mono"
                        type="number"
                        bind:value={idxForm.vector_ef_construction}
                      />
                    </div>
                  {/if}
                  {#if selectedIndexSupportsConcurrentBuild()}
                    <div class="editor-field editor-field--check">
                      <label class="editor-check-label">
                        <input type="checkbox" bind:checked={idxForm.concurrently} />
                        Build concurrently
                      </label>
                    </div>
                  {/if}
                </div>
                <div class="editor-actions">
                  <button class="btn btn--ghost btn--sm" onclick={closeAddIndex}>Cancel</button>
                  <button
                    class="btn btn--ghost btn--sm"
                    onclick={() => saveIndex("preview")}
                    disabled={savingIndex}>Preview SQL</button
                  >
                  <input
                    class="editor-input editor-input--migration-label"
                    type="text"
                    bind:value={schemaInlineMigrationLabel}
                    placeholder="Migration label"
                    aria-label="Migration label"
                  />
                  <button
                    class="btn btn--ghost btn--sm"
                    onclick={() => saveIndex("migration", schemaInlineMigrationLabel)}
                    disabled={savingIndex}>Save as migration</button
                  >
                  <button
                    class="btn btn--primary btn--sm"
                    onclick={() => saveIndex("apply")}
                    disabled={savingIndex}
                  >
                    {savingIndex ? "Applying…" : "Apply now"}
                  </button>
                </div>
              </div>
            {/if}

            {#if !schemaIndexes.length && !addingIndex}
              <div class="empty-section">No indexes defined</div>
            {/if}
          </div>
        </div>
      {/if}

      {#if activeSchemaSection === "relationships"}
        <!-- ══ RELATIONSHIPS ══ -->
        <div
          class="schema-section"
          id="schema-panel-relationships"
          role="tabpanel"
          aria-labelledby="schema-tab-relationships"
        >
          <div class="section-head">
            <div class="section-head__summary">
              <span class="section-head__title">Relationships</span>
              <span class="section-head__count">{schemaForeignKeys.length}</span>
            </div>
            {#if !isReadOnly}
              <div class="section-head__actions">
                <button class="section-head__add" type="button" onclick={openAddFk}>
                  <svg width="12" height="12" viewBox="0 0 12 12" fill="none"
                    ><path
                      d="M6 1v10M1 6h10"
                      stroke="currentColor"
                      stroke-width="1.5"
                      stroke-linecap="round"
                    /></svg
                  >
                  Add FK
                </button>
              </div>
            {/if}
          </div>
          <div class="entity-list">
            {#each schemaForeignKeys as fk (fk.name)}
              <div class="entity-row">
                <div class="entity-row__main">
                  <span class="entity-row__icon">
                    <svg width="11" height="11" viewBox="0 0 11 11" fill="none"
                      ><circle
                        cx="2.5"
                        cy="5.5"
                        r="1.8"
                        stroke="var(--dv-relation)"
                        stroke-width="0.9"
                      /><circle
                        cx="8.5"
                        cy="5.5"
                        r="1.8"
                        stroke="var(--dv-relation)"
                        stroke-width="0.9"
                      /><path
                        d="M4.3 5.5h2.4"
                        stroke="var(--dv-relation)"
                        stroke-width="0.9"
                      /></svg
                    >
                  </span>
                  <span class="entity-row__name mono">{fk.name}</span>
                  <span class="entity-row__type">
                    <span class="mono">{fk.columns.join(", ")}</span>
                    <span class="fk-arrow">→</span>
                    <a href={canonicalTableHref(fk.referred_table)} class="fk-ref mono">
                      {fk.referred_schema}.{fk.referred_table}({fk.referred_columns.join(", ")})
                    </a>
                  </span>
                  <span class="entity-tag">ON DELETE {fk.on_delete}</span>
                  <span class="entity-tag">ON UPDATE {fk.on_update}</span>
                  {#if !isReadOnly}
                    <button class="btn btn--ghost btn--sm" onclick={() => openEditFk(fk)}
                      >Edit behavior</button
                    >
                    <button
                      class="entity-row__drop"
                      onclick={() => dropFk(fk.name)}
                      title="Drop foreign key">Drop</button
                    >
                  {/if}
                </div>
              </div>
            {/each}

            {#if addingFk}
              {@const fkFieldPrefix = fieldId("new-foreign-key")}
              <div class="entity-add-form">
                <div class="entity-add-form__head">
                  <span class="entity-add-form__title"
                    >{editingFk ? "Edit foreign key behavior" : "New foreign key"}</span
                  >
                  <button
                    class="icon-btn"
                    type="button"
                    onclick={closeAddFk}
                    aria-label="Close new foreign key form"
                    title="Close new foreign key form"
                  >
                    <svg width="13" height="13" viewBox="0 0 13 13" fill="none"
                      ><path
                        d="M2 2l9 9M11 2L2 11"
                        stroke="currentColor"
                        stroke-width="1.3"
                        stroke-linecap="round"
                      /></svg
                    >
                  </button>
                </div>
                <div class="editor-grid">
                  <div class="editor-field">
                    <label class="editor-label" for={`${fkFieldPrefix}-name`}>Constraint name</label
                    >
                    <input
                      id={`${fkFieldPrefix}-name`}
                      class="editor-input mono"
                      type="text"
                      bind:value={fkForm.name}
                    />
                  </div>
                  <div class="editor-field">
                    <label class="editor-label" for={`${fkFieldPrefix}-columns`}
                      >Local columns</label
                    >
                    <input
                      id={`${fkFieldPrefix}-columns`}
                      class="editor-input mono"
                      type="text"
                      bind:value={fkForm.columns}
                      placeholder="user_id"
                    />
                  </div>
                  <div class="editor-field">
                    <label class="editor-label" for={`${fkFieldPrefix}-ref-table`}
                      >Referenced table</label
                    >
                    <input
                      id={`${fkFieldPrefix}-ref-table`}
                      class="editor-input mono"
                      type="text"
                      bind:value={fkForm.ref_table}
                      placeholder="users"
                    />
                  </div>
                  <div class="editor-field">
                    <label class="editor-label" for={`${fkFieldPrefix}-ref-columns`}
                      >Referenced columns</label
                    >
                    <input
                      id={`${fkFieldPrefix}-ref-columns`}
                      class="editor-input mono"
                      type="text"
                      bind:value={fkForm.ref_columns}
                      placeholder="id"
                    />
                  </div>
                  <div class="editor-field">
                    <label class="editor-label" for={`${fkFieldPrefix}-on-delete`}>On Delete</label>
                    <select
                      id={`${fkFieldPrefix}-on-delete`}
                      class="editor-select"
                      bind:value={fkForm.on_delete}
                    >
                      {#each ["NO ACTION", "RESTRICT", "CASCADE", "SET NULL", "SET DEFAULT"] as a (a)}<option
                          value={a}>{a}</option
                        >{/each}
                    </select>
                  </div>
                  <div class="editor-field">
                    <label class="editor-label" for={`${fkFieldPrefix}-on-update`}>On Update</label>
                    <select
                      id={`${fkFieldPrefix}-on-update`}
                      class="editor-select"
                      bind:value={fkForm.on_update}
                    >
                      {#each ["NO ACTION", "RESTRICT", "CASCADE", "SET NULL", "SET DEFAULT"] as a (a)}<option
                          value={a}>{a}</option
                        >{/each}
                    </select>
                  </div>
                </div>
                <div class="editor-actions">
                  <button class="btn btn--ghost btn--sm" onclick={closeAddFk}>Cancel</button>
                  <button
                    class="btn btn--ghost btn--sm"
                    onclick={() => saveFk("preview")}
                    disabled={savingFk}>Preview SQL</button
                  >
                  <input
                    class="editor-input editor-input--migration-label"
                    type="text"
                    bind:value={schemaInlineMigrationLabel}
                    placeholder="Migration label"
                    aria-label="Migration label"
                  />
                  <button
                    class="btn btn--ghost btn--sm"
                    onclick={() => saveFk("migration", schemaInlineMigrationLabel)}
                    disabled={savingFk}>Save as migration</button
                  >
                  <button
                    class="btn btn--primary btn--sm"
                    onclick={() => saveFk("apply")}
                    disabled={savingFk}
                  >
                    {savingFk ? "Applying…" : "Apply now"}
                  </button>
                </div>
              </div>
            {/if}

            <div class="insight-card">
              <strong>Reverse references</strong>
              <span
                >Reserved for backend-provided incoming foreign keys that reference this table.</span
              >
            </div>

            {#if !schemaForeignKeys.length && !addingFk}
              <div class="empty-section">No foreign keys defined</div>
            {/if}
          </div>
        </div>
      {/if}

      {#if activeSchemaSection === "policies"}
        <!-- ══ POLICIES ══ -->
        <div
          class="schema-section"
          id="schema-panel-policies"
          role="tabpanel"
          aria-labelledby="schema-tab-policies"
        >
          <div class="section-head">
            <div class="section-head__summary">
              <span class="section-head__title">Policies</span>
              <span class="section-head__count">{policiesData?.policies.length ?? 0}</span>
              <!-- RLS badges -->
              <span class="rls-badge" class:rls-badge--on={rlsEnabled}
                >RLS {rlsEnabled ? "ON" : "OFF"}</span
              >
              {#if rlsEnabled}<span class="rls-badge" class:rls-badge--on={rlsForced}
                  >FORCE {rlsForced ? "ON" : "OFF"}</span
                >{/if}
            </div>
            {#if !isReadOnly}
              <div class="section-head__actions">
                <button class="section-head__add" type="button" onclick={openAddPolicy}>
                  <svg width="12" height="12" viewBox="0 0 12 12" fill="none"
                    ><path
                      d="M6 1v10M1 6h10"
                      stroke="currentColor"
                      stroke-width="1.5"
                      stroke-linecap="round"
                    /></svg
                  >
                  Add policy
                </button>
              </div>
            {/if}
          </div>
          <div class="entity-list">
            <!-- RLS controls -->
            {#if !isReadOnly}
              <div class="rls-controls">
                <div class="rls-control-item">
                  <span class="rls-control-label">Row Level Security</span>
                  <div class="rls-operation-actions">
                    <button
                      class="btn btn--ghost btn--sm"
                      onclick={() => toggleRls(!rlsEnabled, "preview")}
                      disabled={togglingRls}>Preview SQL</button
                    >
                    <button
                      class="btn btn--primary btn--sm"
                      onclick={() => toggleRls(!rlsEnabled, "apply")}
                      disabled={togglingRls}
                      type="button"
                      aria-label={rlsEnabled
                        ? "Apply now: disable row level security"
                        : "Apply now: enable row level security"}
                      title={rlsEnabled
                        ? "Apply now: disable row level security"
                        : "Apply now: enable row level security"}
                    >
                      {togglingRls ? "Applying…" : "Apply now"}
                    </button>
                    <input
                      class="editor-input editor-input--migration-label"
                      type="text"
                      bind:value={schemaInlineMigrationLabel}
                      placeholder="Migration label"
                      aria-label="Migration label"
                    />
                    <button
                      class="btn btn--ghost btn--sm"
                      onclick={() =>
                        toggleRls(!rlsEnabled, "migration", schemaInlineMigrationLabel)}
                      disabled={togglingRls}>Save as migration</button
                    >
                  </div>
                </div>
                {#if rlsEnabled}
                  <div class="rls-control-item">
                    <span class="rls-control-label">Force RLS (applies to table owner)</span>
                    <div class="rls-operation-actions">
                      <button
                        class="btn btn--ghost btn--sm"
                        onclick={() => toggleForceRls(!rlsForced, "preview")}>Preview SQL</button
                      >
                      <button
                        class="btn btn--primary btn--sm"
                        onclick={() => requestToggleForceRls(!rlsForced)}
                        type="button"
                        aria-label={rlsForced
                          ? "Apply now: disable force row level security"
                          : "Apply now: enable force row level security"}
                        title={rlsForced
                          ? "Apply now: disable force row level security"
                          : "Apply now: enable force row level security"}
                      >
                        Apply now
                      </button>
                      <input
                        class="editor-input editor-input--migration-label"
                        type="text"
                        bind:value={schemaInlineMigrationLabel}
                        placeholder="Migration label"
                        aria-label="Migration label"
                      />
                      <button
                        class="btn btn--ghost btn--sm"
                        onclick={() =>
                          toggleForceRls(!rlsForced, "migration", schemaInlineMigrationLabel)}
                        >Save as migration</button
                      >
                    </div>
                  </div>
                {/if}
              </div>
            {/if}

            {#if policyCapabilities}
              <div class="policy-capabilities">
                <div class="capability-block">
                  <span class="capability-label">Commands</span>
                  <div class="capability-chips">
                    {#each policyCommands as command (command)}
                      <span class="capability-chip">{command}</span>
                    {/each}
                  </div>
                </div>
                <div class="capability-block">
                  <span class="capability-label">Modes</span>
                  <div class="capability-chips">
                    {#each policyModes as mode (mode)}
                      <span class="capability-chip">{mode}</span>
                    {/each}
                  </div>
                </div>
                <div class="capability-block">
                  <span class="capability-label">Operands</span>
                  <div class="capability-chips">
                    {#each policyCapabilities.operand_kinds as operand (operand)}
                      <span class="capability-chip">{formatCapabilityLabel(operand)}</span>
                    {/each}
                  </div>
                </div>
                <div class="capability-block">
                  <span class="capability-label">Operators</span>
                  <div class="capability-chips">
                    {#each policyCapabilities.expression_operators as operator (operator)}
                      <span class="capability-chip mono">{operator}</span>
                    {/each}
                  </div>
                </div>
                {#if enabledPolicyFeatures().length}
                  <div class="capability-block">
                    <span class="capability-label">Features</span>
                    <div class="capability-chips">
                      {#each enabledPolicyFeatures() as feature (feature)}
                        <span class="capability-chip capability-chip--feature">{feature}</span>
                      {/each}
                    </div>
                  </div>
                {/if}
              </div>
            {/if}

            {#if loadingPolicies}
              <div class="empty-section">Loading policies…</div>
            {:else}
              {#each policyGroups() as group (group.command)}
                <div class="policy-command-group">
                  <div class="policy-command-group__head">
                    <strong>{group.command}</strong>
                    <span>{group.policies.length} policies</span>
                  </div>
                  {#each group.policies as policy (policy.name)}
                    {@const isExpanded = expandedPolicy === policy.name}
                    {@const policyFieldPrefix = fieldId("policy", policy.name)}
                    <div class="entity-row" class:entity-row--expanded={isExpanded}>
                      <button
                        class="entity-row__main"
                        disabled={!policy.editable_visual}
                        title={policy.editable_visual
                          ? "Edit visual policy"
                          : "Database-managed/non-visual policy is view-only"}
                        onclick={() => (isExpanded ? closeAddPolicy() : openEditPolicy(policy))}
                      >
                        <span class="entity-row__icon">
                          <svg width="11" height="11" viewBox="0 0 11 11" fill="none"
                            ><rect
                              x="0.5"
                              y="5"
                              width="10"
                              height="6"
                              rx="1"
                              stroke="var(--pulse)"
                              stroke-width="0.9"
                            /><path
                              d="M3 5V3.5a2.5 2.5 0 0 1 5 0V5"
                              stroke="var(--pulse)"
                              stroke-width="0.9"
                              stroke-linecap="round"
                            /></svg
                          >
                        </span>
                        <span class="entity-row__name mono">{policy.name}</span>
                        <span class="entity-tag">{policy.command}</span>
                        <span
                          class="entity-tag entity-tag--{policy.permissive === 'PERMISSIVE'
                            ? 'default'
                            : 'check'}">{policy.permissive}</span
                        >
                        <span class="entity-row__type">{policy.roles.join(", ")}</span>
                        <span class="entity-tag"
                          >{policy.source === "visual_editor"
                            ? "visual editor"
                            : "database-managed"}</span
                        >
                        <span class="entity-tag"
                          >{policy.editable_visual ? "editable_visual" : "view-only"}</span
                        >
                        {#if policy.metadata_sql_hash}<span
                            class="entity-tag mono"
                            title="Metadata SQL hash">{policy.metadata_sql_hash}</span
                          >{/if}
                        {#if policy.metadata_updated_at}<span
                            class="entity-tag"
                            title="Metadata updated at">{policy.metadata_updated_at}</span
                          >{/if}
                        <span class="entity-row__chevron" class:rotated={isExpanded}>
                          <svg width="10" height="10" viewBox="0 0 10 10" fill="none"
                            ><path
                              d="M2.5 4l2.5 2.5 2.5-2.5"
                              stroke="currentColor"
                              stroke-width="1.2"
                              stroke-linecap="round"
                              stroke-linejoin="round"
                            /></svg
                          >
                        </span>
                      </button>

                      {#if isExpanded}
                        <div class="entity-editor">
                          <div class="editor-grid">
                            <div class="editor-field">
                              <label class="editor-label" for={`${policyFieldPrefix}-name`}
                                >Policy name</label
                              >
                              <input
                                id={`${policyFieldPrefix}-name`}
                                class="editor-input mono"
                                type="text"
                                bind:value={policyForm.name}
                              />
                            </div>
                            <div class="editor-field">
                              <label class="editor-label" for={`${policyFieldPrefix}-command`}
                                >Command</label
                              >
                              <select
                                id={`${policyFieldPrefix}-command`}
                                class="editor-select"
                                bind:value={policyForm.command}
                              >
                                {#each policyCommands as c (c)}<option value={c}>{c}</option>{/each}
                              </select>
                            </div>
                            <div class="editor-field">
                              <label class="editor-label" for={`${policyFieldPrefix}-mode`}
                                >Mode</label
                              >
                              <select
                                id={`${policyFieldPrefix}-mode`}
                                class="editor-select"
                                bind:value={policyForm.mode}
                              >
                                {#each policyModes as mode (mode)}<option value={mode}
                                    >{mode}</option
                                  >{/each}
                              </select>
                            </div>
                            <div class="editor-field">
                              <label class="editor-label" for={`${policyFieldPrefix}-roles`}
                                >Roles (comma-separated)</label
                              >
                              <input
                                id={`${policyFieldPrefix}-roles`}
                                class="editor-input mono"
                                type="text"
                                bind:value={policyForm.roles}
                                placeholder="authenticated, anon"
                              />
                            </div>
                            {#if showUsing}
                              <div class="editor-field editor-field--full">
                                <div class="ast-label-row">
                                  <span class="editor-label">USING expression</span>
                                  {#if !usingAst}
                                    <button
                                      type="button"
                                      class="ast-add-btn"
                                      onclick={() => {
                                        usingAst = makeBinary();
                                      }}>+ Add condition</button
                                    >
                                  {:else}
                                    <button
                                      type="button"
                                      class="ast-add-btn ast-add-btn--clear"
                                      onclick={() => {
                                        usingAst = null;
                                      }}>✕ Clear</button
                                    >
                                  {/if}
                                </div>
                                {#if usingAst}
                                  {@render astNode(
                                    usingAst,
                                    (id, u) => patchUsing(id, u),
                                    details?.columns ?? [],
                                    0
                                  )}
                                {:else}
                                  <p class="editor-hint">
                                    No condition — all rows visible to this role.
                                  </p>
                                {/if}
                              </div>
                            {/if}
                            {#if showWithCheck}
                              <div class="editor-field editor-field--full">
                                <div class="ast-label-row">
                                  <span class="editor-label">WITH CHECK expression</span>
                                  {#if !withCheckAst}
                                    <button
                                      type="button"
                                      class="ast-add-btn"
                                      onclick={() => {
                                        withCheckAst = makeBinary();
                                      }}>+ Add condition</button
                                    >
                                  {:else}
                                    <button
                                      type="button"
                                      class="ast-add-btn ast-add-btn--clear"
                                      onclick={() => {
                                        withCheckAst = null;
                                      }}>✕ Clear</button
                                    >
                                  {/if}
                                </div>
                                {#if withCheckAst}
                                  {@render astNode(
                                    withCheckAst,
                                    (id, u) => patchCheck(id, u),
                                    details?.columns ?? [],
                                    0
                                  )}
                                {:else}
                                  <p class="editor-hint">
                                    No condition — all new/updated row shapes allowed.
                                  </p>
                                {/if}
                              </div>
                            {/if}
                            <div class="editor-field editor-field--full">
                              <span class="editor-label">Database expression text</span>
                              <pre class="sql-preview-block">USING: {policy.using ?? "—"}
WITH CHECK: {policy.with_check ?? "—"}</pre>
                            </div>
                          </div>
                          <div class="editor-actions">
                            <button class="btn btn--ghost btn--sm" onclick={closeAddPolicy}
                              >Cancel</button
                            >
                            <button
                              class="btn btn--ghost btn--sm"
                              onclick={() => savePolicy("preview")}
                              disabled={savingPolicy}>Preview SQL</button
                            >
                            <input
                              class="editor-input editor-input--migration-label"
                              type="text"
                              bind:value={schemaInlineMigrationLabel}
                              placeholder="Migration label"
                              aria-label="Migration label"
                            />
                            <button
                              class="btn btn--ghost btn--sm"
                              onclick={() => savePolicy("migration", schemaInlineMigrationLabel)}
                              disabled={savingPolicy}>Save as migration</button
                            >
                            <button
                              class="btn btn--primary btn--sm"
                              onclick={() => savePolicy("apply")}
                              disabled={savingPolicy}
                            >
                              {savingPolicy ? "Applying…" : "Apply now"}
                            </button>
                            <button
                              class="btn btn--danger-soft btn--sm"
                              onclick={() => dropPolicy(policy.name)}>Drop policy</button
                            >
                          </div>
                        </div>
                      {/if}
                    </div>
                  {/each}
                </div>
              {/each}

              <!-- Add policy form -->
              {#if addingPolicy}
                {@const newPolicyFieldPrefix = fieldId("new-policy")}
                <div class="entity-add-form">
                  <div class="entity-add-form__head">
                    <span class="entity-add-form__title">New policy</span>
                    <button
                      class="icon-btn"
                      type="button"
                      onclick={closeAddPolicy}
                      aria-label="Close new policy form"
                      title="Close new policy form"
                    >
                      <svg width="13" height="13" viewBox="0 0 13 13" fill="none"
                        ><path
                          d="M2 2l9 9M11 2L2 11"
                          stroke="currentColor"
                          stroke-width="1.3"
                          stroke-linecap="round"
                        /></svg
                      >
                    </button>
                  </div>
                  <div class="editor-grid">
                    <div class="editor-field">
                      <label class="editor-label" for={`${newPolicyFieldPrefix}-name`}
                        >Policy name</label
                      >
                      <input
                        id={`${newPolicyFieldPrefix}-name`}
                        class="editor-input mono"
                        type="text"
                        bind:value={policyForm.name}
                        placeholder="policy_name"
                      />
                    </div>
                    <div class="editor-field">
                      <label class="editor-label" for={`${newPolicyFieldPrefix}-command`}
                        >Command</label
                      >
                      <select
                        id={`${newPolicyFieldPrefix}-command`}
                        class="editor-select"
                        bind:value={policyForm.command}
                      >
                        {#each policyCommands as c (c)}<option value={c}>{c}</option>{/each}
                      </select>
                    </div>
                    <div class="editor-field">
                      <label class="editor-label" for={`${newPolicyFieldPrefix}-mode`}>Mode</label>
                      <select
                        id={`${newPolicyFieldPrefix}-mode`}
                        class="editor-select"
                        bind:value={policyForm.mode}
                      >
                        {#each policyModes as mode (mode)}<option value={mode}>{mode}</option
                          >{/each}
                      </select>
                    </div>
                    <div class="editor-field">
                      <label class="editor-label" for={`${newPolicyFieldPrefix}-roles`}
                        >Roles (comma-separated)</label
                      >
                      <input
                        id={`${newPolicyFieldPrefix}-roles`}
                        class="editor-input mono"
                        type="text"
                        bind:value={policyForm.roles}
                        placeholder="authenticated"
                      />
                    </div>
                    {#if showUsing}
                      <div class="editor-field editor-field--full">
                        <div class="ast-label-row">
                          <span class="editor-label">USING expression</span>
                          {#if !usingAst}
                            <button
                              type="button"
                              class="ast-add-btn"
                              onclick={() => {
                                usingAst = makeBinary();
                              }}>+ Add condition</button
                            >
                          {:else}
                            <button
                              type="button"
                              class="ast-add-btn ast-add-btn--clear"
                              onclick={() => {
                                usingAst = null;
                              }}>✕ Clear</button
                            >
                          {/if}
                        </div>
                        {#if usingAst}
                          {@render astNode(
                            usingAst,
                            (id, u) => patchUsing(id, u),
                            details?.columns ?? [],
                            0
                          )}
                        {:else}
                          <p class="editor-hint">No condition — all rows visible to this role.</p>
                        {/if}
                      </div>
                    {/if}
                    {#if showWithCheck}
                      <div class="editor-field editor-field--full">
                        <div class="ast-label-row">
                          <span class="editor-label">WITH CHECK expression</span>
                          {#if !withCheckAst}
                            <button
                              type="button"
                              class="ast-add-btn"
                              onclick={() => {
                                withCheckAst = makeBinary();
                              }}>+ Add condition</button
                            >
                          {:else}
                            <button
                              type="button"
                              class="ast-add-btn ast-add-btn--clear"
                              onclick={() => {
                                withCheckAst = null;
                              }}>✕ Clear</button
                            >
                          {/if}
                        </div>
                        {#if withCheckAst}
                          {@render astNode(
                            withCheckAst,
                            (id, u) => patchCheck(id, u),
                            details?.columns ?? [],
                            0
                          )}
                        {:else}
                          <p class="editor-hint">
                            No condition — all new/updated row shapes allowed.
                          </p>
                        {/if}
                      </div>
                    {/if}
                  </div>
                  <div class="editor-actions">
                    <button class="btn btn--ghost btn--sm" onclick={closeAddPolicy}>Cancel</button>
                    <button
                      class="btn btn--ghost btn--sm"
                      onclick={() => savePolicy("preview")}
                      disabled={savingPolicy}>Preview SQL</button
                    >
                    <input
                      class="editor-input editor-input--migration-label"
                      type="text"
                      bind:value={schemaInlineMigrationLabel}
                      placeholder="Migration label"
                      aria-label="Migration label"
                    />
                    <button
                      class="btn btn--ghost btn--sm"
                      onclick={() => savePolicy("migration", schemaInlineMigrationLabel)}
                      disabled={savingPolicy}>Save as migration</button
                    >
                    <button
                      class="btn btn--primary btn--sm"
                      onclick={() => savePolicy("apply")}
                      disabled={savingPolicy}
                    >
                      {savingPolicy ? "Applying…" : "Apply now"}
                    </button>
                  </div>
                </div>
              {/if}

              {#if !policiesData?.policies.length && !addingPolicy && policiesLoaded}
                <div class="empty-section">
                  No policies defined{rlsEnabled ? "" : " — enable RLS to use policies"}
                </div>
              {/if}
            {/if}
          </div>
        </div>
      {/if}

      {#if activeSchemaSection === "activity"}
        <!-- ══ ACTIVITY ══ -->
        <div
          class="schema-section"
          id="schema-panel-activity"
          role="tabpanel"
          aria-labelledby="schema-tab-activity"
        >
          <div class="section-head section-head--static">
            <span class="section-head__title">Activity / Migrations</span>
            <span class="section-head__meta">Schema history and migrations</span>
          </div>
          <div class="activity-body">
            {#if tableActivityRows().length}
              <div class="activity-list">
                {#each tableActivityRows() as item, i (item.id ?? item.migration_id ?? `${item.version}-${i}`)}
                  <div class="activity-row">
                    <div>
                      <strong>{item.label ?? item.summary ?? "Schema activity"}</strong>
                      <span class="mono">{item.version ?? item.id ?? item.migration_id}</span>
                    </div>
                    <span class="entity-tag"
                      >{item.status ?? (item.applied ? "applied" : "pending")}</span
                    >
                    {#if item.migration_id || item.id}
                      <a
                        class="btn btn--ghost btn--sm"
                        href="/w/{routeWorkspaceSlug}/connections/{connId}/migrations/{item.migration_id ??
                          item.id}">Details</a
                      >
                    {/if}
                  </div>
                {/each}
              </div>
            {:else}
              <p class="activity-copy">
                Table-level activity rows will appear here when the backend provides migrations or
                DDL events for this table. Open the migration log or compare schema history to see
                how this table evolved over time.
              </p>
            {/if}
            <div class="activity-links">
              <a
                class="btn btn--ghost btn--sm"
                href="/w/{routeWorkspaceSlug}/connections/{connId}/migrations">Open migrations</a
              >
              <a
                class="btn btn--ghost btn--sm"
                href="/w/{routeWorkspaceSlug}/connections/{connId}/schema/history-diff"
                >Schema history diff</a
              >
            </div>
          </div>
        </div>
      {/if}

      {#if activeSchemaSection === "permissions"}
        <!-- ══ PERMISSIONS ══ -->
        <div
          class="schema-section"
          id="schema-panel-permissions"
          role="tabpanel"
          aria-labelledby="schema-tab-permissions"
        >
          <div class="section-head section-head--static">
            <span class="section-head__title">Permissions</span>
          </div>
          <div class="permissions-info">
            {#if isReadOnly}
              <div class="perm-row perm-row--warn">
                <svg width="13" height="13" viewBox="0 0 13 13" fill="none"
                  ><path
                    d="M6.5 1.5L11.5 11H1.5L6.5 1.5z"
                    stroke="var(--warning)"
                    stroke-width="1.1"
                    stroke-linejoin="round"
                  /><path
                    d="M6.5 5v3M6.5 9.5v.5"
                    stroke="var(--warning)"
                    stroke-width="1.2"
                    stroke-linecap="round"
                  /></svg
                >
                <span
                  >This connection has <strong>read-only</strong> privileges. Schema changes and data
                  writes are disabled.</span
                >
              </div>
            {:else}
              <div class="perm-row perm-row--ok">
                <svg width="13" height="13" viewBox="0 0 13 13" fill="none"
                  ><circle
                    cx="6.5"
                    cy="6.5"
                    r="5"
                    stroke="var(--success)"
                    stroke-width="1.1"
                  /><path
                    d="M4 6.5l1.5 1.5 3-3"
                    stroke="var(--success)"
                    stroke-width="1.2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  /></svg
                >
                <span>Read and write access granted</span>
              </div>
            {/if}
            <div class="permission-summary-grid">
              <div class="insight-card">
                <strong>Connection role</strong>
                <span class="mono"
                  >{detailValue<string>("current_role", "Backend role metadata unavailable")}</span
                >
              </div>
              <div class="insight-card">
                <strong>Write capability</strong>
                <span
                  >{isReadOnly
                    ? "Read-only: schema mutations are blocked"
                    : "Write actions are enabled in the UI"}</span
                >
              </div>
              <div class="insight-card">
                <strong>Table grants</strong>
                {#if tableGrantRows().length}
                  {#each tableGrantRows() as grant (`${grant.grantee}-${grant.privilege_type}`)}
                    <span
                      >{grant.grantee}: {grant.privilege_type}{grant.grantable
                        ? " (grantable)"
                        : ""}</span
                    >
                  {/each}
                {:else}
                  <span>Backend has not provided table-level GRANT rows yet.</span>
                {/if}
              </div>
              <div class="insight-card">
                <strong>RLS distinction</strong>
                <span
                  >Table grants define role/table privileges; RLS policies filter individual rows
                  after table access is allowed.</span
                >
              </div>
            </div>
            <p class="perm-note">
              Table-level GRANT/REVOKE management coming in a future release. Use your database
              client for detailed privilege management.
            </p>
          </div>
        </div>
      {/if}

      {#if activeSchemaSection === "settings"}
        <!-- ══ SETTINGS ══ -->
        <div
          class="schema-section schema-section--settings"
          id="schema-panel-settings"
          role="tabpanel"
          aria-labelledby="schema-tab-settings"
        >
          <div class="section-head section-head--static">
            <span class="section-head__title">Settings</span>
            <button class="btn btn--ghost btn--sm" type="button" onclick={exportTableSchema}
              >Export table schema</button
            >
          </div>
          <div class="settings-body">
            <!-- Comment -->
            <div class="settings-row">
              <div class="settings-row__label">
                <span class="settings-row__title">Table comment</span>
                <span class="settings-row__desc"
                  >A description shown in schema tools and AI context</span
                >
              </div>
              <div class="settings-row__control">
                <input
                  class="editor-input"
                  type="text"
                  bind:value={tableComment}
                  placeholder="Describe this table…"
                  disabled={isReadOnly}
                />
                {#if !isReadOnly}
                  <button
                    class="btn btn--ghost btn--sm"
                    onclick={() => saveTableComment("preview")}
                    disabled={savingComment}>Preview SQL</button
                  >
                  <input
                    class="editor-input editor-input--migration-label"
                    type="text"
                    bind:value={schemaInlineMigrationLabel}
                    placeholder="Migration label"
                    aria-label="Migration label"
                  />
                  <button
                    class="btn btn--ghost btn--sm"
                    onclick={() => saveTableComment("migration", schemaInlineMigrationLabel)}
                    disabled={savingComment}>Save as migration</button
                  >
                  <button
                    class="btn btn--primary btn--sm"
                    onclick={() => saveTableComment("apply")}
                    disabled={savingComment}
                  >
                    {savingComment ? "Saving…" : "Apply now"}
                  </button>
                {/if}
              </div>
            </div>

            <!-- Rename -->
            {#if !isReadOnly}
              <div class="settings-row">
                <div class="settings-row__label">
                  <span class="settings-row__title">Rename table</span>
                  <span class="settings-row__desc">Changes the table name in the database</span>
                </div>
                <div class="settings-row__control">
                  {#if renamingTable}
                    <input
                      class="editor-input mono"
                      type="text"
                      bind:value={newTableName}
                      placeholder={tableName}
                    />
                    <button
                      class="btn btn--ghost btn--sm"
                      onclick={() => renameTable("preview")}
                      disabled={savingRename}>Preview SQL</button
                    >
                    <input
                      class="editor-input editor-input--migration-label"
                      type="text"
                      bind:value={schemaInlineMigrationLabel}
                      placeholder="Migration label"
                      aria-label="Migration label"
                    />
                    <button
                      class="btn btn--ghost btn--sm"
                      onclick={() => renameTable("migration", schemaInlineMigrationLabel)}
                      disabled={savingRename}>Save as migration</button
                    >
                    <button
                      class="btn btn--primary btn--sm"
                      onclick={() => renameTable("apply")}
                      disabled={savingRename}
                    >
                      {savingRename ? "Renaming…" : "Apply now"}
                    </button>
                    <button class="btn btn--ghost btn--sm" onclick={() => (renamingTable = false)}
                      >Cancel</button
                    >
                  {:else}
                    <button
                      class="btn btn--ghost btn--sm"
                      onclick={() => {
                        renamingTable = true;
                        newTableName = tableName;
                      }}
                    >
                      Rename table
                    </button>
                  {/if}
                </div>
              </div>

              <!-- Danger zone -->
              <div class="danger-zone">
                <div class="danger-zone__head">Danger zone</div>
                <div class="settings-row">
                  <div class="settings-row__label">
                    <span class="settings-row__title">Drop table</span>
                    <span class="settings-row__desc"
                      >Permanently deletes this table and all its data. Cannot be undone.</span
                    >
                  </div>
                  <div class="settings-row__control">
                    <button
                      class="btn btn--danger btn--sm"
                      onclick={dropTable}
                      disabled={droppingTable}
                    >
                      {droppingTable ? "Dropping…" : "Drop table"}
                    </button>
                  </div>
                </div>
              </div>
            {/if}
          </div>
        </div>
      {/if}
    </div>
  </div>
{/if}

<!-- ══ OPERATION CHOICE MODAL ══ -->
{#if schemaOperationChoice}
  <div
    class="modal-backdrop"
    role="presentation"
    tabindex="-1"
    onclick={closeSchemaOperationChoice}
    onkeydown={(e) => e.key === "Escape" && closeSchemaOperationChoice()}
  >
    <div
      class="modal modal--operation"
      role="dialog"
      aria-modal="true"
      tabindex="-1"
      onclick={(e) => e.stopPropagation()}
      onkeydown={(e) => e.stopPropagation()}
    >
      <div class="modal__header">
        <h2 class="modal__title">{schemaOperationChoice.title}</h2>
        <button
          class="icon-btn"
          onclick={closeSchemaOperationChoice}
          type="button"
          aria-label="Close operation dialog"
          title="Close operation dialog"
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none"
            ><path
              d="M3 3l10 10M13 3L3 13"
              stroke="currentColor"
              stroke-width="1.4"
              stroke-linecap="round"
            /></svg
          >
        </button>
      </div>
      <div class="modal__body">
        <div
          class:schema-operation-warning={schemaOperationChoice.danger}
          class="schema-operation-copy"
        >
          {schemaOperationChoice.message}
        </div>
        <div class="editor-field">
          <label class="editor-label" for="schema-operation-migration-label">Migration label</label>
          <input
            id="schema-operation-migration-label"
            class="editor-input"
            type="text"
            bind:value={schemaOperationChoice.migrationLabel}
            placeholder="Optional migration label"
          />
        </div>
      </div>
      <div class="modal__footer">
        <button class="btn btn--ghost" onclick={closeSchemaOperationChoice}>Cancel</button>
        <button
          class="btn btn--ghost"
          onclick={() => runSchemaOperationChoice("preview")}
          disabled={schemaOperationChoiceBusy !== null}
        >
          {schemaOperationChoiceBusy === "preview" ? "Previewing…" : "Preview SQL"}
        </button>
        <button
          class="btn btn--ghost"
          onclick={() => runSchemaOperationChoice("migration")}
          disabled={schemaOperationChoiceBusy !== null}
        >
          {schemaOperationChoiceBusy === "migration" ? "Saving…" : "Save as migration"}
        </button>
        <button
          class={schemaOperationChoice.danger ? "btn btn--danger" : "btn btn--primary"}
          onclick={() => runSchemaOperationChoice("apply")}
          disabled={schemaOperationChoiceBusy !== null}
        >
          {schemaOperationChoiceBusy === "apply" ? "Applying…" : "Apply now"}
        </button>
      </div>
    </div>
  </div>
{/if}

<!-- ══ OPERATION RESULT MODAL ══ -->
{#if sqlPreview}
  <div
    class="modal-backdrop"
    role="presentation"
    tabindex="-1"
    onclick={closeSqlPreview}
    onkeydown={(e) => e.key === "Escape" && closeSqlPreview()}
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
        <h2 class="modal__title">Operation result — {sqlPreviewLabel}</h2>
        <button
          class="icon-btn"
          onclick={closeSqlPreview}
          type="button"
          aria-label="Close"
          title="Close"
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none"
            ><path
              d="M3 3l10 10M13 3L3 13"
              stroke="currentColor"
              stroke-width="1.4"
              stroke-linecap="round"
            /></svg
          >
        </button>
      </div>
      <div class="modal__body">
        {#if sqlPreview.error}
          <div class="sql-preview-error">{sqlPreview.error}</div>
        {/if}
        <SchemaChangeStatePanel response={sqlPreview} title={sqlPreviewLabel} />
        {#if isConfirmationBlocked(sqlPreview) && !confirmationToken(sqlPreview)}
          <div class="sql-preview-error">
            Confirmation is required, but the backend did not issue a confirmation token. Apply is
            disabled until a token is returned.
          </div>
        {/if}
        {#if isReviewBlocked(sqlPreview)}
          <div class="sql-preview-error">
            Review is required before this operation can be applied. Apply is disabled until the
            backend returns an explicit reviewed state.
          </div>
        {/if}
        {#if sqlPreviewMigrationAction && !sqlPreview.error}
          <div class="editor-field">
            <label class="editor-label" for="sql-preview-migration-label">Migration label</label>
            <input
              id="sql-preview-migration-label"
              class="editor-input"
              type="text"
              bind:value={sqlPreviewMigrationLabel}
              placeholder="Optional migration label"
            />
          </div>
        {/if}
      </div>
      <div class="modal__footer">
        <button class="btn btn--ghost" onclick={closeSqlPreview}>Cancel</button>
        {#if sqlPreviewMigrationAction && !sqlPreview.error}
          <button
            class="btn btn--ghost"
            onclick={saveSqlPreviewAsMigration}
            disabled={savingSqlMigration || applyingSqlPreview}
          >
            {savingSqlMigration ? "Saving…" : "Save as migration"}
          </button>
        {/if}
        {#if sqlPreviewAction && !sqlPreview.error}
          <button
            class="btn btn--primary"
            onclick={applySqlPreview}
            disabled={applyingSqlPreview || savingSqlMigration}
          >
            {applyingSqlPreview
              ? "Applying…"
              : isStaleSchemaResponse(sqlPreview)
                ? "Refresh schema"
                : isConfirmationBlocked(sqlPreview)
                  ? "Confirm & apply"
                  : "Apply now"}
          </button>
        {/if}
      </div>
    </div>
  </div>
{/if}

<style>
  .schema-loading,
  .schema-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.75rem;
    padding: 4rem 2rem;
    color: var(--text-muted);
    font-size: 0.875rem;
  }
  .schema-loading__spinner {
    width: 24px;
    height: 24px;
    border-radius: 50%;
    border: 2px solid var(--border);
    border-top-color: var(--brand);
    animation: spin 0.7s linear infinite;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  .schema-doc {
    display: flex;
    flex-direction: column;
    padding: 0 0 4rem;
  }

  .schema-subtabs {
    display: flex;
    align-items: center;
    gap: 0.375rem;
    padding: 0.75rem 1.25rem;
    overflow-x: auto;
    border-bottom: 1px solid var(--border);
    background: var(--surface);
    position: sticky;
    top: 0;
    z-index: 2;
  }

  .schema-subtab {
    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
    min-height: 2rem;
    padding: 0.375rem 0.625rem;
    border: 1px solid transparent;
    border-radius: var(--radius-md);
    background: transparent;
    color: var(--text-muted);
    font-family: var(--font-sans);
    font-size: 0.75rem;
    font-weight: 600;
    white-space: nowrap;
    cursor: pointer;
    transition:
      background 0.12s,
      border-color 0.12s,
      color 0.12s;
  }

  .schema-subtab:hover {
    background: var(--surface-subtle);
    color: var(--text-primary);
  }

  .schema-subtab--active {
    background: var(--brand-subtle);
    border-color: var(--brand-border);
    color: var(--brand);
  }

  .schema-subtab__icon {
    font-size: 0.8125rem;
    line-height: 1;
  }

  .schema-tab-panels {
    min-width: 0;
  }

  /* ── Section ── */
  .schema-section {
    border-bottom: 1px solid var(--border);
  }

  .schema-section--settings {
    border-bottom: none;
  }

  .schema-section > .section-head {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    width: 100%;
    padding: 0.875rem 1.25rem;
    transition: background 0.1s;
  }

  .section-head__summary {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    flex: 1;
    min-width: 0;
    padding: 0;
    text-align: left;
    font-family: var(--font-sans);
    color: var(--text-primary);
  }

  .section-head__title {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text-primary);
  }

  .section-head__count {
    font-size: 0.6875rem;
    font-weight: 700;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 999px;
    padding: 1px 7px;
    color: var(--text-muted);
  }

  .section-head__meta {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin-left: auto;
  }

  .section-head__actions {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    flex-shrink: 0;
  }

  .section-head__add {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 8px;
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--brand);
    background: var(--brand-subtle);
    border: 1px solid var(--brand-border);
    border-radius: 999px;
    cursor: pointer;
    font-family: var(--font-sans);
    transition: all 0.12s;
  }
  .section-head__add:hover {
    background: color-mix(in oklab, var(--brand) 15%, transparent);
  }

  /* ── Overview grid ── */
  .overview-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
    gap: 0.625rem;
    padding: 0.875rem 1.25rem 1.25rem;
  }

  .stat-card {
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    padding: 0.75rem;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .stat-card--wide {
    grid-column: span 2;
  }

  .stat-card--rls {
    border-color: var(--border);
  }
  .stat-card--rls-on {
    border-color: var(--success-border);
    background: color-mix(in oklab, var(--success) 5%, var(--surface-subtle));
  }
  .stat-card--placeholder {
    border-style: dashed;
    background: color-mix(in oklab, var(--surface-subtle) 65%, transparent);
  }
  .stat-card--placeholder .stat-card__val {
    color: var(--text-muted);
  }

  .stat-card__val {
    font-family: var(--font-mono);
    font-size: 1.0625rem;
    font-weight: 700;
    color: var(--text-primary);
    line-height: 1;
  }
  .stat-card__val--sm {
    font-size: 0.8125rem;
  }

  .stat-card__label {
    font-size: 0.6875rem;
    color: var(--text-muted);
    text-transform: uppercase;
    letter-spacing: 0.05em;
    font-weight: 600;
  }

  /* ── Entity list ── */
  .entity-list {
    display: flex;
    flex-direction: column;
  }

  .entity-row {
    border-top: 1px solid var(--border);
  }

  .entity-row--expanded {
    background: color-mix(in oklab, var(--brand) 3%, var(--surface));
  }

  .entity-row__main {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.625rem 1.25rem;
    width: 100%;
    background: none;
    border: none;
    text-align: left;
    font-family: var(--font-sans);
    cursor: pointer;
    transition: background 0.1s;
  }

  .entity-row__main:hover {
    background: var(--surface-subtle);
  }
  .entity-row__main--static {
    cursor: default;
  }
  .entity-row__main--static:hover {
    background: none;
  }

  .entity-row__icon {
    display: flex;
    align-items: center;
    flex-shrink: 0;
  }

  .entity-row__name {
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-primary);
    white-space: nowrap;
  }

  .entity-row__type {
    font-size: 0.75rem;
    color: var(--text-muted);
    font-family: var(--font-mono);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    flex: 1;
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .entity-row__chevron {
    display: flex;
    align-items: center;
    color: var(--text-muted);
    transition: transform 0.2s;
    flex-shrink: 0;
    margin-left: auto;
  }
  .entity-row__chevron.rotated {
    transform: rotate(180deg);
  }

  .entity-row__drop {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    border-radius: 4px;
    background: none;
    border: none;
    cursor: pointer;
    color: var(--text-muted);
    opacity: 0;
    flex-shrink: 0;
    transition:
      opacity 0.1s,
      color 0.1s,
      background 0.1s;
    margin-left: auto;
  }
  .entity-row__main:hover .entity-row__drop {
    opacity: 1;
  }
  .entity-row__drop:hover {
    color: var(--error);
    background: var(--error-subtle);
  }

  /* Entity tags */
  .entity-tag {
    display: inline-flex;
    align-items: center;
    padding: 1px 5px;
    border-radius: 3px;
    font-size: 0.5625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    color: var(--text-muted);
    white-space: nowrap;
    flex-shrink: 0;
  }
  .entity-tag--pk {
    background: var(--warning-subtle);
    color: var(--warning);
    border-color: var(--warning-border);
  }
  .entity-tag--nn {
    background: var(--surface-subtle);
    color: var(--text-secondary);
  }
  .entity-tag--unique {
    background: var(--brand-subtle);
    color: var(--brand);
    border-color: var(--brand-border);
  }
  .entity-tag--check {
    background: color-mix(in oklab, var(--info) 10%, transparent);
    color: var(--info);
    border-color: var(--info-border);
  }
  .entity-tag--default {
    background: color-mix(in oklab, var(--success) 8%, transparent);
    color: var(--success);
    border-color: var(--success-border);
  }
  .entity-tag--comment {
    background: var(--pulse-subtle);
    color: var(--pulse);
    border-color: var(--pulse-border);
  }

  /* FK arrow */
  .fk-arrow {
    color: var(--text-muted);
    font-family: var(--font-sans);
  }
  .fk-ref {
    color: var(--brand);
    text-decoration: none;
    font-family: var(--font-mono);
  }
  .fk-ref:hover {
    text-decoration: underline;
  }

  /* ── Inline editor ── */
  .entity-editor,
  .entity-add-form {
    padding: 1rem 1.25rem 1.25rem;
    background: var(--surface-subtle);
    border-top: 1px solid var(--border);
  }

  .entity-add-form__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 0.875rem;
  }

  .entity-add-form__title {
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-primary);
  }

  .editor-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
    gap: 0.75rem;
    margin-bottom: 1rem;
  }

  .editor-field {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .editor-field--full {
    grid-column: 1 / -1;
  }
  .editor-field--check {
    justify-content: flex-end;
  }

  .editor-label {
    font-size: 0.6875rem;
    font-weight: 600;
    color: var(--text-muted);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }

  .editor-input {
    padding: 0.4375rem 0.625rem;
    font-family: var(--font-sans);
    font-size: 0.8125rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    outline: none;
    transition: border-color 0.15s;
    width: 100%;
  }
  .editor-input.mono {
    font-family: var(--font-mono);
  }
  .editor-input:focus {
    border-color: var(--brand);
  }
  .editor-input::placeholder {
    color: var(--text-muted);
    font-style: italic;
  }

  .editor-select {
    padding: 0.4375rem 0.625rem;
    font-family: var(--font-sans);
    font-size: 0.8125rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    outline: none;
    cursor: pointer;
    width: 100%;
  }
  .editor-select:focus {
    border-color: var(--brand);
  }

  .editor-check-label {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 0.8125rem;
    color: var(--text-secondary);
    cursor: pointer;
    padding: 0.4375rem 0;
  }
  .editor-check-label input {
    accent-color: var(--brand);
  }

  .editor-hint {
    font-size: 0.6875rem;
    color: var(--text-muted);
    margin: 2px 0 0;
    line-height: 1.4;
  }

  .editor-actions {
    display: flex;
    gap: 0.5rem;
    flex-wrap: wrap;
  }

  .empty-section {
    padding: 1.25rem;
    text-align: center;
    font-size: 0.8125rem;
    color: var(--text-muted);
    font-style: italic;
  }

  /* ── RLS controls ── */
  .rls-controls {
    padding: 0.75rem 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    background: var(--surface-subtle);
    border-top: 1px solid var(--border);
  }

  .rls-control-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
  }

  .rls-control-label {
    font-size: 0.8125rem;
    color: var(--text-secondary);
  }

  .rls-operation-actions {
    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
    flex-wrap: wrap;
  }

  .rls-badge {
    display: inline-flex;
    align-items: center;
    padding: 1px 6px;
    border-radius: 999px;
    font-size: 0.5625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    color: var(--text-muted);
    flex-shrink: 0;
  }
  .rls-badge--on {
    background: var(--success-subtle);
    border-color: var(--success-border);
    color: var(--success);
  }

  .policy-capabilities {
    padding: 0.875rem 1.25rem;
    display: grid;
    gap: 0.75rem;
    background: color-mix(in oklab, var(--brand) 2%, var(--surface-subtle));
    border-top: 1px solid var(--border);
  }

  .capability-block {
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
  }

  .capability-label {
    font-size: 0.6875rem;
    font-weight: 700;
    color: var(--text-muted);
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .capability-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0.375rem;
  }

  .capability-chip {
    display: inline-flex;
    align-items: center;
    padding: 0.1875rem 0.5rem;
    border-radius: 999px;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-secondary);
    font-size: 0.75rem;
    line-height: 1;
  }

  .capability-chip--feature {
    border-color: var(--brand-border);
    background: var(--brand-subtle);
    color: var(--brand);
  }

  /* ── AST builder ── */
  .ast-label-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    margin-bottom: 0.5rem;
  }
  .ast-add-btn {
    font-size: 0.6875rem;
    font-weight: 600;
    color: var(--brand);
    background: var(--brand-subtle);
    border: 1px solid var(--brand-border);
    border-radius: 999px;
    padding: 2px 8px;
    cursor: pointer;
    font-family: var(--font-sans);
    transition: all 0.12s;
  }
  .ast-add-btn:hover {
    background: color-mix(in oklab, var(--brand) 15%, transparent);
  }
  .ast-add-btn--clear {
    color: var(--error);
    background: var(--error-subtle);
    border-color: var(--error-border);
  }
  .ast-node {
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    padding: 0.625rem;
    background: var(--surface);
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .ast-node--deep {
    border-color: var(--brand-border);
    background: color-mix(in oklab, var(--brand) 3%, var(--surface));
  }
  .ast-operand {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }
  .ast-binary {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .ast-binary__left,
  .ast-binary__right {
    flex: 1;
  }
  .ast-unary {
    display: flex;
    align-items: flex-start;
    gap: 0.5rem;
  }
  .ast-not-label {
    font-size: 0.6875rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--pulse);
    background: var(--pulse-subtle);
    border: 1px solid var(--pulse-border);
    border-radius: 3px;
    padding: 2px 6px;
    flex-shrink: 0;
    margin-top: 10px;
  }
  .ast-in-list {
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
  }
  .ast-select {
    padding: 0.3125rem 0.5rem;
    font-family: var(--font-sans);
    font-size: 0.75rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    outline: none;
    cursor: pointer;
  }
  .ast-select:focus {
    border-color: var(--brand);
  }
  .ast-select--op {
    font-weight: 700;
    color: var(--brand);
    min-width: 80px;
  }
  .ast-select--kind {
    min-width: 130px;
  }
  .ast-select--col {
    flex: 1;
    font-family: var(--font-mono);
  }
  .ast-input {
    padding: 0.3125rem 0.5rem;
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    outline: none;
    flex: 1;
    min-width: 100px;
  }
  .ast-input:focus {
    border-color: var(--brand);
  }
  .ast-node-actions {
    display: flex;
    gap: 0.25rem;
    flex-wrap: wrap;
  }
  .ast-action-btn {
    font-size: 0.625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    padding: 2px 7px;
    border-radius: 999px;
    border: 1px solid var(--border);
    background: var(--surface-subtle);
    color: var(--text-muted);
    cursor: pointer;
    font-family: var(--font-sans);
    transition: all 0.12s;
  }
  .ast-action-btn:hover {
    border-color: var(--brand);
    color: var(--brand);
    background: var(--brand-subtle);
  }
  .ast-action-btn--remove {
    color: var(--error);
    border-color: var(--error-border);
    background: var(--error-subtle);
  }
  .ast-action-btn--remove:hover {
    background: color-mix(in oklab, var(--error) 15%, transparent);
  }

  .activity-body {
    padding: 1rem 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 0.875rem;
  }

  .activity-copy {
    margin: 0;
    font-size: 0.8125rem;
    color: var(--text-secondary);
    line-height: 1.6;
  }

  .activity-links {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  /* ── Permissions ── */
  .permissions-info {
    padding: 1rem 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .perm-row {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 0.625rem 0.875rem;
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    border: 1px solid;
  }
  .perm-row--ok {
    background: var(--success-subtle);
    border-color: var(--success-border);
    color: var(--text-secondary);
  }
  .perm-row--warn {
    background: var(--warning-subtle);
    border-color: var(--warning-border);
    color: var(--text-secondary);
  }

  .perm-note {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
    line-height: 1.5;
  }

  /* ── Settings ── */
  .settings-body {
    display: flex;
    flex-direction: column;
    gap: 0;
  }

  .settings-row {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    padding: 1rem 1.25rem;
    border-top: 1px solid var(--border);
    flex-wrap: wrap;
  }

  .settings-row__label {
    display: flex;
    flex-direction: column;
    gap: 3px;
    flex: 1;
    min-width: 180px;
  }
  .settings-row__title {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text-primary);
  }
  .settings-row__desc {
    font-size: 0.75rem;
    color: var(--text-muted);
    line-height: 1.4;
  }

  .settings-row__control {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }

  .danger-zone {
    border-top: 1px solid var(--error-border);
    background: color-mix(in oklab, var(--error) 3%, transparent);
    margin-top: 0.5rem;
  }

  .danger-zone__head {
    padding: 0.625rem 1.25rem;
    font-size: 0.6875rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--error);
  }

  /* ── Buttons ── */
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
  }
  .btn--primary {
    background: var(--brand);
    color: #fff;
    border-color: var(--brand);
  }
  .btn--primary:hover:not(:disabled) {
    background: var(--brand-hover);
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
  .btn--sm {
    padding: 0.1875rem 0.5rem;
    font-size: 0.75rem;
  }
  .btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .icon-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 26px;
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

  /* ── SQL Preview Modal ── */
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
  }
  .modal {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    width: 100%;
    max-width: 640px;
    max-height: calc(100vh - 3rem);
    overflow: hidden;
    display: flex;
    flex-direction: column;
    box-shadow: var(--shadow-xl);
    animation: modal-in 0.18s ease both;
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
  .modal__title {
    font-size: 0.9375rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
  }
  .modal__body {
    flex: 1;
    overflow-y: auto;
    padding: 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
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
  .sql-preview-block {
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    padding: 1rem;
    overflow-x: auto;
    white-space: pre;
    line-height: 1.6;
    color: var(--text-primary);
    margin: 0;
  }
  .sql-preview-error {
    padding: 0.75rem;
    background: var(--error-subtle);
    border: 1px solid var(--error-border);
    border-radius: var(--radius-md);
    color: var(--error);
    font-size: 0.8125rem;
  }
  .schema-operation-copy {
    padding: 0.75rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    color: var(--text-secondary);
    font-size: 0.8125rem;
    line-height: 1.5;
  }

  .schema-operation-warning {
    background: var(--error-subtle);
    border-color: var(--error-border);
    color: var(--error);
  }

  .dependency-box,
  .insight-card {
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
    padding: 0.75rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface-subtle);
    color: var(--text-secondary);
    font-size: 0.8125rem;
  }

  .dependency-box--warn {
    border-color: var(--warning-border);
    background: var(--warning-subtle);
  }

  .shortcut-grid,
  .permission-summary-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
    gap: 0.5rem;
  }

  .policy-command-group {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .policy-command-group__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.5rem 0.75rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface-subtle);
    color: var(--text-secondary);
    font-size: 0.8125rem;
  }

  .activity-list {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .activity-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 0.75rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface-subtle);
  }

  .mono {
    font-family: var(--font-mono);
  }
</style>
