<!-- src/lib/components/ai/AiExplainPanel.svelte -->
<!--
  Slide-in panel for AI table explanation. Configure scope, then call AiApi.task()
  directly (non-streaming — task() returns one response, there is no streaming contract
  for AiTaskRequest today) and render the result inline in the same panel.
-->
<script lang="ts">
  import { createCalyphantApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import type { AiTaskResponse, SchemaTableDetail, SchemaTableSummary } from "$lib/api";
  import { SvelteSet } from "svelte/reactivity";

  interface Props {
    open: boolean;
    onclose: () => void;
    tableName: string;
    connectionId: string;
    workspaceSlug: string;
    tableDetails: SchemaTableDetail | null;
    tableSummary?: SchemaTableSummary | null;
    exportSql?: string | null;
  }

  let {
    open,
    onclose,
    tableName,
    connectionId,
    workspaceSlug: _workspaceSlug,
    tableDetails,
    tableSummary = null,
    exportSql = null,
  }: Props = $props();

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });

  type ExplainScope =
    | "all"
    | "columns"
    | "indexes"
    | "constraints"
    | "relationships"
    | "policies"
    | "security";

  type SegmentOption = {
    id: ExplainScope;
    label: string;
    description: string;
    icon: string;
    available: () => boolean;
  };

  const segments: SegmentOption[] = [
    {
      id: "columns",
      label: "Columns",
      description: "Column types, defaults, nullability and what each field stores",
      icon: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><rect x="0.5" y="0.5" width="13" height="13" rx="1.5" stroke="currentColor" stroke-width="1"/><path d="M0.5 5h13M5 5v8.5" stroke="currentColor" stroke-width="1"/></svg>`,
      available: () => (tableDetails?.columns?.length ?? 0) > 0,
    },
    {
      id: "indexes",
      label: "Indexes",
      description: "Index strategy, coverage, and performance implications",
      icon: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M1 3h12M1 7h8M1 11h5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/><circle cx="11" cy="10" r="2.5" stroke="currentColor" stroke-width="1"/><path d="M12.8 11.8l1.2 1.2" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>`,
      available: () => (tableDetails?.indexes?.length ?? 0) > 0,
    },
    {
      id: "constraints",
      label: "Constraints",
      description: "Data integrity rules, unique constraints and check conditions",
      icon: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M7 1.5L12 4v6L7 12.5 2 10V4L7 1.5z" stroke="currentColor" stroke-width="1" stroke-linejoin="round"/><path d="M4.5 7l1.5 1.5 3-3" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
      available: () =>
        (tableDetails?.unique_constraints?.length ?? 0) > 0 ||
        (tableDetails?.check_constraints?.length ?? 0) > 0,
    },
    {
      id: "relationships",
      label: "Relationships",
      description: "Foreign keys, referenced tables and cascade behaviors",
      icon: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><circle cx="3" cy="7" r="2" stroke="currentColor" stroke-width="1"/><circle cx="11" cy="7" r="2" stroke="currentColor" stroke-width="1"/><path d="M5 7h4" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>`,
      available: () => (tableDetails?.foreign_keys?.length ?? 0) > 0,
    },
    {
      id: "policies",
      label: "Policies",
      description: "Row-level security policies and their access logic",
      icon: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><rect x="1" y="6" width="12" height="7" rx="1.5" stroke="currentColor" stroke-width="1"/><path d="M4 6V4.5a3 3 0 0 1 6 0V6" stroke="currentColor" stroke-width="1" stroke-linecap="round"/></svg>`,
      available: () => (tableDetails?.policies?.length ?? 0) > 0,
    },
    {
      id: "security",
      label: "RLS & Security",
      description: "Row-level security status and overall security posture",
      icon: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M7 1L12.5 3.5v4C12.5 10.5 10 12.5 7 13 4 12.5 1.5 10.5 1.5 7.5v-4L7 1z" stroke="currentColor" stroke-width="1" stroke-linejoin="round"/></svg>`,
      available: () => tableDetails?.rls !== undefined,
    },
  ];

  let mode = $state<"all" | "select">("all");
  let selected = new SvelteSet<ExplainScope>();
  let customIntent = $state("");

  // "configure" → picking scope; "loading" → task() in flight; "result" → showing AiTaskResponse
  let panelState = $state<"configure" | "loading" | "result">("configure");
  let result = $state<AiTaskResponse | null>(null);
  let errorMessage = $state<string | null>(null);

  function toggleSegment(id: ExplainScope) {
    if (selected.has(id)) selected.delete(id);
    else selected.add(id);
  }

  function buildSqlContext(): string {
    if (!tableDetails) return exportSql ?? "";

    if (mode === "all") return exportSql ?? buildFallbackSql();

    const parts: string[] = [];

    if (selected.has("columns") && tableDetails.columns?.length) {
      parts.push(
        `-- COLUMNS\n` +
          tableDetails.columns
            .map(
              (c) =>
                `  ${c.name} ${c.data_type}${c.nullable ? "" : " NOT NULL"}${c.default ? ` DEFAULT ${c.default}` : ""}${c.comment ? ` -- ${c.comment}` : ""}`
            )
            .join(",\n")
      );
    }

    if (selected.has("indexes") && tableDetails.indexes?.length) {
      parts.push(
        `-- INDEXES\n` +
          tableDetails.indexes
            .map(
              (idx) =>
                `CREATE${idx.unique ? " UNIQUE" : ""} INDEX ${idx.name} ON ${tableDetails.name} USING ${idx.method ?? "btree"} (${idx.columns.join(", ")})${idx.predicate ? ` WHERE ${idx.predicate}` : ""};`
            )
            .join("\n")
      );
    }

    if (selected.has("constraints")) {
      const lines: string[] = [];
      tableDetails.unique_constraints?.forEach((u) =>
        lines.push(
          `ALTER TABLE ${tableDetails.name} ADD CONSTRAINT ${u.name} UNIQUE (${u.columns.join(", ")});`
        )
      );
      tableDetails.check_constraints?.forEach((c) =>
        lines.push(
          `ALTER TABLE ${tableDetails.name} ADD CONSTRAINT ${c.name} CHECK (${c.expression ?? ""});`
        )
      );
      if (lines.length) parts.push(`-- CONSTRAINTS\n` + lines.join("\n"));
    }

    if (selected.has("relationships") && tableDetails.foreign_keys?.length) {
      parts.push(
        `-- FOREIGN KEYS\n` +
          tableDetails.foreign_keys
            .map(
              (fk) =>
                `ALTER TABLE ${tableDetails.name} ADD CONSTRAINT ${fk.name} FOREIGN KEY (${fk.columns.join(", ")}) REFERENCES ${fk.ref_schema ?? "public"}.${fk.ref_table}(${fk.ref_columns.join(", ")}) ON DELETE ${fk.on_delete ?? "NO ACTION"} ON UPDATE ${fk.on_update ?? "NO ACTION"};`
            )
            .join("\n")
      );
    }

    if (selected.has("policies") && tableDetails.policies?.length) {
      parts.push(
        `-- ROW LEVEL SECURITY POLICIES\n` +
          tableDetails.policies
            .map(
              (p) =>
                `CREATE POLICY ${p.name} ON ${tableDetails.name} AS ${p.permissive === false ? "RESTRICTIVE" : "PERMISSIVE"} FOR ${p.command} TO ${(p.roles ?? []).join(", ")};`
            )
            .join("\n")
      );
    }

    // Force-RLS status is never returned by any endpoint (SchemaTableDetail.rls is a plain
    // boolean) — only the enabled/disabled state is real, so only that is included here.
    if (selected.has("security") && tableDetails.rls) {
      parts.push(`-- RLS STATUS\nALTER TABLE ${tableDetails.name} ENABLE ROW LEVEL SECURITY;`);
    }

    return parts.length ? parts.join("\n\n") : buildFallbackSql();
  }

  function buildFallbackSql(): string {
    if (!tableDetails) return "";
    const kindLine = tableSummary ? `\n-- Kind: ${tableSummary.kind}` : "";
    const rowsLine = tableSummary ? `\n-- Rows (estimate): ${tableSummary.row_estimate ?? "unknown"}` : "";
    return `-- Table: ${tableDetails.name}${kindLine}${rowsLine}`;
  }

  function buildIntent(): string {
    if (customIntent.trim()) return customIntent.trim();
    if (mode === "all")
      return `Explain the full schema and design of the ${tableDetails?.name ?? tableName} table in plain language.`;
    const labels = [...selected].map((id) => segments.find((s) => s.id === id)?.label ?? id);
    return `Explain the ${labels.join(", ")} of the ${tableDetails?.name ?? tableName} table in plain language.`;
  }

  const canExplain = $derived(mode === "all" || (mode === "select" && selected.size > 0));

  async function handleExplain() {
    if (!canExplain || panelState === "loading") return;
    panelState = "loading";
    errorMessage = null;

    const res = await api.ai.ai.task(connectionId, {
      task: "table_explain",
      intent: buildIntent(),
      context: { sql: buildSqlContext() },
      safety: { mode: "read_only_assistant", allow_execution: false, allow_destructive_sql: false },
    });

    if (!res.ok) {
      errorMessage = res.error.error || "The AI request failed. Try again.";
      panelState = "configure";
      return;
    }

    result = res.data;
    panelState = "result";
  }

  function askSomethingElse() {
    result = null;
    errorMessage = null;
    customIntent = "";
    panelState = "configure";
  }

  function handlePanelClose() {
    onclose();
    // Reset for next open, but not while a request is in flight.
    if (panelState !== "loading") askSomethingElse();
  }

  function handleKeydown(e: KeyboardEvent) {
    if (e.key === "Escape") handlePanelClose();
  }

  const availableSegments = $derived(segments.filter((s) => s.available()));
</script>

<svelte:window onkeydown={handleKeydown} />

{#if open}
  <div class="panel-backdrop" role="presentation" onclick={handlePanelClose} aria-hidden="true"></div>
{/if}

<div class="explain-panel" class:explain-panel--open={open} role="dialog" aria-modal="true" aria-label="AI table explanation">
  <div class="panel-inner">
    <div class="panel-header">
      <div class="panel-header__left">
        <div class="panel-icon">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
            <circle cx="8" cy="8" r="6.5" stroke="var(--pulse)" stroke-width="1.2" />
            <path d="M8 5v3.5M8 10.5v.5" stroke="var(--pulse)" stroke-width="1.5" stroke-linecap="round" />
            <circle cx="8" cy="8" r="2.5" fill="none" stroke="var(--pulse)" stroke-width="0.8" stroke-dasharray="2 1.5" />
          </svg>
        </div>
        <div>
          <h2 class="panel-title">Explain with AI</h2>
          <p class="panel-subtitle"><span class="mono">{tableName}</span></p>
        </div>
      </div>
      <button class="close-btn" type="button" onclick={handlePanelClose} aria-label="Close panel">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
          <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
        </svg>
      </button>
    </div>

    {#if panelState === "configure"}
      {#if errorMessage}
        <div class="panel-section">
          <div class="error-banner">{errorMessage}</div>
        </div>
      {/if}

      <div class="panel-section">
        <p class="section-label">What to explain</p>
        <div class="scope-options">
          <button
            type="button"
            class="scope-btn {mode === 'all' ? 'scope-btn--active' : ''}"
            onclick={() => {
              mode = "all";
              selected.clear();
            }}
          >
            <div class="scope-btn__icon">
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                <rect x="0.5" y="0.5" width="13" height="13" rx="2" stroke="currentColor" stroke-width="1" />
                <path d="M4 7h6M4 4.5h6M4 9.5h4" stroke="currentColor" stroke-width="1" stroke-linecap="round" />
              </svg>
            </div>
            <div class="scope-btn__text">
              <span class="scope-btn__label">Full schema</span>
              <span class="scope-btn__desc">Everything — columns, indexes, constraints, security</span>
            </div>
            {#if mode === "all"}
              <div class="scope-btn__check">
                <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
                  <path d="M2 5l2.5 2.5 4-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
                </svg>
              </div>
            {/if}
          </button>

          <button type="button" class="scope-btn {mode === 'select' ? 'scope-btn--active' : ''}" onclick={() => (mode = "select")}>
            <div class="scope-btn__icon">
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                <rect x="0.5" y="0.5" width="5.5" height="5.5" rx="1" stroke="currentColor" stroke-width="1" />
                <rect x="8" y="0.5" width="5.5" height="5.5" rx="1" stroke="currentColor" stroke-width="1" />
                <rect x="0.5" y="8" width="5.5" height="5.5" rx="1" stroke="currentColor" stroke-width="1" />
                <rect x="8" y="8" width="5.5" height="5.5" rx="1" stroke="currentColor" stroke-width="1" opacity="0.4" />
              </svg>
            </div>
            <div class="scope-btn__text">
              <span class="scope-btn__label">Choose segments</span>
              <span class="scope-btn__desc">Select specific parts to focus the explanation</span>
            </div>
            {#if mode === "select"}
              <div class="scope-btn__check">
                <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
                  <path d="M2 5l2.5 2.5 4-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
                </svg>
              </div>
            {/if}
          </button>
        </div>
      </div>

      {#if mode === "select"}
        <div class="panel-section panel-section--segments">
          <p class="section-label">
            Select segments
            {#if selected.size > 0}<span class="segment-count">{selected.size} selected</span>{/if}
          </p>
          <div class="segment-list">
            {#each availableSegments as seg (seg.id)}
              {@const isSelected = selected.has(seg.id)}
              <button type="button" class="segment-item {isSelected ? 'segment-item--selected' : ''}" onclick={() => toggleSegment(seg.id)} aria-pressed={isSelected}>
                <div class="segment-item__icon">
                  <!-- eslint-disable-next-line svelte/no-at-html-tags -->
                  {@html seg.icon}
                </div>
                <div class="segment-item__text">
                  <span class="segment-item__label">{seg.label}</span>
                  <span class="segment-item__desc">{seg.description}</span>
                </div>
                <div class="segment-item__check" class:segment-item__check--on={isSelected}>
                  <svg width="9" height="9" viewBox="0 0 9 9" fill="none">
                    <path d="M1.5 4.5l2 2 4-4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" />
                  </svg>
                </div>
              </button>
            {/each}
            {#if availableSegments.length === 0}
              <div class="segments-empty">No schema data loaded yet. Load the Schema tab first.</div>
            {/if}
          </div>
        </div>
      {/if}

      <div class="panel-section">
        <p class="section-label">Custom question <span class="optional-tag">optional</span></p>
        <textarea
          bind:value={customIntent}
          placeholder="e.g. Focus on the security model and whether RLS policies are correctly scoped…"
          class="intent-input"
          rows="3"
        ></textarea>
      </div>

      <div class="panel-spacer"></div>

      <div class="panel-footer">
        {#if mode === "select" && selected.size === 0}
          <p class="footer-hint">Select at least one segment to continue</p>
        {:else if mode === "select"}
          <p class="footer-hint">
            AI will receive the SQL for:
            <span class="mono">{[...selected].map((id) => segments.find((s) => s.id === id)?.label).join(", ")}</span>
          </p>
        {:else}
          <p class="footer-hint">AI will receive the full table schema SQL as context</p>
        {/if}

        <button type="button" class="explain-btn" onclick={handleExplain} disabled={!canExplain}>
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
            <circle cx="7" cy="7" r="5.5" stroke="currentColor" stroke-width="1.2" />
            <path d="M5 7h4M7 5l2 2-2 2" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
          Explain
        </button>
      </div>
    {:else if panelState === "loading"}
      <div class="loading-state">
        <span class="btn-spinner btn-spinner--lg"></span>
        <p>Analyzing…</p>
      </div>
    {:else if panelState === "result" && result}
      <div class="result-body">
        <div class="result-section">
          <span class="result-label">Summary</span>
          <p class="result-text">{result.summary}</p>
        </div>
        <div class="result-section">
          <span class="result-label">What this does</span>
          <p class="result-text">{result.analysis}</p>
        </div>
        {#if result.evidence.length}
          <div class="result-section">
            <span class="result-label">Important objects &amp; relationships</span>
            <ul class="result-list">
              {#each result.evidence as ev, i (i)}
                <li><span class="entity-tag">{ev.type}</span> <span class="mono">{JSON.stringify(ev.value)}</span></li>
              {/each}
            </ul>
          </div>
        {/if}
        {#if result.warnings.length}
          <div class="result-section">
            <span class="result-label">Risks / warnings</span>
            <ul class="result-list result-list--warn">
              {#each result.warnings as w, i (i)}<li>{w}</li>{/each}
            </ul>
          </div>
        {/if}
        {#if result.suggested_actions.length}
          <div class="result-section">
            <span class="result-label">Suggested next actions</span>
            <ul class="result-list">
              {#each result.suggested_actions as action, i (i)}
                <li>{action.rationale} <span class="entity-tag">{action.risk_level}</span></li>
              {/each}
            </ul>
          </div>
        {/if}
        <div class="result-section">
          <span class="result-label">Confidence</span>
          <p class="result-text">
            <span class="entity-tag entity-tag--{result.confidence.level}">{result.confidence.level}</span>
            {result.confidence.reason}
          </p>
          {#if result.assumptions.length}
            <ul class="result-list">
              {#each result.assumptions as a, i (i)}<li>{a}</li>{/each}
            </ul>
          {/if}
        </div>
      </div>

      <div class="panel-spacer"></div>

      <div class="panel-footer">
        <button type="button" class="explain-btn explain-btn--secondary" onclick={askSomethingElse}>Ask something else</button>
      </div>
    {/if}
  </div>
</div>

<style>
  .panel-backdrop {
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

  .explain-panel {
    position: fixed;
    top: 0;
    right: 0;
    bottom: 0;
    width: 400px;
    max-width: calc(100vw - 2rem);
    z-index: 500;
    transform: translateX(100%);
    transition: transform 0.28s cubic-bezier(0.16, 1, 0.3, 1);
    display: flex;
    flex-direction: column;
  }

  .explain-panel--open {
    transform: translateX(0);
  }

  .panel-inner {
    display: flex;
    flex-direction: column;
    height: 100%;
    background: var(--surface);
    border-left: 1px solid var(--border);
    box-shadow: -8px 0 32px rgba(0, 0, 0, 0.15);
    overflow: hidden;
  }

  .panel-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 1.25rem 1.25rem 1rem;
    border-bottom: 1px solid var(--border);
    flex-shrink: 0;
    background: var(--surface);
  }

  .panel-header__left {
    display: flex;
    align-items: center;
    gap: 0.75rem;
  }

  .panel-icon {
    width: 36px;
    height: 36px;
    border-radius: 9px;
    background: color-mix(in oklab, var(--pulse) 10%, var(--surface));
    border: 1px solid color-mix(in oklab, var(--pulse) 25%, transparent);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .panel-title {
    font-size: 0.9375rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
    letter-spacing: -0.01em;
  }

  .panel-subtitle {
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
    transition:
      background 0.12s,
      color 0.12s;
    flex-shrink: 0;
  }

  .close-btn:hover {
    background: var(--surface-subtle);
    color: var(--text-primary);
  }

  .panel-section {
    padding: 1rem 1.25rem 0;
    flex-shrink: 0;
  }

  .panel-section--segments {
    flex: 1;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    min-height: 0;
    padding-bottom: 0;
  }

  .section-label {
    font-size: 0.6875rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--text-muted);
    margin: 0 0 0.625rem;
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .segment-count {
    background: var(--pulse-subtle);
    color: var(--pulse);
    border: 1px solid var(--pulse-border);
    border-radius: 999px;
    padding: 0 6px;
    font-size: 0.625rem;
    font-weight: 700;
    text-transform: none;
    letter-spacing: 0;
  }

  .optional-tag {
    font-weight: 400;
    text-transform: none;
    letter-spacing: 0;
    font-size: 0.6875rem;
    color: var(--text-muted);
    opacity: 0.7;
  }

  .error-banner {
    padding: 0.625rem 0.75rem;
    font-size: 0.8125rem;
    color: var(--error);
    background: var(--error-subtle);
    border: 1px solid var(--error-border);
    border-radius: var(--radius-md);
  }

  .scope-options {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .scope-btn {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0.75rem;
    background: var(--surface-subtle);
    border: 1.5px solid var(--border);
    border-radius: var(--radius-lg);
    cursor: pointer;
    text-align: left;
    transition:
      border-color 0.15s,
      background 0.15s;
    position: relative;
  }

  .scope-btn:hover {
    border-color: var(--border-strong);
    background: var(--surface);
  }

  .scope-btn--active {
    border-color: var(--pulse);
    background: color-mix(in oklab, var(--pulse) 5%, var(--surface));
  }

  .scope-btn__icon {
    width: 30px;
    height: 30px;
    border-radius: 7px;
    background: var(--surface);
    border: 1px solid var(--border);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    color: var(--text-muted);
    transition: color 0.15s;
  }

  .scope-btn--active .scope-btn__icon {
    color: var(--pulse);
    border-color: color-mix(in oklab, var(--pulse) 30%, transparent);
    background: color-mix(in oklab, var(--pulse) 8%, var(--surface));
  }

  .scope-btn__text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .scope-btn__label {
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-primary);
  }

  .scope-btn__desc {
    font-size: 0.72rem;
    color: var(--text-muted);
    line-height: 1.4;
  }

  .scope-btn__check {
    width: 18px;
    height: 18px;
    border-radius: 50%;
    background: var(--pulse);
    color: #fff;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .segment-list {
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
    overflow-y: auto;
    flex: 1;
    min-height: 0;
    padding-bottom: 0.5rem;
  }

  .segment-item {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    padding: 0.625rem 0.75rem;
    background: var(--surface-subtle);
    border: 1.5px solid var(--border);
    border-radius: var(--radius-md);
    cursor: pointer;
    text-align: left;
    transition:
      border-color 0.12s,
      background 0.12s;
  }

  .segment-item:hover {
    border-color: var(--border-strong);
    background: var(--surface);
  }

  .segment-item--selected {
    border-color: var(--pulse);
    background: color-mix(in oklab, var(--pulse) 5%, var(--surface));
  }

  .segment-item__icon {
    color: var(--text-muted);
    display: flex;
    align-items: center;
    flex-shrink: 0;
    transition: color 0.12s;
  }

  .segment-item--selected .segment-item__icon {
    color: var(--pulse);
  }

  .segment-item__text {
    flex: 1;
    min-width: 0;
  }

  .segment-item__label {
    display: block;
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-primary);
    margin-bottom: 1px;
  }

  .segment-item__desc {
    font-size: 0.7rem;
    color: var(--text-muted);
    line-height: 1.4;
  }

  .segment-item__check {
    width: 16px;
    height: 16px;
    border-radius: 50%;
    border: 1.5px solid var(--border);
    background: var(--surface);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    color: transparent;
    transition: all 0.12s;
  }

  .segment-item__check--on {
    background: var(--pulse);
    border-color: var(--pulse);
    color: #fff;
  }

  .segments-empty {
    padding: 1.5rem;
    text-align: center;
    font-size: 0.8125rem;
    color: var(--text-muted);
  }

  .intent-input {
    width: 100%;
    padding: 0.625rem 0.75rem;
    font-family: var(--font-sans);
    font-size: 0.8125rem;
    color: var(--text-primary);
    background: var(--surface-subtle);
    border: 1.5px solid var(--border);
    border-radius: var(--radius-md);
    outline: none;
    resize: none;
    line-height: 1.5;
    transition: border-color 0.15s;
    box-sizing: border-box;
  }

  .intent-input:focus {
    border-color: var(--pulse);
    background: var(--surface);
  }

  .intent-input::placeholder {
    color: var(--text-muted);
  }

  .panel-spacer {
    flex: 1;
    min-height: 1rem;
  }

  .panel-footer {
    padding: 1rem 1.25rem;
    border-top: 1px solid var(--border);
    background: var(--surface-subtle);
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .footer-hint {
    font-size: 0.72rem;
    color: var(--text-muted);
    margin: 0;
    line-height: 1.5;
  }

  .explain-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    width: 100%;
    padding: 0.625rem;
    background: var(--pulse);
    color: #fff;
    font-family: var(--font-sans);
    font-size: 0.875rem;
    font-weight: 700;
    border: none;
    border-radius: var(--radius-md);
    cursor: pointer;
    transition:
      opacity 0.15s,
      transform 0.1s;
    box-shadow: 0 2px 12px color-mix(in oklab, var(--pulse) 30%, transparent);
  }

  .explain-btn:hover:not(:disabled) {
    opacity: 0.9;
    transform: translateY(-1px);
  }

  .explain-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
    transform: none;
  }

  .explain-btn--secondary {
    background: var(--surface);
    color: var(--text-primary);
    border: 1px solid var(--border);
    box-shadow: none;
  }

  .loading-state {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.75rem;
    color: var(--text-muted);
    font-size: 0.875rem;
  }

  .btn-spinner {
    width: 13px;
    height: 13px;
    border: 2px solid rgba(255, 255, 255, 0.3);
    border-top-color: #fff;
    border-radius: 50%;
    animation: spin 0.65s linear infinite;
    flex-shrink: 0;
  }

  .btn-spinner--lg {
    width: 26px;
    height: 26px;
    border: 3px solid var(--border);
    border-top-color: var(--pulse);
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  .result-body {
    flex: 1;
    overflow-y: auto;
    padding: 1rem 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  .result-section {
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
  }

  .result-label {
    font-size: 0.6875rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--text-muted);
  }

  .result-text {
    font-size: 0.8125rem;
    color: var(--text-primary);
    line-height: 1.5;
    margin: 0;
  }

  .result-list {
    margin: 0;
    padding-left: 1.125rem;
    font-size: 0.8125rem;
    color: var(--text-secondary);
    line-height: 1.6;
  }

  .result-list--warn {
    color: var(--warning);
  }

  .entity-tag {
    display: inline-flex;
    align-items: center;
    padding: 1px 6px;
    border-radius: 999px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    font-size: 0.625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.03em;
    color: var(--text-secondary);
  }

  .entity-tag--high {
    background: color-mix(in oklab, var(--success) 10%, transparent);
    color: var(--success);
    border-color: var(--success-border);
  }
  .entity-tag--low {
    background: var(--warning-subtle);
    color: var(--warning);
    border-color: var(--warning-border);
  }

  .mono {
    font-family: var(--font-mono);
    font-size: 0.875em;
  }
</style>
