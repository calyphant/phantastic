<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import type { MigrationSeriesSimulationDetail } from "$lib/api/types";
  import {
    countDependencyItems,
    dependencyRows,
    filterRows,
    formatCell,
    graphEdgeRows,
    graphNodeRows,
    keyValueRows,
    projectSchemaRows,
    sourceMappingRows,
  } from "$lib/utils/simulation-inspect";

  export type InspectorTab = "schema" | "mappings" | "validation" | "completeness" | "dependencies";

  interface Props {
    /** Last-good projection. Null only before the first run resolves. */
    data: MigrationSeriesSimulationDetail | null;
    /** True while a (re-)run is in flight. All close paths lock until it settles. */
    running?: boolean;
    /** True when the shown projection predates the current filters. */
    stale?: boolean;
    initialTab?: InspectorTab;
    onClose: () => void;
  }

  let { data, running = false, stale = false, initialTab = "schema", onClose }: Props = $props();

  // svelte-ignore state_referenced_locally
  const seededTab: InspectorTab = initialTab;

  const TABS: { id: InspectorTab; label: string; count: number }[] = $derived([
    {
      id: "schema",
      label: "Projected schema",
      count: Object.keys(data?.pending_projected_state ?? {}).length,
    },
    { id: "mappings", label: "Source mappings", count: data?.source_mappings.length ?? 0 },
    {
      id: "validation",
      label: "Validation",
      count: Object.keys(data?.validation_summary ?? {}).length,
    },
    {
      id: "completeness",
      label: "Completeness",
      count: Object.keys(data?.projection_completeness ?? {}).length,
    },
    {
      id: "dependencies",
      label: "Dependencies",
      count: countDependencyItems(data?.dependency_graph),
    },
  ]);

  let activeTab = $state<InspectorTab>(seededTab);
  let query = $state("");
  let maximized = $state(false);
  let showRaw = $state(false);
  let expandedSchema = $state<string | null>(null);
  let nodesOpen = $state(true);
  let edgesOpen = $state(true);
  let closeBtn: HTMLButtonElement | null = $state(null);

  const schemaRows = $derived(projectSchemaRows(data?.pending_projected_state ?? {}));
  const mappingRows = $derived(sourceMappingRows(data?.source_mappings ?? []));
  const validationRows = $derived(keyValueRows(data?.validation_summary ?? {}));
  const completenessRows = $derived(keyValueRows(data?.projection_completeness ?? {}));
  const depRows = $derived(dependencyRows(data?.dependency_graph ?? {}));
  const depNodes = $derived(graphNodeRows(data?.dependency_graph));
  const depEdges = $derived(graphEdgeRows(data?.dependency_graph));

  const visibleSchema = $derived(filterRows(schemaRows, query));
  const visibleMappings = $derived(filterRows(mappingRows, query));
  const visibleValidation = $derived(filterRows(validationRows, query));
  const visibleCompleteness = $derived(filterRows(completenessRows, query));
  const visibleDeps = $derived(filterRows(depRows, query));
  const visibleDepNodes = $derived(filterRows(depNodes, query));
  const visibleDepEdges = $derived(filterRows(depEdges, query));

  const rawJson = $derived.by(() => {
    const payload =
      activeTab === "schema"
        ? (data?.pending_projected_state ?? null)
        : activeTab === "mappings"
          ? (data?.source_mappings ?? null)
          : activeTab === "validation"
            ? (data?.validation_summary ?? null)
            : activeTab === "completeness"
              ? (data?.projection_completeness ?? null)
              : (data?.dependency_graph ?? null);
    try {
      return JSON.stringify(payload, null, 2);
    } catch {
      return String(payload);
    }
  });

  // Close lock: a run in flight must never dismiss the modal — the fresh
  // projection lands into the open tables when it resolves. Mirrors the
  // save-change modal, which ignores backdrop/Esc while submitting.
  function requestClose(): void {
    if (running) return;
    onClose();
  }

  function handleKeydown(event: KeyboardEvent): void {
    if (event.key === "Escape") {
      event.stopPropagation();
      requestClose();
    }
  }

  function focusTab(id: InspectorTab): void {
    activeTab = id;
    query = "";
    showRaw = false;
    expandedSchema = null;
    document.getElementById(`sim-insp-tab-${id}`)?.focus();
  }

  function handleTablistKeydown(event: KeyboardEvent): void {
    const order = TABS.map((t) => t.id);
    const current = order.indexOf(activeTab);
    if (event.key === "ArrowRight") {
      event.preventDefault();
      focusTab(order[(current + 1) % order.length]);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      focusTab(order[(current - 1 + order.length) % order.length]);
    } else if (event.key === "Home") {
      event.preventDefault();
      focusTab(order[0]);
    } else if (event.key === "End") {
      event.preventDefault();
      focusTab(order[order.length - 1]);
    }
  }

  onMount(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeydown, { capture: true });
    closeBtn?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeydown, { capture: true });
    };
  });

  onDestroy(() => {
    if (document.body.style.overflow === "hidden") document.body.style.overflow = "";
  });
</script>

<div
  class="insp-backdrop"
  role="presentation"
  tabindex="-1"
  onclick={requestClose}
  onkeydown={(e) => e.key === "Escape" && requestClose()}
>
  <div
    class="insp-modal"
    class:insp-modal--max={maximized}
    role="dialog"
    aria-modal="true"
    aria-labelledby="sim-insp-title"
    tabindex="-1"
    onclick={(e) => e.stopPropagation()}
    onkeydown={(e) => e.stopPropagation()}
  >
    <header class="insp-header">
      <div>
        <h2 id="sim-insp-title" class="insp-title">Simulation details</h2>
        {#if running}
          <p class="insp-subtitle" role="status">
            Projecting… close is paused until the run finishes.
          </p>
        {:else if data}
          <p class="insp-subtitle">
            Confidence <strong>{data.projection_confidence}</strong>
            · {data.projection_complete ? "complete" : "incomplete"}
            · epoch {data.projected_schema_epoch_marker}
          </p>
        {:else}
          <p class="insp-subtitle">No projection available yet.</p>
        {/if}
      </div>
      <div class="insp-actions">
        <button
          type="button"
          class="btn btn-ghost btn-sm"
          onclick={() => (maximized = !maximized)}
          aria-pressed={maximized}
          title={maximized ? "Restore size" : "Expand to full page"}
        >
          {maximized ? "Restore" : "Expand"}
        </button>
        <button
          type="button"
          bind:this={closeBtn}
          class="insp-close"
          onclick={requestClose}
          aria-label="Close details"
          disabled={running}
          title={running ? "Close is paused while the simulation runs" : "Close"}
        >
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path
              d="M3 3l10 10M13 3L3 13"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
            />
          </svg>
        </button>
      </div>
    </header>

    <div
      class="insp-tabs"
      role="tablist"
      tabindex="-1"
      aria-label="Simulation detail sections"
      onkeydown={handleTablistKeydown}
    >
      {#each TABS as tab (tab.id)}
        <button
          type="button"
          id="sim-insp-tab-{tab.id}"
          role="tab"
          aria-selected={activeTab === tab.id}
          aria-controls="sim-insp-panel"
          tabindex={activeTab === tab.id ? 0 : -1}
          class="insp-tab"
          class:insp-tab--active={activeTab === tab.id}
          onclick={() => {
            activeTab = tab.id;
            query = "";
            showRaw = false;
            expandedSchema = null;
          }}
        >
          {tab.label}
          <span class="insp-count">{tab.count}</span>
        </button>
      {/each}
    </div>

    <div class="insp-toolbar">
      <input
        type="search"
        class="insp-search"
        placeholder="Filter rows…"
        aria-label="Filter rows in {activeTab}"
        value={query}
        oninput={(e) => (query = (e.currentTarget as HTMLInputElement).value)}
      />
      <button
        type="button"
        class="btn btn-ghost btn-sm"
        aria-pressed={showRaw}
        onclick={() => (showRaw = !showRaw)}
      >
        {showRaw ? "Show table" : "Raw JSON"}
      </button>
    </div>

    <div id="sim-insp-panel" role="tabpanel" aria-live="polite" class="insp-body">
      {#if running}
        <p class="insp-stale" role="status">
          Simulation running — showing the last projection. The tables refresh when it finishes, and
          close is paused until then.
        </p>
      {:else if stale && data}
        <p class="insp-stale" role="status">
          Filters changed since this projection ran — re-run for a current preview.
        </p>
      {/if}
      {#if !data}
        <p class="insp-empty" role="status">
          {running ? "Projecting migrations…" : "No projection available yet."}
        </p>
      {:else if showRaw}
        <pre class="insp-code">{rawJson}</pre>
      {:else if activeTab === "schema"}
        {#if schemaRows.length === 0}
          <p class="insp-empty">No objects were projected.</p>
        {:else if visibleSchema.length === 0}
          <p class="insp-empty">
            No rows match “{query}”.
            <button type="button" class="insp-link" onclick={() => (query = "")}
              >Clear filter</button
            >
          </p>
        {:else}
          <table class="insp-table">
            <thead
              ><tr
                ><th scope="col">Object</th><th scope="col">Kind</th><th scope="col">Summary</th
                ></tr
              ></thead
            >
            <tbody>
              {#each visibleSchema as row (row.name)}
                <tr>
                  <td><code>{row.name}</code></td>
                  <td><span class="insp-kind">{row.kind}</span></td>
                  <td>
                    {row.summary}
                    <button
                      type="button"
                      class="insp-link"
                      aria-expanded={expandedSchema === row.name}
                      onclick={() =>
                        (expandedSchema = expandedSchema === row.name ? null : row.name)}
                    >
                      {expandedSchema === row.name ? "Hide" : "Detail"}
                    </button>
                    {#if expandedSchema === row.name}
                      <pre class="insp-code insp-code--inline">{formatCell(row.raw, 2000)}</pre>
                    {/if}
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        {/if}
      {:else if activeTab === "mappings"}
        {#if mappingRows.length === 0}
          <p class="insp-empty">No source mappings in this projection.</p>
        {:else if visibleMappings.length === 0}
          <p class="insp-empty">
            No rows match “{query}”.
            <button type="button" class="insp-link" onclick={() => (query = "")}
              >Clear filter</button
            >
          </p>
        {:else}
          <table class="insp-table">
            <thead
              ><tr
                ><th scope="col">Object</th><th scope="col">Source</th><th scope="col">Detail</th
                ></tr
              ></thead
            >
            <tbody>
              {#each visibleMappings as row (row.index)}
                <tr>
                  <td><code>{row.object}</code></td>
                  <td><code>{row.source}</code></td>
                  <td class="insp-wrap">{row.detail}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        {/if}
      {:else if activeTab === "validation"}
        {#if validationRows.length === 0}
          <p class="insp-empty">No validation summary entries.</p>
        {:else if visibleValidation.length === 0}
          <p class="insp-empty">
            No rows match “{query}”.
            <button type="button" class="insp-link" onclick={() => (query = "")}
              >Clear filter</button
            >
          </p>
        {:else}
          <table class="insp-table">
            <thead
              ><tr
                ><th scope="col">Check</th><th scope="col">Value</th><th scope="col">Status</th></tr
              ></thead
            >
            <tbody>
              {#each visibleValidation as row (row.key)}
                <tr>
                  <td><code>{row.key}</code></td>
                  <td class="insp-wrap">{row.display}</td>
                  <td><span class="insp-status insp-status--{row.status}">{row.status}</span></td>
                </tr>
              {/each}
            </tbody>
          </table>
        {/if}
      {:else if activeTab === "completeness"}
        {#if completenessRows.length === 0}
          <p class="insp-empty">No completeness breakdown entries.</p>
        {:else if visibleCompleteness.length === 0}
          <p class="insp-empty">
            No rows match “{query}”.
            <button type="button" class="insp-link" onclick={() => (query = "")}
              >Clear filter</button
            >
          </p>
        {:else}
          <table class="insp-table">
            <thead
              ><tr
                ><th scope="col">Field</th><th scope="col">Value</th><th scope="col">Status</th></tr
              ></thead
            >
            <tbody>
              {#each visibleCompleteness as row (row.key)}
                <tr>
                  <td><code>{row.key}</code></td>
                  <td class="insp-wrap">{row.display}</td>
                  <td><span class="insp-status insp-status--{row.status}">{row.status}</span></td>
                </tr>
              {/each}
            </tbody>
          </table>
        {/if}
      {:else if depNodes.length > 0 || depEdges.length > 0}
        {#if visibleDepNodes.length === 0 && visibleDepEdges.length === 0}
          <p class="insp-empty">
            No rows match “{query}”.
            <button type="button" class="insp-link" onclick={() => (query = "")}
              >Clear filter</button
            >
          </p>
        {:else}
          {#if depNodes.length > 0}
            <section class="insp-section" aria-labelledby="sim-insp-nodes-head">
              <button
                type="button"
                id="sim-insp-nodes-head"
                class="insp-section-head"
                aria-expanded={nodesOpen}
                aria-controls="sim-insp-nodes-body"
                onclick={() => (nodesOpen = !nodesOpen)}
              >
                <span class="insp-section-caret" aria-hidden="true">{nodesOpen ? "▾" : "▸"}</span>
                <span class="insp-section-label"
                  >Nodes ({visibleDepNodes.length}{query.trim()
                    ? ` of ${depNodes.length}`
                    : ""})</span
                >
              </button>
              {#if nodesOpen}
                <div id="sim-insp-nodes-body" role="region" aria-label="Dependency nodes">
                  <table class="insp-table insp-table--sectioned">
                    <thead
                      ><tr
                        ><th scope="col">Node</th><th scope="col">Kind</th><th scope="col"
                          >Migration</th
                        ></tr
                      ></thead
                    >
                    <tbody>
                      {#each visibleDepNodes as row (row.id)}
                        <tr>
                          <td><code title={row.id}>{row.label}</code></td>
                          <td><span class="insp-kind">{row.kind}</span></td>
                          <td><code>{row.migration}</code></td>
                        </tr>
                      {/each}
                    </tbody>
                  </table>
                </div>
              {/if}
            </section>
          {/if}
          {#if depEdges.length > 0}
            <section class="insp-section" aria-labelledby="sim-insp-edges-head">
              <button
                type="button"
                id="sim-insp-edges-head"
                class="insp-section-head"
                aria-expanded={edgesOpen}
                aria-controls="sim-insp-edges-body"
                onclick={() => (edgesOpen = !edgesOpen)}
              >
                <span class="insp-section-caret" aria-hidden="true">{edgesOpen ? "▾" : "▸"}</span>
                <span class="insp-section-label"
                  >Edges ({visibleDepEdges.length}{query.trim()
                    ? ` of ${depEdges.length}`
                    : ""})</span
                >
              </button>
              {#if edgesOpen}
                <div id="sim-insp-edges-body" role="region" aria-label="Dependency edges">
                  <table class="insp-table insp-table--sectioned">
                    <thead
                      ><tr
                        ><th scope="col">From</th><th scope="col">Relationship</th><th scope="col"
                          >To</th
                        ></tr
                      ></thead
                    >
                    <tbody>
                      {#each visibleDepEdges as row, i (row.from + "|" + row.to + "|" + row.relationship + "|" + i)}
                        <tr>
                          <td><code title={row.from}>{row.fromLabel}</code></td>
                          <td><span class="insp-kind">{row.relationship}</span></td>
                          <td>
                            {#if row.to}
                              <code title={row.to}>{row.toLabel}</code>
                            {:else}
                              <span class="insp-muted">—</span>
                            {/if}
                          </td>
                        </tr>
                      {/each}
                    </tbody>
                  </table>
                </div>
              {/if}
            </section>
          {/if}
        {/if}
      {:else if visibleDeps.length === 0}
        {#if depRows.length === 0}
          <p class="insp-empty">No dependency edges in this projection.</p>
        {:else}
          <p class="insp-empty">
            No rows match “{query}”.
            <button type="button" class="insp-link" onclick={() => (query = "")}
              >Clear filter</button
            >
          </p>
        {/if}
      {:else}
        <table class="insp-table">
          <thead><tr><th scope="col">Object</th><th scope="col">Depends on</th></tr></thead>
          <tbody>
            {#each visibleDeps as row (row.node)}
              <tr>
                <td><code>{row.node}</code></td>
                <td>
                  {#if row.dependencies.length === 0}
                    <span class="insp-muted">No dependencies</span>
                  {:else}
                    <span class="insp-chips">
                      {#each row.dependencies as dep (dep)}
                        <code class="insp-chip">{dep}</code>
                      {/each}
                    </span>
                  {/if}
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      {/if}
    </div>

    <footer class="insp-footer">
      <span>Preview only — apply re-runs full validation.</span>
      <button
        type="button"
        class="btn btn-primary btn-sm"
        onclick={requestClose}
        disabled={running}
        title={running ? "Close is paused while the simulation runs" : undefined}
      >
        {running ? "Running…" : "Done"}
      </button>
    </footer>
  </div>
</div>

<style>
  .insp-backdrop {
    position: fixed;
    inset: 0;
    background: color-mix(in oklab, black 42%, transparent);
    backdrop-filter: blur(3px);
    z-index: var(--z-modal);
    display: grid;
    place-items: center;
    padding: 1.25rem;
  }
  .insp-modal {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl, 14px);
    box-shadow: var(--shadow-xl, 0 20px 40px -20px rgba(0, 0, 0, 0.35));
    width: min(880px, calc(100dvw - 2.5rem));
    max-height: calc(100dvh - 2.5rem);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    animation: insp-in 180ms cubic-bezier(0.2, 0.9, 0.3, 1);
  }
  .insp-modal--max {
    width: min(1200px, calc(100dvw - 2.5rem));
    height: calc(100dvh - 2.5rem);
  }
  @keyframes insp-in {
    from {
      opacity: 0;
      transform: translateY(6px) scale(0.98);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }
  .insp-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 1rem 1.125rem 0.75rem;
    border-bottom: 1px solid var(--border);
  }
  .insp-title {
    margin: 0;
    font-size: 1rem;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.01em;
  }
  .insp-subtitle {
    margin: 0.25rem 0 0;
    font-size: 0.75rem;
    color: var(--text-secondary);
  }
  .insp-actions {
    display: flex;
    align-items: center;
    gap: 0.375rem;
    flex-shrink: 0;
  }
  .insp-close {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 26px;
    border-radius: 6px;
    border: none;
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
  }
  .insp-close:hover:not(:disabled) {
    background: var(--surface-subtle);
    color: var(--text-primary);
  }
  .insp-close:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }
  .insp-stale {
    margin: 0 0 0.625rem;
    padding: 0.5rem 0.625rem;
    border-radius: 6px;
    background: color-mix(in oklab, var(--warning) 8%, var(--surface));
    border: 1px solid color-mix(in oklab, var(--warning) 35%, transparent);
    color: var(--text-primary);
    font-size: 0.75rem;
  }
  .insp-tabs {
    display: flex;
    gap: 0.25rem;
    flex-wrap: wrap;
    padding: 0.625rem 1.125rem 0;
  }
  .insp-tab {
    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
    font: inherit;
    font-size: 0.75rem;
    font-weight: 600;
    padding: 0.375rem 0.625rem;
    border-radius: 999px;
    border: 1px solid var(--border);
    background: var(--surface-subtle);
    color: var(--text-secondary);
    cursor: pointer;
  }
  .insp-tab--active {
    background: var(--surface);
    color: var(--text-primary);
    border-color: var(--brand, var(--border));
    box-shadow: inset 0 0 0 1px var(--brand, transparent);
  }
  .insp-count {
    font-size: 0.6875rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 999px;
    padding: 0 0.375rem;
    color: var(--text-muted);
  }
  .insp-toolbar {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.625rem 1.125rem 0;
  }
  .insp-search {
    flex: 1;
    font: inherit;
    font-size: 0.8125rem;
    padding: 0.375rem 0.5rem;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-primary);
    border-radius: 6px;
  }
  .insp-search:focus {
    outline: 2px solid var(--brand);
    outline-offset: -1px;
  }
  .insp-body {
    /* Single source for the sticky geometry below: section bars are exactly
       this tall, so a stuck column-head row docks precisely beneath its bar
       (top: var(--insp-section-h)) the instant the bar docks at top: 0. */
    --insp-section-h: 2.5rem;
    padding: 0.75rem 1.125rem;
    overflow-y: auto;
    min-height: 12rem;
  }
  .insp-empty {
    margin: 0;
    padding: 1rem;
    text-align: center;
    color: var(--text-muted);
    font-size: 0.8125rem;
    background: var(--surface-subtle);
    border-radius: 8px;
  }
  .insp-section {
    margin-top: 0.75rem;
  }
  .insp-section:first-child {
    margin-top: 0;
  }
  .insp-section-head {
    position: sticky;
    top: 0;
    z-index: 3;
    display: flex;
    align-items: center;
    gap: 0.375rem;
    width: 100%;
    /* Fixed height (not padding-driven) so the thead offset below is exact.
       Full-bleed inline so rows can't peek past the bar's sides; the upward
       shadow paints over the body's top padding strip (0.75rem) so rows
       never show through the gap above a stuck bar. Single-line label keeps
       the height honest at any font setting. */
    height: var(--insp-section-h);
    margin: 0 -1.125rem 0.375rem;
    padding: 0 1.125rem;
    font: inherit;
    font-size: 0.75rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--text-muted);
    background: var(--surface);
    border: none;
    border-bottom: 1px solid var(--border);
    box-shadow: 0 -0.75rem 0 var(--surface);
    cursor: pointer;
    text-align: left;
    white-space: nowrap;
  }
  .insp-section-head:hover {
    color: var(--text-primary);
  }
  .insp-section-caret {
    display: inline-block;
    width: 1em;
    flex-shrink: 0;
  }
  .insp-section-label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .insp-link {
    background: none;
    border: none;
    padding: 0 0 0 0.375rem;
    color: var(--brand, var(--text-primary));
    font: inherit;
    font-size: 0.75rem;
    cursor: pointer;
    text-decoration: underline;
    text-underline-offset: 2px;
  }
  .insp-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.75rem;
  }
  .insp-table th {
    text-align: left;
    font-size: 0.6875rem;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--text-muted);
    padding: 0.375rem 0.5rem;
    border-bottom: 1px solid var(--border);
  }
  .insp-table td {
    padding: 0.375rem 0.5rem;
    border-bottom: 1px solid var(--border);
    color: var(--text-secondary);
    vertical-align: top;
  }
  /* Sectioned tables (dependencies Nodes/Edges): the column-head row sticks
     at exactly one bar height, so it travels docked beneath its section bar
     instead of freezing mid-gap or colliding with a neighboring section. */
  .insp-table--sectioned thead th {
    position: sticky;
    top: var(--insp-section-h);
    z-index: 2;
    background: var(--surface);
  }
  .insp-table code {
    font-family: var(--font-mono);
    font-size: 0.72rem;
    color: var(--text-primary);
    word-break: break-word;
  }
  .insp-wrap {
    word-break: break-word;
  }
  .insp-kind {
    display: inline-block;
    font-size: 0.6875rem;
    font-weight: 600;
    padding: 0.125rem 0.5rem;
    border-radius: 999px;
    border: 1px solid var(--border);
    background: var(--surface-subtle);
    color: var(--text-secondary);
  }
  .insp-status {
    display: inline-block;
    font-size: 0.6875rem;
    font-weight: 700;
    text-transform: capitalize;
    padding: 0.125rem 0.5rem;
    border-radius: 999px;
    border: 1px solid var(--border);
  }
  .insp-status--pass {
    color: var(--success);
    border-color: color-mix(in oklab, var(--success) 40%, transparent);
  }
  .insp-status--fail {
    color: var(--error);
    border-color: color-mix(in oklab, var(--error) 40%, transparent);
  }
  .insp-status--warn {
    color: var(--warning);
    border-color: color-mix(in oklab, var(--warning) 40%, transparent);
  }
  .insp-status--neutral {
    color: var(--text-muted);
  }
  .insp-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
  }
  .insp-chip {
    padding: 0.125rem 0.5rem;
    border: 1px solid var(--border);
    border-radius: 999px;
    background: var(--surface-subtle);
  }
  .insp-muted {
    color: var(--text-muted);
    font-style: italic;
  }
  .insp-code {
    margin: 0;
    padding: 0.625rem 0.75rem;
    font-size: 0.7rem;
    line-height: 1.5;
    color: var(--text-secondary);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 6px;
    overflow: auto;
    white-space: pre-wrap;
    word-break: break-word;
    max-height: 24rem;
  }
  .insp-code--inline {
    margin-top: 0.375rem;
    max-height: 10rem;
    background: var(--surface);
  }
  .insp-footer {
    padding: 0.75rem 1.125rem;
    border-top: 1px solid var(--border);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    font-size: 0.7rem;
    color: var(--text-muted);
    font-style: italic;
  }
</style>
