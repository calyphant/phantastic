<script lang="ts">
  import { onDestroy } from "svelte";
  import type {
    ApiFailure,
    ApiResult,
    MigrationRetentionRequest,
    MigrationRetentionResponse,
  } from "$lib/api/types";
  import type { MigrationRecoveryKey } from "$lib/stores/migrations/failure-recovery";
  import {
    createMigrationIdempotentSubmitGuard,
    type MigrationIdempotentSubmitGuard,
  } from "$lib/stores/migrations/idempotency.svelte";

  interface Props {
    /** "audit" or "event" — the modal is shared but the labels adapt. */
    target: "audit" | "event";
    /** Record id being updated, for display in the header. */
    recordId: string;
    /** Current retention state to seed the form. */
    initialRetentionHold: boolean;
    initialRetainedUntil: string | null;
    fetch: (
      body: MigrationRetentionRequest,
      signal: AbortSignal
    ) => Promise<ApiResult<MigrationRetentionResponse>>;
    classifyFailure: (failure: ApiFailure) => MigrationRecoveryKey | "not_found";
    onSuccess?: (response: MigrationRetentionResponse) => void;
    onNotFound?: (recordId: string) => void;
    onClose: () => void;
  }

  let {
    target,
    recordId,
    initialRetentionHold,
    initialRetainedUntil,
    fetch,
    classifyFailure,
    onSuccess,
    onNotFound,
    onClose,
  }: Props = $props();

  const guard: MigrationIdempotentSubmitGuard = createMigrationIdempotentSubmitGuard();

  type Phase =
    | { kind: "idle" }
    | { kind: "submitting" }
    | { kind: "success"; response: MigrationRetentionResponse }
    | {
        kind: "error";
        failureType: MigrationRecoveryKey | "not_found";
        message: string;
      };

  // svelte-ignore state_referenced_locally
  let retentionHold = $state(initialRetentionHold);
  // Convert the ISO datetime to a local `datetime-local` input value if it
  // parses; otherwise seed empty so the field is a fresh entry.
  function toDateTimeLocal(iso: string | null): string {
    if (!iso) return "";
    const d = new Date(iso);
    if (!Number.isFinite(d.getTime())) return "";
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  // svelte-ignore state_referenced_locally
  const seedRetainedUntil = toDateTimeLocal(initialRetainedUntil);
  let retainedUntilLocal = $state(seedRetainedUntil);
  let reason = $state("");
  let phase = $state<Phase>({ kind: "idle" });

  const reasonError = $derived(
    reason.trim().length === 0
      ? "Reason is required."
      : reason.trim().length > 1000
        ? "Reason must be ≤ 1000 characters."
        : null
  );

  const stateError = $derived(
    !retentionHold && retainedUntilLocal.trim() === ""
      ? "Set either the retention hold or a retained-until date."
      : null
  );

  const canSubmit = $derived(
    phase.kind !== "submitting" && reasonError === null && stateError === null
  );

  onDestroy(() => {
    // Guard is created fresh per open — nothing durable to clean up.
  });

  function handleBackdrop(): void {
    if (phase.kind === "submitting") return;
    onClose();
  }

  function localToIso(local: string): string | null {
    if (local.trim() === "") return null;
    const d = new Date(local);
    if (!Number.isFinite(d.getTime())) return null;
    return d.toISOString();
  }

  async function handleSubmit(): Promise<void> {
    if (!canSubmit) return;
    phase = { kind: "submitting" };
    const body: MigrationRetentionRequest = {
      idempotency_key: guard.keyForAttempt(),
      reason: reason.trim(),
      retention_hold: retentionHold,
    };
    const retainedIso = localToIso(retainedUntilLocal);
    if (retainedIso !== null) {
      body.retained_until = retainedIso;
    }
    const controller = new AbortController();
    const result = await fetch(body, controller.signal);
    if (result.ok) {
      guard.clear();
      phase = { kind: "success", response: result.data };
      onSuccess?.(result.data);
      return;
    }
    const failureType = classifyFailure(result);
    if (failureType === "force_audit_not_found" || failureType === "migration_event_not_found") {
      onNotFound?.(recordId);
    }
    const message =
      typeof result.error.detail === "string"
        ? result.error.detail
        : (result.error.detail as { message?: string })?.message ?? result.error.error;
    phase = { kind: "error", failureType, message };
  }
</script>

<div
  class="ret-backdrop"
  role="presentation"
  tabindex="-1"
  onclick={handleBackdrop}
  onkeydown={(e) => e.key === "Escape" && handleBackdrop()}
>
  <div
    class="ret-modal"
    role="dialog"
    aria-modal="true"
    aria-labelledby="ret-title"
    tabindex="-1"
    onclick={(e) => e.stopPropagation()}
    onkeydown={(e) => e.stopPropagation()}
  >
    <header class="ret-modal__header">
      <div>
        <span class="ret-modal__eyebrow">
          {target === "audit" ? "Force-apply audit" : "Governance event"}
        </span>
        <h2 id="ret-title" class="ret-modal__title">Update retention</h2>
        <p class="ret-modal__subtitle">
          Record <code>{recordId.slice(0, 12)}…</code>. A hold blocks automatic cleanup;
          set a retained-until date to prolong retention past the default.
        </p>
      </div>
      <button
        type="button"
        class="ret-modal__close"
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

    <div class="ret-modal__body">
      {#if phase.kind === "success"}
        <p class="ret-modal__ok">
          Retention updated. Hold: <strong>{phase.response.retention_hold ? "on" : "off"}</strong>,
          retained until <code>{phase.response.retained_until ?? "default"}</code>.
        </p>
      {:else}
        {#if phase.kind === "error"}
          <p class="ret-modal__err" role="alert">
            {phase.failureType === "force_audit_not_found"
              ? "This audit record no longer exists."
              : phase.failureType === "migration_event_not_found"
                ? "This event no longer exists."
                : phase.failureType === "optimistic_concurrency_version_mismatch"
                  ? "Retention was updated by someone else. Refresh and try again."
                  : phase.message}
          </p>
        {/if}

        <label class="ret-modal__toggle">
          <input
            type="checkbox"
            checked={retentionHold}
            onchange={(e) =>
              (retentionHold = (e.currentTarget as HTMLInputElement).checked)}
            disabled={phase.kind === "submitting"}
          />
          Place retention hold (blocks automatic cleanup).
        </label>

        <label class="ret-modal__field">
          <span class="ret-modal__legend">Retained until</span>
          <input
            class="ret-modal__input"
            type="datetime-local"
            value={retainedUntilLocal}
            oninput={(e) => (retainedUntilLocal = (e.currentTarget as HTMLInputElement).value)}
            disabled={phase.kind === "submitting"}
          />
          {#if stateError && phase.kind !== "error"}
            <span class="ret-modal__field-error">{stateError}</span>
          {/if}
        </label>

        <label class="ret-modal__field">
          <span class="ret-modal__legend">Reason (audit trail)</span>
          <textarea
            class="ret-modal__input ret-modal__input--textarea"
            rows="3"
            maxlength="1000"
            value={reason}
            oninput={(e) => (reason = (e.currentTarget as HTMLTextAreaElement).value)}
            disabled={phase.kind === "submitting"}
          ></textarea>
          {#if reasonError}<span class="ret-modal__field-error">{reasonError}</span>{/if}
        </label>
      {/if}
    </div>

    <footer class="ret-modal__footer">
      {#if phase.kind === "success"}
        <button type="button" class="btn btn-primary" onclick={onClose}>Done</button>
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
          {phase.kind === "submitting" ? "Saving…" : "Save"}
        </button>
      {/if}
    </footer>
  </div>
</div>

<style>
  .ret-backdrop {
    position: fixed;
    inset: 0;
    background: color-mix(in oklab, black 42%, transparent);
    backdrop-filter: blur(3px);
    z-index: var(--z-modal);
    display: grid;
    place-items: center;
    padding: 1.25rem;
  }
  .ret-modal {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl, 14px);
    box-shadow: var(--shadow-xl, 0 20px 40px -20px rgba(0, 0, 0, 0.35));
    width: min(480px, calc(100dvw - 2.5rem));
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .ret-modal__header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 1rem 1.125rem 0.75rem;
    border-bottom: 1px solid var(--border);
  }
  .ret-modal__eyebrow {
    display: inline-block;
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--brand, var(--text-muted));
  }
  .ret-modal__title {
    margin: 0.125rem 0 0;
    font-size: 1rem;
    font-weight: 700;
    color: var(--text-primary);
  }
  .ret-modal__subtitle {
    margin: 0.25rem 0 0;
    font-size: 0.75rem;
    color: var(--text-secondary);
  }
  .ret-modal__subtitle code {
    font-family: var(--font-mono);
    font-size: 0.7rem;
  }
  .ret-modal__close {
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
  .ret-modal__close:hover:not(:disabled) {
    background: var(--surface-subtle);
    color: var(--text-primary);
  }
  .ret-modal__body {
    padding: 1rem 1.125rem;
    display: grid;
    gap: 0.75rem;
  }
  .ret-modal__field {
    display: grid;
    gap: 0.375rem;
  }
  .ret-modal__legend {
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--text-secondary);
  }
  .ret-modal__input {
    font: inherit;
    padding: 0.5rem 0.625rem;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-primary);
    border-radius: 6px;
  }
  .ret-modal__input--textarea {
    font-family: inherit;
    resize: vertical;
    min-height: 60px;
  }
  .ret-modal__input:focus {
    outline: 2px solid var(--brand, #6366f1);
    outline-offset: -1px;
  }
  .ret-modal__field-error {
    font-size: 0.7rem;
    color: var(--error);
  }
  .ret-modal__toggle {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.8125rem;
    color: var(--text-secondary);
  }
  .ret-modal__ok {
    margin: 0;
    color: var(--success);
    font-size: 0.8125rem;
  }
  .ret-modal__err {
    margin: 0;
    color: var(--error);
    font-size: 0.8125rem;
  }
  .ret-modal__ok code {
    font-family: var(--font-mono);
    font-size: 0.75rem;
  }
  .ret-modal__footer {
    padding: 0.75rem 1.125rem;
    border-top: 1px solid var(--border);
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
