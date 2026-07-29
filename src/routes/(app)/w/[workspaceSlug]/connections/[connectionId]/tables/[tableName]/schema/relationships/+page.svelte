<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/tables/[tableName]/schema/relationships/+page.svelte -->
<script lang="ts">
  import { getContext } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { toast } from "$lib/stores/toast.svelte";
  import type { SchemaForeignKeyDefinition, SchemaReferencingForeignKey } from "$lib/api";
  import Modal from "$lib/components/ui/Modal.svelte";
  import {
    createSchemaMutationFlow,
    handleSchemaMutationFailure,
  } from "$lib/stores/schema-mutation.svelte";
  import SchemaSaveMigrationHost from "$lib/components/migrations/SchemaSaveMigrationHost.svelte";
  import { canonicalTableHref, fieldId } from "../shared";
  import { SCHEMA_TABLE_CONTEXT_KEY, type SchemaTableContext } from "../context";

  const ctx = getContext<SchemaTableContext>(SCHEMA_TABLE_CONTEXT_KEY);

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });

  const mutation = createSchemaMutationFlow();

  const details = $derived(ctx.details);
  const foreignKeys = $derived(details?.foreign_keys ?? []);

  let referencingForeignKeys = $state<SchemaReferencingForeignKey[]>([]);
  let referencingLoading = $state(false);
  let fkSchemaNames = $state<string[]>([ctx.schemaName]);

  async function loadReferencingForeignKeys() {
    if (!ctx.connId || !ctx.tableName) return;
    referencingLoading = true;
    try {
      const res = await api.engine.schema.referencingForeignKeys(ctx.connId, ctx.tableName, {
        schema_name: ctx.schemaName,
      });
      if (res.ok) {
        referencingForeignKeys = res.data.referencing_foreign_keys;
      } else {
        toast.error("Failed to load referencing foreign keys", res.error.error);
      }
    } finally {
      referencingLoading = false;
    }
  }

  async function loadFkSchemas() {
    const res = await api.engine.schema.schemas(ctx.connId);
    if (res.ok) {
      fkSchemaNames = [...new Set([ctx.schemaName, ...res.data.schemas])].filter(Boolean).sort();
    }
  }

  $effect(() => {
    if (ctx.connId && ctx.tableName) {
      void ctx.schemaName;
      loadReferencingForeignKeys();
      loadFkSchemas();
    }
  });

  type ForeignKeyAction = "NO ACTION" | "RESTRICT" | "CASCADE" | "SET NULL" | "SET DEFAULT";

  let addingFk = $state(false);
  let savingFk = $state(false);
  let editingFk = $state<string | null>(null);
  let schemaInlineMigrationLabel = $state("");

  interface FkForm {
    name: string;
    columns: string;
    ref_table: string;
    ref_columns: string;
    ref_schema: string;
    on_delete: ForeignKeyAction;
    on_update: ForeignKeyAction;
  }

  const defaultFkForm = (): FkForm => ({
    name: "",
    columns: "",
    ref_table: "",
    ref_columns: "",
    ref_schema: "",
    on_delete: "NO ACTION",
    on_update: "NO ACTION",
  });
  let fkForm = $state<FkForm>(defaultFkForm());

  function openAddFk() {
    if (ctx.isReadOnly) return;
    addingFk = true;
  }

  function closeAddFk() {
    addingFk = false;
    editingFk = null;
    fkForm = defaultFkForm();
  }

  function openEditFk(fk: SchemaForeignKeyDefinition) {
    if (ctx.isReadOnly) return;
    addingFk = true;
    editingFk = fk.name;
    fkForm = {
      name: fk.name,
      columns: (fk.columns ?? []).join(", "),
      ref_table: fk.ref_table,
      ref_columns: (fk.ref_columns ?? []).join(", "),
      ref_schema: fk.ref_schema ?? "",
      on_delete: (fk.on_delete ?? "NO ACTION") as ForeignKeyAction,
      on_update: (fk.on_update ?? "NO ACTION") as ForeignKeyAction,
    };
  }

  async function saveFk(
    mode: "preview" | "apply" | "migration" = "apply",
    migrationLabel?: string | null,
    confirmTokenValue?: string | null
  ) {
    savingFk = true;
    try {
      const res = editingFk
        ? await api.engine.schema.alterForeignKey(ctx.connId, editingFk, {
            table: ctx.tableName,
            schema_name: ctx.schemaName,
            on_delete: fkForm.on_delete,
            on_update: fkForm.on_update,
            ...mutation.mutationOptions(mode, migrationLabel),
          })
        : await api.engine.schema.createForeignKey(ctx.connId, {
            table: ctx.tableName,
            schema_name: ctx.schemaName,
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
            ref_schema: fkForm.ref_schema || undefined,
            on_delete: fkForm.on_delete,
            on_update: fkForm.on_update,
            confirmed: mode === "apply" && !!confirmTokenValue ? true : undefined,
            confirm_token: confirmTokenValue ?? undefined,
            ...mutation.mutationOptions(mode, migrationLabel),
          });
      if (!res.ok) {
        handleSchemaMutationFailure(api.engine.schema, res, () =>
          saveFk("migration", migrationLabel, confirmTokenValue)
        );
        return;
      }
      if (mode === "preview" || res.data.requires_confirmation) {
        mutation.showSqlPreview(
          res.data,
          editingFk ? "Edit foreign key" : "Add foreign key",
          () => saveFk("apply", null, res.data.confirm_token ?? undefined),
          (label) => saveFk("migration", label, res.data.confirm_token ?? undefined)
        );
        return;
      }
      mutation.completeMutation(
        editingFk ? "Foreign key updated" : "Foreign key added",
        editingFk ? "Edit foreign key" : "Add foreign key",
        mode,
        res.data
      );
      closeAddFk();
      if (mode === "apply") ctx.refresh();
    } finally {
      savingFk = false;
    }
  }

  async function dropFkOperation(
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
        dropFkOperation(name, "migration", migrationLabel, confirmTokenValue)
      );
      return;
    }
    if (mode === "preview" || res.data.requires_confirmation) {
      mutation.showSqlPreview(
        res.data,
        `Drop foreign key ${name}`,
        () => dropFkOperation(name, "apply", null, res.data.confirm_token ?? undefined),
        (label) => dropFkOperation(name, "migration", label, res.data.confirm_token ?? undefined)
      );
      return;
    }
    mutation.completeMutation("Foreign key dropped", `Drop foreign key ${name}`, mode, res.data);
    if (mode === "apply") ctx.refresh();
  }

  function dropFk(name: string) {
    mutation.openSchemaOperationChoice({
      title: `Drop foreign key ${name}`,
      message: `Dropping foreign key "${name}" removes relationship enforcement. Review generated SQL before applying or save it as a migration for review.`,
      danger: true,
      preview: () => dropFkOperation(name, "preview"),
      apply: () => dropFkOperation(name, "apply"),
      saveMigration: (label) => dropFkOperation(name, "migration", label),
    });
  }
</script>

<div class="schema-section" id="schema-panel-relationships">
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
        <span class="section-head__title">Relationships</span>
        <span class="section-head__count">{foreignKeys.length}</span>
      </div>
      {#if !ctx.isReadOnly}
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
      {#each foreignKeys as fk (fk.name)}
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
                /><path d="M4.3 5.5h2.4" stroke="var(--dv-relation)" stroke-width="0.9" /></svg
              >
            </span>
            <span class="entity-row__name mono">{fk.name}</span>
            <span class="entity-row__type">
              <span class="mono">{(fk.columns ?? []).join(", ")}</span>
              <span class="fk-arrow">→</span>
              <a
                href={canonicalTableHref(
                  ctx.slug,
                  ctx.connId,
                  fk.ref_table,
                  fk.ref_schema ?? ctx.schemaName
                )}
                class="fk-ref mono"
              >
                {fk.ref_schema ?? "public"}.{fk.ref_table}({(fk.ref_columns ?? []).join(", ")})
              </a>
            </span>
            <span class="entity-tag">ON DELETE {fk.on_delete}</span>
            <span class="entity-tag">ON UPDATE {fk.on_update}</span>
            {#if !ctx.isReadOnly}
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
              <label class="editor-label" for={`${fkFieldPrefix}-name`}>Constraint name</label>
              <input
                id={`${fkFieldPrefix}-name`}
                class="editor-input mono"
                type="text"
                bind:value={fkForm.name}
                disabled={!!editingFk}
              />
            </div>
            <div class="editor-field">
              <label class="editor-label" for={`${fkFieldPrefix}-columns`}>Local columns</label>
              <input
                id={`${fkFieldPrefix}-columns`}
                class="editor-input mono"
                type="text"
                bind:value={fkForm.columns}
                placeholder="user_id"
                disabled={!!editingFk}
              />
            </div>
            <div class="editor-field">
              <label class="editor-label" for={`${fkFieldPrefix}-ref-table`}>Referenced table</label
              >
              <input
                id={`${fkFieldPrefix}-ref-table`}
                class="editor-input mono"
                type="text"
                bind:value={fkForm.ref_table}
                placeholder="users"
                disabled={!!editingFk}
              />
            </div>
            <div class="editor-field">
              <label class="editor-label" for={`${fkFieldPrefix}-ref-schema`}
                >Referenced schema</label
              >
              <select
                id={`${fkFieldPrefix}-ref-schema`}
                class="editor-select mono"
                bind:value={fkForm.ref_schema}
              >
                {#each fkSchemaNames as s (s)}
                  <option value={s}>{s}</option>
                {/each}
              </select>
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
                disabled={!!editingFk}
              />
            </div>
            <div class="editor-field">
              <label class="editor-label" for={`${fkFieldPrefix}-on-delete`}>On Delete</label>
              <select
                id={`${fkFieldPrefix}-on-delete`}
                class="editor-select"
                bind:value={fkForm.on_delete}
              >
                {#each ["NO ACTION", "RESTRICT", "CASCADE", "SET NULL", "SET DEFAULT"] as a (a)}
                  <option value={a}>{a}</option>
                {/each}
              </select>
            </div>
            <div class="editor-field">
              <label class="editor-label" for={`${fkFieldPrefix}-on-update`}>On Update</label>
              <select
                id={`${fkFieldPrefix}-on-update`}
                class="editor-select"
                bind:value={fkForm.on_update}
              >
                {#each ["NO ACTION", "RESTRICT", "CASCADE", "SET NULL", "SET DEFAULT"] as a (a)}
                  <option value={a}>{a}</option>
                {/each}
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

      <div class="reverse-refs">
        <span class="reverse-refs__title">Referenced by</span>
        {#if referencingLoading}
          <span class="reverse-refs__meta">Loading…</span>
        {:else if referencingForeignKeys.length}
          {#each referencingForeignKeys as fk (fk.name)}
            <div class="entity-row">
              <div class="entity-row__main entity-row__main--static">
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
                    /><path d="M4.3 5.5h2.4" stroke="var(--dv-relation)" stroke-width="0.9" /></svg
                  >
                </span>
                <span class="entity-row__name mono">{fk.name}</span>
                <span class="entity-row__type">
                  <a
                    href={canonicalTableHref(
                      ctx.slug,
                      ctx.connId,
                      fk.referencing_table,
                      fk.referencing_schema
                    )}
                    class="fk-ref mono"
                  >
                    {fk.referencing_schema}.{fk.referencing_table}({(
                      fk.referencing_columns ?? []
                    ).join(", ")})
                  </a>
                  <span class="fk-arrow">→</span>
                  <span class="mono">{(fk.referred_columns ?? []).join(", ")}</span>
                </span>
                <span class="entity-tag">ON DELETE {fk.on_delete}</span>
                <span class="entity-tag">ON UPDATE {fk.on_update}</span>
              </div>
            </div>
          {/each}
        {:else}
          <span class="reverse-refs__meta">No other tables reference this table.</span>
        {/if}
      </div>

      {#if !foreignKeys.length && !addingFk}
        <div class="empty-section">No foreign keys defined</div>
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
    transition:
      opacity 0.1s,
      color 0.1s,
      background 0.1s;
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
  .editor-input::placeholder {
    color: var(--text-muted);
    font-style: italic;
  }
  .editor-input:disabled {
    opacity: 0.6;
    cursor: not-allowed;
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

  .reverse-refs {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    padding: 0.75rem 1.25rem;
    border-top: 1px solid var(--border);
  }

  .reverse-refs__title {
    font-size: 0.6875rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--text-muted);
  }

  .reverse-refs__meta {
    font-size: 0.8125rem;
    color: var(--text-muted);
  }

  .empty-section {
    padding: 1.25rem;
    text-align: center;
    font-size: 0.8125rem;
    color: var(--text-muted);
    font-style: italic;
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
