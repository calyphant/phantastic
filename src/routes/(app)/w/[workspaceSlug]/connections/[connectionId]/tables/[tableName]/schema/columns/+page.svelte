<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/tables/[tableName]/schema/columns/+page.svelte -->
<script lang="ts">
  import { getContext } from "svelte";
  import { page } from "$app/stores";
  import { createCalyphantApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { toast } from "$lib/stores/toast.svelte";
  import type { ApiResult, SchemaColumnDefinition, SchemaColumnTypeDefinition, SchemaSqlPreviewResponse } from "$lib/api";
  import Modal from "$lib/components/ui/Modal.svelte";
  import AddColumnDrawer from "$lib/components/schema/AddColumnDrawer.svelte";
  import type { NewColumnForm } from "$lib/components/schema/add-column-form";
  import { createSchemaMutationFlow, handleSchemaMutationFailure } from "$lib/stores/schema-mutation.svelte";
  import MigrationSaveChangeModal from "$lib/components/migrations/MigrationSaveChangeModal.svelte";
  import { buildSchemaSaveChangePayload } from "$lib/stores/migrations/schema-save-change-payload";
  import type { ApiFailure } from "$lib/api";
  import type {
    MigrationSaveChangePayload,
    MigrationSaveRefreshTarget,
    SaveChangeFetchers,
  } from "$lib/stores/migrations/save-change-state.svelte";
  import type { MigrationRecoveryKey } from "$lib/stores/migrations/failure-recovery";
  import { columnDependencies, fieldId } from "../shared";
  import { SCHEMA_TABLE_CONTEXT_KEY, type SchemaTableContext } from "../context";

  const ctx = getContext<SchemaTableContext>(SCHEMA_TABLE_CONTEXT_KEY);

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });

  const mutation = createSchemaMutationFlow();

  // Save-change wiring for `MigrationSaveChangeModal` (surface map § 4.5 + § 5).
  // Task 27 routes AddColumnDrawer's save-as-migration through the shared
  // modal — the drawer no longer owns a migration label field or a "Save as
  // migration" button. `classifyFailure` returns `MigrationFailureType`, a
  // subset of the modal's `MigrationRecoveryKey | "not_found"` union; the
  // save-change state maps `not_found` onto `migration_not_found` itself.
  const migrationSaveChangeFetchers: SaveChangeFetchers = {
    validate: (connectionId, body, signal) =>
      api.engine.migrations.validate(connectionId, body, undefined, signal),
    create: (connectionId, body, signal) =>
      api.engine.migrations.create(connectionId, body, undefined, signal),
    classifyFailure: (failure: ApiFailure) =>
      api.engine.migrations.classifyFailure(failure) as MigrationRecoveryKey | "not_found",
  };

  // Column DDL invalidates the table schema and its overview; timeline picks
  // up `migration_created` on its own page via `event-refresh-dispatcher`.
  const COLUMN_SAVE_REFRESH: readonly MigrationSaveRefreshTarget[] = [
    "table_schema",
    "table_overview",
    "timeline",
  ];

  function buildColumnAddSaveChange(
    preview: SchemaSqlPreviewResponse,
    columnName: string,
  ): MigrationSaveChangePayload {
    return buildSchemaSaveChangePayload(preview, {
      source: "schema_editor",
      workspaceSlug: ctx.slug,
      connectionId: ctx.connId,
      tableName: ctx.tableName,
      title: "Add column",
      changeSummary: `${ctx.schemaName}.${ctx.tableName} · ADD ${columnName}`,
      callerRefresh: [...COLUMN_SAVE_REFRESH],
    });
  }

  function handleSaveChangeSuccess() {
    // `table_schema` + `table_overview` — the layout's schema fetch covers
    // both. Timeline runs on its own page via `event-refresh-dispatcher`.
    ctx.refresh();
    mutation.closeSaveChangeRequest();
    addColumnDrawerOpen = false;
    toast.success("Migration saved");
  }

  const details = $derived(ctx.details);

  // ── Column types (fetched once) ──
  let columnTypes = $state<SchemaColumnTypeDefinition[]>([]);
  let columnTypesLoaded = $state(false);

  async function loadColumnTypes() {
    if (columnTypesLoaded) return;
    const res = await api.engine.schema.columnTypes();
    if (res.ok) columnTypes = res.data.column_types;
    columnTypesLoaded = true;
  }

  // ── Referenceable tables/columns for FK pickers (fetched once, lazily) ──
  let fkTableNamesBySchema = $state<Record<string, string[]>>({});
  let fkSchemaNames = $state<string[]>([]);
  let fkColumnsLoading = $state(false);
  let fkTablesLoading = $state(false);
  let fkColumnCache = $state<Record<string, string[]>>({});

  function fkCacheKey(tableName: string, schemaName: string): string {
    return `${schemaName}::${tableName}`;
  }

  async function loadFkSchemas() {
    const res = await api.engine.schema.schemas(ctx.connId);
    if (res.ok) {
      fkSchemaNames = [...new Set([ctx.schemaName, ...res.data.schemas])]
        .filter(Boolean)
        .sort();
    } else {
      fkSchemaNames = [ctx.schemaName];
    }
  }

  async function loadFkTableNames(schemaName: string) {
    if (!schemaName || fkTableNamesBySchema[schemaName]) return;
    fkTablesLoading = true;
    try {
      const res = await api.engine.schema.tables(ctx.connId, { schema_name: schemaName });
      if (res.ok) {
        fkTableNamesBySchema = {
          ...fkTableNamesBySchema,
          [schemaName]: res.data.tables.map((t) => t.name).sort(),
        };
      }
    } finally {
      fkTablesLoading = false;
    }
  }

  async function loadFkColumns(tableName: string, schemaName: string) {
    const key = fkCacheKey(tableName, schemaName);
    if (!tableName || !schemaName || fkColumnCache[key]) return;
    fkColumnsLoading = true;
    try {
      const res = await api.engine.schema.table(ctx.connId, tableName, { schema_name: schemaName });
      if (res.ok) {
        fkColumnCache = { ...fkColumnCache, [key]: res.data.columns.map((c) => c.name) };
      }
    } finally {
      fkColumnsLoading = false;
    }
  }

  function fkColumnsFor(tableName: string, schemaName: string): string[] | undefined {
    return fkColumnCache[fkCacheKey(tableName, schemaName)];
  }

  $effect(() => {
    // Cached FK picker data is scoped to a schema — drop it when the schema changes.
    void ctx.schemaName;
    fkTableNamesBySchema = {};
    fkColumnCache = {};
  });

  function typeIsArrayCapable(pgType: string): boolean {
    return !/\[\]$/.test(pgType) && pgType !== "array";
  }

  const filteredColumnTypes = $derived.by(() => {
    const q = typeSearch.trim().toLowerCase();
    if (!q) return columnTypes;
    return columnTypes.filter(
      (ct) => ct.name.toLowerCase().includes(q) || ct.pg_type.toLowerCase().includes(q)
    );
  });

  let typeSearch = $state("");
  let typePickerOpen = $state(false);

  function selectDataType(pgType: string) {
    colForm.data_type = pgType;
    typeSearch = "";
    typePickerOpen = false;
  }

  function selectedTypeLabel(pgType: string): string {
    return columnTypes.find((ct) => ct.pg_type === pgType)?.name ?? pgType;
  }

  function resolvedDataType(form: ColForm): string {
    const dims = Math.max(0, form.array_dimensions);
    return dims > 0 ? `${form.data_type}${"[]".repeat(dims)}` : form.data_type;
  }

  function columnDeps(columnName: string): string[] {
    if (!details) return [];
    return columnDependencies(
      columnName,
      details.indexes,
      details.foreign_keys,
      details.unique_constraints ?? [],
      details.check_constraints,
      details.policies
    );
  }

  // ── Column editor state ──
  let expandedCol = $state<string | null>(null);
  let savingCol = $state(false);
  let droppingCol = $state<string | null>(null);
  let schemaInlineMigrationLabel = $state("");
  let addColumnDrawerOpen = $state(false);
  let addingColumnFromDrawer = $state(false);

  // GET returns the whole per-connection map; PUT replaces this table's full
  // list. Role check is server-side — 403 for viewer/editor — but we also
  // gate the config affordance client-side so viewers/editors never see it.
  const workspaceRole = $derived($page.data?.workspace?.role as string | undefined);
  const canManageSensitive = $derived(
    !ctx.isReadOnly && (workspaceRole === "owner" || workspaceRole === "admin"),
  );

  let sensitiveSet = $state<Set<string>>(new Set());
  let sensitiveLoaded = $state(false);

  let sensitiveModalOpen = $state(false);
  let sensitiveModalDraft = $state<Set<string>>(new Set());
  let sensitiveModalSaving = $state(false);

  async function loadSensitiveColumns() {
    const res = await api.engine.tables.getSensitiveColumns(ctx.connId);
    if (res.ok) {
      const key = `${ctx.schemaName}.${ctx.tableName}`;
      sensitiveSet = new Set(res.data.sensitive_columns[key] ?? []);
    }
    sensitiveLoaded = true;
  }

  function openSensitiveModal() {
    if (!canManageSensitive) return;
    sensitiveModalDraft = new Set(sensitiveSet);
    sensitiveModalOpen = true;
  }

  function closeSensitiveModal() {
    if (sensitiveModalSaving) return;
    sensitiveModalOpen = false;
  }

  function toggleSensitiveDraft(colName: string) {
    const next = new Set(sensitiveModalDraft);
    if (next.has(colName)) next.delete(colName);
    else next.add(colName);
    sensitiveModalDraft = next;
  }

  async function saveSensitiveColumns() {
    if (!canManageSensitive || sensitiveModalSaving) return;
    sensitiveModalSaving = true;
    try {
      const res = await api.engine.tables.setSensitiveColumns(ctx.connId, {
        schema_name: ctx.schemaName,
        table_name: ctx.tableName,
        columns: [...sensitiveModalDraft],
      });
      if (!res.ok) {
        if (res.error.status === 403) {
          toast.error("Admin access required", "Only workspace admins or owners can mark sensitive columns.");
        } else {
          toast.error("Failed to update sensitive columns", res.error.error);
        }
        return;
      }
      sensitiveSet = new Set(res.data.sensitive_columns);
      sensitiveModalOpen = false;
      toast.success("Sensitive columns updated");
    } finally {
      sensitiveModalSaving = false;
    }
  }

  $effect(() => {
    if (!ctx.connId || !ctx.tableName) return;
    void `${ctx.connId}::${ctx.schemaName}::${ctx.tableName}`;
    sensitiveLoaded = false;
    sensitiveSet = new Set();
    loadSensitiveColumns();
  });

  interface ColForm {
    name: string;
    data_type: string;
    array_dimensions: number;
    nullable: boolean;
    default: string;
    comment: string;
    primary_key: boolean;
    unique: boolean;
    simple_check: boolean;
    check_operator: string;
    check_value: string;
    foreign_key_table: string;
    foreign_key_column: string;
    foreign_key_schema: string;
  }

  const defaultColForm = (): ColForm => ({
    name: "",
    data_type: "text",
    array_dimensions: 0,
    nullable: true,
    default: "",
    comment: "",
    primary_key: false,
    unique: false,
    simple_check: false,
    check_operator: ">",
    check_value: "",
    foreign_key_table: "",
    foreign_key_column: "id",
    foreign_key_schema: "",
  });
  let colForm = $state<ColForm>(defaultColForm());
  let editColOriginal = $state<SchemaColumnDefinition | null>(null);

  function openColEdit(col: SchemaColumnDefinition) {
    if (ctx.isReadOnly) return;
    expandedCol = col.name;
    editColOriginal = col;
    colForm = {
      name: col.name,
      data_type: col.element_type ?? col.data_type,
      array_dimensions: col.is_array ? 1 : 0,
      nullable: col.nullable ?? true,
      default: col.default ?? "",
      comment: col.comment ?? "",
      primary_key: col.primary_key ?? false,
      unique: false,
      simple_check: false,
      check_operator: ">",
      check_value: "",
      foreign_key_table: "",
      foreign_key_column: "id",
      foreign_key_schema: "",
    };
    typeSearch = "";
    typePickerOpen = false;
    loadColumnTypes();
    loadFkSchemas();
    loadFkTableNames(ctx.schemaName);
  }

  function openAddColumn() {
    if (ctx.isReadOnly) return;
    loadColumnTypes();
    loadFkSchemas();
    loadFkTableNames(ctx.schemaName);
    addColumnDrawerOpen = true;
  }

  function closeColEdit() {
    expandedCol = null;
    editColOriginal = null;
    typePickerOpen = false;
  }

  async function saveColumn(
    mode: "preview" | "apply" | "migration" = "apply",
    migrationLabel?: string | null,
    confirmTokenValue?: string | null
  ) {
    if (!details) return;
    savingCol = true;
    try {
      if (editColOriginal) {
        const res = await api.engine.schema.alterColumn(ctx.connId, {
          table_name: ctx.tableName,
          schema_name: ctx.schemaName,
          column_name: editColOriginal.name,
          new_name: colForm.name !== editColOriginal.name ? colForm.name : undefined,
          new_type:
            resolvedDataType(colForm) !== editColOriginal.data_type
              ? resolvedDataType(colForm)
              : undefined,
          set_nullable:
            colForm.nullable !== editColOriginal.nullable ? colForm.nullable : undefined,
          set_default:
            colForm.default && colForm.default !== (editColOriginal.default ?? "")
              ? colForm.default
              : undefined,
          drop_default: !colForm.default && !!editColOriginal.default ? true : undefined,
          confirm_token: confirmTokenValue ?? undefined,
          ...mutation.mutationOptions(mode, migrationLabel),
        });
        if (!res.ok) {
          handleSchemaMutationFailure(api.engine.schema, res, () =>
            saveColumn("migration", migrationLabel, confirmTokenValue)
          );
          return;
        }
        if (mode === "preview" || res.data.requires_confirmation) {
          mutation.showSqlPreview(
            res.data,
            "Alter column",
            () => saveColumn("apply", migrationLabel, res.data.confirm_token ?? undefined),
            (label) => saveColumn("migration", label)
          );
          return;
        }
        const commentChanged = colForm.comment !== (editColOriginal.comment ?? "");
        if (commentChanged) {
          const commentRes = await api.engine.schema.commentColumn(
            ctx.connId,
            ctx.tableName,
            editColOriginal.name,
            { comment: colForm.comment || null, schema_name: ctx.schemaName, ...mutation.mutationOptions(mode, migrationLabel) }
          );
          if (!commentRes.ok) {
            toast.error("Column saved, comment failed", commentRes.error.error);
            return;
          }
        }
        if (await saveColumnShortcuts(editColOriginal.name, colForm, mode, migrationLabel, editColOriginal)) return;
        mutation.completeMutation("Column updated", "Alter column", mode, res.data);
        closeColEdit();
        if (mode === "apply") ctx.refresh();
      }
    } finally {
      savingCol = false;
    }
  }

  function resolvedDrawerDataType(form: NewColumnForm): string {
    const dims = Math.max(0, form.array_dimensions);
    return dims > 0 ? `${form.data_type}${"[]".repeat(dims)}` : form.data_type;
  }

  async function addColumnFromDrawer(
    form: NewColumnForm,
    mode: "preview" | "apply" | "migration" = "apply",
    migrationLabel?: string | null
  ) {
    if (!details) return;
    addingColumnFromDrawer = true;
    try {
      const res = await api.engine.schema.addColumn(ctx.connId, {
        table_name: ctx.tableName,
        schema_name: ctx.schemaName,
        column: {
          name: form.name,
          data_type: resolvedDrawerDataType(form),
          nullable: form.nullable,
          default: form.default || null,
          comment: form.comment || null,
          primary_key: form.primary_key || undefined,
        },
        ...mutation.mutationOptions(mode, migrationLabel),
      });
      if (!res.ok) {
        // MIGRATION_REGISTRATION_REQUIRED on apply → route via preview so the
        // save-change modal handles migration creation (§ 4.5). The removed
        // `apply_mode: "pending"` retry is intentionally not resurrected.
        handleSchemaMutationFailure(api.engine.schema, res, () =>
          addColumnFromDrawer(form, "preview", migrationLabel)
        );
        return;
      }
      if (mode === "preview") {
        // Task 27: register a save-change builder alongside the apply hook so
        // the preview modal's "Save as migration" button opens
        // `MigrationSaveChangeModal`. Drawer no longer owns an inline
        // save-as-migration affordance.
        mutation.showSqlPreview(
          res.data,
          "Add column",
          () => addColumnFromDrawer(form, "apply"),
          null,
          { saveChangeBuilder: () => buildColumnAddSaveChange(res.data, form.name) },
        );
        return;
      }
      if (await saveColumnShortcuts(form.name, form, mode, migrationLabel, null)) return;
      mutation.completeMutation("Column added", "Add column", mode, res.data);
      addColumnDrawerOpen = false;
      if (mode === "apply") ctx.refresh();
    } finally {
      addingColumnFromDrawer = false;
    }
  }

  interface ColumnShortcuts {
    primary_key: boolean;
    unique: boolean;
    simple_check: boolean;
    check_operator: string;
    check_value: string;
    foreign_key_table: string;
    foreign_key_column: string;
    foreign_key_schema: string;
  }

  type ShortcutOp = {
    label: string;
    run: (
      mode: "apply" | "migration",
      migrationLabel?: string | null,
      confirmToken?: string | null
    ) => Promise<ApiResult<SchemaSqlPreviewResponse>>;
  };

  // Applies column-level constraints (PK / unique / check / FK) after the column itself is created
  // or altered. Each op is a separate backend call that may individually require confirmation.
  // Returns true when the flow was intercepted by a SQL-preview/confirmation dialog (caller must
  // not also call completeMutation). On confirmation, the remaining ops (including the confirmed
  // one) are resumed from the same index so nothing is skipped or double-applied.
  async function saveColumnShortcuts(
    columnName: string,
    shortcuts: ColumnShortcuts,
    mode: "apply" | "migration",
    migrationLabel?: string | null,
    original: SchemaColumnDefinition | null = null,
    startIndex = 0,
    confirmToken?: string | null
  ): Promise<boolean> {
    const ops: ShortcutOp[] = [];

    if (shortcuts.primary_key && !original?.primary_key) {
      ops.push({
        label: "Add primary key",
        run: (m, label, token) =>
          api.engine.schema.createPrimaryKey(ctx.connId, {
            table: ctx.tableName,
            schema_name: ctx.schemaName,
            name: `${ctx.tableName}_pkey`,
            columns: [columnName],
            confirmed: m === "apply" && !!token ? true : undefined,
            confirm_token: token ?? undefined,
            ...mutation.mutationOptions(m, label),
          }),
      });
    }
    if (shortcuts.unique) {
      ops.push({
        label: "Add unique constraint",
        run: (m, label, token) =>
          api.engine.schema.createUniqueConstraint(ctx.connId, {
            table: ctx.tableName,
            schema_name: ctx.schemaName,
            name: `${ctx.tableName}_${columnName}_key`,
            columns: [columnName],
            confirmed: m === "apply" && !!token ? true : undefined,
            confirm_token: token ?? undefined,
            ...mutation.mutationOptions(m, label),
          }),
      });
    }
    if (shortcuts.simple_check) {
      ops.push({
        label: "Add check constraint",
        run: (m, label, token) =>
          api.engine.schema.createCheckConstraint(ctx.connId, {
            table: ctx.tableName,
            schema_name: ctx.schemaName,
            name: `${ctx.tableName}_${columnName}_check`,
            expression: `${columnName} ${shortcuts.check_operator} ${shortcuts.check_value}`,
            confirmed: m === "apply" && !!token ? true : undefined,
            confirm_token: token ?? undefined,
            ...mutation.mutationOptions(m, label),
          }),
      });
    }
    if (shortcuts.foreign_key_table) {
      ops.push({
        label: "Add foreign key",
        run: (m, label, token) =>
          api.engine.schema.createForeignKey(ctx.connId, {
            table: ctx.tableName,
            schema_name: ctx.schemaName,
            name: `${ctx.tableName}_${columnName}_fkey`,
            columns: [columnName],
            ref_table: shortcuts.foreign_key_table,
            ref_columns: [shortcuts.foreign_key_column || "id"],
            ref_schema: shortcuts.foreign_key_schema || undefined,
            confirmed: m === "apply" && !!token ? true : undefined,
            confirm_token: token ?? undefined,
            ...mutation.mutationOptions(m, label),
          }),
      });
    }

    for (let i = startIndex; i < ops.length; i++) {
      const op = ops[i];
      const res = await op.run(mode, migrationLabel, confirmToken);
      if (!res.ok) {
        handleSchemaMutationFailure(api.engine.schema, res, async () => {
          await saveColumnShortcuts(columnName, shortcuts, "migration", migrationLabel, original, i, confirmToken);
        });
        return true;
      }
      if (res.data.requires_confirmation) {
        mutation.showSqlPreview(
          res.data,
          op.label,
          async () => {
            await saveColumnShortcuts(columnName, shortcuts, "apply", null, original, i, res.data.confirm_token ?? undefined);
          },
          async (label) => {
            await saveColumnShortcuts(columnName, shortcuts, "migration", label, original, i, res.data.confirm_token ?? undefined);
          }
        );
        return true;
      }
    }
    return false;
  }

  async function dropColumnOperation(
    colName: string,
    mode: "preview" | "apply" | "migration" = "apply",
    migrationLabel?: string | null,
    confirmTokenValue?: string | null
  ) {
    droppingCol = colName;
    try {
      const res = await api.engine.schema.dropColumn(ctx.connId, {
        table_name: ctx.tableName,
        schema_name: ctx.schemaName,
        column_name: colName,
        confirmed: mode === "apply" && !!confirmTokenValue ? true : undefined,
        confirm_token: confirmTokenValue ?? undefined,
        ...mutation.mutationOptions(mode, migrationLabel),
      });
      if (!res.ok) {
        handleSchemaMutationFailure(api.engine.schema, res, () =>
          dropColumnOperation(colName, "migration", migrationLabel, confirmTokenValue)
        );
        return;
      }
      if (mode === "preview" || res.data.requires_confirmation) {
        mutation.showSqlPreview(
          res.data,
          `Drop column ${colName}`,
          () => dropColumnOperation(colName, "apply", null, res.data.confirm_token ?? undefined),
          (label) =>
            dropColumnOperation(colName, "migration", label, res.data.confirm_token ?? undefined)
        );
        return;
      }
      mutation.completeMutation("Column dropped", `Drop column ${colName}`, mode, res.data);
      if (mode === "apply") ctx.refresh();
    } finally {
      droppingCol = null;
    }
  }

  function dropColumn(colName: string) {
    mutation.openSchemaOperationChoice({
      title: `Drop column ${colName}`,
      message: `Dropping column "${colName}" can permanently remove stored data and dependent objects. Dependencies: ${columnDeps(colName).join(", ") || "none detected"}. Review generated SQL before applying or save it as a migration for review.`,
      danger: true,
      preview: () => dropColumnOperation(colName, "preview"),
      apply: () => dropColumnOperation(colName, "apply"),
      saveMigration: (label) => dropColumnOperation(colName, "migration", label),
    });
  }

  function closeTypePicker() {
    typePickerOpen = false;
  }
</script>

<svelte:window onclick={closeTypePicker} />

<div class="schema-section" id="schema-panel-columns">
  {#if ctx.loading && !details}
    <div class="schema-loading">
      <div class="schema-loading__spinner"></div>
      <p>Loading schema…</p>
    </div>
  {:else if !details}
    <div class="schema-empty">
      <p>No schema data. Click refresh to load.</p>
      <button class="btn btn--ghost" onclick={() => ctx.refresh()}>Refresh</button>
    </div>
  {:else}
    <div class="section-head">
      <div class="section-head__summary">
        <span class="section-head__title">Columns</span>
        <span class="section-head__count">{details.columns.length}</span>
      </div>
      {#if !ctx.isReadOnly}
        <div class="section-head__actions">
          {#if canManageSensitive}
            <button
              class="section-head__manage"
              type="button"
              onclick={openSensitiveModal}
              disabled={!sensitiveLoaded}
              title="Manage sensitive columns"
            >
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true"
                ><rect x="2" y="5" width="8" height="5" rx="0.9" stroke="currentColor" stroke-width="1.1" /><path
                  d="M3.7 5V3.5a2.3 2.3 0 0 1 4.6 0V5"
                  stroke="currentColor"
                  stroke-width="1.1"
                  stroke-linecap="round"
                /></svg
              >
              Sensitive columns
              {#if sensitiveLoaded && sensitiveSet.size > 0}
                <span class="section-head__manage-count">{sensitiveSet.size}</span>
              {/if}
            </button>
          {/if}
          <button class="section-head__add" type="button" onclick={openAddColumn} title="Add column">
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
    {#snippet columnForm(fieldPrefix: string, original: SchemaColumnDefinition | null)}
      <div class="col-form">
        <!-- Identity -->
        <div class="col-form__group">
          <div class="col-form__row col-form__row--split">
            <div class="col-field">
              <label class="col-field__label" for={`${fieldPrefix}-name`}>Column name</label>
              <input
                id={`${fieldPrefix}-name`}
                class="col-input mono"
                type="text"
                bind:value={colForm.name}
                placeholder="column_name"
              />
            </div>

            <div class="col-field">
              <span class="col-field__label" id={`${fieldPrefix}-type-label`}>Data type</span>
              <div class="type-picker">
                <button
                  type="button"
                  class="type-picker__trigger mono"
                  aria-haspopup="listbox"
                  aria-expanded={typePickerOpen}
                  aria-labelledby={`${fieldPrefix}-type-label`}
                  onclick={(e) => {
                    e.stopPropagation();
                    typePickerOpen = !typePickerOpen;
                  }}
                >
                  <span>{selectedTypeLabel(colForm.data_type)}</span>
                  <svg width="10" height="10" viewBox="0 0 10 10" fill="none" class="type-picker__chevron" class:rotated={typePickerOpen}
                    ><path d="M2.5 4l2.5 2.5 2.5-2.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" /></svg
                  >
                </button>
                {#if typePickerOpen}
                  <div
                    class="type-picker__panel"
                    role="presentation"
                    tabindex="-1"
                    onclick={(e) => e.stopPropagation()}
                    onkeydown={(e) => e.stopPropagation()}
                  >
                    <div class="type-picker__search">
                      <svg width="12" height="12" viewBox="0 0 12 12" fill="none"
                        ><circle cx="5.2" cy="5.2" r="3.7" stroke="currentColor" stroke-width="1.1" /><path
                          d="M8 8l2.3 2.3"
                          stroke="currentColor"
                          stroke-width="1.1"
                          stroke-linecap="round"
                        /></svg
                      >
                      <!-- svelte-ignore a11y_autofocus -->
                      <input
                        type="text"
                        class="type-picker__search-input"
                        placeholder="Search types…"
                        bind:value={typeSearch}
                        autofocus
                      />
                    </div>
                    <div class="type-picker__list">
                      {#each filteredColumnTypes as ct (ct.pg_type)}
                        <button
                          type="button"
                          class="type-picker__item"
                          class:type-picker__item--active={ct.pg_type === colForm.data_type}
                          role="option"
                          aria-selected={ct.pg_type === colForm.data_type}
                          onclick={() => selectDataType(ct.pg_type)}
                        >
                          <span class="mono">{ct.name}</span>
                          {#if ct.requires_extension}<span class="type-picker__ext">{ct.requires_extension}</span>{/if}
                        </button>
                      {:else}
                        <div class="type-picker__empty">No matching types</div>
                      {/each}
                    </div>
                  </div>
                {/if}
              </div>
            </div>

            {#if typeIsArrayCapable(colForm.data_type)}
              <div class="col-field col-field--narrow">
                <label class="col-field__label" for={`${fieldPrefix}-array-dims`}>Array dimensions</label>
                <input
                  id={`${fieldPrefix}-array-dims`}
                  class="col-input mono"
                  type="number"
                  min="0"
                  max="6"
                  bind:value={colForm.array_dimensions}
                  placeholder="0"
                />
              </div>
            {/if}
          </div>
        </div>

        <div class="col-form__divider"></div>

        <!-- Constraints -->
        <div class="col-form__group">
          <span class="col-form__group-label">Constraints</span>

          <div class="toggle-row">
            <div class="toggle-row__info">
              <p class="toggle-row__label">Not null</p>
              <p class="toggle-row__desc">Column must not assume the null value.</p>
            </div>
            <button
              type="button"
              class="toggle {!colForm.nullable ? 'toggle--on' : ''}"
              role="switch"
              aria-checked={!colForm.nullable}
              aria-label="Not null"
              onclick={() => (colForm.nullable = !colForm.nullable)}
            >
              <span class="toggle-thumb"></span>
            </button>
          </div>

          <div class="toggle-row">
            <div class="toggle-row__info">
              <p class="toggle-row__label">Primary key</p>
              <p class="toggle-row__desc">Uniquely identifies each row in this table.</p>
            </div>
            <button
              type="button"
              class="toggle {colForm.primary_key ? 'toggle--on' : ''}"
              role="switch"
              aria-checked={colForm.primary_key}
              aria-label="Primary key"
              disabled={!!original?.primary_key}
              onclick={() => (colForm.primary_key = !colForm.primary_key)}
            >
              <span class="toggle-thumb"></span>
            </button>
          </div>

          <div class="toggle-row">
            <div class="toggle-row__info">
              <p class="toggle-row__label">Unique</p>
              <p class="toggle-row__desc">Values in this column must not repeat across rows.</p>
            </div>
            <button
              type="button"
              class="toggle {colForm.unique ? 'toggle--on' : ''}"
              role="switch"
              aria-checked={colForm.unique}
              aria-label="Unique"
              onclick={() => (colForm.unique = !colForm.unique)}
            >
              <span class="toggle-thumb"></span>
            </button>
          </div>

          <div class="toggle-row toggle-row--stacked">
            <div class="toggle-row__info">
              <p class="toggle-row__label">Check constraint</p>
              <p class="toggle-row__desc">Reject rows where this simple condition is false.</p>
            </div>
            <button
              type="button"
              class="toggle {colForm.simple_check ? 'toggle--on' : ''}"
              role="switch"
              aria-checked={colForm.simple_check}
              aria-label="Check constraint"
              onclick={() => (colForm.simple_check = !colForm.simple_check)}
            >
              <span class="toggle-thumb"></span>
            </button>
          </div>
          {#if colForm.simple_check}
            <div class="col-form__row col-form__row--check">
              <select class="col-select mono" bind:value={colForm.check_operator} aria-label="Check operator">
                {#each [">", ">=", "<", "<=", "=", "!=", "IS NOT NULL", "IS NULL"] as op (op)}
                  <option value={op}>{op}</option>
                {/each}
              </select>
              <input class="col-input mono" type="text" bind:value={colForm.check_value} placeholder="Value" />
            </div>
          {/if}

          <div class="toggle-row toggle-row--stacked">
            <div class="toggle-row__info">
              <p class="toggle-row__label">Foreign key</p>
              <p class="toggle-row__desc">Reference a row in another table.</p>
            </div>
            <button
              type="button"
              class="toggle {colForm.foreign_key_table ? 'toggle--on' : ''}"
              role="switch"
              aria-checked={!!colForm.foreign_key_table}
              aria-label="Foreign key"
              onclick={() => {
                if (colForm.foreign_key_table) {
                  colForm.foreign_key_table = "";
                  colForm.foreign_key_column = "id";
                  colForm.foreign_key_schema = "";
                } else {
                  const schema = colForm.foreign_key_schema || ctx.schemaName;
                  colForm.foreign_key_table = (fkTableNamesBySchema[schema] ?? [])[0] ?? "";
                  if (colForm.foreign_key_table) loadFkColumns(colForm.foreign_key_table, schema);
                }
              }}
            >
              <span class="toggle-thumb"></span>
            </button>
          </div>
          {#if colForm.foreign_key_table}
            {@const fkSchema = colForm.foreign_key_schema || ctx.schemaName}
            <div class="col-form__row col-form__row--split">
              <div class="col-field">
                <label class="col-field__label" for={`${fieldPrefix}-fk-schema`}>Reference schema</label>
                <select
                  id={`${fieldPrefix}-fk-schema`}
                  class="col-select mono"
                  bind:value={colForm.foreign_key_schema}
                  onchange={() => {
                    colForm.foreign_key_table = "";
                    colForm.foreign_key_column = "id";
                    if (colForm.foreign_key_schema) loadFkTableNames(colForm.foreign_key_schema);
                  }}
                >
                  {#each fkSchemaNames as s (s)}
                    <option value={s}>{s}</option>
                  {/each}
                </select>
              </div>
              <div class="col-field">
                <label class="col-field__label" for={`${fieldPrefix}-fk-table`}>References table</label>
                <select
                  id={`${fieldPrefix}-fk-table`}
                  class="col-select mono"
                  bind:value={colForm.foreign_key_table}
                  disabled={fkTablesLoading}
                  onchange={() => loadFkColumns(colForm.foreign_key_table, fkSchema)}
                >
                  {#if fkTablesLoading}
                    <option>Loading…</option>
                  {/if}
                  {#each fkTableNamesBySchema[fkSchema] ?? [] as t (t)}
                    <option value={t}>{t}</option>
                  {/each}
                </select>
              </div>
              <div class="col-field">
                <label class="col-field__label" for={`${fieldPrefix}-fk-column`}>References column</label>
                {#if fkColumnsFor(colForm.foreign_key_table, fkSchema)}
                  <select id={`${fieldPrefix}-fk-column`} class="col-select mono" bind:value={colForm.foreign_key_column}>
                    {#each fkColumnsFor(colForm.foreign_key_table, fkSchema) ?? [] as c (c)}
                      <option value={c}>{c}</option>
                    {/each}
                  </select>
                {:else}
                  <select id={`${fieldPrefix}-fk-column`} class="col-select mono" disabled>
                    <option>{fkColumnsLoading ? "Loading…" : "id"}</option>
                  </select>
                {/if}
              </div>
            </div>
          {/if}
        </div>

        <div class="col-form__divider"></div>

        <!-- Default & metadata -->
        <div class="col-form__group">
          <div class="col-form__row col-form__row--split">
            <div class="col-field">
              <label class="col-field__label" for={`${fieldPrefix}-default`}>Default value</label>
              <input
                id={`${fieldPrefix}-default`}
                class="col-input mono"
                type="text"
                bind:value={colForm.default}
                placeholder="NULL"
              />
            </div>
            <div class="col-field">
              <label class="col-field__label" for={`${fieldPrefix}-comment`}>Comment</label>
              <input id={`${fieldPrefix}-comment`} class="col-input" type="text" bind:value={colForm.comment} placeholder="Optional description" />
            </div>
          </div>
        </div>

        {#if original && (columnDeps(original.name).length || colForm.name !== original.name || colForm.data_type !== original.data_type)}
          <div class="col-form__divider"></div>
          <div class="col-form__group">
            <span class="col-form__group-label">Dependencies before risky edits</span>
            <div class="dependency-box">
              {#if columnDeps(original.name).length}
                {#each columnDeps(original.name) as dep (dep)}
                  <span class="entity-tag">{dep}</span>
                {/each}
              {:else}
                <span>No dependencies detected for rename, drop, or type change.</span>
              {/if}
            </div>
          </div>
        {/if}
      </div>
    {/snippet}

    <div class="entity-list">
      {#each details.columns as col (col.name)}
        {@const isExpanded = expandedCol === col.name}
        {@const colFieldPrefix = fieldId("edit-column", col.name)}
        <div class="entity-row" class:entity-row--expanded={isExpanded}>
          <button class="entity-row__main" onclick={() => (isExpanded ? closeColEdit() : openColEdit(col))}>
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
            {#if col.primary_key}<span class="entity-tag entity-tag--pk">PK</span>{/if}
            {#if !col.nullable}<span class="entity-tag entity-tag--nn">NOT NULL</span>{/if}
            {#if col.default}<span class="entity-tag entity-tag--default">DEFAULT</span>{/if}
            {#if col.comment}<span class="entity-tag entity-tag--comment" title={col.comment}>note</span>{/if}
            {#if sensitiveSet.has(col.name)}<span class="entity-tag entity-tag--sensitive" title="Values are masked in reads, streams, and exports">SENSITIVE</span>{/if}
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
              {@render columnForm(colFieldPrefix, col)}
              <div class="editor-actions">
                <button class="btn btn--ghost btn--sm" onclick={closeColEdit}>Cancel</button>
                <button class="btn btn--ghost btn--sm" onclick={() => saveColumn("preview")} disabled={savingCol}
                  >Preview SQL</button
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
                <button class="btn btn--primary btn--sm" onclick={() => saveColumn("apply")} disabled={savingCol}>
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

    </div>
  {/if}
</div>

<AddColumnDrawer
  open={addColumnDrawerOpen}
  onclose={() => (addColumnDrawerOpen = false)}
  connId={ctx.connId}
  tableName={ctx.tableName}
  schemaName={ctx.schemaName}
  {columnTypes}
  {fkSchemaNames}
  {fkTableNamesBySchema}
  {fkColumnsFor}
  {fkColumnsLoading}
  onLoadFkTables={loadFkTableNames}
  onLoadFkColumns={loadFkColumns}
  onPreview={(form) => addColumnFromDrawer(form, "preview")}
  onApply={(form) => addColumnFromDrawer(form, "apply")}
  saving={addingColumnFromDrawer}
/>

{#if sensitiveModalOpen && details}
  <Modal title="Sensitive columns" onclose={closeSensitiveModal} size="md">
    {#snippet body()}
      <p class="sensitive-modal__intro">
        Masked columns hide their values in fetch, stream, and export responses for
        every viewer. The change applies immediately and doesn't require a migration.
      </p>
      <p class="sensitive-modal__scope mono">
        {ctx.schemaName}.{ctx.tableName}
      </p>
      {#if details.columns.length === 0}
        <p class="sensitive-modal__empty">This table has no columns.</p>
      {:else}
        <ul class="sensitive-modal__list">
          {#each details.columns as col (col.name)}
            {@const checked = sensitiveModalDraft.has(col.name)}
            <li class="sensitive-modal__item">
              <label class="sensitive-modal__row">
                <input
                  type="checkbox"
                  class="sensitive-modal__checkbox"
                  {checked}
                  disabled={sensitiveModalSaving}
                  onchange={() => toggleSensitiveDraft(col.name)}
                />
                <span class="sensitive-modal__name mono">{col.name}</span>
                <span class="sensitive-modal__type">{col.data_type}</span>
                {#if col.primary_key}<span class="entity-tag entity-tag--pk">PK</span>{/if}
              </label>
            </li>
          {/each}
        </ul>
      {/if}
    {/snippet}
    {#snippet footer()}
      <button class="btn btn--ghost" onclick={closeSensitiveModal} disabled={sensitiveModalSaving}>Cancel</button>
      <button
        class="btn btn--primary"
        onclick={saveSensitiveColumns}
        disabled={sensitiveModalSaving}
      >
        {sensitiveModalSaving ? "Saving…" : "Save"}
      </button>
    {/snippet}
  </Modal>
{/if}

{#if mutation.saveChangeRequest}
  {@const request = mutation.saveChangeRequest}
  <MigrationSaveChangeModal
    payload={request}
    fetchers={migrationSaveChangeFetchers}
    onSuccess={handleSaveChangeSuccess}
    onClose={mutation.closeSaveChangeRequest}
  />
{/if}

{#if mutation.schemaOperationChoice}
  {@const choice = mutation.schemaOperationChoice}
  <Modal title={choice.title} onclose={mutation.closeSchemaOperationChoice} danger={choice.danger}>
    {#snippet body()}
      <div class:schema-operation-warning={choice.danger} class="schema-operation-copy">
        {choice.message}
      </div>
      <div class="editor-field">
        <label class="editor-label" for="schema-operation-migration-label">Migration label</label>
        <input
          id="schema-operation-migration-label"
          class="editor-input"
          type="text"
          bind:value={choice.migrationLabel}
          placeholder="Optional migration label"
        />
      </div>
    {/snippet}
    {#snippet footer()}
      <button class="btn btn--ghost" onclick={mutation.closeSchemaOperationChoice}>Cancel</button>
      <button
        class="btn btn--ghost"
        onclick={() => mutation.runSchemaOperationChoice("preview")}
        disabled={mutation.schemaOperationChoiceBusy !== null}
      >
        {mutation.schemaOperationChoiceBusy === "preview" ? "Previewing…" : "Preview SQL"}
      </button>
      <button
        class="btn btn--ghost"
        onclick={() => mutation.runSchemaOperationChoice("migration")}
        disabled={mutation.schemaOperationChoiceBusy !== null}
      >
        {mutation.schemaOperationChoiceBusy === "migration" ? "Saving…" : "Save as migration"}
      </button>
      <button
        class={choice.danger ? "btn btn--danger" : "btn btn--primary"}
        onclick={() => mutation.runSchemaOperationChoice("apply")}
        disabled={mutation.schemaOperationChoiceBusy !== null}
      >
        {mutation.schemaOperationChoiceBusy === "apply" ? "Applying…" : "Apply now"}
      </button>
    {/snippet}
  </Modal>
{/if}

{#if mutation.sqlPreview}
  {@const preview = mutation.sqlPreview}
  <Modal title={`Operation result — ${mutation.sqlPreviewLabel}`} onclose={mutation.closeSqlPreview}>
    {#snippet body()}
      {#if preview.error}
        <div class="sql-preview-error">{preview.error}</div>
      {:else}
        {#each preview.sql as stmt (stmt)}
          <pre class="sql-preview-block">{stmt}</pre>
        {/each}
      {/if}
      {#if mutation.responseWarnings(preview).length}
        <div class="sql-preview-warn">
          <strong>Backend warnings / health checks:</strong>
          <ul class="operation-list">
            {#each mutation.responseWarnings(preview) as warning (warning)}
              <li>{warning}</li>
            {/each}
          </ul>
        </div>
      {/if}
      {#if preview.extensions_required?.length}
        <div class="sql-preview-warn">
          <strong>Extensions required:</strong>
          {preview.extensions_required.join(", ")}
        </div>
      {/if}
      {#if preview.requires_confirmation}
        <div class="sql-preview-warn">
          This operation requires confirmation before applying. The backend confirmation token will
          be sent with Apply now.
        </div>
      {/if}
      {#if preview.migration_id || preview.migration_version || preview.migration_label}
        <div class="sql-preview-info">
          <strong>Migration metadata:</strong>
          <ul class="operation-list">
            {#if preview.migration_id}<li>ID: <span class="mono">{preview.migration_id}</span></li>{/if}
            {#if preview.migration_version}<li>Version: <span class="mono">{preview.migration_version}</span></li>{/if}
            {#if preview.migration_label}<li>Label: {preview.migration_label}</li>{/if}
          </ul>
        </div>
      {/if}
      {#if mutation.canSaveMigration && !preview.error}
        <div class="editor-field">
          <label class="editor-label" for="sql-preview-migration-label">Migration label</label>
          <input
            id="sql-preview-migration-label"
            class="editor-input"
            type="text"
            bind:value={mutation.sqlPreviewMigrationLabel}
            placeholder="Optional migration label"
          />
        </div>
      {/if}
    {/snippet}
    {#snippet footer()}
      <button class="btn btn--ghost" onclick={mutation.closeSqlPreview}>Cancel</button>
      {#if mutation.canSaveMigration && !preview.error}
        <button
          class="btn btn--ghost"
          onclick={mutation.saveSqlPreviewAsMigration}
          disabled={mutation.savingSqlMigration || mutation.applyingSqlPreview}
        >
          {mutation.savingSqlMigration ? "Saving…" : "Save as migration"}
        </button>
      {/if}
      {#if mutation.canApplyPreview && !preview.error}
        <button
          class="btn btn--primary"
          onclick={mutation.applySqlPreview}
          disabled={mutation.applyingSqlPreview || mutation.savingSqlMigration}
        >
          {mutation.applyingSqlPreview ? "Applying…" : "Apply now"}
        </button>
      {/if}
    {/snippet}
  </Modal>
{/if}

<style>
  .mono {
    font-family: var(--font-mono);
  }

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

  .schema-section {
    border-bottom: 1px solid var(--border);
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
  .entity-tag--sensitive {
    background: var(--error-subtle);
    color: var(--error);
    border-color: var(--error-border);
  }

  .section-head__manage {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 8px;
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--text-secondary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 999px;
    cursor: pointer;
    font-family: var(--font-sans);
    transition: all 0.12s;
  }
  .section-head__manage:hover:not(:disabled) {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }
  .section-head__manage:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .section-head__manage-count {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 16px;
    padding: 0 4px;
    height: 14px;
    border-radius: 999px;
    background: var(--error-subtle);
    color: var(--error);
    font-size: 0.625rem;
    font-weight: 700;
  }

  .sensitive-modal__intro {
    margin: 0 0 0.75rem;
    font-size: 0.8125rem;
    color: var(--text-secondary);
    line-height: 1.5;
  }
  .sensitive-modal__scope {
    margin: 0 0 0.75rem;
    padding: 0.375rem 0.5rem;
    font-size: 0.75rem;
    color: var(--text-muted);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
  }
  .sensitive-modal__empty {
    margin: 0;
    font-size: 0.8125rem;
    color: var(--text-muted);
    font-style: italic;
  }
  .sensitive-modal__list {
    list-style: none;
    margin: 0;
    padding: 0;
    max-height: 360px;
    overflow-y: auto;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
  }
  .sensitive-modal__item + .sensitive-modal__item {
    border-top: 1px solid var(--border);
  }
  .sensitive-modal__row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.5rem 0.75rem;
    cursor: pointer;
    font-family: var(--font-sans);
    font-size: 0.8125rem;
  }
  .sensitive-modal__row:hover {
    background: var(--surface-subtle);
  }
  .sensitive-modal__checkbox {
    flex-shrink: 0;
    width: 14px;
    height: 14px;
    accent-color: var(--brand);
    cursor: pointer;
  }
  .sensitive-modal__name {
    font-weight: 600;
    color: var(--text-primary);
  }
  .sensitive-modal__type {
    flex: 1;
    color: var(--text-muted);
    font-family: var(--font-mono);
    font-size: 0.75rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .entity-editor {
    padding: 1rem 1.25rem 1.25rem;
    background: var(--surface-subtle);
    border-top: 1px solid var(--border);
  }

  .editor-field {
    display: flex;
    flex-direction: column;
    gap: 4px;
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
  .editor-input:focus {
    border-color: var(--brand);
  }
  .editor-input::placeholder {
    color: var(--text-muted);
    font-style: italic;
  }

  .editor-actions {
    display: flex;
    gap: 0.5rem;
    flex-wrap: wrap;
  }

  .dependency-box {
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

  /* ── Column form (new layout) ── */
  .col-form {
    display: flex;
    flex-direction: column;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    overflow: hidden;
    margin-bottom: 1rem;
  }

  .col-form__group {
    display: flex;
    flex-direction: column;
    gap: 0.625rem;
    padding: 0.875rem 1rem;
  }

  .col-form__group-label {
    font-size: 0.6875rem;
    font-weight: 700;
    color: var(--text-muted);
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .col-form__divider {
    height: 1px;
    background: var(--border);
  }

  .col-form__row {
    display: flex;
    gap: 0.75rem;
  }
  .col-form__row--split {
    flex-wrap: wrap;
  }
  .col-form__row--split > .col-field {
    flex: 1 1 200px;
    min-width: 160px;
  }
  .col-form__row--split > .col-field--narrow {
    flex: 0 1 140px;
  }
  .col-form__row--check {
    align-items: center;
  }
  .col-form__row--check .col-select {
    flex: 0 0 auto;
    width: auto;
  }
  .col-form__row--check .col-input {
    flex: 1;
  }

  .col-field {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .col-field__label {
    font-size: 0.6875rem;
    font-weight: 600;
    color: var(--text-muted);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }

  .col-input,
  .col-select {
    padding: 0.4375rem 0.625rem;
    font-family: var(--font-sans);
    font-size: 0.8125rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    outline: none;
    transition: border-color 0.15s, box-shadow 0.15s;
    width: 100%;
  }
  .col-input.mono,
  .col-select.mono {
    font-family: var(--font-mono);
  }
  .col-input:focus,
  .col-select:focus {
    border-color: var(--brand);
    box-shadow: 0 0 0 3px var(--focus-ring);
  }
  .col-input::placeholder {
    color: var(--text-muted);
    font-style: italic;
  }
  .col-select {
    cursor: pointer;
  }
  .col-select:disabled {
    cursor: not-allowed;
    opacity: 0.6;
  }

  /* Searchable data-type combobox */
  .type-picker {
    position: relative;
  }

  .type-picker__trigger {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    width: 100%;
    padding: 0.4375rem 0.625rem;
    font-size: 0.8125rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    cursor: pointer;
    transition: border-color 0.15s;
  }
  .type-picker__trigger:hover {
    border-color: var(--border-strong);
  }
  .type-picker__chevron {
    flex-shrink: 0;
    color: var(--text-muted);
    transition: transform 0.15s;
  }
  .type-picker__chevron.rotated {
    transform: rotate(180deg);
  }

  .type-picker__panel {
    position: absolute;
    top: calc(100% + 4px);
    left: 0;
    right: 0;
    z-index: 20;
    display: flex;
    flex-direction: column;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    box-shadow: var(--shadow-lg, 0 8px 24px rgba(0, 0, 0, 0.15));
    overflow: hidden;
  }

  .type-picker__search {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 0.5rem 0.625rem;
    border-bottom: 1px solid var(--border);
    color: var(--text-muted);
  }

  .type-picker__search-input {
    flex: 1;
    border: none;
    outline: none;
    background: none;
    font-size: 0.8125rem;
    color: var(--text-primary);
    font-family: var(--font-sans);
  }

  .type-picker__list {
    max-height: 200px;
    overflow-y: auto;
    padding: 4px;
  }

  .type-picker__item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    width: 100%;
    padding: 0.4375rem 0.5rem;
    font-size: 0.8125rem;
    color: var(--text-primary);
    background: none;
    border: none;
    border-radius: var(--radius-sm);
    cursor: pointer;
    text-align: left;
  }
  .type-picker__item:hover {
    background: var(--surface-subtle);
  }
  .type-picker__item--active {
    background: var(--brand-subtle);
    color: var(--brand);
  }

  .type-picker__ext {
    font-size: 0.6875rem;
    color: var(--text-muted);
    flex-shrink: 0;
  }

  .type-picker__empty {
    padding: 0.75rem;
    text-align: center;
    font-size: 0.8125rem;
    color: var(--text-muted);
  }

  /* Toggle rows (constraints) */
  .toggle-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.375rem 0;
  }
  .toggle-row--stacked {
    padding-bottom: 0.125rem;
  }

  .toggle-row__info {
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
  }

  .toggle-row__label {
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
  }

  .toggle-row__desc {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
  }

  .toggle {
    width: 36px;
    height: 20px;
    border-radius: 999px;
    background: var(--border);
    border: 1px solid var(--border);
    position: relative;
    cursor: pointer;
    transition: background 0.15s, border-color 0.15s;
    flex-shrink: 0;
  }
  .toggle--on {
    background: var(--brand);
    border-color: var(--brand);
  }
  .toggle:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .toggle-thumb {
    position: absolute;
    top: 2px;
    left: 2px;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: white;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.2);
    transition: transform 0.15s;
  }
  .toggle--on .toggle-thumb {
    transform: translateX(16px);
  }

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

  .sql-preview-block {
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    padding: 0.625rem 0.75rem;
    white-space: pre-wrap;
    word-break: break-word;
    margin: 0;
  }

  .sql-preview-error {
    color: var(--error);
    font-size: 0.8125rem;
  }

  .sql-preview-warn,
  .sql-preview-info {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    padding: 0.625rem 0.75rem;
  }

  .operation-list {
    margin: 0.375rem 0 0;
    padding-left: 1rem;
  }

  .schema-operation-copy {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    line-height: 1.5;
  }

  .schema-operation-warning {
    color: var(--warning);
  }
</style>
