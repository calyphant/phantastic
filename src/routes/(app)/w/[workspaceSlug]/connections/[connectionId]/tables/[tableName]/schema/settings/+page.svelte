<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/tables/[tableName]/schema/settings/+page.svelte -->
<script lang="ts">
  import { getContext } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import type { ApiFailure, SchemaSqlPreviewResponse } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { toast } from "$lib/stores/toast.svelte";
  import Modal from "$lib/components/ui/Modal.svelte";
  import { createSchemaMutationFlow, handleSchemaMutationFailure } from "$lib/stores/schema-mutation.svelte";
  import MigrationSaveChangeModal from "$lib/components/migrations/MigrationSaveChangeModal.svelte";
  import { buildSchemaSaveChangePayload } from "$lib/stores/migrations/schema-save-change-payload";
  import type {
    MigrationSaveChangePayload,
    MigrationSaveRefreshTarget,
    SaveChangeFetchers,
  } from "$lib/stores/migrations/save-change-state.svelte";
  import type { MigrationRecoveryKey } from "$lib/stores/migrations/failure-recovery";
  import { SCHEMA_TABLE_CONTEXT_KEY, type SchemaTableContext } from "../context";

  const ctx = getContext<SchemaTableContext>(SCHEMA_TABLE_CONTEXT_KEY);

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });

  const mutation = createSchemaMutationFlow();

  // Table settings routes rename / comment / drop through
  // `MigrationSaveChangeModal` (surface map § 4.5). These fetchers hand the
  // shared modal a direct wire to the migrations API — the legacy schema
  // `apply_mode: "pending"` path is gone from this page. `classifyFailure`
  // returns `MigrationFailureType`, which is a subset of the modal's
  // `MigrationRecoveryKey | "not_found"` union — the state module maps
  // `not_found` onto `migration_not_found` itself.
  const migrationSaveChangeFetchers: SaveChangeFetchers = {
    validate: (connectionId, body, signal) =>
      api.engine.migrations.validate(connectionId, body, undefined, signal),
    create: (connectionId, body, signal) =>
      api.engine.migrations.create(connectionId, body, undefined, signal),
    classifyFailure: (failure: ApiFailure) =>
      api.engine.migrations.classifyFailure(failure) as MigrationRecoveryKey | "not_found",
  };

  // Refresh targets § 4.5 mandates for the table-settings caller. Timeline
  // lives on a sibling page; `event-refresh-dispatcher` picks up
  // `migration_created` there. Locally we only need to refetch the table
  // detail so the header/state pill and pending banner see the new migration.
  const TABLE_SETTINGS_REFRESH: readonly MigrationSaveRefreshTarget[] = [
    "table_schema",
    "table_overview",
    "timeline",
  ];

  function buildTableSettingsSaveChange(
    preview: SchemaSqlPreviewResponse,
    title: string,
    changeSummary: string,
  ): MigrationSaveChangePayload {
    return buildSchemaSaveChangePayload(preview, {
      source: "table_settings",
      workspaceSlug: ctx.slug,
      connectionId: ctx.connId,
      tableName: ctx.tableName,
      title,
      changeSummary,
      callerRefresh: [...TABLE_SETTINGS_REFRESH],
    });
  }

  function handleSaveChangeSuccess() {
    // `table_schema` + `table_overview` targets — the layout's schema fetch
    // covers both. `timeline` refreshes on the timeline page via the
    // event-refresh-dispatcher; we do not open it here.
    ctx.refresh();
    mutation.closeSaveChangeRequest();
    toast.success("Migration saved");
  }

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

  async function saveTableComment(mode: "preview" | "apply" = "apply") {
    savingComment = true;
    try {
      const res = await api.engine.schema.commentTable(ctx.connId, ctx.tableName, {
        comment: tableComment || null,
        schema_name: ctx.schemaName,
        ...mutation.mutationOptions(mode),
      });
      if (!res.ok) {
        // MIGRATION_REGISTRATION_REQUIRED on apply → re-run as preview so the
        // user reaches the save-change modal (§ 4.5) instead of the removed
        // `apply_mode: "pending"` route.
        handleSchemaMutationFailure(api.engine.schema, res, () => saveTableCommentAsMigration());
        return;
      }
      if (mode === "preview") {
        mutation.showSqlPreview(
          res.data,
          "Update table comment",
          () => saveTableComment("apply"),
          null,
          {
            saveChangeBuilder: () =>
              buildTableSettingsSaveChange(
                res.data,
                "Update table comment",
                `${ctx.schemaName}.${ctx.tableName} comment`,
              ),
          },
        );
        return;
      }
      mutation.completeMutation("Comment saved", "Update table comment", mode, res.data);
      if (mode === "apply") ctx.refresh();
    } finally {
      savingComment = false;
    }
  }

  async function saveTableCommentAsMigration() {
    savingComment = true;
    try {
      const res = await api.engine.schema.commentTable(ctx.connId, ctx.tableName, {
        comment: tableComment || null,
        schema_name: ctx.schemaName,
        ...mutation.mutationOptions("preview"),
      });
      if (!res.ok) {
        toast.error("Failed to prepare migration", res.error.error);
        return;
      }
      mutation.openSaveChangeRequest(
        buildTableSettingsSaveChange(
          res.data,
          "Update table comment",
          `${ctx.schemaName}.${ctx.tableName} comment`,
        ),
      );
    } finally {
      savingComment = false;
    }
  }

  let renamingTable = $state(false);
  let newTableName = $state("");
  let savingRename = $state(false);

  async function renameTable(mode: "preview" | "apply" = "apply") {
    if (!newTableName.trim()) return;
    savingRename = true;
    try {
      const targetName = newTableName.trim();
      const res = await api.engine.schema.renameTable(ctx.connId, ctx.tableName, {
        new_name: targetName,
        schema_name: ctx.schemaName,
        ...mutation.mutationOptions(mode),
      });
      if (!res.ok) {
        handleSchemaMutationFailure(api.engine.schema, res, () => renameTableAsMigration());
        return;
      }
      if (mode === "preview") {
        mutation.showSqlPreview(
          res.data,
          "Rename table",
          () => renameTable("apply"),
          null,
          {
            saveChangeBuilder: () =>
              buildTableSettingsSaveChange(
                res.data,
                "Rename table",
                `${ctx.schemaName}.${ctx.tableName} → ${targetName}`,
              ),
          },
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

  async function renameTableAsMigration() {
    const targetName = newTableName.trim();
    if (!targetName) return;
    savingRename = true;
    try {
      const res = await api.engine.schema.renameTable(ctx.connId, ctx.tableName, {
        new_name: targetName,
        schema_name: ctx.schemaName,
        ...mutation.mutationOptions("preview"),
      });
      if (!res.ok) {
        toast.error("Failed to prepare migration", res.error.error);
        return;
      }
      mutation.openSaveChangeRequest(
        buildTableSettingsSaveChange(
          res.data,
          "Rename table",
          `${ctx.schemaName}.${ctx.tableName} → ${targetName}`,
        ),
      );
    } finally {
      savingRename = false;
    }
  }

  let droppingTable = $state(false);

  async function dropTableOperation(
    mode: "preview" | "apply" = "apply",
    confirmTokenValue?: string | null,
  ) {
    droppingTable = true;
    try {
      const res = await api.engine.schema.dropTable(ctx.connId, ctx.tableName, {
        schema_name: ctx.schemaName,
        confirmed: mode === "apply" && !!confirmTokenValue ? true : undefined,
        confirm_token: confirmTokenValue ?? undefined,
        ...mutation.mutationOptions(mode),
      });
      if (!res.ok) {
        handleSchemaMutationFailure(api.engine.schema, res, () =>
          dropTableAsMigration(confirmTokenValue),
        );
        return;
      }
      if (mode === "preview" || res.data.requires_confirmation) {
        mutation.showSqlPreview(
          res.data,
          `DROP TABLE ${ctx.tableName}`,
          () => dropTableOperation("apply", res.data.confirm_token ?? undefined),
          null,
          {
            saveChangeBuilder: () =>
              buildTableSettingsSaveChange(
                res.data,
                `Drop table ${ctx.tableName}`,
                `Drop ${ctx.schemaName}.${ctx.tableName}`,
              ),
          },
        );
        return;
      }
      window.location.href = `/w/${ctx.slug}/connections/${ctx.connId}/tables?schema=${encodeURIComponent(ctx.schemaName)}`;
    } finally {
      droppingTable = false;
    }
  }

  async function dropTableAsMigration(confirmTokenValue?: string | null) {
    droppingTable = true;
    try {
      const res = await api.engine.schema.dropTable(ctx.connId, ctx.tableName, {
        schema_name: ctx.schemaName,
        confirm_token: confirmTokenValue ?? undefined,
        ...mutation.mutationOptions("preview"),
      });
      if (!res.ok) {
        toast.error("Failed to prepare migration", res.error.error);
        return;
      }
      mutation.openSaveChangeRequest(
        buildTableSettingsSaveChange(
          res.data,
          `Drop table ${ctx.tableName}`,
          `Drop ${ctx.schemaName}.${ctx.tableName}`,
        ),
      );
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
      saveMigration: () => dropTableAsMigration(),
    });
  }
</script>

<div class="schema-section schema-section--settings" id="schema-panel-settings">
  <div class="section-head section-head--static">
    <span class="section-head__title">Settings</span>
    <button class="btn btn--ghost btn--sm" type="button" onclick={exportTableSchema}>Export table schema</button>
  </div>
  <div class="settings-body">
    <div class="settings-row">
      <div class="settings-row__label">
        <span class="settings-row__title">Table comment</span>
        <span class="settings-row__desc">A description shown in schema tools and AI context</span>
      </div>
      <div class="settings-row__control">
        <input class="editor-input" type="text" bind:value={tableComment} placeholder="Describe this table…" disabled={ctx.isReadOnly} />
        {#if !ctx.isReadOnly}
          <button class="btn btn--ghost btn--sm" onclick={() => saveTableComment("preview")} disabled={savingComment}>Preview SQL</button>
          <button class="btn btn--ghost btn--sm" onclick={saveTableCommentAsMigration} disabled={savingComment}
            >Save as migration</button
          >
          <button class="btn btn--primary btn--sm" onclick={() => saveTableComment("apply")} disabled={savingComment}>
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
            <input class="editor-input mono" type="text" bind:value={newTableName} placeholder={ctx.tableName} />
            <button class="btn btn--ghost btn--sm" onclick={() => renameTable("preview")} disabled={savingRename}>Preview SQL</button>
            <button class="btn btn--ghost btn--sm" onclick={renameTableAsMigration} disabled={savingRename}
              >Save as migration</button
            >
            <button class="btn btn--primary btn--sm" onclick={() => renameTable("apply")} disabled={savingRename}>
              {savingRename ? "Renaming…" : "Apply now"}
            </button>
            <button class="btn btn--ghost btn--sm" onclick={() => (renamingTable = false)}>Cancel</button>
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
            <span class="settings-row__desc">Permanently deletes this table and all its data. Cannot be undone.</span>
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

{#if mutation.schemaOperationChoice}
  {@const choice = mutation.schemaOperationChoice}
  <Modal title={choice.title} onclose={mutation.closeSchemaOperationChoice} danger={choice.danger}>
    {#snippet body()}
      <div class:schema-operation-warning={choice.danger} class="schema-operation-copy">
        {choice.message}
      </div>
      <!--
        No inline migration-label input here — the save-as-migration branch
        opens `MigrationSaveChangeModal`, which owns the label input for
        every save-change source (surface map § 5).
      -->
    {/snippet}
    {#snippet footer()}
      <button class="btn btn--ghost" onclick={mutation.closeSchemaOperationChoice}>Cancel</button>
      <button class="btn btn--ghost" onclick={() => mutation.runSchemaOperationChoice("preview")} disabled={mutation.schemaOperationChoiceBusy !== null}>
        {mutation.schemaOperationChoiceBusy === "preview" ? "Previewing…" : "Preview SQL"}
      </button>
      <button class="btn btn--ghost" onclick={() => mutation.runSchemaOperationChoice("migration")} disabled={mutation.schemaOperationChoiceBusy !== null}>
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

{#if mutation.saveChangeRequest}
  {@const request = mutation.saveChangeRequest}
  <MigrationSaveChangeModal
    payload={request}
    fetchers={migrationSaveChangeFetchers}
    onSuccess={handleSaveChangeSuccess}
    onClose={mutation.closeSaveChangeRequest}
  />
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
