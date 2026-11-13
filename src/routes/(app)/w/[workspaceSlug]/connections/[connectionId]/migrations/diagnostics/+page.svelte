<script lang="ts">
  import { page } from "$app/state";
  import { onDestroy } from "svelte";
  import { createCalyphantApi } from "#lib/api/index.ts";
  import type { ConnectionResponse, MigrationDiagnosticsResponse } from "#lib/api/types.ts";
  import { readAccessToken } from "#lib/utils/auth-cookies.ts";

  const api = createCalyphantApi({ getAccessToken: () => readAccessToken() });

  const conn = $derived(page.data?.connection as ConnectionResponse | undefined);
  const connId = $derived(page.data?.connectionId as string);
  const slug = $derived(page.data?.workspaceSlug as string);
  const timelineHref = $derived(`/w/${slug}/connections/${connId}/migrations`);

  // Contract-version guard: § 4.7.7 mandates rendering fails safe on any other
  // version. We keep the raw payload so the fallback can offer "Open raw JSON".
  const EXPECTED_CONTRACT = "migration_rollout_diagnostics.v1" as const;

  type LoadState =
    | { kind: "loading" }
    | { kind: "loaded"; report: MigrationDiagnosticsResponse; rawContract: string }
    | { kind: "unknown_contract"; raw: unknown; rawContract: string }
    | { kind: "error"; code: string; message: string };

  let loadState = $state<LoadState>({ kind: "loading" });
  let refreshing = $state(false);
  let controller: AbortController | null = null;

  async function load(isRefresh = false): Promise<void> {
    if (!connId) return;
    controller?.abort();
    const localController = new AbortController();
    controller = localController;
    if (isRefresh) refreshing = true;
    else loadState = { kind: "loading" };
    const result = await api.engine.migrations.diagnostics(connId);
    if (localController.signal.aborted) return;
    if (isRefresh) refreshing = false;
    if (result.ok) {
      // Backend may extend contract keys within v1 (recursive renderer is
      // key-agnostic), but a new contract version means the response shape
      // may have changed — degrade to raw JSON rather than mis-render.
      const raw = result.data as unknown;
      const rawContract =
        raw && typeof raw === "object" && "contract" in raw && typeof raw.contract === "string"
          ? raw.contract
          : "unknown";
      if (rawContract === EXPECTED_CONTRACT) {
        loadState = {
          kind: "loaded",
          report: result.data as MigrationDiagnosticsResponse,
          rawContract,
        };
      } else {
        loadState = { kind: "unknown_contract", raw, rawContract };
      }
    } else {
      const detail = result.error.detail;
      loadState = {
        kind: "error",
        code: api.engine.migrations.classifyFailure(result),
        message:
          typeof detail === "string"
            ? detail
            : ((detail as { message?: string })?.message ?? result.error.error),
      };
    }
  }

  $effect(() => {
    void connId;
    void load(false);
  });

  onDestroy(() => controller?.abort());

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

  function relativeTime(iso: string): string {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    const deltaSec = Math.round((d.getTime() - Date.now()) / 1000);
    const abs = Math.abs(deltaSec);
    const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
    if (abs < 60) return rtf.format(deltaSec, "second");
    if (abs < 3600) return rtf.format(Math.round(deltaSec / 60), "minute");
    if (abs < 86400) return rtf.format(Math.round(deltaSec / 3600), "hour");
    return rtf.format(Math.round(deltaSec / 86400), "day");
  }

  function humanizeKey(key: string): string {
    return key.replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  }

  function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }

  // A child field's `status` is what § 4.7.7 says drives the backfill-safety
  // warning banner. Walk to find any nested `status: "warning"` — the check
  // is shallow (immediate children only) since going deep would raise the
  // false-positive rate on unrelated string fields.
  function containsWarning(section: Record<string, unknown>): boolean {
    for (const value of Object.values(section)) {
      if (isPlainObject(value) && (value as { status?: unknown }).status === "warning") {
        return true;
      }
    }
    return false;
  }

  function rawJsonUrl(payload: unknown): string {
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    return URL.createObjectURL(blob);
  }
</script>

<svelte:head>
  <title>Diagnostics — {conn?.name ?? "Connection"}</title>
</svelte:head>

{#snippet valueNode(value: unknown, depth: number)}
  {#if value === null}
    <span class="dg-value dg-value--null">null</span>
  {:else if typeof value === "boolean"}
    <span class="dg-value dg-value--bool" data-bool={value}>{value ? "true" : "false"}</span>
  {:else if typeof value === "number"}
    <span class="dg-value dg-value--num">{value}</span>
  {:else if typeof value === "string"}
    <span class="dg-value">{value}</span>
  {:else if Array.isArray(value)}
    {#if value.length === 0}
      <span class="dg-value dg-value--muted">[]</span>
    {:else if depth >= 2}
      <pre class="dg-json">{JSON.stringify(value, null, 2)}</pre>
    {:else}
      <ol class="dg-list">
        {#each value as item, i (i)}
          <li>{@render valueNode(item, depth + 1)}</li>
        {/each}
      </ol>
    {/if}
  {:else if isPlainObject(value)}
    {#if Object.keys(value).length === 0}
      <span class="dg-value dg-value--muted">{"{}"}</span>
    {:else if depth >= 2}
      <pre class="dg-json">{JSON.stringify(value, null, 2)}</pre>
    {:else}
      {@render definitionList(value, depth + 1)}
    {/if}
  {:else}
    <span class="dg-value dg-value--muted">{String(value)}</span>
  {/if}
{/snippet}

{#snippet definitionList(entries: Record<string, unknown>, depth: number)}
  <dl class="dg-dl" data-depth={depth}>
    {#each Object.entries(entries) as [key, value] (key)}
      <div class="dg-dl__row">
        <dt>{humanizeKey(key)}</dt>
        <dd>{@render valueNode(value, depth)}</dd>
      </div>
    {/each}
  </dl>
{/snippet}

<div class="dg-page">
  <header class="dg-page__header">
    <div>
      <h1>Rollout diagnostics</h1>
      <p class="dg-page__hint">
        Governance and safety checks for
        <code>{conn?.name ?? connId}</code>.
        <a class="dg-page__crumb" href={timelineHref}>← Timeline</a>
      </p>
    </div>
    <div class="dg-page__header-actions">
      <button
        type="button"
        class="btn btn-secondary"
        disabled={refreshing || loadState.kind === "loading"}
        onclick={() => void load(true)}
      >
        {refreshing ? "Re-running…" : "Re-run diagnostics"}
      </button>
    </div>
  </header>

  {#if loadState.kind === "loading"}
    <div class="dg-page__skeleton" aria-hidden="true">
      {#each Array(3) as _, i (i)}
        <div class="dg-page__skeleton-row"></div>
      {/each}
    </div>
  {:else if loadState.kind === "error"}
    <div class="dg-page__banner dg-page__banner--error" role="alert">
      {loadState.code === "insufficient_role"
        ? "You don't have permission to view diagnostics."
        : loadState.code === "connection_not_found"
          ? "This connection no longer exists."
          : loadState.message}
    </div>
  {:else if loadState.kind === "unknown_contract"}
    <div class="dg-page__banner dg-page__banner--warn" role="alert">
      <p>
        Report format is newer than this UI supports (<code>{loadState.rawContract}</code>, expected
        <code>{EXPECTED_CONTRACT}</code>).
      </p>
      <a class="btn btn-secondary" href={rawJsonUrl(loadState.raw)} target="_blank" rel="noopener">
        Open raw JSON
      </a>
    </div>
  {:else}
    {@const report = loadState.report}
    {@const backfillWarn = containsWarning(report.backfill_safety)}

    <section class="dg-page__summary" aria-label="Diagnostics summary">
      <span class="dg-page__status" data-tone={report.status === "pass" ? "ok" : "warn"}>
        {report.status === "pass" ? "Pass" : "Warning"}
      </span>
      <dl class="dg-page__meta">
        <div>
          <dt>Findings</dt>
          <dd>{report.total_findings}</dd>
        </div>
        <div>
          <dt>Generated</dt>
          <dd title={formatTimestamp(report.generated_at)}>
            {relativeTime(report.generated_at)}
          </dd>
        </div>
        <div>
          <dt>Checks</dt>
          <dd>{Object.keys(report.checks).length}</dd>
        </div>
      </dl>
    </section>

    <section class="dg-page__section" aria-label="Checks">
      <h2 class="dg-page__section-title">Checks</h2>
      {#if Object.keys(report.checks).length === 0}
        <p class="dg-page__empty">No checks reported.</p>
      {:else}
        <div class="dg-page__cards">
          {#each Object.entries(report.checks) as [key, value] (key)}
            {@const isWarn =
              isPlainObject(value) && (value as { status?: unknown }).status === "warning"}
            <details class="dg-card" open={isWarn}>
              <summary class="dg-card__summary">
                <span class="dg-card__title">{humanizeKey(key)}</span>
                {#if isPlainObject(value) && typeof value.status === "string"}
                  <span
                    class="dg-card__pill"
                    data-tone={value.status === "warning"
                      ? "warn"
                      : value.status === "pass"
                        ? "ok"
                        : "muted"}
                  >
                    {value.status}
                  </span>
                {/if}
                <svg
                  class="dg-card__chev"
                  width="10"
                  height="10"
                  viewBox="0 0 10 10"
                  fill="none"
                  aria-hidden="true"
                >
                  <path
                    d="M2 3l3 3 3-3"
                    stroke="currentColor"
                    stroke-width="1.5"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                </svg>
              </summary>
              <div class="dg-card__body">
                {#if isPlainObject(value)}
                  {@render definitionList(value, 0)}
                {:else}
                  {@render valueNode(value, 0)}
                {/if}
              </div>
            </details>
          {/each}
        </div>
      {/if}
    </section>

    <section class="dg-page__section dg-page__section--backfill" aria-label="Backfill safety">
      <div class="dg-page__section-head">
        <h2 class="dg-page__section-title">Backfill safety</h2>
        {#if backfillWarn}
          <span class="dg-page__pill" data-tone="warn">Warning</span>
        {/if}
      </div>
      {#if backfillWarn}
        <div class="dg-page__banner dg-page__banner--warn" role="alert">
          At least one backfill check reported a warning. Review the details below before rollout.
        </div>
      {/if}
      {#if Object.keys(report.backfill_safety).length === 0}
        <p class="dg-page__empty">No backfill-safety checks reported.</p>
      {:else}
        <div class="dg-page__cards">
          {#each Object.entries(report.backfill_safety) as [key, value] (key)}
            {@const isWarn =
              isPlainObject(value) && (value as { status?: unknown }).status === "warning"}
            <details class="dg-card dg-card--backfill" open={isWarn}>
              <summary class="dg-card__summary">
                <span class="dg-card__title">{humanizeKey(key)}</span>
                {#if isPlainObject(value) && typeof value.status === "string"}
                  <span
                    class="dg-card__pill"
                    data-tone={value.status === "warning"
                      ? "warn"
                      : value.status === "pass"
                        ? "ok"
                        : "muted"}
                  >
                    {value.status}
                  </span>
                {/if}
                <svg
                  class="dg-card__chev"
                  width="10"
                  height="10"
                  viewBox="0 0 10 10"
                  fill="none"
                  aria-hidden="true"
                >
                  <path
                    d="M2 3l3 3 3-3"
                    stroke="currentColor"
                    stroke-width="1.5"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                </svg>
              </summary>
              <div class="dg-card__body">
                {#if isPlainObject(value)}
                  {@render definitionList(value, 0)}
                {:else}
                  {@render valueNode(value, 0)}
                {/if}
              </div>
            </details>
          {/each}
        </div>
      {/if}
    </section>
  {/if}
</div>

<style>
  .dg-page {
    display: grid;
    gap: 1rem;
    padding: 1.25rem 1.5rem 2rem;
    max-width: 1200px;
    margin: 0 auto;
    width: 100%;
  }
  .dg-page__header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    flex-wrap: wrap;
  }
  .dg-page__header h1 {
    margin: 0;
    font-size: 1.25rem;
    font-weight: 700;
    letter-spacing: -0.01em;
  }
  .dg-page__hint {
    margin: 0.125rem 0 0;
    color: var(--text-secondary);
    font-size: 0.875rem;
  }
  .dg-page__hint code {
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: 0.8125rem;
  }
  .dg-page__crumb {
    margin-left: 0.5rem;
    color: var(--text-muted);
    text-decoration: none;
    font-size: 0.8125rem;
  }
  .dg-page__crumb:hover {
    color: var(--text-primary);
    text-decoration: underline;
  }
  .dg-page__header-actions {
    display: flex;
    gap: 0.5rem;
    align-self: center;
  }
  .dg-page__banner {
    padding: 0.625rem 0.75rem;
    border-radius: var(--radius-md, 8px);
    font-size: 0.8125rem;
    border: 1px solid var(--border);
    display: grid;
    gap: 0.5rem;
  }
  .dg-page__banner p {
    margin: 0;
  }
  .dg-page__banner code {
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: 0.75rem;
  }
  .dg-page__banner--error {
    background: color-mix(in oklab, var(--error) 8%, var(--surface));
    border-color: color-mix(in oklab, var(--error) 40%, transparent);
    color: var(--error);
  }
  .dg-page__banner--warn {
    background: color-mix(in oklab, var(--warning) 8%, var(--surface));
    border-color: color-mix(in oklab, var(--warning) 40%, transparent);
    color: var(--warning);
  }
  .dg-page__banner--warn a {
    justify-self: start;
  }
  .dg-page__skeleton {
    display: grid;
    gap: 0.5rem;
  }
  .dg-page__skeleton-row {
    height: 80px;
    border-radius: 6px;
    background: linear-gradient(
      90deg,
      var(--surface-subtle) 0%,
      var(--border) 50%,
      var(--surface-subtle) 100%
    );
    background-size: 200% 100%;
    animation: dg-shimmer 1.4s infinite;
  }
  @keyframes dg-shimmer {
    0% {
      background-position: 200% 0;
    }
    100% {
      background-position: -200% 0;
    }
  }
  .dg-page__summary {
    display: flex;
    align-items: center;
    gap: 1rem;
    padding: 0.75rem 1rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg, 12px);
    flex-wrap: wrap;
  }
  .dg-page__status {
    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
    padding: 4px 12px;
    border-radius: 999px;
    font-size: 0.75rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    border: 1px solid;
  }
  .dg-page__status[data-tone="ok"] {
    color: var(--success);
    background: color-mix(in oklab, var(--success) 10%, var(--surface));
    border-color: color-mix(in oklab, var(--success) 40%, transparent);
  }
  .dg-page__status[data-tone="warn"] {
    color: var(--warning);
    background: color-mix(in oklab, var(--warning) 10%, var(--surface));
    border-color: color-mix(in oklab, var(--warning) 40%, transparent);
  }
  .dg-page__meta {
    margin: 0;
    display: flex;
    gap: 1.5rem;
    flex-wrap: wrap;
  }
  .dg-page__meta > div {
    display: grid;
    gap: 2px;
  }
  .dg-page__meta dt {
    margin: 0;
    font-size: 0.625rem;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--text-muted);
    font-weight: 600;
  }
  .dg-page__meta dd {
    margin: 0;
    font-size: 0.875rem;
    color: var(--text-primary);
    font-variant-numeric: tabular-nums;
    font-weight: 600;
  }
  .dg-page__section {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg, 12px);
    padding: 0.875rem 1rem 1rem;
    display: grid;
    gap: 0.5rem;
  }
  .dg-page__section--backfill {
    border-color: color-mix(in oklab, var(--warning) 15%, var(--border));
    background: color-mix(in oklab, var(--warning) 2%, var(--surface));
  }
  .dg-page__section-head {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }
  .dg-page__section-title {
    margin: 0;
    font-size: 0.9375rem;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.01em;
  }
  .dg-page__pill {
    display: inline-flex;
    padding: 2px 8px;
    border-radius: 999px;
    background: var(--surface);
    border: 1px solid var(--border);
    font-size: 0.6875rem;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--text-muted);
  }
  .dg-page__pill[data-tone="warn"] {
    color: var(--warning);
    background: color-mix(in oklab, var(--warning) 10%, var(--surface));
    border-color: color-mix(in oklab, var(--warning) 40%, transparent);
  }
  .dg-page__empty {
    margin: 0;
    color: var(--text-muted);
    font-size: 0.8125rem;
    padding: 0.5rem 0;
  }
  .dg-page__cards {
    display: grid;
    gap: 0.375rem;
  }
  .dg-card {
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 8px;
    overflow: hidden;
  }
  .dg-card--backfill {
    background: var(--surface);
  }
  .dg-card__summary {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.5rem 0.75rem;
    cursor: pointer;
    list-style: none;
    user-select: none;
  }
  .dg-card__summary::-webkit-details-marker {
    display: none;
  }
  .dg-card__title {
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-primary);
    flex: 1;
  }
  .dg-card__pill {
    display: inline-flex;
    padding: 2px 8px;
    border-radius: 999px;
    background: var(--surface);
    border: 1px solid var(--border);
    font-size: 0.6875rem;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--text-muted);
  }
  .dg-card__pill[data-tone="ok"] {
    color: var(--success);
    border-color: color-mix(in oklab, var(--success) 40%, transparent);
    background: color-mix(in oklab, var(--success) 8%, var(--surface));
  }
  .dg-card__pill[data-tone="warn"] {
    color: var(--warning);
    border-color: color-mix(in oklab, var(--warning) 40%, transparent);
    background: color-mix(in oklab, var(--warning) 8%, var(--surface));
  }
  .dg-card__chev {
    color: var(--text-muted);
    transition: transform 120ms ease;
  }
  .dg-card[open] .dg-card__chev {
    transform: rotate(180deg);
  }
  .dg-card__body {
    padding: 0.5rem 0.875rem 0.75rem;
    border-top: 1px solid var(--border);
    background: var(--surface);
  }
  .dg-dl {
    margin: 0;
    display: grid;
    gap: 0.25rem;
  }
  .dg-dl[data-depth="1"],
  .dg-dl[data-depth="2"] {
    padding-left: 0.75rem;
    border-left: 2px solid var(--border);
    margin-top: 0.25rem;
  }
  .dg-dl__row {
    display: grid;
    grid-template-columns: minmax(140px, 220px) 1fr;
    gap: 0.5rem;
    padding: 0.125rem 0;
  }
  .dg-dl__row dt {
    margin: 0;
    font-size: 0.75rem;
    color: var(--text-secondary);
    font-weight: 600;
  }
  .dg-dl__row dd {
    margin: 0;
    font-size: 0.8125rem;
    color: var(--text-primary);
    min-width: 0;
    word-break: break-word;
  }
  .dg-list {
    margin: 0;
    padding-left: 1.125rem;
    display: grid;
    gap: 0.125rem;
  }
  .dg-value {
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: 0.75rem;
  }
  .dg-value--null,
  .dg-value--muted {
    color: var(--text-muted);
    font-style: italic;
  }
  .dg-value--num {
    color: var(--brand, var(--text-primary));
    font-variant-numeric: tabular-nums;
  }
  .dg-value--bool[data-bool="true"] {
    color: var(--success);
  }
  .dg-value--bool[data-bool="false"] {
    color: var(--error);
  }
  .dg-json {
    margin: 0.25rem 0 0;
    padding: 0.5rem 0.625rem;
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: 0.7rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 6px;
    max-height: 14rem;
    overflow: auto;
    white-space: pre;
  }
  @media (max-width: 600px) {
    .dg-dl__row {
      grid-template-columns: 1fr;
      gap: 0.125rem;
    }
  }
</style>
