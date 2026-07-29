<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/tables/[tableName]/schema/settings/+page.svelte -->
<script lang="ts">
  import { getContext } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { toast } from "$lib/stores/toast.svelte";
  import Modal from "$lib/components/ui/Modal.svelte";
  import {
    createSchemaMutationFlow,
    handleSchemaMutationFailure,
  } from "$lib/stores/schema-mutation.svelte";
  import SchemaSaveMigrationHost from "$lib/components/migrations/SchemaSaveMigrationHost.svelte";
  import { SCHEMA_TABLE_CONTEXT_KEY, type SchemaTableContext } from "../context";

  const ctx = getContext<SchemaTableContext>(SCHEMA_TABLE_CONTEXT_KEY);

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });

  const mutation = createSchemaMutationFlow();

  let schemaInlineMigrationLabel = $state("");

  async function exportTableSchema() {
    const res = await api.engine.schema.exportTable(ctx.connId, ctx.tableName, {
      schema_name: ctx.schemaName,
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
    link.download = `${ctx.tableName}.schema.sql`;
    link.click();
    URL.revokeObjectURL(url);
  }

  // SchemaTableDetail doesn't return the current comment (no getter for it), so this starts blank.
  let tableComment = $state("");
  let savingComment = $state(false);

  async function saveTableComment(
    mode: "preview" | "apply" | "migration" = "apply",
    migrationLabel?: string | null
  ) {
    savingComment = true;
    try {
      const res = await api.engine.schema.commentTable(ctx.connId, ctx.tableName, {
        comment: tableComment || null,
        schema_name: ctx.schemaName,
        ...mutation.mutationOptions(mode, migrationLabel),
      });
      if (!res.ok) {
        handleSchemaMutationFailure(api.engine.schema, res, () =>
          saveTableComment("migration", migrationLabel)
        );
        return;
      }
      if (mode === "preview") {
        mutation.showSqlPreview(
          res.data,
          "Update table comment",
          () => saveTableComment("apply"),
          (label) => saveTableComment("migration", label)
        );
        return;
      }
      mutation.completeMutation("Comment saved", "Update table comment", mode, res.data);
      if (mode === "apply") ctx.refresh();
    } finally {
      savingComment = false;
    }
  }

  let renamingTable = $state(false);
  let newTableName = $state("");
  let savingRename = $state(false);

  async function renameTable(
    mode: "preview" | "apply" | "migration" = "apply",
    migrationLabel?: string | null
  ) {
    if (!newTableName.trim()) return;
    savingRename = true;
    try {
      const targetName = newTableName.trim();
      const res = await api.engine.schema.renameTable(ctx.connId, ctx.tableName, {
        new_name: targetName,
        schema_name: ctx.schemaName,
        ...mutation.mutationOptions(mode, migrationLabel),
      });
      if (!res.ok) {
        handleSchemaMutationFailure(api.engine.schema, res, () =>
          renameTable("migration", migrationLabel)
        );
        return;
      }
      if (mode === "preview") {
        mutation.showSqlPreview(
          res.data,
          "Rename table",
          () => renameTable("apply"),
          (label) => renameTable("migration", label)
        );
        return;
      }
      mutation.completeMutation("Table renamed", "Rename table", mode, res.data);
      renamingTable = false;
      if (mode === "apply") {
        window.location.href = `/w/${ctx.slug}/connections/${ctx.connId}/tables/${targetName}?schema=${encodeURIComponent(ctx.schemaName)}`;
      }
    } finally {
      savingRename = false;
    }
  }

  let droppingTable = $state(false);

  async function dropTableOperation(
    mode: "preview" | "apply" | "migration" = "apply",
    migrationLabel?: string | null,
    confirmTokenValue?: string | null
  ) {
    droppingTable = true;
    try {
      const res = await api.engine.schema.dropTable(ctx.connId, ctx.tableName, {
        schema_name: ctx.schemaName,
        confirmed: mode === "apply" && !!confirmTokenValue ? true : undefined,
        confirm_token: confirmTokenValue ?? undefined,
        ...mutation.mutationOptions(mode, migrationLabel),
      });
      if (!res.ok) {
        handleSchemaMutationFailure(api.engine.schema, res, () =>
          dropTableOperation("migration", migrationLabel, confirmTokenValue)
        );
        return;
      }
      if (mode === "preview" || res.data.requires_confirmation) {
        mutation.showSqlPreview(
          res.data,
          `DROP TABLE ${ctx.tableName}`,
          () => dropTableOperation("apply", null, res.data.confirm_token ?? undefined),
          (label) => dropTableOperation("migration", label, res.data.confirm_token ?? undefined)
        );
        return;
      }
      if (mode === "migration") {
        mutation.completeMutation("Migration saved", `DROP TABLE ${ctx.tableName}`, mode, res.data);
        return;
      }
      window.location.href = `/w/${ctx.slug}/connections/${ctx.connId}/tables?schema=${encodeURIComponent(ctx.schemaName)}`;
    } finally {
      droppingTable = false;
    }
  }

  function dropTable() {
    mutation.openSchemaOperationChoice({
      title: `Drop table ${ctx.tableName}`,
      message: `Dropping table "${ctx.tableName}" permanently deletes the table and all of its data. Review generated SQL before applying or save it as a migration for review.`,
      danger: true,
      preview: () => dropTableOperation("preview"),
      apply: () => dropTableOperation("apply"),
      saveMigration: (label) => dropTableOperation("migration", label),
    });
  }
</script>

<div class="schema-section schema-section--settings" id="schema-panel-settings">
  <div class="section-head section-head--static">
    <span class="section-head__title">Settings</span>
    <button class="btn btn--ghost btn--sm" type="button" onclick={exportTableSchema}
      >Export table schema</button
    >
  </div>
  <div class="settings-body">
    <div class="settings-row">
      <div class="settings-row__label">
        <span class="settings-row__title">Table comment</span>
        <span class="settings-row__desc">A description shown in schema tools and AI context</span>
      </div>
      <div class="settings-row__control">
        <input
          class="editor-input"
          type="text"
          bind:value={tableComment}
          placeholder="Describe this table…"
          disabled={ctx.isReadOnly}
        />
        {#if !ctx.isReadOnly}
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

    {#if !ctx.isReadOnly}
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
              placeholder={ctx.tableName}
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
                newTableName = ctx.tableName;
              }}
            >
              Rename table
            </button>
          {/if}
        </div>
      </div>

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
            <button class="btn btn--danger btn--sm" onclick={dropTable} disabled={droppingTable}>
              {droppingTable ? "Dropping…" : "Drop table"}
            </button>
          </div>
        </div>
      </div>
    {/if}
  </div>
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
  }

  .section-head__title {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text-primary);
  }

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
  .editor-input:disabled {
    opacity: 0.6;
    cursor: not-allowed;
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
