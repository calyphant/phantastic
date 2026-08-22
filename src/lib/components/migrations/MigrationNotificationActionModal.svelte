<script module lang="ts">
  export type NotificationActionMode = "retry" | "dead_letter" | "cancel";
</script>

<script lang="ts">
  import { onDestroy } from "svelte";
  import type {
    ApiFailure,
    ApiResult,
    MigrationNotificationCancelRequest,
    MigrationNotificationDeadLetterRequest,
    MigrationNotificationResponse,
    MigrationNotificationRetryRequest,
  } from "$lib/api/types";
  import type { MigrationRecoveryKey } from "$lib/stores/migrations/failure-recovery";
  import {
    createMigrationIdempotentSubmitGuard,
    type MigrationIdempotentSubmitGuard,
  } from "$lib/stores/migrations/idempotency.svelte";

  type ActionBody =
    | MigrationNotificationRetryRequest
    | MigrationNotificationDeadLetterRequest
    | MigrationNotificationCancelRequest;

  interface Props {
    mode: NotificationActionMode;
    notification: MigrationNotificationResponse;
    fetch: (
      body: ActionBody,
      signal: AbortSignal
    ) => Promise<ApiResult<MigrationNotificationResponse>>;
    classifyFailure: (failure: ApiFailure) => MigrationRecoveryKey | "not_found";
    onSuccess?: (response: MigrationNotificationResponse) => void;
    onNotFound?: (notificationId: string) => void;
    onClose: () => void;
  }

  let {
    mode,
    notification,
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
    | { kind: "success"; response: MigrationNotificationResponse }
    | {
        kind: "error";
        failureType: MigrationRecoveryKey | "not_found";
        message: string;
      };

  let phase = $state<Phase>({ kind: "idle" });
  let reason = $state("");

  function toDateTimeLocal(iso: string | null | undefined): string {
    if (!iso) return "";
    const d = new Date(iso);
    if (!Number.isFinite(d.getTime())) return "";
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  // Retry seeds from the notification's own next_attempt_at so the admin
  // can nudge it forward without retyping the current schedule.
  // svelte-ignore state_referenced_locally
  const seedNextAttempt =
    mode === "retry" ? toDateTimeLocal(notification.next_attempt_at) : "";
  let nextAttemptLocal = $state(seedNextAttempt);

  const reasonError = $derived(
    mode === "retry"
      ? null
      : reason.trim().length === 0
        ? "Reason is required."
        : reason.trim().length > 1000
          ? "Reason must be ≤ 1000 characters."
          : null
  );

  const nextAttemptError = $derived(
    mode !== "retry"
      ? null
      : nextAttemptLocal.trim() === ""
        ? "Set a next-attempt time."
        : !Number.isFinite(new Date(nextAttemptLocal).getTime())
          ? "Not a valid date/time."
          : null
  );

  const canSubmit = $derived(
    phase.kind !== "submitting" &&
      phase.kind !== "success" &&
      reasonError === null &&
      nextAttemptError === null
  );

  const heading = $derived(
    mode === "retry"
      ? "Retry notification"
      : mode === "dead_letter"
        ? "Move to dead-letter"
        : "Cancel notification"
  );

  const submitLabel = $derived(
    mode === "retry" ? "Retry" : mode === "dead_letter" ? "Move to dead-letter" : "Cancel notification"
  );

  const tone = $derived(mode === "cancel" || mode === "dead_letter" ? "danger" : "primary");

  onDestroy(() => {
    // Guard is created fresh per open — nothing durable to clean up.
  });

  function handleBackdrop(): void {
    if (phase.kind === "submitting") return;
    onClose();
  }

  function buildBody(): ActionBody {
    const idempotencyKey = guard.keyForAttempt();
    if (mode === "retry") {
      const next = new Date(nextAttemptLocal).toISOString();
      return { idempotency_key: idempotencyKey, next_attempt_at: next };
    }
    return { idempotency_key: idempotencyKey, reason: reason.trim() };
  }

  async function handleSubmit(): Promise<void> {
    if (!canSubmit) return;
    phase = { kind: "submitting" };
    const controller = new AbortController();
    const result = await fetch(buildBody(), controller.signal);
    if (result.ok) {
      guard.clear();
      phase = { kind: "success", response: result.data };
      onSuccess?.(result.data);
      return;
    }
    const failureType = classifyFailure(result);
    if (failureType === "notification_not_found") {
      onNotFound?.(notification.id);
    }
    const message =
      typeof result.error.detail === "string"
        ? result.error.detail
        : (result.error.detail as { message?: string })?.message ?? result.error.error;
    phase = { kind: "error", failureType, message };
  }

  function errorMessage(
    failureType: MigrationRecoveryKey | "not_found",
    fallback: string
  ): string {
    if (failureType === "notification_not_found") {
      return "This notification no longer exists. The outbox will refresh.";
    }
    if (failureType === "notification_dispatch_permanently_failed") {
      return "The notification has reached the retry limit. Use dead-letter instead.";
    }
    if (failureType === "concurrent_state_transition_conflict") {
      return "The notification changed state between load and submit. Refresh and try again.";
    }
    if (failureType === "stale_idempotency_key") {
      return "This attempt is stale. Refresh the outbox and start the action again.";
    }
    if (failureType === "insufficient_role") {
      return "You don't have permission to run outbox actions.";
    }
    return fallback;
  }
</script>

<div
  class="na-backdrop"
  role="presentation"
  tabindex="-1"
  onclick={handleBackdrop}
  onkeydown={(e) => e.key === "Escape" && handleBackdrop()}
>
  <div
    class="na-modal"
    role="dialog"
    aria-modal="true"
    aria-labelledby="na-title"
    tabindex="-1"
    onclick={(e) => e.stopPropagation()}
    onkeydown={(e) => e.stopPropagation()}
  >
    <header class="na-modal__header">
      <div>
        <span class="na-modal__eyebrow" data-tone={tone}>Notification outbox</span>
        <h2 id="na-title" class="na-modal__title">{heading}</h2>
        <p class="na-modal__subtitle">
          <code>{notification.id.slice(0, 12)}…</code>
          — <strong>{notification.notification_type}</strong>
          via <strong>{notification.channel}</strong>
          · attempts <strong>{notification.attempt_count}</strong>
        </p>
      </div>
      <button
        type="button"
        class="na-modal__close"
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

    <div class="na-modal__body">
      {#if phase.kind === "success"}
        <p class="na-modal__ok">
          Done. Notification status is now
          <strong>{phase.response.status.replace(/_/g, " ")}</strong>.
        </p>
      {:else}
        {#if notification.last_error}
          <div class="na-modal__last-error" aria-label="Last error">
            <span class="na-modal__legend">Last error</span>
            <pre>{notification.last_error}</pre>
          </div>
        {/if}

        {#if mode === "retry"}
          <label class="na-modal__field">
            <span class="na-modal__legend">Next attempt at</span>
            <input
              class="na-modal__input"
              type="datetime-local"
              value={nextAttemptLocal}
              oninput={(e) =>
                (nextAttemptLocal = (e.currentTarget as HTMLInputElement).value)}
              disabled={phase.kind === "submitting"}
            />
            {#if nextAttemptError}
              <span class="na-modal__field-error">{nextAttemptError}</span>
            {/if}
          </label>
        {:else}
          <label class="na-modal__field">
            <span class="na-modal__legend">
              Reason
              {#if mode === "dead_letter"}
                (recorded on the outbox row)
              {:else}
                (audit trail)
              {/if}
            </span>
            <textarea
              class="na-modal__input na-modal__input--textarea"
              rows="3"
              maxlength="1000"
              value={reason}
              oninput={(e) => (reason = (e.currentTarget as HTMLTextAreaElement).value)}
              disabled={phase.kind === "submitting"}
            ></textarea>
            {#if reasonError}
              <span class="na-modal__field-error">{reasonError}</span>
            {/if}
          </label>
        {/if}

        {#if phase.kind === "error"}
          <p class="na-modal__err" role="alert">
            {errorMessage(phase.failureType, phase.message)}
          </p>
          {#if phase.failureType === "notification_dispatch_permanently_failed" && mode === "retry"}
            <p class="na-modal__hint">
              Close this modal and choose "Dead-letter" on the row to record the terminal
              failure with a reason.
            </p>
          {/if}
        {/if}
      {/if}
    </div>

    <footer class="na-modal__footer">
      {#if phase.kind === "success"}
        <button type="button" class="btn btn-primary" onclick={onClose}>Done</button>
      {:else}
        <button
          type="button"
          class="btn btn-secondary"
          onclick={onClose}
          disabled={phase.kind === "submitting"}
        >
          Close
        </button>
        <button
          type="button"
          class="btn"
          class:btn-primary={tone === "primary"}
          class:btn-danger={tone === "danger"}
          disabled={!canSubmit}
          onclick={() => void handleSubmit()}
        >
          {phase.kind === "submitting" ? "Working…" : submitLabel}
        </button>
      {/if}
    </footer>
  </div>
</div>

<style>
  .na-backdrop {
    position: fixed;
    inset: 0;
    background: color-mix(in oklab, black 42%, transparent);
    backdrop-filter: blur(3px);
    z-index: var(--z-modal);
    display: grid;
    place-items: center;
    padding: 1.25rem;
  }
  .na-modal {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl, 14px);
    box-shadow: var(--shadow-xl, 0 20px 40px -20px rgba(0, 0, 0, 0.35));
    width: min(500px, calc(100dvw - 2.5rem));
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .na-modal__header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 1rem 1.125rem 0.75rem;
    border-bottom: 1px solid var(--border);
  }
  .na-modal__eyebrow {
    display: inline-block;
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--brand, var(--text-muted));
  }
  .na-modal__eyebrow[data-tone="danger"] {
    color: var(--error);
  }
  .na-modal__title {
    margin: 0.125rem 0 0;
    font-size: 1rem;
    font-weight: 700;
    color: var(--text-primary);
  }
  .na-modal__subtitle {
    margin: 0.25rem 0 0;
    font-size: 0.75rem;
    color: var(--text-secondary);
  }
  .na-modal__subtitle code {
    font-family: var(--font-mono);
    font-size: 0.7rem;
  }
  .na-modal__close {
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
  .na-modal__close:hover:not(:disabled) {
    background: var(--surface-subtle);
    color: var(--text-primary);
  }
  .na-modal__body {
    padding: 1rem 1.125rem;
    display: grid;
    gap: 0.75rem;
  }
  .na-modal__field {
    display: grid;
    gap: 0.375rem;
  }
  .na-modal__legend {
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--text-secondary);
  }
  .na-modal__input {
    font: inherit;
    padding: 0.5rem 0.625rem;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-primary);
    border-radius: 6px;
  }
  .na-modal__input--textarea {
    font-family: inherit;
    resize: vertical;
    min-height: 60px;
  }
  .na-modal__input:focus {
    outline: 2px solid var(--brand, #6366f1);
    outline-offset: -1px;
  }
  .na-modal__field-error {
    font-size: 0.7rem;
    color: var(--error);
  }
  .na-modal__last-error {
    display: grid;
    gap: 0.25rem;
    padding: 0.5rem 0.625rem;
    background: color-mix(in oklab, var(--error) 5%, var(--surface-subtle));
    border: 1px solid color-mix(in oklab, var(--error) 20%, var(--border));
    border-radius: 6px;
  }
  .na-modal__last-error pre {
    margin: 0;
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: 0.7rem;
    color: var(--text-primary);
    white-space: pre-wrap;
    word-break: break-word;
    max-height: 8rem;
    overflow: auto;
  }
  .na-modal__ok {
    margin: 0;
    color: var(--success);
    font-size: 0.8125rem;
  }
  .na-modal__err {
    margin: 0;
    color: var(--error);
    font-size: 0.8125rem;
  }
  .na-modal__hint {
    margin: 0;
    color: var(--text-secondary);
    font-size: 0.75rem;
  }
  .na-modal__footer {
    padding: 0.75rem 1.125rem;
    border-top: 1px solid var(--border);
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
