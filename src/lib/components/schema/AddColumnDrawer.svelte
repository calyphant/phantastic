<!-- src/lib/components/schema/AddColumnDrawer.svelte -->
<!--
  Slide-in drawer for adding a new table column. Mirrors the AiExplainPanel shell
  (fixed right-side panel + backdrop) so the two AI-adjacent surfaces in the schema
  workspace feel like one system. Owns its own form state; the parent supplies
  data-source loaders (column types, FK tables/columns) and the actual save call so
  this stays a presentation + interaction layer over the existing mutation flow.
-->
<script lang="ts">
  import { createCalyphantApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import type { SchemaColumnTypeDefinition } from "$lib/api";
  import { defaultNewColumnForm, type NewColumnForm } from "./add-column-form";
  import MarkdownRenderer from "$lib/components/ui/MarkdownRenderer.svelte";

  interface Props {
    open: boolean;
    onclose: () => void;
    connId: string;
    tableName: string;
    schemaName: string;
    columnTypes: SchemaColumnTypeDefinition[];
    fkSchemaNames: string[];
    fkTableNamesBySchema: Record<string, string[]>;
    fkColumnsFor: (tableName: string, schemaName: string) => string[] | undefined;
    fkColumnsLoading: boolean;
    onLoadFkTables: (schemaName: string) => void;
    onLoadFkColumns: (tableName: string, schemaName: string) => void;
    onPreview: (form: NewColumnForm) => Promise<void>;
    onApply: (form: NewColumnForm) => Promise<void>;
    onSaveMigration: (form: NewColumnForm, migrationLabel: string | null) => Promise<void>;
    saving: boolean;
  }

  let {
    open,
    onclose,
    connId,
    tableName,
    schemaName,
    columnTypes,
    fkSchemaNames,
    fkTableNamesBySchema,
    fkColumnsFor,
    fkColumnsLoading,
    onLoadFkTables,
    onLoadFkColumns,
    onPreview,
    onApply,
    onSaveMigration,
    saving,
  }: Props = $props();

  const api = createCalyphantApi({ getAccessToken: () => readAccessToken() });

  let form = $state<NewColumnForm>(defaultNewColumnForm());
  let migrationLabel = $state("");
  let typeSearch = $state("");
  let typePickerOpen = $state(false);

  // Reset form state each time the drawer opens fresh.
  $effect(() => {
    if (open) {
      form = defaultNewColumnForm();
      migrationLabel = "";
      typeSearch = "";
      typePickerOpen = false;
      aiState = "idle";
      aiText = "";
      aiError = null;
    }
  });

  function resolvedDataType(f: NewColumnForm): string {
    const dims = Math.max(0, f.array_dimensions);
    return dims > 0 ? `${f.data_type}${"[]".repeat(dims)}` : f.data_type;
  }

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

  function selectedTypeLabel(pgType: string): string {
    return columnTypes.find((ct) => ct.pg_type === pgType)?.name ?? pgType;
  }

  function selectDataType(pgType: string) {
    form.data_type = pgType;
    typeSearch = "";
    typePickerOpen = false;
  }

  function closeTypePicker() {
    typePickerOpen = false;
  }

  function buildPreviewSql(): string {
    const parts = [`ALTER TABLE ${tableName} ADD COLUMN ${form.name || "<column_name>"} ${resolvedDataType(form)}`];
    if (!form.nullable) parts.push("NOT NULL");
    if (form.default) parts.push(`DEFAULT ${form.default}`);
    let sql = parts.join(" ") + ";";
    if (form.primary_key) sql += `\nALTER TABLE ${tableName} ADD PRIMARY KEY (${form.name});`;
    if (form.unique) sql += `\nALTER TABLE ${tableName} ADD CONSTRAINT ${tableName}_${form.name}_key UNIQUE (${form.name});`;
    if (form.simple_check && form.check_value) {
      sql += `\nALTER TABLE ${tableName} ADD CONSTRAINT ${tableName}_${form.name}_check CHECK (${form.name} ${form.check_operator} ${form.check_value});`;
    }
    if (form.foreign_key_table) {
      const refTable = form.foreign_key_schema ? `${form.foreign_key_schema}.${form.foreign_key_table}` : form.foreign_key_table;
      sql += `\nALTER TABLE ${tableName} ADD CONSTRAINT ${tableName}_${form.name}_fkey FOREIGN KEY (${form.name}) REFERENCES ${refTable}(${form.foreign_key_column || "id"});`;
    }
    if (form.comment) sql += `\nCOMMENT ON COLUMN ${tableName}.${form.name} IS '${form.comment.replace(/'/g, "''")}';`;
    return sql;
  }

  const canSubmit = $derived(form.name.trim().length > 0 && form.data_type.trim().length > 0);

  // ── AI explain (drafted SQL, not-yet-applied) ──
  let aiState = $state<"idle" | "streaming" | "done">("idle");
  let aiText = $state("");
  let aiError = $state<string | null>(null);
  let aiAbort: AbortController | null = null;

  async function explainDraft() {
    if (!canSubmit || aiState === "streaming") return;
    aiState = "streaming";
    aiError = null;
    aiText = "";
    aiAbort = new AbortController();

    const res = await api.ai.ai.taskStream(
      connId,
      {
        task: "schema_assist",
        intent: `Explain what this proposed column addition to the "${tableName}" table will do, and call out any risks (nullability, defaults, constraints, foreign keys) before it's applied.`,
        context: { sql: buildPreviewSql() },
        safety: { mode: "read_only_assistant", allow_execution: false, allow_destructive_sql: false },
      },
      {
        signal: aiAbort.signal,
        onError: (ev) => {
          aiError = ev.error || "The AI request failed. Try again.";
        },
      }
    );

    if (!res.ok) {
      aiError = res.error.error || "The AI request failed. Try again.";
      aiState = "idle";
      return;
    }

    for await (const ev of res.stream) {
      if (ev.type === "chunk") {
        aiText += ev.text;
        continue;
      }
      if (ev.type === "done") break;
      if (ev.type === "error") {
        aiError = ev.error;
        break;
      }
    }
    aiAbort = null;
    aiState = "done";
  }

  function cancelExplain() {
    aiAbort?.abort();
    aiAbort = null;
    aiState = "idle";
  }

  function handleClose() {
    if (aiState === "streaming") aiAbort?.abort();
    onclose();
  }

  function handleKeydown(e: KeyboardEvent) {
    if (e.key === "Escape" && open) handleClose();
  }
</script>

<svelte:window onkeydown={handleKeydown} onclick={closeTypePicker} />

{#if open}
  <div class="drawer-backdrop" role="presentation" onclick={handleClose} aria-hidden="true"></div>
{/if}

<div
  class="add-col-drawer"
  class:add-col-drawer--open={open}
  role="dialog"
  aria-modal="true"
  aria-label="Add new column"
  inert={!open}
>
  <div class="drawer-inner">
    <div class="drawer-header">
      <div class="drawer-header__left">
        <div class="drawer-icon">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
            <rect x="2" y="2" width="12" height="12" rx="2" stroke="var(--brand)" stroke-width="1.2" />
            <path d="M8 5v6M5 8h6" stroke="var(--brand)" stroke-width="1.3" stroke-linecap="round" />
          </svg>
        </div>
        <div>
          <h2 class="drawer-title">Add column</h2>
          <p class="drawer-subtitle"><span class="mono">{tableName}</span></p>
        </div>
      </div>
      <button class="close-btn" type="button" onclick={handleClose} aria-label="Close panel">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
          <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
        </svg>
      </button>
    </div>

    <div class="drawer-body">
      <!-- Identity -->
      <div class="drawer-section">
        <div class="col-field">
          <label class="col-field__label" for="add-col-name">Column name</label>
          <input id="add-col-name" class="col-input mono" type="text" bind:value={form.name} placeholder="column_name" />
        </div>
      </div>

      <div class="drawer-section drawer-section--row">
        <div class="col-field" style="flex: 1 1 auto;">
          <span class="col-field__label" id="add-col-type-label">Data type</span>
          <div class="type-picker">
            <button
              type="button"
              class="type-picker__trigger mono"
              aria-haspopup="listbox"
              aria-expanded={typePickerOpen}
              aria-labelledby="add-col-type-label"
              onclick={(e) => {
                e.stopPropagation();
                typePickerOpen = !typePickerOpen;
              }}
            >
              <span>{selectedTypeLabel(form.data_type)}</span>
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
                  <input type="text" class="type-picker__search-input" placeholder="Search types…" bind:value={typeSearch} autofocus />
                </div>
                <div class="type-picker__list">
                  {#each filteredColumnTypes as ct (ct.pg_type)}
                    <button
                      type="button"
                      class="type-picker__item"
                      class:type-picker__item--active={ct.pg_type === form.data_type}
                      role="option"
                      aria-selected={ct.pg_type === form.data_type}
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
        {#if typeIsArrayCapable(form.data_type)}
          <div class="col-field" style="flex: 0 1 130px;">
            <label class="col-field__label" for="add-col-array-dims">Array dimensions</label>
            <input id="add-col-array-dims" class="col-input mono" type="number" min="0" max="6" bind:value={form.array_dimensions} placeholder="0" />
          </div>
        {/if}
      </div>

      <div class="drawer-divider"></div>

      <!-- Constraints -->
      <div class="drawer-section">
        <span class="drawer-section__label">Constraints</span>

        <div class="toggle-row">
          <div class="toggle-row__info">
            <p class="toggle-row__label">Not null</p>
            <p class="toggle-row__desc">Column must not assume the null value.</p>
          </div>
          <button
            type="button"
            class="toggle {!form.nullable ? 'toggle--on' : ''}"
            role="switch"
            aria-checked={!form.nullable}
            aria-label="Not null"
            onclick={() => (form.nullable = !form.nullable)}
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
            class="toggle {form.primary_key ? 'toggle--on' : ''}"
            role="switch"
            aria-checked={form.primary_key}
            aria-label="Primary key"
            onclick={() => (form.primary_key = !form.primary_key)}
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
            class="toggle {form.unique ? 'toggle--on' : ''}"
            role="switch"
            aria-checked={form.unique}
            aria-label="Unique"
            onclick={() => (form.unique = !form.unique)}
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
            class="toggle {form.simple_check ? 'toggle--on' : ''}"
            role="switch"
            aria-checked={form.simple_check}
            aria-label="Check constraint"
            onclick={() => (form.simple_check = !form.simple_check)}
          >
            <span class="toggle-thumb"></span>
          </button>
        </div>
        {#if form.simple_check}
          <div class="drawer-section--row">
            <select class="col-select mono" style="flex: 0 0 auto; width: auto;" bind:value={form.check_operator} aria-label="Check operator">
              {#each [">", ">=", "<", "<=", "=", "!=", "IS NOT NULL", "IS NULL"] as op (op)}
                <option value={op}>{op}</option>
              {/each}
            </select>
            <input class="col-input mono" type="text" bind:value={form.check_value} placeholder="Value" />
          </div>
        {/if}

        <div class="toggle-row toggle-row--stacked">
          <div class="toggle-row__info">
            <p class="toggle-row__label">Foreign key</p>
            <p class="toggle-row__desc">Reference a row in another table.</p>
          </div>
          <button
            type="button"
            class="toggle {form.foreign_key_table ? 'toggle--on' : ''}"
            role="switch"
            aria-checked={!!form.foreign_key_table}
            aria-label="Foreign key"
          onclick={() => {
            if (form.foreign_key_table) {
              form.foreign_key_table = "";
              form.foreign_key_column = "id";
              form.foreign_key_schema = "";
            } else {
              const fkSchema = form.foreign_key_schema || schemaName;
              form.foreign_key_table = (fkTableNamesBySchema[fkSchema] ?? [])[0] ?? "";
              if (form.foreign_key_table) onLoadFkColumns(form.foreign_key_table, fkSchema);
            }
          }}
        >
          <span class="toggle-thumb"></span>
        </button>
      </div>
      {#if form.foreign_key_table}
        {@const fkSchema = form.foreign_key_schema || schemaName}
        <div class="drawer-section--row">
          <div class="col-field">
            <label class="col-field__label" for="add-col-fk-schema">Reference schema</label>
            <select
              id="add-col-fk-schema"
              class="col-select mono"
              bind:value={form.foreign_key_schema}
              onchange={() => {
                form.foreign_key_table = "";
                form.foreign_key_column = "id";
                if (form.foreign_key_schema) onLoadFkTables(form.foreign_key_schema);
              }}
            >
              {#each fkSchemaNames as s (s)}
                <option value={s}>{s}</option>
              {/each}
            </select>
          </div>
          <div class="col-field">
            <label class="col-field__label" for="add-col-fk-table">References table</label>
            <select
              id="add-col-fk-table"
              class="col-select mono"
              bind:value={form.foreign_key_table}
              onchange={() => onLoadFkColumns(form.foreign_key_table, fkSchema)}
            >
              {#each fkTableNamesBySchema[fkSchema] ?? [] as t (t)}
                <option value={t}>{t}</option>
              {/each}
            </select>
          </div>
          <div class="col-field">
            <label class="col-field__label" for="add-col-fk-column">References column</label>
            {#if fkColumnsFor(form.foreign_key_table, fkSchema)}
              <select id="add-col-fk-column" class="col-select mono" bind:value={form.foreign_key_column}>
                {#each fkColumnsFor(form.foreign_key_table, fkSchema) ?? [] as c (c)}
                  <option value={c}>{c}</option>
                {/each}
              </select>
            {:else}
                <select id="add-col-fk-column" class="col-select mono" disabled>
                  <option>{fkColumnsLoading ? "Loading…" : "id"}</option>
                </select>
              {/if}
            </div>
          </div>
        {/if}
      </div>

      <div class="drawer-divider"></div>

      <!-- Default & metadata -->
      <div class="drawer-section">
        <div class="drawer-section--row">
          <div class="col-field">
            <label class="col-field__label" for="add-col-default">Default value</label>
            <input id="add-col-default" class="col-input mono" type="text" bind:value={form.default} placeholder="NULL" />
          </div>
          <div class="col-field">
            <label class="col-field__label" for="add-col-comment">Comment</label>
            <input id="add-col-comment" class="col-input" type="text" bind:value={form.comment} placeholder="Optional description" />
          </div>
        </div>
      </div>

      <div class="drawer-divider"></div>

      <!-- SQL preview (live) -->
      <div class="drawer-section">
        <span class="drawer-section__label">Generated SQL</span>
        <pre class="sql-preview mono">{buildPreviewSql()}</pre>
      </div>

      <!-- AI explain -->
      <div class="drawer-section">
        <div class="ai-explain-head">
          <span class="drawer-section__label">Explain with AI</span>
          {#if aiState === "idle"}
            <button type="button" class="ai-explain-btn" onclick={explainDraft} disabled={!canSubmit}>
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                <circle cx="6" cy="6" r="4.8" stroke="currentColor" stroke-width="1.1" />
                <path d="M4.3 6h3.4M6 4.3l1.7 1.7-1.7 1.7" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
              Explain this change
            </button>
          {/if}
        </div>
        {#if aiError}
          <div class="ai-error">{aiError}</div>
        {/if}
        {#if aiState === "streaming" || aiState === "done"}
          <div class="ai-result mono-body">
            <MarkdownRenderer source={aiText} />{#if aiState === "streaming"}<span class="cursor-blink"></span>{/if}
          </div>
          {#if aiState === "streaming"}
            <button type="button" class="ai-explain-btn ai-explain-btn--ghost" onclick={cancelExplain}>Stop</button>
          {:else}
            <button type="button" class="ai-explain-btn ai-explain-btn--ghost" onclick={explainDraft} disabled={!canSubmit}>Re-explain</button>
          {/if}
        {/if}
      </div>
    </div>

    <div class="drawer-footer">
      <input
        class="migration-input"
        type="text"
        bind:value={migrationLabel}
        placeholder="Migration label (optional)"
        aria-label="Migration label"
      />
      <div class="drawer-footer__actions">
        <button type="button" class="btn btn--ghost" onclick={() => onPreview(form)} disabled={!canSubmit || saving}>Preview SQL</button>
        <button type="button" class="btn btn--ghost" onclick={() => onSaveMigration(form, migrationLabel)} disabled={!canSubmit || saving}
          >Save as migration</button
        >
        <button type="button" class="btn btn--primary" onclick={() => onApply(form)} disabled={!canSubmit || saving}>
          {saving ? "Applying…" : "Apply now"}
        </button>
      </div>
    </div>
  </div>
</div>

<style>
  .mono {
    font-family: var(--font-mono);
  }

  .drawer-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.3);
    z-index: 490;
    backdrop-filter: blur(2px);
    animation: backdrop-in 0.2s ease both;
  }

  @keyframes backdrop-in {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }

  .add-col-drawer {
    position: fixed;
    top: 0;
    right: 0;
    bottom: 0;
    width: 460px;
    max-width: calc(100vw - 2rem);
    z-index: 500;
    transform: translateX(100%);
    transition: transform 0.28s cubic-bezier(0.16, 1, 0.3, 1);
    display: flex;
    flex-direction: column;
  }

  .add-col-drawer--open {
    transform: translateX(0);
  }

  .drawer-inner {
    display: flex;
    flex-direction: column;
    height: 100%;
    background: var(--surface);
    border-left: 1px solid var(--border);
    box-shadow: -8px 0 32px rgba(0, 0, 0, 0.15);
    overflow: hidden;
  }

  .drawer-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 1.25rem 1.25rem 1rem;
    border-bottom: 1px solid var(--border);
    flex-shrink: 0;
    background: var(--surface);
  }

  .drawer-header__left {
    display: flex;
    align-items: center;
    gap: 0.75rem;
  }

  .drawer-icon {
    width: 36px;
    height: 36px;
    border-radius: 9px;
    background: var(--brand-subtle);
    border: 1px solid var(--brand-border);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .drawer-title {
    font-size: 0.9375rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
    letter-spacing: -0.01em;
  }

  .drawer-subtitle {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 1px 0 0;
  }

  .close-btn {
    width: 30px;
    height: 30px;
    border-radius: var(--radius-sm);
    background: none;
    border: none;
    color: var(--text-muted);
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    transition: background 0.12s, color 0.12s;
    flex-shrink: 0;
  }

  .close-btn:hover {
    background: var(--surface-subtle);
    color: var(--text-primary);
  }

  .drawer-body {
    flex: 1;
    overflow-y: auto;
    padding: 1rem 1.25rem 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 0.875rem;
  }

  .drawer-section {
    display: flex;
    flex-direction: column;
    gap: 0.625rem;
  }

  .drawer-section--row {
    display: flex;
    gap: 0.75rem;
  }
  .drawer-section--row > .col-field {
    flex: 1 1 160px;
    min-width: 0;
  }

  .drawer-section__label {
    font-size: 0.6875rem;
    font-weight: 700;
    color: var(--text-muted);
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .drawer-divider {
    height: 1px;
    background: var(--border);
    margin: 0.125rem 0;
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

  /* Toggle rows */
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

  .sql-preview {
    margin: 0;
    padding: 0.625rem 0.75rem;
    font-size: 0.75rem;
    line-height: 1.5;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    white-space: pre-wrap;
    word-break: break-word;
    color: var(--text-secondary);
  }

  .ai-explain-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .ai-explain-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 0.3125rem 0.625rem;
    font-family: var(--font-sans);
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--pulse);
    background: var(--pulse-subtle);
    border: 1px solid var(--pulse-border);
    border-radius: var(--radius-md);
    cursor: pointer;
    transition: all 0.12s;
  }
  .ai-explain-btn:hover:not(:disabled) {
    background: color-mix(in oklab, var(--pulse) 15%, transparent);
  }
  .ai-explain-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .ai-explain-btn--ghost {
    color: var(--text-secondary);
    background: var(--surface);
    border-color: var(--border);
  }

  .ai-error {
    padding: 0.5rem 0.625rem;
    font-size: 0.75rem;
    color: var(--error);
    background: var(--error-subtle);
    border: 1px solid var(--error-border);
    border-radius: var(--radius-md);
  }

  .ai-result {
    padding: 0.625rem 0.75rem;
    font-size: 0.8125rem;
    line-height: 1.6;
    color: var(--text-primary);
    background: color-mix(in oklab, var(--pulse) 4%, var(--surface));
    border: 1px solid var(--pulse-border);
    border-radius: var(--radius-md);
    word-break: break-word;
    margin-bottom: 0.5rem;
  }

  .cursor-blink {
    display: inline-block;
    width: 2px;
    height: 1em;
    margin-left: 2px;
    vertical-align: text-bottom;
    background: var(--pulse);
    animation: cursor-blink 0.9s step-end infinite;
  }

  @keyframes cursor-blink {
    0%,
    49% {
      opacity: 1;
    }
    50%,
    100% {
      opacity: 0;
    }
  }

  .drawer-footer {
    display: flex;
    flex-direction: column;
    gap: 0.625rem;
    padding: 0.875rem 1.25rem;
    border-top: 1px solid var(--border);
    background: var(--surface-subtle);
    flex-shrink: 0;
  }

  .migration-input {
    padding: 0.4375rem 0.625rem;
    font-family: var(--font-sans);
    font-size: 0.8125rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    outline: none;
    width: 100%;
  }
  .migration-input:focus {
    border-color: var(--brand);
  }

  .drawer-footer__actions {
    display: flex;
    gap: 0.5rem;
    flex-wrap: wrap;
    justify-content: flex-end;
  }

  .btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 0.4375rem 0.75rem;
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
  .btn--ghost:hover:not(:disabled) {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }
  .btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
</style>
