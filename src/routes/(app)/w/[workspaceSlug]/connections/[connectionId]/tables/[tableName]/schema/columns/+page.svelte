<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/tables/[tableName]/schema/columns/+page.svelte -->
<script lang="ts">
  import { getContext } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { toast } from "$lib/stores/toast.svelte";
  import type { SchemaColumnDefinition, SchemaColumnTypeDefinition } from "$lib/api";
  import Modal from "$lib/components/ui/Modal.svelte";
  import { createSchemaMutationFlow, handleSchemaMutationFailure } from "$lib/stores/schema-mutation.svelte";
  import { columnDependencies, fieldId } from "../shared";
  import { SCHEMA_TABLE_CONTEXT_KEY, type SchemaTableContext } from "../context";

  const ctx = getContext<SchemaTableContext>(SCHEMA_TABLE_CONTEXT_KEY);

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });

  const mutation = createSchemaMutationFlow();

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
  let addingColumn = $state(false);
  let savingCol = $state(false);
  let droppingCol = $state<string | null>(null);
  let schemaInlineMigrationLabel = $state("");

  interface ColForm {
    name: string;
    data_type: string;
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
  }

  const defaultColForm = (): ColForm => ({
    name: "",
    data_type: "text",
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
  });
  let colForm = $state<ColForm>(defaultColForm());
  let editColOriginal = $state<SchemaColumnDefinition | null>(null);

  function openColEdit(col: SchemaColumnDefinition) {
    if (ctx.isReadOnly) return;
    expandedCol = col.name;
    addingColumn = false;
    editColOriginal = col;
    colForm = {
      name: col.name,
      data_type: col.data_type,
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
    };
    loadColumnTypes();
  }

  function openAddColumn() {
    if (ctx.isReadOnly) return;
    addingColumn = true;
    expandedCol = "__new__";
    editColOriginal = null;
    colForm = defaultColForm();
    loadColumnTypes();
  }

  function closeColEdit() {
    expandedCol = null;
    addingColumn = false;
    editColOriginal = null;
  }

  async function saveColumn(mode: "preview" | "apply" | "migration" = "apply", migrationLabel?: string | null) {
    if (!details) return;
    savingCol = true;
    try {
      if (addingColumn) {
        const res = await api.engine.schema.addColumn(ctx.connId, {
          table_name: ctx.tableName,
          column: {
            name: colForm.name,
            data_type: colForm.data_type,
            nullable: colForm.nullable,
            default: colForm.default || null,
            comment: colForm.comment || null,
            primary_key: colForm.primary_key || undefined,
          },
          ...mutation.mutationOptions(mode, migrationLabel),
        });
        if (!res.ok) {
          handleSchemaMutationFailure(api.engine.schema, res, () => saveColumn("migration", migrationLabel));
          return;
        }
        if (mode === "preview") {
          mutation.showSqlPreview(
            res.data,
            "Add column",
            () => saveColumn("apply"),
            (label) => saveColumn("migration", label)
          );
          return;
        }
        await saveColumnShortcuts(colForm.name, mode, migrationLabel, null);
        mutation.completeMutation("Column added", "Add column", mode, res.data);
        closeColEdit();
        if (mode === "apply") ctx.refresh();
      } else if (editColOriginal) {
        const res = await api.engine.schema.alterColumn(ctx.connId, {
          table_name: ctx.tableName,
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
          ...mutation.mutationOptions(mode, migrationLabel),
        });
        if (!res.ok) {
          handleSchemaMutationFailure(api.engine.schema, res, () => saveColumn("migration", migrationLabel));
          return;
        }
        if (mode === "preview") {
          mutation.showSqlPreview(
            res.data,
            "Alter column",
            () => saveColumn("apply"),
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
            { comment: colForm.comment || null, ...mutation.mutationOptions(mode, migrationLabel) }
          );
          if (!commentRes.ok) {
            toast.error("Column saved, comment failed", commentRes.error.error);
            return;
          }
        }
        await saveColumnShortcuts(editColOriginal.name, mode, migrationLabel);
        mutation.completeMutation("Column updated", "Alter column", mode, res.data);
        closeColEdit();
        if (mode === "apply") ctx.refresh();
      }
    } finally {
      savingCol = false;
    }
  }

  async function saveColumnShortcuts(
    columnName: string,
    mode: "preview" | "apply" | "migration",
    migrationLabel?: string | null,
    original: SchemaColumnDefinition | null = editColOriginal
  ) {
    // NOTE: there is no primary-key creation endpoint on SchemaApi/TablesApi today — marking a
    // column as primary key via this form is not yet wired to a real backend call. Surfacing this
    // honestly (rather than silently no-op or guessing an endpoint) until backend adds one.
    if (colForm.primary_key && !original?.primary_key) {
      toast.warning(
        "Primary key not set",
        "Primary key creation isn't supported by the backend API yet."
      );
    }
    if (colForm.unique) {
      await api.engine.schema.createUniqueConstraint(ctx.connId, {
        table: ctx.tableName,
        name: `${ctx.tableName}_${columnName}_key`,
        columns: [columnName],
        ...mutation.mutationOptions(mode, migrationLabel),
      });
    }
    if (colForm.simple_check) {
      await api.engine.schema.createCheckConstraint(ctx.connId, {
        table: ctx.tableName,
        name: `${ctx.tableName}_${columnName}_check`,
        expression: `${columnName} ${colForm.check_operator} ${colForm.check_value}`,
        ...mutation.mutationOptions(mode, migrationLabel),
      });
    }
    if (colForm.foreign_key_table) {
      await api.engine.schema.createForeignKey(ctx.connId, {
        table: ctx.tableName,
        name: `${ctx.tableName}_${columnName}_fkey`,
        columns: [columnName],
        ref_table: colForm.foreign_key_table,
        ref_columns: [colForm.foreign_key_column || "id"],
        ...mutation.mutationOptions(mode, migrationLabel),
      });
    }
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
</script>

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
                  <input id={`${colFieldPrefix}-name`} class="editor-input mono" type="text" bind:value={colForm.name} />
                </div>
                <div class="editor-field">
                  <label class="editor-label" for={`${colFieldPrefix}-data-type`}>Data type</label>
                  {#if columnTypes.length}
                    <select id={`${colFieldPrefix}-data-type`} class="editor-select" bind:value={colForm.data_type}>
                      {#each columnTypes as ct (ct.pg_type)}
                        <option value={ct.pg_type}
                          >{ct.name}{ct.requires_extension ? ` (${ct.requires_extension})` : ""}</option
                        >
                      {/each}
                    </select>
                  {:else}
                    <input id={`${colFieldPrefix}-data-type`} class="editor-input mono" type="text" bind:value={colForm.data_type} />
                  {/if}
                </div>
                <div class="editor-field">
                  <label class="editor-label" for={`${colFieldPrefix}-default`}>Default</label>
                  <input
                    id={`${colFieldPrefix}-default`}
                    class="editor-input mono"
                    type="text"
                    bind:value={colForm.default}
                    placeholder="NULL"
                  />
                </div>
                <div class="editor-field">
                  <label class="editor-label" for={`${colFieldPrefix}-comment`}>Comment</label>
                  <input id={`${colFieldPrefix}-comment`} class="editor-input" type="text" bind:value={colForm.comment} />
                </div>
                <div class="editor-field editor-field--check">
                  <label class="editor-check-label">
                    <input id={`${colFieldPrefix}-nullable`} type="checkbox" bind:checked={colForm.nullable} />
                    Nullable
                  </label>
                </div>
                {#if columnDeps(col.name).length || colForm.name !== col.name || colForm.data_type !== col.data_type}
                  <div class="editor-field editor-field--full">
                    <span class="editor-label">Dependencies before risky edits</span>
                    <div class="dependency-box">
                      {#if columnDeps(col.name).length}
                        {#each columnDeps(col.name) as dep (dep)}
                          <span class="entity-tag">{dep}</span>
                        {/each}
                      {:else}
                        <span>No dependencies detected for rename, drop, or type change.</span>
                      {/if}
                    </div>
                  </div>
                {/if}
                <div class="editor-field editor-field--full">
                  <span class="editor-label">Column shortcuts</span>
                  <div class="shortcut-grid">
                    <label class="editor-check-label">
                      <input type="checkbox" bind:checked={colForm.primary_key} disabled={col.primary_key} />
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
                      <input class="editor-input mono" type="text" bind:value={colForm.foreign_key_table} placeholder="users" />
                    </label>
                  </div>
                  {#if colForm.simple_check}
                    <div class="shortcut-grid">
                      <select class="editor-select" bind:value={colForm.check_operator} aria-label="Check operator">
                        {#each [">", ">=", "<", "<=", "=", "!=", "IS NOT NULL", "IS NULL"] as op (op)}
                          <option value={op}>{op}</option>
                        {/each}
                      </select>
                      <input class="editor-input mono" type="text" bind:value={colForm.check_value} placeholder="Value" />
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

      {#if expandedCol === "__new__" && addingColumn}
        {@const newColFieldPrefix = fieldId("new-column")}
        <div class="entity-add-form">
          <div class="entity-add-form__head">
            <span class="entity-add-form__title">New column</span>
            <button class="icon-btn" type="button" onclick={closeColEdit} aria-label="Close new column form" title="Close new column form">
              <svg width="13" height="13" viewBox="0 0 13 13" fill="none"
                ><path d="M2 2l9 9M11 2L2 11" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" /></svg
              >
            </button>
          </div>
          <div class="editor-grid">
            <div class="editor-field">
              <label class="editor-label" for={`${newColFieldPrefix}-name`}>Name</label>
              <input id={`${newColFieldPrefix}-name`} class="editor-input mono" type="text" bind:value={colForm.name} placeholder="column_name" />
            </div>
            <div class="editor-field">
              <label class="editor-label" for={`${newColFieldPrefix}-data-type`}>Data type</label>
              {#if columnTypes.length}
                <select id={`${newColFieldPrefix}-data-type`} class="editor-select" bind:value={colForm.data_type}>
                  {#each columnTypes as ct (ct.pg_type)}
                    <option value={ct.pg_type}>{ct.name}{ct.requires_extension ? ` (${ct.requires_extension})` : ""}</option>
                  {/each}
                </select>
              {:else}
                <input id={`${newColFieldPrefix}-data-type`} class="editor-input mono" type="text" bind:value={colForm.data_type} placeholder="text" />
              {/if}
            </div>
            <div class="editor-field">
              <label class="editor-label" for={`${newColFieldPrefix}-default`}>Default</label>
              <input id={`${newColFieldPrefix}-default`} class="editor-input mono" type="text" bind:value={colForm.default} placeholder="NULL" />
            </div>
            <div class="editor-field">
              <label class="editor-label" for={`${newColFieldPrefix}-comment`}>Comment</label>
              <input id={`${newColFieldPrefix}-comment`} class="editor-input" type="text" bind:value={colForm.comment} />
            </div>
            <div class="editor-field editor-field--check">
              <label class="editor-check-label">
                <input type="checkbox" bind:checked={colForm.nullable} />
                Nullable
              </label>
            </div>
            <div class="editor-field editor-field--full">
              <span class="editor-label">Column shortcuts</span>
              <div class="shortcut-grid">
                <label class="editor-check-label"><input type="checkbox" bind:checked={colForm.primary_key} /> Primary key</label>
                <label class="editor-check-label"><input type="checkbox" bind:checked={colForm.unique} /> Unique</label>
                <label class="editor-check-label"><input type="checkbox" bind:checked={colForm.simple_check} /> Simple check</label>
                <label class="editor-check-label"
                  >FK table <input class="editor-input mono" type="text" bind:value={colForm.foreign_key_table} placeholder="users" /></label
                >
                <label class="editor-check-label"
                  >FK column <input class="editor-input mono" type="text" bind:value={colForm.foreign_key_column} placeholder="id" /></label
                >
              </div>
              {#if colForm.simple_check}
                <div class="shortcut-grid">
                  <select class="editor-select" bind:value={colForm.check_operator} aria-label="Check operator">
                    {#each [">", ">=", "<", "<=", "=", "!=", "IS NOT NULL", "IS NULL"] as op (op)}
                      <option value={op}>{op}</option>
                    {/each}
                  </select>
                  <input class="editor-input mono" type="text" bind:value={colForm.check_value} placeholder="Value" />
                </div>
              {/if}
            </div>
          </div>
          <div class="editor-actions">
            <button class="btn btn--ghost btn--sm" onclick={closeColEdit}>Cancel</button>
            <button class="btn btn--ghost btn--sm" onclick={() => saveColumn("preview")} disabled={savingCol}>Preview SQL</button>
            <input
              class="editor-input editor-input--migration-label"
              type="text"
              bind:value={schemaInlineMigrationLabel}
              placeholder="Migration label"
              aria-label="Migration label"
            />
            <button class="btn btn--ghost btn--sm" onclick={() => saveColumn("migration", schemaInlineMigrationLabel)} disabled={savingCol}
              >Save as migration</button
            >
            <button class="btn btn--primary btn--sm" onclick={() => saveColumn("apply")} disabled={savingCol}>
              {savingCol ? "Applying…" : "Apply now"}
            </button>
          </div>
        </div>
      {/if}
    </div>
  {/if}
</div>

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

  .shortcut-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
    gap: 0.5rem;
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
