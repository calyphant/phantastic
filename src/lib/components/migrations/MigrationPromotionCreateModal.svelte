<script lang="ts">
  import { onDestroy } from "svelte";
  import type {
    ApiFailure,
    ApiResult,
    ConnectionResponse,
    MigrationPromotionRunRequest,
    MigrationPromotionRunResponse,
    MigrationSeriesResponse,
  } from "$lib/api/types";
  import type { MigrationRecoveryKey } from "$lib/stores/migrations/failure-recovery";

  interface Props {
    connections: ConnectionResponse[];
    /**
     * Loader for the source series list. The modal owns fetching series because
     * the source connection is chosen inside the modal — the promotion-state
     * store does not know the source until submit.
     */
    listSeries: (
      sourceConnectionId: string,
      signal: AbortSignal
    ) => Promise<ApiResult<MigrationSeriesResponse[]>>;
    /**
     * Create call. Wired to `promotion-state.createRun` at the page level so
     * the returned run is adopted as the active run for the wizard.
     */
    createRun: (
      sourceConnectionId: string,
      seriesId: string,
      body: MigrationPromotionRunRequest
    ) => Promise<ApiResult<MigrationPromotionRunResponse>>;
    classifyFailure: (failure: ApiFailure) => MigrationRecoveryKey | "not_found";
    /** Optional seed for the source connection selector. */
    initialSourceConnectionId?: string;
    onSuccess?: (run: MigrationPromotionRunResponse) => void;
    onClose: () => void;
  }

  let {
    connections,
    listSeries,
    createRun,
    classifyFailure,
    initialSourceConnectionId,
    onSuccess,
    onClose,
  }: Props = $props();

  type Phase =
    | { kind: "idle" }
    | { kind: "submitting" }
    | { kind: "success"; run: MigrationPromotionRunResponse }
    | {
        kind: "error";
        failureType: MigrationRecoveryKey | "not_found" | "validation";
        message: string;
      };

  // svelte-ignore state_referenced_locally
  const seedSourceConnectionId = initialSourceConnectionId ?? "";
  let sourceConnectionId = $state(seedSourceConnectionId);
  let seriesId = $state("");
  let targetConnectionId = $state("");
  let retentionDaysRaw = $state("");
  let sourceSchema = $state("public");
  let phase = $state<Phase>({ kind: "idle" });
  let seriesList = $state<MigrationSeriesResponse[]>([]);
  let seriesLoading = $state(false);
  let seriesError = $state<string | null>(null);

  let seriesController: AbortController | null = null;

  onDestroy(() => {
    seriesController?.abort();
  });

  // Load series whenever the source connection changes. Aborting an in-flight
  // request prevents a stale response from clobbering the fresh selection.
  $effect(() => {
    const cid = sourceConnectionId;
    seriesId = "";
    seriesController?.abort();
    if (!cid) {
      seriesList = [];
      seriesError = null;
      seriesLoading = false;
      return;
    }
    seriesLoading = true;
    seriesError = null;
    const controller = new AbortController();
    seriesController = controller;
    void listSeries(cid, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      seriesLoading = false;
      if (result.ok) {
        // Prefer active series when the user hasn't picked one.
        seriesList = result.data;
        const active = result.data.find((s) => s.is_active);
        if (active) seriesId = active.id;
      } else {
        seriesError = typeof result.error.detail === "string"
          ? result.error.detail
          : result.error.error;
        seriesList = [];
      }
    });
  });

  const validation = $derived.by(() => {
    if (!sourceConnectionId) return "Pick a source connection.";
    if (!seriesId) return "Pick a series to promote from.";
    if (!targetConnectionId) return "Pick a target connection.";
    if (targetConnectionId === sourceConnectionId) {
      return "Target connection must differ from the source.";
    }
    if (retentionDaysRaw.trim() !== "") {
      const n = Number(retentionDaysRaw);
      if (!Number.isFinite(n) || !Number.isInteger(n) || n < 1 || n > 3650) {
        return "Retention must be an integer between 1 and 3650 days.";
      }
    }
    if (sourceSchema.trim().length === 0 || sourceSchema.trim().length > 63) {
      return "Source schema must be 1–63 characters.";
    }
    return null;
  });

  const canSubmit = $derived(validation === null && phase.kind !== "submitting");

  function handleBackdrop(): void {
    if (phase.kind === "submitting") return;
    onClose();
  }

  async function handleSubmit(): Promise<void> {
    if (!canSubmit) return;
    phase = { kind: "submitting" };
    const body: MigrationPromotionRunRequest = {
      target_connection_id: targetConnectionId,
      source_schema: sourceSchema.trim(),
    };
    if (retentionDaysRaw.trim() !== "") {
      body.retention_days = Number(retentionDaysRaw);
    }
    const result = await createRun(sourceConnectionId, seriesId, body);
    if (result.ok) {
      phase = { kind: "success", run: result.data };
      onSuccess?.(result.data);
      return;
    }
    const failureType = classifyFailure(result);
    const message =
      typeof result.error.detail === "string"
        ? result.error.detail
        : (result.error.detail as { message?: string })?.message ?? result.error.error;
    phase = { kind: "error", failureType, message };
  }

  const targetOptions = $derived(connections.filter((c) => c.id !== sourceConnectionId));
</script>

<div
  class="prom-modal-backdrop"
  role="presentation"
  tabindex="-1"
  onclick={handleBackdrop}
  onkeydown={(e) => e.key === "Escape" && handleBackdrop()}
>
  <div
    class="prom-modal"
    role="dialog"
    aria-modal="true"
    aria-labelledby="prom-create-title"
    tabindex="-1"
    onclick={(e) => e.stopPropagation()}
    onkeydown={(e) => e.stopPropagation()}
  >
    <header class="prom-modal__header">
      <div>
        <span class="prom-modal__eyebrow">Start promotion</span>
        <h2 id="prom-create-title" class="prom-modal__title">New promotion run</h2>
        <p class="prom-modal__subtitle">
          Package migrations from a source series and prepare them for promotion. No SQL
          is executed on the target until the apply step.
        </p>
      </div>
      <button
        type="button"
        class="prom-modal__close"
        onclick={handleBackdrop}
        aria-label="Close"
        disabled={phase.kind === "submitting"}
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
    </header>

    <div class="prom-modal__body">
      {#if phase.kind === "success"}
        <section class="prom-modal__notice prom-modal__notice--success" role="status">
          <h3>Promotion run created</h3>
          <p>
            Bundle checksum: <code>{phase.run.bundle_checksum}</code>. Continue with the
            drift check on the promotion hub.
          </p>
        </section>
      {:else}
        {#if phase.kind === "error"}
          <section class="prom-modal__notice prom-modal__notice--error" role="alert">
            <h3>
              {phase.failureType === "promotion_bundle_invalid"
                ? "Bundle could not be built"
                : phase.failureType === "connection_not_found"
                  ? "Connection not found"
                  : phase.failureType === "insufficient_role"
                    ? "Insufficient role"
                    : "Create failed"}
            </h3>
            <p>{phase.message}</p>
          </section>
        {/if}

        <div class="prom-modal__field-row">
          <label class="prom-modal__field">
            <span class="prom-modal__legend">Source connection</span>
            <select
              class="prom-modal__input"
              value={sourceConnectionId}
              onchange={(e) =>
                (sourceConnectionId = (e.currentTarget as HTMLSelectElement).value)}
              disabled={phase.kind === "submitting"}
            >
              <option value="">Select a source…</option>
              {#each connections as conn (conn.id)}
                <option value={conn.id}>{conn.name}</option>
              {/each}
            </select>
          </label>
          <label class="prom-modal__field">
            <span class="prom-modal__legend">Target connection</span>
            <select
              class="prom-modal__input"
              value={targetConnectionId}
              onchange={(e) =>
                (targetConnectionId = (e.currentTarget as HTMLSelectElement).value)}
              disabled={phase.kind === "submitting" || !sourceConnectionId}
            >
              <option value="">Select a target…</option>
              {#each targetOptions as conn (conn.id)}
                <option value={conn.id}>{conn.name}</option>
              {/each}
            </select>
          </label>
        </div>

        <label class="prom-modal__field">
          <span class="prom-modal__legend">Source series</span>
          <select
            class="prom-modal__input"
            value={seriesId}
            onchange={(e) => (seriesId = (e.currentTarget as HTMLSelectElement).value)}
            disabled={phase.kind === "submitting" ||
              seriesLoading ||
              !sourceConnectionId ||
              seriesList.length === 0}
          >
            {#if seriesLoading}
              <option value="">Loading series…</option>
            {:else if !sourceConnectionId}
              <option value="">Pick a source first</option>
            {:else if seriesList.length === 0}
              <option value="">No series available</option>
            {:else}
              <option value="">Select a series…</option>
              {#each seriesList as series (series.id)}
                <option value={series.id}>
                  {series.name}{series.is_active ? " (active)" : ""}
                </option>
              {/each}
            {/if}
          </select>
          {#if seriesError}
            <span class="prom-modal__field-error">Failed to load series: {seriesError}</span>
          {/if}
        </label>

        <div class="prom-modal__field-row">
          <label class="prom-modal__field">
            <span class="prom-modal__legend">Source schema</span>
            <input
              class="prom-modal__input"
              type="text"
              value={sourceSchema}
              maxlength="63"
              oninput={(e) => (sourceSchema = (e.currentTarget as HTMLInputElement).value)}
              disabled={phase.kind === "submitting"}
            />
          </label>
          <label class="prom-modal__field">
            <span class="prom-modal__legend">Retention (days)</span>
            <input
              class="prom-modal__input"
              type="number"
              min="1"
              max="3650"
              step="1"
              placeholder="System default"
              value={retentionDaysRaw}
              oninput={(e) => (retentionDaysRaw = (e.currentTarget as HTMLInputElement).value)}
              disabled={phase.kind === "submitting"}
            />
          </label>
        </div>

        {#if validation && phase.kind !== "error"}
          <p class="prom-modal__hint">{validation}</p>
        {/if}
      {/if}
    </div>

    <footer class="prom-modal__footer">
      {#if phase.kind === "success"}
        <button type="button" class="btn btn-primary" onclick={onClose}>Continue</button>
      {:else}
        <button
          type="button"
          class="btn btn-secondary"
          onclick={onClose}
          disabled={phase.kind === "submitting"}
        >
          Cancel
        </button>
        <button
          type="button"
          class="btn btn-primary"
          disabled={!canSubmit}
          onclick={() => void handleSubmit()}
        >
          {phase.kind === "submitting" ? "Creating…" : "Create run"}
        </button>
      {/if}
    </footer>
  </div>
</div>

<style>
  .prom-modal-backdrop {
    position: fixed;
    inset: 0;
    background: color-mix(in oklab, black 42%, transparent);
    backdrop-filter: blur(3px);
    z-index: var(--z-modal);
    display: grid;
    place-items: center;
    padding: 1.25rem;
  }
  .prom-modal {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl, 14px);
    box-shadow: var(--shadow-xl, 0 20px 40px -20px rgba(0, 0, 0, 0.35));
    width: min(560px, calc(100dvw - 2.5rem));
    max-height: calc(100dvh - 2.5rem);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    animation: prom-in 180ms cubic-bezier(0.2, 0.9, 0.3, 1);
  }
  @keyframes prom-in {
    from {
      opacity: 0;
      transform: translateY(6px) scale(0.98);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }
  .prom-modal__header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 1rem 1.125rem 0.75rem;
    border-bottom: 1px solid var(--border);
  }
  .prom-modal__eyebrow {
    display: inline-block;
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--brand, var(--text-muted));
  }
  .prom-modal__title {
    margin: 0.125rem 0 0;
    font-size: 1rem;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.01em;
  }
  .prom-modal__subtitle {
    margin: 0.25rem 0 0;
    font-size: 0.75rem;
    color: var(--text-secondary);
  }
  .prom-modal__close {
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
  .prom-modal__close:hover:not(:disabled) {
    background: var(--surface-subtle);
    color: var(--text-primary);
  }
  .prom-modal__body {
    padding: 1rem 1.125rem;
    overflow-y: auto;
    display: grid;
    gap: 0.75rem;
  }
  .prom-modal__field {
    display: grid;
    gap: 0.375rem;
  }
  .prom-modal__field-row {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.5rem;
  }
  .prom-modal__legend {
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--text-secondary);
  }
  .prom-modal__hint {
    margin: 0;
    padding: 0.5rem 0.625rem;
    border: 1px dashed var(--border);
    border-radius: 6px;
    font-size: 0.75rem;
    color: var(--text-muted);
  }
  .prom-modal__input {
    font: inherit;
    padding: 0.5rem 0.625rem;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-primary);
    border-radius: 6px;
  }
  .prom-modal__input:focus {
    outline: 2px solid var(--brand, #6366f1);
    outline-offset: -1px;
  }
  .prom-modal__field-error {
    font-size: 0.7rem;
    color: var(--error);
  }
  .prom-modal__notice {
    padding: 0.75rem 0.875rem;
    border-radius: 8px;
    border: 1px solid var(--border);
    background: var(--surface-subtle);
  }
  .prom-modal__notice h3 {
    margin: 0 0 0.375rem;
    font-size: 0.875rem;
    color: var(--text-primary);
  }
  .prom-modal__notice p {
    margin: 0.25rem 0 0;
    font-size: 0.8125rem;
    line-height: 1.5;
    color: var(--text-secondary);
  }
  .prom-modal__notice--success {
    background: color-mix(in oklab, var(--success) 6%, var(--surface));
    border-color: color-mix(in oklab, var(--success) 40%, transparent);
  }
  .prom-modal__notice--success h3 {
    color: var(--success);
  }
  .prom-modal__notice--error {
    background: color-mix(in oklab, var(--error) 6%, var(--surface));
    border-color: color-mix(in oklab, var(--error) 40%, transparent);
  }
  .prom-modal__notice--error h3 {
    color: var(--error);
  }
  .prom-modal__notice code {
    font-family: var(--font-mono);
    font-size: 0.75rem;
  }
  .prom-modal__footer {
    padding: 0.75rem 1.125rem;
    border-top: 1px solid var(--border);
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
