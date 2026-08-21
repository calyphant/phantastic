<script lang="ts">
  import type {
    MigrationPromotionRunItem,
    MigrationPromotionRunResponse,
  } from "$lib/api/types";

  interface Props {
    run: MigrationPromotionRunResponse;
    polling: boolean;
    sourceConnectionName: string | null;
    targetConnectionName: string | null;
    /** Fired when the user clicks "Show bundle" — the page opens the viewer. */
    onOpenBundle?: () => void;
    /** Fired when the user asks to refresh the run right now (out-of-band from polling). */
    onRefresh?: () => void;
  }

  let {
    run,
    polling,
    sourceConnectionName,
    targetConnectionName,
    onOpenBundle,
    onRefresh,
  }: Props = $props();

  function formatTimestamp(iso: string | null): string {
    if (!iso) return "—";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function itemStatusLabel(status: string): string {
    return status.charAt(0).toUpperCase() + status.slice(1).replace(/_/g, " ");
  }

  function itemStatusTone(status: string): "pending" | "ok" | "warn" | "err" {
    if (status === "applied" || status === "imported") return "ok";
    if (status === "failed" || status === "cancelled") return "err";
    if (status === "blocked") return "warn";
    return "pending";
  }

  const items: MigrationPromotionRunItem[] = $derived(run.items);
  const hasBundle = $derived(run.bundle_export_id !== null);
</script>

<aside class="run-panel" aria-label="Promotion run status">
  <header class="run-panel__header">
    <div>
      <span class="run-panel__eyebrow">Run status</span>
      <h3 class="run-panel__title">Promotion #{run.id.slice(0, 8)}</h3>
      <p class="run-panel__subtitle">
        {sourceConnectionName ?? run.source_connection_id} →
        {targetConnectionName ?? run.target_connection_id}
      </p>
    </div>
    <div class="run-panel__actions">
      {#if polling}
        <span class="run-panel__polling" aria-live="polite">Live</span>
      {/if}
      <button
        type="button"
        class="run-panel__action"
        onclick={() => onRefresh?.()}
        aria-label="Refresh run"
      >
        Refresh
      </button>
    </div>
  </header>

  <dl class="run-panel__meta">
    <div>
      <dt>Status</dt>
      <dd>
        <span class="run-panel__pill" data-tone={itemStatusTone(run.status)}>
          {itemStatusLabel(run.status)}
        </span>
      </dd>
    </div>
    <div>
      <dt>Created</dt>
      <dd>{formatTimestamp(run.created_at)}</dd>
    </div>
    <div>
      <dt>Updated</dt>
      <dd>{formatTimestamp(run.updated_at)}</dd>
    </div>
    <div>
      <dt>Bundle</dt>
      <dd>
        {#if hasBundle}
          <button type="button" class="run-panel__link" onclick={() => onOpenBundle?.()}>
            View bundle
          </button>
        {:else}
          <span class="run-panel__muted">Not yet built</span>
        {/if}
      </dd>
    </div>
  </dl>

  <section class="run-panel__section" aria-label="Promotion items">
    <h4 class="run-panel__section-title">Migrations in this run</h4>
    {#if items.length === 0}
      <p class="run-panel__empty">The bundle contains no migrations.</p>
    {:else}
      <ol class="run-panel__items">
        {#each items as item (item.id)}
          <li class="run-panel__item">
            <span class="run-panel__item-index">{item.order_index + 1}</span>
            <div class="run-panel__item-body">
              <span class="run-panel__item-id" title={item.source_migration_id}>
                {item.source_migration_id.slice(0, 12)}…
              </span>
              {#if item.target_migration_id}
                <span class="run-panel__item-target" title={item.target_migration_id}>
                  → {item.target_migration_id.slice(0, 12)}…
                </span>
              {/if}
            </div>
            <span class="run-panel__pill" data-tone={itemStatusTone(item.status)}>
              {itemStatusLabel(item.status)}
            </span>
          </li>
        {/each}
      </ol>
    {/if}
  </section>
</aside>

<style>
  .run-panel {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg, 12px);
    padding: 0.75rem;
    display: grid;
    gap: 0.75rem;
    min-width: 0;
  }

  .run-panel__header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .run-panel__eyebrow {
    display: inline-block;
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--text-muted);
  }
  .run-panel__title {
    margin: 0.125rem 0 0;
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--text-primary);
    font-family: var(--font-mono, ui-monospace, monospace);
  }
  .run-panel__subtitle {
    margin: 0.125rem 0 0;
    font-size: 0.75rem;
    color: var(--text-secondary);
  }

  .run-panel__actions {
    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
  }
  .run-panel__polling {
    font-size: 0.6875rem;
    color: var(--success);
    padding: 2px 6px;
    border-radius: 999px;
    background: color-mix(in oklab, var(--success) 12%, transparent);
  }
  .run-panel__action {
    background: var(--surface);
    border: 1px solid var(--border);
    color: var(--text-secondary);
    padding: 3px 8px;
    border-radius: 6px;
    font-size: 0.75rem;
    cursor: pointer;
  }
  .run-panel__action:hover:not(:disabled) {
    color: var(--text-primary);
    border-color: var(--border-strong);
  }

  .run-panel__meta {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.375rem;
    margin: 0;
  }
  .run-panel__meta div {
    display: grid;
    gap: 2px;
    padding: 6px 8px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 6px;
    min-width: 0;
  }
  .run-panel__meta dt {
    margin: 0;
    font-size: 0.625rem;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--text-muted);
  }
  .run-panel__meta dd {
    margin: 0;
    font-size: 0.75rem;
    color: var(--text-primary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .run-panel__link {
    background: none;
    border: none;
    color: var(--brand, var(--text-primary));
    font-size: 0.75rem;
    cursor: pointer;
    padding: 0;
  }
  .run-panel__link:hover {
    text-decoration: underline;
  }
  .run-panel__muted {
    color: var(--text-muted);
    font-size: 0.75rem;
  }

  .run-panel__section {
    display: grid;
    gap: 0.375rem;
  }
  .run-panel__section-title {
    margin: 0;
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--text-secondary);
  }
  .run-panel__empty {
    margin: 0;
    padding: 0.5rem;
    font-size: 0.75rem;
    color: var(--text-muted);
    text-align: center;
    border: 1px dashed var(--border);
    border-radius: 6px;
  }

  .run-panel__items {
    list-style: none;
    padding: 0;
    margin: 0;
    display: grid;
    gap: 0.25rem;
    max-height: 320px;
    overflow-y: auto;
    border: 1px solid var(--border);
    border-radius: 6px;
    padding: 0.25rem;
    background: var(--surface-subtle);
    /* content-visibility gives us per-row lazy paint — the browser skips
       layout/paint for items scrolled out of view, which keeps 500-row
       runs (the API's ceiling per bundle) smooth without a JS virtualizer. */
    contain: content;
  }
  .run-panel__item {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.5rem;
    padding: 4px 6px;
    border-radius: 4px;
    background: var(--surface);
    border: 1px solid var(--border);
    content-visibility: auto;
    contain-intrinsic-size: auto 26px;
  }
  .run-panel__item-index {
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: 0.6875rem;
    color: var(--text-muted);
    min-width: 1.5em;
    text-align: right;
  }
  .run-panel__item-body {
    display: flex;
    align-items: baseline;
    gap: 0.25rem;
    min-width: 0;
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: 0.6875rem;
  }
  .run-panel__item-id {
    color: var(--text-primary);
  }
  .run-panel__item-target {
    color: var(--text-muted);
  }
  .run-panel__pill {
    display: inline-flex;
    padding: 1px 6px;
    border-radius: 999px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    font-size: 0.625rem;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--text-muted);
  }
  .run-panel__pill[data-tone="ok"] {
    color: var(--success);
    border-color: color-mix(in oklab, var(--success) 40%, transparent);
    background: color-mix(in oklab, var(--success) 8%, var(--surface));
  }
  .run-panel__pill[data-tone="err"] {
    color: var(--error);
    border-color: color-mix(in oklab, var(--error) 40%, transparent);
    background: color-mix(in oklab, var(--error) 8%, var(--surface));
  }
  .run-panel__pill[data-tone="warn"] {
    color: var(--warning);
    border-color: color-mix(in oklab, var(--warning) 40%, transparent);
    background: color-mix(in oklab, var(--warning) 8%, var(--surface));
  }
</style>
