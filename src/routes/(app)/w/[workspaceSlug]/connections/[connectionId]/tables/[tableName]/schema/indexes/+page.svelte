<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/tables/[tableName]/schema/indexes/+page.svelte -->
<script lang="ts">
  import { getContext } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { toast } from "$lib/stores/toast.svelte";
  import type { SchemaIndexMethodDefinition } from "$lib/api";
  import Modal from "$lib/components/ui/Modal.svelte";
  import {
    createSchemaMutationFlow,
    handleSchemaMutationFailure,
  } from "$lib/stores/schema-mutation.svelte";
  import SchemaSaveMigrationHost from "$lib/components/migrations/SchemaSaveMigrationHost.svelte";
  import { fieldId, missingIndexWarnings } from "../shared";
  import { SCHEMA_TABLE_CONTEXT_KEY, type SchemaTableContext } from "../context";

  const ctx = getContext<SchemaTableContext>(SCHEMA_TABLE_CONTEXT_KEY);

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });

  const mutation = createSchemaMutationFlow();

  const details = $derived(ctx.details);
  const indexes = $derived(details?.indexes ?? []);

  const indexWarnings = $derived(
    details
      ? missingIndexWarnings(
          details.indexes,
          details.foreign_keys,
          details.policies,
          details.columns
        )
      : []
  );

  // ── Index methods (fetched once) ──
  let indexMethods = $state<SchemaIndexMethodDefinition[]>([]);
  let indexMethodsLoaded = $state(false);

  async function loadIndexMethods() {
    if (indexMethodsLoaded) return;
    const res = await api.engine.schema.indexMethods();
    if (res.ok) indexMethods = res.data.index_methods;
    indexMethodsLoaded = true;
  }

  let addingIndex = $state(false);
  let savingIndex = $state(false);
  let schemaInlineMigrationLabel = $state("");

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

  const defaultIdxForm = (): IdxForm => ({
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
  let idxForm = $state<IdxForm>(defaultIdxForm());

  function selectedIndexMethod(): SchemaIndexMethodDefinition | null {
    return indexMethods.find((method) => method.name === idxForm.method) ?? null;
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
    // supports_concurrent_index_build isn't a declared field on SchemaTableDetail — no such
    // capability flag exists in the real API surface, so this only gates on the index method's
    // own with_options hint, not a speculative backend field.
    return Boolean(
      method?.with_options?.includes("concurrently") || method?.with_options?.includes("concurrent")
    );
  }

  function openAddIndex() {
    if (ctx.isReadOnly) return;
    addingIndex = true;
    loadIndexMethods();
  }

  function closeAddIndex() {
    addingIndex = false;
    idxForm = defaultIdxForm();
  }

  async function saveIndex(
    mode: "preview" | "apply" | "migration" = "apply",
    migrationLabel?: string | null
  ) {
    savingIndex = true;
    try {
      const cols = idxForm.columns
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const vectorOptions: Record<string, number> = {};
      if (idxForm.vector_lists) vectorOptions.lists = Number(idxForm.vector_lists);
      if (idxForm.vector_m) vectorOptions.m = Number(idxForm.vector_m);
      if (idxForm.vector_ef_construction)
        vectorOptions.ef_construction = Number(idxForm.vector_ef_construction);
      const res = await api.engine.schema.createIndex(ctx.connId, {
        table_name: ctx.tableName,
        schema_name: ctx.schemaName,
        index: {
          name: idxForm.name,
          columns: cols,
          unique: idxForm.unique,
          method: idxForm.method,
          predicate: idxForm.predicate || null,
          with_options: Object.keys(vectorOptions).length ? vectorOptions : undefined,
        },
        concurrently: selectedIndexSupportsConcurrentBuild() ? idxForm.concurrently : undefined,
        ...mutation.mutationOptions(mode, migrationLabel),
      });
      if (!res.ok) {
        handleSchemaMutationFailure(api.engine.schema, res, () =>
          saveIndex("migration", migrationLabel)
        );
        return;
      }
      if (mode === "preview") {
        mutation.showSqlPreview(
          res.data,
          "Create index",
          () => saveIndex("apply"),
          (label) => saveIndex("migration", label)
        );
        return;
      }
      mutation.completeMutation("Index created", "Create index", mode, res.data);
      closeAddIndex();
      if (mode === "apply") ctx.refresh();
    } finally {
      savingIndex = false;
    }
  }

  async function dropIndexOperation(
    indexName: string,
    mode: "preview" | "apply" | "migration" = "apply",
    migrationLabel?: string | null,
    confirmTokenValue?: string | null
  ) {
    const res = await api.engine.schema.dropIndex(ctx.connId, indexName, {
      schema_name: ctx.schemaName,
      confirmed: mode === "apply" && !!confirmTokenValue ? true : undefined,
      confirm_token: confirmTokenValue ?? undefined,
      ...mutation.mutationOptions(mode, migrationLabel),
    });
    if (!res.ok) {
      handleSchemaMutationFailure(api.engine.schema, res, () =>
        dropIndexOperation(indexName, "migration", migrationLabel, confirmTokenValue)
      );
      return;
    }
    if (mode === "preview" || res.data.requires_confirmation) {
      mutation.showSqlPreview(
        res.data,
        `Drop index ${indexName}`,
        () => dropIndexOperation(indexName, "apply", null, res.data.confirm_token ?? undefined),
        (label) =>
          dropIndexOperation(indexName, "migration", label, res.data.confirm_token ?? undefined)
      );
      return;
    }
    mutation.completeMutation("Index dropped", `Drop index ${indexName}`, mode, res.data);
    if (mode === "apply") ctx.refresh();
  }

  function dropIndex(indexName: string) {
    mutation.openSchemaOperationChoice({
      title: `Drop index ${indexName}`,
      message: `Dropping index "${indexName}" can affect query performance. Review generated SQL before applying or save it as a migration for review.`,
      danger: true,
      preview: () => dropIndexOperation(indexName, "preview"),
      apply: () => dropIndexOperation(indexName, "apply"),
      saveMigration: (label) => dropIndexOperation(indexName, "migration", label),
    });
  }
</script>

<div class="schema-section" id="schema-panel-indexes">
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
        <span class="section-head__title">Indexes</span>
        <span class="section-head__count">{indexes.length}</span>
      </div>
      {#if !ctx.isReadOnly}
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
      {#if indexWarnings.length}
        <div class="dependency-box dependency-box--warn">
          <strong>Index recommendations</strong>
          {#each indexWarnings as warning (warning)}
            <span>{warning}</span>
          {/each}
        </div>
      {/if}
      {#each indexes as idx (idx.name)}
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
            <span class="entity-tag">{(idx.method ?? "btree").toUpperCase()}</span>
            {#if idx.partial}<span class="entity-tag entity-tag--check" title={idx.predicate ?? ""}
                >PARTIAL</span
              >{/if}
            {#if !ctx.isReadOnly}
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
                  {#each indexMethods as m (m.name)}
                    <option value={m.name}
                      >{m.name.toUpperCase()}{m.requires_extension
                        ? ` (${m.requires_extension})`
                        : ""}</option
                    >
                  {/each}
                </select>
              {:else}
                <select
                  id={`${indexFieldPrefix}-method`}
                  class="editor-select"
                  bind:value={idxForm.method}
                >
                  {#each ["btree", "hash", "gin", "gist", "spgist", "brin", "hnsw", "ivfflat"] as m (m)}
                    <option value={m}>{m.toUpperCase()}</option>
                  {/each}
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
              <div class="editor-field editor-field--full">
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
                <label class="editor-label" for={`${indexFieldPrefix}-vector-m`}>Vector M</label>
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

      {#if !indexes.length && !addingIndex}
        <div class="empty-section">No indexes defined</div>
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

  .empty-section {
    padding: 1.25rem;
    text-align: center;
    font-size: 0.8125rem;
    color: var(--text-muted);
    font-style: italic;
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
    margin: 0.75rem 1.25rem 0;
  }

  .dependency-box--warn {
    border-color: var(--warning-border);
    background: var(--warning-subtle);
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
