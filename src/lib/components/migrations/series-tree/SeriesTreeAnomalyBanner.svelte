<script lang="ts">
  import type { TreeAnomaly } from "#lib/domain/migrations/series-tree-view-model.ts";

  /**
   * Tree-health chip + click-to-expand panel. Renders the structured
   * `TreeAnomaly[]` from the view model (per `.agents/references/principles.md`
   * §Capability Blockers: a `string[]` will not do — every anomaly has a
   * `code`, `label`, and `message`). Silent, empty when `anomalies` is empty.
   */
  interface Props {
    anomalies: readonly TreeAnomaly[];
  }

  let { anomalies }: Props = $props();
  let open = $state(false);

  const count = $derived(anomalies.length);
  const summary = $derived(count === 1 ? "1 tree issue" : `${count} tree issues`);
</script>

{#if count > 0}
  <div class="ser-tree-anomaly">
    <button
      type="button"
      class="ser-tree-anomaly__chip"
      aria-expanded={open}
      onclick={() => (open = !open)}
    >
      <span class="ser-tree-anomaly__glyph" aria-hidden="true">⚠</span>
      {summary}
    </button>
    {#if open}
      <div class="ser-tree-anomaly__panel" role="region" aria-label="Tree issues">
        <ul>
          {#each anomalies as anomaly (anomaly.code + ":" + (anomaly.seriesId ?? "*") + ":" + anomaly.message)}
            <li>
              <span class="ser-tree-anomaly__label">{anomaly.label}</span>
              <span class="ser-tree-anomaly__message">{anomaly.message}</span>
            </li>
          {/each}
        </ul>
      </div>
    {/if}
  </div>
{/if}

<style>
  .ser-tree-anomaly {
    position: relative;
    display: inline-flex;
    flex-direction: column;
    align-items: flex-start;
  }

  .ser-tree-anomaly__chip {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    font: inherit;
    font-size: 0.6875rem;
    padding: 2px 8px;
    border: 1px solid var(--warning-border, color-mix(in oklab, var(--warning, #d69d45) 40%, var(--border)));
    background: color-mix(in oklab, var(--warning, #d69d45) 6%, var(--surface));
    color: var(--warning, #d69d45);
    border-radius: 999px;
    cursor: pointer;
  }

  .ser-tree-anomaly__chip:hover {
    background: color-mix(in oklab, var(--warning, #d69d45) 12%, var(--surface));
  }

  .ser-tree-anomaly__glyph {
    font-size: 0.75rem;
    line-height: 1;
  }

  .ser-tree-anomaly__panel {
    margin-top: 0.35rem;
    background: var(--surface);
    border: 1px solid var(--border-strong);
    border-radius: 8px;
    box-shadow: var(--shadow-md, 0 4px 12px rgba(0, 0, 0, 0.08));
    padding: 0.5rem 0.75rem;
    font-size: 0.75rem;
    max-width: 28rem;
    z-index: 5;
  }

  .ser-tree-anomaly__panel ul {
    margin: 0;
    padding: 0;
    list-style: none;
    display: grid;
    gap: 0.5rem;
  }

  .ser-tree-anomaly__label {
    display: block;
    font-weight: 600;
    color: var(--text-primary);
  }

  .ser-tree-anomaly__message {
    display: block;
    color: var(--text-secondary);
    line-height: 1.4;
  }
</style>
