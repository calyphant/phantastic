<script lang="ts">
  import type { MigrationSeriesResponse, MigrationSeriesStatus } from "#lib/api/types.ts";
  import type { SeriesActionDescriptor, SeriesActionId } from "./series-actions";

  /**
   * Action-focused popover anchored to a selected series node on the canvas.
   *
   * Action visibility and enablement are OWNED BY THE PAGE and passed in as
   * `SeriesActionDescriptor[]`. Keeping gating out of this component means the
   * timeline row (in Phase 3+) can reuse the same descriptor pattern and
   * behavior stays consistent across surfaces — the same rule the row-action
   * table follows in `timeline-state.svelte.ts:actionsForRow`.
   */

  interface Props {
    /** Anchor screen coordinates within the canvas container. */
    anchor: { x: number; y: number };
    /** Container size — used to flip the popover if it would overflow. */
    containerSize: { width: number; height: number };
    series: MigrationSeriesResponse;
    isActive: boolean;
    /** True while the selected series's detail is still fetching (deep-link land). */
    loading?: boolean;
    /** Error message when detail load failed; renders in place of counts + actions. */
    errorMessage?: string | null;
    actions: readonly SeriesActionDescriptor[];
    onAction: (id: SeriesActionId) => void;
    onClose: () => void;
  }

  let {
    anchor,
    containerSize,
    series,
    isActive,
    loading = false,
    errorMessage = null,
    actions,
    onAction,
    onClose,
  }: Props = $props();

  const POPOVER_WIDTH = 288;
  const POPOVER_MIN_HEIGHT = 220;
  const GUTTER = 12;

  // Anchor to the right of the node by default; flip to the left when we'd
  // overflow the container, then clamp vertically so the popover always sits
  // fully inside the viewport.
  const position = $derived.by(() => {
    let left = anchor.x + GUTTER;
    if (left + POPOVER_WIDTH > containerSize.width - GUTTER) {
      left = anchor.x - POPOVER_WIDTH - GUTTER;
    }
    if (left < GUTTER) left = GUTTER;
    let top = anchor.y - POPOVER_MIN_HEIGHT / 2;
    if (top < GUTTER) top = GUTTER;
    const maxTop = containerSize.height - POPOVER_MIN_HEIGHT - GUTTER;
    if (top > maxTop) top = Math.max(GUTTER, maxTop);
    return { left, top };
  });

  function statusLabel(status: MigrationSeriesStatus): string {
    return status.charAt(0).toUpperCase() + status.slice(1);
  }

  const visibleActions = $derived(actions.filter((a) => a.visible));

  /**
   * Relative time formatter for `last_activity_at`. Intl.RelativeTimeFormat
   * picks the coarsest sensible unit (seconds → years) so the popover reads
   * like "3 minutes ago" without a helper library.
   */
  const RELATIVE_TIME = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  const RELATIVE_UNITS: readonly [Intl.RelativeTimeFormatUnit, number][] = [
    ["year", 60 * 60 * 24 * 365],
    ["month", 60 * 60 * 24 * 30],
    ["week", 60 * 60 * 24 * 7],
    ["day", 60 * 60 * 24],
    ["hour", 60 * 60],
    ["minute", 60],
    ["second", 1],
  ];

  function formatLastActivity(iso: string | null): string | null {
    if (!iso) return null;
    const then = Date.parse(iso);
    if (Number.isNaN(then)) return null;
    const deltaSec = Math.round((then - Date.now()) / 1000);
    const absSec = Math.abs(deltaSec);
    for (const [unit, unitSec] of RELATIVE_UNITS) {
      if (absSec >= unitSec || unit === "second") {
        return RELATIVE_TIME.format(Math.round(deltaSec / unitSec), unit);
      }
    }
    return null;
  }

  const lastActivityLabel = $derived(formatLastActivity(series.last_activity_at));
  const lastActivityTitle = $derived(
    series.last_activity_at ? new Date(series.last_activity_at).toLocaleString() : ""
  );
</script>

<div
  class="ser-tree-popover"
  role="dialog"
  aria-modal="false"
  aria-label="Actions for series {series.name}"
  style:left="{position.left}px"
  style:top="{position.top}px"
  style:width="{POPOVER_WIDTH}px"
>
  <div class="ser-tree-popover__header">
    <div class="ser-tree-popover__title">
      <strong>{series.name}</strong>
      <div class="ser-tree-popover__pills">
        <span class="ser-tree-popover__pill" data-status={series.status}>
          {statusLabel(series.status)}
        </span>
        {#if isActive}
          <span class="ser-tree-popover__pill ser-tree-popover__pill--active">Active</span>
        {/if}
        {#if series.retention_hold}
          <span class="ser-tree-popover__pill ser-tree-popover__pill--hold">Retention hold</span>
        {/if}
      </div>
    </div>
    <button
      type="button"
      class="ser-tree-popover__close"
      onclick={onClose}
      aria-label="Close popover">×</button
    >
  </div>

  {#if series.description}
    <p class="ser-tree-popover__desc">{series.description}</p>
  {/if}

  {#if lastActivityLabel}
    <p class="ser-tree-popover__meta" title={lastActivityTitle}>
      Last activity {lastActivityLabel}
    </p>
  {/if}

  {#if loading}
    <p class="ser-tree-popover__status">Loading series details…</p>
  {:else if errorMessage}
    <p class="ser-tree-popover__status ser-tree-popover__status--error">{errorMessage}</p>
  {:else}
    <dl class="ser-tree-popover__stats">
      <div>
        <dt>Pending</dt>
        <dd>{series.pending_count}</dd>
      </div>
      <div>
        <dt>Applied</dt>
        <dd>{series.applied_count}</dd>
      </div>
      <div class:ser-tree-popover__stat--danger={series.failed_count > 0}>
        <dt>Failed</dt>
        <dd>{series.failed_count}</dd>
      </div>
    </dl>
  {/if}

  {#if visibleActions.length > 0}
    <div class="ser-tree-popover__actions" role="group" aria-label="Series actions">
      {#each visibleActions as action (action.id)}
        <button
          type="button"
          class="ser-tree-popover__action"
          class:ser-tree-popover__action--primary={action.primary}
          disabled={action.disabled}
          title={action.disabledReason ?? undefined}
          onclick={() => onAction(action.id)}
        >
          {action.label}
        </button>
      {/each}
    </div>
  {/if}
</div>

<style>
  .ser-tree-popover {
    position: absolute;
    z-index: 6;
    background: var(--surface);
    border: 1px solid var(--border-strong);
    border-radius: 10px;
    box-shadow: var(--shadow-lg);
    padding: 0.75rem;
    display: grid;
    gap: 0.5rem;
  }

  .ser-tree-popover__header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .ser-tree-popover__title {
    display: grid;
    gap: 0.25rem;
    min-width: 0;
  }

  .ser-tree-popover__title strong {
    font-size: 0.875rem;
    color: var(--text-primary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .ser-tree-popover__pills {
    display: inline-flex;
    gap: 0.25rem;
    flex-wrap: wrap;
  }

  .ser-tree-popover__pill {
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

  .ser-tree-popover__pill--active {
    color: var(--series-active);
    border-color: var(--series-active);
    background: color-mix(in oklab, var(--series-active) 10%, var(--surface));
  }

  .ser-tree-popover__pill--hold {
    color: var(--series-warning);
    border-color: var(--warning-border);
  }

  .ser-tree-popover__pill[data-status="archived"],
  .ser-tree-popover__pill[data-status="merged"],
  .ser-tree-popover__pill[data-status="abandoned"] {
    color: var(--text-muted);
  }

  .ser-tree-popover__close {
    background: transparent;
    border: none;
    color: var(--text-muted);
    font-size: 1.125rem;
    line-height: 1;
    padding: 0 4px;
    cursor: pointer;
    border-radius: 4px;
  }

  .ser-tree-popover__close:hover {
    color: var(--text-primary);
    background: var(--surface-subtle);
  }

  .ser-tree-popover__desc {
    margin: 0;
    color: var(--text-secondary);
    font-size: 0.75rem;
    line-height: 1.35;
  }

  .ser-tree-popover__meta {
    margin: 0;
    color: var(--text-muted);
    font-size: 0.6875rem;
    font-variant-numeric: tabular-nums;
  }

  .ser-tree-popover__stats {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 0.25rem;
    margin: 0;
  }

  .ser-tree-popover__stats > div {
    display: grid;
    gap: 2px;
    padding: 4px 6px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 6px;
  }

  .ser-tree-popover__stat--danger {
    border-color: var(--error-border);
    color: var(--series-error);
  }

  .ser-tree-popover__stats dt {
    margin: 0;
    font-size: 0.5625rem;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--text-muted);
  }

  .ser-tree-popover__stats dd {
    margin: 0;
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text-primary);
    font-variant-numeric: tabular-nums;
  }

  .ser-tree-popover__stat--danger dd {
    color: var(--series-error);
  }

  .ser-tree-popover__status {
    margin: 0;
    padding: 0.5rem;
    text-align: center;
    color: var(--text-secondary);
    font-size: 0.75rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 6px;
  }

  .ser-tree-popover__status--error {
    color: var(--series-error);
    border-color: var(--error-border);
  }

  .ser-tree-popover__actions {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 0.25rem;
    padding-top: 0.25rem;
    border-top: 1px solid var(--border);
  }

  .ser-tree-popover__action {
    background: var(--surface);
    border: 1px solid var(--border);
    color: var(--text-secondary);
    padding: 4px 8px;
    border-radius: 6px;
    font-size: 0.75rem;
    cursor: pointer;
    text-align: center;
  }

  .ser-tree-popover__action:hover:not(:disabled) {
    color: var(--text-primary);
    border-color: var(--border-strong);
    background: var(--surface-subtle);
  }

  .ser-tree-popover__action--primary {
    background: var(--brand);
    border-color: var(--brand);
    color: var(--btn-primary-text, #fff);
  }

  .ser-tree-popover__action--primary:hover:not(:disabled) {
    background: var(--brand-hover);
    border-color: var(--brand-hover);
    color: var(--btn-primary-text, #fff);
  }

  .ser-tree-popover__action:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }
</style>
