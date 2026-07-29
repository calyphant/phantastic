<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/tables/[tableName]/schema/permissions/+page.svelte -->
<script lang="ts">
  import { getContext } from "svelte";
  import { page } from "$app/stores";
  import { createCalyphantApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import type { SchemaGrantPrivilege, SchemaTableGrant } from "$lib/api";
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
  const conn = $derived($page.data?.connection);

  const PRIVILEGES: SchemaGrantPrivilege[] = [
    "SELECT",
    "INSERT",
    "UPDATE",
    "DELETE",
    "TRUNCATE",
    "REFERENCES",
    "TRIGGER",
    "ALL",
  ];

  let grants = $state<SchemaTableGrant[]>([]);
  let grantsLoading = $state(false);

  async function loadGrants() {
    if (!ctx.connId || !ctx.tableName) return;
    grantsLoading = true;
    try {
      const res = await api.engine.schema.grants(ctx.connId, ctx.tableName, {
        schema_name: ctx.schemaName,
      });
      if (res.ok) grants = res.data.grants;
    } finally {
      grantsLoading = false;
    }
  }

  $effect(() => {
    if (ctx.connId && ctx.tableName) {
      void ctx.schemaName;
      loadGrants();
    }
  });

  let addingGrant = $state(false);
  let savingGrant = $state(false);
  let revokingGrant = $state<string | null>(null);
  let schemaInlineMigrationLabel = $state("");

  interface GrantForm {
    grantee: string;
    privilege: SchemaGrantPrivilege;
    withGrantOption: boolean;
  }

  const defaultGrantForm = (): GrantForm => ({
    grantee: "",
    privilege: "SELECT",
    withGrantOption: false,
  });
  let grantForm = $state<GrantForm>(defaultGrantForm());

  function openAddGrant() {
    if (ctx.isReadOnly) return;
    addingGrant = true;
    grantForm = defaultGrantForm();
  }

  function closeAddGrant() {
    addingGrant = false;
  }

  async function saveGrant(
    mode: "preview" | "apply" | "migration" = "apply",
    migrationLabel?: string | null
  ) {
    if (!grantForm.grantee.trim()) return;
    savingGrant = true;
    try {
      const res = await api.engine.schema.grant(ctx.connId, {
        table: ctx.tableName,
        schema_name: ctx.schemaName,
        grantee: grantForm.grantee.trim(),
        privilege: grantForm.privilege,
        with_grant_option: grantForm.withGrantOption || undefined,
        ...mutation.mutationOptions(mode, migrationLabel),
      });
      if (!res.ok) {
        handleSchemaMutationFailure(api.engine.schema, res, () =>
          saveGrant("migration", migrationLabel)
        );
        return;
      }
      if (mode === "preview") {
        mutation.showSqlPreview(
          res.data,
          "Grant privilege",
          () => saveGrant("apply"),
          (label) => saveGrant("migration", label)
        );
        return;
      }
      mutation.completeMutation("Privilege granted", "Grant privilege", mode, res.data);
      closeAddGrant();
      if (mode === "apply") loadGrants();
    } finally {
      savingGrant = false;
    }
  }

  async function revokeOperation(
    grant: SchemaTableGrant,
    mode: "preview" | "apply" | "migration" = "apply",
    migrationLabel?: string | null
  ) {
    revokingGrant = `${grant.grantee}-${grant.privilege_type}`;
    try {
      const res = await api.engine.schema.revoke(ctx.connId, {
        table: ctx.tableName,
        schema_name: ctx.schemaName,
        grantee: grant.grantee,
        privilege: grant.privilege_type as SchemaGrantPrivilege,
        ...mutation.mutationOptions(mode, migrationLabel),
      });
      if (!res.ok) {
        handleSchemaMutationFailure(api.engine.schema, res, () =>
          revokeOperation(grant, "migration", migrationLabel)
        );
        return;
      }
      if (mode === "preview" || res.data.requires_confirmation) {
        mutation.showSqlPreview(
          res.data,
          `Revoke ${grant.privilege_type} from ${grant.grantee}`,
          () => revokeOperation(grant, "apply"),
          (label) => revokeOperation(grant, "migration", label)
        );
        return;
      }
      mutation.completeMutation(
        "Privilege revoked",
        `Revoke ${grant.privilege_type} from ${grant.grantee}`,
        mode,
        res.data
      );
      if (mode === "apply") loadGrants();
    } finally {
      revokingGrant = null;
    }
  }

  function revokeGrant(grant: SchemaTableGrant) {
    mutation.openSchemaOperationChoice({
      title: `Revoke ${grant.privilege_type} from ${grant.grantee}`,
      message: `Revoking "${grant.privilege_type}" from "${grant.grantee}" removes their ability to perform this operation on the table. Review generated SQL before applying or save it as a migration for review.`,
      danger: true,
      preview: () => revokeOperation(grant, "preview"),
      apply: () => revokeOperation(grant, "apply"),
      saveMigration: (label) => revokeOperation(grant, "migration", label),
    });
  }
</script>

<div class="schema-section" id="schema-panel-permissions">
  <div class="section-head">
    <div class="section-head__summary">
      <span class="section-head__title">Permissions</span>
      <span class="section-head__count">{grants.length}</span>
    </div>
    {#if !ctx.isReadOnly}
      <div class="section-head__actions">
        <button class="section-head__add" type="button" onclick={openAddGrant}>+ Grant</button>
      </div>
    {/if}
  </div>

  <div class="permissions-info">
    {#if ctx.isReadOnly}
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
          >This connection has <strong>read-only</strong> privileges. Schema changes and data writes are
          disabled.</span
        >
      </div>
    {:else}
      <div class="perm-row perm-row--ok">
        <svg width="13" height="13" viewBox="0 0 13 13" fill="none"
          ><circle cx="6.5" cy="6.5" r="5" stroke="var(--success)" stroke-width="1.1" /><path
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

    <div class="insight-card">
      <strong>Connection name</strong>
      <span class="mono">{conn?.name ?? "Unknown"}</span>
    </div>

    <div class="insight-card">
      <strong>Policies vs. Permissions</strong>
      <span>
        Policies are row-level rules — they filter which individual rows a role can see or change.
        Permissions are table/role-level access grants controlling whether a role can touch the
        table at all. A table grant and an RLS policy are not the same thing.
      </span>
    </div>
  </div>

  <div class="entity-list">
    {#if grantsLoading}
      <div class="empty-section">Loading grants…</div>
    {:else}
      {#each grants as grant (`${grant.grantee}-${grant.privilege_type}`)}
        <div class="entity-row">
          <div class="entity-row__main">
            <span class="entity-tag">{grant.privilege_type}</span>
            <span class="entity-row__name mono">{grant.grantee}</span>
            {#if grant.is_grantable}<span class="entity-tag entity-tag--grantable">GRANTABLE</span
              >{/if}
            {#if !ctx.isReadOnly}
              <button
                class="entity-row__drop"
                onclick={() => revokeGrant(grant)}
                disabled={revokingGrant === `${grant.grantee}-${grant.privilege_type}`}
                title="Revoke"
              >
                {revokingGrant === `${grant.grantee}-${grant.privilege_type}`
                  ? "Revoking…"
                  : "Revoke"}
              </button>
            {/if}
          </div>
        </div>
      {/each}

      {#if addingGrant}
        <div class="entity-add-form">
          <div class="entity-add-form__head">
            <span class="entity-add-form__title">Grant privilege</span>
            <button
              class="icon-btn"
              type="button"
              onclick={closeAddGrant}
              aria-label="Close grant form"
              title="Close grant form"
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
              <label class="editor-label" for="grant-grantee">Role / grantee</label>
              <input
                id="grant-grantee"
                class="editor-input mono"
                type="text"
                bind:value={grantForm.grantee}
                placeholder="app_user"
              />
            </div>
            <div class="editor-field">
              <label class="editor-label" for="grant-privilege">Privilege</label>
              <select id="grant-privilege" class="editor-select" bind:value={grantForm.privilege}>
                {#each PRIVILEGES as p (p)}<option value={p}>{p}</option>{/each}
              </select>
            </div>
            <div class="editor-field editor-field--check">
              <label class="editor-check-label">
                <input type="checkbox" bind:checked={grantForm.withGrantOption} />
                With grant option
              </label>
            </div>
          </div>
          <div class="editor-actions">
            <button class="btn btn--ghost btn--sm" onclick={closeAddGrant}>Cancel</button>
            <button
              class="btn btn--ghost btn--sm"
              onclick={() => saveGrant("preview")}
              disabled={savingGrant}>Preview SQL</button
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
              onclick={() => saveGrant("migration", schemaInlineMigrationLabel)}
              disabled={savingGrant}>Save as migration</button
            >
            <button
              class="btn btn--primary btn--sm"
              onclick={() => saveGrant("apply")}
              disabled={savingGrant}
            >
              {savingGrant ? "Applying…" : "Apply now"}
            </button>
          </div>
        </div>
      {/if}

      {#if !grants.length && !addingGrant}
        <div class="empty-section">No table-level grants found for this table.</div>
      {/if}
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

  .schema-section > .section-head {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    width: 100%;
    padding: 0.875rem 1.25rem;
  }

  .section-head__summary {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    flex: 1;
    min-width: 0;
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

  .permissions-info {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    padding: 0 1.25rem 1rem;
  }

  .perm-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.625rem 0.75rem;
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
  }

  .perm-row--warn {
    background: var(--warning-subtle);
    border: 1px solid var(--warning-border);
    color: var(--text-secondary);
  }

  .perm-row--ok {
    background: color-mix(in oklab, var(--success) 8%, transparent);
    border: 1px solid var(--success-border);
    color: var(--text-secondary);
  }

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

  .entity-row__name {
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-primary);
    white-space: nowrap;
  }

  .entity-row__drop {
    display: inline-flex;
    align-items: center;
    padding: 2px 8px;
    border-radius: 4px;
    background: none;
    border: 1px solid var(--border);
    cursor: pointer;
    color: var(--text-muted);
    font-size: 0.75rem;
    flex-shrink: 0;
    margin-left: auto;
  }
  .entity-row__drop:hover {
    color: var(--error);
    background: var(--error-subtle);
    border-color: var(--error-border);
  }
  .entity-row__drop:disabled {
    opacity: 0.5;
    cursor: not-allowed;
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
  .entity-tag--grantable {
    background: var(--brand-subtle);
    color: var(--brand);
    border-color: var(--brand-border);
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
