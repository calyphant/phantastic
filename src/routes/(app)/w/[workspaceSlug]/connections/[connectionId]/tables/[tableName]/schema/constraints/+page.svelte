<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/tables/[tableName]/schema/constraints/+page.svelte -->
<script lang="ts">
  import { getContext } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { toast } from "$lib/stores/toast.svelte";
  import type { SchemaConstraintDetail } from "$lib/api";
  import Modal from "$lib/components/ui/Modal.svelte";
  import {
    createSchemaMutationFlow,
    handleSchemaMutationFailure,
  } from "$lib/stores/schema-mutation.svelte";
  import SchemaSaveMigrationHost from "$lib/components/migrations/SchemaSaveMigrationHost.svelte";
  import { fieldId } from "../shared";
  import { SCHEMA_TABLE_CONTEXT_KEY, type SchemaTableContext } from "../context";

  const ctx = getContext<SchemaTableContext>(SCHEMA_TABLE_CONTEXT_KEY);

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });

  const mutation = createSchemaMutationFlow();

  const details = $derived(ctx.details);
  const primaryKeyColumns = $derived(
    (details?.columns ?? []).filter((c) => c.primary_key).map((c) => c.name)
  );
  const uniqueConstraints = $derived(details?.unique_constraints ?? []);
  const checkConstraints = $derived(details?.check_constraints ?? []);
  const foreignKeys = $derived(details?.foreign_keys ?? []);

  // Dedicated constraints endpoint — previously-unused capability. Additive detail (type/definition)
  // alongside the per-kind breakdown above, which stays sourced from schema.table()'s embedded arrays
  // since that's what backs the grouped PK/unique/check display.
  let constraintDetails = $state<SchemaConstraintDetail[]>([]);
  let constraintDetailsLoading = $state(false);

  async function loadConstraintDetails() {
    if (!ctx.connId || !ctx.tableName) return;
    constraintDetailsLoading = true;
    try {
      const res = await api.engine.schema.constraints(ctx.connId, {
        table_name: ctx.tableName,
        schema_name: ctx.schemaName,
      });
      if (res.ok) {
        constraintDetails = res.data.constraints;
      } else {
        toast.error("Failed to load constraint detail", res.error.error);
      }
    } finally {
      constraintDetailsLoading = false;
    }
  }

  $effect(() => {
    if (ctx.connId && ctx.tableName) {
      void ctx.schemaName;
      loadConstraintDetails();
    }
  });

  // dropConstraint needs the constraint's real name, not its columns — the dedicated
  // constraints endpoint is the only source that carries it.
  const primaryKeyConstraintName = $derived(
    constraintDetails.find((c) => /primary/i.test(c.type))?.name ?? null
  );

  function splitColumns(value: string): string[] {
    return value
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }

  let addingConstraint = $state<"primary_key" | "unique" | "check" | null>(null);
  let savingConstraint = $state(false);
  let schemaInlineMigrationLabel = $state("");

  interface ConstraintForm {
    name: string;
    columns: string;
    operator: string;
    value: string;
    column: string;
  }

  const defaultConstraintForm = (): ConstraintForm => ({
    name: "",
    columns: "",
    operator: ">",
    value: "",
    column: "",
  });
  let constraintForm = $state<ConstraintForm>(defaultConstraintForm());

  function openAddConstraint(type: "primary_key" | "unique" | "check") {
    if (ctx.isReadOnly) return;
    addingConstraint = type;
  }

  function closeAddConstraint() {
    addingConstraint = null;
    constraintForm = defaultConstraintForm();
  }

  async function saveConstraint(
    mode: "preview" | "apply" | "migration" = "apply",
    migrationLabel?: string | null
  ) {
    savingConstraint = true;
    try {
      let res;
      if (addingConstraint === "primary_key") {
        res = await api.engine.schema.createPrimaryKey(ctx.connId, {
          table: ctx.tableName,
          schema_name: ctx.schemaName,
          name: constraintForm.name,
          columns: splitColumns(constraintForm.columns),
          ...mutation.mutationOptions(mode, migrationLabel),
        });
      } else if (addingConstraint === "unique") {
        res = await api.engine.schema.createUniqueConstraint(ctx.connId, {
          table: ctx.tableName,
          schema_name: ctx.schemaName,
          name: constraintForm.name,
          columns: splitColumns(constraintForm.columns),
          ...mutation.mutationOptions(mode, migrationLabel),
        });
      } else {
        res = await api.engine.schema.createCheckConstraint(ctx.connId, {
          table: ctx.tableName,
          schema_name: ctx.schemaName,
          name: constraintForm.name,
          expression: `${constraintForm.column} ${constraintForm.operator} ${constraintForm.value}`,
          ...mutation.mutationOptions(mode, migrationLabel),
        });
      }
      if (!res.ok) {
        handleSchemaMutationFailure(api.engine.schema, res, () =>
          saveConstraint("migration", migrationLabel)
        );
        return;
      }
      if (mode === "preview") {
        mutation.showSqlPreview(
          res.data,
          `Add ${addingConstraint} constraint`,
          () => saveConstraint("apply"),
          (label) => saveConstraint("migration", label)
        );
        return;
      }
      mutation.completeMutation(
        "Constraint added",
        `Add ${addingConstraint} constraint`,
        mode,
        res.data
      );
      closeAddConstraint();
      if (mode === "apply") {
        ctx.refresh();
        loadConstraintDetails();
      }
    } finally {
      savingConstraint = false;
    }
  }

  async function dropConstraintOperation(
    name: string,
    mode: "preview" | "apply" | "migration" = "apply",
    migrationLabel?: string | null,
    confirmTokenValue?: string | null
  ) {
    const res = await api.engine.schema.dropConstraint(ctx.connId, name, {
      table_name: ctx.tableName,
      schema_name: ctx.schemaName,
      confirmed: mode === "apply" && !!confirmTokenValue ? true : undefined,
      confirm_token: confirmTokenValue ?? undefined,
      ...mutation.mutationOptions(mode, migrationLabel),
    });
    if (!res.ok) {
      handleSchemaMutationFailure(api.engine.schema, res, () =>
        dropConstraintOperation(name, "migration", migrationLabel, confirmTokenValue)
      );
      return;
    }
    if (mode === "preview" || res.data.requires_confirmation) {
      mutation.showSqlPreview(
        res.data,
        `Drop constraint ${name}`,
        () => dropConstraintOperation(name, "apply", null, res.data.confirm_token ?? undefined),
        (label) =>
          dropConstraintOperation(name, "migration", label, res.data.confirm_token ?? undefined)
      );
      return;
    }
    mutation.completeMutation("Constraint dropped", `Drop constraint ${name}`, mode, res.data);
    if (mode === "apply") {
      ctx.refresh();
      loadConstraintDetails();
    }
  }

  function dropConstraint(name: string) {
    mutation.openSchemaOperationChoice({
      title: `Drop constraint ${name}`,
      message: `Dropping constraint "${name}" can reduce data correctness guarantees. Review generated SQL before applying or save it as a migration for review.`,
      danger: true,
      preview: () => dropConstraintOperation(name, "preview"),
      apply: () => dropConstraintOperation(name, "apply"),
      saveMigration: (label) => dropConstraintOperation(name, "migration", label),
    });
  }
</script>

<div class="schema-section" id="schema-panel-constraints">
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
        <span class="section-head__title">Constraints</span>
        <span class="section-head__count"
          >{uniqueConstraints.length +
            checkConstraints.length +
            foreignKeys.length +
            (primaryKeyColumns.length ? 1 : 0)}</span
        >
      </div>
      {#if !ctx.isReadOnly}
        <div class="section-head__actions">
          <button
            class="section-head__add"
            type="button"
            disabled={primaryKeyColumns.length > 0}
            title={primaryKeyColumns.length > 0
              ? "This table already has a primary key"
              : "Add primary key"}
            onclick={() => openAddConstraint("primary_key")}>+ Primary key</button
          >
          <button
            class="section-head__add"
            type="button"
            onclick={() => openAddConstraint("unique")}>+ Unique</button
          >
          <button class="section-head__add" type="button" onclick={() => openAddConstraint("check")}
            >+ Check</button
          >
        </div>
      {/if}
    </div>

    {#if primaryKeyColumns.length}
      <div class="entity-row">
        <div class="entity-row__main entity-row__main--static">
          <span class="entity-tag entity-tag--pk">PK</span>
          <span class="entity-row__name mono">{primaryKeyColumns.join(", ")}</span>
          <span class="entity-row__type">PRIMARY KEY</span>
          {#if !ctx.isReadOnly && primaryKeyConstraintName}
            <button
              class="entity-row__drop"
              onclick={() => primaryKeyConstraintName && dropConstraint(primaryKeyConstraintName)}
              title="Drop primary key"
            >
              Drop
            </button>
          {/if}
        </div>
      </div>
    {:else}
      <div class="pk-notice">No primary key defined for this table.</div>
    {/if}

    <div class="entity-list">
      {#each uniqueConstraints as uc (uc.name)}
        <div class="entity-row">
          <div class="entity-row__main">
            <span class="entity-tag entity-tag--unique">UNIQUE</span>
            <span class="entity-row__name mono">{uc.name}</span>
            <span class="entity-row__type mono">{uc.columns.join(", ")}</span>
            {#if !ctx.isReadOnly}
              <button
                class="btn btn--ghost btn--sm"
                disabled
                title="Backend edit support not advertised">Edit when supported</button
              >
              <button class="entity-row__drop" onclick={() => dropConstraint(uc.name)} title="Drop"
                >Drop</button
              >
            {/if}
          </div>
        </div>
      {/each}
      {#each checkConstraints as cc (cc.name)}
        <div class="entity-row">
          <div class="entity-row__main">
            <span class="entity-tag entity-tag--check">CHECK</span>
            <span class="entity-row__name mono">{cc.name}</span>
            <span class="entity-row__type mono">{cc.expression}</span>
            {#if !ctx.isReadOnly}
              <button
                class="btn btn--ghost btn--sm"
                disabled
                title="Backend edit support not advertised">Edit when supported</button
              >
              <button class="entity-row__drop" onclick={() => dropConstraint(cc.name)} title="Drop"
                >Drop</button
              >
            {/if}
          </div>
        </div>
      {/each}
      {#each foreignKeys as fk (fk.name)}
        <div class="entity-row">
          <div class="entity-row__main">
            <span class="entity-tag">FK</span>
            <span class="entity-row__name mono">{fk.name}</span>
            <span class="entity-row__type mono"
              >{fk.columns.join(", ")} → {fk.ref_schema ??
                "public"}.{fk.ref_table}({fk.ref_columns.join(", ")})</span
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
                <label class="editor-label" for={`${constraintFieldPrefix}-column`}>Column</label>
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
                  <label class="editor-label" for={`${constraintFieldPrefix}-value`}>Value</label>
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
            <button class="btn btn--ghost btn--sm" onclick={closeAddConstraint}>Cancel</button>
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

      {#if !uniqueConstraints.length && !checkConstraints.length && !addingConstraint}
        <div class="empty-section">No constraints defined</div>
      {/if}
    </div>

    <div class="constraint-detail-panel">
      <span class="constraint-detail-panel__title">Backend constraint detail</span>
      {#if constraintDetailsLoading}
        <span class="constraint-detail-panel__meta">Loading…</span>
      {:else if constraintDetails.length}
        {#each constraintDetails as cd (cd.name)}
          <div class="constraint-detail-row">
            <span class="entity-tag">{cd.type}</span>
            <span class="mono">{cd.name}</span>
            {#if cd.definition}<span class="constraint-detail-row__def mono">{cd.definition}</span
              >{/if}
          </div>
        {/each}
      {:else}
        <span class="constraint-detail-panel__meta"
          >No additional detail returned by the backend for this table.</span
        >
      {/if}
    </div>
  {/if}
</div>

<SchemaSaveMigrationHost
  {mutation}
  api={api.engine.migrations}
  workspaceSlug={ctx.slug}
  connectionId={ctx.connId}
  token={readAccessToken()}
  onCreated={ctx.refresh}
/>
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
  <Modal
    title={`Operation result — ${mutation.sqlPreviewLabel}`}
    onclose={mutation.closeSqlPreview}
  >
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
            {#if preview.migration_id}<li>
                ID: <span class="mono">{preview.migration_id}</span>
              </li>{/if}
            {#if preview.migration_version}<li>
                Version: <span class="mono">{preview.migration_version}</span>
              </li>{/if}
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
  .section-head__add:hover:not(:disabled) {
    background: color-mix(in oklab, var(--brand) 15%, transparent);
  }
  .section-head__add:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .pk-notice {
    margin: 0 1.25rem;
    padding: 0.625rem 0.75rem;
    font-size: 0.75rem;
    color: var(--text-muted);
    background: var(--surface-subtle);
    border: 1px dashed var(--border);
    border-radius: var(--radius-md);
  }

  .entity-list {
    display: flex;
    flex-direction: column;
  }

  .entity-row {
    border-top: 1px solid var(--border);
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
  }
  .entity-row__main--static {
    cursor: default;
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
    flex-shrink: 0;
    margin-left: auto;
  }
  .entity-row__drop:hover {
    color: var(--error);
    background: var(--error-subtle);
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

  .constraint-detail-panel {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    margin: 0.75rem 1.25rem 1.25rem;
    padding: 0.75rem 0.875rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface-subtle);
  }

  .constraint-detail-panel__title {
    font-size: 0.6875rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--text-muted);
  }

  .constraint-detail-panel__meta {
    font-size: 0.75rem;
    color: var(--text-muted);
  }

  .constraint-detail-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.8125rem;
  }

  .constraint-detail-row__def {
    color: var(--text-muted);
    font-size: 0.75rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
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
  .btn--danger {
    background: var(--error);
    color: #fff;
    border-color: var(--error);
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
