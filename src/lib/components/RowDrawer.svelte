<!-- src/lib/components/RowDrawer.svelte -->
<script lang="ts">
  import type { SvelteSet } from "svelte/reactivity";
  import type { TableRow } from "$lib/api";
  import TemporalField from "$lib/components/TemporalField.svelte";
  import {
    getTemporalKind,
    resolveTemporalKind,
    type TemporalKind,
  } from "$lib/utils/temporal-columns";

  interface Props {
    open: boolean;
    mode: "add" | "edit";
    tableName: string;
    columns: string[];
    pkColumn: string | null;
    columnTypes?: Record<string, string>;
    columnTypesLoading?: boolean;
    form: TableRow;
    pk: string | null;
    // Columns the backend returned masked (`••••••`) on the current row set.
    // Rendered read-only in edit mode so the user can't blindly overwrite unseen data.
    maskedColumns?: SvelteSet<string>;
    saving: boolean;
    onclose: () => void;
    onsave: () => void;
    ondelete?: () => void;
  }

  let {
    open,
    mode,
    tableName,
    columns,
    pkColumn,
    columnTypes = {},
    columnTypesLoading = false,
    form = $bindable(),
    pk,
    maskedColumns,
    saving,
    onclose,
    onsave,
    ondelete,
  }: Props = $props();

  function temporalKind(col: string): TemporalKind | null {
    const declared = columnTypes[col];
    if (declared) return getTemporalKind(declared);
    return resolveTemporalKind(null, form[col]);
  }

  function isTemporalEditable(
    kind: TemporalKind | null
  ): kind is Exclude<TemporalKind, "interval"> {
    return (
      kind === "date" ||
      kind === "time" ||
      kind === "timetz" ||
      kind === "timestamp" ||
      kind === "timestamptz"
    );
  }

  function isMasked(col: string): boolean {
    return mode === "edit" && !!maskedColumns?.has(col);
  }

  function fieldId(col: string): string {
    return `row-drawer-${col.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
  }

  function handleKeydown(e: KeyboardEvent) {
    if (e.key === "Escape" && open) onclose();
  }
</script>

<svelte:window onkeydown={handleKeydown} />

{#if open}
  <div class="drawer-backdrop" role="presentation" onclick={onclose} aria-hidden="true"></div>
{/if}

<div
  class="row-drawer"
  class:row-drawer--open={open}
  role="dialog"
  aria-modal="true"
  aria-label={mode === "add" ? "Insert new row" : "Edit row"}
  inert={!open}
>
  <div class="drawer-inner">
    <div class="drawer-header">
      <div class="drawer-header__left">
        <div class="drawer-icon">
          {#if mode === "add"}
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <path d="M8 3v10M3 8h10" stroke="var(--brand)" stroke-width="1.5" stroke-linecap="round" />
            </svg>
          {:else}
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <path d="M11 2.5L13.5 5 5 13.5H2.5V11L11 2.5z" stroke="var(--brand)" stroke-width="1.3" stroke-linejoin="round" />
            </svg>
          {/if}
        </div>
        <div>
          <h2 class="drawer-title">{mode === "add" ? "Insert new row" : "Edit row"}</h2>
          <p class="drawer-subtitle">
            <span class="mono">{tableName}</span>{#if mode === "edit" && pk}<span class="drawer-subtitle__pk"> · {pkColumn}: <span class="mono">{pk}</span></span>{/if}
          </p>
        </div>
      </div>
      <button class="close-btn" type="button" onclick={onclose} aria-label="Close panel">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
          <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
        </svg>
      </button>
    </div>

    <div class="drawer-body">
      {#each columns as col (col)}
        {@const masked = isMasked(col)}
        {@const readonly = masked || (col === pkColumn && mode === "edit")}
        {@const kind = readonly ? null : temporalKind(col)}
        {@const declaredType = columnTypes[col]}
        <div class="col-field">
          <label class="col-field__label" for={fieldId(col)}>
            {col}
            {#if col === pkColumn}<span class="pk-tag">PK</span>{/if}
            {#if declaredType}<span class="type-tag" title={declaredType}>{declaredType}</span>{/if}
            {#if masked}<span
                class="mask-tag"
                title="Sensitive column — value is hidden and cannot be edited here">SENSITIVE</span
              >{/if}
          </label>
          {#if isTemporalEditable(kind) && !readonly}
            {#key `${mode}-${pk ?? "new"}-${col}`}
              <TemporalField
                {kind}
                bind:value={form[col]}
                id={fieldId(col)}
                describedby={masked ? `${fieldId(col)}-mask-hint` : undefined}
              />
            {/key}
          {:else if kind === "interval" && !readonly}
            <input
              id={fieldId(col)}
              class="col-input mono"
              type="text"
              bind:value={form[col]}
              placeholder="e.g. 1 day 02:00:00"
            />
            <p class="col-field__hint">
              Postgres interval — e.g. <span class="mono">3 days</span>,
              <span class="mono">02:30:00</span>.
            </p>
          {:else}
            <input
              id={fieldId(col)}
              class="col-input mono {masked ? 'col-input--masked' : ''}"
              type={masked ? "password" : "text"}
              bind:value={form[col]}
              placeholder={masked ? "hidden" : columnTypesLoading ? "Loading type…" : "NULL"}
              {readonly}
              aria-describedby={masked ? `${fieldId(col)}-mask-hint` : undefined}
            />
          {/if}
          {#if masked}
            <p id={`${fieldId(col)}-mask-hint`} class="col-field__hint">
              Sensitive — this field can only be changed via a direct database write.
            </p>
          {/if}
        </div>
      {/each}
    </div>

    <div class="drawer-footer">
      {#if mode === "edit" && ondelete}
        <button type="button" class="btn btn--danger-ghost" onclick={ondelete} disabled={saving}>Delete row</button>
      {/if}
      <div class="drawer-footer__actions">
        <button type="button" class="btn btn--ghost" onclick={onclose} disabled={saving}>Cancel</button>
        <button type="button" class="btn btn--primary" onclick={onsave} disabled={saving}>
          {#if mode === "add"}
            {saving ? "Inserting…" : "Insert row"}
          {:else}
            {saving ? "Saving…" : "Save changes"}
          {/if}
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

  .row-drawer {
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

  .row-drawer--open {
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
    min-width: 0;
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
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .drawer-subtitle__pk {
    color: var(--text-muted);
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
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .col-input {
    padding: 0.4375rem 0.625rem;
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    outline: none;
    transition: border-color 0.15s, box-shadow 0.15s;
    width: 100%;
  }
  .col-input:focus {
    border-color: var(--brand);
    box-shadow: 0 0 0 3px var(--focus-ring);
  }
  .col-input::placeholder {
    color: var(--text-muted);
    font-style: italic;
  }
  .col-input[readonly] {
    background: var(--surface-subtle);
    color: var(--text-muted);
    cursor: not-allowed;
  }

  .pk-tag {
    font-size: 0.5rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--warning);
    background: var(--warning-subtle);
    border: 1px solid var(--warning-border);
    padding: 0 3px;
    border-radius: 2px;
  }

  .mask-tag {
    font-size: 0.5rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--text-muted);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    padding: 0 3px;
    border-radius: 2px;
  }

  .type-tag {
    font-size: 0.5625rem;
    font-weight: 500;
    text-transform: none;
    letter-spacing: 0;
    font-family: var(--font-mono);
    color: var(--brand);
    background: var(--brand-subtle);
    border: 1px solid var(--brand-border);
    padding: 0 4px;
    border-radius: 2px;
  }

  .col-input--masked {
    letter-spacing: 0.2em;
    background: repeating-linear-gradient(135deg, var(--surface-subtle) 0 6px, var(--surface) 6px 12px);
  }

  .col-field__hint {
    margin: 4px 0 0;
    font-size: 0.6875rem;
    color: var(--text-muted);
    line-height: 1.35;
  }

  .drawer-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.625rem;
    padding: 0.875rem 1.25rem;
    border-top: 1px solid var(--border);
    background: var(--surface-subtle);
    flex-shrink: 0;
  }

  .drawer-footer__actions {
    display: flex;
    gap: 0.5rem;
    flex-wrap: wrap;
    justify-content: flex-end;
    margin-left: auto;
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
  .btn--ghost {
    background: var(--surface);
    color: var(--text-secondary);
    border-color: var(--border);
  }
  .btn--danger-ghost {
    background: var(--surface);
    color: var(--error);
    border-color: var(--error-border);
  }
  .btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
</style>
